# **Proficiency: A Sentiment-Analysis Driven Faculty Feedback System for Smarter Educational Assessment**

## Overview

-   Proficiency is a web-based faculty evaluation system for universities that collects, analyzes, and reports on teaching performance.
-   It is not an LMS or enrollment portal; it focuses on evaluations while including only the minimal adjacent elements needed to support evaluation workflows.
-   Roles: Students (primary evaluators), Faculty, Department Heads (secondary evaluators), Admins, and Super Admins.
-   Outcomes: clear dashboards, time-series trends, and actionable insights derived from quantitative scores and qualitative feedback.
-   Multi-tenant by design; initial deployments target a single institution. See Architecture for data model details supporting future multi-tenancy.

---

## **Core Features**

### **1. Dynamic Evaluation Forms & Templating**

Inspired by the flexibility of tools like Google Forms, this feature provides University Admins (one of the core entities, canonically known simply as, Admins) with comprehensive control over the faculty evaluation forms used by students and department heads.

-   **Template Creation & Management (CRUD):**

    -   **Create:** Admins can build form templates from scratch, defining metadata such as the template name, a descriptive label for easy assignment, and the preferred Likert-scale (4-point, 5-point, or 7-point).
    -   **Update:** Existing templates can be modified through the same intuitive form-building interface.
    -   **Delete:** A soft-delete mechanism archives templates, with a hard deletion occurring after 30 days. Strict confirmation (e.g., typing to confirm) is required to prevent accidental deletion (similar to how Github does its confirmation when it comes to deletion of repositories/archiving).

-   **Form Builder & Question Structure:**

    -   **Weighted Criteria:** Define high-level evaluation criteria with specific decimal weights. A non-blocking validator assists admins by checking if the total weight adds up to 100%. If they try to proceed (which would lead them to the preview), this will not allow them and properly warn them if the criteria doesn't properly add up; this should add assistance but not something that is too strict and non-blocking.
    -   **Quantitative Questions:** Add Likert-scale questions under each criterion. These are required by default.
    -   **Qualitative Questions:** These questions are statically considered the final questions and are considered more of like general or follow-up questions; meaning they are not part of any criterion/criteria. Include up to three open-ended questions at the end of the form for written feedback. These are optional by default.
    -   **Dynamic Requirements:** The "required" status of any question can be toggled. This can be through a proper checkbox.

-   **Workflow & Safeguards:**
    -   **Live Preview:** Before finalizing, admins can preview the form to see how it will appear to evaluators and can navigate back to make adjustments.
    -   **Lifecycle Management:** Templates can only be edited or deleted if they are in a `draft` or `active` state. They are locked from modification or deletion once "assigned" to an active evaluation period/window, ensuring data integrity; there will be further specifications or steps however on editing an "assigned" form (which means its still allowed but follows a more strict and possibly destructive process; e.g., reassigning it and invalidates submissions if the evaluation period was ongoing and received evaluations and notify the evaluators, etc.).
    -   **User-Friendly Confirmations:** The system provides clear feedback and confirmation messages throughout the creation, update, and deletion processes.

### **2. Secure Submissions & Data Integrity**

This feature focuses on creating a secure and user-friendly evaluation submission process, incorporating automated checks to enhance the quality and integrity of the feedback data.

-   **Secure & Private by Design:**

    -   The submission process is engineered to protect evaluator anonymity, addressing concerns about privacy and traceability.
    -   **Role-Based Access:** Students can only evaluate their assigned faculty for the current term, and Department Heads can only evaluate faculty within their department, ensuring evaluations are relevant and contained.
    -   **Evaluation History:** Evaluators can access a dedicated page to view their past submissions in a tabular format. They can expand each entry to see their historical data displayed in the context of the original evaluation form.

-   **Real-time Quality Nudges (Client-Side):**

    -   **Low-Effort Rating Nudge:** The system monitors for low-variance responses (e.g., all '5's or all '1's) in real-time. A gentle, dismissible toast notification nudges the evaluator to provide more thoughtful ratings, without blocking submission.
    -   **Submission Speed Warning:** A timer tracks the completion duration. Unusually fast submissions are softly flagged (non-blocking) for potential administrative review.

