SHELL := /bin/bash
.DEFAULT_GOAL := help

COMPOSE_DEV := infra/docker-compose.dev.yml
BACKEND_VENV_BIN := apps/backend/.venv/bin
BACKEND_PYTHON := $(BACKEND_VENV_BIN)/python
FRONTEND_DIR := apps/frontend
DEV_BACKEND_PORT ?= 8000
MYSQL_ROOT_PASSWORD ?= root
GEO_SQL_SOURCE ?= apps/backend/geo_sql
GEO_SQL_FILES := countries.sql states.sql cities.sql
MYSQL_IMPORT_CMD ?= mysql
USE_LOCAL_ALEMBIC ?= 0

.PHONY: help setup env-bootstrap bootstrap-lfs bootstrap-analysis-assets bootstrap-backend bootstrap-frontend bootstrap dc-start compile-reqs dev-backend dev-frontend lint typecheck test test-backend test-frontend-unit test-frontend-integration fmt fmt-check migrate migrate-dc build build-frontend up down clean logs logs-backend logs-db logs-worker logs-import-worker logs-analysis-worker logs-analysis-ml-worker repo-sanity workspace-doctor workspace-doctor-clean secret-scan infra-check db-tz-load db-tz-check ci alembic-check alembic-status alembic-upgrade-debug geo-import geo-verify

help: ## Show common commands
	@echo "Available targets:"
	@grep -E '^[a-zA-Z0-9_-]+:.*?##' $(MAKEFILE_LIST) | sort | awk -F':|##' '{printf "  \033[1m%-15s\033[0m %s\n", $$1, $$3}'

setup: repo-sanity ## Install backend and frontend dependencies
	@printf "\n==> Syncing backend environment\n"
	python -m venv apps/backend/.venv
	# Keep pip-tools compatible with pip internals used by pip-compile.
	$(BACKEND_PYTHON) -m pip install pip==25.0.1 pip-tools==7.5.1
	$(BACKEND_PYTHON) -m piptools sync apps/backend/requirements-dev.txt
	$(MAKE) bootstrap-analysis-assets
	@printf "\n==> Syncing frontend dependencies\n"
	npm --prefix $(FRONTEND_DIR) ci
	@printf "\nSetup complete.\nNext steps:\n  make dev-backend\n  make dev-frontend\n  make dc-start\n\n"

env-bootstrap: ## Create/sync env files (.env / .env.docker) and backfill missing keys
	python3 scripts/bootstrap_env.py

bootstrap-lfs: ## Initialize Git LFS and fetch staged model release assets
	python3 scripts/bootstrap_git_lfs.py

bootstrap-analysis-assets: ## Verify local analysis keyphrase runtime assets
	cd apps/backend && .venv/bin/python scripts/bootstrap_analysis_keyphrase_assets.py

bootstrap-backend: repo-sanity ## Create backend venv and install/sync Python dev dependencies
	@if [ -d apps/backend/.venv ]; then \
		echo "apps/backend/.venv exists; skipping venv creation"; \
	else \
		python -m venv apps/backend/.venv; \
	fi
	$(BACKEND_PYTHON) -m pip install pip==25.0.1 pip-tools==7.5.1
	cd apps/backend && .venv/bin/python -m piptools sync requirements-dev.txt
	$(MAKE) bootstrap-analysis-assets

bootstrap-frontend: ## Install frontend dependencies from the committed lockfile
	rm -rf $(FRONTEND_DIR)/node_modules
	npm --prefix $(FRONTEND_DIR) ci

bootstrap: ## Post-clone setup (Git LFS init/fetch, env sync, backend venv/deps, frontend deps)
	@printf "\n==> Bootstrap phase 1/4: Git LFS and staged assets\n"
	$(MAKE) bootstrap-lfs
	@printf "\n==> Bootstrap phase 2/4: Env files\n"
	$(MAKE) env-bootstrap
	@printf "\n==> Bootstrap phase 3/4: Backend environment\n"
	$(MAKE) bootstrap-backend
	@printf "\n==> Bootstrap phase 4/4: Frontend dependencies\n"
	$(MAKE) bootstrap-frontend
	@printf "\nBootstrap complete.\nRecommended next steps:\n  make dc-start\n  make dev-backend\n  make dev-frontend\n\n"

