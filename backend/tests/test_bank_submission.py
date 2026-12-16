"""The bank account form against pey's refusals, errors and activation (ADR-48).

These go through the real HTTP route and the app's own session factory
(`app.db.get_sessionmaker`, the one production uses: `expire_on_commit=False`,
and a rollback still expires every loaded object). pey is either a fake whose
calls really await (`asyncio.sleep(0)`), or respx behind the real client, so a
synchronous lazy load in any branch fails here as it did in production
(MissingGreenlet).
"""

import asyncio
import json
import logging
from pathlib import Path

import httpx
import pytest
import respx
from sqlalchemy import text

from app import pey_client, signup
from app.banks import clabe_prefix_table, codi_participant_codes, is_codi_participant
from app.clabe import ERR_CLABE_INVALID, clabe_error
from app.db import get_engine, get_sessionmaker
from app.pey_client import BankAccountStatus, CreatedQr, PeyError, PeyInvalidClabe, PeyRateLimited, PeyRefused
from app.signup import ERR_PEY, ERR_REFUSED, ERR_REFUSED_NO_CODI, ERR_SUBMISSIONS, refusal_message
from tests.helpers import count
from tests.test_signup import (
    ACCOUNT_ID,
    CLABE,
    ORIGIN,
    PEY,
    create,
    fake_verifier,  # noqa: F401  (autouse fixture: fake SMS code, limiter resets)
    owner_a,  # noqa: F401  (fixture)
    stale_check,
    stall_row,
    submit,
)

REPO = Path(__file__).resolve().parents[2]
# Synthetic CLABEs: a real bank prefix, repeated digits and a valid check digit.
# 170 is Revolut, which is not in Banxico's CoDi table.
CLABE_REVOLUT = "170000000000000008"
# Banorte (072), a CoDi participant.
CLABE_BANORTE = "072111111111111115"
# Revolut prefix with a wrong check digit (only for the pure function).
CLABE_BAD_DIGIT = "170000000000000009"

REVOLUT_NO_CODI = ERR_REFUSED_NO_CODI.format(bank="Revolut")


class FakePey:
    """Stands in for `app.pey_client`'s network calls. Every call yields to the
    event loop first, like a real request does."""

    def __init__(self) -> None:
        self.register_answer: BankAccountStatus | Exception = BankAccountStatus(ACCOUNT_ID, "PENDING")
        self.status_answer: BankAccountStatus | Exception = BankAccountStatus(ACCOUNT_ID, "PENDING")
        self.registered: list[str] = []
        self.qrs: list[str | None] = []

    async def register_bank_account(self, *, alias: str, name: str, clabe: str, entity: str = "PERSON"):
        await asyncio.sleep(0)
        self.registered.append(clabe[-4:])
        if isinstance(self.register_answer, Exception):
            raise self.register_answer
        return self.register_answer

    async def get_bank_account(self, account_id: str, *, timeout_seconds: float = 15.0):
        await asyncio.sleep(0)
        if isinstance(self.status_answer, Exception):
            raise self.status_answer
        return self.status_answer

    async def create_codi_qr(self, *, concept, num_ref, metadata, bank_account_id=None):
        await asyncio.sleep(0)
        self.qrs.append(bank_account_id)
        return CreatedQr(id="QRFAKE0001", qr_string='{"TYP":20}')


@pytest.fixture
def fake_pey(monkeypatch) -> FakePey:
    fake = FakePey()
    monkeypatch.setattr(pey_client, "register_bank_account", fake.register_bank_account)
    monkeypatch.setattr(pey_client, "get_bank_account", fake.get_bank_account)
    monkeypatch.setattr(pey_client, "create_codi_qr", fake.create_codi_qr)
    return fake


def test_the_tests_use_the_production_session_factory():
    # No test replaces the route's session (`session_dep` uses `get_sessionmaker`).
    assert not any("dependency_overrides" in p.read_text() for p in Path(__file__).parent.glob("*.py") if p.name != Path(__file__).name)
    assert get_sessionmaker().kw.get("expire_on_commit") is False


async def new_stall(client) -> str:
    resp = await create(client)
    assert resp.status_code == 201, resp.text
    return resp.json()["public_id"]


async def stored_everywhere() -> str:
    async with get_engine().connect() as conn:
        return "\n".join((await conn.execute(text("SELECT row_to_json(s)::text FROM stalls s"))).scalars())


# --- Step 5: the route with a fake pey that really awaits ---------------------------------


async def test_successful_submission(owner_a, fake_pey):
    public_id = await new_stall(owner_a)
    resp = await submit(owner_a, public_id)
    assert resp.status_code == 200, resp.text
    assert resp.json()["bank"]["status"] == "pending" and resp.json()["can_charge"] is False
    row = await stall_row(public_id)
    assert row["pey_bank_account_id"] == ACCOUNT_ID and row["bank_status"] == "pending"
    assert row["bank_error_message"] is None
    assert fake_pey.registered == [CLABE[-4:]]