-   **Automated Integrity Checks (Server-Side):**
    -   **Low-Confidence Flag:** After submission, an automated check flags evaluations for review if they meet a dual-criteria: (1) the variance of quantitative scores is zero, **AND** (2) no qualitative feedback is provided in any of the open-ended questions.
    -   **Recycled Content Detection:** The system flags evaluations that appear to contain duplicated content across open-ended questions, helping to identify disengaged submissions.
    -   **Tuned for Accuracy:** Both server-side checks are designed with adjustable thresholds to minimize false positives and ensure that only genuinely low-quality submissions are flagged.

---

## **Core Tech Stack and Dependencies of Proficiency**

The following below exhaustively presents the core tech stack along with the utilized dependencies to assist with the creation of the core functionalities within the project. _However, **some of these dependencies may change**, **removed**, or **potentially get added with more libraries**; it **depends on what is needed and what is going to be compromised during development, testing, and later for deployment**_

-   **Frontend**

    -   Core: React (Vite), TypeScript
    -   Styling/UI: Tailwind CSS (v4), shadcn/ui
    -   Fonts: Inter (sans), Fira Code (mono) loaded via Google Fonts with fallbacks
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

## Engineering Principles

-   **Simplicity over complexity** — pick the leanest approach that satisfies requirements; avoid overengineering even when tooling makes it easy.
-   **12-factor configuration** — keep secrets and per-environment values in `.env` files or secret managers, never in source control.
-   **Dev ↔ prod parity** — local, Compose, and CI pipelines share the same commands and layout so features ship with minimal surprises.

---

## **Helpful Standards & Guidelines**

-   General coding rules: `helpful-standards/general-coding-rules.md`
-   Error handling: `helpful-standards/error-handling-guidelines.md`
-   UI/UX principles: `helpful-standards/ui-ux-principles.md`
-   Development guidelines: `helpful-standards/development-guidelines.md`
-   Testing guidelines: `helpful-standards/testing-guidelines.md`

These documents are project-specific and reference `frontend/package.json` and `backend/requirements-dev.txt` to align practices with the actual toolchain and scripts used here. Follow them when implementing features, reviews, and tests.

---

## Quick Commands

Run `make help` for the full list; the most common shortcuts are:

| Command                                                                 | Purpose                                                                            |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `make setup`                                                            | Create the backend virtualenv, sync Python deps, and run `npm ci` in the frontend. |
| `make dev-backend` / `make dev-frontend`                                | Start FastAPI and Vite dev servers for local development.                          |
| `make up` / `make down` / `make clean`                                  | Manage the Docker dev stack (clean also drops volumes).                            |
| `make migrate` / `make migrate-dc`                                      | Apply Alembic migrations locally or inside the Docker backend.                     |
| `make fmt` / `make fmt-check`                                           | Apply or check formatting (Ruff + Prettier).                                       |
| `make lint`, `make typecheck`, `make test`, `make ci`                   | Run the quality gates individually or together.                                    |
| `make logs` / `make logs-backend` / `make logs-db` / `make logs-worker` | Tail logs from Docker services (worker covers RQ jobs).                            |
| `make db-tz-load` / `make db-tz-check`                                  | Populate and verify MySQL timezone tables in Docker.                               |

---

## Repository Structure (High-Level and Summary)

