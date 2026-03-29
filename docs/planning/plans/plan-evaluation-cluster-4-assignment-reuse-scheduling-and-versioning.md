# Evaluation Assignment — Template Reuse, Scheduling, Domain Rules, and Versioning Plan

> Superseded note: this plan predates the 2026-03-27 simplification pass and still describes older reuse, scheduling, and versioning work as if recurring planning were active. Preserve it as historical planning context only. Use `specs/009-evaluation-assignment/spec.md`, `specs/009-evaluation-assignment/quickstart.md`, `specs/009-evaluation-assignment/data-model.md`, `specs/009-evaluation-assignment/contracts/evaluation-assignment.openapi.yaml`, and `docs/evaluations/README.md` for current shipped behavior.

Cluster: **4 of 4** (Evaluation Assignment window & term metadata).

This document is the implementation-ready plan for resolving the remaining issues discovered during manual QA of the Evaluation Assignment page (`/university-admin/dashboard?view=evaluation_assignment`) and extending it with domain-aware rules about template reuse, scheduling, and assessment periods. It is scoped to Philippine university workflows and refines the behavior originally laid out in:

- `docs/planning/plans/plan-evaluation-assignment-window-and-term-metadata.md`
- `specs/006-faculty-evaluation-flow/spec.md`
- `specs/006-faculty-evaluation-flow/data-model.md`
- `docs/database-schema.md`

No code or database changes should occur until this plan is explicitly approved.

## References (current implementation)

- Evaluation Assignment page: `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`
- Evaluation periods API client: `apps/frontend/src/api/evaluations/assignments.ts`
- Evaluation periods hooks: `apps/frontend/src/hooks/useEvaluationAssignments.ts`
- Evaluation periods backend endpoint: `apps/backend/app/api/v1/endpoints/evaluations_periods.py`
- Evaluation periods service: `apps/backend/app/services/evaluations/assignments.py`
- Evaluation models: `apps/backend/app/models/evaluations.py`
- Evaluation periods schemas/DTOs: `apps/backend/app/schemas/evaluations/assignments.py`
- Evaluation period contracts: `specs/006-faculty-evaluation-flow/contracts/assignments.yaml`
- Period term label/helper: `apps/backend/app/services/evaluations/utils.py`
- Evaluation Assignment tests (frontend): `apps/frontend/src/test/evaluations/assignment-page.test.tsx`
- Evaluation Assignment tests (backend): `apps/backend/tests/api/test_evaluation_periods.py`
- MSW handlers and test fixtures: `apps/frontend/src/test/api/evaluations.ts`
- Evaluation lifecycle data model: `specs/006-faculty-evaluation-flow/data-model.md`
- Database schema (school years/terms/modalities): `docs/database-schema.md`
- Template models/services (for reuse/versioning rules): `apps/backend/app/models/evaluations.py`, `apps/backend/app/services/evaluations/templates.py`
- Template admin UI (for cross-links and warnings): `apps/frontend/src/features/evaluations/admin/TemplatesPage.tsx`, `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx`, `apps/frontend/src/features/evaluations/admin/TemplatePreviewAndArchive.tsx`

## Scope

In scope:

- Fixing the bug where an active template that has already been used once becomes unavailable for a clearly non-overlapping future evaluation window, especially after reload/refresh.
- Introducing a minimal but robust capability for assigning a template to multiple windows without repetitive one-by-one manual configuration (multi-assignment via a multi-window wizard and batch API; recurring patterns are design-only in this cluster).
- Encoding domain-aware constraints for Philippine universities:
  - Overlap rules on date/time ranges across school year, semester, modality, and assessment period.
  - Reasonable constraints around “how many evaluation windows per assessment period per term”, including the case of multiple finals windows in one semester.
- Expanding assessment period support beyond only Midterms/Finals to at least four primary periods: Prelim, Midterms, Semi-finals, and Finals.
- Designing a clear lifecycle and versioning model for templates that are used across multiple evaluation windows (past, current, future).
- Upgrading backend and frontend tests so the above behaviors are captured as executable specs, not only manual QA notes.

Out of scope (for this plan):

