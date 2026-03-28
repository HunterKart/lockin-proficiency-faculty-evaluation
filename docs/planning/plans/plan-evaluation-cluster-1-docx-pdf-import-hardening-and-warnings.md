# Evaluation Templates — DOCX/PDF Import Hardening and Warning Behavior Plan

Cluster: **1 of 4** (DOCX/PDF template import hardening).

This document is the implementation-ready plan for hardening DOCX/PDF imports for evaluation templates. It focuses on making imports more resilient for non-technical admins, improving detection of open-ended questions and criteria, clarifying when column mapping applies, and ensuring that all lossy or ambiguous parsing behaviors surface clear warnings in the Template Wizard.

It refines and extends:

-   `docs/planning/plans/plan-evaluation-template-imports.md`
-   `docs/planning/plans/plan-evaluation-cluster-2-template-export-roundtrip-consistency.md`
-   `docs/planning/plans/plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md`
-   `specs/006-faculty-evaluation-flow/spec.md`
-   `specs/006-faculty-evaluation-flow/contracts/templates.yaml`

No code changes should occur until this plan is explicitly approved.

## References (current implementation)

-   Template Wizard (import UI and warnings modal):
    -   `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx`
    -   `apps/frontend/src/features/evaluations/admin/TemplateWizardPage.tsx`
-   Template import implementation and heuristics:
    -   `apps/backend/app/services/evaluations/template_importer.py`
    -   `apps/backend/tests/api/test_evaluation_templates.py`
-   Template export (for DOCX/PDF round-trip behavior):
    -   `apps/backend/app/services/evaluations/template_exporter.py`
    -   `apps/backend/app/api/v1/endpoints/evaluations_templates.py`
-   Specs and contracts:
    -   `specs/006-faculty-evaluation-flow/spec.md`
    -   `specs/006-faculty-evaluation-flow/contracts/templates.yaml`
-   QA artefacts and prompts:
    -   The original critical post-manual-QA prompt from the planning session (not retained in the repository).
    -   DOCX/PDF samples and exports captured during manual QA, now stored under `docs/manual-qa/assets/evaluation-templates/` and the backend UCLM fixture directory.

## Scope

In scope:

-   Clarifying and implementing the intended behavior of the metadata step for DOCX/PDF imports:
    -   Why column mapping is not shown (or how equivalent mapping is provided).
    -   What admins should expect for these formats vs XLSX/CSV.
-   Strengthening DOCX/PDF parsing heuristics:
    -   Reliable detection of criteria, questions, and especially open-ended questions in reasonably structured documents.
    -   More forgiving behavior for non-technical admins who use “Normal” text instead of formal Word styles but follow the visual structure of the samples.
-   Ensuring all structural and semantic parsing issues for DOCX/PDF:
    -   Are detected wherever reasonably possible.
    -   Are surfaced via the “Import warnings detected” modal and the Review step.
-   Aligning sample DOCX/PDF templates with the parsing heuristics:
    -   So that samples serve as true “canonical examples” of what the importer expects and can handle robustly.
-   Adding tests and QA guidance so DOCX/PDF imports remain stable as the system evolves.
-   Distinguishing clearly between:
    -   Current system-generated DOCX/PDF exports that follow the canonical, versioned layout (Clusters 2 and 3).
    -   Legacy system-generated documents and external DOCX/PDF files that only loosely resemble the samples and therefore require more heuristic, best-effort parsing.

Out of scope:

-   Arbitrary parsing of highly irregular DOCX/PDF documents that do not resemble the samples in structure or intent; these remain best-effort.
-   Changes to export formatting beyond what is already covered in the DOCX/PDF parity and export-consistency plans.

## Relationship to existing plans

-   `plan-evaluation-template-imports.md`:
    -   Remains the high-level import/export plan.
    -   This document narrows in on DOCX/PDF imports and clarifies behaviors that were exposed as brittle during manual QA.
-   `plan-evaluation-cluster-2-template-export-roundtrip-consistency.md`:
    -   Defines expectations for exports and round-trip behavior.
    -   This plan ensures the importer can reliably handle DOCX/PDF exports produced by our own system and surface appropriate warnings for others.
-   `plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md`:
    -   Governs the visual appearance of DOCX/PDF outputs.
    -   This plan focuses on semantic parsing and warning behavior, assuming those visual rules are in place.

Where semantic parsing and visual formatting concerns intersect, this plan governs parsing and warnings; the parity plan governs typography and layout.

Versioned vs heuristic paths:

-   For current system-generated DOCX/PDF exports that:
    -   Carry a recognizable `export_format_version`, and
    -   Follow the canonical layout defined in Cluster 3 (metadata block, criteria sections, final “Open-ended questions” section),
        the importer should use a simplified, strict parsing path that assumes this structure and does not depend heavily on general-purpose heuristics or synonyms.
