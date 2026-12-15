"""Application settings, read from environment variables (and `.env` in dev)."""

from decimal import Decimal
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


# "Lo que te quedas" (SPEC 08): an average card-terminal commission, used only to
# estimate what the owner would have paid. Fixed on purpose (ADR-36), not an env var.
TERMINAL_FEE_RATE = Decimal("0.04")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"), env_file_encoding="utf-8", extra="ignore"
    )

    database_url: str = "postgresql+asyncpg://marchante:marchante@localhost:5544/marchante"
    pey_api_key: str = ""
    pey_api_base: str = "https://api.pey.mx"
    pey_webhook_secret: str = ""
    admin_token: str = ""
    payer_fingerprint_pepper: str = ""
    app_base_url: str = "http://localhost:8080"
    # Directory with the built frontend (Vite `dist`). Empty disables static serving.
    frontend_dist: str = ""
    # Seconds between SSE heartbeats. See DECISIONS.md (D-SSE-heartbeat).
    sse_heartbeat_seconds: float = 5.0
    # Seconds between payment recovery passes against pey (SPEC 02 section 5.7).
    # 0 disables recovery.
    reconcile_interval_seconds: float = 300.0
    # Optional demo stall for the public home page (SPEC 04 section 4.2). Both must
    # be set and name the same stall, or the home page shows no demo.
    demo_stall_public_id: str = ""
    demo_caja_token: str = ""
    # Owner login by SMS code (SPEC 09). All three Twilio values, or none.
    twilio_account_sid: str = ""
    twilio_auth_token: str = ""
    twilio_verify_service_sid: str = ""
    # Local use and tests only, never in production: accept exactly this code and
    # send no SMS. Ignored when any Twilio value is set.
    login_fake_code: str = ""
    # Most codes sent in any 24 hours, all numbers together (cost ceiling, ADR-43).
    # At the cap "Mandarme el código" answers 503 without calling the provider.
    sms_daily_cap: int = 200
    # Codes one phone or one address may ask for (ADR-54). The 60-second gap
    # between two codes for one phone and the code-check limit are fixed.
    login_codes_per_phone_15min: int = 5
    login_codes_per_phone_day: int = 20
    login_codes_per_ip_hour: int = 30
    # SPEC 10: the "Ayuda" button's WhatsApp number, digits only (e.g. 52XXXXXXXXXX).
    # Empty hides the button. Public on purpose (GET /api/public/config).
    support_whatsapp_e164: str = ""

    @property
    def async_database_url(self) -> str:
        """Normalize the URL Fly sets (`postgres://`) to the asyncpg driver."""
        url = self.database_url
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                url = "postgresql+asyncpg://" + url[len(prefix) :]
                break
        # asyncpg takes `ssl=` with the same values as libpq's `sslmode=`.
        return url.replace("sslmode=", "ssl=")


@lru_cache
def get_settings() -> Settings:
    return Settings()
