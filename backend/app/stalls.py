"""Public QR page data and the private Caja API (list + live SSE stream).

A Caja link is a device's token (SPEC 06): every Caja endpoint resolves it
through the `devices` table, never `stalls.caja_token`. An unknown token is 404
("Puesto no encontrado", as before); a known one that is switched off or deleted
is 403 with a message that says nothing about the stall.
"""

import asyncio
import json
import time as monotonic_time
from collections.abc import AsyncIterator, Callable
from datetime import UTC, datetime, time, timedelta
from typing import Annotated, Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header, HTTPException
from fastapi.responses import Response, StreamingResponse
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.broadcaster import REVOKED, broadcaster
from app.config import get_settings
from app.db import get_sessionmaker, session_dep
from app.models import Device, Payment, Stall, can_charge
from app.serializers import iso, payment_event
from app.webmanifest import manifest_response

router = APIRouter(prefix="/api")

MEXICO_CITY = ZoneInfo("America/Mexico_City")
TODAY_LIST_MAX = 50
# Replay is read from the database in pages of this size until nothing is left.
REPLAY_PAGE = 500
# A Caja replays only payments received in this window (by `received_at`): enough
# to catch up after any realistic outage, without letting a worker's link
# download the stall's whole sales history (`?after=0`). An older `after` counts
# as the start of the window. Recovered payments get `received_at` = recovery time.
REPLAY_WINDOW = timedelta(hours=24)
NOT_FOUND = "Puesto no encontrado"
# A switched-off or deleted device. The Caja recognizes it by the 403 status.
NO_ACCESS = "Este celular ya no tiene acceso."
# SPEC 10: a self-registered stall whose account is not active has no cartel,
# QR page or Caja. 409, so the pages can tell it from an unknown stall.
NOT_READY = "Tu puesto todavía no puede cobrar."
# `devices.last_seen_at` is written when a stream connects and then at most this
# often while it stays connected, never on every request.
LAST_SEEN_EVERY_SECONDS = 60.0


def start_of_today_utc(now: datetime | None = None) -> datetime:
    """Midnight of the current America/Mexico_City day, in UTC."""
    local_now = (now or datetime.now(UTC)).astimezone(MEXICO_CITY)
    local_midnight = datetime.combine(local_now.date(), time.min, tzinfo=MEXICO_CITY)
    return local_midnight.astimezone(UTC)


def device_usable(device: Device) -> bool:
    return device.active and device.deleted_at is None


async def device_by_token(session: AsyncSession, caja_token: str) -> tuple[Device, Stall]:
    """The device behind a Caja link and its stall; 404 unknown, 403 off or deleted."""
    row = (
        await session.execute(
            select(Device, Stall).join(Stall, Stall.id == Device.stall_id).where(Device.token == caja_token)
        )
    ).first()
    if row is None:
        raise HTTPException(status_code=404, detail=NOT_FOUND)
    device, stall = row
    if not device_usable(device):
        raise HTTPException(status_code=403, detail=NO_ACCESS)
    if not can_charge(stall):
        raise HTTPException(status_code=409, detail=NOT_READY)
    return device, stall


async def _stall_by_token(session: AsyncSession, caja_token: str) -> Stall:
    return (await device_by_token(session, caja_token))[1]


async def touch_device(device_id: int) -> bool:
    """Record that the device is connected now. False if it is no longer usable."""
    async with get_sessionmaker()() as session:
        touched = await session.scalar(
            update(Device)
            .where(Device.id == device_id, Device.active.is_(True), Device.deleted_at.is_(None))
            .values(last_seen_at=func.now())
            .returning(Device.id)
        )
        await session.commit()
    return touched is not None


@router.get("/stalls/{public_id}")
async def public_stall(
    public_id: str, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, Any]:
    stall = await session.scalar(select(Stall).where(Stall.public_id == public_id))
    if stall is None:
        raise HTTPException(status_code=404, detail=NOT_FOUND)
    if not can_charge(stall):
        raise HTTPException(status_code=409, detail=NOT_READY)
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
    device, stall = await device_by_token(session, caja_token)
    # "Caja N", shown small on the Caja so the owner can tell phones apart.
    return {"name": stall.name, "device_number": device.number}


