"""Public QR page data and the private Caja API (list + live SSE stream)."""

import asyncio
import json
from collections.abc import AsyncIterator
from datetime import UTC, datetime, time, timedelta
from typing import Annotated, Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.broadcaster import broadcaster
from app.config import get_settings
from app.db import get_sessionmaker, session_dep
from app.models import Payment, Stall
from app.serializers import iso, payment_event

router = APIRouter(prefix="/api")

MEXICO_CITY = ZoneInfo("America/Mexico_City")
TODAY_LIST_MAX = 50
# Replay is read from the database in pages of this size until nothing is left.
REPLAY_PAGE = 500
NOT_FOUND = "Puesto no encontrado"


def start_of_today_utc(now: datetime | None = None) -> datetime:
    """Midnight of the current America/Mexico_City day, in UTC."""
    local_now = (now or datetime.now(UTC)).astimezone(MEXICO_CITY)
    local_midnight = datetime.combine(local_now.date(), time.min, tzinfo=MEXICO_CITY)
    return local_midnight.astimezone(UTC)


async def _stall_by_token(session: AsyncSession, caja_token: str) -> Stall:
    stall = await session.scalar(select(Stall).where(Stall.caja_token == caja_token))
    if stall is None:
        raise HTTPException(status_code=404, detail=NOT_FOUND)
    return stall


@router.get("/stalls/{public_id}")
async def public_stall(
    public_id: str, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, Any]:
    stall = await session.scalar(select(Stall).where(Stall.public_id == public_id))
    if stall is None:
        raise HTTPException(status_code=404, detail=NOT_FOUND)
    # Public: the QR page and the poster. Only these fields, never a token.
    # SPEC 04 section 4.3 lists name, QR, holder, pilón on and N; the minimum
    # purchase is added so a poster never promises a pilón for purchases that do
    # not count (DECISIONS G16).
    return {
        "name": stall.name,
        "qr_string": stall.qr_string,
        "account_holder_name": stall.account_holder_name,
        "pilon_enabled": stall.pilon_enabled,
        "pilon_every": stall.pilon_every,
        "pilon_min_centavos": stall.pilon_min_centavos,
    }


@router.get("/caja/{caja_token}")
async def caja_stall(
    caja_token: str, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, Any]:
    stall = await _stall_by_token(session, caja_token)
    return {"name": stall.name}


@router.get("/caja/{caja_token}/payments")
async def caja_payments(
    caja_token: str, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, Any]:
    """Payments paid today (Mexico City day), newest first, max 50.

    `last_payment_id` is read BEFORE the list: a payment committed between the
    two reads then has a greater id and reaches the page through the SSE replay
    (`?after=last_payment_id`). Read in the other order, it could be counted in
    `last_payment_id` without being in the list, and the page would never see it.
    """
    stall = await _stall_by_token(session, caja_token)
    last_id = await session.scalar(select(func.max(Payment.id)).where(Payment.stall_id == stall.id))
    rows = (
        await session.scalars(
            select(Payment)
            # Paid today: a payment recovered after midnight but paid yesterday is
            # not one of today's (SPEC 02 section 5.4 measures from paid_at too).
            .where(
                Payment.stall_id == stall.id,
                Payment.received_at >= start_of_today_utc() - timedelta(days=1),
                func.coalesce(Payment.paid_at, Payment.received_at) >= start_of_today_utc(),
            )
            .order_by(Payment.received_at.desc(), Payment.id.desc())
            .limit(TODAY_LIST_MAX)
        )
    ).all()
    return {
        "name": stall.name,
        "payments": [payment_event(p, say_progress=stall.pilon_say_progress) for p in rows],
        "last_payment_id": last_id or 0,
        "server_now": iso(datetime.now(UTC)),
    }


def _sse_payment(payment: dict[str, Any]) -> str:
    data = {**payment, "server_now": iso(datetime.now(UTC))}
    return f"id: {payment['id']}\nevent: payment\ndata: {json.dumps(data)}\n\n"


def _sse_heartbeat() -> str:
    # The comment line is the classic SSE keep-alive; the named event is what lets the
    # browser (which never sees comments) detect a stale connection. No `id:` line,
    # so it does not move the client's Last-Event-ID.
    data = json.dumps({"server_now": iso(datetime.now(UTC))})
    return f": heartbeat\nevent: heartbeat\ndata: {data}\n\n"


def _parse_after(last_event_id: str | None, after: int | None) -> int | None:
    if last_event_id and last_event_id.strip().isdigit():
        return int(last_event_id.strip())
    return after


async def _replay_pages(stall_id: int, after: int) -> AsyncIterator[list[dict[str, Any]]]:
    """Every payment of the stall with id > after, in id order, page by page, as events.

    `say_progress` is the stall's setting when each page is read.
    """
    while True:
        async with get_sessionmaker()() as session:
            say_progress = await session.scalar(select(Stall.pilon_say_progress).where(Stall.id == stall_id))
            page = (
                await session.scalars(
                    select(Payment)
                    .where(Payment.stall_id == stall_id, Payment.id > after)
                    .order_by(Payment.id)
                    .limit(REPLAY_PAGE)
                )
            ).all()
        if page:
            yield [payment_event(p, say_progress=bool(say_progress)) for p in page]
            after = page[-1].id
        if len(page) < REPLAY_PAGE:
            return


@router.get("/caja/{caja_token}/events")
async def caja_events(
    caja_token: str,
    after: int | None = None,
    last_event_id: Annotated[str | None, Header()] = None,
) -> StreamingResponse:
    async with get_sessionmaker()() as session:
        stall = await _stall_by_token(session, caja_token)
    stall_id = stall.id
    start_after = _parse_after(last_event_id, after)
    heartbeat_seconds = get_settings().sse_heartbeat_seconds

    async def stream() -> AsyncIterator[str]:
        # Subscribe inside the generator, so the `finally` that unsubscribes is
        # guaranteed to run; and before reading the replay, so a payment committed
        # in between is not lost. Payments already sent by the replay are skipped
        # when they also come through the live queue.
        queue = broadcaster.subscribe(stall_id)
        try:
            yield "retry: 3000\n\n"
            replayed: set[int] = set()
            if start_after is not None:
                async for page in _replay_pages(stall_id, start_after):
                    for payment in page:
                        yield _sse_payment(payment)
                        replayed.add(payment["id"])
            yield _sse_heartbeat()  # immediate liveness signal after (re)connect
            while True:
                try:
                    payment = await asyncio.wait_for(queue.get(), timeout=heartbeat_seconds)
                except TimeoutError:
                    yield _sse_heartbeat()
                    continue
                # Skip by id, not by "id <= highest sent": two webhooks for one stall
                # can commit out of id order, and the lower id must still be sent.
                if payment["id"] in replayed:
                    continue
                yield _sse_payment(payment)
        finally:
            broadcaster.unsubscribe(stall_id, queue)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
