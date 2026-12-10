"""Pilón counting rule (SPEC 02 section 5.2): per payer, per stall, atomic."""

import asyncio

import pytest
from sqlalchemy import text

from app.broadcaster import broadcaster
from app.db import get_engine
from tests.helpers import OTHER_CLABE, TEST_CLABE, make_stall, qr_payment_body, signed

URL = "/webhooks/pey"
THIRD_CLABE = "014180055566677788"


async def pay(client, *, clabe=TEST_CLABE, amount=100.0, qr_id="QRTEST0001", transaction_id=None, webhook_id=None):
    raw, headers = signed(qr_payment_body(qr_id, amount=amount, clabe=clabe, transaction_id=transaction_id), webhook_id)
    resp = await client.post(URL, content=raw, headers=headers)
    assert resp.status_code == 200, resp.text
    return resp.json()["status"]


async def set_rule(stall_id: int, **values) -> None:
    sets = ", ".join(f"pilon_{k} = :{k}" for k in values)
    async with get_engine().begin() as conn:
        await conn.execute(text(f"UPDATE stalls SET {sets} WHERE id = :id"), {**values, "id": stall_id})


async def snapshots(where: str = "TRUE") -> list[tuple]:
    async with get_engine().connect() as conn:
        rows = await conn.execute(
            text(f"SELECT pilon_position, pilon_every, pilon_reward FROM payments WHERE {where} ORDER BY id")
        )
        return [tuple(r) for r in rows]


async def stats(stall_id: int | None = None) -> list[dict]:
    where = f"WHERE stall_id = {int(stall_id)}" if stall_id else ""
    async with get_engine().connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT stall_id, payments_total, count_since_reward, rewards_total, first_paid_at, last_paid_at "
                f"FROM payer_stall_stats {where} ORDER BY stall_id, payments_total"
            )
        )
        return [dict(r._mapping) for r in rows]


@pytest.fixture
async def stall_id():
    return await make_stall()


async def test_positions_one_to_n_reward_on_n_then_restart(client, stall_id):
    for _ in range(7):
        await pay(client)
    assert await snapshots() == [
        (1, 5, False),
        (2, 5, False),
        (3, 5, False),
        (4, 5, False),
        (5, 5, True),
        (1, 5, False),
        (2, 5, False),
    ]
    [row] = await stats()
    assert (row["payments_total"], row["count_since_reward"], row["rewards_total"]) == (7, 2, 1)


async def test_event_carries_the_snapshot_and_say_progress(client, stall_id):
    queue = broadcaster.subscribe(stall_id)
    try:
        for _ in range(5):
            await pay(client)
        events = [queue.get_nowait() for _ in range(5)]
    finally:
        broadcaster.unsubscribe(stall_id, queue)
    assert [(e["pilon_position"], e["pilon_every"], e["pilon_reward"]) for e in events][-2:] == [
        (4, 5, False),
        (5, 5, True),
    ]
    assert all(e["say_progress"] is True for e in events)
    assert all("fingerprint" not in key for e in events for key in e)


async def test_payers_are_counted_separately(client, stall_id):
    for clabe in (TEST_CLABE, OTHER_CLABE, TEST_CLABE, OTHER_CLABE, TEST_CLABE):
        await pay(client, clabe=clabe)
    assert [s[0] for s in await snapshots()] == [1, 1, 2, 2, 3]
    assert sorted(r["payments_total"] for r in await stats()) == [2, 3]


async def test_stalls_are_counted_separately(client, stall_id):
    other = await make_stall("pubTEST2", "QRTEST0002", "caja-token-test-0002")
    for qr in ("QRTEST0001", "QRTEST0002", "QRTEST0001"):
        await pay(client, qr_id=qr)
    assert [s[0] for s in await snapshots(f"stall_id = {stall_id}")] == [1, 2]
    assert [s[0] for s in await snapshots(f"stall_id = {other}")] == [1]
    assert [r["payments_total"] for r in await stats(other)] == [1]


async def test_minimum_amount(client, stall_id):
    await set_rule(stall_id, min_centavos=5000)
    await pay(client, amount=49.99)  # below: not counted
    await pay(client, amount=50)  # exactly the minimum: counted
    await pay(client, amount=120)
    assert await snapshots() == [(None, None, False), (1, 5, False), (2, 5, False)]
    [row] = await stats()
    assert (row["payments_total"], row["count_since_reward"]) == (3, 2)

    await set_rule(stall_id, min_centavos=None)  # minimum off: everything counts again
    await pay(client, amount=1)
    assert (await snapshots())[-1] == (3, 5, False)