- Student / department-head submission flows and analytics beyond what is necessary to keep them compatible with new assignment rules.
- Complex calendar visualizations; we only require that the list and confirmation views clearly show windows, terms, and periods.
- Bulk cloning of windows across many years/terms in one shot (recurring/scheduling patterns are considered future enhancements and not implemented in this cluster).

## Relationship to existing plans

This plan extends and partially supersedes parts of:

- `plan-evaluation-assignment-window-and-term-metadata.md`:
  - The original plan defined term/semester/modality metadata and overlap rules but did not fully specify:
    - Template reuse eligibility across non-overlapping windows.
    - Multi-assignment/recurring scheduling.
    - Domain-specific rules about “how many evaluations per assessment period per term”.
    - Detailed template versioning and editability rules.
  - Wherever this document introduces more specific rules, this plan should be treated as authoritative.

When implementing this plan, update comments in the older plan (or add a short note) to point to this document as the refinement for reuse, scheduling, and versioning behavior.

## Source of truth and maintenance

- Treat this cluster plan as the primary source of truth for Evaluation Assignment reuse, scheduling, domain rules, and versioning.
- During implementation:
  - Use the “Implementation Tasks (Checklist)” section at the end of this file to track progress (e.g., by toggling `[ ]` → `[x]`).
  - Prefer updating this document when behavior decisions change, rather than relying on ad-hoc notes.
- Once all tasks and acceptance criteria in this cluster are satisfied:
  - Mark all relevant checklist items in this file as completed.
  - Update `docs/planning/plans/plan-evaluation-template-imports.md` to note that Cluster 4 is fully delivered.
- When all four cluster plans are complete (Clusters 1–4):
  - `plan-evaluation-template-imports.md` can be marked as fully complete for the evaluation templates import/export and assignment hardening scope.

---

## Issue 1 — Template Reuse for Non-overlapping Evaluation Periods

### Current behavior (from QA)

- Scenario (example from manual QA):
  - Window A:
    - AY: 2025–2026
    - Semester: 2nd Semester
    - Assessment period: Finals
    - Modality: Online
    - Start: 2025-12-16 06:00 (PST, UTC+08:00)
    - End: 2025-12-31 23:59 (PST)
  - Window B:
    - AY: 2025–2026
    - Semester: 2nd Semester
    - Assessment period: Finals
    - Modality: Online
    - Start: 2026-01-01 06:00 (PST)
    - End: 2026-01-31 23:59 (PST)
- These windows are sequential and non-overlapping in time.
- Observed behavior:
  - After creating Window A, the template used becomes unavailable for selection when creating Window B (template list appears empty).
  - Behavior is sensitive to refresh/app state:
    - On a fresh DB reset and without refreshing the UI, reuse can sometimes work.
    - After refresh, the template stops appearing again.
  - This suggests that either:
    - Template eligibility is cached incorrectly on the frontend, or
    - Backend is applying an overly coarse rule like “if template has any assignment, do not show it again”, ignoring date and term metadata.

### Target behavior

- A template that is active and valid for the chosen audience should be reusable across multiple evaluation windows, as long as those windows satisfy:
  - No invalid overlaps (according to the overlap rules defined later in this plan).
  - Any domain-aware constraints about number of windows per assessment period per term (also defined later in this plan).
- Template eligibility should:
  - Be computed on the backend based on persisted windows and their metadata.
  - Not depend on transient frontend state or cached assumptions.
  - Be stable before and after page reloads and across sessions.

### Plan of change

Backend:

- Make template eligibility an explicit concern of the assignments service:
  - Add a function to `AssignmentsService` or a dedicated helper (e.g. `TemplatesEligibilityService`) that, given:
    - Proposed `term_id`, `modality_id`, and `assessment_period`,
    - Proposed date/time range,
    - Current tenant/context,
    - Optional flags (e.g. allow-multi-windows-per-period),
    - Returns a list of templates eligible for selection, along with:
      - Reasons for ineligibility for templates that are filtered out (for future debugging / admin tooling).
  - Eligibility logic should explicitly consider:
    - Overlap rules and domain constraints from Issue 3.
    - Template status (e.g. only active templates by default).
    - Intended evaluator vs target audience:
      - Treat compatible evaluator/audience combinations as fully eligible.
      - Treat clearly incompatible combinations as exceptional and require explicit override/confirmation (see frontend behavior), even if they still appear in advanced listings.
    - Template versioning (Issue 5):
      - Evaluate eligibility at the level of the logical template’s current active version; past versions remain referenced by existing windows but are not exposed as separate choices for new assignments.
  - Ensure the rules explicitly inspect existing windows rather than simply checking “has assignments”.
