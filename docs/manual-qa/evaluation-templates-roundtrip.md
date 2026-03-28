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
  - Enforce the canonical formatting profile: Times New Roman for all text (title 26 pt, headings 14 pt, body 12 pt), 1.5 line spacing, 1" margins, title border in `#2F5597`, and `keep_with_next`/`keep_together` rules to avoid orphaned headings/questions.
- PDF imports:
  - System-generated v2 PDFs: expect clean round-trip with no structural warnings for typical templates.
  - External/legacy PDFs: best-effort parsing with explicit structural warnings when structure cannot be reliably reconstructed.
- Template Wizard hides the column-mapping UI for DOCX/PDF uploads and instead surfaces a “DOCX/PDF parsing tips” callout explaining that CSV/XLSX are the only formats with column mapping. The callout reminds admins to follow the canonical sample layout and that ambiguous prompts will fall back to the General (“Unassigned”) group.
- Any DOCX/PDF structural warnings (missing headings, General grouping, external PDFs, etc.) now funnel through the Import warnings modal. QA should confirm that the modal appears, that “Continue to preview” leaves the wizard on the Upload step, and that the same warnings are visible again on the Review step’s acknowledgement block.

### DOCX/PDF Parity Checklist (manual)

1. Export DOCX and PDF for the same template (sample or production).
2. Verify both files share:
   - Identical title text and metadata block copy.
   - Criterion headings in the same order with matching weight strings.
   - `(Required)`/`(Optional)` markers per question.
   - Total counts per section (Likert + “Open-ended questions”).
   - Times New Roman typography, 1.5 spacing, and title rule color `#2F5597`.
3. For multi-page templates, confirm headings stay with their list items and ordered numbering does not restart unexpectedly between pages.

## DOCX/PDF Import Guidance & Warning Taxonomy

- **Column mapping**: Confirm the wizard hides mapping fields for DOCX/PDF uploads and shows the parsing tips callout that directs admins to use the sample layout and expect General grouping when headings are ambiguous.
- **Warning classes**: Structural warnings cover missing headings, forced General grouping, or unrecognized files and must trigger the modal + Review acknowledgement flow. Semantic/normalization warnings (for inferred headings, normalized punctuation, etc.) should appear inline without blocking progression.
- **Modal vs Review step**: When structural warnings exist, assert that the modal appears, helper text such as `general-warning-helper-modal` or the PDF best-effort note renders, and “Continue to preview” leaves the wizard on the Upload tab until Next is clicked manually. The Review step must show the same warnings, helpers (`general-warning-helper-review`, `open-ended-warning-helper`), and require the acknowledgement checkbox before activation.
- **Style-light vs ambiguous**: Style-light inputs (Normal-styled headings) should only emit medium warnings with no General grouping. Completely missing/ambiguous headings must produce structural warnings and General grouping so admins know what to fix.
- **Open-ended heuristics**: Bullets under “Open-ended questions” or its synonyms should import as open-ended even without `?`. If warnings mention open-ended prompts, QA should confirm the helper renders and the prompts stay in the open-ended section.
- **PDF best-effort**: Expect PDF imports to mirror DOCX behavior when files are exported from the system. External PDFs may produce extra structure warnings; note any divergences so heuristics can be tuned.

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

1. Use the sample files under the backend regression-fixture directory:
   - `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.xlsx`.
   - `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.csv`.
2. Import each file via Template Wizard.
3. Expected:
   - Criteria and questions are parsed successfully; template is usable after review.
   - Warnings include a non-blocking note that `export_format_version` is missing (best-effort parsing).
   - No structural warnings for these well-structured legacy samples.

## Scenario 6 — Legacy/External PDF (UCLM Sample)

1. Import `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.pdf`.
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

## Scenario 8 — DOCX/PDF Parity (Multi-Page Template)

