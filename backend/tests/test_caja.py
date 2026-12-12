import asyncio
import json
from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy import event, text

from app import stalls
from app.broadcaster import broadcaster
from app.db import get_engine
from app.stalls import start_of_today_utc
from tests.helpers import make_stall, qr_payment_body, signed

TOKEN = "caja-token-test-0001"


async def insert_payment(stall_id: int, amount: int, received_at: datetime) -> int:
    async with get_engine().begin() as conn:
        ev = (
            await conn.execute(
                text(
                    "INSERT INTO webhook_events (webhook_id, event_type, received_at, status) "
                    "VALUES (gen_random_uuid()::text, 'codi.qr.payment_received', :r, 'processed') RETURNING id"
                ),
                {"r": received_at},
            )
        ).scalar_one()
        return (
            await conn.execute(
                text(
                    "INSERT INTO payments (stall_id, webhook_event_id, amount_centavos, payer_fingerprint, received_at) "
                    "VALUES (:s, :e, :a, 'fp', :r) RETURNING id"
                ),
                {"s": stall_id, "e": ev, "a": amount, "r": received_at},
            )
        ).scalar_one()


async def test_unknown_token_and_public_id(client):
    assert (await client.get("/api/caja/nope")).status_code == 404
    assert (await client.get("/api/caja/nope/payments")).json()["detail"] == "Puesto no encontrado"
    assert (await client.get("/api/stalls/nope")).status_code == 404


async def test_public_stall_has_no_secrets(client):
    await make_stall()
    data = (await client.get("/api/stalls/pubTEST1")).json()
    assert data == {
        "name": "Pollería Doña Mari",
        "qr_string": '{"TYP":20,"v":{"DEV":"x"}}',
        "account_holder_name": None,
        # Stage 4: the poster may say whether the pilón is on and its N (SPEC 04 section 4.3).
        "pilon_enabled": True,
        "pilon_every": 5,
        "pilon_min_centavos": None,
    }


async def test_today_payments_newest_first_max_50(client):
    stall_id = await make_stall()
    now = datetime.now(UTC)
    await insert_payment(stall_id, 999, start_of_today_utc() - timedelta(minutes=1))  # yesterday
    for i in range(55):
        await insert_payment(stall_id, 100 + i, now - timedelta(seconds=60 - i))
    data = (await client.get(f"/api/caja/{TOKEN}/payments")).json()
    amounts = [p["amount_centavos"] for p in data["payments"]]
    assert len(amounts) == 50
    assert amounts[0] == 154 and amounts == sorted(amounts, reverse=True)
    assert 999 not in amounts
    assert data["last_payment_id"] == 56
    assert data["name"] == "Pollería Doña Mari"


async def test_payments_list_never_hides_a_payment_below_last_id(client):
    """Regression: a payment committed between the two reads of /payments was counted
    in last_payment_id but missing from the list, so the page never received it."""
    stall_id = await make_stall()
    await insert_payment(stall_id, 100, datetime.now(UTC))
    async with get_engine().begin() as conn:
        event_id = (
            await conn.execute(
                text(
                    "INSERT INTO webhook_events (webhook_id, event_type, received_at, status) "
                    "VALUES ('race', 'codi.qr.payment_received', now(), 'processed') RETURNING id"
                )
            )
        ).scalar_one()

    # Commit a new payment right before the second payments query of the request runs.
    seen = {"payment_selects": 0}

    def insert_before_second_read(conn, cursor, statement, parameters, context, executemany):
        if statement.lstrip().upper().startswith("SELECT") and "FROM payments" in statement:
            seen["payment_selects"] += 1
            if seen["payment_selects"] == 2:
                cursor.execute(
                    "INSERT INTO payments (stall_id, webhook_event_id, amount_centavos, payer_fingerprint, received_at) "
                    f"VALUES ({stall_id}, {event_id}, 777, 'fp', now()) RETURNING id"
                )
                seen["inserted_id"] = cursor.fetchone()[0]

    sync_engine = get_engine().sync_engine
    event.listen(sync_engine, "before_cursor_execute", insert_before_second_read)
    try:
        data = (await client.get(f"/api/caja/{TOKEN}/payments")).json()
    finally:
        event.remove(sync_engine, "before_cursor_execute", insert_before_second_read)

    assert seen["payment_selects"] == 2
    inserted = seen["inserted_id"]
    listed = {p["id"] for p in data["payments"]}
    # The page lists it now, or receives it from the SSE replay (?after=last_payment_id).
    assert inserted in listed or inserted > data["last_payment_id"]


