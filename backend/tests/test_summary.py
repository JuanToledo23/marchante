"""Owner summary (SPEC 03 sections 4.2 to 4.6).

Every figure is checked against an independent SQL query written here: it
recomputes the reference moment from `source`, `paid_at` and `received_at`
(never reading `booked_at`) and converts to local time with a fixed UTC-6
offset (Mexico City has had no DST since 2022) instead of the time zone
database the app uses.
"""

import json
import logging
import random
import time as clock
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import text

from app.db import get_engine, get_sessionmaker
from app.main import MaskPrivateTokens
from app.summary import compute_summary, period_bounds, terminal_fee_estimate
from tests.helpers import make_stall

OWNER = "owner-token-summary-01"
UTC_OFFSET = timedelta(hours=-6)
# Thursday, December 10, 2026, 3:30 pm in Mexico City.
NOW = datetime(2026, 12, 10, 21, 30, tzinfo=UTC)


def local(*args: int) -> datetime:
    """A Mexico City wall-clock time as an aware UTC datetime."""
    return (datetime(*args) - UTC_OFFSET).replace(tzinfo=UTC)


async def pay(
    stall_id: int,
    at: datetime,
    amount: int = 10_000,
    payer: str = "fpA",
    *,
    source: str = "webhook",
    reward: bool = False,
    paid_at: datetime | None = None,
    received_at: datetime | None = None,
) -> None:
    """Store a payment that belongs to the moment `at`.

    A webhook payment belongs to `received_at` (pey's `paid_at` a little earlier);
    a recovered one to `paid_at` (stored minutes later).
    """
    if source == "webhook":
        received_at = received_at or at
        paid_at = paid_at or at - timedelta(seconds=2)
    else:
        paid_at = paid_at or at
        received_at = received_at or at + timedelta(minutes=7)
    async with get_engine().begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO payments (stall_id, amount_centavos, payer_fingerprint, paid_at, received_at, "
                "source, pilon_reward) VALUES (:s, :a, :f, :p, :r, :src, :rw)"
            ),
            {"s": stall_id, "a": amount, "f": payer, "p": paid_at, "r": received_at, "src": source, "rw": reward},
        )


async def summary(stall_id: int, period: str, now: datetime = NOW, pilon_enabled: bool = True) -> dict:
    async with get_sessionmaker()() as session:
        return await compute_summary(session, stall_id, pilon_enabled, period, now)


@pytest.fixture
async def stall_id() -> int:
    return await make_stall(owner_token=OWNER)


# --- Independent oracle ------------------------------------------------------------

_REF = "(CASE WHEN source = 'reconciliation' THEN coalesce(paid_at, received_at) ELSE received_at END)"
_LOCAL_REF = f"({_REF} AT TIME ZONE 'UTC' - interval '6 hours')"


async def oracle(stall_id: int, start: datetime, end: datetime) -> dict:
    """The figures for [start, end), straight from `payments`."""
    async with get_engine().connect() as conn:
        totals = (
            await conn.execute(
                text(
                    f"SELECT coalesce(sum(amount_centavos), 0) AS amount, count(*) AS payments, "
                    f"count(*) FILTER (WHERE pilon_reward) AS rewards FROM payments "
                    f"WHERE stall_id = :s AND {_REF} >= :a AND {_REF} < :b"
                ),
                {"s": stall_id, "a": start, "b": end},
            )
        ).one()
        payers = (
            await conn.execute(
                text(
                    f"""
                    SELECT p.payer_fingerprint,
                           (SELECT min({_REF}) FROM payments q
                             WHERE q.stall_id = :s AND q.payer_fingerprint = p.payer_fingerprint) AS first_at,
                           count(DISTINCT {_LOCAL_REF}::date) AS days
                    FROM payments p
                    WHERE p.stall_id = :s AND {_REF} >= :a AND {_REF} < :b
                    GROUP BY p.payer_fingerprint
                    """
                ),
                {"s": stall_id, "a": start, "b": end},
            )
        ).all()
        locals_ = (
            await conn.execute(
                text(
                    f"SELECT {_LOCAL_REF} AS at, amount_centavos FROM payments "
                    f"WHERE stall_id = :s AND {_REF} >= :a AND {_REF} < :b"
                ),
                {"s": stall_id, "a": start, "b": end},
            )
        ).all()
    returning = sum(1 for p in payers if p.first_at < start or p.days >= 2)
    return {
        "amount": totals.amount,
        "payments": totals.payments,
        "rewards": totals.rewards,
        "customers": len(payers),
        "returning": returning,
        "new": len(payers) - returning,
        "local": [(r.at, r.amount_centavos) for r in locals_],
    }


