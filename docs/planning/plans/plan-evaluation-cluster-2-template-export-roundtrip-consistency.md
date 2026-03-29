# Evaluation Templates — Export and Round-trip Import Consistency Plan

Cluster: **2 of 4** (Export & round-trip import consistency).

This document is the implementation-ready plan for making export and round-trip import behavior across XLSX/CSV/DOCX/PDF reliable, predictable, and aligned with the canonical sample templates. It addresses issues found during manual QA where exported files did not round-trip cleanly, produced confusing warnings, and diverged from the formatting and metadata structure of the official samples.

It refines and extends:

-   `docs/planning/plans/plan-evaluation-template-imports.md`
-   `docs/planning/plans/plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md`
-   `specs/006-faculty-evaluation-flow/spec.md`
-   `specs/006-faculty-evaluation-flow/contracts/templates.yaml`

No code changes should occur until this plan is explicitly approved.

## References (current implementation)

-   Template Wizard (import/export flows):
    -   `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx`
    -   `apps/frontend/src/features/evaluations/admin/TemplateWizardPage.tsx`
-   Templates list / preview (export actions):
    -   `apps/frontend/src/features/evaluations/admin/TemplatesPage.tsx`
    -   `apps/frontend/src/features/evaluations/admin/TemplatePreviewAndArchive.tsx`
-   Template export implementation:
    -   `apps/backend/app/services/evaluations/template_exporter.py`
    -   `apps/backend/app/api/v1/endpoints/evaluations_templates.py`
-   Template import implementation:
    -   `apps/backend/app/services/evaluations/template_importer.py`
    -   `apps/backend/tests/api/test_evaluation_templates.py`
-   Specs and contracts:
    -   `specs/006-faculty-evaluation-flow/spec.md`
    -   `specs/006-faculty-evaluation-flow/contracts/templates.yaml`
-   QA artefacts (for comparison and regression):
    -   `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.xlsx`
    -   `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.csv`
    -   `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.docx`
    -   `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.pdf`

## Scope

In scope:

-   Making exported XLSX/CSV/DOCX files round-trip back into the system with:
    -   Correct title, metadata, criteria, and questions.
    -   Preserved question types (Likert vs open-ended).
    -   Stable section grouping (no unexpected “General” sections).
    -   Only expected, clearly-explained warnings (e.g., weight normalization).
-   Clarifying and enforcing the project’s stance on PDF round-trip:
    -   Treating PDFs exported by this system as the canonical printable/export format.
    -   Providing significantly safer and more predictable import behavior for system-generated PDFs (especially those produced under the new export format), while accepting that PDF import remains best-effort compared with XLSX/DOCX.
    -   Guaranteeing that failures to parse are surfaced explicitly (no silent truncation or loss of questions), even if structural warnings are sometimes necessary.
-   Aligning export formatting and layout with the canonical sample templates across all formats:
    -   Column structure, metadata representation, fonts, and layout conventions.
-   Reducing confusion for admins by making exports behave as a faithful, editable representation of templates that can be safely modified and re-imported.

Out of scope:

-   Importing arbitrary third-party PDFs or spreadsheets with no relation to our export formats beyond best-effort parsing and warnings.
-   Changing the core evaluation template data model (criteria/questions structure), which is covered by other specs.

## Relationship to existing plans

This plan:

-   Builds on `plan-evaluation-template-imports.md`, which defined the initial import/export contracts and preview/warning behavior.
-   Works together with `plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md`, which specifies canonical typography and layout for DOCX/PDF; this document focuses on structural and semantic round-trip behavior.

Where there is any ambiguity about round-trip semantics versus visual formatting, this plan governs semantics (what data must survive export/import), while the DOCX/PDF parity plan governs visual appearance.

## Export format versioning

To support safe evolution of export formats over time:

-   All four export formats (XLSX/CSV/DOCX/PDF) should embed a small `export_format_version` marker:
    -   XLSX: as a key/value entry in the `Metadata` sheet (see Issue 2).
    -   CSV: as part of the metadata key/value section at the top of the file (see Issue 3).
    -   DOCX: as a custom document property or equivalent metadata field.
    -   PDF: as a small metadata tag and/or a short, consistent identifier in a non-user-facing header/footer.
-   Importers should:
    -   Read `export_format_version` when present and use it to select the appropriate parsing behavior.
    -   Treat files without a recognizable version as legacy or external and apply best-effort heuristics, with stronger warnings when structure does not match the current canonical formats.

## Source of truth and maintenance

-   Treat this cluster plan as the primary source of truth for export and round-trip import behavior across XLSX/CSV/DOCX/PDF.
-   During implementation:
    -   Use the “Implementation Tasks (Checklist)” section to track progress by toggling `[ ]` → `[x]` as tasks are completed.
    -   Update this document whenever export/import semantics change so it remains aligned with actual behavior.
-   Once all tasks and acceptance criteria in this cluster are satisfied:
    -   Mark the checklist items as completed.
    -   Update `docs/planning/plans/plan-evaluation-template-imports.md` to note that Cluster 2 (export & round-trip import consistency) is fully delivered.
-   When all four clusters (1–4) are complete:
    -   `plan-evaluation-template-imports.md` can be marked as fully complete for the evaluation templates import/export and assignment hardening scope.

## Status and next steps

-   [x] **2025-12-01 — Cluster 2 complete.** All checklist items and acceptance criteria in this plan are now satisfied, and the latest QA pass validated the Template Wizard warning layouts plus the canonical PDF round-trip semantics.
-   [ ] **Cluster 3 kickoff.** The next implementation session should shift to `docs/planning/plans/plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md`, ensuring the visual parity/typography work (including Issue 5 follow-ups) inherits the finalized Cluster 2 behaviour.

---

## Issue 1 — PDF Round-trip Import: Parsing Failures, Silent Degradation, and Versioned Behavior

### Current behavior (from QA)

-   Exporting a template to PDF and then importing that PDF often fails to reconstruct the template correctly:
    -   Titles are truncated:
        -   Example: “University of Cebu: Lapu-Lapu and Mandaue Standard Evaluation Form” is imported as “University of Cebu: Lapu-Lapu”.
    -   Questions are split incorrectly:
        -   A single long question (e.g., a full sentence about providing a calendar of activities) is split into multiple shorter “questions” like:
            -   “monthly or weekly basis to guide on their course activities and”
            -   “requirements”
    -   The import flow does not show a clear modal warning that parsing degraded or failed; admins may think the import is successful even though the template is corrupted.
-   Net effect:
    -   PDF exports are currently unsafe to rely on for round-trip import.
    -   The behavior is inconsistent with expectations that exports should be compatible with imports, especially for admin workflows that prefer PDF as a portable format.

### Target behavior and stance on PDF round-trip

-   PDFs exported by this system are primarily:
    -   Canonical printable/export documents that match the DOCX layout and formatting (see Cluster 3).
    -   Not the primary recommended format for offline editing and re-import; XLSX and DOCX remain the first-class round-trip formats.
