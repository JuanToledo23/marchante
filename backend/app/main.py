"""FastAPI application: API under /api, webhooks under /webhooks, SPA for the rest."""

import logging
import re
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app import admin, owner, stalls, summary, webhooks
from app.config import get_settings
from app.db import dispose_engine, get_engine
from app.reconcile import Reconciler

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
    app.include_router(owner.router)
    app.include_router(summary.router)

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
        if (dist_path / "assets").is_dir():
            app.mount("/assets", StaticFiles(directory=dist_path / "assets"), name="assets")

        @app.get("/{path:path}", include_in_schema=False)
        async def spa(path: str) -> FileResponse:
            candidate = (dist_path / path).resolve()
            if path and candidate.is_file() and candidate.is_relative_to(dist_path):
                return FileResponse(candidate)
            return FileResponse(index, headers={"Cache-Control": "no-cache"})

    return app


app = create_app()
