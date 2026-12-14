"""Owner API (SPEC 02 section 5.6)."""

import logging

import httpx
import pytest
import respx
from sqlalchemy import text

from app.db import get_engine
from app.main import MaskPrivateTokens
from tests.helpers import make_stall

OWNER = "owner-token-test-0001"
DEFAULTS = {"enabled": True, "every": 5, "say_progress": True, "min_centavos": None}


@pytest.fixture
async def stall_id():
    return await make_stall(owner_token=OWNER)


async def stored_rule(stall_id: int) -> dict:
    async with get_engine().connect() as conn:
        row = (
            await conn.execute(
                text(
                    "SELECT pilon_enabled AS enabled, pilon_every AS every, pilon_say_progress AS say_progress, "
                    "pilon_min_centavos AS min_centavos FROM stalls WHERE id = :i"
                ),
                {"i": stall_id},
            )
        ).one()
    return dict(row._mapping)


async def test_read(client, stall_id):
    resp = await client.get(f"/api/owner/{OWNER}")
    assert resp.status_code == 200
    # SPEC 10 adds the bank account; a legacy stall has no checklist.
    assert resp.json() == {
        "name": "Pollería Doña Mari",
        "pilon": DEFAULTS,
        "public_id": "pubTEST1",
        "can_charge": True,
        "bank": {"status": "legacy"},
        "checklist": None,
    }


async def test_valid_update_is_saved_and_returned(client, stall_id):
    new = {"enabled": True, "every": 2, "say_progress": False, "min_centavos": 5000}
    resp = await client.put(f"/api/owner/{OWNER}/pilon", json=new)
    assert resp.status_code == 200
    assert resp.json() == new
    assert await stored_rule(stall_id) == new
    assert (await client.get(f"/api/owner/{OWNER}")).json()["pilon"] == new


@pytest.mark.parametrize(
    "rule",
    [
        {"enabled": False, "every": 20, "say_progress": True, "min_centavos": None},
        {"enabled": True, "every": 2, "say_progress": True, "min_centavos": 1000},
        {"enabled": True, "every": 5, "say_progress": True, "min_centavos": 100000},
    ],
)
async def test_boundaries_are_accepted(client, stall_id, rule):
    assert (await client.put(f"/api/owner/{OWNER}/pilon", json=rule)).json() == rule


@pytest.mark.parametrize(
    "change",
    [
        {"every": 1},
        {"every": 21},
        {"every": 0},
        {"every": "5"},
        {"every": 5.5},
        {"every": None},
        {"enabled": "yes"},
        {"enabled": 1},
        {"enabled": None},
        {"say_progress": "true"},
        {"min_centavos": 0},
        {"min_centavos": -1000},
        {"min_centavos": 900},  # 9 pesos: below 10
        {"min_centavos": 100100},  # 1,001 pesos: above 1,000
        {"min_centavos": 5050},  # not a step of 10 pesos
        {"min_centavos": "5000"},
        {"extra": 1},
    ],
)
async def test_each_invalid_value_is_rejected_and_changes_nothing(client, stall_id, change):
    resp = await client.put(f"/api/owner/{OWNER}/pilon", json={**DEFAULTS, **change})
    assert resp.status_code == 422
    assert await stored_rule(stall_id) == DEFAULTS


@pytest.mark.parametrize("missing", ["enabled", "every", "say_progress", "min_centavos"])
async def test_missing_field_is_rejected(client, stall_id, missing):
    body = {k: v for k, v in DEFAULTS.items() if k != missing}
    assert (await client.put(f"/api/owner/{OWNER}/pilon", json=body)).status_code == 422


async def test_unknown_token(client, stall_id):
    resp = await client.get("/api/owner/no-existe")
    assert resp.status_code == 404
    assert resp.json()["detail"] == "Puesto no encontrado"
    assert (await client.put("/api/owner/no-existe/pilon", json=DEFAULTS)).status_code == 404
    # The Caja token is not an owner token.
    assert (await client.get("/api/owner/caja-token-test-0001")).status_code == 404


async def test_rule_change_keeps_existing_counts(client, stall_id):
    async with get_engine().begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO payer_stall_stats (stall_id, payer_fingerprint, payments_total, count_since_reward, "
                "rewards_total, first_paid_at, last_paid_at) VALUES (:s, 'fp', 4, 4, 0, now(), now())"
            ),
            {"s": stall_id},
        )
    await client.put(f"/api/owner/{OWNER}/pilon", json={**DEFAULTS, "every": 2})
    async with get_engine().connect() as conn:
        assert (await conn.execute(text("SELECT count_since_reward FROM payer_stall_stats"))).scalar_one() == 4


def access_record(path: str) -> logging.LogRecord:
    return logging.LogRecord(
        "uvicorn.access", logging.INFO, __file__, 1, '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1:5000", "PUT", path, "1.1", 200), None,
    )


@pytest.mark.parametrize("path", [f"/dueno/{OWNER}", f"/api/owner/{OWNER}", f"/api/owner/{OWNER}/pilon"])
def test_owner_token_masked_in_access_logs(path):
    record = access_record(path)
    MaskPrivateTokens().filter(record)
    assert OWNER not in record.getMessage()
    assert "/***" in record.getMessage()


@respx.mock
async def test_admin_returns_the_owner_link(client):
    respx.post("https://pey.test/codi/qr").mock(return_value=httpx.Response(201, json={"id": "QRO", "qrString": "s"}))
    headers = {"X-Admin-Token": "test-admin-token"}
    created = (await client.post("/api/admin/stalls", json={"name": "Puesto"}, headers=headers)).json()
    assert created["owner_path"].startswith("/dueno/")
    token = created["owner_path"].rsplit("/", 1)[1]
    assert len(token) >= 22 and token not in created["caja_path"]
    assert created["owner_url"] == "https://marchante.test" + created["owner_path"]
    listed = (await client.get("/api/admin/stalls", headers=headers)).json()
    assert listed[0]["owner_path"] == created["owner_path"]
    assert (await client.get(f"/api/owner/{token}")).json()["pilon"] == DEFAULTS
