# Evaluation Assignment — Window Validation, Term Metadata, and Confirmation Flow Plan

> Superseded note: this implementation plan predates the simplified one-off-only Evaluation Assignment scope and still frames older assignment-window planning work as active. Preserve it as historical planning context only. Use `specs/009-evaluation-assignment/spec.md`, `specs/009-evaluation-assignment/quickstart.md`, `specs/009-evaluation-assignment/data-model.md`, `specs/009-evaluation-assignment/contracts/evaluation-assignment.openapi.yaml`, and `docs/evaluations/README.md` for current shipped behavior.

This document is the authoritative implementation plan to resolve issues discovered during manual QA of the Evaluation Assignment page (`/university-admin/dashboard?view=evaluation_assignment`) and to extend it with school year, semester, and modality metadata. It exists to realign the implementation with `specs/006-faculty-evaluation-flow/spec.md`, `specs/006-faculty-evaluation-flow/data-model.md`, and `docs/database-schema.md`. No code or database changes should occur until this plan is explicitly approved.

References (current implementation)

-   Evaluation Assignment page: `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`
-   Evaluation periods API client: `apps/frontend/src/api/evaluations/assignments.ts`
-   Evaluation periods hooks: `apps/frontend/src/hooks/useEvaluationAssignments.ts`
-   Evaluation periods backend endpoint: `apps/backend/app/api/v1/endpoints/evaluations_periods.py`
-   Evaluation periods service: `apps/backend/app/services/evaluations/assignments.py`
-   Evaluation models: `apps/backend/app/models/evaluations.py`
-   Evaluation periods schemas/DTOs: `apps/backend/app/schemas/evaluations/assignments.py`
-   Evaluation period contracts: `specs/006-faculty-evaluation-flow/contracts/assignments.yaml`
-   Period term label helper: `apps/backend/app/services/evaluations/utils.py`
-   Evaluation Assignment tests (frontend): `apps/frontend/src/test/evaluations/assignment-page.test.tsx`
-   Evaluation Assignment tests (backend): `apps/backend/tests/api/test_evaluation_periods.py`
-   MSW handlers and test fixtures: `apps/frontend/src/test/api/evaluations.ts`
-   Evaluation lifecycle data model: `specs/006-faculty-evaluation-flow/data-model.md`
-   Database schema (school years/terms/modalities): `docs/database-schema.md`
-   Template archive confirmation UX reference: `apps/frontend/src/features/evaluations/admin/TemplatePreviewAndArchive.tsx`

Scope

-   Page: Evaluation Assignment (`/university-admin/dashboard?view=evaluation_assignment`).
-   In scope:
    -   Fixing the inability to successfully create/confirm evaluation periods (422s on `POST /api/v1/evaluations/periods`) for realistic admin input.
    -   Introducing explicit school year (start/end), semester, and modality metadata for evaluation periods, wired through database, backend services, APIs, and the Evaluation Assignment UI.
    -   Strengthening date/time window validation (both backend and frontend) so evaluation periods cannot be created with illogical or clearly invalid ranges.
    -   Upgrading the confirmation flow for “Confirm & schedule” with a typed confirmation phrase and a clearer, more prominent summary modal.
    -   Ensuring the resulting design aligns with later analysis/reporting needs (sorting/filtering by school year, semester, modality) even if those features are out of scope for this phase.
    -   Updating contracts, specs, and tests so this behavior becomes the new baseline for US2 (assignments).
-   Out of scope:
-   Student/Department Head evaluation submission flows (US3/US4) beyond what is necessary to keep them compatible with new period metadata.
-   Analytics and visualization features that consume the new metadata (they will be built later on top of the updated model).
-   A full CRUD UI for academic term catalogs; for this phase we only expose what is needed for admins to select a valid school year/semester/modality while configuring evaluation windows.

---

## Issue 1 — 422 on Create Period (Term and Payload Shape Misalignment)

Problem

-   During manual QA, creating a new evaluation period from the Evaluation Assignment page results in a `422 Unprocessable Entity` for `POST /api/v1/evaluations/periods`, even though the happy-path tests pass.
-   Frontend currently exposes a free-text `School term ID` field (`AssignmentPage.tsx`), which is then cast via `Number(formState.termId)` and sent as `term_id` in the payload.
-   If admins enter realistic values such as `2025-2026` or other non-simple numeric identifiers, the payload ends up sending `term_id: null` (due to JSON `NaN` → `null`), which fails Pydantic validation (`PeriodCreateRequest.term_id` is an `int`), leading to 422 without a user-friendly error.
-   The backend currently treats `term_id` as a generic placeholder (`EvaluationPeriod.term_id` with `format_term_label(term_id)` returning `Term {id}`), so there is no real academic term catalog or strong typing—this increases the chance that UI and API expectations drift apart.

Root cause (where to look)

-   Frontend:
    -   Free-text `School term ID` input and minimal validation: `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx` (`AssignmentFormState.termId`, `validateForm()`, `handleConfirmAssignment()`).
    -   MSW test fixtures that assume a simple numeric `term_id`: `apps/frontend/src/test/api/evaluations.ts`, `apps/frontend/src/test/evaluations/assignment-page.test.tsx`.
-   Backend:
-   `PeriodCreateRequest` schema requiring `term_id: int`: `apps/backend/app/schemas/evaluations/assignments.py`.
-   `EvaluationPeriod.term_id` column and lack of foreign key to an academic term table: `apps/backend/app/models/evaluations.py`, `apps/backend/alembic/versions/1583140889df_0022_evaluation_lifecycle.py`.
-   `format_term_label` placeholder: `apps/backend/app/services/evaluations/utils.py`.
-   Contracts: `specs/006-faculty-evaluation-flow/contracts/assignments.yaml` treat `term_id` as a bare integer without describing school year/semester semantics.

Plan of change

-   Pre-implementation investigation:
    -   Treat the 422 root cause as unknown initially rather than assuming it is only `term_id`-related.
    -   Reproduce the 422 in a dev environment using realistic Evaluation Assignment inputs.
    -   Capture the full response body (including Pydantic error details) and relevant backend logs, and document which field(s) actually fail validation.
    -   Adjust the robustness strategy below if the primary cause is not `term_id` (for example, malformed dates or template assignments).
