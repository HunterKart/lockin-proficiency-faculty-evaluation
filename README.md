# **Proficiency: A Sentiment-Analysis Driven Faculty Feedback System for Smarter Educational Assessment**

## Overview

-   Proficiency is a web-based faculty evaluation system for universities that collects, analyzes, and reports on teaching performance.
-   It is not an LMS or enrollment portal; it focuses on evaluations while including only the minimal adjacent elements needed to support evaluation workflows.
-   Roles: Students (primary evaluators), Faculty, Department Heads (secondary evaluators), Admins, and Super Admins.
-   Outcomes: clear dashboards, time-series trends, and actionable insights derived from quantitative scores and qualitative feedback.
-   Multi-tenant by design; initial deployments target a single institution. See Architecture for data model details supporting future multi-tenancy.

---

## **Core Tech Stack and Dependencies of Proficiency**

The following below exhaustively presents the core tech stack along with the utilized dependencies to assist with the creation of the core functionalities within the project. _However, **some of these dependencies may change**, **removed**, or **potentially get added with more libraries**; it **depends on what is needed and what is going to be compromised during development, testing, and later for deployment**_

-   **Frontend**

    -   Core: React (Vite), TypeScript
    -   Styling/UI: Tailwind CSS (v4), shadcn/ui
    -   HTTP: Axios
    -   Data/Router: TanStack React Query, TanStack React Router
    -   Forms/Validation: React Hook Form, Zod
    -   Notifications/Utilities: date-fns
    -   Charts: ECharts, echarts-for-react, echarts-wordcloud
    -   Testing/Dev: vitest (+ coverage, ui), msw, React Query Devtools, React Router Devtools, @testing-library/\*, Playwright
    -   Lint/Format: ESLint, Prettier

-   **Backend**
    -   Core: FastAPI, Python 3.12.10
    -   ASGI/PM: Uvicorn, Gunicorn
    -   Env/Config: python-dotenv
    -   DB/ORM/Migrations: MySQL, SQLAlchemy, Alembic, aiomysql, PyMySQL
    -   Validation/Settings: pydantic, pydantic-settings
    -   Cache/Tasks: Redis, RQ
    -   Rate Limiting: slowapi
    -   Auth: fastapi-users[sqlalchemy]
    -   Email: fastapi-mail, email-validator
    -   Imaging: Pillow
    -   File Import/Export: pypdf, WeasyPrint, Jinja2, openpyxl, pandas, python-multipart
    -   Local AI/ML & NLP: transformers, sentencepiece, sentence-transformers, keybert, torch, numpy
    -   ONNX (CPU-optimized): onnx, onnxruntime, onnxruntime-tools, optimum[onnxruntime]
    -   Fine-tuning: datasets, accelerate, evaluate, peft, tensorboard
    -   External AI (Suggestions): google-genai
    -   Testing/Dev: pytest, pytest-cov, pytest-asyncio, httpx, respx, factory_boy
    -   Lint/Type: ruff

---

## Repository Structure (High-Level and Summary)

```
root/
  frontend/          # Vite React app (src/, tests/)
  backend/           # FastAPI app (app/, alembic/, tests/)
  infra/             # docker-compose, Caddy/Nginx, deployment scripts
  README.md          # main project README (replace later)
```

Adjust once directories are finalized.

## Prerequisites

