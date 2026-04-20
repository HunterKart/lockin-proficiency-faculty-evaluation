# AGENTS.md — Proficiency Repository Guide

This file is the repo-wide guide for contributors and coding agents. It should be sufficient for repo-root and cross-app work. When a task stays inside one app, use this file plus the nearest scoped `AGENTS.md`.

Scope policy:

- This root file applies everywhere in the repository.
- If you are working inside `apps/backend` or `apps/frontend`, read this file first and then the nearest scoped `AGENTS.md`.
- For cross-app work, use this file plus both scoped guides.

## Authority order

If guidance conflicts, follow this order:

1. `.specify/memory/constitution.md`
2. This root `AGENTS.md`
3. The nearest scoped `AGENTS.md`
4. `helpful-standards/*`
5. `README.md` and `DEVELOPER-SETUP.md`
6. `docs/*`
7. Archived planning artifacts and legacy notes

Use `docs/README.md` as the quick map for where those documents live.

## Key references

- Governance and workflow: `.specify/memory/constitution.md`, `docs/README.md`, `README.md`, `DEVELOPER-SETUP.md`, `GEMINI.md`
- Helpful standards: `helpful-standards/general-coding-rules.md`, `helpful-standards/development-guidelines.md`, `helpful-standards/testing-guidelines.md`, `helpful-standards/error-handling-guidelines.md`, `helpful-standards/ui-ux-principles.md`
- Backend entrypoints: `apps/backend/app/main.py`, `apps/backend/app/core/config.py`, `apps/backend/app/api/v1/router.py`, `apps/backend/app/db/session.py`, `apps/backend/alembic/`
- Frontend entrypoints: `apps/frontend/src/api/client.ts`, `apps/frontend/src/api/auth.ts`, `apps/frontend/src/lib/auth-cache.ts`, `apps/frontend/src/routes/router.tsx`, `apps/frontend/src/styles/globals.css`
- Tooling and infra: `Makefile`, `pyproject.toml`, `apps/frontend/package.json`, `apps/frontend/vite.config.ts`, `apps/frontend/vitest.config.ts`, `.github/workflows/ci.yml`, `infra/docker-compose.dev.yml`, `infra/docker-compose.dokploy.yml`

## Task routing

Read the scoped guides as soon as the task shape is clear:

- Migrations, persistence, FastAPI endpoints, SQLAlchemy, MySQL, timezone handling, or background jobs: open `apps/backend/AGENTS.md` immediately.
- React routes, auth UI, API client behavior, shadcn/ui work, Vitest, or MSW: open `apps/frontend/AGENTS.md` immediately. If the task also includes UI/UX planning, visual design, or frontend UI code, follow the Codex UI/UX skill policy below.
- Auth or account flows, session and navigation behavior, shared API contracts, or repo-root changes that touch both apps: read both scoped guides before editing.

## Codex communication and compression policy

- For Codex tasks, when `Caveman` plugin capabilities are available in the active environment, use `caveman:caveman` in `full` mode by default for repo-facing natural-language output. Treat this as the required default for status updates, plans, findings, review notes, summaries, and final handoff messages unless clarity, safety, or irreversible actions require temporarily fuller wording.
- Prefer other `Caveman` plugin capabilities when they fit, especially `caveman:compress` for natural-language governance-doc maintenance.
- When editing authoritative natural-language docs such as `AGENTS.md`, scoped `AGENTS.md`, `.specify/memory/constitution.md`, `GEMINI.md`, `docs/README.md`, or similar standards/memory files, use `caveman:compress` when it is available and safe for that file. Preserve headings, code blocks, inline code, links, commands, file paths, and policy meaning exactly.
- If the active environment lacks those `Caveman` capabilities, keep the same terse, high-signal, low-filler style manually rather than reverting to verbose assistant prose.

## Codex UI/UX skill policy

