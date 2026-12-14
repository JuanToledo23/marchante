"""Self-service signup and the merchant's bank account (SPEC 10).

POST /api/mi-puesto                          "Crea tu puesto": a new stall for the logged-in owner
POST /api/mi-puesto/{public_id}/cuenta       "Tu cuenta para recibir": register the CLABE with pey
POST /api/mi-puesto/{public_id}/cartel       the owner opened the cartel (checklist)

Every endpoint goes through the stage 9 session and ownership check
(`stall_for_owner_request`) and the Origin check.

A self-registered stall starts with bank status "none" and no QR. Its bank
account status is kept in sync with pey three ways: the `bank.account.updated`
webhook, the recovery loop, and the owner opening the page (at most once a
minute). All three only ever call `refresh_bank_status`, which asks pey
(GET /bank-account/{id}) and never trusts a webhook payload. When pey says
ACTIVE, `apply_bank_status` creates the stall's QR (with `bankAccountId`) and
its Caja 1, under the stall's row lock, so concurrent triggers create one QR.

"legacy" stalls (created before stage 10 or by the admin) are never touched.

The full CLABE exists only inside `submit_bank_account`, in memory: it goes to
pey and is dropped. The row keeps its last 4 digits; logs see `clabe.mask`.
"""

import logging
import time
from collections import deque
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from threading import Lock
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app import clabe as clabe_rules
from app import pey_client
from app.admin import clean_stall_name, create_stall_qr, new_caja_token, new_owner_token, new_public_id, next_num_ref
from app.db import get_sessionmaker, session_dep
from app.models import (
    BANK_ACTIVE,
    BANK_ERROR,
    BANK_IN_REVIEW,
    BANK_LEGACY,
    BANK_NONE,
    BANK_PENDING,
    BANK_PROCESSING,
    Device,
    Payment,
    Stall,
    can_charge,
)
from app.owner_auth import ERR_NO_SESSION, _lock, owner_from_cookie, require_same_origin, stall_for_owner_request

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/mi-puesto")

# Limits (SPEC 10 sections 2 and 3).
STALLS_PER_OWNER = 3
NEW_STALLS_WINDOW = timedelta(hours=24)
SUBMISSIONS_PER_STALL = 3
SUBMISSIONS_WINDOW_SECONDS = 24 * 60 * 60
# The owner's page asks pey again only when the last check is older than this.
OWNER_CHECK_EVERY = timedelta(seconds=60)
OWNER_CHECK_TIMEOUT_SECONDS = 5.0
# The recovery loop: at most this many stalls per pass, oldest check first, and
# only those not checked for this long (the webhook and the owner page are the
# fast paths; this is the safety net).
LOOP_CHECKS_PER_PASS = 20
LOOP_CHECK_EVERY = timedelta(minutes=10)
HOLDER_MAX = 120

# The authorization text the owner ticks. Bump the version when the words change.
CONSENT_VERSION = "2026-12-14"
CONSENT_TEXT = (
    "Autorizo a Marchante a registrar esta cuenta para recibir cobros con CoDi. "
    "El dinero llega directo a mi cuenta; Marchante no lo toca."
)

# Exact copy (SPEC 10).
ERR_STALL_LIMIT = "Por ahora no puedes crear más puestos. Si necesitas ayuda, toca Ayuda."
NOT_READY = "Tu puesto todavía no puede cobrar."
# Copy chosen here (not in SPEC 10), same plain tone.
ERR_HOLDER = "Escribe el nombre del titular, como aparece en tu banco."
ERR_CONSENT = "Para registrar tu cuenta, marca la casilla de autorización."
ERR_ALREADY = "Tu cuenta ya está registrada."
ERR_SUBMISSIONS = "Ya intentaste 3 veces hoy. Intenta otra vez mañana o toca Ayuda."
ERR_PEY = "No pudimos registrar tu cuenta. Intenta otra vez en un momento."


def utc_now() -> datetime:
    return datetime.now(UTC)


# --- Submission limiter ------------------------------------------------------------


