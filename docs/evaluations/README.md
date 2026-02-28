# Evaluations — Period Metadata Cheatsheet

This note summarizes how evaluation periods are keyed and validated after the 006 faculty-evaluation updates.

## Current Branch Status (`eval-assignment-ui-cleanup`)

- Evaluation Assignment backend logic is intentionally disabled while the module is being rebuilt.
- The following endpoints remain reachable but currently return `501` with code `EVALUATION_ASSIGNMENT_DISABLED`:
  - `GET /api/v1/evaluations/periods`
  - `POST /api/v1/evaluations/periods`
  - `GET /api/v1/evaluations/periods/{periodId}`
  - `PATCH /api/v1/evaluations/periods/{periodId}`
  - `DELETE /api/v1/evaluations/periods/{periodId}`
  - `GET /api/v1/evaluations/periods/meta`
  - `GET /api/v1/evaluations/templates/{templateId}/usage`
- The Evaluation Assignment page and navigation entry remain visible in the frontend.
- Existing database schema/migrations for evaluation periods are intentionally unchanged in this phase.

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

## Period Windows and Confirmation

- The behavior below is historical reference from the previous implementation and is currently inactive while backend logic is disabled.
- Window limits are configurable in `app.core.config` (defaults: min 3 days, max 45 days, max lead 365 days). Backend `_validate_window` and frontend `validateForm()` enforce the same rules.
- Admins select an active school year, semester, and modality before scheduling; inactive years are hidden unless the manager filter switches to `Inactive` or `All`.
- The summary dialog shows the derived label (`AY YYYY - YYYY · Semester · Modality`) and requires typing `SCHEDULE` before locking templates.
- `GET /api/v1/evaluations/periods/meta` exposes the above limits so the frontend stays in sync even when ops changes env vars. Tests cover non-default configs.
- Date/time pickers always interpret entries as Philippine Standard Time (UTC+08:00). Helper copy beside the inputs and summary dialog reinforce this, and serialization converts the pseudo-local values to ISO UTC using a fixed +08 offset.
- Assessment-period selections are restricted to the configured allow-list (currently Midterms and Finals) at both schema and service layers. Attempts to submit `prelim`/`custom` payloads return `PERIOD_CONFIGURATION_INVALID`.
- `evaluation_periods.modality_id` no longer carries a server default; missing modality IDs fail validation rather than silently defaulting to Face-to-Face.
- `_ensure_no_overlaps` now selects conflicting slices with `FOR UPDATE` to avoid race conditions when two admins try to schedule identical term/modality/assessment windows concurrently.

Use this file as a quick reference when wiring future evaluator flows or documentation. For full requirements, see `specs/006-faculty-evaluation-flow/spec.md` and `contracts/assignments.yaml`.
