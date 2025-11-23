# Evaluation Templates — Export and Round-trip Import Consistency Plan

Cluster: **2 of 4** (Export & round-trip import consistency).

This document is the implementation-ready plan for making export and round-trip import behavior across XLSX/CSV/DOCX/PDF reliable, predictable, and aligned with the canonical sample templates. It addresses issues found during manual QA where exported files did not round-trip cleanly, produced confusing warnings, and diverged from the formatting and metadata structure of the official samples.

It refines and extends:

- `docs/feature-specs-temp/plans/plan-evaluation-template-imports.md`
- `docs/feature-specs-temp/plans/plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md`
- `specs/006-faculty-evaluation-flow/spec.md`
- `specs/006-faculty-evaluation-flow/contracts/templates.yaml`

No code changes should occur until this plan is explicitly approved.

## References (current implementation)

- Template Wizard (import/export flows):
  - `frontend/src/features/evaluations/admin/TemplateWizard.tsx`
  - `frontend/src/features/evaluations/admin/TemplateWizardPage.tsx`
- Templates list / preview (export actions):
  - `frontend/src/features/evaluations/admin/TemplatesPage.tsx`
  - `frontend/src/features/evaluations/admin/TemplatePreviewAndArchive.tsx`
- Template export implementation:
  - `backend/app/services/evaluations/template_exporter.py`
  - `backend/app/api/v1/endpoints/evaluations_templates.py`
- Template import implementation:
  - `backend/app/services/evaluations/template_importer.py`
  - `backend/tests/api/test_evaluation_templates.py`
- Specs and contracts:
  - `specs/006-faculty-evaluation-flow/spec.md`
  - `specs/006-faculty-evaluation-flow/contracts/templates.yaml`
- QA artefacts (for comparison and regression):
  - `temp/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.xlsx`
  - `temp/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.csv`
  - `temp/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.docx`
  - `temp/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.pdf`

## Scope

In scope:

- Making exported XLSX/CSV/DOCX files round-trip back into the system with:
  - Correct title, metadata, criteria, and questions.
  - Preserved question types (Likert vs open-ended).
  - Stable section grouping (no unexpected “General” sections).
  - Only expected, clearly-explained warnings (e.g., weight normalization).
- Clarifying and enforcing the project’s stance on PDF round-trip:
  - Ensuring that PDFs exported by this system are as parse-friendly as practical.
  - Guaranteeing that failures to parse are surfaced explicitly, never silently.
- Aligning export formatting and layout with the canonical sample templates across all formats:
  - Column structure, metadata representation, fonts, and layout conventions.
- Reducing confusion for admins by making exports behave as a faithful, editable representation of templates that can be safely modified and re-imported.

Out of scope:

- Importing arbitrary third-party PDFs or spreadsheets with no relation to our export formats beyond best-effort parsing and warnings.
- Changing the core evaluation template data model (criteria/questions structure), which is covered by other specs.

## Relationship to existing plans

This plan:

- Builds on `plan-evaluation-template-imports.md`, which defined the initial import/export contracts and preview/warning behavior.
- Works together with `plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md`, which specifies canonical typography and layout for DOCX/PDF; this document focuses on structural and semantic round-trip behavior.

Where there is any ambiguity about round-trip semantics versus visual formatting, this plan governs semantics (what data must survive export/import), while the DOCX/PDF parity plan governs visual appearance.

## Source of truth and maintenance

- Treat this cluster plan as the primary source of truth for export and round-trip import behavior across XLSX/CSV/DOCX/PDF.
- During implementation:
  - Use the “Implementation Tasks (Checklist)” section to track progress by toggling `[ ]` → `[x]` as tasks are completed.
  - Update this document whenever export/import semantics change so it remains aligned with actual behavior.
- Once all tasks and acceptance criteria in this cluster are satisfied:
  - Mark the checklist items as completed.
  - Update `docs/feature-specs-temp/plans/plan-evaluation-template-imports.md` to note that Cluster 2 (export & round-trip import consistency) is fully delivered.
