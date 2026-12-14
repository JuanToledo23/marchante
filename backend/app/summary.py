"""The owner's numbers: what came in through Marchante in a calendar period.

GET /api/owner/{owner_token}/summary?period=today|week|month|year
GET /api/mi-puesto/{public_id}/summary?period=…   (the owner's session, SPEC 09)

Periods are calendar periods in America/Mexico_City (SPEC 03 section 4.2),
from their start to now. A payment belongs to `payments.booked_at`, the same
moment the Caja's age rule measures from. Everything is aggregated in SQL, in
three queries, over the `(stall_id, booked_at)` and `(stall_id,
payer_fingerprint, booked_at)` indexes; no payment is loaded into Python.

The response holds numbers and keys only; the page composes every word. No
fingerprint and nothing about a single payer ever leaves this module: payers are
only counted.
"""

import calendar
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated, Any, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import TERMINAL_FEE_RATE
from app.db import session_dep
from app.owner import owner_route, resolve_owner_stall
from app.serializers import iso

router = APIRouter()

Period = Literal["today", "week", "month", "year"]

TIME_ZONE = "America/Mexico_City"
MEXICO_CITY = ZoneInfo(TIME_ZONE)
# "Tu mejor hora" / "Tu mejor día" need enough payments to mean something.
BEST_MOMENT_MIN_PAYMENTS = 10
DAYS_PER_MONTH_ROW = 7


@dataclass(frozen=True)
class PeriodBounds:
    """All instants are UTC. Ranges are half-open: [start, end)."""

    period: Period
    local_now: datetime
    start: datetime
    # Start of the next period. Using it instead of "now" keeps a payment whose
    # pey timestamp is a few seconds ahead of our clock in today's numbers.
    end: datetime
    previous_start: datetime
    # The same point in time, one period back: payments up to and including it
    # are what the comparison sentence measures against.
    previous_cutoff: datetime


def _local(naive: datetime) -> datetime:
    return naive.replace(tzinfo=MEXICO_CITY).astimezone(UTC)


def _same_point(year: int, month: int, day: int, clock: time) -> datetime:
    """`day` clamped to the month's length (March 31 compares with February 28)."""
    day = min(day, calendar.monthrange(year, month)[1])
    return datetime.combine(date(year, month, day), clock)


def period_bounds(period: Period, now: datetime) -> PeriodBounds:
    """Calendar bounds of `period` around `now`, and the previous period's.

    Arithmetic is done on naive local wall-clock times and converted at the end,
    so it stays right on any calendar boundary (and on DST, should Mexico City
    ever bring it back).
    """
    local_now = now.astimezone(MEXICO_CITY)
    wall = local_now.replace(tzinfo=None)
    today = wall.date()
    clock = wall.time()
    midnight = datetime.combine(today, time.min)

    if period == "today":
        start, end = midnight, midnight + timedelta(days=1)
        previous_start = start - timedelta(days=1)
        previous_cutoff = previous_start + (wall - start)
    elif period == "week":
        start = midnight - timedelta(days=today.weekday())  # Monday 00:00
        end = start + timedelta(days=7)
        previous_start = start - timedelta(days=7)
        previous_cutoff = previous_start + (wall - start)
    elif period == "month":
        start = datetime(today.year, today.month, 1)
        end = datetime(today.year + 1, 1, 1) if today.month == 12 else datetime(today.year, today.month + 1, 1)
        py, pm = (today.year - 1, 12) if today.month == 1 else (today.year, today.month - 1)
        previous_start = datetime(py, pm, 1)
        previous_cutoff = _same_point(py, pm, today.day, clock)
    else:  # year
        start, end = datetime(today.year, 1, 1), datetime(today.year + 1, 1, 1)
        previous_start = datetime(today.year - 1, 1, 1)
        previous_cutoff = _same_point(today.year - 1, today.month, today.day, clock)

    return PeriodBounds(
        period=period,
        local_now=local_now,
        start=_local(start),
        end=_local(end),
        previous_start=_local(previous_start),
        previous_cutoff=_local(previous_cutoff),
    )


# --- SQL ---------------------------------------------------------------------

