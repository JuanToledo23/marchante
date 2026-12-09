#!/usr/bin/env python3
"""DEVELOPMENT ONLY: post a signed, simulated pey payment webhook to a LOCAL server.

This is the only way a simulated payment exists in Marchante (SPEC 7.7). It refuses
to run against any host other than localhost / 127.0.0.1.

Usage (from the repository root, with the local server running):
    uv run --project backend python scripts/send_test_webhook.py --qr-id <pey_qr_id> --amount 187.50
    uv run --project backend python scripts/send_test_webhook.py --stall <public_id> --amount 0.01

The secret is read from PEY_WEBHOOK_SECRET (environment or .env); it is never printed.
"""

import argparse
import json
import os
import sys
import uuid
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlparse

import httpx
from standardwebhooks import Webhook

ALLOWED_HOSTS = {"localhost", "127.0.0.1"}
# Synthetic, not a real account. Used only to exercise fingerprinting locally.
SAMPLE_CLABE = "012180098765432107"


def load_secret() -> str:
    secret = os.environ.get("PEY_WEBHOOK_SECRET", "")
    env_file = Path(__file__).resolve().parent.parent / ".env"
    if not secret and env_file.is_file():
        for line in env_file.read_text().splitlines():
            if line.startswith("PEY_WEBHOOK_SECRET="):
                secret = line.split("=", 1)[1].strip().strip('"').strip("'")
    if not secret:
        sys.exit("PEY_WEBHOOK_SECRET is not set (environment or .env).")
    return secret


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--url", default="http://localhost:8080/webhooks/pey")
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--qr-id", help="the stall's pey_qr_id (codiQrId)")
    target.add_argument("--stall", help="the stall's public_id (matched via metadata)")
    parser.add_argument("--amount", default="0.01", help="pesos, e.g. 187.50")
    parser.add_argument("--bank-code", default="40012", help="5-digit Banxico code")
    parser.add_argument("--transaction-id", default=None)
    parser.add_argument("--webhook-id", default=None)
    parser.add_argument("--clabe", default=SAMPLE_CLABE, help="synthetic payer CLABE")
    args = parser.parse_args()

    host = urlparse(args.url).hostname
    if host not in ALLOWED_HOSTS:
        sys.exit(f"Refusing to send a simulated payment to '{host}'. Only localhost/127.0.0.1 are allowed.")

    body = {
        "type": "codi.qr.payment_received",
        "amount": float(args.amount),
        "apiKeyId": "LOCAL-DEV",
        "codiQrId": args.qr_id or "LOCAL-UNKNOWN-QR",
        "concept": "Simulacion local",
        "datePaid": int(datetime.now(UTC).timestamp()),
        "numRef": "1",
        "transactionId": args.transaction_id or f"LOCAL{uuid.uuid4().hex[:20].upper()}",
        "metadata": {
            "clabe": args.clabe,
            "bankCode": int(args.bank_code),
            "accountType": 40,
            "description": "Simulacion local",
            "trackingKey": f"LOCAL{uuid.uuid4().hex[:12].upper()}",
            "externalMetadata": {"stall_id": args.stall} if args.stall else {},
        },
    }
    raw = json.dumps(body)
    msg_id = args.webhook_id or f"msg_local_{uuid.uuid4().hex}"
    now = datetime.now(UTC)
    headers = {
        "content-type": "application/json",
        "webhook-id": msg_id,
        "webhook-timestamp": str(int(now.timestamp())),
        "webhook-signature": Webhook(load_secret()).sign(msg_id, now, raw),
    }
    response = httpx.post(args.url, content=raw, headers=headers, timeout=10)
    print(f"webhook-id={msg_id} -> HTTP {response.status_code} {response.text}")


if __name__ == "__main__":
    main()