async def oracle_amount(stall_id: int, start: datetime, until_inclusive: datetime) -> int:
    async with get_engine().connect() as conn:
        return (
            await conn.execute(
                text(
                    f"SELECT coalesce(sum(amount_centavos), 0) FROM payments "
                    f"WHERE stall_id = :s AND {_REF} >= :a AND {_REF} <= :b"
                ),
                {"s": stall_id, "a": start, "b": until_inclusive},
            )
        ).scalar_one()


def expected_buckets(period: str, rows: list[tuple[datetime, int]]) -> dict[int, int]:
    out: dict[int, int] = {}
    for at, amount in rows:
        key = {
            "today": at.hour,
            "week": at.isoweekday(),
            "month": (at.day - 1) // 7 + 1,
            "year": at.month,
        }[period]
        out[key] = out.get(key, 0) + amount
    return out


# Hand-written UTC bounds for NOW (Thursday, December 10, 2026, 15:30 local).
HAND_BOUNDS = {
    "today": (local(2026, 12, 10), local(2026, 12, 11), local(2026, 12, 9), local(2026, 12, 9, 15, 30)),
    "week": (local(2026, 12, 7), local(2026, 12, 14), local(2026, 11, 30), local(2026, 12, 3, 15, 30)),
    "month": (local(2026, 12, 1), local(2027, 1, 1), local(2026, 11, 1), local(2026, 11, 10, 15, 30)),
    "year": (local(2026, 1, 1), local(2027, 1, 1), local(2025, 1, 1), local(2025, 12, 10, 15, 30)),
}


async def seed_realistic(stall_id: int, seed: int = 7) -> None:
    """Two years of payments from 40 payers, both sources, some rewards."""
    rng = random.Random(seed)
    moment = local(2025, 1, 1, 6, 0)
    rows = []
    while moment < NOW:
        moment += timedelta(minutes=rng.randint(40, 2600))
        if moment >= NOW:
            break
        rows.append(
            {
                "at": moment,
                "amount": rng.choice([1_500, 4_000, 8_750, 12_000, 18_700, 35_000]),
                "payer": f"fp{rng.randint(1, 40)}",
                "source": "reconciliation" if rng.random() < 0.15 else "webhook",
                "reward": rng.random() < 0.1,
            }
        )
    for r in rows:
        await pay(stall_id, r["at"], r["amount"], r["payer"], source=r["source"], reward=r["reward"])


# --- Every figure, four periods ----------------------------------------------------


@pytest.mark.parametrize("period", ["today", "week", "month", "year"])
async def test_period_bounds_match_the_calendar(period):
    b = period_bounds(period, NOW)
    assert (b.start, b.end, b.previous_start, b.previous_cutoff) == HAND_BOUNDS[period]


