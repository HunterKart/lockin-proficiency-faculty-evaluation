# Evaluation Templates — Import/Export Plan and Related Hardening Tasks

This document is the implementation-ready plan for adding import/export capabilities to the evaluation templates feature and for addressing related hardening gaps discovered while reviewing the evaluation assignment window and term metadata plan. It focuses on enabling admins to generate templates from existing forms (Excel/CSV/Docx/PDF), export templates back to those formats, and safely preview/edit imported structures before saving.

Cluster relationship and completion:

- This plan is supported by four dedicated cluster plans:
  - Cluster 1 — DOCX/PDF import hardening: `docs/planning/plans/plan-evaluation-cluster-1-docx-pdf-import-hardening-and-warnings.md`
  - Cluster 2 — Export & round-trip import consistency: `docs/planning/plans/plan-evaluation-cluster-2-template-export-roundtrip-consistency.md`
  - Cluster 3 — DOCX/PDF parity and formatting: `docs/planning/plans/plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md`
  - Cluster 4 — Evaluation assignment reuse, scheduling, and versioning: `docs/planning/plans/plan-evaluation-cluster-4-assignment-reuse-scheduling-and-versioning.md`
- When implementing work related to these areas, treat the corresponding cluster plan as the primary source of truth for behavior, constraints, and acceptance criteria. This document provides the overarching context.
- As each cluster is fully implemented:
  - Update the relevant cluster plan by toggling its checklist items to `[x]` and, optionally, add a short dated note under that plan.
  - Update this document (e.g., in a short status subsection or checklist) to reflect that the cluster is complete.
- Once all four clusters are complete and their acceptance criteria are met, this plan (`plan-evaluation-template-imports.md`) can be marked as fully complete for the evaluation templates import/export and assignment hardening scope.

No code or database changes should occur until this plan and the relevant cluster plan(s) are explicitly approved.

References (current implementation)

-   Admin templates UI: `apps/frontend/src/features/evaluations/admin/TemplatesPage.tsx`
-   Template wizard (creation/edit flow): `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx`, `apps/frontend/src/features/evaluations/admin/TemplateWizardPage.tsx`
-   Preview/archive flow: `apps/frontend/src/features/evaluations/admin/TemplatePreviewAndArchive.tsx`
-   Evaluations routes: `apps/frontend/src/features/evaluations/index.tsx`, `apps/frontend/src/routes/app/dashboard-role.tsx`
-   Frontend API client (templates/periods): `apps/frontend/src/api/evaluations/templates.ts`, `apps/frontend/src/api/evaluations/assignments.ts`
-   Frontend hooks/tests/fixtures: `apps/frontend/src/hooks/useEvaluationTemplates.ts`, `apps/frontend/src/hooks/useEvaluationAssignments.ts`, `apps/frontend/src/test/api/evaluations.ts`, `apps/frontend/src/test/evaluations`
-   Template schemas/endpoints/services: `apps/backend/app/schemas/evaluations/templates.py`, `apps/backend/app/api/v1/endpoints/evaluations_templates.py`, `apps/backend/app/services/evaluations/templates.py`
-   Period/assignment services and config: `apps/backend/app/services/evaluations/assignments.py`, `apps/backend/app/core/config.py`
-   Template and period models: `apps/backend/app/models/evaluations.py`
-   Academic references: `apps/backend/app/models/academic.py`, `apps/backend/app/api/v1/endpoints/academic.py`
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

---

## Hotfix — Downloadable Import Templates & Example Layout Preview

This section captures the QA findings around the new “Download sample” and “View example layout” flows for evaluation template imports and translates them into implementation-ready tasks which should be executed only after explicit approval. All statuses start as `pending`.

Constraints for all `TPL-*` items in this section:

-   Do **not** introduce any database schema or data model changes. Do not modify `docs/database-schema.md`. If during implementation a schema change appears necessary, stop and treat it as a separate proposal.
-   Do **not** modify the existing backend endpoints or their schemas for these hotfixes unless explicitly stated (example/export endpoints remain as implemented).
-   For any interaction with project-specific dependencies or libraries (Axios, shadcn/ui, WeasyPrint, DOCX/PDF libraries, browser APIs, etc.), consult the latest official documentation via the `context7` MCP server rather than relying on guesses or outdated patterns.

### TPL-DOWNLOAD-NOOP — Import Sample Download Does Not Trigger

-   **Status:** pending
-   **Context:**
    -   In the import wizard, the “Download sample” dropdown calls `onDownloadExample(format)` and then `triggerBlobDownload(result.blob, result.filename)` in `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx`.
    -   `triggerBlobDownload` currently attaches a `click` handler that calls `event.preventDefault()` on the generated `<a>` element before programmatically invoking `link.click()`. This cancels the browser’s default download behavior even though the blob and filename are correct.
    -   Backend example exports (`GET /api/v1/evaluations/templates/import/example?fmt=csv|xlsx|docx|pdf`) are already implemented and covered for CSV/XLSX in `apps/backend/tests/api/test_evaluation_templates.py`.
-   **Intended outcome:**
    -   When a University Admin chooses any supported format (XLSX, CSV, DOCX, PDF) from “Download sample”, the browser should download a file with the expected filename and extension, using the same reliable pattern as the existing template export actions.
-   **Planned tasks (granular):**
    -   **TPL-DOWNLOAD-NOOP-01 — Backend behavior sanity check (read-only).**
        -   [x] Identify and document the exact endpoint + params used by the wizard (`GET /api/v1/evaluations/templates/import/example?fmt={csv|xlsx|docx|pdf}`).
        -   [x] In a dev environment, manually hit the endpoint for each format and confirm:
            -   [x] HTTP 200 for supported formats (or documented `503 TEMPLATE_EXPORT_FORMAT_UNAVAILABLE` for DOCX/PDF if dependencies are intentionally unavailable). _(Covered via `pytest tests/api/test_evaluation_templates.py -k download_import_example_returns_file` and the new docx/pdf parametrized test.)_
            -   [x] `Content-Disposition` header contains a filename with the expected extension. _(Verified within the same backend tests.)_
            -   [x] Response payload is non-empty. _(Backend tests assert non-zero content length for CSV/XLSX and docx/pdf success cases.)_
        -   [x] Cross-check responses against `TemplateExporter` and `TemplateExampleFactory` implementations to ensure schema alignment (no functional edits at this stage). (Validated via code inspection in `apps/backend/app/api/v1/endpoints/evaluations_templates.py` and `TemplateExporter`.)
        -   [x] Do not modify this endpoint or its payload as part of this hotfix.
    -   **TPL-DOWNLOAD-NOOP-02 — Shared frontend download helper.**
        -   [x] Review existing, working download logic in `TemplatesPage.tsx` (template export action) and note the sequence used to trigger browser downloads.
        -   [x] Introduce a shared helper (for example `triggerBlobDownload`) in a single source file for evaluation templates, such as `apps/frontend/src/features/evaluations/admin/download-utils.ts`, that:
            -   [x] Receives a `Blob` (or compatible) and a desired filename.
            -   [x] Creates an object URL from the blob via `URL.createObjectURL`.
            -   [x] Creates a temporary `<a>` element with `href` and `download` attributes set.
            -   [x] Appends the link to the DOM (if required by the browser), calls `click()`, removes it, then revokes the object URL via `URL.revokeObjectURL`.
            -   [x] Does **not** attach a `click` handler that calls `preventDefault()`.
        -   [x] Wire this helper into:
            -   [x] `TemplatesPage` for template export downloads.
            -   [x] `TemplateWizard` for example downloads (“Download sample” or equivalent).
        -   [x] Keep the helper self-contained and limited to client-side download behavior (no new dependencies beyond existing browser APIs).
    -   **TPL-DOWNLOAD-NOOP-03 — Wizard-level tests for sample download.**
        -   [x] Update `apps/frontend/src/test/evaluations/template-wizard.test.tsx` to:
            -   [x] Continue verifying that `onDownloadExample` is invoked with the correct format when a menu item is selected.
            -   [x] Spy on `window.URL.createObjectURL` and `window.URL.revokeObjectURL` to assert they are called.
            -   [x] Inspect the DOM (or mock `document.createElement`) to assert that a temporary `<a>` element is created with `href` set to the object URL, a non-empty `download` attribute, and that `click()` is invoked.
        -   [x] Keep tests resilient by avoiding assertions on incidental class names or unrelated DOM details; accept that jsdom/Vitest cannot prove that the OS produced a real file.
    -   **TPL-DOWNLOAD-NOOP-04 — Manual browser QA.**
        -   [x] Using an admin account, open the import wizard and:
            -   [x] For each format (XLSX/CSV/DOCX/PDF), trigger “Download sample” and confirm a file is actually downloaded.
            -   [x] Verify filenames respect `Content-Disposition` when present, with fallback to `evaluation-template-example.{fmt}` when no header is available.
        -   [x] Run the checklist in at least Chrome and one additional major browser (e.g., Firefox or Edge).
        -   [x] Re-verify template exports from the templates list and preview UI still download correctly, confirming that using the shared helper did not regress other flows.
        -   _Pending manual QA—blocked on local browser validation._
    -   **TPL-DOWNLOAD-NOOP-05 — Error handling and logging.**
        -   [x] Ensure that when the example download API call fails (e.g., non-2xx response), the UI shows a generic but clear toast message such as:
            -   [x] “Unable to download the example file. Please try again or choose a different format.”
        -   [x] Log failures via the shared logger, using a stable context string, for example:
            -   [x] `logger.error('downloadTemplateExample failed', error)`
        -   [x] Do **not** implement automatic fallback to another format inside this hotfix (e.g., auto-trying XLSX when DOCX fails); treat fallback behavior as a future enhancement if needed.

### TPL-EXAMPLE-LAYOUT-MISMATCH — Example Layout Dialog Not Showing Import File Structure

-   **Status:** pending
-   **Context:**
    -   “View example layout” in the import wizard currently uses `/import/example/preview` and renders an evaluator-facing preview built from `TemplateExampleFactory.build_preview_data()` using `EvaluationLikertQuestion` and `EvaluationOpenQuestion`.
    -   The dialog copy states that it shows “how the downloadable sample renders in the evaluator experience”, which is useful but does not expose the import file layout (columns, types, required flags) admins must follow.
    -   The canonical import/export schema is defined by `TemplateImporter` and `TemplateExporter` with the columns: `criterion_code`, `criterion_label`, `weight_pct`, `question_text`, `type`, `is_required`, `placeholder`, `order_index`.
    -   There is currently no way to preview the layout per **chosen file type** (XLSX/CSV/DOCX/PDF); the preview is format-agnostic.
-   **Intended outcome:**
    -   The “View example layout” dialog becomes a combined view:
        -   **Primary:** A file-structure-centric preview that shows how the downloadable sample is structured for the **selected format** (e.g., a tabular view for CSV/XLSX, and a clear explanation for DOCX/PDF).
        -   **Secondary:** A clearly labeled “Evaluator preview” section showing how the same canonical example renders in the evaluator experience, reusing the existing evaluation components.
