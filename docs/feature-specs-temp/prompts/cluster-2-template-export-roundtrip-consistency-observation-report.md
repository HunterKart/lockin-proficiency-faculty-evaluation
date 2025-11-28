## Executive summary

Overall, the export/import roundtrip for canonical templates (XLSX, CSV, DOCX, PDF) is functionally solid: structures are preserved, all expected sheets/sections and questions appear correctly, and canonical imports do not raise structural warnings. Legacy UCLM templates and reasonably structured external files are also parsed correctly in most cases, showing good backwards compatibility and robustness.

The main issues are not about data loss but about clarity, consistency, and UX:

-   Metadata and readability

    -   `exported_at` values in XLSX and CSV are precise but not human-friendly. A readable date/time representation is needed alongside the raw value.

-   Formatting consistency in exports

    -   DOCX and PDF exports use bulleted (unordered) lists for questions; they should use ordered/numbered lists so question order is clear. Importers should continue to accept both.

-   Warning and error UX across imports

    -   Warnings (missing `export_format_version`, legacy formats, PDF heuristics, structural issues) are often only visible after navigating back to metadata and do not always appear in the review step.
    -   The flow jumps immediately to the next step after “Generate Preview”, even when warnings exist.
    -   The acknowledgement checkbox in the review step appears at the top rather than at the bottom where it would more naturally act as a final “I accept these warnings” gate.
    -   Inline-only errors like “No recognizable rows were found in the uploaded file” are too easy to miss and should be surfaced via a modal.

-   Legacy and external file handling

    -   Legacy UCLM DOCX/PDF/CSV/XLSX imports mostly work, but:

        -   Legacy PDF imports show a regression where long questions are split across multiple entries.
        -   Criteria weights can behave oddly when a “General” criterion is auto-created (e.g., total weight summing to 150%). Existing criterion weights should not be silently changed.
        -   Detection of `export_format_version` is inconsistent: canonical DOCX appears to have no obvious marker but does not trigger the same warning as legacy/external DOCX.

-   Invalid question types and auto-healing

    -   Editing question types to slightly invalid values (e.g., `freeform-likert`, `free-form-open_ended`) triggers incorrect warnings about missing section titles and unnecessary “General” grouping even when section information is present.
    -   The importer should attempt to “auto-heal” invalid types by matching on keywords like `likert` and `open_ended` instead of defaulting and emitting misleading warnings.

In short, the core data roundtrip is in good shape. The recommended next steps are to (1) improve human readability (`exported_at`), (2) standardize list formatting in DOCX/PDF exports, (3) make warnings and errors more visible and consistent (modals, review-step summary, checkbox placement), (4) fix regressions and weight behavior in legacy PDF imports, and (5) add smarter auto-healing for slightly invalid question type values.

---

## Explicit and Thorough Observations, issues, and key findings from manual QA (Feature/issue cluster: `docs/feature-specs-temp/plans/plan-evaluation-cluster-2-template-export-roundtrip-consistency.md`; Manual validation guide: `temp/cluster-2-export-roundtrip-manual-qa-checklist.md`)

---

1.2 Export XLSX (canonical schema)

1. Column width / “AutoFit”

    The export appears to apply an “AutoFit column width” style behavior, but it does not fully account for very long cell content. Most columns fit their content, but when a column contains a particularly long value, the column width is not expanded enough, resulting in partially hidden content.

    Expected behavior: for each column, the width should be based on the longest cell in that column so that all content is visible without manual resizing.

    This is a required improvement.

2. Metadata sheet – exported_at readability

    All expected sheets/tabs are present. For each sheet/tab, header rows and data are correct and match expectations.

    On the `metadata` sheet, the `exported_at` value is accurate and precise, but difficult to read for humans.

    Suggested improvement: either
    – add a human-friendly representation next to the existing value in parentheses, or
    – replace it with a more readable format (for example: `November 27, 2025 at 14:44:45 <Timezone>`).

3. No other issues

    No additional issues were found for XLSX export beyond the points above.

---

1.3 Import XLSX via Template Wizard

1. Structural validation

    Importing `canonical-template-v2.xlsx` raises no structural warnings (or any warnings), as expected.

