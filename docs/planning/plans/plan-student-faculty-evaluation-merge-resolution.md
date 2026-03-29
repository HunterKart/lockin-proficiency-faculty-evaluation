# Merge Resolution Plan: `student-faculty-evaluation`

## Summary

- Merge base: `94af38a`
- Primary authority: `main`
- Secondary reference: `develop` only when it clarifies newer intended behavior
- Scope: resolve the active merge conflicts while preserving valid branch-only student and department-head faculty-evaluation UI work

## Repository Truth

- `main` has already modernized the repository structure into `apps/backend` and `apps/frontend`.
- `main` is authoritative for governance docs, CI, tooling, migrations, shared components, router/search handling, access-code management, and the Evaluation Assignment module.
- The branch still contains meaningful evaluator-facing UI work, but mostly in the legacy root `frontend/` tree.
- `main` already has evaluation domain models for periods, tasks, submissions, and submission flags, but does not yet expose evaluator-facing pending/history/submission endpoints.

## Execution Strategy

### Main-wins areas

- Accept `main` for:
  - `.specify/memory/constitution.md`
  - `AGENTS.md`
  - `README.md`
  - `DEVELOPER-SETUP.md`
  - `Makefile`
  - `.github/workflows/ci.yml`
  - `helpful-standards/testing-guidelines.md`
  - `helpful-standards/ui-ux-principles.md`
  - `infra/docker-compose*.yml`
  - backend access-code/admin-email files and related tests
  - academic-reference backend/frontend contracts
  - retired registration-management specs and legacy root-tree implementation files

### Manual merge areas

- Manually merge:
  - `apps/frontend/package.json`
    - keep `main` test-tier scripts and `react-day-picker`
    - align shared theme dependencies with `main`; do not preserve removed `next-themes` usage
  - `apps/frontend/package-lock.json`
    - regenerate from the resolved manifest
  - `apps/frontend/src/routes/router.tsx`
    - keep `main` typed dashboard-search validation and access control
    - preserve evaluation-view awareness
  - `apps/frontend/src/routes/app/dashboard-view-switch.tsx`
    - keep `main` lazy-loading and registration-management routing
    - restore branch student-home behavior and evaluator view wiring
  - `apps/frontend/src/features/evaluations/index.tsx`
    - keep `main` access guards and lazy admin views
    - route to preserved student and department-head evaluator screens

### Forward-port branch-only evaluator UI

- Move valid branch-only UI into `apps/frontend/src/features/evaluations/`:
  - `student/*`
  - `department-head/*`
- Preserve:
  - student dashboard pending-evaluation flow
  - student evaluation history
  - department-head evaluate-faculty flow
  - department-head evaluation history
  - autosave/integrity/unsaved-navigation behavior covered by branch-added tests

### Normalization rules

- Keep the preserved evaluator UI compatible with current repo standards:
  - current tokens and typography
  - explicit action controls
  - shared `StatusFilterDropdown`
  - shared `TablePagination`
  - no row-click or selection-checkbox primary workflow
  - keep mock/static data because no stable evaluator API exists yet

## Verification Plan

- Confirm no unmerged files remain.
- Confirm no conflict markers remain.
- Run targeted frontend tests for evaluator guards, autosave, integrity, and router flows.
- Run targeted backend tests for the backend surfaces affected by conflict resolution.
- Run:
  - `make fmt`
  - `make ci`
  - `cd apps/frontend && npm run build`
