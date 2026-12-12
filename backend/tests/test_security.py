"""Security headers, noindex, no-store and the admin limiter (SPEC 04 section 4.5)."""

import hmac

import httpx
import pytest

from app import security
from app.main import app, create_app
from app.security import (
    ADMIN_BLOCK_SECONDS,
    ADMIN_MAX_FAILURES,
    ADMIN_WINDOW_SECONDS,
    CONTENT_SECURITY_POLICY,
    AdminLimiter,
    SecurityHeaders,
)
from tests.helpers import make_stall

EXPECTED = {
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "strict-transport-security": "max-age=31536000; includeSubDomains",
    "x-frame-options": "DENY",
    "content-security-policy": CONTENT_SECURITY_POLICY,
    "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()",
}


def assert_security_headers(response: httpx.Response) -> None:
    for name, value in EXPECTED.items():
        assert response.headers.get(name) == value, name
        assert len(response.headers.get_list(name)) == 1, f"{name} sent twice"


@pytest.fixture(autouse=True)
def fresh_limiter():
    security.admin_limiter.reset()
    yield
    security.admin_limiter.reset()


@pytest.fixture
async def spa_client(tmp_path, monkeypatch):
    """The app serving a built frontend (as in production), from a tiny fake dist."""
    (tmp_path / "index.html").write_text(
        '<!doctype html><html lang="es-MX"><head><title>Marchante</title></head><body></body></html>'
    )
    (tmp_path / "robots.txt").write_text("User-agent: *\n")
    monkeypatch.setattr("app.main.get_settings", lambda: type("S", (), {"frontend_dist": str(tmp_path)})())
    wrapped = SecurityHeaders(create_app())
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=wrapped), base_url="http://testserver") as c:
        yield c


def test_csp_allows_only_what_the_app_uses():
    directives = dict(d.split(" ", 1) for d in CONTENT_SECURITY_POLICY.split("; "))
    assert directives["default-src"] == "'self'"
    assert directives["script-src"] == "'self'"
    assert directives["style-src"] == "'self'"
    assert directives["connect-src"] == "'self'"
    assert directives["frame-ancestors"] == "'none'"
    assert "unsafe-inline" not in CONTENT_SECURITY_POLICY
    assert "unsafe-eval" not in CONTENT_SECURITY_POLICY
    assert "http" not in CONTENT_SECURITY_POLICY  # no third-party origin


def test_csp_keeps_fonts_and_images_on_this_site():
    """SPEC 07: the self-hosted font and the brand images need nothing beyond 'self'."""
    directives = dict(d.split(" ", 1) for d in CONTENT_SECURITY_POLICY.split("; "))
    assert directives["font-src"] == "'self'"
    assert directives["img-src"] == "'self'"
    assert "data:" not in CONTENT_SECURITY_POLICY
    assert "fonts.googleapis" not in CONTENT_SECURITY_POLICY


async def test_headers_on_an_api_response(client):
    await make_stall()
    response = await client.get("/api/stalls/pubTEST1")
    assert response.status_code == 200
    assert_security_headers(response)
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-robots-tag"] == "noindex, nofollow"


async def test_headers_on_an_api_404(client):
    response = await client.get("/api/no-such-thing")
    assert response.status_code == 404
    assert_security_headers(response)
    assert response.headers["cache-control"] == "no-store"


async def test_headers_on_a_webhook_rejection(client):
    response = await client.post("/webhooks/pey", content=b"{}", headers={"webhook-id": "x"})
    assert response.status_code == 401
    assert_security_headers(response)


