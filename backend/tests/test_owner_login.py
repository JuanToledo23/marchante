"""Owner login with a cell phone and an SMS code (SPEC 09), with the fake verifier."""

from datetime import timedelta

import httpx
import pytest
import respx
from sqlalchemy import text

from app import verifier as verifier_module
from app.config import Settings, get_settings
from app.db import get_engine
from app.main import app
from app.owner_auth import (
    COOKIE_NAME,
    ERR_CODE,
    ERR_IP_HOUR,
    ERR_NUMBER,
    ERR_PHONE_DAY,
    ERR_PHONE_SHORT,
    ERR_RESEND_GAP,
    ERR_SERVICE,
    ERR_TOO_MANY,
    check_limiter,
    stored_ip,
)
from app.phones import mask, normalize_mx_phone
from tests.helpers import count, make_stall

# The fake verifier refuses an https APP_BASE_URL (production), so these tests
# run with an http one; the client itself still talks https (Secure cookies).
BASE_URL = "http://marchante.test"
ORIGIN = {"Origin": BASE_URL}
ADMIN = {"X-Admin-Token": "test-admin-token"}
CODE = "123456"
PHONE_A = "5512345678"
PHONE_B = "3398765432"


@pytest.fixture(autouse=True)
def fake_verifier(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "login_fake_code", CODE)
    monkeypatch.setattr(settings, "app_base_url", BASE_URL)
    monkeypatch.delenv("FLY_APP_NAME", raising=False)
    for name in ("twilio_account_sid", "twilio_auth_token", "twilio_verify_service_sid"):
        monkeypatch.setattr(settings, name, "")
    check_limiter.reset()
    yield
    check_limiter.reset()


@pytest.fixture
async def https_client():
    # Secure cookies only travel over https, as in production.
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://marchante.test") as c:
        yield c


async def link(client, public_id: str, phone: str) -> httpx.Response:
    return await client.put(f"/api/admin/stalls/{public_id}/owner-phone", json={"phone": phone}, headers=ADMIN)


async def two_owned_stalls(client):
    await make_stall("pubA0001", "QRA", "caja-a", owner_token="owner-a")
    await make_stall("pubB0001", "QRB", "caja-b", owner_token="owner-b")
    assert (await link(client, "pubA0001", PHONE_A)).status_code == 200
    assert (await link(client, "pubB0001", PHONE_B)).status_code == 200


async def log_in(client, phone: str = PHONE_A) -> httpx.Response:
    sent = await client.post("/api/entrar/codigo", json={"phone": phone}, headers=ORIGIN)
    assert sent.status_code == 200, sent.text
    return await client.post("/api/entrar/verificar", json={"phone": phone, "code": CODE}, headers=ORIGIN)


async def backdate_requests(seconds: int) -> None:
    async with get_engine().begin() as conn:
        await conn.execute(
            text("UPDATE login_code_requests SET created_at = created_at - make_interval(secs => :s)"), {"s": seconds}
        )


# --- Phone numbers --------------------------------------------------------------


@pytest.mark.parametrize(
    "raw", ["5512345678", "55 1234 5678", "55-1234-5678", "+52 55 1234 5678", "525512345678", "+525512345678"]
)
def test_valid_phone_forms(raw):
    assert normalize_mx_phone(raw) == "+525512345678"


@pytest.mark.parametrize(
    "raw", ["", "551234567", "55123456789", "+1 5512345678", "52551234567", "55l2345678", "+52 55 1234 567", "١٢٣٤٥٦٧٨٩٠"]
)
def test_invalid_phone_forms(raw):
    assert normalize_mx_phone(raw) is None


def test_mask_keeps_only_last_four():
    assert mask("+525512345678") == "***5678"


async def test_invalid_number_is_rejected(https_client):
    resp = await https_client.post("/api/entrar/codigo", json={"phone": "123"}, headers=ORIGIN)
    assert resp.status_code == 422
    assert resp.json()["detail"] == ERR_NUMBER


# --- Request a code ---------------------------------------------------------------