2. Criteria step

    The criteria step matches the expected structure and content. No issues observed.
    No screenshots captured due to length and because nothing unexpected was present.

3. Questions step

    The questions step also matches expectations, with no issues observed.
    No screenshots captured due to length and lack of anomalies.

4. Review step and warnings UX

    The review step shows no issues with the imported content.

    However, there is no “import warnings” section or acknowledgement checkbox displayed in this step. If the design/spec expects these elements to appear (even when no warnings exist), their absence may be a bug. If they are only shown when there are actual warnings, then this behavior is expected.

---

2.1 Export CSV (canonical format)

1. Metadata block

    The metadata block has the expected initial header line (`metadata_key,metadata_value`), followed by:

    - `template_name,<value>`
    - `intended_evaluator,<value>`
    - `likert_scale,<value>` (or equivalent)
    - `export_format_version,v2`
    - `exported_at,<value>`

    All values are correct and as expected.

    As with XLSX, `exported_at` is accurate but not very human-readable.

    Suggested improvement: add a human-friendly representation next to the existing value or convert it to a readable format (for example: `November 27, 2025 at 14:44:45 <Timezone>`).

2. Questions table

    The questions table header row matches the `Questions` sheet/tab from the XLSX export. All data rows are present and correct. The values under each header/column are accurate and complete. No issues found.

3. Screenshot reference

    CSV structure screenshot: `temp/manual-qa/canonical-csv-structure.png`

---

2.2 Import CSV via Template Wizard

1. Structural validation

    Importing `canonical-template-v2.csv` raises no structural warnings (or any warnings), as expected.

2. Criteria step

    The criteria step matches the expected structure and content. No issues observed.
    No screenshots captured due to length and lack of anomalies.

3. Questions step

    The questions step matches expectations, with no issues observed.
    No screenshots captured due to length and lack of anomalies.

4. Review step and warnings UX

    The review step shows no issues with the imported content.

    As with XLSX import, there is no “import warnings” section or acknowledgement checkbox in the review step. If these are expected in this flow, their absence may be an issue; otherwise this is expected behavior.

---

3.1 DOCX Export

1. Body structure and list formatting

    - The title at the top matches the template name and is correct.
    - The two metadata lines below the title are present and accurate:

        - `Intended evaluator: <Role>`
        - `Likert Scale Range/Scale Used: <Description>`

    - All criteria/section headings are present with the correct weights.
    - All Likert-type questions under each criterion are present, but are rendered as bulleted (unordered) lists.
    - The `Open-ended questions` section is present with correct questions, but again uses bulleted lists instead of numbered lists.

    Expected behavior: DOCX exports should use ordered/numbered lists for questions (Likert and open-ended) to reflect the intended order of questions. The importer should still support both bulleted and numbered lists, but exports and downloadable sample DOCX files should favor ordered/numbered lists.

    Screenshots:

    - Header: `temp/manual-qa/canonical-docx-header.png`
    - Criterion + questions: `temp/manual-qa/canonical-docx-criterion.png`

2. Summary

    No other issues were observed for DOCX export aside from the list type (bulleted vs numbered).

---

3.2 DOCX Import

1. Structural validation

    Importing `canonical-template-v2.docx` raises no structural warnings (or any warnings), as expected.

2. Criteria step

    Criteria are displayed correctly with no issues.
    No screenshots captured due to length and lack of anomalies.

3. Questions step

    Questions are displayed correctly with no issues.
    No screenshots captured due to length and lack of anomalies.

4. Review step and warnings UX

    The review step shows no issues with the imported content.

    As with other canonical imports, there is no import warnings section or acknowledgement checkbox in this case. If the spec requires those elements even when no warnings exist, this would be an issue; if they are conditional on warnings, this behavior is expected.

---

4.1 PDF Export

