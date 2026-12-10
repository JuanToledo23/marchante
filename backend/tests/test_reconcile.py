"""Payment recovery (SPEC 02 section 5.7). pey is mocked over HTTP with respx."""

import asyncio
import logging
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
import respx
from sqlalchemy import text

from app import reconcile
from app.broadcaster import broadcaster
from app.db import get_engine
from app.reconcile import Reconciler
from tests.helpers import OTHER_CLABE, TEST_CLABE, count, make_stall, qr_payment_body, signed, table_dump

LIST_URL = "https://pey.test/transaction/codi/qr/QRTEST0001"


def item(
    transaction_id: str | None = None,
    *,
    amount: Any = 187.0,
    clabe: Any = TEST_CLABE,
    status: str = "PAID",
    paid_at: datetime | None = None,
    tracking_key: str | None = None,
) -> dict[str, Any]:
    """One item of GET /transaction/codi/qr/{id}, in the shape pey really returns."""
    paid = int((paid_at or datetime.now(UTC)).timestamp())
    metadata: dict[str, Any] = {
        "accountType": 40,
        "bankCode": 40012,
        "description": "Puesto",
        "externalMetadata": {"stall_id": "pubTEST1"},
        "trackingKey": tracking_key or "3843CODI" + uuid.uuid4().hex[:12].upper(),
    }
    if clabe is not None:
        metadata["clabe"] = clabe
    out: dict[str, Any] = {
        "id": transaction_id or "01TX" + uuid.uuid4().hex[:22].upper(),
        "status": status,
        "amountBreakdown": {"base": amount},
        "currency": "MXN",
        "paymentMethod": "CODI",
        "description": "Puesto",
        "dateCreated": paid,
        "datePaid": paid,
        "metadata": metadata,
    }
    if amount is not None:
        out["amount"] = amount
    return out


def page(items: list[dict], next_token: str | None = None) -> httpx.Response:
    return httpx.Response(200, json={"items": items, "nextToken": next_token})


@pytest.fixture
async def stall_id():
    return await make_stall()


@pytest.fixture
def listener(stall_id):
    queue = broadcaster.subscribe(stall_id)
    yield queue
    broadcaster.unsubscribe(stall_id, queue)


async def payment_rows() -> list[dict]:
    async with get_engine().connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT pey_transaction_id, source, webhook_event_id, amount_centavos, paid_at, received_at, "
                "pilon_position, tracking_key FROM payments ORDER BY id"
            )
        )
        return [dict(r._mapping) for r in rows]


@respx.mock
async def test_recovers_a_missed_payment_once(stall_id, listener):
    missed = item("01TXMISSED", amount=187.5)
    route = respx.get(LIST_URL).mock(return_value=page([missed]))
    reconciler = Reconciler(300)

    results = await reconciler.run_pass()
    assert results[stall_id].recovered == 1
    rows = await payment_rows()
    assert len(rows) == 1
    assert rows[0]["pey_transaction_id"] == "01TXMISSED"
    assert rows[0]["source"] == "reconciliation"
    assert rows[0]["webhook_event_id"] is None
    assert rows[0]["amount_centavos"] == 18750
    assert rows[0]["pilon_position"] == 1  # counted like any payment
    event = listener.get_nowait()
    assert event["id"] and event["amount_centavos"] == 18750 and event["bank_name"] == "BBVA"
    assert event["pilon_position"] == 1 and event["pilon_every"] == 5

    # The next pass finds it known: nothing inserted, nothing published.
    results = await reconciler.run_pass()
    assert results[stall_id].recovered == 0
    assert await count("payments") == 1
    assert listener.empty()
    assert route.call_count == 2
    assert route.calls[0].request.headers["authorization"] == "Bearer test-api-key"


@respx.mock
async def test_skips_payments_the_webhook_already_stored(client, stall_id, listener):
    body = qr_payment_body(transaction_id="01TXKNOWN")
    raw, headers = signed(body)
    assert (await client.post("/webhooks/pey", content=raw, headers=headers)).json()["status"] == "processed"
    listener.get_nowait()
    respx.get(LIST_URL).mock(return_value=page([item("01TXKNOWN"), item("01TXPENDING", status="PENDING")]))

    results = await Reconciler(300).run_pass()
    assert results[stall_id].recovered == 0
    assert await count("payments") == 1
    assert listener.empty()


