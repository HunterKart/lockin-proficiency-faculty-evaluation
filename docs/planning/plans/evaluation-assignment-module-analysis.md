# Evaluation Assignment Module Analysis (Repository-Validated, Fourth Pass — Context/State)

**Date:** 2026-03-09  
**Branch:** `eval-assignment-ui-cleanup`  
**HEAD:** `813820c9b22e`

This document supersedes the earlier passes of the Evaluation Assignment module analysis. It is based on **direct repository evidence** (code, tests, migrations, focused test runs, and git history), and uses earlier docs/plans only as secondary context.

**Intent:** this is a **context + state tracking** document. It records what exists at current `HEAD`, where it diverges from docs/history, and what is known to be missing. It intentionally avoids prescribing implementation sequencing or suggesting a “next plan”; those belong in separate planning/spec documents.

**Lineage:** the March 1, 2026 analysis work on this branch was built through these commits:

- `6f9437cce8fa936e00f1ff560d0d35a5f1189b27`
- `6939c9de19447938c154657d877e39fcbe3a920b`
- `e15d2c53fc75da9f4b5205d0790d92c16cd742a3`
- `2de843a5f27d0cb51373dc08e56563a5d6bcc37e`

This fourth pass revalidates that work after the repository reorganization and later documentation changes.

---

## 0) Scope, Method, and Evidence Rules

**Scope:** The “Evaluation Assignment” admin module reached via `/university-admin/dashboard?view=evaluation_assignment`, plus its backend “evaluation periods” API surface and supporting academic-reference catalogs.

**Method (high-level):**

1. Verify current frontend navigation + view wiring.
2. Trace frontend data flow (API clients, hooks, components, tests).
3. Trace backend routers/endpoints + settings dependencies + tests.
4. Trace models + migrations to understand persisted constraints.
5. Use `git log --follow` on deleted files to reconstruct prior working behavior, focusing on the last known working snapshot at `1ddad50^`.

**Evidence labels used below:**

- **Verified (code):** supported by current repository code at `HEAD`.
- **Verified (history):** supported by inspecting files at historical commits (primarily `1ddad50^`).
- **Inference:** likely conclusion supported by evidence, but not enforced/implemented in current code.
- **Unknown:** not determinable from the repo alone.

**Focused verification used in this pass:**

- `REDIS_URL=memory:// apps/backend/.venv/bin/python -m pytest -q apps/backend/tests/api/test_evaluation_periods.py` → `8 passed`
- `npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/assignment-page.test.tsx src/test/evaluations/assignment-page-guard.test.tsx` → `7 passed`

---

## 1) Corrections and Strengthening vs the Previous Analysis Doc

This section explicitly calls out where the earlier analysis was incomplete or too optimistic/ambiguous, based on direct repo inspection.

### 1.1 Two independent frontend “read-only” mechanisms (Verified)

The earlier analysis correctly identified a disabled backend, but missed that the page is also hard-coded into read-only mode even before hitting any backend call:

- `const ASSIGNMENT_READ_ONLY_MODE = true` in `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`
- `useEvaluationAssignments()` in `apps/frontend/src/features/evaluations/admin/assignment-backend-disabled.ts` rejects writes by throwing

Net effect: the “Create” UI is present in code but **unreachable** in normal UI usage.

### 1.2 Edit/archive UI is not simply “blocked by disabled hook” (Verified)

The earlier analysis implied create/edit/delete attempts route through the disabled hook. That is only partially true:

- Create and delete paths are gated/blocked.
- The “Edit Evaluation Assignment” dialog currently **does not call the backend at all**. It simulates saving with a delay + toast (“Changes saved successfully.”) without persistence: `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`.
- “Archive Assignment” in details is also UI-only (toast), with no backend endpoint.

These are major drift risks if read-only mode is toggled off later without rewiring.

### 1.3 `docs/evaluations/README.md` conflicts with the repository (Verified)

`docs/evaluations/README.md` claims that `GET /api/v1/evaluations/periods` and `GET /api/v1/evaluations/periods/meta` return `501` on this branch. At `HEAD`, both are implemented and tested as returning 200.

Repository evidence:

- Implementation: `apps/backend/app/api/v1/endpoints/evaluations_periods.py`
- Tests: `apps/backend/tests/api/test_evaluation_periods.py`

### 1.4 `docs/database-schema.md` is not aligned with the implemented evaluation schema (Verified)