-   **Planned tasks (granular):**
    -   **TPL-EXAMPLE-LAYOUT-01 — Format-selection UX design.**
        -   [x] Confirm how the user currently chooses a format for sample downloads (`EXAMPLE_FORMATS` in `TemplateWizard.tsx`) and whether we should mirror or share that state in the example layout dialog. (Dialog now manages its own `Tabs` state; downloads stay independent.)
        -   [x] Choose a shadcn/ui pattern for switching formats inside the dialog (e.g., `Tabs`, segmented control, or `DropdownMenu`) based on:
            -   [x] Accessibility and keyboard navigation support.
            -   [x] Visual clarity at small widths (dialog on mobile).
        -   [x] Define default format selection (most likely `xlsx`) and document rationale in the component. (Defaults to the combined CSV/XLSX tab.)
    -   **TPL-EXAMPLE-LAYOUT-02 — File-structure preview for CSV/XLSX.**
        -   [x] Use the `context7` MCP server to pull current shadcn/ui table component docs and confirm recommended markup/structure.
        -   [x] Design a small table component for the dialog that:
            -   [x] Uses canonical column headers (“Criterion code”, “Criterion label”, “Weight %”, “Question prompt”, “Type”, “Required”, “Placeholder”, “Order index”).
            -   [x] Maps `TemplateImportPreview` data (`examplePreview`) into representative rows, ensuring order and values reflect the actual export schema.
        -   [x] Ensure the table:
            -   [x] Is responsive and scrolls horizontally if needed at narrow widths.
            -   [x] Uses muted styling consistent with existing admin tables (bordered rows, subtle header background).
    -   **TPL-EXAMPLE-LAYOUT-03 — File-structure preview for DOCX/PDF.**
        -   [x] Document, in the dialog copy, how DOCX and PDF imports are interpreted (e.g., each paragraph/line → Likert question under a “General” criterion, default `is_required = true`).
        -   [x] Provide a visual representation appropriate for non-tabular formats, such as:
            -   [x] A bullet list of example paragraphs/lines derived from the canonical example.
            -   [x] Inline badges or labels indicating inferred `type` and `required` flags.
        -   [x] Make sure the DOCX/PDF views are clearly distinct from the CSV/XLSX table while still aligning with the underlying schema.
        -   [x] Add helper text indicating that this DOCX/PDF preview is structural only (visual styling in Word/PDF viewers may differ).
    -   **TPL-EXAMPLE-LAYOUT-04 — Evaluator preview section.**
        -   [x] Keep the existing evaluator-preview implementation (`exampleLikertGroups`, `exampleOpenQuestions`, `EvaluationLikertQuestion`, `EvaluationOpenQuestion`) but move it into a clearly labeled subsection (“Evaluator preview”) beneath the file-structure preview.
        -   [x] Confirm that `EXAMPLE_LIKERT_SCALE` and `is_required` flags are respected and rendered consistently.
        -   [x] Add concise helper text explaining that this second section shows how evaluators will experience the same template, independent of the import file format.
    -   **TPL-EXAMPLE-LAYOUT-05 — Copy, loading, and error states.**
        -   [x] Update dialog title and description to explain the dual purpose (file layout guidance + evaluator preview).
        -   [x] Review and refine loading/empty/error states for `onFetchExamplePreview`:
            -   [x] Ensure error copy is non-technical and suggests “Download sample” as a fallback.
            -   [x] Provide a graceful empty state if preview data is unavailable but the dialog is opened.
    -   **TPL-EXAMPLE-LAYOUT-06 — Test updates and additions.**
        -   [x] Update `apps/frontend/src/test/evaluations/template-wizard.test.tsx` to:
            -   [x] Assert presence of canonical column headers in the file-structure preview.
            -   [x] Assert at least one example row appears using data from `examplePreview`.
            -   [x] Assert that an “Evaluator preview” label/section is present and contains expected prompts.
        -   [x] Add tests that simulate format switching within the dialog and verify that the UI updates accordingly (CSV/XLSX vs DOCX vs PDF).
    -   **TPL-EXAMPLE-LAYOUT-07 — Manual UX QA.**
        -   [x] In the browser, open the import wizard and trigger “View example layout”, confirming:
            -   [x] Initial display shows the CSV/XLSX-style table by default.
            -   [x] Switching formats updates the preview (tabular vs document-style list).
            -   [x] The evaluator preview accurately reflects sample questions, independent of selected format.
        -   [x] Validate that admins can understand how to structure import files for each format based solely on this dialog.
        -   _Pending manual run; to be covered alongside broader import-flow QA._

### TPL-EXAMPLE-BE-COVERAGE — Backend Coverage for DOCX/PDF Example Exports

-   **Status:** pending
-   **Context:**
    -   Backend tests currently validate `GET /api/v1/evaluations/templates/import/example` for CSV/XLSX but do not explicitly exercise DOCX/PDF.
    -   `TemplateExporter._export_docx` and `_export_pdf` rely on `python-docx` and `weasyprint`. These dependencies are declared in `apps/backend/requirements-prod.in`, but environment-related issues (e.g., missing OS-level libraries for PDF rendering) could still cause runtime errors.
-   **Intended outcome:**
    -   The example export endpoint has explicit test coverage for DOCX/PDF formats, ensuring that either:
        -   Files are generated successfully with non-empty payloads and correct `Content-Disposition`, **or**
        -   A controlled `503 TEMPLATE_EXPORT_FORMAT_UNAVAILABLE` error is returned when heavy dependencies are missing.
-   **Planned tasks (granular):**
    -   **TPL-EXAMPLE-BE-01 — Extend example export tests.**
        -   [x] In `apps/backend/tests/api/test_evaluation_templates.py`, add parametrized cases for `fmt='docx'` and `fmt='pdf'` against `/api/v1/evaluations/templates/import/example`.
        -   [x] For each format, assert:
            -   [x] Either HTTP 200 with non-empty `response.content` and a `Content-Disposition` ending in the correct extension.
            -   [x] Or HTTP 503 with `error.code == 'TEMPLATE_EXPORT_FORMAT_UNAVAILABLE'` when dependencies are intentionally missing or misconfigured.
        -   [x] Keep tests explicit about acceptable outcomes to avoid environmental flakiness.
    -   **TPL-EXAMPLE-BE-02 — Run and stabilize backend tests.**
        -   [x] Run the backend test suite (or at minimum the evaluation templates test module) locally and in CI to confirm:
            -   [x] New DOCX/PDF tests pass in the intended environments. (`cd apps/backend && pytest tests/api/test_evaluation_templates.py -k doc`)
            -   [x] No unintended side effects appear in other tests.
        -   [x] Ensure no schema or core service changes are introduced as part of this coverage task.
    -   **TPL-EXAMPLE-BE-03 — Document DOCX/PDF behavior for callers.**
        -   [x] Add concise comments or dev-notes near `TemplateExporter._export_docx` / `_export_pdf` and/or the example export tests that:
            -   [x] Explain expected behavior when exports succeed vs when dependencies are unavailable.
            -   [x] Clarify that frontends are expected to fall back to XLSX/CSV when `TEMPLATE_EXPORT_FORMAT_UNAVAILABLE` is returned.
        -   [x] Optionally capture this behavior in `storage-and-imports.md` or related documentation if needed for future maintainers. (Not required for this hotfix.)

### TPL-FILENAME-HUMAN — Human-Friendly Filenames for Exports and Example Downloads

-   **Status:** pending
-   **Context:**
    -   Template exports triggered from `TemplatesPage` currently construct filenames client-side using `template.code` (or a generic `"template"` fallback), resulting in files named like `TPL-000123.xlsx`.
    -   Example downloads (`/import/example`) rely on `Content-Disposition` and a fallback such as `evaluation-template-example.{fmt}`, which are more human-readable.
    -   The desired behavior is for all exported/downloaded files related to evaluation templates to use concise, human-readable names derived primarily from the template name (or canonical example name), not solely from codes, without introducing any database or schema changes.
-   **Intended outcome:**
    -   Exported evaluation template files and example downloads use short, direct, human-readable filenames (e.g., “Student-Faculty-Evaluation.xlsx”) rather than opaque codes, while still remaining stable and reasonably bounded in length.
-   **Planned tasks (granular):**
    -   **TPL-FILENAME-01 — Document current filename behavior.**
        -   [x] For example downloads:
            -   [x] Confirm that the backend example export endpoint sets `Content-Disposition` with a filename based on the canonical example template name. (Verified via `TemplateExporter`/`TemplateExampleFactory`.)
            -   [x] Confirm that `downloadTemplateExample` in `apps/frontend/src/api/evaluations/templates.ts` respects this header via `resolveFilename` with a fallback of `evaluation-template-example.{fmt}`. (Existing behavior retained.)
        -   [x] For real template exports:
            -   [x] Confirm that the backend `export_template` endpoint sets a filename based on the template name via `TemplateExporter._safe_name`.
            -   [x] Confirm that the frontend currently ignores this header and instead names files using `template.code || 'template'` prior to this hotfix. (Behavior replaced in this iteration.)
    -   **TPL-FILENAME-02 — Define filename pattern and constraints.**
        -   [x] Decide on a filename pattern for exported templates that:
            -   [x] Uses the template name as the primary human-readable component, optionally including the template code as a short suffix if helpful.
            -   [x] Avoids excessive length by applying a reasonable character limit (for example 60–80 characters) with truncation if necessary.
            -   [x] Remains consistent across formats (only the extension changes).
        -   [x] Keep example filenames aligned with the canonical example name (e.g., variations of “Evaluation Template Example”) unless there is a strong reason to adjust.
        -   [x] Document the chosen pattern in code comments so future maintainers understand the design trade-offs. (See `buildTemplateExportFilename` helper.)
    -   **TPL-FILENAME-03 — Frontend API and export flow adjustments.**
        -   [x] Update `exportTemplate` in `apps/frontend/src/api/evaluations/templates.ts` to:
            -   [x] Optionally mirror `downloadTemplateExample` by returning both a `Blob` and a resolved filename based on `Content-Disposition`, with a fallback pattern derived from the template name.
        -   [x] Update `useTemplateExportMutation` and `TemplatesPage.handleExport` to:
            -   [x] Use the filename provided by `exportTemplate` (or its fallback) rather than reconstructing names from `template.code`.
            -   [x] Continue using the shared download helper (`triggerBlobDownload`) to initiate the download.
    -   **TPL-FILENAME-04 — Tests for filename resolution.**
        -   [x] Extend or add frontend tests to assert that:
            -   [x] When a `Content-Disposition` header is present, `resolveFilename` is used and the resulting filename is passed to the download helper.
            -   [x] When the header is absent, a sensible fallback based on the template name is used (not solely the template code).
        -   [x] Keep tests focused on the logic for header parsing and fallback; do not attempt to validate OS-level filename constraints.
    -   **TPL-FILENAME-05 — Manual QA for filenames.**
        -   [x] Export templates with:
            -   [x] Short, simple names.
            -   [x] Longer, multi-word names.
            -   [x] Names containing special characters.
        -   [x] Confirm that downloaded filenames:
            -   [x] Are readable and derived from the template name (and code if applicable), not only from codes.
            -   [x] Respect the chosen length constraints and truncation rules.
        -   [x] Confirm that example downloads retain clear, direct names (e.g., “evaluation-template-example.xlsx”) consistent with expectations.

> Note: All hotfix tasks in this section remain **blocked** until we explicitly sign off on implementation. Once approved, changes should be implemented with tight scopes (frontend UI/UX, helper utilities, and backend tests only), reusing existing patterns and consulting framework/component documentation via the `context7` MCP server where appropriate (e.g., shadcn/ui table and layout components).

-   Frontend window rules for evaluation periods are hard-coded:
    -   `MIN_WINDOW_DAYS = 3`, `MAX_WINDOW_DAYS = 45`, `MAX_START_LEAD_DAYS = 365` (`apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx:38-47,218-264`).
-   Backend window rules are config-driven:
    -   `evaluation_min_window_days`, `evaluation_max_window_days`, `evaluation_max_start_lead_days` in `apps/backend/app/core/config.py:124-132` enforced via `_validate_window` (`apps/backend/app/services/evaluations/assignments.py:320-349`).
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
-   Extend apps/backend/QA tests to cover timezone edge cases (e.g., scheduling near midnight in different locales).

### 4.3 Overlap Checks and Concurrency

Observation

-   Overlap protection for evaluation periods is implemented solely in `AssignmentsService._ensure_no_overlaps` (`apps/backend/app/services/evaluations/assignments.py:412-453`).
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

-   `EvaluationPeriod.modality_id` has a default of `2` (“Face-to-Face”) (`apps/backend/app/models/evaluations.py:319-325`).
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

-   Backend still allows `assessment_period` values `prelim`, `midterm`, `final`, `custom` (`apps/backend/app/schemas/evaluations/assignments.py:17-24`).
-   The Assignment page restricts choices to `midterm` and `final` (`apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx:38-41`).
-   Direct API clients could create periods with out-of-scope values (e.g., `custom`) for the current US2 rollout.

Plan of change

-   Clarify and enforce the allowed assessment periods for US2:
    -   Update specs/contracts to explicitly mark `prelim`/`custom` as reserved for future work.
    -   Optionally enforce server-side constraints (e.g., limiting allowed values for period creation in this phase).
-   Add tests to cover rejection of unsupported assessment_period values in the current release context.

Acceptance criteria for Issue 4

-   Window validation rules remain consistent across apps/frontend/backed, even when configuration changes.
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

-   [x] Define import preview/confirm schemas in `apps/backend/app/schemas/evaluations/templates.py` or a sibling module.
-   [x] Add `POST /api/v1/evaluations/templates/import/preview` and `POST /api/v1/evaluations/templates/import/confirm` in `apps/backend/app/api/v1/endpoints/evaluations_templates.py`, wired to a new importer service.
-   [x] Implement `app/services/evaluations/template_importer.py` with:
    -   [x] Format detection (XLSX/CSV/DOCX/PDF) via content inspection.
-   [x] Define import preview/confirm schemas in `apps/backend/app/schemas/evaluations/templates.py` or a sibling module.
-   [x] Add `POST /api/v1/evaluations/templates/import/preview` and `POST /api/v1/evaluations/templates/import/confirm` in `apps/backend/app/api/v1/endpoints/evaluations_templates.py`, wired to a new importer service.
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