dc-start: ## Build, start Docker dev stack, and run migrations (ensures env files exist)
	@printf "\n==> Preparing Docker env files\n"
	$(MAKE) env-bootstrap
	@printf "\n==> Building Docker images\n"
	$(MAKE) build
	@printf "\n==> Starting Docker dev stack\n"
	$(MAKE) up
	@printf "\n==> Applying Docker migrations\n"
	$(MAKE) migrate-dc
	@printf "\nDocker dev stack is ready.\n  Backend:  http://localhost:8000\n  Frontend: http://localhost:5173\n\n"

compile-reqs: ## Regenerate requirements*.txt inside pinned toolchain container
	docker run --rm -v "$(PWD)/apps/backend:/app" -w /app python:3.12.10-slim bash -lc "python -m pip install pip==25.0.1 pip-tools==7.5.1 && pip-compile --output-file=requirements.txt requirements-prod.in && pip-compile --output-file=requirements-dev.txt requirements-dev.in && pip-compile --output-file=requirements-docker-dev.txt requirements-docker-dev.in"

dev-backend: ## Start FastAPI dev server (requires make setup)
	cd apps/backend && .venv/bin/python -m uvicorn app.main:app --reload --port $(DEV_BACKEND_PORT)

dev-frontend: ## Start Vite dev server
	npm --prefix $(FRONTEND_DIR) run dev

lint: ## Run Ruff and ESLint
	$(BACKEND_PYTHON) -m ruff check apps/backend
	npm --prefix $(FRONTEND_DIR) run lint

typecheck: ## Type-check frontend
	npm --prefix $(FRONTEND_DIR) run typecheck

test-backend: ## Run backend pytest suite
	REDIS_URL=memory:// $(BACKEND_PYTHON) -m pytest -q apps/backend/tests

test-frontend-unit: ## Run frontend Vitest unit suite
	npm --prefix $(FRONTEND_DIR) run test:unit -- --run

test-frontend-integration: ## Run frontend Vitest integration suite
	npm --prefix $(FRONTEND_DIR) run test:integration -- --run

test: test-backend test-frontend-unit test-frontend-integration ## Run backend pytest and frontend Vitest unit+integration suites

fmt: ## Apply formatters (Ruff + Prettier write mode)
	$(BACKEND_PYTHON) -m ruff format apps/backend
	npm --prefix $(FRONTEND_DIR) run format:write

fmt-check: ## Check formatting without modifying files
	$(BACKEND_PYTHON) -m ruff format --check apps/backend
	npm --prefix $(FRONTEND_DIR) run format

alembic-check: ## Ensure the Alembic graph has a single head revision
	@output="$$( cd apps/backend && .venv/bin/python -m alembic -c alembic.ini heads )"; \
	count="$$(printf '%s\n' "$$output" | sed '/^\s*$$/d' | wc -l)"; \
	if [ "$$count" -ne 1 ]; then \
	  echo 'Alembic head check failed. Expected exactly one head, found' "$$count"; \
	  printf '%s\n' "$$output"; \
	  exit 1; \
	fi

alembic-status: ## Show current Alembic revision and head(s)
ifneq ($(USE_LOCAL_ALEMBIC),1)
	@if [ -z "$$(docker compose -f $(COMPOSE_DEV) ps -q backend)" ]; then \
		echo "Backend container is not running. Run 'make up' first or set USE_LOCAL_ALEMBIC=1 to use the local venv."; \
		exit 1; \
	fi
	docker compose -f $(COMPOSE_DEV) exec backend /opt/venv/bin/alembic -c alembic.ini current
	docker compose -f $(COMPOSE_DEV) exec backend /opt/venv/bin/alembic -c alembic.ini heads
else
	cd apps/backend && .venv/bin/python -m alembic -c alembic.ini current
	cd apps/backend && .venv/bin/python -m alembic -c alembic.ini heads
endif

alembic-upgrade-debug: ## Run Alembic upgrade head with error raising enabled
	cd apps/backend && .venv/bin/python -m alembic -c alembic.ini -x raiseerr=true upgrade head

migrate: ## Run Alembic migrations locally
	cd apps/backend && .venv/bin/python -m alembic upgrade head