@respx.mock
async def test_race_with_a_webhook_gives_one_payment_and_one_event(client, stall_id, listener):
    shared = qr_payment_body(transaction_id="01TXRACE")
    respx.get(LIST_URL).mock(return_value=page([item("01TXRACE")]))
    raw, headers = signed(shared)
    hook, results = await asyncio.gather(
        client.post("/webhooks/pey", content=raw, headers=headers), Reconciler(300).run_pass()
    )
    await asyncio.sleep(0.05)
    assert await count("payments") == 1
    assert listener.qsize() == 1
    assert hook.json()["status"] in ("processed", "duplicate")
    assert (hook.json()["status"] == "processed") == (results[stall_id].recovered == 0)
    async with get_engine().connect() as conn:
        assert (await conn.execute(text("SELECT payments_total FROM payer_stall_stats"))).scalar_one() == 1


@respx.mock
async def test_webhook_after_recovery_is_a_duplicate(client, stall_id, listener):
    respx.get(LIST_URL).mock(return_value=page([item("01TXLATE")]))
    await Reconciler(300).run_pass()
    raw, headers = signed(qr_payment_body(transaction_id="01TXLATE"))
    assert (await client.post("/webhooks/pey", content=raw, headers=headers)).json() == {"status": "duplicate"}
    assert listener.qsize() == 1


@respx.mock
async def test_malformed_items_are_skipped_without_payer_data(stall_id, listener, caplog):
    caplog.set_level(logging.DEBUG)
    good = item("01TXGOOD")
    respx.get(LIST_URL).mock(
        return_value=page(
            [
                item("01TXNOAMOUNT", amount=None),
                item("01TXBADAMOUNT", amount="abc"),
                item("01TXNOCLABE", clabe=None),
                {"status": "PAID", "amount": 1, "metadata": {"clabe": OTHER_CLABE}},  # no id
                "not an object",
                good,
            ]
        )
    )
    results = await Reconciler(300).run_pass()
    assert results[stall_id].recovered == 1
    assert results[stall_id].skipped == 4
    assert [r["pey_transaction_id"] for r in await payment_rows()] == ["01TXGOOD"]
    assert "3 paid item(s) skipped" in caplog.text  # logged by count only
    assert "01TXNOAMOUNT" not in caplog.text
    for clabe in (TEST_CLABE, OTHER_CLABE):
        assert clabe not in caplog.text
        assert clabe not in await table_dump()


@respx.mock
@pytest.mark.parametrize(
    "failure",
    [
        httpx.Response(500, text="oops"),
        httpx.Response(404, json={"error": {"type": "NOT_FOUND", "message": "CoDi QR not found"}}),
        httpx.Response(200, text="not json"),
        httpx.Response(200, json={"unexpected": True}),
        httpx.ConnectTimeout("slow"),
    ],
)
async def test_pey_errors_do_not_crash_and_later_passes_run(stall_id, listener, failure):
    clock = {"now": 1000.0}
    reconciler = Reconciler(300, clock=lambda: clock["now"])
    route = respx.get(LIST_URL)
    if isinstance(failure, Exception):
        route.mock(side_effect=failure)
    else:
        route.mock(return_value=failure)

    results = await reconciler.run_pass()
    assert results[stall_id].failed

    # Backoff: the next pass (one interval later) does not call pey for this stall.
    route.mock(return_value=page([item("01TXAFTER")]))
    calls = route.call_count
    clock["now"] += 300
    assert await reconciler.run_pass() == {}
    assert route.call_count == calls

    # After the backoff it is tried again and recovers.
    clock["now"] += 300
    results = await reconciler.run_pass()
    assert results[stall_id].recovered == 1
    assert await count("payments") == 1


@respx.mock
async def test_one_failing_stall_does_not_stop_the_others():
    first = await make_stall("pubA", "QRA", "caja-a")
    second = await make_stall("pubB", "QRB", "caja-b")
    respx.get("https://pey.test/transaction/codi/qr/QRA").mock(return_value=httpx.Response(500))
    respx.get("https://pey.test/transaction/codi/qr/QRB").mock(return_value=page([item("01TXB")]))
    results = await Reconciler(300).run_pass()
    assert results[first].failed
    assert results[second].recovered == 1


