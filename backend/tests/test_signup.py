"""Self-service signup and the merchant's bank account (SPEC 10), with a fake pey
(respx) and the fake verifier."""

import asyncio
import json

import httpx
import pytest
import respx
from sqlalchemy import text

from app import reconcile, signup
from app.clabe import ERR_CLABE_INVALID, ERR_CLABE_LENGTH, clabe_error
from app.config import get_settings
from app.db import get_engine
from app.main import app
from app.owner_auth import check_limiter
from app.signup import ERR_STALL_LIMIT, NOT_READY, submission_limiter
from tests.helpers import count, make_stall, qr_payment_body, signed

BASE_URL = "http://marchante.test"
ORIGIN = {"Origin": BASE_URL}
ADMIN = {"X-Admin-Token": "test-admin-token"}
CODE = "123456"
PHONE_A = "5512345678"
PHONE_B = "3398765432"
# Synthetic, valid check digits (Banorte and BBVA prefixes). Not real accounts.
CLABE = "072180012345678907"
CLABE_2 = "012180098765432105"
PEY = "https://pey.test"
ACCOUNT_ID = "01JBAVWE4NS5TGXHWGMX3KH23Q"


@pytest.fixture(autouse=True)
def fake_verifier(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "login_fake_code", CODE)
    monkeypatch.setattr(settings, "app_base_url", BASE_URL)
    monkeypatch.delenv("FLY_APP_NAME", raising=False)
    for name in ("twilio_account_sid", "twilio_auth_token", "twilio_verify_service_sid"):
        monkeypatch.setattr(settings, name, "")
    check_limiter.reset()
    submission_limiter.reset()
    yield
    check_limiter.reset()
    submission_limiter.reset()


async def _client():
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://marchante.test")


@pytest.fixture
async def owner_a():
    async with await _client() as c:
        await log_in(c, PHONE_A)
        yield c


async def log_in(client, phone: str) -> None:
    assert (await client.post("/api/entrar/codigo", json={"phone": phone}, headers=ORIGIN)).status_code == 200
    resp = await client.post("/api/entrar/verificar", json={"phone": phone, "code": CODE}, headers=ORIGIN)
    assert resp.status_code == 200, resp.text


async def create(client, name: str = "Frutas Lupita") -> httpx.Response:
    return await client.post("/api/mi-puesto", json={"name": name}, headers=ORIGIN)


async def submit(client, public_id: str, clabe: str = CLABE, **extra) -> httpx.Response:
    body = {"holder_name": "Guadalupe Pérez Ruiz", "clabe": clabe, "consent": True, **extra}
    return await client.post(f"/api/mi-puesto/{public_id}/cuenta", json=body, headers=ORIGIN)


def mock_register(status: str = "PENDING", account_id: str = ACCOUNT_ID):
    return respx.post(f"{PEY}/bank-account").mock(
        return_value=httpx.Response(200, json={"id": account_id, "codiStatus": status})
    )


def mock_status(status: str, account_id: str = ACCOUNT_ID, error: str | None = None):
    body = {"id": account_id, "codiStatus": status, "clabe": CLABE, "name": "Guadalupe"}
    if error:
        body["errorMessage"] = error
    return respx.get(f"{PEY}/bank-account/{account_id}").mock(return_value=httpx.Response(200, json=body))


def mock_qr():
    return respx.post(f"{PEY}/codi/qr").mock(
        return_value=httpx.Response(201, json={"id": "QRSELF0001", "qrString": '{"TYP":20}'})
    )


async def stall_row(public_id: str):
    async with get_engine().connect() as conn:
        return (await conn.execute(text("SELECT * FROM stalls WHERE public_id = :p"), {"p": public_id})).mappings().one()


async def pending_stall(client) -> str:
    public_id = (await create(client)).json()["public_id"]
    with respx.mock:
        mock_register("PENDING")
        assert (await submit(client, public_id)).status_code == 200
    return public_id


async def stale_check(public_id: str, minutes: int = 2) -> None:
    async with get_engine().begin() as conn:
        await conn.execute(
            text("UPDATE stalls SET bank_checked_at = now() - make_interval(mins => :m) WHERE public_id = :p"),
            {"p": public_id, "m": minutes},
        )


# --- CLABE --------------------------------------------------------------------------


