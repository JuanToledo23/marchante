"""Gzip for text responses, never for the live event stream or MP3s."""

import asyncio
import gzip
import json
import time

import httpx
import pytest

from app.broadcaster import broadcaster
from app.compression import CompressText, is_compressible
from app.main import app, create_app, serve
from tests.helpers import make_stall, qr_payment_body, signed
from tests.test_caja import TOKEN, SSEReader, payments_only

GZIP = {"Accept-Encoding": "gzip"}
IDENTITY = {"Accept-Encoding": "identity"}

# Shaped like frontend/public/voz/manifest.json, large enough to compress well.
MANIFEST = {
    "version": 1,
    "clips": {f"rec-p-{n:03d}": {"file": f"rec-p-{n:03d}.0123abcd.mp3", "ms": 1200 + n} for n in range(1000)},
}


@pytest.fixture
async def dist(tmp_path, monkeypatch):
    (tmp_path / "index.html").write_text(
        "<!doctype html><html lang=\"es-MX\"><head><title>Marchante</title></head><body>"
        + "<div></div>" * 200
        + "</body></html>"
    )
    voz = tmp_path / "voz"
    voz.mkdir()
    (voz / "manifest.json").write_text(json.dumps(MANIFEST))
    # Text-like bytes, so gzip would shrink them if it were (wrongly) applied.
    (voz / "pilon.0123abcd.mp3").write_bytes(b"ID3" + b"a" * 20_000)
    assets = tmp_path / "assets"
    assets.mkdir()
    (assets / "index-AbC123.js").write_text("console.log('marchante');\n" * 200)
    (assets / "index-AbC123.css").write_text("body { color: #16302a; }\n" * 200)
    (tmp_path / "manifest.webmanifest").write_text(json.dumps({"name": "Marchante", "pad": "x" * 1000}))
    monkeypatch.setattr("app.main.get_settings", lambda: type("S", (), {"frontend_dist": str(tmp_path)})())
    return tmp_path


async def raw_get(path: str, headers: dict[str, str]) -> tuple[httpx.Response, bytes]:
    """The response and its body exactly as sent on the wire (not decoded)."""
    transport = httpx.ASGITransport(app=serve(create_app()))
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as http:
        async with http.stream("GET", path, headers=headers) as response:
            body = b"".join([chunk async for chunk in response.aiter_raw()])
    return response, body


def test_the_served_app_compresses():
    assert isinstance(app.app, CompressText)


def test_only_text_media_types_are_compressible():
    for ct in (
        "text/html; charset=utf-8",
        "application/json",
        "text/javascript; charset=utf-8",
        "application/javascript",
        "text/css",
        "application/manifest+json",
    ):
        assert is_compressible(ct), ct
    for ct in ("text/event-stream", "audio/mpeg", "image/png", "image/svg+xml", "font/woff2", "application/pdf", ""):
        assert not is_compressible(ct), ct


async def test_voice_manifest_is_gzipped_when_accepted(dist):
    response, body = await raw_get("/voz/manifest.json", GZIP)
    assert response.status_code == 200
    assert response.headers["content-encoding"] == "gzip"
    assert "accept-encoding" in response.headers["vary"].lower()
    assert response.headers["content-type"] == "application/json"
    # Cache headers are exactly as before (the manifest is revalidated).
    assert response.headers["cache-control"] == "no-cache"
    original = (dist / "voz" / "manifest.json").read_bytes()
    assert gzip.decompress(body) == original
    assert len(body) < len(original) / 4


async def test_voice_manifest_is_plain_when_gzip_is_not_accepted(dist):
    response, body = await raw_get("/voz/manifest.json", IDENTITY)
    assert response.status_code == 200
    assert "content-encoding" not in response.headers
    assert response.headers["cache-control"] == "no-cache"
    assert body == (dist / "voz" / "manifest.json").read_bytes()


@pytest.mark.parametrize(
    ("path", "content_type"),
    [
        ("/", "text/html"),
        ("/caja/some-token", "text/html"),
        ("/assets/index-AbC123.js", "text/javascript"),
        ("/assets/index-AbC123.css", "text/css"),
        ("/manifest.webmanifest", "application/manifest+json"),
    ],
)
async def test_html_js_css_and_manifests_are_gzipped(dist, path, content_type):
    plain, plain_body = await raw_get(path, IDENTITY)
    response, body = await raw_get(path, GZIP)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith(content_type)
    assert response.headers["content-encoding"] == "gzip"
    assert gzip.decompress(body) == plain_body
    # Every header but the encoding ones is unchanged, cache headers included.
    assert response.headers.get("cache-control") == plain.headers.get("cache-control")


async def test_private_web_manifest_is_gzipped_and_still_no_store(client):
    await make_stall()
    response = await client.get(f"/api/caja/{TOKEN}/manifest.webmanifest", headers=GZIP)
    assert response.status_code == 200
    assert response.headers["content-encoding"] == "gzip"
    assert response.headers["cache-control"] == "no-store"
    assert response.json()["short_name"] == "Caja"


async def test_mp3_is_never_compressed(dist):
    response, body = await raw_get("/voz/pilon.0123abcd.mp3", GZIP)
    assert response.status_code == 200
    assert response.headers["content-type"] == "audio/mpeg"
    assert "content-encoding" not in response.headers
    assert response.headers["cache-control"] == "public, max-age=31536000, immutable"
    assert body == (dist / "voz" / "pilon.0123abcd.mp3").read_bytes()


async def test_event_stream_is_not_compressed_and_delivers_at_once(live_server):
    stall_id = await make_stall()
    async with httpx.AsyncClient(base_url=live_server, timeout=5) as http:
        async with http.stream("GET", f"/api/caja/{TOKEN}/events", headers=GZIP) as resp:
            assert resp.status_code == 200
            assert resp.headers["content-type"].startswith("text/event-stream")
            assert "content-encoding" not in resp.headers
            for _ in range(100):
                if broadcaster.subscriber_count(stall_id):
                    break
                await asyncio.sleep(0.01)
            reader = SSEReader(resp)
            raw, headers = signed(qr_payment_body(amount=0.01))
            sent = time.monotonic()
            assert (await http.post("/webhooks/pey", content=raw, headers=headers)).status_code == 200
            events: list[dict] = []
            while not payments_only(events):
                events += await reader.read(1, timeout=1.0)
            elapsed = time.monotonic() - sent
    [payment] = payments_only(events)
    assert payment["amount_centavos"] == 1
    # Heartbeats here are 0.3 s apart; a buffered stream would hold the payment.
    assert elapsed < 0.5