@pytest.mark.parametrize("period", ["today", "week", "month", "year"])
async def test_every_figure_equals_an_independent_query(stall_id, period):
    await seed_realistic(stall_id)
    # Make sure today has payments too, and returning ones.
    for hour, payer in ((8, "fp1"), (9, "fpNew"), (13, "fp1"), (14, "fp2")):
        await pay(stall_id, local(2026, 12, 10, hour, 5), 23_500, payer, reward=hour == 13)

    start, end, prev_start, prev_cutoff = HAND_BOUNDS[period]
    got = await summary(stall_id, period)
    want = await oracle(stall_id, start, end)
    assert want["payments"] > 0

    assert got["amount_centavos"] == want["amount"]
    assert got["payments"] == want["payments"]
    assert got["rewards"] == want["rewards"]
    assert got["customers"] == want["customers"]
    assert got["returning_customers"] == want["returning"]
    assert got["new_customers"] == want["new"]

    buckets = expected_buckets(period, want["local"])
    assert {r["key"]: r["amount_centavos"] for r in got["breakdown"] if r["amount_centavos"]} == buckets
    assert sum(r["payments"] for r in got["breakdown"]) == want["payments"]

    previous = await oracle_amount(stall_id, prev_start, prev_cutoff)
    assert got["comparison"]["previous_centavos"] == previous
    assert got["comparison"]["difference_centavos"] == abs(want["amount"] - previous)


# --- Calendar edges ----------------------------------------------------------------

EDGES = [
    # period, now (local), last second before the period (local), first second of it (local)
    ("today", (2026, 12, 10, 9, 0), (2026, 12, 9, 23, 59, 59), (2026, 12, 10, 0, 0, 0)),
    ("week", (2026, 12, 7, 9, 0), (2026, 12, 6, 23, 59, 59), (2026, 12, 7, 0, 0, 0)),  # Sunday -> Monday
    ("month", (2026, 12, 1, 9, 0), (2026, 11, 30, 23, 59, 59), (2026, 12, 1, 0, 0, 0)),
    ("year", (2027, 1, 1, 9, 0), (2026, 12, 31, 23, 59, 59), (2027, 1, 1, 0, 0, 0)),
]


@pytest.mark.parametrize("period,now,before,first", EDGES)
async def test_boundary_seconds_fall_in_the_right_period(stall_id, period, now, before, first):
    await pay(stall_id, local(*before), 1_000, "fpA")
    await pay(stall_id, local(*first), 2_000, "fpB")
    got = await summary(stall_id, period, local(*now))
    assert (got["amount_centavos"], got["payments"]) == (2_000, 1)
    # The second before belongs to the previous period, which therefore exists; it
    # came after that period's "same point" (9 am), so it is not compared.
    assert got["comparison"] == {"previous_centavos": 0, "difference_centavos": 2_000, "direction": "more"}
    # Seen from that last second, it is the current period's only payment.
    got = await summary(stall_id, period, local(*before))
    assert (got["amount_centavos"], got["payments"]) == (1_000, 1)


@pytest.mark.parametrize("period", ["today", "week", "month", "year"])
async def test_boundary_seconds_on_every_period_at_once(stall_id, period):
    """23:59:59 and 00:00:00 around December 31 -> January 1, seen from each period."""
    await pay(stall_id, local(2026, 12, 31, 23, 59, 59), 1_000, "fpA")
    await pay(stall_id, local(2027, 1, 1, 0, 0, 0), 2_000, "fpB")
    got = await summary(stall_id, period, local(2027, 1, 1, 0, 0, 30))
    # Thursday the 31st and Friday the 1st share a week; nothing else spans the new year.
    assert got["amount_centavos"] == (3_000 if period == "week" else 2_000)


async def test_twelve_oh_one_am(stall_id):
    """One minute after midnight today is empty. Yesterday had payments, so the API
    returns a $0 vs $0 comparison; the page shows only "Todavía no hay pagos hoy"
    and never says it (e2e: the empty state shows no comparison)."""
    await pay(stall_id, local(2026, 12, 9, 22, 0), 5_000)
    got = await summary(stall_id, "today", local(2026, 12, 10, 0, 1))
    assert got["payments"] == 0 and got["amount_centavos"] == 0
    assert got["breakdown"] == []
    # Yesterday had payments, but none by 00:01: zero against zero.
    assert got["comparison"] == {"previous_centavos": 0, "difference_centavos": 0, "direction": "same"}


# --- Comparison -------------------------------------------------------------------


