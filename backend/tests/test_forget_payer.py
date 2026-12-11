"""scripts/forget_payer.py: deletion by unlinking (SPEC 04 section 4.4, ADR-18)."""

import importlib.util
import logging
import os
import subprocess
import sys
from datetime import UTC, datetime

from sqlalchemy import text

from app.db import get_engine
from app.privacy import payer_fingerprint
from app.summary import compute_summary
from app.db import get_sessionmaker
from tests.conftest import BACKEND_DIR
from tests.helpers import OTHER_CLABE, TEST_CLABE, make_stall, qr_payment_body, signed, table_dump

ROOT = os.path.dirname(BACKEND_DIR)
SCRIPT = os.path.join(ROOT, "scripts", "forget_payer.py")
_spec = importlib.util.spec_from_file_location("forget_payer", SCRIPT)
forget_script = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(forget_script)

FP = payer_fingerprint(TEST_CLABE, "test-pepper")
OTHER_FP = payer_fingerprint(OTHER_CLABE, "test-pepper")


async def pay(client, qr_id: str, clabe: str, amount: float, tracking_key: str | None = None) -> None:
    raw, headers = signed(qr_payment_body(qr_id, amount=amount, clabe=clabe, tracking_key=tracking_key))
    response = await client.post("/webhooks/pey", content=raw, headers=headers)
    assert response.json()["status"] == "processed"


async def two_stalls_with_payments(client) -> tuple[int, int]:
    a = await make_stall("pubSTALLA", "QRA", "caja-a")
    b = await make_stall("pubSTALLB", "QRB", "caja-b")
    for amount in (10, 20, 30, 40, 50, 60):  # six at A: one pilón (every 5)
        await pay(client, "QRA", TEST_CLABE, amount, tracking_key=f"3843CODI{amount:018d}")
    await pay(client, "QRA", OTHER_CLABE, 99)
    await pay(client, "QRB", TEST_CLABE, 7.5)
    return a, b


async def rows(sql: str, **params) -> list:
    async with get_engine().connect() as conn:
        return list((await conn.execute(text(sql), params)).all())


async def summary(stall_id: int) -> dict:
    async with get_sessionmaker()() as session:
        return await compute_summary(session, stall_id, True, "year", datetime.now(UTC))


def run_cli(*args: str, stdin: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, SCRIPT, *args], input=stdin, capture_output=True, text=True,
        env={**os.environ}, cwd=ROOT, timeout=60, check=False,
    )


def assert_nothing_sensitive(output: str) -> None:
    for secret in (TEST_CLABE, OTHER_CLABE, FP, OTHER_FP, FP[:16], TEST_CLABE[-10:]):
        assert secret not in output


async def test_dry_run_counts_per_stall_and_changes_nothing(client):
    await two_stalls_with_payments(client)
    before = await table_dump()
    result = await forget_script.forget(TEST_CLABE, None, apply=False)
    assert {k: (v.payments, v.stats_rows) for k, v in result.per_stall.items()} == {
        "pubSTALLA": (6, 1),
        "pubSTALLB": (1, 1),
    }
    assert (result.payments, result.stats_rows, result.applied) == (7, 2, False)
    assert await table_dump() == before