- Wire evaluation-period creation flow:
  - When the frontend requests the “Select template” step for a new window, call a backend endpoint that applies eligibility logic:
    - Either re-use `GET /api/v1/evaluations/periods/eligible-templates` if already present, or add it if not.
  - On create/update, re-validate eligibility server-side even if the frontend already filtered options.
- Avoid implicit “used once ⇒ permanently ineligible” rules:
  - Replace any existing simplistic checks with overlap-/period-aware rules from later issues in this plan.

Frontend:

- Stop relying on any client-side caching or pre-filtering that assumes a template stops being usable after first assignment:
  - Always request eligible templates from the backend whenever the admin reaches the template selection step or changes term/modality/assessment selection.
- Show clear empty-state messaging:
  - If the backend returns zero eligible templates, display:
    - A neutral explanation (e.g. “No templates are currently eligible for this evaluation window configuration.”).
    - A short hint that points to possible causes (no active templates, overlap/domain constraints).
- Ensure behavior is identical after refresh:
  - The list of eligible templates should be the same when the admin returns to the page, given unchanged windows and metadata.

### Acceptance criteria

- Given two sequential, non-overlapping windows (like Window A and Window B above) with the same AY, semester, assessment period, and modality:
  - The template used for Window A remains visible and selectable while creating Window B, unless blocked by explicit domain rules from Issue 3.
- Template eligibility results are identical before and after browser refresh, for the same persisted data.
- There is no rule that globally hides a template just because it has been assigned at least once.
- Unit and integration tests cover:
  - Template reuse across non-overlapping windows.
  - Behavior after page reload (frontend test using MSW).
  - At least one regression test asserting that the “used once ⇒ hidden” bug does not reappear.

---

## Issue 2 — Multi-assignment and Recurring Scheduling Capability

### Problem

- Admins who use a single standard evaluation template across many terms currently have to:
  - Create each evaluation window one-by-one.
  - Re-enter term/modality/assessment metadata and date ranges repeatedly.
  - Select the same template each time.
- This is tedious and error-prone, especially across multiple academic years.
- Client universities have workflows where:
  - Evaluations are conceptually “tied” to events like grade release, with predictable timing each term.
  - Evaluations often repeat on a fixed pattern (e.g. every finals period for the next N years).
- The current UI model (single-window-per-wizard-run) cannot express these multi-window or recurring scenarios efficiently.

### Target behavior

- Admins should be able to:
  - Configure an evaluation “assignment configuration” (or similar concept) that:
    - Binds one or more templates.
    - Declares one or more windows for those templates (specific terms and date ranges).
  - Optionally specify a simple recurring pattern that the system expands into concrete windows, without requiring manual duplication.
- At the same time:
  - The data model should still persist distinct evaluation period records.
  - The UI must keep windows visible and understandable (no hidden “magic” schedules).

### Proposed approach (conceptual)

We target a minimal, incremental capability first rather than a full scheduler:

1. **Multi-window configuration within the existing wizard**:
   - Extend the Assignment wizard to allow adding multiple windows in a single flow:
     - Step 1: Select template(s).
     - Step 2: For each selected template, manage a list of “planned windows”:
       - Each window has term, modality, assessment period, start/end.
       - Admin can add rows, edit, and delete rows.
     - Step 3: Confirmation step summarizing all windows and templates.
   - On confirm, create all listed windows in one backend call or transaction.

2. **Limited recurring rules as a follow-up** (design-only in this cluster):
   - It is valuable to recognize the future need for simple recurring patterns (e.g. “Repeat this finals window for the next N school years”), but:
     - In this cluster, multi-assignment will be implemented via explicit multi-window configuration only.
     - Recurring rules should be treated as a future enhancement that would pre-populate the multi-window list, not as functionality to be implemented now.
   - Even when recurrence is implemented later, the backend should persist explicit windows, not a separate cron-like schedule.

### Plan of change

Backend:

- Data model:
  - Continue to treat each evaluation period as a first-class row (`evaluation_periods`) with a single term/modality/assessment/interval and template link.
  - No new tables are required for the first iteration; groupings/schedules are implicit in the fact that multiple periods share the same template and pattern.
- API:
  - Add a bulk-create endpoint for windows (e.g. `POST /api/v1/evaluations/periods/batch`) that accepts:
    - An array of window inputs with term/modality/assessment/start/end/template_id.
    - The same validations as the single-create endpoint, applied per window, plus:
      - Cross-window checks inside the batch (no internal overlaps or domain violations).
    - Return per-row results (indexed or keyed) so the frontend can highlight specific rows that violate overlap or domain rules.
    - For domain uniqueness warnings (AY + semester + assessment_period), treat the combination as the unit of override: one override flag applies to all rows for that combination in the batch.
  - Continue to support the current single-window create endpoint, possibly implementing it as a thin wrapper around the batch logic.

Frontend:

- Assignment wizard:
  - Replace the single-window form with a “windows table” UI:
    - Columns: school year, semester, modality, assessment period, start datetime, end datetime.
    - Each row corresponds to a window to create, using the selected template.
    - Provide “Add window” and “Remove” controls.
  - For an MVP, require all windows in one run to use the same template:
    - If multi-template support is needed later, the design can be extended.
- Confirmation step:
  - Clearly list all windows that will be created with:
    - Human-readable labels (e.g. `AY 2025–2026 · 2nd Semester · Finals · Online`).
    - Date/time ranges.
  - Require a typed confirmation phrase or checkbox before submitting the batch.

### Acceptance criteria

- Admins can configure at least two windows for the same template in a single wizard run and have them created in one operation.
- Batch creation enforces the same overlap and domain rules as single creation (see Issue 3).
- Frontend visibly shows all to-be-created windows before confirmation, with correct labels.
- Backend rejects a batch if any window violates validation rules, and returns structured errors that the frontend can map to specific rows.
- Existing single-create flows either:
  - Continue to work unchanged, or
  - Are internally implemented via the batch endpoint with no regression in behavior.

---

## Issue 3 — Overlap Rules, Multiple Windows per Assessment Period, and Domain-aware Constraints

This issue merges two aspects:

- Date/time overlap rules (already mostly correct).
- Domain-aware rules about “how many evaluation windows per assessment period per term”, including the multiple-finals-in-one-term scenario.

### Current behavior (from QA)

- Overlap logic:
  - Clearly non-overlapping windows (different date ranges) are allowed.
  - Overlapping windows for the same AY, semester, modality, and assessment period are rejected with a clear error message (including nested overlaps).
  - Boundary-touching windows are allowed:
    - Example:
      - Window A: 2026-01-01 06:00 → 2026-01-31 23:59
      - Window B: 2026-01-31 23:59 → 2026-02-28 23:59
    - System allows B, treating the shared boundary as non-overlapping, which is desirable.
- Domain-aware gaps:
  - Multiple “finals” windows for the same AY + semester + modality are allowed as long as they do not overlap.
  - Example:
    - Window A: AY 2025–2026, 2nd Sem, Finals, Online, Jan 1–31 2026.
    - Window B: AY 2025–2026, 2nd Sem, Finals, Online, Feb 1–28 2026.
  - Both windows are accepted with no warning.
  - From a pure date perspective this is valid, but from a domain perspective it is non-standard:
    - Typical pattern in Philippine universities is at most one evaluation window per assessment period per semester (commonly midterms + finals).
  - There is no warning or confirmation dialog to flag that the admin is creating multiple finals windows in one term.

### Target behavior

- Preserve the current overlap semantics:
  - Non-overlapping windows (including boundary-touching) remain allowed.
  - Overlapping windows for the same AY + semester + modality + assessment period remain blocked.
- Add domain-aware constraints:
  - By default, treat more than one window per combination of:
    - AY,
    - semester,
    - assessment period
  - as exceptional rather than “just fine”.
- Provide an explicit override path:
  - Admins can deliberately create multiple windows for the same combination (for special cases), but only after:
    - Seeing a clear warning.
    - Explicitly confirming their intent.
- The domain rule should be configurable at the code level (e.g. via settings) but defaults to “warn + allow override”, not silent acceptance.

### Plan of change

