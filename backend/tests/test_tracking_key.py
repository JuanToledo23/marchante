"""The payer CLABE never survives in payments.tracking_key (SPEC 02 section 5.8)."""

import importlib.util
import os
import subprocess
import sys

import respx
from sqlalchemy import text

from app.db import get_engine
from app.privacy import REDACTED, payer_fingerprint, scrub_clabe
from app.reconcile import Reconciler
from tests.conftest import BACKEND_DIR
from tests.helpers import OTHER_CLABE, TEST_CLABE, make_stall, qr_payment_body, signed, table_dump
from tests.test_reconcile import LIST_URL, item, page

ROOT = os.path.dirname(BACKEND_DIR)
SCRIPT = os.path.join(ROOT, "scripts", "audit_tracking_keys.py")
_spec = importlib.util.spec_from_file_location("audit_tracking_keys", SCRIPT)
audit_script = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(audit_script)


async def stored_keys() -> list[str]:
    async with get_engine().connect() as conn:
        return list((await conn.execute(text("SELECT tracking_key FROM payments ORDER BY id"))).scalars())


def test_scrub_clabe():
    assert scrub_clabe(f"3843CODI{TEST_CLABE}", TEST_CLABE) == f"3843CODI{REDACTED}"
    assert scrub_clabe(f"{TEST_CLABE}-{TEST_CLABE}", TEST_CLABE) == f"{REDACTED}-{REDACTED}"
    assert scrub_clabe("3843CODI0001", TEST_CLABE) == "3843CODI0001"
    assert scrub_clabe(None, TEST_CLABE) is None


async def test_webhook_tracking_key_with_the_clabe_is_scrubbed(client):
    await make_stall()
    for key in (f"3843CODI{TEST_CLABE}", f"{TEST_CLABE}", f"A{TEST_CLABE}B{TEST_CLABE}"):
        raw, headers = signed(qr_payment_body(tracking_key=key))
        assert (await client.post("/webhooks/pey", content=raw, headers=headers)).json()["status"] == "processed"
    assert await stored_keys() == [f"3843CODI{REDACTED}", REDACTED, f"A{REDACTED}B{REDACTED}"]
    assert TEST_CLABE not in await table_dump()


async def test_clabe_sent_as_a_number_is_scrubbed_with_its_leading_zero(client):
    await make_stall()
    raw, headers = signed(qr_payment_body(clabe=int(TEST_CLABE), tracking_key=f"3843CODI{TEST_CLABE}"))
    await client.post("/webhooks/pey", content=raw, headers=headers)
    assert await stored_keys() == [f"3843CODI{REDACTED}"]


async def test_long_tracking_key_is_scrubbed_before_it_is_cut(client):
    """The column keeps 128 characters; a CLABE across that boundary must not leave a fragment."""
    await make_stall()
    key = "X" * 120 + TEST_CLABE + "Y" * 20
    raw, headers = signed(qr_payment_body(tracking_key=key))
    await client.post("/webhooks/pey", content=raw, headers=headers)
    [stored] = await stored_keys()
    assert len(stored) <= 128
    assert TEST_CLABE[:8] not in stored
    assert stored.startswith("X" * 120 + "[redac")


@respx.mock
async def test_reconciled_tracking_key_with_the_clabe_is_scrubbed():
    await make_stall()
    respx.get(LIST_URL).mock(return_value=page([item("01TXTK", tracking_key=f"3843CODI{TEST_CLABE}")]))
    await Reconciler(300).run_pass()
    assert await stored_keys() == [f"3843CODI{REDACTED}"]
    assert TEST_CLABE not in await table_dump()


async def insert_legacy(stall_id: int, tracking_key: str | None, clabe: str) -> None:
    """A stage 1 row: tracking key stored as received."""
    async with get_engine().begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO payments (stall_id, amount_centavos, payer_fingerprint, tracking_key, received_at) "
                "VALUES (:s, 100, :fp, :tk, now())"
            ),
            {"s": stall_id, "fp": payer_fingerprint(clabe, "test-pepper"), "tk": tracking_key},
        )


async def test_audit_counts_and_fix():
    stall_id = await make_stall()
    await insert_legacy(stall_id, f"3843CODI{TEST_CLABE}", TEST_CLABE)  # contains its payer's CLABE
    await insert_legacy(stall_id, f"9{OTHER_CLABE}9", OTHER_CLABE)  # same, inside a longer digit run
    await insert_legacy(stall_id, f"3843CODI{OTHER_CLABE}", TEST_CLABE)  # another CLABE: not this payer's
    await insert_legacy(stall_id, "3843CODI000000000000000001", TEST_CLABE)  # 18 digits, not a CLABE
    await insert_legacy(stall_id, None, TEST_CLABE)  # no key: not checked

    result = await audit_script.audit(fix=False)
    assert (result.checked, result.containing, result.changed) == (4, 2, 0)
    assert TEST_CLABE in await table_dump()  # nothing changed without --fix

    result = await audit_script.audit(fix=True)
    assert (result.checked, result.containing, result.changed) == (4, 2, 2)
    assert await stored_keys() == [
        f"3843CODI{REDACTED}",
        f"9{REDACTED}9",
        f"3843CODI{OTHER_CLABE}",
        "3843CODI000000000000000001",
        None,
    ]
    assert (await audit_script.audit(fix=False)).containing == 0


async def test_audit_pages_through_many_rows(monkeypatch):
    monkeypatch.setattr(audit_script, "BATCH", 2)
    stall_id = await make_stall()
    for _ in range(5):
        await insert_legacy(stall_id, f"K{TEST_CLABE}", TEST_CLABE)
    result = await audit_script.audit(fix=True)
    assert (result.checked, result.containing, result.changed) == (5, 5, 5)


async def test_audit_cli_prints_counts_only():
    stall_id = await make_stall()
    await insert_legacy(stall_id, f"3843CODI{TEST_CLABE}", TEST_CLABE)
    env = {**os.environ}
    proc = subprocess.run(
        [sys.executable, SCRIPT], capture_output=True, text=True, env=env, cwd=ROOT, timeout=60, check=True
    )
    assert proc.stdout == "checked 1, containing the payer CLABE: 1\n"
    assert TEST_CLABE not in proc.stdout + proc.stderr
    assert "3843" not in proc.stdout + proc.stderr
    proc = subprocess.run(
        [sys.executable, SCRIPT, "--fix"], capture_output=True, text=True, env=env, cwd=ROOT, timeout=60, check=True
    )
    assert proc.stdout == "checked 1, containing the payer CLABE: 1\nchanged 1\n"
    assert await stored_keys() == [f"3843CODI{REDACTED}"]


def test_audit_script_is_copied_into_the_image():
    with open(os.path.join(ROOT, "Dockerfile")) as f:
        assert "COPY scripts/audit_tracking_keys.py ./scripts/audit_tracking_keys.py" in f.read()