`docs/database-schema.md` contains an `evaluation_periods` table definition that does not match the current SQLAlchemy model/migrations (different columns, older naming like `assessment_period_id`, etc.). The implemented truth lives in:

- Models: `apps/backend/app/models/evaluations.py`, `apps/backend/app/models/academic.py`
- Migrations: `apps/backend/alembic/versions/1583140889df_0022_evaluation_lifecycle.py` and follow-ups

---

## 2) Current State at `HEAD` (What Exists Today)

### 2.1 Frontend

#### 2.1.1 Navigation and route wiring (Verified)

- Menu entry: `apps/frontend/src/routes/role-menu.ts` includes `view: 'evaluation_assignment'` under University Admin.
- View renderer: `apps/frontend/src/features/evaluations/index.tsx` returns `<AssignmentPage />` for `evaluation_assignment`.
- Page component: `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`.

Current wiring uses the `view=evaluation_assignment` entrypoint; any alternative route structure would require changing this integration (menu + view renderer) accordingly.

#### 2.1.2 Backend-driven list/search/pagination is real (Verified)

The assignment list grid is now backed by the backend:

- Hook: `apps/frontend/src/features/evaluations/admin/assignment-backend-disabled.ts`
  - Calls `listEvaluationPeriods()` with query params: `state`, `role`, `school_year_id`, `term_id`, `q`, `page`, `page_size`
- API client: `apps/frontend/src/api/evaluations/periods.ts`
  - `GET /api/v1/evaluations/periods`
  - `GET /api/v1/evaluations/periods/meta`

The read-only banner explicitly states this and frontend tests assert it:

- `apps/frontend/src/test/evaluations/assignment-page.test.tsx`

#### 2.1.3 Academic metadata selectors are implemented (Verified)

The Assignment page includes structured selectors for:

- Academic year (school year)
- Semester (term)
- Modality

These are driven by backend academic reference endpoints:

- Backend: `apps/backend/app/api/v1/endpoints/academic.py`
  - `GET /api/v1/academic/terms`
  - `GET /api/v1/academic/modalities`
  - `GET/POST/PATCH /api/v1/academic/school-years` (School Year Manager)
- Frontend API: `apps/frontend/src/api/academic.ts`
- Frontend hook: `apps/frontend/src/hooks/useAcademicReferences.ts`

Backend tests for these catalogs:

- `apps/backend/tests/api/test_academic_references.py`

#### 2.1.4 What UI is present but disconnected (Verified)

Even in read-only mode, `AssignmentPage.tsx` includes:

- A create-assignment composer dialog (term/modality/window/template selectors)
- `SummaryDialog` with typed confirmation phrase `SCHEDULE`
- A mismatch-confirmation flow (role vs template intended evaluator)
- A “template usage” summary panel that queries `/api/v1/evaluations/templates/{id}/usage`
- An assignment details dialog with edit/archive/delete actions (disabled in read-only mode)
- An edit dialog with “Save Changes” that simulates persistence (timeout + toast), no API calls

These UI flows encode intended UX and implied requirements, but several are currently disconnected from persistence (UI-only behaviors, disabled endpoints). This is a key source of drift to track over time.

#### 2.1.5 Frontend tests that define current behavior (Verified)

- Read-only messaging + disabled write controls: `apps/frontend/src/test/evaluations/assignment-page.test.tsx`
- Filters, search, reset, selection persistence across pagination: same file
- Navigation guard behavior in read-only mode: `apps/frontend/src/test/evaluations/assignment-page-guard.test.tsx`

#### 2.1.6 Reachability map (what admins can do right now) (Verified)

Reachable today at `HEAD`:

- View the periods table and drill into “Assignment Details” by clicking a row:
  - Term/modality/assessment labels and period status
  - Window start/end display and computed duration
  - Per-role assigned templates list (click currently shows a toast “Template preview: …”)
- Use backend-driven filters and search:
  - Status filter, Role filter, School year filter
  - Debounced search input
- Select rows (checkboxes) and keep selection across pagination changes (selection clears on filter changes).
- Open and use the “Manage School Year” panel (tenant CRUD via `/api/v1/academic/school-years`).

Explicitly not reachable / non-functional today:

- “New Assignment” (composer) is disabled by `ASSIGNMENT_READ_ONLY_MODE`.
- Create/update/cancel period mutations are not possible (frontend rejects writes, backend returns 501).
- Template usage endpoint is disabled (backend 501), so any UI that depends on it will remain non-functional until that endpoint is enabled.
- Edit modal “Save Changes” is a UI-only simulation (no persistence).
- “Archive Assignment” is UI-only (toast) and has no backend meaning today.

---

### 2.2 Backend

#### 2.2.1 Current evaluation periods endpoint surface (Verified)

File: `apps/backend/app/api/v1/endpoints/evaluations_periods.py`

Enabled endpoints (admin-only):

- `GET /api/v1/evaluations/periods/meta`
  - Returns window rules from settings (`apps/backend/app/core/config.py`):
    - `evaluation_min_window_days`
    - `evaluation_max_window_days`
    - `evaluation_max_start_lead_days`
- `GET /api/v1/evaluations/periods`
  - Filters (server-side SQL): `state`, `role`, `school_year_id`, `term_id`
  - Search term `q` is applied in Python (in-memory match) against:
    - term label, modality label
    - assessment period and its label mapping
    - period state and label mapping
    - assigned template names
  - Pagination is applied after in-memory filtering.

Notable implementation details (Verified):

- Query param validation patterns:
  - `state`: `scheduled|active|ended|archived|all`
  - `role`: `student|department_head|all`
  - `q`: max length 120
  - `page_size`: 1–100
- The endpoint eagerly loads relationships via `selectinload`:
  - `EvaluationPeriod.assignments` → `EvaluationPeriodTemplate.template`
  - `EvaluationPeriod.term` → `SchoolTerm.school_year`
  - `EvaluationPeriod.modality`
- The server currently loads all periods for the tenant slice (after non-search filters), then applies `q` search and pagination in Python.
  - Functionally correct, but a scalability risk for large tenants (search defeats DB-level pagination).

Disabled endpoints (admin-only but always 501):

- `POST /api/v1/evaluations/periods`
- `GET /api/v1/evaluations/periods/{period_id}`
- `PATCH /api/v1/evaluations/periods/{period_id}`
- `DELETE /api/v1/evaluations/periods/{period_id}`
- `GET /api/v1/evaluations/templates/{template_id}/usage`

The disable is hard-coded:

- `DISABLED_CODE = 'EVALUATION_ASSIGNMENT_DISABLED'`
- `_disabled_response()` returns `501 Not Implemented` via `app.api.responses.error_response`

#### 2.2.2 Current schemas are list/meta only (Verified)

File: `apps/backend/app/schemas/evaluations/assignments.py` currently models:

- `PeriodSummary` / `PeriodPage`
- `PeriodMetaResponse`

There are no typed create/update request DTOs at `HEAD`. Mutation endpoints accept `payload: dict[str, Any]` but immediately return 501.

#### 2.2.3 Backend tests pin this exact status (Verified)

File: `apps/backend/tests/api/test_evaluation_periods.py` asserts:

- `GET /api/v1/evaluations/periods/meta` returns configured defaults.
- `GET /api/v1/evaluations/periods` supports pagination + filters + search.
- All mutation endpoints return 501 with `EVALUATION_ASSIGNMENT_DISABLED` and include a `requestId`.

---

### 2.3 Database / Models

#### 2.3.1 Current models (Verified)

Academic references:

- `apps/backend/app/models/academic.py`
  - `SchoolYear`: supports tenant-owned years via `university_id`, plus `is_active`
  - `SchoolTerm`: belongs to `SchoolYear`, has `semester` enum, also has `university_id`
  - `Modality`: canonical set `Online`, `Face-to-Face`, `Hybrid` (enum)

Evaluation periods:

- `apps/backend/app/models/evaluations.py`
  - `EvaluationPeriod`:
    - `term_id` FK → `school_terms.id` (`ondelete='RESTRICT'`)
    - `modality_id` FK → `modalities.id` (`ondelete='RESTRICT'`)
    - `assessment_period` is `String(32)` (DB does not constrain allowed values)
    - `state` is enum `PeriodState` (scheduled/active/ended/archived)
    - `summary_snapshot` JSON column exists
  - `EvaluationPeriodTemplate`:
    - PK is `(period_id, evaluator_role)` so **one template per role per period**
    - includes `assigned_state` enum (scheduled/active/released) plus timestamps

