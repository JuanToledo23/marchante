"""Minimal client for the pey API (https://docs.pey.mx)."""

import logging
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

import httpx

from app.config import get_settings

log = logging.getLogger(__name__)


class PeyError(Exception):
    """pey did not create the resource. The message is safe to log (no secrets)."""


@dataclass(frozen=True)
class CreatedQr:
    id: str
    qr_string: str


async def create_codi_qr(
    *,
    concept: str,
    num_ref: str,
    metadata: dict[str, str],
    bank_account_id: str | None = None,
) -> CreatedQr:
    """POST /codi/qr for a reusable, open-amount, non-expiring QR."""
    settings = get_settings()
    if not settings.pey_api_key:
        raise PeyError("PEY_API_KEY is not configured")
    body: dict[str, Any] = {
        "amount": 0,
        "expiration": 0,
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