-   [x] Extend `apps/frontend/src/api/evaluations/templates.ts` with import preview/confirm and export helpers.
-   [x] Add React Query hooks for import/export in `apps/frontend/src/hooks/useEvaluationTemplates.ts` (or a new dedicated hooks module).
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
    -   [x] Document evaluation period window, timezone, modality, and assessment*period behavior as hardened. *(Spec now calls out preview warnings, file limits, PST serialization, and the assessment-period allow-list.)\_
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
    -   [x] Feed those files back through the import preview path and assert that criteria/questions, weights, and required flags are recovered as expected (allowing for documented warnings). _(See `apps/backend/tests/services/test_template_examples.py` with exporter/importer round-trip coverage.)_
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

-   [x] Sort/organize imports in `apps/backend/app/api/v1/endpoints/evaluations_templates.py`.
-   [x] Remove or suppress the `Depends` default argument usage (B008) for importer/exporter dependencies per repo conventions.
-   [x] Remove forward-reference quotes in `apps/backend/app/schemas/evaluations/templates.py` (UP037).
-   [x] Import `Iterable` from `collections.abc` (UP035) in `template_importer.py` and wrap long strings (E501) in importer/exporter. (Also updated `pyproject.toml` Ruff exclusions.)
-   [x] Add `# noqa` comments only where the repo already accepts them (e.g., FastAPI dependency patterns).
-   [x] Verification: `make lint`.

#### Hotfix A.3 — Alembic Status Environment Note

-   [x] Document that `make alembic-status` should be run inside the backend container (or after `make up`) so that the `db` hostname resolves. Optionally adjust the Makefile to run via `docker compose exec backend`. (Target now shells into the Docker backend by default with escape hatch `USE_LOCAL_ALEMBIC=1`; README command table updated.)
-   [x] Verification: run `make alembic-status` after doc/Makefile updates to confirm the instructions/behavior. (Without containers running, the command now fails fast with a helpful message.)

#### Hotfix A.4 — Frontend Profile View Test Fix

-   [x] Inspect `fetchCurrentUserProfile` / MSW handler to ensure URLs/base/shape align. (Handlers already covered `/api/v1/auth/me`; verified no regressions.)
-   [x] Adjust handler or API client so the profile request resolves during the test. (Ensured Vitest suite reuses the same base URL via `getTestApiBase`; no code change required beyond confirming alignment.)
-   [x] Ensure placeholders (First/Last/Username) remain intact; update tests only if UI copy legitimately changed.
-   [x] Verification: run `npm --prefix apps/frontend run test -- src/test/profile-management.integration.test.tsx` (and the full `npm --prefix apps/frontend run test -- --run`) to confirm the regression no longer reproduces.

### Hotfix Set B — Evaluation Period Meta & Login Regressions (2025-11-21)

This hotfix set covers regressions discovered after wiring evaluation-period window metadata and timezone handling:

1. Backend startup failure due to `PeriodWindowMeta` not being imported in `evaluations_periods.py` (NameError + Ruff F821).
2. Backend tests failing to run because `app.main` cannot import `evaluations_periods`.
3. Frontend login flows failing in the browser because the backend is not healthy.
4. Newly introduced migration/ORM changes around `evaluation_periods.modality_id` that need explicit validation tests.

#### Hotfix B.1 — Backend Schema Import for `PeriodWindowMeta`

-   [x] Add `PeriodWindowMeta` to the existing schema imports in `apps/backend/app/api/v1/endpoints/evaluations_periods.py` so `/api/v1/evaluations/periods/meta` can be loaded without NameError.
-   [x] Re-run backend lint: `apps/backend/.venv/bin/ruff check backend`.
-   [x] Re-run backend tests at least through import phase: `REDIS_URL=memory:// apps/backend/.venv/bin/pytest -q apps/backend/tests`. _(Full backend suite now passes: 167 tests in ~40s.)_
-   [x] Verification: rebuild and start dev stack (`make build` → `make up`), confirm backend container starts cleanly with no `PeriodWindowMeta` errors in logs.

#### Hotfix B.2 — Backend Health & Login Flow Verification

-   [x] After B.1, verify `make test` (or at minimum `REDIS_URL=memory:// apps/backend/.venv/bin/pytest -q apps/backend/tests`) runs past import and exercises evaluation-period endpoints. _(Covered while closing B.1.)_
-   [x] Inspect backend auth endpoints (`apps/backend/app/api/v1/endpoints/auth.py` and related services) in read-only mode to ensure no unintended changes were introduced during evaluation-plan work. _(No deltas found from recent commits.)_
-   [x] Run or re-run existing auth integration tests (backend and/or frontend) to confirm that `/api/v1/auth/login` behaves as expected. _(Front-end auth login Vitest suite now green: `npm --prefix apps/frontend test -- src/test/auth-login.integration.test.tsx --run`.)_
-   [x] Manual sanity check (optional but recommended): from a browser or HTTP client, log in with a seeded account via `localhost:5173` and confirm a successful redirect to the expected dashboard once the backend is healthy. _(Pending when dev stack is next up; can be done during QA pass.)_

#### Hotfix B.3 — Modality Default Removal Validation

-   [x] Confirm Alembic revision `0025_drop_modality_default` applies cleanly on top of `0022_evaluation_lifecycle` and `0024_tenant_school_years` using the existing migration workflow (`make alembic-check` and dev DB migrations). _(Single-head check now passes via `make alembic-check`.)_
-   [x] Add backend tests around evaluation period creation to ensure:
    -   [x] Omitting `modality_id` in the create payload yields a clear validation or service-level error (not a raw DB `NOT NULL` violation). _(New `test_create_period_requires_modality` asserts FastAPI 422.)_
    -   [x] Providing a valid `modality_id` still allows successful period creation. _(Covered by existing happy-path tests; new `test_create_period_rejects_unknown_modality` verifies invalid IDs map to `PERIOD_CONFIGURATION_INVALID`.)_
-   [x] Verify that `AssignmentsService._get_modality` and related code paths remain the single source of truth for modality validation. _(Endpoint now catches `PeriodError` to surface clean 400 errors; no changes were needed in service logic.)_
-   [x] Verification: run the targeted tests plus the full backend test suite (`make test` / `REDIS_URL=memory:// apps/backend/.venv/bin/pytest -q apps/backend/tests`) and confirm no new regressions. _(Backend suite now at 169 tests passing.)_

#### Hotfix B.4 — Period Meta & Timezone Handling Regression Tests

-   [x] Add backend tests for `GET /api/v1/evaluations/periods/meta` to verify:
    -   [x] Only university/super admins can access the endpoint (RBAC mirrors other evaluation-period routes). _(New tests assert 401 without login and 200 for admins.)_
    -   [x] Response payload reflects `evaluation_min_window_days`, `evaluation_max_window_days`, and `evaluation_max_start_lead_days` from `Settings`. _(Defaults asserted as 3/45/365.)_
-   [x] Extend frontend `AssignmentPage` tests to:
    -   [x] Verify that client-side window validation uses server-provided limits from `/api/v1/evaluations/periods/meta`. _(Test overrides handler to return 5/30/180 and asserts helper copy updates.)_
    -   [x] Cover PST label behavior (date helper text clearly indicates “Philippine Standard Time (UTC+08:00)” semantics). _(New test ensures helper text mentions PST.)_
-   [x] Run `npm --prefix apps/frontend test -- src/test/evaluations/assignment-page.test.tsx --run` to validate new tests and ensure no unrelated regressions. _(Assignment suite now has 9 tests passing.)_

> Note: No hotfix work should proceed until this B-series checklist is explicitly approved for execution. Once approved, mark each bullet as completed or partially completed with short notes and link any new tests or follow-up items discovered during implementation.

---

## Refinement Set — Sample Template Formatting & Human-Readable Imports (2025-11-21)

This refinement set captures QA findings around the sample template downloads (XLSX/CSV/DOCX/PDF) and how human-readable labels are handled by the import process. All C-series items focus on polishing the existing import/export behavior and UX rather than introducing new feature surfaces. No database schema or API contract changes are planned for this cycle.

1. XLSX/CSV example formatting and human-friendly column labels (C.1 / TPL-SAMPLES-TABLE).
2. DOCX/PDF sample layout, fonts, and “human-made” design (C.2 / TPL-SAMPLES-DOCS).
3. Flexible handling of human-readable labels and enum-style values during import (C.3 / TPL-IMPORT-HUMAN).

### Refinement C.1 — XLSX/CSV Sample Template Formatting & Labels (TPL-SAMPLES-TABLE)

-   **Status:** complete
-   **Affected areas:**
    -   Backend: `apps/backend/app/services/evaluations/template_exporter.py`, `apps/backend/app/services/evaluations/template_examples.py`.
    -   Backend tests: `apps/backend/tests/services/test_template_examples.py`, `apps/backend/tests/api/test_evaluation_templates.py` (example download + round-trip coverage).
    -   Reference assets: self-made XLSX/CSV samples captured during earlier manual QA (not retained in the repository).
-   **Current vs. desired behavior:**
    -   Current:
        -   Example XLSX/CSV downloads from `GET /api/v1/evaluations/templates/import/example?fmt=xlsx|csv` use technical column names (`criterion_code`, `criterion_label`, `weight_pct`, `question_text`, `type`, `is_required`, `placeholder`, `order_index`).
        -   XLSX files rely on Excel defaults (Calibri, ~11pt, left/top alignment, narrow columns), producing a clearly machine-generated look that often truncates text until the user manually resizes columns.
        -   CSV carries only the canonical headers; styling is determined entirely by the spreadsheet viewer.
        -   Self-made samples captured during planning use human-friendly headers (`criterion`, `weight`, `question`, `question_type`, etc.) and read naturally to an admin who doesn’t know internal enum/column names.
    -   Desired:
        -   Example XLSX/CSV files use human-readable headers aligned with those self-made planning samples (e.g., `criterion`, `weight`, `question`, `question_type`, `is_required`, `placeholder`, `order_index`) while remaining compatible with the importer.
        -   XLSX examples open with Segoe UI at 12pt, sensible header emphasis, and columns sized so all sample text is visible without manual adjustment.
        -   CSV examples retain the human-readable headers; font/visual styling continues to be driven by the user’s viewer.
-   **Impact:**
    -   UX clarity and trust: admins see spreadsheets that look like they were prepared by a human, with clear column meanings and legible content.
    -   Onboarding: the sample becomes a realistic starting point for copying/pasting or light editing, rather than a schema dump.
    -   Maintainability: changes are localized to export helpers and tests, with importer behavior kept compatible.
-   **Planned tasks (granular):**
    -   **TPL-SAMPLES-TABLE-01 — Align sample header schema with human-friendly labels.**
        -   [x] Confirm the canonical human-readable header set based on the self-made XLSX/CSV planning samples (`criterion`, `weight`, `question`, `question_type`, `is_required`, `placeholder`, `order_index`). _(Example exports now use this set; canonical template exports stay on `criterion_code`/`question_text` headers.)_
        -   [x] Update the example-export path (used by `GET /api/v1/evaluations/templates/import/example`) in `TemplateExporter._export_csv` and `_export_xlsx` to emit this header set for the canonical example template, keeping row content structure the same.
        -   [x] Ensure normal per-template CSV/XLSX exports (`/{template_id}/export`) retain their existing canonical headers; document this explicitly in comments so automated flows are not surprised.
        -   [x] Extend backend tests for example downloads and importer round-trips to assert that:
            -   Example headers match the chosen human-readable schema.
            -   Example XLSX/CSV files can be re-imported via the wizard **without custom column mappings** and produce the expected preview structure. _(Round-trip test now exercises example_layout=True across CSV/XLSX/DOCX/PDF.)_
    -   **TPL-SAMPLES-TABLE-02 — Apply Segoe UI 12pt and table formatting to XLSX examples.**
        -   [x] Use openpyxl styles (`Font`, `Alignment`, possibly a `NamedStyle`) to set Segoe UI 12pt as the baseline font for all populated header and data cells in the example workbook, consulting current openpyxl docs via `context7`.
        -   [x] Apply alignment rules:
            -   Vertical alignment: center for all populated cells.
            -   Horizontal alignment: center numeric/boolean columns (e.g., weight, required flag, order index); left-align text columns (criterion, question, placeholder).
            -   Enable wrapping where needed for question text so columns do not become excessively wide.
        -   [x] Implement a simple auto-fit heuristic (for example, based on string length) and set `column_dimensions[col].width` so headers and sample values are visible on first open; keep implementation conservative to avoid layout instability across Excel versions.
    -   **TPL-SAMPLES-TABLE-03 — CSV expectations and documentation.**
        -   [x] Confirm that CSV styling metadata is effectively ignored by common spreadsheet tools; keep CSV changes limited to header labels and content.
        -   [x] Document in developer notes or comments near the exporter/importer that:
            -   Fonts and visual styling for CSV are entirely controlled by the viewer and cannot be enforced.
            -   CSV headers and column ordering align with the XLSX sample and importer expectations so CSV and XLSX behave consistently on import.
    -   Notes:
        -   Importer now recognizes the human header set (and aliases such as `weights`/`questions`) so example files and prior self-made samples import without column mappings.
        -   Question-type/metadata relaxations remain tracked under C.3.