async def test_pey_refusal_is_a_clear_422_not_a_500(owner_a, fake_pey, caplog):
    public_id = await new_stall(owner_a)
    fake_pey.register_answer = PeyInvalidClabe(400, "INVALID_CLABE", "Invalid CLABE")
    with caplog.at_level(logging.INFO, logger="app.signup"):
        resp = await submit(owner_a, public_id, clabe=CLABE_REVOLUT)
    assert resp.status_code == 422, resp.text
    assert resp.json()["detail"] == REVOLUT_NO_CODI
    row = await stall_row(public_id)
    assert row["bank_status"] == "none" and row["pey_bank_account_id"] is None
    assert row["bank_error_message"] == "pey rechazó la cuenta: HTTP 400 INVALID_CLABE: Invalid CLABE"
    # pey's status, code and message are logged; the CLABE is not.
    assert "HTTP 400, code INVALID_CLABE, message Invalid CLABE" in caplog.text
    assert CLABE_REVOLUT not in caplog.text and CLABE_REVOLUT not in await stored_everywhere()


async def test_pey_error_is_a_502_and_does_not_use_an_attempt(owner_a, fake_pey):
    public_id = await new_stall(owner_a)
    fake_pey.register_answer = PeyError("pey returned HTTP 503 (no error type)")
    for _ in range(signup.SUBMISSIONS_PER_STALL):
        resp = await submit(owner_a, public_id)
        assert resp.status_code == 502 and resp.json()["detail"] == ERR_PEY
    assert (await stall_row(public_id))["bank_status"] == "none"
    fake_pey.register_answer = BankAccountStatus(ACCOUNT_ID, "PENDING")
    assert (await submit(owner_a, public_id)).status_code == 200


async def test_pey_rate_limit_is_a_502_not_a_500(owner_a, fake_pey):
    # Same expired-object bug as the refusal: the error branch logged stall.public_id after the rollback.
    public_id = await new_stall(owner_a)
    fake_pey.register_answer = PeyRateLimited("pey returned HTTP 429")
    resp = await submit(owner_a, public_id)
    assert resp.status_code == 502 and resp.json()["detail"] == ERR_PEY
    assert (await stall_row(public_id))["bank_status"] == "none"


async def test_activation_pending_to_active_creates_the_qr(owner_a, fake_pey):
    public_id = await new_stall(owner_a)
    assert (await submit(owner_a, public_id)).status_code == 200
    fake_pey.status_answer = BankAccountStatus(ACCOUNT_ID, "ACTIVE")
    await stale_check(public_id)
    page = (await owner_a.get(f"/api/mi-puesto/{public_id}")).json()
    assert page["bank"]["status"] == "active" and page["can_charge"] is True
    assert fake_pey.qrs == [ACCOUNT_ID]
    row = await stall_row(public_id)
    assert row["pey_qr_id"] == "QRFAKE0001" and row["bank_activated_at"] is not None
    assert await count("devices", f"stall_id = {row['id']} AND number = 1") == 1
    # The cartel flag, after activation.
    assert (await owner_a.post(f"/api/mi-puesto/{public_id}/cartel", headers=ORIGIN)).json() == {"ok": True}
    assert (await stall_row(public_id))["cartel_opened_at"] is not None


async def test_active_on_registration_creates_the_qr_in_the_same_request(owner_a, fake_pey):
    public_id = await new_stall(owner_a)
    fake_pey.register_answer = BankAccountStatus(ACCOUNT_ID, "ACTIVE")
    resp = await submit(owner_a, public_id)
    assert resp.status_code == 200 and resp.json()["bank"]["status"] == "active", resp.text
    assert fake_pey.qrs == [ACCOUNT_ID]


async def test_owner_page_check_that_fails_is_not_a_500(owner_a, fake_pey):
    public_id = await new_stall(owner_a)
    assert (await submit(owner_a, public_id)).status_code == 200
    fake_pey.status_answer = PeyRateLimited("pey returned HTTP 429")
    await stale_check(public_id)
    resp = await owner_a.get(f"/api/mi-puesto/{public_id}")
    assert resp.status_code == 200 and resp.json()["bank"]["status"] == "pending"


# --- Step 6: a retry after a crash ----------------------------------------------------------


async def test_retry_after_pey_accepted_does_not_register_twice(owner_a, fake_pey):
    public_id = await new_stall(owner_a)
    first = await submit(owner_a, public_id)
    # The answer was lost; the owner taps again with the same data.
    again = await submit(owner_a, public_id)
    assert again.status_code == 200 and again.json() == first.json()
    assert len(fake_pey.registered) == 1


async def test_crash_after_pey_accepted_keeps_the_account_and_a_retry_finds_it(owner_a, fake_pey, monkeypatch):
    public_id = await new_stall(owner_a)
    fake_pey.register_answer = BankAccountStatus(ACCOUNT_ID, "ACTIVE")

    async def broken_apply(stall_id, account):
        await asyncio.sleep(0)
        raise RuntimeError("database went away")

    monkeypatch.setattr(signup, "apply_bank_status", broken_apply)
    resp = await submit(owner_a, public_id)
    assert resp.status_code == 200 and resp.json()["bank"]["status"] == "processing", resp.text
    row = await stall_row(public_id)
    assert row["pey_bank_account_id"] == ACCOUNT_ID and row["bank_status"] == "processing"
    assert (await submit(owner_a, public_id)).status_code == 200
    assert len(fake_pey.registered) == 1