-   Node 22.20.0
-   Python 3.12.10
-   MySQL (latest)
-   Redis (latest)
-   Docker + Docker Compose (for deployment)
-   OS: Ubuntu 22.04 LTS (for VPS; Hostinger's KVM 4 or KVM 8)

## Quickstart (Development)

1. Clone and install

```
git clone <repo-url>
cd <repo>

# Frontend
cd frontend
npm install

# Backend
cd ../backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
(optional yet recommended; requires pip-tools installed) pip-sync requirements.txt
```

2. Configure environment

-   Copy `.env.example` to `.env` in both `frontend/` and `backend/`.
-   Set DB, Redis, mail, auth secrets (see next section).

3. Initialize database

```
# Ensure MySQL is running and DB/user exist
alembic upgrade head
```

4. Run dev servers

```
# Backend (FastAPI)
uvicorn app.main:app --reload --port 8000

# Frontend (Vite)
pnpm dev  # or npm run dev
```

## Configuration (Environment)

Backend (`backend/.env`):

-   Database (async runtime, sync migrations)

    -   `DATABASE_URL` = `mysql+aiomysql://user:pass@host:3306/dbname?charset=utf8mb4`
    -   `ALEMBIC_DATABASE_URL` = `mysql+pymysql://user:pass@host:3306/dbname?charset=utf8mb4`
    -   Note: runtime uses async (`aiomysql`); Alembic uses sync (`pymysql`).

-   Redis / Secrets / Auth

    -   `REDIS_URL` = `redis://localhost:6379/0`
    -   `SECRET_KEY` = long random string
    -   `ACCESS_TOKEN_EXPIRE_MINUTES` = e.g., `60`

-   CORS / URLs

    -   `CORS_ORIGINS` = `["http://localhost:5173","http://localhost:3000"]`
    -   (optional) `FRONTEND_BASE_URL` = `http://localhost:5173`

-   Mail (fastapi-mail)

    -   `MAIL_SERVER`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`
    -   `MAIL_FROM` (e.g., `no-reply@example.com`)
    -   `MAIL_TLS` = `true|false` (e.g., `true` for TLS on port 587)
    -   (optional) `MAIL_FROM_NAME`

-   Rate Limiting

    -   `RATE_LIMIT` = e.g., `100/minute`

-   External AI (core feature)

    -   `GOOGLE_GENAI_API_KEY` = API key for Google GenAI (Gemini)
    -   `GEMINI_DEFAULT_MODEL` = e.g., `gemini-2.5-flash-lite`
    -   Note: Some integrations use `GOOGLE_API_KEY` or `GEMINI_API_KEY`; use the name your client library expects.

-   Local AI/ML & ONNX

    -   `ONNX_MODEL_DIR` = base directory for ONNX models (CPU)
    -   `HF_HOME`, `TRANSFORMERS_CACHE` = cache directories (optional)
    -   `SENTIMENT_MODEL_NAME` = e.g., `AmaanP314/youtube-xlm-roberta-base-sentiment-multilingual`
    -   `SENTIMENT_MODEL_CACHE_DIR`, `SENTIMENT_FINETUNE_OUTPUT_DIR`, `SENTIMENT_TRAINING_DATA_DIR`
    -   `SENTIMENT_ONNX_MODEL_PATH`, `SENTIMENT_ONNX_QUANTIZED_PATH`
    -   `KEYWORD_MODEL_NAME` (optional), `KEYWORD_EMBEDDER_MODEL_NAME` = e.g., `sentence-transformers/paraphrase-xlm-r-multilingual-v1`

-   Logging
    -   `LOG_LEVEL` = `INFO|DEBUG|WARNING`

Frontend (`frontend/.env`):

-   `VITE_API_BASE_URL` = `http://localhost:8000` (append `/api` if your backend is prefixed)
-   `VITE_APP_NAME` = `Proficiency`
-   (optional) `VITE_ENABLE_QUERY_DEVTOOLS` = `true|false`
-   (optional) `VITE_ENABLE_ROUTER_DEVTOOLS` = `true|false`

Secrets shown in examples are placeholders. Do not commit real credentials.

---

## Common Commands

Frontend:

-   `npm dev` — run dev server
-   `npm build` — build assets
-   `npm test` — run tests (vitest)
-   `npm lint` — eslint
-   `npm format` — prettier

Backend:

-   `pytest -q` — run tests
-   `ruff check .` — lint
-   `alembic upgrade head` — migrate DB
-   `uvicorn app.main:app --reload` — dev server

---

## Testing

-   Frontend: unit/component tests via vitest and Testing Library; playwright optional for E2E.
-   Backend: pytest (+ pytest-asyncio), httpx/respx for HTTP; factory_boy for fixtures.
-   Mark heavy ML tests as optional or skipped in CI by default.

## Continuous Integration (CI)

Intent: fast, minimal, actionable checks on PRs to `main` and pushes to `main`.

Jobs (suggested):

-   Frontend: install deps (cache), lint, typecheck, test, build
-   Backend: install deps (cache), ruff, mypy, pytest, Alembic migration check against ephemeral MySQL
-   Artifacts: frontend build output (if needed)

Example (GitHub Actions skeleton/sketch/example; not final):

```yaml
name: ci
on: [push, pull_request]
jobs:
    frontend:
        runs-on: ubuntu-latest
        steps:
            - uses: actions/checkout@v4
            - uses: actions/setup-node@v4
              with: { node-version: 20 }
            - run: corepack enable
            - run: pnpm -C frontend install --frozen-lockfile
            - run: pnpm -C frontend lint && pnpm -C frontend test && pnpm -C frontend build
    backend:
        runs-on: ubuntu-latest
        services:
            mysql:
                image: mysql:8
                env:
                    MYSQL_ROOT_PASSWORD: root
                    MYSQL_DATABASE: app
                ports: ["3306:3306"]
                options: >-
                    --health-cmd="mysqladmin ping -h 127.0.0.1 -uroot -proot" --health-interval=10s --health-timeout=5s --health-retries=5
        steps:
            - uses: actions/checkout@v4
            - uses: actions/setup-python@v5
              with: { python-version: "3.11" }
            - run: pip install -r backend/requirements.txt
            - run: ruff check backend
            - run: mypy backend/app
            - run: alembic -c backend/alembic.ini upgrade head
            - run: pytest -q backend/tests
```

## Deployment (Manual)

Assumptions:

-   VPS: Hostinger KVM 4 (or KVM 8), Ubuntu 22.04
-   Domain + DNS ready; TLS via Caddy or Nginx + certbot
-   Containerized via Docker Compose

High-level steps:

1. Provision VPS, create non-root user, enable UFW, install Docker + Compose
2. Clone repo into `/opt/proficiency` (or similar)
3. Create `.env` files and `infra/docker-compose.yml`
4. Pull/build images and start services: `docker compose up -d`
5. Run DB migrations: `docker compose exec backend alembic upgrade head`
6. Configure reverse proxy for frontend static and backend API + TLS
7. Set up backups (DB dumps) and log retention

Minimal docker-compose (sketch or example):

```yaml
services:
    db:
        image: mysql:8
        environment:
            MYSQL_DATABASE: app
            MYSQL_USER: app
            MYSQL_PASSWORD: change-me
            MYSQL_ROOT_PASSWORD: change-me
        volumes: [db:/var/lib/mysql]
    redis:
        image: redis:7
        volumes: [redis:/data]
    backend:
        build: ./backend
        env_file: backend/.env
        depends_on: [db, redis]
    worker:
        build: ./backend
        command: rq worker
        env_file: backend/.env
        depends_on: [redis]
    frontend:
        build: ./frontend
        env_file: frontend/.env
        depends_on: [backend]
volumes: { db: {}, redis: {} }
```

## Optional CD (Later)

-   Option A: GitHub Actions builds/pushes images to registry; VPS pulls and restarts via SSH.
-   Option B: Self-hosted runner on VPS executing `docker compose pull && up -d`.
-   Ensure zero-downtime strategy and migration ordering.

## Security

-   Auth: fastapi-users with strong `SECRET_KEY`, password policies, and email verification
-   CORS configured to known origins; HTTPS enforced via proxy
-   Rate limiting via `slowapi`; sane defaults for sensitive endpoints
-   Secrets in env vars; never commit secrets
-   Regular DB backups and tested restore procedure

## Observability

-   Structured logs (backend) at INFO; error-level alerts
-   Optional: Sentry or similar for error tracking; basic metrics via Prometheus later