async def test_comparison_more_less_same(stall_id):
    await pay(stall_id, local(2026, 12, 9, 10, 0), 50_000)  # yesterday before 15:30
    await pay(stall_id, local(2026, 12, 9, 18, 0), 90_000)  # yesterday after 15:30: not compared
    await pay(stall_id, local(2026, 12, 10, 11, 0), 80_000)
    got = await summary(stall_id, "today")
    assert got["comparison"] == {"previous_centavos": 50_000, "difference_centavos": 30_000, "direction": "more"}

    await pay(stall_id, local(2026, 12, 9, 15, 30), 40_000)  # exactly the same point: compared
    got = await summary(stall_id, "today")
    assert got["comparison"] == {"previous_centavos": 90_000, "difference_centavos": 10_000, "direction": "less"}

    await pay(stall_id, local(2026, 12, 10, 12, 0), 10_000)
    got = await summary(stall_id, "today")
    assert got["comparison"] == {"previous_centavos": 90_000, "difference_centavos": 0, "direction": "same"}


async def test_no_comparison_when_previous_period_is_empty(stall_id):
    await pay(stall_id, local(2026, 12, 10, 11, 0), 80_000)
    await pay(stall_id, local(2026, 12, 8, 11, 0), 1_000)  # two days ago: not "yesterday"
    assert (await summary(stall_id, "today"))["comparison"] is None


async def test_week_compares_up_to_the_same_weekday_and_hour(stall_id):
    await pay(stall_id, local(2026, 12, 3, 15, 0), 7_000)  # last Thursday 15:00: compared
    await pay(stall_id, local(2026, 12, 3, 16, 0), 9_000)  # last Thursday 16:00: not
    await pay(stall_id, local(2026, 12, 10, 9, 0), 5_000)
    got = await summary(stall_id, "week")
    assert got["comparison"] == {"previous_centavos": 7_000, "difference_centavos": 2_000, "direction": "less"}


async def test_month_comparison_clamps_to_the_shorter_month(stall_id):
    """March 31 compared with February, which ends on the 28th."""
    now = local(2027, 3, 31, 10, 0)
    await pay(stall_id, local(2027, 2, 28, 9, 59), 3_000)  # compared
    await pay(stall_id, local(2027, 2, 28, 10, 1), 4_000)  # after the same point: not
    await pay(stall_id, local(2027, 3, 31, 8, 0), 5_000)
    b = period_bounds("month", now)
    assert b.previous_cutoff == local(2027, 2, 28, 10, 0)
    got = await summary(stall_id, "month", now)
    assert got["comparison"] == {"previous_centavos": 3_000, "difference_centavos": 2_000, "direction": "more"}


def test_year_comparison_clamps_february_29():
    b = period_bounds("year", local(2028, 2, 29, 12, 0))
    assert b.previous_start == local(2027, 1, 1)
    assert b.previous_cutoff == local(2027, 2, 28, 12, 0)


def test_month_comparison_in_january_goes_to_last_december():
    b = period_bounds("month", local(2027, 1, 15, 8, 0))
    assert (b.start, b.end) == (local(2027, 1, 1), local(2027, 2, 1))
    assert (b.previous_start, b.previous_cutoff) == (local(2026, 12, 1), local(2026, 12, 15, 8, 0))


# --- Customers --------------------------------------------------------------------


async def test_customers_new_only(stall_id):
    await pay(stall_id, local(2026, 12, 10, 9, 0), payer="fpA")
    await pay(stall_id, local(2026, 12, 10, 10, 0), payer="fpB")
    got = await summary(stall_id, "today")
    assert (got["customers"], got["returning_customers"], got["new_customers"]) == (2, 0, 2)


