# Proficiency — Faculty Evaluation System

## Overview

- Proficiency is a web-based faculty evaluation system for universities that collects, analyzes, and reports on teaching performance.
- It is **not** an LMS or enrollment portal; it focuses on evaluations and only the supporting workflows needed to run them.
- Roles: Students (primary evaluators), Faculty, Department Heads, University Admins, and Platform Admins.
- Multi-tenant by design; early deployments may target a single institution.

## Documentation (read this first)

- `docs/README.md` — documentation index + which doc wins if they conflict.
- `DEVELOPER-SETUP.md` — step-by-step setup (Windows/WSL2, macOS).
- `.specify/memory/constitution.md` — non-negotiable principles and stack rules.
- `AGENTS.md` — repo workflow and guardrails (AI agents + developers, including Codex skill usage rules).
- `helpful-standards/` — coding/testing/UX/error-handling standards, including the written fallback UI/UX constraints used when a Codex-only skill is unavailable.
- `infra/README.md` — current infra guide for Docker dev and Dokploy deployment.
- `docs/runbooks/hostinger-vps-baseline.md` — VPS hardening and maintenance runbook.

## Tech Stack and Tooling

This section provides a concise overview of the repository's stack and tooling. Exact dependency versions and exhaustive package lists still live in the manifests and CI/tooling files linked at the end of this section.

### Backend

- FastAPI (async) application server
- SQLAlchemy asyncio with MySQL 8 and Alembic migrations
- Redis and RQ for queue-backed background work
- Pydantic v2 and `pydantic-settings` for validation and configuration
- `slowapi`, `fastapi-users`, and `fastapi-mail` for public API protections, auth, and email workflows

### Frontend

- React 19 with Vite and TypeScript
- Tailwind CSS v4 and shadcn/ui
- TanStack Router and TanStack Query
- Axios and Zod for API access and schema validation
- ECharts for charting and data visualization

### Infrastructure

- Docker Compose for local orchestration
- Nginx and Caddy for deployment/runtime infrastructure
- Custom MySQL image with timezone tables loaded

### Tooling, Quality, and CI

- `make` for common repo workflows and developer commands
- Ruff, pytest, and related backend tooling
- ESLint, Prettier, Vitest, Testing Library, and MSW for frontend quality and tests
- GitHub Actions for CI

### Version Truth

Exact versions and dependency inventories live in:

- `apps/backend/requirements-prod.in`
- `apps/backend/requirements.txt`
- `apps/backend/requirements-dev.txt`
- `apps/frontend/package.json`
- `apps/frontend/package-lock.json`
- `pyproject.toml`
- `.github/workflows/ci.yml`

## Quickstart (recommended old-flow path)