async def test_apply_unlinks_payments_and_deletes_counts(client):
    a, b = await two_stalls_with_payments(client)
    result = await forget_script.forget(TEST_CLABE, None, apply=True)
    assert (result.payments, result.stats_rows, result.applied) == (7, 2, True)

    assert await rows("SELECT 1 FROM payments WHERE payer_fingerprint = :fp", fp=FP) == []
    assert await rows("SELECT 1 FROM payer_stall_stats WHERE payer_fingerprint = :fp", fp=FP) == []
    # Every unlinked payment has its own new fingerprint, and no tracking key.
    unlinked = await rows(
        "SELECT payer_fingerprint, tracking_key FROM payments WHERE payer_fingerprint <> :other", other=OTHER_FP
    )
    assert len(unlinked) == 7
    assert len({fp for fp, _ in unlinked}) == 7
    assert all(len(fp) == 64 for fp, _ in unlinked)
    assert all(tk is None for _, tk in unlinked)
    # The other payer is untouched.
    assert await rows("SELECT count(*) FROM payments WHERE payer_fingerprint = :fp", fp=OTHER_FP) == [(1,)]
    assert await rows("SELECT payments_total FROM payer_stall_stats WHERE payer_fingerprint = :fp", fp=OTHER_FP) == [(1,)]
    # The stored webhook payloads no longer hold the tracking key either.
    keys = await rows(
        "SELECT e.payload_redacted->'metadata'->>'trackingKey' FROM webhook_events e "
        "JOIN payments p ON p.webhook_event_id = e.id WHERE p.payer_fingerprint <> :other",
        other=OTHER_FP,
    )
    assert keys == [(None,)] * 7
    assert "3843CODI" not in await table_dump()


async def test_merchant_totals_are_unchanged_after_apply(client):
    a, b = await two_stalls_with_payments(client)
    before = {s: await summary(s) for s in (a, b)}
    await forget_script.forget(TEST_CLABE, None, apply=True)
    for stall_id in (a, b):
        after = await summary(stall_id)
        for key in ("amount_centavos", "payments", "rewards", "breakdown", "comparison"):
            assert after[key] == before[stall_id][key], (stall_id, key)
    # The payer's payments now each count as a different customer: the link is gone.
    assert (await summary(a))["customers"] == 7
    assert before[a]["customers"] == 2


async def test_per_stall_filter_touches_only_that_stall(client):
    a, b = await two_stalls_with_payments(client)
    dry = await forget_script.forget(TEST_CLABE, "pubSTALLB", apply=False)
    assert {k: (v.payments, v.stats_rows) for k, v in dry.per_stall.items()} == {"pubSTALLB": (1, 1)}
    await forget_script.forget(TEST_CLABE, "pubSTALLB", apply=True)
    assert await rows("SELECT stall_id FROM payments WHERE payer_fingerprint = :fp", fp=FP) == [(a,)] * 6
    assert await rows("SELECT stall_id FROM payer_stall_stats WHERE payer_fingerprint = :fp", fp=FP) == [(a,)]


async def test_unknown_account_changes_nothing(client):
    await two_stalls_with_payments(client)
    before = await table_dump()
    result = await forget_script.forget("002180000000000001", None, apply=True)
    assert (result.payments, result.stats_rows) == (0, 0)
    assert await table_dump() == before


async def test_a_later_payment_starts_a_new_count(client):
    a, _ = await two_stalls_with_payments(client)
    await forget_script.forget(TEST_CLABE, None, apply=True)
    await pay(client, "QRA", TEST_CLABE, 15)
    [(position, total)] = await rows(
        "SELECT p.pilon_position, s.payments_total FROM payments p JOIN payer_stall_stats s "
        "ON s.stall_id = p.stall_id AND s.payer_fingerprint = p.payer_fingerprint WHERE p.payer_fingerprint = :fp",
        fp=FP,
    )
    assert (position, total) == (1, 1)


async def test_apply_scrubs_duplicate_events_no_payment_points_to(client):
    """A redelivery under a new webhook-id is stored as `duplicate` with its own payload."""
    await make_stall("pubSTALLA", "QRA", "caja-a")
    body = qr_payment_body("QRA", amount=10, clabe=TEST_CLABE, tracking_key="3843CODIDUPLICATE1")
    for _ in range(2):
        raw, headers = signed(body)
        await client.post("/webhooks/pey", content=raw, headers=headers)
    assert await rows("SELECT status FROM webhook_events ORDER BY id") == [("processed",), ("duplicate",)]
    await forget_script.forget(TEST_CLABE, None, apply=True)
    keys = await rows("SELECT payload_redacted->'metadata'->>'trackingKey' FROM webhook_events ORDER BY id")
    assert keys == [(None,), (None,)]
    assert "3843CODIDUPLICATE1" not in await table_dump()