async def test_customer_returning_from_before_the_period(stall_id):
    await pay(stall_id, local(2026, 11, 2, 9, 0), payer="fpA")
    await pay(stall_id, local(2026, 12, 10, 9, 0), payer="fpA")
    await pay(stall_id, local(2026, 12, 10, 9, 30), payer="fpB")
    got = await summary(stall_id, "today")
    assert (got["customers"], got["returning_customers"], got["new_customers"]) == (2, 1, 1)
    # Over the year, fpA's November payment is inside the period: one payer, two days.
    got = await summary(stall_id, "year")
    assert (got["customers"], got["returning_customers"], got["new_customers"]) == (2, 1, 1)


async def test_customer_returning_within_the_period_on_two_days(stall_id):
    await pay(stall_id, local(2026, 12, 8, 23, 59, 59), payer="fpA")  # Tuesday, last second
    await pay(stall_id, local(2026, 12, 9, 0, 0, 0), payer="fpA")  # Wednesday, first second
    got = await summary(stall_id, "week")
    assert (got["customers"], got["returning_customers"], got["new_customers"]) == (1, 1, 0)


async def test_one_payer_paying_twice_on_the_same_day_is_one_new_customer(stall_id):
    await pay(stall_id, local(2026, 12, 10, 0, 0, 0), payer="fpA")
    await pay(stall_id, local(2026, 12, 10, 15, 29), payer="fpA")
    for period in ("today", "week", "month", "year"):
        got = await summary(stall_id, period)
        assert (got["customers"], got["returning_customers"], got["new_customers"]) == (1, 0, 1), period


# --- Pilones ----------------------------------------------------------------------


async def test_pilones_are_counted(stall_id):
    await pay(stall_id, local(2026, 12, 10, 9, 0), reward=True)
    await pay(stall_id, local(2026, 12, 10, 9, 5), reward=False)
    await pay(stall_id, local(2026, 12, 10, 9, 9), reward=True)
    await pay(stall_id, local(2026, 12, 9, 9, 9), reward=True)  # yesterday
    got = await summary(stall_id, "today")
    assert got["rewards"] == 2 and got["pilon_enabled"] is True
    assert (await summary(stall_id, "week"))["rewards"] == 3


async def test_pilon_off_is_reported(stall_id, client, fixed_now):
    async with get_engine().begin() as conn:
        await conn.execute(text("UPDATE stalls SET pilon_enabled = false WHERE id = :i"), {"i": stall_id})
    got = (await client.get(f"/api/owner/{OWNER}/summary?period=today")).json()
    assert got["pilon_enabled"] is False and got["rewards"] == 0


# --- Best hour and best day ----------------------------------------------------------


async def test_best_moment_hidden_under_ten_payments(stall_id):
    for minute in range(9):
        await pay(stall_id, local(2026, 12, 10, 13, minute))
    for period in ("today", "week", "month", "year"):
        got = await summary(stall_id, period)
        assert (got["best_hour"], got["best_day"]) == (None, None), period
    await pay(stall_id, local(2026, 12, 10, 13, 30))
    got = await summary(stall_id, "today")
    assert (got["best_hour"], got["best_day"]) == (13, None)
    got = await summary(stall_id, "week")
    assert (got["best_hour"], got["best_day"]) == (13, 4)  # Thursday
    for period in ("month", "year"):
        got = await summary(stall_id, period)
        assert (got["best_hour"], got["best_day"]) == (None, 4), period


async def test_best_moment_is_the_highest_amount_and_ties_go_to_the_earliest(stall_id):
    # Tuesday 9 am and Wednesday 2 pm tie on amount; Monday 8 am has more payments but less money.
    for minute in range(6):
        await pay(stall_id, local(2026, 12, 7, 8, minute), 1_000)
    await pay(stall_id, local(2026, 12, 8, 9, 0), 20_000)
    await pay(stall_id, local(2026, 12, 9, 14, 0), 20_000)
    await pay(stall_id, local(2026, 12, 9, 14, 30), 0)
    await pay(stall_id, local(2026, 12, 10, 7, 0), 500)
    got = await summary(stall_id, "week")
    assert got["payments"] == 10
    assert got["best_hour"] == 9  # 9 and 14 tie at 200 pesos: the earliest hour
    assert got["best_day"] == 2  # Tuesday and Wednesday tie: the earliest day