-   For legacy system-generated or external DOCX/PDF files that:
    -   Lack a recognized `export_format_version`, or
    -   Deviate significantly from the canonical layout,
        the importer should fall back to the layered heuristic pipeline (style-based, text-based, indentation-based) with confidence scoring and warnings.

## Source of truth and maintenance

-   Treat this cluster plan as the primary source of truth for DOCX/PDF import heuristics and warning behavior.
-   During implementation:
    -   Use the “Implementation Tasks (Checklist)” section to track progress by toggling `[ ]` → `[x]` as tasks are completed.
    -   Update this document whenever parsing rules or warning classifications change so it stays aligned with actual behavior.
-   Once all tasks and acceptance criteria in this cluster are satisfied:
    -   Mark the checklist items as completed.
    -   Update `docs/planning/plans/plan-evaluation-template-imports.md` to note that Cluster 1 (DOCX/PDF import hardening) is fully delivered.
-   When all four clusters (1–4) are complete:
    -   `plan-evaluation-template-imports.md` can be marked as fully complete for the evaluation templates import/export and assignment hardening scope.

---

## Issue 1 — Column Mapping Behavior and Messaging for DOCX/PDF Imports

### Current behavior (from QA)

-   For XLSX/CSV imports:
    -   The metadata step exposes an optional “column mapping” section.
    -   Admins can map spreadsheet columns to expected fields (e.g. question text, type, criterion).
    -   The importer responds appropriately to deliberate mistakes in the sample files, with clear warnings.
-   For DOCX/PDF imports:
    -   The column mapping section does not appear at all on the metadata step.
    -   It is unclear whether this is intentional (because DOCX/PDF are not column-based) or a missing feature.
    -   No explanation is provided in the UI, which may confuse admins who expect mapping to be available for all formats.

### Target behavior

-   DOCX and PDF imports should:
    -   Not expose a column-mapping UI (since these formats are not columnar).
    -   Clearly communicate that:
        -   Column mapping is intentionally unavailable for DOCX/PDF.
        -   Parsing relies on structural and textual heuristics instead.
    -   Provide a brief “how it works” summary so admins know what to expect.

### Plan of change

Backend:

-   No direct changes required for column mapping: DOCX/PDF import paths remain mapping-free.

Frontend:

-   Metadata step behavior:
    -   When the selected file format is DOCX or PDF:
        -   Hide the column-mapping section entirely.
        -   Show a short info box or helper text such as:
            -   “Column mapping is only available for XLSX/CSV files. DOCX/PDF imports rely on headings and layout to detect criteria and questions. Use the sample templates as a guide for structure.”
    -   For XLSX/CSV:
        -   Keep current column-mapping behavior unchanged.

### Acceptance criteria

-   When importing a DOCX or PDF:
    -   The metadata step does not render any column-mapping UI.
    -   An info box or helper text clearly states that column mapping applies to XLSX/CSV only and briefly explains DOCX/PDF parsing expectations.
-   When importing XLSX/CSV:
    -   Existing column-mapping behavior remains unchanged.
-   Manual QA:
    -   Admins performing QA on DOCX/PDF imports no longer report confusion about missing column mapping for these formats.

---

## Issue 2 — Robust Detection of Open-ended Questions in DOCX/PDF

### Current behavior (from QA)

-   Example from manual QA:
    -   A DOCX file uses the recommended structure and expected formatting:
        -   Proper title.
        -   Criteria headings.
        -   Likert questions under each criterion.
        -   A single open-ended question labeled “Comments” at the end.
    -   Upon import:
        -   Most content is correctly read and imported.
        -   The open-ended “Comments” question does not appear anywhere in the resulting template.
-   This suggests:
    -   The parser does not consistently detect open-ended questions in DOCX/PDF, even when the document is sensibly structured.
    -   DOCX/PDF parsing is “weaker” than XLSX/CSV, which handle open-ended questions more reliably.
-   Additional QA observation (lazy-structured DOCX/PDF, intentionally minimal formatting):
    -   When an open-ended question line is written as `Open-ended question sample 1` (no question mark and no leading interrogative), the importer does not detect it as an open-ended question.
    -   Adding a trailing `?` to that same line still does not make it detectable in this form.
    -   When the line is changed to `What open-ended question sample 1?`, the importer detects and classifies it as an open-ended question.
    -   Very short interrogative prompts like `What?`, `When?`, or `Where?` are detected, but the same words without `?` (for example `What`, `When`, `Where`) are not.
    -   These experiments suggest that current detection is overly dependent on rigid patterns (such as leading interrogatives and/or trailing `?`) and does not adapt well to “lazy” but realistic authoring styles.

### Target behavior

-   For DOCX/PDF documents that:
    -   Resemble the canonical samples structurally (criteria sections, Likert questions, open-ended section), and
    -   Use headings and question text clearly,
        the importer should:
    -   Consistently detect open-ended questions.
    -   Assign them the `open_ended` question type.
    -   Place them under an “Open-ended questions” section (existing criterion or dedicated section).
    -   Be robust to “lazy” authoring where admins may:
        -   Use descriptive labels without a trailing `?` (for example `Open-ended question sample 1`).
        -   Omit `?` on very short prompts like `What`, `When`, or `Where`, especially when these appear as standalone bullets or lines in an open-ended section or at the end of the document.