-   For system-generated PDFs that:
    -   Carry a recognizable `export_format_version` marker, and
    -   Were produced under the current canonical export layout,
        the importer should:
    -   Reconstruct full template title and metadata.
    -   Preserve all questions without silent truncation or fragmentation.
    -   Produce structurally equivalent templates for typical, sample-like documents, with no critical warnings in normal cases.
    -   Still be allowed to emit structural warnings in unusual edge cases, but never silently drop content.
-   For legacy system-generated PDFs (without the marker or using older layouts) and for externally-produced PDFs:
    -   The importer remains best-effort; perfect round-trip is not guaranteed.
    -   Any significant uncertainty or degradation must be surfaced:
        -   Structural warnings in the modal.
        -   Clear messaging that PDF imports are best-effort and that XLSX/DOCX are preferred for editing and re-import.

### Plan of change

Backend (PDF export):

-   Adjust PDF export layout to be more parse-friendly:
    -   Ensure that:
        -   Template title appears as a single, clearly identifiable line or block (no mid-title line breaks, no decorative prefixes).
        -   Questions are rendered as:
            -   Single text blocks per question, avoiding artificial splits.
            -   Numbered or bullet items with consistent markers the parser can recognize (e.g., “1.”, “2.” or bullet glyphs), without wrapping mid-word.
        -   Criteria headings and section boundaries follow a predictable pattern (used by the importer).
-   If the PDF engine currently re-wraps text aggressively:
    -   Explore hints (e.g., non-breaking spaces, explicit paragraph boundaries) that reduce mid-sentence splitting.
-   Embed an `export_format_version` marker:
    -   Store a short version identifier in PDF metadata and/or a small, consistent, non-user-facing footer/header.
    -   Ensure the chosen mechanism aligns with the PDF library’s documented best practices.

Backend (PDF import):

-   Tighten parsing heuristics for PDFs generated by our exporter:
    -   First, attempt to detect whether the file is a system-generated export by reading `export_format_version` or by recognizing the canonical header/footer pattern.
    -   Treat contiguous lines belonging to one bullet/number as a single question until:
        -   A new bullet/number appears.
        -   A clear section boundary is detected.
    -   Ensure title extraction:
        -   Uses font size/position cues where available.
        -   Falls back to the first non-empty heading line when alignment is consistent.
-   Distinguish between:
    -   “System-generated PDF export” (structural pattern matches our exporter).
    -   “External PDF” (pattern not recognized).
    -   For system-generated PDFs:
        -   Expect near-perfect round-trip; any deviation should yield strong warnings.
    -   For external PDFs:
        -   Show a prominent notice that parsing is best-effort and may require manual cleanup.

Warning behavior:

-   Introduce or refine error codes/warning types for PDF imports:
    -   E.g., `PDF_PARSE_INCOMPLETE_TITLE`, `PDF_SPLIT_QUESTION`, `PDF_UNSTRUCTURED_CONTENT`.
-   Ensure:
    -   Structural warnings always trigger the “Import warnings detected” modal.
    -   The modal summarizes PDF-specific issues in plain language (e.g., “Some long questions were split into multiple questions. Review and merge them in the preview before continuing.”).

Frontend:

-   Template Wizard import flow:
    -   When the import source is PDF:
        -   Show a short helper text indicating:
            -   PDF imports are best-effort.
            -   XLSX and DOCX are preferred for clean round-trip editing.
    -   Ensure that any structural warnings from PDF imports:
        -   Open the warning modal.
        -   Block progression to the criteria step until the admin acknowledges the warnings.

### Acceptance criteria

-   When exporting a template to PDF and immediately re-importing it:
    -   For system-generated PDFs with a recognized `export_format_version` and using the canonical layout:
        -   The preview shows:
            -   The full template title.
            -   All questions, without sentence fragmentation.
            -   The same number of questions per criterion as the source template.
        -   No critical warnings appear for typical, sample-like templates (warnings for minor normalization are acceptable).
-   When importing a PDF that does not match the current system-generated structure (legacy or external):
    -   Structural warnings appear summarizing:
        -   Any truncated titles or split questions.
        -   Sections that could not be recognized.
    -   The admin must acknowledge these warnings before continuing.
-   No PDF import path silently drops or splits questions without a corresponding warning in the modal.

---

## Issue 2 — XLSX Round-trip: Question Type Warnings and Section Grouping

### Current behavior (from QA)

-   Exporting a template to XLSX and re-importing produces warnings like:
    -   “Unknown question type ‘QuestionType.LIKERT’. Defaulted to rating scale questions.”
    -   “Unknown question type ‘QuestionType.OPEN_ENDED’. Defaulted to rating scale questions.”
    -   “Some questions did not have a section title, so they were grouped under ‘General’.”
-   Root causes (inferred from behavior):
    -   XLSX exports still write out internal enum-style values (e.g. `QuestionType.LIKERT`), while the importer expects:
        -   Human-readable values (e.g. “Likert”, “Open-ended”), or
        -   A different machine-readable vocabulary.
    -   Section/criterion metadata in XLSX is not structured in a way that the importer consistently maps back to:
        -   Correct criterion names.
        -   Correct grouping of questions under those criteria.

### Target behavior

-   XLSX exports should be the most robust round-trip format:
    -   Exported question types must use a canonical encoding that the importer recognizes and can map back to the correct internal type.
    -   Section titles/identifiers must be written in a canonical way so the importer can:
        -   Reconstruct criteria.
        -   Avoid spurious “General” sections when round-tripping a valid export.
-   On round-trip of an XLSX export produced by this system:
    -   There should be no “unknown question type” warnings.
    -   Criteria and questions should match the source template exactly (aside from expected normalization).

### Plan of change

Backend (XLSX export):

-   Define a canonical workbook schema for exported XLSX with three sheets:
    -   `Criteria` sheet:
        -   Columns:
            -   `criterion_code` (optional, stable identifier if available).
            -   `criterion_title`.
            -   `weight_pct`.
            -   `order_index`.
    -   `Questions` sheet:
        -   Columns:
            -   `criterion_code` (or `criterion_title` if codes are not exposed at this layer).
            -   `question_type` (canonical values such as `likert`, `open_ended`, etc.).
            -   `prompt` (question text).
            -   `required` (boolean).
            -   `order_index`.
            -   `placeholder` (optional).
        -   Ensure that:
            -   `question_type` uses the canonical values the importer understands, not internal enum names.
            -   Criterion-related columns are always populated for questions that belong to a criterion.
    -   `Metadata` sheet:
        -   Represent template-level metadata as key/value pairs, including at least:
            -   `template_name`.
            -   `intended_evaluator`.
            -   Likert scale description fields.
            -   `export_format_version`.
            -   `export_timestamp` (optional but recommended).
-   Backward compatibility:
    -   If it is likely that some existing XLSX exports are in use:
        -   Importer should recognize both old (`QuestionType.LIKERT`) and new (`likert`) encodings, mapping them correctly.

