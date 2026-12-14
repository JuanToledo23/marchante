"""Public data for the home page and the printed pages. Nothing private here.

GET /api/public/demo   the demo stall's Caja and QR paths, when one is configured
GET /api/public/site   the site's public host, printed on the QR page and poster
GET /api/public/config the "Ayuda" WhatsApp number, or null (SPEC 10)
GET /api/public/bancos bank names and CoDi flag by CLABE prefix, for the CLABE field (SPEC 10, ADR-48)
"""

import re

from typing import Annotated, Any
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.banks import clabe_prefix_table
from app.config import get_settings
from app.db import session_dep
from app.models import Device, Stall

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
    # The demo's Caja link is a device of the demo stall (SPEC 06), and must be
    # usable: the home page never links to a Caja that would refuse it.
    stall = await session.scalar(
        select(Stall)
        .join(Device, Device.stall_id == Stall.id)
        .where(
            Stall.public_id == public_id,
            Device.token == caja_token,
            Device.active.is_(True),
            Device.deleted_at.is_(None),
        )
    )
    if stall is None:
        return {"enabled": False}
    return {"enabled": True, "caja_path": f"/caja/{caja_token}", "qr_path": f"/qr/{stall.public_id}"}


@router.get("/site")
async def site() -> dict[str, str]:
    """Host of APP_BASE_URL, for "Aviso de privacidad: {host}/privacidad" on paper."""
    base = get_settings().app_base_url
    return {"host": urlsplit(base).netloc or base}


_WHATSAPP_NUMBER = re.compile(r"[0-9]{8,15}")


@router.get("/config")
async def config() -> dict[str, Any]:
    """SUPPORT_WHATSAPP_E164, digits only; anything else counts as not set."""
    number = get_settings().support_whatsapp_e164.strip().removeprefix("+")
    return {"support_whatsapp": number if _WHATSAPP_NUMBER.fullmatch(number) else None}


@router.get("/bancos")
async def banks() -> dict[str, dict[str, str | bool]]:
    """The bank table (`app.banks`) keyed by the first 3 digits of a CLABE:
    {"name": ..., "codi": whether it is in Banxico's CoDi table}."""
    return clabe_prefix_table()
