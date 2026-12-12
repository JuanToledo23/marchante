import json
import os
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import text
from standardwebhooks import Webhook

from app.db import get_engine

# Synthetic CLABEs for tests only (not real accounts). Distinctive digit runs so a
# leak is easy to grep.
TEST_CLABE = "012180098765432107"
OTHER_CLABE = "072180011223344556"

ALL_TABLES = ("stalls", "devices", "webhook_events", "webhook_rejections", "payments", "payer_stall_stats")


def qr_payment_body(
    qr_id: str = "QRTEST0001",
    *,
    amount: Any = 187.0,
    transaction_id: str | None = None,
    clabe: Any = TEST_CLABE,
    bank_code: Any = 40012,
    stall_public_id: str | None = None,
    event_type: str = "codi.qr.payment_received",
    tracking_key: str | None = None,
) -> dict[str, Any]:
    """Shape documented at docs.pey.mx (flat body, payer data inside `metadata`)."""
    metadata: dict[str, Any] = {
        "bankCode": bank_code,
        "accountType": 40,
        "description": "Pago CoDi",
        "trackingKey": tracking_key or "CODI" + uuid.uuid4().hex[:16].upper(),
        "externalMetadata": {"stall_id": stall_public_id} if stall_public_id else {},
    }
    if clabe is not None:
        metadata["clabe"] = clabe
    body: dict[str, Any] = {
        "type": event_type,
        "apiKeyId": "01KEYTEST",
        "codiQrId": qr_id,
        "concept": "Polleria Test",
        "datePaid": int(datetime.now(UTC).timestamp()),
        "numRef": "1",
        "transactionId": transaction_id or ("01TX" + uuid.uuid4().hex[:22].upper()),
        "metadata": metadata,
    }
    if amount is not None:
        body["amount"] = amount
    return body


def signed(body: dict[str, Any] | str, webhook_id: str | None = None, secret: str | None = None):
    raw = body if isinstance(body, str) else json.dumps(body)
    msg_id = webhook_id or ("msg_" + uuid.uuid4().hex)
    now = datetime.now(UTC)
    signature = Webhook(secret or os.environ["PEY_WEBHOOK_SECRET"]).sign(msg_id, now, raw)
    headers = {
        "content-type": "application/json",
        "webhook-id": msg_id,
        "webhook-timestamp": str(int(now.timestamp())),
        "webhook-signature": signature,
    }
    return raw, headers


async def table_dump() -> str:
    """Every row of every table as text, for leak assertions."""
    parts = []
    async with get_engine().connect() as conn:
        for table in ALL_TABLES:
            rows = (await conn.execute(text(f"SELECT row_to_json(t)::text FROM {table} t"))).scalars().all()
            parts.extend(rows)
    return "\n".join(parts)


async def count(table: str, where: str = "TRUE") -> int:
    async with get_engine().connect() as conn:
        return (await conn.execute(text(f"SELECT count(*) FROM {table} WHERE {where}"))).scalar_one()


async def make_stall(
    public_id: str = "pubTEST1",
    qr_id: str = "QRTEST0001",
    token: str = "caja-token-test-0001",
    owner_token: str | None = None,
) -> int:
    """A stall and its device 1, whose token is `token` (as admin creates them)."""
    async with get_engine().begin() as conn:
        stall_id = (
            await conn.execute(
                text(
                    "INSERT INTO stalls (public_id, caja_token, owner_token, name, pey_qr_id, qr_string) "
                    "VALUES (:p, :t, :o, 'Pollería Doña Mari', :q, :s) RETURNING id"
                ),
                {
                    "p": public_id,
                    "t": token,
                    "o": owner_token or f"owner-{token}",
                    "q": qr_id,
                    "s": '{"TYP":20,"v":{"DEV":"x"}}',
                },
            )
        ).scalar_one()
        await conn.execute(
            text("INSERT INTO devices (stall_id, number, token) VALUES (:s, 1, :t)"), {"s": stall_id, "t": token}
        )
        return stall_id