- For any Codex task involving UI/UX planning, mockup interpretation, visual design, frontend layout/styling, or frontend UI code, use `uncodixfy` when it is available in the current Codex environment.
- Treat user instructions, provided mockups/reference screens, committed frontend patterns, and repo-defined tokens as the primary design authority before any skill guidance.
- Treat `uncodixfy` as a companion guardrail, not a replacement for repo truth. Pair it with `frontend-design` for UI build/design work when that skill is available and the task needs it.
- Prefer Codex Plan Mode for planning. Contributors who still have `create-plan` installed may use it as a legacy helper, but repository workflow must not depend on it.
- If `uncodixfy` is unavailable on the current device or session, explicitly fall back to `helpful-standards/ui-ux-principles.md` and `apps/frontend/AGENTS.md`. Missing availability is not permission to revert to generic AI UI patterns.
- When a mockup, existing screen, or design system is provided, prioritize fidelity over invention. Do not introduce floating shells, glass panels, oversized radii, gradient-heavy dashboards, decorative labels/copy, or similar AI-default patterns unless the product already uses them or the user explicitly requests them.

## Planning workflow

- Treat the user's prompt, constraints, referenced files, screenshots/mockups, and any other supplied artifacts as first-class inputs.
- Before planning or implementation, inspect the relevant code, configuration, interfaces, and docs, then research and cross-verify any external behavior that could affect the decision.
- If you are using Speckit, follow the `.specify` workflow for artifact generation: `/speckit.specify` to create the feature structure, `/speckit.plan` to produce `plan.md`, then `/speckit.tasks` to produce `tasks.md`. This guide adds repo-specific investigation, validation, and documentation rules around that flow; it does not replace the `.specify` scripts or templates.
- Prefer Codex Plan Mode for planning. If a contributor still has `create-plan` installed locally, treat it as an optional legacy helper rather than a required workflow dependency.

## Stable commands

- Setup: `make bootstrap`, `make setup`, `make env-bootstrap`, `make bootstrap-analysis-assets`, `make repo-sanity`
- Dev servers: `make dev-backend`, `make dev-frontend`
- Docker dev stack: `make dc-start`, `make build`, `make up`, `make down`, `make clean`, `make migrate-dc`
- Checks: `make repo-sanity`, `make workspace-doctor`, `make secret-scan`, `make fmt-check`, `make lint`, `make typecheck`, `make test`, `make ci`
- Checkpoint targets: `make test-backend`, `make test-frontend-unit`, `make test-frontend-integration`
- Frontend test tiers: `npm --prefix apps/frontend run test:unit`, `npm --prefix apps/frontend run test:integration`
- Frontend build: `make build-frontend`, `npm --prefix apps/frontend run build`
- Alembic graph: `make alembic-check`
- DB timezone tables: `make db-tz-load`, `make db-tz-check`
- Geo helpers: `make geo-import`, `make geo-verify`

## Use Context7 when dependency behavior matters

When library or framework behavior matters and local code is not enough, use Context7 before falling back to general web search.

Procedure:

1. Resolve the library ID with the package name.
2. Query focused docs for the exact topic you are changing.
3. Apply guidance that matches the pinned versions and patterns already used in this repository.

Notes:

- Prefer Context7 over general web search when possible.
- Cross-check docs against repository code and the helpful standards.
- For shadcn/ui CLI usage, use the official docs: `https://ui.shadcn.com/docs/cli`

## Repo snapshot

- Backend: FastAPI (async), SQLAlchemy asyncio, MySQL 8, Alembic, Redis, RQ, slowapi, fastapi-users, fastapi-mail, Pydantic v2, pydantic-settings
- Frontend: React 19, Vite, TypeScript, Tailwind CSS v4, shadcn/ui, Axios, Zod, TanStack Router, TanStack Query, ECharts
- Infra: Docker Compose, Nginx, Caddy, custom MySQL image with timezone tables
- Version truth lives in `apps/backend/requirements-*.txt`, `apps/backend/requirements-prod.in`, `apps/frontend/package.json`, `apps/frontend/package-lock.json`, and `.github/workflows/ci.yml`

## High-value rules

Do:

- Follow `helpful-standards/*` for behavior, style, testing, UX, and error handling.
- Treat user instructions and provided artifacts as part of the source of truth for the task, then verify them against the committed repo state before deciding on changes.
- Read the relevant code before editing; do not rely on guesses.
- Prefer existing repo patterns over introducing new abstractions.
- Design shared behavior to be reusable across roles; put policy differences in configuration and permissions rather than duplicated code.
- Keep operational data tables and matrix-style admin lists on the shared frontend standard: reuse `TablePagination`, debounce query inputs, reset pagination on query changes, do not add a second footer summary or bespoke pagination controls beside `TablePagination`, hide pagination and its footer shell entirely when the current result set has zero rows, and use explicit action controls instead of row-click as the primary record-opening pattern unless a documented exception is approved.
- Page-level paginated tables and matrices must keep a stable body footprint through shared state rows/cards in `apps/frontend/src/components/common/page-table.tsx`. Keep loading, empty, and error shells consistent without rendering fake blank data rows to pad partially filled pages.
- Keep errors user-safe and traceable with a `requestId`.
- Use environment variables and `.env` files; update the relevant `.env.example` file when settings change.
- Use `git worktree` or a clean rebase for pre-`apps/` legacy branches; do not expect one working tree to safely carry both layouts.
- Use RQ for long-running or heavy work rather than blocking request handlers or ad hoc background work.
- Keep active "how to run it" docs current when commands, paths, CI behavior, environment variables, or runtime behavior change.
- Keep the repo-local backend virtual environment at `apps/backend/.venv`; treat other repo-local `.venv` paths as invalid and remove them rather than teaching tools to support multiple locations.
- Label future-only behavior in `docs/` as `Planned` or `Direction`.

Do not:

- Commit real secrets or real `.env` files.
- Leak stack traces or secrets in user-facing responses or logs.
- Introduce a second charting library.

## Cross-app sharp edges

These rules stay in the root file because repo-root and cross-app tasks need them without extra lookup:

- Auth and session flows must use `clearAuthSessionCache`, `resetAuthEnvironment`, `sessionQueryOptions`, and `ensureSession` as appropriate. Clear or reset the `["auth","session"]` query, refetch session state, then navigate. On public routes, do not probe `/api/v1/auth/session` unless route intent or local auth hints indicate a session may exist; keep remembered-session hints in sync with login and logout flows.
- `/api/v1/auth/me` and `/api/v1/users/me` may return `email: null` for username-only accounts. Keep read models and UI resilient to missing email values.
- `/api/v1/users/me/email/change-confirm` promotes `status` from `unverified` to `active` once the new email is confirmed. Locked and inactive users remain in their existing state.
- Use `app.core.timezone` helpers for persisted timestamps, keep the MySQL `SET time_zone = '+08:00'` hook intact, and prefer `DateTime(timezone=True)` unless MySQL `TIMESTAMP` behavior is explicitly required.
- Public endpoints must preserve `slowapi` rate limiting and user-safe errors with a `requestId`.
- Long-running or heavy work belongs in RQ rather than ad hoc in-process background execution.

## Testing and validation

- Backend tests use `pytest`, `pytest-asyncio`, `httpx.ASGITransport`, and `respx`.
- Frontend tests use Vitest, Testing Library, and MSW.
- Frontend unit tests live in `apps/frontend/src/**/*.test.*` outside `apps/frontend/src/test/**`.
- Frontend integration tests live in `apps/frontend/src/test/**/*.test.*`.
- Choose the smallest frontend test tier that proves the behavior. Keep route or app-shell flows in integration only when the cross-boundary behavior is what you are validating.
- Frontend integration suites must stay behavior-scoped. Do not keep appending unrelated scenarios to one large file; split route-heavy hotspots by workflow or concern and keep shared setup in nearby helper modules.
- Reuse shared helpers for router bootstrapping, React Query setup, MSW defaults, fixture builders, and readiness waits instead of copy-pasting full app setup across many tests.
- Use the shared test setup to clear browser storage, auth or session hints, timers, query clients, and globals between tests so suites do not depend on file order or leftover state.
- `npm --prefix apps/frontend run test:integration -- --run` uses the batched integration runner for whole-suite or CI-style runs, with one file per batch by default for stability and one retry for the integration tier. Pass explicit test-file targets when you need a direct focused run without batching.
- Keep tests deterministic and fast; prefer explicit state-based waits over sleeps and add regression coverage for fixes.
- MSW uses `onUnhandledRequest: 'error'`; tests must register handlers for every network call they trigger.