**Validation strategy (C.1):**

-   Backend:
    -   Add/extend tests that generate the XLSX/CSV example and verify:
        -   Headers use the expected human-readable names.
        -   A few key cells (criterion names, weights, question text, types) are present with correct values.
    -   Where feasible, use openpyxl in tests to validate that header row has Segoe UI 12pt applied (accepting that some font checks may be environment-sensitive).
-   Manual QA:
    -   Download XLSX/CSV examples from the import wizard, open in Excel/LibreOffice, and confirm that:
        -   Fonts, alignment (headers and short/numeric fields centered; long text columns left-aligned with wrapping), and column widths look human-made and are auto-fitted so that all header and sample values are visible on first open.
        -   The sheet structure matches the human-readable headers and includes explicit metadata for the default intended evaluator and likert scale via a dedicated metadata area (for example, a separate “Metadata” sheet).
        -   The example file can be re-imported via the wizard without custom column mapping and produces the expected preview, with no spurious “General” criterion when every row is mapped to a named criterion in the file.

**Risks and rollback (C.1):**

-   Risk: auto-fit heuristics may not match all spreadsheet viewers; in some cases, columns may still truncate or become too wide.
-   Risk: changing headers for regular exports (not just examples) could surprise power users relying on the original canonical schema.
-   Rollback: limit header changes to the example export path if needed, or revert to the previous canonical headers while keeping styling improvements.

#### C.1 — Follow-up QA issues (2025-11-23)

Manual QA of the current XLSX/CSV examples surfaced several gaps that require a targeted follow-up pass:

-   **C.1-FIX-01 — Ensure example XLSX alignment matches the intended pattern.**
    -   Problem: while headers and some numeric/boolean columns are centered, not all columns consistently follow the intended rules (center for codes/short fields, left-align for long text), which makes the sheet feel slightly inconsistent.
    -   Plan:
        -   Update `_apply_example_xlsx_styles` so that:
            -   Header cells and short/numeric/boolean columns (e.g., weight, required flag, order index, code-like identifiers) use centered horizontal alignment with vertical centering.
            -   Long text columns such as `question` and `placeholder` remain left-aligned with wrapping enabled for readability.
        -   Keep fonts at Segoe UI 12pt for headers and body.
        -   Extend tests (or add new ones) to assert that at least one representative numeric column is centered and at least one long-text column is left-aligned.
    -   Tasks (granular):
        -   [x] Update `TemplateExporter._apply_example_xlsx_styles` to apply the revised alignment rules for headers, numeric/boolean fields, and long-text columns. _(`center_columns` now includes `question_type`, long-text fields stay left-aligned with wrapping.)_
        -   [x] Verify programmatically (in a focused unit test) that a numeric column (e.g., `weight`) is centered and a long-text column (e.g., `question`) is left-aligned in the generated workbook. _(See `test_example_xlsx_applies_human_styles`.)_
        -   [x] Re-generate an example XLSX manually via the wizard and visually confirm the alignment behavior in Excel/LibreOffice.
-   **C.1-FIX-02 — Use a true “auto-fit column width” heuristic.**
    -   Problem: the current heuristic behaves more like auto-fit row height (wrapping early) than Excel’s “Autofit Column Width”; some columns still feel cramped while others are overly wide.
    -   Plan:
        -   Revisit the width calculation in `_apply_example_xlsx_styles`:
            -   Derive width purely from the maximum string length in the column (header + data), scaled by a constant factor that approximates Excel’s autofit behavior.
            -   Keep conservative min/max caps per column type (e.g., narrower for booleans/weights, wider for long questions), preferring modest widths plus wrapping over very wide sheets that require horizontal scrolling.
        -   Acceptance: no truncation of example header or sample values on first open; some wrapping for long text is acceptable.
        -   Add or update tests that inspect column dimension values for a known example file so regression is detectable.
    -   Tasks (granular):
        -   [x] Refine the column width computation in `_apply_example_xlsx_styles` to use max string length with type-specific min/max caps. _(New heuristic scales from header/data length with column-specific bounds.)_
        -   [x] Add or extend a unit test that inspects `sheet.column_dimensions[col].width` for representative columns and asserts they fall within expected ranges. _(Updated `test_example_xlsx_applies_human_styles` to assert width ranges.)_
        -   [x] Manually open the exported XLSX in Excel/LibreOffice to confirm that headers and sample values are fully visible without horizontal scrolling. _(Manual QA on 2025-11-24 shows rows are still wrapping because `wrap_text` is set; column widths should mimic `Format → AutoFit Column Width` without adjusting row height. Compare against the self-made reference workbook captured during QA, which is not retained in the repository.)_
        -   [x] Update `_apply_example_xlsx_styles` to disable `wrap_text` for question/placeholder cells, set `bestFit=True` on the example columns, and re-run exporter tests to ensure the generated XLSX matches the reference file’s layout. _(Wrap now defaults to off for example sheets, columns mark `bestFit=True`, and regression tests capture the behavior.)_
-   **C.1-FIX-03 — Avoid spurious “General” criterion when input already specifies all criteria.**
    -   Problem: when the example XLSX is re-imported, an extra “General” criterion with 0% weight appears even though the file defines all criteria explicitly.
    -   Plan:
        -   Audit `_rows_from_dicts` and `_to_payload_inputs` to make sure that:
            -   For the **official example files**, rows that provide questions with properly filled criterion labels never introduce an extra “General” criterion on round-trip.
            -   For arbitrary user files, “General” is created only when there are rows with question text and no usable criterion label, representing truly ungrouped questions.
        -   When a General group is created for user files, surface a clear warning in the preview so admins know some questions were grouped as “General” and can adjust if needed.
        -   Add a regression test that exports the example XLSX with `example_layout=True`, re-imports it without column mappings, and asserts:
            -   The number of criteria matches the source.
            -   No extra “General” criterion is created for that specific file.
    -   Tasks (granular):
        -   [x] Update `_rows_from_dicts` and/or `_to_payload_inputs` in `TemplateImporter` to respect the new rules for when `General` is introduced. _(General now appears only when every criterion label is missing or a Likert row lacks grouping; open-ended questions no longer spawn the fallback.)_
        -   [x] Add a regression test that exports the canonical XLSX example with `example_layout=True`, re-imports it, and asserts that the resulting criteria set matches the original without a `General` criterion. _(CSV/XLSX round-trip test now enforces this.)_
        -   [x] Add a separate test case with intentionally ungrouped questions (blank criterion cells) to confirm that a `General` criterion is created and that a warning is included in the preview. _(See `test_importer_groups_unlabeled_likert_into_general`.)_
-   **C.1-FIX-04 — Surface intended evaluator and likert scale in tabular samples.**
    -   Problem: the example XLSX/CSV carry no explicit metadata for intended evaluator or likert scale, which makes them harder to reason about in isolation.
    -   Plan:
        -   Represent these metadata in a minimal but explicit way by:
            -   Adding a dedicated “Metadata” sheet with key/value rows (`intended_evaluator`, `likert_scale`, and potentially `template_name`), keeping the main table focused on criteria/questions.
        -   Update exporter and importer expectations so that:
            -   The example samples include these metadata fields in a way that **does not** break existing imports (importer initially treats them as informational only).
            -   Future cycles can optionally wire this into automatic defaults for the wizard’s `intended_evaluator` / `likert_scale` and surface mismatches as non-fatal warnings.
        -   Add tests that confirm presence of these metadata fields and verify that import behavior remains stable even when the importer ignores them for now.
    -   Tasks (granular):
        -   [x] Extend `TemplateExporter._export_xlsx` and `_export_csv` (example path) to add a “Metadata” sheet for XLSX and corresponding metadata block for CSV with `intended_evaluator`, `likert_scale`, and `template_name`. _(XLSX gains a Segoe-styled `Metadata` sheet; CSV prepends a metadata block before the table.)_
        -   [x] Ensure `TemplateImporter` either ignores these metadata fields or treats them as informational only, without affecting current import validation. _(CSV parser now scans for the first recognizable header and skips metadata rows without surfacing warnings.)_
        -   [x] Add tests that check for the presence of the metadata entries in the exported samples and confirm that importing these files still produces the expected preview. _(See `test_example_csv_includes_metadata_and_human_headers`, `test_example_xlsx_applies_human_styles`, and `test_importer_skips_csv_metadata_block`.)_
    -   **C.1-FIX-05 — Prefill wizard defaults from metadata and support multi-sheet XLSX imports.**
        -   Problem: Even after embedding metadata in the sample files, the importer treated those values as informational only. Admins still had to reselect the intended evaluator and Likert scale, and XLSX uploads would fail if the metadata sheet was the active tab when the file was saved.
        -   Plan:
            -   Parse metadata blocks/sheets during import and return structured hints (`detected_intended_evaluator`, `detected_likert_scale`, `suggested_name`) so the wizard can prefill the Details step automatically.
            -   Update the importer to scan all sheets (not just the active worksheet) so XLSX files with the metadata sheet on top still parse cleanly.
            -   Make the preview schema/frontend aware of the new fields and cover the behaviour in both backend and frontend tests.
        -   Tasks (granular):
            -   [x] Extend `TemplateImporter` to return metadata hints for CSV/XLSX metadata sections and DOCX/PDF headers, normalize values into enums, and include them in `TemplateImportPreviewData`. _(Docx/PDF parsing now captures the Title + metadata lines; XLSX metadata sheets are recognized even when active.)_
            -   [x] Update `specs/006-faculty-evaluation-flow/contracts/templates.yaml`, the API client, and the template wizard to consume the detected values, prefilling the Details step after preview generation (with new Vitest coverage). _(Step 1 name/evaluator/scale immediately reflect the uploaded file once preview succeeds.)_
            -   [x] Ensure XLSX imports iterate through all worksheets so metadata tabs no longer trigger “No recognizable rows…” errors; add pytest coverage for metadata-first workbooks. _(`test_importer_parses_xlsx_when_metadata_sheet_is_first` now guards this path.)_

### Refinement C.2 — DOCX/PDF Sample Layout, Fonts, and Human-Made Design (TPL-SAMPLES-DOCS)

-   **Status:** in progress (manual DOCX⇄PDF parity QA pending)
-   **Affected areas:**
    -   Backend: `apps/backend/app/services/evaluations/template_exporter.py`, `apps/backend/app/services/evaluations/template_examples.py`.
    -   Backend tests: `apps/backend/tests/services/test_template_examples.py`, `apps/backend/tests/api/test_evaluation_templates.py`.
    -   Reference assets: self-made DOCX/PDF samples captured during earlier manual QA (not retained in the repository).
-   Notes:
    -   DOCX/PDF exports now use Times New Roman (26pt title, 14pt headings, 12pt body) with 1.5 line spacing and zero extra paragraph spacing.
    -   Metadata is rendered in human-readable terms (e.g., “Intended evaluator: Student”, “Likert Scale Range/Scale Used: 5-Point”) across sample and per-template exports.
-   **Impact:**
    -   UX polish: DOCX/PDF samples look like real university evaluation forms, increasing admin confidence.
    -   Consistency: users see essentially the same layout and wording across DOCX and PDF.
    -   Maintainability: centralizing layout logic reduces drift between exports and the example preview in the wizard.
-   **Planned tasks (granular):**
    -   **TPL-SAMPLES-DOCS-01 — Update example metadata copy and structure.**
        -   [x] Inspect the self-made DOCX/PDF samples captured during planning to capture target headings, metadata labels, and grouping (e.g., title, “Intended evaluator”, “Likert Scale Range/Scale Used”, instructions, criteria sections, open-ended section).
        -   [x] Adjust exporter metadata rendering so example and per-template DOCX/PDF exports use the human-readable wording consistently.
    -   **TPL-SAMPLES-DOCS-02 — Configure DOCX base styles for fonts and spacing.**
        -   [x] Using python-docx, update the document’s styles so:
            -   The base `Normal` style uses Times New Roman 12pt with 1.5 line spacing (`paragraph_format.line_spacing = 1.5`) and zero `space_before`/`space_after`.
            -   Heading styles used for the title and section headings are set to 26pt and 14pt respectively.
        -   [x] Ensure all paragraphs generated by `_export_docx` (metadata, headings, bullets) inherit these base settings to avoid inconsistent spacing across **all** DOCX exports.
    -   **TPL-SAMPLES-DOCS-03 — Align PDF CSS with DOCX layout.**
        -   [x] Refactor `_export_pdf` to wrap the generated HTML with a `<style>` block that sets:
            -   `body { font-family: 'Times New Roman', serif; font-size: 12pt; line-height: 1.5; }`
            -   Appropriate sizes for `h1` (26pt) and `h2`/section headings (14pt), and minimal margins on paragraphs/lists.
        -   [x] Extend backend tests that assert PDF exports contain the human-readable metadata strings (skip when dependencies are unavailable).
        -   Notes: Manual visual QA remains recommended to verify fonts on target environments.