- When all four clusters (1–4) are complete:
  - `plan-evaluation-template-imports.md` can be marked as fully complete for the evaluation templates import/export and assignment hardening scope.

---

## Issue 1 — PDF Round-trip Import: Parsing Failures and Silent Degradation

### Current behavior (from QA)

- Exporting a template to PDF and then importing that PDF often fails to reconstruct the template correctly:
  - Titles are truncated:
    - Example: “University of Cebu: Lapu-Lapu and Mandaue Standard Evaluation Form” is imported as “University of Cebu: Lapu-Lapu”.
  - Questions are split incorrectly:
    - A single long question (e.g., a full sentence about providing a calendar of activities) is split into multiple shorter “questions” like:
      - “monthly or weekly basis to guide on their course activities and”
      - “requirements”
  - The import flow does not show a clear modal warning that parsing degraded or failed; admins may think the import is successful even though the template is corrupted.
- Net effect:
  - PDF exports are currently unsafe to rely on for round-trip import.
  - The behavior is inconsistent with expectations that exports should be compatible with imports, especially for admin workflows that prefer PDF as a portable format.

### Target behavior and stance on PDF round-trip

- PDF exports produced by this system should:
  - Be structured in a way that the importer can reliably reconstruct:
    - Full template title and metadata.
    - All questions, without splitting or truncating sentences.
  - When imported back, yield a template that matches the source template in:
    - Title and metadata.
    - Question text.
    - Question counts and ordering.
    - Question types where possible, or at least produce explicit warnings when type inference is uncertain.
- For externally-produced PDFs:
  - The importer remains best-effort; it cannot guarantee perfect round-trip.
  - However, any significant uncertainty or degradation must be surfaced:
    - Structural warnings in the modal.
    - Clear messaging that PDF imports are “best effort” and XLSX/DOCX are preferred for editable round-trip workflows.

### Plan of change

Backend (PDF export):

- Adjust PDF export layout to be more parse-friendly:
  - Ensure that:
    - Template title appears as a single, clearly identifiable line or block (no mid-title line breaks, no decorative prefixes).
    - Questions are rendered as:
      - Single text blocks per question, avoiding artificial splits.
      - Numbered or bullet items with consistent markers the parser can recognize (e.g., “1.”, “2.” or bullet glyphs), without wrapping mid-word.
    - Criteria headings and section boundaries follow a predictable pattern (used by the importer).
- If the PDF engine currently re-wraps text aggressively:
  - Explore hints (e.g., non-breaking spaces, explicit paragraph boundaries) that reduce mid-sentence splitting.

Backend (PDF import):

- Tighten parsing heuristics for PDFs generated by our exporter:
  - Treat contiguous lines belonging to one bullet/number as a single question until:
    - A new bullet/number appears.
    - A clear section boundary is detected.
  - Ensure title extraction:
    - Uses font size/position cues where available.
    - Falls back to the first non-empty heading line when alignment is consistent.
- Distinguish between:
  - “System-generated PDF export” (structural pattern matches our exporter).
  - “External PDF” (pattern not recognized).
  - For system-generated PDFs:
    - Expect near-perfect round-trip; any deviation should yield strong warnings.
  - For external PDFs:
    - Show a prominent notice that parsing is best-effort and may require manual cleanup.

Warning behavior:

- Introduce or refine error codes/warning types for PDF imports:
  - E.g., `PDF_PARSE_INCOMPLETE_TITLE`, `PDF_SPLIT_QUESTION`, `PDF_UNSTRUCTURED_CONTENT`.
- Ensure:
  - Structural warnings always trigger the “Import warnings detected” modal.
  - The modal summarizes PDF-specific issues in plain language (e.g., “Some long questions were split into multiple questions. Review and merge them in the preview before continuing.”).

Frontend:

- Template Wizard import flow:
  - When the import source is PDF:
    - Show a short helper text indicating:
      - PDF imports are best-effort.
      - XLSX and DOCX are preferred for clean round-trip editing.
  - Ensure that any structural warnings from PDF imports:
    - Open the warning modal.
    - Block progression to the criteria step until the admin acknowledges the warnings.