1. Content and structure

    - Title and metadata near the top (intended evaluator and Likert scale) match the DOCX export, showing good parity. Values are correct.
    - Criteria headings and weights are correctly rendered, with questions under each criterion appearing as bulleted lists.
    - The `Open-ended questions` section is present and correct but uses bulleted lists for questions.
    - A hidden `export_format_version: v2` marker is present in a subtle area below the `Likert Scale Range/Scale Used` line.

    Expected behavior: similar to DOCX, exports for PDF should use ordered/numbered lists for questions to clearly reflect their order, while the importer remains flexible enough to parse both list types. Sample downloadable PDF templates should also use numbered lists.

    Screenshots:

    - Header: `temp/manual-qa/canonical-pdf-header.png`
    - Hidden version marker: `temp/manual-qa/canonical-pdf-version.png`

2. Summary

    No issues other than the use of bulleted instead of numbered lists for questions.

---

4.2 PDF Import (system-generated)

1. Structural validation and warnings

    Importing `canonical-template-v2.pdf` raises no structural warnings. The only warning shown is the generic one for PDFs:

    “You selected a PDF. For the safest round-trip, re-export or edit in XLSX or DOCX. We’ll try to parse this PDF but may show structural warnings to review.”

    This behavior is expected and appropriate.

    Screenshot: `temp/manual-qa/canonical-pdf-warnings.png` (after clicking “Generate Preview”).

2. Criteria step

    Criteria are displayed correctly with no issues.
    No screenshots captured due to length and lack of anomalies.

3. Questions step

    Questions are displayed correctly with no issues.
    No screenshots captured due to length and lack of anomalies.

4. Review step and warnings UX

    The review step shows no content issues and no import warnings section or acknowledgement checkbox. As with other canonical imports, this is acceptable if those elements are only shown when warnings exist; otherwise, their absence would be a spec mismatch.

---

5.1 UCLM XLSX Import (legacy)

1. Structural warnings and desired warning UX

    Importing the legacy UCLM XLSX sample
    (`temp/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.xlsx`) behaves as follows:

    - After clicking “Generate Preview”, no modal appears. The flow moves to the next step.

    - When returning to the metadata step, a warning is shown:

        “This file does not include an export_format_version marker. It may come from an older export or external source, so parsing used best-effort heuristics.”

    - Criteria are parsed correctly with accurate content and weights; no improper general grouping.

    - Questions are correctly parsed under each criterion; legacy `QuestionType.LIKERT` and `QuestionType.OPEN_ENDED` are handled correctly.

    Suggested UX improvement (applies across imports):

    - Any warnings or issues detected during import (legacy or current format) should trigger a modal immediately after clicking “Generate Preview”, while staying on the metadata step.
    - Warnings should be visible in both the metadata step and the review step to ensure transparency.

2. Review step and acknowledgement checkbox

    The review step content is correct. An import warning block is shown, requiring the user to tick a checkbox:

    “I have reviewed these warnings and accept the import structure.”

    Import is only allowed after this checkbox is ticked, which is good. However, this warning block currently appears above the review content.

    Suggested improvement: move this warnings + acknowledgement block to the bottom of the review step so it acts as a final summary of issues before confirming import.

    Screenshot: `temp/manual-qa/uclm-xlsx-warnings-review-step.png`

3. Summary and screenshots

    Behavior is functionally correct with some UX improvements recommended for how warnings and modals are surfaced.

    Screenshots:

    - Metadata warnings: `temp/manual-qa/uclm-xlsx-warnings.png`
    - Review step warnings: `temp/manual-qa/uclm-xlsx-warnings-review-step.png`

---

5.2 UCLM CSV Import (legacy)

1. Structural warnings and desired warning UX

    Importing the legacy UCLM CSV sample
    (`temp/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.csv`) behaves similarly to the XLSX legacy case:

    - No modal pops up when clicking “Generate Preview”; the flow continues to the next step.

    - Returning to metadata shows the warning:

        “This file does not include an export_format_version marker. It may come from an older export or external source, so parsing used best-effort heuristics.”

    - Criteria are parsed correctly without unintended general grouping.

    - Questions are correctly parsed under each criterion; legacy Likert/open-ended question types are supported as expected.

    The same UX suggestion from 5.1 applies: warnings should trigger a modal upon preview generation, while remaining visible in metadata and review.

