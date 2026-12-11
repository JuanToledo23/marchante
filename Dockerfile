# syntax=docker/dockerfile:1

# --- 1. Build the frontend ----------------------------------------------------
FROM node:24-slim AS frontend
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# --- 2. Python dependencies ---------------------------------------------------
FROM python:3.12-slim AS backend-deps
COPY --from=ghcr.io/astral-sh/uv:0.13.6 /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PROJECT_ENVIRONMENT=/venv
WORKDIR /app
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev

# --- 3. Runtime -----------------------------------------------------------------
FROM python:3.12-slim
RUN useradd --create-home --uid 1000 app
ENV PATH="/venv/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    FRONTEND_DIST=/app/static
WORKDIR /app
COPY --from=backend-deps /venv /venv
COPY backend/app ./app
COPY backend/alembic ./alembic
COPY backend/alembic.ini ./alembic.ini
COPY scripts/investigate_pey.py ./scripts/investigate_pey.py
COPY scripts/audit_tracking_keys.py ./scripts/audit_tracking_keys.py
COPY scripts/forget_payer.py ./scripts/forget_payer.py
COPY --from=frontend /frontend/dist ./static
USER app
EXPOSE 8080
# Migrations run as Fly's release_command (`alembic upgrade head`, see fly.toml).
# One process, one worker: live delivery uses an in-process broadcaster.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080", "--proxy-headers", "--forwarded-allow-ips", "*", "--timeout-graceful-shutdown", "5"]