Backend:

  - Assessment-period uniqueness check:
    - Before creating a new window, query for existing windows with:
      - Same `term_id` (which encodes AY + semester).
      - Same `assessment_period` (modality is intentionally not part of this uniqueness key).
  - If one or more existing windows are found:
    - If configuration is “hard block”:
      - Return a validation error (e.g. `MULTIPLE_ASSESSMENT_PERIOD_WINDOWS_NOT_ALLOWED`) with:
        - Existing windows summarized (labels + date ranges).
    - If configuration is “warn and allow override” (recommended default):
      - If the request does not carry an explicit override flag:
        - Return a validation error (e.g. `MULTIPLE_ASSESSMENT_PERIOD_WINDOWS_REQUIRES_CONFIRMATION`) with summary data.
      - If the request includes the override flag set to true:
        - Proceed with creation, provided all other validations (overlaps, term, modality) pass.
  - Persist minimal audit information for overrides:
    - For example, logs with `requestId`, admin ID, and a short reason if provided by the frontend.

Frontend:

- When creating a window:
  - On receiving a `MULTIPLE_ASSESSMENT_PERIOD_WINDOWS_REQUIRES_CONFIRMATION` error:
    - Show a modal dialog summarizing:
      - The existing windows for that AY + semester + assessment period (labels + date ranges).
      - A short explanation that multiple windows for the same period are atypical and may cause confusion.
    - Require explicit confirmation:
      - Either a typed phrase (e.g. “confirm multiple finals windows”), or
      - A checkbox plus brief note input.
    - If confirmed, re-submit the create request with the override flag set.
- UX copy should:
  - Emphasize that this is an exceptional case.
  - Avoid scary language that implies the system is broken.

### Acceptance criteria

- With the domain rule enabled:
  - Attempting to create a second “Finals” window for the same AY + semester (regardless of exact date range, assuming no overlaps) triggers:
    - A domain warning from the backend.
    - A confirmation modal on the frontend.
  - After the admin confirms, the second window can be created and is visible in the list, with no overlap errors.
- It remains impossible to create two overlapping windows for the same AY + semester + modality + assessment period; overlap validation still wins.
- Non-overlapping windows with different assessment periods (e.g. Prelim vs Finals) are allowed without warning.
- Automated tests cover:
  - Single window per term/period (happy path).
  - Second window for same term/period:
    - Backend returns the appropriate domain warning code.
    - Frontend shows the confirmation flow and succeeds on retry with override.
  - Overlap + multiple-period constraints working together.

---

## Issue 4 — Assessment Period Model Expansion (Prelim, Midterms, Semi-finals, Finals)

### Problem

- Current implementation only recognizes two assessment periods: Midterms and Finals.
- Many Philippine universities organize grades and evaluations around four major grading periods:
  - Prelim
  - Midterms
  - Semi-finals
  - Finals
- Different institutions align evaluations with different pairs or combinations of these periods (e.g. Prelim + Finals, Midterms + Finals, Semi-finals + Finals).
- Limiting the model to Midterms/Finals:
  - Reduces flexibility.
  - Makes domain validation less expressive.
  - Complicates future reporting and analysis.

### Target behavior

- Assessment periods should be modeled as a small, well-defined set of values at least including:
  - Prelim
  - Midterms
  - Semi-finals
  - Finals
- The model should:
  - Allow administrators to select any of these periods when creating windows.
  - Support future reporting/filtering by assessment period.
  - Integrate with domain rules in Issue 3 (uniqueness/warnings per AY + semester + assessment period).

### Plan of change

Backend:

- Schema:
  - If assessment period is modelled as an enum table:
    - Extend the table to include four rows: Prelim, Midterms, Semi-finals, Finals.
  - If it is currently a string/enum field:
    - Update allowed values accordingly.
  - Ensure that `evaluation_periods` references the assessment period in a normalized way (FK or constrained enum).
- Migrations:
  - Add/seed rows for the new assessment periods.
  - Ensure existing periods keep their current mapping (Midterms/Finals remain valid).
- Contracts and DTOs:
  - Update `assignments.yaml`, `PeriodCreateRequest`, and `PeriodSummary` to:
    - Accept and surface the extended assessment period values.
  - Update any validation schemas to reflect the new options.