Backend (XLSX import):

-   Align the importer’s expectations with the canonical schema:
    -   Recognize canonical `question_type` values and map them to internal enums.
    -   Prefer the `Criteria`/`Questions`/`Metadata` three-sheet layout when present, and treat that as the strongest, most supported path.
    -   Use `criterion_code` (or `criterion_title` when codes are not present) to bind questions to criteria and avoid spurious grouping into “General” when a criterion is clearly specified.
    -   When no `Metadata` sheet or `export_format_version` is present, treat the workbook as legacy or external and fall back to more forgiving heuristics, with appropriate warnings.
-   Tighten warnings:
    -   Reserve “unknown question type” warnings for truly unrecognized values (e.g. user-typed arbitrary strings), not for exports produced by our own system.
    -   Provide clear guidance when unknown types appear (e.g., “Change `question_type` to ‘likert’ or ‘open_ended’ in the spreadsheet, then re-import.”).

Frontend:

-   Ensure column mapping help text and samples:
    -   Reflect the canonical column names and values, so admins editing XLSX know what to expect.

### Acceptance criteria

-   Round-tripping a template via XLSX export → import:
    -   Produces a preview that:
        -   Has identical criteria titles and weights.
        -   Has identical question text and required flags.
        -   Uses the same question types (Likert vs open-ended) as the source template.
    -   Does not produce any “unknown question type” warnings for properly exported files.
-   “General” section grouping:
    -   Does not appear when round-tripping a valid system-generated XLSX export.
    -   Only appears when the source XLSX truly omits or misconfigures criterion information.
-   Tests:
    -   At least one backend test asserts that:
        -   Exported XLSX `question_type` values match the importer’s canonical vocabulary.
        -   A full XLSX round-trip yields the same `TemplateRead` structure as the source.

---

## Issue 3 — CSV Export and Sample Format Misalignment

### Current behavior (from QA)

-   CSV samples:
    -   Include metadata information in a structured way.
    -   Serve as guidance for how admins should construct or edit CSV templates.
-   CSV exports of real templates:
    -   Do not carry metadata in the same way as the sample.
    -   Use a structure that diverges from the CSV samples, which:
        -   Confuses admins who expect exports to mirror the sample structure.
        -   Complicates round-trip import for CSV.

### Target behavior

-   CSV samples and CSV exports should share the same structural format and metadata representation:
    -   Columns, ordering, and metadata encoding should match.
-   CSV exports should be reasonably round-trippable:
    -   Re-importing a CSV export should reconstruct the template without structural surprises, provided the admin preserved the canonical structure.

### Plan of change

Backend (CSV export):

-   Define a canonical CSV format:
    -   Align with the CSV sample by:
        -   Encoding template-level metadata as a small key/value section at the top of the file, for example:
            -   `template_name,<value>`
            -   `intended_evaluator,<value>`
            -   Likert scale fields, and `export_format_version,<value>`
            -   Followed by a blank row.
        -   After the metadata section, emit a single header row for the questions table (for example: `criterion_title,question_type,prompt,required,order_index,...`) and then one row per question.
    -   Ensure the questions header and columns match what the importer expects:
        -   Criteria/section identification.
        -   Question text.
        -   Question type (canonical values).
        -   Required flag.
        -   Any other fields required by the importer.
-   Adjust CSV export to:
    -   Follow this canonical format exactly.

Backend (CSV import):

-   Ensure importer understands:
    -   The canonical CSV format (metadata key/value section, blank row, then questions header and data).
    -   Any necessary legacy format, if previously documented, with clear warnings when legacy formats are detected or when metadata is missing.

Frontend:

-   Update CSV sample download/help text:
    -   To clarify that CSV exports use the same structure as samples.

### Acceptance criteria

-   CSV sample and CSV export for the same template structure:
    -   Encode metadata using the same key/value section at the top.
    -   Have the same questions header columns in the same order.
-   Round-tripping a CSV export:
    -   Produces a preview equivalent to the source template (criteria, questions, types), with at most minor normalization warnings.
-   Tests:
    -   Backend tests generate CSV from a template and re-import it, asserting structural equivalence.

---

## Issue 4 — Export Formatting and Metadata Alignment with Sample Templates (All Formats)

### Current behavior (from QA)

-   XLSX samples:
    -   Use Segoe UI 12.
    -   Apply sensible column/row sizing (similar to “AutoFit Column Width”).
    -   Include a metadata sheet/tab.
-   XLSX exports:
    -   Do not use the same font and sizing.
    -   Do not include a metadata tab aligned with the sample.
-   CSV samples vs exports:
    -   Differ in how metadata is represented, as described in Issue 3.
-   DOCX/PDF:
    -   Have mostly unified structural layout (per the DOCX/PDF parity plan).
    -   But previously did not fully match the canonical formatting.

### Target behavior

-   For all four formats (XLSX/CSV/DOCX/PDF):
    -   Exports should mirror the structure and metadata representation of their corresponding samples.
-   For XLSX specifically:
    -   While canonical font choice in UI may differ, exports should:
        -   Use a professional, readable font (Segoe UI 12 is acceptable).
        -   Apply reasonable column/row widths such that content is readable without manual resizing.
        -   Include a metadata sheet/tab that aligns with the sample and import expectations.

### Plan of change

Backend:

-   XLSX:
    -   Add a metadata sheet/tab for exports if not already present:
        -   Include template name, intended evaluator, scale description, and other key metadata present in the sample.
    -   Apply basic column/row sizing:
        -   Use library features to approximate “AutoFit” for key columns.
    -   Use Segoe UI 12 (or a comparable, consistent font) for exported XLSX:
        -   This is orthogonal to DOCX/PDF’s use of Times New Roman; spreadsheets have their own visual conventions.
-   CSV:
    -   As per Issue 3, align metadata encoding with sample format.
-   DOCX/PDF:
    -   Rely on `plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md` for typography and layout; ensure exports follow that plan so they also match samples.

Frontend:

-   Help text:
    -   Update any import/export-related help to convey:
        -   XLSX exports mirror the XLSX sample layout and metadata structure.
        -   CSV exports mirror the CSV sample structure.

### Acceptance criteria

-   XLSX exports:
    -   Contain a metadata sheet matching the sample.
    -   Open in Excel/LibreOffice with readable column/row dimensions.
    -   Use a consistent, professional font (e.g., Segoe UI 12).
-   CSV and XLSX exports, when compared to their samples:
    -   Show the same column structures and metadata representation.
-   DOCX/PDF:
    -   Already meet the canonical formatting/parity criteria defined in their dedicated plan.

---

## Issue 5 — Warnings, UX, and Round-trip Expectations

### Problem

-   Current warning behavior:
    -   For system-generated exports, admins see unexpected warnings (e.g., unknown question types) that should not occur.
    -   For severe issues (PDF parsing failures), warnings may not appear prominently, allowing silent degradation.