async def test_pilon_off_counts_nothing_but_keeps_totals(client, stall_id):
    await pay(client)
    await set_rule(stall_id, enabled=False)
    await pay(client)
    await pay(client)
    assert await snapshots() == [(1, 5, False), (None, None, False), (None, None, False)]
    [row] = await stats()
    assert (row["payments_total"], row["count_since_reward"], row["rewards_total"]) == (3, 1, 0)

    await set_rule(stall_id, enabled=True)  # the count kept is resumed, not reset
    await pay(client)
    assert (await snapshots())[-1] == (2, 5, False)


async def test_n_lowered_mid_cycle_rewards_at_once(client, stall_id):
    for _ in range(4):
        await pay(client)
    await set_rule(stall_id, every=3)
    await pay(client)  # position 5 >= 3: reward
    await pay(client)
    assert (await snapshots())[-2:] == [(5, 3, True), (1, 3, False)]


async def test_n_raised_mid_cycle_continues_the_count(client, stall_id):
    for _ in range(4):
        await pay(client)
    await set_rule(stall_id, every=8)
    for _ in range(4):
        await pay(client)
    assert [s for s in await snapshots()][-4:] == [(5, 8, False), (6, 8, False), (7, 8, False), (8, 8, True)]


async def test_snapshot_not_rewritten_after_rule_change(client, stall_id):
    for _ in range(5):
        await pay(client)
    before = await snapshots()
    await set_rule(stall_id, every=2, enabled=False, min_centavos=100000)
    assert await snapshots() == before


async def test_twenty_concurrent_payments_from_one_payer(client, stall_id):
    """Twenty simultaneous payments, N = 5: exactly four rewards, positions 1..5 four times."""
    statuses = await asyncio.gather(*(pay(client) for _ in range(20)))
    assert statuses == ["processed"] * 20
    rows = await snapshots()
    assert sorted(r[0] for r in rows) == sorted([1, 2, 3, 4, 5] * 4)
    assert sum(r[2] for r in rows) == 4
    assert all(r[2] == (r[0] == 5) for r in rows)
    [row] = await stats()
    assert (row["payments_total"], row["count_since_reward"], row["rewards_total"]) == (20, 0, 4)


async def test_concurrent_payers_do_not_interfere(client, stall_id):
    clabes = [TEST_CLABE, OTHER_CLABE, THIRD_CLABE] * 5
    await asyncio.gather(*(pay(client, clabe=c) for c in clabes))
    rows = await stats()
    assert [(r["payments_total"], r["rewards_total"], r["count_since_reward"]) for r in rows] == [(5, 1, 0)] * 3


async def test_duplicate_webhook_id_leaves_stats_unchanged(client, stall_id):
    body = qr_payment_body()
    raw, headers = signed(body, "msg_same")
    await client.post(URL, content=raw, headers=headers)
    before = await stats()
    resp = await client.post(URL, content=raw, headers=headers)
    assert resp.json() == {"status": "already_received"}
    assert await stats() == before


async def test_duplicate_transaction_id_leaves_stats_unchanged(client, stall_id):
    assert await pay(client, transaction_id="01TXDUP") == "processed"
    before = await stats()
    assert await pay(client, transaction_id="01TXDUP") == "duplicate"
    assert await stats() == before
    assert await snapshots() == [(1, 5, False)]


async def test_concurrent_duplicates_count_once(client, stall_id):
    statuses = await asyncio.gather(*(pay(client, transaction_id="01TXRACE") for _ in range(5)))
    assert sorted(statuses) == ["duplicate"] * 4 + ["processed"]
    [row] = await stats()
    assert (row["payments_total"], row["count_since_reward"]) == (1, 1)


async def test_not_counted_payments_still_update_totals_and_dates(client, stall_id):
    await set_rule(stall_id, enabled=False)
    await pay(client)
    await pay(client)
    [row] = await stats()
    assert row["payments_total"] == 2
    assert row["first_paid_at"] <= row["last_paid_at"]


async def test_payments_list_and_sse_replay_carry_the_snapshot_and_current_say_progress(client, live_server, stall_id):
    import httpx

    from tests.test_caja import TOKEN, payments_only, read_events

    for _ in range(5):
        await pay(client)
    await set_rule(stall_id, say_progress=False)

    listed = (await client.get(f"/api/caja/{TOKEN}/payments")).json()["payments"]
    assert [(p["pilon_position"], p["pilon_reward"]) for p in listed] == [(5, True), (4, False), (3, False), (2, False), (1, False)]
    assert all(p["pilon_every"] == 5 and p["say_progress"] is False for p in listed)
    assert all(set(p) == set(listed[0]) for p in listed)
    assert not any("fingerprint" in key or "clabe" in key for key in listed[0])

    async with httpx.AsyncClient(base_url=live_server, timeout=5) as http:
        async with http.stream("GET", f"/api/caja/{TOKEN}/events?after=3") as resp:
            replayed = payments_only(await read_events(resp, 2))
    assert [(p["pilon_position"], p["pilon_reward"], p["say_progress"]) for p in replayed] == [
        (4, False, False),
        (5, True, False),
    ]
