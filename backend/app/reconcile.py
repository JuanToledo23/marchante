"""Payment recovery: find payments whose webhook never arrived (ADR-10).

A background task in the single app process. Shortly after startup, and then
every RECONCILE_INTERVAL_SECONDS, it asks pey for each stall's QR transactions
(`GET /transaction/codi/qr/{id}`) and stores every PAID one that is not in
`payments` yet, through the same parsing and insert path as the webhook
(`app.intake`). The unique constraint on `pey_transaction_id` makes a webhook
and a pass racing on one transaction produce one payment and one event.

The trust anchor is the authenticated TLS call to pey with our API key. Logs
carry counts and stall ids only, never payer data.
"""

import asyncio
import dataclasses
import logging
import time
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select

from app import pey_client
from app.broadcaster import broadcaster
from app.config import get_settings
from app.db import get_sessionmaker
from app.intake import payment_facts, record_payment
from app.models import AmountCharge, Payment, Stall
from app.signup import refresh_pending_bank_accounts
from app.payload import parse_paid_at, parse_payment

log = logging.getLogger(__name__)

SOURCE = "reconciliation"
# The first pass runs this long after startup (or after one interval, if shorter).
INITIAL_DELAY_SECONDS = 10.0
REQUEST_TIMEOUT_SECONDS = 15.0
# Upper bound of pages read for one stall in one pass (20 items per page).
MAX_PAGES_PER_STALL = 50
# Longest wait before retrying a stall that keeps failing, or after a 429.
MAX_BACKOFF_SECONDS = 3600.0
# A later pass stops paging only at a page that is entirely known AND paid this
# long before the previous complete read of the stall began (clock skew margin).
COVERED_MARGIN_SECONDS = 600.0
# Amount charges (SPEC 12): each one's QR is read on every pass until a pass
# that began this long after the QR expired at pey has read it completely; after
# that pey accepts nothing more on it. Charges older than the window are not
# read again (after a restart, which forgets the done set, at most this window).
AMOUNT_CHARGE_WINDOW = timedelta(hours=24)


@dataclasses.dataclass
class StallResult:
    recovered: int = 0
    skipped: int = 0
    failed: bool = False