@router.get("/caja/{caja_token}/manifest.webmanifest")
async def caja_manifest(caja_token: str, session: Annotated[AsyncSession, Depends(session_dep)]) -> Response:
    """Install the Caja as an app; only for an active device's link (else 404)."""
    try:
        await device_by_token(session, caja_token)
    except HTTPException as exc:
        raise HTTPException(status_code=404, detail="Not found") from exc
    return manifest_response("caja", caja_token)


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


def _sse_revoked() -> str:
    # The device was switched off or deleted: the page stops and says so.
    return "event: revoked\ndata: {}\n\n"


def _parse_after(last_event_id: str | None, after: int | None) -> int | None:
    if last_event_id and last_event_id.strip().isdigit():
        return int(last_event_id.strip())
    return after


async def _replay_pages(
    stall_id: int, after: int, since: datetime, stop: Callable[[], bool]
) -> AsyncIterator[list[dict[str, Any]]]:
    """Every payment of the stall with id > after received since `since`, in id
    order, page by page, as events. Stops before reading a page once `stop()`.

    `say_progress` is the stall's setting when each page is read.
    """
    while True:
        if stop():
            return
        async with get_sessionmaker()() as session:
            say_progress = await session.scalar(select(Stall.pilon_say_progress).where(Stall.id == stall_id))
            page = (
                await session.scalars(
                    select(Payment)
                    .where(Payment.stall_id == stall_id, Payment.id > after, Payment.received_at >= since)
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
        device, stall = await device_by_token(session, caja_token)
    stall_id = stall.id
    device_id = device.id
    start_after = _parse_after(last_event_id, after)
    heartbeat_seconds = get_settings().sse_heartbeat_seconds

    async def stream() -> AsyncIterator[str]:
        # Subscribe inside the generator, so the `finally` that unsubscribes is
        # guaranteed to run; and before reading the replay, so a payment committed
        # in between is not lost. Payments already sent by the replay are skipped
        # when they also come through the live queue.
        queue = broadcaster.subscribe(stall_id, device_id)
        try:
            yield "retry: 3000\n\n"
            # Connected: note it, and re-check the device now that it can be
            # revoked, in case it was switched off since the check above.
            if not await touch_device(device_id):
                yield _sse_revoked()
                return
            last_touch = monotonic_time.monotonic()
            replayed: set[int] = set()
            if start_after is not None:
                # Switched off or deleted mid-replay: not one more payment.
                def cut() -> bool:
                    return broadcaster.revoked(queue)

                since = datetime.now(UTC) - REPLAY_WINDOW
                async for page in _replay_pages(stall_id, start_after, since, cut):
                    for payment in page:
                        if cut():
                            break
                        yield _sse_payment(payment)
                        replayed.add(payment["id"])
                if cut():
                    yield _sse_revoked()
                    return
            yield _sse_heartbeat()  # immediate liveness signal after (re)connect
            while True:
                if monotonic_time.monotonic() - last_touch >= LAST_SEEN_EVERY_SECONDS:
                    last_touch = monotonic_time.monotonic()
                    if not await touch_device(device_id):
                        yield _sse_revoked()
                        return
                try:
                    payment = await asyncio.wait_for(queue.get(), timeout=heartbeat_seconds)
                except TimeoutError:
                    yield _sse_heartbeat()
                    continue
                if payment is REVOKED:
                    yield _sse_revoked()
                    return
                # Skip by id, not by "id <= highest sent": two webhooks for one stall
                # can commit out of id order, and the lower id must still be sent.
                if payment["id"] in replayed:
                    continue
                yield _sse_payment(payment)
        finally:
            broadcaster.unsubscribe(stall_id, queue, device_id)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
