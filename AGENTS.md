# AGENTS.md — Proficiency Repository Guide for AI Agents and Developers

This file provides concise, project-specific guidance for AI Agentic Coding Tools and human developers working in this repository. It is repo‑wide and authoritative for style and workflow, but not exclusive: agents must still explore the repository as needed to complete tasks correctly.

For a short map of which documents are authoritative (and where to find what), see `docs/README.md`.

## Quick Index

-   [Key References](#key-references)
-   [Golden Commands](#golden-commands)
-   [Use Context7 for Up-to-Date Library Docs](#use-context7-for-up-to-date-library-docs)
-   [Tech Stack Snapshot (align work to these)](#tech-stack-snapshot-align-work-to-these)
-   [Do / Don't (High-Value Rules)](#do--dont-high-value-rules)
-   [Testing Expectations (Concise)](#testing-expectations-concise)
-   [Ready-to-Merge Validation Routine](#ready-to-merge-validation-routine)
-   [Documentation Maintenance](#documentation-maintenance-keep-these-in-sync)
-   [UX Expectations (Concise)](#ux-expectations-concise)
-   [Configuration & Security](#configuration--security)
-   [Tooling Notes](#tooling-notes)
-   [CI & Infra Overview](#ci--infra-overview)
-   [Repository Awareness](#repository-awareness)
-   [Quick File Map](#quick-file-map)
-   [When in Doubt](#when-in-doubt)
-   [Skills (Auto-Apply When Relevant)](#skills-auto-apply-when-relevant)
-   [Self-Correction / Recovery Protocol](#self-correction--recovery-protocol)
-   [Recent Changes](#recent-changes)
-   [Active Technologies](#active-technologies)

## Key References

-   Governance & high-level docs:
    -   `.specify/memory/constitution.md` — project constitution (authoritative principles, stack, and workflow).
    -   `README.md` — project overview + quickstart (links to deeper docs).
    -   `DEVELOPER-SETUP.md` — end-to-end environment setup guide (Windows, macOS, WSL2).
    -   `GEMINI.md` — context file for the Gemini CLI that summarizes this AGENTS.md, the constitution, README, and helpful-standards; treat the constitution + AGENTS.md as the primary sources of truth.
    -   `docs/README.md` — documentation index + “which doc wins if they conflict”.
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

## Golden Commands

-   Setup: `make bootstrap` (first-time clone), `make setup` (dependency refresh), `make env-bootstrap` (env files only)
-   Dev servers: `make dev-backend`, `make dev-frontend`
-   Build Docker dev images (after Dockerfile/requirements changes): `make build`
-   Docker dev stack: `make dc-start` (build + up + migrate), or `make up` / `make down` / `make clean`; then `make migrate-dc`
-   Checks: `make fmt-check`, `make lint`, `make typecheck`, `make test`, or `make ci`
-   Frontend test tiers: `npm --prefix frontend run test:unit`, `npm --prefix frontend run test:integration`
-   Graph check: `make alembic-check`
-   DB timezone tables (Docker MySQL): `make db-tz-load`, `make db-tz-check`
-   Geo helpers: `make geo-import` (print import commands for geo reference SQL dumps), `make geo-verify` (sanity-check geo reference tables via the configured database URL)

## Use Context7 for Up-to-Date Library Docs

When adding features or integrating or dealing with libraries/frameworks/components, `use context7` to fetch current documentation for the project’s dependencies.

Procedure:

1. Resolve the library ID: call “resolve-library-id” with the package name (e.g., `fastapi`, `sqlalchemy`, `alembic`, `redis`, `rq`, `fastapi-users`, `pydantic`, `pydantic-settings`, `react`, `@tanstack/react-query`, `@tanstack/react-router`, `tailwindcss`, `shadcn/ui`, `echarts`, `vitest`, `@testing-library/react`).
2. Fetch docs: call the Context7 docs query tool with the resolved ID (tool names vary by environment, e.g., “query-docs” or “get-library-docs”); optionally provide a topic (e.g., `hooks`, `routing`, `forms`, `migrations`, `asyncio`, `cli`). Keep tokens focused.
3. Apply guidance that is compatible with our pinned versions and existing patterns in this repo.

Notes:

-   Prefer Context7 docs over general web search when possible.
-   Always cross‑check with repository code and helpful‑standards to keep behavior consistent here.
-   For shadcn/ui CLI usage, see the official docs: https://ui.shadcn.com/docs/cli

## Tech Stack Snapshot (align work to these)

-   Backend: FastAPI (async), SQLAlchemy[asyncio], MySQL 8, Alembic (PyMySQL for migrations), Redis, RQ (for long-running jobs), slowapi, fastapi-users, fastapi-mail, Pydantic v2, pydantic-settings; AI/ML (transformers, sentence-transformers, onnxruntime, keybert, torch). See `backend/requirements-dev.txt` and `backend/requirements-prod.in`.
-   Frontend: React 19, Vite, TypeScript, Tailwind CSS v4, shadcn/ui, Axios, Zod, TanStack Router/Query, ECharts & echarts-wordcloud. See `frontend/package.json`.
-   Infra: Docker Compose, Nginx (frontend runtime), Caddy (reverse proxy), custom MySQL image with timezone tables.
-   Notes: treat this section as a quick snapshot. The authoritative versions live in:
    -   Backend: `backend/requirements-prod.in`, `backend/requirements.txt`, and `backend/requirements-dev.txt`.
    -   Frontend: `frontend/package.json` and `frontend/package-lock.json`.
    -   CI runtimes: `.github/workflows/ci.yml` (Python, Node, MySQL versions).

## Do / Don't (High-Value Rules)

Do

-   Follow `helpful-standards/*` for behavior, style, testing, UX, and error handling.
-   Design features to be modular and reusable across roles. Extract shared logic into backend domain services and frontend headless hooks/components; handle role-specific differences via configuration and policy/permissions rather than duplicating code.
-   Use shadcn/ui CLI to add UI components; extend via composition/CVA and Tailwind utilities. Keep `frontend/components.json` accurate.
-   Use `frontend/src/api/client.ts` for HTTP; configure `VITE_API_BASE_URL`.
-   Add backend endpoints under `backend/app/api/v1/endpoints/` and mount in `router.py`.
-   Create Alembic migrations for schema changes (autogenerate then review), then run `make migrate` or `make migrate-dc`.
-   Include a `requestId` in error responses and logs; return user‑safe messages.
-   Use TanStack Query for data fetching/caching and Router for navigation.
-   Write tests for new code and fixes (pytest on backend; Vitest + Testing Library + MSW on frontend).
-   Keep placeholder text subtle by applying the muted foreground token defined in `frontend/src/styles/globals.css` (e.g., `placeholder:text-muted-foreground`).
-   Generate and normalize timestamps through `app.core.timezone` (`now()`, `now_utc()`, and `ensure_timezone()`) so all persisted values follow Philippine Standard Time (Asia/Manila, UTC+08:00); avoid naive datetimes or ad-hoc `datetime.now()` calls in application code.
-   SQLAlchemy engines automatically issue `SET time_zone = '+08:00'` for MySQL connections via `backend/app/db/session.py`—do not remove or bypass this hook, and prefer `DateTime(timezone=True)` over `TIMESTAMP` unless a feature demands automatic UTC conversion.
-   When introducing animations or transitions, follow `helpful-standards/ui-ux-principles.md`: limit them to the required elements/properties, respect `prefers-reduced-motion`, and avoid patterns that trigger layout thrash or jank.
-   When touching authentication flows, use the existing helpers: `clearAuthSessionCache` and `resetAuthEnvironment` from `frontend/src/lib/auth-cache.ts` and `sessionQueryOptions`/`ensureSession` from `frontend/src/api/auth.ts`. Always clear the `["auth","session"]` query via `clearAuthSessionCache` (login/PIN) or `resetAuthEnvironment` (logout/destructive changes) and then refetch `sessionQueryOptions()` before navigating so role redirects reflect the latest `/api/v1/auth/session` state; do not bypass these helpers or hand-roll auth cache invalidation.
-   For new long-running or heavy jobs (e.g., large AI/ML analysis, bulk imports), prefer enqueuing work to RQ (served by the `worker` service in infra compose files) over in-process FastAPI background tasks; keep job payloads small and serializable.

Don’t

-   Don’t leak stack traces or secrets in responses or logs.
-   Don’t fork or modify shadcn/ui source; don’t manually copy/paste components.
-   Don’t hardcode URLs, tokens, or credentials; use env variables and `.env` files (never commit real `.env`).
-   Don’t block event loop in FastAPI; keep handlers async.
-   Don’t introduce a second charting library; standardize on ECharts.

## Testing Expectations (Concise)

-   Backend: pytest + pytest‑asyncio; exercise routes with `httpx.ASGITransport`; mock external HTTP with `respx`; prefer isolated test DB and mock Redis/RQ when unit testing. CI runs Alembic migrations against MySQL before tests, so schemas must stay in sync with migrations.
-   Frontend: Vitest + Testing Library; MSW for API mocks; test behavior and accessible output of shadcn/ui‑based components. Treat colocated `src/**/*.test.*` tests (outside `frontend/src/test/`) as the fast unit tier and `frontend/src/test/**/*.test.*` as the integration tier for route/app-shell/MSW-heavy flows. Shared jsdom polyfills and cleanup live in `frontend/src/test/setup.shared.ts` and are applied through `frontend/src/test/setup.integration.ts` / `frontend/src/test/setup.unit.ts`; avoid reimplementing them in individual tests. MSW is configured with `onUnhandledRequest: 'error'` so tests must register handlers for every network call they trigger.
-   Keep tests deterministic and fast. Prefer explicit state-based waits over time-based sleeps, and use controlled deferred responses in MSW handlers when simulating slow requests. Add regression tests for bugs. Run `make ci` before pushing; this is the required gate (formatting, linting, type-checking, backend pytest, frontend Vitest unit+integration suites, Alembic head check). Browser/E2E tests (e.g., Playwright) are optional.

## Ready-to-Merge Validation Routine

This repo has a common, CI-test-like local validation routine. Use it intentionally (not repeatedly on every small edit), but treat it as the standard definition of “ready to merge.”

-   **Ready-to-merge gate (run the full chain):** `make fmt` -> `make ci` -> (if `make ci` fails, fix and then run `make test`; if `make ci` succeeds, skip `make test`) -> `cd frontend && npm run build`
-   **Frontend test execution in this gate:** `make test` runs backend pytest, then frontend `test:unit`, then frontend `test:integration` (all required for local readiness).
-   **Run it when necessary (high-signal checkpoints):**
    -   Before opening/updating a PR as “ready for review/merge” (or before handing off work to another developer/agent).
    -   After broad refactors, dependency/tooling changes, or edits to build/test/lint config.
    -   After touching auth/session flows, routing/navigation, API client behavior, or cross-cutting shared utilities.
    -   After database/migration changes (schema, Alembic env/config) that could break CI.
-   **Avoid abuse:** batch changes and run the chain at stable checkpoints; rerun only after meaningful fixes (do not “loop-run” commands as a substitute for investigation, and avoid wasting time/compute/tokens).
-   **If you skip any step:** explicitly state what you skipped and why (local/WIP only). “Ready to merge” requires the full chain.

## Documentation Maintenance (Keep These in Sync)

When changing repo behavior, update the docs that describe it so humans and AI agents don’t drift:

-   **Make targets / dev workflow:** update `README.md`, `AGENTS.md`, and `DEVELOPER-SETUP.md` (if setup steps changed).
-   **CI pins or commands:** treat `.github/workflows/ci.yml` as the source of truth; update any doc mentions that repeat it.
-   **Environment variables / settings:** update the relevant `.env.example` file(s) and any “quickstart” docs that list required keys.
-   **Auth/session/navigation flows:** update `AGENTS.md` (auth guardrails) and `helpful-standards/testing-guidelines.md` if new test rules emerge.

Rule of thumb: keep “how to run it” docs describing current behavior. Put future ideas in `specs/` or `docs/` and label them clearly as **Planned** or **Direction**.

When failures/warnings appear, prioritize **thorough research, analysis, and investigation first** before writing a fix plan or changing code:

-   **Triage first, then plan:** capture the exact output, reproduce deterministically, isolate the smallest failing case, and identify whether it is a regression or a pre-existing/expected local WIP condition.
-   **Timeout failures:** identify which timeout fired before changing anything (Vitest `testTimeout` vs Testing Library `findBy*` / `waitFor`). Fix race conditions and synchronization first (explicit readiness signals, deferred MSW responses, cleanup leaks) before increasing timeouts. If a timeout increase is still justified, scope it to the specific heavy integration suite.
-   **Expected failures:** acceptable only on local/WIP branches. They must never land on PR branches. If an exception is unavoidable, call it out explicitly, justify it, and create a concrete follow-up task; treat it as a merge blocker unless the repo owner explicitly accepts it.

## UX Expectations (Concise)

-   Mobile‑first using Tailwind responsive modifiers; collapse sidebar to Drawer/Sheet on small screens.
-   Use tokens in `frontend/src/styles/globals.css`; support light/dark modes.
-   ECharts for data viz; prioritize clarity and legibility.
-   Provide loading/empty/error/success states; accessible labels/roles/keyboard nav.
-   Treat user-action feedback as mandatory UX: for submit/update/resend/change flows, always surface success/error (and warning/partial-success when relevant) via inline form feedback and/or toasts so users can clearly tell what happened.
-   All interactive controls (buttons, links, checkboxes, toggles, select triggers) must show a pointer cursor; disabled states switch to not-allowed/default and keep the UI consistent.
-   **Search bars:** keep typing responsive by debouncing filter/query updates (≈250–300 ms) and holding a local input state; only push router/query changes after the debounce or on Enter/blur so users don’t see rapid “blink” refreshes.
-   **Status filters (consistency TODO):** use the shared `frontend/src/components/common/StatusFilterDropdown.tsx` pattern (`Filter by Status` trigger, `All statuses` first item, separator, then specific statuses). It is currently standardized on Registration Management (Access Codes), Evaluation Templates, and Evaluation Assignment; migrate remaining status-filter screens to this pattern when touched.
-   **Data tables/matrices:** standardize pagination with the shared `frontend/src/components/common/TablePagination.tsx` component (including page-size selector and summary). Avoid one-off paginator implementations.

## Configuration & Security

-   Backend settings live in `backend/app/core/config.py`; use env vars and `.env` files; never commit real secrets.
-   Enforce rate limiting (`slowapi`) on public endpoints.
-   Use parameterized DB access via SQLAlchemy; avoid raw SQL strings.
-   Keep logging simple: log errors with a `requestId`; do not log secrets or PII. No complex tracing required.

## Tooling Notes

-   **ESLint ignores**: the frontend uses the flat `frontend/eslint.config.js`. Maintain ignore patterns via `globalIgnores` in that file; `.eslintignore` is not respected and will trigger warnings.
-   **TanStack Router tests**: components may rely on `useRouterState` (e.g., login flows). When mocking `@tanstack/react-router` in Vitest, expose both `useNavigate` and `useRouterState` to avoid runtime errors.
-   **Ruff import order**: back-end files must keep imports grouped `stdlib → third-party → first-party`. Run `ruff check --select I` (or `make lint`) after touching auth services/migrations to stay aligned with the canonical layout.
-   **pip / pip-tools pin**: local `make setup` and GitHub Actions both install `pip==25.0.1` with `pip-tools==7.5.1`. Keep that combo until a newer `pip-tools` release restores compatibility with pip 25.1+; upgrading only one side breaks `pip-sync`.
-   **Alembic revision ID length (MySQL)**: The `alembic_version.version_num` column is typically `VARCHAR(32)` in MySQL. Keep Alembic `revision` identifiers ≤ 32 characters (e.g., `0011_user_prefs_profile_image`) to avoid `Data too long for column 'version_num'` errors during `alembic upgrade`. Prefer shortening the slug instead of altering the `alembic_version` column.
-   **Alembic on MySQL autocommit**: The Alembic environment enforces `AUTOCOMMIT` for MySQL so schema changes and version stamps stay in sync. Do not wrap MySQL migrations in explicit transactions; rely on the existing env.py hook and prefer `alembic upgrade head` (not `--sql`) when targeting MySQL.
-   **User profile reads**: `/api/v1/auth/me` and `/api/v1/users/me` may return `email: null` for accounts enrolled via username-only flows. Keep read models and frontend consumers resilient to missing email addresses; only creation/update flows should enforce a required email when business rules demand it.
-   **Email verification**: `/api/v1/users/me/email/change-confirm` promotes `status` from `unverified`→`active` once the new email is confirmed. Locked/inactive users remain in their existing state.
-   **Alembic migrations**: Treat migrations as append-only history. Do not edit or rename existing revisions, and ensure every `down_revision` matches an actual revision id on disk. When seeding data inside a migration, embed deterministic payloads (no imports from app modules) and guard for idempotency. Run `make alembic-check` (single-head guard) before pushing new revisions.
    -   `make fmt` uses Ruff format on the backend and Prettier on the frontend to apply formatting in write mode; `make fmt-check` performs the equivalent checks without modifying files.

### Frontend Tests & Logging

-   Use the headless logger in `frontend/src/lib/logger.ts` for all runtime logging; it automatically no-ops when `import.meta.env.TEST` is true so Vitest output stays clean. Do not call `console.*` directly in components, hooks, or API utilities.
-   In tests, derive HTTP handler URLs from `getTestApiBase()` in `frontend/src/test/api.ts` instead of hardcoding `http://localhost:8000`. This keeps MSW handlers aligned with `apiClient` baseURL and environment overrides.
-   MSW is configured with `onUnhandledRequest: 'error'`; add explicit handlers (or mocks) for every network call a test triggers so regressions surface immediately.
-   Theme transition helpers add temporary DOM attributes—tests don’t need custom cleanup beyond what `frontend/src/test/setup.integration.ts` / `frontend/src/test/setup.unit.ts` (via `frontend/src/test/setup.shared.ts`) already handle. If you manipulate theme state manually, clear `document.documentElement.dataset.themeSwitching` and remove overlay styling before assertions.
-   Do not use real `setTimeout` sleeps to emulate slow network responses in frontend tests. Use a controlled deferred promise in the MSW handler, assert the intermediate UI state, then resolve the deferred response.

## CI & Infra Overview

-   The main CI pipeline is defined in `.github/workflows/ci.yml` and mirrors `make ci` plus Alembic migrations against a temporary MySQL instance. Align local checks with CI when changing tooling or versions.
-   Deployment, VPS hardening, and staging/production stack details are documented alongside the infra configuration under `infra/` and related deployment docs; consult those when working on deployments. AGENTS focuses on development-time behavior and workflow.

## Repository Awareness

-   This AGENTS.md is a starting point, not a constraint. Agents should:
    -   Search the repository as needed (use fast file search and code navigation) and read relevant code before changing it.
    -   Prefer local patterns already in `backend/app/*` and `frontend/src/*` over introducing new ones.
    -   Keep changes focused and minimal; run `make ci` locally.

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

## Skills (Auto-Apply When Relevant)

The repository uses Codex skills to enforce consistent, high-quality workflows. Treat these as **automatic** behaviors: if a prompt matches a skill’s scope, apply it even if the user did not explicitly invoke it.

-   `$frontend-design` — Use for any frontend UI/UX work: creating pages/components/layouts, polishing styles, improving visual hierarchy/typography/color, refining interactions/motion, and general “make it look/feel better” requests.
    -   **Stack alignment:** Implement using the existing frontend stack and patterns (React 19 + Vite + TypeScript, Tailwind CSS v4, shadcn/ui + Radix). Treat `frontend/package.json` as the authoritative dependency list; avoid adding new UI libraries unless explicitly required.
    -   **Design-system alignment:** Prefer composition of existing shadcn/ui components, Tailwind utilities, and the tokens in `frontend/src/styles/globals.css`. Do not change global font tokens or core theme variables unless the prompt explicitly asks for it.
    -   **Repo UX rules still win:** Follow `helpful-standards/ui-ux-principles.md` (mobile-first, pointer cursor/disabled states, loading/empty/error states, `prefers-reduced-motion`, debounced search inputs, etc.).
-   `$create-plan` — Experimental Codex planning helper. Auto-apply when a user explicitly asks for a plan/roadmap/steps for a coding task; otherwise invoke manually.
    -   **Output:** A single plan-only response using the skill’s template (`# Plan` + `Scope` + `Action items` + `Open questions`).
    -   **Constraints:** Read-only; do not edit files. Ask at most 1–2 follow-ups only if blocking.
    -   **Quality bar:** Checklist items are concrete and ordered (discovery → changes → validation → rollout) and include at least one validation step and a quick risks/edge-cases check.

## Self-Correction / Recovery Protocol

When I detect that I am stuck in a loop or repeatedly failing at a task, I will follow this protocol to recover. A "stuck state" is defined as retrying the same action multiple times with no change in the outcome or encountering persistent, unexpected errors.

1.  **State the Problem:** I will explicitly inform you that I am stuck and describe the action I was trying to perform.

2.  **Simplify and Verify:** I will abandon the complex failing command and attempt a simpler, related one to verify my basic assumptions.
    -   If a `replace` or `write_file` operation is failing, I will first use `read_file` to get the latest version of the file content.
    -   If a `run_shell_command` is failing, I will try a simpler command like `ls -l` or `pwd` in the target directory to verify the environment.
    -   If a test is failing unexpectedly, I will try to list the test files or read the test configuration to ensure my context is correct.

3.  **Re-evaluate Broader Context:** If simplification doesn't resolve the issue, I will take a step back and re-evaluate the project state using broader discovery tools like `glob` or `list_directory` to check for unexpected changes (e.g., moved or deleted files).

4.  **Request Explicit Guidance:** If the above steps fail to resolve the issue, I will stop and explicitly ask you for help. I will summarize what I tried, what failed, and ask for a specific instruction on how to proceed.

## Recent Changes
- 008-registration-management: Added the feature spec and planning docs for registration access code management (no implementation changes yet).
- 007-manual-university-signup: Added Backend Python 3.12 (FastAPI); Frontend TypeScript 5.9 (React 19) + FastAPI (async), SQLAlchemy[asyncio], Alembic, MySQL 8, Redis (throttling), RQ (jobs); React 19, Vite, TanStack Router/Query, Axios, Zod, Tailwind CSS v4, shadcn/ui, `@marsidev/react-turnstile`

- 006-faculty-evaluation-flow: Added Python 3.12 (FastAPI) & TypeScript 5.9 on Node >= 24.12.0 (React 19) + FastAPI, SQLAlchemy[asyncio], Alembic, Redis/RQ, slowapi, Pydantic v2, Axios, TanStack Router & Query, shadcn/ui, Tailwind CSS v4, Zod

## Active Technologies
- Backend Python 3.12 (FastAPI); Frontend TypeScript 5.9 (React 19) + FastAPI (async), SQLAlchemy[asyncio], Alembic, MySQL 8, Redis (throttling), RQ (jobs); React 19, Vite, TanStack Router/Query, Axios, Zod, Tailwind CSS v4, shadcn/ui, `@marsidev/react-turnstile` (007-manual-university-signup)
- MySQL 8 (core data), Redis (rate limits + auth/signup throttling state) (007-manual-university-signup)
