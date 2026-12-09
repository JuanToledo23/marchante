"""Minimal client for the pey API (https://docs.pey.mx)."""

import logging
from dataclasses import dataclass
from typing import Any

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
