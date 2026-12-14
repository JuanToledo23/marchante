from datetime import datetime
from typing import Any

from app.models import Payment


def iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def age_reference_at(payment: Payment | Any) -> datetime | None:
    """The moment the Caja's 120-second age rule measures from (SPEC 02 section 5.4).

    A webhook payment is measured from `received_at`, our own clock, so the Caja's
    voice never depends on pey's clock (`paid_at` comes from pey). A recovered
    payment is stored long after it was paid, so it is measured from `paid_at`.
    """
    if payment.source == "reconciliation":
        return payment.paid_at or payment.received_at
    return payment.received_at


def payment_event(
    payment: Payment | Any, *, say_progress: bool, amount_charge_repeat: bool = False
) -> dict[str, Any]:
    """Public shape of a payment for Caja pages. Never includes payer data.

    `payment` is a Payment row (ORM object or a Core row with the same columns).
    The pilón fields are the snapshot taken at insertion; `say_progress` is the
    stall's current setting when the event is sent (SPEC 02 section 5.3).
    `age_reference_at` is what the page measures the age rule from, so it applies
    one rule without knowing where the payment came from.

    `amount_charge_id` (SPEC 12): the Caja's amount charge whose QR was paid,
    so the Caja that shows it says "Cobrado". `amount_charge_repeat` is true
    on the live event of a second (or later) payment to the same QR.
    """
    return {
        "id": payment.id,
        "amount_centavos": payment.amount_centavos,
        "bank_name": payment.bank_name,
        "paid_at": iso(payment.paid_at),
        "received_at": iso(payment.received_at),
        "age_reference_at": iso(age_reference_at(payment)),
        "pilon_position": payment.pilon_position,
        "pilon_every": payment.pilon_every,
        "pilon_reward": payment.pilon_reward,
        "say_progress": say_progress,
        "amount_charge_id": getattr(payment, "amount_charge_id", None),
        "amount_charge_repeat": amount_charge_repeat,
    }
