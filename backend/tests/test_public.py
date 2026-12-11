"""Public endpoints: the demo stall, the site host and the poster data (SPEC 04)."""

import pytest

from app.config import get_settings
from tests.helpers import make_stall


@pytest.fixture
def demo_settings(monkeypatch):
    settings = get_settings()

    def configure(public_id: str, caja_token: str) -> None:
        monkeypatch.setattr(settings, "demo_stall_public_id", public_id)
        monkeypatch.setattr(settings, "demo_caja_token", caja_token)

    return configure


async def test_demo_enabled_returns_the_two_paths_only(client, demo_settings):
    await make_stall(public_id="pubDEMO1", token="caja-token-demo-0001", owner_token="owner-token-demo-0001")
    demo_settings("pubDEMO1", "caja-token-demo-0001")
    response = await client.get("/api/public/demo")
    assert response.status_code == 200
    assert response.json() == {"enabled": True, "caja_path": "/caja/caja-token-demo-0001", "qr_path": "/qr/pubDEMO1"}
    assert "owner-token-demo-0001" not in response.text


async def test_demo_disabled_when_not_configured(client, demo_settings):
    await make_stall()
    demo_settings("", "")
    assert (await client.get("/api/public/demo")).json() == {"enabled": False}
    demo_settings("pubTEST1", "")
    assert (await client.get("/api/public/demo")).json() == {"enabled": False}
    demo_settings("", "caja-token-test-0001")
    assert (await client.get("/api/public/demo")).json() == {"enabled": False}


async def test_demo_disabled_when_the_stall_is_missing(client, demo_settings):
    demo_settings("pubGONE1", "caja-token-gone")
    assert (await client.get("/api/public/demo")).json() == {"enabled": False}


async def test_demo_disabled_when_the_settings_name_two_different_stalls(client, demo_settings):
    await make_stall(public_id="pubA0001", qr_id="QRA", token="caja-a")
    await make_stall(public_id="pubB0001", qr_id="QRB", token="caja-b")
    demo_settings("pubA0001", "caja-b")
    assert (await client.get("/api/public/demo")).json() == {"enabled": False}


async def test_site_host_comes_from_app_base_url(client):
    assert (await client.get("/api/public/site")).json() == {"host": "marchante.test"}


async def test_public_stall_exposes_only_the_allowed_fields(client):
    await make_stall()
    response = await client.get("/api/stalls/pubTEST1")
    assert response.status_code == 200
    assert response.json() == {
        "name": "Pollería Doña Mari",
        "qr_string": '{"TYP":20,"v":{"DEV":"x"}}',
        "account_holder_name": None,
        "pilon_enabled": True,
        "pilon_every": 5,
        "pilon_min_centavos": None,
    }
    for secret in ("caja-token-test-0001", "owner-caja-token-test-0001", "QRTEST0001"):
        assert secret not in response.text


async def test_public_stall_reflects_the_pilon_rule(client):
    await make_stall()
    put = await client.put(
        "/api/owner/owner-caja-token-test-0001/pilon",
        json={"enabled": False, "every": 8, "say_progress": False, "min_centavos": 5000},
    )
    assert put.status_code == 200
    body = (await client.get("/api/stalls/pubTEST1")).json()
    assert (body["pilon_enabled"], body["pilon_every"], body["pilon_min_centavos"]) == (False, 8, 5000)
    assert "say_progress" not in body


async def test_public_stall_unknown_id(client):
    response = await client.get("/api/stalls/noexiste")
    assert response.status_code == 404
    assert response.json()["detail"] == "Puesto no encontrado"