1. Create or export a template with at least ~25 questions so DOCX/PDF outputs span multiple pages (for example, duplicate the canonical example’s Likert prompts or use the extended factory fixture).
2. Export both DOCX and PDF.
3. Verify manually:
   - Title, metadata lines, criterion headings (with weight strings), and the “Open-ended questions” section appear in the same order.
   - Ordered lists continue numbering across page breaks without restarting, and headings stay attached to their corresponding list items (no orphan headings at the bottom of a page).
   - Typography matches the canonical profile (Times New Roman, title 26 pt with blue rule, headings 14 pt, body 12 pt, 1.5 line spacing, 1" margins, title/heading color `#2F5597`).
4. Re-import the DOCX and PDF to confirm Template Wizard shows identical section/question counts and no structural warnings for the canonical exports.

## Scenario 9 — Lazy DOCX/PDF Open-ended Prompts

1. Export the canonical sample template to DOCX and PDF (or download the Template Wizard DOCX/PDF sample).
2. Edit the exported files so the “Open-ended questions” bullets intentionally use “lazy” authoring styles:
   - Replace the canonical prompt text with `Open-ended question sample 1` (no trailing `?`).
   - Add a second bullet that is a single word such as `What` or `Where` (also without `?`).
   - Keep the heading labeled “Open-ended questions” or “Comments” to mirror real administrator behavior.
3. Import the edited DOCX version first:
   - Expected: The open-ended bullets appear in the Template Wizard preview as `open_ended` questions with `is_required = false`.
   - The Review step’s warning block may include the non-blocking helper text reminding admins to review open-ended prompts if any warnings reference “open-ended” or “Comments”.
   - No structural warnings should be emitted solely due to the missing question marks.
4. Import the edited PDF version (export the edited DOCX back to PDF if you need an updated file):
   - Expected: The same open-ended bullets appear in the preview, matching the DOCX import.
   - Structural warnings should remain empty unless the file was otherwise malformed; semantic/best-effort warnings are acceptable.
   - Confirm the Import warnings modal opens only if structural warnings exist (for example, when additional headings are removed). After clicking “Continue to preview,” the wizard must remain on the Upload step until you click “Next.”
5. For both imports, verify that:
   - The Review step’s “Open-ended questions” section lists the lazy prompts with their original text.
   - No questions are silently dropped or moved into “General.”
   - QA notes should record any additional warnings observed so we can validate whether wording tweaks are necessary.

## Scenario 10 — Style-light DOCX/PDF Headings and “General” Grouping

1. Start from the canonical DOCX export (or Template Wizard DOCX sample) and create two variants:
   - **Style-light variant:** Keep the same heading text but change each heading to Word’s “Normal” style (no Heading levels), keep the text in Title Case or ALL CAPS, and leave the numbered/bulleted lists intact.
   - **Ambiguous heading variant:** In addition to the changes above, delete one criterion heading entirely so its questions follow another section, or rename the heading to something vague like “Other notes”.
   - Save each variant as DOCX and export to PDF so both formats are available for import.
2. Import the style-light DOCX:
   - Expected: TemplateImporter infers each heading with **medium**-severity warnings (for example, “Heading ‘INSTRUCTION CLARITY’ was inferred from non-heading text”). The Template Wizard warning modal should not list structural warnings, and the Review step should show the medium warning copy plus the acknowledgement checkbox.
   - After acknowledging the modal, confirm the criteria list matches the canonical template and that no questions are sent to “General”.
3. Import the style-light PDF (exported from the same file):
   - Expected: The same inference warnings appear. Because PDFs are best-effort, confirm that only medium warnings appear (no structural warnings) and that the Review helper reminds admins to double-check inferred sections.
4. Import the ambiguous heading DOCX (the variant with a removed/renamed heading):
   - Expected: The Import warnings modal must include a **structural** warning stating that questions were grouped under “General” due to missing headings. The dialog’s helper text (`data-testid="general-warning-helper-modal"`) should appear, and after clicking “Continue to preview” the wizard should remain on the Upload step until “Next” is chosen manually.
   - On the Review step, confirm the General helper (`data-testid="general-warning-helper-review"`) appears, the questions from the ambiguous section now live under the “General” criterion, and the acknowledgement checkbox is required before activation.
5. Repeat step 4 with the ambiguous heading PDF:
   - Expected: Structural warnings persist (best-effort PDF parsing), the modal + Review helpers appear, and the questions land under “General”.
6. For every import above, document:
   - The warning messages shown in the modal and Review step.
   - Whether any unexpected criteria/questions were created or dropped.
   - Any deviations between DOCX and PDF so we can refine heuristics or helper copy if needed.

## QA Run Log — 2025-12-08 (Cluster 1 Final Verification)

- Command: `PYTHONPATH=apps/backend python scripts/manual_qa/run_docx_pdf_checks.py`
- Log: `docs/manual-qa/logs/cluster-1-docx-pdf-import-run-2025-12-08.json`
- Results summary:
  - Canonical DOCX/PDF (`docs/manual-qa/assets/evaluation-templates/canonical-template-v2.*`) re-imported without structural warnings; only medium “heading inferred” notices surfaced, confirming clean round-trips.
  - Legacy UCLM DOCX/PDF (from `apps/backend/tests/fixtures/evaluations/templates/uclm/`) parsed with the expected best-effort warnings (missing `export_format_version`, PDF format note) but no structural errors, matching Scenario 6 expectations.
  - Generated style-light DOCX (normal paragraphs + bullets) produced only medium inference warnings plus auto weight normalization, confirming Scenario 10 coverage.
  - Generated ambiguous-heading DOCX intentionally triggered the “General” fallback structural warnings; both the modal helper and Review helper are expected to surface for this file.
