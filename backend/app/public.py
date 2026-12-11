"""Public data for the home page and the printed pages. Nothing private here.

GET /api/public/demo   the demo stall's Caja and QR paths, when one is configured
GET /api/public/site   the site's public host, printed on the QR page and poster
"""

from typing import Annotated, Any
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db import session_dep
from app.models import Stall

router = APIRouter(prefix="/api/public")


@router.get("/demo")
async def demo(session: Annotated[AsyncSession, Depends(session_dep)]) -> dict[str, Any]:
    """The demo stall is a real stall (ADR-19); its Caja link is public on purpose.

    Enabled only when both settings are set and name the same existing stall.
    The demo stall's owner link is never returned.
    """
    settings = get_settings()
    public_id = settings.demo_stall_public_id.strip()
    caja_token = settings.demo_caja_token.strip()
    if not public_id or not caja_token:
        return {"enabled": False}
    stall = await session.scalar(
        select(Stall).where(Stall.public_id == public_id, Stall.caja_token == caja_token)
    )
    if stall is None:
        return {"enabled": False}
    return {"enabled": True, "caja_path": f"/caja/{stall.caja_token}", "qr_path": f"/qr/{stall.public_id}"}


@router.get("/site")
async def site() -> dict[str, str]:
    """Host of APP_BASE_URL, for "Aviso de privacidad: {host}/privacidad" on paper."""
    base = get_settings().app_base_url
    return {"host": urlsplit(base).netloc or base}