-   If detection fails in cases that would be ambiguous even for a human reader:
    -   The importer must surface explicit warnings and leave the content visible in the preview for manual correction, not silently drop it.

### Plan of change

Backend (DOCX/PDF import heuristics):

-   Clarify the structural assumptions for open-ended questions:
    -   Common patterns to support:
        -   For current system-generated DOCX/PDF that follow the canonical layout and carry a recognized `export_format_version`:
            -   A dedicated “Open-ended questions” section using that exact label, followed by one or more bullets or paragraphs, is treated as the canonical open-ended section.
        -   For legacy or external documents:
            -   A dedicated heading such as “Open-ended questions”, “Comments”, or “Remarks”, followed by one or more paragraphs or bullets.
            -   A single open-ended question at the end of the document with a label like “Comments:” or “Additional feedback:”.
    -   Expand heuristics to recognize:
        -   For legacy/external documents, headings with synonyms (e.g., “Comments”, “Open comments”, “Other feedback”) mapped to an open-ended section.
        -   Question lines without scale markers (e.g., no Likert scale description) under an open-ended heading are treated as open-ended.
-   Maintain a clear detection pipeline:
    -   Step 1: Identify candidate open-ended section headings using:
        -   For DOCX:
            -   Heading styles (when present).
            -   Text patterns (e.g., “Open-ended questions”, “Comments”, “Remarks”, “Suggestions”) for non-canonical headings in legacy/external documents.
        -   For PDFs:
            -   The canonical HTML/CSS structure for system-generated exports (per Cluster 3).
            -   Fallback text patterns and line breaks for external PDFs.
    -   Step 2: Collect subsequent paragraphs/list items until:
        -   Next heading of the same level appears, or
        -   Document ends.
    -   Step 3: For each collected block:
        -   Treat as an open-ended question (one question per bullet/paragraph).
        -   Apply `QuestionType.OPEN_ENDED` (or equivalent).
-   Fallback behavior:
    -   If no explicit open-ended section heading is detected, but there is a trailing question-like sentence at the end of the document:
        -   Attempt a soft detection (e.g., ends with `?` or contains phrases like “please comment”, “please explain”).
        -   If reasonably confident, treat it as open-ended and flag with a minor warning.
-   Refine the question-prompt extraction logic so that, within open-ended sections or trailing-comment regions:
    -   Lines that clearly read as open-ended prompts (for example containing phrases like `open-ended question` or `comments`) are treated as open-ended questions even if they do not end with `?`.
    -   Standalone short interrogative words such as `What`, `When`, `Where`, `Why`, or `How` are treated as open-ended questions when they appear as isolated bullets or paragraphs, regardless of whether a trailing `?` is present.

Warning behavior:

-   When open-ended sections/lines are detected but:
    -   Cannot be confidently classified (e.g., mixed Likert/open-ended block), or
    -   Are skipped due to severe ambiguity,
    -   Surface warnings such as:
        -   “Some potential open-ended questions could not be classified. Review the Open-ended section in the preview.”

### Acceptance criteria

-   For DOCX/PDF files following the canonical sample structure (including a clear “Open-ended questions” section):
    -   All open-ended questions appear in the preview as questions with the correct type and section.
    -   No open-ended questions are silently dropped.
-   For files with a single trailing comments question:
    -   The question appears as open-ended in the preview, or:
        -   A clear warning indicates why it could not be confidently classified, while still exposing the text in the preview for manual editing.
-   Tests:
    -   Backend tests cover:
        -   A sample DOCX with a “Comments” section that round-trips correctly.
        -   Edge cases where open-ended detection is ambiguous, ensuring warnings are emitted.
    -   Additional tests for lazy or minimally formatted open-ended prompts in DOCX/PDF, including:
        -   Descriptive lines without a trailing `?` (for example `Open-ended question sample 1`).
        -   Single-word prompts like `What`, `When`, or `Where` with and without a trailing `?` when they appear as standalone bullets or lines near the end of the document or within an open-ended section.

### Implementation Tasks (Checklist)

-   [x] Add tests for lazy or minimally formatted open-ended prompts in DOCX/PDF, including:
    -   [x] Descriptive lines without a trailing `?` (for example `Open-ended question sample 1`) — covered by `test_docx_comments_heading_detects_open_ended_without_question_mark` and the PDF equivalent, both now passing under the updated heuristics.
    -   [x] Single-word prompts like `What`, `When`, or `Where` with and without a trailing `?` when they appear as standalone bullets or lines near the end of the document or within an open-ended section — exercised by the DOCX/PDF single-word tests.
