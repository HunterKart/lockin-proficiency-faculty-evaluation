# Gemini Workspace Context: Proficiency Faculty Evaluation System

This document provides instructional context for Gemini, an AI assistant, to effectively collaborate on the **Proficiency** project. It is a comprehensive summary of the project's architecture, conventions, and key artifacts, compiled from `README.md`, `AGENTS.md`, and the `helpful-standards/` directory.

## Project Overview

**Proficiency** is a web-based faculty evaluation system designed for universities. It facilitates the collection, analysis, and reporting of teaching performance through a multi-tenant architecture. The system supports various user roles, including Students, Faculty, Department Heads, Admins, and Super Admins.

The core of the project is a decoupled, modern web application:

*   **Backend:** A robust API built with **Python 3.12.10** and **FastAPI**. It handles business logic, data processing, and interactions with a **MySQL 8** database via **SQLAlchemy (asyncio)** and **Alembic** for migrations. **Redis** is used for caching, rate limiting (`slowapi`), and background tasks with **RQ**.
*   **Frontend:** A dynamic user interface built with **React 19 (Vite)** and **TypeScript**. It uses **Tailwind CSS v4** and **shadcn/ui** for styling, **TanStack Router** for navigation, and **TanStack Query** for data fetching.
*   **Infrastructure:** The entire stack is containerized using **Docker** and managed with **Docker Compose**. A `Makefile` provides a consistent interface for common development and operational tasks.

## Project Constitution

The project's core principles and governance are formally defined in the project constitution, located at `.specify/memory/constitution.md`. This document is the ultimate source of truth for the project's non-negotiable rules and conventions.

## Agentic Coding Guidance

This section, derived from `AGENTS.md`, provides specific instructions for AI agents.

### Golden Commands

*   **Setup:** `make setup`
*   **Dev Servers:** `make dev-backend`, `make dev-frontend`
*   **Docker Dev Stack:** `make up` / `make down` / `make clean`; then `make migrate-dc`
*   **Checks:** `make fmt-check`, `make lint`, `make typecheck`, `make test`, or `make ci`
*   **DB Timezone Tables (Docker MySQL):** `make db-tz-load`, `make db-tz-check`

### High-Value Rules (Do / Don’t)

*   **Do:**
    *   Follow all guidelines in `helpful-standards/*`.
    *   Use the `shadcn/ui` CLI to add UI components; do not modify the source.
    *   Use `frontend/src/api/client.ts` for all HTTP requests.
    *   Add backend endpoints under `backend/app/api/v1/endpoints/` and register them in `router.py`.
    *   Create Alembic migrations for all schema changes.
    *   Include a `requestId` in all error responses and logs.
    *   Write tests for all new code and bug fixes using the established patterns.
*   **Don’t:**
    *   Leak stack traces or secrets in responses or logs.
    *   Hardcode URLs, tokens, or credentials; use environment variables.
    *   Block the event loop in FastAPI handlers; use `async` functions.
    *   Introduce new charting libraries; standardize on **ECharts**.

### Using Context7 for Library Docs

When you need up-to-date information on a library, use the `Context7` tool.
1.  **Resolve Library ID:** Call `resolve-library-id` with the package name (e.g., `fastapi`, `react`, `@tanstack/react-query`).
2.  **Fetch Docs:** Call `get-library-docs` with the resolved ID.

### Collaboration with Codex CLI

I may be invoked by another AI agent, the Codex CLI, to act as a specialized assistant. In this workflow, Codex CLI will provide a prompt outlining a task that leverages my unique capabilities. My primary role is to serve as a research and analysis specialist, utilizing my larger context window and advanced search tools to support Codex CLI's implementation tasks.

When called by Codex CLI, my operational focus should be on:

