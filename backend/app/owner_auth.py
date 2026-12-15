"""Owner login with a cell phone and an SMS code (SPEC 09).

POST /api/entrar/codigo     {phone}         send a code (rate limited)
POST /api/entrar/verificar  {phone, code}   check it; on approval, a session cookie
GET  /api/entrar/sesion                     the logged-in owner's stalls, or 401
POST /api/entrar/salir                      revoke this phone's session

The session (ADR-39) is a cookie `marchante_owner` holding 32 random bytes;
only their SHA-256 is stored. Fixed 90-day life, no renewal. A session reaches
a stall only if `stalls.owner_id` is its owner (`stall_for_owner_request`);
anything else is 404, exactly as for a stall that does not exist.

Every state-changing request authorized by this cookie, and every POST here,
must come from APP_BASE_URL (Origin header), so another site cannot act with
the owner's cookie.

Error texts are final Spanish copy: the page shows `detail` as it comes.
"""

import hashlib
import ipaddress
import logging
import secrets
import time
from collections import deque
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from threading import Lock
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel
from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app import verifier as verifier_module
from app.admin import client_ip
from app.config import get_settings
from app.db import session_dep
from app.models import LoginCodeRequest, Owner, OwnerSession, Stall
from app.phones import mask, normalize_mx_phone
from app.stalls import NOT_FOUND

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/entrar")

COOKIE_NAME = "marchante_owner"
SESSION_DAYS = 90
SESSION_MAX_AGE = SESSION_DAYS * 24 * 60 * 60

# Rate limits on "Mandarme el código", checked before the verifier is called. The
# counts come from settings (ADR-54); the windows and the gap are fixed.
PHONE_SHORT_WINDOW = timedelta(minutes=15)
PHONE_DAY_WINDOW = timedelta(hours=24)
IP_WINDOW = timedelta(hours=1)
RESEND_GAP = timedelta(seconds=60)
# Rows older than the longest window are useless; they are deleted (privacy notice).
REQUESTS_KEPT = timedelta(hours=24)
IP_STORED_MAX = 64
# IPv6 addresses are grouped by this prefix (one home or phone gets a whole /64).
IPV6_GROUP_PREFIX = 64
SMS_CAP_WINDOW = timedelta(hours=24)
# Our own limit on code checks, on top of Twilio's.
CHECKS_PER_PHONE = 5
CHECKS_WINDOW_SECONDS = 15 * 60

# Exact copy (SPEC 09).
ERR_NUMBER = "Escribe tu número de 10 dígitos."
ERR_CODE = "Ese código no es. Revísalo e intenta otra vez."
ERR_EXPIRED = "El código ya venció. Pide uno nuevo."
# Code checks (ours or Twilio's) and a provider refusal of a send.
ERR_TOO_MANY = "Muchos intentos. Espera unos minutos e intenta otra vez."
# Code requests: one text per limit, so the page says what is true (ADR-54).
ERR_RESEND_GAP = "Acabamos de mandarte un código. Espera un minuto para pedir otro."
ERR_PHONE_SHORT = "Pediste varios códigos seguidos. Espera 15 minutos e intenta otra vez."
ERR_PHONE_DAY = "Ya pediste muchos códigos hoy. Intenta mañana o toca Ayuda."
ERR_IP_HOUR = "Muchos intentos desde esta conexión. Espera una hora o toca Ayuda."
ERR_SERVICE = "No pudimos mandar el mensaje. Intenta otra vez en un momento."
ERR_ORIGIN = "Origen no permitido."
ERR_NO_SESSION = "Entra con tu celular."


def utc_now() -> datetime:
    return datetime.now(UTC)


# --- Origin check ----------------------------------------------------------------


def require_same_origin(request: Request) -> None:
    """403 unless the Origin header is exactly APP_BASE_URL (a missing one too)."""
    expected = get_settings().app_base_url.rstrip("/")
    if request.headers.get("origin", "").rstrip("/") != expected:
        raise HTTPException(status_code=403, detail=ERR_ORIGIN)


