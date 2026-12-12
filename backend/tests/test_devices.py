"""Devices: one Caja link per worker's phone (SPEC 06 sections 2 and 3)."""

import asyncio
import json
import logging

import httpx
import pytest
import respx
from sqlalchemy import text

from app import security, stalls
from app.broadcaster import broadcaster
from app.db import get_engine
from app.main import MaskPrivateTokens
from tests.helpers import make_stall, qr_payment_body, signed
from tests.test_caja import SSEReader, payments_only
from tests.test_migration import migrate

TOKEN = "caja-token-test-0001"
OWNER = "owner-token-test-0001"
OTHER_OWNER = "owner-token-test-0002"
ADMIN = {"X-Admin-Token": "test-admin-token"}


@pytest.fixture(autouse=True)
def fresh_limiter():
    security.admin_limiter.reset()
    yield
    security.admin_limiter.reset()


@pytest.fixture
async def stall_id():
    return await make_stall(owner_token=OWNER)


async def add(client, owner: str = OWNER) -> httpx.Response:
    return await client.post(f"/api/owner/{owner}/devices")


async def device_row(number: int, stall_id: int) -> dict:
    async with get_engine().connect() as conn:
        row = (
            await conn.execute(
                text("SELECT * FROM devices WHERE stall_id = :s AND number = :n"), {"s": stall_id, "n": number}
            )
        ).one()
    return dict(row._mapping)


def token_of(device: dict) -> str:
    return device["caja_path"].removeprefix("/caja/")


async def wait_until(condition, timeout: float = 3.0) -> None:
    for _ in range(int(timeout / 0.02)):
        if condition():
            return
        await asyncio.sleep(0.02)
    raise AssertionError("condition never became true")


# --- Migration ------------------------------------------------------------------


async def test_0004_makes_each_existing_caja_link_device_1(client):
    try:
        await migrate("downgrade", "0003")
        async with get_engine().begin() as conn:
            await conn.execute(
                text(
                    "INSERT INTO stalls (id, public_id, caja_token, owner_token, name, pey_qr_id, qr_string) "
                    "VALUES (1, 'p1', 'old-caja-link', 'o1', 'Puesto viejo', 'QR1', 's'), "
                    "(2, 'p2', 'other-caja-link', 'o2', 'Otro', 'QR2', 's')"
                )
            )
        await migrate("upgrade", "head")

        async with get_engine().connect() as conn:
            query = "SELECT stall_id, number, token, active, deleted_at FROM devices ORDER BY stall_id"
            rows = (await conn.execute(text(query))).all()
        assert [tuple(r) for r in rows] == [
            (1, 1, "old-caja-link", True, None),
            (2, 1, "other-caja-link", True, None),
        ]
        # The link handed out before the migration still opens its Caja, as "Caja 1".
        response = await client.get("/api/caja/old-caja-link")
        assert response.status_code == 200
        assert response.json() == {"name": "Puesto viejo", "device_number": 1}

        # The downgrade drops only the new table; the stalls keep their link.
        await migrate("downgrade", "0003")
        async with get_engine().connect() as conn:
            assert (await conn.execute(text("SELECT to_regclass('devices')"))).scalar_one() is None
            assert (await conn.execute(text("SELECT count(*) FROM stalls"))).scalar_one() == 2
    finally:
        await migrate("upgrade", "head")


@respx.mock
async def test_a_new_stall_gets_its_device_1(client):
    respx.post("https://pey.test/codi/qr").mock(
        return_value=httpx.Response(201, json={"id": "QRNEW", "qrString": "s"})
    )
    created = (await client.post("/api/admin/stalls", json={"name": "Nuevo"}, headers=ADMIN)).json()
    token = created["caja_path"].removeprefix("/caja/")
    async with get_engine().connect() as conn:
        rows = (
            await conn.execute(
                text(
                    "SELECT d.number, d.active, d.token = s.caja_token FROM devices d "
                    "JOIN stalls s ON s.id = d.stall_id"
                )
            )
        ).all()
    assert [tuple(r) for r in rows] == [(1, True, True)]
    assert (await client.get(f"/api/caja/{token}")).json() == {"name": "Nuevo", "device_number": 1}


# --- Access ---------------------------------------------------------------------


