from datetime import datetime
from typing import Any

from app.models import Payment


def iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def payment_event(payment: Payment) -> dict[str, Any]:
    """Public shape of a payment for Caja pages. Never includes payer data."""
    return {
        "id": payment.id,
        "amount_centavos": payment.amount_centavos,
        "bank_name": payment.bank_name,
        "paid_at": iso(payment.paid_at),
        "received_at": iso(payment.received_at),
    }
