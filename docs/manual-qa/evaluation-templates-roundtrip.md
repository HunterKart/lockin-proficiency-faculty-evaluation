# Manual QA — Evaluation Templates Import/Export Round-Trip

This document outlines manual QA scenarios for verifying template import/export round-trip behavior across XLSX/CSV/DOCX/PDF using the Template Wizard and Templates list.

## Formats and Canonical Schemas

- **Preferred for editing and re-import**: XLSX, DOCX.
- **Advanced option**: CSV using the canonical metadata + questions schema.
- **Printable/export-first, best-effort import**: PDF.

### XLSX (Canonical Three-Sheet Workbook)

- `Questions` sheet headers:
  - `criterion_code,criterion_label,weight_pct,question_text,type,is_required,placeholder,order_index`.
- `Criteria` sheet headers:
  - `criterion_code,criterion_label,weight_pct,order_index`.
- `Metadata` sheet:
  - Header row: `Key,Value`.
  - Contains at least: `template_name`, `intended_evaluator`, Likert scale description, `export_format_version`, and an export timestamp.

### CSV (Metadata Block + Questions Table)

- Metadata block:
  - Header row: `metadata_key,metadata_value`.
  - Rows for `template_name`, `intended_evaluator`, Likert scale description, `export_format_version`, then a blank row.
- Questions table:
  - Header row matching the XLSX `Questions` sheet.

### DOCX/PDF (Printable Exports)

- System-generated DOCX/PDF:
  - Embed `export_format_version` marker.
  - Include `(Required)` / `(Optional)` markers for every question.
  - Use headings for criteria and a separate “Open-ended questions” section.
- PDF imports:
  - System-generated v2 PDFs: expect clean round-trip with no structural warnings for typical templates.
  - External/legacy PDFs: best-effort parsing with explicit structural warnings when structure cannot be reliably reconstructed.

## Scenario 1 — XLSX Round-Trip (Canonical)

1. From Templates list, export an active template as XLSX.
2. Open the workbook and verify sheets:
   - `Questions`, `Criteria`, `Metadata` are present with canonical headers.
   - `Metadata` includes `template_name`, `intended_evaluator`, Likert scale, and `export_format_version=v2`.
3. Without editing, import the XLSX via Template Wizard (Import mode).
4. Expected:
   - Criteria titles, weights, question texts, types, and required flags match the original template.
   - No structural warnings.
   - Only normalization/best-effort warnings appear when weights do not total 100% or metadata is missing.

## Scenario 2 — CSV Round-Trip (Canonical)

1. Export the same template as CSV.
2. Verify:
   - Top section is a metadata block with header `metadata_key,metadata_value`.
   - Includes `template_name`, `intended_evaluator`, Likert scale, `export_format_version`.
   - After a blank row, the questions header matches the canonical headers.
3. Import this CSV in Template Wizard.
4. Expected:
   - Suggested name, intended evaluator, and Likert scale are populated from metadata.
   - Criteria/questions match the original template (aside from expected normalization).
   - No structural warnings for unmodified canonical exports.

## Scenario 3 — DOCX Round-Trip (System-Generated)

1. Export the template as DOCX.
2. Open and verify:
   - Template title appears as a heading.
   - Intended evaluator and Likert scale lines are present.
   - Criteria headings include weights (for example, `Instruction Clarity (40.00%)`).
   - Questions are rendered with `(Required)` / `(Optional)` markers.
3. Import this DOCX in Template Wizard.
4. Expected:
   - Criteria list matches the original template; no “General” section for system-generated files.
   - Open-ended questions are detected with correct `is_required` flags.
   - Structural warnings are absent for typical sample-like exports.

## Scenario 4 — PDF Round-Trip (System-Generated)

1. Export the template as PDF.
2. Open and verify:
   - Title and metadata (intended evaluator, Likert scale) are visible.
   - Criteria headings and questions are rendered as in DOCX.
   - Footer or small text includes `export_format_version: v2`.
3. Import this PDF in Template Wizard.
4. Expected:
   - Criteria and question counts match the original template.
   - Long questions are not split across multiple prompts; `(Required)` / `(Optional)` markers are stripped from prompts but drive `is_required`.
   - No structural warnings for canonical exports.

## Scenario 5 — Legacy/External XLSX and CSV (UCLM Samples)

1. Use the sample files under `temp/`:
   - `temp/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.xlsx`.
   - `temp/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.csv`.
2. Import each file via Template Wizard.
3. Expected:
   - Criteria and questions are parsed successfully; template is usable after review.
   - Warnings include a non-blocking note that `export_format_version` is missing (best-effort parsing).
   - No structural warnings for these well-structured legacy samples.

## Scenario 6 — Legacy/External PDF (UCLM Sample)

1. Import `temp/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.pdf`.
2. Expected:
   - Criteria and questions are parsed; open-ended questions are present.
   - A non-blocking best-effort warning indicates missing `export_format_version`.
   - Structural warnings appear only if headings are missing or questions cannot be reliably grouped; otherwise structural warnings may be empty for this well-structured sample.
   - Template Wizard shows a PDF best-effort note and groups structural vs other warnings in the import dialog.

## Scenario 7 — Manual Edits and Warnings

1. Take a canonical XLSX export and:
   - Remove the `Metadata` sheet or rearrange sheet order.
   - Change some `type` values to unrecognized strings.
2. Import the edited file.
3. Expected:
   - File remains importable when core columns are present.
   - Structural warnings appear only for genuine structural issues (for example, missing headings leading to “General” grouping).
   - Semantic and normalization warnings are clear and actionable (for example, unknown `question_type` values and weight normalization).