### Acceptance criteria

- When exporting a template to PDF and immediately re-importing it:
  - The preview shows:
    - The full template title.
    - All questions, without sentence fragmentation.
    - The same number of questions per criterion as the source template.
  - No critical warnings appear for a “healthy” system-generated PDF export (warnings for minor normalization are acceptable).
- When importing a PDF that does not match the system-generated structure:
  - Structural warnings appear summarizing:
    - Any truncated titles or split questions.
    - Sections that could not be recognized.
  - The admin must acknowledge these warnings before continuing.
- No PDF import path silently drops or splits questions without a corresponding warning in the modal.

---

## Issue 2 — XLSX Round-trip: Question Type Warnings and Section Grouping

### Current behavior (from QA)

- Exporting a template to XLSX and re-importing produces warnings like:
  - “Unknown question type ‘QuestionType.LIKERT’. Defaulted to rating scale questions.”
  - “Unknown question type ‘QuestionType.OPEN_ENDED’. Defaulted to rating scale questions.”
  - “Some questions did not have a section title, so they were grouped under ‘General’.”
- Root causes (inferred from behavior):
  - XLSX exports still write out internal enum-style values (e.g. `QuestionType.LIKERT`), while the importer expects:
    - Human-readable values (e.g. “Likert”, “Open-ended”), or
    - A different machine-readable vocabulary.
  - Section/criterion metadata in XLSX is not structured in a way that the importer consistently maps back to:
    - Correct criterion names.
    - Correct grouping of questions under those criteria.

### Target behavior

- XLSX exports should be the most robust round-trip format:
  - Exported question types must use a canonical encoding that the importer recognizes and can map back to the correct internal type.
  - Section titles/identifiers must be written in a canonical way so the importer can:
    - Reconstruct criteria.
    - Avoid spurious “General” sections when round-tripping a valid export.
- On round-trip of an XLSX export produced by this system:
  - There should be no “unknown question type” warnings.
  - Criteria and questions should match the source template exactly (aside from expected normalization).

### Plan of change

Backend (XLSX export):

- Define a canonical schema for exported XLSX:
  - Columns for questions should include, at minimum:
    - `criterion_title` (or a stable identifier plus a separate `criterion_title` column).
    - `question_type` (with canonical values such as `likert`, `open_ended`, etc.).
    - `prompt` (question text).
    - `required` (boolean).
    - `order_index` or similar.
  - Ensure that:
    - `question_type` uses the canonical values the importer understands, not the internal enum names.
    - Criteria-related columns are always populated for questions that belong to a criterion.
- Backward compatibility:
  - If it is likely that some existing XLSX exports are in use:
    - Importer should recognize both old (`QuestionType.LIKERT`) and new (`likert`) encodings, mapping them correctly.

Backend (XLSX import):

- Align the importer’s expectations with the canonical schema:
  - Recognize canonical `question_type` values and map them to internal enums.
  - Prefer explicit `criterion_title` columns and avoid grouping into “General” when a criterion is clearly specified.
- Tighten warnings:
  - Reserve “unknown question type” warnings for truly unrecognized values (e.g. user-typed arbitrary strings), not for exports produced by our own system.
  - Provide clear guidance when unknown types appear (e.g., “Change `question_type` to ‘likert’ or ‘open_ended’ in the spreadsheet, then re-import.”).

Frontend:

- Ensure column mapping help text and samples:
  - Reflect the canonical column names and values, so admins editing XLSX know what to expect.

### Acceptance criteria

- Round-tripping a template via XLSX export → import:
  - Produces a preview that:
    - Has identical criteria titles and weights.
    - Has identical question text and required flags.
    - Uses the same question types (Likert vs open-ended) as the source template.
  - Does not produce any “unknown question type” warnings for properly exported files.
- “General” section grouping:
  - Does not appear when round-tripping a valid system-generated XLSX export.
  - Only appears when the source XLSX truly omits or misconfigures criterion information.
- Tests:
  - At least one backend test asserts that:
    - Exported XLSX `question_type` values match the importer’s canonical vocabulary.
    - A full XLSX round-trip yields the same `TemplateRead` structure as the source.