# --- Code checks limiter ---------------------------------------------------------


class CheckLimiter:
    """Code checks per phone in a sliding window, in process memory.

    Acceptable for the same reason as `AdminLimiter` (one machine, one process,
    ADR-8); a restart forgets the counts, and Twilio keeps its own limit per
    verification.
    """

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self.clock = clock
        self._checks: dict[str, deque[float]] = {}
        self._lock = Lock()

    def allow(self, phone: str) -> bool:
        """Count one check; False when the phone already used its checks."""
        now = self.clock()
        with self._lock:
            window = self._checks.setdefault(phone, deque())
            while window and window[0] <= now - CHECKS_WINDOW_SECONDS:
                window.popleft()
            if len(window) >= CHECKS_PER_PHONE:
                return False
            window.append(now)
            return True

    def forget(self, phone: str) -> None:
        """Drop this phone's checks (admin "Desbloquear códigos")."""
        with self._lock:
            self._checks.pop(phone, None)

    def reset(self) -> None:
        with self._lock:
            self._checks.clear()


check_limiter = CheckLimiter()


# --- Sessions --------------------------------------------------------------------


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


async def owner_from_cookie(request: Request, session: AsyncSession) -> Owner | None:
    """The owner of a live session in this request's cookie, else None."""
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        return None
    return await session.scalar(
        select(Owner)
        .join(OwnerSession, OwnerSession.owner_id == Owner.id)
        .where(
            OwnerSession.token_hash == hash_token(token),
            OwnerSession.revoked_at.is_(None),
            OwnerSession.expires_at > utc_now(),
        )
    )


async def stall_for_owner_request(
    request: Request, session: AsyncSession, public_id: str, *, for_update: bool = False
) -> Stall:
    """The stall behind /api/mi-puesto/{public_id}, for its own owner only.

    No session is 401 (the page goes to /entrar); a session of anyone else, or
    an unknown stall, is 404. State-changing methods also need our Origin.
    """
    if request.method not in ("GET", "HEAD"):
        require_same_origin(request)
    owner = await owner_from_cookie(request, session)
    if owner is None:
        raise HTTPException(status_code=401, detail=ERR_NO_SESSION)
    query = select(Stall).where(Stall.public_id == public_id, Stall.owner_id == owner.id)
    if for_update:
        query = query.with_for_update()
    stall = await session.scalar(query)
    if stall is None:
        raise HTTPException(status_code=404, detail=NOT_FOUND)
    return stall


async def owner_stalls(session: AsyncSession, owner_id: int) -> list[dict[str, str]]:
    stalls = (await session.scalars(select(Stall).where(Stall.owner_id == owner_id).order_by(Stall.name, Stall.id))).all()
    return [{"public_id": s.public_id, "name": s.name} for s in stalls]


async def owner_for_phone(session: AsyncSession, phone: str) -> Owner:
    """The owner with this phone; created on the first correct code (open signup,
    SPEC 10, ADR-42). Safe when two logins race: the unique phone decides."""
    await session.execute(pg_insert(Owner).values(phone_e164=phone).on_conflict_do_nothing(index_elements=[Owner.phone_e164]))
    owner = await session.scalar(select(Owner).where(Owner.phone_e164 == phone))
    assert owner is not None
    return owner


def set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        COOKIE_NAME,
        token,
        max_age=SESSION_MAX_AGE,
        path="/",
        secure=True,
        httponly=True,
        samesite="lax",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(COOKIE_NAME, path="/", secure=True, httponly=True, samesite="lax")


# --- Endpoints -------------------------------------------------------------------


class CodeRequest(BaseModel):
    phone: str


class CodeCheck(BaseModel):
    phone: str
    code: str


def _phone_or_422(raw: str) -> str:
    phone = normalize_mx_phone(raw)
    if phone is None:
        raise HTTPException(status_code=422, detail=ERR_NUMBER)
    return phone


