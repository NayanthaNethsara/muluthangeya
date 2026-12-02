.PHONY: help setup build up up-d down restart logs logs-backend logs-frontend ps test-backend lint-frontend build-frontend check clean

.DEFAULT_GOAL := help

help:
	@printf "Muluthangeya targets:\n"
	@printf "  make setup           Create local env files and data directory\n"
	@printf "  make build           Build Docker Compose images\n"
	@printf "  make up              Setup env and start services in foreground\n"
	@printf "  make up-d            Setup env and start services in background\n"
	@printf "  make down            Stop and remove containers\n"
	@printf "  make restart         Restart running services\n"
	@printf "  make logs            Follow logs for all services\n"
	@printf "  make logs-backend    Follow backend logs\n"
	@printf "  make logs-frontend   Follow frontend logs\n"
	@printf "  make ps              Show service status\n"
	@printf "  make test-backend    Run backend pytest suite via uv\n"
	@printf "  make lint-frontend   Run frontend ESLint\n"
	@printf "  make build-frontend  Run frontend Next.js production build\n"
	@printf "  make check           Run all tests, lint, and build checks\n"
	@printf "  make clean           Stop containers and remove volumes\n"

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

logs-backend:
	docker compose logs -f backend

logs-frontend:
	docker compose logs -f frontend

ps:
	docker compose ps

test-backend:
	cd backend && uv run pytest -v

lint-frontend:
	cd frontend && npm run lint

build-frontend:
	cd frontend && npm run build

check: test-backend lint-frontend build-frontend

clean:
	docker compose down -v --remove-orphans