async def test_switched_off_and_deleted_tokens_are_refused_everywhere(client, live_server, stall_id):
    second = (await add(client)).json()
    third = (await add(client)).json()
    off, deleted = token_of(second), token_of(third)
    assert (await client.patch(f"/api/owner/{OWNER}/devices/2", json={"active": False})).status_code == 200
    assert (await client.delete(f"/api/owner/{OWNER}/devices/3")).status_code == 200

    for token in (off, deleted):
        for path in (f"/api/caja/{token}", f"/api/caja/{token}/payments"):
            response = await client.get(path)
            assert response.status_code == 403, path
            # Distinct from "unknown", and nothing about the stall.
            assert response.json() == {"detail": "Este celular ya no tiene acceso."}
        assert (await client.get(f"/api/caja/{token}/manifest.webmanifest")).status_code == 404
        async with httpx.AsyncClient(base_url=live_server, timeout=5) as http:
            assert (await http.get(f"/api/caja/{token}/events")).status_code == 403

    # The active one works on all of them.
    assert (await client.get(f"/api/caja/{TOKEN}")).status_code == 200
    assert (await client.get(f"/api/caja/{TOKEN}/payments")).status_code == 200
    assert (await client.get(f"/api/caja/{TOKEN}/manifest.webmanifest")).status_code == 200
    # Unknown tokens: exactly as before.
    unknown = await client.get("/api/caja/nope")
    assert (unknown.status_code, unknown.json()) == (404, {"detail": "Puesto no encontrado"})
    assert (await client.get("/api/caja/nope/manifest.webmanifest")).status_code == 404

    # Switched back on, it works again. A deleted one cannot be switched on.
    assert (await client.patch(f"/api/owner/{OWNER}/devices/2", json={"active": True})).status_code == 200
    assert (await client.get(f"/api/caja/{off}")).json() == {"name": "Pollería Doña Mari", "device_number": 2}
    assert (await client.patch(f"/api/owner/{OWNER}/devices/3", json={"active": True})).status_code == 404
    assert (await client.get(f"/api/caja/{deleted}")).status_code == 403


@pytest.mark.parametrize("cut", ["switch_off", "delete"])
async def test_cutting_a_device_closes_its_stream_and_no_other(client, live_server, stall_id, cut):
    other = token_of((await add(client)).json())
    async with httpx.AsyncClient(base_url=live_server, timeout=5) as http:
        async with http.stream("GET", f"/api/caja/{TOKEN}/events") as first, http.stream(
            "GET", f"/api/caja/{other}/events"
        ) as second:
            first_reader, second_reader = SSEReader(first), SSEReader(second)
            await first_reader.read(1)
            await second_reader.read(1)
            await wait_until(lambda: broadcaster.subscriber_count(stall_id) == 2)

            if cut == "switch_off":
                response = await client.patch(f"/api/owner/{OWNER}/devices/2", json={"active": False})
            else:
                response = await client.delete(f"/api/owner/{OWNER}/devices/2")
            assert response.status_code == 200

            # Device 2's stream says "revoked" and ends at once.
            events = []
            while not any(e.get("event") == "revoked" for e in events):
                events += await second_reader.read(1, timeout=2)
            with pytest.raises(StopAsyncIteration):  # the server ended the response
                while True:
                    await asyncio.wait_for(anext(second_reader._lines), 2)
            await wait_until(lambda: broadcaster.subscriber_count(stall_id) == 1)

            # Device 1 keeps receiving payments.
            raw, headers = signed(qr_payment_body(amount=12))
            assert (await http.post("/webhooks/pey", content=raw, headers=headers)).status_code == 200
            got = []
            while not payments_only(got):
                got += await first_reader.read(1)
            assert payments_only(got)[0]["amount_centavos"] == 1200


async def test_every_active_device_receives_every_payment(client, live_server, stall_id):
    other = token_of((await add(client)).json())
    async with httpx.AsyncClient(base_url=live_server, timeout=5) as http:
        async with http.stream("GET", f"/api/caja/{TOKEN}/events") as first, http.stream(
            "GET", f"/api/caja/{other}/events"
        ) as second:
            readers = [SSEReader(first), SSEReader(second)]
            await wait_until(lambda: broadcaster.subscriber_count(stall_id) == 2)
            raw, headers = signed(qr_payment_body(amount=187.5))
            assert (await http.post("/webhooks/pey", content=raw, headers=headers)).json() == {"status": "processed"}
            received = []
            for reader in readers:
                events = []
                while not payments_only(events):
                    events += await reader.read(1)
                received.append(payments_only(events)[0])
    assert received[0]["id"] == received[1]["id"]
    assert received[0]["amount_centavos"] == received[1]["amount_centavos"] == 18750


