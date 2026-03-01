# Evaluation Assignment Module Analysis

**Date:** March 2026
**Target Branch:** `eval-assignment-ui-cleanup` (or derived feature branches)
**Context:** Preparatory codebase analysis for restoring and completing the Evaluation Assignment module.

## 1. Module Purpose

The Evaluation Assignment module serves as the critical bridge in the faculty evaluation lifecycle. It allows University Admins to schedule "Evaluation Periods"—specific time windows tied to academic terms (School Year, Semester), assessment periods (e.g., Midterms, Finals), and teaching modalities (e.g., Online, Face-to-Face). During these scheduling actions, admins assign specific, active Evaluation Templates to evaluator roles (Students, Department Heads). This configuration dictates what forms evaluators will see on their dashboards when the window opens.

## 2. Current Implementation Status

The module is currently in a explicitly **disabled, read-only "mid-rewrite" state**, heavily skewed towards frontend UI enhancements with a gutted backend service layer.

### Frontend (UI/UX)
- **Status:** Mostly functional visually, but functionally disabled for writes.
- **Key Files:** 
  - `frontend/src/features/evaluations/admin/AssignmentPage.tsx`
  - `frontend/src/features/evaluations/admin/assignment-backend-disabled.ts`
- **Details:** The UI has been heavily polished recently. It includes a comprehensive `SummaryDialog` for scheduling, validation constraints on the forms, a shared search/filter toolbar, and new selectors for structured academic metadata (School Year, Semester, Modality). However, any attempt to create, edit, or delete an assignment routes through the `assignment-backend-disabled.ts` hook, which blocks the action and returns a mock disabled message (`ASSIGNMENT_BACKEND_DISABLED_MESSAGE`). Reading data (list view) successfully pulls from the backend.

### Backend (API & Services)
- **Status:** Read endpoints are active; write endpoints return `501 Not Implemented`. The underlying service logic is missing.
- **Key Files:** 
  - `backend/app/api/v1/endpoints/evaluations_periods.py`
- **Details:** 
  - `GET /periods` and `GET /periods/meta` are fully functional. They use `_serialize_period` to load relations from the new academic models.
  - `POST /periods`, `PATCH /periods/{id}`, `DELETE /periods/{id}`, and `GET /templates/{id}/usage` immediately return an `error_response` with the code `EVALUATION_ASSIGNMENT_DISABLED`.
  - **Commit History Note:** Commit `1ddad50` explicitly states "Remove old evaluation assignment backend and keep frontend preview." This confirms the `AssignmentsService` (presumably previously at `backend/app/services/evaluations/assignments.py`) was gutted to pave the way for a rewrite.

### Database (Schema & Models)
- **Status:** Intact and recently upgraded.
- **Key Files:** 
  - `backend/app/models/evaluations.py` (`EvaluationPeriod`, `EvaluationPeriodTemplate`, `EvaluationTemplate`)
  - `backend/app/models/academic.py` (`SchoolYear`, `SchoolTerm`, `Modality`)
- **Details:** The database schema is ready for the new implementation. The previous iteration of `EvaluationPeriod` used a free-text/bare-integer `term_id`. The current models have been successfully migrated to use proper foreign keys referencing `school_terms.id` (which links to `school_years`) and `modalities.id`.

## 3. Past State and Why It Changed

In the past, the Evaluation Assignment module worked end-to-end but lacked strict domain constraints and academic metadata integration. It allowed free-text term IDs, did not track modality, and had weak validation on window durations and template reuse. 

To support rigorous filtering, analytics, and Philippine-university domain constraints, a major architectural shift was planned (`plan-evaluation-assignment-window-and-term-metadata.md` and `plan-evaluation-cluster-4-assignment-reuse-scheduling-and-versioning.md`). The shift required:
1. Moving from generic text terms to strictly structured `SchoolYear`, `SchoolTerm`, and `Modality` foreign keys.
2. Implementing complex validation around overlapping periods and template eligibility.
3. Supporting multi-assignment batch creation.

To safely enact this, the engineering team retained the database models and the frontend UI, but **intentionally deleted the old backend service implementation** that relied on the legacy loose constraints, locking down the endpoints behind a `501 Not Implemented` barrier until the new service could be written.