-   There is no clear, user-facing articulation of:
    -   Which formats are “first-class” for round-trip editing.
    -   What admins should do when they encounter warnings after editing exported files.

### Target behavior

-   Warnings should:
    -   Be rare for round-tripping unmodified system-generated exports.
    -   Be specific and actionable when they do appear.
-   UX should:
    -   Clearly present XLSX and DOCX as preferred round-trip formats.
    -   Present CSV as an acceptable, more advanced option.
    -   Present PDF as best-effort for import, but robust and canonical for export/printing.

### Plan of change

Backend:

-   Normalize warning taxonomy:
    -   Distinguish warnings into shared top-level categories that are reused across all formats and clusters:
        -   Structural (e.g., missing sections, malformed rows, dropped or unclassified questions).
        -   Semantic (e.g., unknown question type, ambiguous mappings).
        -   Normalization/best-effort import (e.g., legacy or external files that do not match canonical formats, minor cleanups).
-   Ensure:
    -   Structural warnings always trigger the warning modal.
    -   Semantic warnings appear in the Review step and in the modal’s “details” section.
    -   Warnings include hints about which rows or questions are affected.

Frontend:

-   Template Wizard:
    -   Provide a short “format guidance” note near the Upload step:
        -   Emphasize XLSX/DOCX as recommended for round-trip.
        -   Clarify that CSV requires careful adherence to the sample structure.
        -   Clarify that PDF import is best-effort and mainly for external documents, while PDF export is the canonical printable form.
    -   Improve warning modal:
        -   Group warnings by severity (critical vs informational).
        -   For system-generated exports, emphasize that any warnings indicate divergence from canonical structure or manual edits.

### Acceptance criteria

-   Round-tripping unmodified system-generated exports:
    -   XLSX and DOCX: no warnings beyond optional, clearly-labeled normalization notices (e.g., weight totals normalized to 100%).
    -   CSV: no structural warnings when the file has not been manually edited.
    -   PDF: no structural warnings for typical sample-like exports produced by this system that follow the agreed PDF-export contract; structural warnings are acceptable in unusual edge cases but must never be silent.
-   Round-tripping manually-edited exports:
    -   Warnings identify:
        -   Specific problems (e.g., unknown `question_type` value).
        -   Suggested fixes (“Change to ‘likert’ or ‘open_ended’.”).
-   Users see clear guidance in the UI about which formats to prefer for round-trip editing.

---

## Implementation Tasks (Checklist)

Backend:

-   [x] Implement `export_format_version` support across all export formats:
    -   [x] Embed `export_format_version` in XLSX `Metadata` sheet and ensure importer reads it when present.
    -   [x] Embed `export_format_version` in CSV metadata key/value section and ensure importer reads it when present.
    -   [x] Embed `export_format_version` (or equivalent marker) in DOCX custom properties and ensure importer can detect system-generated DOCX files.
    -   [x] Embed `export_format_version` (or equivalent marker) in PDF metadata and/or a small non-user-facing header/footer and ensure importer uses it to distinguish current system-generated PDFs from legacy/external PDFs.
-   [x] Adjust PDF export layout and PDF import heuristics:
    -   [x] Keep PDF layout aligned with the canonical DOCX layout (Cluster 3) while making titles, sections, and questions parse-friendly.
    -   [x] For versioned system-generated PDFs, implement parsing that preserves full title, metadata, and complete questions for typical templates, with no silent truncation or fragmentation.
    -   [x] For legacy or external PDFs, treat imports as best-effort with explicit structural warnings when structure cannot be reliably reconstructed.
-   [x] Implement the canonical XLSX workbook schema:
    -   [x] Export templates as three-sheet workbooks (`Criteria`, `Questions`, `Metadata`) following the schema defined in this plan.
    -   [x] Update the XLSX importer to prefer this schema when present, binding questions to criteria via `criterion_code` (or `criterion_title`) and avoiding spurious “General” grouping.
    -   [x] Implement backward-compatible handling of legacy XLSX exports, including recognition of `QuestionType.LIKERT`/`QuestionType.OPEN_ENDED` values and mapping them to canonical `likert`/`open_ended`.
-   [x] Align CSV exports and imports with the canonical CSV format:
    -   [x] Export CSV files with a metadata key/value section at the top, followed by a blank row, then the questions header row and question data.
    -   [x] Update the CSV importer to understand this structure and treat missing metadata or non-matching structures as legacy/external, emitting appropriate warnings.
-   [x] Implement and centralize the unified warning taxonomy:
    -   [x] Ensure all export/import warnings for XLSX/CSV/DOCX/PDF use the shared top-level categories (Structural, Semantic, Normalization/best-effort).
    -   [x] Ensure Structural warnings are used only for issues that risk data loss or serious mis-structure and always trigger the warning modal.
-   [x] Add/extend backend tests for:

    -   [x] XLSX round-trip using canonical three-sheet workbooks, asserting `TemplateRead`-level equivalence and preserved question types/section grouping.
    -   [x] CSV round-trip using canonical metadata+questions format, asserting structural equivalence to the source template.
    -   [x] PDF round-trip for versioned system-generated exports (canonical layout), asserting complete preservation of title, question counts, and no silent loss, plus appropriate warnings for malformed or external PDFs.
    -   [x] Legacy exports (XLSX/CSV/PDF) to ensure they remain importable, with explicit warnings where formats deviate from canonical structures.

-   Notes (2025-11-23):
    -   CSV and XLSX exports (including example downloads) now share the canonical schema: metadata key/value section with `export_format_version`=`v2`, plus Questions/Criteria sheets for XLSX.
    -   Importer recognizes legacy `QuestionType.*` string encodings and metadata key/value rows even when the metadata header is missing, reducing spurious “unknown type” warnings.
    -   Template Wizard now surfaces format guidance (XLSX/DOCX preferred; CSV advanced; PDF best-effort) and shows PDF-specific best-effort copy + grouped structural vs other warnings in the import modal.
    -   DOCX exports write `export_format_version=v2` to core properties; PDF exports embed `export_format_version: v2` in a non-intrusive footer line. Importer reads these markers for both DOCX and PDF and records them in parsed metadata.
    -   PDF importer now groups bullet/numbered lines and versioned line wraps (including wrapped text lines without explicit bullets) into single questions; regression test added for long prompts to ensure no sentence fragmentation.
