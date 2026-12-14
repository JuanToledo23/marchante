"""Defensive extraction of payment fields from a pey webhook body.

The real shape was confirmed with three real payments on 2026-12-10 (SPEC 02
section 4): a flat body with `amount` (pesos, float), `datePaid` (Unix seconds),
`codiQrId`, `transactionId`, and `metadata` holding `clabe`, `bankCode` (5-digit
integer), `accountType`, `trackingKey` and `externalMetadata`. The same parser
reads the items of `GET /transaction/codi/qr/{id}` (payment recovery), which
carry the same fields. Every value is still looked up by its documented name
first, then by known alternatives, searching the top level, then nested objects
breadth-first, so a future change of shape parks a payment for review instead
of losing it. The first match wins.
"""

from collections import deque
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from typing import Any

# Documented name first.
QR_ID_KEYS = ("codiQrId", "codiQRId", "codi_qr_id", "qrId", "idc", "IDC")
TRANSACTION_ID_KEYS = ("transactionId", "transaction_id", "txId")
AMOUNT_KEYS = ("amount", "monto")
PAID_AT_KEYS = ("datePaid", "date_paid", "paidAt", "paid_at")
BANK_CODE_KEYS = ("bankCode", "bank_code", "institutionCode")
TRACKING_KEY_KEYS = ("trackingKey", "tracking_key", "claveRastreo")
CLABE_KEYS = ("clabe", "payerClabe", "payer_clabe", "clabeOrdenante")
STALL_ID_KEYS = ("stall_id",)
# Sent in the metadata of an amount charge's QR (SPEC 12): its local id.
AMOUNT_CHARGE_KEYS = ("amount_charge_id",)
EVENT_TYPE_KEYS = ("type", "event_type", "eventType")

# 999,999,999.99 pesos: the largest amount the Caja can say in words. Anything
# above is not a real stall payment, and it would also overflow the BIGINT column,
# which would fail every retry with HTTP 500 instead of parking it for review.
MAX_AMOUNT_CENTAVOS = 99_999_999_999
# Generous bound while parsing; the stored value is cut to 128 after scrubbing.
TRACKING_KEY_PARSE_MAX = 4096


def _dicts_breadth_first(root: Any) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    queue: deque[Any] = deque([root])
    while queue:
        node = queue.popleft()
        if isinstance(node, dict):
            out.append(node)
            queue.extend(v for v in node.values() if isinstance(v, (dict, list)))
        elif isinstance(node, list):
            queue.extend(v for v in node if isinstance(v, (dict, list)))
    return out


def find_value(body: Any, keys: tuple[str, ...]) -> Any:
    """First non-empty value for any of `keys` (in key priority order, then depth)."""
    dicts = _dicts_breadth_first(body)
    for key in keys:
        for d in dicts:
            value = d.get(key)
            if value is not None and value != "":
                return value
    return None


def amount_to_centavos(value: Any) -> int | None:
    """pey sends pesos as a JSON number (e.g. 0.01). Returns centavos, or None if unusable."""
    if value is None or isinstance(value, bool):
        return None
    try:
        pesos = Decimal(str(value).strip())
    except (InvalidOperation, ValueError):
        return None
    if not pesos.is_finite():
        return None
    centavos = pesos * 100
    if centavos != centavos.to_integral_value():
        return None  # fractions of a centavo: not a real MXN amount
    result = int(centavos)
    return result if 0 < result <= MAX_AMOUNT_CENTAVOS else None


def parse_paid_at(value: Any) -> datetime | None:
    """`datePaid` is documented as Unix seconds; also accept milliseconds and ISO 8601."""
    if value is None or isinstance(value, bool):
        return None
    try:
        if isinstance(value, (int, float)) or (isinstance(value, str) and value.strip().replace(".", "", 1).isdigit()):
            seconds = float(value)
            if seconds > 1e11:  # milliseconds
                seconds /= 1000
            return datetime.fromtimestamp(seconds, tz=UTC)
        if isinstance(value, str):
            parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
            return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)
    except (ValueError, OverflowError, OSError):
        return None
    return None


def _as_text(value: Any, max_len: int) -> str | None:
    if value is None or isinstance(value, (dict, list, bool)):
        return None
    text = str(int(value)) if isinstance(value, float) and value.is_integer() else str(value).strip()
    return text[:max_len] if text else None


@dataclass(frozen=True)
class ParsedPayment:
    event_type: str | None
    qr_id: str | None
    transaction_id: str | None
    amount_centavos: int | None
    paid_at: datetime | None
    bank_code_raw: Any
    tracking_key: str | None
    clabe_raw: Any
    stall_public_id: str | None
    amount_charge_ref: str | None = None


def parse_payment(body: Any) -> ParsedPayment:
    return ParsedPayment(
        event_type=_as_text(find_value(body, EVENT_TYPE_KEYS), 128),
        qr_id=_as_text(find_value(body, QR_ID_KEYS), 128),
        transaction_id=_as_text(find_value(body, TRANSACTION_ID_KEYS), 128),
        amount_centavos=amount_to_centavos(find_value(body, AMOUNT_KEYS)),
        paid_at=parse_paid_at(find_value(body, PAID_AT_KEYS)),
        bank_code_raw=find_value(body, BANK_CODE_KEYS),
        # Not truncated here: the payer CLABE is scrubbed from it first (a CLABE cut by
        # truncation would leave a fragment behind), then it is cut to the column size.
        tracking_key=_as_text(find_value(body, TRACKING_KEY_KEYS), TRACKING_KEY_PARSE_MAX),
        clabe_raw=find_value(body, CLABE_KEYS),
        stall_public_id=_as_text(find_value(body, STALL_ID_KEYS), 32),
        amount_charge_ref=_as_text(find_value(body, AMOUNT_CHARGE_KEYS), 20),
    )
