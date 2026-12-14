"""Charge a fixed amount from the Caja (SPEC 12 Part A), with a fake pey."""

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
import respx
from sqlalchemy import text

from app import pey_client
from app.admin import concept_for
from app.broadcaster import broadcaster
from app.db import get_engine
from app.pey_client import CreatedQr, PeyError
from app.reconcile import Reconciler
from tests.helpers import OTHER_CLABE, TEST_CLABE, count, make_stall, qr_payment_body, signed

TOKEN = "caja-token-test-0001"
URL = f"/api/caja/{TOKEN}/cobros"
ACCOUNT_ID = "BA_OWN_ACCOUNT_01"


class FakePey:
    """Records every POST /codi/qr; answers a new QR id each time."""

    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []
        self.fail: Exception | None = None

    async def create_codi_qr(self, **kwargs: Any) -> CreatedQr:
        await asyncio.sleep(0)
        self.calls.append(kwargs)
        if self.fail is not None:
            raise self.fail
        return CreatedQr(id=f"QRAMT{len(self.calls):04d}", qr_string='{"TYP":20,"amount":true}')


@pytest.fixture
def fake_pey(monkeypatch) -> FakePey:
    fake = FakePey()
    monkeypatch.setattr(pey_client, "create_codi_qr", fake.create_codi_qr)
    return fake


@pytest.fixture
async def stall_id() -> int:
    return await make_stall()


async def sql(statement: str, **params: Any) -> None:
    async with get_engine().begin() as conn:
        await conn.execute(text(statement), params)


async def charge_row(charge_id: int) -> dict[str, Any]:
    async with get_engine().connect() as conn:
        return dict(
            (await conn.execute(text("SELECT * FROM amount_charges WHERE id = :i"), {"i": charge_id})).mappings().one()
        )


async def charge(client, amount: Any = 8500, token: str = TOKEN) -> httpx.Response:
    return await client.post(f"/api/caja/{token}/cobros", json={"amount_centavos": amount})


async def pay(client, qr_id: str, **kwargs: Any) -> httpx.Response:
    raw, headers = signed(qr_payment_body(qr_id, **kwargs))
    return await client.post("/webhooks/pey", content=raw, headers=headers)


# --- money routing ---------------------------------------------------------------------


async def test_legacy_stall_passes_no_bank_account(client, stall_id, fake_pey):
    resp = await charge(client, 8500)
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["amount_centavos"] == 8500 and body["qr_string"] == '{"TYP":20,"amount":true}'
    expires = datetime.fromisoformat(body["expires_at"])
    now = datetime.fromisoformat(body["server_now"])
    assert timedelta(seconds=590) < expires - now <= timedelta(seconds=600)

    (call,) = fake_pey.calls
    assert call["bank_account_id"] is None
    assert call["amount_centavos"] == 8500 and call["expiration_seconds"] == 600
    # The fixed QR's concept and metadata, plus what marks the amount charge.
    assert call["concept"] == concept_for("Pollería Doña Mari")
    assert call["metadata"] == {"stall_id": "pubTEST1", "kind": "amount_charge", "amount_charge_id": str(body["id"])}
    row = await charge_row(body["id"])
    assert row["pey_qr_id"] == "QRAMT0001" and row["stall_id"] == stall_id
    assert row["amount_centavos"] == 8500 and row["payments_count"] == 0 and row["cancelled_at"] is None


async def test_self_registered_stall_passes_its_own_bank_account(client, stall_id, fake_pey):
    await sql("UPDATE stalls SET bank_status = 'active', pey_bank_account_id = :a WHERE id = :s", a=ACCOUNT_ID, s=stall_id)
    resp = await charge(client, 12345)
    assert resp.status_code == 201, resp.text
    assert [c["bank_account_id"] for c in fake_pey.calls] == [ACCOUNT_ID]


async def test_self_registered_stall_without_account_id_is_refused_and_pey_not_called(client, stall_id, fake_pey):
    await sql("UPDATE stalls SET bank_status = 'active', pey_bank_account_id = NULL WHERE id = :s", s=stall_id)
    resp = await charge(client)
    assert resp.status_code == 409
    assert resp.json()["detail"] == "Tu puesto todavía no puede cobrar."
    assert fake_pey.calls == []
    assert await count("amount_charges") == 0


async def test_the_pey_http_call_carries_amount_expiration_and_account(client, stall_id):
    """The real client, against a mocked pey: what goes over the wire."""
    await sql("UPDATE stalls SET bank_status = 'active', pey_bank_account_id = :a WHERE id = :s", a=ACCOUNT_ID, s=stall_id)
    with respx.mock:
        route = respx.post("https://pey.test/codi/qr").mock(
            return_value=httpx.Response(201, json={"id": "QRWIRE01", "qrString": "x"})
        )
        resp = await charge(client, 8550)
    assert resp.status_code == 201, resp.text
    import json

    sent = json.loads(route.calls.last.request.content)
    assert sent["amount"] == 85.5 and sent["expiration"] == 600 and sent["bankAccountId"] == ACCOUNT_ID
    assert sent["metadata"]["kind"] == "amount_charge"