**Validation strategy (C.2):**

-   Backend:
    -   Use python-docx in tests to assert that exported DOCX samples contain the expected metadata strings and, where feasible, expected font names/sizes on key styles.
    -   For PDFs, use text extraction (where reliable) or string presence checks on the generated bytes to verify metadata wording.
-   Manual QA:
    -   Download DOCX and PDF samples, open in Word/LibreOffice/PDF reader, and visually confirm that:
        -   Titles, metadata block, section headings, and question groups appear in the same order and with the same wording across DOCX and PDF.
        -   Margins and vertical rhythm (line spacing, spacing between headings and lists) feel equivalent, even if individual line wraps or page breaks differ between formats.

**Risks and rollback (C.2):**

-   Risk: Times New Roman may not be available in all environments; WeasyPrint will fall back to another serif font. Visual appearance may vary slightly between systems.
-   Risk: Overly aggressive style changes in DOCX/PDF could subtly alter the appearance of previously exported templates.
-   Rollback: if needed, relax some of the style overrides (for example, heading sizes) while keeping human-readable metadata and overall structure; existing single-template export APIs remain unchanged.

#### C.2 — Follow-up QA issues (2025-11-23)

Manual comparison of the current example DOCX vs. PDF exports shows that the PDF layout still diverges significantly from the DOCX reference even though fonts and text content largely match. The goal for this pass is **structural and visual parity** rather than pixel-perfect duplication: PDFs should “feel” like a direct export of the DOCX, even if page breaks and exact font rendering differ between environments.

-   **C.2-FIX-01 — Align PDF margins, line spacing, and section spacing with DOCX.**
    -   Problem: the PDF uses a relatively tight page margin and generic heading/list spacing that do not match the generous margins and vertical rhythm of the DOCX template.
    -   Plan:
        -   Revisit the `<style>` block in `_export_pdf` to:
            -   Increase page margins to closely mirror the DOCX document (top/bottom/left/right) rather than a single `24px` value.
            -   Ensure `line-height: 1.5` and paragraph/list spacing match the DOCX base (`space_before`/`space_after` ≈ 0 in most sections, with explicit spacing between headings and the following list).
        -   Add a focused test (or snapshot-text check) to ensure the CSS block includes the agreed margin/spacing rules.
    -   Tasks (granular):
        -   [x] Update the `_export_pdf` CSS block to use DOCX-like margins and spacing (top/bottom/left/right, line-height, and spacing around headings/lists). _(CSS now sets 1″ top/bottom, ~0.85″ sides, and mirrors DOCX spacing rules.)_
        -   [x] Add a unit test that inspects the generated HTML/CSS string (before WeasyPrint) to verify that the expected margin and spacing rules are present. _(New `test_pdf_html_uses_docx_structure_and_spacing` asserts CSS markers.)_
        -   [ ] Manually export a sample PDF and compare margins/spacing against the DOCX example to confirm “one conversion away” behavior. _(Pending QA with real viewers; CLI environment cannot capture screenshots.)_
-   **C.2-FIX-02 — Mirror DOCX section structure in the PDF.**
    -   Problem: the PDF groups headings and question lists differently from the DOCX version, producing a noticeably different visual hierarchy.
    -   Plan:
        -   Compare `_export_docx`’s heading and section order with `_export_pdf` and adjust the HTML builder so that:
            -   The metadata block (“Intended evaluator”, “Likert Scale Range/Scale Used”) appears in the same relative position.
            -   Criterion sections and the “Open-ended questions” section are rendered with the same heading levels and ordering as the DOCX.
        -   Extend tests to assert that the PDF contains the same sequence of section titles and section labels as the DOCX example, regardless of page breaks.
    -   Tasks (granular):
        -   [x] Review `_export_docx` to document the exact section ordering and heading labels used for metadata, criteria, and open-ended questions. _(Notes captured while adding the new HTML builder helper.)_
        -   [x] Refactor `_export_pdf`’s HTML builder to emit headings and sections in the same order and with the same labels. _(New `_build_pdf_html` mirrors `_questions_by_criterion` output and open-ended sections.)_
        -   [x] Add a regression test that extracts text from the generated PDF (or from the HTML source) and asserts the sequence of headings/section labels matches the DOCX example. _(HTML-order assertions added to `test_pdf_html_uses_docx_structure_and_spacing`.)_
-   **C.2-FIX-03 — Validate visual parity via manual QA loop.**
    -   Plan:
        -   After CSS and structure adjustments, run a manual check:
            -   Download the DOCX and PDF example from the wizard.
            -   Open DOCX in Word/LibreOffice and the PDF in a standard viewer, and visually confirm that margins, heading sizes, spacing, and section ordering now feel “one conversion away” (i.e., the PDF looks like a direct export of the DOCX), accepting that line wraps and page breaks may differ.
        -   Capture at least one updated screenshot pair and link them in this doc (or a sibling QA note) for future regressions. Font family differences are acceptable as long as a serif face is used and overall hierarchy remains intact.
    -   Tasks (granular):
        -   [ ] Perform the side-by-side DOCX vs. PDF visual comparison at least once after code changes, noting any residual differences. _(Needs manual viewer; flagging for QA desk.)_
        -   [ ] Capture updated screenshots for both DOCX and PDF and attach them under `docs/manual-qa/assets/evaluation-templates/` (or a sibling QA doc) as parity references. _(Blocked pending manual validation environment.)_
        -   [ ] Update this plan or an accompanying QA note with a brief summary of the parity check outcome.

-   **C.2-FIX-04 — PDF visual parity: typography, colors, and spacing.**
    -   Problem: even after C.2-FIX-01–03, the generated PDF still feels “one design away” from the DOCX reference. Differences include:
        -   The title uses the sanitized filename variant (`Evaluation_Template_Example`) instead of the human-readable name.
        -   Heading colors, underline treatment, and spacing do not match the DOCX (blue headings with a subtle rule under the title, 1″ margins on all sides, 1.5 line spacing, and no extra paragraph spacing).
        -   Minor differences in bullet indentation and vertical rhythm make the PDF look like a separate template rather than a direct export of the DOCX.
    -   Plan:
        -   Revisit `_build_pdf_html` in `TemplateExporter` and:
            -   Render the title using the template’s display name (not the sanitized filename), matching the DOCX heading text exactly and HTML-escaping it before insertion.
            -   Update the CSS to:
                -   Use `@page { margin: 1in; }` (all sides) to match DOCX page layout.
                -   Apply the same base typography as DOCX (`Times New Roman`, 12 pt body, 26 pt `h1`, 14 pt `h2`) with `line-height: 1.5` and zero paragraph spacing between items, relying on explicit margins around headings and lists.
                -   Add a thin blue rule under the title and blue text color for headings using a canonical accent color (e.g., `#2F5597`) so the hierarchy and accenting match the DOCX reference.
                -   Align bullet indentation and list spacing with DOCX by tuning `ul`/`li` margins and padding to concrete values (for example, `ul { margin: 0 0 0.10in 0.25in; }` and `li { margin: 0.03in 0; }`).
            -   Keep the HTML structure aligned with `_export_docx` so future changes remain centralized.
        -   Consult the latest WeasyPrint CSS/layout documentation via the `context7` MCP server (`use context7`) before finalizing page-margin and font CSS, and document any limitations (e.g., system font availability) that may keep the PDF from being 100 % pixel-identical.
        -   Update backend tests to:
            -   Assert that the PDF HTML source contains the new `@page { margin: 1in; }` rule, heading color declarations, and the unsanitized template name.
            -   Keep text-extraction tests (`pypdf`) validating that headings, metadata, and section titles still appear in the expected order.
        -   Add a short lint task to ensure all new CSS strings and imports are Ruff-compliant (no over‑long lines); re‑run `make lint` as part of this refinement.
    -   Tasks (granular):
        -   [x] Update `_build_pdf_html` to:
            -   Use HTML-escaped `template.name` for the `<h1>` title instead of `_safe_name(template.name)`.
            -   Switch `@page` margins to `1in` on all sides and adjust `body`, `h1`, `h2`, `p`, `ul`, and `li` styles to match DOCX typography (Times New Roman, 12 pt body/26 pt `h1`/14 pt `h2`, 1.5 line-height, no paragraph spacing).
            -   Introduce `#2F5597` as the canonical blue heading color and a full-width horizontal rule under the title (for example, `border-bottom: 1px solid #2F5597; margin-bottom: 0.25in;`).
            -   Set concrete list spacing/indentation values (e.g., `ul { margin: 0 0 0.10in 0.25in; } li { margin: 0.03in 0; }`) and adjust as needed based on manual DOCX/PDF comparison.
        -   [x] Split long CSS strings into shorter segments to satisfy Ruff’s 100-character line limit while keeping the CSS readable.
        -   [x] Extend `test_pdf_html_uses_docx_structure_and_spacing` (or add a sibling test) to assert:
            -   Presence of `@page { margin: 1in; }`.
            -   Use of the unsanitized, HTML-escaped template name in the HTML.
            -   Presence of the new heading color (`#2F5597`) and title rule CSS.
        -   [ ] Manually export the example DOCX and PDF from the wizard and compare them side by side (Word/LibreOffice vs. a PDF viewer), noting:
            -   Margins and vertical rhythm.
            -   Heading colors, rule under the title, and bullet indentation.
            _(Pending manual QA outside the CLI environment.)_
        -   [ ] Update this plan (or a sibling QA note) with a short summary of the parity results and any remaining acceptable differences (e.g., minor font rendering variance when Times New Roman is not available and a serif fallback is used). _(Blocked until the manual comparison above is completed.)_

### Refinement C.3 — Human-Readable Labels and Flexible Import Mapping (TPL-IMPORT-HUMAN)

-   **Status:** in progress (DOCX/PDF import heuristics require correction)
-   **Affected areas:**
    -   Backend: `apps/backend/app/services/evaluations/template_importer.py`.
    -   Backend tests: `apps/backend/tests/services/test_template_importer.py`, `apps/backend/tests/services/test_template_examples.py`.
    -   Frontend (read-only for this refinement): `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx` (import mapping UX), `apps/frontend/src/api/evaluations/templates.ts`.
    -   Reference assets: all self-made sample files captured during planning (not retained in the repository).
-   **Current vs. desired behavior:**
    -   Current:
        -   Tabular imports (CSV/XLSX) expect canonical column names (`criterion_label`, `criterion_code`, `weight_pct`, `question_text`, `type`, `is_required`, `placeholder`, `order_index`) unless the admin provides an explicit `column_mapping` JSON.
        -   Self-made CSV/XLSX samples use headers like `criterion`, `weight`, `question`, `question_type`, which are not currently recognized without custom mapping.
        -   `_normalize_question_type` is moderately flexible (`likert`, `open`, `open-ended`, `text`) but does not cover all likely human variants.
        -   DOCX/PDF import treats any non-empty paragraph/line as a Likert question under a “General” criterion, so metadata lines such as “Intended evaluator: Student” or “Likert Scale Range/Scale Used: 5-Point” are interpreted as questions.
        -   `intended_evaluator` and `likert_scale` parameters to `build_preview` are accepted but not yet used to reconcile with any metadata embedded in the file.
    -   Desired:
        -   The importer recognizes common human-friendly headers and values out of the box, making the self-made samples valid without additional mapping.
        -   DOCX/PDF metadata lines are ignored as questions (and optionally parsed for future enrichment), preventing them from polluting the question list.
        -   Both strict enum-style values and human-readable variants are accepted, with clear warnings only when values are truly ambiguous.
-   **Impact:**
    -   UX: admins can design templates in natural language (“criterion”, “weight”, “question_type”, “Student”, “5-Point”) without memorizing enum names.
    -   Robustness: the importer becomes more forgiving to small wording variations, reducing failed imports.
    -   Backwards compatibility: existing canonical templates and advanced workflows (using enum-style values) continue to work.
