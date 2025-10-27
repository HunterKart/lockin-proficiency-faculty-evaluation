# AGENTS.md — Proficiency Repository Guide for AI Agents and Developers

This file provides concise, project-specific guidance for AI Agentic Coding Tools and human developers working in this repository. It is repo‑wide and authoritative for style and workflow, but not exclusive: agents must still explore the repository as needed to complete tasks correctly.

Key references in this repo:

-   Helpful standards (authoritative):
    -   `helpful-standards/general-coding-rules.md`
    -   `helpful-standards/development-guidelines.md`
    -   `helpful-standards/testing-guidelines.md`
    -   `helpful-standards/error-handling-guidelines.md`
    -   `helpful-standards/ui-ux-principles.md`
-   Entrypoints and configs:
    -   Backend app: `backend/app/main.py`, settings: `backend/app/core/config.py`
    -   Routers: `backend/app/api/v1/router.py`, endpoints: `backend/app/api/v1/endpoints/`
    -   DB base/session: `backend/app/db/base.py`, `backend/app/db/session.py`
    -   Frontend: `frontend/src`, API client: `frontend/src/api/client.ts`, styles: `frontend/src/styles/globals.css`
    -   Tooling: `Makefile`, `pyproject.toml`, `frontend/package.json`, `frontend/vite.config.ts`, `frontend/vitest.config.ts`
    -   Infra: `infra/docker-compose.dev.yml`, `infra/docker-compose.yml`, `infra/db/Dockerfile`

## Use Context7 for Up‑to‑Date Library Docs

When adding features or integrating libraries/frameworks/components, prefer calling the Gemini CLI to run `use context7` prompts on your behalf. Gemini has the larger context window and integrates with the Context7 MCP server for us; only fall back to direct Context7 calls yourself if Gemini is unavailable or errors out.

Procedure:

1. Provide Gemini with the dependency name(s) and any topic focus; instruct it to resolve the library ID via Context7 (`use context7`) and summarize the relevant docs. Capture Gemini’s response and cite that it came from Gemini/Context7 before applying.
2. Only if Gemini cannot complete the request (e.g., CLI failure, repeated errors) should you directly call `resolve-library-id` / `get-library-docs` yourself using the standard flow: resolve the ID, fetch focused docs, then apply guidance.
3. Apply guidance that is compatible with our pinned versions and existing patterns in this repo.

Notes:

-   Prefer Context7 docs over general web search when possible.
-   Always cross‑check with repository code and helpful‑standards to keep behavior consistent here.
-   For shadcn/ui CLI usage, see the official docs: https://ui.shadcn.com/docs/cli

## Golden Commands

-   Setup: `make setup`
-   Dev servers: `make dev-backend`, `make dev-frontend`
-   Docker dev stack: `make up` / `make down` / `make clean`; then `make migrate-dc`
-   Checks: `make fmt-check`, `make lint`, `make typecheck`, `make test`, or `make ci`
-   DB timezone tables (Docker MySQL): `make db-tz-load`, `make db-tz-check`

## Tech Stack Snapshot (align work to these)

-   Backend: FastAPI (async), SQLAlchemy[asyncio], MySQL 8, Alembic (PyMySQL for migrations), Redis, RQ, slowapi, fastapi-users, fastapi-mail, Pydantic v2, pydantic-settings; AI/ML (transformers, sentence-transformers, onnxruntime, keybert, torch). See `backend/requirements-dev.txt` and `backend/requirements-prod.in`.
-   Frontend: React 19, Vite, TypeScript, Tailwind CSS v4, shadcn/ui, Axios, Zod, TanStack Router/Query, ECharts & echarts-wordcloud. See `frontend/package.json`.
-   Infra: Docker Compose, Nginx (frontend runtime), Caddy (reverse proxy), custom MySQL image with timezone tables.

## Do / Don’t (High‑Value Rules)

Do