# --- who may create one ---------------------------------------------------------------------


async def test_unknown_token_is_404(client, stall_id, fake_pey):
    assert (await charge(client, token="no-such-token")).status_code == 404
    assert fake_pey.calls == []


async def test_switched_off_or_deleted_device_is_403(client, stall_id, fake_pey):
    await sql("UPDATE devices SET active = false WHERE token = :t", t=TOKEN)
    assert (await charge(client)).status_code == 403
    await sql("UPDATE devices SET active = true, deleted_at = now() WHERE token = :t", t=TOKEN)
    assert (await charge(client)).status_code == 403
    assert fake_pey.calls == []


async def test_stall_that_cannot_charge_is_409(client, stall_id, fake_pey):
    await sql("UPDATE stalls SET bank_status = 'pending', pey_bank_account_id = :a WHERE id = :s", a=ACCOUNT_ID, s=stall_id)
    resp = await charge(client)
    assert resp.status_code == 409 and fake_pey.calls == []


async def test_another_stalls_device_cannot_cancel_this_charge(client, stall_id, fake_pey):
    await make_stall(public_id="pubOTHER", qr_id="QROTHER01", token="caja-token-other-01")
    charge_id = (await charge(client)).json()["id"]
    resp = await client.post(f"/api/caja/caja-token-other-01/cobros/{charge_id}/cancelar")
    assert resp.status_code == 404
    assert (await charge_row(charge_id))["cancelled_at"] is None
    # Its own charges are its stall's.
    other = await charge(client, token="caja-token-other-01")
    assert (await charge_row(other.json()["id"]))["stall_id"] != stall_id


async def test_cancel_marks_locally_and_is_idempotent(client, stall_id, fake_pey):
    charge_id = (await charge(client)).json()["id"]
    first = await client.post(f"{URL}/{charge_id}/cancelar")
    assert first.status_code == 200 and first.json() == {"cancelled": True}
    stamp = (await charge_row(charge_id))["cancelled_at"]
    assert stamp is not None
    again = await client.post(f"{URL}/{charge_id}/cancelar")
    assert again.status_code == 200 and (await charge_row(charge_id))["cancelled_at"] == stamp
    # Nothing is sent to pey for a cancel.
    assert len(fake_pey.calls) == 1


# --- amount and limit ------------------------------------------------------------------------


@pytest.mark.parametrize("amount", [99, 0, -100, 10_000_000, 85.5, "8500", True, None, [8500]])
async def test_amount_outside_the_rules_is_422(client, stall_id, fake_pey, amount):
    resp = await charge(client, amount)
    assert resp.status_code == 422
    assert resp.json()["detail"] == "Escribe un monto entre $1 y $99,999.99."
    assert fake_pey.calls == []


@pytest.mark.parametrize("amount", [100, 9_999_999])
async def test_amount_limits_are_allowed(client, stall_id, fake_pey, amount):
    assert (await charge(client, amount)).status_code == 201


async def test_missing_body_is_a_clean_422(client, stall_id, fake_pey):
    resp = await client.post(URL, content="not json", headers={"content-type": "application/json"})
    assert resp.status_code == 422


async def test_hourly_limit_is_60_per_stall(client, stall_id, fake_pey):
    # 59 in the last hour, and older ones that no longer count.
    await sql(
        "INSERT INTO amount_charges (stall_id, device_id, amount_centavos, created_at, expires_at) "
        "SELECT :s, (SELECT id FROM devices WHERE token = :t), 1000, now() - interval '30 minutes', now() "
        "FROM generate_series(1, 59)",
        s=stall_id,
        t=TOKEN,
    )
    await sql(
        "INSERT INTO amount_charges (stall_id, device_id, amount_centavos, created_at, expires_at) "
        "SELECT :s, (SELECT id FROM devices WHERE token = :t), 1000, now() - interval '61 minutes', now() "
        "FROM generate_series(1, 20)",
        s=stall_id,
        t=TOKEN,
    )
    assert (await charge(client)).status_code == 201  # the 60th
    resp = await charge(client)
    assert resp.status_code == 429
    assert resp.json()["detail"] == "Muchos códigos seguidos. Espera un momento."
    assert len(fake_pey.calls) == 1
    # Another stall has its own limit.
    await make_stall(public_id="pubOTHER", qr_id="QROTHER01", token="caja-token-other-01")
    assert (await charge(client, token="caja-token-other-01")).status_code == 201


