.PHONY: help setup build up up-d down restart logs ps dev-frontend test-backend lint-frontend build-frontend check clean

.DEFAULT_GOAL := help

help:
	@printf "Muluthangeya targets:\n"
	@printf "  make setup           Create local env files and data directory\n"
	@printf "  make build           Build backend container image\n"
	@printf "  make up              Setup env and start backend container in foreground\n"
	@printf "  make up-d            Setup env and start backend container in background\n"
	@printf "  make down            Stop and remove backend container\n"
	@printf "  make restart         Restart backend container\n"
	@printf "  make logs            Follow backend container logs\n"
	@printf "  make ps              Show backend container status\n"
	@printf "  make dev-frontend    Run Next.js frontend locally (or deploy to Vercel)\n"
	@printf "  make test-backend    Run backend pytest suite via uv\n"
	@printf "  make lint-frontend   Run frontend ESLint\n"
	@printf "  make build-frontend  Run frontend Next.js production build\n"
	@printf "  make check           Run all tests, lint, and build checks\n"
	@printf "  make clean           Stop container and remove orphan containers/volumes\n"

setup:
	@test -f backend/.env || cp backend/.env.example backend/.env
	@test -f frontend/.env.local || cp frontend/.env.example frontend/.env.local
	@mkdir -p backend/data

build:
	docker compose build

up: setup
	docker compose up --build

up-d: setup
	docker compose up -d --build

down:
	docker compose down

restart:
	docker compose restart

logs:
	docker compose logs -f

ps:
	docker compose ps

dev-frontend: setup
	cd frontend && npm run dev

test-backend:
	cd backend && uv run pytest -v

lint-frontend:
	cd frontend && npm run lint

build-frontend:
	cd frontend && npm run build

check: test-backend lint-frontend build-frontend

clean:
	docker compose down -v --remove-orphans