---

## Issue 3 — CSV Export and Sample Format Misalignment

### Current behavior (from QA)

- CSV samples:
  - Include metadata information in a structured way.
  - Serve as guidance for how admins should construct or edit CSV templates.
- CSV exports of real templates:
  - Do not carry metadata in the same way as the sample.
  - Use a structure that diverges from the CSV samples, which:
    - Confuses admins who expect exports to mirror the sample structure.
    - Complicates round-trip import for CSV.

### Target behavior

- CSV samples and CSV exports should share the same structural format and metadata representation:
  - Columns, ordering, and metadata encoding should match.
- CSV exports should be reasonably round-trippable:
  - Re-importing a CSV export should reconstruct the template without structural surprises, provided the admin preserved the canonical structure.

### Plan of change

Backend (CSV export):

- Define a canonical CSV format:
  - Align with existing sample:
    - Same header row (column names).
    - Same approach for encoding metadata (either in dedicated columns or a separate metadata section at the top that the importer explicitly supports).
  - Ensure columns for:
    - Criteria/section identification.
    - Question text.
    - Question type.
    - Required flag.
    - Any other fields required by the importer.
- Adjust CSV export to:
  - Follow this canonical format exactly.

Backend (CSV import):

- Ensure importer understands:
  - The canonical CSV format from both sample and export.
  - Any necessary legacy format, if previously documented, with clear warnings when legacy formats are detected.

Frontend:

- Update CSV sample download/help text:
  - To clarify that CSV exports use the same structure as samples.

### Acceptance criteria

- CSV sample and CSV export for the same template structure:
  - Have the same header columns in the same order.
  - Encode metadata in the same way.
- Round-tripping a CSV export:
  - Produces a preview equivalent to the source template (criteria, questions, types), with at most minor normalization warnings.
- Tests:
  - Backend tests generate CSV from a template and re-import it, asserting structural equivalence.

---

## Issue 4 — Export Formatting and Metadata Alignment with Sample Templates (All Formats)

### Current behavior (from QA)

- XLSX samples:
  - Use Segoe UI 12.
  - Apply sensible column/row sizing (similar to “AutoFit Column Width”).
  - Include a metadata sheet/tab.
- XLSX exports:
  - Do not use the same font and sizing.
  - Do not include a metadata tab aligned with the sample.
- CSV samples vs exports:
  - Differ in how metadata is represented, as described in Issue 3.
- DOCX/PDF:
  - Have mostly unified structural layout (per the DOCX/PDF parity plan).
  - But previously did not fully match the canonical formatting.

### Target behavior

- For all four formats (XLSX/CSV/DOCX/PDF):
  - Exports should mirror the structure and metadata representation of their corresponding samples.
- For XLSX specifically:
  - While canonical font choice in UI may differ, exports should:
    - Use a professional, readable font (Segoe UI 12 is acceptable).
    - Apply reasonable column/row widths such that content is readable without manual resizing.
    - Include a metadata sheet/tab that aligns with the sample and import expectations.

### Plan of change

Backend:

- XLSX:
  - Add a metadata sheet/tab for exports if not already present:
    - Include template name, intended evaluator, scale description, and other key metadata present in the sample.
  - Apply basic column/row sizing:
    - Use library features to approximate “AutoFit” for key columns.
  - Use Segoe UI 12 (or a comparable, consistent font) for exported XLSX:
    - This is orthogonal to DOCX/PDF’s use of Times New Roman; spreadsheets have their own visual conventions.
- CSV:
  - As per Issue 3, align metadata encoding with sample format.
- DOCX/PDF:
  - Rely on `plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md` for typography and layout; ensure exports follow that plan so they also match samples.

Frontend:

- Help text:
  - Update any import/export-related help to convey:
    - XLSX exports mirror the XLSX sample layout and metadata structure.
    - CSV exports mirror the CSV sample structure.

### Acceptance criteria