async def test_headers_on_an_unexpected_error():
    """An exception that escapes every handler still gets the headers on its 500."""
    broken = create_app()

    @broken.get("/boom")
    async def boom() -> None:
        raise RuntimeError("boom")

    transport = httpx.ASGITransport(app=SecurityHeaders(broken), raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        response = await c.get("/boom")
    assert response.status_code == 500
    assert_security_headers(response)


async def test_headers_on_the_sse_stream(live_server):
    await make_stall()
    async with httpx.AsyncClient(base_url=live_server, timeout=5) as c:
        async with c.stream("GET", "/api/caja/caja-token-test-0001/events") as response:
            assert response.status_code == 200
            assert_security_headers(response)
            assert response.headers["cache-control"] == "no-store"


async def test_headers_on_pages(spa_client):
    for path in ("/", "/privacidad", "/caja/abc", "/dueno/abc", "/admin", "/qr/abc", "/cartel/abc", "/no-existe"):
        response = await spa_client.get(path)
        assert response.status_code == 200, path
        assert_security_headers(response)


async def test_headers_on_a_static_file(spa_client):
    response = await spa_client.get("/robots.txt")
    assert response.status_code == 200
    assert_security_headers(response)


@pytest.mark.parametrize("path", ["/caja/tok", "/dueno/tok", "/admin", "/qr/pub", "/cartel/pub"])
async def test_private_and_printed_pages_are_not_indexable(spa_client, path):
    response = await spa_client.get(path)
    assert response.headers["x-robots-tag"] == "noindex, nofollow"
    assert '<meta name="robots" content="noindex, nofollow" />' in response.text


@pytest.mark.parametrize("path", ["/", "/privacidad"])
async def test_public_pages_are_indexable(spa_client, path):
    response = await spa_client.get(path)
    assert "x-robots-tag" not in response.headers
    assert 'name="robots"' not in response.text


@pytest.mark.parametrize("path", ["/caja/tok", "/dueno/tok", "/admin"])
async def test_private_pages_are_not_cached(spa_client, path):
    assert (await spa_client.get(path)).headers["cache-control"] == "no-store"


@pytest.mark.parametrize("path", ["/", "/privacidad", "/qr/pub", "/cartel/pub"])
async def test_public_pages_keep_revalidation(spa_client, path):
    assert (await spa_client.get(path)).headers["cache-control"] == "no-cache"


async def test_no_store_on_every_private_api(client):
    await make_stall()
    for path in (
        "/api/caja/caja-token-test-0001",
        "/api/caja/caja-token-test-0001/payments",
        "/api/owner/owner-caja-token-test-0001",
        "/api/owner/owner-caja-token-test-0001/summary",
        "/api/public/demo",
    ):
        response = await client.get(path)
        assert response.status_code == 200, path
        assert response.headers["cache-control"] == "no-store", path
        assert response.headers["x-robots-tag"] == "noindex, nofollow", path
    response = await client.get("/api/admin/stalls", headers={"X-Admin-Token": "test-admin-token"})
    assert response.headers["cache-control"] == "no-store"


def test_the_deployed_app_is_wrapped():
    assert isinstance(app, SecurityHeaders)


# --- Admin limiter ----------------------------------------------------------------


class FakeClock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def test_limiter_blocks_after_ten_failures_and_unblocks_after_ten_minutes():
    clock = FakeClock()
    limiter = AdminLimiter(clock)
    for _ in range(ADMIN_MAX_FAILURES - 1):
        limiter.record_failure("1.1.1.1")
    assert not limiter.blocked("1.1.1.1")
    limiter.record_failure("1.1.1.1")
    assert limiter.blocked("1.1.1.1")
    clock.now += ADMIN_BLOCK_SECONDS - 1
    assert limiter.blocked("1.1.1.1")
    clock.now += 1
    assert not limiter.blocked("1.1.1.1")
    limiter.record_failure("1.1.1.1")  # the count starts over after a block
    assert not limiter.blocked("1.1.1.1")


def test_limiter_forgets_failures_older_than_the_window():
    clock = FakeClock()
    limiter = AdminLimiter(clock)
    for _ in range(ADMIN_MAX_FAILURES - 1):
        limiter.record_failure("1.1.1.1")
    clock.now += ADMIN_WINDOW_SECONDS
    limiter.record_failure("1.1.1.1")
    assert not limiter.blocked("1.1.1.1")


def test_limiter_is_per_ip_and_a_success_resets():
    limiter = AdminLimiter(FakeClock())
    for _ in range(ADMIN_MAX_FAILURES - 1):
        limiter.record_failure("1.1.1.1")
    limiter.record_failure("2.2.2.2")
    assert not limiter.blocked("2.2.2.2")
    limiter.record_success("1.1.1.1")
    limiter.record_failure("1.1.1.1")
    assert not limiter.blocked("1.1.1.1")


def test_limiter_memory_is_bounded(monkeypatch):
    monkeypatch.setattr(security, "ADMIN_MAX_TRACKED_IPS", 50)
    limiter = AdminLimiter(FakeClock())
    for i in range(500):
        limiter.record_failure(f"10.0.{i // 256}.{i % 256}")
    assert len(limiter._failures) <= 50


def test_limiter_prunes_at_most_once_a_second(monkeypatch):
    monkeypatch.setattr(security, "ADMIN_MAX_TRACKED_IPS", 10)
    clock = FakeClock()
    limiter = AdminLimiter(clock)
    prunes: list[float] = []
    real = limiter._prune
    monkeypatch.setattr(limiter, "_prune", lambda now: (prunes.append(now), real(now)))
    for i in range(200):  # all within the same second
        limiter.record_failure(f"10.1.0.{i}")
    assert len(prunes) == 1
    assert len(limiter._failures) <= 10


async def test_admin_api_answers_429_after_ten_bad_tokens(client):
    bad = {"X-Admin-Token": "wrong", "Fly-Client-IP": "203.0.113.7"}
    good = {"X-Admin-Token": "test-admin-token", "Fly-Client-IP": "203.0.113.7"}
    for _ in range(ADMIN_MAX_FAILURES):
        assert (await client.get("/api/admin/stalls", headers=bad)).status_code == 401
    response = await client.get("/api/admin/stalls", headers=good)
    assert response.status_code == 429  # even the right token, while blocked
    assert response.json()["detail"] == "Demasiados intentos. Espera 10 minutos e intenta de nuevo."
    assert_security_headers(response)
    # Another address is not affected.
    other = {"X-Admin-Token": "test-admin-token", "Fly-Client-IP": "198.51.100.1"}
    assert (await client.get("/api/admin/stalls", headers=other)).status_code == 200


async def test_admin_api_counts_only_failures(client):
    good = {"X-Admin-Token": "test-admin-token", "Fly-Client-IP": "203.0.113.8"}
    for _ in range(ADMIN_MAX_FAILURES * 2):
        assert (await client.get("/api/admin/stalls", headers=good)).status_code == 200


async def test_admin_api_missing_token_counts_as_a_failure(client):
    for _ in range(ADMIN_MAX_FAILURES):
        assert (await client.get("/api/admin/stalls", headers={"Fly-Client-IP": "203.0.113.9"})).status_code == 401
    assert (await client.get("/api/admin/stalls", headers={"Fly-Client-IP": "203.0.113.9"})).status_code == 429


async def test_admin_api_without_fly_header_uses_the_peer_address(client):
    for _ in range(ADMIN_MAX_FAILURES):
        await client.get("/api/admin/stalls", headers={"X-Admin-Token": "wrong"})
    assert (await client.get("/api/admin/stalls", headers={"X-Admin-Token": "test-admin-token"})).status_code == 429


async def test_admin_token_is_compared_in_constant_time(client, monkeypatch):
    calls: list[tuple[bytes, bytes]] = []
    real = hmac.compare_digest

    def spy(a, b):
        calls.append((a, b))
        return real(a, b)

    monkeypatch.setattr(security.hmac, "compare_digest", spy)
    assert (await client.get("/api/admin/stalls", headers={"X-Admin-Token": "wrong"})).status_code == 401
    assert (await client.get("/api/admin/stalls", headers={"X-Admin-Token": "test-admin-token"})).status_code == 200
    assert calls == [(b"wrong", b"test-admin-token"), (b"test-admin-token", b"test-admin-token")]


async def test_voice_bank_cache_headers(spa_client, tmp_path):
    """SPEC 05 section 6.5: hashed clips are immutable, the manifest is revalidated."""
    voz = tmp_path / "voz"
    voz.mkdir()
    (voz / "manifest.json").write_text('{"clips": {}}')
    (voz / "pilon.0123abcd.mp3").write_bytes(b"ID3fake")

    clip = await spa_client.get("/voz/pilon.0123abcd.mp3")
    assert clip.status_code == 200
    assert clip.headers["cache-control"] == "public, max-age=31536000, immutable"
    assert clip.headers["content-type"] == "audio/mpeg"
    assert_security_headers(clip)

    manifest = await spa_client.get("/voz/manifest.json")
    assert manifest.status_code == 200
    assert manifest.headers["cache-control"] == "no-cache"
    assert manifest.json() == {"clips": {}}

    # A missing clip or manifest is a 404, not the app's HTML.
    assert (await spa_client.get("/voz/rec-p-001.ffffffff.mp3")).status_code == 404
    (voz / "manifest.json").unlink()
    assert (await spa_client.get("/voz/manifest.json")).status_code == 404
    # Other static files keep their default caching.
    assert "immutable" not in (await spa_client.get("/robots.txt")).headers.get("cache-control", "")


async def test_private_pages_point_at_their_own_manifest(spa_client, tmp_path):
    """SPEC 06 section 4.1: the server's HTML for /caja/{token} and /dueno/{token}
    links that page's manifest and titles it for the iPhone home screen."""
    (tmp_path / "index.html").write_text(
        '<!doctype html><html lang="es-MX"><head><link rel="manifest" href="/manifest.webmanifest" />'
        "<title>Marchante</title></head><body></body></html>"
    )
    # The fixture read index.html at startup; rebuild the app on the new file.
    wrapped = SecurityHeaders(create_app())
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=wrapped), base_url="http://testserver") as c:
        caja = (await c.get("/caja/abc-123_XYZ")).text
        owner = (await c.get("/dueno/own-456")).text
        public = (await c.get("/")).text
        odd = (await c.get('/caja/a"b<c')).text
    assert '<link rel="manifest" href="/api/caja/abc-123_XYZ/manifest.webmanifest" />' in caja
    assert '<meta name="apple-mobile-web-app-title" content="Caja" />' in caja
    assert "/manifest.webmanifest\"" not in caja.replace("abc-123_XYZ/manifest.webmanifest", "")
    assert '<link rel="manifest" href="/api/owner/own-456/manifest.webmanifest" />' in owner
    assert '<meta name="apple-mobile-web-app-title" content="Mi puesto" />' in owner
    # Public pages are not changed.
    assert '<link rel="manifest" href="/manifest.webmanifest" />' in public
    assert "apple-mobile-web-app-title" not in public
    # Whatever is in the address, it cannot break out of the attribute.
    assert 'href="/api/caja/a%22b%3Cc/manifest.webmanifest"' in odd


async def test_service_worker_is_revalidated_on_every_load(spa_client, tmp_path):
    (tmp_path / "sw.js").write_text("self.addEventListener('fetch', () => {});")
    response = await spa_client.get("/sw.js")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-cache"
    assert_security_headers(response)


async def test_only_the_public_page_carries_the_share_image(spa_client):
    """SPEC 07 section 5: the Open Graph image tags are on / and nowhere else."""
    public = (await spa_client.get("/")).text
    assert '<meta property="og:image" content="https://marchante.test/share.png" />' in public
    assert '<meta property="og:image:width" content="1200" />' in public
    assert '<meta property="og:image:height" content="630" />' in public
    assert '<meta name="twitter:card" content="summary_large_image" />' in public
    assert public.count("og:image\"") == 1
    for path in ("/privacidad", "/admin", "/qr/pubX", "/cartel/pubX", "/caja/tok", "/dueno/tok"):
        assert "og:image" not in (await spa_client.get(path)).text, path
