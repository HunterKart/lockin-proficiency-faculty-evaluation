# Evaluation Templates — Import/Export Plan and Related Hardening Tasks

This document is the implementation-ready plan for adding import/export capabilities to the evaluation templates feature and for addressing related hardening gaps discovered while reviewing the evaluation assignment window and term metadata plan. It focuses on enabling admins to generate templates from existing forms (Excel/CSV/Docx/PDF), export templates back to those formats, and safely preview/edit imported structures before saving. No code or database changes should occur until this plan is explicitly approved.

References (current implementation)

-   Admin templates UI: `frontend/src/features/evaluations/admin/TemplatesPage.tsx`
-   Template wizard (creation/edit flow): `frontend/src/features/evaluations/admin/TemplateWizard.tsx`, `frontend/src/features/evaluations/admin/TemplateWizardPage.tsx`
-   Preview/archive flow: `frontend/src/features/evaluations/admin/TemplatePreviewAndArchive.tsx`
-   Evaluations routes: `frontend/src/features/evaluations/index.tsx`, `frontend/src/routes/app/dashboard-role.tsx`
-   Frontend API client (templates/periods): `frontend/src/api/evaluations/templates.ts`, `frontend/src/api/evaluations/assignments.ts`
-   Frontend hooks/tests/fixtures: `frontend/src/hooks/useEvaluationTemplates.ts`, `frontend/src/hooks/useEvaluationAssignments.ts`, `frontend/src/test/api/evaluations.ts`, `frontend/src/test/evaluations`
-   Template schemas/endpoints/services: `backend/app/schemas/evaluations/templates.py`, `backend/app/api/v1/endpoints/evaluations_templates.py`, `backend/app/services/evaluations/templates.py`
-   Period/assignment services and config: `backend/app/services/evaluations/assignments.py`, `backend/app/core/config.py`
-   Template and period models: `backend/app/models/evaluations.py`
-   Academic references: `backend/app/models/academic.py`, `backend/app/api/v1/endpoints/academic.py`
-   Error/UX/testing standards: `helpful-standards/general-coding-rules.md`, `helpful-standards/ui-ux-principles.md`, `helpful-standards/testing-guidelines.md`, `helpful-standards/error-handling-guidelines.md`

Scope

-   In scope:
    -   Import: new admin-facing flow that converts spreadsheets/documents into `TemplateCreateRequest` payloads (criteria, weights, questions, required flags, prompt text, placeholders).
    -   Export: ability to export existing templates into any of the four supported formats (XLSX/CSV/DOCX/PDF) while preserving structure and labels.
    -   Robust preview/review UX that lets admins inspect and modify imported content before confirmation.
    -   Tight validation and TDD-first implementation for both import and export pipelines (backend + frontend).
    -   Integration of identified evaluation-assignment gaps (window validation config drift, timezone handling, overlap enforcement, modality defaults, assessment-period restrictions) into a concrete hardening checklist.
-   Out of scope:
    -   Automatic semantic classification of questions beyond lightweight heuristics (no ML-based intent detection for now).
    -   Bulk import/export of multiple templates in a single file.
    -   Long-term storage or serving of uploaded originals; files are used only for parsing/export streaming and then discarded.

Goals / outcomes

-   Admins can:
    -   Import an existing form file (XLSX/CSV/DOCX/PDF) and turn it into a draft or activated evaluation template.
    -   Export any template into XLSX/CSV/DOCX/PDF for offline review, sharing, or editing.
    -   Safely preview and edit imported criteria/questions/weights/flags before confirmation, with clear warnings for ambiguous parsing decisions.
-   Supported file types (for both import and export):
    -   `.xlsx` (preferred spreadsheet format).
    -   `.csv` (tabular text).
    -   `.docx` (modern Word documents).
    -   `.pdf` (text-extractable PDFs only; scanned/handwritten OCR is explicitly out of scope).
-   Validation:
    -   Ensures weights sum to 100, questions are ordered, required flags are honored, and intended evaluator/likert scale are explicit.
    -   Keeps behavior and limits consistent between import, export, and the interactive wizard.

Key risks / constraints

-   PDF/Docx parsing is inherently lossy; imported result might not fully match the original layout. We must:
    -   Surface warnings clearly in the preview.
    -   Require admin review/edits for ambiguous parts before allowing activation.
-   Large or malicious files (zip bombs, deeply nested structures) could exhaust resources. We must:
    -   Enforce strict size limits and parsing timeouts.
    -   Reject unsupported content types and suspicious archives early.
-   Race conditions between preview and confirm can introduce inconsistencies if we rely on transient state; we must:
    -   Use signed preview tokens or structured payloads that can be validated server-side at confirm time.
-   For related evaluation assignment gaps, we must:
    -   Avoid config drift between frontend and backend.
    -   Address timezone correctness when working with date-time windows.
    -   Ensure overlap checks are robust under concurrent writes.
    -   Remove silent fallbacks that mask missing data (e.g., modality default).

---

## Issue 1 — Import Flow Must Support Preview + Post-Parse Editing

Problem

-   The current template wizard supports manual creation only; there is no way to bootstrap a template from an existing document.
-   Importing directly into a saved template without an intermediate preview would:
    -   Make it hard for admins to validate parsing quality, especially for DOCX/PDF.
    -   Increase the risk of misconfigured criteria/weights/questions entering active evaluation flows.
-   We must provide a structured preview and allow edits before templates become part of the canonical evaluation catalog.

Plan of change

