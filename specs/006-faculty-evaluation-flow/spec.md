# Feature Specification: Faculty Evaluation Lifecycle

**Feature Branch**: `006-faculty-evaluation-flow`  
**Created**: 2025-11-14  
**Status**: Draft  
**Input**: User description: "Read and use the original evaluation-flow prompt from the planning session as the core prompt or argument; that source prompt is not retained in this repository. It properly describes the expected feature set and the associated pages, flows, and processes."

Full supporting material (verbatim):

```text
Overview
This feature set delivers an end-to-end evaluation lifecycle for the university: creating reusable evaluation form templates, assigning them to specific evaluation periods, and enabling students and department heads to submit evaluations and review their own history. University Admins manage templates and assignments, while Students and Department Heads complete one-time evaluations during defined windows. The system includes privacy protections and quality checks, with institution-level configurable thresholds.

Goals and Value
The main goal is to give the university a flexible but controlled evaluation system that can adapt over time without engineering support. Template-based forms let admins standardize criteria, scales, and wording while still iterating version by version. Period assignments tie evaluations to specific school terms and assessment periods so that data is organized and comparable. For evaluators, flows are designed to be simple and clearly scoped to the faculty they are expected to evaluate. For the institution, non-blocking nudges and post-submission integrity checks improve the overall quality of feedback while preserving anonymity. Over time, this should reduce operational friction and increase trust in evaluation data used for improvement and decision-making.

Users and Segments
University Admins are responsible for configuring the system. They alone can access the Evaluation Form and Evaluation Assignment pages. Their tasks include creating, editing, activating, assigning, and archiving templates, as well as scheduling evaluation periods. Students act as primary evaluators of the faculty teaching the subjects they are enrolled in for the current term and assessment period. Their Dashboard doubles as their evaluation entry point and access to their Evaluation History. Department Heads evaluate faculty within their own department and have an Evaluate Faculty page and Evaluation History page similar to students but scoped to their management responsibilities. All access is role-based so that each user only sees and acts on data they are allowed to.

Scope and Non-Goals
In scope are: the Evaluation Form page with tabbed template listing, filtering, and full CRUD; the multi-step form builder and preview; template lifecycle rules including draft, active, assigned, and archived, with a 30-day soft-delete window; and the Evaluation Assignment page for configuring periods and assigning active templates to student and department head evaluators. For students and department heads, in scope are the evaluation submission flows, with one-time submissions per faculty or faculty-subject pair, and the Evaluation History with read-only detail views. Client-side nudges and server-side integrity flags are in scope behaviorally. Out of scope are: admin interfaces to review or resolve flagged evaluations, any resubmission workflow initiated after flags, detailed implementation of anonymization, and any UI for configuring thresholds or tuning quality checks (these will be configured at the code or environment level).

Import/Export scope: Admins can import template content from XLSX/CSV/DOCX/PDF via `POST /api/v1/evaluations/templates/import/preview`, review and edit the parsed criteria/questions, then confirm via `POST /api/v1/evaluations/templates/import/confirm` (intent = activate or save_draft). Preview accepts optional column mappings for tabular sources, enforces size limits (defaults: ≤5 MB, ≤1000 rows), and always returns a normalized payload plus machine-readable warnings so admins can fix weights, required flags, or ambiguous parsing before saving. Critical warnings must be acknowledged in the wizard before activation. Confirm reuses the normal template validation pipeline and includes a `source: import` provenance flag. Exports are available from `GET /api/v1/evaluations/templates/{templateId}/export?fmt=xlsx|csv|docx|pdf`, generate files on demand (no on-disk persistence), and align with the import schema so XLSX/CSV/DOCX can be round-tripped. XLSX and DOCX are the preferred formats for editing and re-importing templates; CSV is supported as a more advanced option for admins comfortable with the canonical schema; PDF exports are the canonical printable form and PDF imports are treated as best-effort parsing of system-generated or external documents. DOCX/PDF exports may surface a `TEMPLATE_EXPORT_FORMAT_UNAVAILABLE` error if heavy dependencies (python-docx, weasyprint) are missing; callers are expected to fall back to XLSX in that case.

Canonical export/import schemas:

- XLSX: templates are exported as three-sheet workbooks:
  - `Questions` sheet with headers: `criterion_code,criterion_label,weight_pct,question_text,type,is_required,placeholder,order_index`.
  - `Criteria` sheet with headers: `criterion_code,criterion_label,weight_pct,order_index`.
  - `Metadata` sheet with headers: `Key,Value`, including at least `template_name`, `intended_evaluator`, Likert scale description, `export_format_version` (for example, `v2`), and an export timestamp.
- CSV: templates are exported with:
  - A metadata key/value section at the top using a header row `metadata_key,metadata_value`, followed by rows such as `template_name,<value>`, `intended_evaluator,<value>`, Likert scale description fields, and `export_format_version,<value>`, then a blank row.
  - A questions table with the same canonical headers as the XLSX `Questions` sheet.
- DOCX/PDF: exports embed the `export_format_version` marker via DOCX core properties (Subject) and a subtle PDF footer/metadata token, emit `(Required)`/`(Optional)` markers for every question, and follow the same logical structure as the XLSX criteria/questions so that system-generated files can be round-tripped with minimal warnings.
- DOCX/PDF: exports embed the `export_format_version` marker via DOCX core properties (Subject) and a subtle PDF footer/metadata token, emit `(Required)`/`(Optional)` markers for every question, and follow the same logical structure as the XLSX criteria/questions so that system-generated files can be round-tripped with minimal warnings.

### DOCX/PDF Canonical Formatting Rules

- **Typography**: All text uses Times New Roman. Body content (metadata lines, question text, optional required markers) renders at 12 pt; criterion headings and the “Open-ended questions” heading render at 14 pt; the template title renders at 26 pt.
- **Line spacing & paragraphs**: 1.5 line spacing is enforced globally. Body/list paragraphs have zero additional space before/after. Heading paragraphs use minimal spacing for hierarchy and `keep_with_next` so headings do not orphan from their lists.
- **Color & title rule**: Title and heading text use the canonical blue `#2F5597`. The title paragraph includes a thin rule (≈0.75 pt) in the same color.
- **Sections**: Title → metadata block (Intended evaluator / Likert scale) → criterion sections ordered by `order_index` with the heading format “{title} ({weight_pct}%)” → an “Open-ended questions” section when those prompts exist.
- **Lists**: Likert and open-ended prompts are emitted as ordered lists with `(Required)`/`(Optional)` markers appended per question to keep importer heuristics aligned. List paragraphs use `keep_together` so prompts do not split awkwardly across pages.
- **Margins & pagination**: Exports use 1″ margins on all sides. Multi-page templates must retain the same hierarchy without floating headings or duplicated numbering; automated regression tests cover this structure using canonical fixtures.