1. First-time clone setup (Git LFS init/fetch, env files, host dependencies, and keyphrase assets): `make bootstrap`
2. Start the full Docker dev stack: `make dc-start`
3. Optional host dev servers after bootstrap:
   - backend: `make dev-backend` (default: http://localhost:8000)
   - frontend: `make dev-frontend` (default: http://localhost:5173)

For VS Code-family editors on Linux/WSL, `make bootstrap` creates `apps/backend/.venv`, and the tracked workspace settings now open new integrated terminals through a backend-activated bash profile. Existing local workspaces that previously cached a different interpreter may still need one recovery pass for Python editor features: run `Python: Clear Workspace Interpreter Setting`, then `Python: Select Interpreter`, and choose `apps/backend/.venv`.

The repository now stages the approved sentiment-model release payload under `apps/backend/models/sentiment/releases/` for later integration work. That payload is present for asset ownership and provenance only; this iteration does not enable backend inference or runtime loading yet.

`make bootstrap` now checks for the `git-lfs` binary, initializes Git LFS, fetches the staged model release automatically, installs the locked spaCy pipeline dependency used by the keyphrase runtime, and verifies the remaining local analysis assets. It is safe to rerun when you need to resync Git LFS assets, env files, local dependencies, or the local analysis assets. If the `git-lfs` binary is missing, bootstrap stops early with readable OS-specific install guidance. If an existing Git hook blocks repo-hook installation, bootstrap now falls back to a non-destructive `git lfs install --skip-repo` flow so setup can continue, then points contributors to `git lfs update --manual` or `git lfs update --force` only if they later want Git LFS to manage hooks in that clone.

For detailed contributor workflow rules, use `AGENTS.md` and the scoped app guides as the authoritative references. For UI/UX guardrails, use `helpful-standards/ui-ux-principles.md`. Speckit users should follow the `.specify` scripts and templates for `/speckit.*` artifact generation.

## Quickstart (Docker dev stack details)

1. Create/sync env files and backfill missing keys (safe/idempotent): `make env-bootstrap`
2. Build images (first time, or after dependency or Docker changes): `make build`
3. Start services: `make up`
4. Apply migrations inside Docker: `make migrate-dc`

One-liner alternative (build + up + migrate): `make dc-start`

The local dev stack now builds one reusable backend image for `backend`, `worker`, `import-worker`, `analysis-worker`, and `analysis-ml-worker` instead of rebuilding the same backend image shape separately for each worker service. The backend image still installs the locked spaCy pipeline during requirements sync and preloads the remaining keyphrase cache during `make build`, so fresh containers fail fast only when the image itself is stale and needs a rebuild.

When a migration renames or otherwise alters a MySQL column, Alembic `alter_column` calls must include the current `existing_type`. Omitting it causes clean Docker and CI upgrades to fail with `All MySQL CHANGE/MODIFY COLUMN operations require the existing type.`

The checked-in Docker worker topology now has three RQ services:

- `worker` runs `python scripts/run_rq_worker.py --with-scheduler email default` for Evaluation Assignment lifecycle automation and existing email/default jobs.
- `import-worker` runs `python scripts/run_rq_worker.py --with-scheduler imports` so delayed import cleanup jobs also drain.
- `analysis-worker` runs `python scripts/run_rq_worker.py --with-scheduler analysis` for analysis orchestration, retries, and startup reconciliation follow-up jobs.
- `analysis-ml-worker` runs `python scripts/run_rq_worker.py --with-scheduler --verify-analysis-ml-assets analysis-ml`, which keeps the fail-fast staged-sentiment plus local spaCy keyphrase-runtime asset check in the startup path.
- Worker-only Redis hardening is configured through `RQ_WORKER_*` env vars so long-lived RQ connections can be tuned without changing app-side Redis behavior.

Default ports (Docker dev stack):

- Backend: http://localhost:8000
- Frontend: http://localhost:5173
- MySQL: `127.0.0.1:3306`
- Redis: `127.0.0.1:6379`

## Common commands

Run `make help` for the full list.

| Command                                                                                                                                | Purpose                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `make bootstrap`                                                                                                                       | First-time clone setup: check Git LFS availability, initialize/fetch the staged model release, create/sync env files (including missing-key backfill), create the backend virtualenv, sync backend deps, provision the keyphrase runtime assets, and install frontend deps from the committed lockfile. |
| `make bootstrap-analysis-assets`                                                                                                       | Verify the local backend analysis keyphrase runtime assets and confirm the locked spaCy pipeline is installed in the backend environment.                                                                                                                                                                |
| `make env-bootstrap`                                                                                                                   | Create or sync `apps/backend/.env`, `apps/backend/.env.docker`, `apps/frontend/.env`, `apps/frontend/.env.docker`, and `infra/.env` (backfills missing keys from current examples without overwriting existing values).                                                                                 |
| `make setup`                                                                                                                           | Refresh host dependencies after the clone is already prepared: create/sync the backend virtualenv, provision the backend keyphrase runtime assets, and run `npm ci` in the frontend.                                                                                                                    |
| `make repo-sanity`                                                                                                                     | Check tracked layout rules, validate the repo-owned VS Code backend terminal profile, and reject misplaced repo-local `.venv` paths; the only supported repo-local backend virtualenv is `apps/backend/.venv`.                                                                                          |
| `make workspace-doctor` / `make workspace-doctor-clean`                                                                                | Detect or remove stale ignored files left behind when switching between legacy `backend/frontend` branches and the `apps/` layout.                                                                                                                                                                      |
| `make secret-scan`                                                                                                                     | Scan tracked files for likely real secrets before pushing env or config changes.                                                                                                                                                                                                                        |
| `make dev-backend` / `make dev-frontend`                                                                                               | Start FastAPI and Vite dev servers for local development.                                                                                                                                                                                                                                               |
| `make dc-start`                                                                                                                        | Recommended one-command Docker start after bootstrap. Runs `make build`, `make up`, and `make migrate-dc` in sequence (after ensuring env files exist).                                                                                                                                                 |
| `make build`                                                                                                                           | Build/update Docker dev images (run after Dockerfile/requirements changes).                                                                                                                                                                                                                             |
| `make up` / `make down` / `make clean`                                                                                                 | Start/stop the Docker dev stack (clean also drops volumes).                                                                                                                                                                                                                                             |
| `make migrate` / `make migrate-dc`                                                                                                     | Apply Alembic migrations locally or inside the Docker backend.                                                                                                                                                                                                                                          |
| `make fmt` / `make fmt-check`                                                                                                          | Apply or check formatting (Ruff + Prettier).                                                                                                                                                                                                                                                            |
| `make lint`, `make typecheck`, `make test`, `make ci`                                                                                  | Run quality gates individually or together (`make test` runs backend pytest + frontend unit/integration Vitest suites).                                                                                                                                                                                 |
| `make test-backend` / `make test-frontend-unit` / `make test-frontend-integration`                                                     | Run the long test checkpoints individually from the repo root so interrupted runs can resume from the smallest unfinished stage.                                                                                                                                                                        |
| `npm --prefix apps/frontend run test:unit` / `npm --prefix apps/frontend run test:integration`                                         | Run the frontend unit tier directly or the frontend integration tier through the repo's batched runner for whole-suite execution; pass explicit test files when you need a focused direct integration run.                                                                                              |
| `make build-frontend`                                                                                                                  | Build the frontend from the repo root (equivalent to `npm --prefix apps/frontend run build`).                                                                                                                                                                                                           |
| `make alembic-check`                                                                                                                   | Ensure the Alembic graph has a single head revision.                                                                                                                                                                                                                                                    |
| `make logs` / `make logs-backend` / `make logs-db` / `make logs-worker` / `make logs-analysis-worker` / `make logs-analysis-ml-worker` | Tail logs from Docker services, including the split analysis workers.                                                                                                                                                                                                                                   |
| `make infra-check`                                                                                                                     | Validate the supported infra env examples, Dokploy service mappings, and compose files.                                                                                                                                                                                                                 |
| `make db-tz-load` / `make db-tz-check`                                                                                                 | Load/verify MySQL timezone tables in Docker.                                                                                                                                                                                                                                                            |
| `make geo-import` / `make geo-verify`                                                                                                  | Geo reference helpers (SQL import hints + sanity checks).                                                                                                                                                                                                                                               |

## Configuration (minimal)

- Source of truth for supported keys:
  - Backend: `apps/backend/.env.example` and `apps/backend/app/core/config.py`
  - Frontend: `apps/frontend/.env.example`
  - Infra: `infra/.env.example`
  - Dokploy deployment: `infra/dokploy-env-strat/project.env.example`, `infra/dokploy-env-strat/environment.production.env.example`, `infra/dokploy-env-strat/environment.staging.env.example`, and `infra/dokploy-env-strat/service-vars.env.example`
- `VITE_API_BASE_URL` should be the backend origin (example: `http://localhost:8000`). The frontend calls routes like `/api/v1/...` on that origin.

## Quality gate (what “ready” means)

- Run formatting + checks: `make fmt` then `make ci`
- `make ci` now includes `make repo-sanity` and `make secret-scan` before lint, typecheck, and test work.
- If a long local run is interrupted by the shell, terminal, or agent session, that is not itself a test timeout. Resume from the smallest unfinished checkpoint such as `make test-backend`, `make test-frontend-unit`, `make test-frontend-integration`, or `make build-frontend` instead of restarting `make ci` from zero.
- If a frontend test fails on timeout, identify the timeout source first (Vitest test timeout vs Testing Library async wait) and fix synchronization/races before widening timeouts.
- Keep frontend integration suites behavior-scoped and helper-backed. If one file becomes a hotspot, split it by workflow or concern before adding more cases or widening timeouts.
- If you need an extra confidence pass: `cd apps/frontend && npm run build`

## Docker performance notes

- The dev stack is intentionally heavy because the backend image carries the staged sentiment runtime assets plus the Python ML dependencies already pinned in `apps/backend/requirements-docker-dev.txt`.
- Docker Desktop may report several gigabytes of memory reserved for the shared WSL VM even when the live containers are using much less. Check actual container memory with `docker stats --no-stream`.
- For Windows + WSL, keep this repo under the Linux filesystem (for example `/home/<user>/code/...`), not under `/mnt/c/...`. Docker documents much better bind-mount performance from the Linux filesystem.
- If Docker Desktop or WSL memory pressure becomes a problem, use WSL resource controls such as `.wslconfig` limits and `autoMemoryReclaim`. See Docker's WSL best-practices guide in `DEVELOPER-SETUP.md`.

## Branch Layout Transitions

- `eval-assignment-ui-cleanup` and its descendants use `apps/backend` + `apps/frontend`.
- Older branches that still use `backend` + `frontend` are legacy. Rebase them onto the updated `develop` before opening a PR when possible.
- If you must keep working on an old-layout branch, prefer a separate `git worktree` instead of switching one working tree back and forth.
- If you do switch a single working tree between layout families, run `make workspace-doctor` first. Use `make workspace-doctor-clean` only to remove stale ignored files from the opposite layout.

## Secret Hygiene

- Keep only `.env.example` and `.template` files in Git. Real `.env`, `.env.docker`, and deployment secrets must stay ignored or live in a private secret store.
- `make secret-scan` checks tracked files for likely real secrets. Run it before pushing any env, config, or security-related changes.
- Placeholder examples such as `<your-gemini-developer-api-key>` are allowed, including shell-doc snippets that use line continuations.
- Enable GitHub secret scanning and push protection for this repository when your plan supports it, but do not rely on that as the only safeguard.

## Where to find feature details

- Evaluations reference: `docs/evaluations/README.md`
- Geo reference seeding + endpoints: `docs/geo-reference.md`
- Manual QA seed + checklist: `docs/manual-qa/evaluator-execution-seed-and-checklist.md`
- Auth throttling runbooks: `docs/runbooks/`

## CI

- CI is defined in `.github/workflows/ci.yml` and runs the same lint, typecheck, and test surface as `make ci`, with frontend unit and integration tiers executed separately plus extra CI-only build and migration checks.