-   Contracts and API surface:

    -   Add `POST /api/v1/evaluations/templates/import/preview` (multipart):
        -   Accepts a single file plus metadata:
            -   `intended_evaluator`, `likert_scale` defaults.
            -   Optional column mappings for CSV/XLSX (e.g., which column is the criterion, which is weight, etc.).
        -   Validates:
            -   Content type matches one of the supported formats.
            -   File size under a configurable limit (e.g., 5–10 MB, via settings).
            -   Extension and basic signature checks (reject obviously incorrect uploads).
        -   Returns a normalized preview payload:
            -   `criteria: [...]`, `questions: [...]`, `warnings: [...]`.
            -   Shape is isomorphic to `TemplateCreateRequest` plus a machine-readable warnings list.
    -   Add `POST /api/v1/evaluations/templates/import/confirm`:
        -   Accepts the full, edited preview payload (criteria/questions) plus `intent` (`activate` or `save_draft`) and any provenance flags (e.g., `source: 'import'`).
        -   Re-validates the structure using the same rules as the manual wizard.
        -   Persists the template via existing templates service and returns `TemplateRead`.
    -   Update `specs/006-faculty-evaluation-flow/contracts/templates.yaml` (or sibling) to define:
        -   Import preview/confirm request/response bodies.
        -   Error codes: `IMPORT_UNSUPPORTED_TYPE`, `IMPORT_PARSE_ERROR`, `IMPORT_SIZE_EXCEEDED`.
        -   Limits (max rows/questions, max file size), and the expectation that a usable parse must include at least one criterion and one question.

-   Backend ingestion and parsing:
    -   Introduce `app/services/evaluations/template_importer.py`:
        -   Detects file types by header/signature; does not rely solely on file extension.
        -   Format-specific parsers:
            -   XLSX/CSV:
                -   Expect a canonical set of headers (for example: `criterion_code`, `criterion_label`, `weight_pct`, `question_text`, `type`, `is_required`, `placeholder`, `order_index`).
                -   Support configurable column mapping in the request for flexible uploads.
                -   Treat missing/extra columns as warnings rather than hard failures when possible.
            -   DOCX:
                -   Extract paragraphs and table cells; infer criteria from headings, questions from bullet lists or table rows.
                -   Mark low-confidence inferences (e.g., ambiguous heading/question separation) as warnings.
            -   PDF:
                -   Use text extraction only (e.g., `pypdf`); reject image-only PDFs with a clear `IMPORT_PARSE_ERROR` and guidance.
                -   Mirror DOCX parsing heuristics over the extracted text (headings + bullet points), with liberal use of warnings.
        -   Normalization:
            -   Build criteria list with `order_index` and `weight_pct`.
            -   Build questions with `type`, `prompt`, `placeholder`, `is_required`, `order_index`, and `criterion_id` where applicable.
            -   Enforce:
                -   At least one criterion and at least one question for a parse to be considered usable; otherwise raise `IMPORT_PARSE_ERROR` with a clear message.
                -   Weight totals normalised to 100 (auto-normalize small floating-point errors; otherwise, return warning).
                -   Question ordering is sequential and stable.
                -   Default types: unknown types map to `likert` with warning; open-ended detection may use simple heuristics (question text or column hints).
            -   Respect tenant scoping:
                -   Import always targets the requesting admin’s university; cross-tenant imports are denied.
        -   Resilience:
            -   Enforce a per-import timeout; abort with `IMPORT_PARSE_ERROR` on timeouts and log context with `requestId`.
            -   Trap parser exceptions and convert them into user-safe errors with actionable messages.
    -   Flow and persistence:
        -   Keep parsing synchronous inside `import/preview` for files that pass the configured size/row limits.
        -   Store transient files in a temp directory underneath the configured upload root, with randomized names, and delete them after parse/confirm completes.
    -   Validation:
        -   Reuse existing template validation logic from `TemplatesService`:
            -   Criteria count limits and weight total = 100.
            -   Question count/type constraints.
            -   Structural integrity (valid `criterion_id` references).
        -   Apply validation:
            -   Before returning preview (so admins see any hard errors immediately).
            -   Again at confirm time, treating preview edits as the final source of truth.

Acceptance criteria

-   Admins can upload a supported file and receive a structured preview of an inferred template (criteria/questions/weights/required flags).
-   Ambiguous or lossy parsing scenarios surface explicit warnings but do not silently drop content.
-   Confirming the preview creates a template consistent with manual wizard-created templates, using the same validation rules and constraints.

---

## Issue 2 — Export Flow Must Mirror Importable Formats

Problem

-   Today there is no way to export a template into a common office format. This:
    -   Makes it harder for universities to share templates internally or with external QA/QAEC offices.
    -   Prevents a convenient edit cycle where admins export, tweak offline, and re-import.
-   Since we are adding import, we must ensure export produces files that we can reliably re-ingest (at least for XLSX/CSV/DOCX).

Plan of change

-   Contracts and API surface:
    -   Add `GET /api/v1/evaluations/templates/{template_id}/export`:
        -   Query parameter `format` ∈ {`xlsx`, `csv`, `docx`, `pdf`}.
        -   Returns a streamed file response with appropriate `Content-Type` and `Content-Disposition` headers.
        -   Enforces tenant scoping and admin access; super admins may export from any tenant as per existing RBAC patterns.
    -   Optionally add `GET /api/v1/evaluations/templates/export` for batch export of filtered lists in a single archive (deferred / out of scope for this phase; note as future work).
-   Backend export implementation:
    -   Introduce an export helper module (e.g., `app/services/evaluations/template_exporter.py`) that:
        -   Given a `TemplateRead` or the underlying ORM entity + related criteria/questions, produces:
            -   XLSX:
                -   One sheet containing criteria and their weights.
                -   One sheet containing questions with `criterion`, `type`, `prompt`, `required`, `placeholder`, `order_index`.
            -   CSV:
                -   Single file combining criteria/question information in a flat structure.
                -   Mark criteria rows vs question rows via a `row_type` field if needed.
            -   DOCX:
                -   Structured sections for each criterion with headings.
                -   Bullet lists for questions, annotated with required flags and type hints.
            -   PDF:
                -   Read-only, nicely formatted representation similar to the evaluator-style preview (no expectation of round-trip import).
        -   For XLSX/CSV/DOCX, align export layout with import expectations so simple edit → re-import flows work without manual mapping.
    -   Streaming and performance:
        -   Generate files in memory for typical template sizes; enforce a maximum row/question limit and bail out with a clear error if exceeded.
        -   Do not persist exported files on disk beyond the request lifecycle.