#### 2.3.2 Migration history that matters for “prior vs current” (Verified)

- `1583140889df_0022_evaluation_lifecycle.py`
  - Introduced evaluation tables with `term_id` as a bare integer (no FK).
- `0023_academic_terms_modalities.py`
  - Created `school_years`, `school_terms`, `modalities`, seeded system rows, and added `modality_id` + FKs.
- `0024_tenant_school_years.py`
  - Added tenant ownership + `is_active` to school years/terms.
- `0025_drop_modality_default.py`
  - Removed server default from `evaluation_periods.modality_id` to avoid silent backfilling.

#### 2.3.3 Persisted constraints and missing constraints (Verified)

Constraints enforced at the DB level (relevant for any write-enabled implementation):

- One template per evaluator role per period:
  - enforced by PK `(period_id, evaluator_role)` on `evaluation_period_templates`
- Term and modality cannot be deleted if referenced by periods:
  - `evaluation_periods.term_id` and `modality_id` are FKs with `ondelete='RESTRICT'`
- Templates cannot be deleted if referenced by assignments:
  - `evaluation_period_templates.template_id` FK uses `ondelete='RESTRICT'`

Constraints not enforced at the DB level (historically enforced in service logic):

- No DB constraint ensures `assessment_period` belongs to an allow-list (it is stored as `VARCHAR(32)`/`String(32)`).
- No DB-level overlap prevention or uniqueness for “one window per slice”; overlap protection is an application-level responsibility.
- No explicit index on `evaluation_period_templates.template_id` (relevant for template-usage style queries).

#### 2.3.4 “Lifecycle tables exist but lifecycle logic does not” (Verified)

The DB includes tables from the broader evaluation lifecycle (e.g., `evaluation_tasks`), but the current backend has no services/endpoints that create or transition them. A repo-wide search at `HEAD` finds `EvaluationTask` only in `apps/backend/app/models/evaluations.py` and tests; not in service logic.

### 2.4 Cross-Module Dependencies (Where Assignment Touches Other Modules)

#### 2.4.1 Template lifecycle coupling (Verified)

Even though the assignment backend is disabled, evaluation templates are already modeled with a lifecycle that depends on assignment state:

- Template statuses include `assigned`, and edits/archival are blocked when assigned:
  - `apps/backend/app/services/evaluations/templates.py` (`TemplatesService.update_template`, `TemplatesService.archive_template`)
- Template list endpoint computes assignment counts from `evaluation_period_templates.assigned_state`:
  - `apps/backend/app/services/evaluations/templates.py` builds an `assignment_counts` subquery
- Frontend templates UI exposes status filters including “Assigned”:
  - `apps/frontend/src/features/evaluations/admin/TemplatesPage.tsx`

Implication (Inference strongly motivated by code design):

- Template locking is modeled via `evaluation_templates.status` and `evaluation_templates.locked_at`, and template edits/archival already depend on “assigned” semantics.
  - In the prior write-enabled implementation (`1ddad50^`), the assignments service updated these fields as part of assignment lifecycle logic.

#### 2.4.2 Academic references coupling (Verified)

The assignment module depends on academic catalogs being available and consistent:

- The backend list endpoint formats `term_label` using `SchoolTerm.school_year` and formats `modality_label` using `Modality`.
- The historical create/update service validated:
  - term belongs to the tenant (or is a system term) and its school year is active
  - modality exists

Evidence: `1ddad50^:apps/backend/app/services/evaluations/assignments.py` (`_get_term`, `_get_modality`).

#### 2.4.3 Timezone conventions (Verified)

- Backend DB connections set MySQL session timezone to `+08:00`:
  - `apps/backend/app/db/session.py` uses an `init_command` to run `SET time_zone = '+08:00'`
- Frontend `AssignmentPage.tsx` treats `datetime-local` inputs as Philippine time using a fixed offset conversion (`PST_OFFSET_HOURS = 8`).

Implication (Inference):

- Create/update flows historically normalized timestamps via the existing `app.core.timezone` helpers, while the frontend currently applies a fixed `+08:00` conversion for `datetime-local`.
  - This mismatch risk is worth tracking if/when write paths return.

---

## 3) Prior Working State (Before the Backend Was Disabled)

The key commit boundary is:

- `1ddad50` “Remove old evaluation assignment backend and keep frontend preview”

Therefore the last known working state is visible in:

- `1ddad50^` (the parent commit)

### 3.1 Prior backend capabilities (Verified (history))

At `1ddad50^`:

- `apps/backend/app/services/evaluations/assignments.py` implemented:
  - create/update/cancel/get/list periods
  - assessment period allow-list enforcement via `settings.evaluation_allowed_assessment_periods`
  - term ownership and “active school year” validation
  - modality existence validation
  - window validation:
    - min duration, max duration, max lead time
    - `start_at` validated to be in the future
  - overlap prevention on `(university, term, modality, assessment_period)` with `FOR UPDATE`
  - template locking/unlocking:
    - setting template status to `assigned`
    - refreshing template status back to `active` when no scheduled/active periods reference it
  - summary snapshot persistence into `evaluation_periods.summary_snapshot`
- `apps/backend/app/services/evaluations/template_usage.py` implemented template usage aggregation and backed:
  - `GET /api/v1/evaluations/templates/{template_id}/usage`
- `apps/backend/app/schemas/evaluations/assignments.py` contained typed DTOs:
  - `PeriodCreateRequest`, `PeriodUpdateRequest`
  - `TemplateUsage` response models

Additional prior-state specifics that matter for reconstruction (Verified (history)):

- Prior endpoints returned structured error codes for common failure modes (examples):
  - `PERIOD_WINDOW_INVALID`, `PERIOD_WINDOW_OVERLAP`, `TEMPLATE_ROLE_MISMATCH`,
    `TEMPLATE_ASSIGNMENT_INVALID`, `PERIOD_CONFIGURATION_INVALID`
  - Endpoint wiring: `1ddad50^:apps/backend/app/api/v1/endpoints/evaluations_periods.py`
- Prior list behavior differed from `HEAD`:
  - DB-level pagination and only `state` + `term_id` filters (no `q` search, no role/school-year filters).
  - Service: `1ddad50^:apps/backend/app/services/evaluations/assignments.py` (`list_periods`)

### 3.2 Prior frontend wiring (Verified (history))

At `1ddad50^` the frontend used real API clients and mutations:

- API: `apps/frontend/src/api/evaluations/assignments.ts`
- Hook: `apps/frontend/src/hooks/useEvaluationAssignments.ts`
- Page: `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx` used these for writes

### 3.3 What was not implemented even then (Verified)

These “cluster 4” items were not present even in the prior working code:

- Batch scheduling endpoint + multi-window wizard/table UI.
- Domain-aware “multiple windows per assessment period per term” override path.
- Expanded assessment periods (Prelim/Midterms/Semi-finals/Finals) across frontend and backend contracts.
- Automated period/assignment state transitions over time.
- Evaluator task generation using `evaluation_tasks`.

### 3.4 Commit timeline (how we got to the current state) (Verified)

Key commits on this branch that materially affect the module:

- `69b05ff` “feat: add evaluation period assignment flows”
  - Introduced the original end-to-end module (backend service + endpoints + frontend hook/API + page).
- `1c93dbc` “feat: finalize evaluation assignment QA and docs”
  - Added academic terms/modalities, window validation, school year manager, and contract/spec updates.
- `1ddad50` “Remove old evaluation assignment backend and keep frontend preview”
  - Deleted the assignment backend service + typed schemas + frontend API/hook for writes.
  - Added `apps/frontend/src/features/evaluations/admin/assignment-backend-disabled.ts`.
- `bc3d632` “Connect evaluation assignments to backend list data”
  - Re-enabled backend list/meta endpoints and introduced the lightweight list/meta schemas and frontend `periods.ts` API client.
- `500f34d`, `1d4ab51`
  - UI consistency work: shared toolbar/filters applied; improved list UX.
- `6f9437c` “Preparatory phase: Codebase analysis of Evaluation Assignment Module”
  - Added the earlier analysis doc that this document supersedes.
- `3567aa2` “Move planning, QA, and sample files into permanent folders”
  - Moved the analysis doc from `docs/feature-specs-temp/plans/` to `docs/planning/plans/` during the repository reorganization.

---

## 4) Source-of-Truth Matrix (Docs vs Code vs History)

### 4.1 How to read related documents (Verified)

For this module, related documents fall into four different categories:

- **Current-state truth:** safe to read as a present-tense description of what this branch does now.
- **Current-state conflict:** still valuable, but not safe to read literally as current behavior because it now contradicts live code/tests.
- **Historical implementation record:** useful for reconstructing what existed before, especially around `1ddad50^`, but not current wiring.
- **Abandoned planning reference:** not an active implementation plan or committed roadmap, yet still important because it preserves prior analysis depth, explored constraints, and ideas that may overlap with later full-integration planning.

“Abandoned” here does **not** mean “irrelevant”. It means the document should be mined for context and depth, not treated as instructions that are still meant to be implemented as written.

### 4.2 Current-state conflicts (Verified)

#### 4.2.1 Endpoint status on this branch

Contrary to `docs/evaluations/README.md`, the current branch intends:

- List/meta endpoints enabled (GET)
- All mutation endpoints disabled (501)

Evidence: `apps/backend/app/api/v1/endpoints/evaluations_periods.py` + `apps/backend/tests/api/test_evaluation_periods.py`.

Classification:

- `docs/evaluations/README.md` is a **current-state conflict**
  - It still says `GET /api/v1/evaluations/periods` and `GET /api/v1/evaluations/periods/meta` return `501`, while current code/tests show `200`.
- `docs/planning/plans/plan-system-navigation-guards-and-routing-consistency.md` is a **current-state conflict**
  - It says the Assignment page has no guards, but `AssignmentPage.tsx` now uses `useNavigationGuard`.

### 4.3 Assessment period values (Verified + Inference)

Current inconsistencies:

- Backend settings allow list: `('midterm','final')` in `apps/backend/app/core/config.py`
- Backend label map includes `summer`, `prelim`, `custom` (`apps/backend/app/api/v1/endpoints/evaluations_periods.py`)
- Frontend create UI includes `summer` (`apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`)
- Historical DTOs allowed `prelim|midterm|final|custom` (no summer)

**Inference:** `summer` is a frontend drift that will break as soon as the prior backend service logic is restored unless the allow-list and contracts are reconciled.

### 4.4 Template reuse eligibility (Verified + Inference)

The historical backend service allowed assigning templates in status `active` or `assigned`. The current frontend template selector fetches only `status=active` templates.

**Inference:** re-enabling writes without changing template selection will reintroduce “used once ⇒ hidden” behavior, because assignment marks templates as `assigned`.

### 4.5 Historical implementation records and abandoned planning references (Verified)

This repo contains several Evaluation Assignment documents that remain useful, but they are not all the same kind of source:

- `specs/006-faculty-evaluation-flow/contracts/assignments.yaml` is a **historical implementation record**
  - Useful as an earlier contract baseline, but it does not describe the current branch accurately:
    - missing `/periods/meta`
    - missing current list filters (`role`, `school_year_id`, `q`)
    - assumes mutation endpoints are functional
- `specs/006-faculty-evaluation-flow/spec.md` is a **historical implementation record** with partial conceptual relevance
  - Still useful for module intent (assignment summary UX, mismatch warnings, template locking concepts), but not a literal description of current branch behavior.
- `specs/006-faculty-evaluation-flow/tasks.md` is a **historical implementation record**
  - Useful for tracing what was implemented at one point, but some checked tasks point to files that no longer exist at current `HEAD` (for example, `apps/backend/app/services/evaluations/assignments.py`, `apps/frontend/src/hooks/useEvaluationAssignments.ts`).
- `docs/planning/prompts/bug-report-system-navigation-guards.md` is a **historical implementation record**
  - Useful as original bug evidence, but not accurate as a current-state statement because the Assignment page now has guard wiring.
- `docs/planning/plans/plan-evaluation-assignment-window-and-term-metadata.md` is an **abandoned planning reference**
  - It is no longer an active plan to implement as written, but it remains useful for prior reasoning and integration depth.
- `docs/planning/plans/plan-evaluation-cluster-4-assignment-reuse-scheduling-and-versioning.md` is an **abandoned planning reference**
  - It preserves deeper design exploration, but it is not a committed future roadmap for this branch.
- `docs/planning/plans/plan-evaluation-template-imports.md` is an **abandoned planning reference** for assignment-related material
  - It still assumes deleted assignment hooks/services and even treats `GET /api/v1/evaluations/periods/meta` as future/additive work.

Most, and likely all, of the remaining Evaluation Assignment integration plans on this branch should now be read in this “abandoned planning reference” sense unless later work explicitly revives them.