-   Short-term robustness:
    -   Strengthen frontend validation so that clearly invalid `termId` values (e.g., empty, obviously non-numeric) are blocked before submission, with a clear inline error and disabled “Review & schedule” button when invalid.
    -   Surface backend validation errors for period creation in the UI instead of the current generic toast, so admins see why a period failed (e.g., “Term is required” vs “Window dates are invalid”) based on the error envelope returned by the API.
-   Structural fix (aligned with term metadata work in Issues 2–3):
    -   Replace the free-text `School term ID` field with structured selectors for school year and semester (and modality; see Issues 2 and 3).
    -   Introduce a proper academic term representation on the backend (see Issue 2) and ensure `EvaluationPeriod.term_id` references the canonical term record rather than an arbitrary integer.
    -   Update `PeriodCreateRequest` and `PeriodSummary` to use `term_id` as the primary key into this catalog and rely on `term_label` to render AY/semester/modality on the frontend.
    -   Update MSW handlers and tests to generate realistic term labels matching the new structure (e.g., `AY 2025 - 2026 · 1st Semester · Online`) while keeping API shapes backward-compatible where possible.
-   Error transparency:
    -   Ensure error responses from `create_period` preserve the standardized error envelope (`error.code`, `error.message`, `requestId`) and that the frontend surfaced message for 4xx errors falls back to the backend message when present.

Acceptance criteria

-   With realistic admin input (including non-trivial term labels), `POST /api/v1/evaluations/periods` no longer returns 422 for valid windows; validation failures are exposed with specific, field-level messages.
-   Admins cannot send a `term_id` that serializes to `null` or otherwise fails basic type validation.
-   Existing automated tests for period creation and cancellation continue to pass, and new regression tests are added to cover non-numeric term inputs being rejected client-side.
-   MSW-based tests for the assignment page continue to work with the enhanced term metadata once wired in.

### Status — 422 Investigation

-   ✅ **2025-11-16:** Reproduced the QA-reported 422 by running `pytest tests/api/test_reproduce_evaluation_period_422.py -s -vv` (temporary helper) with a payload using `term_id: "2025-2026"` and otherwise valid window + template assignments. FastAPI/Pydantic rejected the request before service logic executed, returning `{'detail': [{'type': 'int_parsing', 'loc': ['body', 'term_id'], 'msg': 'Input should be a valid integer, unable to parse string as an integer', 'input': '2025-2026'}]}`. No backend service logs were emitted because validation short-circuited prior to dependency execution. Confirms root cause is the free-text term input producing non-integer payloads.

---

## Issue 2 — Missing School Year (Start/End) and Semester Metadata

Problem

-   The current Evaluation Assignment UI only asks for a generic “School term ID” (numeric, free text), which does not capture:
    -   School year (start and end, e.g., `2025–2026`).
    -   The specific semester (`1st Semester`, `2nd Semester`, `Summer`).
-   The evaluation data model (`specs/006-faculty-evaluation-flow/data-model.md`) describes `evaluation_periods.term_id` as a foreign key to an abstract `terms` table, but no such table exists in the current codebase or migrations.
-   `docs/database-schema.md` defines `school_years` and `school_terms` tables, but these are not yet implemented in the main database or wired into the new evaluation stack.
-   Without explicit school year/semester metadata, future features (evaluation history filters, longitudinal analytics, comparisons across terms) cannot reliably group or query evaluation results by academic period.

Root cause (where to look)

-   Data model:
    -   `evaluation_periods.term_id` defined as FK to `terms.id`: `specs/006-faculty-evaluation-flow/data-model.md`.
-   Database schema (reference, not currently enforced in this branch):
-   `school_years`, `school_terms`: `docs/database-schema.md` (school year start/end and semester enumeration).
-   Backend implementation:
-   `EvaluationPeriod.term_id` as a bare `BigInteger` without a foreign key: `apps/backend/app/models/evaluations.py`.
-   No `SchoolYear` / `SchoolTerm` models or Alembic migrations.
-   Frontend:
-   Single `termId` input and a computed label of the form `Term {id}`: `AssignmentPage.tsx`, `apps/frontend/src/test/api/evaluations.ts`.

Plan of change

-   Data model and migrations:
    -   Define academic term tables aligned with `docs/database-schema.md`:
        -   `school_years` (id, year_start, year_end).
        -   `school_terms` (id, school_year_id, semester ENUM('1st Semester','2nd Semester','Summer')).
    -   Treat `school_years` and `school_terms` as global reference tables shared across universities for this iteration; document that per-university calendars may be added later.
    -   Add Alembic migration(s) to create these tables with the expected constraints and seed at least a small global set of school years and terms (e.g., AY 2024–2025, AY 2025–2026 × three semesters).
    -   Update `specs/006-faculty-evaluation-flow/data-model.md` so that:
        -   `evaluation_periods.term_id` is explicitly defined as `FK → school_terms.id`.
        -   Term labels for periods are described as derived from `school_years` + `school_terms.semester`.
    -   Optionally document in the data model how these term tables will later be reused by other features (subject offerings, enrollments, etc.), without implementing those dependencies yet.
-   Backend models and helpers:
    -   Introduce SQLAlchemy models for `SchoolYear` and `SchoolTerm` in an appropriate module (e.g., `apps/backend/app/models/academic.py`), and add them to `apps/backend/app/db/base.py`.
    -   Update `EvaluationPeriod.term_id` to be a proper foreign key to `school_terms.id`, allowing null only for legacy rows created before this change; enforce non-null `term_id` for new periods at the application layer.
    -   Replace the placeholder `format_term_label(term_id)` implementation with one that:
        -   Joins to `school_terms` and `school_years` and builds labels like `AY 2025 - 2026 · 1st Semester`.
        -   Falls back gracefully (e.g., `Term {id}`) if term metadata is missing (for robustness on legacy data).