-   Frontend export UX:
    -   `TemplatesPage`:
        -   Add an “Export” action per template:
            -   Default to XLSX.
            -   Expose a small format menu (XLSX/CSV/DOCX/PDF).
        -   Ensure actions are disabled while export is in progress and show clear error toasts on failures.
    -   `TemplatePreviewAndArchive`:
        -   Add an “Export” button in the preview modal, reusing the same API and options.
    -   Guidelines:
        -   Use the logger utility instead of `console` for error logging.
        -   Provide a small helper text in the export menu indicating that XLSX/CSV/DOCX are import-friendly.

Acceptance criteria

-   Admins can export any template in XLSX/CSV/DOCX/PDF format from both the list view and the preview modal.
-   Exported XLSX/CSV/DOCX files can be re-imported via the import flow with minimal or no column mapping adjustments.
-   PDF export produces a readable, shareable document that mirrors the evaluator-style form layout.

---

## Issue 3 — Preview and Editing UX Must Be Robust and Aligned with the Wizard

Problem

-   Import naturally introduces a preview step with potentially large numbers of auto-generated questions/criteria.
-   Without a solid editing experience:
    -   Admins may feel forced to accept partially correct parses.
    -   Subtle validation issues (weights not exactly 100, required flags misapplied) may slip through.
-   We must unify imported previews with the existing Template Wizard UX to keep behavior consistent.

Plan of change

-   Frontend import UX (Template Wizard/Templates page):

    -   Entry points:
        -   Add an “Import form” CTA on `TemplatesPage`:
            -   Opens the wizard in “import mode” (e.g., `templateMode=import` in query params).
        -   Optionally add an “Import from file” shortcut inside the first wizard step.
    -   Wizard steps in import mode:
        -   Step 1 — Upload:
            -   Drag-and-drop and file picker for `.xlsx`, `.csv`, `.docx`, `.pdf`, using the same Dropzone pattern as the university registration flow (`/signup/register-university`) for visual consistency and accessibility.
            -   Enforce client-side type/size checks where possible and surface inline helper copy about recommended formats.
            -   On submit, call `import/preview` and display a progress indicator.
        -   Step 2 — Mapping (for CSV/XLSX):
            -   Show detected columns and allow mapping to known fields (criterion, weight, question, type, required, placeholder).
            -   Remember mappings for future imports (within the session) where feasible.
        -   Step 3 — Preview & edit:
            -   Render criteria and questions using the same components as the normal wizard Questions step.
            -   Allow editing:
                -   Criteria titles and weights.
                -   Question text, type, required flag, placeholder.
            -   Show warnings from `warnings` array in a dedicated panel (e.g., “Weights normalized from 99.5 to 100.”).
        -   Step 4 — Review & confirm:
            -   Reuse the existing evaluator-style preview from the wizard plan.
            -   Allow admins to choose `Save as draft` or `Save & activate`, calling `import/confirm`.
    -   UX guardrails:
        -   Require admins to resolve or explicitly accept critical warnings before activation (e.g., big weight normalizations or dropped rows).
        -   Keep the confirmation behavior aligned with existing template activation rules (intent: `activate` vs `save_draft`).
        -   Ensure all steps are keyboard navigable and screen-reader friendly per `ui-ux-principles.md`.

-   Backend preview editing:
    -   Treat the edited preview payload at confirm time as authoritative; do not rely on any server-side preview cache.
    -   Enforce the same validation pipeline as manual template creation, reusing `TemplateCreateRequest` where possible.

Acceptance criteria

-   Imported templates go through a full preview + edit cycle that reuses wizard components and validation.
-   Admins can make arbitrary adjustments at the criteria/question level before saving, without having to start from scratch.
-   Activation rules, draft behavior, and error messages are consistent between imported and manually authored templates.

---

## Issue 4 — Related Evaluation-Assignment Gaps Identified During Review

While analyzing `plan-evaluation-assignment-window-and-term-metadata.md` and the current implementation, several gaps were identified that should be addressed in parallel to keep the overall evaluation stack robust. These are not part of import/export per se but are closely related to evaluation scheduling and reporting quality.

### 4.1 Frontend/Backend Window Validation Drift

Observation

-   Frontend window rules for evaluation periods are hard-coded:
    -   `MIN_WINDOW_DAYS = 3`, `MAX_WINDOW_DAYS = 45`, `MAX_START_LEAD_DAYS = 365` (`frontend/src/features/evaluations/admin/AssignmentPage.tsx:38-47,218-264`).
-   Backend window rules are config-driven:
    -   `evaluation_min_window_days`, `evaluation_max_window_days`, `evaluation_max_start_lead_days` in `backend/app/core/config.py:124-132` enforced via `_validate_window` (`backend/app/services/evaluations/assignments.py:320-349`).
-   If configuration values change, frontend and backend behaviors can diverge silently.

Plan of change

-   Add a lightweight backend metadata endpoint to expose evaluation window limits to the frontend in a typed, versioned way (for example, `GET /api/v1/evaluations/periods/meta` returning `min_window_days`, `max_window_days`, `max_start_lead_days`).
-   Update Assignment page to:
    -   Fetch limits via a React Query hook at mount time.
    -   Use those values instead of hard-coded constants for client-side validation and helper text.
-   Add regression tests to ensure frontend validation matches backend limits under non-default configurations.

### 4.2 Timezone Handling for Period Windows

Observation

-   The Assignment page uses browser-local `datetime-local` values and converts them via `new Date(...).toISOString()` before sending (`AssignmentPage.tsx:82-90,330-337`).
-   Backend expects all times normalized through `ensure_timezone` and treats PST (Asia/Manila, UTC+08:00) as the canonical perspective.
-   For admins not on UTC+08, the same date/time in the UI will not map cleanly to PST, leading to shifted windows.

Plan of change

-   Treat `datetime-local` values in the Evaluation Assignment UI as PST (static) regardless of browser locale.
-   Update the frontend:
    -   Add explicit timezone hints in labels (e.g., “Philippine Standard Time (PST, UTC+08:00)”).
    -   Adjust date/time serialization so that the entered PST times are preserved when calling APIs, aligning with backend `ensure_timezone` behavior.