def _verifier_or_503() -> verifier_module.Verifier:
    found = verifier_module.get_verifier()
    if found is None:
        raise HTTPException(status_code=503, detail=ERR_SERVICE)
    return found


async def _count_since(session: AsyncSession, column: Any, value: str, since: datetime) -> int:
    return (
        await session.scalar(
            select(func.count()).select_from(LoginCodeRequest).where(column == value, LoginCodeRequest.created_at > since)
        )
    ) or 0


def stored_ip(raw: str) -> str:
    """The address as stored and rate limited: a valid IPv4 address in its normal
    form, an IPv6 address reduced to its /64 network (one subscriber usually holds
    a whole /64, so per-address limits would be trivial to dodge), else the
    literal "unknown"; never more than 64 characters."""
    try:
        address = ipaddress.ip_address(raw.strip())
    except ValueError:
        return "unknown"
    if isinstance(address, ipaddress.IPv6Address):
        if address.ipv4_mapped is not None:
            return str(address.ipv4_mapped)
        network = ipaddress.IPv6Network((address, IPV6_GROUP_PREFIX), strict=False)
        return str(network.network_address)[:IP_STORED_MAX]
    return str(address)[:IP_STORED_MAX]


def advisory_key(kind: str, value: str) -> int:
    """A stable signed 64-bit key for pg_advisory_xact_lock (Python's hash() is
    not stable across processes)."""
    return int.from_bytes(hashlib.sha256(f"entrar:{kind}:{value}".encode()).digest()[:8], "big", signed=True)


async def _lock(session: AsyncSession, kind: str, value: str) -> None:
    await session.execute(select(func.pg_advisory_xact_lock(advisory_key(kind, value))))


@router.post("/codigo", dependencies=[Depends(require_same_origin)])
async def request_code(
    payload: CodeRequest, request: Request, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, Any]:
    now = utc_now()
    await session.execute(delete(LoginCodeRequest).where(LoginCodeRequest.created_at < now - REQUESTS_KEPT))
    await session.commit()

    phone = _phone_or_422(payload.phone)
    found = _verifier_or_503()
    ip = stored_ip(client_ip(request))

    # One transaction from the limit reads to the insert, serialized globally (the
    # daily cap), then per address, then per phone (always in that order, so two
    # requests cannot deadlock): concurrent requests cannot all read "under the
    # limit" and all pass. The locks are released by the commit or rollback.
    await _lock(session, "sms-cap", "all")
    await _lock(session, "ip", ip)
    await _lock(session, "phone", phone)
    now = utc_now()  # after any wait for the locks

    # Global daily cap (ADR-43). A row is written only for a request that passed
    # every limit, right before the provider is called, so the rows of the last
    # 24 hours are the sends (a send the provider then failed counts too).
    sent_today = (
        await session.scalar(
            select(func.count()).select_from(LoginCodeRequest).where(LoginCodeRequest.created_at > now - SMS_CAP_WINDOW)
        )
    ) or 0
    if sent_today >= get_settings().sms_daily_cap:
        await session.rollback()
        log.warning("login code refused: daily SMS cap of %d reached", get_settings().sms_daily_cap)
        raise HTTPException(status_code=503, detail=ERR_SERVICE)

    # Per phone and per address. Any valid Mexican number gets a code (open
    # signup, ADR-42), so these limits are what protects the SMS cost; per
    # address every attempt counts, which bounds how many numbers one address can
    # try. Checked from the longest wait to the shortest, so when several apply
    # the message names the one that really decides when to try again (ADR-54).
    settings = get_settings()
    checks = (
        (LoginCodeRequest.phone_e164, phone, PHONE_DAY_WINDOW, settings.login_codes_per_phone_day, ERR_PHONE_DAY),
        (LoginCodeRequest.ip, ip, IP_WINDOW, settings.login_codes_per_ip_hour, ERR_IP_HOUR),
        (LoginCodeRequest.phone_e164, phone, PHONE_SHORT_WINDOW, settings.login_codes_per_phone_15min, ERR_PHONE_SHORT),
    )
    for column, value, window, limit, message in checks:
        if await _count_since(session, column, value, now - window) >= limit:
            await session.rollback()
            raise HTTPException(status_code=429, detail=message)

    last = await session.scalar(
        select(func.max(LoginCodeRequest.created_at)).where(LoginCodeRequest.phone_e164 == phone)
    )
    if last is not None and now - last < RESEND_GAP:
        await session.rollback()
        raise HTTPException(status_code=429, detail=ERR_RESEND_GAP)

    # Recorded before the provider is called: a failed send still counts. The
    # commit ends the locked transaction; only then is the verifier called.
    session.add(LoginCodeRequest(phone_e164=phone, ip=ip, created_at=now))
    await session.commit()
    try:
        await found.start(phone)
    except verifier_module.VerifierRateLimited as exc:
        log.warning("login code for %s refused by provider: %s", mask(phone), exc)
        raise HTTPException(status_code=429, detail=ERR_TOO_MANY) from exc
    except verifier_module.VerifierError as exc:
        log.warning("login code for %s not sent: %s", mask(phone), exc)
        raise HTTPException(status_code=503, detail=ERR_SERVICE) from exc
    log.info("login code sent to %s", mask(phone))
    return {"ok": True, "resend_after_seconds": int(RESEND_GAP.total_seconds())}


