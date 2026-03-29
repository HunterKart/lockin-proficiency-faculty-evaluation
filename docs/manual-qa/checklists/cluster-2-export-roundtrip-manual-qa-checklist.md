# Cluster 2 — Export & Round-Trip Manual QA Checklist

This file is a _practical workbook_ for doing the remaining manual validations for Cluster 2 (template export and round-trip consistency). Use it alongside:

-   `docs/planning/plans/plan-evaluation-cluster-2-template-export-roundtrip-consistency.md`
-   `docs/manual-qa/evaluation-templates-roundtrip.md`

All automated tests and lint checks are already passing. The remaining work is to:

-   Capture representative exports and screenshots.
-   Manually eyeball behaviour in the UI and external tools (Excel/Word/PDF viewers).
-   Confirm there are no unexpected warnings, structural issues, or data mismatches.

Store all screenshots and extra sample files under:

-   `docs/manual-qa/assets/evaluation-templates/`

You can copy/paste the checklist below into your notes or simply edit this file as you go.

---

## 0. Pre‑requisites

-   [x] Backend and frontend dev servers or the equivalent test/staging environment are running.
-   [x] You can log in as a University Admin with access to the Evaluation Templates and Template Wizard.
-   [x] The “canonical” evaluation template exists and is active (for example, the example template created via the Template Wizard).
-   [x] The UCLM sample files are present:
    -   `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.xlsx`
    -   `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.csv`
    -   `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.pdf`

If any of these pre‑requisites are not met, fix them first before you start capturing artefacts.

---

## 1. Canonical XLSX Export & Import

### 1.1 Select a canonical template

Recommended: use a simple, well‑formed template that matches the example used in tests:

-   3 criteria (Instruction Clarity, Engagement, Student Support or similar).
-   Each criterion has ~3–6 Likert questions.
-   1–2 open‑ended questions.
-   Likert scale: 5‑point or 4‑point.

**Steps**

1. Sign in as a University Admin.
2. Navigate to the **Evaluation Templates** list.
3. Identify an **Active** template that fits the structure above (or create one via the Template Wizard if needed).
4. Note the template name; you will reuse it across all format tests.

### 1.2 Export XLSX (canonical schema)

**Steps**

1. On the Templates list, locate the canonical template row.
2. Use the export action and choose **XLSX**.
3. Save the file locally as something like:
    - `docs/manual-qa/assets/evaluation-templates/canonical-template-v2.xlsx`
4. Open it in Excel (or LibreOffice/OpenOffice equivalent).

**What to inspect & capture**

-   **Screenshot A1 — XLSX Questions sheet**

    -   Navigate to the `Questions` sheet.
    -   Confirm header row (row 1) is exactly:
        -   `criterion_code,criterion_label,weight_pct,question_text,type,is_required,placeholder,order_index`
    -   Inspect several rows:
        -   `criterion_code` is an integer‑like ID that matches a real criterion.
        -   `criterion_label` is the human title (e.g., “Instruction Clarity”).
        -   `weight_pct` matches the criterion’s weight (e.g., 40, 35, 25).
        -   `type` is `likert` for rating questions, `open_ended` for open‑ended questions (no `QuestionType.*`).
        -   `is_required` is `True` or `False` consistent with the template.
        -   `order_index` is a contiguous sequence starting at 0.
    -   Capture the view with headers and at least the first ~10 rows.
    -   Save screenshot as:
        -   `docs/manual-qa/assets/evaluation-templates/canonical-xlsx-questions.png`

-   **Screenshot A2 — XLSX Criteria sheet**

    -   Navigate to the `Criteria` sheet.
    -   Confirm header row:
        -   `criterion_code,criterion_label,weight_pct,order_index`
    -   Verify:
        -   The number of criteria matches what you see in the UI.
        -   `criterion_code` values match those used in the Questions sheet.
        -   `weight_pct` sums roughly to 100 (minor rounding is fine).
    -   Save screenshot as:
        -   `docs/manual-qa/assets/evaluation-templates/canonical-xlsx-criteria.png`

-   **Screenshot A3 — XLSX Metadata sheet**
    -   Navigate to the `Metadata` sheet.
    -   Confirm header row:
        -   `Key,Value`
    -   Verify the presence of keys:
        -   `template_name` with correct template name.
        -   `intended_evaluator` (e.g., “Student”).
        -   `likert_scale` or similar description (e.g., “5-Point”).
        -   `export_format_version` = `v2`.
        -   A timestamp (e.g., `exported_at`).
    -   Save screenshot as:
        -   `docs/manual-qa/assets/evaluation-templates/canonical-xlsx-metadata.png`

**What to watch for (potential bugs)**

-   Headers missing or wrong.
-   `type` uses old enum names (`QuestionType.LIKERT`).
-   No `export_format_version` row.
-   Weights or order indices clearly mismatched vs. the UI.

