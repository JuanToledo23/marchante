"""Gzip for the text the app serves: HTML, JavaScript, CSS, JSON, web manifests.

The voice bank's manifest alone is about 440 KB of JSON, loaded by the home page
and by every Caja; gzip brings it to a tenth of that. Brotli would need a new
runtime dependency, so only gzip is offered.

Only the media types in COMPRESSIBLE are touched (an allow-list, not
Starlette's deny-list): the live event stream (`text/event-stream`) is never
compressed or buffered, so a payment still reaches the Caja the moment it is
sent, and MP3s, images and fonts, already compressed, go out as they are.
Headers are left alone apart from `Content-Encoding`, `Content-Length` and
`Vary: Accept-Encoding` on a compressed response; cache headers do not change.
"""

from starlette.datastructures import Headers
from starlette.middleware.gzip import GZipMiddleware, GZipResponder
from starlette.types import ASGIApp, Message, Receive, Scope, Send

COMPRESSIBLE = frozenset(
    {
        "text/html",
        "text/css",
        "text/javascript",
        "application/javascript",
        "application/json",
        "application/manifest+json",
    }
)

# Below this a response is sent as is: gzip would barely save anything.
MINIMUM_SIZE = 500
# Level 6: nearly the size of level 9 for much less CPU on every request.
COMPRESS_LEVEL = 6


def is_compressible(content_type: str) -> bool:
    return content_type.partition(";")[0].strip().lower() in COMPRESSIBLE


class _TextOnlyGZipResponder(GZipResponder):
    async def send_with_compression(self, message: Message) -> None:
        await super().send_with_compression(message)
        if message["type"] != "http.response.start":
            return
        if self.content_encoding_set or self.partial_response or self.content_type_is_excluded:
            return  # already passed through untouched by Starlette
        if not is_compressible(Headers(raw=message.get("headers", [])).get("content-type", "")):
            # Not text: send the held start message now and every body message
            # after it as it comes (Starlette's "excluded" path).
            self.content_type_is_excluded = True
            await self.send(self.initial_message)


class CompressText(GZipMiddleware):
    """Starlette's GZipMiddleware restricted to COMPRESSIBLE media types."""

    def __init__(self, app: ASGIApp) -> None:
        super().__init__(app, minimum_size=MINIMUM_SIZE, compresslevel=COMPRESS_LEVEL)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or "gzip" not in Headers(scope=scope).get("accept-encoding", ""):
            # Starlette's own path: nothing compressed, Vary still added to text.
            await super().__call__(scope, receive, send)
            return
        responder = _TextOnlyGZipResponder(
            self.app,
            self.minimum_size,
            compresslevel=self.compresslevel,
            thread_minimum_size=self.thread_minimum_size,
            exclude_content_types=self.exclude_content_types,
        )
        await responder(scope, receive, send)