Legacy/external files:

- Importers recognize older encodings such as `QuestionType.LIKERT` / `QuestionType.OPEN_ENDED` and metadata key/value rows even when headers are missing, and treat missing or blank `export_format_version` as a best-effort, non-blocking warning.
- Legacy or external PDFs that do not match the current system-generated layout are parsed on a best-effort basis and emit explicit structural warnings when sections cannot be reliably reconstructed (for example, questions grouped under “General” due to missing headings).

### Preparing DOCX/PDF Templates for Import

- **Column mapping is XLSX/CSV-only**: DOCX/PDF rely on headings and ordered lists. The wizard hides column mapping for these formats and instead shows a parsing-tips callout. Always start from the canonical DOCX/PDF sample (or an export) when preparing content for admins.
- **Preserve section semantics**: Keep a metadata block at the top, then one heading per criterion using either Heading styles or obvious ALL CAPS/Title Case lines such as `INSTRUCTION CLARITY (40%)`. Always include a trailing “Open-ended questions” (or synonym such as “Comments”) section so open-ended prompts are not dropped.
- **Style-light tolerance**: Heading styles are recommended but not required. When they are missing, importer heuristics attempt to infer sections and emit medium-severity warnings noting inferred headings. These warnings appear on the Review step but do not block activation.
- **Ambiguous or missing headings**: If a section cannot be inferred confidently, its questions fall back to the “General” group. Structural warnings explain the fallback in both the modal (`general-warning-helper-modal`) and Review step (`general-warning-helper-review`), and admins must acknowledge them before activating an imported template.
- **Open-ended prompts**: Bullets or paragraphs under the open-ended section are treated as open-ended even when lazy authors omit `?` or use single-word prompts (“What”, “Comments”). If heuristics still flag them, admins should review the section in the preview rather than assume prompts were dropped.
- **Best-effort PDFs**: System-generated PDFs mirror DOCX structure and typically import without structural warnings. External PDFs inherit any heading ambiguity from their source, so admins should re-export from DOCX when possible. The wizard reiterates that continuing after structural warnings keeps the user on the Upload step until they manually proceed.
- **Warnings acknowledgement**: Any structural warning (missing headings, General grouping, exporter mismatch) requires acknowledgement on the Review step before activation. QA scripts cover both clean round-trips and the acknowledgement flow for style-light and ambiguous inputs.

Core Workflows
A University Admin enters the Evaluation Form page from the sidebar and sees a tabbed view of templates across All, Draft, Active, Assigned, and Archived. Each template row shows ID, template name, intended evaluator type, Likert scale range, status, version number, timestamps, and actions for viewing, editing, or archiving. Creating a new template or editing an existing one starts a multi-step wizard. In Step 1, the admin enters the template name, chooses an intended evaluator label (for example “For Students” or “For Department Heads”), and selects a Likert scale range (4-, 5-, or 7-point). In Step 2, they define between two and ten criteria with decimal weights, add quantitative Likert questions under each criterion (minimum two, maximum 25 per criterion), and optionally add up to five open-ended questions that always appear at the end. Each question—Likert or open-ended—shows a “Required” toggle (Likert defaults to required; open-ended defaults to optional) so admins can align the evaluator experience with the desired strictness. Validation guides them toward a total weight of 100 and surfaces per-criterion question requirements while still allowing “Save as draft” for incomplete templates. Blank question entries surface a confirmation dialog before save actions so admins can remove them or continue editing. When an admin attempts to navigate away from the builder with unsaved changes (for example, using Back to templates), the system shows a confirmation dialog offering Continue editing, Save as draft and leave, or Leave without saving. Removing an entire criterion uses an in-app confirmation that clearly states how many rating questions will be deleted with it. Step 3 enforces the question limits and required flags while admins add content. Step 4 renders an evaluator-style preview using the same components students and department heads will see, with inline indicators for required vs optional fields. Admins can save as Draft or attempt activation; if activation fails, the wizard keeps the template open in the Review step and displays the returned activation blockers so the admin understands exactly what to fix. Editing follows the same flow with prefilled data and the same draft vs activation behavior.

From the template list, an admin can quickly preview a template in a modal, open it in the wizard to edit, or initiate archival. Archival triggers a confirmation modal requiring a specific typed phrase (template code + “-Archive-Confirm”) to prevent accidental actions. Archiving sets the template to archived and moves it to the Archived tab while starting a 30-day countdown to permanent deletion. During that soft-delete window admins may unarchive the template—moving it back to Draft so they can adjust or reactivate it—but once the 30-day window lapses the template stays archived and the unarchive action is no longer available. At any point, if a template is assigned to an evaluation period, it is treated as locked from editing and archival until the assignment condition changes.