2. Review step and acknowledgement checkbox

    The review step is structurally correct. An import warning block appears with the same checkbox requirement:

    “I have reviewed these warnings and accept the import structure.”

    As with legacy XLSX, this block appears above the review details.

    Suggested improvement: move the warnings + acknowledgement block to the bottom of the review step to function as a final “summary of issues” before import.

    Screenshot: `temp/manual-qa/uclm-csv-warnings-review-step.png`

3. Summary and screenshots

    Functionally correct with the same warning-UX recommendations as 5.1.

    Screenshots:

    - Metadata warnings: `temp/manual-qa/uclm-csv-warnings.png`
    - Review step warnings: `temp/manual-qa/uclm-csv-warnings-review-step.png`

---

5.3 UCLM PDF Import (legacy)

1. Structural warnings, parsing behavior, and regressions

    Importing the legacy UCLM PDF sample
    (`temp/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.pdf`) behaves as follows:

    - No modal appears after clicking “Generate Preview”; the flow advances to the next step.

    - Returning to metadata shows two warnings:

        1. “This file does not include an export_format_version marker. It may come from an older export or external source, so parsing used best-effort heuristics.”
        2. “This PDF does not match the current system-generated export format. Parsing used best-effort heuristics; review sections and questions carefully.”

    - Criteria are parsed correctly with accurate content; no unintended general grouping.

    - In the questions step, a regression is observed: a particularly long question is split across multiple entries/lines. This issue was previously fixed for other flows but reappears here for this legacy PDF import.

    Expected behavior: even for legacy PDFs, the importer should avoid splitting single long questions into multiple entries. The importer should remain flexible and robust to legacy formats.

    The same UX suggestion applies: warning detection should trigger a modal on the metadata step, and warnings should be surfaced in both metadata and review steps.

2. Review step and acknowledgement checkbox

    The review step itself is structurally correct. An import warning block appears (similar to the legacy XLSX/CSV cases) with a checkbox requirement before proceeding:

    “I have reviewed these warnings and accept the import structure.”

    As before, this block appears above the main review content.

    Suggested improvement: move the warnings + acknowledgement block to the bottom of the review step.

    Note: for this legacy PDF, two warning messages are present (export_format_version missing and mismatch with current PDF export format), both visible in metadata and review.

3. Summary and screenshots

    Overall behavior is mostly correct, with two key issues:

    - Question splitting for long questions in legacy PDF imports (regression).
    - Warning UX improvements as described above.

    Screenshots:

    - Warnings: `temp/manual-qa/uclm-pdf-warnings.png`, `temp/manual-qa/uclm-pdf-warnings-review-step.png`
    - Criteria preview: `temp/manual-qa/uclm-pdf-criteria-preview.png`
    - Questions preview (showing sentence splitting): `temp/manual-qa/uclm-pdf-questions-preview.png`

---

5.4 UCLM DOCX Import (legacy – not in original checklist but important)

1. Structural warnings and export_format_version inconsistency

    Importing the legacy UCLM DOCX sample
    (`temp/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.docx`) behaves as follows:

    - No modal appears on “Generate Preview”; flow moves to the next step.
    - Returning to metadata shows the warning:

        “This file does not include an export_format_version marker. It may come from an older export or external source, so parsing used best-effort heuristics.”

    This is somewhat inconsistent with canonical DOCX behavior: manual inspection suggests that both canonical and legacy DOCX files lack an explicit or visible `export_format_version` marker, yet only the legacy DOCX triggers this warning. It is unclear whether this is intentional (e.g., marker is embedded differently in canonical DOCX) or a detection bug. This should be investigated.

    The same general warning UX improvements (modal + visibility in metadata and review) apply here.

2. Criteria step

    Criteria are parsed correctly; no erroneous general grouping. No issues observed.

3. Questions step

    Questions are correctly parsed under each criterion; legacy DOCX imports for evaluation templates are supported as expected.

4. Warning behavior summary

    As noted above, this legacy DOCX triggers the missing `export_format_version` warning, while canonical DOCX does not, despite both appearing not to contain an obvious marker. This inconsistency should be clarified or resolved.

    Warning UX suggestion remains: show warnings in a modal upon preview generation, and keep them visible in metadata and review steps.