## 4. Missing Pieces Required for Full Operation

To restore this module to a fully functional state according to the new specifications, the following must be implemented:

1. **Reconstruction of `AssignmentsService`:**
   - A new backend service layer must be built from scratch (or recovered and heavily modified) to handle period creation, updates, and cancellations.
   - **Validation Rules:** Must enforce configuration-driven limits (`evaluation_min_window_days`, `evaluation_max_window_days`, `evaluation_max_start_lead_days`).
   - **Overlap Protection:** Must enforce that no overlapping windows exist for the same `(university, term, assessment_period, modality)` slice.
   - **Domain Constraints:** Must warn and require an explicit override flag if attempting to create multiple periods for the exact same Assessment Period in the same term (e.g., two "Finals" windows).

2. **Template Eligibility & Versioning Logic:**
   - Logic to determine which templates can be selected. An active template used once *must remain eligible* for future, non-overlapping windows.
   - If a template is edited while assigned to an active/past window, the backend must support creating a new `EvaluationTemplateVersion` so historical data isn't mutated.

3. **Batch Creation API (Multi-assignment):**
   - Per the "Cluster 4" plan, an endpoint like `POST /api/v1/evaluations/periods/batch` is required so admins can configure a single template to apply across multiple windows in one action.

4. **Frontend Hook Re-wiring:**
   - Remove `assignment-backend-disabled.ts`.
   - Reconnect the `AssignmentPage.tsx` to actual API calls (`axios` or `useMutation` hooks) targeting the newly implemented backend routes.
   - Build out the frontend warning modals for domain overrides (e.g., "confirm multiple finals windows").

## 5. Important Code Paths and Data Flows

- **Read Flow (Currently Working):** 
  `GET /api/v1/evaluations/periods` -> `evaluations_periods.py:list_periods` -> SQLAlchemy `select(EvaluationPeriod)` with `selectinload` for `assignments`, `term.school_year`, and `modality` -> `_serialize_period()` -> Client UI.
- **Write Flow (To Be Built):** 
  `AssignmentPage.tsx` forms -> `POST /api/v1/evaluations/periods` -> `evaluations_periods.py:create_period` -> `AssignmentsService.create_period` (Missing) -> Validation against `SchoolTerm` and `Modality` catalogs -> Overlap Check -> Insert `EvaluationPeriod` -> Insert `EvaluationPeriodTemplate` -> Commit.

## 6. Relevant Tables and Relationships

- `school_years` (id, year_start, year_end, is_active)
  - 1:M with `school_terms`
- `school_terms` (id, school_year_id, semester)
  - 1:M with `evaluation_periods` via `term_id`
- `modalities` (id, name: Online/Face-to-Face/Hybrid)
  - 1:M with `evaluation_periods` via `modality_id`
- `evaluation_periods` (id, term_id, modality_id, assessment_period, start_at, end_at, state)
  - 1:M with `evaluation_period_templates` (The junction table linking the period to templates)
- `evaluation_period_templates` (period_id, template_id, evaluator_role)
  - M:1 with `evaluation_templates` (id, name, status, intended_evaluator)

## 7. Inconsistencies, Uncertainties, & Assumptions to Validate

- **Batch API Scope:** The UI currently seems heavily optimized for creating single assignments at a time (`AssignmentPage.tsx` Composer). The Cluster 4 plan dictates a "windows table" UI for batch creation. It must be validated whether the current branch actually implemented this frontend "windows table" or if the UI is still using a single-window creation flow.
- **Template Eligibility:** There is historical context indicating bugs where templates disappeared from selectors after being used once. When building the `GET /eligible-templates` endpoint, careful attention must be paid to ensuring eligibility only filters out templates that *overlap in time* or *violate domain constraints*, not templates that have simply been used before.
- **Assessment Periods:** The codebase still references `ASSESSMENT_LABELS` with `prelim`, `midterm`, `final`, `summer`, `custom`. The new specs state that the system should support Prelim, Midterms, Semi-finals, and Finals. The ENUMs in the database and Pydantic schemas will need to be explicitly checked and aligned with the "Cluster 4" plan.
