import json

import httpx
import pytest
import respx

from app.admin import concept_for, num_ref_from_sequence
from tests.helpers import count

HEADERS = {"X-Admin-Token": "test-admin-token"}
PEY_QR = "https://pey.test/codi/qr"


@respx.mock
async def test_create_stall_success(client):
    route = respx.post(PEY_QR).mock(
        return_value=httpx.Response(201, json={"id": "QRNEW00001", "qrString": '{"TYP":20}', "qrImage": None})
    )
    resp = await client.post(
        "/api/admin/stalls",
        json={"name": "Pollería Doña Mari #3", "account_holder_name": "María López"},
        headers=HEADERS,
    )
    assert resp.status_code == 201, resp.text
    data = resp.json()
    assert data["name"] == "Pollería Doña Mari #3"
    assert data["qr_url"] == f"https://marchante.test/qr/{data['public_id']}"
    assert data["caja_url"].startswith("https://marchante.test/caja/")
    assert len(data["caja_url"].rsplit("/", 1)[1]) >= 22  # 128-bit token
    # Origin-free paths, so the admin screen links work on any host and port.
    assert data["qr_path"] == f"/qr/{data['public_id']}"
    assert data["caja_url"] == "https://marchante.test" + data["caja_path"]

    assert route.call_count == 1
    request = route.calls[0].request
    assert request.headers["authorization"] == "Bearer test-api-key"
    sent = json.loads(request.content)
    assert sent == {
        "amount": 0,
        "expiration": 0,
        "concept": "Polleria Dona Mari 3",
        "numRef": "1",
        "metadata": {"stall_id": data["public_id"]},
    }
    assert "bankAccountId" not in sent
    assert await count("stalls") == 1

    listed = await client.get("/api/admin/stalls", headers=HEADERS)
    assert [s["public_id"] for s in listed.json()] == [data["public_id"]]


@respx.mock
async def test_each_stall_gets_its_own_qr_and_numref(client):
    ids = iter(["QRA", "QRB"])
    route = respx.post(PEY_QR).mock(
        side_effect=lambda req: httpx.Response(201, json={"id": next(ids), "qrString": "s"})
    )
    await client.post("/api/admin/stalls", json={"name": "Uno"}, headers=HEADERS)
    await client.post("/api/admin/stalls", json={"name": "Dos"}, headers=HEADERS)
    assert route.call_count == 2
    assert [json.loads(c.request.content)["numRef"] for c in route.calls] == ["1", "2"]
    assert await count("stalls") == 2


@respx.mock
@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(400, json={"error": {"message": "bad", "type": "INVALID_REQUEST", "requestId": "r"}}),
        httpx.Response(500, text="oops"),
        httpx.Response(201, json={"unexpected": True}),
        httpx.ConnectError("down"),
    ],
)
async def test_create_stall_pey_failure_persists_nothing(client, response):
    if isinstance(response, Exception):
        respx.post(PEY_QR).mock(side_effect=response)
    else:
        respx.post(PEY_QR).mock(return_value=response)
    resp = await client.post("/api/admin/stalls", json={"name": "Carnicería"}, headers=HEADERS)
    assert resp.status_code == 502
    assert "No se pudo crear" in resp.json()["detail"]
    assert await count("stalls") == 0


@respx.mock
@pytest.mark.parametrize("headers", [{}, {"X-Admin-Token": "wrong"}, {"X-Admin-Token": ""}])
async def test_bad_admin_token(client, headers):
    route = respx.post(PEY_QR).mock(return_value=httpx.Response(201, json={"id": "x", "qrString": "y"}))
    resp = await client.post("/api/admin/stalls", json={"name": "X"}, headers=headers)
    assert resp.status_code == 401
    assert (await client.get("/api/admin/stalls", headers=headers)).status_code == 401
    assert route.call_count == 0
    assert await count("stalls") == 0


@respx.mock
async def test_blank_name_rejected(client):
    route = respx.post(PEY_QR).mock(return_value=httpx.Response(201, json={"id": "x", "qrString": "y"}))
    resp = await client.post("/api/admin/stalls", json={"name": "   "}, headers=HEADERS)
    assert resp.status_code == 422
    assert route.call_count == 0


def test_concept_for():
    assert concept_for("Tortillería «La Güera» Nº 5!") == "Tortilleria La Guera No 5"
    assert len(concept_for("x" * 100)) == 40
    assert concept_for("¡¡!!") == "Marchante"


def test_num_ref_range():
    assert num_ref_from_sequence(1) == "1"
    assert num_ref_from_sequence(9_999_999) == "9999999"
    assert num_ref_from_sequence(10_000_000) == "1"