```
root/
├── README.md                         # Main project overview and setup guide
├── Makefile                          # Shared commands (setup, lint, tests, compose helpers)
├── pyproject.toml                    # Tooling configuration (ruff & pytest)
├── backend/
│   ├── Dockerfile                    # Gunicorn production image with virtualenv bootstrap
│   ├── requirements*.txt|in          # Pinned/projection dependency sets (prod + dev)
│   ├── .env.docker                   # Compose overrides (hostnames, Redis auth)
│   ├── app/
│   │   ├── main.py                   # FastAPI entry point
│   │   ├── core/config.py            # Settings (env parsing, Redis DSN builder)
│   │   ├── api/                      # Route registration, v1 endpoints
│   │   ├── db/                       # Session/base helpers for SQLAlchemy
│   │   ├── models|schemas|services   # Domain primitives (placeholders until fleshed out)
│   │   └── utils/                    # Shared backend utilities
│   ├── alembic/                      # Migration environment (env.py + versions/*)
│   └── tests/                        # Pytest suite (health checks, fixtures)
├── frontend/
│   ├── Dockerfile                    # Vite build → Nginx runtime image
│   ├── package.json / package-lock   # React + tooling dependencies
│   ├── src/
│   │   ├── api/client.ts             # Axios instance (reads Vite env)
│   │   ├── components/               # UI building blocks (shadcn, etc.)
│   │   ├── providers/                # React Query + Router dev tools wiring
│   │   ├── routes/                   # Route definitions + loaders
│   │   ├── styles/globals.css        # Tailwind base stylesheet
│   │   └── test/                     # Vitest examples & setup
│   └── vitest.config.ts              # Unit-test configuration
├── infra/
│   ├── README.md                     # Operational notes (Redis auth, worker scaling, deploy tips)
│   ├── .env.example                  # Compose secrets template (MySQL/Redis)
│   ├── docker-compose.dev.yml        # Dev stack (MySQL, Redis, backend, worker, frontend)
│   ├── docker-compose.yml            # Production-oriented stack + Caddy proxy
│   ├── db/Dockerfile                 # MySQL base with tzdata + timezone preload
│   ├── caddy/Caddyfile               # HTTPS reverse-proxy skeleton
│   └── nginx/default.conf            # Frontend Nginx config for static serve
├── .github/workflows/ci.yml          # Lint/type/test/build pipeline for both apps
└── infra/scripts/                    # Reserved for future automation hooks
```

Additional layout or infra clarifications live in `infra/README.md` (Redis auth, worker scaling, deployment tips).

## Prerequisites

