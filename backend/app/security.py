"""Security headers on every response, and the admin token brute-force limiter.

Private links (`/caja/{token}`, `/dueno/{token}`) are keys in a URL (ADR-13), so
every response says: never send a Referer (ADR-17), never frame this page, run
only our own scripts, and do not index or cache anything private.

`SecurityHeaders` is a plain ASGI wrapper placed OUTSIDE the FastAPI app (see
`app.main`), so it also covers the 500 page that Starlette's outermost error
middleware writes, streamed responses (SSE) and 404s.
"""

import hmac
import time
from collections import deque
from collections.abc import Callable
from threading import Lock

from starlette.types import ASGIApp, Message, Receive, Scope, Send

# Only what the app uses: its own scripts, styles, images, API/SSE and manifest.
# React sets inline styles through the CSSOM (`element.style`), which
# `style-src 'self'` allows; no inline <script> or style attribute exists in the
# built HTML. No data: URIs: the QR is inline SVG and every icon is a file.
CONTENT_SECURITY_POLICY = "; ".join(
    (
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self'",
        "font-src 'self'",
        "connect-src 'self'",
        "manifest-src 'self'",
        "worker-src 'self'",
        "media-src 'self'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    )
)

PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=(), payment=()"

BASE_HEADERS: tuple[tuple[bytes, bytes], ...] = (
    (b"referrer-policy", b"no-referrer"),
    (b"x-content-type-options", b"nosniff"),
    (b"strict-transport-security", b"max-age=31536000; includeSubDomains"),
    (b"x-frame-options", b"DENY"),
    (b"content-security-policy", CONTENT_SECURITY_POLICY.encode()),
    (b"permissions-policy", PERMISSIONS_POLICY.encode()),
)

ROBOTS_NOINDEX = b"noindex, nofollow"
NO_STORE = b"no-store"

# Pages and APIs that hold or lead to a private key, or that no search engine
# should list (the QR page and the poster carry a stall's payment code).
NOINDEX_PREFIXES = (
    "/caja/",
    "/dueno/",
    "/mi-puesto/",
    "/entrar",
    "/admin",
    "/api/",
    "/webhooks/",
    "/qr/",
    "/cartel/",
)
# Pages whose HTML is someone's private screen: never cached by the browser or a proxy.
PRIVATE_PAGE_PREFIXES = ("/caja/", "/dueno/", "/mi-puesto/", "/entrar", "/admin")


def _matches(path: str, prefixes: tuple[str, ...]) -> bool:
    return any(path == p.rstrip("/") or path.startswith(p) for p in prefixes)


def is_noindex(path: str) -> bool:
    return _matches(path, NOINDEX_PREFIXES)


def is_no_store(path: str) -> bool:
    return path.startswith("/api/") or path == "/api" or _matches(path, PRIVATE_PAGE_PREFIXES)


class SecurityHeaders:
    """ASGI wrapper that adds the security headers to every HTTP response."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    def __getattr__(self, name: str):
        # Behave like the wrapped app for callers that inspect it (tests, tools).
        return getattr(self.app, name)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        path: str = scope.get("path", "")
        extra: list[tuple[bytes, bytes]] = list(BASE_HEADERS)
        if is_noindex(path):
            extra.append((b"x-robots-tag", ROBOTS_NOINDEX))
        no_store = is_no_store(path)
        replaced = {name for name, _ in extra} | ({b"cache-control"} if no_store else set())
        if no_store:
            extra.append((b"cache-control", NO_STORE))

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                kept = [(k, v) for k, v in message.get("headers", []) if k.lower() not in replaced]
                message = {**message, "headers": kept + extra}
            await send(message)

        await self.app(scope, receive, send_with_headers)


# --- Admin token brute-force limiter -------------------------------------------

ADMIN_MAX_FAILURES = 10
ADMIN_WINDOW_SECONDS = 10 * 60
ADMIN_BLOCK_SECONDS = 10 * 60
# Bounds the limiter's memory if many addresses fail once each.
ADMIN_MAX_TRACKED_IPS = 10_000


class AdminLimiter:
    """Failed `X-Admin-Token` attempts per client IP, in process memory.

    In-process state is acceptable because Marchante runs as a single machine
    with a single process (ADR-8, fly.toml); a restart forgets the counts, which
    costs an attacker at most one more window. After ADMIN_MAX_FAILURES failures
    within ADMIN_WINDOW_SECONDS, the address gets 429 for ADMIN_BLOCK_SECONDS,
    whatever token it sends. Only failures count; a success clears the address.
    """

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self.clock = clock
        self._failures: dict[str, deque[float]] = {}
        self._blocked_until: dict[str, float] = {}
        self._lock = Lock()
        self._last_prune = float("-inf")

    def blocked(self, ip: str) -> bool:
        with self._lock:
            until = self._blocked_until.get(ip)
            if until is None:
                return False
            if self.clock() < until:
                return True
            del self._blocked_until[ip]
            return False

    def record_failure(self, ip: str) -> None:
        now = self.clock()
        with self._lock:
            window = self._failures.setdefault(ip, deque())
            window.append(now)
            while window and window[0] <= now - ADMIN_WINDOW_SECONDS:
                window.popleft()
            if len(window) >= ADMIN_MAX_FAILURES:
                self._blocked_until[ip] = now + ADMIN_BLOCK_SECONDS
                del self._failures[ip]
            # Pruning scans every entry, so under a flood of addresses it runs at
            # most once a second; between prunes the oldest entry is dropped.
            if len(self._failures) > ADMIN_MAX_TRACKED_IPS:
                if now - self._last_prune >= 1.0:
                    self._last_prune = now
                    self._prune(now)
                while len(self._failures) > ADMIN_MAX_TRACKED_IPS:
                    del self._failures[next(iter(self._failures))]

    def record_success(self, ip: str) -> None:
        with self._lock:
            self._failures.pop(ip, None)

    def reset(self) -> None:
        with self._lock:
            self._failures.clear()
            self._blocked_until.clear()

    def _prune(self, now: float) -> None:
        for ip in [ip for ip, w in self._failures.items() if not w or w[-1] <= now - ADMIN_WINDOW_SECONDS]:
            del self._failures[ip]
        for ip in [ip for ip, until in self._blocked_until.items() if until <= now]:
            del self._blocked_until[ip]
        # Still too many: forget the oldest addresses rather than grow without bound.
        while len(self._failures) > ADMIN_MAX_TRACKED_IPS:
            del self._failures[next(iter(self._failures))]


admin_limiter = AdminLimiter()


def tokens_match(given: str, expected: str) -> bool:
    """Constant-time comparison, so response time does not reveal the token."""
    return hmac.compare_digest(given.encode(), expected.encode())