class SubmissionLimiter:
    """Bank account submissions per stall in a sliding 24 h window, in process
    memory, like `owner_auth.CheckLimiter` (one machine, one process, ADR-8).
    A restart forgets the counts; pey keeps its own rate limits."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self.clock = clock
        self._seen: dict[int, deque[float]] = {}
        self._lock = Lock()

    def allow(self, stall_id: int) -> bool:
        now = self.clock()
        with self._lock:
            window = self._seen.setdefault(stall_id, deque())
            while window and window[0] <= now - SUBMISSIONS_WINDOW_SECONDS:
                window.popleft()
            if len(window) >= SUBMISSIONS_PER_STALL:
                return False
            window.append(now)
            return True

    def reset(self) -> None:
        with self._lock:
            self._seen.clear()


submission_limiter = SubmissionLimiter()


# --- What the owner sees -------------------------------------------------------------


def bank_status(stall: Stall) -> str:
    return stall.bank_status or BANK_LEGACY


def bank_out(stall: Stall) -> dict[str, Any]:
    """The owner's view of the account: never a full CLABE, never pey's errorMessage."""
    status = bank_status(stall)
    if status == BANK_LEGACY:
        return {"status": status}
    return {
        "status": status,
        "holder_name": stall.account_holder_name,
        "clabe_last4": stall.clabe_last4,
        "bank_name": stall.bank_name,
    }


async def checklist_out(session: AsyncSession, stall: Stall) -> dict[str, bool] | None:
    """"Para empezar" (SPEC 10 section 5), for self-registered stalls only."""
    if bank_status(stall) == BANK_LEGACY:
        return None
    paid = await session.scalar(select(Payment.id).where(Payment.stall_id == stall.id).limit(1))
    devices = await session.scalar(
        select(func.count()).select_from(Device).where(Device.stall_id == stall.id, Device.deleted_at.is_(None))
    )
    return {
        "account": bank_status(stall) == BANK_ACTIVE,
        "first_payment": paid is not None,
        "cartel": stall.cartel_opened_at is not None,
        "pilon": stall.pilon_saved_at is not None,
        # Caja 1 comes with activation; this row is about a worker's phone.
        "workers": (devices or 0) >= 2,
    }


async def owner_extras(session: AsyncSession, stall: Stall) -> dict[str, Any]:
    """Added to GET /api/mi-puesto/{public_id} and the owner link's GET."""
    return {
        "public_id": stall.public_id,
        "can_charge": can_charge(stall),
        "bank": bank_out(stall),
        "checklist": await checklist_out(session, stall),
    }


# --- Status sync ------------------------------------------------------------------------


async def apply_bank_status(stall_id: int, account: pey_client.BankAccountStatus) -> str | None:
    """Store what pey answered for the stall's account; on ACTIVE, create the QR and
    Caja 1. Idempotent and safe to run concurrently: everything happens under the
    stall's row lock, and only a stall still in review moves. Returns the status.
    """
    async with get_sessionmaker()() as session, session.begin():
        stall = await session.scalar(select(Stall).where(Stall.id == stall_id).with_for_update())
        if stall is None or stall.pey_bank_account_id != account.id:
            return None
        if bank_status(stall) not in BANK_IN_REVIEW:
            return bank_status(stall)
        now = utc_now()
        stall.bank_checked_at = now
        if account.codi_status == "PENDING":
            stall.bank_status = BANK_PENDING
        elif account.codi_status == "PROCESSING":
            stall.bank_status = BANK_PROCESSING
        elif account.codi_status == "ERROR":
            stall.bank_status = BANK_ERROR
            stall.bank_error_message = account.error_message or "ERROR"
            log.info("stall %s: bank account registration failed", stall.public_id)
        elif account.codi_status == "ACTIVE":
            if stall.pey_qr_id is None:
                try:
                    qr = await create_stall_qr(
                        name=stall.name,
                        public_id=stall.public_id,
                        num_ref=await next_num_ref(session),
                        bank_account_id=account.id,
                    )
                except pey_client.PeyError as exc:
                    # Stays in review: the next trigger tries again.
                    log.warning("stall %s: account ACTIVE but QR creation failed: %s", stall.public_id, exc)
                    return bank_status(stall)
                stall.pey_qr_id = qr.id
                stall.qr_string = qr.qr_string
                has_device = await session.scalar(select(Device.id).where(Device.stall_id == stall.id).limit(1))
                if has_device is None:
                    session.add(Device(stall_id=stall.id, number=1, token=stall.caja_token, active=True))
                log.info("stall %s: bank account ACTIVE, QR %s created", stall.public_id, qr.id)
            stall.bank_status = BANK_ACTIVE
            stall.bank_activated_at = now
            stall.bank_error_message = None
        return bank_status(stall)