### 1.3 Import XLSX via Template Wizard

**Steps**

1. Open the Template Wizard in **Import** mode.
2. Use the upload dropzone to select `canonical-template-v2.xlsx`.
3. Click **Generate preview**.

**What to inspect & capture**

-   **Warnings / modal**

    -   For this canonical export, you should see:
        -   No _structural_ warnings.
        -   Possibly no warnings at all, unless you previously edited the file.
    -   If you _do_ see structural warnings at this stage, capture them:
        -   `docs/manual-qa/assets/evaluation-templates/canonical-xlsx-structural-warning.png`
        -   Note the message text for follow‑up.

-   **Criteria step**

    -   Confirm:
        -   Criteria titles and weights exactly match the source template.
        -   No “General” criterion appears unless your original template had one.
    -   Capture:
        -   `docs/manual-qa/assets/evaluation-templates/canonical-xlsx-criteria-preview.png`

-   **Questions step**

    -   Confirm:
        -   Number of questions per criterion matches the original template.
        -   Open‑ended questions appear in the correct section.
        -   Required flags match (check at least one required and one optional).
    -   Capture:
        -   `docs/manual-qa/assets/evaluation-templates/canonical-xlsx-questions-preview.png`

-   **Review step**
    -   Confirm:
        -   “Import warnings” section is empty, or only contains normalization/best‑effort hints if you intentionally changed weights/metadata.
        -   The acknowledgement checkbox is present but doesn’t _need_ to be used to save as draft.
    -   Capture:
        -   `docs/manual-qa/assets/evaluation-templates/canonical-xlsx-review.png`

**Red flags**

-   Any “Unknown question type” warning.
-   Structural warning grouping questions under “General” for this canonical file.
-   Missing open‑ended questions or obvious count mismatches.

---

## 2. Canonical CSV Export & Import

### 2.1 Export CSV (canonical format)

**Steps**

1. From the same canonical template, use export action → **CSV**.
2. Save as:
    - `docs/manual-qa/assets/evaluation-templates/canonical-template-v2.csv`
3. Open the file in a text editor.

**What to inspect & capture**

-   **Metadata block**

    -   First line: `metadata_key,metadata_value`.
    -   Next lines include at least:
        -   `template_name,<value>`
        -   `intended_evaluator,<value>`
        -   `likert_scale,<value>` or equivalent.
        -   `export_format_version,v2`.
    -   A completely blank line after metadata.

-   **Questions table**

    -   Immediately after the blank line:
        -   Header row identical to XLSX’s `Questions` sheet header.
    -   Several data rows:
        -   Same `criterion_code`, `criterion_label`, `weight_pct`, `type`, etc. as in the XLSX Questions sheet.

-   **Screenshot B1**
    -   Show metadata block and questions header+first rows.
    -   Save as:
        -   `docs/manual-qa/assets/evaluation-templates/canonical-csv-structure.png`

**Red flags**

-   No metadata header; metadata lines jammed in with questions.
-   Missing or incorrect `export_format_version`.
-   Mismatched questions header (missing columns).

### 2.2 Import CSV via Template Wizard

**Steps**

1. Template Wizard → Import → upload `canonical-template-v2.csv`.
2. Click **Generate preview**.

**What to inspect & capture**

-   **Details step**

    -   After preview, go back to Details:
        -   Template name should be suggested from `template_name`.
        -   Intended evaluator and Likert scale should be auto‑selected from metadata.
    -   Screenshot:
        -   `docs/manual-qa/assets/evaluation-templates/canonical-csv-details.png`

-   **Warnings**

    -   For unmodified canonical CSV:
        -   No structural warnings.
        -   Possibly no warnings at all, or only normalization if you deliberately disturbed the file.

-   **Criteria & Questions steps**
    -   Same checks as for XLSX (titles, weights, counts, types, required flags).
    -   Capture:
        -   `docs/manual-qa/assets/evaluation-templates/canonical-csv-criteria-preview.png`
        -   `docs/manual-qa/assets/evaluation-templates/canonical-csv-questions-preview.png`

**Red flags**

-   Structural warnings when the CSV clearly follows the canonical schema.
-   Wrong or missing metadata-derived fields in the Details step.

---

## 3. Canonical DOCX Export & Import

### 3.1 DOCX Export

**Steps**

1. Export the canonical template as **DOCX**.
2. Save as:
    - `docs/manual-qa/assets/evaluation-templates/canonical-template-v2.docx`
3. Open in Word (or a DOCX viewer).

**What to inspect & capture**

-   **Body structure**

    -   Title at top with correct template name.
    -   Two lines beneath:
        -   `Intended evaluator: <Role>`
        -   `Likert Scale Range/Scale Used: <Description>`
    -   Section headings for criteria:
        -   E.g., `Instruction Clarity (40.00%)`.
    -   Bulleted or numbered questions under each heading:
        -   Each ends with italic `(Required)` or `(Optional)`.
    -   Section `Open-ended questions` with corresponding bullet list.

