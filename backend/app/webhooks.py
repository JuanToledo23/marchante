"""POST /webhooks/pey — the only source of payments (ADR-3).

Never log the request body of this route: it contains the payer's CLABE.
"""

import json
import logging
import traceback
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from standardwebhooks import Webhook, WebhookVerificationError

from app import pey_client, signup
from app.broadcaster import broadcaster
from app.config import get_settings
from app.db import get_sessionmaker
from app.intake import payment_facts, record_payment
from app.models import Stall, WebhookEvent, WebhookRejection
from app.payload import EVENT_TYPE_KEYS, find_value, parse_payment
from app.privacy import clabe_digits, redact

log = logging.getLogger(__name__)
router = APIRouter()

QR_PAYMENT_EVENT = "codi.qr.payment_received"
# SPEC 10: sent when a registered bank account becomes ACTIVE (docs.pey.mx,
# webhooks/bank-account/updated). Its payload is never trusted for the status.
BANK_ACCOUNT_EVENT = "bank.account.updated"


def _remote_ip(request: Request) -> str | None:
    ip = request.headers.get("fly-client-ip")
    if not ip and request.client:
        ip = request.client.host
    return ip[:64] if ip else None


def _status(status: str, code: int = 200) -> JSONResponse:
    return JSONResponse({"status": status}, status_code=code)


async def _reject(reason: str, request: Request, received_at: datetime) -> JSONResponse:
    log.warning("pey webhook rejected: %s", reason)
    async with get_sessionmaker()() as session, session.begin():
        session.add(
            WebhookRejection(received_at=received_at, reason=reason[:500], remote_ip=_remote_ip(request))
        )
    return _status("rejected", 401)


def _verify(raw: bytes, headers: dict[str, str]) -> None:
    """Raises on any verification failure. Reason strings never contain the body."""
    secret = get_settings().pey_webhook_secret
    if not secret:
        raise WebhookVerificationError("PEY_WEBHOOK_SECRET is not configured")
    try:
        verifier = Webhook(secret)
    except Exception as exc:
        raise WebhookVerificationError(f"invalid webhook secret format ({type(exc).__name__})") from exc
    verifier.verify(raw, headers, json_parse=False)


@router.post("/webhooks/pey")
async def pey_webhook(request: Request) -> JSONResponse:
    received_at = datetime.now(UTC)
    raw = await request.body()
    headers = dict(request.headers)

    # 1. Signature: the trust anchor.
    try:
        _verify(raw, headers)
    except WebhookVerificationError as exc:
        return await _reject(str(exc) or "verification failed", request, received_at)
    except Exception as exc:  # malformed headers etc.
        return await _reject(f"verification error ({type(exc).__name__})", request, received_at)

    webhook_id = headers["webhook-id"][:255]
    try:
        bank_event = _bank_account_event(raw)
        if bank_event is not None:
            return await _process_bank_account(webhook_id, bank_event, received_at, sorted(headers))
        return await _process(webhook_id, raw, received_at, sorted(headers))
    except Exception as exc:
        # 8. Nothing was committed (single transaction), so pey's retry can succeed.
        # Log only the exception type and stack frames: messages could echo payload values.
        log.error(
            "pey webhook %s failed with %s; returning 500 for retry\n%s",
            webhook_id,
            type(exc).__name__,
            "".join(traceback.format_tb(exc.__traceback__)),
        )
        return _status("error", 500)


BANK_ACCOUNT_ID_KEY = "bankAccountId"


def _bank_account_id(body: dict[str, Any]) -> str:
    """The account id at the top level or one level down ("" if none)."""
    candidates = [body.get(BANK_ACCOUNT_ID_KEY)]
    candidates += [v.get(BANK_ACCOUNT_ID_KEY) for v in body.values() if isinstance(v, dict)]
    for value in candidates:
        if isinstance(value, (str, int)) and not isinstance(value, bool) and str(value):
            return str(value)[:64]
    return ""


def _bank_account_event(raw: bytes) -> str | None:
    """The account id of a bank.account.updated event ("" if it has none), or
    None for any other event. The event name is found under the same keys as for
    payments (`payload.EVENT_TYPE_KEYS`)."""
    try:
        body = json.loads(raw)
    except ValueError:
        return None
    if not isinstance(body, dict) or find_value(body, EVENT_TYPE_KEYS) != BANK_ACCOUNT_EVENT:
        return None
    return _bank_account_id(body)


