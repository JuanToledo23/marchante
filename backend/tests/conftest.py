"""Test setup: a dedicated Postgres database (docker compose), pey mocked over HTTP."""

import asyncio
import base64
import os
import secrets
import socket

# Configure before any app import. Tests never call the real pey API.
os.environ.update(
    {
        "DATABASE_URL": os.environ.get(
            "TEST_DATABASE_URL", "postgresql+asyncpg://marchante:marchante@localhost:5544/marchante_test"
        ),
        "PEY_API_KEY": "test-api-key",
        "PEY_API_BASE": "https://pey.test",
        "PEY_WEBHOOK_SECRET": "whsec_" + base64.b64encode(secrets.token_bytes(32)).decode(),
        "ADMIN_TOKEN": "test-admin-token",
        "PAYER_FINGERPRINT_PEPPER": "test-pepper",
        "APP_BASE_URL": "https://marchante.test",
        "SSE_HEARTBEAT_SECONDS": "0.3",
        # Recovery passes are run explicitly by the tests, never in the background.
        "RECONCILE_INTERVAL_SECONDS": "0",
        "FRONTEND_DIST": "",
        # Tests never reach Twilio, whatever .env says (the environment beats
        # .env); login tests use the fake verifier and its fixed code.
        "TWILIO_ACCOUNT_SID": "",
        "TWILIO_AUTH_TOKEN": "",
        "TWILIO_VERIFY_SERVICE_SID": "",
        "LOGIN_FAKE_CODE": "123456",
    }
)

import httpx  # noqa: E402
import pytest  # noqa: E402
import uvicorn  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.db import get_engine  # noqa: E402
from app.main import app  # noqa: E402

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


@pytest.fixture(scope="session", autouse=True)
def migrated_database() -> None:
    cfg = Config(os.path.join(BACKEND_DIR, "alembic.ini"))
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")


@pytest.fixture(autouse=True)
async def clean_tables(migrated_database) -> None:
    async with get_engine().begin() as conn:
        await conn.execute(
            text(
                "TRUNCATE payer_stall_stats, payments, webhook_events, webhook_rejections, devices, stalls, "
                "owner_sessions, login_code_requests, owners RESTART IDENTITY CASCADE"
            )
        )
        await conn.execute(text("ALTER SEQUENCE stall_numref_seq RESTART WITH 1"))


@pytest.fixture
async def client():
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as c:
        yield c


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="session")
async def live_server():
    """A real uvicorn server in the test event loop (needed for streaming SSE)."""
    port = _free_port()
    server = uvicorn.Server(
        uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning", lifespan="off")
    )
    task = asyncio.create_task(server.serve())
    while not server.started:
        await asyncio.sleep(0.01)
    yield f"http://127.0.0.1:{port}"
    server.should_exit = True
    server.force_exit = True
    await task