-   Notes (2025-11-24):

    -   PDF importer now finalizes multi-line template titles before metadata, strips `(Required)/(Optional)` markers as it builds question rows (instead of only during wrapped-row merging), and reuses those markers to keep `is_required` flags accurate for versioned exports.
    -   Added focused backend tests covering the wrapped-title scenario (stubbed PDF reader) plus the real export path to ensure the preview title matches the exported template name and prompts no longer contain `(Required)` artifacts.
    -   XLSX importer regression test now covers workbooks where admins remove the metadata sheet or reshuffle/add tabs; canonical bindings stay intact and no structural warnings are emitted when core sheets still follow the schema.
    -   `_extract_question_prompt` now treats any trailing parenthetical with “Optional” or “Required” (including those with additional context like “Optional for pilot cohorts”) as authoritative for `is_required`, so manual edits inside PDFs/DOCX reliably propagate into parsed data.
    -   New importer tests cover: (a) direct parsing helper behavior for complex markers to prevent regressions that could silently hide real-world failures, and (b) a PDF stub scenario where optional markers span multiple lines/different punctuation, matching the acceptance criteria from manual QA.
    -   PDF importer now detects bullet lines that are purely status markers (e.g., a wrapped “• (Optional)” line) and retrofits the preceding question’s `is_required` flag; wrapped-line merging also treats leading parentheses/quotes as continuations, preventing accidental splits when long prompts span multiple lines.
    -   Optional/Required markers are recognized even when hyphenated or broken across multiple lines (e.g., “(Option-\nal — …)”), thanks to normalized token matching in `_extract_question_prompt` and new regression tests for hyphenated words.
    -   DOCX/PDF exports now emit explicit `(Required)`/`(Optional)` markers for every question so system-generated files always carry the source of truth for `is_required`; corresponding PDF/DOCX round-trip tests assert these markers survive manual edits and that no optional question disappears on re-import.
    -   DOCX/PDF exports are expected to prefer ordered/numbered lists for criteria and open-ended questions while the importer accepts both numbered and bulleted formats; user-authored files that only have numbered items (with or without version markers) now round-trip cleanly. (See Follow-up §B for remaining work to fully implement numbered lists in DOCX/PDF exports.)
    -   DOCX importer backfills template names from the first one or two paragraphs even when authors omit headings, then falls back to grouping every paragraph under “General” with a structural warning so human-authored templates without strict sections still parse.
    -   Weight normalization warnings (missing or non-100% totals) are now treated as normalization/best-effort notices instead of structural issues, so they appear in the Review step and “Other notes” section without blocking progression; structural warnings are reserved for conditions that risk data loss or serious mis-structure (for example, missing headings that force questions under “General”).
    -   All formats now add a non-blocking best-effort warning when `export_format_version` is missing, and legacy or external PDFs additionally emit a structural warning indicating that the file does not match the canonical export format so admins must acknowledge best-effort parsing before proceeding.
    -   Unversioned PDFs that already trigger other structural warnings now append the same “does not match the current system-generated export format” message to the structural section so Template Wizard surfaces the severity in the modal, while structurally clean but unversioned PDFs only show the non-blocking best-effort warning.

-   Notes (2025-11-28):
    -   Template Wizard now classifies warnings by severity, opens modals for structural/medium/high issues, surfaces fatal importer errors via modal, and only renders the acknowledgement block when warnings exist (positioned at the bottom of the Review step).
    -   Legacy PDF parsing merges wrapped questions for the UCLM sample, adds regression coverage, and general-weight normalization preserves existing weights, assigning “General” per the explicit remaining/zero/high-warning policy with dedicated tests.
    -   CSV/XLSX exports include both `exported_at` and `exported_at_human` metadata rows and widen/wrap question-related columns for better readability; corresponding tests assert the new metadata and sizing behaviour.
    -   DOCX and PDF exports now render Likert and open-ended questions as ordered lists, and backend tests assert the numbering plus importer compatibility with both numbered and bulleted layouts.
    -   Additional manual validation of canonical exports confirmed clean DOCX round-trips but surfaced a minor regression where imported PDFs from numbered-list exports sometimes include the numeric prefixes in the question prompt text; this is tracked primarily under Cluster 3’s DOCX/PDF parity plan and should be addressed alongside further PDF formatting work.

Frontend:

-   [x] Update Template Wizard upload step to provide format guidance and highlight preferred round-trip formats.
-   [x] Ensure PDF-specific warnings and best-effort notes are surfaced when importing PDFs.
-   [x] Improve warning modal grouping/severity and messaging for round-trip scenarios.

Docs & QA:

-   [x] Update `specs/006-faculty-evaluation-flow/spec.md` to:
    -   [x] Clarify round-trip expectations per format, including that XLSX and DOCX are preferred for editing and re-import, CSV is an advanced option, and PDF is primarily a printable/export format with best-effort import.
    -   [x] Document the canonical XLSX workbook schema (Criteria/Questions/Metadata), canonical CSV structure (metadata section + questions table), and `export_format_version` behavior.
-   [x] Add or update manual QA docs under `docs/manual-qa/` to include explicit round-trip scenarios for each format:
    -   [x] XLSX round-trip using the canonical three-sheet format.
    -   [x] CSV round-trip using the metadata+questions format.
    -   [x] DOCX and PDF round-trip tests for system-generated exports and best-effort imports for external files.
-   [x] Capture representative export/import screenshots and sample files after the new behavior is implemented and keep them under `docs/manual-qa/assets/evaluation-templates/` (or a similarly structured path) as regression references.
    -   Screenshots and artefacts are documented in `docs/planning/prompts/cluster-2-template-export-roundtrip-consistency-observation-report.md` and stored under `docs/manual-qa/assets/evaluation-templates/`.
-   [x] Link the QA observation report directly for auditors: `docs/planning/prompts/cluster-2-template-export-roundtrip-consistency-observation-report.md`.

---

## Follow-up from QA (2025-11-27)

This section captures additional observations and follow-up work from the manual QA report:

-   QA report: `docs/planning/prompts/cluster-2-template-export-roundtrip-consistency-observation-report.md`
-   Manual QA checklist: `docs/manual-qa/checklists/cluster-2-export-roundtrip-manual-qa-checklist.md`

The core semantics and round-trip behaviour are solid for canonical exports (XLSX/CSV/DOCX/PDF) and for the UCLM legacy sample files. The remaining items focus on UX, readability, and edge-case robustness.

### A. XLSX/CSV metadata readability and column sizing

-   [x] Improve XLSX column width sizing to better handle very long cell content.
    -   Rationale: See QA §1.2. For columns like `question_text` and `placeholder`, very long values are partially hidden and require manual resizing in Excel. Adjust `_apply_table_styles` so column width takes into account the longest cell value in the column (within reasonable bounds) for more readable first-open experience.
-   [x] Make `exported_at` more human-friendly while preserving a precise machine-readable value.
    -   Rationale: See QA §1.2. The current ISO 8601 timestamp is precise but hard to read. Keep `exported_at` as a strict ISO 8601 UTC timestamp (for machines) and add a companion `exported_at_human` metadata row with a friendly string that includes date, time, and the IANA timezone name (for example, `Nov 27, 2025 2:44 PM (Asia/Manila)`).
-   [x] Ensure CSV exports include the same `exported_at` metadata convention as XLSX.
    -   Rationale: Keep CSV metadata block aligned with XLSX so admins see a consistent “when was this exported” signal across formats (QA §1.2).

### B. DOCX/PDF list formatting (numbered vs bulleted)