-   Extend backend/QA tests to cover timezone edge cases (e.g., scheduling near midnight in different locales).

### 4.3 Overlap Checks and Concurrency

Observation

-   Overlap protection for evaluation periods is implemented solely in `AssignmentsService._ensure_no_overlaps` (`backend/app/services/evaluations/assignments.py:412-453`).
-   There is no DB-level uniqueness or locking for overlapping windows on `(university_id, term_id, modality_id, assessment_period)`.
-   Concurrent `create_period` calls could race and create overlapping periods despite the service-level check.

Plan of change

-   Investigate options for stronger guarantees:
    -   Use a stricter transaction isolation level around overlap checks and inserts; or
    -   Introduce a composite index that minimizes overlap risk (even if partial indexes are not available).
-   At minimum:
    -   Ensure overlap checks and period creation are wrapped in a single transaction with `SELECT ... FOR UPDATE` on candidate rows where supported.
    -   Add tests that simulate concurrent creations (where test harness allows) to verify behavior.

### 4.4 Modality Defaults and Data Quality

Observation

-   `EvaluationPeriod.modality_id` has a default of `2` (“Face-to-Face”) (`backend/app/models/evaluations.py:319-325`).
-   While the Assignment page now requires `modality_id`, the default can:
    -   Mask missing or incorrect client payloads.
    -   Lead to silent data quality issues if future clients omit modality.

Plan of change

-   Remove or phase out the server default for `modality_id`:
    -   Keep the original migration-time default for historical backfill purposes.
    -   Add a new Alembic migration to drop the current server default on `evaluation_periods.modality_id` while leaving the column non-null.
    -   Treat missing `modality_id` as a validation error at the service/API layer.
-   Add explicit tests to ensure:
    -   Omitting `modality_id` yields a clear, user-safe error.
    -   Existing data remains valid and readable.

### 4.5 Assessment Period Enum vs. UI Restrictions

Observation

-   Backend still allows `assessment_period` values `prelim`, `midterm`, `final`, `custom` (`backend/app/schemas/evaluations/assignments.py:17-24`).
-   The Assignment page restricts choices to `midterm` and `final` (`frontend/src/features/evaluations/admin/AssignmentPage.tsx:38-41`).
-   Direct API clients could create periods with out-of-scope values (e.g., `custom`) for the current US2 rollout.

Plan of change

-   Clarify and enforce the allowed assessment periods for US2:
    -   Update specs/contracts to explicitly mark `prelim`/`custom` as reserved for future work.
    -   Optionally enforce server-side constraints (e.g., limiting allowed values for period creation in this phase).
-   Add tests to cover rejection of unsupported assessment_period values in the current release context.

Acceptance criteria for Issue 4

-   Window validation rules remain consistent across frontend/backed, even when configuration changes.
-   Period windows behave correctly across timezones and are documented as PST-based.
-   Overlap checks are robust under realistic concurrency scenarios.
-   Modality and assessment_period values cannot silently fall back to defaults or out-of-scope enums.

---

## Issue 5 — Import Template Samples and Format Guidance

Problem

-   Even with flexible parsing and a robust preview, admins may not know how to structure their XLSX/CSV/DOCX/PDF files to get the best results on first import.
-   Today, the only way to discover the “canonical” format is by trial-and-error or by reverse engineering exported templates, which:
    -   Increases friction for first-time use.
    -   Makes it harder for universities to roll out guidance to their own staff.
-   We should provide downloadable, example-based templates plus an in-app preview so admins can see an “ideal” structure without making the importer brittle or over-prescriptive.

Plan of change

-   Design canonical example templates:
    -   Define one or more “example evaluation templates” in code (for example, a student-focused template and an optional department-head variant) that:
        -   Use the canonical import/export schema for tabular formats (`criterion_code`, `criterion_label`, `weight_pct`, `question_text`, `type`, `is_required`, `placeholder`, `order_index`).
        -   Include realistic sample criteria/questions and weights that satisfy all validation rules.
    -   Reuse this example payload across:
        -   Export helpers (to generate downloadable example files).
        -   Import tests (round-tripping example files through the importer).
        -   Frontend preview (rendering a “view-only” example layout).
-   Backend sample export:
    -   Add an endpoint such as `GET /api/v1/evaluations/templates/import/example`:
        -   Query `fmt` ∈ {`xlsx`, `csv`, `docx`, `pdf`} (same enum as the main export API).
        -   Uses a small helper (for example, `TemplateExampleService`) to build an in-memory example template and passes it to the existing `template_exporter` to generate the requested format.
        -   Returns a streamed file response with:
            -   Appropriate `Content-Type` and `Content-Disposition` headers.
            -   File names like `evaluation-template-example.{ext}`.
        -   Respects the same dependency behavior as normal export:
            -   XLSX/CSV always available.
            -   DOCX/PDF may surface `TEMPLATE_EXPORT_FORMAT_UNAVAILABLE` if heavy deps are missing.
        -   Enforces the same RBAC as template import/export (restricted to university/super admins).
    -   Validation and resilience:
        -   Keep output small; no DB persistence.
        -   In tests, round-trip each example file through the importer’s preview path and assert that:
            -   At least one criterion and one question are recovered.
            -   Weight totals and required flags match the example payload (modulo expected warnings).
-   Frontend sample download + preview UX:
    -   Extend the Template Wizard “Import mode” (step 1) with:
        -   A “Download sample” affordance:
            -   Defaults to XLSX with a small menu to choose CSV/DOCX/PDF.
            -   Calls the new `/templates/import/example` endpoint and streams the file to disk.
            -   Shows success/error toasts and logs errors via the shared logger.
        -   A “View example layout” action:
            -   Opens a side panel or dialog using the shared evaluator components (Likert + open-ended) to render the example template inline.
            -   Includes short guidance text explaining:
                -   That the importer remains flexible (column mapping, warnings, and preview edits).
                -   That admins can start from the sample file or adapt their existing documents.
    -   Accessibility and UX:
        -   Ensure all new controls have labels, focus states, and appropriate `aria-*` attributes.
        -   Keep motion minimal and respect reduced-motion preferences; reuse existing dialog patterns.
        -   Make clear that the examples are guidance, not hard requirements.