Treat this as the local ready-to-merge routine:

1. `make fmt`
2. `make ci`
3. `cd apps/frontend && npm run build`

`make ci` now includes `make repo-sanity` and `make secret-scan`, so layout drift and likely tracked secrets fail before the rest of the gate.

If a long-running local validation session is interrupted by the shell, terminal, or agent runtime, treat that separately from a real test failure or real test timeout. Prefer a persistent session or temporary log file for long runs, record completed checkpoints, and resume from the smallest unfinished step such as `make test-backend`, `make test-frontend-unit`, `make test-frontend-integration`, or `make build-frontend` instead of restarting `make ci` from zero.

Run the full gate before handing work off or marking it ready when you change:

- build, lint, typecheck, test, or compose tooling
- auth, session, routing, or shared client behavior
- database schema, Alembic config, or migration history
- broad cross-repo refactors like layout or path changes

If `make ci` fails, fix the cause and then run the focused follow-up checks you actually need; do not loop-run commands as a substitute for investigation. If you skip a gate step, say what you skipped and why.

When failures appear, triage before changing code:

- Capture the exact output and reproduce the smallest failing case.
- Decide whether the failure is a regression or expected local WIP.
- Distinguish shell or agent-session interruption from an actual test timeout before changing commands or time budgets.
- For timeouts, identify which timeout fired before changing limits; fix race conditions and synchronization first.
- Expected failures are local-only. Do not leave known failing checks on reviewable branches unless the repo owner explicitly accepts them as a documented blocker.

## Documentation maintenance

When behavior changes, update the docs that describe current behavior so humans and agents do not drift:

- Make targets and dev workflow: update `README.md`, this file, and `DEVELOPER-SETUP.md` when setup steps change.
- CI pins or commands: treat `.github/workflows/ci.yml` as the source of truth.
- Environment variables and settings: update the relevant `.env.example` files and any quickstart docs that repeat the keys.
- Branch-switching, worktree, repo-sanity, or secret-scan workflow changes: update `README.md`, `DEVELOPER-SETUP.md`, `docs/README.md`, and the relevant runbook together.
- Auth, session, and navigation flows: update this file, the relevant scoped `AGENTS.md`, and `helpful-standards/testing-guidelines.md` when new guardrails emerge.
- Frontend test architecture, batching, or performance guardrail changes: update this file, `apps/frontend/AGENTS.md`, `helpful-standards/testing-guidelines.md`, `GEMINI.md`, and `.specify/memory/constitution.md` together when the change affects how contributors should write or run tests.
- Shared theme switching, color-mode motion, or shell-level presentation rules: update `helpful-standards/ui-ux-principles.md` and `apps/frontend/AGENTS.md` together.
- Shared data-table or matrix interaction rules such as pagination, search/filter coupling, and row-vs-action behavior: update this file, `apps/frontend/AGENTS.md`, `helpful-standards/ui-ux-principles.md`, and `docs/README.md` together.
- Agent communication/compression policy and `Caveman` skill guidance: update this file, both scoped `AGENTS.md`, `.specify/memory/constitution.md`, `docs/README.md`, `GEMINI.md`, and the relevant `helpful-standards/*` docs together when the caveman policy changes, including the default `caveman:caveman` `full`-mode requirement when it changes.
- Codex UI/UX guardrails: update this file, `apps/frontend/AGENTS.md`, `helpful-standards/ui-ux-principles.md`, and the doc-index files when the frontend skill policy or fallback rules change.

## Tooling and infra notes