async def refresh_bank_status(stall_id: int, *, timeout_seconds: float = 15.0) -> str | None:
    """Ask pey for the stall's account and apply the answer. Never for legacy
    stalls or stalls not in review. Raises PeyError (PeyRateLimited on 429)."""
    async with get_sessionmaker()() as session:
        row = (
            await session.execute(select(Stall.bank_status, Stall.pey_bank_account_id).where(Stall.id == stall_id))
        ).first()
    if row is None or row.bank_status not in BANK_IN_REVIEW or not row.pey_bank_account_id:
        return None
    account = await pey_client.get_bank_account(row.pey_bank_account_id, timeout_seconds=timeout_seconds)
    return await apply_bank_status(stall_id, account)


async def mark_check_attempt(stall_id: int) -> None:
    """Record a failed check's time, so the throttles count it like a success."""
    async with get_sessionmaker()() as session, session.begin():
        await session.execute(
            update(Stall)
            .where(Stall.id == stall_id, Stall.bank_status.in_(BANK_IN_REVIEW))
            .values(bank_checked_at=utc_now())
        )


async def refresh_for_owner(session: AsyncSession, stall: Stall) -> None:
    """The owner opened the page: ask pey if the last check (or failed attempt)
    is over a minute old."""
    if bank_status(stall) not in BANK_IN_REVIEW:
        return
    if stall.bank_checked_at is not None and utc_now() - stall.bank_checked_at < OWNER_CHECK_EVERY:
        return
    try:
        await refresh_bank_status(stall.id, timeout_seconds=OWNER_CHECK_TIMEOUT_SECONDS)
    except pey_client.PeyError as exc:
        log.info("stall %s: bank status check skipped (%s)", stall.public_id, exc)
        await mark_check_attempt(stall.id)
    await session.refresh(stall)


async def refresh_pending_bank_accounts() -> int:
    """For the recovery loop: up to LOOP_CHECKS_PER_PASS stalls in review not
    checked for LOOP_CHECK_EVERY, oldest check first. Stops at a pey rate limit."""
    async with get_sessionmaker()() as session:
        ids = (
            await session.scalars(
                select(Stall.id)
                .where(
                    Stall.bank_status.in_(BANK_IN_REVIEW),
                    Stall.pey_bank_account_id.is_not(None),
                    (Stall.bank_checked_at.is_(None)) | (Stall.bank_checked_at < utc_now() - LOOP_CHECK_EVERY),
                )
                .order_by(Stall.bank_checked_at.asc().nulls_first(), Stall.id)
                .limit(LOOP_CHECKS_PER_PASS)
            )
        ).all()
    checked = 0
    for stall_id in ids:
        try:
            await refresh_bank_status(stall_id)
            checked += 1
        except pey_client.PeyRateLimited:
            log.warning("bank status check: pey rate limit reached; stopping this pass")
            break
        except pey_client.PeyError as exc:
            log.warning("bank status check: stall %s failed (%s)", stall_id, exc)
            # Moves it to the back of the queue: a stall that keeps failing
            # cannot hold one of the 20 places on every pass.
            await mark_check_attempt(stall_id)
    return checked


async def refresh_by_account_id(account_id: str) -> str | None:
    """For the webhook: the stall that holds this pey account id, if any."""
    async with get_sessionmaker()() as session:
        stall_id = await session.scalar(select(Stall.id).where(Stall.pey_bank_account_id == account_id))
    if stall_id is None:
        return None
    return await refresh_bank_status(stall_id)


# --- Endpoints ---------------------------------------------------------------------------


class NewOwnStall(BaseModel):
    name: str


@router.post("", status_code=201, dependencies=[Depends(require_same_origin)])
async def create_own_stall(
    payload: NewOwnStall, request: Request, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, Any]:
    owner = await owner_from_cookie(request, session)
    if owner is None:
        raise HTTPException(status_code=401, detail=ERR_NO_SESSION)
    name = clean_stall_name(payload.name)
    # Serialized per owner, so two taps cannot both pass the limits.
    await _lock(session, "owner-stalls", str(owner.id))
    owned = await session.scalar(select(func.count()).select_from(Stall).where(Stall.owner_id == owner.id)) or 0
    recent = await session.scalar(
        select(func.count())
        .select_from(Stall)
        .where(Stall.owner_id == owner.id, Stall.created_at > utc_now() - NEW_STALLS_WINDOW)
    ) or 0
    if owned >= STALLS_PER_OWNER or recent >= 1:
        await session.rollback()
        raise HTTPException(status_code=409, detail=ERR_STALL_LIMIT)
    stall = Stall(
        public_id=new_public_id(),
        caja_token=new_caja_token(),
        owner_token=new_owner_token(),
        name=name,
        owner_id=owner.id,
        bank_status=BANK_NONE,
    )
    session.add(stall)
    await session.commit()
    log.info("owner %s created stall %s", owner.id, stall.public_id)
    return {"public_id": stall.public_id, "name": stall.name}


