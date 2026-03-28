# Evaluation Assignment Module Analysis (Current-State Context)

> Superseded note: this analysis predates the 2026-03-27 simplification pass and may still describe now-removed recurring planning context as if it were active. Preserve it as repository-history context only. Use `specs/009-evaluation-assignment/spec.md`, `specs/009-evaluation-assignment/quickstart.md`, `specs/009-evaluation-assignment/data-model.md`, `specs/009-evaluation-assignment/contracts/evaluation-assignment.openapi.yaml`, and `docs/evaluations/README.md` for current shipped behavior.

## Purpose (Non-binding)

This document is contextual reference material only, produced from repository inspection, focused test reruns, and limited historical git reconstruction on the current branch.

It is intended to:

- capture current-state facts and constraints so later briefs, specs, and plans do not drift from the repository
- preserve validated historical context from the pre-disable write path where that context still matters

It is not:

- a final specification
- a decision-locking document
- a replacement for the repository, `docs/README.md`, `AGENTS.md`, or later Speckit artifacts

## Authority Note (Current)

- Current-state truth comes first from repository code, tests, config, migrations, and current docs that still match the repository.
- This analysis document is a companion summary of that current-state truth. It does not silently override the repository.
- [`evaluation-assignment-module-feature-brief.md`](./evaluation-assignment-module-feature-brief.md) is the planning-direction companion for this module. Use it for intended behavior and open product questions; use this file for repo-grounded current-state and validated historical context.
- Older specs, contracts, and plans remain useful as historical context, but they are not safe to read as present-tense truth unless revalidated.

## Verified As Of

- Date: 2026-03-19
- Branch: `eval-assignment-ui-cleanup`

## 0) Scope, Method, and Verification

**Scope**

- The University Admin Evaluation Assignment page reached via `view=evaluation_assignment`
- The backend evaluation-periods API surface under `/api/v1/evaluations/periods`
- Supporting academic-reference catalogs used by the page
- Closely related template-lifecycle behavior that affects Assignment behavior and integration

**Method**

1. Inspect current frontend wiring, hooks, page behavior, and tests.
2. Inspect current backend endpoints, models, config, and tests.
3. Re-check previously reported contradictions against the current branch state.
4. Reconstruct the last pre-disable write-enabled implementation from git history where still relevant.

**Focused verification run during this refresh**

- `REDIS_URL=memory:// apps/backend/.venv/bin/python -m pytest -q apps/backend/tests/api/test_evaluation_periods.py apps/backend/tests/api/test_academic_references.py` -> `15 passed`
- `npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/assignment-page.test.tsx src/test/evaluations/assignment-page-guard.test.tsx` -> `8 passed`

## 1) Verified Current State on the Current Branch

### 1.1 Frontend

- The module is reachable from the University Admin dashboard via `view=evaluation_assignment`.
- The page is wired to backend-driven list and metadata reads:
  - `GET /api/v1/evaluations/periods`
  - `GET /api/v1/evaluations/periods/meta`
- Academic references are live and used by the page:
  - `GET /api/v1/academic/terms`
  - `GET /api/v1/academic/modalities`
  - `GET/POST/PATCH /api/v1/academic/school-years`
- The page is hard-coded into read-only mode today:
  - `ASSIGNMENT_READ_ONLY_MODE = true`
  - `useEvaluationAssignments()` rejects writes instead of calling live mutations
- The current preview still contains UI that implies future write behavior but is not persisted today:
  - create-assignment composer dialog
  - summary dialog with typed confirmation phrase `SCHEDULE`
  - mismatch-confirmation flow for template-role differences
  - template-usage panel that calls a backend endpoint that is still `501`
  - edit dialog that simulates save success locally
  - archive action that shows a toast only
- The current preview exposes an unresolved assessment-period drift:
  - UI options include `midterm`, `final`, and `summer`
  - current backend config only allows `midterm` and `final`
- The current preview follows a warning-and-confirm mismatch pattern, not a hard block:
  - selecting a template labeled for the other evaluator role shows a warning
  - the review flow can continue after explicit confirmation
- The details view includes a local audit timeline panel, but there is no current backend audit-history endpoint or persisted audit feed behind it.

### 1.2 Backend

- `GET /api/v1/evaluations/periods/meta` is enabled and returns current scheduling limits from config.
- `GET /api/v1/evaluations/periods` is enabled and supports:
  - `state`
  - `role`
  - `school_year_id`
  - `term_id`
  - `q`
  - `page`
  - `page_size`
- Search term `q` is applied in Python after DB filtering, and pagination is applied after that in-memory filter step.
- The following endpoints are currently hard-disabled with `501` and `EVALUATION_ASSIGNMENT_DISABLED`:
  - `POST /api/v1/evaluations/periods`
  - `GET /api/v1/evaluations/periods/{period_id}`
  - `PATCH /api/v1/evaluations/periods/{period_id}`
  - `DELETE /api/v1/evaluations/periods/{period_id}`
  - `GET /api/v1/evaluations/templates/{template_id}/usage`
- Current assignment schemas are read-only list/meta shapes only. There are no typed create/update DTOs on the current branch.

### 1.3 Data, Config, and Persisted Constraints