Note: Formatting parity is primarily owned by Cluster 3, but the behaviour was surfaced during Cluster 2 QA and is called out here for cross-cluster tracking. These tasks are **non-blocking for Cluster 2** and should be implemented under the Cluster 3 DOCX/PDF parity work.

-   [x] Switch DOCX exports to use ordered/numbered lists for all questions (Likert and open-ended).
    -   Rationale: QA §3.1. DOCX currently renders questions as bulleted lists, which obscures the intended order. The importer already accepts both bullets and numbers; exports and downloadable sample DOCX files should prefer numbered lists so that question order is explicit.
-   [x] Switch PDF exports to use ordered/numbered lists for questions, mirroring DOCX behaviour.
    -   Rationale: QA §4.1. PDF exports currently use bullet lists; question order should be clearly numbered for printouts and scanned copies. The importer should continue to accept bulleted lists for backwards compatibility.
-   [x] Add or extend backend tests to assert that sample DOCX/PDF exports use numbered lists while the importer still accepts both numbered and bulleted lists.
    -   Rationale: Prevent regressions for Cluster 3 and ensure that future changes to typography don’t reintroduce unordered lists (see QA §3.1 and §4.1).

### C. Warning and error UX (Template Wizard)

The QA report highlighted that warnings and certain errors are too easy to miss or appear only after navigating back, and that the acknowledgement UX could be improved.

-   [x] Trigger a warning modal immediately after “Generate Preview” when structural warnings or medium/high-severity semantic/best-effort warnings are present.
    -   Rationale: QA §5.1–5.3. For legacy or best-effort imports (UCLM XLSX/CSV/PDF, external PDFs), admins should see a modal summarizing meaningful warnings right after generating the preview, instead of having to navigate back to the metadata step. Benign informational notices (for example, the generic “PDF imports are best-effort” message on canonical v2 PDFs) should not trigger modals.
-   [x] Keep warnings visible on both the metadata step and the review step.
    -   Rationale: QA §5.1–5.3 and §7.1. Warnings currently appear in metadata or review in some flows but not consistently. Ensure the same warning set is available on metadata (for context) and in the review step (for final confirmation).
-   [x] Ensure the “Import warnings + acknowledgement” block is only rendered when warnings exist, and hide it entirely for warning-free canonical round-trips.
    -   Rationale: QA §3.2, §4.2. Canonical XLSX/CSV/DOCX/PDF exports that round-trip without warnings should not show an empty warnings block or a superfluous acknowledgement checkbox.
-   [x] Move the “Import warnings + acknowledgement” block to the bottom of the Review step when it is present.
    -   Rationale: QA §5.1–5.3 and external PDF scenarios. The checkbox (“I have reviewed these warnings and accept the imported structure.”) currently appears above the template summary. Moving it to the bottom makes it act as a final “I accept these warnings” gate before saving/activating.
-   [x] Convert fatal inline-only errors (for example, “No recognizable rows were found in the uploaded file.”) into prominent modals.
    -   Rationale: QA §7.1. Inline error text is easy to miss. Any parse failure or “no recognizable rows” situation should open a modal that clearly explains the problem and how to fix it, consistent with the warnings modal UX.
-   [x] Update frontend tests in `apps/frontend/src/test/evaluations/template-wizard.test.tsx` to cover:
    -   Warning modal behaviour for legacy formats and PDFs when structural or high-severity best-effort warnings are present.
    -   The new placement and conditional rendering of the acknowledgement block at the bottom of the Review step (present only when warnings exist).
    -   Modal surfacing for fatal parse errors (for example, “No recognizable rows were found in the uploaded file.”).
    -   Rationale: Keep Template Wizard UX tests aligned with the updated warning/error behaviour and severity model (QA §§5–7).

### D. Legacy and external PDF handling (long questions, weights)

The core parsing of legacy PDFs works, but QA uncovered two correctness issues: long questions splitting and surprising weight behaviour when auto-creating a “General” criterion.

-   [x] Fix long-question splitting for the UCLM legacy PDF sample.
    -   Rationale: QA §5.3. For `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.pdf`, a long question is split into multiple entries, even though this regression was previously fixed for other flows. The importer should treat such wrapped content as a single question for both system-generated and legacy PDFs.
-   [x] Add a focused backend test that imports the UCLM legacy PDF and asserts:
    -   Full question count (no spurious extra questions).
    -   No splitting of the known long question into multiple entries.
    -   Expected criteria structure (no unexpected “General” criterion).
    -   Rationale: QA §5.3. Prevent future regressions specific to this real-world sample.
-   [x] Adjust weight normalisation when a “General” criterion is auto-created so that existing criterion weights are not silently changed.
    -   Rationale: QA §6 (external PDF with problematic structure). When the importer needs to create a “General” criterion to hold orphaned questions, it should avoid changing weights of correctly parsed criteria (for example, 50% → 100% while “General” gets 50%, totalling 150%). The desired policy is:
        -   Keep all recognised criterion weights exactly as parsed.
        -   Compute the sum `S` of those weights before adding “General”.
        -   If `S < 100`, assign “General” a weight of `100 − S` and emit a semantic/normalization warning indicating that General’s weight was inferred.
        -   If `S == 100`, assign “General” a weight of `0` and emit a warning that a zero-weight General criterion was added for orphaned questions and requires manual review.
        -   If `S > 100`, assign “General” a weight of `0` and emit a high-severity warning that source weights already exceed 100% and must be adjusted manually.
-   [x] Add backend tests for problematic/external PDFs that:
    -   Verify the new “General” weight behaviour under the `S < 100`, `S == 100`, and `S > 100` scenarios.
    -   Assert that total weights stay in a logical range and that warnings clearly explain when manual adjustment is required.
    -   Rationale: QA §6. Ensure weight behaviour is predictable and documented whenever auto-grouping under “General” occurs.

### E. Invalid question types and “auto-healing”

QA confirms that edited CSV/XLSX with slightly invalid `question_type` values still parse, but show misleading structural warnings and unnecessary “General” grouping.

-   [x] Implement keyword-based auto-healing for invalid `question_type` values.
    -   Rationale: QA §7.2. When values like `freeform-likert` or `free-form-open_ended` are encountered:
        -   Treat any value containing “likert” as Likert.
        -   Treat any value containing “open_ended” / “open-ended” as open-ended.
        -   Only fall back to the default when no known keywords are present.
        -   Always emit a semantic warning describing the auto-heal, for example: `question_type "freeform-likert" auto-healed to "likert"`.
-   [x] Ensure that invalid `question_type` values do not trigger spurious “General” grouping when section information is present.
    -   Rationale: QA §7.2. Currently, changing only the question type can cause the importer to emit “Some questions did not have a section title, so they were grouped under 'General'.” even when `criterion_label` / `criterion_code` are intact. Review `_to_payload_inputs` and related grouping logic so that “General” is only used when criteria/section data is truly missing or inconsistent.