async def test_unknown_phone_gets_a_code_and_a_new_owner_on_verify(https_client, monkeypatch):
    # SPEC 10 (ADR-42) replaces ADR-38: any valid number gets a code; the
    # owner is created on the first correct code, with no stall yet.
    calls = []

    class Spy(verifier_module.FakeVerifier):
        async def start(self, phone_e164):
            calls.append(phone_e164)

    monkeypatch.setattr(verifier_module, "get_verifier", lambda: Spy(CODE))
    resp = await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=ORIGIN)
    assert resp.status_code == 200, resp.text
    assert calls == ["+525512345678"]
    assert await count("owners") == 0
    resp = await https_client.post("/api/entrar/verificar", json={"phone": PHONE_A, "code": CODE}, headers=ORIGIN)
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"stalls": []}
    assert await count("owners", "phone_e164 = '+525512345678'") == 1
    assert (await https_client.get("/api/entrar/sesion")).json() == {"stalls": []}
    # A second login finds the same owner.
    check_limiter.reset()
    await https_client.post("/api/entrar/verificar", json={"phone": PHONE_A, "code": CODE}, headers=ORIGIN)
    assert await count("owners") == 1


async def test_no_verifier_configured_is_503(https_client, monkeypatch):
    monkeypatch.setattr(get_settings(), "login_fake_code", "")
    resp = await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=ORIGIN)
    assert resp.status_code == 503
    assert resp.json()["detail"] == ERR_SERVICE


async def test_wrong_origin_is_rejected(https_client):
    await two_owned_stalls(https_client)
    for headers in ({"Origin": "https://evil.example"}, {}):
        resp = await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=headers)
        assert resp.status_code == 403
    assert await count("login_code_requests") == 0


async def test_sixty_seconds_between_two_requests(https_client):
    await two_owned_stalls(https_client)
    assert (await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=ORIGIN)).status_code == 200
    again = await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=ORIGIN)
    assert again.status_code == 429
    assert again.json()["detail"] == ERR_RESEND_GAP
    await backdate_requests(61)
    assert (await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=ORIGIN)).status_code == 200


async def add_requests(phone: str, ages_seconds: list[int]) -> None:
    """Past code requests for one phone, each from its own address."""
    async with get_engine().begin() as conn:
        for n, age in enumerate(ages_seconds):
            await conn.execute(
                text(
                    "INSERT INTO login_code_requests (phone_e164, ip, created_at) "
                    "VALUES (:p, :ip, now() - make_interval(secs => :s))"
                ),
                {"p": normalize_mx_phone(phone), "ip": f"198.51.100.{n + 1}", "s": age},
            )


def test_limit_defaults():
    defaults = {name: Settings.model_fields[name].default for name in Settings.model_fields}
    assert defaults["login_codes_per_phone_15min"] == 5
    assert defaults["login_codes_per_phone_day"] == 20
    assert defaults["login_codes_per_ip_hour"] == 30
    assert defaults["sms_daily_cap"] == 200


async def test_fifteen_minute_limit_says_wait_fifteen_minutes(https_client):
    await two_owned_stalls(https_client)
    for _ in range(5):
        assert (await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=ORIGIN)).status_code == 200
        await backdate_requests(61)
    resp = await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=ORIGIN)
    assert resp.status_code == 429
    assert resp.json()["detail"] == ERR_PHONE_SHORT
    # It was the 15-minute window: past it, the same phone gets a code.
    await backdate_requests(15 * 60)
    assert (await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=ORIGIN)).status_code == 200


async def test_fifteen_minute_limit_reads_settings(https_client, monkeypatch):
    monkeypatch.setattr(get_settings(), "login_codes_per_phone_15min", 2)
    await two_owned_stalls(https_client)
    for _ in range(2):
        assert (await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=ORIGIN)).status_code == 200
        await backdate_requests(61)
    resp = await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=ORIGIN)
    assert resp.status_code == 429
    assert resp.json()["detail"] == ERR_PHONE_SHORT


async def test_daily_limit_says_try_tomorrow(https_client):
    await two_owned_stalls(https_client)
    # 20 earlier today, all older than 15 minutes: only the daily limit applies.
    await add_requests(PHONE_A, [3600 + 60 * n for n in range(20)])
    resp = await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=ORIGIN)
    assert resp.status_code == 429
    assert resp.json()["detail"] == ERR_PHONE_DAY
    # Another phone from the same address is not limited.
    assert (await https_client.post("/api/entrar/codigo", json={"phone": PHONE_B}, headers=ORIGIN)).status_code == 200
    # When the 15-minute limit applies too, the day is what decides: it says so.
    await add_requests(PHONE_A, [120 + 60 * n for n in range(5)])
    resp = await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=ORIGIN)
    assert resp.json()["detail"] == ERR_PHONE_DAY
    # Once those requests are a day old, the phone gets a code again.
    await backdate_requests(24 * 3600)
    assert (await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=ORIGIN)).status_code == 200