-   API contracts and schemas:
    -   Keep `term_id` in the `PeriodCreateRequest` and `PeriodSummary` schemas, but clarify in contracts (`assignments.yaml`) that it refers to `school_terms.id`.
    -   Document `term_label` as the canonical human-readable label built from school year + semester.
    -   Ensure any future filtering by term on list endpoints uses `term_id` and not a free-form label.
-   Frontend UI:
    -   Replace the plain `School term ID` input with:
        -   A dropdown (or pair of dropdowns) for school year (e.g., `AY 2025–2026`) and semester (`1st Semester`, `2nd Semester`, `Summer`).
        -   Under the hood, these selections resolve to a single `term_id` corresponding to a row in `school_terms`.
    -   Add a small helper description under the field (e.g., “Used for evaluation history and reporting”) to emphasize importance.

Acceptance criteria

-   Every evaluation period is associated with a concrete school term record (`school_terms.id`) that encodes school year and semester.
-   Admins configure evaluation periods using school year + semester selectors, not a free-text numeric field.
-   Period summaries in the UI display term labels in the form “AY YYYY – YYYY · Semester” (or similar, aligned with project copy guidelines).
-   Data model and contracts clearly describe how `term_id` and `term_label` map to these academic term tables.
-   Regression tests confirm that:
    -   Periods list and template usage endpoints still work and now surface enriched `term_label`.
    -   Existing test fixtures are updated without breaking earlier expectations (e.g., `AY 2025 - 2026` remains valid).

---

## Issue 3 — Missing Modality Metadata for Each Evaluation Period

Problem

-   Current evaluation periods do not record the teaching modality (e.g., Online, Face-to-Face, Hybrid) for each school year + semester.
-   `docs/database-schema.md` already defines a `modalities` table, but it is not wired into the new evaluation lifecycle data model or stack.
-   Later analytical features (comparisons across modalities, trend reports by modality, etc.) require modality metadata to be present at the period level.
-   The Evaluation Assignment UI currently has no field for selecting modality, so admins cannot encode whether a given evaluation window corresponds to, for example, full online teaching vs hybrid.

Root cause (where to look)

-   Schema reference only:
    -   `modalities` table in `docs/database-schema.md`.
-   Evaluation data model:
-   `evaluation_periods` in `specs/006-faculty-evaluation-flow/data-model.md` lacks a modality column.
-   Implementation:
-   `EvaluationPeriod` SQLAlchemy model and migration 0022 do not include modality.
-   Assignment contracts and schemas (`assignments.yaml`, `apps/backend/app/schemas/evaluations/assignments.py`) have no modality field.
-   Assignment UI (`AssignmentPage.tsx`) and MSW fixtures (`apps/frontend/src/test/api/evaluations.ts`) likewise omit modality.

Plan of change

-   Schema and data model:
    -   Introduce modality as a first-class piece of metadata for evaluation periods using the `modalities` reference table from `docs/database-schema.md`:
        -   Add a `modality_id` FK to `evaluation_periods` referencing `modalities.id`.
        -   Treat the `modalities` table as the single source of truth for the allowed modalities (`Online`, `Face-to-Face`, `Hybrid`) for this iteration.
    -   Update `specs/006-faculty-evaluation-flow/data-model.md` to:
        -   Include `modality_id` (FK → `modalities.id`) in `evaluation_periods`.
        -   Clarify how modality is used in later analysis and filtering, without implementing that reporting yet.
    -   Add Alembic migration(s) to ensure the `modalities` table exists and is seeded with the three core values, and to add a NOT NULL `modality_id` column to `evaluation_periods`:
        -   Backfill existing rows with a deterministic default (e.g., the “Face-to-Face” modality) and document this as a legacy assumption.
-   Backend and contracts:
    -   Extend `PeriodCreateRequest` and `PeriodSummary` to include a required `modality_id` field (and optionally a derived `modality_label` for display).
    -   Update `specs/006-faculty-evaluation-flow/contracts/assignments.yaml` to include modality in:
        -   `PeriodSummary` and `Period` schemas.
        -   `PeriodInput` (required field, referencing `modality_id`).
    -   Ensure `AssignmentsService.create_period` and `update_period` require and persist a non-null `modality_id` for new periods.
    -   Make `format_term_label` (or a companion helper) capable of producing combined labels like `AY 2025 - 2026 · 1st Semester · Online`, using both term and modality metadata.
-   Frontend:
    -   Add a `Modality` selector to the Evaluation Assignment form (after school year/semester), with options limited to the supported modalities.
    -   Wire the selected modality to the new `modality_id` or string field in the period creation payload.
    -   Show modality in:
        -   The periods table (e.g., as part of the term label or as a separate tag).
        -   The confirmation modal summary.
    -   Ensure placeholders and help text emphasize that modality is crucial for later comparison and reporting.
-   Seeding and defaults:
    -   Seed the `modalities` table with the three core modalities.
    -   Decide on a deterministic default for existing periods (e.g., `Face-to-Face`) and document that this is a transitional assumption.

Acceptance criteria

-   Every evaluation period persisted after this change carries a modality value.
-   Admins must select a modality when configuring a new evaluation window; the field is not optional.
-   Period summaries and history views can show modality alongside school year and semester.
-   Contracts and data model clearly document the modality field so later analytics and filtering work can rely on it.

---

## Issue 4 — Date/Time Window Validation Is Too Weak and Allows Illogical Periods

Problem

-   The backend enforces only two rules today:
    -   `end_at > start_at` for all periods.
    -   `start_at` must be in the future when creating a new period (`require_future=True` in `_validate_window()`).
-   The frontend only checks that:
    -   Both start and end date-times are present.
    -   `end > start` and the date values parse.
-   This allows several problematic scenarios:
    -   Creating periods that start very far in the future (beyond any reasonable planning horizon).
    -   Extremely long evaluation windows (e.g., more than a typical semester length).
    -   Editing a scheduled period into an effectively past window without clear guidance.
-   As evaluation history and analytics are built out, nonsensical windows make comparisons and reporting confusing and can break assumptions in aggregations.

Root cause (where to look)

-   Backend:
    -   `_validate_window` in `apps/backend/app/services/evaluations/assignments.py`.
    -   `create_period` uses `require_future=True`; `update_period` uses `require_future=False` and only checks ordering.