async def test_a_device_switched_off_while_connecting_gets_revoked(live_server, stall_id):
    """The access check passed, then the device was switched off before the stream
    subscribed: the re-check right after subscribing ends it."""
    response = await stalls.caja_events(TOKEN, after=None, last_event_id=None)
    async with get_engine().begin() as conn:
        await conn.execute(text("UPDATE devices SET active = false"))
    chunks = [chunk async for chunk in response.body_iterator]
    assert "event: revoked" in "".join(str(c) for c in chunks)
    assert broadcaster.subscriber_count(stall_id) == 0


@pytest.mark.parametrize("sent_before_cut", [1, 3])  # inside the first page; exactly at its end
async def test_cutting_a_device_interrupts_its_replay(client, live_server, stall_id, monkeypatch, sent_before_cut):
    """A device switched off while replaying more than one page of missed payments
    gets no further payment, then "revoked" (review finding M1)."""
    monkeypatch.setattr(stalls, "REPLAY_PAGE", 3)
    async with get_engine().begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO payments (stall_id, amount_centavos, payer_fingerprint, received_at) "
                "SELECT :s, 100, 'fp', now() FROM generate_series(1, 10)"
            ),
            {"s": stall_id},
        )
    response = await stalls.caja_events(TOKEN, after=0, last_event_id=None)
    body = response.body_iterator
    assert await anext(body) == "retry: 3000\n\n"
    before = [await anext(body) for _ in range(sent_before_cut)]
    assert all("event: payment" in chunk for chunk in before)

    assert (await client.patch(f"/api/owner/{OWNER}/devices/1", json={"active": False})).status_code == 200
    after = [chunk async for chunk in body]
    assert not any("event: payment" in chunk for chunk in after)
    assert after == ["event: revoked\ndata: {}\n\n"]
    assert broadcaster.subscriber_count(stall_id) == 0


# --- last_seen_at ---------------------------------------------------------------


async def last_seen(stall_id: int):
    return (await device_row(1, stall_id))["last_seen_at"]


async def test_last_seen_is_written_on_connect_not_on_every_request(client, live_server, stall_id, monkeypatch):
    assert await last_seen(stall_id) is None
    # Page data and the payments list never write it.
    await client.get(f"/api/caja/{TOKEN}")
    await client.get(f"/api/caja/{TOKEN}/payments")
    assert await last_seen(stall_id) is None

    async with httpx.AsyncClient(base_url=live_server, timeout=5) as http:
        async with http.stream("GET", f"/api/caja/{TOKEN}/events") as resp:
            reader = SSEReader(resp)
            await reader.read(1)
            connected_at = await last_seen(stall_id)
            assert connected_at is not None
            # Heartbeats every 0.3 s: still the connect time, not refreshed per message.
            await reader.read(3)
            assert await last_seen(stall_id) == connected_at
            listed = (await client.get(f"/api/owner/{OWNER}/devices")).json()["devices"]
            assert listed[0]["connected"] is True

    await wait_until(lambda: broadcaster.subscriber_count(stall_id) == 0)
    listed = (await client.get(f"/api/owner/{OWNER}/devices")).json()["devices"]
    assert listed[0]["connected"] is False
    assert listed[0]["last_seen_at"] is not None

    # While it stays connected, it is written again once the interval has passed.
    monkeypatch.setattr(stalls, "LAST_SEEN_EVERY_SECONDS", 0.5)
    async with httpx.AsyncClient(base_url=live_server, timeout=5) as http:
        async with http.stream("GET", f"/api/caja/{TOKEN}/events") as resp:
            reader = SSEReader(resp)
            await reader.read(1)
            first = await last_seen(stall_id)
            await reader.read(4)  # > 0.5 s of heartbeats
            assert await last_seen(stall_id) > first


# --- Owner API --------------------------------------------------------------------