async def test_thirty_per_address_per_hour_says_this_connection(https_client):
    await two_owned_stalls(https_client)
    ip = {**ORIGIN, "Fly-Client-IP": "203.0.113.9"}
    for n in range(30):
        resp = await https_client.post("/api/entrar/codigo", json={"phone": f"55000000{n:02d}"}, headers=ip)
        assert resp.status_code == 200  # open signup: every number gets a code and counts
    resp = await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=ip)
    assert resp.status_code == 429
    assert resp.json()["detail"] == ERR_IP_HOUR
    other_ip = {**ORIGIN, "Fly-Client-IP": "203.0.113.10"}
    assert (await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=other_ip)).status_code == 200


# --- Check the code and the session --------------------------------------------------


async def test_correct_code_creates_session_and_cookie(https_client):
    await two_owned_stalls(https_client)
    resp = await log_in(https_client)
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"stalls": [{"public_id": "pubA0001", "name": "Pollería Doña Mari"}]}
    cookie = resp.headers["set-cookie"]
    assert cookie.startswith(f"{COOKIE_NAME}=")
    for flag in ("HttpOnly", "Secure", "SameSite=lax", "Path=/", f"Max-Age={90 * 24 * 3600}"):
        assert flag.lower() in cookie.lower(), flag
    token = resp.cookies[COOKIE_NAME]
    assert len(token) >= 43  # 32 random bytes
    async with get_engine().connect() as conn:
        row = (await conn.execute(text("SELECT token_hash, expires_at - created_at AS life FROM owner_sessions"))).one()
        last_login = (await conn.execute(text("SELECT last_login_at FROM owners WHERE phone_e164 = '+525512345678'"))).scalar()
    assert row.token_hash != token and len(row.token_hash) == 64
    assert row.life == timedelta(days=90)
    assert last_login is not None
    me = await https_client.get("/api/entrar/sesion")
    assert me.status_code == 200
    assert me.json()["stalls"][0]["public_id"] == "pubA0001"


async def test_wrong_code_creates_no_session(https_client):
    await two_owned_stalls(https_client)
    await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=ORIGIN)
    resp = await https_client.post("/api/entrar/verificar", json={"phone": PHONE_A, "code": "654321"}, headers=ORIGIN)
    assert resp.status_code == 400
    assert resp.json()["detail"] == ERR_CODE
    assert COOKIE_NAME not in resp.cookies
    assert await count("owner_sessions") == 0
    assert (await https_client.get("/api/entrar/sesion")).status_code == 401


async def test_five_checks_per_phone(https_client):
    await two_owned_stalls(https_client)
    for _ in range(5):
        resp = await https_client.post("/api/entrar/verificar", json={"phone": PHONE_A, "code": "000000"}, headers=ORIGIN)
        assert resp.status_code == 400
    resp = await https_client.post("/api/entrar/verificar", json={"phone": PHONE_A, "code": CODE}, headers=ORIGIN)
    assert resp.status_code == 429
    assert resp.json()["detail"] == ERR_TOO_MANY


async def test_owner_a_cannot_read_or_change_owner_b_stall(https_client):
    await two_owned_stalls(https_client)
    await log_in(https_client, PHONE_A)
    assert (await https_client.get("/api/mi-puesto/pubA0001")).status_code == 200
    for method, path, body in (
        ("GET", "/api/mi-puesto/pubB0001", None),
        ("GET", "/api/mi-puesto/pubB0001/summary", None),
        ("GET", "/api/mi-puesto/pubB0001/devices", None),
        ("PUT", "/api/mi-puesto/pubB0001/pilon", {"enabled": False, "every": 5, "say_progress": True, "min_centavos": None}),
        ("POST", "/api/mi-puesto/pubB0001/devices", None),
        ("PATCH", "/api/mi-puesto/pubB0001/devices/1", {"active": False}),
        ("DELETE", "/api/mi-puesto/pubB0001/devices/1", None),
    ):
        resp = await https_client.request(method, path, json=body, headers=ORIGIN)
        assert resp.status_code == 404, (method, path, resp.text)
        assert "Pollería" not in resp.text
    assert await count("devices", "active AND deleted_at IS NULL") == 2
    assert await count("stalls", "pilon_enabled") == 2


