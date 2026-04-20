# Gemini Workspace Context: Proficiency

Use this file as a short index only. Use `docs/README.md` as the map for supporting docs. Source-of-truth documents, in order:

1. `.specify/memory/constitution.md`
2. `AGENTS.md`
3. The nearest scoped `AGENTS.md` under `apps/backend` or `apps/frontend`
4. `helpful-standards/`
5. `README.md`, `DEVELOPER-SETUP.md`, and `infra/README.md`
6. `docs/README.md` and the rest of `docs/`

Scoped AGENTS policy:
- For backend work, load `apps/backend/AGENTS.md` after the root `AGENTS.md`.
- For frontend work, load `apps/frontend/AGENTS.md` after the root `AGENTS.md`.
- For cross-app work, use the root file plus both scoped files.
- Root `AGENTS.md` owns repo-wide rules and cross-app sharp edges. Scoped guides own app-local APIs, tests, tooling quirks, and file maps.
- No rule required for repo-root or cross-app work should live only in a scoped guide.
- Current Gemini CLI memory checks surface this root file from each app directory, so load the scoped app guide manually when you need backend- or frontend-specific rules.

Codex skill note:
- When the active environment supports the `Caveman` plugin, use `caveman:caveman` in `full` mode by default for repo-facing natural-language output and `caveman:compress` for safe compression of authoritative natural-language governance or memory docs.
- Gemini should mirror the same terse, high-signal, low-filler communication standard even when those Codex-specific skills are unavailable.
- `caveman:compress`-style maintenance must preserve headings, code blocks, inline code, URLs, commands, file paths, and policy meaning exactly.
- `AGENTS.md` may require Codex-only skills such as `uncodixfy` for UI/UX work when those skills are available in the active Codex environment.
- Gemini should use the same written workflow and UI/UX rules from `AGENTS.md`, `apps/frontend/AGENTS.md`, and `helpful-standards/ui-ux-principles.md`, but should not assume Codex skill availability.
- For `intent-guard`, follow the routing rules from `AGENTS.md`: use it only for bounded evaluative review of a concrete artifact or implementation surface, not for vague criticism, brainstorming, forced issue-finding, or redesign-first work. If there is no clear target artifact or inspectable evidence yet, narrow the scope first and avoid invoking `intent-guard` until the review can be grounded.

Frontend testing note:
- Follow the test architecture and performance rules in `AGENTS.md`, `apps/frontend/AGENTS.md`, and `helpful-standards/testing-guidelines.md`: choose the smallest tier that proves the behavior, keep integration suites behavior-scoped, extract shared route/query/MSW helpers, and use explicit file targets when debugging a hotspot that the one-file batched integration runner with a single retry would otherwise serialize across whole-suite batches.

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