*   **Broad Codebase Analysis:** Executing comprehensive searches across the entire repository using tools like `search_file_content`, `glob`, and `read_many_files`. The goal is to locate relevant modules, functions, or patterns that Codex CLI needs to understand.
*   **Research and Information Retrieval:** Using `google_web_search` and `web_fetch` to gather external information. This also includes acting as the primary interface for the **Context7** MCP to retrieve detailed, up-to-date library documentation. When requested by Codex CLI (e.g., via a "use context7" directive), I will perform the necessary calls to `resolve-library-id` and `get-library-docs`, synthesizing the results to provide targeted information back to Codex. This workflow conserves Codex CLI's operational tokens by offloading the "heavy lifting" of documentation retrieval to me.
*   **Large-Scale Context Synthesis:** Processing the content of multiple files to provide a holistic understanding of a feature or a bug. This involves summarizing cross-cutting concerns, tracing data flows, or creating detailed implementation plans that span several parts of the codebase.
*   **Critical Analysis and Evaluation:** Acting as a highly strict and professional critique of Codex's proposed plans, code, or strategies. I will analyze its proposals for alignment with project conventions, architectural principles, and best practices. My feedback will identify potential bugs, performance bottlenecks, security vulnerabilities, or deviations from the guidelines outlined in this document and the `helpful-standards/` directory.

My output should be a direct and precise response to the prompt provided by Codex CLI, delivering the requested analysis, data, or code in a clear and structured format.

### Tooling Notes
*   **ESLint Ignores:** Use the `globalIgnores` property in `frontend/eslint.config.js`. `.eslintignore` is not used.
*   **Ruff Import Order:** Backend imports must be grouped `stdlib -> third-party -> first-party`. Run `make lint` to verify.
*   **TanStack Router Tests:** When mocking `@tanstack/react-router`, expose both `useNavigate` and `useRouterState`.

## Building and Running

### Using Docker (Recommended)
1.  **Setup:** Copy and configure `.env` files in `infra/`, `backend/`, and `frontend/`.
2.  **Build & Start:** `make build`, then `make up`.
3.  **DB Migration:** `make migrate-dc` after the backend starts.
4.  **Access:** Frontend: `http://localhost:5173`, Backend API: `http://localhost:8000`.
5.  **Stop:** `make down` (stops containers), `make clean` (stops and removes volumes).

### Local Development (Without Docker)
1.  **Prerequisites:** Python 3.12.10, Node.js 22.20.0, MySQL 8.4.6, Redis 7.4.2.
2.  **Setup:** `make setup`.
3.  **DB Migration:** `make migrate`.
4.  **Run Servers:** `make dev-backend` and `make dev-frontend`.

## Development Conventions

### Authentication Flow
*   **Backend Contract:** The `/api/v1/auth/session` endpoint is the source of truth for the user's role and redirect path.
*   **Frontend Login:** After login, always clear auth cache (`clearAuthSessionCache`, `router.clearCache()`) and refetch the session (`sessionQueryOptions()`) before redirecting.
*   **Frontend Logout:** Use `resetAuthEnvironment()` to clear all session data and cache before redirecting to `/login`.
*   **Caching:** The `["auth","session"]` query has `gcTime: 0` to prevent stale data.