async def test_session_routes_need_a_session_and_our_origin(https_client):
    await two_owned_stalls(https_client)
    assert (await https_client.get("/api/mi-puesto/pubA0001")).status_code == 401
    await log_in(https_client, PHONE_A)
    rule = {"enabled": False, "every": 5, "say_progress": True, "min_centavos": None}
    evil = await https_client.put("/api/mi-puesto/pubA0001/pilon", json=rule, headers={"Origin": "https://evil.example"})
    assert evil.status_code == 403
    ok = await https_client.put("/api/mi-puesto/pubA0001/pilon", json=rule, headers=ORIGIN)
    assert ok.status_code == 200


async def test_logout_revokes_the_session(https_client):
    await two_owned_stalls(https_client)
    token = (await log_in(https_client)).cookies[COOKIE_NAME]
    resp = await https_client.post("/api/entrar/salir", headers=ORIGIN)
    assert resp.status_code == 200
    assert f'{COOKIE_NAME}=""' in resp.headers["set-cookie"] or "Max-Age=0" in resp.headers["set-cookie"]
    assert await count("owner_sessions", "revoked_at IS NOT NULL") == 1
    # Even if the old cookie were kept, it opens nothing.
    https_client.cookies.set(COOKIE_NAME, token, domain="marchante.test")
    assert (await https_client.get("/api/mi-puesto/pubA0001")).status_code == 401
    assert (await https_client.get("/api/entrar/sesion")).status_code == 401


# --- The owner link of a linked stall ---------------------------------------------


async def test_linked_stall_token_returns_no_data_and_unlinked_still_works(https_client):
    await make_stall("pubA0001", "QRA", "caja-a", owner_token="owner-a")
    await make_stall("pubC0001", "QRC", "caja-c", owner_token="owner-c")
    assert (await link(https_client, "pubA0001", PHONE_A)).status_code == 200
    for path in ("/api/owner/owner-a", "/api/owner/owner-a/summary", "/api/owner/owner-a/devices"):
        resp = await https_client.get(path)
        assert resp.status_code == 410, path
        assert resp.json()["detail"] == {"message": "Este puesto ahora se abre con tu celular.", "moved_to": None}
        assert "Pollería" not in resp.text and "caja-a" not in resp.text
    assert (await https_client.get("/api/owner/owner-a/manifest.webmanifest")).status_code == 404
    unlinked = await https_client.get("/api/owner/owner-c")
    assert unlinked.status_code == 200
    assert unlinked.json()["name"] == "Pollería Doña Mari"
    # With the owner's own session, the link says where the panel is now.
    await log_in(https_client, PHONE_A)
    moved = await https_client.get("/api/owner/owner-a")
    assert moved.status_code == 410
    assert moved.json()["detail"]["moved_to"] == "/mi-puesto/pubA0001"
    # The Caja link is untouched.
    assert (await https_client.get("/api/caja/caja-a")).status_code == 200


# --- Admin --------------------------------------------------------------------------


async def test_admin_link_and_unlink(https_client):
    await make_stall("pubA0001", "QRA", "caja-a", owner_token="owner-a")
    await make_stall("pubB0001", "QRB", "caja-b", owner_token="owner-b")
    linked = await link(https_client, "pubA0001", "55 1234-5678")
    assert linked.status_code == 200
    assert linked.json()["owner_phone"] == PHONE_A
    # The same phone on a second stall reuses its owner.
    assert (await link(https_client, "pubB0001", PHONE_A)).status_code == 200
    assert await count("owners") == 1
    listed = {s["public_id"]: s["owner_phone"] for s in (await https_client.get("/api/admin/stalls", headers=ADMIN)).json()}
    assert listed == {"pubA0001": PHONE_A, "pubB0001": PHONE_A}
    assert (await log_in(https_client)).json()["stalls"] == [
        {"public_id": "pubA0001", "name": "Pollería Doña Mari"},
        {"public_id": "pubB0001", "name": "Pollería Doña Mari"},
    ]

    unlinked = await https_client.delete("/api/admin/stalls/pubA0001/owner-phone", headers=ADMIN)
    assert unlinked.status_code == 200
    assert unlinked.json()["owner_phone"] is None
    # The owner link works again, under a new token (ADR-41).
    assert (await https_client.get(f"/api/owner/{unlinked.json()['owner_path'].removeprefix('/dueno/')}")).status_code == 200
    # Unlinking also revoked the owner's sessions (ADR-41), so no panel at all.
    assert (await https_client.get("/api/mi-puesto/pubA0001")).status_code == 401

    bad = await link(https_client, "pubA0001", "12345")
    assert bad.status_code == 422
    assert (await https_client.put("/api/admin/stalls/pubA0001/owner-phone", json={"phone": PHONE_A})).status_code == 401