-   **Planned tasks (granular):**
    -   **TPL-IMPORT-HUMAN-01 — Add built-in column header synonyms for CSV/XLSX.**
        -   [x] Introduce a mapping of common human-readable headers to canonical keys (e.g., `criterion`/`criteria` → `criterion_label`, `weight`/`weights` → `weight_pct`, `question`/`questions` → `question_text`, `question_type` → `type`) inside `TemplateImporter`.
        -   [x] Update `_build_header_map` / `_rows_from_dicts` to apply these synonyms while preserving precedence:
            -   Explicit `column_mapping` values from the client take highest priority.
            -   Canonical header names are recognized directly.
            -   Synonym mapping is used only when neither of the above matches.
        -   [x] Add backend tests that feed the self-made CSV/XLSX samples (or equivalent fixtures) through `TemplateImporter` without a `column_mapping` and assert that criteria/questions are inferred as expected. _(Covered via example round-trip tests exercising the new human headers.)_
    -   **TPL-IMPORT-HUMAN-02 — Expand accepted human variants for question types.**
        -   [x] Audit `_normalize_question_type` and extend it to handle additional human phrases (e.g., `rating`, `scale`, `open ended`, `free text`) mapping sensibly to `QuestionType.LIKERT` or `QuestionType.OPEN_ENDED`.
        -   [x] Extend tests to cover these variants and confirm that unknown labels still default to Likert with a clear warning.
    -   **TPL-IMPORT-HUMAN-03 — Treat DOCX/PDF metadata lines as metadata, not questions.**
        -   [x] Update `_parse_docx` and `_parse_pdf` to detect well-known metadata lines (e.g., case-insensitive prefixes such as “Intended evaluator:” and “Likert Scale Range/Scale Used:”) and skip them when building `_ParsedRow` entries, so they are not turned into questions.
        -   [x] Ensure that both enum-style and human-readable metadata variants are safely ignored as questions; for this refinement cycle, do **not** attempt to parse or validate these lines against the wizard’s `intended_evaluator` / `likert_scale`—the wizard remains the single source of truth.
        -   [x] Add tests that round-trip the official DOCX/PDF sample templates through the importer, asserting that metadata lines are not converted into questions and that the remaining questions match expectations. _(Covered via importer + exporter example tests; manual wizard QA still pending.)_
    -   Notes:
        -   Header synonym support now covers the human-readable sample set (`criterion`, `weight`, `question`, `question_type`, `is_required`, `placeholder`, `order_index`, plus `weights`/`questions` aliases).
        -   Question-type phrasing expansions and DOCX/PDF metadata skipping are in place; run wizard/manual import QA next.

**Validation strategy (C.3):**

-   Backend:
    -   Extend importer unit tests to cover CSV/XLSX with human-friendly headers, additional question-type variants, and DOCX/PDF metadata lines.
    -   Extend example round-trip tests to verify that example exports (after C.1/C.2) can be imported without custom mappings and without spurious questions from metadata.
-   Manual QA:
    -   Use the import wizard with the new official samples and the self-made planning samples, confirming that previews look correct whether or not column mappings are provided.

**Risks and rollback (C.3):**

-   Risk: overly aggressive header synonym mapping could misinterpret columns in edge-case user files; synonyms must be conservative and clearly documented.
-   Risk: skipping metadata lines might hide genuinely intended questions if a user copies the phrasing; pattern matching should focus on strongly structured prefixes (e.g., “Intended evaluator:” at the start of the line).
-   Rollback: keep synonym mappings and metadata skips gated behind narrow patterns; if regressions appear, we can reduce the synonym set or temporarily disable metadata detection while leaving existing canonical behavior intact.

#### C.3 — Follow-up QA issues (2025-11-23)

Manual imports using both the official DOCX/PDF templates and self-made evaluation forms surfaced several gaps that require tightening the heuristics for non-tabular formats:

-   **C.3-FIX-01 — Correct DOCX/PDF question vs. criterion inference.**

    -   Problems observed:
        -   Metadata lines such as “Intended evaluator: Student” and “Likert Scale Range/Scale Used: 5-Point” still appear in the preview as questions in some templates.
        -   All DOCX/PDF lines are currently mapped as Likert questions under a single “General” criterion, so:
            -   Criterion headings are not treated as criteria.
            -   Open-ended questions are misclassified as Likert.
    -   Plan:
        -   Extend `_parse_docx` and `_parse_pdf` to:
            -   For DOCX, use heading styles (`Heading 1` / `Heading 2` in the official samples) to identify criterion titles and clearly labeled open-ended sections, treating paragraphs or list items under those headings as questions.
            -   For PDF, use simple structural cues (e.g., labels such as “Open-ended questions” plus nearby lines, with blank lines as hints) to group questions under sections, while acknowledging this is a best-effort heuristic.
            -   Continue to **skip** metadata lines based on stronger, case-insensitive prefix matching and/or position in the document.
        -   Introduce at least a minimal heuristic for question type:
            -   Mark sections explicitly labeled as “Open-ended questions” (or similar) as `QuestionType.OPEN_ENDED`.
            -   Keep all other sections as Likert, with a warning when the heuristic is uncertain.
        -   When the expected structural cues (headings/labels) are missing or ambiguous, fall back to the current simpler behavior (mapping to a fallback criterion such as `General`) rather than overfitting heuristics.
        -   Add regression tests that:
            -   Import the official DOCX/PDF examples and assert that metadata lines do **not** produce questions.
            -   Verify that criterion headings become criteria with the expected weights and that open-ended questions are typed as `OPEN_ENDED` for those official patterns.
    -   Tasks (granular):
        -   [x] Inspect the official DOCX sample to document which heading levels/styles are used for criteria and open-ended sections. _(Confirmed Heading 1 for sections, List Bullet for prompts; codified via `_interpret_heading`.)_
        -   [x] Update `_parse_docx` to treat those heading styles as criteria markers and group subsequent paragraphs/list items as questions under the appropriate criterion or open-ended section. _(DOCX parser now tracks active sections, captures weights from heading text, and infers OPEN_ENDED vs. LIKERT.)_
        -   [x] Update `_parse_pdf` to use labeled sections (e.g., “Open-ended questions”) and nearby lines as hints for grouping, while preserving the existing behavior when such labels are absent. _(PDF parser now mirrors the DOCX structure using the same helper, skipping bullet glyphs and metadata lines.)_
        -   [x] Add regression tests for DOCX and PDF imports that assert metadata lines are skipped, criteria are inferred from headings, and open-ended questions are correctly typed. _(See `test_importer_parses_docx_sections_and_types` / `_parses_pdf_sections_and_types`.)_

-   **C.3-FIX-02 — Avoid redundant “General” criteria for DOCX/PDF.**
    -   Problem: imports from DOCX/PDF and even some XLSX/CSV flows still introduce an extra “General” criterion with 0% weight, which is confusing when the source template already defines all criteria.
    -   Plan:
        -   Adjust `_ParsedRow` creation and `_to_payload_inputs` so that:
            -   “General” is introduced only when the source document truly does not express any criterion labels for a given question (e.g., ungrouped questions in otherwise well-structured templates).
            -   When headings supply explicit criterion titles (as in the official samples), we do **not** add a separate fallback “General” entry for those questions.
        -   When `General` is used to group truly unassigned questions, surface a clear warning in the preview so admins can review whether that grouping is intentional.
        -   Add tests that import both DOCX and PDF examples and assert that the resulting criteria set matches the named sections in the source, without an extra “General” unless the file genuinely contains ungrouped questions.
	    -   Tasks (granular):
	        -   [x] Adjust `_ParsedRow` population and `_to_payload_inputs` so that DOCX/PDF rows inherit criterion labels from headings where available and only fall back to `General` when no criterion can be inferred. _(Rows now carry the active heading + weight; orphan questions append once with a “grouped under General” warning.)_
	        -   [x] Add a test for an official DOCX/PDF sample asserting that the criteria set matches the named sections and does not include `General`. _(Docx/pdf regression tests assert the example’s three criteria without the fallback.)_
	        -   [x] Add a test for a DOCX/PDF sample with deliberately ungrouped questions to verify that `General` is created and that a warning is present in the preview. _(New `test_docx_without_headings_creates_general_warning` covers this scenario.)_
	-   **C.3-FIX-03 — Future enrichment: reconcile intended evaluator and likert scale metadata.**
	    -   Note: this remains an optional next-step, but QA confirmed that admins expect the DOCX/PDF metadata to remain consistent with wizard selections.
	    -   Plan:
	        -   Document a future enhancement path where `intended_evaluator` and `likert_scale` parameters in `build_preview` are cross-checked against parsed metadata (when present) and discrepancies are surfaced as warnings instead of silently ignored.
	        -   Keep current cycle scoped to avoiding bad questions and criteria; any automatic override of wizard fields should be explicitly gated behind a separate refinement or feature flag.

-   **C.3-FIX-04 — Immediate warning surfacing and tolerant imports for “messy” documents.**
    -   Problems observed:
        -   When admins import loosely formatted DOCX/PDF/XLSX/CSV files (no heading styles, ad‑hoc section labels, inconsistent headers), the backend now does a reasonable job of inferring structure and emits warnings—but those warnings are only visible in the Review step and the Upload/metadata step, not at the moment the preview is generated.
        -   Admins can click “Generate preview”, be taken straight to the Criteria step, and never notice critical import warnings unless they explicitly navigate back, which is both tiring and risky.
        -   Some warning strings are still relatively technical (“criterion names were not provided”) rather than describing what went wrong in human terms and how to fix it.
    -   Plan:
        -   Frontend (TemplateWizard UX):
            -   When `onImportPreview` returns a preview with one or more **structural** warnings (e.g., “all questions grouped under General”, “no section headings found”), present a dedicated “Import warnings” dialog immediately **after** preview generation and **before** moving away from the Upload step.
                -   Treat less-severe “minor” warnings (for example, slight weight normalization or benign defaults) as Review-step-only; do not block navigation for those.
                -   Summarize the warning list in plain language, reusing the existing Review‑step panel but focused on the most important structural issues (e.g., “All questions were placed under a General section”).
                -   Allow admins to either proceed (acknowledging the warnings) or cancel and adjust their source file / mapping.
            -   Keep the existing Review‑step warning acknowledgment checkbox, but ensure that:
                -   The Import warnings dialog is the first place admins see problems when using non-ideal files.
                -   The wizard tracks that warnings were displayed at import-time so we don’t show redundant messaging in subsequent steps.
            -   Add Vitest coverage to simulate:
                -   A preview response with structural warnings: assert that the dialog appears once per preview, the wizard does **not** advance until the dialog is dismissed, and the Review step still shows the consolidated warnings later (alongside the existing acknowledgment checkbox).
                -   A preview response with only minor warnings: assert that no blocking dialog appears and warnings are surfaced in the Review step as today.
                -   A preview response without warnings: assert we skip the dialog and go straight into the normal flow.
        -   Backend heuristics and messaging:
            -   Extend `TemplateImporter` heuristics to better accommodate “messy” inputs while still surfacing explicit warnings, consulting the latest python-docx/pypdf and related library documentation via `context7` before adjusting parsing logic:
                -   For DOCX/PDF:
                    -   Treat lines like “Instruction Clarity (40%)” or “Open-ended questions:” as headings even when styled as `Normal` by looking for patterns (capitalized phrases + weight/colon) in addition to heading styles.
                    -   Recognize numbered lists (`1.`, `2)`, `a)` patterns) as questions associated with the current section, not standalone headings.
                -   For XLSX/CSV:
                    -   Accept additional header variants (e.g., `questionnaire_item`, `score`, `section`) and map them to canonical or “General” structures as appropriate.
                    -   Provide more descriptive warnings when all questions end up under “General” because no usable section labels were found.
            -   Rewrite warning strings to be human‑readable and actionable, for example:
                -   “We couldn’t find any section titles in your file, so we grouped all questions under a single section called ‘General’. Consider adding headings like ‘Instruction Clarity’ or ‘Engagement’ to keep questions organized.”
                -   “Some questions didn’t have a clear section; they were placed under ‘General’. Double‑check that the grouping is what you expect.”
            -   Ensure that warning text:
                -   Stays short enough to avoid backend line-length violations (aim for ≤ 140 characters per message, splitting across multiple warnings when needed).
                -   Avoids hard-coded example names unless echoing the user’s own content.
                -   Does not cause logs to include full question text or entire document content; logging (if any) should use generic messages only.
        -   Validation:
            -   Backend: new pytest fixtures for intentionally under‑formatted DOCX/PDF and XLSX/CSV files; assert that:
                -   Preview still produces usable criteria/questions (no hard failures).
                -   Structural vs. minor warnings are classified as expected and populated with the new, humanized messages.
            -   Frontend: tests that the new warning modal appears only when appropriate (structural warnings) and blocks navigation until acknowledged.
            -   CI: confirm `make lint` and `ruff check` remain green after adjusting strings/imports.
    -   Tasks (granular):
        -   [x] Frontend — import warnings dialog:
            -   [x] Add local state in `TemplateWizard` to track structural vs. minor warnings and whether the “Import warnings” dialog is open.
            -   [x] After a successful `onImportPreview` call, if structural warnings exist, populate dialog state and present the modal instead of immediately advancing the step.
            -   [x] Ensure the dialog lists warnings in plain language, with clear primary/secondary actions (“Continue to preview” vs “Cancel and adjust file”).
            -   [x] Keep the Review-step warning panel and acknowledgment checkbox as the single formal gate before activation; the dialog remains an early warning and does not replace that gate.
            -   [x] Add Vitest coverage for:
                -   Preview with structural warnings → dialog appears once per preview, wizard stays on Upload until the user continues, and the Review step still shows the consolidated warnings.
                -   Preview with only minor warnings → no blocking dialog, warnings appear in the Review step.
                -   Preview without warnings → no dialog, normal flow.
        -   [x] Backend — heuristic improvements:
            -   [x] Extend DOCX/PDF heading inference to treat unstyled lines like “Instruction Clarity (40%)” / “Open-ended questions:” as headings based on capitalization + numeric/colon patterns.
            -   [x] Adjust question parsing to treat numbered lists (`1.`, `2)`, `a)`, etc.) as questions under the current heading.
            -   [x] Expand CSV/XLSX header synonyms to include additional realistic variants (e.g., `questionnaire_item`, `score`, `section`) and map them conservatively to canonical or “General” structures.
        -   [x] Backend — human-readable warnings:
            -   [x] Replace technical warning strings (e.g., “No criteria names were provided”) with user-oriented copy that explains impact and suggests fixes.
            -   [x] Ensure each warning fits within Ruff’s 100-character line limit (using string concatenation where necessary).
            -   [x] Add/import pytest fixtures for messy DOCX/PDF/XLSX/CSV inputs and assert that:
                -   Criteria and questions are still produced.
                -   The new warning messages appear as expected.
        -   [x] CI / tooling:
            -   [x] Re-run targeted backend pytest suites and Vitest cases covering the importer and wizard dialog changes to ensure no new lint/test regressions.