# --- Sources -------------------------------------------------------------------------


async def test_recovered_payments_count_at_paid_time_webhook_payments_at_receipt(stall_id):
    # Recovered after midnight, paid yesterday: yesterday's.
    await pay(
        stall_id, local(2026, 12, 9, 23, 58), 7_000, source="reconciliation",
        received_at=local(2026, 12, 10, 0, 6),
    )
    # Webhook received after midnight, pey says paid before: today's.
    await pay(
        stall_id, local(2026, 12, 10, 0, 0, 1), 3_000, source="webhook",
        paid_at=local(2026, 12, 9, 23, 59, 58),
    )
    got = await summary(stall_id, "today", local(2026, 12, 10, 23, 59))
    assert (got["amount_centavos"], got["payments"]) == (3_000, 1)
    assert got["comparison"]["previous_centavos"] == 7_000


async def test_stalls_are_isolated(stall_id):
    other = await make_stall(public_id="pubOTHER", qr_id="QROTHER", token="caja-other", owner_token="owner-other")
    await pay(stall_id, local(2026, 12, 10, 9, 0), 1_000, "fpShared")
    await pay(other, local(2026, 12, 10, 9, 0), 99_000, "fpShared")
    await pay(other, local(2026, 11, 1, 9, 0), 99_000, "fpShared")
    got = await summary(stall_id, "today")
    assert (got["amount_centavos"], got["payments"], got["customers"], got["returning_customers"]) == (1_000, 1, 1, 0)
    assert (await summary(stall_id, "month"))["comparison"] is None


# --- Breakdown shape ----------------------------------------------------------------


async def test_breakdown_rows_per_period(stall_id):
    await pay(stall_id, local(2026, 12, 10, 13, 15), 2_000)
    await pay(stall_id, local(2026, 12, 10, 13, 45), 3_000)
    await pay(stall_id, local(2026, 12, 8, 7, 0), 4_000)

    today = (await summary(stall_id, "today"))["breakdown"]
    assert today == [{"key": 13, "amount_centavos": 5_000, "payments": 2, "future": False}]

    week = (await summary(stall_id, "week"))["breakdown"]
    assert [r["key"] for r in week] == [1, 2, 3, 4, 5, 6, 7]
    assert [r["future"] for r in week] == [False, False, False, False, True, True, True]
    assert [r["amount_centavos"] for r in week] == [0, 4_000, 0, 5_000, 0, 0, 0]

    month = (await summary(stall_id, "month"))["breakdown"]
    assert [(r["from_day"], r["to_day"]) for r in month] == [(1, 7), (8, 14), (15, 21), (22, 28), (29, 31)]
    assert [r["future"] for r in month] == [False, False, True, True, True]
    assert [r["amount_centavos"] for r in month] == [0, 9_000, 0, 0, 0]

    year = (await summary(stall_id, "year"))["breakdown"]
    assert [r["key"] for r in year] == list(range(1, 13))
    assert [r["future"] for r in year] == [False] * 12  # December: nothing in the future
    assert year[11]["amount_centavos"] == 9_000


async def test_february_has_four_month_rows():
    async with get_sessionmaker()() as session:
        got = await compute_summary(session, 0, True, "month", local(2027, 2, 3, 9, 0))
    assert [(r["from_day"], r["to_day"]) for r in got["breakdown"]] == [(1, 7), (8, 14), (15, 21), (22, 28)]
    assert got["date"] == {"year": 2027, "month": 2, "day": 3, "weekday": 3}


# --- API ---------------------------------------------------------------------------


@pytest.fixture
def fixed_now(monkeypatch):
    """The endpoint's clock at NOW (Thursday, December 10, 2026, 15:30 local)."""
    monkeypatch.setattr("app.summary.utc_now", lambda: NOW)
    return NOW