-   **Screenshot C1**

    -   Capture title and metadata lines.
    -   `docs/manual-qa/assets/evaluation-templates/canonical-docx-header.png`

-   **Screenshot C2**
    -   Capture one criterion heading + its list of questions with markers.
    -   `docs/manual-qa/assets/evaluation-templates/canonical-docx-criterion.png`

**Red flags**

-   Missing `(Required)/(Optional)` markers.
-   Criterion headings without weights.
-   Obvious truncated questions.

### 3.2 DOCX Import

**Steps**

1. Template Wizard → Import → upload `canonical-template-v2.docx`.
2. Generate preview.

**What to inspect & capture**

-   **Warnings**

    -   For system-generated DOCX:
        -   No structural warnings in normal cases.
        -   No “General” section unless the original template genuinely had no headings.

-   **Criteria & Questions**

    -   Same checks as XLSX:
        -   Titles and weights match.
        -   Likert vs open‑ended classification correct.
        -   Required flags honoured from `(Required)/(Optional)` markers.

-   **Screenshots**
    -   `docs/manual-qa/assets/evaluation-templates/canonical-docx-criteria-preview.png`
    -   `docs/manual-qa/assets/evaluation-templates/canonical-docx-questions-preview.png`

**Red flags**

-   Questions grouped under “General” despite clear headings.
-   Required/optional markers not reflected in flags.

---

## 4. Canonical PDF Export & Import

### 4.1 PDF Export

**Steps**

1. Export the canonical template as **PDF**.
2. Save as:
    - `docs/manual-qa/assets/evaluation-templates/canonical-template-v2.pdf`
3. Open in a PDF viewer.

**What to inspect & capture**

-   **Content**

    -   Title and metadata near top (intended evaluator, Likert scale).
    -   Criteria headings with weights and bullet lists.
    -   `Open-ended questions` section with bullet list.
    -   Small `export_format_version: v2` line in a subtle region (footer or small block).

-   **Screenshot D1**

    -   Show title + metadata + part of first criterion.
    -   `docs/manual-qa/assets/evaluation-templates/canonical-pdf-header.png`

-   **Screenshot D2**
    -   Show `export_format_version: v2` footer/meta.
    -   `docs/manual-qa/assets/evaluation-templates/canonical-pdf-version.png`

### 4.2 PDF Import (system-generated)

**Steps**

1. Template Wizard → Import → upload `canonical-template-v2.pdf`.
2. Generate preview.

**What to inspect & capture**

-   **Warnings/Modal**

    -   For a v2 PDF with canonical layout:
        -   No structural warnings expected.
        -   Possibly no non-structural warnings either.
    -   Capture:
        -   `docs/manual-qa/assets/evaluation-templates/canonical-pdf-warnings.png` (even if there are none, capture the empty state).

-   **Preview**

    -   Titles and criteria same as original template.
    -   Number of questions per criterion matches.
    -   Long questions appear as single prompts with no `(Required)/(Optional)` residue.
    -   Required flags matching markers.

-   **Screenshots**
    -   `docs/manual-qa/assets/evaluation-templates/canonical-pdf-criteria-preview.png`
    -   `docs/manual-qa/assets/evaluation-templates/canonical-pdf-questions-preview.png`

**Red flags**

-   Structural warnings (`grouped under "General"`, `No readable text`).
-   Long prompts split into multiple questions.
-   Missing open-ended questions.

---

## 5. Legacy UCLM Samples (XLSX, CSV, PDF)

These files approximate “real” legacy/external formats. The system should import them reliably while surfacing best‑effort warnings.

### 5.1 UCLM XLSX Import

**Steps**

1. Template Wizard → Import.
2. Upload:
    - `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.xlsx`
3. Generate preview.

**Expected behaviour**

-   Criteria:
    -   Several sections roughly matching UCLM’s form.
    -   No “General” grouping if the headings are clear.
-   Questions:
    -   Full set parsed (this sample is large; exact count not critical, but there should be no obviously missing sections).
    -   Types mapped from `QuestionType.LIKERT` to canonical `likert`.
-   Warnings:
    -   Non-blocking best‑effort warning mentioning `export_format_version` is missing.
    -   No structural warnings for this sample.

**Screenshots**

-   `docs/manual-qa/assets/evaluation-templates/uclm-xlsx-warnings.png` (Review step).
-   `docs/manual-qa/assets/evaluation-templates/uclm-xlsx-criteria-preview.png` (first few criteria).
-   `docs/manual-qa/assets/evaluation-templates/uclm-xlsx-questions-preview.png` (subset of questions).

**Red flags**