These abandoned planning references are still crucial for later full integration because they capture earlier solution space, constraints, and edge cases. They should be read as deep reference material, not as present-tense execution instructions.

### 4.6 Required doc cross-check (what is safe to trust, and how) (Verified)

The following docs are repeatedly referenced in planning and require nuance:

- `specs/006-faculty-evaluation-flow/spec.md`
  - Classification: **historical implementation record**
  - Safe use: high-level intent (admins schedule periods; templates lock while assigned; mismatch warnings; summary confirmation UX).
  - Not safe to assume: lifecycle behaviors that are not implemented at `HEAD` (no period-state transition runner, no task generation).
- `specs/006-faculty-evaluation-flow/data-model.md`
  - Classification: **historical implementation record**
  - Matches many implemented tables and fields, but it contains drift:
    - It frames school years/terms as “global” for this phase; the code/migrations already support tenant-owned years (`university_id`, `is_active`).
    - It describes `assessment_period` as an enum; the implemented DB column is a string.
- `specs/006-faculty-evaluation-flow/contracts/assignments.yaml`
  - Classification: **historical implementation record**
  - Safe use: earlier API contract baseline.
  - Not safe to assume as current branch behavior:
    - missing `/periods/meta`
    - missing list filters now implemented on backend (`role`, `school_year_id`, `q`)
    - assumes mutations are enabled (they are 501-disabled on this branch)
- `specs/006-faculty-evaluation-flow/tasks.md`
  - Classification: **historical implementation record**
  - Safe use: narrative of what existed earlier on the branch.
  - Treat checked tasks as “was implemented at some point”, not necessarily “is present at current `HEAD`”.
- `docs/evaluations/README.md`
  - Classification: **current-state conflict**
  - The “Current Branch Status” section is not safe to read literally (claims list/meta are 501-disabled).
  - The lower “historical reference” notes still help reconstruct the pre-`1ddad50` implementation (window rules, overlap locking, assessment allow-list).
- `docs/planning/plans/plan-evaluation-assignment-window-and-term-metadata.md`
  - Classification: **abandoned planning reference**
  - Safe use: motivations, previous wiring assumptions, and problem framing.
  - Not safe to assume: that its file references (`assignments.py`, old frontend API/hook) describe current branch structure.
- `docs/planning/plans/plan-evaluation-cluster-4-assignment-reuse-scheduling-and-versioning.md`
  - Classification: **abandoned planning reference**
  - Safe use: deep reference for reuse rules, scheduling concepts, and versioning discussion.
  - Not safe to assume: that it is still an active plan or committed future implementation path.
- `docs/planning/plans/plan-evaluation-template-imports.md`
  - Classification: **abandoned planning reference** for assignment-related portions
  - Safe use: broader evaluation context and previous cross-module thinking.
  - Not safe to assume: that its assignment references (`assignments.py`, `useEvaluationAssignments`, `/periods/meta` as planned work) reflect current state.

---

## 5) Delta Inventory (Current `HEAD` vs Prior Write-Enabled State)

This section is a **non-prescriptive** inventory of gaps and drift: what is currently missing/disabled at `HEAD`, what existed at `1ddad50^`, and what tends to surface as soon as write paths are reintroduced.

### 5.1 Backend: capabilities present vs disabled/missing (Verified)

Present at `HEAD`:

- `GET /api/v1/evaluations/periods`
- `GET /api/v1/evaluations/periods/meta`

Disabled at `HEAD` (hard-coded 501):

- `POST/PATCH/DELETE /api/v1/evaluations/periods`
- `GET /api/v1/evaluations/periods/{period_id}`
- `GET /api/v1/evaluations/templates/{template_id}/usage`

Previously implemented at `1ddad50^` (now deleted):

- Service layer: `apps/backend/app/services/evaluations/assignments.py`, `apps/backend/app/services/evaluations/template_usage.py`
- Typed schemas: `apps/backend/app/schemas/evaluations/assignments.py` (create/update DTOs + usage responses)

### 5.2 Frontend: read-only enforcement + placeholders (Verified)

Observed at `HEAD`:

- Read-only mode is hard-coded (`ASSIGNMENT_READ_ONLY_MODE = true`) and mutations throw (`assignment-backend-disabled.ts`).
- “Edit” and “Archive” actions are UI-only placeholders (toasts / simulated save) with no persistence.
- The UI references template usage (`/api/v1/evaluations/templates/{id}/usage`), but the backend endpoint is currently 501-disabled.

