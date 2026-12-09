# Marchante — development commands. See DEPLOY.md for the first deployment.
.PHONY: dev db backend frontend test test-backend test-frontend install migrate build deploy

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

build:
	$(FRONTEND) npm run build

deploy:
	fly deploy
