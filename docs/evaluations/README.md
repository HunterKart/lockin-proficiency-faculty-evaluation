# Evaluations — Assignment Scheduling Cheatsheet

This note summarizes how evaluation periods are keyed and validated after the 006 faculty-evaluation updates.

## Current Implementation Status

- Evaluation Assignment is live for one-off scheduling, multi-year assignment scheduling, assignment detail, pre-start edit, archive, restore, school-year management, and scheduler-backed lifecycle automation.
- The following endpoints are implemented and currently serve normal responses:
  - `GET /api/v1/evaluations/periods`
  - `GET /api/v1/evaluations/periods/meta`
  - `POST /api/v1/evaluations/periods/validate`
  - `POST /api/v1/evaluations/periods`
  - `GET /api/v1/evaluations/periods/{periodId}`
  - `PUT /api/v1/evaluations/periods/{periodId}`
  - `POST /api/v1/evaluations/periods/{periodId}/archive`
  - `POST /api/v1/evaluations/periods/{periodId}/restore`
  - `POST /api/v1/evaluations/periods/batch/validate`
  - `POST /api/v1/evaluations/periods/batch`
  - `GET /api/v1/evaluations/templates/{templateId}/usage`
  - `GET /api/v1/notifications`
  - `POST /api/v1/notifications/{notificationId}/acknowledge`
- Phase 7A is live:
  - scheduled assignments now enqueue lifecycle jobs on create, batch create, replace, archive, and restore
  - scheduler-backed workers now advance assignments from `scheduled -> active -> ended`
  - evaluator tasks are materialized at activation time from the shared eligibility rules
  - template lock/release state is recalculated from scheduled and active references during lifecycle changes
- Phase 7B is also live:
  - one-off create queues `scheduled` recipient notifications when notifications are enabled
  - scheduled pre-start replace queues `updated` recipient notifications when notifications are enabled
  - reminder delivery is scheduled per assignment period and backfills immediately when the reminder boundary is already past but the period is still pre-start
  - activation emits the `started` recipient notification from the lifecycle job after the period becomes `active`
  - the shared non-super-admin shell overlay now reads from the generic authenticated inbox and supports mark-as-read
  - recipients with `email: null` still receive in-app notifications even when email delivery is skipped
- The existing super-admin registration notification surface remains separate from the generic recipient inbox.
- The Evaluation Assignment page now supports:
  - one-off scheduling with the existing review flow
  - multi-year scheduling with fixed semester/assessment slots
  - assignment detail, pre-start edit, archive, and restore flows
  - school-year management inside the same workspace
  - one assignment table ordered by academic year, semester, and assessment period
- Multi-year scheduling creates ordinary `evaluation_periods` rows only; there is no separate recurring-plan resource or saved-plan workspace.

## Template Import / Export

- Supported formats: `.xlsx`, `.csv`, `.docx`, `.pdf`. XLSX/CSV follow the canonical column schema (`criterion_code`, `criterion_label`, `weight_pct`, `question_text`, `type`, `is_required`, `placeholder`, `order_index`). DOCX/PDF rely on heading/bullet heuristics and will emit warnings when parsing is ambiguous.
- Preview endpoint: `POST /api/v1/evaluations/templates/import/preview` (multipart) accepts a single file plus optional `column_mapping`, `intended_evaluator`, and `likert_scale`. Payload size is capped by `template_import_max_file_mb` (default 5 MB) and row count by `template_import_max_rows` (default 1000). Preview normalizes data to the template-create shape and returns `warnings: []` that the wizard now surfaces in Step 3.
- Confirmation endpoint: `POST /api/v1/evaluations/templates/import/confirm` takes the edited preview payload plus `intent` (`activate` or `save_draft`) and persists via the normal templates service. Critical warnings must be acknowledged before activation in the UI.
- Export endpoint: `GET /api/v1/evaluations/templates/{templateId}/export?fmt=xlsx|csv|docx|pdf` streams the requested format. XLSX/CSV/DOCX round-trip back into the importer; PDF mirrors the evaluator preview for sharing. DOCX/PDF rely on lazy deps (`python-docx`, `weasyprint`) and may return `TEMPLATE_EXPORT_FORMAT_UNAVAILABLE` if those packages are missing.