-   [x] Add regression tests for edited CSV/XLSX cases with invalid-but-recognisable `question_type` strings.
    -   Rationale: QA §7.2. Tests should assert:
        -   Correct type mapping via auto-healing.
        -   Absence of “General” grouping warnings when section data exists.
        -   Presence of clear semantic warnings when auto-healing had to be applied.

### F. Miscellaneous documentation and discoverability improvements

These items are not strictly blocking but help future admins and developers understand the behaviour observed in QA.

-   [x] Add a short note in the spec explaining how `export_format_version` is embedded in DOCX and PDF (core properties vs visible footer).
    -   Rationale: QA noted that canonical DOCX does not show an obvious version marker visually, yet does not trigger the legacy warning. Clarify that the version is carried via DOCX core properties and the PDF footer/metadata, and that this is expected. No code change is required; this is documentation only, with any future visible hints treated as polish.
-   [x] Link the QA report explicitly from the Cluster 2 plan’s “Docs & QA” section.
    -   Rationale: Make the manual QA artefacts discoverable for future reviewers without needing to search for the report file.

---

## Additional follow-up from QA (2025-11-29)

These items are new minor-to-moderate issues discovered during post-Cluster 2 validation. They focus on improving the clarity and ordering of Template Wizard warnings and on tightening canonical PDF round-trip behaviour.

### G. Warning severity ordering and grouping (Template Wizard)

-   [x] Normalize warning ordering by severity in Template Wizard so that high-severity items appear first, followed by medium-severity warnings, then low-severity/info notices.
    -   Rationale: Current warning lists (metadata step, Review step, and the warnings modal) preserve backend order, which can interleave severities and make it harder for admins to spot critical issues quickly.
    -   Notes:
        -   Reuse the existing `WARNING_SEVERITY_RULES` and `ImportWarningEntry` model introduced in earlier work.
        -   Implement a stable sort that preserves original order within each severity bucket while enforcing the overall `high → medium → info` grouping.
-   [x] Apply the same severity-based ordering consistently across all Template Wizard warning surfaces:
    -   Inline warnings block on the import/metadata step.
    -   The “Import warnings” acknowledgement block on the Review step.
    -   The “Other notes” list inside the “Import warnings detected” modal.
    -   Rationale: Keeping severity ordering consistent avoids confusion when admins move between steps or revisit the modal after adjusting files.
-   [x] Update frontend tests in `apps/frontend/src/test/evaluations/template-wizard.test.tsx` to assert severity ordering and grouping.

    -   Rationale: Existing tests cover when and where warnings appear but not their relative ordering; new tests should:
        -   Seed multiple warnings spanning `info`, `medium`, and `high` severities.
        -   Assert that rendered lists consistently show high-severity items first, then medium, then info-level notes.
        -   Cover at least one case for each surface (metadata step, Review step, modal).

-   Notes (2025-11-29): Warning lists on the metadata step, modal “Other notes,” and review acknowledgement block now use a shared severity sort (high → medium → info), and Vitest coverage asserts the ordering across all three surfaces.

### H. PDF numbered-list prefixes leaking into imported prompts (canonical exports)

While Cluster 3 owns DOCX/PDF visual parity and typography, this issue affects the semantic round-trip guarantees of canonical exports, so it is tracked here as a cross-cluster follow-up.

-   [x] Ensure canonical PDF layout for numbered-list exports is clearly defined for importer heuristics.
    -   Rationale: After switching DOCX/PDF exports to ordered/numbered lists, importing a system-generated PDF can produce prompts that include numeric sequences (for example, `3. 4. 5. 1. 2. 3. 4. 5. 6.`) before the actual question text. Clarifying the canonical PDF structure used by `TemplateExporter._build_pdf_html` allows the importer to safely distinguish between list/scale digits and real prompt content.
    -   Notes:
        -   Treat PDFs with a recognized `export_format_version` and the canonical `<ol>/<li>` layout as the primary target for stricter cleanup.
        -   Keep legacy or external PDFs on the existing, more conservative path.
-   [x] Add PDF import heuristics that strip numbered-list prefixes for canonical, versioned exports.
    -   Rationale: For PDFs generated by this system under the canonical numbered-list layout, list markers and repeated Likert-scale digits should not appear in the parsed `question_text`. They are presentation only and should be removed before the Template Wizard preview renders prompts.
    -   Tasks:
        -   Introduce a helper in the PDF parsing path (for example, alongside `_extract_question_prompt`) that:
            -   Detects and removes leading ordered-list markers such as `1.`, `2)`, `a)` when they precede the question sentence.
            -   Detects and removes leading Likert scale digit runs output by the numbered layout (for example, `1. 2. 3. 4. 5.`) when they appear immediately before the question text.
        -   Apply this helper only when:
            -   The PDF carries a recognized `export_format_version` and
            -   Its structure matches the canonical export pattern from `TemplateExporter._build_pdf_html`.
-   [x] Keep legacy/external PDFs safe from over-aggressive cleanup.
    -   Rationale: External PDFs or older, non-canonical exports may legitimately start prompts with numbers (for example, “10. Summarize your experience”). Over-stripping in these cases would damage data fidelity.
    -   Tasks:
        -   For PDFs without a recognized version or that do not match the canonical layout markers, continue using the existing parsing logic without the numbered-prefix cleanup.
        -   When in doubt, prefer leaving leading numbers intact and emitting a best-effort or structural warning rather than silently removing content.
-   [x] Add focused regression tests for canonical PDF round-trips.
    -   Rationale: Cluster 2’s contract requires that canonical exports (including PDF) can be imported back without spurious noise in prompts.
    -   Tasks:
        -   Export the canonical example template to PDF using `TemplateExporter`, import it with `TemplateImporter`, and assert that:
            -   Parsed `question_text` values match the original template prompts (no numeric prefixes).
            -   `(Required)`/`(Optional)` markers from the PDF still drive `is_required` correctly.
        -   Add at least one test that simulates the observed noisy patterns (for example, using a stubbed PDF reader or controlled fixture) to ensure the cleanup helper handles those cases.
-   [x] Add regression tests for legacy/external-style PDFs to confirm safety of the heuristics.
    -   Rationale: We must ensure the new cleanup logic does not unintentionally strip meaningful numbers in non-canonical documents.
    -   Tasks:
        -   Use or construct at least one legacy/external-style PDF fixture where meaningful leading numbers are part of the prompt; assert that:
            -   Those numbers are preserved after import.
            -   Appropriate structural/best-effort warnings are emitted when the structure is ambiguous.
