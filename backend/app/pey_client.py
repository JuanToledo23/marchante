"""Minimal client for the pey API (https://docs.pey.mx)."""

import logging
from dataclasses import dataclass
from decimal import Decimal
from typing import Any
from urllib.parse import quote

import httpx

from app.config import get_settings
from app.privacy import redact

log = logging.getLogger(__name__)


class PeyError(Exception):
    """pey did not create the resource. The message is safe to log (no secrets)."""


@dataclass(frozen=True)
class CreatedQr:
    id: str
    qr_string: str


def pesos(centavos: int) -> int | float:
    """pey takes `amount` in pesos as a JSON number: 8500 -> 85, 8550 -> 85.5."""
    whole, cents = divmod(centavos, 100)
    return whole if cents == 0 else float(Decimal(centavos) / 100)


async def create_codi_qr(
    *,
    concept: str,
    num_ref: str,
    metadata: dict[str, str],
    bank_account_id: str | None = None,
    amount_centavos: int = 0,
    expiration_seconds: int = 0,
) -> CreatedQr:
    """POST /codi/qr. By default a reusable, open-amount, non-expiring QR (the
    stall's fixed QR); with `amount_centavos` and `expiration_seconds`, a QR for
    that exact amount that pey stops accepting after that many seconds (SPEC 12).
    pey requires an expiration of 0 or at least 360 seconds."""
    settings = get_settings()
    if not settings.pey_api_key:
        raise PeyError("PEY_API_KEY is not configured")
    body: dict[str, Any] = {
        "amount": pesos(amount_centavos),
        "expiration": expiration_seconds,
        "concept": concept,
        "numRef": num_ref,
        "metadata": metadata,
    }
    if bank_account_id:
        body["bankAccountId"] = bank_account_id
    try:
        async with httpx.AsyncClient(base_url=settings.pey_api_base, timeout=20.0) as client:
            response = await client.post(
                "/codi/qr",
                json=body,
                headers={"Authorization": f"Bearer {settings.pey_api_key}"},
            )
    except httpx.HTTPError as exc:
        raise PeyError(f"request to pey failed: {type(exc).__name__}") from exc

    if response.status_code not in (200, 201):
        error_type = None
        try:
            error_type = (response.json().get("error") or {}).get("type")
        except Exception:
            pass
        raise PeyError(f"pey returned HTTP {response.status_code} ({error_type or 'no error type'})")
    try:
        data = response.json()
        qr_id = str(data["id"])
        qr_string = str(data["qrString"])
    except Exception as exc:
        raise PeyError("pey response did not include id and qrString") from exc
    if not qr_id or not qr_string:
        raise PeyError("pey response had an empty id or qrString")
    return CreatedQr(id=qr_id, qr_string=qr_string)


class PeyRateLimited(PeyError):
    """pey answered 429 CALL_LIMIT_REACHED (a quota per period, docs.pey.mx)."""


@dataclass(frozen=True)
class TransactionPage:
    items: list[dict[str, Any]]
    next_token: str | None


async def list_qr_transactions(
    client: httpx.AsyncClient, qr_id: str, next_token: str | None = None
) -> TransactionPage:
    """GET /transaction/codi/qr/{qr_id}: one page (20 items, newest first, per the docs).

    `client` carries the base URL, the API key and the timeout (see
    `transactions_client`). Raises PeyError (PeyRateLimited on 429); the message
    never contains response bodies.
    """
    params = {"nextToken": next_token} if next_token else None
    try:
        response = await client.get(f"/transaction/codi/qr/{quote(qr_id, safe='')}", params=params)
    except httpx.HTTPError as exc:
        raise PeyError(f"request to pey failed: {type(exc).__name__}") from exc
    if response.status_code == 429:
        raise PeyRateLimited("pey returned HTTP 429 (CALL_LIMIT_REACHED)")
    if response.status_code != 200:
        raise PeyError(f"pey returned HTTP {response.status_code}")
    try:
        data = response.json()
    except ValueError as exc:
        raise PeyError("pey returned a body that is not JSON") from exc
    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        raise PeyError("pey response has no items list")
    token = data.get("nextToken")
    return TransactionPage(
        items=[item for item in data["items"] if isinstance(item, dict)],
        next_token=token if isinstance(token, str) and token else None,
    )


def transactions_client(timeout_seconds: float = 15.0) -> httpx.AsyncClient:
    settings = get_settings()
    if not settings.pey_api_key:
        raise PeyError("PEY_API_KEY is not configured")
    return httpx.AsyncClient(
        base_url=settings.pey_api_base,
        timeout=timeout_seconds,
        headers={"Authorization": f"Bearer {settings.pey_api_key}"},
    )


# --- Bank accounts (SPEC 10) --------------------------------------------------------
#
# The full CLABE goes to pey in the request body and nowhere else: never into a
# log line, an exception message or a return value. Error messages carry the
# HTTP status and pey's error type only.

CODI_STATUSES = ("PENDING", "PROCESSING", "ACTIVE", "ERROR")


# What pey says when it refuses an account is kept for the logs and the admin,
# redacted (privacy.redact) and cut to this length.
REFUSAL_MESSAGE_MAX = 300