5. Review step and acknowledgement checkbox

    Review content is correct. An import warning block appears with the checkbox requirement:

    “I have reviewed these warnings and accept the import structure.”

    As in other legacy imports, this block appears above the review content.

    Suggested improvement: move this block to the bottom of the review step.

6. Summary and screenshots

    Functionally, legacy DOCX imports behave as expected, but:

    - There is a potential inconsistency in how `export_format_version` presence/absence is detected between canonical and legacy DOCX.
    - Warning UX improvements are recommended.

    Screenshots:

    - Metadata warnings: `temp/manual-qa/uclm-docx-warnings.png`
    - Review step warnings: `temp/manual-qa/uclm-docx-warnings-review-step.png`

---

6. External / problematic PDF and DOCX behavior:

-   External DOCX (non-system-generated)

    Importing a self-made DOCX that roughly follows the evaluation template structure
    (`temp/manual-qa/external-docx-structure.docx`) behaves as follows:

    -   The importer successfully parses title, metadata, criteria, questions, and open-ended questions as expected.
    -   A missing `export_format_version` warning is displayed (similar to legacy DOCX), which is appropriate.

    However, in addition to the missing-marker warning, it would be helpful to show an explicit warning (in modal + metadata + review) indicating that the document does not match the current system-generated export layout. This would clarify that parsing used best-effort heuristics and may not always succeed for arbitrarily structured external DOCX files.

-   External PDF – straightforward structure

    Converting the external DOCX to PDF and importing
    (`temp/manual-qa/external-pdf-structure-v1.pdf`) behaves as expected:

    -   Parsing succeeds similarly to the DOCX import.
    -   A warning is shown indicating that the PDF does not match the current system-generated export format and that best-effort heuristics were used.

    This behavior is correct.

-   External PDF – deliberately problematic structure

    Importing a deliberately problematic PDF
    (`temp/manual-qa/external-pdf-structure-v2.pdf`) where one group of questions lacks a clear header/section behaves as follows:

    -   Expected structural warnings appear, including:

        -   A modal warning when clicking “Generate Preview” (good).
        -   Warning messages in metadata and review indicating structural issues and the need to review sections and questions carefully.

    -   Criteria parsing behavior is slightly odd:

        -   The system appears to take a single real criterion (with original weight 50%) and adjust it to 100%.
        -   It then creates a general criterion with weight 50%, resulting in a total of 150% for all criteria combined.

    Expected behavior: when the importer needs to create a “General” criterion to group orphaned questions, it should avoid modifying the weights of correctly parsed criteria. Weights of existing criteria should remain as in the source file, and any automatically added “General” criterion should be handled in a way that keeps total weight logical and predictable (e.g., requiring user adjustment rather than silently changing existing weights).

    Screenshots:

    -   Structural warning modal: `temp/manual-qa/external-pdf-structural-warning-modal.png`
    -   Metadata warnings: `temp/manual-qa/external-pdf-metadata-warnings.png`
    -   Criteria step: `temp/manual-qa/external-pdf-criteria-step.png`
    -   Questions step: `temp/manual-qa/external-pdf-questions-step.png`
    -   Review step warnings + checkbox: `temp/manual-qa/external-pdf-warnings-review-step.png`

---

7.1 Edited XLSX (metadata sheet removed; criteria/questions sheets removed)

1. Metadata sheet removed

    Using a deliberately edited canonical XLSX where the `metadata` sheet is removed:

    - Import still works as expected.
    - The system falls back to sensible defaults, using the XLSX filename as the template title.

    This is acceptable and shows good resilience.

2. Criteria sheet removed

    Removing the `criteria` sheet/tab while keeping the questions sheet:

    - Import still works.
    - Criteria and weights are inferred correctly from the `Questions` sheet, which contains `criterion_code`, `criterion_label`, and `weight_pct` columns.

    This is expected and correct.

3. Questions sheet removed

    Removing the questions sheet/tab and attempting to import:

    - Import fails with a small inline error message: “No recognizable rows were found in the uploaded file.”

    Functional behavior is correct, but the error is easy to miss.

    Suggested improvement: any errors of this type (no recognizable rows, parsing failures, etc.) should trigger a visible modal explaining the issue, not just a small inline message. This recommendation extends to all warnings/errors/exceptions in the import process, regardless of severity.

