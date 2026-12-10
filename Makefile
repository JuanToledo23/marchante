# Marchante — development commands. See DEPLOY.md for the first deployment.
.PHONY: dev db backend frontend test test-backend test-frontend e2e e2e-db install migrate build deploy

BACKEND := cd backend &&
FRONTEND := cd frontend &&

install:
	$(BACKEND) uv sync
	$(FRONTEND) npm ci

db:
	docker compose up -d --wait db

migrate: db
	$(BACKEND) uv run alembic upgrade head

backend:
	$(BACKEND) uv run uvicorn app.main:app --reload --port 8080

frontend:
	$(FRONTEND) npm run dev

# Database + migrations, then API (:8080) and Vite (:5174) together. Ctrl-C stops both.
dev: migrate
	@trap 'kill 0' INT TERM EXIT; \
	$(MAKE) --no-print-directory backend & \
	$(MAKE) --no-print-directory frontend & \
	wait

test: test-backend test-frontend

test-backend: db
	$(BACKEND) uv run pytest -q

test-frontend:
	$(FRONTEND) npm test

# End-to-end: real backend + built frontend + local pey stub, in Chromium.
# Screenshots and the QR page PDF land in frontend/e2e-artifacts/ (git-ignored).
e2e: e2e-db
	$(FRONTEND) npm run build
	$(FRONTEND) npx playwright test

# The e2e database is created on a fresh volume by scripts/init-test-db.sql;
# this also creates it on a volume made before it existed.
e2e-db: db
	@docker compose exec -T db psql -U marchante -d postgres -tAc \
	  "SELECT 1 FROM pg_database WHERE datname = 'marchante_e2e'" | grep -q 1 \
	  || docker compose exec -T db createdb -U marchante marchante_e2e

build:
	$(FRONTEND) npm run build

# --ha=false: one machine only. Live delivery and payment recovery run in this
# single process (fly.toml, DEPLOY.md); Fly's default would create two machines.
deploy:
	fly deploy --ha=false