## Academic Terms

- School years and semesters live in `school_years` / `school_terms`. Every period references a concrete `school_terms.id`.
- Global/system years (seeded AY 2024–2025 and AY 2025–2026) remain read-only. Tenant-owned years carry `university_id` and `is_active`.
- Historical tenant years (`year_start <= current_year - 2`) are always inactive and cannot be reactivated. Present/future years (`year_start >= current_year - 1`) can be toggled via the School Year Manager.

## Modalities

- The `modalities` table stores canonical modality names (`Online`, `Face-to-Face`, `Hybrid`). Periods carry a required `modality_id`.
- Frontend selectors read from `/api/v1/academic/modalities` and surface the seeded labels.

## Current Read Metadata

- `GET /api/v1/evaluations/periods/meta` exposes the active backend scheduling metadata, including `server_now`, lead-time defaults, default clock values, minimum end offset, max window duration, and `template_availability` so the frontend can stay aligned with the server-owned rules.
- `template_availability` reports whether the university currently has any scheduling-eligible Evaluation Form templates, whether shared mode is available, whether separate mode is available, and the eligible counts for `shared`, `student`, and `department_head` templates.

## Current One-Off Scheduling Notes

- Scheduling defaults are configurable in `app.core.config` (defaults: start lead `2h`, future-date start clock `06:00`, end clock `23:59`, minimum end offset `3 days`, max window `365 days`).
- The one-off modal still uses cumulative progressive disclosure, but later sections now stay visible once the user has reached them. If the schedule becomes invalid later because of edits or live time drift, the modal keeps the entered values, shows inline guidance, and keeps review disabled instead of collapsing progress.
- `POST /api/v1/evaluations/periods/validate` is the non-mutating pre-review gate used by the composer. Overlap or eligibility failures keep the modal open and surface inline section feedback before the final review can open.
- Admins select an active school year, semester, and modality before scheduling; inactive years are hidden unless the manager filter switches to `Inactive` or `All`.
- The summary dialog shows the derived label (`AY YYYY - YYYY · Semester · Modality`) and requires typing `SCHEDULE` before locking templates. The confirmation input is cleared on open, close, and failed save attempts.
- Once the composer has unsaved inputs, closing the modal, switching Assignment views, following template-usage links, choosing `Import form` or `Create template` from the Evaluation Form recovery dialog, or leaving the page/browser now opens a discard-confirmation prompt instead of silently resetting the draft.
- Choosing `Open Evaluation Form` only opens the recovery dialog. The draft is discarded only if the admin confirms a guarded leave action; `Continue editing` returns to the composer with all entered values intact.
- Returning from the final review with `Back` is treated as an in-flow action rather than a discard path, so the current draft stays intact and no unsaved-changes prompt appears.
- Date/time pickers always interpret entries as Philippine Standard Time (UTC+08:00). Helper copy beside the inputs and summary dialog reinforce this, and serialization converts the pseudo-local values to ISO UTC using a fixed +08 offset.
- Scheduling defaults future-date starts to `06:00`, defaults same-day starts to at least `server_now + 2h`, unlocks both end controls as soon as a valid start exists, auto-fills the earliest allowed end boundary to `start date + 3 days @ 23:59`, and still caps the total assignment window at 365 days. On that earliest allowed end date, `11:59 PM` remains the only valid end time unless the admin chooses a later end date.
- The composer now tracks live time drift from `/periods/meta.server_now` plus elapsed client time, rounded to the minute, so same-day starts can become too soon while the modal is open without hiding later sections.
- If the university has zero scheduling-eligible templates, the composer blocks immediately instead of allowing the schedule flow to continue. The recovery action opens an Evaluation Form chooser so the admin can go directly to `import` or `create` template mode.
- Backend validation now also enforces template-mode availability before specific template IDs are pinned. Shared-mode unavailability returns `ASSIGNMENT_SHARED_TEMPLATE_UNAVAILABLE`; separate-mode gaps return `ASSIGNMENT_SEPARATE_TEMPLATES_UNAVAILABLE` with `missing_roles` metadata when only one evaluator role is missing.
- Assessment-period selections are restricted to the configured allow-list (currently Midterms and Finals) at both schema and service layers. Attempts to submit `prelim`/`custom` payloads return `PERIOD_CONFIGURATION_INVALID`.
- `evaluation_periods.modality_id` no longer carries a server default; missing modality IDs fail validation rather than silently defaulting to Face-to-Face.
- `_ensure_no_overlaps` now selects conflicting slices with `FOR UPDATE` to avoid race conditions when two admins try to schedule identical term/modality/assessment windows concurrently.