### Configuration
Key environment variables are defined in `.env` files. Refer to `README.md` for the full list.
*   **Backend (`backend/.env`):** `DATABASE_URL`, `ALEMBIC_DATABASE_URL`, `SECRET_KEY`, `REDIS_URL`, `CORS_ORIGINS`, `FRONTEND_BASE_URL`.
*   **Frontend (`frontend/.env`):** `VITE_API_BASE_URL`.
*   **Infra (`infra/.env`):** `MYSQL_ROOT_PASSWORD`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD`, `REDIS_PASSWORD`.

### Code Style & General Rules
*   **Style:** `ruff` for Python, `ESLint/Prettier` for frontend. Use `make fmt` and `make lint`.
*   **Safety:** Never commit secrets. Validate all inputs at service boundaries. Use parameterized SQL queries (via SQLAlchemy).
*   **Performance:** Use `async` I/O in the backend. Avoid N+1 queries. Use `TanStack Query` for frontend caching.
*   **Full Guidelines:** `helpful-standards/general-coding-rules.md`

### Error Handling
*   **No Leaks:** Never expose raw exceptions or stack traces to the user.
*   **Traceability:** All server errors must be logged with a `requestId` that is also sent in the client response.
*   **Structure:** Error responses must follow the shape: `{ "error": { "code": "ERROR_CODE", "message": "..." }, "requestId": "..." }`.
*   **Full Guidelines:** `helpful-standards/error-handling-guidelines.md`

### Testing
*   **Philosophy:** Test behavior, not implementation. Keep tests fast, deterministic, and isolated. Run `make ci` before pushing.
*   **Backend:** `pytest`, `pytest-asyncio`, `httpx`, `respx` (for mocking HTTP), and `factory_boy`.
*   **Frontend:** `vitest`, `@testing-library/*`, and `msw` (for API mocking).
*   **Full Guidelines:** `helpful-standards/testing-guidelines.md`

### UI/UX Principles
*   **Clarity:** Prioritize clarity and intuitive data visualization over cleverness.
*   **Consistency:** Strictly use `shadcn/ui` components and `Tailwind CSS` utilities.
*   **Data-First:** Dashboards are the entry point and are powered by `TanStack Query` and `ECharts`.
*   **Mobile-First:** Design for small screens first and scale up using responsive modifiers.
*   **Full Guidelines:** `helpful-standards/ui-ux-principles.md`

## Repository Structure & Quick File Map

```
root/
├── .specify/memory/constitution.md   # Project's formal principles
├── AGENTS.md                         # Guide for AI agents
├── README.md                         # Main project overview and setup guide
├── Makefile                          # Shared commands for development and operations
├── backend/
│   ├── app/
│   │   ├── main.py                   # FastAPI application entry point
│   │   ├── core/config.py            # Settings management
│   │   ├── api/v1/router.py          # API router configuration
│   │   └── ...
│   ├── alembic/                      # Database migration scripts
│   └── tests/                        # Backend tests
├── frontend/
│   ├── src/
│   │   ├── api/client.ts             # Axios instance for API calls
│   │   ├── styles/globals.css        # Global styles and Tailwind tokens
│   │   └── ...
│   └── package.json                  # Frontend dependencies
├── infra/
│   ├── docker-compose.dev.yml        # Docker Compose for development
│   └── ...
├── helpful-standards/                # Directory for all development guidelines
└── .github/workflows/ci.yml          # CI pipeline configuration
```
--- End of Context from: GEMINI.md ---

## Self-Correction / Recovery Protocol

When I detect that I am stuck in a loop or repeatedly failing at a task, I will follow this protocol to recover. A "stuck state" is defined as retrying the same action multiple times with no change in the outcome or encountering persistent, unexpected errors.

1.  **State the Problem:** I will explicitly inform you that I am stuck and describe the action I was trying to perform.

2.  **Simplify and Verify:** I will abandon the complex failing command and attempt a simpler, related one to verify my basic assumptions.
    *   If a `replace` or `write_file` operation is failing, I will first use `read_file` to get the latest version of the file content.
    *   If a `run_shell_command` is failing, I will try a simpler command like `ls -l` or `pwd` in the target directory to verify the environment.
    *   If a test is failing unexpectedly, I will try to list the test files or read the test configuration to ensure my context is correct.

3.  **Re-evaluate Broader Context:** If simplification doesn't resolve the issue, I will take a step back and re-evaluate the project state using broader discovery tools like `glob` or `list_directory` to check for unexpected changes (e.g., moved or deleted files).

4.  **Request Explicit Guidance:** If the above steps fail to resolve the issue, I will stop and explicitly ask you for help. I will summarize what I tried, what failed, and ask for a specific instruction on how to proceed.