@respx.mock
async def test_rate_limit_stops_the_pass_and_waits():
    first = await make_stall("pubA", "QRA", "caja-a")
    await make_stall("pubB", "QRB", "caja-b")
    clock = {"now": 0.0}
    reconciler = Reconciler(300, clock=lambda: clock["now"])
    limited = respx.get("https://pey.test/transaction/codi/qr/QRA").mock(
        return_value=httpx.Response(429, json={"error": {"type": "CALL_LIMIT_REACHED"}})
    )
    other = respx.get("https://pey.test/transaction/codi/qr/QRB").mock(return_value=page([]))
    results = await reconciler.run_pass()
    assert results[first].failed
    assert other.call_count == 0  # the quota is per API key: the pass stops
    clock["now"] += 300
    assert await reconciler.run_pass() == {}
    assert limited.call_count == 1
    clock["now"] += 300
    limited.mock(return_value=page([]))
    assert len(await reconciler.run_pass()) == 2


@respx.mock
async def test_follows_next_token_on_every_page_of_the_first_pass(stall_id, listener):
    long_ago = datetime.now(UTC) - timedelta(hours=2)
    items = [item(f"01TXP{i:03d}", paid_at=long_ago) for i in range(45)]  # newest first, 20 per page

    def by_token(request: httpx.Request) -> httpx.Response:
        token = request.url.params.get("nextToken")
        start = int(token) if token else 0
        rest = items[start + 20 :]
        return page(items[start : start + 20], str(start + 20) if rest else None)

    route = respx.get(LIST_URL).mock(side_effect=by_token)
    reconciler = Reconciler(300)
    results = await reconciler.run_pass()
    assert results[stall_id].recovered == 45
    assert [c.request.url.params.get("nextToken") for c in route.calls] == [None, "20", "40"]

    # Later passes stop at the first page with nothing new that was paid before the
    # previous complete read (newest first).
    items.insert(0, item("01TXNEWEST"))
    results = await reconciler.run_pass()
    assert results[stall_id].recovered == 1
    assert [c.request.url.params.get("nextToken") for c in route.calls[3:]] == [None, "20"]
    assert await count("payments") == 46


@respx.mock
async def test_page_cap_bounds_one_pass(stall_id, listener, monkeypatch):
    monkeypatch.setattr(reconcile, "MAX_PAGES_PER_STALL", 2)
    route = respx.get(LIST_URL).mock(side_effect=lambda req: page([item()], "more"))
    results = await Reconciler(300).run_pass()
    assert route.call_count == 2
    assert results[stall_id].recovered == 2


@respx.mock
async def test_recovered_payment_paid_long_ago_keeps_its_paid_at(stall_id, listener):
    """The Caja's age rule uses paid_at: a payment paid 10 minutes ago and recovered
    now must reach the page with that paid_at, so it is listed, not spoken."""
    paid = datetime.now(UTC) - timedelta(minutes=10)
    respx.get(LIST_URL).mock(return_value=page([item("01TXOLD", paid_at=paid)]))
    await Reconciler(300).run_pass()
    event = listener.get_nowait()
    assert abs(datetime.fromisoformat(event["paid_at"]) - paid) < timedelta(seconds=1)
    # The page measures a recovered payment from when it was paid: ten minutes old.
    assert event["age_reference_at"] == event["paid_at"]
    assert datetime.now(UTC) - datetime.fromisoformat(event["age_reference_at"]) > timedelta(seconds=120)
    assert datetime.fromisoformat(event["received_at"]) - datetime.fromisoformat(event["paid_at"]) > timedelta(
        seconds=120
    )


async def test_interval_zero_disables_recovery():
    reconciler = Reconciler(0)
    assert not reconciler.enabled
    reconciler.start()
    assert reconciler._task is None
    await reconciler.stop()


@respx.mock
async def test_background_task_runs_shortly_after_start_and_stops_cleanly(stall_id, listener, monkeypatch):
    monkeypatch.setattr(reconcile, "INITIAL_DELAY_SECONDS", 0.01)
    route = respx.get(LIST_URL).mock(return_value=page([item("01TXBG")]))
    reconciler = Reconciler(0.05)
    reconciler.start()
    try:
        await asyncio.wait_for(listener.get(), timeout=3)
        for _ in range(100):  # it keeps running passes on its interval
            if route.call_count >= 3:
                break
            await asyncio.sleep(0.02)
        assert route.call_count >= 3
    finally:
        await reconciler.stop()
    calls = route.call_count
    await asyncio.sleep(0.15)
    assert route.call_count == calls
    assert await count("payments") == 1


