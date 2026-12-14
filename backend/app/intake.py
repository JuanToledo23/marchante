"""The one path every payment takes into the database, whatever its source.

Both the signed webhook (`app.webhooks`) and payment recovery (`app.reconcile`)
parse pey's JSON with `app.payload.parse_payment`, turn it into `PaymentFacts`
here (the CLABE is used in memory only and dropped), and store it with
`record_payment`, which also applies the pilón counting rule in the same
transaction (SPEC 02 section 5.2, ADR-11, ADR-12).
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.banks import bank_name_for, normalize_bank_code
from app.models import AmountCharge, Payment, PayerStallStats, Stall
from app.payload import ParsedPayment
from app.privacy import clabe_digits, payer_fingerprint, scrub_clabe
from app.serializers import payment_event

TRACKING_KEY_MAX = 128


@dataclass(frozen=True)
class PaymentFacts:
    """A usable payment, with no payer data beyond the fingerprint."""

    transaction_id: str | None
    tracking_key: str | None
    amount_centavos: int
    bank_code: str | None
    bank_name: str | None
    payer_fingerprint: str
    paid_at: datetime | None


def payment_facts(parsed: ParsedPayment, pepper: str) -> PaymentFacts | None:
    """Normalize a parsed pey payment. None when the transaction id, the amount or the
    CLABE is missing or unusable.

    The transaction id is required because it is what makes a payment unique: a
    payment without one could be stored again by payment recovery.

    The CLABE lives only inside this function: it becomes the fingerprint, the
    fallback bank code, and is scrubbed from the tracking key.
    """
    clabe = clabe_digits(parsed.clabe_raw)
    if not parsed.transaction_id or parsed.amount_centavos is None or not clabe:
        return None
    bank_code = normalize_bank_code(parsed.bank_code_raw) or (clabe[:3] if len(clabe) >= 3 else None)
    tracking_key = scrub_clabe(parsed.tracking_key, clabe)
    return PaymentFacts(
        transaction_id=parsed.transaction_id,
        tracking_key=tracking_key[:TRACKING_KEY_MAX] if tracking_key else None,
        amount_centavos=parsed.amount_centavos,
        bank_code=bank_code,
        bank_name=bank_name_for(bank_code),
        payer_fingerprint=payer_fingerprint(clabe, pepper),
        paid_at=parsed.paid_at,
    )


async def match_stall(session: AsyncSession, parsed: ParsedPayment) -> tuple[Stall | None, int | None]:
    """The stall a payment belongs to, and the amount charge whose QR was paid.

    1. The QR id is the stall's fixed QR, or
    2. the QR of one of its amount charges (SPEC 12), or
    3. the stall's public id in the metadata we sent when creating the QR (and,
       for an amount charge, its local id, accepted only if it is that stall's).
    """
    if parsed.qr_id:
        stall = await session.scalar(select(Stall).where(Stall.pey_qr_id == parsed.qr_id))
        if stall is not None:
            return stall, None
        row = (
            await session.execute(
                select(Stall, AmountCharge.id)
                .join(AmountCharge, AmountCharge.stall_id == Stall.id)
                .where(AmountCharge.pey_qr_id == parsed.qr_id)
            )
        ).first()
        if row is not None:
            return row[0], row[1]
    if not parsed.stall_public_id:
        return None, None
    stall = await session.scalar(select(Stall).where(Stall.public_id == parsed.stall_public_id))
    if stall is None:
        return None, None
    charge_id = None
    if parsed.amount_charge_ref and parsed.amount_charge_ref.isdigit():
        charge_id = await session.scalar(
            select(AmountCharge.id).where(
                AmountCharge.id == int(parsed.amount_charge_ref), AmountCharge.stall_id == stall.id
            )
        )
    return stall, charge_id


@dataclass(frozen=True)
class PilonSnapshot:
    position: int | None = None
    every: int | None = None
    reward: bool = False


def is_counted(stall: Stall, amount_centavos: int) -> bool:
    """Rule 2: the pilón is on and the amount reaches the minimum (if any)."""
    return stall.pilon_enabled and (
        stall.pilon_min_centavos is None or amount_centavos >= stall.pilon_min_centavos
    )


async def _count_for_pilon(
    session: AsyncSession, stall: Stall, fingerprint: str, amount_centavos: int, paid_at: datetime
) -> PilonSnapshot:
    """Counting rule (SPEC 02 section 5.2). Must run in the payment's transaction."""
    table = PayerStallStats.__table__
    # 1. One atomic upsert that takes the row lock until the transaction ends, so
    #    concurrent payments of the same payer at the same stall count one by one.
    insert = pg_insert(table).values(
        stall_id=stall.id,
        payer_fingerprint=fingerprint,
        payments_total=1,
        count_since_reward=0,
        rewards_total=0,
        first_paid_at=paid_at,
        last_paid_at=paid_at,
    )
    count_before = (
        await session.execute(
            insert.on_conflict_do_update(
                index_elements=[table.c.stall_id, table.c.payer_fingerprint],
                set_={
                    "payments_total": table.c.payments_total + 1,
                    # A recovered payment can be older than the last one seen.
                    "first_paid_at": func.least(table.c.first_paid_at, insert.excluded.first_paid_at),
                    "last_paid_at": func.greatest(table.c.last_paid_at, insert.excluded.last_paid_at),
                },
            ).returning(table.c.count_since_reward)
        )
    ).scalar_one()

    # 2. Not counted: the snapshot stays empty.
    if not is_counted(stall, amount_centavos):
        return PilonSnapshot()

    # 3. ">= N" keeps the rule right when the owner lowers N mid-cycle.
    every = stall.pilon_every
    position = count_before + 1
    reward = position >= every
    await session.execute(
        update(table)
        .where(table.c.stall_id == stall.id, table.c.payer_fingerprint == fingerprint)
        .values(
            count_since_reward=0 if reward else position,
            rewards_total=table.c.rewards_total + (1 if reward else 0),
        )
    )
    return PilonSnapshot(position=position, every=every, reward=reward)