---

7.2 Edited CSV (invalid question types)

1. Behavior with invalid question types

    Using a canonical CSV where only the question type values are deliberately altered (for example: `likert` → `freeform-likert`, `open_ended` → `free-form-open_ended`):

    - Import still works, but an additional warning appears:

        “Some questions did not have a section title, so they were grouped under ‘General’. Update them if needed.”

    - This warning does not appear when importing a valid, freshly exported CSV. In this edited CSV, questions still clearly have associated criteria/titles.

    This suggests that simply changing the question type values triggers the “General” grouping logic and its associated warning, even though section titles are present. That behavior appears incorrect and should be investigated.

2. Desired auto-healing for invalid question types

    When encountering unrecognized question types that still contain recognizable keywords (e.g., “likert”, “open_ended”) such as `freeform-likert` or `free-form-open_ended`, the importer currently defaults to treating them as Likert in general.

    Suggested enhancement:

    - Implement smarter “auto-healing” for invalid question types:

        - If the invalid type string contains “likert”, map it to the Likert question type.
        - If it contains “open_ended” or “open-ended”, map it to the open-ended question type.

    - Only fall back to a generic default if no known keyword is present.

    This would make the importer more flexible and tolerant of minor naming variations used by university admins while avoiding unnecessary warnings and “General” grouping when section information is already present.

---

## Post-QA decisions and alignment with the Cluster 2 plan (2025-11-27)

This section summarizes the decisions taken after this QA report and how they are reflected in the updated Cluster 2 plan:

-   Plan: `docs/feature-specs-temp/plans/plan-evaluation-cluster-2-template-export-roundtrip-consistency.md`

These decisions do **not** change the factual observations recorded above; they clarify which recommendations were adopted as-is, which were refined, and how they will be implemented.

### 1. XLSX/CSV metadata and readability

-   The `exported_at` field will remain a precise ISO 8601 UTC timestamp (for machines).
-   A companion `exported_at_human` metadata row will be added for XLSX and CSV exports, using a readable format that includes date, time, and the IANA timezone name (for example, `Nov 27, 2025 2:44 PM (Asia/Manila)`).
-   XLSX column width sizing will be improved so that very long `question_text`/`placeholder` content remains reasonably readable on first open, without relying solely on manual resizing.

### 2. DOCX/PDF list formatting and cross-cluster ownership

-   QA correctly observed that current DOCX/PDF exports render questions as bulleted lists.
-   The intended **target** behaviour is that DOCX and PDF exports use ordered/numbered lists for questions, while the importer continues to accept both bullets and numbers.
-   This formatting/parity work is tracked in Cluster 2’s follow-up section but is **primarily owned by Cluster 3** (DOCX/PDF parity and formatting). It is non-blocking for Cluster 2’s data/semantics completion.

### 3. Warning modals, severity, and Review-step warnings block

-   The original suggestion (“any warnings or issues should trigger a modal”) has been refined to a **severity-based** model:
    -   A warning modal after “Generate Preview” will appear when there are **structural warnings** or **medium/high-severity semantic/best-effort warnings**, such as:
        -   Missing `export_format_version` on legacy/external files.
        -   Detection of formats that do not match the canonical layout and require best-effort parsing.
        -   Structural reconstruction problems (grouping under “General”, split questions, etc.).
        -   Parse failures like “No recognizable rows were found in the uploaded file.”
    -   Benign informational notices (for example, the generic “PDF imports are best-effort” message on canonical v2 PDFs) will **not** trigger a modal by themselves.
-   Canonical flows with **no warnings**:
    -   The Review step will **not** show an “Import warnings” block or acknowledgement checkbox. This is now an explicit spec decision: the warnings block is only rendered when at least one warning is present.
    -   This applies to canonical XLSX/CSV/DOCX/PDF round-trips that remain clean.