async def test_api_returns_the_summary_without_payer_data(client, stall_id, fixed_now):
    await pay(stall_id, NOW - timedelta(minutes=5), 18_700, "fingerprint-must-not-leak-1")
    await pay(stall_id, NOW - timedelta(minutes=1), 5_000, "fingerprint-must-not-leak-2", reward=True)
    for period in ("today", "week", "month", "year"):
        resp = await client.get(f"/api/owner/{OWNER}/summary", params={"period": period})
        assert resp.status_code == 200
        body = resp.json()
        assert body["period"] == period
        assert body["amount_centavos"] == 23_700 and body["payments"] == 2 and body["customers"] == 2
        assert "fingerprint" not in resp.text
        assert "must-not-leak" not in resp.text
    assert set(body) == {
        "period", "date", "start", "server_now", "amount_centavos", "payments", "customers",
        "returning_customers", "new_customers", "rewards", "pilon_enabled", "comparison",
        "breakdown", "best_hour", "best_day", "terminal_fee_estimate", "terminal_fee_rate",
    }


# --- "Lo que te quedas" (SPEC 08) -----------------------------------------------


def test_terminal_fee_estimate_normal_total():
    # $2,350.00 at 4% is $94.00.
    assert terminal_fee_estimate(235_000) == 9_400


def test_terminal_fee_estimate_zero_total():
    assert terminal_fee_estimate(0) == 0


def test_terminal_fee_estimate_below_one_centavo_is_zero():
    # $0.12 at 4% is $0.0048: rounds to $0.00, so the page shows nothing.
    assert terminal_fee_estimate(12) == 0
    # $0.13 at 4% is $0.0052: the first estimate the page shows, $0.01.
    assert terminal_fee_estimate(13) == 1


def test_terminal_fee_estimate_rounds_half_up():
    # With whole centavos at 4% an exact half never happens, so a 5% rate shows
    # the rounding: $0.10 -> $0.005 -> $0.01 and $0.50 -> $0.025 -> $0.03
    # (banker's rounding would give $0.00 and $0.02).
    assert terminal_fee_estimate(10, Decimal("0.05")) == 1
    assert terminal_fee_estimate(50, Decimal("0.05")) == 3


async def test_api_carries_the_terminal_fee_estimate(client, stall_id, fixed_now):
    await pay(stall_id, NOW - timedelta(minutes=5), 18_700)
    await pay(stall_id, NOW - timedelta(minutes=1), 5_000, "fpB")
    body = (await client.get(f"/api/owner/{OWNER}/summary", params={"period": "today"})).json()
    # $237.00 at 4% is $9.48.
    assert body["amount_centavos"] == 23_700
    assert body["terminal_fee_estimate"] == 948
    assert body["terminal_fee_rate"] == "0.04"


async def test_api_defaults_to_today(client, stall_id, fixed_now):
    resp = await client.get(f"/api/owner/{OWNER}/summary")
    assert resp.status_code == 200 and resp.json()["period"] == "today"


async def test_api_unknown_token(client, stall_id):
    resp = await client.get("/api/owner/no-such-token/summary?period=today")
    assert resp.status_code == 404
    assert resp.json() == {"detail": "Puesto no encontrado"}


@pytest.mark.parametrize("period", ["hoy", "TODAY", "day", "", "week;", "1"])
async def test_api_invalid_period(client, stall_id, period):
    resp = await client.get(f"/api/owner/{OWNER}/summary", params={"period": period})
    assert resp.status_code == 422


def test_owner_token_masked_in_summary_access_log():
    record = logging.LogRecord(
        "uvicorn.access", logging.INFO, __file__, 1, '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1:5000", "GET", f"/api/owner/{OWNER}/summary?period=week", "1.1", 200), None,
    )
    MaskPrivateTokens().filter(record)
    assert OWNER not in record.getMessage()
    assert "/api/owner/***/summary?period=week" in record.getMessage()


# --- Performance -------------------------------------------------------------------