def test_clabe_validation():
    assert clabe_error(CLABE) is None
    assert clabe_error("0721 8001 2345 6789 07") is None  # spaces are ignored
    assert clabe_error("002010077777777771") is None  # the classic published example
    assert clabe_error("072180012345678900") == ERR_CLABE_INVALID  # wrong check digit
    assert clabe_error("07218001234567890") == ERR_CLABE_LENGTH  # 17 digits
    assert clabe_error("0721800123456789071") == ERR_CLABE_LENGTH  # 19 digits
    assert clabe_error("07218001234567890a") == ERR_CLABE_LENGTH


# --- Open signup and stalls ---------------------------------------------------------


async def test_new_owner_creates_a_stall_without_qr(owner_a):
    resp = await create(owner_a, "  Frutas Lupita  ")
    assert resp.status_code == 201, resp.text
    public_id = resp.json()["public_id"]
    assert resp.json()["name"] == "Frutas Lupita"
    row = await stall_row(public_id)
    assert row["bank_status"] == "none" and row["pey_qr_id"] is None and row["qr_string"] is None
    assert await count("devices") == 0
    page = (await owner_a.get(f"/api/mi-puesto/{public_id}")).json()
    assert page["bank"] == {"status": "none", "holder_name": None, "clabe_last4": None, "bank_name": None}
    assert page["can_charge"] is False
    assert page["checklist"]["account"] is False
    assert (await owner_a.get("/api/entrar/sesion")).json()["stalls"] == [{"public_id": public_id, "name": "Frutas Lupita"}]


async def test_stall_needs_session_name_and_origin(owner_a):
    async with await _client() as anonymous:
        assert (await create(anonymous)).status_code == 401
    assert (await owner_a.post("/api/mi-puesto", json={"name": "X"}, headers={"Origin": "https://evil.example"})).status_code == 403
    assert (await create(owner_a, "   ")).status_code == 422
    assert (await create(owner_a, "x" * 81)).status_code == 422


async def test_stall_limits(owner_a):
    assert (await create(owner_a, "Uno")).status_code == 201
    second = await create(owner_a, "Dos")
    assert second.status_code == 409
    assert second.json()["detail"] == ERR_STALL_LIMIT
    # A day later: one more; and never more than three in all.
    for name in ("Dos", "Tres", "Cuatro"):
        async with get_engine().begin() as conn:
            await conn.execute(text("UPDATE stalls SET created_at = created_at - interval '25 hours'"))
        resp = await create(owner_a, name)
        assert resp.status_code == (201 if name != "Cuatro" else 409), name
    assert await count("stalls") == 3


# --- Bank account -------------------------------------------------------------------------


@respx.mock
async def test_submit_bank_account_stores_last4_only(owner_a):
    public_id = (await create(owner_a)).json()["public_id"]
    route = mock_register("PENDING")
    resp = await submit(owner_a, public_id, clabe="0721 8001 2345 6789 07")
    assert resp.status_code == 200, resp.text
    assert route.call_count == 1
    sent = json.loads(route.calls[0].request.content)
    assert sent == {"alias": "Frutas Lupita", "name": "Guadalupe Pérez Ruiz", "clabe": CLABE, "entity": "PERSON"}
    assert resp.json()["bank"] == {
        "status": "pending",
        "holder_name": "Guadalupe Pérez Ruiz",
        "clabe_last4": "8907",
        "bank_name": "Banorte",
    }
    row = await stall_row(public_id)
    assert row["pey_bank_account_id"] == ACCOUNT_ID
    assert row["clabe_last4"] == "8907" and row["bank_name"] == "Banorte"
    assert row["bank_consent_at"] is not None and row["bank_consent_version"] == signup.CONSENT_VERSION
    # The full CLABE is nowhere: not in the row, not in any answer.
    async with get_engine().connect() as conn:
        dump = "\n".join((await conn.execute(text("SELECT row_to_json(s)::text FROM stalls s"))).scalars())
    assert CLABE not in dump
    answers = [resp.text]
    answers.append((await owner_a.get(f"/api/mi-puesto/{public_id}")).text)
    answers.append((await owner_a.get("/api/admin/stalls", headers=ADMIN)).text)
    assert all(CLABE not in a for a in answers)


@respx.mock
async def test_submit_validates_on_the_server(owner_a):
    public_id = (await create(owner_a)).json()["public_id"]
    route = mock_register()
    assert (await submit(owner_a, public_id, clabe="123")).json()["detail"] == ERR_CLABE_LENGTH
    assert (await submit(owner_a, public_id, clabe="072180012345678900")).json()["detail"] == ERR_CLABE_INVALID
    assert (await submit(owner_a, public_id, consent=False)).status_code == 422
    assert (await submit(owner_a, public_id, holder_name="  ")).status_code == 422
    assert route.call_count == 0