async def test_admin_never_links_the_demo_stall(https_client, monkeypatch):
    monkeypatch.setattr(get_settings(), "demo_stall_public_id", "pubDEMO1")
    await make_stall("pubDEMO1", "QRD", "caja-d", owner_token="owner-d")
    listed = (await https_client.get("/api/admin/stalls", headers=ADMIN)).json()
    assert listed[0]["is_demo"] is True
    resp = await link(https_client, "pubDEMO1", PHONE_A)
    assert resp.status_code == 409
    assert await count("owners") == 0


# --- Twilio request shape (no network) ---------------------------------------------


@respx.mock
async def test_twilio_calls_match_verify_v2():
    base = "https://verify.twilio.com/v2/Services/VA123"
    start = respx.post(f"{base}/Verifications").mock(return_value=httpx.Response(201, json={"status": "pending"}))
    check = respx.post(f"{base}/VerificationCheck").mock(return_value=httpx.Response(200, json={"status": "approved"}))
    twilio = verifier_module.TwilioVerifier("AC123", "secret", "VA123")
    await twilio.start("+525512345678")
    assert await twilio.check("+525512345678", CODE) is verifier_module.CheckResult.APPROVED
    sent = start.calls[0].request
    assert sent.headers["authorization"].startswith("Basic ")
    assert sent.content.decode() == "To=%2B525512345678&Channel=sms&Locale=es"
    assert check.calls[0].request.content.decode() == "To=%2B525512345678&Code=123456"
    check.mock(return_value=httpx.Response(404, json={"code": 20404}))
    assert await twilio.check("+525512345678", CODE) is verifier_module.CheckResult.EXPIRED


async def test_login_and_session_pages_are_private(https_client):
    from app.security import is_no_store, is_noindex

    for path in ("/entrar", "/mi-puesto/pubA0001"):
        assert is_noindex(path) and is_no_store(path), path
    await make_stall("pubA0001", "QRA", "caja-a", owner_token="owner-a")
    assert (await https_client.get("/api/mi-puesto/pubA0001/manifest.webmanifest")).status_code == 404
    await link(https_client, "pubA0001", PHONE_A)
    manifest = await https_client.get("/api/mi-puesto/pubA0001/manifest.webmanifest")
    assert manifest.status_code == 200
    assert manifest.json()["start_url"] == "/mi-puesto/pubA0001"
    assert "Pollería" not in manifest.text


# --- Hardening (ADR-41) --------------------------------------------------------------


@pytest.mark.parametrize(
    "setting, value, reason",
    [
        ("fly", "marchante", "FLY_APP_NAME is set"),
        ("app_base_url", "https://marchante.fly.dev", "APP_BASE_URL is https"),
        ("login_fake_code", "12345", "not exactly 6 digits"),
        ("login_fake_code", "1234567", "not exactly 6 digits"),
        ("login_fake_code", "١٢٣٤٥٦", "not exactly 6 digits"),
        ("twilio_account_sid", "AC123", "TWILIO_"),
    ],
)
async def test_fake_verifier_refused_outside_local(https_client, monkeypatch, caplog, setting, value, reason):
    await two_owned_stalls(https_client)
    if setting == "fly":
        monkeypatch.setenv("FLY_APP_NAME", value)
    else:
        monkeypatch.setattr(get_settings(), setting, value)
    assert verifier_module.get_verifier() is None
    errors = [r.getMessage() for r in caplog.records if r.levelname == "ERROR"]
    assert len(errors) == 1 and reason in errors[0]
    assert value not in errors[0] and CODE not in errors[0]
    origin = {"Origin": get_settings().app_base_url}
    resp = await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=origin)
    assert resp.status_code == 503
    assert resp.json()["detail"] == ERR_SERVICE


