# Repository Cleanup and Reorganization Handover

Date: 2026-03-07
Status: Approved for implementation in a fresh session
Scope: repository cleanup, documentation reorganization, apps layout migration, scoped agent instructions

## Purpose

This document is the implementation handoff for the approved repository cleanup and reorganization effort. It captures only the decisions and evidence needed to begin execution in a new chat/session without reconstructing prior discussion.

No implementation has been done yet in this effort. This handover file is the only intended tracked change from this session.

## Approved Decisions

### 1. Repository structure target

- Do not move the project to `src/backend` and `src/frontend`.
- Use an apps-style layout instead:
  - `apps/backend`
  - `apps/frontend`
- Reason: a strict `src/` move would create an awkward `src/apps/frontend/src/...` structure because the frontend already has its own internal `src/` tree.

### 2. History retention policy

- Keep historical material in the repository.
- Reorganize retained material into clearer locations instead of aggressively deleting it.
- Delete only clearly dead files and stale helpers that are not needed by runtime, tests, docs, or tooling.

### 3. Tooling directory policy

- Preserve the existing tooling/editor directories:
  - `.specify`
  - `.codex`
  - `.gemini`
  - `.windsurf`
  - `.vscode`
- Do not remove them as part of the cleanup.

### 4. Scoped instruction files

- The final intended instruction-file layout is:
  - root `AGENTS.md`
  - `apps/backend/AGENTS.md`
  - `apps/frontend/AGENTS.md`
  - root `GEMINI.md`
- Do not add `infra/AGENTS.md` in the first pass.
- Root `AGENTS.md` should become shorter and contain only repo-wide rules, authority order, validation gates, documentation-sync rules, and cross-cutting guidance.
- Backend-specific guidance moves to `apps/backend/AGENTS.md`.
- Frontend-specific guidance moves to `apps/frontend/AGENTS.md`.

### 5. Gemini strategy

- Keep a single short root `GEMINI.md`.
- Do not create scoped `GEMINI.md` files.
- Scoped `AGENTS.md` is approved.
- Gemini support for reading scoped `AGENTS.md` is conditional.
- Only enable that if a validation step using Gemini CLI `/memory show` proves that repo-root sessions do not unintentionally load unrelated sibling scoped files.
- If Gemini validation is ambiguous or negative, leave Gemini on root-only `GEMINI.md` and document that scoped instructions are Codex-first.

## Verified Baseline From This Session

The current repository was checked before planning implementation.

### Worktree state

- `git status --short` returned no tracked changes before writing this handover.

### Quality and readiness checks that passed

All of the following were run successfully during this session:

- `make fmt-check`
- `make lint`
- `make typecheck`
- `make test`
- `make alembic-check`
- `npm --prefix apps/frontend run build`

Observed results of note:

- Backend tests passed: 326 tests.
- Frontend tests passed: 246 tests.
- Frontend production build passed.
- Alembic single-head check passed.

These checks are the hard safety baseline for the cleanup. Each implementation batch must preserve them.

## Key Findings That Shaped The Plan

### 1. The repo is heavily path-coupled today

The current `apps/backend/` and `apps/frontend/` roots are hard-coded across:

- `Makefile`
- `pyproject.toml`
- `.github/workflows/ci.yml`
- `infra/docker-compose.dev.yml`
- `infra/docker-compose.yml`
- `scripts/bootstrap_env.py`
- `README.md`
- `DEVELOPER-SETUP.md`
- `AGENTS.md`
- `GEMINI.md`
- `helpful-standards/*`
- tests and spec/docs references

This cannot be treated as a simple folder rename.

### 2. Most tracked size is outside live app code

The largest tracked areas identified in this session were primarily:

- `docs/archive/import-source-data`
- `apps/backend/geo_data`
- former vendored dependency material under the backend tree
- `docs/manual-qa/assets/evaluation-templates`
- `docs/planning`

This means the cleanup should start with retained-vs-deletable reference material, not just source-code movement.

### 3. Some "temp" files are actually test fixtures

The following tracked files were referenced by backend tests/docs and had to be rehomed before the temporary-material cleanup could complete:

- `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.csv`
- `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.docx`
- `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.pdf`
- `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.xlsx`

### 4. One root file is already confirmed dead

- Root `.eslintignore` is stale/obsolete because the repo uses flat ESLint config in `apps/frontend/eslint.config.js`, and the repo guidance already states `.eslintignore` is not respected.

### 5. Scoped AGENTS is justified; scoped GEMINI is not yet justified

Why scoped `AGENTS.md` is worth doing:

- The current root `AGENTS.md` mixes global, backend, frontend, infra, testing, and tooling guidance in one large file.
- Backend/frontend-specific guidance is significant enough to split.
- Scoped `AGENTS.md` should improve relevance for agents operating inside those app trees.

Why scoped `GEMINI.md` is not automatically approved:

- Gemini context loading may be hierarchical enough to pull sibling scoped files when run from repo root.
- Mirroring `GEMINI.md` across app trees would increase maintenance drift.
- The approved approach is to keep root `GEMINI.md` only and conditionally test whether Gemini should also recognize `AGENTS.md`.

## Approved Implementation Scope

### A. Files/directories approved for deletion once execution begins

Delete these as part of implementation, with references updated as needed:

- the former vendored dependency directory under `apps/backend/`
- root `.eslintignore`
- root `.dockerignore`
- root `.npmignore`
- root `.prettierignore`
- root `.gitattributes`
- obsolete QA reopen-plan note
- obsolete auth refresh risk-checklist note

Notes:

- The former vendored dependency directory under `apps/backend/` was identified as stale vendored dependency material; runtime dependencies are already installed from requirements files.
- Root helper dotfiles above should only be removed after confirming app-local equivalents or actual non-usage in the migrated layout.

### B. Files/directories approved for move/rehome rather than deletion

Move these into clearer retained locations:

- planning docs -> `docs/planning/`
- archived import source data -> `docs/archive/import-source-data/`
- manual QA assets -> `docs/manual-qa/assets/`
- manual QA checklist markdown files -> `docs/manual-qa/checklists/`
- UCLM sample files -> a dedicated backend regression-fixture location

### C. Files/directories explicitly preserved

Do not remove as part of the cleanup:

- `specs/`
- `.specify/`
- `.codex/`
- `.gemini/`
- `.windsurf/`
- `.vscode/`
- `apps/backend/geo_data/` until or unless separately proven removable
- current runtime frontend public assets
- test-dependent sample files after they are rehomed

## Implementation Order

Implement in phases. Do not do a single big-bang move.

### Phase 1. Cleanup and rehome reference material

Goals:

- remove clearly dead root files
- rehome retained planning/manual-QA/archive materials
- move test fixtures out of the legacy temporary-material area
- eliminate tracked temporary-material usage except for the handover and anything intentionally still pending migration

Expected work:

- update references in docs/specs/tests
- keep behavior unchanged
- preserve green baseline after the phase

### Phase 2. Apps layout migration

Goals:

- move `backend` -> `apps/backend`
- move `frontend` -> `apps/frontend`
- update all tooling and docs that assume the old roots

Expected work:

- `Makefile`
- CI
- Compose files
- env bootstrap script
- Python and frontend configs
- tests and hard-coded paths
- docs and standards

Important:

- keep top-level developer commands stable if practical
- do not introduce symlink-based compatibility as the primary solution

### Phase 3. Instruction-file restructuring

Goals:

- shorten root `AGENTS.md`
- add scoped apps/backend/frontend `AGENTS.md`
- keep root `GEMINI.md` short
- document authority and scope clearly

Expected content split:

- root `AGENTS.md`: repo-wide rules only
- backend `AGENTS.md`: FastAPI, SQLAlchemy, Alembic, backend test rules, backend path map, backend-specific tooling notes
- frontend `AGENTS.md`: React/Vite/TanStack/shadcn, frontend tests, UI/UX expectations, auth-cache guidance, frontend-specific tooling notes

### Phase 4. Gemini conditional validation

Goals:

- determine whether Gemini should also read `AGENTS.md`

Required validation:

- run Gemini CLI `/memory show` from:
  - repo root
  - `apps/backend`
  - `apps/frontend`
- if enabling `AGENTS.md` in Gemini config causes repo-root sessions to over-load sibling app scopes, do not enable it
- if behavior is clean and scoped as desired, update `.gemini/settings.json` accordingly

## Execution Guardrails

- Treat this as a no-feature-change refactor.
- Do not change HTTP APIs, DB schema, or runtime behavior unless required to preserve current behavior during path migration.
- Do not remove historical/spec/archive material unless it has been explicitly approved above or is proven dead and unreferenced.
- After each meaningful phase, rerun the full safety baseline.
- Update docs as part of the same implementation batch; do not defer doc updates.

## Specific Validation Requirements

After each phase, rerun:

- `make fmt-check`
- `make lint`
- `make typecheck`
- `make test`
- `make alembic-check`
- `npm --prefix apps/frontend run build` after the apps move lands

Also run these targeted verifications during execution:

- `docker compose -f infra/docker-compose.dev.yml config`
- `docker compose -f infra/docker-compose.yml config`
- path sweeps for stale references to:
  - `apps/backend/`
  - `apps/frontend/`
  - `docs/planning/`
  - legacy temporary-material paths
- Gemini `/memory show` validation before any Gemini config change

## Important Repo Facts To Recheck During Implementation

These were true during planning and should be revalidated briefly in the fresh session before mutations begin:

- root `AGENTS.md` currently contains a mix of repo-wide and app-specific guidance
- root `GEMINI.md` is short and summary-style
- `.specify/scripts/bash/update-agent-context.sh` currently assumes root `AGENTS.md` and root `GEMINI.md`
- `infra/README.md` already carries substantial infra-specific operational guidance
- backend tests currently insert backend-root paths into `sys.path`
- CI currently uses `backend` as `PYTHONPATH` and `frontend` as the frontend working directory

## Suggested First Implementation Prompt For The Fresh Session

Use this handover file as the primary context document.

Recommended opening instruction for the fresh session:

"Implement the approved repository cleanup and reorganization plan described in `docs/planning/handoffs/2026-03-07-repo-cleanup-handover.md`. Start by re-validating the current baseline and then execute Phase 1 completely before proceeding to later phases. Preserve behavior, preserve the green test/build baseline, and keep docs in sync as changes are made."

## Sources Consulted During Planning

Primary repo evidence:

- current repository tree and tracked file sizes
- `AGENTS.md`
- `GEMINI.md`
- `README.md`
- `DEVELOPER-SETUP.md`
- `docs/README.md`
- `Makefile`
- `.github/workflows/ci.yml`
- `infra/docker-compose.dev.yml`
- `infra/docker-compose.yml`
- `scripts/bootstrap_env.py`
- `apps/backend/tests/*`
- `.specify/scripts/bash/update-agent-context.sh`
- `infra/README.md`

External references checked during planning:

- OpenAI Codex documentation/articles relevant to `AGENTS.md` usage
- Gemini CLI documentation relevant to context-file behavior and configuration