@respx.mock
async def test_pending_to_active_creates_one_qr_even_when_triggered_twice(owner_a):
    public_id = await pending_stall(owner_a)
    mock_status("ACTIVE")
    qr = mock_qr()
    stall_id = (await stall_row(public_id))["id"]
    # Two triggers at once (say, the webhook and the recovery loop).
    await asyncio.gather(signup.refresh_bank_status(stall_id), signup.refresh_bank_status(stall_id))
    await signup.refresh_bank_status(stall_id)
    assert qr.call_count == 1
    assert json.loads(qr.calls[0].request.content)["bankAccountId"] == ACCOUNT_ID
    row = await stall_row(public_id)
    assert row["bank_status"] == "active" and row["pey_qr_id"] == "QRSELF0001"
    assert await count("devices", f"stall_id = {stall_id} AND number = 1") == 1
    page = (await owner_a.get(f"/api/mi-puesto/{public_id}")).json()
    assert page["can_charge"] is True and page["checklist"]["account"] is True
    assert (await owner_a.get(f"/api/stalls/{public_id}")).status_code == 200


@respx.mock
async def test_webhook_triggers_a_status_check_and_ignores_its_payload(owner_a):
    public_id = await pending_stall(owner_a)
    get = mock_status("PROCESSING")
    qr = mock_qr()
    # The payload says ACTIVE; pey's own answer (PROCESSING) is what counts.
    body = {"type": "bank.account.updated", "bankAccountId": ACCOUNT_ID, "codiStatus": "ACTIVE", "clabe": CLABE}
    raw, headers = signed(body)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as c:
        resp = await c.post("/webhooks/pey", content=raw, headers=headers)
        assert resp.json() == {"status": "processed"}
        assert (await c.post("/webhooks/pey", content=raw, headers=headers)).json() == {"status": "already_received"}
        bad = dict(headers, **{"webhook-signature": "v1,AAAA"})
        assert (await c.post("/webhooks/pey", content=raw, headers=bad)).status_code == 401
    assert get.call_count == 1 and qr.call_count == 0
    assert (await stall_row(public_id))["bank_status"] == "processing"
    async with get_engine().connect() as conn:
        stored = (await conn.execute(text("SELECT payload_redacted::text FROM webhook_events"))).scalar_one()
    assert CLABE not in stored


@respx.mock
async def test_owner_page_and_recovery_loop_check_the_status(owner_a):
    public_id = await pending_stall(owner_a)
    get = mock_status("PROCESSING")
    # Checked less than a minute ago: the page does not ask pey.
    await owner_a.get(f"/api/mi-puesto/{public_id}")
    assert get.call_count == 0
    await stale_check(public_id)
    assert (await owner_a.get(f"/api/mi-puesto/{public_id}")).json()["bank"]["status"] == "processing"
    assert get.call_count == 1
    # The recovery loop checks stalls in review not checked for 10 minutes (ADR-43).
    await stale_check(public_id, minutes=11)
    mock_status("ACTIVE")
    mock_qr()
    await reconcile.Reconciler(300).run_pass()
    assert (await stall_row(public_id))["bank_status"] == "active"


@respx.mock
async def test_error_allows_a_new_submission_and_the_limit_holds(owner_a):
    public_id = await pending_stall(owner_a)
    mock_status("ERROR", error="La CLABE no tiene CoDi")
    await stale_check(public_id)
    page = (await owner_a.get(f"/api/mi-puesto/{public_id}")).json()
    assert page["bank"]["status"] == "error"
    assert "CoDi" not in json.dumps(page)  # pey's message is for the admin only
    admin = (await owner_a.get("/api/admin/stalls", headers=ADMIN)).json()[0]
    assert admin["bank_status"] == "error" and admin["bank_error_message"] == "La CLABE no tiene CoDi"

    register = mock_register("PENDING", "01OTHERACCOUNT")
    second = await submit(owner_a, public_id, clabe=CLABE_2)
    assert second.status_code == 200, second.text
    assert second.json()["bank"]["clabe_last4"] == "2105" and second.json()["bank"]["bank_name"] == "BBVA"
    # In review again: no third submission now.
    assert (await submit(owner_a, public_id)).status_code == 409
    # Three per stall per day (the first one counted too).
    async with get_engine().begin() as conn:
        await conn.execute(text("UPDATE stalls SET bank_status = 'error' WHERE public_id = :p"), {"p": public_id})
    assert (await submit(owner_a, public_id)).status_code == 200
    async with get_engine().begin() as conn:
        await conn.execute(text("UPDATE stalls SET bank_status = 'error' WHERE public_id = :p"), {"p": public_id})
    assert (await submit(owner_a, public_id)).status_code == 429
    assert register.call_count == 2


