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

from app.banks import bank_name_for, normalize_bank_code
from app.broadcaster import broadcaster
from app.config import get_settings
from app.db import get_sessionmaker
from app.models import Payment, Stall, WebhookEvent, WebhookRejection
from app.payload import parse_payment
from app.privacy import clabe_digits, payer_fingerprint, redact
from app.serializers import payment_event

log = logging.getLogger(__name__)
router = APIRouter()

QR_PAYMENT_EVENT = "codi.qr.payment_received"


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


async def _process(
    webhook_id: str, raw: bytes, received_at: datetime, header_names: list[str]
) -> JSONResponse:
    try:
        body: Any = json.loads(raw)
    except ValueError:
        body = None

    parsed = parse_payment(body) if body is not None else None
    clabe = clabe_digits(parsed.clabe_raw) if parsed else ""
    payload_redacted = redact(body, clabe) if body is not None else None
    event_type = parsed.event_type if parsed else None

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

        # 4. Required values.
        assert parsed is not None
        if parsed.amount_centavos is None or not clabe:
            return await set_status("needs_review")

        # 5. Match the stall.
        stall = None
        if parsed.qr_id:
            stall = await session.scalar(select(Stall).where(Stall.pey_qr_id == parsed.qr_id))
        if stall is None and parsed.stall_public_id:
            stall = await session.scalar(select(Stall).where(Stall.public_id == parsed.stall_public_id))
        if stall is None:
            return await set_status("unmatched")

        # In memory only: fingerprint and bank code from the CLABE.
        fingerprint = payer_fingerprint(clabe, get_settings().payer_fingerprint_pepper)
        bank_code = normalize_bank_code(parsed.bank_code_raw) or (clabe[:3] if len(clabe) >= 3 else None)
        del clabe

        # 6. Idempotency on the pey transaction id.
        payment = await session.scalar(
            pg_insert(Payment)
            .values(
                stall_id=stall.id,
                webhook_event_id=event_id,
                pey_transaction_id=parsed.transaction_id,
                tracking_key=parsed.tracking_key,
                amount_centavos=parsed.amount_centavos,
                bank_code=bank_code,
                bank_name=bank_name_for(bank_code),
                payer_fingerprint=fingerprint,
                paid_at=parsed.paid_at,
                received_at=received_at,
            )
            .on_conflict_do_nothing(index_elements=[Payment.pey_transaction_id])
            .returning(Payment)
        )
        if payment is None:
            return await set_status("duplicate")
        published = payment_event(payment)
        stall_id = stall.id
        log.info("pey webhook %s: processed (payment %s, stall %s)", webhook_id, payment.id, stall.id)

    # 7. Committed: now tell the live listeners.
    assert published is not None and stall_id is not None
    broadcaster.publish(stall_id, published)
    return _status("processed")
