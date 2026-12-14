"""Charge a fixed amount from the Caja (SPEC 12 Part A).

POST /api/caja/{caja_token}/cobros                       a QR for exactly this amount
POST /api/caja/{caja_token}/cobros/{charge_id}/cancelar  the Caja stops showing it

Authorized by the Caja's device token exactly like the other Caja endpoints
(`stalls.device_by_token`): unknown 404, switched off or deleted 403, a stall
that cannot charge 409.

MONEY ROUTING. The QR is created by `admin.create_stall_qr`, which asks
`admin.qr_bank_account_id`, the one function that decides where a stall's QR
sends the money, for the fixed QR too: a self-registered stall's own
`bankAccountId`, none for a legacy stall, and a refusal (pey is never called)
for a self-registered stall without an account id. The check also runs here
before anything is written, so the refusal is a clean 409.

The charge row is written (and committed) before pey is called: its id goes in
the QR's metadata, and the hourly limit counts rows under a per-stall advisory
lock, so two taps cannot both pass it. If pey fails, the row is deleted (the
attempt is given back) and the Caja shows an error.

pey has no cancel: "Cancelar" only marks the row. Any payment to the QR, even
after "Cancelar" or after the countdown, is recorded and announced like every
other payment (`intake.record_payment`).
"""

import logging
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app import pey_client
from app.admin import NoBankAccount, create_stall_qr, next_num_ref, qr_bank_account_id
from app.db import session_dep
from app.models import (
    AMOUNT_CHARGE_SECONDS,
    AMOUNT_CHARGES_PER_HOUR,
    AMOUNT_MAX_CENTAVOS,
    AMOUNT_MIN_CENTAVOS,
    AmountCharge,
)
from app.owner_auth import _lock
from app.serializers import iso
from app.stalls import NOT_READY, device_by_token

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/caja")

LIMIT_WINDOW = timedelta(hours=1)

# Exact copy (SPEC 12).
ERR_AMOUNT = "Escribe un monto entre $1 y $99,999.99."
ERR_LIMIT = "Muchos códigos seguidos. Espera un momento."
# Copy chosen here (not in SPEC 12), same plain tone as the Caja.
ERR_PEY = "No pudimos crear el código. Intenta otra vez."
ERR_NOT_FOUND = "Cobro no encontrado."

# Metadata that marks the QR as an amount charge (on top of the fixed QR's).
KIND = "amount_charge"


def utc_now() -> datetime:
    return datetime.now(UTC)


class AmountChargeIn(BaseModel):
    # Checked by hand (`amount_or_422`), so any bad value gets the one message.
    amount_centavos: Any = None


def amount_or_422(value: Any) -> int:
    """Whole centavos from 100 ($1.00) to 9,999,999 ($99,999.99)."""
    if isinstance(value, bool) or not isinstance(value, int):
        raise HTTPException(status_code=422, detail=ERR_AMOUNT)
    if not AMOUNT_MIN_CENTAVOS <= value <= AMOUNT_MAX_CENTAVOS:
        raise HTTPException(status_code=422, detail=ERR_AMOUNT)
    return value


@router.post("/{caja_token}/cobros", status_code=201)
async def create_amount_charge(
    caja_token: str, payload: AmountChargeIn, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, Any]:
    device, stall = await device_by_token(session, caja_token)
    amount = amount_or_422(payload.amount_centavos)
    # Read now: the commits below expire the loaded objects (ADR-48).
    stall_id, device_id = stall.id, device.id
    public_id, name = stall.public_id, stall.name
    bank_status, bank_account_id = stall.bank_status, stall.pey_bank_account_id
    try:
        qr_bank_account_id(bank_status=bank_status, pey_bank_account_id=bank_account_id)
    except NoBankAccount:
        log.error("stall %s: self-registered without a bank account id; amount charge refused", public_id)
        raise HTTPException(status_code=409, detail=NOT_READY) from None
    await session.rollback()  # end the read transaction

    # The limit and the insert in one transaction, serialized per stall.
    await _lock(session, "amount-charges", str(stall_id))
    now = utc_now()
    recent = await session.scalar(
        select(func.count())
        .select_from(AmountCharge)
        .where(AmountCharge.stall_id == stall_id, AmountCharge.created_at > now - LIMIT_WINDOW)
    ) or 0
    if recent >= AMOUNT_CHARGES_PER_HOUR:
        await session.rollback()
        raise HTTPException(status_code=429, detail=ERR_LIMIT)
    num_ref = await next_num_ref(session)
    expires_at = now + timedelta(seconds=AMOUNT_CHARGE_SECONDS)
    charge_id = await session.scalar(
        pg_insert(AmountCharge)
        .values(
            stall_id=stall_id,
            device_id=device_id,
            amount_centavos=amount,
            created_at=now,
            expires_at=expires_at,
        )
        .returning(AmountCharge.id)
    )
    await session.commit()

    try:
        qr = await create_stall_qr(
            name=name,
            public_id=public_id,
            num_ref=num_ref,
            bank_status=bank_status,
            pey_bank_account_id=bank_account_id,
            amount_centavos=amount,
            expiration_seconds=AMOUNT_CHARGE_SECONDS,
            extra_metadata={"kind": KIND, "amount_charge_id": str(charge_id)},
        )
    except (pey_client.PeyError, NoBankAccount) as exc:
        await session.execute(delete(AmountCharge).where(AmountCharge.id == charge_id))
        await session.commit()
        log.warning("stall %s: amount charge %s: QR creation failed: %s", public_id, charge_id, exc)
        raise HTTPException(status_code=502, detail=ERR_PEY) from exc

    try:
        await session.execute(update(AmountCharge).where(AmountCharge.id == charge_id).values(pey_qr_id=qr.id))
        await session.commit()
    except Exception as exc:
        await session.rollback()
        # A payment to it still reaches the stall through the metadata's stall id.
        log.error("ORPHAN pey QR id=%s: amount charge %s not updated (%s)", qr.id, charge_id, type(exc).__name__)
        raise HTTPException(status_code=500, detail=ERR_PEY) from exc
    log.info("stall %s: amount charge %s created (QR %s)", public_id, charge_id, qr.id)
    return {
        "id": charge_id,
        "amount_centavos": amount,
        "qr_string": qr.qr_string,
        "expires_at": iso(expires_at),
        "server_now": iso(utc_now()),
    }


@router.post("/{caja_token}/cobros/{charge_id}/cancelar")
async def cancel_amount_charge(
    caja_token: str, charge_id: int, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, Any]:
    """Local only: pey has no cancel, so the QR stays payable until it expires
    there, and a payment to it is still recorded and announced."""
    _, stall = await device_by_token(session, caja_token)
    stall_id = stall.id
    found = await session.scalar(
        select(AmountCharge.id).where(AmountCharge.id == charge_id, AmountCharge.stall_id == stall_id)
    )
    if found is None:
        raise HTTPException(status_code=404, detail=ERR_NOT_FOUND)
    await session.execute(
        update(AmountCharge)
        .where(AmountCharge.id == charge_id, AmountCharge.cancelled_at.is_(None))
        .values(cancelled_at=utc_now())
    )
    await session.commit()
    return {"cancelled": True}