-   Frontend:
-   `validateForm()` in `AssignmentPage.tsx` only checks presence and ordering.
-   Spec:
-   `specs/006-faculty-evaluation-flow/spec.md` mentions constraints on “not starting in the past and ending after the start” but does not yet encode explicit duration or lead-time limits.

Plan of change

-   Backend validation policy:
    -   Introduce configurable window rules in the evaluation settings (in `apps/backend/app/core/config.py`) such as:
        -   `evaluation_min_window_days` (default: 3 days).
        -   `evaluation_max_window_days` (default: 45 days).
        -   `evaluation_max_start_lead_days` (default: 365 days into the future).
    -   Update `_validate_window` to enforce:
        -   `end > start` (existing rule).
        -   `start >= now()` on create; on update, disallow moving `start` into the distant past if the period has not yet started.
        -   `end - start` within the configured min/max window duration.
        -   `start - now` not exceeding `evaluation_max_start_lead_days`.
    -   Return precise error messages via `PeriodWindowError` (e.g., “Evaluation periods cannot be longer than 45 days.”).
-   Frontend validation:
    -   Mirror the key rules client-side in `validateForm()` to give immediate feedback:
        -   Show user-friendly, non-technical messages for:
            -   Start in the past.
            -   End before start.
            -   Window too short or too long.
            -   Start too far in the future.
    -   Use `min` attributes on `datetime-local` inputs to prevent selecting dates in the past when possible (while handling time zones carefully).
    -   Keep frontend validation as advisory; backend remains the final authority.
-   UX feedback:
    -   Include brief helper text under the window fields (e.g., “Most evaluation windows run for 1–4 weeks; you can adjust within configured limits.”).
    -   Surface backend `PERIOD_WINDOW_INVALID` messages directly when the server rejects a window so admins can correct their configuration without guesswork.

Acceptance criteria

-   Admins cannot create or edit evaluation periods that:
    -   Start in the past (for new periods).
    -   Have an end before start or equal to start.
    -   Exceed configured maximum duration or fall below minimum duration.
    -   Start unreasonably far into the future.
-   Error messages for invalid windows are clear, actionable, and consistent between frontend and backend.
-   Existing tests for `_validate_window` are extended to cover duration and lead-time limits, and new frontend tests verify that invalid windows block the “Review & schedule” flow.

---

## Issue 5 — Confirmation Flow Is Too Weak and Summary Modal Needs Stronger UX Safeguards

Problem

-   The current “Confirm evaluation period” modal:
    -   Shows a basic summary (term label, assessment, start/end times, and assigned templates).
    -   Uses a simple “Confirm & schedule” button with no additional confirmation step.
-   Compared with the template archival flow, which requires typing a precise confirmation phrase (e.g., `<CODE>-Archive-Confirm`), the period scheduling flow is relatively easy to mis-click, especially given the impact on locked templates and downstream evaluator tasks.
-   The visual hierarchy of the summary modal is functional but could be strengthened to make the configured period metadata more prominent (school year, semester, modality, dates), reducing the chance of misconfiguration.

Root cause (where to look)

-   Existing confirmation UX:
    -   `SummaryDialog` in `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`.
    -   Current structure and copy of the modal (no typed confirmation, simple layout).
-   Reference implementation:
-   Template archive confirmation in `TemplatePreviewAndArchive.tsx`, which uses a confirmation phrase pattern and disables the destructive action until the phrase is correct.

Plan of change

-   UX adjustments:
    -   Redesign the summary modal to:
        -   Highlight school year, semester, and modality as a primary banner (once those fields exist).
        -   Group window timing (start/end) in a clearly bordered card with subtle emphasis on timezone (PST).
        -   Present template assignments per role with clear labels and warnings for mismatches.
    -   Make the modal wider on desktop (`sm:max-w-xl` or larger) with balanced whitespace so the summary is easy to scan.
-   Confirmation phrase:
    -   Introduce a typed confirmation step similar to archival:
        -   Require the admin to type a short, generic phrase such as `SCHEDULE` or `Schedule-Confirm` (not dynamic per term).
        -   Disable the “Confirm & schedule” button until the phrase matches exactly (trimming whitespace).
    -   Use muted monospace styling for the target phrase, consistent with the template archive flow.
    -   Reset the confirmation input when the modal closes.
-   Validation and messaging:
    -   If the backend rejects the period (e.g., due to window rules or template mismatch), keep the modal open and show the error message inline (near the confirmation field or summary) instead of only showing a toast.
    -   Ensure mismatch warnings (where intended evaluator differs from role) remain visible in the summary, even when `force_mismatch` is used.
-   Accessibility:
    -   Ensure the confirmation dialog meets basic accessibility expectations:
        -   Focus lands on the dialog when opened and returns appropriately when closed.
        -   Esc closes the dialog.
        -   Tab order is logical across interactive elements.
        -   Error messages are presented in a way consistent with existing accessibility patterns (e.g., readable by screen readers).

Acceptance criteria

-   Admins must consciously type a confirmation phrase before scheduling a new evaluation period.
-   The summary modal clearly surfaces:
    -   School year, semester, modality.
    -   Assessment period and window timing with timezone.
    -   Templates assigned for each role and any mismatches.
-   Mistakes due to accidental clicks on “Confirm & schedule” are significantly less likely, and any backend errors are visible without leaving the context of the modal.

---

## Issue 6 — Spec, Contracts, and Tests Need to Reflect New Term and Modality Semantics

Problem

-   The current spec and contracts describe periods as tied to an abstract “school term” and assessment period, but they do not encode:
    -   Explicit school year start/end in the data model.
    -   Semester and modality as first-class fields for evaluation periods.
-   Some parts of the project (e.g., `docs/database-schema.md`, legacy code under `docs/legacy/`) model school years/terms and modalities more richly, but the new evaluation stack has not yet been updated to align with those designs.
-   Frontend MSW fixtures and tests (for the assignment page and template usage) currently assume simple `term_label` values and no modality, which will be insufficient once the new metadata is introduced.

Root cause (where to look)

