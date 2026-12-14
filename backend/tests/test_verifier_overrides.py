"""Tests never reach Twilio: the overrides every local test stack sets (pytest's
conftest, frontend/e2e/env.ts) beat whatever a developer's .env holds."""

from app import verifier as verifier_module
from app.config import Settings

TWILIO = ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_VERIFY_SERVICE_SID")


def _dotenv_with_twilio(tmp_path):
    # Synthetic values only: never read from the real .env.
    dotenv = tmp_path / ".env"
    dotenv.write_text("TWILIO_ACCOUNT_SID=ACsynthetic\nTWILIO_AUTH_TOKEN=synthetic\nTWILIO_VERIFY_SERVICE_SID=VAsynthetic\n")
    return dotenv


def test_test_overrides_select_the_fake_verifier_even_with_twilio_in_dotenv(tmp_path, monkeypatch):
    dotenv = _dotenv_with_twilio(tmp_path)
    for name in TWILIO:
        monkeypatch.setenv(name, "")
    monkeypatch.setenv("LOGIN_FAKE_CODE", "246810")
    monkeypatch.setenv("APP_BASE_URL", "http://127.0.0.1:8765")
    monkeypatch.delenv("FLY_APP_NAME", raising=False)
    settings = Settings(_env_file=dotenv)
    monkeypatch.setattr(verifier_module, "get_settings", lambda: settings)

    assert (settings.twilio_account_sid, settings.twilio_auth_token, settings.twilio_verify_service_sid) == ("", "", "")
    assert isinstance(verifier_module.get_verifier(), verifier_module.FakeVerifier)


def test_without_the_overrides_that_dotenv_would_pick_twilio(tmp_path, monkeypatch):
    # The control: proves the first test's .env really would reach Twilio.
    dotenv = _dotenv_with_twilio(tmp_path)
    for name in (*TWILIO, "LOGIN_FAKE_CODE"):
        monkeypatch.delenv(name, raising=False)
    settings = Settings(_env_file=dotenv)
    monkeypatch.setattr(verifier_module, "get_settings", lambda: settings)

    assert isinstance(verifier_module.get_verifier(), verifier_module.TwilioVerifier)
