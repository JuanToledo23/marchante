import asyncio
import json
import logging
import time

import pytest
from sqlalchemy import text

from app import intake
from app.broadcaster import broadcaster
from app.db import get_engine
from tests.helpers import (
    OTHER_CLABE,
    TEST_CLABE,
    count,
    make_stall,
    qr_payment_body,
    signed,
    table_dump,
)

URL = "/webhooks/pey"


async def post(client, body, webhook_id=None, **kw):
    raw, headers = signed(body, webhook_id, **kw)
    return await client.post(URL, content=raw, headers=headers)


async def event_status(webhook_id: str) -> str:
    async with get_engine().connect() as conn:
        return (
            await conn.execute(
                text("SELECT status FROM webhook_events WHERE webhook_id = :w"), {"w": webhook_id}
            )
        ).scalar_one()


@pytest.fixture
async def stall_id():
    return await make_stall()


@pytest.fixture
def listener(stall_id):
    queue = broadcaster.subscribe(stall_id)
    yield queue
    broadcaster.unsubscribe(stall_id, queue)


# --- signature -------------------------------------------------------------


async def test_valid_signature_creates_payment_and_publishes(client, stall_id, listener):
    started = time.perf_counter()
    resp = await post(client, qr_payment_body(amount=187.5), "msg_valid")
    event = await asyncio.wait_for(listener.get(), timeout=1)
    elapsed = time.perf_counter() - started

    assert resp.status_code == 200
    assert resp.json() == {"status": "processed"}
    assert elapsed < 1.0, f"receipt to emission took {elapsed:.3f}s"
    assert event["amount_centavos"] == 18750
    assert event["bank_name"] == "BBVA"
    assert set(event) == {
        "id",
        "amount_centavos",
        "bank_name",
        "paid_at",
        "received_at",
        "age_reference_at",
        "pilon_position",
        "pilon_every",
        "pilon_reward",
        "say_progress",
        # SPEC 12: which amount charge was paid (none here), never payer data.
        "amount_charge_id",
        "amount_charge_repeat",
    }
    assert event["amount_charge_id"] is None and event["amount_charge_repeat"] is False
    assert await count("payments") == 1
    assert await event_status("msg_valid") == "processed"
    assert listener.empty()


async def test_invalid_signature_is_rejected_and_nothing_stored(client, stall_id, listener):
    raw, headers = signed(qr_payment_body(), "msg_bad")
    headers["webhook-signature"] = "v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="
    resp = await client.post(URL, content=raw, headers=headers)

    assert resp.status_code == 401
    assert await count("webhook_events") == 0
    assert await count("payments") == 0
    assert await count("webhook_rejections") == 1
    dump = await table_dump()
    assert TEST_CLABE not in dump
    assert "codi.qr.payment_received" not in dump  # no payload stored
    assert listener.empty()


async def test_wrong_secret_and_missing_headers_are_rejected(client, stall_id):
    other_secret = "whsec_" + "c2VjcmV0LXRoYXQtaXMtbm90LXRoZS1yZWFsLW9uZQ=="
    resp = await post(client, qr_payment_body(), secret=other_secret)
    assert resp.status_code == 401

    resp = await client.post(URL, content=json.dumps(qr_payment_body()), headers={"content-type": "application/json"})
    assert resp.status_code == 401

    raw, headers = signed(qr_payment_body())
    resp = await client.post(URL, content=raw.replace("187", "999"), headers=headers)  # tampered body
    assert resp.status_code == 401

    assert await count("webhook_rejections") == 3
    assert await count("webhook_events") == 0
    assert await count("payments") == 0


async def test_rejection_row_has_no_payload(client, stall_id):
    raw, headers = signed(qr_payment_body())
    headers["webhook-signature"] = "v1,bm9wZQ=="
    await client.post(URL, content=raw, headers=headers)
    async with get_engine().connect() as conn:
        row = (await conn.execute(text("SELECT reason, remote_ip FROM webhook_rejections"))).one()
    assert row.reason == "No matching signature found"
    assert TEST_CLABE not in row.reason


# --- idempotency -----------------------------------------------------------


async def test_same_webhook_id_twice_creates_one_payment(client, stall_id, listener):
    body = qr_payment_body()
    first = await post(client, body, "msg_dup")
    second = await post(client, body, "msg_dup")

    assert first.status_code == 200 and second.status_code == 200
    assert second.json() == {"status": "already_received"}
    assert await count("payments") == 1
    assert await count("webhook_events") == 1
    assert await event_status("msg_dup") == "processed"  # existing row unchanged
    assert listener.qsize() == 1


async def test_same_transaction_new_webhook_id_creates_one_payment(client, stall_id, listener):
    body = qr_payment_body(transaction_id="01TXSAME")
    await post(client, body, "msg_a")
    resp = await post(client, body, "msg_b")

    assert resp.json() == {"status": "duplicate"}
    assert await count("payments") == 1
    assert await event_status("msg_b") == "duplicate"
    assert listener.qsize() == 1