### 5.3 Drift points likely to matter once writes exist again (Verified + Inference)

Tracked inconsistencies:

- Assessment period values drift (`summer` in UI; backend allow-list is `('midterm','final')`; history had `prelim|midterm|final|custom`).
- Template eligibility drift (history allowed selecting `active` or `assigned` templates; current selector fetches `active` only).
- Current list endpoint applies `q` filtering + pagination in Python (after DB filters), which can become a scale concern at larger tenant sizes.

### 5.4 Items explored in abandoned planning references (not implemented) (Verified)

Not present at `HEAD` and not present in the prior write-enabled snapshot (`1ddad50^`):

- Batch create / multi-window scheduling flows.
- Domain-aware overrides for multiple windows per assessment-period slice.
- Assessment period expansion beyond the current/legacy sets.
- Lifecycle automation (time-based state transitions).
- Evaluator task generation via `evaluation_tasks`.

### 5.5 Performance/indexing notes (context only) (Inference)

- There is no explicit index on `evaluation_period_templates.template_id`; this is relevant if template-usage style queries become frequent.
- Template status is persisted (`evaluation_templates.status`) while “assignment counts” are derived (from `evaluation_period_templates`); the prior implementation handled synchronization in assignment lifecycle logic, but that logic is absent at `HEAD`.

---

## 6) Quick File Map (Current)

Frontend:

- Assignment page: `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`
- Read-only queries + disabled mutations: `apps/frontend/src/features/evaluations/admin/assignment-backend-disabled.ts`
- Period list/meta API: `apps/frontend/src/api/evaluations/periods.ts`
- Academic references:
  - API: `apps/frontend/src/api/academic.ts`
  - Hooks: `apps/frontend/src/hooks/useAcademicReferences.ts`
- Tests:
  - `apps/frontend/src/test/evaluations/assignment-page.test.tsx`
  - `apps/frontend/src/test/evaluations/assignment-page-guard.test.tsx`

Backend:

- Period endpoints: `apps/backend/app/api/v1/endpoints/evaluations_periods.py`
- Academic endpoints: `apps/backend/app/api/v1/endpoints/academic.py`
- Period schemas (list/meta only): `apps/backend/app/schemas/evaluations/assignments.py`
- Models: `apps/backend/app/models/evaluations.py`, `apps/backend/app/models/academic.py`
- Tests: `apps/backend/tests/api/test_evaluation_periods.py`, `apps/backend/tests/api/test_academic_references.py`

Database:

- Migrations:
  - `apps/backend/alembic/versions/1583140889df_0022_evaluation_lifecycle.py`
  - `apps/backend/alembic/versions/0023_academic_terms_modalities.py`
  - `apps/backend/alembic/versions/0024_tenant_school_years.py`
  - `apps/backend/alembic/versions/0025_drop_modality_default.py`

---

## 7) Verified Facts vs Inferences vs Unknowns (Explicit)

### Verified facts (current `HEAD`)

- `GET /api/v1/evaluations/periods` and `/meta` are enabled; mutations are 501-disabled. (`apps/backend/app/api/v1/endpoints/evaluations_periods.py`)
- The frontend page is hard-coded read-only and uses backend list/meta data. (`apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`, `apps/frontend/src/features/evaluations/admin/assignment-backend-disabled.ts`)
- Academic term/modality catalogs are implemented and used. (`apps/backend/app/api/v1/endpoints/academic.py`, `apps/frontend/src/hooks/useAcademicReferences.ts`)
- No assignments service exists at `HEAD`. (`apps/backend/app/services/evaluations/` contains only template-related services.)

### Verified facts (history, `1ddad50^`)

- Full CRUD + validation + overlap locking + template usage endpoint existed and was wired. (see deleted files at `1ddad50^`)

### Inferences

- The “template disappears after being used once” risk is driven primarily by frontend template selection fetching only `active` templates while backend historically allowed `assigned` templates to be used again.
- Lifecycle automation and evaluator-task generation were explored in older specs/plans, but are not implemented today and should not be treated as active branch commitments.

### Unknowns

- Whether `summer` should be an allowed assessment period or should be represented as `custom` (or excluded entirely) for the 006 release context.
- Whether period “archiving” should exist as a first-class behavior (and if so, what it means for reporting and template locking).