- `make fmt` uses Ruff format for the backend and Prettier for the frontend in write mode. `make fmt-check` performs the corresponding checks without modifying files.
- `make bootstrap-frontend` is intentionally lockfile-driven and should only run `npm ci` after removing `apps/frontend/node_modules`; do not add a follow-up `npm install` that can silently re-resolve transitive dependencies.
- The main CI pipeline is `.github/workflows/ci.yml` and runs the same lint, typecheck, and test surface as `make ci`, with extra CI-only checks such as tracked-layout validation, secret scanning, the frontend build, Alembic migrations against a temporary MySQL instance, and backend byte-compilation.
- Keep `pip==25.0.1` and `pip-tools==7.5.1` together for local setup and CI until they are intentionally upgraded together. Changing only one side breaks `pip-sync`.

## Scoped guides

- `apps/backend/AGENTS.md` covers FastAPI, SQLAlchemy, Alembic, backend tests, migration rules, timezone handling, and backend file locations.
- `apps/frontend/AGENTS.md` covers React, TanStack Router and Query, shadcn/ui, frontend tests, auth-cache rules, UI guardrails, and frontend file locations.
- For backend-only or frontend-only work, use this root file plus the nearest scoped guide. For cross-app work, use this file plus both scoped guides.
- Root owns repo-wide rules and cross-app sharp edges. Scoped guides own app-local APIs, tests, tooling quirks, and file maps.
- No rule required for repo-root or cross-app work should live only in a scoped guide.

## Skills and recovery

- Use repo skills when they fit the task, especially `caveman:caveman` for repo-facing natural-language output, `caveman:compress` for authoritative natural-language doc maintenance, `uncodixfy` for UI/UX or frontend UI work when it is available, and `frontend-design` for UI and visual work. Prefer Plan Mode for planning; if `create-plan` is still installed locally, treat it as an optional legacy helper.
- Use `intent-guard` only for scoped, evidence-based evaluation of a concrete target such as a skill, prompt, spec, plan, task list, contract, implementation, or review artifact. Invoke it when the task is to inspect what already exists, judge gaps or contradictions, and report only grounded findings or a clean `No material issues found` outcome.
- Do not use `intent-guard` for vague repo-wide criticism, generic brainstorming, forced issue-finding, solutioning before analysis, repair/redesign tasks that are not asking for review, or requests without a bounded artifact or inspectable evidence. If the fit is poor, narrow the scope first, identify or ask for the target artifact when needed, and say that a grounded `intent-guard` review is not appropriate yet rather than inventing issues.
- Before invoking `intent-guard`, confirm three things: there is a concrete bounded target, the task is evaluative rather than generative redesign, and the scope is narrow enough to support evidence-based review. Correct use: “Review this skill file and its tests for false-positive risk.” Incorrect use: “Use `intent-guard` to criticize the repo and find anything wrong.”
- If you get stuck, simplify the failing step, verify assumptions with smaller reads or commands, broaden discovery, and only then ask the user for help.

## `intent-guard` Invocation Boundaries

- Purpose: use `intent-guard` for artifact-focused analysis that checks gaps, contradictions, hidden assumptions, hallucination risk, repo-rule drift, or rerun state handling in something concrete that already exists.
- Use it when: the request is a review or evaluation task with a bounded target such as a skill, spec, plan, tasks file, contract, prompt, implementation slice, or findings file.
- Do not use it when: the request is broad critique with no target, open-ended brainstorming, premature solutioning, generic redesign, or speculative quality commentary with no grounded basis.
- Common misuse:
  - “Use `intent-guard` as a generic critic and find problems anywhere.”
  - “Run `intent-guard` so we have at least one finding.”
  - “Use `intent-guard` to design the solution before reviewing the current artifact.”
  - “Run `intent-guard` on the whole repo” without a bounded surface.
- Poor-fit behavior: narrow the scope, identify the artifact to inspect, avoid invoking `intent-guard` on vague requests, and state plainly when a grounded `intent-guard` review is not appropriate yet.
- Maintenance note: keep misuse prevention mainly in agent guidance and eval coverage. Do not keep bloating the core `intent-guard` skill to compensate for poor routing.