class Reconciler:
    """Runs recovery passes; keeps per-stall backoff state between passes."""

    def __init__(self, interval_seconds: float, *, clock: Callable[[], float] = time.monotonic) -> None:
        self.interval = max(0.0, float(interval_seconds))
        self._clock = clock
        self._task: asyncio.Task[None] | None = None
        self._failures: dict[int, int] = {}
        self._retry_at: dict[int, float] = {}
        self._rate_limited_until = 0.0
        self._rate_limit_hits = 0
        # Per stall: wall-clock start (Unix seconds) of the last pass that read it
        # completely. Unknown until then, so each stall's first read is a full sweep.
        self._covered_since: dict[int, float] = {}
        # Unusable items already reported, so each is logged once per process.
        self._skipped_ids: set[str] = set()
        # Amount charges read completely after they expired at pey (SPEC 12).
        self._charges_done: set[int] = set()
        # Results of the last pass's amount charges, by charge id.
        self.charge_results: dict[int, StallResult] = {}

    @property
    def enabled(self) -> bool:
        return self.interval > 0

    # --- lifecycle -------------------------------------------------------------

    def start(self) -> None:
        if not self.enabled:
            log.info("payment recovery disabled (RECONCILE_INTERVAL_SECONDS=0)")
            return
        if self._task is None:
            self._task = asyncio.create_task(self._loop(), name="payment-recovery")

    async def stop(self) -> None:
        task, self._task = self._task, None
        if task is None:
            return
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass

    async def _loop(self) -> None:
        await asyncio.sleep(min(INITIAL_DELAY_SECONDS, self.interval))
        while True:
            try:
                await self.run_pass()
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # never let a pass kill the loop
                log.error("payment recovery pass failed: %s", type(exc).__name__)
            await asyncio.sleep(self.interval)

    # --- one pass --------------------------------------------------------------

    def _backoff(self, failures: int) -> float:
        # One failure skips at least the next pass; doubles up to an hour.
        return min(max(self.interval, 1.0) * 2**failures, MAX_BACKOFF_SECONDS)

    async def run_pass(self) -> dict[int, StallResult]:
        """One pass over every stall, sequentially. Returns results by stall id."""
        now = self._clock()
        if now < self._rate_limited_until:
            log.info("payment recovery: waiting after a pey rate limit")
            return {}

        # SPEC 10: stalls whose bank account is in review ask pey for its status
        # (an ACTIVE one gets its QR here). Never a legacy stall. At most 20 per
        # pass, not checked for 10 minutes, oldest first (ADR-47).
        try:
            await refresh_pending_bank_accounts()
        except Exception as exc:
            log.error("bank status pass failed: %s", type(exc).__name__)

        async with get_sessionmaker()() as session:
            # A stall without a QR (account not active yet) has no transactions.
            stalls = (
                await session.execute(
                    select(Stall.id, Stall.pey_qr_id).where(Stall.pey_qr_id.is_not(None)).order_by(Stall.id)
                )
            ).all()

        started_at = datetime.now(UTC).timestamp()
        results: dict[int, StallResult] = {}
        try:
            client = pey_client.transactions_client(REQUEST_TIMEOUT_SECONDS)
        except pey_client.PeyError as exc:
            log.warning("payment recovery skipped: %s", exc)
            return results

        async with client:
            for stall_id, qr_id in stalls:
                if self._clock() < self._retry_at.get(stall_id, 0.0):
                    continue
                try:
                    result = await self._reconcile_stall(
                        client, stall_id, qr_id, self._covered_since.get(stall_id)
                    )
                except pey_client.PeyRateLimited:
                    # The quota is per API key: stop the whole pass and wait.
                    self._rate_limit_hits += 1
                    wait = self._backoff(self._rate_limit_hits)
                    self._rate_limited_until = self._clock() + wait
                    log.warning("payment recovery: pey rate limit reached; next attempt in %.0f s", wait)
                    results[stall_id] = StallResult(failed=True)
                    break
                except Exception as exc:
                    failures = self._failures.get(stall_id, 0) + 1
                    self._failures[stall_id] = failures
                    wait = self._backoff(failures)
                    self._retry_at[stall_id] = self._clock() + wait
                    reason = str(exc) if isinstance(exc, pey_client.PeyError) else type(exc).__name__
                    log.warning(
                        "payment recovery: stall %s failed (%s); next attempt in %.0f s", stall_id, reason, wait
                    )
                    results[stall_id] = StallResult(failed=True)
                    continue
                self._failures.pop(stall_id, None)
                self._retry_at.pop(stall_id, None)
                self._covered_since[stall_id] = started_at
                results[stall_id] = result
                if result.recovered:
                    log.info("payment recovery: stall %s recovered %d payment(s)", stall_id, result.recovered)
            else:
                self._rate_limit_hits = 0
                await self._reconcile_amount_charges(client, started_at)

        recovered = sum(r.recovered for r in results.values())
        failed = sum(1 for r in results.values() if r.failed)
        # A quiet pass is logged at debug level only: one line every 5 minutes adds nothing.
        log.log(
            logging.INFO if recovered or failed else logging.DEBUG,
            "payment recovery pass: %d stall(s) checked, %d payment(s) recovered, %d failed",
            len(results) - failed,
            recovered,
            failed,
        )
        return results

    async def _reconcile_amount_charges(self, client: Any, started_at: float) -> None:
        """The QRs of recent amount charges (SPEC 12), read like a stall's QR.
        A payment found here is stored with its charge, exactly as the webhook
        would have stored it. A pey rate limit ends the pass, as for stalls."""
        self.charge_results = {}
        since = datetime.now(UTC) - AMOUNT_CHARGE_WINDOW
        async with get_sessionmaker()() as session:
            charges = (
                await session.execute(
                    select(AmountCharge.id, AmountCharge.stall_id, AmountCharge.pey_qr_id, AmountCharge.expires_at)
                    .where(AmountCharge.pey_qr_id.is_not(None), AmountCharge.created_at >= since)
                    .order_by(AmountCharge.id)
                )
            ).all()
        for charge_id, stall_id, qr_id, expires_at in charges:
            if charge_id in self._charges_done:
                continue
            try:
                result = await self._reconcile_stall(client, stall_id, qr_id, None, amount_charge_id=charge_id)
            except pey_client.PeyRateLimited:
                self._rate_limit_hits += 1
                wait = self._backoff(self._rate_limit_hits)
                self._rate_limited_until = self._clock() + wait
                log.warning("payment recovery: pey rate limit reached; next attempt in %.0f s", wait)
                self.charge_results[charge_id] = StallResult(failed=True)
                return
            except Exception as exc:
                reason = str(exc) if isinstance(exc, pey_client.PeyError) else type(exc).__name__
                log.warning("payment recovery: amount charge %s failed (%s)", charge_id, reason)
                self.charge_results[charge_id] = StallResult(failed=True)
                continue
            self.charge_results[charge_id] = result
            if started_at > expires_at.timestamp() + COVERED_MARGIN_SECONDS:
                self._charges_done.add(charge_id)
            if result.recovered:
                log.info(
                    "payment recovery: amount charge %s of stall %s recovered %d payment(s)",
                    charge_id,
                    stall_id,
                    result.recovered,
                )

    async def _reconcile_stall(
        self,
        client: Any,
        stall_id: int,
        qr_id: str,
        covered_since: float | None,
        *,
        amount_charge_id: int | None = None,
    ) -> StallResult:
        """Read the stall's transactions page by page (pey lists newest first).

        Without a previous complete read, every page is read. Otherwise reading
        stops at the first page that has nothing new and whose newest payment is
        older than that previous read: every older page was already checked then.
        Stopping at "nothing new" alone would miss a lost payment pushed to page 2
        by twenty newer payments that did arrive by webhook.
        """
        result = StallResult()
        next_token: str | None = None
        for _ in range(MAX_PAGES_PER_STALL):
            page = await pey_client.list_qr_transactions(client, qr_id, next_token)
            new_on_page = await self._store_new(stall_id, page.items, result, amount_charge_id)
            next_token = page.next_token
            if next_token is None:
                return result
            if covered_since is not None and not new_on_page:
                newest = _newest_paid(page.items)
                if newest is not None and newest < covered_since - COVERED_MARGIN_SECONDS:
                    return result
        log.warning("payment recovery: stall %s has more than %d pages; stopped", stall_id, MAX_PAGES_PER_STALL)
        return result

    async def _store_new(
        self,
        stall_id: int,
        items: list[dict[str, Any]],
        result: StallResult,
        amount_charge_id: int | None = None,
    ) -> int:
        """Insert the page's PAID transactions we do not have. Returns how many were new."""
        paid = [item for item in items if item.get("status") == "PAID"]
        ids = [str(item["id"]) for item in paid if isinstance(item.get("id"), (str, int)) and str(item["id"])]
        if len(ids) < len(paid):
            result.skipped += len(paid) - len(ids)
            log.warning("payment recovery: stall %s: %d item(s) without an id skipped", stall_id, len(paid) - len(ids))
        if not ids:
            return 0
        async with get_sessionmaker()() as session:
            known = set(
                (await session.scalars(select(Payment.pey_transaction_id).where(Payment.pey_transaction_id.in_(ids)))).all()
            )
        new = 0
        newly_skipped = 0
        pepper = get_settings().payer_fingerprint_pepper
        for item in paid:
            transaction_id = str(item.get("id") or "")
            if not transaction_id or transaction_id in known:
                continue
            # Same parsing as the webhook; list items carry the id as `id`.
            parsed = dataclasses.replace(parse_payment(item), transaction_id=transaction_id[:128])
            facts = payment_facts(parsed, pepper)
            if facts is None:
                # Unusable: not "new" (it must not keep later passes paging), and
                # reported once, by count only.
                result.skipped += 1
                if transaction_id not in self._skipped_ids:
                    self._skipped_ids.add(transaction_id)
                    newly_skipped += 1
                continue
            new += 1
            async with get_sessionmaker()() as session:
                async with session.begin():
                    stall = await session.get(Stall, stall_id)
                    if stall is None:  # deleted meanwhile
                        return new
                    event = await record_payment(
                        session,
                        stall,
                        facts,
                        source=SOURCE,
                        received_at=datetime.now(UTC),
                        amount_charge_id=amount_charge_id,
                    )
            if event is not None:  # None: the webhook won the race
                broadcaster.publish(stall_id, event)
                result.recovered += 1
        if newly_skipped:
            log.warning(
                "payment recovery: stall %s: %d paid item(s) skipped (missing amount or payer account)",
                stall_id,
                newly_skipped,
            )
        return new


def _newest_paid(items: list[dict[str, Any]]) -> float | None:
    """Latest `datePaid` (Unix seconds) on a page, or None if no item has one."""
    stamps = [parse_paid_at(item.get("datePaid")) for item in items]
    known = [stamp.timestamp() for stamp in stamps if stamp is not None]
    return max(known) if known else None