-   [x] Refine the question-prompt extraction logic to handle lazy authoring styles, including:
    -   [x] Treating lines that clearly read as open-ended prompts as open-ended questions even if they do not end with `?` — `_is_open_heading_label` now requires an exact/synonym match so prompts such as `Open-ended question sample 1` remain questions instead of being swallowed as headings.
    -   [x] Treating standalone short interrogative words as open-ended questions when they appear as isolated bullets or paragraphs, regardless of whether a trailing `?` is present — the existing short-word detection remains intact once open sections are respected; regression tests confirm DOCX/PDF single-word prompts are classified as `open_ended`.

---

## Issue 3 — Non-technical Users and Reduced Reliance on Word Styles

### Current behavior (from QA)

-   DOCX/PDF parsing logic appears to assume:
    -   That users apply specific Word styles for titles and headings (e.g., “Title”, “Heading 1”, “Heading 2”).
    -   That criteria and sections are defined through these styles.
-   Many non-technical admins:
    -   May copy an existing template, paste text, and never adjust the underlying styles.
    -   Use purely visual cues (bold, capitalization, spacing) instead of consistent Heading styles.
-   Result:
    -   Documents that visually resemble the samples may fail to parse correctly because style-based detection fails.
    -   Criteria or open-ended sections may not be recognized, leading to missing sections or questions.
-
-   Note on current implementation status (after Clusters 2 and 3):
    -   Recent work on export round-trip consistency and DOCX/PDF parity has already reduced the system’s reliance on Word styles in many practical cases.
    -   In ad-hoc tests, DOCX/PDF files created without explicit Heading styles have still been parsed into criteria and questions successfully.
    -   However, this behavior is not yet guaranteed by automated tests and may not hold for more irregular or “weird” documents; this cluster treats style-independence as an area to harden and formalize, not as fully solved.

### Target behavior

-   The importer should:
    -   Prefer style-based detection when styles are used correctly (more precise and robust).
    -   Fall back to text-based heuristics when styles are missing or inconsistent, as long as the visual structure is still recognizable.
-   The system should:
    -   Support “best-effort” parsing for plain “Normal” text that follows the sample’s visual structure (e.g., uppercase criterion names followed by bullets).
    -   Clearly communicate to admins how to structure DOCX/PDF for best results.
-   This cluster should:
    -   Confirm where the current implementation already behaves well for style-light documents (including work delivered under Clusters 2 and 3).
    -   Fill remaining gaps and back the behavior with explicit tests so future regressions are caught early.

### Plan of change

Backend (heuristics):

-   Layer detection logic:
    -   Level 1 — Style-based:
        -   Use Word styles (Heading 1/2 etc.) as the primary mechanism to identify:
            -   Template title.
            -   Criteria headings.
            -   Open-ended section headings.
    -   Level 2 — Text-pattern-based:
        -   When headings are not styled, look for:
            -   Lines in ALL CAPS or Title Case that:
                -   Are followed by bullet lists or question-like sentences.
            -   Known phrases (“Instruction Clarity”, “Engagement”, “Open-ended questions”).
    -   Level 3 — Indentation/list context:
        -   Use list/bullet structure and indentation to infer:
            -   Which lines are headings vs questions.
            -   When a new criterion section begins.
-   Confidence scoring:
    -   Assign a confidence score to detected headings/sections:
        -   High confidence: style + text pattern match.
        -   Medium: style or text pattern alone.
        -   Low: only weak pattern cues.
    -   Use this score to:
        -   Decide whether to auto-classify, emit SEMANTIC warnings, or treat content as unassigned structural risk:
            -   High confidence: auto-classify without warnings (or with at most NORMALIZATION warnings).
            -   Medium confidence: auto-classify but emit SEMANTIC warnings indicating that classification was inferred and should be reviewed.
            -   Low confidence: do not auto-attach content to a specific criterion or section; instead:
                -   Place the affected questions under the existing fallback bucket currently surfaced as the “General” criterion (to be treated as the logical “Unassigned” group in the UI, with a possible future rename).
                -   Emit STRUCTURAL warnings explaining that some questions could not be confidently assigned and must be reviewed manually.

Frontend (guidance):

-   In the Template Wizard (DOCX/PDF upload context):
    -   Provide a short “How to structure your DOCX/PDF” link or tooltip that:
        -   Encourages using sample templates and preserving their headings.
        -   Explains that bolded, all-caps headings plus bullet lists are also supported but less precise.
        -   Clarifies that:
            -   Current system-generated DOCX/PDF exports with canonical layout are fully supported for import.
            -   External or heavily edited documents are parsed on a best-effort basis and may result in “Unassigned” questions that require manual review.

### Acceptance criteria

-   For DOCX/PDF files that visually follow sample structure but lack proper Word Heading styles:
    -   The importer still:
        -   Detects criteria headings with high or medium confidence.
        -   Parses questions beneath them correctly as Likert or open-ended based on patterns.
    -   Any uncertainty is surfaced via warnings, not silent misclassification or dropping.
-   For files that fully follow sample styles:
    -   Parsing remains robust and at least as good as current behavior.
