"""The owner's "Celulares": one Caja link per worker's phone (SPEC 06 section 2.3).

GET    /api/owner/{owner_token}/devices            the stall's devices, not deleted, by number
POST   /api/owner/{owner_token}/devices            add one (at most DEVICES_MAX not deleted)
PATCH  /api/owner/{owner_token}/devices/{number}   switch it on or off: {"active": bool}
DELETE /api/owner/{owner_token}/devices/{number}   delete it (soft: number and token are never reused)

The same four under /api/mi-puesto/{public_id}/devices, for the owner's session (SPEC 09).

Behind the owner link (ADR-13): an owner token only ever sees and changes the
devices of its own stall, because every query is filtered by that stall's id.
Switching a device off or deleting it ends its open live streams at once.
"""

import secrets
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Path, Request
from pydantic import BaseModel, ConfigDict, StrictBool
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.broadcaster import broadcaster
from app.db import session_dep
from app.models import DEVICES_MAX, Device, Stall, can_charge
from app.owner import owner_route, resolve_owner_stall
from app.serializers import iso

router = APIRouter()

LIMIT_REACHED = "Máximo 5 celulares. Borra uno para agregar otro."
DEVICE_NOT_FOUND = "Celular no encontrado"
# SPEC 10: no Caja before the stall's account is active.
NOT_READY = "Tu puesto todavía no puede cobrar."
# `devices.number` is a PostgreSQL integer: anything outside this range is 422,
# never a database error.
DeviceNumber = Annotated[int, Path(ge=1, le=2_147_483_647)]


def new_device_token() -> str:
    """Generated exactly like `stalls.caja_token`: 128 random bits, URL-safe."""
    return secrets.token_urlsafe(16)


def device_out(device: Device) -> dict[str, Any]:
    return {
        "number": device.number,
        "active": device.active,
        # A live stream of this device is open right now (this process, ADR-8).
        "connected": device.active and broadcaster.device_connected(device.id),
        "last_seen_at": iso(device.last_seen_at),
        # The Caja link, for its QR and "Mandar por WhatsApp". Origin-free: the
        # page builds the full link on the host it is open on.
        "caja_path": f"/caja/{device.token}",
    }


async def _device(session: AsyncSession, stall: Stall, number: int) -> Device:
    device = await session.scalar(
        select(Device).where(Device.stall_id == stall.id, Device.number == number, Device.deleted_at.is_(None))
    )
    if device is None:
        raise HTTPException(status_code=404, detail=DEVICE_NOT_FOUND)
    return device


@owner_route(router, "GET", "/devices")
async def list_devices(request: Request, session: Annotated[AsyncSession, Depends(session_dep)]) -> dict[str, Any]:
    stall = await resolve_owner_stall(request, session)
    devices = (
        await session.scalars(
            select(Device).where(Device.stall_id == stall.id, Device.deleted_at.is_(None)).order_by(Device.number)
        )
    ).all()
    return {
        "devices": [device_out(d) for d in devices],
        "max": DEVICES_MAX,
        "server_now": iso(datetime.now(UTC)),
    }


@owner_route(router, "POST", "/devices", status_code=201)
async def add_device(request: Request, session: Annotated[AsyncSession, Depends(session_dep)]) -> dict[str, Any]:
    # Lock the stall row: concurrent adds for one stall run one after another,
    # so the limit and the next number are read and written atomically.
    stall = await resolve_owner_stall(request, session, for_update=True)
    if not can_charge(stall):
        await session.rollback()
        raise HTTPException(status_code=409, detail=NOT_READY)
    live = await session.scalar(
        select(func.count()).select_from(Device).where(Device.stall_id == stall.id, Device.deleted_at.is_(None))
    )
    if (live or 0) >= DEVICES_MAX:
        await session.rollback()
        raise HTTPException(status_code=409, detail=LIMIT_REACHED)
    # Deleted devices count here: a number is never handed out twice.
    highest = await session.scalar(select(func.max(Device.number)).where(Device.stall_id == stall.id))
    device = Device(stall_id=stall.id, number=(highest or 0) + 1, token=new_device_token(), active=True)
    session.add(device)
    await session.commit()
    await session.refresh(device)
    return device_out(device)


class DeviceChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    active: StrictBool


@owner_route(router, "PATCH", "/devices/{number}")
async def change_device(
    request: Request,
    number: DeviceNumber,
    change: DeviceChange,
    session: Annotated[AsyncSession, Depends(session_dep)],
) -> dict[str, Any]:
    stall = await resolve_owner_stall(request, session)
    device = await _device(session, stall, number)
    device.active = change.active
    await session.commit()
    if not change.active:
        broadcaster.revoke(stall.id, device.id)
    return device_out(device)


@owner_route(router, "DELETE", "/devices/{number}")
async def delete_device(
    request: Request,
    number: DeviceNumber, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, Any]:
    stall = await resolve_owner_stall(request, session)
    device = await _device(session, stall, number)
    device.deleted_at = datetime.now(UTC)
    await session.commit()
    broadcaster.revoke(stall.id, device.id)
    return {"deleted": device.number}