Frontend:

- Form controls:
  - Expand the assessment period dropdown to include the four values.
  - Ensure labels match institutional language (e.g. “Prelim”, “Midterms”, “Semi-finals”, “Finals”).
- Display:
  - Show assessment period in:
    - Periods list (tags or part of the label).
    - Confirmation modals and summaries.
- Validation:
  - Ensure the form requires an assessment period selection and surfaces helpful error messages if missing.

### Acceptance criteria

- Admins can select any of the four assessment periods when creating or reviewing evaluation windows.
- Existing windows using Midterms/Finals remain valid and display correctly after the migration.
- Backend rejects assessment period values outside the supported set.
- Tests cover:
  - Creating windows for each assessment period.
  - Rendering correct labels on the frontend.
  - Backward compatibility with pre-existing data.

---

## Issue 5 — Editing Evaluation Windows and Template Versioning

### Problem

- Editing behavior:
  - Manual QA indicates that there is currently no effective way to edit an existing evaluation window in the UI:
    - Attempts to adjust start/end times or modality are not supported by the current frontend.
  - Editing templates that are assigned to future windows often fails with `409 Conflict`, even though the UI suggests edits should be allowed.
- Versioning gap:
  - There is no clearly defined lifecycle model for templates:
    - When evaluations are ongoing vs in the future vs in the past.
    - When templates are editable versus when a new version must be created.
  - Without this, template changes can:
    - Introduce inconsistencies between windows.
    - Confuse report interpretation (which template version applied to which window).

### Target behavior

- Evaluation windows:
  - Admins should be able to edit certain aspects of a window, subject to constraints:
    - Before the window opens: start/end times, modality, assessment period can be adjusted within validation rules.
    - After the window opens:
      - Editing may be restricted or require stronger confirmation, particularly if responses already exist.
  - Editing rules should be explicit and consistent.
- Templates:
  - The system should support a simple versioning model:
    - Templates are editable while no windows are using them (or only future windows exist and changes are acceptable).
    - Once a template has been used for a completed or active window, further changes create a new version.
  - Windows should reference a specific template version.

### Plan of change

Backend:

- Template versioning:
  - Introduce a version field or related table for templates:
    - E.g. `template_id` (logical identifier) + `version` (integer) + `template_version_id` (PK) referenced by windows.
  - On “edit template”:
    - If the template has no associated windows, or is associated only with future windows that have not started and have no responses:
      - Allow in-place edits to the existing template; all such future windows will automatically reflect the updated template.
    - If the template is associated with any current or past windows, or with windows that already have responses:
      - Create a new template version and keep all existing windows pinned to the previous version; only new windows can be configured to use the new version.
- Evaluation window editing:
  - Add `update_period` logic that:
    - Validates changes against overlap and domain rules.
    - Distinguishes between:
      - Windows that have not started and have no responses:
        - Allow edits to core fields (term, modality, assessment period, start/end) as long as all validations pass.
      - Windows that have started but have no responses:
        - Allow only edits to the end time (primarily to extend the window); treat term, modality, and assessment period as immutable once the window is live.
      - Windows that have one or more responses:
        - Treat core metadata (term, modality, assessment period, and template) as immutable; optionally allow extending the end time if business rules permit.
  - Define when `409 Conflict` is appropriate:
    - E.g. editing a window that has already started and has responses, or attempting to change term/modality/assessment period beyond the allowed rules, should be rejected with a structured error explaining why and advising admins to create new windows instead.

Frontend:

- Editing UI:
  - Enable an “Edit” action for windows in the Assignment list when editing is allowed.
  - Reuse the Assignment form with existing values pre-populated.
  - Disable or hide the edit action when editing is forbidden by backend rules, and show an explanatory tooltip or helper text.
- Template edit flows:
  - When editing a template that is used in windows:
    - Show a summary of which windows will be affected.
    - If a new version will be created (because the template is in use by current/past windows or windows with responses), make the consequences clear (existing windows keep the old version; new windows use the new version).

### Acceptance criteria

- Admins can successfully edit future windows (e.g. change end date) and see those updates in the list.
- Attempting to edit windows that have already started or completed either:
  - Is blocked with a clear, structured error explaining why, or
  - Follows a well-defined, documented rule (e.g. limited edits allowed before first response).
