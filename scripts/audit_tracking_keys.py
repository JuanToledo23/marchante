#!/usr/bin/env python3
"""Check whether stored tracking keys contain the payer's CLABE (SPEC 02 section 5.8).

Stage 1 stored `payments.tracking_key` exactly as pey sent it. Whether a real
CoDi tracking key embeds the payer CLABE is unverified, so this script checks
every stored key without ever seeing a CLABE: for each payment it slides an
18-digit window over the tracking key, fingerprints each window with
PAYER_FINGERPRINT_PEPPER (the same HMAC as `app.privacy.payer_fingerprint`)
and compares it with the row's `payer_fingerprint`.

It prints counts only, never a key or a digit:

    checked N, containing the payer CLABE: M

With --fix it replaces each matching window with "[redacted]" and also prints
how many rows it changed. Run it on the Fly machine, where DATABASE_URL and the
pepper already exist (see RUNBOOK_pilon_real_test.md):

    fly ssh console -a marchante -C "/venv/bin/python /app/scripts/audit_tracking_keys.py"
    fly ssh console -a marchante -C "/venv/bin/python /app/scripts/audit_tracking_keys.py --fix"
"""

import argparse
import asyncio
import sys
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
for candidate in (ROOT / "backend", ROOT):  # repo checkout, or /app in the image
    if (candidate / "app" / "__init__.py").is_file():
        sys.path.insert(0, str(candidate))
        break

from sqlalchemy import select, update  # noqa: E402

from app.config import get_settings  # noqa: E402
from app.db import dispose_engine, get_sessionmaker  # noqa: E402
from app.models import Payment  # noqa: E402
from app.privacy import REDACTED, payer_fingerprint  # noqa: E402

CLABE_LENGTH = 18
BATCH = 500


@dataclass
class AuditResult:
    checked: int = 0
    containing: int = 0
    changed: int = 0


def clabe_windows(tracking_key: str, fingerprint: str, pepper: str) -> list[int]:
    """Start positions of 18-digit windows whose fingerprint equals the payer's."""
    starts: list[int] = []
    i = 0
    while i + CLABE_LENGTH <= len(tracking_key):
        window = tracking_key[i : i + CLABE_LENGTH]
        if window.isdigit() and window.isascii() and payer_fingerprint(window, pepper) == fingerprint:
            starts.append(i)
            i += CLABE_LENGTH  # matches cannot overlap
        else:
            i += 1
    return starts


def without_windows(tracking_key: str, starts: list[int]) -> str:
    out = tracking_key
    for start in reversed(starts):
        out = out[:start] + REDACTED + out[start + CLABE_LENGTH :]
    return out


async def audit(fix: bool) -> AuditResult:
    pepper = get_settings().payer_fingerprint_pepper
    if not pepper:
        raise SystemExit("PAYER_FINGERPRINT_PEPPER is not configured.")
    result = AuditResult()
    after = 0
    while True:
        async with get_sessionmaker()() as session, session.begin():
            rows = (
                await session.execute(
                    select(Payment.id, Payment.tracking_key, Payment.payer_fingerprint)
                    .where(Payment.id > after, Payment.tracking_key.is_not(None))
                    .order_by(Payment.id)
                    .limit(BATCH)
                )
            ).all()
            for payment_id, tracking_key, fingerprint in rows:
                result.checked += 1
                starts = clabe_windows(tracking_key, fingerprint, pepper)
                if not starts:
                    continue
                result.containing += 1
                if fix:
                    await session.execute(
                        update(Payment)
                        .where(Payment.id == payment_id)
                        .values(tracking_key=without_windows(tracking_key, starts))
                    )
                    result.changed += 1
        if len(rows) < BATCH:
            return result
        after = rows[-1][0]


async def main() -> None:
    parser = argparse.ArgumentParser(description="Count stored tracking keys that contain the payer CLABE.")
    parser.add_argument("--fix", action="store_true", help='replace each match with "[redacted]"')
    args = parser.parse_args()
    try:
        result = await audit(args.fix)
    finally:
        await dispose_engine()
    print(f"checked {result.checked}, containing the payer CLABE: {result.containing}")
    if args.fix:
        print(f"changed {result.changed}")


if __name__ == "__main__":
    asyncio.run(main())
