# Gemini Workspace Context: Proficiency

Use this file as a short index only. Source-of-truth documents, in order:

1. `docs/README.md`
2. `.specify/memory/constitution.md`
3. `AGENTS.md`
4. The nearest scoped `AGENTS.md` under `apps/backend` or `apps/frontend`
5. `helpful-standards/`
6. `README.md`, `DEVELOPER-SETUP.md`, and `infra/README.md`

Scoped AGENTS policy:
- For backend work, load `apps/backend/AGENTS.md` after the root `AGENTS.md`.
- For frontend work, load `apps/frontend/AGENTS.md` after the root `AGENTS.md`.
- For cross-app work, use the root file plus both scoped files.
- Current Gemini CLI memory checks surface this root file from each app directory, so load the scoped app guide manually when you need backend- or frontend-specific rules.

Project snapshot:
- Backend: FastAPI + SQLAlchemy asyncio + MySQL + Alembic + Redis/RQ
- Frontend: React + Vite + TypeScript + Tailwind + shadcn/ui + TanStack Router/Query
- Repo layout: `apps/backend`, `apps/frontend`, `infra`, `docs`, `specs`

Common commands:
- `make setup`
- `make dev-backend`
- `make dev-frontend`
- `make ci`
- `npm --prefix apps/frontend run build`

Quick pointers:
- Backend entrypoint: `apps/backend/app/main.py`
- Backend settings: `apps/backend/app/core/config.py`
- Frontend API client: `apps/frontend/src/api/client.ts`
- Frontend tokens: `apps/frontend/src/styles/globals.css`