- Template edits affecting windows:
  - Either:
    - Update the existing template only when safe (no current/past windows rely on it), or
    - Create a new template version and keep existing windows pinned to the previous version.
- Tests cover:
  - Allowed vs disallowed window edits.
  - Template version behavior in relation to assignments.

---

## Issue 6 — Automated Tests Derived from Manual QA Scenarios

### Problem

- Many of the behaviors described above are currently only validated via manual QA.
- Without automated tests, future changes to:
  - Overlap logic,
  - Template eligibility,
  - Assessment period handling,
  - Editing/versioning rules,
  can easily introduce regressions.

### Target behavior

- All critical scenarios from the QA notes should be represented as backend and frontend tests.
- Tests should be written in a way that:
  - Mirrors the academic domain constraints.
  - Serves as living documentation for expected behavior.

### Plan of change

- Backend tests (`apps/backend/tests/api/test_evaluation_periods.py`):
  - Add tests for:
    - Non-overlapping, sequential windows with same AY/semester/assessment period (allowed).
    - Overlapping windows with same AY/semester/modality/assessment period (blocked).
    - Boundary-touching windows (allowed).
    - Second window for same AY/semester/assessment period:
      - Receives domain warning code when rule is enabled (using AY + semester + assessment_period as the uniqueness key, ignoring modality).
      - Succeeds when a combination-level override flag is provided.
  - Add tests for assessment period enumeration:
    - Creating windows for each of Prelim, Midterms, Semi-finals, Finals.
  - Add tests for template reuse:
    - Template remains eligible for non-overlapping windows.
    - Regression guard for “used once ⇒ hidden” bug.
  - Add tests for intended evaluator vs target audience compatibility:
    - Compatible evaluator/audience templates are fully eligible.
    - Incompatible combinations trigger the expected override/warning flow (backend code + frontend modal).
- Frontend tests (`apps/frontend/src/test/evaluations/assignment-page.test.tsx`):
  - Simulate:
    - Creating multiple windows in one wizard run (batch).
    - Handling domain warning → confirmation modal → override retry.
    - Editing allowed vs disallowed windows.
  - Confirm that the UI shows correct labels for AY/semester/assessment period/modality combinations.

### Acceptance criteria

- All critical manual QA scenarios described in this plan exist as automated tests.
- CI fails if:
  - Overlap rules change unintentionally.
  - Template reuse constraints regress.
  - Assessment period enumeration is altered incorrectly.
- Manual QA on the Evaluation Assignment page becomes primarily exploratory/UX-focused, not the only line of defense for correctness.

---

## Implementation Tasks (Checklist)

Backend:

- [ ] Implement template eligibility logic that respects overlap and domain rules (Issue 1 & 3).
- [ ] Add/extend endpoint(s) for fetching eligible templates for a proposed window configuration.
- [ ] Implement batch window creation endpoint and shared validation logic (Issue 2).
- [ ] Add domain-aware assessment-period uniqueness checks with override support (Issue 3).
- [ ] Expand assessment period model to Prelim/Midterms/Semi-finals/Finals and add migrations (Issue 4).
- [ ] Introduce or refine template versioning and evaluation window editing rules (Issue 5).
- [ ] Add backend tests for overlap rules, domain constraints, assessment periods, template reuse, and editing/versioning (Issue 6).

Frontend:

- [ ] Update Assignment wizard to support multiple windows for a template, with a clear summary step (Issue 2).
- [ ] Integrate with eligible-templates endpoint and remove any legacy client-side eligibility assumptions (Issue 1).
- [ ] Expand assessment period selector to four periods and update all displays (Issue 4).
- [ ] Implement domain-warning confirmation modal for multiple windows per AY/semester/assessment period (Issue 3).
- [ ] Add editing UI for evaluation windows and template version-aware edit flows (Issue 5).
- [ ] Add frontend tests for new flows and regressions (Issue 6).

Docs & QA:

- [ ] Update `plan-evaluation-assignment-window-and-term-metadata.md` to reference this plan for reuse/scheduling/versioning details.
- [ ] Capture updated manual QA notes under `docs/manual-qa/` once changes are implemented.
- [ ] Keep this plan in sync with any future adjustments to the evaluation lifecycle specs.