async def test_concurrent_requests_cannot_pass_the_limit_together(client, stall_id, fake_pey):
    await sql(
        "INSERT INTO amount_charges (stall_id, device_id, amount_centavos, created_at, expires_at) "
        "SELECT :s, (SELECT id FROM devices WHERE token = :t), 1000, now(), now() FROM generate_series(1, 58)",
        s=stall_id,
        t=TOKEN,
    )
    results = await asyncio.gather(*(charge(client) for _ in range(5)))
    assert sorted(r.status_code for r in results) == [201, 201, 429, 429, 429]


async def test_pey_failure_is_a_clean_502_and_gives_the_attempt_back(client, stall_id, fake_pey):
    fake_pey.fail = PeyError("pey returned HTTP 500 (no error type)")
    resp = await charge(client)
    assert resp.status_code == 502
    assert resp.json()["detail"] == "No pudimos crear el código. Intenta otra vez."
    assert await count("amount_charges") == 0


async def test_pey_not_configured_is_a_clean_502(client, stall_id, monkeypatch):
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "pey_api_key", "")
    resp = await charge(client)
    assert resp.status_code == 502 and await count("amount_charges") == 0


async def test_cancel_unknown_charge_is_404(client, stall_id, fake_pey):
    assert (await client.post(f"{URL}/999/cancelar")).status_code == 404
    assert (await client.post(f"{URL}/abc/cancelar")).status_code == 422


# --- payments to an amount QR -----------------------------------------------------------------


@pytest.fixture
def listener(stall_id):
    queue = broadcaster.subscribe(stall_id)
    yield queue
    broadcaster.unsubscribe(stall_id, queue)


async def test_payment_is_recorded_announced_and_counted_for_the_pilon(client, stall_id, fake_pey, listener):
    charge_id = (await charge(client, 8500)).json()["id"]
    resp = await pay(client, "QRAMT0001", amount=85.0)
    assert resp.json() == {"status": "processed"}
    event = await asyncio.wait_for(listener.get(), timeout=1)
    assert event["amount_centavos"] == 8500
    assert event["amount_charge_id"] == charge_id and event["amount_charge_repeat"] is False
    assert event["pilon_position"] == 1 and event["pilon_every"] == 5
    row = await charge_row(charge_id)
    assert row["payments_count"] == 1 and row["first_paid_at"] is not None
    assert await count("payments", f"stall_id = {stall_id} AND amount_charge_id = {charge_id}") == 1
    assert await count("payer_stall_stats", f"stall_id = {stall_id} AND count_since_reward = 1") == 1


async def test_second_payment_to_the_same_qr_is_recorded_and_marks_the_repeat(client, stall_id, fake_pey, listener):
    charge_id = (await charge(client, 8500)).json()["id"]
    await pay(client, "QRAMT0001", amount=85.0)
    first = await asyncio.wait_for(listener.get(), timeout=1)
    first_paid = (await charge_row(charge_id))["first_paid_at"]
    await pay(client, "QRAMT0001", amount=85.0, clabe=OTHER_CLABE)
    second = await asyncio.wait_for(listener.get(), timeout=1)
    assert first["amount_charge_repeat"] is False and second["amount_charge_repeat"] is True
    assert second["amount_charge_id"] == charge_id
    row = await charge_row(charge_id)
    assert row["payments_count"] == 2 and row["first_paid_at"] == first_paid
    assert await count("payments") == 2


async def test_same_webhook_twice_is_one_payment(client, stall_id, fake_pey):
    charge_id = (await charge(client)).json()["id"]
    raw, headers = signed(qr_payment_body("QRAMT0001", amount=85.0))
    await client.post("/webhooks/pey", content=raw, headers=headers)
    again = await client.post("/webhooks/pey", content=raw, headers=headers)
    assert again.json() == {"status": "already_received"}
    assert (await charge_row(charge_id))["payments_count"] == 1


async def test_payment_after_cancel_is_still_recorded(client, stall_id, fake_pey, listener):
    charge_id = (await charge(client)).json()["id"]
    await client.post(f"{URL}/{charge_id}/cancelar")
    assert (await pay(client, "QRAMT0001", amount=85.0)).json() == {"status": "processed"}
    event = await asyncio.wait_for(listener.get(), timeout=1)
    assert event["amount_charge_id"] == charge_id
    assert (await charge_row(charge_id))["payments_count"] == 1


async def test_payment_after_expiry_is_still_recorded(client, stall_id, fake_pey, listener):
    charge_id = (await charge(client)).json()["id"]
    await sql("UPDATE amount_charges SET expires_at = now() - interval '1 hour' WHERE id = :i", i=charge_id)
    assert (await pay(client, "QRAMT0001", amount=85.0)).json() == {"status": "processed"}
    assert (await asyncio.wait_for(listener.get(), timeout=1))["amount_charge_id"] == charge_id


