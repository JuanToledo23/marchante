#!/usr/bin/env python3
"""Run by Juan AFTER the first real payment. Writes INVESTIGATION_pey_payloads.md.

It documents what pey really sends, against what SPEC 01 section 6 assumed:
  * the redacted body and the header names of the stored webhook events;
  * GET /transaction/{id} and GET /transaction/codi/qr/{id} for that payment
    (every CLABE redacted before anything is written);
  * a list of differences against section 6, each citing its source, and a
    "Could not verify" section for everything not confirmed.

It needs DATABASE_URL and PEY_API_KEY, so the simplest place to run it is the
production machine (see RUNBOOK_first_real_payment.md):

    fly ssh console -C "python scripts/investigate_pey.py --stdout" > INVESTIGATION_pey_payloads.md

Locally (with a .env that points at the right database) it writes the file at
the repository root. The output file is git-ignored and must never be committed.
"""

import argparse
import asyncio
import json
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
for candidate in (ROOT / "backend", ROOT):  # repo checkout, or /app in the image
    if (candidate / "app" / "__init__.py").is_file():
        sys.path.insert(0, str(candidate))
        break

import httpx  # noqa: E402
from sqlalchemy import select  # noqa: E402

from app.config import get_settings  # noqa: E402
from app.db import dispose_engine, get_sessionmaker  # noqa: E402
from app.models import Payment, Stall, WebhookEvent  # noqa: E402
from app.payload import find_value  # noqa: E402
from app.privacy import redact  # noqa: E402

EVENT_SQL = "SELECT id, webhook_id, event_type, status, received_at, header_names, payload_redacted FROM webhook_events ORDER BY id DESC LIMIT {n}"


def fenced(value: Any) -> str:
    return "```json\n" + json.dumps(value, indent=2, ensure_ascii=False, default=str) + "\n```"


def type_name(value: Any) -> str:
    return "absent" if value is None else type(value).__name__


async def pey_get(path: str) -> tuple[int | None, Any]:
    settings = get_settings()
    try:
        async with httpx.AsyncClient(base_url=settings.pey_api_base, timeout=20) as client:
            response = await client.get(path, headers={"Authorization": f"Bearer {settings.pey_api_key}"})
    except httpx.HTTPError as exc:
        return None, {"request_failed": type(exc).__name__}
    try:
        body: Any = response.json()
    except ValueError:
        body = {"non_json_body_length": len(response.text)}
    return response.status_code, redact(body)  # every 18-digit run and CLABE-like key redacted


