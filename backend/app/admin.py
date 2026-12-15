"""Admin API: create and list stalls, renew an owner link, link an owner's phone,
cut off an owner's sessions, unblock an owner's login codes.

Protected by the X-Admin-Token header.
"""

import logging
import re
import secrets
import unicodedata
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app import pey_client
from app.config import get_settings
from app.db import session_dep
from app.models import BANK_LEGACY, Device, LoginCodeRequest, Owner, OwnerSession, Stall, stall_numref_seq
from app.phones import mask, national, normalize_mx_phone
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


def stall_out(stall: Stall, owner_phone: str | None = None) -> dict[str, Any]:
    """Absolute URLs (from APP_BASE_URL) for sharing, plus the bare paths.

    The admin screen builds its links from the paths and its own origin, so the
    links work on whatever host and port the admin is open on (dev, e2e, Fly).
    """
    settings = get_settings()
    base = settings.app_base_url.rstrip("/")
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
        # SPEC 09: the 10 digits of the owner's phone, or null (the owner link works).
        "owner_phone": national(owner_phone) if owner_phone else None,
        # The demo stall is never linked to a phone; the admin hides the field.
        "is_demo": bool(settings.demo_stall_public_id) and stall.public_id == settings.demo_stall_public_id,
        # SPEC 10: the bank account. pey's errorMessage is for the admin only.
        "bank_status": stall.bank_status or BANK_LEGACY,
        "bank_error_message": stall.bank_error_message,
        "bank_name": stall.bank_name,
        "clabe_last4": stall.clabe_last4,
        "has_qr": bool(stall.qr_string),
    }


def new_owner_token() -> str:
    """128 random bits, URL-safe (ADR-13)."""
    return secrets.token_urlsafe(16)