On the Evaluation Assignment page, the admin creates or edits a Period Assignment. They choose a school term, assessment period, and a start and end date-time, with enforced constraints on not starting in the past and ending after the start. For the 006 release, the assessment period selector is limited to the Midterms and Finals slices of each semester; other period labels remain reserved for future phases even if the backend can technically store them. They select a primary active template for student evaluators and, optionally, a different active template for department head evaluators. If a template’s intended evaluator type label does not match the role they are assigning it to, the system allows the assignment but shows a clear warning or confirmation modal asking them to confirm the mismatch. If no active templates exist, the page clearly informs the admin and links them back to form creation. Before saving, a summary shows all key details and provides a read-only preview link for external stakeholders. Saving the assignment sets the status of the involved templates to assigned and locks dependent resources for the duration of the period; when the evaluation period ends, the template status shifts back from assigned to active.

Period metadata is exposed through `GET /api/v1/evaluations/periods/meta`, keeping frontend validation aligned with backend configuration. All date/time inputs are interpreted as Philippine Standard Time (UTC+08:00) regardless of the admin’s browser locale; the UI copy calls this out beside the pickers and the summary dialog reiterates that the window uses PST. Backend `_validate_window` and frontend `validateForm()` read from the same config keys (`evaluation_min_window_days`, `evaluation_max_window_days`, `evaluation_max_start_lead_days`). Assessment-period values are constrained to the configured allow-list (midterm/final today) at both the API schema level and service enforcement, and missing `modality_id` values are rejected up-front now that the ORM/server defaults were removed.

Students see their evaluation tasks on their Dashboard in a table of pending evaluations for the current school year, semester, and assessment period. Each row is a faculty-subject combination with identifiers such as EDP code, faculty name, subject full name, subject code, subject type, and an action to start the evaluation. A search field lets them find specific teachers or subjects. Starting an evaluation opens a modal with the faculty and subject details, guidance about thoughtful and truthful responses, a countdown showing a recommended minimum completion time (for example, around one minute per evaluation by default), and the evaluation form defined by the assigned template. The countdown is advisory only and never blocks submission. Required questions—whether Likert or open-ended—must be answered before the Submit button is enabled; optional questions can be skipped without warnings. After submission, the evaluation disappears from the pending list and appears in the student’s Evaluation History. Department Heads use a similar Evaluate Faculty page, but their table lists faculty within their department, using columns such as school ID and faculty name, with the same start evaluation action. The underlying form content comes from the assigned template for department heads or, if configured, the shared template.

The Evaluation History page for each role lets users filter their past evaluations by term, assessment period, subject (for students), and time-related ordering, and search across all columns. Students see rows with term, assessment period, faculty name, subject, submission date, and an action to view details. Department heads see similar rows without subject, focusing on faculty name and submission date. Viewing details opens a read-only modal that uses the same layout as the evaluation form but with prefilled answers.

Behavior and Rules
Templates are saved as draft whenever they fail to meet all activation criteria. A template becomes active when it has a name, an intended evaluator label, a selected Likert scale range, between two and ten criteria whose decimal weights sum to 100, and at least two quantitative questions (but no more than 25) under each criterion. Open-ended questions remain optional, capped at five entries per template, and do not affect activation. Editing an active template switches it to draft until validations pass again at save. Assigning a template to a period sets its status to assigned and locks it from editing or archival. When the evaluation period ends, the template’s status reverts from assigned to active, making it available for future assignments. Version numbers provide optimistic locking: only the edit based on the latest version can be saved, and concurrent edits must detect and signal conflicts.

Intended evaluator type on templates functions primarily as a label. The system warns but does not hard-block assignments where the template’s label does not match the target evaluator group, leaving the final decision to the admin. Evaluation assignments only allow selection of active templates and block saves if the period timing rules are violated or if a dependent resource is being deleted. Period Assignments are editable until their start date-time; if the start time passes while an edit is in progress, the system blocks saving and explains that the period is now active and locked.

Role-based access ensures that students can evaluate only faculty teaching their enrolled subjects in the current term and assessment period, while department heads can evaluate only faculty within their department. Evaluators can submit a given evaluation only once. After submission, they cannot edit or resubmit that evaluation; any future resubmission paths based on admin decisions for flagged evaluations are intentionally out of scope for this iteration. Evaluation History shows only the evaluator’s own submissions.

Anonymity is a core rule: admins must not be able to access raw submissions in a way that ties responses to identifiable individual evaluators. Any future admin views of evaluations, including flagged ones, must be based on anonymized or aggregated data. During completion, client-side nudges detect patterns such as all identical scores and unusually fast completion times. These nudges are soft, dismissible, and never block submission. After submission, server-side checks flag evaluations as low confidence if quantitative scores have zero variance and all open-ended questions are left blank, and flag potential recycled content if open-ended responses appear duplicated. Recycled-content detection compares open-ended responses for text similarity using a configurable method and threshold so institutions can choose how sensitive they want detection to be. Thresholds and detection sensitivity are configured per university at an environment or code level and are not exposed as user-facing settings.

Edge Cases and Constraints
If an admin opens the Evaluation Assignment page and finds no active templates, the system must clearly block assignment creation and direct them to create or activate a template. If a template is currently in assigned status, any attempt to archive or permanently delete it must fail with a clear explanation that it is tied to one or more periods. Accessing evaluation links outside the defined evaluation window should be blocked with a clear message that the period is closed. Connectivity issues during submission must not corrupt stored data. Partial responses are not auto-saved: a submission either succeeds once in full or fails without storing any answers. If a submission attempt fails after the evaluator has submitted the form (for example, due to a timeout), re-opening the evaluation link must either allow a full re-submission if nothing was persisted, or explain that the evaluation has already been submitted and direct the evaluator to their Evaluation History. The 30-day archival window is fixed and may impact how long admins expect historical templates to remain recoverable, so communication around permanent deletion timing should be consistent.