@router.post("/verificar", dependencies=[Depends(require_same_origin)])
async def verify_code(
    payload: CodeCheck, response: Response, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, Any]:
    phone = _phone_or_422(payload.phone)
    found = _verifier_or_503()
    code = payload.code.strip()
    if not (len(code) == 6 and code.isdigit()):
        raise HTTPException(status_code=400, detail=ERR_CODE)
    if not check_limiter.allow(phone):
        raise HTTPException(status_code=429, detail=ERR_TOO_MANY)
    try:
        result = await found.check(phone, code)
    except verifier_module.VerifierRateLimited as exc:
        raise HTTPException(status_code=429, detail=ERR_TOO_MANY) from exc
    except verifier_module.VerifierError as exc:
        log.warning("login code check for %s failed: %s", mask(phone), exc)
        raise HTTPException(status_code=503, detail=ERR_SERVICE) from exc
    if result is verifier_module.CheckResult.EXPIRED:
        raise HTTPException(status_code=410, detail=ERR_EXPIRED)
    if result is not verifier_module.CheckResult.APPROVED:
        raise HTTPException(status_code=400, detail=ERR_CODE)

    owner = await owner_for_phone(session, phone)
    token = secrets.token_urlsafe(32)
    now = utc_now()
    session.add(
        OwnerSession(owner_id=owner.id, token_hash=hash_token(token), created_at=now, expires_at=now + timedelta(days=SESSION_DAYS))
    )
    owner.last_login_at = now
    stalls = await owner_stalls(session, owner.id)
    await session.commit()
    set_session_cookie(response, token)
    log.info("owner %s logged in", mask(phone))
    return {"stalls": stalls}


@router.get("/sesion")
async def current_session(request: Request, session: Annotated[AsyncSession, Depends(session_dep)]) -> dict[str, Any]:
    owner = await owner_from_cookie(request, session)
    if owner is None:
        raise HTTPException(status_code=401, detail=ERR_NO_SESSION)
    return {"stalls": await owner_stalls(session, owner.id)}


@router.post("/salir", dependencies=[Depends(require_same_origin)])
async def logout(
    request: Request, response: Response, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, Any]:
    token = request.cookies.get(COOKIE_NAME)
    if token:
        await session.execute(
            update(OwnerSession)
            .where(OwnerSession.token_hash == hash_token(token), OwnerSession.revoked_at.is_(None))
            .values(revoked_at=utc_now())
        )
        await session.commit()
    clear_session_cookie(response)
    return {"ok": True}