-   Node 22.20.0
-   Python 3.12.10
-   MySQL 8.4.6 (LTS)
-   Redis 7.4.2 (latest LTS; Redis 6.4.0 for dependency in requirements.txt)
-   Docker + Docker Compose (for deployment)
-   OS: Ubuntu 22.04 LTS (for VPS; Hostinger's KVM 4 or KVM 8)

## Quickstart (Development)

1. Clone and install

```
git clone <repo-url>
cd <repo>
make setup
```

2. Configure environment

-   Copy `.env.example` to `.env` in both `frontend/` and `backend/` (update secrets locally).
-   Copy `infra/.env.example` to `infra/.env` and revise the MySQL credentials; Compose picks them up automatically.
-   Adjust `.env.docker` files only if container networking or defaults need to change; they override the base `.env` during Compose runs.
-   Set DB, Redis, mail, auth secrets (see next section).

3. Initialize database

-   Local MySQL (outside Docker): `make migrate`
-   Docker stack: `make up` (first terminal), then `make migrate-dc`

4. Run dev servers

-   Local: `make dev-backend` (FastAPI) and `make dev-frontend` (Vite)
-   Docker: `make up` launches backend, frontend, MySQL, and Redis together

5. Run project checks

-   `make fmt-check`, `make lint`, `make typecheck`, `make test` (or `make ci` for all)
-   Auto-fix formatting with `make fmt` when needed

### Local-only workflow (no Docker)

1. `make setup` (first time) to install Python and Node dependencies.
2. Ensure your local MySQL and Redis match the values in `backend/.env` (set `REDIS_PASSWORD` to blank if your local Redis instance does not require auth).
3. `make migrate` to apply Alembic migrations.
4. In two terminals run `make dev-backend` and `make dev-frontend`.
5. (Optional but recommended) Start an RQ worker in a third terminal:
    ```
    cd backend
    source .venv/bin/activate
    rq worker default
    ```
6. Use `make fmt-check`, `make lint`, `make typecheck`, and `make test` before pushing.

### Docker-based workflow

1. Prepare env files: backend/frontend `.env`, backend/frontend `.env.docker`, and `infra/.env` (keep the Redis password identical across them).
2. Start the stack with `make up`.
3. The initial build pulls and installs the full Python stack inside the image; watch `make logs-backend` for `Application startup complete`, then run `make migrate-dc`.
4. Tail logs with `make logs` (or `make logs-backend` / `make logs-db` / `make logs-worker`).
5. Stop the stack with `make down` (or `make clean` to reset volumes).

### Verification checklist

Use these quick checks whenever you set up a new machine or refresh the stack:

1. `make fmt-check`, `make lint`, `make typecheck`, `make test` — confirms toolchains work locally.
2. `make build` (first time, or whenever dependencies change) then `make up` → `make logs-backend` — wait for `Application startup complete`.
3. `make migrate-dc` once the backend is ready — applies database migrations inside the container.
4. `make db-tz-check` — verifies timezone tables were loaded (`timezones` should be > 0).
5. `docker compose -f infra/docker-compose.dev.yml exec redis redis-cli -a "$REDIS_PASSWORD" ping` — ensures Redis auth is enforced.
6. (Optional) `make logs-worker` and enqueue a sample job to confirm the RQ worker consumes queue items (`infra/README.md` shows sample commands).

## Docker (Local Development)

You can run the entire stack with Docker once environment files are prepared:

    -   `make build` — build/update the backend/worker image (run again after changing requirements or Dockerfiles)
    -   `make up` — start backend, frontend, MySQL (with timezone tables preloaded), and Redis (uses existing image; no rebuild)

-   `make down` — stop the stack (`make clean` also drops volumes and cached dependencies)

Under the hood this wraps `docker compose -f infra/docker-compose.dev.yml up --build`, so feel free to call it directly if you prefer.

-   Backend: http://localhost:8000 (FastAPI + automatic reload)
-   Frontend: http://localhost:5173 (Vite dev server proxied to the backend service)
-   MySQL and Redis data persist in named Docker volumes (`mysql_data`, `redis_data`).
-   First build may take several minutes because the image installs the full ML stack (torch, transformers, etc.); subsequent `make up` runs reuse the cached image unless requirements change.
-   An RQ worker is launched alongside the API to process background jobs (`make logs-worker` to observe activity).

## Configuration (Environment)

Environment files follow a layered convention:

-   `.env.example` — committed template; copy to `.env` (local) or other targets and fill in real secrets.
-   `.env` — developer-local defaults. Keep this gitignored and tailored to your workstation (e.g., localhost DB).
-   `.env.docker` — overrides consumed by `infra/docker-compose*.yml` to swap hosts (e.g., `db`, `redis`) while reusing the same base values from `.env`.
-   (optional) `.env.prod` — deploy-time secrets for VPS or CI/CD; reference it in Compose or secret stores.
-   `infra/.env` — compose-level secrets for the MySQL container (`MYSQL_*` variables). An example is provided in `infra/.env.example`; copy and adjust per environment.

Docker Compose loads both `.env` and `.env.docker` (in that order) for the backend and frontend, so containerized runs stay aligned with local defaults while swapping only the values that differ in-network.

Backend (`backend/.env`):

-   Database (async runtime, sync migrations)

    -   `DATABASE_URL` = `mysql+aiomysql://user:pass@host:3306/dbname?charset=utf8mb4`
    -   `ALEMBIC_DATABASE_URL` = `mysql+pymysql://user:pass@host:3306/dbname?charset=utf8mb4`
    -   Note: runtime uses async (`aiomysql`); Alembic uses sync (`pymysql`).

-   Redis / Secrets / Auth

    -   `REDIS_HOST`, `REDIS_PORT`, `REDIS_DB`, `REDIS_PASSWORD`
    -   `REDIS_URL` = full DSN (`redis://:password@host:port/db`). Docker Compose injects this for containers; set it explicitly for local runs that need Redis auth.
    -   `SECRET_KEY` = long random string
    -   `ACCESS_TOKEN_EXPIRE_MINUTES` = e.g., `60`

-   CORS / URLs

    -   `CORS_ORIGINS` = `["http://localhost:5173","http://frontend:5173"]`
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
-   (optional) `VITE_REDIS_ENABLED` = `true|false` (toggle UI that depends on background jobs)

Database timezones (Docker MySQL):

-   Time zone tables are preloaded on first boot of the container image shipped in `infra/db`.
-   If you reuse an older volume or need to refresh the data, run `make db-tz-load` and confirm with `make db-tz-check` (override the root password via `MYSQL_ROOT_PASSWORD=... make db-tz-load` / `make db-tz-check` if you changed it).

RQ worker & Redis security

-   Redis now requires authentication; set a strong `REDIS_PASSWORD` in `infra/.env` and mirror it in `backend/.env`/`.env.docker`.
-   Docker Compose injects a `REDIS_URL` built from those credentials so the API and worker containers connect successfully; if you run services outside Compose, set the same DSN manually.
-   The `worker` service (added via Compose) consumes the same env files as the API; scale it with `docker compose ... up --scale worker=2` as needed.
-   To inspect Redis, use `docker compose ... exec db redis-cli -a $REDIS_PASSWORD` or a GUI pointing to `localhost:6379` with password auth.

Secrets shown in examples are placeholders. Do not commit real credentials.

---

## Common Commands

Prefer the `make` shortcuts above; they bundle the right flags and paths. For quick reference, the underlying scripts are:

Frontend: `npm run dev` (Vite), `npm run build`, `npm run test -- --run`, `npm run lint`, `npm run typecheck`, `npm run format`, `npm run format:write`

Backend: `pip-sync backend/requirements-dev.txt`, `ruff check backend`, `ruff format backend`, `pytest -q backend/tests`, `alembic -c backend/alembic.ini upgrade head`, `uvicorn app.main:app --reload --port 8000`

---

## Testing

-   Frontend: unit/component tests via vitest and Testing Library; playwright optional for E2E.
-   Backend: pytest (+ pytest-asyncio), httpx/respx for HTTP; factory_boy for fixtures.
-   Mark heavy ML tests as optional or skipped in CI by default.

## Continuous Integration (CI)

Intent: fast, minimal, actionable checks on PRs to `main` and pushes to `main`.

Jobs (suggested):

-   Frontend: install deps (cache), lint, typecheck, test, build
-   Backend: install deps (cache), ruff, pytest, Alembic migration check against ephemeral MySQL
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
            - run: npm -C frontend install --frozen-lockfile
            - run: npm -C frontend lint && npm -C frontend test && npm -C frontend build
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

## To Do

-   Create a proper landing page which should look like the mockup image of it on temp/landing-page-mockup-1.PNG. Ensure proper reliance on the stack and of utilized dependencies/libraries/components (look into requirements-dev.txt for backend; look into package.json for frontend; make sure to look as well properly in the README.md to gain more crucial context and of the recently made AGENTS.md). This landing page should be minimal in terms of its content yet still delivers information on what the project is all about; enticing potential consumers/universities.
-   Create and complete the login/signup page (authentication and proper authorization) page. Ensure proper utilization of the frontend stack, especially that of TailwindCSSv4 + shadcn/ui components; also properly utilized the sample template for the login page found in temp/login2.tsx. This page's design will look like the one found within temp/sign-up-page-mockup-1.PNG for the sign up page; however it will have differences of course where the "Sign up with Google" will be changed into "Register University" and the "Sign up with email" will be changed into "Manual Sign-Up into your University". Additionally, it will have another link or button (whatever looks more proper and logical in terms of proper UI/UX principles) below that which will be saying: "Already have an account? Click Here to Login"
    -   If a user clicks Register University, they will be taken to a placeholder or blank university registration page; we will tackle and complete this later.
    -   If a user clicks Manual Sign-Up into your University, they will be taken to another placeholder or blank manual-sign up page; we will tackle and complete thi slater.
    -   If they instead choose Already have an account? Click Here to Login, they will be redirected to the login page that should be designed looking like the one found in temp/login-page-mockup-1.PNG, however it is missing a proper link that will be designated for "Forgot Password". Also, instead of just "Email" it will be "Email/Username".
    -   This should include properly creating placeholder dashboards/homes for each individual user entities upon successful login: (1) Student, (2) Faculty, (3) Department Head, (4) Admin, and (5) Super Admin. There is a crucial unique step only for admins and super admins, wherein: (1) if upon proper submission of their username/email and of password (meaning valid and does exist in the database, not blank username/email and password, not incorrect credentials, etc.) it will have a check on what role does the user have, if it detects thats it is an admin or a super admin, this will have a pop-up modal, that can be easily exited as well and well visible, that tells the admin or super admin logging in to provide their six-digit PIN Code. Then (2) upon valid provision of their PIN Code, this will then allow them to arrive at the proper dashboard or home. We need to ensure proper separation and to avoid any leaks (e.g., student1 seems to be seeing student2, a student gets sent into the admin dashboard, etc.)