-   Tests:
    -   Backend tests include:
        -   A “style-correct” DOCX.
        -   A “style-light” DOCX using only capitalized headings and bullets.
    -   Both parse into structurally equivalent templates (or with only minor warnings in the style-light case).

---

## Issue 4 — Warning Taxonomy and Funnel for DOCX/PDF Imports

### Current behavior (from QA)

-   For some problems in DOCX/PDF imports:
    -   Structural issues (e.g., misread criterion weights, missing or malformed parts) do not trigger the “Import warnings detected” modal.
    -   Imports may proceed with degraded or partial behavior.
    -   Admins are not explicitly and prominently informed that the import was degraded.
-   Warnings that do appear:
    -   May be lumped together with other minor messages and are easy to miss.
-   Note on current implementation status (after Clusters 2 and 3):
    -   Recent changes to the Template Wizard and export/import flows have improved how warnings are surfaced, and in many scenarios the warning modal and Review step already behave closer to the target.
    -   However, behavior is not yet consistently enforced across all DOCX/PDF cases, and some UX details (such as what happens after clicking “Continue to preview”) are still rough and can lead to confusing navigation.

### Target behavior

-   Warning behavior for DOCX/PDF imports should:
    -   Clearly distinguish:
        -   Structural warnings (potentially critical, affecting content correctness).
        -   Minor/normalization warnings (safe to proceed after acknowledgment).
    -   Always funnel structural warnings through:
        -   The “Import warnings detected” modal on the Template Wizard.
        -   The Review step’s warnings panel.
-   There should be:
    -   No silent structural failures (e.g., dropped questions, unrecognized sections).

### Plan of change

Backend:

-   Define warning categories:
    -   `STRUCTURAL`:
        -   Missing or unrecognized sections (e.g., no criteria detected).
        -   Dropped or unclassified questions, or questions placed into the “Unassigned” group.
        -   Unparseable weights or severe inconsistencies in structure.
    -   `SEMANTIC`:
        -   Unknown question types.
        -   Ambiguous open-ended detection.
    -   `NORMALIZATION`:
        -   Weight totals adjusted to 100%.
        -   Trivial whitespace/formatting cleanup.
-   Ensure the DOCX/PDF importer:
    -   Emits warnings with category information and structured codes (e.g., `DOCX_NO_HEADINGS`, `PDF_SPLIT_QUESTION`).
    -   Any `STRUCTURAL` warnings mark the import as “requires warning modal”.

Frontend:

-   Template Wizard:
    -   When any `STRUCTURAL` warnings are present:
        -   Show the “Import warnings detected” dialog.
        -   List structural issues first, in plain language (e.g., “Some questions could not be confidently classified and were placed in the ‘Unassigned’ section. Please review them.”).
        -   Require the admin to acknowledge the modal via “Continue to preview”, but after dismissal keep them on the metadata step so they can adjust metadata before explicitly moving to the criteria step.
    -   For `SEMANTIC` and `NORMALIZATION` warnings:
        -   Show them in the Review step’s warning panel, with concise descriptions.
    -   Ensure warning messages for DOCX/PDF explicitly reference the source format to give admins context (e.g., “DOCX import: …”).

### Acceptance criteria

-   Structural issues in DOCX/PDF imports:
    -   Always trigger the warning modal.
    -   Are visible again in the Review step’s warning panel.
    -   Are never silently ignored.
-   Imports with only minor normalization warnings:
    -   May not require the modal but still show warnings in the Review step.
-   Tests:
    -   Frontend tests verify that:
        -   Supplying a preview payload with structural DOCX/PDF warnings opens the modal.
        -   Users must acknowledge the modal before navigation to the criteria step is possible.
        -   Clicking “Continue to preview” closes the modal but keeps the wizard on the metadata step until the user explicitly advances.
    -   Backend tests verify correct classification of warnings for typical error scenarios.

---

## Issue 5 — Sample DOCX/PDF Templates as Canonical Parsing Targets

### Current behavior (from QA)

-   DOCX/PDF samples:
    -   Have been adjusted for better formatting and structure.
    -   Serve as the primary reference for admins on how to prepare documents.
-   However:
    -   Import heuristics and samples are not formally tied together.
    -   There is no explicit guarantee that:
        -   Samples will always round-trip cleanly into a structurally correct template.
        -   Future changes to samples or parser heuristics will keep them in sync.
-   Note on current implementation status (after Clusters 2 and 3):
    -   Work on export round-trip consistency and DOCX/PDF parity has already improved alignment between exported samples and importer behavior, and many official samples appear to round-trip successfully in manual tests.
    -   However, this relationship is not yet formalized as a contract backed by fixtures and automated tests, so regressions remain possible; this cluster is responsible for verifying and locking in that contract rather than assuming it is permanently correct.

### Target behavior

