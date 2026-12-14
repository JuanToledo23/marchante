"""Owner API: the stall's pilón rule, behind the private owner link (ADR-13)
or, for a stall linked to an owner's phone, behind the owner's session (SPEC 09).

GET /api/owner/{owner_token}                        stall name and pilón settings
PUT /api/owner/{owner_token}/pilon                  replace the pilón settings (validated here)
GET /api/owner/{owner_token}/manifest.webmanifest   install the owner page as an app

Every owner endpoint (here, in `app.summary` and in `app.devices`) also exists
under /api/mi-puesto/{public_id}, authorized by the session cookie instead
(`owner_route`, `resolve_owner_stall`). Once a stall has an owner, its token
link answers 410 with no stall data (ADR-37).

The owner's devices ("Celulares") are in `app.devices`.

The owner's sales summary, behind the same link, is in `app.summary`.

Changes apply to payments inserted afterwards; past payments keep their snapshot
and each payer's `count_since_reward` is left as it is (SPEC 02 section 5.6).
"""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import session_dep
from app.models import PILON_EVERY_MAX, PILON_EVERY_MIN, Stall
from app.owner_auth import owner_from_cookie, stall_for_owner_request
from app.signup import owner_extras, refresh_for_owner, utc_now
from app.stalls import NOT_FOUND
from app.webmanifest import manifest_response

router = APIRouter()

TOKEN_PREFIX = "/api/owner/{owner_token}"
SESSION_PREFIX = "/api/mi-puesto/{public_id}"
# The token link of a stall that now opens with the owner's phone.
MOVED = "Este puesto ahora se abre con tu celular."


def owner_route(router: APIRouter, method: str, suffix: str = "", **kwargs: Any):
    """Register one owner endpoint under both doors: the owner link and the session.

    The endpoint reads its stall with `resolve_owner_stall(request, session)`,
    which tells the two apart by the path parameter.
    """

    def register(endpoint):
        for prefix in (TOKEN_PREFIX, SESSION_PREFIX):
            router.add_api_route(prefix + suffix, endpoint, methods=[method], **kwargs)
        return endpoint

    return register

# "Compra mínima" stepper: 10 to 1,000 pesos in steps of 10 pesos.
MIN_PURCHASE_MIN_CENTAVOS = 10 * 100
MIN_PURCHASE_MAX_CENTAVOS = 1000 * 100
MIN_PURCHASE_STEP_CENTAVOS = 10 * 100


class PilonSettings(BaseModel):
    """The whole rule. Strict types: "5" or 1 for a boolean are rejected with 422."""

    model_config = ConfigDict(extra="forbid")

    enabled: StrictBool
    every: StrictInt = Field(ge=PILON_EVERY_MIN, le=PILON_EVERY_MAX)
    say_progress: StrictBool
    # Null: every purchase counts.
    min_centavos: StrictInt | None = Field(ge=MIN_PURCHASE_MIN_CENTAVOS, le=MIN_PURCHASE_MAX_CENTAVOS)

    @field_validator("min_centavos")
    @classmethod
    def whole_steps_of_ten_pesos(cls, value: int | None) -> int | None:
        if value is not None and value % MIN_PURCHASE_STEP_CENTAVOS:
            raise ValueError("must be a multiple of 10 pesos")
        return value


def settings_out(stall: Stall) -> dict[str, Any]:
    return {
        "enabled": stall.pilon_enabled,
        "every": stall.pilon_every,
        "say_progress": stall.pilon_say_progress,
        "min_centavos": stall.pilon_min_centavos,
    }


async def stall_by_owner_token(
    session: AsyncSession, owner_token: str, request: Request | None = None, *, for_update: bool = False
) -> Stall:
    """The stall of an owner link. 404 unknown; 410 once the stall has an owner.

    The 410 carries no stall data. Only when this request already holds that
    owner's session does it say where the panel is now (`moved_to`).
    """
    query = select(Stall).where(Stall.owner_token == owner_token)
    if for_update:
        query = query.with_for_update()
    stall = await session.scalar(query)
    if stall is None:
        raise HTTPException(status_code=404, detail=NOT_FOUND)
    if stall.owner_id is not None:
        moved_to = None
        if request is not None:
            owner = await owner_from_cookie(request, session)
            if owner is not None and owner.id == stall.owner_id:
                moved_to = f"/mi-puesto/{stall.public_id}"
        raise HTTPException(status_code=410, detail={"message": MOVED, "moved_to": moved_to})
    return stall


async def resolve_owner_stall(request: Request, session: AsyncSession, *, for_update: bool = False) -> Stall:
    """The stall of an owner endpoint, through whichever door the request came."""
    params = request.path_params
    if "public_id" in params:
        return await stall_for_owner_request(request, session, params["public_id"], for_update=for_update)
    return await stall_by_owner_token(session, params["owner_token"], request, for_update=for_update)


@owner_route(router, "GET")
async def owner_stall(request: Request, session: Annotated[AsyncSession, Depends(session_dep)]) -> dict[str, Any]:
    stall = await resolve_owner_stall(request, session)
    # SPEC 10: a stall whose account is in review asks pey at most once a minute.
    await refresh_for_owner(session, stall)
    return {"name": stall.name, "pilon": settings_out(stall), **await owner_extras(session, stall)}


@router.get(TOKEN_PREFIX + "/manifest.webmanifest")
async def owner_manifest(owner_token: str, session: Annotated[AsyncSession, Depends(session_dep)]) -> Response:
    """Install the owner page as an app; only for a valid owner link (else 404)."""
    try:
        await stall_by_owner_token(session, owner_token)
    except HTTPException as exc:
        raise HTTPException(status_code=404, detail="Not found") from exc
    return manifest_response("dueno", owner_token)


@router.get(SESSION_PREFIX + "/manifest.webmanifest")
async def session_manifest(public_id: str, session: Annotated[AsyncSession, Depends(session_dep)]) -> Response:
    """Install /mi-puesto/{public_id} as an app. Browsers fetch manifests without
    cookies, so this needs no session; it holds no stall data, only the page's own
    path (the public id is already on the stall's public QR page). 404 unless the
    stall exists and has an owner."""
    stall = await session.scalar(select(Stall).where(Stall.public_id == public_id, Stall.owner_id.is_not(None)))
    if stall is None:
        raise HTTPException(status_code=404, detail="Not found")
    return manifest_response("mi-puesto", public_id)


@owner_route(router, "PUT", "/pilon")
async def update_pilon(
    request: Request,
    settings: PilonSettings,
    session: Annotated[AsyncSession, Depends(session_dep)],
) -> dict[str, Any]:
    stall = await resolve_owner_stall(request, session)
    stall.pilon_enabled = settings.enabled
    stall.pilon_every = settings.every
    stall.pilon_say_progress = settings.say_progress
    stall.pilon_min_centavos = settings.min_centavos
    if stall.pilon_saved_at is None:  # checklist row "Tu pilón" (SPEC 10)
        stall.pilon_saved_at = utc_now()
    await session.commit()
    return settings_out(stall)