# Local wall-clock time of a payment. TIME_ZONE is a module constant, not input.
_LOCAL = f"(booked_at AT TIME ZONE '{TIME_ZONE}')"

# The breakdown row a payment falls in, per period (SPEC 03 section 4.3 item 7).
_BUCKET = {
    "today": f"extract(hour FROM {_LOCAL})::int",  # 0..23
    "week": f"extract(isodow FROM {_LOCAL})::int",  # 1 = Monday .. 7 = Sunday
    "month": f"(extract(day FROM {_LOCAL})::int - 1) / {DAYS_PER_MONTH_ROW} + 1",  # 1 = days 1-7 ..
    "year": f"extract(month FROM {_LOCAL})::int",  # 1..12
}

# One scan of the period: the totals, the breakdown rows, the amount per hour of
# the day and per day of the week, as four grouping sets. GROUPING(b, h, d) says
# which set a row belongs to: 7 = totals, 3 = by bucket, 5 = by hour, 6 = by day.
_TOTALS_SQL = """
SELECT GROUPING(b, h, d) AS g, b, h, d,
       coalesce(sum(amount_centavos), 0)::bigint AS amount,
       count(*) AS payments,
       count(*) FILTER (WHERE pilon_reward) AS rewards
FROM (
    SELECT amount_centavos, pilon_reward,
           {bucket} AS b,
           extract(hour FROM {local})::int AS h,
           extract(isodow FROM {local})::int AS d
    FROM payments
    WHERE stall_id = :stall_id AND booked_at >= :start AND booked_at < :end
) p
GROUP BY GROUPING SETS ((), (b), (h), (d))
"""

# A customer is a payer fingerprint (ADR-16). Returning: paid here before the
# period started, or paid on two or more local days within it.
_CUSTOMERS_SQL = f"""
SELECT count(*) AS customers,
       count(*) FILTER (
           WHERE days >= 2 OR EXISTS (
               SELECT 1 FROM payments earlier
               WHERE earlier.stall_id = :stall_id
                 AND earlier.payer_fingerprint = payers.payer_fingerprint
                 AND earlier.booked_at < :start
           )
       ) AS returning
FROM (
    SELECT payer_fingerprint, count(DISTINCT {_LOCAL}::date) AS days
    FROM payments
    WHERE stall_id = :stall_id AND booked_at >= :start AND booked_at < :end
    GROUP BY payer_fingerprint
) payers
"""

# The previous period: whether it had any payment at all (one index probe), and
# how much came in up to the same point in time (only that part is scanned).
_PREVIOUS_SQL = """
SELECT EXISTS (
           SELECT 1 FROM payments
           WHERE stall_id = :stall_id AND booked_at >= :previous_start AND booked_at < :start
       ) AS any_payment,
       (SELECT coalesce(sum(amount_centavos), 0)::bigint FROM payments
        WHERE stall_id = :stall_id AND booked_at >= :previous_start AND booked_at <= :cutoff
       ) AS amount_to_point
"""


def _breakdown(period: Period, local_now: datetime, amounts: dict[int, tuple[int, int]]) -> list[dict[str, Any]]:
    """Rows in display order. `future` rows have not started yet and are shown empty."""

    def row(key: int, future: bool = False, **extra: Any) -> dict[str, Any]:
        amount, payments = amounts.get(key, (0, 0))
        return {"key": key, "amount_centavos": amount, "payments": payments, "future": future, **extra}

    today = local_now.date()
    if period == "today":
        # Only hours that have payments.
        return [row(hour) for hour in sorted(amounts)]
    if period == "week":
        return [row(day, future=day > today.isoweekday()) for day in range(1, 8)]
    if period == "month":
        last_day = calendar.monthrange(today.year, today.month)[1]
        rows = []
        for week, first in enumerate(range(1, last_day + 1, DAYS_PER_MONTH_ROW), start=1):
            last = min(first + DAYS_PER_MONTH_ROW - 1, last_day)
            rows.append(row(week, future=first > today.day, from_day=first, to_day=last))
        return rows
    return [row(month, future=month > today.month) for month in range(1, 13)]