-   Follow `helpful-standards/*` for behavior, style, testing, UX, and error handling.
-   Use shadcn/ui CLI to add UI components; extend via composition/CVA and Tailwind utilities. Keep `frontend/components.json` accurate.
-   Use `frontend/src/api/client.ts` for HTTP; configure `VITE_API_BASE_URL`.
-   Add backend endpoints under `backend/app/api/v1/endpoints/` and mount in `router.py`.
-   Create Alembic migrations for schema changes (autogenerate then review), then run `make migrate` or `make migrate-dc`.
-   Include a `requestId` in error responses and logs; return user‑safe messages.
-   Use TanStack Query for data fetching/caching and Router for navigation.
-   Write tests for new code and fixes (pytest on backend; Vitest + Testing Library + MSW on frontend).
-   Keep placeholder text subtle by applying the muted foreground token defined in `frontend/src/styles/globals.css` (e.g., `placeholder:text-muted-foreground`).
-   When touching authentication flows, always clear the `["auth","session"]` query via `clearAuthSessionCache` (login/PIN) or `resetAuthEnvironment` (logout) and refetch `sessionQueryOptions()` before navigating so role redirects reflect the latest session.

Don’t

-   Don’t leak stack traces or secrets in responses or logs.
-   Don’t fork or modify shadcn/ui source; don’t manually copy/paste components.
-   Don’t hardcode URLs, tokens, or credentials; use env variables and `.env` files (never commit real `.env`).
-   Don’t block event loop in FastAPI; keep handlers async.
-   Don’t introduce a second charting library; standardize on ECharts.

## Testing Expectations (Concise)

-   Backend: pytest + pytest‑asyncio; exercise routes with `httpx.ASGITransport`; mock external HTTP with `respx`; prefer isolated test DB and mock Redis/RQ when unit testing.
-   Frontend: Vitest + Testing Library; MSW for API mocks; test behavior and accessible output of shadcn/ui‑based components.
-   Keep tests deterministic and fast. Add regression tests for bugs. Run `make ci` before pushing.

## UX Expectations (Concise)

-   Mobile‑first using Tailwind responsive modifiers; collapse sidebar to Drawer/Sheet on small screens.
-   Use tokens in `frontend/src/styles/globals.css`; support light/dark modes.
-   ECharts for data viz; prioritize clarity and legibility.
-   Provide loading/empty/error/success states; accessible labels/roles/keyboard nav.
-   All interactive controls (buttons, links, checkboxes, toggles, select triggers) must show a pointer cursor; disabled states switch to not-allowed/default and keep the UI consistent.

## Configuration & Security

-   Backend settings live in `backend/app/core/config.py`; use env vars and `.env` files; never commit real secrets.
-   Enforce rate limiting (`slowapi`) on public endpoints.
-   Use parameterized DB access via SQLAlchemy; avoid raw SQL strings.
-   Keep logging simple: log errors with a `requestId`; do not log secrets or PII. No complex tracing required.

## Repository Awareness

-   This AGENTS.md is a starting point, not a constraint. Agents should:
    -   Search the repository as needed (use fast file search and code navigation) and read relevant code before changing it.
    -   Prefer local patterns already in `backend/app/*` and `frontend/src/*` over introducing new ones.
    -   Keep changes focused and minimal; run `make ci` locally.

## Tooling Notes

-   **ESLint ignores**: the frontend uses the flat `eslint.config.js`. Maintain ignore patterns via `globalIgnores` in that file; `.eslintignore` is not respected and will trigger warnings.
-   **TanStack Router tests**: components may rely on `useRouterState` (e.g., login flows). When mocking `@tanstack/react-router` in Vitest, expose both `useNavigate` and `useRouterState` to avoid runtime errors.
-   **Ruff import order**: back-end files must keep imports grouped `stdlib → third-party → first-party`. Run `ruff check --select I` (or `make lint`) after touching auth services/migrations to stay aligned with the canonical layout.

## Gemini CLI Collaboration