async def test_payment_matched_by_metadata_when_the_qr_id_was_not_stored(client, stall_id, fake_pey):
    """If the server stopped between pey's answer and storing the QR id, the
    metadata we sent still ties the payment to its stall and charge."""
    charge_id = (await charge(client)).json()["id"]
    await sql("UPDATE amount_charges SET pey_qr_id = NULL WHERE id = :i", i=charge_id)
    body = qr_payment_body("QRUNKNOWN", amount=85.0, stall_public_id="pubTEST1")
    body["metadata"]["externalMetadata"]["amount_charge_id"] = str(charge_id)
    raw, headers = signed(body)
    assert (await client.post("/webhooks/pey", content=raw, headers=headers)).json() == {"status": "processed"}
    assert (await charge_row(charge_id))["payments_count"] == 1


async def test_metadata_charge_id_of_another_stall_is_ignored(client, stall_id, fake_pey):
    await make_stall(public_id="pubOTHER", qr_id="QROTHER01", token="caja-token-other-01")
    other_charge = (await charge(client, token="caja-token-other-01")).json()["id"]
    body = qr_payment_body("QRUNKNOWN", amount=85.0, stall_public_id="pubTEST1")
    body["metadata"]["externalMetadata"]["amount_charge_id"] = str(other_charge)
    raw, headers = signed(body)
    assert (await client.post("/webhooks/pey", content=raw, headers=headers)).json() == {"status": "processed"}
    assert await count("payments", f"stall_id = {stall_id} AND amount_charge_id IS NULL") == 1
    assert (await charge_row(other_charge))["payments_count"] == 0


async def test_caja_list_and_replay_carry_the_charge_id(client, stall_id, fake_pey):
    charge_id = (await charge(client)).json()["id"]
    await pay(client, "QRAMT0001", amount=85.0)
    listed = (await client.get(f"/api/caja/{TOKEN}/payments")).json()["payments"]
    assert [p["amount_charge_id"] for p in listed] == [charge_id]


# --- payment recovery ----------------------------------------------------------------------------


def listed_item(amount: float = 85.0, clabe: str = TEST_CLABE) -> dict[str, Any]:
    paid = int(datetime.now(UTC).timestamp())
    return {
        "id": "01TXAMOUNTRECOVERED0000001",
        "status": "PAID",
        "amount": amount,
        "datePaid": paid,
        "dateCreated": paid,
        "metadata": {"bankCode": 40012, "clabe": clabe, "trackingKey": "CODIAMOUNT0001"},
    }


async def test_recovery_finds_a_missed_payment_to_an_amount_qr(client, stall_id, fake_pey, listener):
    charge_id = (await charge(client, 8500)).json()["id"]
    with respx.mock:
        respx.get("https://pey.test/transaction/codi/qr/QRTEST0001").mock(
            return_value=httpx.Response(200, json={"items": [], "nextToken": None})
        )
        amount_route = respx.get("https://pey.test/transaction/codi/qr/QRAMT0001").mock(
            return_value=httpx.Response(200, json={"items": [listed_item()], "nextToken": None})
        )
        reconciler = Reconciler(300)
        await reconciler.run_pass()
        assert amount_route.called
        assert reconciler.charge_results[charge_id].recovered == 1
        event = await asyncio.wait_for(listener.get(), timeout=1)
        assert event["amount_charge_id"] == charge_id and event["amount_centavos"] == 8500
        # A second pass finds it already stored.
        await reconciler.run_pass()
        assert reconciler.charge_results[charge_id].recovered == 0
    row = await charge_row(charge_id)
    assert row["payments_count"] == 1
    assert await count("payments", f"source = 'reconciliation' AND amount_charge_id = {charge_id}") == 1


async def test_recovery_stops_reading_a_charge_long_after_it_expired(client, stall_id, fake_pey):
    charge_id = (await charge(client)).json()["id"]
    await sql("UPDATE amount_charges SET expires_at = now() - interval '1 hour' WHERE id = :i", i=charge_id)
    with respx.mock:
        respx.get("https://pey.test/transaction/codi/qr/QRTEST0001").mock(
            return_value=httpx.Response(200, json={"items": [], "nextToken": None})
        )
        amount_route = respx.get("https://pey.test/transaction/codi/qr/QRAMT0001").mock(
            return_value=httpx.Response(200, json={"items": [], "nextToken": None})
        )
        reconciler = Reconciler(300)
        await reconciler.run_pass()  # read once after expiry: done
        await reconciler.run_pass()
        assert amount_route.call_count == 1
