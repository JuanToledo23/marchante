"""Admin API: create and list stalls, renew an owner link. Protected by the X-Admin-Token header."""

import logging
import re
import secrets
import unicodedata
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app import pey_client
from app.config import get_settings
from app.db import session_dep
from app.models import Device, Stall, stall_numref_seq
from app.security import admin_limiter, tokens_match
from app.serializers import iso

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/admin")

NUM_REF_MAX = 9_999_999
CONCEPT_MAX = 40


def client_ip(request: Request) -> str:
    """The caller's address: Fly's `Fly-Client-IP` when present.

    Fly's proxy sets this header on every request, overwriting what a client
    sent, so behind Fly it is the real address. Anywhere else (local dev) a
    client could forge it; the limiter only slows guessing of a 128-bit-strong
    token, so that is acceptable. Many phones behind one carrier NAT share an
    address: ten wrong tokens from that address lock it for ten minutes.
    """
    fly_ip = request.headers.get("fly-client-ip", "").strip()
    if fly_ip:
        return fly_ip
    return request.client.host if request.client else "unknown"


def require_admin(request: Request, x_admin_token: Annotated[str | None, Header()] = None) -> None:
    ip = client_ip(request)
    if admin_limiter.blocked(ip):
        raise HTTPException(status_code=429, detail="Demasiados intentos. Espera 10 minutos e intenta de nuevo.")
    expected = get_settings().admin_token
    if not expected or not x_admin_token or not tokens_match(x_admin_token, expected):
        admin_limiter.record_failure(ip)
        raise HTTPException(status_code=401, detail="Token de administrador inválido.")
    admin_limiter.record_success(ip)


def concept_for(name: str) -> str:
    """Stall name reduced to ASCII letters, digits and spaces, max 40 characters."""
    ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    cleaned = re.sub(r"[^A-Za-z0-9 ]+", " ", ascii_name)
    cleaned = re.sub(r" +", " ", cleaned).strip()
    return (cleaned[:CONCEPT_MAX].strip()) or "Marchante"


def num_ref_from_sequence(value: int) -> str:
    """Map a sequence value to 1..9,999,999 (pey numRef is 1 to 7 digits)."""
    return str((value - 1) % NUM_REF_MAX + 1)


def stall_out(stall: Stall) -> dict[str, Any]:
    """Absolute URLs (from APP_BASE_URL) for sharing, plus the bare paths.

    The admin screen builds its links from the paths and its own origin, so the
    links work on whatever host and port the admin is open on (dev, e2e, Fly).
    """
    base = get_settings().app_base_url.rstrip("/")
    qr_path = f"/qr/{stall.public_id}"
    caja_path = f"/caja/{stall.caja_token}"
    owner_path = f"/dueno/{stall.owner_token}"
    return {
        "public_id": stall.public_id,
        "name": stall.name,
        "account_holder_name": stall.account_holder_name,
        "qr_path": qr_path,
        "caja_path": caja_path,
        "owner_path": owner_path,
        "qr_url": base + qr_path,
        "caja_url": base + caja_path,
        "owner_url": base + owner_path,
        "created_at": iso(stall.created_at),
    }


def new_owner_token() -> str:
    """128 random bits, URL-safe (ADR-13)."""
    return secrets.token_urlsafe(16)


class NewStall(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    account_holder_name: str | None = Field(default=None, max_length=120)


@router.get("/stalls", dependencies=[Depends(require_admin)])
async def list_stalls(session: Annotated[AsyncSession, Depends(session_dep)]) -> list[dict[str, Any]]:
    stalls = (await session.scalars(select(Stall).order_by(Stall.id.desc()))).all()
    return [stall_out(s) for s in stalls]


@router.post("/stalls", status_code=201, dependencies=[Depends(require_admin)])
async def create_stall(
    payload: NewStall, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, Any]:
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Escribe el nombre del puesto.")
    holder = (payload.account_holder_name or "").strip() or None

    public_id = secrets.token_urlsafe(6)  # 8 URL-safe characters
    caja_token = secrets.token_urlsafe(16)  # 128 random bits; device 1's token
    owner_token = new_owner_token()
    num_ref = num_ref_from_sequence(await session.scalar(select(stall_numref_seq.next_value())))
    await session.rollback()  # end the read transaction; nothing persisted yet

    # 1. Create the QR first; persist nothing unless pey succeeds.
    try:
        qr = await pey_client.create_codi_qr(
            concept=concept_for(name), num_ref=num_ref, metadata={"stall_id": public_id}
        )
    except pey_client.PeyError as exc:
        log.warning("pey QR creation failed: %s", exc)
        raise HTTPException(
            status_code=502,
            detail="No se pudo crear el código QR con el banco. No se guardó nada; intenta de nuevo.",
        ) from exc

    # 2. Persist the stall and its device 1 (its first Caja link), in one transaction.
    stall = Stall(
        public_id=public_id,
        caja_token=caja_token,
        owner_token=owner_token,
        name=name,
        account_holder_name=holder,
        pey_qr_id=qr.id,
        qr_string=qr.qr_string,
    )
    try:
        session.add(stall)
        await session.flush()
        session.add(Device(stall_id=stall.id, number=1, token=caja_token, active=True))
        await session.commit()
    except Exception as exc:
        await session.rollback()
        log.error("ORPHAN pey QR id=%s: stall insert failed (%s)", qr.id, type(exc).__name__)
        raise HTTPException(
            status_code=500,
            detail="El QR se creó pero no se pudo guardar el puesto. Intenta de nuevo.",
        ) from exc
    await session.refresh(stall)
    return stall_out(stall)


@router.post("/stalls/{public_id}/owner-link", dependencies=[Depends(require_admin)])
async def renew_owner_link(
    public_id: str, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, Any]:
    """A new owner token, made like the first; the old link stops working now.

    The stall's devices (Caja links) are not touched.
    """
    stall = await session.scalar(select(Stall).where(Stall.public_id == public_id))
    if stall is None:
        raise HTTPException(status_code=404, detail="Puesto no encontrado")
    stall.owner_token = new_owner_token()
    await session.commit()
    await session.refresh(stall)
    return stall_out(stall)