async def build_report(limit: int) -> str:
    out: list[str] = []
    differences: list[str] = []
    matches: list[str] = []
    unverified: list[str] = [
        "pey's webhook retry policy (no failed delivery was provoked).",
    ]

    async with get_sessionmaker()() as session:
        events = (await session.scalars(select(WebhookEvent).order_by(WebhookEvent.id.desc()).limit(limit))).all()
        payment = await session.scalar(select(Payment).order_by(Payment.id.desc()).limit(1))
        stall = await session.get(Stall, payment.stall_id) if payment else None
        qr_payment_count = 0
        if stall:
            qr_payment_count = len(
                (await session.scalars(select(Payment.id).where(Payment.stall_id == stall.id))).all()
            )

    out.append("# INVESTIGATION — pey payloads (stage 1)\n")
    out.append(f"Generated {datetime.now(UTC).isoformat()} by `scripts/investigate_pey.py`. "
               "All CLABEs are redacted. Do not commit this file.\n")

    # --- 1. Webhook events -------------------------------------------------
    out.append("## 1. Stored webhook events\n")
    out.append(f"Source: `{EVENT_SQL.format(n=limit)}`\n")
    if not events:
        out.append("No webhook events stored.\n")
        unverified.append("Everything about the webhook body: no event has been stored yet.")
    for ev in events:
        out.append(f"### webhook_events.id={ev.id} — `{ev.event_type}` — status `{ev.status}` — {ev.received_at.isoformat()}\n")
        out.append(f"Header names: `{', '.join(ev.header_names or []) or '(not recorded)'}`\n")
        out.append(fenced(ev.payload_redacted) + "\n")

    qr_event = next((e for e in events if e.event_type == "codi.qr.payment_received" and isinstance(e.payload_redacted, dict)), None)
    if qr_event:
        body = qr_event.payload_redacted
        src = f"webhook_events.id={qr_event.id} (section 1)"
        top = set(body)
        nested = {k for k in ("data", "metadata") if isinstance(body.get(k), dict)}
        out_shape = f"top-level keys {sorted(top)}; nested objects {sorted(nested)}"
        matches.append(f"Body shape: {out_shape}. Source: {src}.")
        expectations = {
            "amount": "amount", "datePaid": "datePaid", "concept": "concept", "numRef": "numRef",
            "transactionId": "transactionId", "codiQrId": "codiQrId", "clabe": "clabe",
            "bankCode": "bankCode", "accountType": "accountType", "trackingKey": "trackingKey",
            "stall_id (creation metadata)": "stall_id",
        }
        for label, key in expectations.items():
            value = find_value(body, (key,))
            if value is None:
                differences.append(f"`{label}` was NOT found anywhere in the body. Source: {src}.")
            else:
                where = "top level" if key in top else "nested"
                matches.append(f"`{label}` present ({where}), JSON type `{type_name(value)}`. Source: {src}.")
        amount = find_value(body, ("amount",))
        if amount is not None and not isinstance(amount, (int, float)):
            differences.append(f"`amount` is a {type_name(amount)}, section 6 assumed a number in pesos. Source: {src}.")
        bank = find_value(body, ("bankCode",))
        if bank is not None:
            digits = "".join(c for c in str(bank) if c.isdigit())
            matches.append(f"Bank code format: {len(digits)} digits (value `{bank}`), JSON type `{type_name(bank)}`. Source: {src}.")
        if "metadata" in top and isinstance(body["metadata"], dict) and "externalMetadata" in body["metadata"]:
            differences.append("Creation metadata comes back nested under `metadata.externalMetadata`, not directly in `metadata` as section 6 says. Source: " + src + ".")
        if "type" not in top:
            differences.append(f"No top-level `type` field. Source: {src}.")
    else:
        unverified.append("Field names of a real `codi.qr.payment_received` body: none stored.")

    # --- 2. Transaction endpoints -----------------------------------------
    out.append("## 2. pey transaction endpoints\n")
    if payment and payment.pey_transaction_id:
        path = f"/transaction/{payment.pey_transaction_id}"
        status, body = await pey_get(path)
        out.append(f"### `GET {path}` → HTTP {status}\n")
        out.append(f"Source: payments.id={payment.id} (latest payment).\n")
        out.append(fenced(body) + "\n")
        if status == 200 and isinstance(body, dict):
            matches.append(f"`GET {path}` returns keys {sorted(body)}. Source: that request.")
            if "status" in body:
                matches.append(f"Transaction status value `{body.get('status')}`. Source: `GET {path}`.")
        else:
            unverified.append(f"`GET {path}` did not return 200 (got {status}).")
    else:
        unverified.append("`GET /transaction/{id}`: no payment with a transaction id stored.")

    if stall:
        path = f"/transaction/codi/qr/{stall.pey_qr_id}"
        status, body = await pey_get(path)
        out.append(f"### `GET {path}` → HTTP {status}\n")
        out.append(f"Source: stalls.id={stall.id} (stall of the latest payment); this QR has {qr_payment_count} payment(s) in our database.\n")
        out.append(fenced(body) + "\n")
        if status == 200 and isinstance(body, dict):
            items = body.get("items")
            if isinstance(items, list):
                matches.append(f"`GET {path}` returns `items` (a list of {len(items)}) and nextToken={body.get('nextToken')!r}. Source: that request.")
                if qr_payment_count >= 2:
                    matches.append(f"Multi-paid QR: our DB has {qr_payment_count} payments, pey lists {len(items)} items. Source: that request + `SELECT count(*) FROM payments WHERE stall_id={stall.id}`.")
                else:
                    unverified.append("What the QR endpoint returns for a QR paid several times: only one payment so far. Pay the same QR twice and rerun.")
            else:
                differences.append(f"`GET {path}` has no `items` list; keys {sorted(body)}. Source: that request.")
        else:
            unverified.append(f"`GET {path}` did not return 200 (got {status}).")
    else:
        unverified.append("`GET /transaction/codi/qr/{id}`: no payment stored, so no QR to query.")

    # --- 3. Comparison ------------------------------------------------------
    out.append("## 3. Differences against SPEC 01 section 6\n")
    out.extend([f"- {d}" for d in differences] or ["- None found."])
    out.append("\n## 4. Confirmed\n")
    out.extend([f"- {m}" for m in matches] or ["- Nothing confirmed."])
    out.append("\n## 5. Could not verify\n")
    out.extend(f"- {u}" for u in unverified)
    out.append("")
    return "\n".join(out)


async def main() -> None:
    parser = argparse.ArgumentParser(description="Write INVESTIGATION_pey_payloads.md")
    parser.add_argument("--limit", type=int, default=10, help="number of latest webhook events to include")
    parser.add_argument("--stdout", action="store_true", help="print instead of writing the file")
    args = parser.parse_args()
    try:
        report = await build_report(args.limit)
    finally:
        await dispose_engine()
    if args.stdout:
        sys.stdout.write(report)
    else:
        path = ROOT / "INVESTIGATION_pey_payloads.md"
        path.write_text(report)
        print(f"Wrote {path}")


if __name__ == "__main__":
    asyncio.run(main())