-   The downloadable DOCX/PDF samples should be treated as canonical examples of what the importer “fully supports”:
    -   Importing these samples should always produce:
        -   Criteria and questions as intended.
        -   No structural warnings.
        -   Only minimal normalization warnings, if any.
-   Any changes to sample templates:
    -   Must be validated against the importer via automated tests.
    -   Should only be made in tandem with updates to the canonical layout/styling (Cluster 3) and, if necessary, `export_format_version` (Cluster 2) so that parsing rules and sample appearance remain aligned.

### Plan of change

Backend:

-   Establish a sample set:
    -   Represent sample templates as data fixtures (or fixture-like constructs) rather than ad-hoc files.
    -   Generate DOCX/PDF samples from these fixtures via the same exporter used for real templates (per the parity plan).
-   Tests:
    -   For each canonical sample:
        -   Export to DOCX and PDF.
        -   Re-import both formats.
        -   Assert:
            -   Structural equivalence with the source fixture (criteria, questions, types).
            -   Absence of `STRUCTURAL` warnings.

Frontend:

-   No additional behavior needed beyond using the unified export endpoints for sample downloads (already covered by the export-consistency and parity plans).

### Acceptance criteria

-   Importing any official DOCX/PDF sample without modification:
    -   Produces a template structure equivalent to the underlying fixture.
    -   Does not trigger structural warnings.
    -   Only produces normalization warnings if absolutely necessary.
-   CI:
    -   Fails if future changes to parser or samples break this property.

---

## Issue 6 — Tests and QA Workflow for DOCX/PDF Imports

### Problem

-   Many DOCX/PDF behaviors have been validated via manual QA only.
-   Without systematic tests:
    -   Improvements may regress silently.
    -   New edge cases may go unnoticed until late-stage QA.

### Target behavior

-   A comprehensive set of automated tests should:
    -   Cover canonical good cases and key edge cases for DOCX/PDF imports.
    -   Be easy for future contributors to run and extend.
-   Manual QA:
    -   Should focus on exploratory behavior and UX validation, not basic correctness of DOCX/PDF parsing.

### Plan of change

-   Backend tests:
    -   Create fixtures covering:
        -   Well-structured DOCX/PDF with Heading-based sections and open-ended questions.
        -   Style-light DOCX with capitalized headings and bullets.
        -   PDFs that are:
            -   System-generated (exported by this project).
            -   External-like (slightly off-structure) to test warnings.
    -   For each fixture, assert:
        -   Expected template structure.
        -   Appropriate warnings for ambiguous cases.
-   Frontend tests:
    -   Extend `apps/frontend/src/test/evaluations/template-wizard.test.tsx` (or related files) to:
        -   Mock import preview responses for DOCX/PDF scenarios with:
            -   No warnings.
            -   Structural warnings.
            -   Mixed structural/semantic warnings.
        -   Verify that:
            -   Warning modal opens when structural warnings are present.
            -   Warnings are displayed in the Review step.
            -   The flow from Upload → Preview → Review behaves as expected for DOCX/PDF.

### Acceptance criteria

-   Automated tests exist covering:
    -   At least one “happy path” DOCX import.
    -   At least one “happy path” PDF import of a system-generated export.
    -   Edge cases described in Issues 2–4 (open-ended detection, style-light documents, structural vs semantic warnings).
-   Manual QA scripts are updated to:
    -   Reference these tests and focus on UI and usability aspects rather than basic parsing correctness.

---

## Implementation Tasks (Checklist)

> **Scope note:** Many foundational behaviors for export_format_version, canonical layouts, unified warning taxonomy, and DOCX/PDF sample generation were implemented and tested under Clusters 2 and 3. The checklist below should be interpreted as **audit + hardening + additional heuristics/UX for DOCX/PDF imports**, not as a request to re-implement that work.

### Milestone 1 — Align imports with versioned canonical exports (Issues 1, 4, 5)

_(mostly verification/hardening on top of Cluster 2 & 3)_

Backend:

-   [x] (verify) Confirm how `export_format_version` and canonical layout currently drive DOCX/PDF import behavior — 2025-12-08 audit covered TemplateImporter `_parse_docx`/`_parse_pdf` version fences plus canonical PDF layout detection used in existing round-trip fixtures.
    -   [x] (verify) Check that TemplateImporter correctly identifies system-generated DOCX/PDF exports (via `export_format_version` and/or canonical layout from Cluster 3) and routes them through the strict, versioned path — confirmed via `apps/backend/tests/services/test_template_importer.py::{test_importer_parses_docx_sections_and_types,test_importer_parses_pdf_sections_and_types}` and the `*_reads_export_format_version_*` cases.
    -   [x] (verify) Ensure importer branches for legacy/external DOCX/PDF still fall back to the heuristic pipeline with warnings instead of failing silently — validated against the UCLM legacy fixtures (`test_legacy_sample_*.{docx,pdf}`) and the external PDF regression suite.