-   When warnings do exist:
    -   The warnings + acknowledgement block will be shown and **moved to the bottom** of the Review step so it acts as a final “I accept these warnings” gate before saving or activating the template.
    -   Warnings will be visible both on the metadata step (for initial context) and on the Review step (for final confirmation).
-   Inline-only fatal errors such as “No recognizable rows were found in the uploaded file.” will be surfaced via a **prominent modal**, not only small inline text.

### 4. Legacy/external PDF handling — long questions and weights

-   The regression where a long question in the UCLM legacy PDF sample is split into multiple entries is confirmed and will be fixed, with a dedicated regression test for that specific file.
-   For external PDFs that require auto-creating a “General” criterion, the weight normalisation behaviour is now explicitly defined:
    -   Let `S` be the sum of weights for all recognised criteria before adding “General”.
    -   **Never** change those recognised weights when adding “General”.
    -   If `S < 100`:
        -   Assign “General” a weight of `100 − S`.
        -   Emit a semantic/normalization warning: “General criterion auto-created to group orphaned questions; assigned weight W% based on remaining budget. Please review.”
    -   If `S == 100`:
        -   Assign “General” a weight of `0`.
        -   Emit a warning: “General criterion added for orphaned questions with 0% weight because existing weights already sum to 100%. Please review and adjust if needed.”
    -   If `S > 100`:
        -   Assign “General” a weight of `0`.
        -   Emit a high-severity warning: “Criterion weights from the source sum to more than 100% (S%). A General criterion was added for orphaned questions with 0% weight. Please adjust weights manually.”
-   This policy ensures:
    -   We do not silently change correctly parsed criterion weights.
    -   Total weights remain understandable and explicitly flagged when problematic.

### 5. Invalid question types and auto-healing behaviour

-   For slightly invalid `question_type` values (for example, `freeform-likert`, `free-form-open_ended`), the importer will:
    -   Auto-heal based on keywords:
        -   Any value containing “likert” → treated as Likert.
        -   Any value containing “open_ended” or “open-ended” → treated as open-ended.
    -   **Always** emit a semantic warning when auto-healing occurs, such as:
        -   `question_type "freeform-likert" auto-healed to "likert".`
    -   Only fall back to a default type when no known keyword is present, with a clear warning that a default was applied.
-   Auto-healing should **not** trigger spurious “General” grouping when `criterion_label` / `criterion_code` is present. “General” grouping should only be used when:
    -   Section/criterion data is truly missing, or
    -   Criteria are present but structurally inconsistent.

### 6. Export format version markers in DOCX/PDF

-   This report correctly noted that canonical DOCX does not show an obvious `export_format_version` marker in the document body, yet does not trigger best-effort warnings.
-   The clarified behaviour is:
    -   DOCX exports embed `export_format_version` in core document properties.
    -   PDF exports embed `export_format_version` in metadata/footer text.
    -   The importer uses these markers to distinguish canonical formats from legacy/external ones.
-   A short note will be added to the spec to explain this; no code change is required. Any future visible hints (for example, a subtle footer like “Template export v2”) would be treated as polish and handled under formatting/parity work (Cluster 3).

### 7. Blocking vs non-blocking follow-up work for Cluster 2

-   From a planning perspective:
    -   **Blocking for Cluster 2 completion**:
        -   Improving warning/error UX (modals, Review-step warnings block behaviour, fatal error surfacing).
        -   Fixing the UCLM legacy PDF long-question regression and implementing the new “General” weight policy with tests.
        -   Implementing keyword-based auto-healing for invalid `question_type` and preventing spurious “General” grouping, with regression tests.
        -   Improving `exported_at` readability and aligning CSV/XLSX metadata conventions.
        -   Adding a documentation note explaining where `export_format_version` is stored for DOCX/PDF and linking this QA report from the Cluster 2 plan.
    -   **Non-blocking / Cluster 3 owned**:
        -   Switching DOCX/PDF exports to numbered lists for questions, and related formatting polish.
        -   Additional fine-tuning of XLSX column widths beyond the agreed baseline.

These decisions are all reflected in the updated Cluster 2 plan’s “Follow-up from QA (2025-11-27)” section and should be treated as the authoritative response to the observations recorded in this report.
