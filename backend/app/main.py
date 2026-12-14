"""FastAPI application: API under /api, webhooks under /webhooks, SPA for the rest."""

import logging
import re
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Response
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app import admin, amount_charges, devices, owner, owner_auth, public, signup, stalls, summary, webhooks
from app.compression import CompressText
from app.config import get_settings
from app.db import dispose_engine, get_engine
from app.reconcile import Reconciler
from app.security import SecurityHeaders, is_noindex
from app.sharecard import public_page_html
from app.webmanifest import private_page_html

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

# Private links: the Caja token (a stall's payments) and the owner token (its
# pilón rule, ADR-13). Pages live at /caja/… and /dueno/…, their APIs at
# /api/caja/… and /api/owner/….
_PRIVATE_TOKEN_IN_PATH = re.compile(r"(/(?:caja|dueno|owner)/)[^/?\s\"]+")


class MaskPrivateTokens(logging.Filter):
    """Keep the Caja and owner tokens out of access logs (`fly logs`)."""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.args, tuple):
            record.args = tuple(
                _PRIVATE_TOKEN_IN_PATH.sub(r"\1***", a) if isinstance(a, str) else a for a in record.args
            )
        return True


logging.getLogger("uvicorn.access").addFilter(MaskPrivateTokens())

ROBOTS_META = '<meta name="robots" content="noindex, nofollow" />'

# The Chalán's voice bank (SPEC 05 section 6.5). Clip file names carry a hash of
# what they say, so a clip never changes under its name; the manifest that
# names them is checked on every load.
VOICE_PREFIX = "voz/"
VOICE_MANIFEST = "voz/manifest.json"
IMMUTABLE = "public, max-age=31536000, immutable"


# The service worker (SPEC 06 section 5) is checked on every load, so a deploy's
# new worker is picked up at once.
SERVICE_WORKER = "sw.js"


def static_cache_headers(path: str) -> dict[str, str] | None:
    if path == SERVICE_WORKER:
        return {"Cache-Control": "no-cache"}
    return voice_cache_headers(path)


def voice_cache_headers(path: str) -> dict[str, str] | None:
    if path == VOICE_MANIFEST:
        return {"Cache-Control": "no-cache"}
    if path.startswith(VOICE_PREFIX) and path.endswith(".mp3"):
        return {"Cache-Control": IMMUTABLE}
    return None


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Payment recovery runs in this single app process (ADR-10, single machine).
    reconciler = Reconciler(get_settings().reconcile_interval_seconds)
    reconciler.start()
    try:
        yield
    finally:
        await reconciler.stop()
        await dispose_engine()


def create_app() -> FastAPI:
    app = FastAPI(title="Marchante", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.include_router(webhooks.router)
    app.include_router(admin.router)
    app.include_router(stalls.router)
    app.include_router(amount_charges.router)
    app.include_router(owner_auth.router)
    app.include_router(signup.router)
    app.include_router(owner.router)
    app.include_router(summary.router)
    app.include_router(devices.router)
    app.include_router(public.router)

    @app.get("/api/health")
    async def health() -> JSONResponse:
        try:
            async with get_engine().connect() as conn:
                await conn.execute(text("SELECT 1"))
        except Exception:
            return JSONResponse({"ok": False, "db": "unreachable"}, status_code=503)
        return JSONResponse({"ok": True})

    @app.api_route("/api/{rest:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
    async def api_not_found(rest: str) -> None:
        raise HTTPException(status_code=404, detail="Not found")

    dist = get_settings().frontend_dist
    if dist and Path(dist, "index.html").is_file():
        dist_path = Path(dist).resolve()
        index = dist_path / "index.html"
        index_html = index.read_text(encoding="utf-8")
        # Private pages and printed pages also say "noindex" inside the HTML
        # itself, for crawlers that ignore the X-Robots-Tag header.
        noindex_html = index_html.replace("<head>", "<head>\n    " + ROBOTS_META, 1)
        if (dist_path / "assets").is_dir():
            app.mount("/assets", StaticFiles(directory=dist_path / "assets"), name="assets")

        @app.get("/{path:path}", include_in_schema=False)
        async def spa(path: str) -> Response:
            candidate = (dist_path / path).resolve()
            if path and candidate.is_file() and candidate.is_relative_to(dist_path):
                return FileResponse(candidate, headers=static_cache_headers(path))
            if path.startswith(VOICE_PREFIX):
                # A missing clip or manifest is a 404, never the app's HTML: the
                # Caja then speaks with the phone's voice (SPEC 05 section 6.3).
                raise HTTPException(status_code=404, detail="Not found")
            html = noindex_html if is_noindex("/" + path) else index_html
            # /caja/{token}, /dueno/{token} and /mi-puesto/{id} point at their own web manifest.
            html = private_page_html(html, path)
            # Only the public page carries the share image (SPEC 07).
            html = public_page_html(html, path)
            return HTMLResponse(html, headers={"Cache-Control": "no-cache"})

    return app


# The security headers wrap the whole app, outside Starlette's error middleware,
# so even an unexpected 500 carries them (SPEC 04 section 4.5). Text responses
# are gzipped just inside them; the live event stream never is (app.compression).
def serve(inner: FastAPI) -> SecurityHeaders:
    return SecurityHeaders(CompressText(inner))


app = serve(create_app())