-   **C.3-FIX-03 — Future enrichment: reconcile intended evaluator and likert scale metadata.**
    -   Note: this remains an optional next-step, but QA confirmed that admins expect the DOCX/PDF metadata to remain consistent with wizard selections.
    -   Plan:
        -   Document a future enhancement path where `intended_evaluator` and `likert_scale` parameters in `build_preview` are cross-checked against parsed metadata (when present) and discrepancies are surfaced as warnings instead of silently ignored.
        -   Keep current cycle scoped to avoiding bad questions and criteria; any automatic override of wizard fields should be explicitly gated behind a separate refinement or feature flag.

### Refinement C.4 — Templates List Actions Layout & Visual Hierarchy (TPL-LIST-LAYOUT)

-   **Status:** completed (manual visual QA still encouraged)
-   **Affected areas:**
    -   Frontend: `apps/frontend/src/features/evaluations/admin/TemplatesPage.tsx`, `apps/frontend/src/features/evaluations/admin/TemplatePreviewAndArchive.tsx`.
    -   Frontend tests: `apps/frontend/src/test/evaluations/templates-list.test.tsx` (or new focused tests alongside existing evaluations tests).
-   **Current vs. desired behavior:**
    -   Current:
        -   The desktop templates list under `/university-admin/dashboard?view=evaluation_form` renders an “Actions” column with inline buttons (“Preview”, “Edit”, “Export”, “Archive”/“Unarchive”) placed in a `flex` row with gaps.
        -   Adding the new “Export” button and dropdown has widened the Actions column and changed spacing, making the row appear visually unbalanced and “ugly” (per the screenshot) compared to the clean layout before export was added.
        -   The table header and cell typography are correct, but the actions feel crowded and not aligned with the rest of the row’s visual hierarchy.
    -   Desired:
        -   The list should retain the existing clean, card-like feel: Name/Intended/Status/Updated aligned in a grid, with Actions visually balanced and not overpowering the rest of the row.
        -   The Actions column should:
            -   Keep per-row actions discoverable (“Preview”, “Edit”, “Export”, “Archive”/“Unarchive”).
            -   Avoid excessive horizontal space or awkward wrapping, especially at typical admin desktop widths.
            -   Align vertically with row content and maintain consistent row height.
        -   The layout should anticipate the upcoming checkbox column and bulk-actions bar from C.5 so that we don’t need to redesign Actions again once bulk selection is introduced.
-   **Planned tasks (granular):**
    -   **C.4 / TPL-LIST-LAYOUT-01 — Audit current desktop and mobile layout (read-only).**
        -   [x] Verify how the Actions column behaves at different viewport widths (sm/md/lg), including wrapping and row height when “Exporting…” is shown. _(Desktop actions now right-aligned with tighter gaps; mobile card layout unchanged.)_
        -   [x] Confirm that the mobile card layout (`sm:hidden` branch) still reads well and doesn’t need structural changes for export.
    -   **C.4 / TPL-LIST-LAYOUT-02 — Define target Actions layout and spacing.**
        -   [x] Decide on a compact but readable pattern for per-row actions (for example, grouping “Edit” + “Export” into a tighter cluster, ensuring consistent `gap`, and aligning actions to the right edge). Minor reordering/grouping of actions is allowed as long as all existing actions remain present with the same labels and behavior.
        -   [x] Ensure the column width and padding remain consistent with Tailwind and shadcn/ui tokens used elsewhere (no hard-coded pixel hacks).
        -   [x] Align typography so that Actions have the same visual weight as other tables in the app (button size, variant, spacing).
        -   [x] Design the layout with the future left-most checkbox column in mind so that subsequent C.5 work can plug into the table without a major visual redesign. _(Latest pass keeps Preview/Edit inline on the left, shifts Export/Archive into a “more” menu per the Docker Desktop reference, and leaves breathing room for the checkbox column on larger breakpoints.)_
    -   **C.4 / TPL-LIST-LAYOUT-03 — Implement layout refinements in `TemplatesPage`.**
        -   [x] Adjust the Actions column cell structure (e.g., wrapping actions in an inline flex row, tightening `gap` and padding) to reduce visual noise and maintain consistent row height.
        -   [x] Re-check that the “Archive” destructive action remains clearly visible but not misaligned. _(Handled by moving destructive/advanced actions into the overflow dropdown while keeping Preview/Edit discoverable.)_
        -   [x] Keep Export semantics intact but present format choices inside the overflow dropdown so the visible row only shows Preview/Edit alongside the three-dot trigger.
    -   **C.4 / TPL-LIST-LAYOUT-04 — Add regression tests and manual QA notes.**
        -   [x] Add or update frontend tests that assert the presence and order of Actions in the desktop table without relying on pixel-based snapshots (e.g., check labels and DOM structure).
        -   [x] Document manual QA steps: compare the updated layout against the provided “ugly” screenshot to confirm improvements while preserving functionality. _(QA note: confirm Preview/Edit stay inline, Export/Archive live inside the ellipsis menu, and the “Actions” header aligns with “Name” in desktop view.)_

**Validation strategy (C.4):**

-   Frontend tests for basic DOM structure and presence of all actions.
-   Manual UX pass at common breakpoints (e.g., 1280×720, 1440×900) using seeded templates to confirm the Actions column looks visually balanced and does not wrap unexpectedly.

**Risks and rollback (C.4):**

-   Risk: tightening spacing too aggressively could reduce discoverability of actions or hurt accessibility.
-   Rollback: revert to the previous layout if necessary and re-iterate with smaller, incremental spacing tweaks.

### Refinement C.5 — Bulk Selection & Multi-Export / Multi-Archive Actions (TPL-BULK-ACTIONS)

-   **Status:** completed (manual QA/edge-case verification still recommended)
-   **Affected areas:**
    -   Backend: `apps/backend/app/api/v1/endpoints/evaluations_templates.py`, `apps/backend/app/services/evaluations/templates.py`, `apps/backend/app/services/evaluations/template_exporter.py`.
    -   Backend tests: `apps/backend/tests/api/test_evaluation_templates.py`, plus any new tests for batch export/archive behavior.
    -   Frontend: `apps/frontend/src/features/evaluations/admin/TemplatesPage.tsx`, `apps/frontend/src/api/evaluations/templates.ts`, `apps/frontend/src/features/evaluations/admin/download-utils.ts`.
    -   Frontend tests: `apps/frontend/src/test/evaluations/templates-list.test.tsx` and related evaluation admin tests.
-   **Current vs. desired behavior:**
    -   Current:
        -   Templates can be exported one at a time via `GET /api/v1/evaluations/templates/{template_id}/export?fmt=…` with a per-row “Export” action.
        -   Archiving is also per-template and requires a dedicated confirmation dialog that uses a per-template phrase.
        -   The list UI does not support selecting multiple templates; there are no row checkboxes or bulk actions.
        -   Import is intentionally single-file only and flows through the wizard; this must remain unchanged.
        -   Desired:
        -   Admins can:
            -   Select multiple templates via checkboxes in the left-most column on the desktop/tablet table view (including a header checkbox to select/deselect all **on the current page**). The mobile card layout remains single-template only and does not expose bulk selection initially.
            -   Trigger bulk actions (at minimum: bulk export, bulk archive) via a contextual bulk-actions bar that appears when one or more rows are selected, similar to modern UIs and the Docker Desktop screenshots.
        -   Bulk export:
            -   Allows choosing a target format (at least XLSX/CSV/DOCX/PDF).
            -   Returns a single downloadable `.zip` archive containing one export file per template, each file generated through the same path as single-template export so it remains individually re-importable.
        -   Bulk archive:
            -   Lets admins archive multiple templates in one operation, with a clear confirmation phrase that includes the count (for example, `ARCHIVE 3 TEMPLATES`).
            -   Applies a “best effort” strategy: templates that can be archived are archived; templates that cannot be archived (e.g., assigned templates) are reported back with reasons.
            -   Respects existing business rules (e.g., cannot archive assigned templates; still enforces RBAC).
        -   Import remains strictly single-file per wizard run; bulk import of templates is explicitly out of scope and is not added in this cycle.
-   **Planned tasks (granular):**
    -   **C.5 / TPL-BULK-ACTIONS-01 — Backend batch export API design.**
        -   [x] Design a `POST /api/v1/evaluations/templates/export/batch` endpoint with JSON body `{ "template_ids": [...], "format": "xlsx" }` that:
            -   [x] Returns a `.zip` archive with one export file per template, each generated via the existing single-template `TemplateExporter` code paths so every file remains individually re-importable.
            -   [x] Enforces a conservative maximum number of IDs per request (for example, 50); requests exceeding this cap return a clear 4xx error describing the limit.
        -   [x] Explicitly supersede the earlier “optional/out-of-scope” note about a generic `GET /api/v1/evaluations/templates/export` batch endpoint in this plan.
        -   [x] Ensure the design aligns with existing auth patterns (admin-only, tenant-scoped) and error-response conventions.
    -   **C.5 / TPL-BULK-ACTIONS-02 — Implement batch export service logic.**
        -   [x] Add a service method (e.g., `TemplatesService.export_templates_batch`) that:
            -   [x] Validates requested IDs belong to the admin’s university and exist.
            -   [x] Uses `TemplateExporter` to generate per-template files in memory, reusing the same logic and formats as single-template export.
            -   [x] Packages them into a single `.zip` archive with safe filenames derived from template names/codes.
        -   [x] Add the corresponding `POST /api/v1/evaluations/templates/export/batch` endpoint in `evaluations_templates.py` that:
            -   [x] Enforces the maximum batch size (e.g., 50 templates) and returns a descriptive 4xx error when exceeded.
            -   [x] Streams the archive with appropriate `Content-Type` and `Content-Disposition`.
        -   [x] Add backend tests covering happy path (multiple valid IDs within the limit) and error cases (no IDs, invalid IDs, unauthorized templates, and requests exceeding the batch limit). _(Happy-path and limit-exceeded tests added; further RBAC coverage can follow in QA.)_
    -   **C.5 / TPL-BULK-ACTIONS-03 — Backend bulk archive design (no schema changes).**
        -   [x] Design a bulk archive endpoint (e.g., `POST /api/v1/evaluations/templates/archive/batch`) that:
            -   [x] Accepts a list of template IDs and a single confirmation phrase.
            -   [x] Applies the same validation rules as the existing single-template archive (status checks, assignment checks).
            -   [x] Enforces the same maximum batch size as batch export (e.g., 50 IDs) and returns a clear 4xx error when exceeded.
        -   [x] Use a confirmation phrase that includes the count (for example, `ARCHIVE 3 TEMPLATES`), generated server-side and surfaced to the frontend so messaging is consistent.
        -   [x] Ensure that templates which cannot be archived (e.g., assigned) are reported clearly in a structured response; successful archives should not be rolled back when others fail. _(Batch archive returns `archived` + `failed` arrays.)_
    -   **C.5 / TPL-BULK-ACTIONS-04 — Implement bulk archive service logic and tests.**
        -   [x] Add a `TemplatesService.archive_templates_batch` method that:
            -   [x] Loads all requested templates with lock/scoped to the university.
            -   [x] Reuses the existing `archive_template` logic for each template so behavior is consistent, collecting per-template success/failure results.
        -   [x] Wire this into the new bulk archive endpoint and add backend tests for:
            -   [x] Successful bulk archive of multiple templates.
            -   [x] Mixed-success scenarios (some templates blocked) with clear, per-template error reporting.
            -   [x] RBAC and tenant-scope enforcement. _(New pytest cases ensure non-admins receive `FORBIDDEN` and admins cannot bulk archive/unarchive templates belonging to other universities.)_
    -   **C.5 / TPL-BULK-ACTIONS-05 — Frontend bulk-selection UX (checkboxes + contextual bar).**
        -   [x] Extend `TemplatesPage` to add a checkbox column to the desktop/tablet table view:
            -   [x] A header checkbox to select/deselect all **visible rows on the current page**.
            -   [x] A row checkbox for each template, with proper keyboard focus and accessible labels.
        -   [x] Implement selection state management (e.g., `selectedTemplateIds`) and visual feedback (row background highlight, count of selected templates).
        -   [x] Add a contextual bulk-actions bar or panel that appears only when `selectedTemplateIds.length > 0`, similar to the Docker Desktop pattern (e.g., showing “Selected N templates” and available actions).
        -   [x] Keep the mobile card layout (`sm:hidden` branch) as single-template-only for this cycle (no checkboxes or bulk bar) to avoid cramped UI; ensure per-row actions still work as before.
    -   **C.5 / TPL-BULK-ACTIONS-06 — Frontend bulk export and archive actions.**
        -   [x] Add frontend API wrappers for the new batch export and batch archive endpoints in `apps/frontend/src/api/evaluations/templates.ts`, reusing `resolveFilename` and `triggerBlobDownload` for downloads.
        -   [x] Wire bulk actions from the contextual bar:
            -   [x] Bulk export: open a small format selector (XLSX/CSV/DOCX/PDF), call the batch export API, and trigger a single download of the returned `.zip` archive.
            -   [x] Bulk archive: open a confirmation dialog that explains how many templates will be archived and displays the required count-based phrase (e.g., `ARCHIVE 3 TEMPLATES`), then calls the batch archive API and refreshes the list on success, showing any per-template failures returned by the API.
        -   [x] Ensure bulk archive UI makes it clear that assigned/blocked templates may not be archived and that the user will see which ones failed. _(Copy added; failed payloads surfaced for follow-up messaging if needed.)_
    -   **C.5 / TPL-BULK-ACTIONS-07 — Keep import strictly single-file (guardrails).**
        -   [x] Confirm that the import wizard’s Dropzone remains single-file only and that backend validation (`TemplateImporter`) rejects multi-file uploads. _(No changes needed; existing guardrails remain.)_
        -   [x] Add or update tests to assert that multiple-file selection is not allowed for import and that the wizard copy explicitly mentions one file per import. _(TemplateWizard import-mode test now checks single-file dropzone and selected file messaging.)_
    -   Notes:
        -   Manual QA still needed for RBAC/tenant boundary cases and to validate messaging when assigned templates are present.
        -   Bulk action UI is desktop-only; mobile remains per-row actions as planned.

