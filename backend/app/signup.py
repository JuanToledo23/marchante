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

A rollback expires every object the session loaded (whatever
`expire_on_commit` says), and reading an expired attribute in async code is a
synchronous lazy load that fails with MissingGreenlet. So every value needed
after a commit or rollback is read into a local first, and error branches use
only those locals.
"""

import logging
import re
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
from app.banks import is_codi_participant
from app.admin import NoBankAccount, clean_stall_name, create_stall_qr, new_caja_token, new_owner_token, new_public_id, next_num_ref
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
# After pey refuses an account (ADR-48).
ERR_REFUSED_NO_CODI = (
    "pey no aceptó tu cuenta de {bank} porque ese banco todavía no tiene CoDi. Usa una cuenta de otro banco."
)
ERR_REFUSED = "pey no aceptó esta cuenta. Prueba con una cuenta de otro banco o toca Ayuda."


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

    def refund(self, stall_id: int) -> None:
        """Give back the last submission: pey failed on its side (not a refusal)."""
        with self._lock:
            window = self._seen.get(stall_id)
            if window:
                window.pop()

    def reset(self) -> None:
        with self._lock:
            self._seen.clear()


submission_limiter = SubmissionLimiter()


# --- pey refusals ---------------------------------------------------------------------

# pey's text says the bank (not the CLABE) is the problem: it names CoDi, or a
# bank/institution together with a negation ("not enabled", "no participa").
_BANK_WORDS = re.compile(r"codi|\bbank|\bbanco|instituci|participa", re.IGNORECASE)
_NEGATION = re.compile(
    r"\bnot?\b|\bsin\b|unsupported|disabled|deshabilitad|inactiv|unavailable|no disponible", re.IGNORECASE
)
# pey's text says the CLABE itself is malformed.
_CLABE_INVALID_WORDS = re.compile(
    r"check ?digit|d[ií]gito (de )?(control|verificador)|invalid clabe|clabe (is )?invalid|clabe (no v[aá]lida|"
    r"inv[aá]lida|incorrecta)|invalid format|formato",
    re.IGNORECASE,
)


def _pey_text(refusal: pey_client.PeyRefused) -> str:
    return f"{refusal.error_code or ''} {refusal.error_message or ''}".replace("_", " ")


def pey_says_bank_without_codi(refusal: pey_client.PeyRefused) -> bool:
    text = _pey_text(refusal)
    return bool(_BANK_WORDS.search(text) and _NEGATION.search(text)) or "CODI" in (refusal.error_code or "").upper()


def pey_says_clabe_invalid(refusal: pey_client.PeyRefused) -> bool:
    # pey's message only: the INVALID_CLABE code alone also covers "bank without
    # CoDi" (SPEC 10), so it is not a clear statement about the digits.
    text = (refusal.error_message or "").replace("_", " ")
    return bool(_CLABE_INVALID_WORDS.search(text)) and not pey_says_bank_without_codi(refusal)


def refusal_message(digits: str, refusal: pey_client.PeyRefused) -> str:
    """What the owner reads after pey refuses an account (ADR-48).

    "Esa CLABE no es correcta" only when pey clearly says the CLABE is invalid
    AND our own check would reject it too (it never blames the owner's typing
    on pey's word alone). A known bank outside Banxico's CoDi table, or pey
    saying the bank has no CoDi, names the bank. Anything else: try another bank.
    """
    if pey_says_clabe_invalid(refusal) and clabe_rules.clabe_error(digits) is not None:
        return clabe_rules.ERR_CLABE_INVALID
    bank = clabe_rules.bank_for_clabe(digits)
    if bank and (is_codi_participant(digits[:3]) is False or pey_says_bank_without_codi(refusal)):
        return ERR_REFUSED_NO_CODI.format(bank=bank)
    return ERR_REFUSED


def refusal_note(refusal: pey_client.PeyRefused) -> str:
    """Stored on the stall for /admin: pey's status, code and redacted message."""
    note = f"pey rechazó la cuenta: HTTP {refusal.http_status} {refusal.error_code or 'sin código'}"
    if refusal.error_message:
        note += f": {refusal.error_message}"
    return note[:500]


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
        public_id = stall.public_id
        now = utc_now()
        stall.bank_checked_at = now
        if account.codi_status == "PENDING":
            stall.bank_status = BANK_PENDING
        elif account.codi_status == "PROCESSING":
            stall.bank_status = BANK_PROCESSING
        elif account.codi_status == "ERROR":
            stall.bank_status = BANK_ERROR
            stall.bank_error_message = account.error_message or "ERROR"
            log.info("stall %s: bank account registration failed", public_id)
        elif account.codi_status == "ACTIVE":
            if stall.pey_qr_id is None:
                try:
                    # Routed by the stall's own account (checked equal to
                    # `account.id` above), never the default one.
                    qr = await create_stall_qr(
                        name=stall.name,
                        public_id=public_id,
                        num_ref=await next_num_ref(session),
                        bank_status=stall.bank_status,
                        pey_bank_account_id=stall.pey_bank_account_id,
                    )
                except (pey_client.PeyError, NoBankAccount) as exc:
                    # Stays in review: the next trigger tries again.
                    log.warning("stall %s: account ACTIVE but QR creation failed: %s", public_id, exc)
                    return bank_status(stall)
                stall.pey_qr_id = qr.id
                stall.qr_string = qr.qr_string
                has_device = await session.scalar(select(Device.id).where(Device.stall_id == stall.id).limit(1))
                if has_device is None:
                    session.add(Device(stall_id=stall.id, number=1, token=stall.caja_token, active=True))
                log.info("stall %s: bank account ACTIVE, QR %s created", public_id, qr.id)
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
    stall_id, public_id = stall.id, stall.public_id
    try:
        await refresh_bank_status(stall_id, timeout_seconds=OWNER_CHECK_TIMEOUT_SECONDS)
    except pey_client.PeyError as exc:
        log.info("stall %s: bank status check skipped (%s)", public_id, exc)
        await mark_check_attempt(stall_id)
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
    owner_id = owner.id
    name = clean_stall_name(payload.name)
    # Serialized per owner, so two taps cannot both pass the limits.
    await _lock(session, "owner-stalls", str(owner_id))
    owned = await session.scalar(select(func.count()).select_from(Stall).where(Stall.owner_id == owner_id)) or 0
    recent = await session.scalar(
        select(func.count())
        .select_from(Stall)
        .where(Stall.owner_id == owner_id, Stall.created_at > utc_now() - NEW_STALLS_WINDOW)
    ) or 0
    if owned >= STALLS_PER_OWNER or recent >= 1:
        await session.rollback()
        raise HTTPException(status_code=409, detail=ERR_STALL_LIMIT)
    public_id = new_public_id()
    session.add(
        Stall(
            public_id=public_id,
            caja_token=new_caja_token(),
            owner_token=new_owner_token(),
            name=name,
            owner_id=owner_id,
            bank_status=BANK_NONE,
        )
    )
    await session.commit()
    log.info("owner %s created stall %s", owner_id, public_id)
    return {"public_id": public_id, "name": name}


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
    # Read now: the error branches below run after a rollback, which expires `stall`.
    stall_id, stall_name = stall.id, stall.name
    holder = " ".join(payload.holder_name.split())
    if not holder or len(holder) > HOLDER_MAX:
        raise HTTPException(status_code=422, detail=ERR_HOLDER)
    error = clabe_rules.clabe_error(payload.clabe)
    if error:
        raise HTTPException(status_code=422, detail=error)
    if payload.consent is not True:
        raise HTTPException(status_code=422, detail=ERR_CONSENT)
    digits = clabe_rules.clabe_digits(payload.clabe)
    masked = clabe_rules.mask(digits)

    # One submission at a time per stall; the transaction holds only this
    # advisory lock (no row lock) while pey answers.
    await _lock(session, "bank-submit", public_id)
    await session.refresh(stall)
    status = bank_status(stall)
    if status not in (BANK_NONE, BANK_ERROR):
        # A retry of a submission pey already accepted (the answer was lost, or
        # the app crashed after saving it): answer with what is stored, without
        # calling pey or using up an attempt.
        same = (
            stall.clabe_last4 == clabe_rules.last4(digits)
            and stall.bank_name == clabe_rules.bank_for_clabe(digits)
            and stall.account_holder_name == holder
        )
        answer = {"bank": bank_out(stall), "can_charge": can_charge(stall)}
        await session.rollback()
        if same and (status in BANK_IN_REVIEW or status == BANK_ACTIVE):
            return answer
        raise HTTPException(status_code=409, detail=ERR_ALREADY)
    if not submission_limiter.allow(stall_id):
        await session.rollback()
        raise HTTPException(status_code=429, detail=ERR_SUBMISSIONS)

    try:
        account = await pey_client.register_bank_account(alias=stall_name, name=holder, clabe=digits, entity="PERSON")
    except pey_client.PeyRefused as exc:
        # Counts as an attempt (ADR-48). The status is not touched ("none" stays
        # "none", "error" stays "error"): the owner can try another CLABE.
        log.info(
            "stall %s: pey refused the account (CLABE %s): HTTP %s, code %s, message %s",
            public_id,
            masked,
            exc.http_status,
            exc.error_code or "-",
            exc.error_message or "-",
        )
        await session.execute(update(Stall).where(Stall.id == stall_id).values(bank_error_message=refusal_note(exc)))
        await session.commit()
        raise HTTPException(status_code=422, detail=refusal_message(digits, exc)) from exc
    except pey_client.PeyError as exc:
        # pey's side failed (5xx, timeout, rate limit): not the owner's attempt.
        await session.rollback()
        submission_limiter.refund(stall_id)
        log.warning("stall %s: bank account registration failed: %s", public_id, exc)
        raise HTTPException(status_code=502, detail=ERR_PEY) from exc

    # pey accepted: its account id and status are saved and committed first, in
    # one statement, before anything else that can fail. A retry then finds them
    # (see above) instead of registering the CLABE a second time.
    now = utc_now()
    if account.codi_status == "ERROR":
        new_status, error_message = BANK_ERROR, account.error_message or "ERROR"
    else:
        # ACTIVE goes through `apply_bank_status` below, which creates the QR.
        new_status = BANK_PENDING if account.codi_status == "PENDING" else BANK_PROCESSING
        error_message = None
    await session.execute(
        update(Stall)
        .where(Stall.id == stall_id)
        .values(
            pey_bank_account_id=account.id,
            bank_status=new_status,
            bank_error_message=error_message,
            account_holder_name=holder,
            clabe_last4=clabe_rules.last4(digits),
            bank_name=clabe_rules.bank_for_clabe(digits),
            bank_submitted_at=now,
            bank_checked_at=now,
            bank_consent_at=now,
            bank_consent_version=CONSENT_VERSION,
            bank_activated_at=None,
        )
    )
    await session.commit()
    log.info("stall %s: bank account %s registered (CLABE %s), %s", public_id, account.id, masked, account.codi_status)
    if account.codi_status == "ACTIVE":
        try:
            await apply_bank_status(stall_id, account)
        except Exception as exc:
            # Saved as processing: the owner page and the recovery loop finish it.
            log.warning("stall %s: activation after registration failed (%s)", public_id, type(exc).__name__)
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
        # Only the first opening counts; nothing reads `stall` after the commit.
        await session.execute(
            update(Stall).where(Stall.id == stall.id, Stall.cartel_opened_at.is_(None)).values(cartel_opened_at=utc_now())
        )
        await session.commit()
    return {"ok": True}