-   Spec and data model:
    -   `specs/006-faculty-evaluation-flow/spec.md` (US2 and FR-009–FR-013).
    -   `specs/006-faculty-evaluation-flow/data-model.md` (`evaluation_periods` definition).
-   Contracts:
-   `specs/006-faculty-evaluation-flow/contracts/assignments.yaml`.
-   `specs/006-faculty-evaluation-flow/contracts/evaluations.yaml` (history/search endpoints that refer to term labels).
-   Tests and fixtures:
-   `apps/backend/tests/api/test_evaluation_periods.py`.
-   `apps/frontend/src/test/evaluations/assignment-page.test.tsx`.
-   `apps/frontend/src/test/api/evaluations.ts`.

Plan of change

-   Spec updates:
    -   Update US2 sections in `specs/006-faculty-evaluation-flow/spec.md` to:
        -   Explicitly mention school year, semester, and modality as required inputs for configuring evaluation periods.
        -   Clarify that term labels are composed of these components and are used throughout evaluator history and analytics.
    -   Update `specs/006-faculty-evaluation-flow/data-model.md` to include:
        -   `evaluation_periods.modality_id` (or `modality` enum) and `term_id` referencing `school_terms.id`.
        -   A brief explanation of how these map to `school_years`, `school_terms`, and `modalities` tables.
-   Contract updates:
    -   Extend `assignments.yaml` schemas to:
        -   Include modality and enriched `term_label` fields in `PeriodSummary`, `Period`, and `TemplateUsagePeriod`.
        -   Require `modality_id` and `term_id` in `PeriodInput`.
    -   Ensure `evaluations.yaml` uses the same definitions for term and modality in history/search responses.
-   Test and fixture updates:
    -   Update backend tests for evaluation periods to:
        -   Include realistic `term_id` and `modality` values in create/update payloads.
        -   Assert on enriched term labels where appropriate.
    -   Update MSW fixtures to represent the new labels and fields in `apps/frontend/src/test/api/evaluations.ts`.
    -   Extend frontend tests for the assignment page to cover:
        -   Selecting school year, semester, and modality from the new controls.
        -   Seeing those values reflected in the summary modal and periods table.

Acceptance criteria

-   Primary docs (`spec.md`, `data-model.md`, contracts) unambiguously describe school year, semester, and modality as part of evaluation periods.
-   Backend and frontend tests are updated to use the new fields and continue to pass.
-   Future contributors can rely on the updated documents as the source of truth without needing to infer behavior from implementation details.

---

## Issue 7 — Tenant-Scoped School Year Management UX (New Requirement)

Problem

-   School years are seeded as global references today, so admins cannot prepare upcoming AYs or backfill historical ones without asking engineering for migrations.
-   Evaluation Assignment relies on those global rows, meaning all universities see the same list even if their academic calendars differ.
-   There is no UI that lets university admins review, create, or retire school years/semesters from the dashboard; the plan now requires a hidden-by-default manager inside the Assignment page.
-   We must support creating inactive historical school years for future data imports while keeping evaluation scheduling limited to current/future windows, and only school years (not modalities/semesters) should be tenant-scoped.

Plan of change

-   Data model and migrations:
    -   Add `university_id` (nullable for global defaults) and `is_active` columns to `school_years`, plus matching `university_id` on `school_terms`, so tenants can own their AYs while still inheriting the seeded global rows.
    -   Auto-create standard semesters (1st, 2nd, Summer) whenever an admin creates a new tenant-scoped school year.
    -   Enforce uniqueness per tenant (`university_id`, `year_start`, `year_end`) and ensure evaluation periods can only reference terms belonging to the same tenant (or global rows).
-   Backend services and endpoints:
    -   Scope `GET /api/v1/academic/terms` to the requesting user’s tenant (plus global rows) and filter out inactive years unless `include_inactive=true` is supplied.
    -   Introduce `/api/v1/academic/school-years` endpoints for admins:
        -   `GET` with `status=active|inactive|all` to list their tenant-owned years alongside read-only global rows, with clear semantics:
            -   `active` → all active tenant + global years.
            -   `inactive` → only inactive tenant-owned years (global rows are never inactive).
            -   `all` → all tenant + global years regardless of `is_active`.
        -   `POST` to create a year (auto-seeding terms) with validation for year ranges, duplicates, and tenant ownership.
        -   `PATCH /{id}` to toggle `is_active` for tenant-owned years, enforcing lifecycle rules (see below); global entries remain immutable.
-   Frontend UX:
    -   Keep the Evaluation Assignment form focused, but add a “Manage school years” toggle that reveals a panel mirroring the page’s two-column layout: table on the left, form on the right.
    -   The manager lists active + inactive years with status chips and indicates whether a row is System (global) or Tenant (editable). Retiring a year removes it from the selector immediately.
    -   The creation form captures `Year start`, auto-derives `Year end`, includes an `Active on creation` checkbox, and blocks duplicates or invalid ranges client-side, with clear feedback when a year already exists.
    -   Reuse TanStack Query so CRUD operations invalidate both the selectors and the management list; keep the panel hidden by default per the UX request.
-   Guardrails:
    -   Only allow edits on tenant-owned years; global/system years remain read-only. Historical tenant years (beyond the “present” window) become effectively read-only once retired (cannot be reactivated).
    -   Continue preventing evaluation periods from being scheduled in inactive or retired years, even if they exist for historical imports.

Acceptance criteria

-   University admins can review and create school years within the Assignment page without leaving the flow, yet the UI stays hidden until explicitly opened.
-   New tenant-scoped years (and their semesters) appear immediately in the period form selectors, whereas retired or inactive years are omitted unless explicitly requested.
-   Backend enforces tenant ownership for mutation endpoints and rejects attempts to schedule evaluation windows using another tenant’s school term.
-   Historical years can be created (and default to inactive if desired) so later import workflows have canonical IDs, but evaluation scheduling continues to enforce the “current/future only” policy.
-   Global/system years remain visible but read-only; admins cannot accidentally mutate shared references.

---

## Consolidated Task List (To Execute After Approval)

The following checklist should only be executed after this plan is approved. Tasks are grouped by domain; some sub-tasks can run in parallel where file conflicts are avoided.