class PeyRefused(PeyError):
    """pey looked at the account and said no: HTTP 400 or 422 to POST /bank-account.

    `error_message` is pey's own text, already redacted (no CLABE) and cut.
    """

    def __init__(self, http_status: int, error_code: str | None, error_message: str | None) -> None:
        self.http_status = http_status
        self.error_code = error_code
        self.error_message = error_message
        super().__init__(f"pey returned HTTP {http_status} ({error_code or 'no error type'})")


class PeyInvalidClabe(PeyRefused):
    """pey answered INVALID_CLABE (bad check digit, or a bank without CoDi)."""


@dataclass(frozen=True)
class BankAccountStatus:
    id: str
    codi_status: str
    # Only when codi_status is ERROR. For the admin; never shown to the owner.
    error_message: str | None = None


def _error_type(response: httpx.Response) -> str | None:
    try:
        return (response.json().get("error") or {}).get("type")
    except Exception:
        return None


def _error_details(response: httpx.Response, clabe: str) -> tuple[str | None, str | None]:
    """pey's error code and message, from {"error": {"type"|"code", "message"}}
    or the same keys at the top level. The message is redacted (the CLABE we sent
    and any 18-digit run) before it is cut, so it is safe to log and store."""
    try:
        body = response.json()
    except Exception:
        return None, None
    if not isinstance(body, dict):
        return None, None
    error = body.get("error")
    source = error if isinstance(error, dict) else body
    code = source.get("type") or source.get("code")
    if code is None and isinstance(error, str):
        code = error
    message = source.get("message") or body.get("message")
    code_text = redact(str(code), clabe)[:64] if code not in (None, "") else None
    message_text = redact(str(message), clabe)[:REFUSAL_MESSAGE_MAX] if message not in (None, "") else None
    return code_text, message_text


def _status_from(data: Any, fallback_id: str | None = None) -> BankAccountStatus:
    if not isinstance(data, dict):
        raise PeyError("pey bank account response is not an object")
    account_id = str(data.get("id") or fallback_id or "")
    status = data.get("codiStatus")
    if not account_id or status not in CODI_STATUSES:
        raise PeyError("pey bank account response has no id or a known codiStatus")
    message = data.get("errorMessage")
    return BankAccountStatus(
        id=account_id[:64],
        codi_status=status,
        # pey's free text could echo the CLABE: redacted before it is cut and stored.
        error_message=redact(str(message))[:500] if status == "ERROR" and message else None,
    )


async def register_bank_account(*, alias: str, name: str, clabe: str, entity: str = "PERSON") -> BankAccountStatus:
    """POST /bank-account. Raises PeyRefused (PeyInvalidClabe for INVALID_CLABE)
    on HTTP 400/422, PeyRateLimited on 429, PeyError otherwise."""
    settings = get_settings()
    if not settings.pey_api_key:
        raise PeyError("PEY_API_KEY is not configured")
    body = {"alias": alias[:255], "name": name[:255], "clabe": clabe, "entity": entity}
    try:
        async with httpx.AsyncClient(base_url=settings.pey_api_base, timeout=20.0) as client:
            response = await client.post(
                "/bank-account", json=body, headers={"Authorization": f"Bearer {settings.pey_api_key}"}
            )
    except httpx.HTTPError as exc:
        raise PeyError(f"request to pey failed: {type(exc).__name__}") from exc
    if response.status_code == 429:
        raise PeyRateLimited("pey returned HTTP 429")
    if response.status_code not in (200, 201):
        error_code, error_message = _error_details(response, clabe)
        if response.status_code in (400, 422):
            refused = PeyInvalidClabe if error_code == "INVALID_CLABE" else PeyRefused
            raise refused(response.status_code, error_code, error_message)
        raise PeyError(f"pey returned HTTP {response.status_code} ({error_code or 'no error type'})")
    try:
        data = response.json()
    except ValueError as exc:
        raise PeyError("pey returned a body that is not JSON") from exc
    return _status_from(data)


async def get_bank_account(account_id: str, *, timeout_seconds: float = 15.0) -> BankAccountStatus:
    """GET /bank-account/{id}: its codiStatus and, for ERROR, errorMessage."""
    settings = get_settings()
    if not settings.pey_api_key:
        raise PeyError("PEY_API_KEY is not configured")
    try:
        async with httpx.AsyncClient(base_url=settings.pey_api_base, timeout=timeout_seconds) as client:
            response = await client.get(
                f"/bank-account/{quote(account_id, safe='')}",
                headers={"Authorization": f"Bearer {settings.pey_api_key}"},
            )
    except httpx.HTTPError as exc:
        raise PeyError(f"request to pey failed: {type(exc).__name__}") from exc
    if response.status_code == 429:
        raise PeyRateLimited("pey returned HTTP 429")
    if response.status_code != 200:
        raise PeyError(f"pey returned HTTP {response.status_code} ({_error_type(response) or 'no error type'})")
    try:
        data = response.json()
    except ValueError as exc:
        raise PeyError("pey returned a body that is not JSON") from exc
    return _status_from(data, account_id)