- XLSX exports:
  - Contain a metadata sheet matching the sample.
  - Open in Excel/LibreOffice with readable column/row dimensions.
  - Use a consistent, professional font (e.g., Segoe UI 12).
- CSV and XLSX exports, when compared to their samples:
  - Show the same column structures and metadata representation.
- DOCX/PDF:
  - Already meet the canonical formatting/parity criteria defined in their dedicated plan.

---

## Issue 5 — Warnings, UX, and Round-trip Expectations

### Problem

- Current warning behavior:
  - For system-generated exports, admins see unexpected warnings (e.g., unknown question types) that should not occur.
  - For severe issues (PDF parsing failures), warnings may not appear prominently, allowing silent degradation.
- There is no clear, user-facing articulation of:
  - Which formats are “first-class” for round-trip editing.
  - What admins should do when they encounter warnings after editing exported files.

### Target behavior

- Warnings should:
  - Be rare for round-tripping unmodified system-generated exports.
  - Be specific and actionable when they do appear.
- UX should:
  - Clearly present XLSX and DOCX as preferred round-trip formats.
  - Present CSV as an acceptable, more advanced option.
  - Present PDF as best-effort for import, but robust and canonical for export/printing.

### Plan of change

Backend:

- Normalize warning taxonomy:
  - Distinguish warnings into:
    - Structural (e.g., missing sections, malformed rows).
    - Semantic (e.g., unknown question type).
    - Best-effort import (e.g., external PDF/Docx that does not match our export structure).
- Ensure:
  - Structural warnings always trigger the warning modal.
  - Semantic warnings appear in the Review step and in the modal’s “details” section.
  - Warnings include hints about which rows or questions are affected.

Frontend:

- Template Wizard:
  - Provide a short “format guidance” note near the Upload step:
    - Emphasize XLSX/DOCX as recommended for round-trip.
    - Clarify that CSV requires careful adherence to the sample structure.
    - Clarify that PDF import is best-effort and mainly for external documents, while PDF export is the canonical printable form.
  - Improve warning modal:
    - Group warnings by severity (critical vs informational).
    - For system-generated exports, emphasize that any warnings indicate divergence from canonical structure or manual edits.

### Acceptance criteria

- Round-tripping unmodified system-generated exports:
  - XLSX and DOCX: no warnings beyond optional, clearly-labeled normalization notices (e.g., weight totals normalized to 100%).
  - CSV: no structural warnings when the file has not been manually edited.
  - PDF: no structural warnings for exports produced by this system that follow the agreed PDF-export contract.
- Round-tripping manually-edited exports:
  - Warnings identify:
    - Specific problems (e.g., unknown `question_type` value).
    - Suggested fixes (“Change to ‘likert’ or ‘open_ended’.”).
- Users see clear guidance in the UI about which formats to prefer for round-trip editing.

---

## Implementation Tasks (Checklist)

Backend:

- [ ] Adjust PDF export layout and PDF import heuristics to support safe round-trip for system-generated PDFs and explicit warnings for external PDFs.
- [ ] Define canonical `question_type` and criterion columns for XLSX exports and update exporter/importer accordingly.
- [ ] Implement backward-compatible handling of legacy XLSX `question_type` encodings.
- [ ] Align CSV exports with the canonical CSV sample format and adjust CSV importer to match.
- [ ] Add/extend tests for:
  - XLSX round-trip with preserved question types and section grouping.
  - CSV round-trip matching sample structure.
  - PDF round-trip for system-generated exports, including warning behavior for malformed PDFs.

Frontend:

- [ ] Update Template Wizard upload step to provide format guidance and highlight preferred round-trip formats.
- [ ] Ensure PDF-specific warnings and best-effort notes are surfaced when importing PDFs.
- [ ] Improve warning modal grouping/severity and messaging for round-trip scenarios.

Docs & QA:

- [ ] Update `specs/006-faculty-evaluation-flow/spec.md` to clarify round-trip expectations per format.
- [ ] Add or update manual QA docs under `docs/manual-qa/` to include explicit round-trip scenarios for each format.
- [ ] Capture representative export/import screenshots and sample files after the new behavior is implemented.