async def test_list_add_and_numbers_never_reused(client, stall_id):
    listed = (await client.get(f"/api/owner/{OWNER}/devices")).json()
    assert listed["max"] == 5
    assert [(d["number"], d["active"], d["connected"], d["last_seen_at"]) for d in listed["devices"]] == [
        (1, True, False, None)
    ]
    assert listed["devices"][0]["caja_path"] == f"/caja/{TOKEN}"

    created = await add(client)
    assert created.status_code == 201
    assert created.json()["number"] == 2
    assert len(token_of(created.json())) >= 22  # 128 random bits, like caja_token

    # Delete the highest and the first: numbers keep going up.
    await client.delete(f"/api/owner/{OWNER}/devices/2")
    await client.delete(f"/api/owner/{OWNER}/devices/1")
    assert (await client.get(f"/api/owner/{OWNER}/devices")).json()["devices"] == []
    assert (await add(client)).json()["number"] == 3
    assert [d["number"] for d in (await client.get(f"/api/owner/{OWNER}/devices")).json()["devices"]] == [3]
    # The deleted rows stay, with their tokens, so neither number nor token comes back.
    assert (await device_row(1, stall_id))["deleted_at"] is not None
    assert (await client.get(f"/api/caja/{TOKEN}")).status_code == 403


async def test_limit_of_5_holds_under_concurrent_adds(client, stall_id):
    responses = await asyncio.gather(*(add(client) for _ in range(10)))
    statuses = sorted(r.status_code for r in responses)
    assert statuses == [201] * 4 + [409] * 6  # device 1 already exists
    assert {r.json()["detail"] for r in responses if r.status_code == 409} == {
        "Máximo 5 celulares. Borra uno para agregar otro."
    }
    numbers = [d["number"] for d in (await client.get(f"/api/owner/{OWNER}/devices")).json()["devices"]]
    assert numbers == [1, 2, 3, 4, 5]

    # Deleting one makes room; the new one is number 6.
    await client.delete(f"/api/owner/{OWNER}/devices/3")
    assert (await add(client)).json()["number"] == 6
    assert (await add(client)).status_code == 409


async def test_an_owner_token_only_reaches_its_own_stall(client, stall_id):
    await make_stall(public_id="pubTEST2", qr_id="QRTEST0002", token="caja-token-test-0002", owner_token=OTHER_OWNER)
    await add(client, OTHER_OWNER)  # the other stall's device 2

    mine = (await client.get(f"/api/owner/{OWNER}/devices")).json()["devices"]
    assert [d["caja_path"] for d in mine] == [f"/caja/{TOKEN}"]
    # Device 2 exists only in the other stall: not found from here.
    assert (await client.patch(f"/api/owner/{OWNER}/devices/2", json={"active": False})).status_code == 404
    assert (await client.delete(f"/api/owner/{OWNER}/devices/2")).status_code == 404
    # Device 1 of this stall is mine; switching it off leaves the other stall's device 1 alone.
    assert (await client.patch(f"/api/owner/{OWNER}/devices/1", json={"active": False})).status_code == 200
    assert (await client.get("/api/caja/caja-token-test-0002")).status_code == 200
    # Unknown owner tokens.
    assert (await client.get("/api/owner/nope/devices")).status_code == 404
    assert (await client.post("/api/owner/nope/devices")).status_code == 404
    assert (await client.patch("/api/owner/nope/devices/1", json={"active": False})).status_code == 404


@pytest.mark.parametrize("number", ["0", "-1", "2147483648", "99999999999999999999"])
async def test_device_number_out_of_range_is_422(client, stall_id, number):
    path = f"/api/owner/{OWNER}/devices/{number}"
    assert (await client.patch(path, json={"active": False})).status_code == 422
    assert (await client.delete(path)).status_code == 422
    # The edge of the range is accepted (and simply not found).
    assert (await client.delete(f"/api/owner/{OWNER}/devices/2147483647")).status_code == 404


@pytest.mark.parametrize("body", [{"active": "false"}, {"active": 0}, {}, {"active": True, "number": 9}])
async def test_switch_body_is_strict(client, stall_id, body):
    assert (await client.patch(f"/api/owner/{OWNER}/devices/1", json=body)).status_code == 422


