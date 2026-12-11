#!/usr/bin/env python3
"""Honor a payer's deletion request (SPEC 04 section 4.4, ADR-18).

The payer writes to the contact address with the account number that paid and
the stall's name. Juan runs this script on the Fly machine and types that
account number at the hidden prompt (STANDARD INPUT, never an argument, so it
never lands in shell history or in a process list). Do not `echo` it into a
pipe: that would put it in the shell history.

    fly ssh console -a marchante
    /venv/bin/python /app/scripts/forget_payer.py [--stall PUBLIC_ID]           # dry run
    /venv/bin/python /app/scripts/forget_payer.py [--stall PUBLIC_ID] --apply   # do it

The account number lives only in this process's memory, long enough to compute
its fingerprint with PAYER_FINGERPRINT_PEPPER (the same HMAC the webhook uses).
It is never stored, printed or logged, and neither is the fingerprint.

Dry run (the default) prints, per stall, how many payments and pilón count rows
match. With --apply, in one transaction:
  - the payer's `payer_stall_stats` rows are deleted (their pilón count);
  - each matching payment gets a new random fingerprint of its own, so the
    payments can no longer be linked to each other or to the payer, while every
    amount, payment count and pilón given stays true for the merchant;
  - the payment's tracking key is cleared, in `payments` and in every stored
    (already redacted) webhook payload of those transactions, including
    redeliveries stored as `duplicate` that no payment points to.
The pey transaction id is kept: payment recovery uses it to know the payment is
already stored, and would otherwise import it again under the payer's
fingerprint.
"""

import argparse
import asyncio
import getpass
import re
import secrets
import sys
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, TextIO

ROOT = Path(__file__).resolve().parent.parent
for candidate in (ROOT / "backend", ROOT):  # repo checkout, or /app in the image
    if (candidate / "app" / "__init__.py").is_file():
        sys.path.insert(0, str(candidate))
        break

from sqlalchemy import delete, func, or_, select, update  # noqa: E402

from app.config import get_settings  # noqa: E402
from app.db import dispose_engine, get_sessionmaker  # noqa: E402
from app.models import PayerStallStats, Payment, Stall, WebhookEvent  # noqa: E402
from app.privacy import clabe_digits, payer_fingerprint  # noqa: E402

_TRACKING_KEY = re.compile(r"tracking_?key|clave_?rastreo", re.IGNORECASE)


@dataclass
class StallCounts:
    payments: int = 0
    stats_rows: int = 0


@dataclass
class ForgetResult:
    per_stall: dict[str, StallCounts] = field(default_factory=lambda: defaultdict(StallCounts))
    applied: bool = False

    @property
    def payments(self) -> int:
        return sum(c.payments for c in self.per_stall.values())

    @property
    def stats_rows(self) -> int:
        return sum(c.stats_rows for c in self.per_stall.values())


def read_account(stream: TextIO) -> str:
    """The account number's digits, from a hidden prompt on a terminal or one line of a pipe."""
    if stream.isatty():
        raw = getpass.getpass("Número de cuenta (CLABE) que pagó: ")
    else:
        raw = stream.readline()
    return clabe_digits(raw.strip())


def without_tracking_key(value: Any) -> Any:
    """A copy of a stored payload with every tracking key value set to null."""
    if isinstance(value, dict):
        return {k: (None if _TRACKING_KEY.search(str(k)) else without_tracking_key(v)) for k, v in value.items()}
    if isinstance(value, list):
        return [without_tracking_key(v) for v in value]
    return value


def is_valid_clabe(digits: str) -> bool:
    """18 digits whose last one is the CLABE check digit (weights 3, 7, 1)."""
    if len(digits) != 18:
        return False
    weights = (3, 7, 1) * 6
    total = sum(int(d) * w % 10 for d, w in zip(digits[:17], weights))
    return (10 - total % 10) % 10 == int(digits[17])


def new_fingerprint() -> str:
    """Random, same shape as a real fingerprint (64 hex), unique to one payment."""
    return secrets.token_hex(32)