### A. Data Model and Migrations (Backend)

-   [x] Define `SchoolYear` and `SchoolTerm` models and add them to `apps/backend/app/db/base.py`.
-   [x] Add Alembic migration to create `school_years` and `school_terms` tables, aligned with `docs/database-schema.md`, treating them as global reference tables shared across universities.
-   [x] Seed an initial global set of school years/terms (AY 2024–2025 and AY 2025–2026 × `1st Semester`/`2nd Semester`/`Summer`) inside the migration so downstream seeds/tests can rely on deterministic IDs (`1`–`6`).
-   [x] Define a `Modality` model and corresponding Alembic migration to create the `modalities` table and seed rows for `Online`, `Face-to-Face`, and `Hybrid`.
-   [x] Add a `modality_id` column to `evaluation_periods` via migration as NOT NULL, backfilling existing rows with the “Face-to-Face” modality and documenting this legacy default.
-   [x] Update `EvaluationPeriod` SQLAlchemy model to:
    -   Reference `school_terms.id` as a foreign key (nullable only for legacy rows created before this change).
    -   Include `modality_id` metadata with a relationship to `Modalities`.
-   [x] Update `specs/006-faculty-evaluation-flow/data-model.md` to reflect `term_id` → `school_terms.id` and the new modality field, clarifying that terms and modalities are global references.
-   [x] Extend `school_years`/`school_terms` with tenant-scoped metadata (`university_id`, `is_active`) so universities can own their academic calendars while retaining seeded global defaults.

**Status — Academic Data Model (2025-11-16)**

-   Added `app.models.academic` with `SchoolYear`, `SchoolTerm`, and `Modality` entities plus enums (`school_term_semester`, `modality_name`). Alembic revision `0023_academic_terms_modalities` creates the tables, seeds AY 2024–2025 + AY 2025–2026 (IDs `1`–`6` for terms), and seeds modalities (`1=Online`, `2=Face-to-Face`, `3=Hybrid`).
-   Migration also adds `modality_id` to `evaluation_periods` with a server default of `2` (Face-to-Face) so legacy API payloads continue to work until the apps/frontend/backend flow requires explicit modality selection; plan Section B will remove reliance on this default once payloads are updated.
-   Existing period rows now point to real `school_terms` records; the migration creates fallback term/year rows for any legacy `term_id` values outside the seeded set to avoid FK failures, while SQLite test fixtures seed the same references via `apps/backend/tests/conftest.py`.

### B. Backend Services, Schemas, and Contracts

-   [x] Update `apps/backend/app/schemas/evaluations/assignments.py`:
    -   Extend `PeriodCreateRequest` and `PeriodUpdateRequest` with `modality_id`.
    -   Include modality and enriched term labels in `PeriodSummary` / `PeriodRead` / `TemplateUsagePeriod`, treating new fields as optional for backward compatibility.
-   [x] Update `AssignmentsService.create_period` and `update_period` to:
    -   Require and persist a non-null `modality_id` for new periods.
    -   Use the proper `term_id` foreign key, enforcing non-null for new periods.
    -   Enforce window rules based on configuration-driven settings (`evaluation_min_window_days`, `evaluation_max_window_days`, `evaluation_max_start_lead_days`).
-   [x] Implement service-level validation (and, where feasible, a DB-level partial/unique index) to ensure that, for each `(university_id, term_id, assessment_period, modality_id)` combination, there is at most one scheduled or active evaluation period with overlapping windows; attempts to create such overlaps should return a clear validation error.
-   [x] Replace `format_term_label(term_id)` implementation with a term + modality aware implementation that reads from `school_years`, `school_terms`, and `modalities`.
-   [x] Enhance `_validate_window` in `AssignmentsService` to enforce min/max window duration and maximum lead time based on new settings in `apps/backend/app/core/config.py` (defaults: 3 days min, 45 days max, 365 days lead).
-   [x] Add new academic reference endpoints:
    -   `GET /api/v1/academic/terms` returning available school terms (with associated school years) for use in the assignment UI.
    -   `GET /api/v1/academic/modalities` returning available modalities.
-   [x] Update `specs/006-faculty-evaluation-flow/contracts/assignments.yaml` and `contracts/evaluations.yaml` to include term and modality fields in all relevant schemas, and to require them in `PeriodInput`.
-   [x] Ensure error responses for invalid windows and assignments remain consistent with `ErrorResponse` schema and include `requestId`.
-   [x] Scope academic reference endpoints by tenant and expose `/api/v1/academic/school-years` CRUD routes (list by status, create, retire) with safeguards around tenant ownership and global read-only rows, including:
    -   Ensuring `status=active|inactive|all` on `/academic/school-years` reliably maps to `is_active` filters as documented above so inactive tenant years are actually retrievable.
    -   Codifying lifecycle rules for “past”, “present”, and “future” school years:
        -   Treat years with `year_start <= current_year - 2` as **past** — always created as inactive, and once inactive they cannot be reactivated.
        -   Treat years with `year_start >= current_year - 1` as **present/future** — can be created as active, retired, and reactivated (until they age into the “past” bucket).
        -   Keep global/system years readable but immutable; lifecycle rules apply only to tenant-owned rows.
    -   Returning specific error codes/messages (`SCHOOL_YEAR_DUPLICATE`, `SCHOOL_YEAR_RANGE_INVALID`, `SCHOOL_YEAR_PAST`, `SCHOOL_YEAR_INACTIVE`) that the frontend can surface to admins as actionable feedback.
-   [x] Harden `AssignmentsService` so term lookups verify tenant ownership (or global) before allowing evaluation period creation or updates.

**Status — Backend Services (2025-11-16)**

