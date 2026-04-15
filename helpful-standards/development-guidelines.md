---
description: Project-specific development guidelines for Proficiency covering backend, frontend, infra, and contribution practices.
---

## Scope

- This document sets project-aligned, enforceable practices for day-to-day development.
- Complements, not duplicates: see also `helpful-standards/general-coding-rules.md`, `helpful-standards/error-handling-guidelines.md`, and `helpful-standards/ui-ux-principles.md`.

## Toolchain & Commands

- Python: 3.12.x (image `python:3.12.10-slim`, see `apps/backend/Dockerfile`).
- Node: `>=24.12.0` (see `apps/frontend/package.json` engines).
- Prefer `Makefile` tasks:
  - Repo guards + quality gate: `make repo-sanity`, `make workspace-doctor`, `make secret-scan`, `make fmt-check`, `make lint`, `make test`, `make typecheck`, or `make ci`.
  - Dev servers: `make dev-backend`, `make dev-frontend`.
  - Docker dev stack: `make build` (after Dockerfile/requirements changes), then `make up` / `make down` / `make clean`; then `make migrate-dc`.

## Planning and Investigation

- Treat the user's prompt, constraints, referenced files, and supplied artifacts as first-class inputs, then verify them against the committed repository state.
- Before planning or implementing, inspect the relevant code, config, interfaces, and docs to build a factual baseline.
- Research external libraries, framework behavior, or platform details with Context7 or primary docs when repo evidence alone is not enough.
- Analyze likely causes, solution paths, and tradeoffs, then cross-verify the result before committing to implementation.
- Use the planning workflow required by the active environment and higher-priority contributor guide. Treat legacy helpers such as `create-plan` as optional rather than required workflow dependencies.
- For repo-facing AI agent communication, default to `caveman:caveman` in `full` mode when the active environment provides it. Relax that style only when clarity or safety needs fuller wording, then return to terse mode.
- For authoritative natural-language governance or memory docs, use `caveman:compress` when it is available and safe, and keep the matching authority docs in sync when the caveman policy changes.

## Configuration & Environments

- .env files are mandatory; never commit secrets.
- Keep only `.env.example` and `.template` env files tracked. Real `.env` / `.env.docker` files stay local and ignored.
- Backend env keys align with `app/core/config.py` (e.g., `DATABASE_URL`, `ALEMBIC_DATABASE_URL`, `REDIS_*`, `CORS_ORIGINS`, `FRONTEND_BASE_URL`).
- Frontend reads `VITE_API_BASE_URL` (defaults to `http://localhost:8000`).
- Keep `REDIS_PASSWORD` consistent across `infra/.env`, `apps/backend/.env(.docker)`, and Compose files; Compose derives `REDIS_URL`.
- CORS: define explicit origins in `CORS_ORIGINS` (JSON list or comma-separated) for non-local hosts.
- Prefer `git worktree` over repeated branch switching when you need both legacy `backend/frontend` branches and the `apps/` layout checked out locally.

## Backend (FastAPI, SQLAlchemy, Redis/RQ)

- API structure
  - Entrypoint: `apps/backend/app/main.py`; versioned router prefix from `settings.api_v1_prefix` (default `/api/v1`).
  - Add routes under `apps/backend/app/api/v1/endpoints/` and mount in `apps/backend/app/api/v1/router.py`.
- Database & Migrations
  - Async SQLAlchemy engine/session in `apps/backend/app/db/session.py`. Inject sessions via dependency (`get_session`).
  - Use Alembic with `settings.alembic_database_url`. Generate revisions with descriptive names; run `make migrate` locally or `make migrate-dc` in Docker.
  - Prefer migrations over ad-hoc DDL; never modify live schemas without Alembic.
  - MySQL requires `existing_type=...` on Alembic `alter_column` operations that compile to `CHANGE/MODIFY COLUMN`, including renames done with `new_column_name`. Treat this as mandatory when editing nullability, defaults, names, or other column attributes in MySQL-backed revisions.
  - Validate migration revisions against MySQL before handoff. At minimum, run the narrowest applicable upgrade path such as `make migrate`, `make migrate-dc`, or `make alembic-upgrade-debug`.
- Timezone & DateTime handling
  - All persisted timestamps must use Philippine Standard Time (Asia/Manila, UTC+08:00). Generate current timestamps via `app.core.timezone.now()` and normalize external inputs with `ensure_timezone`.
  - Docker MySQL instances run with `--default-time-zone=+08:00`; avoid naive datetimes and always store timezone-aware values.
  - MySQL provides timezone-aware behavior via session settings; `sa.DateTime(timezone=True)` compiles to `DATETIME` to avoid the 2038 range limit imposed by `TIMESTAMP`. Do not coerce schema columns to `TIMESTAMP` unless a feature critically depends on automatic UTC conversion.