- Current evaluation period state names are:
  - `scheduled`
  - `active`
  - `ended`
  - `archived`
- `evaluation_min_window_days = 3`
- `evaluation_max_window_days = 45`
- `evaluation_max_start_lead_days = 365`
- `evaluation_allowed_assessment_periods = ('midterm', 'final')`
- `assessment_period` is stored as `String(32)`. The DB does not enforce an enum allow-list.
- `evaluation_period_templates` enforces one template per evaluator role per period via PK `(period_id, evaluator_role)`.
- `evaluation_period_templates.template_id` is protected by FK `ondelete='RESTRICT'`.
- `evaluation_periods.term_id` and `modality_id` are protected by FK `ondelete='RESTRICT'`.

### 1.4 School-Year Lifecycle as Implemented Today

- School-year read models expose both ownership and source:
  - `owned_by_tenant`
  - `source` (`tenant` or `system`)
- Current admin reads include both visible system/global years and tenant-owned years for the admin's university.
- System/global years remain read-only in current backend/frontend behavior.
- Tenant-owned years are the editable rows and carry `university_id`.
- Current backend lifecycle behavior distinguishes:
  - active years
  - inactive years
  - past years that cannot be reactivated once they fall outside the current/present window
- The operative cutoff is current-year based:
  - past year: `year_start <= current_year - 2`
  - present/future year: `year_start >= current_year - 1`
- There is no separate persisted backend state named `historical`.
- The current Assignment page UI uses `archived` as a display label for the inactive/past bucket in the School Year Manager, but that is UI labeling, not a separate backend lifecycle state.

### 1.5 Template-Lifecycle Coupling Already Present

- Templates already support:
  - optimistic-lock version checking on edit
  - immutable version snapshots in `evaluation_template_versions`
  - assigned-template locking for edit/archive
- Current template behavior that affects Assignment integration:
  - assigned templates cannot be archived
  - template edits fail if the submitted version is stale
- The assignment page currently fetches active templates for new assignment composition, even though the historical assignment service allowed broader reuse semantics.

## 2) Historically Recoverable Context (Pre-Disable State)

The last write-enabled implementation is the parent of commit `1ddad50` (`1ddad50^`), before the repo reorganization into `apps/`.

Important path note:

- Historical files at that commit live under `backend/...` and `frontend/...`, not `apps/backend/...` or `apps/frontend/...`.

At `1ddad50^`, the module previously had:

- backend assignment service with create/update/get/list/cancel behavior
- backend template-usage aggregation service
- typed assignment DTOs for create/update/usage
- write-enabled frontend API and hook for assignment mutations
- overlap checks and write-path validation logic
- template lock/unlock behavior tied to assignment lifecycle

Historically recoverable write-path rules that remain relevant reference material:

- scheduling windows were validated against backend config
- assignment/template overlap and lifecycle rules existed in service logic, not in DB constraints
- template mismatch handling followed a warning/confirm pattern instead of an unconditional hard block

Historically explored but not implemented even then:

- batch or multi-window scheduling flows
- time-based lifecycle automation
- blueprint generation
- evaluator-task generation via `evaluation_tasks`

## 3) Related Artifact Classification

### Safe as current quick reference

- `docs/evaluations/README.md`
  - Safe for current endpoint status and current metadata notes
  - Also contains explicitly labeled historical write-path notes

### Current-state conflict or drift

- `docs/database-schema.md`
  - Not aligned with the implemented evaluation schema
  - Uses older table/column naming and lifecycle assumptions
- `docs/planning/plans/plan-system-navigation-guards-and-routing-consistency.md`
  - Still says Evaluation Assignment has no guards
  - Current page now uses `useNavigationGuard`

### Historical implementation records

- `specs/006-faculty-evaluation-flow/spec.md`
- `specs/006-faculty-evaluation-flow/data-model.md`
- `specs/006-faculty-evaluation-flow/tasks.md`
- `specs/006-faculty-evaluation-flow/contracts/assignments.yaml`

These remain useful for intent and historical implementation context, but they are not accurate as a literal description of current branch behavior.

### Historical planning references

- `docs/planning/plans/plan-evaluation-assignment-window-and-term-metadata.md`
- `docs/planning/plans/plan-evaluation-cluster-4-assignment-reuse-scheduling-and-versioning.md`
- `docs/planning/plans/plan-evaluation-template-imports.md`

These may capture prior reasoning or explored directions. They should not be treated as current implementation instructions unless later work explicitly revives them.

## 4) Downstream Cautions

- Any downstream implementation that assumes write support already exists will drift from the current codebase.
- Any downstream spec that treats `summer` as already supported in scheduling will drift from current backend configuration.
- Treat the current preview defaults such as `SCHEDULE`, warning-and-confirm mismatch handling, and `archived` lifecycle naming as current repo behavior only. This document does not lock those as final product decisions.
- Do not assume persisted audit history, assignment-specific notifications, blueprint-style generation, or period/school-year stale-write protection already exist in the current branch.
- For unresolved product decisions, use the feature brief's open-questions section instead of treating this analysis doc as a planning authority.

This document stops at repo-grounded discovery, validated current-state constraints, and carefully labeled historical context. It does not resolve product decisions that the current repository does not settle.