async def test_summary_under_300_ms_with_50000_payments(client, stall_id, fixed_now):
    """50,000 payments of one stall this year up to NOW, from 3,000 payers, plus
    20,000 last year so the comparison's scan is timed too. The calendar is fixed,
    so the year really holds 50,000 payments whatever day the test runs."""
    year_start = local(2026, 1, 1)
    span = (NOW - year_start).total_seconds()
    async with get_engine().begin() as conn:
        await conn.execute(
            text(
                """
                INSERT INTO payments (stall_id, amount_centavos, payer_fingerprint, paid_at, received_at,
                                      source, pilon_reward)
                SELECT :s, 1000 + (g * 7919) % 50000, 'fp' || (g * 31) % 3000, t.at, t.at,
                       CASE WHEN g % 9 = 0 THEN 'reconciliation' ELSE 'webhook' END, g % 5 = 0
                FROM generate_series(1, 50000) g,
                     LATERAL (SELECT CAST(:start AS timestamptz) + (g * (:span / 50001.0)) * interval '1 second' AS at) t
                """
            ),
            {"s": stall_id, "start": year_start, "span": span},
        )
        await conn.execute(
            text(
                """
                INSERT INTO payments (stall_id, amount_centavos, payer_fingerprint, received_at)
                SELECT :s, 1500, 'fp' || g % 2500, CAST(:start AS timestamptz) - g * interval '1500 seconds'
                FROM generate_series(1, 20000) g
                """
            ),
            {"s": stall_id, "start": year_start},
        )
        # Plus noise from another stall.
        other = (
            await conn.execute(
                text(
                    "INSERT INTO stalls (public_id, caja_token, owner_token, name, pey_qr_id, qr_string) "
                    "VALUES ('pubPERF', 'caja-perf', 'owner-perf', 'Otro', 'QRPERF', 's') RETURNING id"
                )
            )
        ).scalar_one()
        await conn.execute(
            text(
                "INSERT INTO payments (stall_id, amount_centavos, payer_fingerprint, received_at) "
                "SELECT :o, 100, 'x' || g % 50, CAST(:now AS timestamptz) - g * interval '600 seconds' "
                "FROM generate_series(1, 20000) g"
            ),
            {"o": other, "now": NOW},
        )
        await conn.execute(text("ANALYZE payments"))

    for period in ("today", "week", "month", "year"):
        await client.get(f"/api/owner/{OWNER}/summary", params={"period": period})  # warm the pool
        timings = []
        for _ in range(3):
            started = clock.perf_counter()
            resp = await client.get(f"/api/owner/{OWNER}/summary", params={"period": period})
            timings.append(clock.perf_counter() - started)
            assert resp.status_code == 200
        assert max(timings) < 0.3, (period, timings)
    year = json.loads(resp.text)
    assert year["payments"] == 50_000
    assert year["comparison"] is not None


def test_local_helper_is_utc_minus_six():
    assert local(2026, 12, 10) == datetime(2026, 12, 10, 6, tzinfo=UTC)
    assert NOW.astimezone(__import__("zoneinfo").ZoneInfo("America/Mexico_City")).date() == date(2026, 12, 10)


async def test_endpoint_reads_one_snapshot(client, stall_id, fixed_now, monkeypatch):
    """All queries of one request see the same data (REPEATABLE READ): a payment
    committed between two of them cannot make the figures disagree."""
    import app.summary as summary_module

    seen = {}
    real = summary_module.compute_summary

    async def spy(session, *args):
        seen["isolation"] = (await session.execute(text("SHOW transaction_isolation"))).scalar_one()
        # A payment committed by another connection mid-request is not seen.
        await pay(stall_id, NOW - timedelta(minutes=1), 9_900, "fpLate")
        return await real(session, *args)

    monkeypatch.setattr(summary_module, "compute_summary", spy)
    body = (await client.get(f"/api/owner/{OWNER}/summary?period=today")).json()
    assert seen["isolation"] == "repeatable read"
    assert (body["payments"], body["customers"]) == (0, 0)