def test_start_of_today_is_mexico_city_midnight():
    # 2026-12-09 05:30 UTC is still 2026-12-08 in Mexico City (UTC-6).
    start = start_of_today_utc(datetime(2026, 12, 9, 5, 30, tzinfo=UTC))
    assert start == datetime(2026, 12, 8, 6, 0, tzinfo=UTC)


# --- SSE -------------------------------------------------------------------


class SSEReader:
    """Parses an SSE response into message dicts; one line iterator per response."""

    def __init__(self, response: httpx.Response):
        self._lines = response.aiter_lines()

    async def read(self, want: int, timeout: float = 3.0) -> list[dict]:
        events: list[dict] = []
        current: dict = {}

        async def run():
            async for line in self._lines:
                if line == "":
                    if current and set(current) != {"retry"}:
                        events.append(dict(current))
                    if current:
                        current.clear()
                        if len(events) >= want:
                            return
                    continue
                field, _, value = line.partition(":")
                value = value[1:] if value.startswith(" ") else value
                if field == "":
                    current["comment"] = value
                else:
                    current[field] = value

        await asyncio.wait_for(run(), timeout)
        return events


async def read_events(response: httpx.Response, want: int, timeout: float = 3.0):
    return await SSEReader(response).read(want, timeout)


def payments_only(events):
    return [json.loads(e["data"]) | {"_id": e.get("id")} for e in events if e.get("event") == "payment"]


async def wait_for_subscriber(stall_id: int):
    for _ in range(100):
        if broadcaster.subscriber_count(stall_id):
            return
        await asyncio.sleep(0.01)
    raise AssertionError("SSE client never subscribed")


async def test_sse_live_event(live_server):
    stall_id = await make_stall()
    async with httpx.AsyncClient(base_url=live_server, timeout=5) as http:
        async with http.stream("GET", f"/api/caja/{TOKEN}/events") as resp:
            assert resp.status_code == 200
            assert resp.headers["content-type"].startswith("text/event-stream")
            await wait_for_subscriber(stall_id)
            raw, headers = signed(qr_payment_body(amount=0.01))
            hook = await http.post("/webhooks/pey", content=raw, headers=headers)
            assert hook.json() == {"status": "processed"}
            reader = SSEReader(resp)
            events = []
            while not payments_only(events):
                events += await reader.read(1)
    [payment] = payments_only(events)
    assert payment["amount_centavos"] == 1
    assert payment["bank_name"] == "BBVA"
    assert payment["_id"] == str(payment["id"])
    assert {"server_now", "received_at", "paid_at"} <= set(payment)


async def test_sse_replay_with_last_event_id(live_server):
    stall_id = await make_stall()
    now = datetime.now(UTC)
    ids = [await insert_payment(stall_id, 100 * (i + 1), now) for i in range(4)]
    async with httpx.AsyncClient(base_url=live_server, timeout=5) as http:
        async with http.stream(
            "GET", f"/api/caja/{TOKEN}/events", headers={"Last-Event-ID": str(ids[1])}
        ) as resp:
            events = await read_events(resp, 3)
    replayed = payments_only(events)
    assert [p["id"] for p in replayed] == ids[2:]
    assert events[2]["event"] == "heartbeat"


async def test_sse_replay_with_after_query(live_server):
    stall_id = await make_stall()
    ids = [await insert_payment(stall_id, 100, datetime.now(UTC)) for _ in range(3)]
    async with httpx.AsyncClient(base_url=live_server, timeout=5) as http:
        async with http.stream("GET", f"/api/caja/{TOKEN}/events?after={ids[0]}") as resp:
            events = await read_events(resp, 2)
    assert [p["id"] for p in payments_only(events)] == ids[1:]


async def test_sse_heartbeat(live_server):
    await make_stall()
    async with httpx.AsyncClient(base_url=live_server, timeout=5) as http:
        async with http.stream("GET", f"/api/caja/{TOKEN}/events") as resp:
            events = await read_events(resp, 3, timeout=2)  # initial + 2 periodic (0.3 s)
    assert all(e["event"] == "heartbeat" and e["comment"] == "heartbeat" for e in events)
    assert all("id" not in e for e in events)
    assert "server_now" in json.loads(events[0]["data"])