ci: repo-sanity secret-scan fmt-check lint typecheck test alembic-check ## Run the CI suite locally

build: ## Build/update Docker dev images
	docker compose -f $(COMPOSE_DEV) build

build-frontend: ## Build the frontend for production
	npm --prefix $(FRONTEND_DIR) run build

up: ## Start Docker dev stack (detached; assumes images are built)
	docker compose -f $(COMPOSE_DEV) up -d --no-build

down: ## Stop Docker dev stack
	docker compose -f $(COMPOSE_DEV) down

clean: ## Stop Docker dev stack and remove volumes
	docker compose -f $(COMPOSE_DEV) down --volumes --remove-orphans

logs: ## Tail logs for all Docker dev services
	docker compose -f $(COMPOSE_DEV) logs -f

logs-backend: ## Tail backend logs from Docker dev stack
	docker compose -f $(COMPOSE_DEV) logs -f backend

logs-db: ## Tail database logs from Docker dev stack
	docker compose -f $(COMPOSE_DEV) logs -f db

logs-worker: ## Tail RQ worker logs from Docker dev stack
	docker compose -f $(COMPOSE_DEV) logs -f worker

logs-import-worker: ## Tail University Setup import worker logs from Docker dev stack
	docker compose -f $(COMPOSE_DEV) logs -f import-worker

logs-analysis-worker: ## Tail analysis coordinator worker logs from Docker dev stack
	docker compose -f $(COMPOSE_DEV) logs -f analysis-worker

logs-analysis-ml-worker: ## Tail analysis ML worker logs from Docker dev stack
	docker compose -f $(COMPOSE_DEV) logs -f analysis-ml-worker

migrate-dc: ## Run Alembic migrations inside Docker dev backend
	docker compose -f $(COMPOSE_DEV) exec backend /opt/venv/bin/alembic -c alembic.ini upgrade head

infra-check: ## Validate Dokploy env examples, service mappings, and supported compose files
	python3 scripts/infra_check.py

repo-sanity: ## Validate tracked layout plus repo-local .venv placement
	python3 scripts/repo_sanity.py

workspace-doctor: ## Detect stale ignored files left behind by switching layout families
	python3 scripts/repo_sanity.py workspace-doctor

workspace-doctor-clean: ## Remove only stale ignored files from the opposite layout family
	python3 scripts/repo_sanity.py workspace-doctor --clean-stale-layout

secret-scan: ## Scan tracked files for likely real secrets
	python3 scripts/secret_scan.py

db-tz-load: ## Load timezone data into the Docker MySQL instance
	docker compose -f $(COMPOSE_DEV) exec db bash -lc "mysql_tzinfo_to_sql /usr/share/zoneinfo | mysql -uroot -p'$(MYSQL_ROOT_PASSWORD)' mysql"

db-tz-check: ## Verify timezone tables are populated in Docker MySQL
	docker compose -f $(COMPOSE_DEV) exec db mysql -uroot -p'$(MYSQL_ROOT_PASSWORD)' -e "SELECT COUNT(*) AS timezones FROM mysql.time_zone;"

geo-import: ## Show helper commands for importing the CSC SQL dump via mysql CLI
	@echo "GEO_SQL_SOURCE=$(GEO_SQL_SOURCE)"
	@for file in $(GEO_SQL_FILES); do \
	  if [ ! -f "$(GEO_SQL_SOURCE)/$$file" ]; then \
	    echo "Missing $(GEO_SQL_SOURCE)/$$file" >&2; \
	    exit 1; \
	  fi; \
	done
	@echo "\nRun the following commands (order matters) using your mysql CLI:" 
	@for file in $(GEO_SQL_FILES); do \
	  echo "  $(MYSQL_IMPORT_CMD) < $(GEO_SQL_SOURCE)/$$file"; \
	done
	@echo "\nTip: override MYSQL_IMPORT_CMD=\"mysql -h 127.0.0.1 -u root -p\" or point it at a remote DB."

geo-verify: ## Verify geo reference tables contain rows (uses ALEMBIC_DATABASE_URL/DATABASE_URL)
	cd apps/backend && .venv/bin/python scripts/geo_verify.py