Acceptance Scenarios
Given a University Admin who creates a new template, when they enter a name, evaluator label, Likert scale, valid criteria counts (2–10) with weights summing to 100, at least two quantitative questions (≤25) per criterion, and no more than five open-ended questions, then confirm through the preview and confirmation modal, then the system saves the template as active and shows it under the Active tab with correct metadata and version. Given an admin who saves a template with missing or invalid elements, such as incomplete criteria, incorrect total weights, or insufficient question counts, when they confirm, the modal explains what is missing, and if they proceed, the template is saved as draft and appears in the Draft tab with blockers listed.

Given at least one active template, when an admin creates a Period Assignment with a future start date-time, a later end date-time, selects an active template labeled “For Students” as the primary student form, and selects a template labeled “For Department Heads” as the optional department head form, and confirms via the summary view, then the assignment is created, both templates move to assigned status, and dependent resources cannot be edited. If the admin selects a template labeled for the “wrong” evaluator group, the system shows a warning modal; if they confirm, the assignment still succeeds. After the period ends, both templates automatically update back to active status.

Supersede note: the blanket assigned-template edit lock described above is now refined by `docs/planning/plans/plan-evaluation-template-assigned-edit-and-selective-cascade.md`. Treat this paragraph as historical baseline behavior; current code keeps assigned-template archive protection but allows some assigned-template edits while every live linked assignment is still scheduled and outside the action-lock window.

Given a student with pending evaluations listed on their Dashboard, when they start an evaluation, see the thoughtful response guidance and countdown, fill out the form, possibly triggering non-blocking nudges, and submit within the defined window, then the evaluation is accepted, removed from the pending list, and appears in Evaluation History with accurate term and submission date, and the detail view shows their exact responses in read-only form. If they attempt to revisit or re-submit the same evaluation, the system must prevent it and clarify that the evaluation has already been submitted. Given a department head who submits an evaluation with zero variance scores and no qualitative responses, the evaluation is accepted, recorded, and flagged on the server side without changing their experience.

Assumptions
This spec assumes that user authentication and role management are already in place and accurately distinguish University Admins, Students, and Department Heads, and that enrollment, subject, faculty, and department data are accessible and up to date. It assumes an existing or planned Evaluation Management area that can house the Evaluation Assignment page and related functionality. It assumes there is a way to store evaluation responses, associate them with templates, terms, and evaluator roles, and support anonymized views for admins. It also assumes that per-university configuration for timing thresholds and variance rules can be managed at a code or environment level and that changes follow normal deployment processes rather than being adjusted by end users.

Open Questions
One open question is how template status should behave when the same template is assigned to multiple periods, possibly overlapping. The current rule is that templates move from assigned back to active when a period ends, but it is not defined whether this should happen only once all associated periods have ended. This matters for preventing premature unlocking of templates that are still in use elsewhere.

Another open question is what exact information will be shown in future anonymized admin views of flagged evaluations, such as whether aggregation happens at subject, section, department, or term level. This impacts both the perceived strength of anonymity guarantees and the usefulness of flagged data for quality review and is intentionally deferred to a later spec focused on admin review tools.

Success Criteria
This feature set is successful if University Admins can independently create, activate, assign, and archive evaluation forms, and schedule evaluation periods without technical assistance. Students and Department Heads should reliably see the correct set of pending evaluations for each term and assessment period, complete them once, and later access their own Evaluation History with confidence that their identities are protected. Operationally, support requests about missing or incorrect forms, awkward flows, or accidental deletions should be low. Institution-level stakeholders should observe stable or improved response rates and a reduction in clearly low-effort submissions, with flagged evaluations coming in at a manageable volume. Over multiple terms, the university should be able to reuse and iteratively improve templates while maintaining a clear audit trail of versions and assignments.

