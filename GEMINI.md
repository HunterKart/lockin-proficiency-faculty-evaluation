# Gemini Workspace Context: Proficiency

This file is a quick “index + rules snapshot” for Gemini. It stays short on purpose to reduce drift; use the linked docs as the source of truth.

## Start here (most important links)

- `docs/README.md` — where to find docs + which doc wins if they conflict.
- `.specify/memory/constitution.md` — non-negotiable project principles and stack rules.
- `AGENTS.md` — practical repo workflow (commands, guardrails, testing, patterns).
- `helpful-standards/` — coding/testing/UX/error-handling standards.
- `DEVELOPER-SETUP.md` — step-by-step environment setup.
- `infra/README.md` — deployment and VPS hardening notes.

## Project snapshot

- **What it is:** a web-based faculty evaluation system (not an LMS) with roles for Students, Faculty, Department Heads, Admins, and Super Admins.
- **Backend:** FastAPI (async) + SQLAlchemy (async) + MySQL + Alembic; Redis + RQ for rate limits and background jobs.
- **Frontend:** React (Vite) + TypeScript + Tailwind CSS + shadcn/ui; TanStack Router/Query; ECharts for charts.

## Golden commands (common workflows)

- Install deps: `make setup`
- Run dev servers: `make dev-backend`, `make dev-frontend`
- Docker dev stack:
  - Build images (when Dockerfile/requirements change): `make build`
  - Start/stop: `make up` / `make down` / `make clean`
  - Apply migrations (in Docker): `make migrate-dc`
- Run the quality gate locally: `make ci`

## “Must follow” rules (high signal)

- Follow `.specify/memory/constitution.md`, then `AGENTS.md`, then `helpful-standards/*` (see `docs/README.md` for the full order).
- Keep “how to run it” docs describing current behavior. Put future ideas in `specs/` or `docs/` and label them clearly as **Planned** or **Direction**.
- Don’t commit secrets or real `.env` files. Update `.env.example` files when settings change.
- Keep backend handlers async; offload long work to RQ (worker) rather than blocking requests.
- Use `frontend/src/api/client.ts` for HTTP; set `VITE_API_BASE_URL` to the backend origin (example: `http://localhost:8000`).
- UI: use shadcn/ui + Tailwind tokens; charts must use ECharts; follow `helpful-standards/ui-ux-principles.md`.
- Errors must be user-safe and traceable (include/log a `requestId`); see `helpful-standards/error-handling-guidelines.md`.
- Tests are required for new code and fixes; follow the repo patterns (pytest + httpx/respx; Vitest + Testing Library + MSW).

## Where to edit things (quick pointers)

- Backend entrypoint: `backend/app/main.py`
- Backend settings: `backend/app/core/config.py`
- API routers/endpoints: `backend/app/api/v1/router.py`, `backend/app/api/v1/endpoints/`
- DB session/base: `backend/app/db/session.py`, `backend/app/db/base.py`
- Frontend API client: `frontend/src/api/client.ts`
- Frontend global styles/tokens: `frontend/src/styles/globals.css`

## Context7 (library docs)

When you need up-to-date library docs:

1. Resolve the library ID (tool name often “resolve-library-id”).
2. Query the docs with that ID (tool names vary by environment, e.g., “query-docs” / “get-library-docs”).
3. Apply guidance that fits this repo’s pinned versions and existing patterns.