@respx.mock
async def test_owner_a_cannot_touch_owner_b_bank_data(owner_a):
    async with await _client() as owner_b:
        await log_in(owner_b, PHONE_B)
        b_stall = (await create(owner_b, "Puesto de Beto")).json()["public_id"]
    route = mock_register()
    for method, path, body in (
        ("GET", f"/api/mi-puesto/{b_stall}", None),
        ("POST", f"/api/mi-puesto/{b_stall}/cuenta", {"holder_name": "X", "clabe": CLABE, "consent": True}),
        ("POST", f"/api/mi-puesto/{b_stall}/cartel", None),
    ):
        resp = await owner_a.request(method, path, json=body, headers=ORIGIN)
        assert resp.status_code == 404, (method, path)
        assert "Beto" not in resp.text
    assert route.call_count == 0


@respx.mock
async def test_legacy_stalls_are_unchanged(owner_a, client):
    await make_stall("pubLEG01", "QRLEG", "caja-leg", owner_token="owner-leg")
    bank = respx.route(path__startswith="/bank-account").mock(return_value=httpx.Response(500))
    row = await stall_row("pubLEG01")
    assert row["bank_status"] == "legacy"
    page = (await client.get("/api/owner/owner-leg")).json()
    assert page["bank"] == {"status": "legacy"} and page["checklist"] is None and page["can_charge"] is True
    assert (await client.get("/api/stalls/pubLEG01")).status_code == 200
    assert (await client.get("/api/caja/caja-leg")).status_code == 200
    respx.get(f"{PEY}/transaction/codi/qr/QRLEG").mock(return_value=httpx.Response(200, json={"items": []}))
    await reconcile.Reconciler(300).run_pass()
    assert bank.call_count == 0


@respx.mock
async def test_cartel_qr_and_caja_unavailable_until_active(owner_a, client):
    public_id = await pending_stall(owner_a)
    resp = await client.get(f"/api/stalls/{public_id}")
    assert resp.status_code == 409 and resp.json()["detail"] == NOT_READY
    assert (await owner_a.post(f"/api/mi-puesto/{public_id}/devices", headers=ORIGIN)).status_code == 409
    assert (await owner_a.post(f"/api/mi-puesto/{public_id}/cartel", headers=ORIGIN)).status_code == 409
    caja_token = (await stall_row(public_id))["caja_token"]
    assert (await client.get(f"/api/caja/{caja_token}")).status_code == 404  # no Caja 1 yet
    mock_status("ACTIVE")
    mock_qr()
    await signup.refresh_bank_status((await stall_row(public_id))["id"])
    assert (await client.get(f"/api/caja/{caja_token}")).status_code == 200
    assert (await owner_a.post(f"/api/mi-puesto/{public_id}/cartel", headers=ORIGIN)).status_code == 200
    checklist = (await owner_a.get(f"/api/mi-puesto/{public_id}")).json()["checklist"]
    assert checklist == {"account": True, "first_payment": False, "cartel": True, "pilon": False, "workers": False}
    # A payment through the stall's QR ticks "Tu primer cobro".
    raw, headers = signed(qr_payment_body("QRSELF0001"))
    assert (await client.post("/webhooks/pey", content=raw, headers=headers)).json()["status"] == "processed"
    assert (await owner_a.get(f"/api/mi-puesto/{public_id}")).json()["checklist"]["first_payment"] is True


async def test_public_config_and_banks(client, monkeypatch):
    assert (await client.get("/api/public/config")).json() == {"support_whatsapp": None}
    monkeypatch.setattr(get_settings(), "support_whatsapp_e164", "525500000000")
    assert (await client.get("/api/public/config")).json() == {"support_whatsapp": "525500000000"}
    monkeypatch.setattr(get_settings(), "support_whatsapp_e164", "not a number")
    assert (await client.get("/api/public/config")).json() == {"support_whatsapp": None}
    banks = (await client.get("/api/public/bancos")).json()
    assert banks["072"]["name"] == "Banorte" and banks["012"]["name"] == "BBVA"



# --- Stage 10 hardening (ADR-43) ---------------------------------------------------