-   The `gemini` CLI is available for cross-agent collaboration. Use it whenever a task benefits from whole-repo analysis, external research (e.g., tapping into Google Search), or an independent critique of a plan/solution.
-   Follow the “Collaboration with Codex CLI” expectations in `GEMINI.md`: Gemini acts as the research/analysis specialist with deeper context and search access. Ask it to (1) scan the repo for patterns, (2) perform web research, (3) synthesize large contexts, and (4) critique your plans for alignment with helpful-standards.
-   Default to prompting Gemini before or during planning for complex tasks. Provide a concise brief (problem, constraints, preliminary plan) so it can respond effectively. Incorporate the feedback into your plan and call out any changes made because of Gemini’s critique.
-   For research-heavy work, run non-interactive prompts (`gemini -p "<prompt>"`) and capture the response in your reasoning log. Do not share secrets, credentials, or unredacted proprietary data unless the user explicitly approves.
-   Treat Gemini’s output as advisory: validate ideas against AGENTS.md, helpful-standards, and local code before making changes. If Gemini cites external sources, mention they originate from Gemini CLI and confirm compatibility with our stack.
-   When Gemini identifies risks or alternative approaches, summarize them back to the user so decisions remain transparent. This also satisfies the “pair of new eyes” expectation for plan critiques.
-   If Gemini returns errors, becomes unavailable, or you observe repeated failures that risk looping/wasting tokens, stop relying on it for that task and perform the work yourself (including Context7 calls). Document the fallback so there’s a clear handoff.
-   Be mindful of Gemini’s rate limits. If requests are throttled or rate-limited, do not retry endlessly—switch to doing the work directly to avoid wasted time/tokens or hitting global caps.

## Quick File Map

-   Backend
    -   App: `backend/app/main.py`
    -   Settings: `backend/app/core/config.py`
    -   Routers: `backend/app/api/v1/router.py`, endpoints in `backend/app/api/v1/endpoints/`
    -   DB: `backend/app/db/base.py`, `backend/app/db/session.py`
    -   Tests: `backend/tests`
-   Frontend
    -   API client: `frontend/src/api/client.ts`
    -   Styles/tokens: `frontend/src/styles/globals.css`
    -   Tests: `frontend/src/test`, config in `frontend/vitest.config.ts`
-   Infra
    -   Dev compose: `infra/docker-compose.dev.yml`
    -   Prod compose: `infra/docker-compose.yml`
    -   MySQL image with tz: `infra/db/Dockerfile`

## When in Doubt

-   Use Context7 (by adding in `use context7` at the end or utilize the context7 mcp) to pull the latest docs for a dependency, then align with our existing patterns and pinned versions.
-   Ask for clarification via plan updates and keep changes small, reviewed, and tested.

## Recent Changes

-   003-tenant-auth-rbac: Added Python 3.12.10 (backend), Node 22.20+ (frontend) + FastAPI, SQLAlchemy[asyncio], Alembic, MySQL 8, Redis, RQ, FastAPI Users 14.0.1 (+ fastapi-users-db-sqlalchemy 7.0.0), email-validator 2.2.0, fastapi-mail 1.5.2

-   002-login-signup-pages: Added Frontend: TypeScript (React 19, Node.js 22.20+); Backend: Python 3.12.10 (no changes this phase) + Frontend: TanStack Router, shadcn/ui, Tailwind CSS v4, Testing Library + Vitest; Backend stack present but unused here (FastAPI, SQLAlchemy, MySQL, Alembic, Redis, RQ)
-   001-add-public-landing: Documented stack details (Python 3.12.10 backend, Node.js 22.20+ frontend) and associated frameworks/components.

## Active Technologies

-   Python 3.12.10 (backend), Node 22.20+ (frontend) + FastAPI, SQLAlchemy[asyncio], Alembic, MySQL 8, Redis, RQ, FastAPI Users 14.0.1 (+ fastapi-users-db-sqlalchemy 7.0.0), email-validator 2.2.0, fastapi-mail 1.5.2 (003-tenant-auth-rbac)
-   MySQL (identities, roles, durable verification tokens, audit logs), Redis (sessions mapping per user, throttling state) (003-tenant-auth-rbac)