Glossary
Evaluation Form Template is a reusable configuration of criteria, questions, and Likert scale used to collect evaluations from a given evaluator group. Evaluation Period or Period Assignment is a scheduled window tied to a specific term and assessment period during which designated evaluators use specific templates. Likert Scale is a numeric response scale such as 4-point, 5-point, or 7-point used for quantitative questions. Criterion is a high-level aspect of teaching being evaluated, with an associated weight contributing to the overall score. Assessment Period refers to a sub-phase of a term, such as Midterms or Finals. EDP Code is an internal class or section identifier linking a student to a specific faculty-subject combination. Evaluation History is the list of evaluations previously submitted by a given student or department head, accessible only to that evaluator.
```

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Admin Manages Evaluation Templates (Priority: P1)

University Admins can create, edit, activate, and archive reusable evaluation templates with clear lifecycle rules so that future periods can reuse and iterate on consistent forms without developer involvement.

**Why this priority**: Without reliable template management, the rest of the evaluation lifecycle cannot function; this is the foundation for all downstream assignments and submissions.

**Independent Test**: Start from an empty Evaluation Form page, create and activate a template that meets all rules, edit it, and archive it while observing correct status transitions, validation messages, and visibility in the appropriate tabs.

**Acceptance Scenarios**:

1. **Given** a University Admin on the Evaluation Form page with no existing templates, **When** they create a template with a name, intended evaluator label, chosen Likert scale, between two and ten criteria with weights totaling 100, at least two quantitative questions (≤25) per criterion, and no more than five open-ended questions, then confirm through preview and confirmation, **Then** the template is saved as active, appears in the Active tab with correct metadata and version, and is visible in All. Step 3 preview is a client-side rendering based on the current wizard state, using the shared evaluator question components, and does not require a separate backend endpoint; the confirmation step saves the template using the standard template save behavior.
2. **Given** an Admin editing an existing template, **When** they save changes that break activation rules (for example weights not totaling 100 or missing questions), **Then** the system clearly lists what is missing or invalid, saves the template as draft if they proceed, and the template appears under Draft with updated details and version.
3. **Given** an active template that is not currently assigned to any evaluation period, **When** the Admin initiates archival, confirms via a typed phrase, and completes the action, **Then** the template moves to the Archived tab, is removed from Active, and shows a clear indication of the 30-day recovery window before permanent deletion.

---

### User Story 2 - Admin Configures Evaluation Period Assignments (Priority: P1)

University Admins can configure evaluation periods by selecting a school term, assessment period, and date range, and assigning appropriate templates for students and department heads so that evaluation tasks are correctly generated within defined windows.

**Why this priority**: Period assignments tie templates to real academic cycles; without them, evaluators never receive concrete tasks and the evaluation program cannot run.

**Independent Test**: From the Evaluation Assignment page, create a Period Assignment with valid timing and templates, verify that templates move to assigned status and become locked, and confirm that attempting invalid assignments or edits yields clear blocking messages.

Supersede note: the blanket assigned-template edit lock described here is now refined by `docs/planning/plans/plan-evaluation-template-assigned-edit-and-selective-cascade.md`. Keep using this paragraph as historical context, but use the follow-up plan as the execution source for the current assigned-template edit/archive behavior.

**Acceptance Scenarios**:

1. **Given** at least one active template labeled for students and one active template labeled for department heads, **When** the Admin creates a Period Assignment with a future start date-time, a later end date-time, selects the student template as the primary evaluator form and the department head template as the optional form, and confirms via a summary view, **Then** the assignment is created, both templates move to assigned status, and actions to edit or archive them are disabled for the duration of the period.
2. **Given** an Admin choosing a template whose intended evaluator label does not match the target evaluator group, **When** they attempt to save the assignment, **Then** the system shows a prominent warning explaining the mismatch and offers a clear choice to cancel or proceed, and if they confirm, the assignment still succeeds using that template.
3. **Given** an Admin who attempts to set a start date in the past or an end date earlier than the start (or outside allowed duration/lead limits), **When** they try to save the assignment, **Then** the system blocks the save, highlights the invalid fields, and explains that periods must start in the future, last at least three days but not more than forty-five days, and cannot start more than one year ahead.
4. **Given** an Admin who has not selected an active school year (AY range), semester, or modality, **When** they attempt to open the summary or submit, **Then** the UI blocks submission, explains which selection is missing or inactive, and links to the inline School Year Manager if a new catalog entry is needed; backend validation mirrors these checks.
5. **Given** an Admin reviewing the summary modal before scheduling, **When** they are prompted to type the confirmation phrase (e.g., `SCHEDULE`), **Then** the Confirm button stays disabled until the phrase matches exactly, ensuring deliberate confirmation similar to destructive actions elsewhere in the product.
6. **Given** an Admin opening the Evaluation Assignment page when no active templates exist, **When** they try to create a new assignment, **Then** the page clearly explains that at least one active template is required, blocks assignment creation, and offers a direct route back to the template creation flow.

**Window validation rules**: Period windows MUST observe the configurable evaluation settings (defaults: minimum 3 days, maximum 45 days, maximum lead 365 days). Both frontend and backend enforce these limits with consistent, user-friendly error messages so admins can correct misconfigured windows quickly.

**Academic metadata requirements**: Every period references a concrete school year and semester (via `school_terms.id`) plus a modality. Admins can only select active tenant-owned or global school years; inactive or historical rows surface as read-only entries in the manager and are excluded from selectors.

---

### User Story 3 - Students Complete One-Time Faculty Evaluations (Priority: P1)

Students can see all their pending evaluations for the active term and assessment period, complete each evaluation once per faculty or faculty–subject pair using the assigned template, and later review their own submissions in Evaluation History.

**Why this priority**: Student evaluations are a primary source of faculty feedback; providing a simple, trustworthy flow for them is central to the value of the system.

**Independent Test**: Seed a student with multiple faculty-subject combinations for a given period, verify pending tasks on the Dashboard, complete an evaluation within the active window, confirm removal from pending and appearance in Evaluation History, and ensure repeat submissions are blocked.

**Acceptance Scenarios**:

1. **Given** a student with pending evaluations for the current term and assessment period, **When** they visit their Dashboard, **Then** they see a table of pending evaluations listing at least the faculty name, subject details, and an action to start each evaluation, with search or filter controls to find specific rows.
2. **Given** a student starting an evaluation from the Dashboard, **When** a modal or page opens showing faculty and subject details, clear guidance encouraging thoughtful responses, a non-blocking countdown representing recommended minimum completion time, and the evaluation form defined by the assigned template, **Then** the student can complete all questions and submit within the active window.
3. **Given** a successful submission, **When** the student returns to the Dashboard or refreshes the view, **Then** the completed evaluation is removed from the pending list and a corresponding record appears in Evaluation History with correct term, assessment period, faculty, subject, and submission timestamp.
4. **Given** a student who already submitted an evaluation for a specific faculty or faculty–subject combination in the current period, **When** they attempt to open or resubmit that evaluation again, **Then** the system prevents a second submission and explains that the evaluation has already been completed.

---

### User Story 4 - Department Heads Evaluate Faculty and Review History (Priority: P2)

Department Heads can complete evaluations for faculty within their department during active periods and later review their own submissions in an Evaluation History tailored to their role.

**Why this priority**: Department Heads provide a complementary perspective to student feedback and need a focused way to evaluate their faculty while trusting that their submissions are handled responsibly.

**Independent Test**: Configure a Period Assignment that includes a department head template, sign in as a Department Head with eligible faculty, submit evaluations until all tasks are completed, and verify both the Evaluate Faculty view and Evaluation History behave correctly.

**Acceptance Scenarios**:

1. **Given** a Department Head with eligible faculty in their department and an active evaluation period, **When** they open the Evaluate Faculty page, **Then** they see a table of faculty rows with identifiers such as faculty name and school ID, scoped only to their department, and an action to start evaluations, along with basic filters and search across the table.
2. **Given** a Department Head starting an evaluation, **When** they complete and submit the form defined by the assigned template within the active window, **Then** the evaluation is recorded, the faculty row is removed from the pending list, and an entry appears in their Evaluation History with faculty name and submission date.
3. **Given** that Evaluation History is meant to be private to each evaluator, **When** a Department Head views their history, **Then** they can only see their own submissions and cannot see or infer which students or other evaluators submitted feedback on the same faculty.

---

### User Story 5 - Anonymity, Nudges, and Integrity Flags (Priority: P2)

The evaluation system protects evaluator anonymity while using gentle prompts and integrity checks to discourage low-effort submissions and flag suspicious patterns without disrupting legitimate evaluators.

**Why this priority**: Trust in evaluation data depends on both protecting evaluator identities and ensuring that obviously low-quality responses are identified for later review without intimidating or blocking users.

**Independent Test**: Walk through submissions that include identical scores, very fast completion times, empty open-ended responses, and duplicated text; verify that evaluators see only soft nudges, while stored records receive appropriate flags that are not visible to evaluators.

**Acceptance Scenarios**:

1. **Given** a student or Department Head filling out an evaluation, **When** they appear to complete the form unusually quickly or select the same score for all questions, **Then** the system shows a dismissible nudge encouraging more thoughtful responses without blocking submission.
2. **Given** an evaluation submission where quantitative scores show zero variance and all open-ended questions are left blank, **When** the system records the submission, **Then** the evaluation is still accepted but is tagged internally as low confidence so that admins can treat it differently in future analytics.
3. **Given** multiple evaluations where open-ended responses contain duplicated or near-duplicated content, **When** these submissions are stored, **Then** the system flags them internally as potential recycled content while maintaining evaluator anonymity and leaving the evaluator experience unchanged.
4. **Given** administrators accessing evaluation-related data through any future reporting or review tools, **When** they view flagged evaluations, **Then** they never see information that directly identifies individual evaluators; details are restricted to aggregated views that are primarily at the faculty–subject–section–term (class) level when there are at least a configurable minimum number of distinct evaluators (for example, five), and otherwise are either suppressed or rolled up into a higher-level aggregation such as department-by-term.

---

### User Story 6 - Role-Based Access and Evaluation Windows (Priority: P2)

Only authorized users can initiate and submit evaluations during defined evaluation windows, and attempts outside of those boundaries are handled gracefully with clear messaging.

**Why this priority**: Proper access control and timing rules prevent misuse, maintain fairness, and avoid confusion when periods open or close.

**Independent Test**: Attempt to access evaluation links as different roles, both inside and outside an active period, verify that only eligible evaluators can submit within the window, and confirm that other attempts receive clear, non-technical explanations.

**Acceptance Scenarios**:

1. **Given** a student or Department Head outside the current term or assessment period, **When** they attempt to access a direct evaluation link, **Then** the system blocks access and shows a clear message that the evaluation period is closed or not yet open, without exposing implementation details.
2. **Given** a user who is not enrolled in the relevant subject (student) or not responsible for the relevant department (Department Head), **When** they try to access an evaluation for that faculty or subject, **Then** the system prevents access and explains that they do not have permission to evaluate this entry.
3. **Given** an Admin editing a Period Assignment close to its start time, **When** the start time passes while they are modifying details, **Then** the system blocks saving changes and clearly communicates that the period is now active and locked, prompting them to create a new assignment if changes are required.

---

### User Story 7 - Evaluation History Browsing and Search (Priority: P3)

Evaluators can browse, filter, and search their own Evaluation History to confirm what they submitted and when, without exposing others’ data.

**Why this priority**: Visibility into past submissions builds trust, reduces repeat questions, and helps evaluators understand their own participation in the evaluation program.

**Independent Test**: Populate a mix of evaluations across multiple terms and assessment periods for a given evaluator, verify filters and search behavior, and confirm that detail views are accurate and read-only.

**Acceptance Scenarios**:

1. **Given** a student with multiple submitted evaluations, **When** they open Evaluation History and filter by term, assessment period, subject, or sort order, **Then** the list updates accordingly and only shows their own submissions.
2. **Given** a Department Head with a long history of evaluations, **When** they search by faculty name or adjust sorting by submission date, **Then** the results update predictably and remain scoped to their own entries.
3. **Given** an evaluator opening the detail view of a past evaluation from the history list, **When** the modal or page loads, **Then** it uses the same basic layout as the original evaluation form, shows their saved answers in read-only mode, and provides clear context such as faculty name, term, and assessment period.

### Edge Cases

- Admin opens the Evaluation Assignment page while no active templates exist; they must be clearly informed that an assignment cannot be created and guided back to template creation rather than seeing an empty or misleading screen.
- Admin attempts to archive or permanently delete a template that is currently assigned to one or more active or future periods; the action must be blocked with a clear explanation of the dependency and guidance on how to proceed.
- Evaluator opens an evaluation link before the start of the assigned period or after the end date-time; access must be blocked with a concise explanation that the evaluation window is not open.
- A student or Department Head loses connectivity, closes the browser, or times out mid-evaluation; the system must ensure that any partially submitted data does not corrupt stored evaluations and clearly communicates the outcome if the evaluator attempts to resubmit.
- An Admin edits a Period Assignment up to the moment its start date-time is reached; if the time passes during editing, the save must fail with a clear message that the period is now active and cannot be changed.
- Multiple admins attempt to edit the same template or Period Assignment concurrently; only the edit based on the latest version should succeed, and conflicts must be detected and explained without exposing technical details about version control.
- Evaluators complete evaluations in a way that triggers multiple nudges (for example, very fast completion and identical scores); nudges must remain non-blocking, avoid shaming language, and not prevent submission.
- Evaluators attempt to manipulate the system by repeating identical open-ended responses across many submissions; evaluations must still be accepted while being flagged internally, and evaluators should not receive punitive messaging.
- Users with overlapping roles (for example, someone who is both a student and a Department Head) access evaluation areas; they must see the correct views and tasks for each role without cross-contaminating data.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST provide an Evaluation Form page for University Admins with tabbed views (for example, All, Draft, Active, Assigned, Archived) that list templates with key metadata such as name, status, intended evaluator type, scale, version, and timestamps.
- **FR-002**: The system MUST allow University Admins to create templates through a guided multi-step flow that captures template name, intended evaluator label, chosen Likert scale range, and between two and ten weighted criteria whose percentages sum to 100.
  - Saves as Draft while weights/question counts are still in progress, but requires all criteria to be structurally valid before persisting.
- **FR-003**: The system MUST require that the sum of all criterion weights equals 100 before a template can be activated, and MUST explain validation errors in plain language if this condition is not met.
- **FR-004**: The system MUST allow Admins to add between two and twenty-five quantitative (Likert) questions under each criterion and up to five optional open-ended questions that always appear at the end of the form.
- **FR-004a**: The system MUST expose a “Required” toggle for both Likert and open-ended questions (Likert defaults to required; open-ended defaults to optional) and MUST block evaluator submissions that omit any question marked as required.
- **FR-005**: The system MUST treat templates that do not meet activation rules as drafts and MUST only mark a template as active when it meets all defined criteria (required fields complete, 2–10 criteria with weights totaling 100, and per-criterion question counts between 2 and 25).
- **FR-006**: The system MUST present a preview step that shows the evaluation form as evaluators will see it and a confirmation step that clearly indicates whether activation criteria are satisfied before saving.
- **FR-007**: The system MUST allow Admins to archive active or draft templates that are not assigned, require a typed confirmation phrase before archival, and move archived templates into an Archived view with a clear indication of a 30-day soft-delete window.
- **FR-010**: The system MUST allow Admins to unarchive templates during the 30-day soft-delete window, returning them to Draft. Unarchive attempts outside the window or on non-archived templates must be rejected with a clear message.
- **FR-008**: The system MUST prevent editing or archival of templates that are currently in assigned status and MUST explain that these templates are locked due to active or future period assignments.
- **FR-009**: The system MUST provide an Evaluation Assignment page where Admins can configure a Period Assignment by selecting school term, assessment period, and a start and end date-time with the rule that the start must not be in the past and the end must be after the start.
- **FR-010**: The system MUST allow Admins to assign one active template for students and, optionally, a different active template for Department Heads, and MUST warn but not block if the template’s intended evaluator label differs from the target group.
- **FR-011**: The system MUST consider a template assigned whenever there exists at least one non-ended Period Assignment that references it (that is, any referencing period whose state is scheduled or active), MUST keep the template read-only for the duration of any such periods, and MUST revert the template back to active only after all referencing periods have ended.
- **Supersede note for FR-008 / FR-011**: The blanket assigned-template read-only rule is now refined by `docs/planning/plans/plan-evaluation-template-assigned-edit-and-selective-cascade.md`. Use that plan as the decision source for current assigned-template edit/archive behavior and treat the older blanket rule here as historical context.
- **FR-011a**: The system MUST provide, for each template, a Usage or Assignments view listing all associated evaluation periods with period name, term, start and end dates, current state (for example, Scheduled, Active, Ended), evaluator role, and summary counts such as how many assignments are active versus scheduled.
- **FR-011b**: The system MUST provide an Evaluation Periods list where Admins can see all periods (past, present, and future) along with their assigned template or templates for each evaluator group.
- **FR-011c**: The system MUST allow Admins to unassign a template only from scheduled (not-yet-started) periods, MUST prevent unassigning from Active or Ended periods, and MUST update template status to active when unassigning causes no non-ended periods to reference that template.
- **FR-012**: The system MUST prevent saving a Period Assignment when required templates are inactive, deleted, or otherwise unavailable and MUST direct the Admin to resolve template issues before proceeding.
- **FR-013**: The system MUST generate a clear, human-readable summary of each Period Assignment before final confirmation, including term, assessment period, window timing, and selected templates.
- **FR-013a**: Period windows MUST be validated against configurable minimum duration (default 3 days), maximum duration (default 45 days), and maximum lead time (default 365 days before start) on both frontend and backend layers; violations MUST return consistent, user-friendly errors.
- **FR-014**: The system MUST present pending evaluations to students on their Dashboard as a list or table scoped to the current term and assessment period, with each row showing at least faculty, subject identifiers, and a clear action to start the evaluation.
- **FR-015**: The system MUST present pending evaluations to Department Heads on an Evaluate Faculty page showing only faculty within their department, with a clear action to start each evaluation.
- **FR-016**: The system MUST ensure that each evaluator can submit at most one evaluation per defined faculty or faculty–subject combination in a given period, and MUST block any attempt to resubmit with a clear explanation.
- **FR-017**: The system MUST provide an Evaluation History page for students and Department Heads that shows only their own submitted evaluations and supports filtering by term and assessment period, as well as searching and sorting by key columns.
- **FR-018**: The system MUST display evaluation details in a read-only view that mirrors the structure of the original form and prominently shows contextual information such as faculty name, term, and assessment period.
- **FR-019**: The system MUST enforce role-based access so that students can only evaluate faculty linked to their enrolled subjects for the current term and assessment period, and Department Heads can only evaluate faculty within their own department.
- **FR-020**: The system MUST block access to evaluation links when the corresponding evaluation period is not active and MUST present a clear message that the evaluation window is either closed or not yet open.
- **FR-021**: The system MUST preserve evaluator anonymity in all admin-facing data views by preventing any direct linkage between specific evaluators and their responses, including for flagged evaluations and history views.
- **FR-022**: The system MUST display non-blocking nudges during form completion when patterns suggest rushed or low-effort responses (such as identical scores or very fast completion time), and MUST allow evaluators to dismiss these prompts and proceed.
- **FR-023**: The system MUST perform integrity checks after submission to flag evaluations as low confidence when quantitative scores show zero variance and all open-ended questions are blank, and to mark potential recycled content when open-ended responses are duplicated across submissions.
- **FR-024**: The system MUST allow connectivity disruptions or browser closure during completion without corrupting stored evaluations and MUST provide a clear outcome message if the evaluator attempts to re-open or resubmit.
- **FR-025**: The system MUST prevent conflicting edits to templates and Period Assignments so that if two admins edit the same item at the same time, only changes based on the latest version are saved and any other attempt is rejected with a clear, human-readable explanation.
- **FR-026**: The system MUST ensure that any future admin-facing interfaces that surface flagged evaluations describe aggregation levels and access constraints consistent with the anonymity rules defined in this specification; details of presentation and grouping remain a later design decision.

### Key Entities *(include if feature involves data)*

- **Evaluation Template**: A reusable configuration describing the evaluator group, Likert scale range, two to ten weighted criteria contributing to an overall score, associated quantitative questions (2–25 per criterion) and up to five open-ended questions, status (draft, active, assigned, archived), version number, and timestamps. Draft templates store any blockers explaining why activation is not yet allowed.
- **Period Assignment (Evaluation Period)**: A configuration that ties one or more evaluation templates to a specific school term and assessment period, with defined start and end date-time, and records which evaluator groups (students, Department Heads) should use which templates. In the database this is concretely represented by the `evaluation_periods` table (and its related assignment table) described in the data model.
- **Evaluation Task**: A derived association between an evaluator (student or Department Head), a target faculty member or faculty–subject combination, and a Period Assignment, representing a pending opportunity to submit an evaluation during the active window.
- **Evaluation Submission**: A completed evaluation response containing selected scores per question, text responses to open-ended questions, internal flags (for example, low confidence, potential recycled content), submission timestamp, and links to the originating template, period, evaluator role, and evaluated faculty or faculty–subject.
- **Evaluator**: A person in the role of student or Department Head participating in the evaluation process, defined in terms of their relationship to subjects, departments, and evaluation tasks; identities are protected in admin views.
- **Faculty Member**: A teacher or instructor associated with one or more subjects and departments, serving as the target of evaluations and linked to Evaluation Tasks, Submissions, and Period Assignments in a way that does not expose evaluator identities.
- **Subject / Faculty–Subject Pair**: The combination of a subject and a faculty member, often identified by codes such as EDP, used to scope student evaluations so that each subject-faculty pairing generates at most one evaluation per period for each student.
- **Evaluation History View**: The role-specific representation of an evaluator’s own submissions, supporting filtering and searching across terms, assessment periods, faculty, subjects, and dates while excluding any data belonging to other evaluators.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: At least 95% of templates that meet defined activation rules appear as active and available for assignment within one minute of being saved, with no mismatches between template status and validation rules in test datasets.
- **SC-002**: 100% of Period Assignments created with valid timing rules and available templates result in correct template status changes to assigned at the start of the period and back to active when the period ends, according to the clarified multi-period rule.
- **SC-003**: For evaluators with pending tasks, at least 95% report that they can locate and complete an evaluation from their Dashboard or Evaluate Faculty view in under three minutes under normal conditions during user testing.
- **SC-004**: The system prevents repeat submissions for the same faculty or faculty–subject combination in 100% of tested cases, while still allowing evaluators to view their own submitted responses in Evaluation History.
- **SC-005**: Evaluation History accurately reflects submitted evaluations with correct term, assessment period, faculty, subject (where applicable), and submission date in 100% of test cases, with no cross-contamination between different evaluators’ histories.
- **SC-006**: In controlled tests, anonymity protections ensure that no admin-facing view allows a tester to reliably link a specific evaluator identity to a specific evaluation submission, including for flagged evaluations.
- **SC-007**: At least 80% of obviously low-effort test submissions (for example, all identical scores with no text responses) are flagged as low confidence, while fewer than 5% of clearly thoughtful submissions are incorrectly flagged, as measured in evaluation test runs.
- **SC-008**: Support tickets or internal reports specifically related to missing evaluations, incorrect access, or confusion about period windows are reduced or remain low (for example, fewer than five such tickets per term) once the feature is in regular use.
- **SC-009**: In user testing, at least 90% of students and Department Heads express confidence that their identities are protected when submitting evaluations, based on post-task survey responses.

## Assumptions & Dependencies

- Assumption: Role management and authentication already distinguish University Admins, Students, and Department Heads and enforce basic authorization for accessing dashboards and management pages.
- Assumption: Enrollment, subject, faculty, department, and term data are accurate and accessible so that evaluation tasks can be generated correctly for each evaluator.
- Assumption: Recommended minimum completion time for countdown messaging is set to a reasonable default by the organization (for example, around one minute for a standard form) and may be adjusted without changing the core behavior of non-blocking nudges.
- Assumption: Thresholds for low-confidence flags and recycled content detection are configurable at an institutional level outside of this specification, following normal operational processes.
- Dependency: There is a stable Evaluation Management area or equivalent navigation entry point where Evaluation Form, Evaluation Assignment, and evaluator-facing pages can live.
- Dependency: Storage for evaluation submissions can associate responses with templates, terms, evaluator roles, and evaluated faculty or faculty–subject combinations while enforcing anonymity in admin-facing views.
- Dependency: Reporting or analytics tools that consume flagged evaluations will be designed in later iterations to honor the anonymity and aggregation expectations defined here; this feature does not introduce new admin review or analytics screens but ensures stored evaluations and flags are compatible with future aggregated, anonymized views.