async def test_apply_leaves_other_payers_events_alone(client):
    await make_stall("pubSTALLA", "QRA", "caja-a")
    await pay(client, "QRA", OTHER_CLABE, 10, tracking_key="3843CODIOTHERPAYER")
    await pay(client, "QRA", TEST_CLABE, 10, tracking_key="3843CODIFORGOTTEN1")
    await forget_script.forget(TEST_CLABE, None, apply=True)
    dump = await table_dump()
    assert "3843CODIOTHERPAYER" in dump
    assert "3843CODIFORGOTTEN1" not in dump


def test_clabe_check_digit():
    assert forget_script.is_valid_clabe("002010077777777771")
    assert not forget_script.is_valid_clabe("002010077777777772")
    assert not forget_script.is_valid_clabe("12345")


def test_cli_warns_when_the_input_is_not_a_valid_clabe():
    proc = run_cli(stdin="1234 5678 9012 3456\n")
    assert proc.returncode == 0
    assert "not a valid 18-digit CLABE" in proc.stderr
    assert "1234567890123456" not in proc.stdout + proc.stderr


def test_account_is_read_from_stdin_not_arguments(monkeypatch):
    import io

    assert forget_script.read_account(io.StringIO(f" {TEST_CLABE}\n")) == TEST_CLABE
    assert forget_script.read_account(io.StringIO("0121 8009 8765 4321 07\n")) == TEST_CLABE
    assert forget_script.read_account(io.StringIO("\n")) == ""


async def test_cli_dry_run_apply_and_output(client, caplog):
    caplog.set_level(logging.DEBUG)
    await two_stalls_with_payments(client)
    proc = run_cli(stdin=TEST_CLABE + "\n")
    assert proc.returncode == 0, proc.stderr
    assert proc.stdout == (
        "stall pubSTALLA: payments 6, pilón count rows 1\n"
        "stall pubSTALLB: payments 1, pilón count rows 1\n"
        "total: would unlink 7 payment(s), would delete 2 pilón count row(s)\n"
        "dry run: nothing changed. Run again with --apply to do it.\n"
    )
    assert_nothing_sensitive(proc.stdout + proc.stderr)
    assert await rows("SELECT count(*) FROM payments WHERE payer_fingerprint = :fp", fp=FP) == [(7,)]

    proc = run_cli("--stall", "pubSTALLA", "--apply", stdin=TEST_CLABE + "\n")
    assert proc.returncode == 0, proc.stderr
    assert proc.stdout == (
        "stall pubSTALLA: payments 6, pilón count rows 1\n"
        "total: unlinked 6 payment(s), deleted 1 pilón count row(s)\n"
    )
    assert_nothing_sensitive(proc.stdout + proc.stderr + caplog.text)
    assert await rows("SELECT count(*) FROM payments WHERE payer_fingerprint = :fp", fp=FP) == [(1,)]


def test_cli_refuses_an_empty_stdin_and_takes_no_account_argument():
    proc = run_cli(stdin="")
    assert proc.returncode != 0
    assert "No account number on standard input." in proc.stderr
    proc = run_cli(TEST_CLABE, stdin=TEST_CLABE + "\n")
    assert proc.returncode != 0  # argparse rejects a positional account number
    assert_nothing_sensitive(proc.stdout)


async def test_cli_unknown_stall(client):
    await two_stalls_with_payments(client)
    proc = run_cli("--stall", "noexiste", stdin=TEST_CLABE + "\n")
    assert proc.returncode != 0
    assert "No stall has that public id." in proc.stderr
    assert_nothing_sensitive(proc.stdout + proc.stderr)


def test_forget_script_is_copied_into_the_image():
    with open(os.path.join(ROOT, "Dockerfile")) as f:
        assert "COPY scripts/forget_payer.py ./scripts/forget_payer.py" in f.read()