async def test_unlink_revokes_sessions_and_rotates_the_owner_link(https_client):
    await two_owned_stalls(https_client)
    await log_in(https_client, PHONE_A)
    assert (await https_client.get("/api/mi-puesto/pubA0001")).status_code == 200
    resp = await https_client.delete("/api/admin/stalls/pubA0001/owner-phone", headers=ADMIN)
    assert resp.status_code == 200
    new_path = resp.json()["owner_path"]
    assert new_path != "/dueno/owner-a"
    assert await count("owner_sessions", "revoked_at IS NULL") == 0
    assert (await https_client.get("/api/entrar/sesion")).status_code == 401
    # The link handed out before never comes back; the new one works.
    assert (await https_client.get("/api/owner/owner-a")).status_code == 404
    new_token = new_path.removeprefix("/dueno/")
    assert (await https_client.get(f"/api/owner/{new_token}")).status_code == 200


async def test_admin_revokes_all_owner_sessions(https_client):
    await two_owned_stalls(https_client)
    for _ in range(2):  # two phones
        await log_in(https_client, PHONE_A)
        await backdate_requests(61)
    await log_in(https_client, PHONE_B)
    path = "/api/admin/stalls/pubA0001/owner-sessions/revoke"
    assert (await https_client.post(path)).status_code == 401
    assert (await https_client.post(path, headers={"X-Admin-Token": "wrong"})).status_code == 401
    assert await count("owner_sessions", "revoked_at IS NULL") == 3
    resp = await https_client.post(path, headers=ADMIN)
    assert resp.status_code == 200
    assert resp.json() == {"revoked": 2}
    # Only owner A's sessions; owner B's still works, and A's phone stays linked.
    assert await count("owner_sessions", "revoked_at IS NULL") == 1
    assert (await https_client.get("/api/entrar/sesion")).json()["stalls"][0]["public_id"] == "pubB0001"
    assert (await https_client.get("/api/owner/owner-a")).status_code == 410
    assert (await https_client.post("/api/admin/stalls/nope/owner-sessions/revoke", headers=ADMIN)).status_code == 404


async def test_old_requests_are_deleted_on_request_code(https_client):
    await two_owned_stalls(https_client)
    assert (await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=ORIGIN)).status_code == 200
    await backdate_requests(24 * 3600 + 1)
    assert (await https_client.post("/api/entrar/codigo", json={"phone": PHONE_B}, headers=ORIGIN)).status_code == 200
    async with get_engine().connect() as conn:
        phones = (await conn.execute(text("SELECT phone_e164 FROM login_code_requests"))).scalars().all()
    assert phones == ["+523398765432"]


@pytest.mark.parametrize("raw", ["not-an-ip", "1.2.3.4, 5.6.7.8", "x" * 200])
async def test_invalid_client_ip_is_stored_as_unknown(https_client, raw):
    resp = await https_client.post(
        "/api/entrar/codigo", json={"phone": PHONE_A}, headers={**ORIGIN, "Fly-Client-IP": raw}
    )
    assert resp.status_code == 200  # open signup: an unknown number gets a code
    async with get_engine().connect() as conn:
        assert (await conn.execute(text("SELECT ip FROM login_code_requests"))).scalar_one() == "unknown"


async def test_expired_session_is_401(https_client):
    await two_owned_stalls(https_client)
    await log_in(https_client, PHONE_A)
    async with get_engine().begin() as conn:
        await conn.execute(text("UPDATE owner_sessions SET expires_at = now() - interval '1 second'"))
    assert (await https_client.get("/api/mi-puesto/pubA0001")).status_code == 401
    assert (await https_client.get("/api/entrar/sesion")).status_code == 401


# --- Stage 10 hardening (ADR-43) ---------------------------------------------------