@respx.mock
async def test_recovery_loop_checks_at_most_20_oldest_and_skips_recent():
    # 23 stalls in review: 22 last checked 1 to 22 hours ago, one 5 minutes ago.
    async with get_engine().begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO stalls (public_id, caja_token, owner_token, name, bank_status, pey_bank_account_id, "
                "bank_checked_at) SELECT 'pubL' || n, 'caja-l-' || n, 'owner-l-' || n, 'Puesto', 'pending', "
                "'ACCL' || n, now() - make_interval(hours => n) FROM generate_series(1, 22) AS n"
            )
        )
        await conn.execute(
            text(
                "INSERT INTO stalls (public_id, caja_token, owner_token, name, bank_status, pey_bank_account_id, "
                "bank_checked_at) VALUES ('pubRECENT', 'caja-r', 'owner-r', 'Puesto', 'pending', 'ACCRECENT', "
                "now() - interval '5 minutes')"
            )
        )
    asked: list[str] = []

    def answer(request):
        account_id = request.url.path.rsplit("/", 1)[1]
        asked.append(account_id)
        return httpx.Response(200, json={"id": account_id, "codiStatus": "PROCESSING"})

    respx.get(url__startswith=f"{PEY}/bank-account/").mock(side_effect=answer)
    assert await signup.refresh_pending_bank_accounts() == 20
    # The oldest 20 (22 down to 3 hours); not the 1 and 2 hour ones, not the recent one.
    assert sorted(asked) == sorted(f"ACCL{n}" for n in range(3, 23))
    # Just checked: the next pass takes the two that were left.
    asked.clear()
    assert await signup.refresh_pending_bank_accounts() == 2
    assert sorted(asked) == ["ACCL1", "ACCL2"]


@respx.mock
async def test_failed_owner_page_check_is_throttled_for_60_seconds(owner_a):
    public_id = await pending_stall(owner_a)
    await stale_check(public_id)
    get = respx.get(f"{PEY}/bank-account/{ACCOUNT_ID}").mock(return_value=httpx.Response(429))
    assert (await owner_a.get(f"/api/mi-puesto/{public_id}")).status_code == 200
    assert (await owner_a.get(f"/api/mi-puesto/{public_id}")).status_code == 200
    assert get.call_count == 1
    get.mock(return_value=httpx.Response(500))
    await stale_check(public_id)
    await owner_a.get(f"/api/mi-puesto/{public_id}")
    await owner_a.get(f"/api/mi-puesto/{public_id}")
    assert get.call_count == 2
    assert (await stall_row(public_id))["bank_status"] == "pending"


@respx.mock
async def test_bank_event_with_other_name_key_or_nested_id_and_no_body_stored(owner_a):
    public_id = await pending_stall(owner_a)
    get = mock_status("PROCESSING")
    bodies = [
        {"eventType": "bank.account.updated", "data": {"bankAccountId": ACCOUNT_ID, "clabe": CLABE}},
        {"event_type": "bank.account.updated", "bankAccountId": ACCOUNT_ID, "name": "Guadalupe Pérez"},
        # Any other event keeps its type only, never its body.
        {"type": "codi.pn.payment_received", "data": {"payerName": "Guadalupe Pérez", "clabe": CLABE}},
    ]
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as c:
        statuses = []
        for body in bodies:
            raw, headers = signed(body)
            statuses.append((await c.post("/webhooks/pey", content=raw, headers=headers)).json()["status"])
    assert statuses == ["processed", "processed", "ignored_type"]
    assert get.call_count == 2
    assert (await stall_row(public_id))["bank_status"] == "processing"
    async with get_engine().connect() as conn:
        stored = (await conn.execute(text("SELECT payload_redacted FROM webhook_events ORDER BY id"))).scalars().all()
    assert stored == [
        {"type": "bank.account.updated", "bankAccountId": ACCOUNT_ID},
        {"type": "bank.account.updated", "bankAccountId": ACCOUNT_ID},
        {"type": "codi.pn.payment_received"},
    ]


@respx.mock
async def test_pey_error_message_is_stored_redacted(owner_a):
    public_id = await pending_stall(owner_a)
    mock_status("ERROR", error=f"CLABE {CLABE} sin CoDi")
    await stale_check(public_id)
    await owner_a.get(f"/api/mi-puesto/{public_id}")
    row = await stall_row(public_id)
    assert row["bank_status"] == "error"
    assert row["bank_error_message"] == "CLABE [redacted] sin CoDi"