async def forget(digits: str, stall_public_id: str | None, apply: bool) -> ForgetResult:
    pepper = get_settings().payer_fingerprint_pepper
    if not pepper:
        raise SystemExit("PAYER_FINGERPRINT_PEPPER is not configured.")
    fingerprint = payer_fingerprint(digits, pepper)
    result = ForgetResult(applied=apply)

    async with get_sessionmaker()() as session, session.begin():
        stall_filter = []
        if stall_public_id:
            stall_id = await session.scalar(select(Stall.id).where(Stall.public_id == stall_public_id))
            if stall_id is None:
                raise SystemExit("No stall has that public id.")
            stall_filter = [Stall.id == stall_id]

        payment_counts = await session.execute(
            select(Stall.public_id, func.count(Payment.id))
            .join(Payment, Payment.stall_id == Stall.id)
            .where(Payment.payer_fingerprint == fingerprint, *stall_filter)
            .group_by(Stall.public_id)
        )
        for public_id, n in payment_counts:
            result.per_stall[public_id].payments = n
        stats_counts = await session.execute(
            select(Stall.public_id, func.count())
            .select_from(PayerStallStats)
            .join(Stall, Stall.id == PayerStallStats.stall_id)
            .where(PayerStallStats.payer_fingerprint == fingerprint, *stall_filter)
            .group_by(Stall.public_id)
        )
        for public_id, n in stats_counts:
            result.per_stall[public_id].stats_rows = n

        if not apply:
            return result

        in_stall = [Payment.stall_id.in_(select(Stall.id).where(*stall_filter))] if stall_filter else []
        stats_in_stall = (
            [PayerStallStats.stall_id.in_(select(Stall.id).where(*stall_filter))] if stall_filter else []
        )
        payments = (
            await session.execute(
                select(Payment.id, Payment.webhook_event_id, Payment.pey_transaction_id)
                .where(Payment.payer_fingerprint == fingerprint, *in_stall)
                .with_for_update()
            )
        ).all()
        for payment_id, _, _ in payments:
            await session.execute(
                update(Payment)
                .where(Payment.id == payment_id)
                .values(payer_fingerprint=new_fingerprint(), tracking_key=None)
            )
        event_ids = [event_id for _, event_id, _ in payments if event_id is not None]
        transaction_ids = [tx for _, _, tx in payments if tx]
        # The linked events, plus any other stored event of the same transactions:
        # a late webhook for a recovered payment, or a redelivery, is stored as
        # `duplicate` with its own copy of the payload and no payment points to it.
        conditions = []
        if event_ids:
            conditions.append(WebhookEvent.id.in_(event_ids))
        if transaction_ids:
            conditions.append(WebhookEvent.payload_redacted["transactionId"].astext.in_(transaction_ids))
        if conditions:
            events = (
                await session.execute(select(WebhookEvent.id, WebhookEvent.payload_redacted).where(or_(*conditions)))
            ).all()
            for event_id, payload in events:
                if payload is not None:
                    await session.execute(
                        update(WebhookEvent)
                        .where(WebhookEvent.id == event_id)
                        .values(payload_redacted=without_tracking_key(payload))
                    )
        await session.execute(
            delete(PayerStallStats).where(PayerStallStats.payer_fingerprint == fingerprint, *stats_in_stall)
        )
    return result


def report(result: ForgetResult) -> str:
    lines = []
    for public_id in sorted(result.per_stall):
        c = result.per_stall[public_id]
        lines.append(f"stall {public_id}: payments {c.payments}, pilón count rows {c.stats_rows}")
    verb = "unlinked" if result.applied else "would unlink"
    lines.append(f"total: {verb} {result.payments} payment(s), "
                 f"{'deleted' if result.applied else 'would delete'} {result.stats_rows} pilón count row(s)")
    if not result.applied:
        lines.append("dry run: nothing changed. Run again with --apply to do it.")
    return "\n".join(lines)


async def main() -> None:
    parser = argparse.ArgumentParser(
        description="Unlink a payer's payments and delete their pilón counts. "
        "The account number is read from standard input, never from an argument."
    )
    parser.add_argument("--stall", metavar="PUBLIC_ID", help="only this stall (its public id, as in /qr/PUBLIC_ID)")
    parser.add_argument("--apply", action="store_true", help="make the change (default: dry run)")
    args = parser.parse_args()
    digits = read_account(sys.stdin)
    if not digits:
        raise SystemExit("No account number on standard input.")
    if not is_valid_clabe(digits):
        # Not an error: pey may relay card- or phone-based accounts (DECISIONS B7).
        # But a typo matches nothing, so say so before anyone is told "no data".
        print(
            f"warning: the input has {len(digits)} digits and is not a valid 18-digit CLABE; "
            "check it if nothing matches.",
            file=sys.stderr,
        )
    try:
        result = await forget(digits, args.stall, args.apply)
    finally:
        await dispose_engine()
    del digits
    print(report(result))


if __name__ == "__main__":
    asyncio.run(main())