async def _process_bank_account(
    webhook_id: str, account_id: str, received_at: datetime, header_names: list[str]
) -> JSONResponse:
    """Record the event (idempotent on webhook-id), then ask pey for the account's
    real status (GET /bank-account/{id}). The payload's codiStatus, name and CLABE
    are never used or stored: only the type and the account id are kept."""
    async with get_sessionmaker()() as session, session.begin():
        stall_id = None
        if account_id:
            stall_id = await session.scalar(select(Stall.id).where(Stall.pey_bank_account_id == account_id))
        event_id = await session.scalar(
            pg_insert(WebhookEvent)
            .values(
                webhook_id=webhook_id,
                event_type=BANK_ACCOUNT_EVENT,
                received_at=received_at,
                payload_redacted={"type": BANK_ACCOUNT_EVENT, "bankAccountId": account_id},
                header_names=header_names,
                status="processed" if stall_id is not None else "unmatched",
            )
            .on_conflict_do_nothing(index_elements=[WebhookEvent.webhook_id])
            .returning(WebhookEvent.id)
        )
    if event_id is None:
        log.info("pey webhook %s already received", webhook_id)
        return _status("already_received")
    if stall_id is None:
        log.info("pey webhook %s: bank account not ours", webhook_id)
        return _status("unmatched")
    try:
        await signup.refresh_bank_status(stall_id)
    except pey_client.PeyError as exc:
        # Recorded; the recovery loop asks pey again on its next pass.
        log.warning("pey webhook %s: bank status check failed (%s); left to the recovery loop", webhook_id, exc)
    log.info("pey webhook %s: bank account of stall %s checked", webhook_id, stall_id)
    return _status("processed")


async def _process(
    webhook_id: str, raw: bytes, received_at: datetime, header_names: list[str]
) -> JSONResponse:
    try:
        body: Any = json.loads(raw)
    except ValueError:
        body = None

    parsed = parse_payment(body) if body is not None else None
    event_type = parsed.event_type if parsed else None
    # Only the payment event's body is kept (redacted); any other event is stored
    # as its type alone, since we cannot know what personal data it carries.
    if body is None:
        payload_redacted = None
    elif event_type == QR_PAYMENT_EVENT:
        assert parsed is not None
        payload_redacted = redact(body, clabe_digits(parsed.clabe_raw))
    else:
        payload_redacted = {"type": event_type}

    published: dict[str, Any] | None = None
    stall_id: int | None = None
    async with get_sessionmaker()() as session, session.begin():
        # 2. Idempotency on webhook-id, enforced by the unique constraint. A concurrent
        # duplicate blocks here until the first transaction commits, then inserts nothing.
        event_id = await session.scalar(
            pg_insert(WebhookEvent)
            .values(
                webhook_id=webhook_id,
                event_type=event_type,
                received_at=received_at,
                payload_redacted=payload_redacted,
                header_names=header_names,
                status="processed",
            )
            .on_conflict_do_nothing(index_elements=[WebhookEvent.webhook_id])
            .returning(WebhookEvent.id)
        )
        if event_id is None:
            log.info("pey webhook %s already received", webhook_id)
            return _status("already_received")

        async def set_status(status: str) -> JSONResponse:
            await session.execute(
                update(WebhookEvent).where(WebhookEvent.id == event_id).values(status=status)
            )
            log.info("pey webhook %s: %s", webhook_id, status)
            return _status(status)

        # A signed body that is not JSON cannot be classified: keep it for review.
        if body is None:
            return await set_status("needs_review")

        # 3. Only QR payments matter in stage 1.
        if event_type != QR_PAYMENT_EVENT:
            return await set_status("ignored_type")

        # 4. Required values. The CLABE is used in memory only (fingerprint, bank
        # code fallback, tracking key scrub) and is not kept past this call.
        assert parsed is not None
        facts = payment_facts(parsed, get_settings().payer_fingerprint_pepper)
        if facts is None:
            return await set_status("needs_review")

        # 5. Match the stall.
        stall = None
        if parsed.qr_id:
            stall = await session.scalar(select(Stall).where(Stall.pey_qr_id == parsed.qr_id))
        if stall is None and parsed.stall_public_id:
            stall = await session.scalar(select(Stall).where(Stall.public_id == parsed.stall_public_id))
        if stall is None:
            return await set_status("unmatched")

        # 6. Insert and count, idempotent on the pey transaction id (same path as
        # payment recovery).
        published = await record_payment(
            session, stall, facts, source="webhook", received_at=received_at, webhook_event_id=event_id
        )
        if published is None:
            return await set_status("duplicate")
        stall_id = stall.id
        log.info("pey webhook %s: processed (payment %s, stall %s)", webhook_id, published["id"], stall.id)

    # 7. Committed: now tell the live listeners.
    assert published is not None and stall_id is not None
    broadcaster.publish(stall_id, published)
    return _status("processed")