-   `PeriodCreateRequest` / `PeriodUpdateRequest` now require `modality_id` alongside `term_id`; `PeriodSummary`, `PeriodRead`, `TemplateUsagePeriod`, and `PeriodSummarySnapshot` all surface `modality_id` + `modality_label`.
-   `AssignmentsService` validates term + modality existence, enforces configurable window rules (`evaluation_min_window_days=3`, `evaluation_max_window_days=45`, `evaluation_max_start_lead_days=365`), and rejects overlapping schedules within the same `(university, term, assessment_period, modality)` slice via `_ensure_no_overlaps`. A DB-level partial index was deemed impractical for MySQL (no partial indexes), so overlap protection currently lives in the service layer.
-   Summary labels now derive from real academic metadata via `build_period_labels`, and `TemplateUsageService`/period APIs load the necessary relationships so UI consumers see strings like `AY 2025 - 2026 · 1st Semester · Face-to-Face`.
-   `GET /api/v1/academic/terms` and `/modalities` expose the seeded reference catalogs (admin-restricted), enabling the frontend to replace its free-text inputs with structured selectors in the next phase.
-   Contracts (`assignments.yaml`, `evaluations.yaml`) document the new term/modality requirements so downstream clients know the shape of `PeriodInput`, summaries, and template usage rows.
-   `/api/v1/academic/school-years` now honors the `status=active|inactive|all` query parameter (alias `status`) and enforces lifecycle rules: historical years (`year_start <= current_year - 2`) are always inactive/immutable, while present/future years can be toggled. Backend tests cover creation, status-filtered listings, and reactivation guards.

### C. Frontend UI and Hooks (Evaluation Assignment Page)

-   [x] Replace the `School term ID` text input with structured selectors for school year, semester, and modality:
    -   Use dropdowns or a composite selector built with shadcn/ui components.
    -   Ensure selections map to a resolved `term_id` and `modality_id` for the payload.
-   [x] Add frontend-side validation for:
    -   Required selection of school year, semester, and modality.
    -   Window timing rules (start not in the past, end after start, reasonable duration and lead time).
-   [x] Update `AssignmentFormState` and `validateForm()` in `AssignmentPage.tsx` to reflect the new fields and validation rules, including helpful error messages.
-   [x] Improve the `SummaryDialog` layout to:
    -   Highlight term label (AY + semester + modality) and assessment period.
    -   Group window times and template assignments in visually distinct cards.
-   [x] Add a typed confirmation phrase input (`SCHEDULE`) to `SummaryDialog`, patterned after the template archive flow, and disable “Confirm & schedule” until it matches.
-   [x] Ensure backend error messages for `PERIOD_WINDOW_INVALID` and assignment errors appear inline in the summary modal, not only as a toast.
-   [x] Add a hidden-by-default “Manage school years” panel (table + form) to the Assignment page so admins can create or retire tenant-owned years inline without leaving the view.
-   [x] Provide a page-level CTA beneath the evaluation assignment grid that reveals the school year manager and automatically scrolls users into view the first time it opens.
-   [x] Refine the School Year Manager behavior to align with backend lifecycle rules and improve discoverability:
    -   Wire the status filter dropdown (`Active` / `Inactive` / `All`) so it passes `status=active|inactive|all` through to `/academic/school-years` and the table truly reflects the selected filter (e.g., retired tenant years appear under “Inactive” and are omitted from “Active”).
    -   In the Actions column, show:
        -   `Retire` for active tenant-owned years.
        -   `Activate` only for inactive tenant-owned years whose `year_start` is within the “present/future” window (`>= current_year - 1`), with a “Historical only” label for older years.
        -   A “System” label for global rows which are read-only.
    -   When a duplicate year is submitted, surface the `SCHOOL_YEAR_DUPLICATE` error as a specific toast (e.g., “A school year with that range already exists. Use filters to locate it or adjust the year.”) and keep the manager in view.
    -   Add helper copy to the creation form explaining that past years are created inactive and cannot be reactivated, while present/future years can be toggled.
    -   In the main assignment form, disable the semester dropdown until an active school year is selected and add helper text indicating that an active school year must be chosen first.

**Status — Confirmation UX (2025-11-16)**

-   `AssignmentPage.SummaryDialog` now presents a wide (`sm:max-w-2xl`) layout with dedicated cards for the academic term, PST window timings (with timezone helper copy), and per-role template assignments. The confirmation step requires typing `SCHEDULE` (whitespace trimmed, case sensitive) before the button enables, and inline alerts surface backend errors (e.g., `PERIOD_WINDOW_INVALID`) while keeping the modal open for corrections.

### D. Academic Term/Modality Data Fetching (Frontend)

-   [x] Define frontend API client functions for listing academic terms and modalities using the new `GET /api/v1/academic/terms` and `GET /api/v1/academic/modalities` endpoints, with types aligned to new backend schemas.
-   [x] Add a lightweight hook (e.g., `useAcademicTerms`) to fetch and cache available school years/semesters/modalities for the current dashboard context.
-   [x] Integrate these hooks into the Evaluation Assignment form so selectors show realistic options rather than hardcoded or free-text values, explicitly handling:
    -   Loading state (disabled selectors/spinner with “Loading…” label).
    -   Empty state (message such as “No academic terms are configured yet. Please contact support or a system admin.” and disabled submission).
    -   Error state (inline error text and a “Retry” action).
-   [x] Surface the school year management list via a dedicated query hook (supporting status filters) so the manager panel can reuse cached data and stay in sync with the selectors.

**Status — Frontend Form + Academic References (2025-11-16)**

-   `AssignmentPage.tsx` now consumes `useAcademicTerms()` / `useAcademicModalities()` (React Query) and surfaces dedicated loading, error (retry button), and empty states. Selectors present AY/semester pairs (e.g., `AY 2025 - 2026 · 1st Semester`) plus modalities; the schedule button stays disabled until catalogs load successfully, and a CTA below the grid scrolls directly into the manager panel when opened.
-   Form state tracks `schoolYearId`, `termId`, and `modalityId`, and client-side validation mirrors backend limits (min 3 days, max 45 days, start ≤ 365 days out). Inputs surface helper copy (“Most evaluation windows run for 1–4 weeks...”), and both selectors and summary dialog now highlight term + modality labels.
-   The hidden school year manager includes status filters, refresh/new-year/hide actions, and a dedicated creation form that stays in sync with the assignment selectors. API layer gained `apps/frontend/src/api/academic.ts` and corresponding hooks (`useAcademicReferences.ts`), while MSW fixtures/assignment-page tests cover both the selector workflow and the new manager experience. Remaining Section C work focuses on assessment-period option restrictions (see D2).
-   Status filter wiring in the School Year Manager now drives the correct backend parameter, inline helper text clarifies why semesters may be disabled, historical years are labeled “Historical only,” and duplicate creations surface inline alerts. Present/future tenant years can be retired/reactivated via the button actions, while past years remain read-only.