async def test_concurrent_identical_webhooks_one_payment_one_event(client, stall_id, listener):
    raw, headers = signed(qr_payment_body(), "msg_race")
    responses = await asyncio.gather(
        *(client.post(URL, content=raw, headers=headers) for _ in range(2))
    )
    await asyncio.sleep(0.1)

    assert all(r.status_code == 200 for r in responses)
    assert sorted(r.json()["status"] for r in responses) == ["already_received", "processed"]
    assert await count("payments") == 1
    assert listener.qsize() == 1


async def test_concurrent_same_transaction_different_webhook_ids(client, stall_id, listener):
    body = qr_payment_body(transaction_id="01TXRACE")
    requests = [signed(body, f"msg_race_{i}") for i in range(3)]
    responses = await asyncio.gather(
        *(client.post(URL, content=raw, headers=h) for raw, h in requests)
    )
    await asyncio.sleep(0.1)

    assert sorted(r.json()["status"] for r in responses) == ["duplicate", "duplicate", "processed"]
    assert await count("payments") == 1
    assert listener.qsize() == 1


async def test_failure_returns_500_and_retry_succeeds(client, stall_id, listener, monkeypatch):
    calls = {"n": 0}
    real = intake.payer_fingerprint

    def flaky(*args):
        calls["n"] += 1
        if calls["n"] == 1:
            raise RuntimeError("boom")
        return real(*args)

    monkeypatch.setattr(intake, "payer_fingerprint", flaky)
    body = qr_payment_body()
    first = await post(client, body, "msg_retry")
    assert first.status_code == 500
    assert await count("webhook_events") == 0  # nothing blocks the retry
    second = await post(client, body, "msg_retry")
    assert second.status_code == 200
    assert second.json() == {"status": "processed"}
    assert await count("payments") == 1
    assert listener.qsize() == 1


# --- statuses without a payment -------------------------------------------


async def test_unknown_event_type_is_ignored(client, stall_id, listener):
    resp = await post(client, qr_payment_body(event_type="codi.pn.payment_received"), "msg_pn")
    assert resp.json() == {"status": "ignored_type"}
    assert await event_status("msg_pn") == "ignored_type"
    assert await count("payments") == 0
    assert listener.empty()
    # Stored, but redacted.
    assert TEST_CLABE not in await table_dump()


async def test_unmatched_qr(client, stall_id, listener):
    resp = await post(client, qr_payment_body(qr_id="SOMEOTHERQR"), "msg_unmatched")
    assert resp.json() == {"status": "unmatched"}
    assert await count("payments") == 0
    assert listener.empty()


async def test_match_falls_back_to_metadata_stall_id(client, stall_id, listener):
    resp = await post(client, qr_payment_body(qr_id="UNKNOWNQR", stall_public_id="pubTEST1"))
    assert resp.json() == {"status": "processed"}
    assert listener.qsize() == 1


@pytest.mark.parametrize("amount", [None, "abc", 0, -5, "", "0.001", True])
async def test_missing_or_invalid_amount_needs_review(client, stall_id, listener, amount):
    resp = await post(client, qr_payment_body(amount=amount), "msg_amount")
    assert resp.json() == {"status": "needs_review"}
    assert await event_status("msg_amount") == "needs_review"
    assert await count("payments") == 0
    assert listener.empty()


async def test_absurd_amount_needs_review_instead_of_failing(client, stall_id, listener):
    """Regression: an amount too large for BIGINT made every retry fail with HTTP 500."""
    resp = await post(client, qr_payment_body(amount=1e17), "msg_huge")
    assert resp.status_code == 200
    assert resp.json() == {"status": "needs_review"}
    assert await event_status("msg_huge") == "needs_review"
    assert await count("payments") == 0
    assert listener.empty()


async def test_signed_body_that_is_not_json_needs_review(client, stall_id, listener):
    """Regression: a signed non-JSON body was stored as ignored_type (DECISIONS B3)."""
    raw, headers = signed("this is not json", "msg_notjson")
    resp = await client.post(URL, content=raw, headers=headers)
    assert resp.json() == {"status": "needs_review"}
    assert await event_status("msg_notjson") == "needs_review"
    assert await count("payments") == 0
    assert listener.empty()


async def test_amount_as_string_is_accepted(client, stall_id, listener):
    await post(client, qr_payment_body(amount="0.01"))
    event = await asyncio.wait_for(listener.get(), timeout=1)
    assert event["amount_centavos"] == 1


@pytest.mark.parametrize("skew_minutes", [-10, 10])
async def test_webhook_age_reference_is_our_clock_not_peys(client, stall_id, listener, skew_minutes):
    """A webhook payment whose datePaid is ten minutes behind or ahead of our clock
    is still measured from received_at, so the Caja speaks it."""
    from datetime import UTC, datetime, timedelta

    body = qr_payment_body()
    body["datePaid"] = int((datetime.now(UTC) + timedelta(minutes=skew_minutes)).timestamp())
    await post(client, body)
    event = await asyncio.wait_for(listener.get(), timeout=1)
    assert event["age_reference_at"] == event["received_at"]
    assert event["paid_at"] != event["received_at"]  # pey's time is kept, not used for age
    age = datetime.now(UTC) - datetime.fromisoformat(event["age_reference_at"])
    assert age < timedelta(seconds=120)
    listed = (await client.get("/api/caja/caja-token-test-0001/payments")).json()["payments"]
    assert listed[0]["age_reference_at"] == event["received_at"]