async def test_device_tokens_are_masked_in_access_logs():
    record = logging.LogRecord("uvicorn.access", logging.INFO, "", 0, "%s", ("GET /api/caja/secret-token/events",), None)
    MaskPrivateTokens().filter(record)
    assert record.args == ("GET /api/caja/***/events",)


# --- Owner link renewal (SPEC 06 section 3) -----------------------------------


async def test_renewing_the_owner_link(client, stall_id):
    response = await client.post("/api/admin/stalls/pubTEST1/owner-link", headers=ADMIN)
    assert response.status_code == 200
    new_path = response.json()["owner_path"]
    new_token = new_path.removeprefix("/dueno/")
    assert new_token != OWNER and len(new_token) >= 22
    assert response.json()["owner_url"] == "https://marchante.test" + new_path

    assert (await client.get(f"/api/owner/{OWNER}")).status_code == 404
    assert (await client.get(f"/api/owner/{OWNER}/devices")).status_code == 404
    assert (await client.get(f"/api/owner/{new_token}")).status_code == 200
    # Devices are not affected.
    assert (await client.get(f"/api/caja/{TOKEN}")).status_code == 200
    assert [d["number"] for d in (await client.get(f"/api/owner/{new_token}/devices")).json()["devices"]] == [1]

    assert (await client.post("/api/admin/stalls/nope/owner-link", headers=ADMIN)).status_code == 404


async def test_renewing_needs_the_admin_token_and_is_rate_limited(client, stall_id):
    bad = {"X-Admin-Token": "wrong", "Fly-Client-IP": "203.0.113.20"}
    good = {"X-Admin-Token": "test-admin-token", "Fly-Client-IP": "203.0.113.20"}
    for _ in range(security.ADMIN_MAX_FAILURES):
        assert (await client.post("/api/admin/stalls/pubTEST1/owner-link", headers=bad)).status_code == 401
    assert (await client.post("/api/admin/stalls/pubTEST1/owner-link", headers=good)).status_code == 429
    assert (await client.post("/api/admin/stalls/pubTEST1/owner-link")).status_code == 401
    # Nothing changed.
    assert (await client.get(f"/api/owner/{OWNER}")).status_code == 200


# --- Web manifests (SPEC 06 section 4.1) ------------------------------------------


async def test_caja_and_owner_manifests(client, stall_id):
    caja = await client.get(f"/api/caja/{TOKEN}/manifest.webmanifest")
    assert caja.status_code == 200
    assert caja.headers["content-type"].startswith("application/manifest+json")
    assert caja.headers["cache-control"] == "no-store"
    assert caja.headers["x-robots-tag"] == "noindex, nofollow"
    body = caja.json()
    assert body["name"] == "Marchante — Caja" and body["short_name"] == "Caja"
    assert body["start_url"] == body["scope"] == f"/caja/{TOKEN}"
    assert body["display"] == "standalone" and body["lang"] == "es-MX"
    assert [i["src"] for i in body["icons"]][0] == "/icons/icon-192.png"

    owner = (await client.get(f"/api/owner/{OWNER}/manifest.webmanifest")).json()
    assert owner["name"] == "Marchante — Mi puesto" and owner["short_name"] == "Mi puesto"
    assert owner["start_url"] == owner["scope"] == f"/dueno/{OWNER}"
    assert (await client.get("/api/owner/nope/manifest.webmanifest")).status_code == 404

    # A switched-off device has no manifest.
    await client.patch(f"/api/owner/{OWNER}/devices/1", json={"active": False})
    assert (await client.get(f"/api/caja/{TOKEN}/manifest.webmanifest")).status_code == 404


async def test_demo_needs_an_active_device(client, stall_id, monkeypatch):
    from app.config import get_settings

    settings = get_settings()
    monkeypatch.setattr(settings, "demo_stall_public_id", "pubTEST1")
    monkeypatch.setattr(settings, "demo_caja_token", TOKEN)
    assert (await client.get("/api/public/demo")).json()["enabled"] is True
    await client.patch(f"/api/owner/{OWNER}/devices/1", json={"active": False})
    assert (await client.get("/api/public/demo")).json() == {"enabled": False}


def test_sse_events_are_json():
    assert stalls._sse_revoked() == "event: revoked\ndata: {}\n\n"
    json.loads(stalls._sse_revoked().split("data: ")[1])
