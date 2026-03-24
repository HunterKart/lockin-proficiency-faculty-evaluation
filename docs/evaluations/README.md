# Evaluations — Period Metadata Cheatsheet

This note summarizes how evaluation periods are keyed and validated after the 006 faculty-evaluation updates.

## Current Implementation Status

- Evaluation Assignment is live for one-off scheduling while later assignment-detail and lifecycle stories remain disabled.
- The following endpoints are implemented and currently serve normal responses:
  - `GET /api/v1/evaluations/periods`
  - `GET /api/v1/evaluations/periods/meta`
  - `POST /api/v1/evaluations/periods/validate`
  - `POST /api/v1/evaluations/periods`
  - `GET /api/v1/evaluations/templates/{templateId}/usage`
- The following endpoints currently return `501` with code `EVALUATION_ASSIGNMENT_DISABLED`:
  - `GET /api/v1/evaluations/periods/{periodId}`
  - `PATCH /api/v1/evaluations/periods/{periodId}`
  - `DELETE /api/v1/evaluations/periods/{periodId}`
- The Evaluation Assignment page and navigation entry remain visible in the frontend; one-off create, list, filtering, pagination, metadata reads, template-usage navigation, and pre-review validation use the active backend endpoints, while detail/edit/delete actions remain disabled for later stories.
- Existing database schema/migrations for evaluation periods now support the live one-off scheduling path.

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

Use this file as a quick reference when wiring future evaluator flows or documentation. For broader requirements, see `specs/006-faculty-evaluation-flow/spec.md`, and confirm any still-disabled behavior against current code before implementation.