async def record_payment(
    session: AsyncSession,
    stall: Stall,
    facts: PaymentFacts,
    *,
    source: str,
    received_at: datetime,
    webhook_event_id: int | None = None,
    amount_charge_id: int | None = None,
) -> dict[str, Any] | None:
    """Insert the payment and count it, inside the caller's open transaction.

    A payment to an amount charge's QR (SPEC 12) is an ordinary payment of the
    stall: same insert, same pilón counting. It also adds one to the charge's
    `payments_count`, whatever the charge's state (cancelled or expired on the
    Caja, or paid before): a payment is never dropped. From the second payment
    on, the event says so (`amount_charge_repeat`).

    Returns the live event to publish AFTER the caller commits, or None when the
    pey transaction id already exists (nothing is changed in that case). The
    unique constraint on `pey_transaction_id` is what makes a webhook and a
    reconciliation pass racing on one transaction produce a single payment.
    """
    payment_id = await session.scalar(
        pg_insert(Payment)
        .values(
            stall_id=stall.id,
            webhook_event_id=webhook_event_id,
            pey_transaction_id=facts.transaction_id,
            tracking_key=facts.tracking_key,
            amount_centavos=facts.amount_centavos,
            bank_code=facts.bank_code,
            bank_name=facts.bank_name,
            payer_fingerprint=facts.payer_fingerprint,
            paid_at=facts.paid_at,
            received_at=received_at,
            source=source,
            amount_charge_id=amount_charge_id,
        )
        .on_conflict_do_nothing(index_elements=[Payment.pey_transaction_id])
        .returning(Payment.id)
    )
    if payment_id is None:
        return None

    repeat = False
    if amount_charge_id is not None:
        paid_count = await session.scalar(
            update(AmountCharge)
            .where(AmountCharge.id == amount_charge_id)
            .values(
                payments_count=AmountCharge.payments_count + 1,
                first_paid_at=func.coalesce(AmountCharge.first_paid_at, facts.paid_at or received_at),
            )
            .returning(AmountCharge.payments_count)
        )
        repeat = (paid_count or 0) > 1

    snapshot = await _count_for_pilon(
        session, stall, facts.payer_fingerprint, facts.amount_centavos, facts.paid_at or received_at
    )
    row = (
        await session.execute(
            update(Payment.__table__)
            .where(Payment.__table__.c.id == payment_id)
            .values(
                pilon_position=snapshot.position,
                pilon_every=snapshot.every,
                pilon_reward=snapshot.reward,
            )
            .returning(*Payment.__table__.c)
        )
    ).one()
    return payment_event(row, say_progress=stall.pilon_say_progress, amount_charge_repeat=repeat)