class BankAccountForm(BaseModel):
    holder_name: str
    clabe: str
    consent: bool


@router.post("/{public_id}/cuenta")
async def submit_bank_account(
    public_id: str,
    payload: BankAccountForm,
    request: Request,
    session: Annotated[AsyncSession, Depends(session_dep)],
) -> dict[str, Any]:
    stall = await stall_for_owner_request(request, session, public_id)
    holder = " ".join(payload.holder_name.split())
    if not holder or len(holder) > HOLDER_MAX:
        raise HTTPException(status_code=422, detail=ERR_HOLDER)
    error = clabe_rules.clabe_error(payload.clabe)
    if error:
        raise HTTPException(status_code=422, detail=error)
    if payload.consent is not True:
        raise HTTPException(status_code=422, detail=ERR_CONSENT)
    digits = clabe_rules.clabe_digits(payload.clabe)

    # One submission at a time per stall; the transaction holds only this
    # advisory lock (no row lock) while pey answers.
    await _lock(session, "bank-submit", stall.public_id)
    await session.refresh(stall)
    if bank_status(stall) not in (BANK_NONE, BANK_ERROR):
        await session.rollback()
        raise HTTPException(status_code=409, detail=ERR_ALREADY)
    if not submission_limiter.allow(stall.id):
        await session.rollback()
        raise HTTPException(status_code=429, detail=ERR_SUBMISSIONS)

    try:
        account = await pey_client.register_bank_account(alias=stall.name, name=holder, clabe=digits, entity="PERSON")
    except pey_client.PeyInvalidClabe as exc:
        await session.rollback()
        log.info("stall %s: pey refused CLABE %s", stall.public_id, clabe_rules.mask(digits))
        raise HTTPException(status_code=422, detail=clabe_rules.ERR_CLABE_INVALID) from exc
    except pey_client.PeyError as exc:
        await session.rollback()
        log.warning("stall %s: bank account registration failed: %s", stall.public_id, exc)
        raise HTTPException(status_code=502, detail=ERR_PEY) from exc

    now = utc_now()
    stall.pey_bank_account_id = account.id
    stall.account_holder_name = holder
    stall.clabe_last4 = clabe_rules.last4(digits)
    stall.bank_name = clabe_rules.bank_for_clabe(digits)
    stall.bank_submitted_at = now
    stall.bank_checked_at = now
    stall.bank_consent_at = now
    stall.bank_consent_version = CONSENT_VERSION
    stall.bank_activated_at = None
    if account.codi_status == "ERROR":
        stall.bank_status = BANK_ERROR
        stall.bank_error_message = account.error_message or "ERROR"
    else:
        # ACTIVE goes through `apply_bank_status` below, which creates the QR.
        stall.bank_status = BANK_PENDING if account.codi_status == "PENDING" else BANK_PROCESSING
        stall.bank_error_message = None
    await session.commit()
    log.info(
        "stall %s: bank account %s registered (CLABE %s), %s",
        stall.public_id,
        account.id,
        clabe_rules.mask(digits),
        account.codi_status,
    )
    if account.codi_status == "ACTIVE":
        await apply_bank_status(stall.id, account)
    await session.refresh(stall)
    return {"bank": bank_out(stall), "can_charge": can_charge(stall)}


@router.post("/{public_id}/cartel")
async def cartel_opened(
    public_id: str, request: Request, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, bool]:
    """Checklist row "Tu cartel": the owner opened it from the owner page."""
    stall = await stall_for_owner_request(request, session, public_id)
    if not can_charge(stall):
        raise HTTPException(status_code=409, detail=NOT_READY)
    if stall.cartel_opened_at is None:
        stall.cartel_opened_at = utc_now()
        await session.commit()
    return {"ok": True}