async def test_daily_sms_cap_stops_calling_the_provider(https_client, monkeypatch, caplog):
    calls = []

    class Spy(verifier_module.FakeVerifier):
        async def start(self, phone_e164):
            calls.append(phone_e164)

    monkeypatch.setattr(verifier_module, "get_verifier", lambda: Spy(CODE))
    monkeypatch.setattr(get_settings(), "sms_daily_cap", 2)
    # Different numbers and addresses: only the global cap applies.
    for n, phone in enumerate((PHONE_A, PHONE_B)):
        headers = {**ORIGIN, "Fly-Client-IP": f"203.0.113.{n + 1}"}
        assert (await https_client.post("/api/entrar/codigo", json={"phone": phone}, headers=headers)).status_code == 200
    assert len(calls) == 2
    headers = {**ORIGIN, "Fly-Client-IP": "203.0.113.3"}
    resp = await https_client.post("/api/entrar/codigo", json={"phone": "5511112222"}, headers=headers)
    assert resp.status_code == 503 and resp.json()["detail"] == ERR_SERVICE
    assert len(calls) == 2
    assert "daily SMS cap" in caplog.text and "5511112222" not in caplog.text and "2222" not in caplog.text


async def test_two_ipv6_in_one_64_share_the_address_limit(https_client):
    for n in range(30):
        headers = {**ORIGIN, "Fly-Client-IP": f"2001:db8:1:2::{n + 1:x}"}
        resp = await https_client.post("/api/entrar/codigo", json={"phone": f"55000000{n:02d}"}, headers=headers)
        assert resp.status_code == 200
    same_64 = {**ORIGIN, "Fly-Client-IP": "2001:db8:1:2:dead:beef:0:1"}
    assert (await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=same_64)).status_code == 429
    async with get_engine().connect() as conn:
        assert set((await conn.execute(text("SELECT ip FROM login_code_requests"))).scalars()) == {"2001:db8:1:2::"}
    # Another /64 has its own bucket; IPv4 addresses are still one bucket each.
    other_64 = {**ORIGIN, "Fly-Client-IP": "2001:db8:1:3::1"}
    assert (await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=other_64)).status_code == 200
    assert stored_ip("203.0.113.9") == "203.0.113.9" != stored_ip("203.0.113.10")


# --- Admin "Desbloquear códigos" (ADR-54) --------------------------------------------


async def test_admin_unblocks_one_owner_phone(https_client):
    await two_owned_stalls(https_client)
    await add_requests(PHONE_A, [3600 + 60 * n for n in range(20)])
    await add_requests(PHONE_B, [3600])
    for _ in range(5):
        await https_client.post("/api/entrar/verificar", json={"phone": PHONE_A, "code": "000000"}, headers=ORIGIN)
    assert (await https_client.post("/api/entrar/codigo", json={"phone": PHONE_A}, headers=ORIGIN)).json()["detail"] == ERR_PHONE_DAY
    path = "/api/admin/stalls/pubA0001/login-codes/unblock"
    assert (await https_client.post(path)).status_code == 401
    assert (await https_client.post(path, headers={"X-Admin-Token": "wrong"})).status_code == 401
    assert await count("login_code_requests") == 21
    resp = await https_client.post(path, headers=ADMIN)
    assert resp.status_code == 200
    assert resp.json() == {"deleted": 20}
    # Only that phone's rows; the other owner's stays.
    async with get_engine().connect() as conn:
        phones = (await conn.execute(text("SELECT phone_e164 FROM login_code_requests"))).scalars().all()
    assert phones == ["+523398765432"]
    # The phone can ask for a code again, and its code checks start over.
    resp = await log_in(https_client, PHONE_A)
    assert resp.status_code == 200, resp.text


async def test_admin_unblock_needs_an_owner_phone(https_client):
    await make_stall("pubC0001", "QRC", "caja-c", owner_token="owner-c")
    assert (await https_client.post("/api/admin/stalls/pubC0001/login-codes/unblock", headers=ADMIN)).status_code == 409
    assert (await https_client.post("/api/admin/stalls/nope/login-codes/unblock", headers=ADMIN)).status_code == 404


def test_check_limiter_forgets_one_phone():
    check_limiter.reset()
    for _ in range(5):
        assert check_limiter.allow("+525512345678")
        assert check_limiter.allow("+523398765432")
    assert not check_limiter.allow("+525512345678")
    check_limiter.forget("+525512345678")
    assert check_limiter.allow("+525512345678")
    assert not check_limiter.allow("+523398765432")
