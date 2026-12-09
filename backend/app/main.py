"""FastAPI application: API under /api, webhooks under /webhooks, SPA for the rest."""

import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app import admin, stalls, webhooks
from app.config import get_settings
from app.db import dispose_engine, get_engine

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


@asynccontextmanager
async def lifespan(_: FastAPI):
    yield
    await dispose_engine()


def create_app() -> FastAPI:
    app = FastAPI(title="Marchante", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.include_router(webhooks.router)
    app.include_router(admin.router)
    app.include_router(stalls.router)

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