def _best(amounts: dict[int, int]) -> int | None:
    """Highest amount; ties resolve to the earliest key (hour, or Monday-first day)."""
    if not amounts:
        return None
    return min(amounts, key=lambda k: (-amounts[k], k))


def terminal_fee_estimate(amount_centavos: int, rate: Decimal = TERMINAL_FEE_RATE) -> int:
    """What a card terminal would have charged on `amount_centavos`, in centavos.

    pesos * rate rounded half up to 2 decimals, done in Decimal on whole centavos
    (the same thing, one unit down). Never a float.
    """
    return int((Decimal(amount_centavos) * rate).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


async def compute_summary(session: AsyncSession, stall_id: int, pilon_enabled: bool, period: Period, now: datetime) -> dict[str, Any]:
    bounds = period_bounds(period, now)
    params = {"stall_id": stall_id, "start": bounds.start, "end": bounds.end}

    totals = {"amount": 0, "payments": 0, "rewards": 0}
    by_bucket: dict[int, tuple[int, int]] = {}
    by_hour: dict[int, int] = {}
    by_day: dict[int, int] = {}
    rows = await session.execute(text(_TOTALS_SQL.format(bucket=_BUCKET[period], local=_LOCAL)), params)
    for r in rows:
        if r.g == 7:
            totals = {"amount": r.amount, "payments": r.payments, "rewards": r.rewards}
        elif r.g == 3:
            by_bucket[r.b] = (r.amount, r.payments)
        elif r.g == 5:
            by_hour[r.h] = r.amount
        elif r.g == 6:
            by_day[r.d] = r.amount

    customers = (await session.execute(text(_CUSTOMERS_SQL), params)).one()
    previous = (
        await session.execute(
            text(_PREVIOUS_SQL),
            {**params, "previous_start": bounds.previous_start, "cutoff": bounds.previous_cutoff},
        )
    ).one()

    comparison = None
    if previous.any_payment:
        difference = totals["amount"] - previous.amount_to_point
        comparison = {
            "previous_centavos": previous.amount_to_point,
            "difference_centavos": abs(difference),
            "direction": "more" if difference > 0 else "less" if difference < 0 else "same",
        }

    enough = totals["payments"] >= BEST_MOMENT_MIN_PAYMENTS
    local_now = bounds.local_now
    return {
        "period": period,
        # Today's local date: the page builds "Hoy, jueves 10 de diciembre",
        # "Diciembre" or "2026" from it.
        "date": {
            "year": local_now.year,
            "month": local_now.month,
            "day": local_now.day,
            "weekday": local_now.isoweekday(),
        },
        "start": iso(bounds.start),
        "server_now": iso(now),
        "amount_centavos": totals["amount"],
        "payments": totals["payments"],
        "customers": customers.customers,
        "returning_customers": customers.returning,
        "new_customers": customers.customers - customers.returning,
        "rewards": totals["rewards"],
        # "Lo que te quedas" (SPEC 08): from the same total as amount_centavos.
        # The rate goes as a string so it stays exact; the page shows it as "4%".
        "terminal_fee_estimate": terminal_fee_estimate(totals["amount"]),
        "terminal_fee_rate": str(TERMINAL_FEE_RATE),
        "pilon_enabled": pilon_enabled,
        "comparison": comparison,
        "breakdown": _breakdown(period, local_now, by_bucket),
        "best_hour": _best(by_hour) if enough and period in ("today", "week") else None,
        "best_day": _best(by_day) if enough and period in ("week", "month", "year") else None,
    }


def utc_now() -> datetime:
    """The request's "now" (a function so tests can fix the calendar)."""
    return datetime.now(UTC)


@owner_route(router, "GET", "/summary")
async def owner_summary(
    request: Request,
    session: Annotated[AsyncSession, Depends(session_dep)],
    period: Annotated[Period, Query()] = "today",
) -> dict[str, Any]:
    # One snapshot for every query: a payment committed between two of them must
    # not give "3 pagos" next to "Clientes: 4".
    await session.connection(execution_options={"isolation_level": "REPEATABLE READ"})
    stall = await resolve_owner_stall(request, session)
    return await compute_summary(session, stall.id, stall.pilon_enabled, period, utc_now())