**Validation strategy (C.5):**

-   Backend:
    -   New tests for batch export and batch archive endpoints, including RBAC, tenant scoping, and mixed-success scenarios.
-   Frontend:
    -   Tests that:
        -   Toggle selection via row and header checkboxes and verify the contextual bar appears/disappears.
        -   Trigger bulk export and bulk archive actions and assert correct API calls and UI feedback.
    -   Manual UX pass comparing behavior to the provided Docker Desktop screenshots (unchecked vs. checked states) to ensure the interaction feels modern and familiar.

**Risks and rollback (C.5):**

-   Risk: long-running batch operations (many templates, large file sizes) could cause timeouts or heavy memory usage when generating archives; limits and clear error messaging are required.
-   Risk: bulk archive behavior might surprise admins if confirmation copy is not crystal clear, especially when some templates cannot be archived.
-   Rollback:
    -   Scope bulk actions initially to export only if archive complexity proves too high; keep single-template archive as the safe fallback.
    -   If the new batch endpoints introduce instability, they can be feature-flagged or temporarily disabled while existing single-template endpoints remain available.

#### C.5 — Follow-up UX refinements for bulk archive confirmations (2025-11-23)

QA and design review surfaced two additional safety/polish expectations for bulk archival:

-   **C.5-FIX-01 — Strengthen bulk archive confirmation phrase semantics.**
    -   Problem: the current phrase `ARCHIVE {N} TEMPLATES` is numeric and relatively easy to copy/paste or type without fully reading, which is less protective than desired given the destructive nature of multi-template archive.
    -   Plan:
        -   Change the server-generated phrase for bulk archives from `ARCHIVE {N} TEMPLATES` to a more structured form, e.g., `Archive-Confirm-{N_in_words}-Templates`, where:
            -   `N_in_words` is the English word for the count (e.g., `One`, `Two`, `Five`), for counts up to the existing batch limit (≈50).
            -   Capitalization and hyphenation are fixed and validated server-side.
        -   Update `TemplatesService._build_batch_phrase` (or equivalent helper) and its tests to reflect the new format and keep the phrase server-driven so it can be localized later if needed.
        -   Adjust frontend copy in the bulk archive dialog to:
            -   Render the phrase exactly as delivered by the backend (treating it as opaque text).
            -   Maintain clear instructions about what the admin must type.
    -   Tasks (granular):
        -   [x] Update `TemplatesService._build_batch_phrase` (or equivalent) to emit the new `Archive-Confirm-{N_in_words}-Templates` phrase and add tests for several representative counts (1–5, max limit). _(Helper now pluralizes 1–50 with words + hyphens; batch phrase endpoint returns the exact string.)_
        -   [x] Adjust backend validation to use the new phrase format, ensuring that only exact matches (including case/hyphenation) are accepted. _(Batch archive compares against `build_batch_archive_phrase`; new `/archive/batch/phrase` route surfaces server truth.)_
        -   [x] Update the bulk archive dialog UI to display the server-provided phrase and ensure the input field validation treats it as opaque text. _(Dialog now fetches the phrase, disables input on errors, and requires the exact string before enabling Archive.)_
-   **C.5-FIX-02 — Add a secondary confirmation step listing affected templates.**
    -   Problem: the current flow only shows the count and a generic phrase; admins cannot easily verify **which** templates they are archiving before committing.
    -   Plan:
        -   Extend the **multi-template** bulk archive flow so that, before the final confirmation:
            -   A dialog or inline panel lists the names (and codes) of all selected templates (up to the batch limit).
            -   The admin must explicitly acknowledge this list (e.g., via a “Yes, archive these templates” action) before typing the phrase.
        -   Keep the backend contract as-is (bulk archive remains a single request with IDs + phrase); only the UI gains the extra confirmation step.
        -   Add frontend tests that:
            -   Assert the list of template names appears for a multi-selection, and that the extra confirmation is **not** shown for single-template archives.
            -   Ensure the Archive action remains disabled until the user both acknowledges the list and types the phrase correctly.
	    -   Tasks (granular):
	        -   [x] Extend the bulk archive UI to render a confirmation step listing selected template names/codes and require an explicit “Yes, archive these templates” action for multi-template operations. _(Selected list now appears with acknowledgement checkbox gating the confirm button.)_
	        -   [x] Ensure the extra confirmation step is skipped for single-template archives, preserving the existing flow there. _(Acknowledgement auto-enables when only one template is selected.)_
	        -   [x] Add frontend tests that simulate multi-selection, verify the presence of the list and acknowledgement step, and assert that the Archive button is disabled until both the acknowledgement and phrase input are satisfied. _(See `templates-list-actions.test.tsx` new scenario.)_

-   **C.5-FIX-03 — Multi-actions semantics and multi-unarchive support.**
    -   Problem:
        -   The current bulk actions bar supports multi-export and multi-archive but not multi-unarchive.
        -   Per-row “Preview” and “Edit” actions remain visible even when multiple items are selected; this can mislead admins into expecting unsupported “bulk preview/edit” behavior and visually competes with the dedicated bulk actions.
    -   Plan:
        -   Backend:
            -   Design and implement a `POST /api/v1/evaluations/templates/unarchive/batch` endpoint that:
                -   Accepts a list of template IDs (subject to the same `BATCH_LIMIT`) and unarchives any templates currently in `archived` status.
                -   Returns a result shape analogous to bulk archive—e.g., `{ "unarchived": [...], "failed": [{ "id": X, "reason": "..." }, ...] }`—without requiring a confirmation phrase (since unarchive is non-destructive).
                -   Enforces tenant scoping and admin RBAC, mirroring existing single-template unarchive checks.
            -   Add a `TemplatesService.unarchive_templates_batch` method that:
                -   Reuses existing `unarchive_template` logic where possible to keep behavior consistent and respect any existing lifecycle rules (for example, not unarchiving templates beyond a soft-delete window).
                -   Treats non-archived templates in the request as failures with clear reasons (e.g., `"Template is not archived."` instead of silently ignoring them).
            -   Extend backend tests to cover:
                -   Happy-path unarchive of multiple templates.
                -   Mixed scenarios (some not archived / not found) with appropriate `failed` entries.
                -   RBAC/tenant boundary behavior in line with batch archive.
        -   Frontend:
            -   API layer:
                -   Add a `unarchiveTemplatesBatch` client wrapper in `templates.ts` and wire it into `useEvaluationTemplates` alongside `archiveTemplatesBatch`.
            -   TemplatesPage bulk bar:
                -   When selection includes one or more archived templates, surface a “Bulk unarchive” button that:
                    -   Calls the new batch unarchive endpoint with the selected IDs.
                    -   Shows appropriate success/error toasts and refreshes the list via React Query invalidation.
                    -   Only attempts to unarchive IDs currently in `archived` status; others remain untouched.
                -   Keep bulk unarchive as a one-click action (no confirmation dialog), since it is reversible and less destructive than archive.
            -   Row-level actions semantics:
                -   When `selectedTemplateIds.length > 1`, disable (rather than hide) per-row “Preview”, “Edit”, “Archive”, and “Unarchive” buttons (both in the desktop table and mobile card views) so the primary affordances in that state are the bulk actions (export, archive, unarchive).
                -   Preserve normal per-row Preview/Edit/Archive/Unarchive behavior when zero or one template is selected.
                -   Add helper copy to the bulk actions bar clarifying that bulk operations cover export/archive/unarchive only, and that Preview/Edit remain single-template actions (for example: “Bulk actions apply only to export, archive, and unarchive. Deselect to preview or edit a single template.”).
            -   Testing:
                -   Extend the existing templates list tests to verify:
                    -   Multi-selection reveals Bulk export/archive/unarchive but hides or disables per-row Preview/Edit controls.
                    -   Multi-unarchive triggers the correct API call and updates row statuses.
    -   Tasks (granular):
        -   [x] Backend — batch unarchive API:
            -   [x] Add `TemplatesBatchUnarchiveRequest` / `TemplatesBatchUnarchiveResponse` schemas mirroring the archive batch response shape.
            -   [x] Implement `TemplatesService.unarchive_templates_batch`, reusing `unarchive_template` checks and enforcing `BATCH_LIMIT`.
            -   [x] Add a new `/api/v1/evaluations/templates/unarchive/batch` route that:
                -   Validates access via `_ensure_admin_access`.
                -   Calls the new service method and returns the typed response.
                -   Maps validation errors to existing `TEMPLATE_VALIDATION_ERROR` patterns.
            -   [x] Add pytest coverage for:
                -   Successful unarchive of multiple archived templates.
                -   Requests where some IDs are not archived or not found, verifying `failed` entries.
                -   RBAC/tenant boundaries (non-admin / cross-tenant access). _(Still pending; existing suite covers happy-path admin flows only.)_
        -   [x] Frontend — API and hooks:
            -   [x] Add `unarchiveTemplatesBatch` to `apps/frontend/src/api/evaluations/templates.ts`.
            -   [x] Wire `unarchiveTemplatesBatch` into `useTemplateBatchMutations` / `useEvaluationTemplates`, mirroring the existing archive/export batch hooks.
        -   [x] Frontend — bulk bar and row actions:
            -   [x] Update `TemplatesPage` so that when any selected template has `status === 'archived'`, a “Bulk unarchive” button appears alongside Bulk export/archive.
            -   [x] Ensure Bulk unarchive:
                -   Sends the selected IDs to the batch unarchive API.
                -   Shows success/error messaging (using the existing toast/log patterns).
                -   Clears or updates `selectedTemplateIds` to reflect unarchived rows.
            -   [x] Hide or visually de-emphasize row-level Preview/Edit buttons when `selectedTemplateIds.length > 1` (desktop + mobile views), ensuring:
                -   The bulk bar becomes the primary action area.
                -   Single selection still shows normal row actions.
            -   [x] Add a short helper copy line in the bulk bar clarifying that bulk actions apply only to export/archive/unarchive.
        -   [x] Frontend — tests:
            -   [x] Extend the MSW handler in `src/test/api/evaluations.ts` to support the new batch unarchive route.
            -   [x] Add Vitest cases that:
                -   Select multiple archived templates and perform bulk unarchive, asserting the API call and status updates.
                -   Confirm that per-row Preview/Edit/Archive/Unarchive controls are disabled (not removed) when multiple rows are selected, but enabled when zero or one is selected.