@respx.mock
async def test_background_task_survives_a_failing_pass(stall_id, monkeypatch):
    monkeypatch.setattr(reconcile, "INITIAL_DELAY_SECONDS", 0.01)
    passes = {"n": 0}
    real = Reconciler.run_pass

    async def flaky(self):
        passes["n"] += 1
        if passes["n"] == 1:
            raise RuntimeError("database down")
        return await real(self)

    monkeypatch.setattr(Reconciler, "run_pass", flaky)
    respx.get(LIST_URL).mock(return_value=page([]))
    reconciler = Reconciler(0.02)
    reconciler.start()
    try:
        for _ in range(100):
            if passes["n"] >= 3:
                break
            await asyncio.sleep(0.02)
    finally:
        await reconciler.stop()
    assert passes["n"] >= 3


@respx.mock
async def test_recovery_logs_counts_only(stall_id, listener, caplog):
    caplog.set_level(logging.INFO, logger="app.reconcile")
    respx.get(LIST_URL).mock(return_value=page([item("01TXLOG"), item("01TXLOG2")]))
    await Reconciler(300).run_pass()
    assert f"stall {stall_id} recovered 2 payment(s)" in caplog.text
    assert TEST_CLABE not in caplog.text


@respx.mock
async def test_malformed_item_is_logged_once_and_does_not_keep_paging(stall_id, caplog):
    caplog.set_level(logging.WARNING, logger="app.reconcile")
    long_ago = datetime.now(UTC) - timedelta(hours=2)
    pages = {
        None: page([item("01TXBAD", amount=None, paid_at=long_ago)], "p2"),
        "p2": page([item("01TXOLD2", paid_at=long_ago)]),
    }
    route = respx.get(LIST_URL).mock(side_effect=lambda req: pages[req.url.params.get("nextToken")])
    reconciler = Reconciler(300)
    await reconciler.run_pass()  # full read: 2 pages
    await reconciler.run_pass()  # page 1 has nothing new and is old: stop
    assert route.call_count == 3
    assert caplog.text.count("paid item(s) skipped") == 1


@respx.mock
async def test_lost_payment_behind_a_full_page_of_webhooked_ones_is_recovered(client, stall_id):
    """Twenty payments arrive by webhook after a lost one, before the next pass: the
    lost one is on page 2 and must still be found."""
    reconciler = Reconciler(300)
    respx_route = respx.get(LIST_URL)
    respx_route.mock(return_value=page([]))
    await reconciler.run_pass()  # the stall is now "covered"

    lost = item("01TXLOST")
    webhooked = []
    for i in range(20):
        body = qr_payment_body(transaction_id=f"01TXHOOK{i:02d}")
        raw, headers = signed(body)
        assert (await client.post("/webhooks/pey", content=raw, headers=headers)).json()["status"] == "processed"
        webhooked.append(item(f"01TXHOOK{i:02d}"))
    listed = list(reversed(webhooked)) + [lost]  # newest first

    def by_token(request):
        start = int(request.url.params.get("nextToken") or 0)
        rest = listed[start + 20 :]
        return page(listed[start : start + 20], str(start + 20) if rest else None)

    respx_route.mock(side_effect=by_token)
    results = await reconciler.run_pass()
    assert results[stall_id].recovered == 1
    assert await count("payments") == 21


@respx.mock
async def test_unique_constraint_resolves_a_race_the_known_check_misses(client, stall_id, listener, monkeypatch):
    """Force the race: the recovery pass decides a transaction is new, then the
    webhook stores it before recovery inserts. One payment, one event."""
    from app import intake

    respx.get(LIST_URL).mock(return_value=page([item("01TXFORCED")]))
    real_record = intake.record_payment

    async def webhook_first(*args, **kwargs):
        raw, headers = signed(qr_payment_body(transaction_id="01TXFORCED"))
        assert (await client.post("/webhooks/pey", content=raw, headers=headers)).json()["status"] == "processed"
        return await real_record(*args, **kwargs)

    monkeypatch.setattr(reconcile, "record_payment", webhook_first)
    results = await Reconciler(300).run_pass()
    assert results[stall_id].recovered == 0
    assert await count("payments") == 1
    assert listener.qsize() == 1
    async with get_engine().connect() as conn:
        assert (await conn.execute(text("SELECT payments_total FROM payer_stall_stats"))).scalar_one() == 1