async def test_sse_unknown_token(live_server):
    async with httpx.AsyncClient(base_url=live_server, timeout=5) as http:
        resp = await http.get("/api/caja/nope/events")
    assert resp.status_code == 404


async def test_sse_unsubscribes_on_disconnect(live_server):
    stall_id = await make_stall()
    async with httpx.AsyncClient(base_url=live_server, timeout=5) as http:
        async with http.stream("GET", f"/api/caja/{TOKEN}/events") as resp:
            await read_events(resp, 2)
            assert broadcaster.subscriber_count(stall_id) == 1
    for _ in range(100):
        if broadcaster.subscriber_count(stall_id) == 0:
            break
        await asyncio.sleep(0.02)
    assert broadcaster.subscriber_count(stall_id) == 0


async def test_sse_subscribes_only_while_the_stream_runs():
    """Regression: the endpoint subscribed before the response started, so a client
    that left before the first byte leaked a subscriber forever."""
    stall_id = await make_stall()
    response = await stalls.caja_events(TOKEN, after=None, last_event_id=None)
    assert broadcaster.subscriber_count(stall_id) == 0
    body = response.body_iterator
    assert await anext(body) == "retry: 3000\n\n"
    assert broadcaster.subscriber_count(stall_id) == 1
    await body.aclose()
    assert broadcaster.subscriber_count(stall_id) == 0


async def test_sse_replay_covers_the_window_without_a_count_cap(live_server, monkeypatch):
    """Inside the replay window nothing is lost and there is no count cap (the
    regression: replay stopped after 500 payments); payments received before the
    window are never replayed, even with `?after=0` (SPEC 06 review, L4)."""
    monkeypatch.setattr(stalls, "REPLAY_PAGE", 2)
    stall_id = await make_stall()
    now = datetime.now(UTC)
    old = stalls.REPLAY_WINDOW + timedelta(minutes=1)
    for i in range(3):
        await insert_payment(stall_id, 900 + i, now - old)
    ids = [await insert_payment(stall_id, 100 + i, now - timedelta(minutes=5 - i)) for i in range(5)]
    async with httpx.AsyncClient(base_url=live_server, timeout=5) as http:
        async with http.stream("GET", f"/api/caja/{TOKEN}/events?after=0") as resp:
            events = await read_events(resp, 6)
    assert [p["id"] for p in payments_only(events)] == ids
    assert events[5]["event"] == "heartbeat"


async def test_sse_delivers_live_payments_committed_out_of_id_order(live_server):
    """Regression: the stream dropped any live id lower than the last one sent, but two
    webhooks for one stall can commit in the opposite order of their ids."""
    stall_id = await make_stall()
    async with httpx.AsyncClient(base_url=live_server, timeout=5) as http:
        async with http.stream("GET", f"/api/caja/{TOKEN}/events") as resp:
            await wait_for_subscriber(stall_id)
            reader = SSEReader(resp)
            await reader.read(1)  # initial heartbeat
            for payment_id in (11, 10):
                broadcaster.publish(
                    stall_id,
                    {"id": payment_id, "amount_centavos": 100, "bank_name": None, "paid_at": None, "received_at": None},
                )
            events: list[dict] = []

            async def until_two_payments():
                while len(payments_only(events)) < 2:
                    events.extend(await reader.read(1))

            await asyncio.wait_for(until_two_payments(), timeout=3)
    assert [p["id"] for p in payments_only(events)] == [11, 10]


async def test_health(client):
    assert (await client.get("/api/health")).json() == {"ok": True}


async def test_today_list_selects_by_paid_at(client):
    """A payment recovered after midnight but paid yesterday is not one of today's."""
    stall_id = await make_stall()
    today = start_of_today_utc()
    recovered_today_paid_yesterday = await insert_payment(stall_id, 300, today + timedelta(minutes=3))
    paid_today = await insert_payment(stall_id, 400, today + timedelta(minutes=5))
    async with get_engine().begin() as conn:
        await conn.execute(
            text("UPDATE payments SET paid_at = :p WHERE id = :i"),
            {"p": today - timedelta(minutes=2), "i": recovered_today_paid_yesterday},
        )
    data = (await client.get(f"/api/caja/{TOKEN}/payments")).json()
    assert [p["id"] for p in data["payments"]] == [paid_today]