async def test_missing_transaction_id_needs_review(client, stall_id, listener):
    """Without a transaction id nothing makes the payment unique, so payment
    recovery could store and announce it a second time."""
    body = qr_payment_body()
    del body["transactionId"]
    resp = await post(client, body, "msg_notx")
    assert resp.json() == {"status": "needs_review"}
    assert await count("payments") == 0
    assert listener.empty()


@pytest.mark.parametrize("clabe", [None, "", "no-digits"])
async def test_missing_clabe_needs_review(client, stall_id, listener, clabe):
    resp = await post(client, qr_payment_body(clabe=clabe), "msg_noclabe")
    assert resp.json() == {"status": "needs_review"}
    assert await count("payments") == 0
    assert listener.empty()


async def test_nested_data_envelope_is_parsed(client, stall_id, listener):
    body = qr_payment_body()
    envelope = {"type": body.pop("type"), "timestamp": "2026-12-09T00:00:00Z", "data": body}
    resp = await post(client, envelope)
    assert resp.json() == {"status": "processed"}
    assert listener.qsize() == 1


async def test_bank_code_falls_back_to_clabe_prefix(client, stall_id, listener):
    await post(client, qr_payment_body(bank_code=None, clabe=OTHER_CLABE))
    event = await asyncio.wait_for(listener.get(), timeout=1)
    assert event["bank_name"] == "Banorte"
    async with get_engine().connect() as conn:
        assert (await conn.execute(text("SELECT bank_code FROM payments"))).scalar_one() == "072"


async def test_unknown_bank_code_has_no_name(client, stall_id, listener):
    await post(client, qr_payment_body(bank_code=40999))
    event = await asyncio.wait_for(listener.get(), timeout=1)
    assert event["bank_name"] is None


# --- privacy ---------------------------------------------------------------


async def test_clabe_never_in_database_or_logs(client, stall_id, caplog):
    caplog.set_level(logging.DEBUG)
    for name in ("sqlalchemy.engine", "uvicorn", "uvicorn.access", "app"):
        logging.getLogger(name).setLevel(logging.DEBUG)
    try:
        bodies = [
            qr_payment_body(),  # processed
            qr_payment_body(clabe=int(TEST_CLABE)),  # CLABE as a number
            qr_payment_body(qr_id="NOPE"),  # unmatched
            qr_payment_body(amount=None),  # needs_review
            qr_payment_body(event_type="codi.pn.payment_received"),  # ignored_type
        ]
        # A tracking key that embeds the payer CLABE (SPEC 02 section 5.8).
        bodies.append(qr_payment_body(tracking_key=f"3843CODI{TEST_CLABE}"))
        bodies.append(qr_payment_body(clabe=OTHER_CLABE, tracking_key=f"{OTHER_CLABE}X"))
        body_with_echo = qr_payment_body()
        body_with_echo["concept"] = f"pago de {TEST_CLABE}"
        body_with_echo["metadata"]["description"] = f"Cuenta {OTHER_CLABE} ordenante"
        bodies.append(body_with_echo)
        for body in bodies:
            assert (await post(client, body)).status_code == 200
        # A replay and a rejection too.
        raw, headers = signed(qr_payment_body())
        await client.post(URL, content=raw, headers=headers)
        await client.post(URL, content=raw, headers=headers)
        headers["webhook-signature"] = "v1,bm9wZQ=="
        await client.post(URL, content=raw, headers=headers)
    finally:
        for name in ("sqlalchemy.engine", "uvicorn", "uvicorn.access", "app"):
            logging.getLogger(name).setLevel(logging.NOTSET)

    dump = await table_dump()
    assert await count("payments") == 6
    for clabe in (TEST_CLABE, OTHER_CLABE):
        assert clabe not in dump
        assert clabe not in caplog.text
    assert "[redacted]" in dump
    assert caplog.text  # logs were actually captured


async def test_fingerprint_is_stable_and_distinct(client, stall_id):
    await post(client, qr_payment_body(clabe=TEST_CLABE))
    await post(client, qr_payment_body(clabe=TEST_CLABE))
    await post(client, qr_payment_body(clabe=OTHER_CLABE))
    async with get_engine().connect() as conn:
        fps = (await conn.execute(text("SELECT payer_fingerprint FROM payments ORDER BY id"))).scalars().all()
    assert fps[0] == fps[1]
    assert fps[0] != fps[2]
    assert len(fps[0]) == 64


async def test_header_names_stored_without_values(client, stall_id):
    raw, headers = signed(qr_payment_body(), "msg_headers")
    await client.post(URL, content=raw, headers=headers)
    async with get_engine().connect() as conn:
        names = (await conn.execute(text("SELECT header_names FROM webhook_events"))).scalar_one()
    assert {"webhook-id", "webhook-signature", "webhook-timestamp"} <= set(names)
    assert headers["webhook-signature"] not in json.dumps(names)