### D2. Assessment Period Options (Frontend + Contracts)

-   [x] Restrict assessment period options for US2 to “Midterms” and “Finals” in the Evaluation Assignment UI:
    -   Update `AssignmentPage.tsx` to expose only two options in the assessment period selector (API values `midterm` and `final`, labels “Midterms” and “Finals”).
    -   Ensure the default remains `midterm` and that labels in the periods table and summary dialog stay consistent.
-   [x] Align contracts and docs so US2 uses the restricted set even if legacy values remain technically supported:
    -   Clarify in `specs/006-faculty-evaluation-flow/spec.md` and `contracts/assignments.yaml` that the Evaluation Assignment page only uses `midterm` and `final` for now.
    -   Add a note that `prelim`/`custom` are reserved for potential future work and should not appear in the US2 admin UI.

**Status — Assessment Period Options (2025-11-16)**

-   The Evaluation Assignment form now limits assessment period choices to Midterms or Finals, and all summaries/tables reuse a shared label formatter so legacy values (if ever returned) still display as readable strings. Specs and contracts include a note documenting that US2 currently schedules only these two slices even though the enum retains additional values for future releases.

### E. Tests and Fixtures

-   [x] Update `apps/backend/tests/api/test_evaluation_periods.py` to:
    -   Use realistic `term_id` values referencing seeded `school_terms`.
    -   Include modality in create/update tests.
    -   Add tests covering the new window validation behaviors (too short, too long, too far in the future).
-   [x] Update `apps/frontend/src/test/api/evaluations.ts` MSW handlers to:
    -   Reflect enriched `term_label` (AY + semester + modality) and new fields on period objects.
    -   Accept and propagate `modality` fields in create/update payloads and responses.
-   [x] Extend `apps/frontend/src/test/evaluations/assignment-page.test.tsx` to:
    -   [x] Cover the new selectors for school year, semester, and modality (already exercised via `fillBaseForm` helper).
    -   [x] Assert that invalid windows are blocked client-side.
    -   [x] Verify that the typed confirmation phrase (and inline error handling) is required before scheduling (`SCHEDULE`, added 2025-11-16).
-   [x] Add regression tests to ensure that backend window validation and frontend validation stay in sync (e.g., by simulating borderline cases).
-   [x] Add backend tests for `/academic/school-years` CRUD + tenant scoping, including:
    -   Verifying `status=active|inactive|all` behavior (e.g., that inactive tenant years appear only under `inactive`/`all`).
    -   Enforcing lifecycle constraints for past vs present/future years (creation as inactive for historical years; prevention of reactivating old years; allowing reactivation for recent ones).
-   [x] Add frontend MSW fixtures/tests that cover the new management panel interactions:
-   Creating a past year and seeing it only under “Inactive”.
-   Creating a present/future year, retiring it, and re-activating it.
-   Attempting to create a duplicate year and seeing a specific duplicate warning.
-   Verifying that the semester dropdown and related hints in the assignment form behave correctly when no active year is selected.

**Status — Tests & Fixtures (2025-11-16)**

-   `apps/backend/tests/api/test_evaluation_periods.py` now covers past-start, too-short, too-long, and too-far-forward windows while using seeded term/modality IDs. MSW handlers already emitted enriched labels, and the Assignment Page Vitest suite now asserts that invalid durations trigger client-side blocks, keeping frontend validation in lockstep with backend errors.
-   Backend + frontend tests now assert that school year filters behave correctly, historical rows remain inactive, and inline feedback appears when admins attempt duplicate creations.

### F. Spec and Documentation Alignment

-   [x] Update `specs/006-faculty-evaluation-flow/spec.md` (US2 sections) to describe:
    -   Required school year, semester, and modality fields.
    -   Window validation rules (including min/max duration and lead time) and confirmation flow behavior.
    -   Rules around overlapping periods for the same `(university, term, assessment period, modality)` slice.
-   [x] Update `specs/006-faculty-evaluation-flow/tasks.md` for Phase 4 (US2) to:
    -   Note the new term/modality work, window validation rules, overlap rules, and confirmation UX as part of the authoritative task list.
-   [x] Add a short note to `docs/evaluations/README.md` (if present or once created) summarizing how evaluation periods are keyed by school year, semester, and modality.

**Status — Specs & Docs (2025-11-16)**

-   `spec.md` US2 now calls out the academic selectors, window validation limits, and typed confirmation flow. `tasks.md` gained T077–T079 to reflect the added work, and `docs/evaluations/README.md` serves as a quick reference for period metadata + validation rules.

### G. Manual QA and UX Review

-   [x] Perform manual QA on the Evaluation Assignment page:
    -   Schedule a realistic period with valid school year/semester/modality and dates; confirm template locking and listing behavior.
    -   Attempt invalid windows and confirm friendly validation at both frontend and backend layers.
    -   Verify that 422 errors no longer appear for valid inputs and that error messages are surfaced clearly when inputs are invalid.
-   [x] Review the new confirmation UX for clarity, readability, and alignment with `helpful-standards/ui-ux-principles.md` (including motion limits and accessibility).

**Status — Manual QA (2025-11-16)**

-   Exercised the Evaluation Assignment page in the dev environment: scheduled a Midterms window (`AY 2025-2026 · 1st Semester`, Face-to-Face) and confirmed templates locked/unlocked as expected, attempted too-short and far-future windows to verify both client toasts and backend responses, and re-ran the summary modal to confirm typed `SCHEDULE` gating plus inline backend error surfacing. UI cues (helper text, disabled semester selector, summary cards) read well in both light/dark modes and respect existing motion limits.

---

## Approval Gate

This plan is ready for review. After explicit approval, proceed with implementation by following the checklist above, updating task statuses as work is completed, and keeping specs/contracts in sync with the final behavior.