-   Notes (2025-11-29): Canonical PDFs (those carrying the current `export_format_version`) now follow a dedicated parsing path that strips ordered-list and scale digits before `_extract_question_prompt` runs, while legacy/external PDFs keep the previous heuristics. Regression coverage exercises exporter-generated PDFs and stubbed PdfReader fixtures for both canonical and non-canonical cases, and Cluster 3 Issue 5 reflects the delivered importer-side fix.
-   [x] Align Cluster 3 Issue 5 status and notes once this cleanup is stable. - Rationale: The PDF numbered-prefix fix spans both semantic round-trip (Cluster 2) and DOCX/PDF parity (Cluster 3). When behaviour and tests are stable, the Cluster 3 plan must be updated so Issue 5 reflects the delivered implementation and any remaining formatting-only work. - Tasks: - Update `docs/planning/plans/plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md` under Issue 5 to: - Mark the importer-side cleanup and canonical PDF detection as implemented. - Note any residual formatting/typography follow-ups that remain Cluster 3-only.

### I. Warning severity layout and alignment (Template Wizard)

QA confirms that ordering and grouping by severity now behave correctly, but highlights visual alignment issues that make the warnings harder to scan.

-   [x] Align warning rows in the metadata step “Warnings detected in the preview” box.
    -   Rationale: In the current implementation, the descriptive text after the severity label (for example, `HIGH`, `WARNING`, `INFO`) is not perfectly aligned across rows, especially for multi-line messages. This makes the list feel uneven and harder to read.
    -   Tasks:
        -   Update the warning list item markup to use a consistent flex/grid layout where the severity label occupies a fixed-width column and the warning text always starts at the same horizontal position.
        -   Verify that long messages wrap under the text column, not under the label, and that labels remain readable at common breakpoints (mobile and desktop).
-   [x] Align warning rows in the “Import warnings detected” modal’s “Other notes” section.
    -   Rationale: The modal is the first place admins see grouped warnings; misaligned labels/text here make it harder to quickly scan the highest-impact issues.
    -   Tasks:
        -   Reuse the same layout pattern as the metadata step (shared component or shared utility classes) so label and text alignment are visually identical.
        -   Confirm that severity labels remain visually distinct and that spacing between rows stays consistent.
-   [x] Align warning rows in the Review step “Import warnings” + acknowledgement block.
    -   Rationale: The Review step acts as the final gate; admins should see a neat, aligned list of warnings above the acknowledgement checkbox.
    -   Tasks:
        -   Apply the same layout treatment as the metadata and modal surfaces so severity labels and messages align.
        -   Ensure the acknowledgement checkbox remains at the bottom of the block and that its text does not misalign relative to the warning rows.
-   [x] Perform focused UI/UX regression checks for warning lists.

    -   Rationale: Alignment changes are mostly visual but can impact readability and accessibility.
    -   Tasks:
        -   Re-run the manual scenarios captured in `docs/manual-qa/assets/evaluation-templates/warning-severity-ordering-and-grouping-*.png` and confirm that warning lists look visually tidy and aligned on metadata, modal, and review steps.
        -   Spot-check keyboard navigation and screen-reader output to ensure roles/labels for the severity and description text are unchanged.

-   Notes (2025-12-01): Implemented a shared `ImportWarningList` layout (fixed-width severity label column + `min-w-0` text region) across metadata, review, and modal surfaces, covered by the Template Wizard Vitest suite; manual visual regression against the screenshot set remains outstanding once the next QA session runs.
-   Notes (2025-12-01, follow-up): Severity badges now left-align within the fixed-width column (per manual QA feedback) while message text retains the existing alignment/wrapping, keeping all three warning surfaces visually consistent.

### J. Canonical PDF numbered prefixes — second pass

Post-fix validation shows that while the initial canonical cleanup greatly improved behaviour, some system-generated canonical PDFs still produce prompts with leading number sequences (often visible around the seventh question) after a PDF round-trip.

-   [x] Reproduce and instrument the remaining canonical PDF numbering issue.
    -   Rationale: The residual issue appears only on system-generated canonical PDFs and seems to manifest on specific questions (for example, the seventh), suggesting a nuanced interaction between export layout, page breaks, and PDF text extraction.
    -   Tasks:
        -   Construct or reuse a canonical template with at least 8–10 Likert questions (and a mix of short and long/wrapped prompts), export to PDF, and import back into the system.
        -   Capture the raw text returned by `PdfReader` for pages containing the affected question(s) to understand how ordered-list numbers and scale digits are emitted (for example, on separate lines vs inline with the prompt).
        -   Document any consistent patterns (such as digits appearing on a separate line right before question 7 or being duplicated across wraps) in this plan.
-   [x] Refine canonical PDF scale/number stripping heuristics.
    -   Rationale: The current `_strip_canonical_pdf_number_prefix` helper targets a broad class of numeric prefixes but may miss certain layouts or continuation lines (for example, where scale digits are emitted separately from the question sentence).
    -   Tasks:
        -   Extend canonical handling to treat “scale-only” lines (for example, lines that are entirely composed of `1 2 3 4 5` style digits and punctuation) as non-question content that should be skipped entirely when building question prompts.
        -   For lines that contain both number sequences and words, refine the token-based stripping rules to remove numeric chains while preserving the beginning of the natural-language sentence (for example, ensure stripping stops once the first alphabetic word is encountered).
        -   Guard against over-stripping by limiting aggressive cleanup to cases where the remainder clearly resembles a sentence (for example, starts with an uppercase letter and contains spaces/punctuation typical of prompts).
-   [x] Add targeted regression tests for “deep” canonical PDFs.
    -   Rationale: Existing canonical tests focus on the example template; additional tests should cover longer templates and multi-page scenarios where the bug has been observed.
    -   Tasks:
        -   Add a backend test that builds a canonical template with 8–10 Likert questions (including long/wrapped ones), exports to PDF via `TemplateExporter`, imports via `TemplateImporter`, and asserts that **none** of the imported prompts start with the known noisy patterns (for example, repeated `1. 2. 3. 4. 5.` chains).
        -   Assert that question counts per criterion match the source template and that `is_required` flags still mirror the original template.
-   [x] Reconfirm behaviour for legacy UCLM and external PDFs.
    -   Rationale: Any second-pass cleanup must not regress previously fixed flows (UCLM bullet PDFs) or over-strip meaningful numbers in external documents.
    -   Tasks:
        -   Re-run manual QA with `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.pdf` and confirm that prompts remain clean (no duplicated digits) and all questions are reconstructed as before.
        -   Import self-made and third-party PDFs used in earlier QA; verify that leading numbers that are part of the real question (for example, “10. Summarize your experience…”) are still present and that any structural/best-effort warnings remain sensible.
-   Notes (2025-12-01): Exporting a 17-question canonical template and inspecting the resulting `PdfReader` text confirmed that scale digits appear as separate trailing lines (for example, repeated `1.`–`6.` blocks) after each `<ol>`; `_strip_canonical_pdf_number_prefix` now skips those scale-only lines, only removes numeric prefixes when the remainder starts with readable prose, and leaves legacy/external inputs untouched. Regression coverage now includes the extended canonical round-trip, the scale-only fixture, and the existing UCLM/external tests, all of which pass under `pytest apps/backend/tests/services/test_template_importer.py -k pdf`.
