"""Public QR page data and the private Caja API (list + live SSE stream)."""

import asyncio
import json
from collections.abc import AsyncIterator
from datetime import UTC, datetime, time
from typing import Annotated, Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header, HTTPException, Request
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
REPLAY_MAX = 500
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
    return {
        "name": stall.name,
        "qr_string": stall.qr_string,
        "account_holder_name": stall.account_holder_name,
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
    """Today's payments (Mexico City day), newest first, max 50."""
    stall = await _stall_by_token(session, caja_token)
    rows = (
        await session.scalars(
            select(Payment)
            .where(Payment.stall_id == stall.id, Payment.received_at >= start_of_today_utc())
            .order_by(Payment.received_at.desc(), Payment.id.desc())
            .limit(TODAY_LIST_MAX)
        )
    ).all()
    last_id = await session.scalar(select(func.max(Payment.id)).where(Payment.stall_id == stall.id))
    return {
        "name": stall.name,
        "payments": [payment_event(p) for p in rows],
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


@router.get("/caja/{caja_token}/events")
async def caja_events(
    caja_token: str,
    request: Request,
    after: int | None = None,
    last_event_id: Annotated[str | None, Header()] = None,
) -> StreamingResponse:
    async with get_sessionmaker()() as session:
        stall = await _stall_by_token(session, caja_token)
    stall_id = stall.id
    start_after = _parse_after(last_event_id, after)
    heartbeat_seconds = get_settings().sse_heartbeat_seconds

    # Subscribe before reading the replay so nothing committed in between is lost;
    # ids already sent are skipped.
    queue = broadcaster.subscribe(stall_id)

    async def stream() -> AsyncIterator[str]:
        try:
            yield "retry: 3000\n\n"
            last_sent = 0
            if start_after is not None:
                last_sent = start_after
                async with get_sessionmaker()() as session:
                    missed = (
                        await session.scalars(
                            select(Payment)
                            .where(Payment.stall_id == stall_id, Payment.id > start_after)
                            .order_by(Payment.id)
                            .limit(REPLAY_MAX)
                        )
                    ).all()
                for payment in missed:
                    yield _sse_payment(payment_event(payment))
                    last_sent = payment.id
            yield _sse_heartbeat()  # immediate liveness signal after (re)connect
            while True:
                try:
                    payment = await asyncio.wait_for(queue.get(), timeout=heartbeat_seconds)
                except TimeoutError:
                    yield _sse_heartbeat()
                    continue
                if payment["id"] <= last_sent:
                    continue
                yield _sse_payment(payment)
                last_sent = payment["id"]
        finally:
            broadcaster.unsubscribe(stall_id, queue)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