-   [x] (verify→extend) Audit structured warning codes/categories (`STRUCTURAL`, `SEMANTIC`, `NORMALIZATION`) for DOCX/PDF imports — TemplateImporter now flags General/“Unassigned” weight adjustments as structural, keeping normalization-only messages non-blocking.
    -   [x] (verify) Reuse the unified warning taxonomy introduced in Cluster 2; do not create a parallel system.
    -   [x] (extend) Ensure STRUCTURAL warnings explicitly cover missing sections, unrecognized documents, dropped/unclassified questions, and questions placed into the General/“Unassigned” group — enforced by marking the General weight policy warnings as structural with regression coverage (`test_general_weight_policy_*`).
    -   [x] (extend) Ensure NORMALIZATION warnings are treated as non-blocking notices and appear in the Review step (not as modal blockers).
-   [x] (verify) Reuse canonical sample fixtures and tests from Clusters 2 and 3 when exercising DOCX/PDF import behavior — importer tests continue to rely on TemplateExampleFactory outputs.
    -   [x] (verify) Ensure DOCX/PDF import-hardening tests in this cluster rely on existing exporter fixtures/canonical layouts (no separate sample set).
    -   [x] (extend) Add assertions that versioned DOCX/PDF samples do not produce unexpected STRUCTURAL warnings when imported — DOCX round-trip test now asserts an empty `structural_warnings` list alongside the existing PDF checks.

Frontend:

-   [x] (verify→extend) Ensure structural DOCX/PDF warnings always trigger the “Import warnings detected” modal and are visible again in the Review step — TemplateWizard now gates solely on backend `structural_warnings`, and the Vitest suite asserts the modal → Review pathway for DOCX/PDF payloads.
-   [x] (verify→extend) Adjust the warning modal so that clicking “Continue to preview” closes the modal but **keeps the wizard on the metadata step** until the user explicitly advances to criteria — implemented together with tests that confirm Next remains disabled until the modal acknowledgment.

Docs & QA:

-   [x] (extend) Update QA checklists to treat Cluster 2/3 round-trip behavior as the baseline for DOCX/PDF imports and to validate that warning taxonomy and modal behavior match this plan — `docs/manual-qa/evaluation-templates-roundtrip.md` now calls out the DOCX/PDF parsing tips, CSV-only column mapping, and the structural-warning modal gate for DOCX/PDF uploads.

---

### Milestone 2 — Robust open-ended detection, including lazy authoring (Issue 2)

Backend:

-   [x] (extend) Refine DOCX/PDF import heuristics for open-ended questions:
    -   [x] (verify) For canonical system-generated documents, continue to treat the “Open-ended questions” section as authoritative for open-ended questions — exporter round-trip tests (`test_importer_parses_docx_sections_and_types`, `test_importer_parses_pdf_sections_and_types`) still pass after the heading filter change.
    -   [x] (extend) For legacy/external documents, support synonyms (“Comments”, “Remarks”, etc.) and trailing comments questions using text patterns and list structure — `_is_open_heading_label` now requires exact/synonym matches (allowing combinations like “Comments & Suggestions”) so headings stay recognized while prompts such as `Open-ended question sample 1` remain eligible for classification.
    -   [x] (extend) Refine question-prompt extraction so that in open-ended contexts:
        -   Lines with phrases like `open-ended question` or `comments` are treated as open-ended even without `?`.
        -   Standalone short interrogatives like `What`, `When`, `Where`, `Why`, or `How` are treated as open-ended prompts whether or not they end with `?`, when they appear as isolated bullets/paragraphs — regression coverage via the DOCX/PDF single-word tests confirms the behavior.
-   [x] (extend) Add focused DOCX/PDF import tests for open-ended detection:
    -   [x] (extend) Canonical “Open-ended questions” sections that should always be detected — retained via the exporter fixture round-trip tests.
    -   [x] (extend) Lazy or minimally formatted prompts in DOCX/PDF, including:
        -   [x] Descriptive lines without a trailing `?` (for example `Open-ended question sample 1`).
        -   [x] Single-word prompts like `What`, `When`, or `Where` with and without a trailing `?` when they appear as standalone bullets or lines near the end of the document or within an open-ended section.

Frontend:

-   [x] (extend) Ensure the Review step clearly surfaces any open-ended-related SEMANTIC/STRUCTURAL warnings with language that points admins back to the “Open-ended questions” section — TemplateWizard now highlights such warnings with a dedicated reminder under the Review-step warning block (`open-ended warning helper`) so admins know to adjust that section before continuing.

Docs & QA:

-   [x] (extend) Add explicit QA scripts for lazy-authored DOCX/PDF open-ended questions based on the patterns described in Issue 2 and your manual tests — Scenario 9 in `docs/manual-qa/evaluation-templates-roundtrip.md` now covers descriptive (no `?`) and single-word prompts for both DOCX and PDF imports, plus expectations for warning helpers and modal behavior.

---

### Milestone 3 — Style-light documents and General/“Unassigned” grouping (Issue 3)

Backend:

-   [x] (verify→extend) Confirm current behavior for style-light DOCX/PDF (no Heading styles, but visually similar structure):
    -   [x] (verify) Document how TemplateImporter currently identifies headings from ALL CAPS, Title Case, bullets, and indentation — reviewed `_interpret_heading` heuristics and added scoring notes inline (`HeadingConfidence`).
    -   [x] (extend) Introduce confidence scoring (high/medium/low) for heading/section detection on top of existing grouping logic — TemplateImporter now assigns confidence per heading candidate and tracks inferred/low-confidence warnings.
-   [x] (extend) Apply confidence scoring outcomes:
    -   [x] (extend) High confidence: auto-classify without warnings (or with only NORMALIZATION warnings).
    -   [x] (extend) Medium confidence: auto-classify but emit SEMANTIC warnings indicating inference and recommending review — medium-level warnings now appear once per inferred heading (for example, `DOCX import: Heading "INSTRUCTION CLARITY" was inferred...`).
    -   [x] (extend) Low confidence: keep questions in the existing fallback criterion currently labeled “General” (logical “Unassigned” group) and emit STRUCTURAL warnings — ambiguous headings now trigger existing General-grouping structural warnings without silently attaching misclassified questions.
-   [x] (extend) Add tests for style-light documents and General/“Unassigned” behavior:
    -   [x] Style-light DOCX/PDF where headings are implied by capitalization and bullets — see `test_docx_style_light_heading_emits_medium_confidence_warning` and `test_pdf_style_light_heading_emits_medium_confidence_warning`.
    -   [x] Cases where low-confidence sections result in General/“Unassigned” grouping with STRUCTURAL warnings instead of silent misclassification — `test_docx_low_confidence_heading_routes_questions_to_general` covers the fallback behavior.

Frontend:

-   [x] (extend) In the Template Wizard, clarify (tooltip or help text) that some questions may be grouped under “General”/“Unassigned” when headings are ambiguous, and that STRUCTURAL warnings will call this out — Review-step warning block now renders whenever structural warnings exist (even if no non-structural warnings), surfaces the helper copy, and keeps the acknowledge gate active; covered by `TemplateWizard import mode > reminds admins to review General grouping after structural warnings`.

Docs & QA:

-   [x] (extend) Update QA scripts to include style-light DOCX/PDF samples and verify expected grouping and warnings — Scenario 10 in `docs/manual-qa/evaluation-templates-roundtrip.md` now walks through style-light vs ambiguous heading variants, expected inference/structural warnings, and how the Template Wizard helpers should surface them.

---

### Milestone 4 — DOCX/PDF-specific UX and guidance (Issues 1, 3, 4, 5)

Frontend:

-   [x] (verify→extend) Update the metadata step to display DOCX/PDF-specific guidance and hide column mapping for these formats (only adding missing UX on top of current behavior) — TemplateWizard now renders a DOCX/PDF parsing tip callout whenever those formats are uploaded and clarifies that column mapping is reserved for CSV/XLSX.
-   [x] (extend) Add a short “How to structure DOCX/PDF” help entry in the Template Wizard, referencing:
    -   Canonical samples.
    -   Best-effort semantics for external/legacy documents.
    -   How General/“Unassigned” grouping and warnings behave.
-   [x] (extend) Extend front-end tests to cover DOCX/PDF import preview flows and warning modal behavior, including that:
    -   Structural warnings always open the modal.
    -   Clicking “Continue to preview” closes the modal but does not auto-advance to the criteria step — new Vitest cases assert DOCX and PDF structural warnings both keep the wizard on the “Upload” step after acknowledgement (`prompts admins to review open-ended...` block now supplemented by DOCX/PDF gating tests).

Docs & QA:

-   [x] (extend) Add or update a brief “Preparing DOCX/PDF templates for import” section in `specs/006-faculty-evaluation-flow/spec.md` or a nearby doc — new “Preparing DOCX/PDF Templates for Import” guidance now clarifies column-mapping expectations, heading heuristics, open-ended handling, and the modal acknowledgement flow.
-   [x] (extend) Update `docs/manual-qa/` notes to reflect:
    -   The DOCX/PDF import hardening behaviors in this cluster.
    -   The warning taxonomy.
    -   General/“Unassigned” grouping semantics.
    -   Covered via the new “DOCX/PDF Import Guidance & Warning Taxonomy” preface plus Scenario 10 additions in `docs/manual-qa/evaluation-templates-roundtrip.md`.
-   [x] (verify→extend) Re-run and document QA checklists for canonical samples and a set of lazy/style-light documents to ensure all Milestones 1–4 hold together without regressions — `PYTHONPATH=apps/backend python scripts/manual_qa/run_docx_pdf_checks.py` now exercises canonical DOCX/PDF, UCLM legacy files, and generated style-light/ambiguous DOCX cases with results captured in `docs/manual-qa/logs/cluster-1-docx-pdf-import-run-2025-12-08.json` and summarized under “QA Run Log — 2025-12-08”.
