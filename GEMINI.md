# Gemini Workspace Context: Proficiency Faculty Evaluation System

This document provides instructional context for Gemini, an AI assistant, to effectively collaborate on the **Proficiency** project. It is a comprehensive summary of the project's architecture, conventions, and key artifacts, compiled from `README.md`, `AGENTS.md`, the `helpful-standards/` directory, and the project constitution.

## Quick Index

-   [How to Use This File](#how-to-use-this-file)
-   [Project Overview](#project-overview)
-   [Project Constitution](#project-constitution)
-   [Agentic Coding Guidance](#agentic-coding-guidance)
-   [Building and Running](#building-and-running)
-   [Development Conventions](#development-conventions)
-   [Repository Structure & Quick File Map](#repository-structure--quick-file-map)
-   [Tech Stack Snapshot](#tech-stack-snapshot)
-   [Self-Correction / Recovery Protocol](#self-correction--recovery-protocol)

## How to Use This File

> **Note:** `GEMINI.md` summarizes the most critical parts of `AGENTS.md`. You should **only** read `AGENTS.md` directly if you need deeper context on:
> *   **Context7 Usage:** Specific steps for resolving library IDs and fetching documentation.
> *   **Advanced Testing:** Detailed frontend/backend testing philosophies, mocking strategies (MSW/respx), and specific test setups.
> *   **Deployment/Infra:** granular details on VPS hardening, production Docker Compose configurations, or specific infrastructure scripts.
> *   **Historical Context:** "Recent Changes" logs or older migration notes.
>
> For standard feature implementation, this file (`GEMINI.md`) and the `helpful-standards/` directory are sufficient.

## Project Overview

**Proficiency** is a web-based faculty evaluation system designed for universities. It facilitates the collection, analysis, and reporting of teaching performance through a multi-tenant architecture. The system supports various user roles, including Students, Faculty, Department Heads, Admins, and Super Admins.

The core of the project is a decoupled, modern web application:

-   **Backend:** A robust API built with **Python 3.12.10** and **FastAPI** (async). It handles business logic, data processing, and interactions with a **MySQL 8** database via **SQLAlchemy (asyncio)** and **Alembic** for migrations. **Redis** is used for caching, rate limiting (`slowapi`), and background tasks with **RQ**.
-   **Frontend:** A dynamic user interface built with **React 19 (Vite)** and **TypeScript 5.9**. It uses **Tailwind CSS v4** and **shadcn/ui** for styling, **TanStack Router** for navigation, **TanStack Query** for data fetching, and **ECharts** for visualization.
-   **Infrastructure:** The entire stack is containerized using **Docker** and managed with **Docker Compose**. A `Makefile` provides a consistent interface for common development and operational tasks.

## Project Constitution

The project's core principles and governance are formally defined in the project constitution, located at `.specify/memory/constitution.md`. This document is the ultimate source of truth for the project's non-negotiable rules and conventions.

## Agentic Coding Guidance

This section, derived from `AGENTS.md`, provides specific instructions for AI agents.

### Golden Commands

-   **Setup:** `make setup`
-   **Dev Servers:** `make dev-backend`, `make dev-frontend`
-   **Docker Dev Stack:** `make up` / `make down` / `make clean`; then `make migrate-dc`
-   **Checks:** `make fmt-check`, `make lint`, `make typecheck`, `make test`, or `make ci`
-   **DB Timezone Tables (Docker MySQL):** `make db-tz-load`, `make db-tz-check`
-   **Geo Helpers:** `make geo-import` (print import commands), `make geo-verify` (sanity-check geo tables)
-   **Logs:** `make logs` / `make logs-backend` / `make logs-db` / `make logs-worker`

### Ready-to-Merge Validation Routine

Use the repo’s standard local validation routine intentionally (not repeatedly for every small change), but treat it as the definition of “ready to merge”:

-   **Run the full chain:** `make fmt` -> `make ci` -> (if `make ci` fails, fix and then run `make test`; if `make ci` succeeds, skip `make test`) -> `cd frontend && npm run build`
-   **When to run:** PR-ready checkpoints, broad refactors, dependency/tooling/config changes, auth/routing/API-client changes, and DB/migration work.
-   **Avoid abuse:** don’t rerun the chain on every tiny edit (especially for AI agents); batch changes and rerun only after meaningful fixes to avoid wasting time/compute/tokens.
-   **Research first:** when failures/warnings appear, prioritize thorough investigation (reproduce, isolate, classify, confirm regression vs pre-existing) before drafting a fix plan or changing code.
-   **Expected failures:** allowed only for local/WIP work; they must never land on PR branches (exceptions must be explicitly called out and treated as merge blockers unless the repo owner accepts them).

### High-Value Rules (Do / Don’t)

-   **Do:**
    -   Follow all guidelines in `helpful-standards/*`.
    -   Build features as modular, reusable building blocks across roles. Centralize shared logic (backend domain services; frontend headless hooks/components) and express role differences via configuration, policy/permissions, and presentation.
    -   Use the `shadcn/ui` CLI to add UI components; do not modify the source.
    -   Use `frontend/src/api/client.ts` for all HTTP requests and configure `VITE_API_BASE_URL`.
    -   Add backend endpoints under `backend/app/api/v1/endpoints/` and register them in `router.py`.
    -   Create Alembic migrations for all schema changes (`alembic revision --autogenerate`).
    -   Include a `requestId` in all error responses and logs.
    -   Write tests for all new code and bug fixes using the established patterns (`pytest`, `vitest`).
    -   Generate and normalize timestamps through `app.core.timezone` (`now()`, `now_utc()`, `ensure_timezone()`) to enforce Philippine Standard Time (UTC+08:00).
    -   Use `clearAuthSessionCache` and `resetAuthEnvironment` for auth state management in the frontend.
-   **Don’t:**
    -   Leak stack traces or secrets in responses or logs.
    -   Hardcode URLs, tokens, or credentials; use environment variables (never commit real `.env`).
    -   Block the event loop in FastAPI handlers; use `async` functions.
    -   Introduce new charting libraries; standardize on **ECharts**.
    -   Manually copy/paste shadcn/ui components.

### Using Context7 for Library Docs

When you need up-to-date information on a library, use the `Context7` tool (done by doing `use context7` in a prompt).

1.  **Resolve Library ID:** Call `resolve-library-id` with the package name (e.g., `fastapi`, `react`, `@tanstack/react-query`).
2.  **Fetch Docs:** Call `get-library-docs` with the resolved ID.

### Tooling Notes

-   **ESLint Ignores:** Use the `globalIgnores` property in `frontend/eslint.config.js`. `.eslintignore` is not used.
-   **Ruff Import Order:** Backend imports must be grouped `stdlib -> third-party -> first-party`. Run `make lint` to verify.
-   **TanStack Router Tests:** When mocking `@tanstack/react-router`, expose both `useNavigate` and `useRouterState`.
-   **pip / pip-tools:** Local setup and CI use `pip==25.0.1` and `pip-tools==7.5.1`.
-   **Frontend Tests:** Use `getTestApiBase()` in `frontend/src/test/api.ts` for consistent base URLs in tests.

## Building and Running

### Using Docker (Recommended)

1.  **Setup:** Copy and configure `.env` files in `infra/`, `backend/`, and `frontend/`.
2.  **Build & Start:** `make build`, then `make up`.
3.  **DB Migration:** `make migrate-dc` after the backend starts.
4.  **Access:** Frontend: `http://localhost:5173`, Backend API: `http://localhost:8000`.
5.  **Stop:** `make down` (stops containers), `make clean` (stops and removes volumes).

### Local Development (Without Docker)

1.  **Prerequisites:** Python 3.12.10, Node.js 24.12.0, MySQL 8.4.6, Redis 7.4.2.
2.  **Setup:** `make setup`.
3.  **DB Migration:** `make migrate`.
4.  **Run Servers:** `make dev-backend` and `make dev-frontend`.
5.  **Workers:** Run `rq worker default` in the backend directory for background tasks.

## Development Conventions

### Authentication Flow

-   **Backend Contract:** The `/api/v1/auth/session` endpoint is the source of truth for the user's role and redirect path.
-   **Frontend Login:** After login, always clear auth cache (`clearAuthSessionCache`, `router.clearCache()`) and refetch the session (`sessionQueryOptions()`) before redirecting.
-   **Frontend Logout:** Use `resetAuthEnvironment()` to clear all session data and cache before redirecting to `/login`.
-   **Caching:** The `["auth","session"]` query has `gcTime: 0` to prevent stale data.

### Configuration

Key environment variables are defined in `.env` files. Refer to `AGENTS.md` and `README.md` for detailed tables.

-   **Backend (`backend/.env`):** `DATABASE_URL`, `ALEMBIC_DATABASE_URL`, `SECRET_KEY`, `REDIS_URL`, `CORS_ORIGINS`, `FRONTEND_BASE_URL`, `MAIL_*` settings, `TURNSTILE_*` keys.
-   **Frontend (`frontend/.env`):** `VITE_API_BASE_URL`, `VITE_APP_NAME`, `VITE_TURNSTILE_SITE_KEY`.
-   **Infra (`infra/.env`):** `MYSQL_ROOT_PASSWORD`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD`, `REDIS_PASSWORD`.

### Code Style & General Rules

-   **Style:** `ruff` for Python, `ESLint/Prettier` for frontend. Use `make fmt` and `make lint`.
-   **Safety:** Never commit secrets. Validate all inputs at service boundaries. Use parameterized SQL queries (via SQLAlchemy).
-   **Performance:** Use `async` I/O in the backend. Avoid N+1 queries. Use `TanStack Query` for frontend caching.
-   **Full Guidelines:** `helpful-standards/general-coding-rules.md`

### Error Handling

-   **No Leaks:** Never expose raw exceptions or stack traces to the user.
-   **Traceability:** All server errors must be logged with a `requestId` that is also sent in the client response.
-   **Structure:** Error responses must follow the shape: `{ "error": { "code": "ERROR_CODE", "message": "..." }, "requestId": "..." }`.
-   **Full Guidelines:** `helpful-standards/error-handling-guidelines.md`

### Testing

-   **Philosophy:** Test behavior, not implementation. Keep tests fast, deterministic, and isolated. Run `make ci` before pushing.
-   **Backend:** `pytest`, `pytest-asyncio`, `httpx`, `respx` (for mocking HTTP), and `factory_boy`.
-   **Frontend:** `vitest`, `@testing-library/*`, and `msw` (for API mocking).
-   **Full Guidelines:** `helpful-standards/testing-guidelines.md`

### UI/UX Principles

-   **Clarity:** Prioritize clarity and intuitive data visualization over cleverness.
-   **Consistency:** Strictly use `shadcn/ui` components and `Tailwind CSS` utilities.
-   **Data-First:** Dashboards are the entry point and are powered by `TanStack Query` and `ECharts`.
-   **Mobile-First:** Design for small screens first and scale up using responsive modifiers.
-   **Interactive States:** All interactive elements must show a pointer cursor. Disabled states must use `not-allowed`.
-   **Full Guidelines:** `helpful-standards/ui-ux-principles.md`

## Repository Structure & Quick File Map

```
root/
├── .specify/memory/constitution.md   # Project's formal principles
├── AGENTS.md                         # Guide for AI agents
├── GEMINI.md                         # Context file for Gemini
├── README.md                         # Main project overview and setup guide
├── Makefile                          # Shared commands for development and operations
├── backend/
│   ├── app/
│   │   ├── main.py                   # FastAPI application entry point
│   │   ├── core/config.py            # Settings management
│   │   ├── api/v1/router.py          # API router configuration
│   │   ├── db/                       # Database session and base models
│   │   └── ...
│   ├── alembic/                      # Database migration scripts
│   └── tests/                        # Backend tests
├── frontend/
│   ├── src/
│   │   ├── api/client.ts             # Axios instance for API calls
│   │   ├── components/               # UI components (shadcn/ui)
│   │   ├── styles/globals.css        # Global styles and Tailwind tokens
│   │   └── ...
│   ├── package.json                  # Frontend dependencies
│   └── vitest.config.ts              # Frontend test config
├── infra/
│   ├── docker-compose.dev.yml        # Docker Compose for development
│   ├── db/Dockerfile                 # MySQL with timezone support
│   └── ...
├── helpful-standards/                # Directory for all development guidelines
└── .github/workflows/ci.yml          # CI pipeline configuration
```

## Tech Stack Snapshot

-   **Backend:** FastAPI (async), SQLAlchemy[asyncio], MySQL 8, Alembic, Redis, RQ, slowapi, fastapi-users, fastapi-mail, Pydantic v2.
-   **Frontend:** React 19, Vite, TypeScript, Tailwind CSS v4, shadcn/ui, Axios, Zod, TanStack Router/Query, ECharts.
-   **Infra:** Docker Compose, Nginx, Caddy, custom MySQL image with timezone tables.

## Self-Correction / Recovery Protocol

This protocol is mirrored from `AGENTS.md` (the source of truth) for convenience.

When I detect that I am stuck in a loop or repeatedly failing at a task, I will follow this protocol to recover. A "stuck state" is defined as retrying the same action multiple times with no change in the outcome or encountering persistent, unexpected errors.

1.  **State the Problem:** I will explicitly inform you that I am stuck and describe the action I was trying to perform.

2.  **Simplify and Verify:** I will abandon the complex failing command and attempt a simpler, related one to verify my basic assumptions.
    -   If a `replace` or `write_file` operation is failing, I will first use `read_file` to get the latest version of the file content.
    -   If a `run_shell_command` is failing, I will try a simpler command like `ls -l` or `pwd` in the target directory to verify the environment.
    -   If a test is failing unexpectedly, I will try to list the test files or read the test configuration to ensure my context is correct.

3.  **Re-evaluate Broader Context:** If simplification doesn't resolve the issue, I will take a step back and re-evaluate the project state using broader discovery tools like `glob` or `list_directory` to check for unexpected changes (e.g., moved or deleted files).

4.  **Request Explicit Guidance:** If the above steps fail to resolve the issue, I will stop and explicitly ask you for help. I will summarize what I tried, what failed, and ask for a specific instruction on how to proceed.