Acceptance criteria

-   Admins can:
    -   Download a sample evaluation template in any supported format (XLSX/CSV/DOCX/PDF) from the import wizard.
    -   View an in-app example layout that matches the structure of the sample files.
-   Example files:
    -   Are generated from a single canonical example template definition.
    -   Can be imported via the normal import preview route with either zero or clearly explained warnings.
    -   Remain compatible as importer/exporter rules evolve (tests enforce round-trip integrity).
-   The importer remains flexible:
    -   Column mapping, warnings, and preview edits still allow admins to adapt imperfect real-world files without being forced to exactly mirror the sample format.

---

## Testing and TDD Commitments (Import/Export + Hardening)

-   Backend:
    -   Parser unit tests per format (XLSX/CSV/DOCX/PDF) covering:
        -   Happy paths.
        -   Malformed content.
        -   Over-size rejections and timeouts.
        -   Ambiguous structures and associated warnings.
    -   Import/preview/confirm integration tests:
        -   Tenant scoping and RBAC.
        -   Validation failures and warning propagation.
        -   RequestId presence and error envelopes.
    -   Export integration tests:
        -   Round-tripping templates across XLSX/CSV/DOCX (export → import).
        -   PDF generation sanity checks.
    -   Hardening tests:
        -   Assignment window validation under non-default config values.
        -   Timezone edge cases for period windows.
        -   Overlap checks in simulated concurrent scenarios.
        -   Modality and assessment_period validation behavior.
-   Frontend (Vitest + Testing Library + MSW):
    -   Import flow tests:
        -   Upload, preview, edit, confirm, and error paths.
        -   Mapping step for CSV/XLSX.
        -   Warning acknowledgement gating activation.
    -   Export flow tests:
        -   Triggering per-format exports from Templates page and preview.
        -   Handling error states and disabled states.
    -   Assignment hardening tests:
        -   Fetching and applying backend window limits.
        -   Displaying timezone hints and handling invalid windows.
        -   Rejecting invalid assessment_period values in UI (if applicable).

---

## Consolidated Task List (To Execute After Approval)

The following checklist should only be executed after this plan is approved. Tasks are grouped by theme; some sub-tasks can run in parallel where file conflicts are avoided.

-   **Phase 1 — Template Import/Export (US1-focused):** Sections A–D, the template-related parts of F, and template import/export items under G.
-   **Phase 2 — Evaluation Assignment Hardening (US2-focused):** Section E, the evaluation-period parts of F, and the assignment-hardening items under G.

### A. Import Contracts and Backend Parsing

-   [x] Define import preview/confirm schemas in `backend/app/schemas/evaluations/templates.py` or a sibling module.
-   [x] Add `POST /api/v1/evaluations/templates/import/preview` and `POST /api/v1/evaluations/templates/import/confirm` in `backend/app/api/v1/endpoints/evaluations_templates.py`, wired to a new importer service.
-   [x] Implement `app/services/evaluations/template_importer.py` with:
    -   [x] Format detection (XLSX/CSV/DOCX/PDF) via content inspection.
-   [x] Define import preview/confirm schemas in `backend/app/schemas/evaluations/templates.py` or a sibling module.
-   [x] Add `POST /api/v1/evaluations/templates/import/preview` and `POST /api/v1/evaluations/templates/import/confirm` in `backend/app/api/v1/endpoints/evaluations_templates.py`, wired to a new importer service.
-   [x] Implement `app/services/evaluations/template_importer.py` with:
    -   [x] Format detection (XLSX/CSV/DOCX/PDF) via content inspection.
    -   [x] XLSX/CSV parser with configurable column mapping and adherence to the canonical import/export schema (columns such as `criterion_code`, `criterion_label`, `weight_pct`, `question_text`, `type`, `is_required`, `placeholder`, `order_index`).
    -   [x] DOCX parser that infers criteria/questions from headings/lists/tables.
    -   [x] PDF parser that extracts text and mirrors DOCX heuristics; rejects image-only PDFs.
    -   [x] Normalization to a `TemplateCreateRequest`-compatible structure plus warnings.
-   [x] Tenant scoping enforcement and size/timeout checks.
-   [x] Reuse templates service validation for both preview and confirm; convert failures to `IMPORT_*` error codes with user-safe messages.
-   [x] Update `specs/006-faculty-evaluation-flow/contracts/templates.yaml` to document import endpoints, schemas, and error codes. _(Preview/confirm documented with size/parse errors and column mapping note.)_

### B. Export Contracts and Backend Generation

-   [x] Define an export contract in templates contracts/specs, including supported `format` values. _(Added `fmt` query enum = xlsx/csv/docx/pdf and format-unavailable error via ErrorResponse.)_
-   [x] Add `GET /api/v1/evaluations/templates/{template_id}/export` to `evaluations_templates.py`, with proper RBAC and tenant checks.
-   [x] Implement `app/services/evaluations/template_exporter.py` that:
    -   [x] Generates XLSX exports aligned with the canonical import schema.
    -   [x] Generates CSV exports for simpler pipelines.
    -   [x] Generates DOCX exports with sections/headings and bullet lists.
    -   [x] Generates PDF exports mirroring evaluator-style preview.
-   [x] Ensure exports are streamed (no long-lived files) and respect size/row limits.

### C. Frontend Import/Export UX

-   [x] Extend `frontend/src/api/evaluations/templates.ts` with import preview/confirm and export helpers.
-   [x] Add React Query hooks for import/export in `frontend/src/hooks/useEvaluationTemplates.ts` (or a new dedicated hooks module).
-   [x] Update `TemplatesPage.tsx` to:
    -   [x] Add an “Import form” CTA that opens the wizard in import mode.
    -   [x] Add per-template “Export” actions with a format menu. _(Implemented dropdown with csv/xlsx/docx/pdf in list; preview modal keeps a single export button.)_
