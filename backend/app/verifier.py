"""Who sends and checks the SMS code (SPEC 09, ADR-40).

Two implementations behind one small interface:

- `TwilioVerifier`: Twilio Verify's REST API v2, called with httpx (the client
  already used for pey), no SDK. Used when TWILIO_ACCOUNT_SID,
  TWILIO_AUTH_TOKEN and TWILIO_VERIFY_SERVICE_SID are all set.
- `FakeVerifier`: local use and tests. It sends nothing and accepts exactly
  LOGIN_FAKE_CODE. Allowed only when every check in `fake_refusal` passes: no
  TWILIO_* value, a code of exactly 6 ASCII digits, no FLY_APP_NAME (Fly sets
  it on every machine) and an APP_BASE_URL that is not https. Anything else
  gives no verifier and one error line naming why.

With neither, `get_verifier()` is None and the login endpoints answer 503; the
rest of the app is unaffected. No phone number or code is ever logged whole.
"""

import enum
import hmac
import logging
import os
import re
from typing import Protocol

import httpx

from app.config import get_settings
from app.phones import mask

log = logging.getLogger(__name__)

TWILIO_VERIFY_BASE = "https://verify.twilio.com/v2"


class CheckResult(enum.Enum):
    APPROVED = "approved"
    # Wrong code; the verification is still pending.
    WRONG = "wrong"
    # Twilio no longer has it: expired (10 min), already used, or too many checks.
    EXPIRED = "expired"


class VerifierError(Exception):
    """The provider could not send or check. The message is safe to log."""


class VerifierRateLimited(VerifierError):
    """The provider refused because of its own limits (HTTP 429)."""


class Verifier(Protocol):
    async def start(self, phone_e164: str) -> None: ...

    async def check(self, phone_e164: str, code: str) -> CheckResult: ...


class FakeVerifier:
    def __init__(self, code: str) -> None:
        self.code = code

    async def start(self, phone_e164: str) -> None:
        log.info("fake verifier: code 'sent' to %s (no SMS)", mask(phone_e164))

    async def check(self, phone_e164: str, code: str) -> CheckResult:
        if hmac.compare_digest(code.encode(), self.code.encode()):
            return CheckResult.APPROVED
        return CheckResult.WRONG


class TwilioVerifier:
    def __init__(self, account_sid: str, auth_token: str, service_sid: str, timeout: float = 15.0) -> None:
        self.auth = (account_sid, auth_token)
        self.service_sid = service_sid
        self.timeout = timeout

    async def _post(self, path: str, data: dict[str, str]) -> httpx.Response:
        url = f"{TWILIO_VERIFY_BASE}/Services/{self.service_sid}/{path}"
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                return await client.post(url, data=data, auth=self.auth)
        except httpx.HTTPError as exc:
            raise VerifierError(f"request to Twilio failed: {type(exc).__name__}") from exc

    async def start(self, phone_e164: str) -> None:
        response = await self._post("Verifications", {"To": phone_e164, "Channel": "sms", "Locale": "es"})
        if response.status_code == 429:
            raise VerifierRateLimited("Twilio returned HTTP 429 on start")
        if response.status_code not in (200, 201):
            raise VerifierError(f"Twilio returned HTTP {response.status_code} on start ({_error_code(response)})")

    async def check(self, phone_e164: str, code: str) -> CheckResult:
        response = await self._post("VerificationCheck", {"To": phone_e164, "Code": code})
        # Twilio deletes a verification once it expires, is approved or reaches
        # its maximum checks; checking it then is 404 (Verify docs).
        if response.status_code == 404:
            return CheckResult.EXPIRED
        if response.status_code == 429:
            raise VerifierRateLimited("Twilio returned HTTP 429 on check")
        if response.status_code not in (200, 201):
            raise VerifierError(f"Twilio returned HTTP {response.status_code} on check ({_error_code(response)})")
        try:
            status = response.json().get("status")
        except ValueError as exc:
            raise VerifierError("Twilio check response is not JSON") from exc
        return CheckResult.APPROVED if status == "approved" else CheckResult.WRONG


def _error_code(response: httpx.Response) -> str:
    try:
        return f"code {response.json().get('code')}"
    except Exception:
        return "no error code"


FAKE_CODE_FORMAT = re.compile(r"[0-9]{6}")


def fake_refusal(fake_code: str, twilio: tuple[str, ...], app_base_url: str) -> str | None:
    """Why the fake verifier must not run here, or None when it may.

    The fake accepts a fixed code, so it must never answer in production: any
    sign of a real deployment refuses it. The message never contains the code.
    """
    if any(twilio):
        return "a TWILIO_* value is set"
    if not FAKE_CODE_FORMAT.fullmatch(fake_code):
        return "LOGIN_FAKE_CODE is not exactly 6 digits"
    if os.environ.get("FLY_APP_NAME"):
        return "FLY_APP_NAME is set (running on Fly)"
    if app_base_url.strip().lower().startswith("https://"):
        return "APP_BASE_URL is https"
    return None


def get_verifier() -> Verifier | None:
    settings = get_settings()
    twilio = (settings.twilio_account_sid, settings.twilio_auth_token, settings.twilio_verify_service_sid)
    if all(twilio):
        return TwilioVerifier(*twilio)
    if not settings.login_fake_code:
        return None
    reason = fake_refusal(settings.login_fake_code, twilio, settings.app_base_url)
    if reason is not None:
        log.error("fake login verifier refused: %s; login answers 503", reason)
        return None
    return FakeVerifier(settings.login_fake_code)