-   Structural warning grouping everything under “General”.
-   Many questions missing.
-   Unknown question type warnings for `QuestionType.*`.

### 5.2 UCLM CSV Import

**Steps**

1. Template Wizard → Import.
2. Upload:
    - `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.csv`
3. Generate preview.

**Expected behaviour**

-   Similar to XLSX behaviour:
    -   Criteria and questions parse successfully.
    -   Best‑effort warning about missing `export_format_version`.
    -   No structural warnings.

**Screenshots**

-   `docs/manual-qa/assets/evaluation-templates/uclm-csv-warnings.png`
-   `docs/manual-qa/assets/evaluation-templates/uclm-csv-criteria-preview.png`
-   `docs/manual-qa/assets/evaluation-templates/uclm-csv-questions-preview.png`

**Red flags**

-   Same as for XLSX.

### 5.3 UCLM PDF Import

**Steps**

1. Template Wizard → Import.
2. Upload:
    - `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.pdf`
3. Generate preview.

**Expected behaviour**

-   Parsed:
    -   Criteria and questions present (non-zero).
    -   At least one open-ended question.
-   Warnings:
    -   A non-blocking best‑effort warning about missing `export_format_version`.
    -   **No structural warnings** for this particular sample (tests indicate it is structurally sound).

**Screenshots**

-   `docs/manual-qa/assets/evaluation-templates/uclm-pdf-warnings.png` (showing best‑effort message in “Other notes”).
-   `docs/manual-qa/assets/evaluation-templates/uclm-pdf-criteria-preview.png`
-   `docs/manual-qa/assets/evaluation-templates/uclm-pdf-questions-preview.png`

**Red flags**

-   Structural warnings grouping under “General” if the PDF looks clearly structured.
-   Large sections or open-ended questions missing.

---

## 6. External/Problematic PDF Behaviour

You can also validate the “external PDF with structural issues” behaviour outside of tests:

**Approach**

-   Take a non-system-generated PDF with:
    -   A title and metadata lines.
    -   Questions that are _not_ grouped under clear headings.

**Expected behaviour when importing**

-   Structural warnings such as:
    -   Questions grouped under “General”.
-   Additional structural warning:
    -   “This PDF does not match the current system-generated export format. Parsing used best-effort heuristics; review sections and questions carefully.”
-   Template Wizard should:
    -   Open the warnings modal.
    -   Block progression until the admin acknowledges these structural warnings.

**What to capture**

-   `docs/manual-qa/assets/evaluation-templates/external-pdf-structural-warning-modal.png` showing:
    -   Structural warnings list with both “General” grouping and the “does not match…” message.

**Red flags**

-   External, obviously messy PDFs importing _without_ any structural warning.

---

## 7. Deliberate “Edited Canonical” Scenarios

These are optional but useful for spotting regressions that tests might miss.

### 7.1 Edited XLSX (metadata sheet removed)

**Steps**

1. Take the canonical XLSX export.
2. Delete the `Metadata` sheet.
3. Save as `docs/manual-qa/assets/evaluation-templates/canonical-xlsx-no-metadata.xlsx`.
4. Import via Template Wizard.

**Expected**

-   Still importable.
-   Structural warnings:
    -   Only if other structural issues exist.
-   Warnings:
    -   Best‑effort / missing metadata warning is acceptable.

**Red flags**

-   Import fails outright.
-   All questions forced under “General” with no apparent reason.

### 7.2 Edited CSV (invalid question types)

**Steps**

1. Take canonical CSV export.
2. Change one `type` cell from `likert` to something arbitrary (e.g., `freeform-likert`).
3. Import via Template Wizard.

**Expected**

-   Import still works.
-   Warnings:
    -   An “Unknown question type” message with guidance to change to `likert` or `open_ended`.
-   Question:
    -   Defaults to Likert, but you may want to manually adjust it in the wizard.

**Red flags**

-   Import silently drops the question or misclassifies it without any warning.

---

## 8. Final Checklist for Cluster 2 Manual Work

-   [x] Canonical XLSX exports captured (Questions, Criteria, Metadata).
-   [x] Canonical XLSX import screens captured (Criteria, Questions, Review).
-   [x] Canonical CSV export structure captured.
-   [x] Canonical CSV import screens captured.
-   [x] Canonical DOCX export and import screens captured.
-   [x] Canonical PDF export and import screens captured.
-   [x] UCLM XLSX import preview & warnings captured.
-   [x] UCLM CSV import preview & warnings captured.
-   [x] UCLM PDF import preview & warnings captured.
-   [x] At least one external/problematic PDF tested and structural warnings captured.
-   [x] Optional edited-canonical XLSX/CSV scenarios evaluated; any anomalies noted.

When all the boxes above are checked and no red flags remain, you can confidently mark the final Docs & QA item in the Cluster 2 plan as complete.