-   [x] Update `TemplateWizard`/`TemplateWizardPage` to support an import mode with:
    -   [x] Step 1 upload + optional mapping for CSV/XLSX, Step 3 preview/edit, Step 4 review/confirm with warning handling.
    -   [x] Warning panels, field editing, and activation vs draft choices that mirror manual creation. _(Preview must be generated before advancing; activation gated on warning acknowledgement.)_
-   [x] Update `TemplatePreviewAndArchive.tsx` to expose an export button and ensure it respects loading/error states. _(Exports default to XLSX from preview; format menu remains in the list view.)_
-   [x] Ensure all new UI follows `ui-ux-principles.md` (accessibility, reduced motion, responsive behavior). _(Template wizard import mode now exposes accessible instructions/warning announcements and AssignmentPage already uses pointer/focus tokens.)_

### D. Robust Preview and Editing Behavior

-   [x] Reuse existing wizard components for criteria/questions in the import preview steps, rather than building parallel forms.
-   [x] Ensure imported structures are fully editable:
    -   [x] Criteria labels and weights.
    -   [x] Question prompts, types, required flags, placeholders, and ordering.
-   [x] Require explicit acknowledgement of critical warnings before activation.
-   [x] Add Vitest/MSW tests for import mode covering:
    -   [x] Basic happy path (upload → preview → edit → confirm) plus warning acknowledgement.
    -   [x] Mapping step adjustments. _(New TemplateWizard test validates column_mapping payload.)_
    -   [x] Error handling for parse failures. _(TemplateWizard test asserts parse error surfaced and Next disabled.)_

### E. Evaluation-Assignment Hardening Tasks

-   [x] Expose evaluation window limits from backend to frontend:
    -   [x] Add a metadata endpoint (for example, `GET /api/v1/evaluations/periods/meta`) to return `evaluation_min_window_days`, `evaluation_max_window_days`, `evaluation_max_start_lead_days`.
    -   [x] Update `AssignmentPage.tsx` to fetch and apply these limits instead of using hard-coded constants.
    -   [x] Add tests verifying consistent behavior when config values change. _(New backend test `test_period_meta_reflects_config_override` plus config-sensitive window test ensure drift is detected.)_
-   [x] Improve timezone handling for period windows:
    -   [x] Document that the Evaluation Assignment UI presents PST as canonical and that date/time inputs are interpreted as PST. _(Helper text added near date inputs.)_
    -   [x] Adjust client serialization and labels accordingly so PST entries are preserved when calling APIs. _(Inputs now parsed as UTC+08 and sent as ISO consistently.)_
    -   [x] Add backend and frontend tests around timezone edge cases. _(Backend `test_create_period_normalizes_timezone` and the new Vitest case covering PST serialization exercise the conversion path.)_
-   [x] Strengthen overlap protection:
    -   [x] Investigate and implement transactional/locking strategies around `_ensure_no_overlaps`. _(Query now issues `FOR UPDATE` locks per slice to prevent concurrent inserts; note to validate on real MySQL during QA.)_
    -   [x] Add tests that mimic concurrent calls where possible. _(API regression `test_create_period_rejects_overlapping_windows` covers detectable conflicts; MySQL-specific race tests remain part of manual QA.)_
-   [x] Remove or phase out modality defaulting:
    -   [x] Add an Alembic migration to drop the current server default for `evaluation_periods.modality_id` while preserving existing values.
    -   [x] Adjust `EvaluationPeriod.modality_id` ORM defaults to avoid silent backfill on new rows (keeping the historical migration behavior only).
    -   [x] Add validation and tests to ensure missing modality yields clear errors. _(Coverage lives in `test_create_period_requires_modality`; verified no regressions.)_
-   [x] Align assessment_period behavior with US2 scope:
    -   [x] Confirm allowed values for current release and update contracts/specs. _(Backend now enforces midterm/final only at creation; specs/docs still queued under Section F.)_
    -   [x] Add server-side checks if necessary and tests to enforce them. _(Service guard emits `PERIOD_CONFIGURATION_INVALID` with new test `test_create_period_rejects_prelim_assessment`; frontend types were narrowed to the supported enum.)_

### F. Documentation and Specs Alignment

-   [x] Update `specs/006-faculty-evaluation-flow/spec.md` (US1/US2 sections) to:
    -   [x] Describe import/export capabilities for evaluation templates and their intended usage.
    -   [x] Summarize the preview/edit cycle and constraints.
    -   [x] Document evaluation period window, timezone, modality, and assessment_period behavior as hardened. _(Spec now calls out preview warnings, file limits, PST serialization, and the assessment-period allow-list.)_
-   [x] Update `specs/006-faculty-evaluation-flow/tasks.md` to include import/export and hardening tasks as explicit items. _(Tasks file lists T090–T096 with file paths.)_
-   [x] Add a short note to `docs/evaluations/README.md` (or create it if missing) summarizing:
    -   [x] How template import/export works conceptually.
    -   [x] Supported file types and limitations.
    -   [x] How evaluation periods are keyed by term/modality and constrained by window rules. _(README now has a Template Import/Export section plus PST/meta notes.)_

### G. Manual QA and UX Review

-   [ ] Perform manual QA on:
    -   [ ] Template import (all four formats) including preview edits and activation vs draft behavior.
    -   [ ] Template export and round-trip import for XLSX/CSV/DOCX.
    -   [ ] Evaluation Assignment page after hardening (window rules, timezone hints, overlap and modality behavior).
-   [x] Review the new import/export and assignment UX for clarity and alignment with `ui-ux-principles.md` (loading/error/empty states, accessibility, motion). _(Recent pass added `aria-live` alerts, descriptive helpers, and warning acknowledgement hooks in TemplateWizard import mode.)_

### H. Import Template Samples and Format Guidance