class NewStall(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    account_holder_name: str | None = Field(default=None, max_length=120)


@router.get("/stalls", dependencies=[Depends(require_admin)])
async def list_stalls(session: Annotated[AsyncSession, Depends(session_dep)]) -> list[dict[str, Any]]:
    rows = (
        await session.execute(
            select(Stall, Owner.phone_e164).outerjoin(Owner, Owner.id == Stall.owner_id).order_by(Stall.id.desc())
        )
    ).all()
    return [stall_out(stall, phone) for stall, phone in rows]


STALL_NAME_REQUIRED = "Escribe el nombre del puesto."
STALL_NAME_MAX = 80


def clean_stall_name(raw: str) -> str:
    """The stall name rule shared by the admin and self-signup (SPEC 10): 1 to 80
    characters once trimmed."""
    name = (raw or "").strip()
    if not name or len(name) > STALL_NAME_MAX:
        raise HTTPException(status_code=422, detail=STALL_NAME_REQUIRED)
    return name


async def next_num_ref(session: AsyncSession) -> str:
    return num_ref_from_sequence(await session.scalar(select(stall_numref_seq.next_value())))


class NoBankAccount(Exception):
    """A self-registered stall without its pey bank account id: no QR may be made."""


def qr_bank_account_id(*, bank_status: str | None, pey_bank_account_id: str | None) -> str | None:
    """Where a stall's QR sends the money. The one place this is decided, for the
    fixed QR and for amount charges (SPEC 10, SPEC 12):

    - "legacy" (created before stage 10 or by the admin): None, so pey uses the
      API key's default account, as always;
    - any other status (self-registered): the stall's own registered account. If
      it has none, NoBankAccount: never fall back to the default account.
    """
    if (bank_status or BANK_LEGACY) == BANK_LEGACY:
        return None
    if not pey_bank_account_id:
        raise NoBankAccount
    return pey_bank_account_id


async def create_stall_qr(
    *,
    name: str,
    public_id: str,
    num_ref: str,
    bank_status: str | None,
    pey_bank_account_id: str | None,
    amount_centavos: int = 0,
    expiration_seconds: int = 0,
    extra_metadata: dict[str, str] | None = None,
) -> pey_client.CreatedQr:
    """A QR for the stall, routed by `qr_bank_account_id`. By default the stall's
    reusable, open-amount, non-expiring QR; with an amount and an expiration, an
    amount charge's QR (SPEC 12), with the same concept and metadata plus
    `extra_metadata`. Raises NoBankAccount before calling pey."""
    bank_account_id = qr_bank_account_id(bank_status=bank_status, pey_bank_account_id=pey_bank_account_id)
    # The fixed QR's call is unchanged: amount and expiration only when set.
    exact: dict[str, int] = {}
    if amount_centavos:
        exact = {"amount_centavos": amount_centavos, "expiration_seconds": expiration_seconds}
    return await pey_client.create_codi_qr(
        concept=concept_for(name),
        num_ref=num_ref,
        metadata={"stall_id": public_id, **(extra_metadata or {})},
        bank_account_id=bank_account_id,
        **exact,
    )


def new_public_id() -> str:
    return secrets.token_urlsafe(6)  # 8 URL-safe characters


def new_caja_token() -> str:
    return secrets.token_urlsafe(16)  # 128 random bits; device 1's token


@router.post("/stalls", status_code=201, dependencies=[Depends(require_admin)])
async def create_stall(
    payload: NewStall, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, Any]:
    name = clean_stall_name(payload.name)
    holder = (payload.account_holder_name or "").strip() or None

    public_id = new_public_id()
    caja_token = new_caja_token()
    owner_token = new_owner_token()
    num_ref = await next_num_ref(session)
    await session.rollback()  # end the read transaction; nothing persisted yet

    # 1. Create the QR first; persist nothing unless pey succeeds.
    try:
        qr = await create_stall_qr(
            name=name, public_id=public_id, num_ref=num_ref, bank_status=BANK_LEGACY, pey_bank_account_id=None
        )
    except pey_client.PeyError as exc:
        log.warning("pey QR creation failed: %s", exc)
        raise HTTPException(
            status_code=502,
            detail="No se pudo crear el código QR con el banco. No se guardó nada; intenta de nuevo.",
        ) from exc

    # 2. Persist the stall and its device 1 (its first Caja link), in one transaction.
    # Admin-created stalls charge through the API key's default account: "legacy".
    stall = Stall(
        public_id=public_id,
        caja_token=caja_token,
        owner_token=owner_token,
        name=name,
        account_holder_name=holder,
        pey_qr_id=qr.id,
        qr_string=qr.qr_string,
        bank_status=BANK_LEGACY,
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
    return stall_out(stall, await _owner_phone(session, stall))


async def _owner_phone(session: AsyncSession, stall: Stall) -> str | None:
    if stall.owner_id is None:
        return None
    return await session.scalar(select(Owner.phone_e164).where(Owner.id == stall.owner_id))


class OwnerPhone(BaseModel):
    phone: str


PHONE_INVALID = "Escribe el número de 10 dígitos."
DEMO_NOT_LINKABLE = "El puesto de demostración no se liga a un celular."


@router.put("/stalls/{public_id}/owner-phone", dependencies=[Depends(require_admin)])
async def link_owner_phone(
    public_id: str, payload: OwnerPhone, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, Any]:
    """"Celular del dueño" → Guardar (SPEC 09): create the owner if the phone is
    new, then link the stall. From now on its owner link answers 410."""
    phone = normalize_mx_phone(payload.phone)
    if phone is None:
        raise HTTPException(status_code=422, detail=PHONE_INVALID)
    stall = await session.scalar(select(Stall).where(Stall.public_id == public_id).with_for_update())
    if stall is None:
        raise HTTPException(status_code=404, detail="Puesto no encontrado")
    demo = get_settings().demo_stall_public_id
    if demo and stall.public_id == demo:
        raise HTTPException(status_code=409, detail=DEMO_NOT_LINKABLE)
    owner = await session.scalar(select(Owner).where(Owner.phone_e164 == phone))
    if owner is None:
        owner = Owner(phone_e164=phone)
        session.add(owner)
        await session.flush()
    stall.owner_id = owner.id
    await session.commit()
    await session.refresh(stall)
    log.info("stall %s linked to owner phone %s", stall.public_id, mask(phone))
    return stall_out(stall, phone)


async def revoke_owner_sessions(session: AsyncSession, owner_id: int) -> int:
    """Revoke every live session of this owner (all their phones); the count."""
    result = await session.execute(
        update(OwnerSession)
        .where(OwnerSession.owner_id == owner_id, OwnerSession.revoked_at.is_(None))
        .values(revoked_at=datetime.now(UTC))
    )
    return result.rowcount or 0


@router.delete("/stalls/{public_id}/owner-phone", dependencies=[Depends(require_admin)])
async def unlink_owner_phone(
    public_id: str, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, Any]:
    """"Quitar celular": unlink the stall and give it a new owner link, which
    works again; any link handed out before stays dead. Every session of the
    owner it had is revoked, on all their phones and all their stalls."""
    stall = await session.scalar(select(Stall).where(Stall.public_id == public_id).with_for_update())
    if stall is None:
        raise HTTPException(status_code=404, detail="Puesto no encontrado")
    revoked = await revoke_owner_sessions(session, stall.owner_id) if stall.owner_id is not None else 0
    stall.owner_id = None
    stall.owner_token = new_owner_token()
    await session.commit()
    await session.refresh(stall)
    log.info("stall %s unlinked from its owner phone; %d sessions revoked", stall.public_id, revoked)
    return stall_out(stall)


NO_OWNER = "Este puesto no tiene celular del dueño."


@router.post("/stalls/{public_id}/owner-sessions/revoke", dependencies=[Depends(require_admin)])
async def revoke_stall_owner_sessions(
    public_id: str, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, Any]:
    """"Cerrar sesión en todos sus celulares" (lost phone): revoke every session
    of this stall's owner. The phone stays linked; the owner logs in again."""
    stall = await session.scalar(select(Stall).where(Stall.public_id == public_id))
    if stall is None:
        raise HTTPException(status_code=404, detail="Puesto no encontrado")
    if stall.owner_id is None:
        raise HTTPException(status_code=409, detail=NO_OWNER)
    revoked = await revoke_owner_sessions(session, stall.owner_id)
    await session.commit()
    log.info("stall %s: %d owner sessions revoked by admin", stall.public_id, revoked)
    return {"revoked": revoked}


@router.post("/stalls/{public_id}/login-codes/unblock", dependencies=[Depends(require_admin)])
async def unblock_owner_login_codes(
    public_id: str, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, Any]:
    """"Desbloquear códigos" (ADR-54): forget the code requests of this stall's
    owner phone and its code checks, so the owner can ask for a code at once.
    Those rows also counted toward the global daily cap; they stop counting."""
    # Imported here: app.owner_auth imports this module (client_ip).
    from app.owner_auth import check_limiter

    stall = await session.scalar(select(Stall).where(Stall.public_id == public_id))
    if stall is None:
        raise HTTPException(status_code=404, detail="Puesto no encontrado")
    phone = await _owner_phone(session, stall)
    if phone is None:
        raise HTTPException(status_code=409, detail=NO_OWNER)
    result = await session.execute(delete(LoginCodeRequest).where(LoginCodeRequest.phone_e164 == phone))
    await session.commit()
    check_limiter.forget(phone)
    deleted = result.rowcount or 0
    log.info("stall %s: login codes unblocked for %s (%d requests deleted)", stall.public_id, mask(phone), deleted)
    return {"deleted": deleted}