## Current Multi-Year Scheduling Notes

- Multi-year scheduling reuses one shared evaluation form template, one modality, one starting academic year, and one academic-year count.
- The only valid fixed slots are:
  - `1st Semester - Midterm`
  - `1st Semester - Final`
  - `2nd Semester - Midterm`
  - `2nd Semester - Final`
  - `Summer - Midterm`
  - `Summer - Final`
- A multi-year run normally enables 2 to 6 fixed slots. A 1-slot run is allowed only when it is filling an uncovered 1st Semester or 2nd Semester gap left by existing assignments across the selected span.
- Slot schedules are entered as first-year PST date-times using the same date/time picker components and validation tone as one-off scheduling.
- Semester/year anchoring is enforced:
  - `1st Semester` dates must fall in the starting calendar year of the selected academic year.
  - `2nd Semester` and `Summer` dates must fall in the ending calendar year.
- `POST /api/v1/evaluations/periods/batch/validate` drives the multi-year review step. The review dialog uses the same `Review Schedule` pattern as one-off mode and requires typing `SCHEDULE MULTIPLE` before save.
- Multi-year saves auto-create any missing future tenant school years needed for the covered academic-year range. Missing future years are not a blocker.
- Successful saves create only ordinary scheduled assignments. The generated rows appear immediately in the main Assignment table.

## Current Lifecycle Automation Notes

- The supported worker command is now `rq worker --with-scheduler email default`. Without scheduler support, timed Evaluation Assignment lifecycle jobs will not promote assignments to `active` or `ended`.
- Assignment creation, multi-year batch creation, pre-start replacement, archive, and restore all reconcile deterministic lifecycle jobs per assignment period.
- Activation creates evaluator tasks exactly once per unique eligibility match:
  - students: one task per unique student/faculty/subject combination from assignment-matching enrollments plus subject offerings
  - department heads: one task per unique department-head/faculty pair in the same home department, with `subject_id = NULL`
- Department-head task idempotency is enforced in the service layer; it does not rely only on the database uniqueness constraint because `subject_id` is nullable.
- Templates remain `assigned` while any scheduled or active assignment still references them, and return to `active` only after the final live reference is gone.

## Current Assigned-Template Rules

- The assigned-template refinement tracked in `docs/planning/plans/plan-evaluation-template-assigned-edit-and-selective-cascade.md` is now part of the current branch behavior.
- Template list/detail responses now expose backend-owned action-state fields:
  - `can_edit`
  - `can_archive`
  - `edit_lock_message`
  - `archive_lock_message`
- Assigned templates stay non-archivable while any linked assignment is still `scheduled` or `active`.
- Assigned templates remain editable only when every live linked assignment is still `scheduled` and outside the 30-minute action-lock window.
- While assigned, the template wizard keeps `intended_evaluator` locked and hides `Save as draft and exit`.
- Saving an eligible assigned-template edit creates a new immutable template version and opens a selective-cascade review dialog:
  - eligible scheduled assignments can be selected to adopt the new version
  - zero selected assignments maps to `keep_existing`
  - active or otherwise ineligible assignments stay pinned and show concise lock reasons
- Bulk template archive is now strict for the current selection:
  - mixed archivable and non-archivable selections keep Bulk archive visible but disabled
  - the batch no longer opens with skip semantics for ineligible templates

Use this file as a quick reference when wiring future evaluator flows or documentation. For broader requirements, see `specs/006-faculty-evaluation-flow/spec.md`, and confirm any still-disabled behavior against current code before implementation.