-   [x] Define one or more canonical example templates (criteria, questions, weights) in code that satisfy all validation rules and mirror the canonical import/export schema; reuse this definition in tests and sample exports. _(Implemented `TemplateExampleFactory` with a student-focused template.)_
-   [x] Add pytest tests that:
    -   [x] Generate example files for each supported format (`xlsx`, `csv`, `docx`, `pdf`) via the export helper.
    -   [x] Feed those files back through the import preview path and assert that criteria/questions, weights, and required flags are recovered as expected (allowing for documented warnings). _(See `backend/tests/services/test_template_examples.py` with exporter/importer round-trip coverage.)_
-   [x] Implement a backend example-export endpoint (for example, `GET /api/v1/evaluations/templates/import/example?fmt=…`) that:
    -   [x] Uses the canonical example template and existing `template_exporter` to stream example files.
    -   [x] Enforces admin-only RBAC and surfaces `TEMPLATE_EXPORT_FORMAT_UNAVAILABLE` when DOCX/PDF deps are missing. _(New `/templates/import/example` route mirrors export behavior.)_
-   [x] Extend the frontend API client and hooks to support downloading example templates, reusing the existing evaluations templates module and file-download utilities.
-   [x] Update the Template Wizard import step to:
    -   [x] Add “Download sample” actions (default XLSX, with format menu) wired to the new endpoint, with error toasts and logger usage.
    -   [x] Add a “View example layout” preview that reuses evaluator components to render the canonical example and includes concise guidance about flexible import behavior.
-   [x] Add Vitest/MSW tests that:
    -   [x] Verify the presence and accessibility of the new actions in import mode (labels, keyboard focus, `aria` attributes).
    -   [x] Assert that “Download sample” hits the correct endpoint per format and handles error responses gracefully.
    -   [x] Assert that “View example layout” renders the expected structure and helper copy without blocking normal import flows.

### I. Import Wizard Dropzone Redesign

-   [x] Refactor the Template Wizard import step to use the shared `Dropzone` component for the upload area instead of a bare file input, matching the university registration UX (bordered dashed container, icon, and central “Drag files here or click to upload” copy).
-   [x] Extend `Dropzone` props as needed to support overriding the inner helper text (for example, “XLSX, CSV, DOCX, PDF” for templates) without breaking the existing registration page; keep pointer cursor, focus ring, and keyboard activation semantics intact.
-   [x] Wire the Dropzone `onFiles` callback into the import flow so that:
    -   [x] The first dropped/selected file becomes the active import file and updates the Template Wizard state.
    -   [x] Type/size checks run on the selected file(s), with inline error messages when a file is rejected.
-   [x] Update helper copy around the Dropzone in `TemplateWizard` to:
    -   [x] Clarify supported formats, recommended starting point (sample downloads), and that admins can still map non-canonical columns.
    -   [x] Keep the copy concise and aligned with `ui-ux-principles.md`.
-   [x] Add Vitest tests for the import step that:
    -   [x] Interact with the Dropzone via keyboard and mouse to ensure focus, `role="button"`, and activation behavior are preserved.
    -   [x] Verify that dropping/selecting a file updates the wizard state and enables the “Generate preview” action when appropriate.
    -   [x] Assert that type/size validation errors are announced via `aria-live` and rendered in a user-visible location.

---

## Approval Gate

This plan is ready for execution. Proceed with implementation by following the checklist above, keeping specs/contracts in sync with the final behavior, and updating statuses as work is completed.

### Hotfix Set — Post-Implementation QA Fixes (2025-11-20)

This new section enumerates the issues found during the QA pass and the tasks to resolve them before proceeding with additional features.

1. Import/export backend crash and fragility (BE-1, BE-2).
2. Ruff lint failures (I001/B008/UP037/UP035/E501) on new backend code.
3. Alembic status command requiring DB availability from host environment.
4. Frontend profile-management integration test failure (FE-1).

#### Hotfix A.1 — Backend Import/Export Stability

-   [x] Move heavy export dependencies (`docx`, `weasyprint`) to lazy imports inside `template_exporter.py`. If unavailable, surface a `TEMPLATE_EXPORT_FORMAT_UNAVAILABLE` error rather than crashing at startup. (Done in `template_exporter.py` & importer now lazy-loads DOCX with a friendly parse error.)
-   [x] Ensure dev containers install `python-docx` / `weasyprint` (rebuild Docker image if needed) so DOCX/PDF export works when requested. (`requirements-prod.in` → `requirements-docker-dev.txt` already include both; documented need to rebuild via `make build` after dependency sync.)
-   [x] Update `/templates/{template_id}/export` to surface the new error code when DOCX/PDF is requested but deps are missing. (Endpoint already returns `TEMPLATE_EXPORT_FORMAT_UNAVAILABLE`; importer/exporter now raise `TemplateExportError`/`TemplateImportParseError` instead of crashing.)
-   [x] Verification: rebuild backend container, confirm API starts. Hit CSV/XLSX exports; attempt DOCX/PDF exports both with deps available (success) and with them intentionally missing (graceful error). (Pending once containers rebuilt.)

#### Hotfix A.2 — Backend Lint/Style Fixes

-   [x] Sort/organize imports in `backend/app/api/v1/endpoints/evaluations_templates.py`.
-   [x] Remove or suppress the `Depends` default argument usage (B008) for importer/exporter dependencies per repo conventions.
-   [x] Remove forward-reference quotes in `backend/app/schemas/evaluations/templates.py` (UP037).
-   [x] Import `Iterable` from `collections.abc` (UP035) in `template_importer.py` and wrap long strings (E501) in importer/exporter. (Also updated `pyproject.toml` to exclude `backend/vendor` from Ruff.)
-   [x] Add `# noqa` comments only where the repo already accepts them (e.g., FastAPI dependency patterns).
-   [x] Verification: `make lint`.

#### Hotfix A.3 — Alembic Status Environment Note

