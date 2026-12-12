"""Owner API: the stall's pilón rule, behind the private owner link (ADR-13).

GET /api/owner/{owner_token}                        stall name and pilón settings
PUT /api/owner/{owner_token}/pilon                  replace the pilón settings (validated here)
GET /api/owner/{owner_token}/manifest.webmanifest   install the owner page as an app

The owner's devices ("Celulares") are in `app.devices`.

The owner's sales summary, behind the same link, is in `app.summary`.

Changes apply to payments inserted afterwards; past payments keep their snapshot
and each payer's `count_since_reward` is left as it is (SPEC 02 section 5.6).
"""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import session_dep
from app.models import PILON_EVERY_MAX, PILON_EVERY_MIN, Stall
from app.stalls import NOT_FOUND
from app.webmanifest import manifest_response

router = APIRouter(prefix="/api/owner")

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


async def stall_by_owner_token(session: AsyncSession, owner_token: str) -> Stall:
    stall = await session.scalar(select(Stall).where(Stall.owner_token == owner_token))
    if stall is None:
        raise HTTPException(status_code=404, detail=NOT_FOUND)
    return stall


@router.get("/{owner_token}")
async def owner_stall(
    owner_token: str, session: Annotated[AsyncSession, Depends(session_dep)]
) -> dict[str, Any]:
    stall = await stall_by_owner_token(session, owner_token)
    return {"name": stall.name, "pilon": settings_out(stall)}


@router.get("/{owner_token}/manifest.webmanifest")
async def owner_manifest(owner_token: str, session: Annotated[AsyncSession, Depends(session_dep)]) -> Response:
    """Install the owner page as an app; only for a valid owner link (else 404)."""
    try:
        await stall_by_owner_token(session, owner_token)
    except HTTPException as exc:
        raise HTTPException(status_code=404, detail="Not found") from exc
    return manifest_response("dueno", owner_token)


@router.put("/{owner_token}/pilon")
async def update_pilon(
    owner_token: str,
    settings: PilonSettings,
    session: Annotated[AsyncSession, Depends(session_dep)],
) -> dict[str, Any]:
    stall = await stall_by_owner_token(session, owner_token)
    stall.pilon_enabled = settings.enabled
    stall.pilon_every = settings.every
    stall.pilon_say_progress = settings.say_progress
    stall.pilon_min_centavos = settings.min_centavos
    await session.commit()
    return settings_out(stall)