- Tasks & Caching
  - Redis DSN comes from `settings.redis_dsn`; RQ workers consume the `default` queue. Keep job payloads small and serializable.
  - For long or heavy AI/ML tasks, enqueue via RQ and expose job status endpoints.
- Error Handling & Logging
  - Follow `helpful-standards/error-handling-guidelines.md`: never leak internals; return user-safe messages.
  - Include and log a `requestId` per request; surface the same id in error responses.
  - Map common errors to consistent HTTP codes (validation 422, auth 401/403, not found 404, server 500).
- Performance & Limits
  - Apply `slowapi` rate limits to public endpoints.
  - For AI/ML (`transformers`, `sentence-transformers`, `onnxruntime`, etc. present in `apps/backend/requirements-dev.txt`), default to CPU-friendly models; lazy-load and cache.
  - Use pagination and selective fields for list endpoints.

## Modularity & Reuse

- Cross-role reuse
  - Build role-agnostic modules once; avoid per-role forks of similar features (e.g., evaluation forms, submission flow, analytics queries).
  - Express differences in capabilities and constraints via configuration, policy/permissions, and thin adapters.
- Backend
  - Consolidate domain logic in `app/services/*` and `app/lib/*`; keep API handlers thin and async.
  - Use policy helpers (e.g., `can_submit`, `can_review`, `can_view_analytics`) to gate behavior by role/tenant, not separate endpoints per role.
  - Prefer parameterized “option builders” or strategy objects over duplicating functions.
- Frontend
  - Implement headless hooks for shared logic (data fetching, validation, feature toggles) and wrap with presentational components per role as needed.
  - Use CVA/variants and composition with shadcn/ui primitives to express visual differences without forking components.
  - Configure tables, forms, and charts via role-aware schemas/column configs and ECharts option builders.

## Frontend (React, TanStack, Tailwind, shadcn/ui)

- Components & Styling
  - Use shadcn/ui primitives and Tailwind utilities; only create custom components when strictly necessary (see `helpful-standards/ui-ux-principles.md`).
  - Extend via composition/CVA and Tailwind overrides; do not fork or modify shadcn/ui source.
  - Add new components via the shadcn/ui CLI; avoid manual copy/paste.
    - Initialize if needed: `npx shadcn@latest init`
    - Add components: `npx shadcn@latest add button input dialog ...`
    - Docs: https://ui.shadcn.com/docs/cli
    - The CLI reads `apps/frontend/components.json`; keep aliases/paths accurate.
  - Reuse tokens and variables defined in `apps/frontend/src/styles/globals.css`.
  - For Codex sessions, treat user instructions, supplied mockups/reference screens, committed repo patterns, and shared tokens as the primary design authority. Use `uncodixfy` for UI/UX-facing work when it is available, pair it with `frontend-design` when the task genuinely needs UI build/design support, and if `uncodixfy` is unavailable follow `helpful-standards/ui-ux-principles.md` as the required fallback instead of inventing a new visual style.
  - Imports: use the `@` path alias configured in `apps/frontend/vite.config.ts`.
- Data & Routing
  - Use `src/api/client.ts` (Axios) for requests; avoid direct `fetch`.
  - Centralize base URL via `VITE_API_BASE_URL`; do not hardcode hostnames.
  - Use TanStack Router for navigation and TanStack Query for data fetching, caching, and mutations.
  - Charts: standardize on ECharts and `echarts-wordcloud` for all visualizations.
- Accessibility & UX
  - Prefer accessible patterns (labels, roles, keyboard nav). Test with Testing Library role/name queries.
  - Dashboards prioritize clarity and key actions per role (students, faculty, heads, admins, super-admins).

## Infrastructure & Local Dev

- Start dev stack with `make up` (run `make build` first when Dockerfiles/requirements change); run `make migrate-dc` after backend reports ready.
- Tail logs with `make logs-*` targets. Scale workers via Compose when needed.
- Use `infra/docker-compose.dev.yml` for local Docker development and `infra/docker-compose.dokploy.yml` for Dokploy deployment; treat `infra/README.md` as the supported infra map.
- MySQL timezone tables: populate once with `make db-tz-load` and verify with `make db-tz-check`.

## Contribution Workflow

- Keep PRs focused and small. Include tests and docs updates when adding features.
- Run `make ci` before pushing. Fix formatting with `make fmt` where needed.
- Prefer clear names, explicit types, and async correctness. Follow Ruff and ESLint rules (configs in `pyproject.toml` and `apps/frontend/eslint.config.js`).

## References

- Backend deps (dev): `apps/backend/requirements-dev.txt`
- Frontend scripts & engines: `apps/frontend/package.json`
- Make targets: `Makefile`

---