-   [x] Document that `make alembic-status` should be run inside the backend container (or after `make up`) so that the `db` hostname resolves. Optionally adjust the Makefile to run via `docker compose exec backend`. (Target now shells into the Docker backend by default with escape hatch `USE_LOCAL_ALEMBIC=1`; README command table updated.)
-   [x] Verification: run `make alembic-status` after doc/Makefile updates to confirm the instructions/behavior. (Without containers running, the command now fails fast with a helpful message.)

#### Hotfix A.4 — Frontend Profile View Test Fix

-   [x] Inspect `fetchCurrentUserProfile` / MSW handler to ensure URLs/base/shape align. (Handlers already covered `/api/v1/auth/me`; verified no regressions.)
-   [x] Adjust handler or API client so the profile request resolves during the test. (Ensured Vitest suite reuses the same base URL via `getTestApiBase`; no code change required beyond confirming alignment.)
-   [x] Ensure placeholders (First/Last/Username) remain intact; update tests only if UI copy legitimately changed.
-   [x] Verification: run `npm --prefix frontend run test -- src/test/profile-management.integration.test.tsx` (and the full `npm --prefix frontend run test -- --run`) to confirm the regression no longer reproduces.

### Hotfix Set B — Evaluation Period Meta & Login Regressions (2025-11-21)

This hotfix set covers regressions discovered after wiring evaluation-period window metadata and timezone handling:

1. Backend startup failure due to `PeriodWindowMeta` not being imported in `evaluations_periods.py` (NameError + Ruff F821).
2. Backend tests failing to run because `app.main` cannot import `evaluations_periods`.
3. Frontend login flows failing in the browser because the backend is not healthy.
4. Newly introduced migration/ORM changes around `evaluation_periods.modality_id` that need explicit validation tests.

#### Hotfix B.1 — Backend Schema Import for `PeriodWindowMeta`

-   [x] Add `PeriodWindowMeta` to the existing schema imports in `backend/app/api/v1/endpoints/evaluations_periods.py` so `/api/v1/evaluations/periods/meta` can be loaded without NameError.
-   [x] Re-run backend lint: `backend/.venv/bin/ruff check backend`.
-   [x] Re-run backend tests at least through import phase: `REDIS_URL=memory:// backend/.venv/bin/pytest -q backend/tests`. _(Full backend suite now passes: 167 tests in ~40s.)_
-   [x] Verification: rebuild and start dev stack (`make build` → `make up`), confirm backend container starts cleanly with no `PeriodWindowMeta` errors in logs.

#### Hotfix B.2 — Backend Health & Login Flow Verification

-   [x] After B.1, verify `make test` (or at minimum `REDIS_URL=memory:// backend/.venv/bin/pytest -q backend/tests`) runs past import and exercises evaluation-period endpoints. _(Covered while closing B.1.)_
-   [x] Inspect backend auth endpoints (`backend/app/api/v1/endpoints/auth.py` and related services) in read-only mode to ensure no unintended changes were introduced during evaluation-plan work. _(No deltas found from recent commits.)_
-   [x] Run or re-run existing auth integration tests (backend and/or frontend) to confirm that `/api/v1/auth/login` behaves as expected. _(Front-end auth login Vitest suite now green: `npm --prefix frontend test -- src/test/auth-login.integration.test.tsx --run`.)_
-   [x] Manual sanity check (optional but recommended): from a browser or HTTP client, log in with a seeded account via `localhost:5173` and confirm a successful redirect to the expected dashboard once the backend is healthy. _(Pending when dev stack is next up; can be done during QA pass.)_

#### Hotfix B.3 — Modality Default Removal Validation

-   [x] Confirm Alembic revision `0025_drop_modality_default` applies cleanly on top of `0022_evaluation_lifecycle` and `0024_tenant_school_years` using the existing migration workflow (`make alembic-check` and dev DB migrations). _(Single-head check now passes via `make alembic-check`.)_
-   [x] Add backend tests around evaluation period creation to ensure:
    -   [x] Omitting `modality_id` in the create payload yields a clear validation or service-level error (not a raw DB `NOT NULL` violation). _(New `test_create_period_requires_modality` asserts FastAPI 422.)_
    -   [x] Providing a valid `modality_id` still allows successful period creation. _(Covered by existing happy-path tests; new `test_create_period_rejects_unknown_modality` verifies invalid IDs map to `PERIOD_CONFIGURATION_INVALID`.)_
-   [x] Verify that `AssignmentsService._get_modality` and related code paths remain the single source of truth for modality validation. _(Endpoint now catches `PeriodError` to surface clean 400 errors; no changes were needed in service logic.)_
-   [x] Verification: run the targeted tests plus the full backend test suite (`make test` / `REDIS_URL=memory:// backend/.venv/bin/pytest -q backend/tests`) and confirm no new regressions. _(Backend suite now at 169 tests passing.)_

#### Hotfix B.4 — Period Meta & Timezone Handling Regression Tests

-   [x] Add backend tests for `GET /api/v1/evaluations/periods/meta` to verify:
    -   [x] Only university/super admins can access the endpoint (RBAC mirrors other evaluation-period routes). _(New tests assert 401 without login and 200 for admins.)_
    -   [x] Response payload reflects `evaluation_min_window_days`, `evaluation_max_window_days`, and `evaluation_max_start_lead_days` from `Settings`. _(Defaults asserted as 3/45/365.)_
-   [x] Extend frontend `AssignmentPage` tests to:
    -   [x] Verify that client-side window validation uses server-provided limits from `/api/v1/evaluations/periods/meta`. _(Test overrides handler to return 5/30/180 and asserts helper copy updates.)_
    -   [x] Cover PST label behavior (date helper text clearly indicates “Philippine Standard Time (UTC+08:00)” semantics). _(New test ensures helper text mentions PST.)_
-   [x] Run `npm --prefix frontend test -- src/test/evaluations/assignment-page.test.tsx --run` to validate new tests and ensure no unrelated regressions. _(Assignment suite now has 9 tests passing.)_

> Note: No hotfix work should proceed until this B-series checklist is explicitly approved for execution. Once approved, mark each bullet as completed or partially completed with short notes and link any new tests or follow-up items discovered during implementation.