# --- Step 4c: one test per refusal message ------------------------------------------------


def test_refusal_says_clabe_is_wrong_only_when_pey_and_our_check_agree():
    says_invalid = PeyInvalidClabe(400, "INVALID_CLABE", "Invalid check digit")
    assert clabe_error(CLABE_BAD_DIGIT) == ERR_CLABE_INVALID
    assert refusal_message(CLABE_BAD_DIGIT, says_invalid) == ERR_CLABE_INVALID
    # A CLABE our check accepts is never called wrong on pey's word alone.
    assert refusal_message(CLABE_REVOLUT, says_invalid) == REVOLUT_NO_CODI
    assert refusal_message(CLABE_BANORTE, says_invalid) == ERR_REFUSED
    # The INVALID_CLABE code without a message is not clear enough.
    assert refusal_message(CLABE_BAD_DIGIT, PeyInvalidClabe(400, "INVALID_CLABE", None)) == REVOLUT_NO_CODI


@respx.mock
async def test_refusal_of_a_bank_outside_the_codi_table_names_the_bank(owner_a):
    public_id = await new_stall(owner_a)
    respx.post(f"{PEY}/bank-account").mock(
        return_value=httpx.Response(400, json={"error": {"type": "INVALID_CLABE", "message": "Invalid CLABE"}})
    )
    resp = await submit(owner_a, public_id, clabe=CLABE_REVOLUT)
    assert resp.status_code == 422 and resp.json()["detail"] == (
        "pey no aceptó tu cuenta de Revolut porque ese banco todavía no tiene CoDi. Usa una cuenta de otro banco."
    )
    assert (await stall_row(public_id))["bank_status"] == "none"


@respx.mock
async def test_refusal_when_pey_says_the_bank_has_no_codi_names_the_bank(owner_a):
    public_id = await new_stall(owner_a)
    # pey's text echoes the CLABE: it is redacted before it is logged or stored.
    message = f"Bank not enabled for CoDi (clabe {CLABE_BANORTE})"
    respx.post(f"{PEY}/bank-account").mock(
        return_value=httpx.Response(422, json={"error": {"type": "BANK_NOT_SUPPORTED", "message": message}})
    )
    resp = await submit(owner_a, public_id, clabe=CLABE_BANORTE)
    assert resp.status_code == 422 and resp.json()["detail"] == ERR_REFUSED_NO_CODI.format(bank="Banorte")
    row = await stall_row(public_id)
    assert row["bank_error_message"] == (
        "pey rechazó la cuenta: HTTP 422 BANK_NOT_SUPPORTED: Bank not enabled for CoDi (clabe [redacted])"
    )
    assert CLABE_BANORTE not in await stored_everywhere()
    admin = (await owner_a.get("/api/admin/stalls", headers={"X-Admin-Token": "test-admin-token"})).json()[0]
    assert admin["bank_error_message"] == row["bank_error_message"]


@respx.mock
async def test_any_other_refusal_says_try_another_bank(owner_a):
    public_id = await new_stall(owner_a)
    respx.post(f"{PEY}/bank-account").mock(
        return_value=httpx.Response(400, json={"error": {"type": "INVALID_CLABE", "message": "Invalid CLABE"}})
    )
    resp = await submit(owner_a, public_id, clabe=CLABE_BANORTE)
    assert resp.status_code == 422
    assert resp.json()["detail"] == "pey no aceptó esta cuenta. Prueba con una cuenta de otro banco o toca Ayuda."
    assert resp.json()["detail"] == ERR_REFUSED


# --- The submission limit -------------------------------------------------------------------


async def test_refusals_count_toward_the_daily_limit(owner_a, fake_pey):
    public_id = await new_stall(owner_a)
    fake_pey.register_answer = PeyRefused(400, "INVALID_CLABE", None)
    for _ in range(signup.SUBMISSIONS_PER_STALL):
        assert (await submit(owner_a, public_id)).status_code == 422
    resp = await submit(owner_a, public_id)
    assert resp.status_code == 429 and resp.json()["detail"] == ERR_SUBMISSIONS
    assert len(fake_pey.registered) == signup.SUBMISSIONS_PER_STALL


# --- The bank table's CoDi flag --------------------------------------------------------------


def test_codi_flag_matches_the_voice_bank_list():
    data = json.loads((REPO / "scripts" / "voice" / "banks.json").read_text(encoding="utf-8"))
    assert codi_participant_codes() == {b["code"] for b in data["banks"] if b.get("codi")}
    assert len(codi_participant_codes()) == 38


async def test_public_banks_endpoint_carries_the_codi_flag(client):
    banks = (await client.get("/api/public/bancos")).json()
    assert banks == clabe_prefix_table()
    assert banks["170"] == {"name": "Revolut", "codi": False}
    assert banks["072"] == {"name": "Banorte", "codi": True}
    assert is_codi_participant("170") is False and is_codi_participant("999") is None
