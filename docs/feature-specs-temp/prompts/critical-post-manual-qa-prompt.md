In a previous chat or session we recently have accomplished all tasks and of plans outlined and detailed within this plan document: docs/feature-specs-temp/plans/plan-evaluation-template-imports.md. And with that, you went on to provide the only remaining tasks that needs to be done, which requires my manual intervention pertaining to manual validations/QA/review/assessments. For context, here is what you have instructed me to do to accomplish those manual tasks and to identify any bugs or errors upon the features implemented, adjusted, and even improved/polished and fixed:

<start>
Manual / QA tasks still outstanding (step-by-step)

0. Prep: where to do manual QA and where to record results

-   Backend: run make dev-backend.
-   Frontend: run make dev-frontend, then open the app in your browser (the usual dev URL).
-   Admin account: log in as a university admin so you can see the Templates and Assignments UIs.
-   Recording results:
    -   Open docs/feature-specs-temp/plans/plan-evaluation-template-imports.md.
    -   As you complete each group of checks below, update the corresponding [ ] → [x] bullet(s) and add a short note (date + 1–2 sentences about what you observed, or link to screenshots you saved under temp/).

———

## 1. Manual QA: Template import in all four formats

Plan items:

-   G. Manual QA → Template import (all four formats…)
-   C.3-FIX-04 behavior (structural warning dialog, human-friendly warnings)

### 1.1 Get the sample files

For each format (.xlsx, .csv, .docx, .pdf):

1. Go to Templates (Evaluation templates list).
2. Click Import form to open the Template Wizard in import mode.
3. In the Upload step:
    - Use the Download sample UI:
        - Choose “Download XLSX sample”, “Download CSV sample”, “Download DOCX sample”, and “Download PDF sample” in turn.
    - Save each file somewhere easy to find (e.g., a local manual-qa/ folder).

You now have canonical examples for all four formats.

### 1.2 Import each format and verify preview + editing

Do this separately for each of the four files you just downloaded:

1. Still on the Import form wizard, make sure you’re on the Upload step.
2. Click the dropzone (“Upload a form file”) and select the sample file for this format.
3. Click Generate preview.
4. Observe what happens:
    - If the backend returns structural warnings, you should see the new “Import warnings detected” dialog:
        - Confirm the dialog summarises warnings in plain language.
        - Confirm the wizard does not move to Criteria until you click “Continue to preview”.
    - If there are only minor warnings, you should go straight to Criteria; those warnings show later on the Review step.
    - If there are no warnings, the wizard should go straight to Criteria with no dialog.
5. On the Criteria and Questions steps:
    - Verify that criteria titles and weights look sensible (e.g., Instruction Clarity, Engagement, etc.).
    - Verify that Likert/open-ended questions are present and editable (you can change text, required flags, etc.).
    - Confirm that there are no dangling or nonsense criteria like a stray “General” section for the canonical samples.
6. Navigate to the Review step:
    - Confirm all import warnings (both structural + minor) appear in the Import warnings panel.
    - Confirm the acknowledgement checkbox is present and that Import template is disabled until you check it.

### 1.3 Activation vs draft behavior for imports

For at least one format (ideally XLSX or DOCX):

1. Run the import again and stop on the Review step.
2. First test Save as Draft:
    - Set intent to save as draft (use the wizard’s existing “Save as draft” action).
    - Confirm the wizard completes without requiring that everything be activation-ready (e.g., you can leave some question counts low).
    - Back in the Templates list, ensure the new imported template appears with status = draft.
3. Repeat import and test Activate:
    - Ensure all criteria/question rules are satisfied (weights = 100, minimum Likert counts, etc.).
    - Check the acknowledgment checkbox for import warnings.
    - Click Import template with intent = activate.
    - Confirm the template appears as active and that activation blockers (if any) are surfaced as planned.

Once you’re satisfied across the four formats (or at least XLSX/CSV/DOCX + a sanity check for PDF), mark in the plan:

-   Template import (all four formats)… → [x] with a dated note summarizing which formats you tested and whether any surprises occurred.

———

## 2. Manual QA: Export & round-trip import for XLSX/CSV/DOCX

Plan item:

-   G. Manual QA → Template export and round-trip import for XLSX/CSV/DOCX.

### 2.1 Export from an existing template

Pick a known-good template (e.g., your “Student Faculty Evaluation” or the imported example):

1. In Templates:
    - Locate the row for that template.
    - Use the “More actions” menu (the three-dot menu) → Export as XLSX.
    - Repeat for Export as CSV and Export as DOCX.
2. Save all three files locally.

### 2.2 Round-trip import: XLSX

1. Open the Template Wizard in Import form mode again.
2. Upload the exported XLSX file and click Generate preview.
3. Confirm:
    - Criteria titles and weights match the source template.
    - Question texts, types, and required flags match.
    - Warnings are either absent or clearly explained (e.g., “Criterion weights normalized from total X to 100%” if applicable).
4. Optionally, save as Draft and ensure the new template looks structurally identical to the original in the list/detail view.

### 2.3 Round-trip import: CSV & DOCX

Repeat the same process for the exported CSV and DOCX:

-   Upload → Generate preview → inspect criteria/questions/warnings → optionally save as Draft.
-   For CSV in particular, confirm:
    -   Column headers map automatically (no custom mapping required).
    -   No unexpected “General” criterion appears given the canonical exports.

Once the three round-trips behave as expected, update the plan:

-   Template export and round-trip import for XLSX/CSV/DOCX. → [x] with a short dated note (e.g., “Round-tripped sample template via XLSX/CSV/DOCX; no unexpected structural changes; only normalization warnings as
    expected.”)

———

## 3. Manual QA: PDF vs DOCX parity (C.2-FIX-01, C.2-FIX-03, C.2-FIX-04)

Plan items:

-   C.2-FIX-01 last manual check.
-   C.2-FIX-03 manual DOCX/PDF comparison and screenshots.
-   C.2-FIX-04 manual parity confirmation.

You can use either:

-   The DOCX/PDF samples from the Template Wizard (Download sample DOCX/PDF), or
-   Exports of a real template from the Templates list.

Use one canonical example for consistency (e.g., the student evaluation sample).

### 3.1 Export or download the DOCX and PDF pair

1. From the Template Wizard Import step:
    - Use “Download DOCX sample” and “Download PDF sample” for the canonical example.
    - OR from the Templates list, export DOCX and PDF for an active template.
2. Store the two files in the same folder for easy comparison.

### 3.2 Visual comparison checklist

Open the DOCX in Word/LibreOffice and the PDF in a standard PDF viewer, then check:

-   Title and typography
    -   Title text matches the template name (no sanitized underscore variant).
    -   Fonts are serif (Times New Roman when available); sizes: roughly 26 pt for the title, 14 pt for section headings, 12 pt body.
-   Margins and spacing
    -   Margins in the PDF appear approximately 1″ on all sides.
    -   Line spacing feels like 1.5; paragraphs within lists don’t have extra gaps beyond the explicit spacing between headings/lists.
-   Colors and heading styling
    -   Title and headings in the PDF render in the canonical blue (#2F5597), with a thin rule under the main title.
    -   Visual hierarchy between title, criterion headings, and question text is similar to the DOCX.
-   Section ordering and labels
    -   Metadata block (“Intended evaluator…”, “Likert Scale Range/Scale Used…”) appears at the top.
    -   Criteria sections appear in the same order and with the same labels as DOCX.
    -   “Open-ended questions” appears as a final section where appropriate.
-   Bullet indentation and list rhythm
    -   Bullets in PDF align reasonably with DOCX (similar indentation and per-item spacing).
    -   No extra blank lines between questions compared to the DOCX.

### 3.3 Capture evidence and note differences

1. Take screenshots:
    - One for the DOCX showing the title + first criterion + questions.
    - One for the PDF showing the same area.
2. Save them under temp/ (e.g., temp/docx-parity-2025-11-XX.png, temp/pdf-parity-2025-11-XX.png).
3. In the plan, under C.2-FIX-03 and C.2-FIX-04:
    - Add a dated summary bullet describing:
        - Which sample you used.
        - Whether the PDF feels “one conversion away” from the DOCX.
        - Any remaining differences you consider acceptable (e.g., minor font fallback on systems without Times New Roman).

Then update the C.2-FIX manual tasks from [ ] to [x] when you’re satisfied.

———

## 4. Manual QA: Evaluation Assignment window & term metadata

Plan item:

-   G. Manual QA → Evaluation Assignment page after hardening.

### 4.1 Navigate to the Assignments UI

1. Log in as university admin.
2. Go to the Evaluation Assignments / Periods page (where you create windows for evaluations).

### 4.2 Create a new assignment window

For each modality you care about (e.g., Online, Face-to-Face, Hybrid):

1. Click “Create evaluation period” (or equivalent).
2. Fill out:
    - School year / term (pick a valid active term).
    - Modality (select Online, Face-to-Face, etc.).
    - Assessment period (e.g., midterm or final; stay within the allowed list from the spec).
    - Start and end datetime:
        - Choose realistic times, ensuring start < end.
3. Verify:
    - Timezone hints refer to Philippine Standard Time / PST / UTC+08:00.
    - If you enter an invalid window (e.g., end before start), the UI surfaces a clear validation error and prevents saving.
4. Save and confirm the new period appears in the list with correct labels.

### 4.3 Overlap and modality behavior

1. With an existing active window, attempt to create another overlapping window for the same term/modality:
    - Use overlapping start/end times.
2. Confirm:
    - Either the frontend or backend rejects the overlapping window with a clear error message, or
    - If overlapping is intentionally permitted per the hardened rules, confirm that the behavior matches what the spec describes (and adjust notes accordingly).
3. Try creating windows for different modalities in the same term:
    - Confirm the defaults and validation messages align with what the plan describes (no silent modality fallbacks; you must choose one explicitly).

### 4.4 Edit existing windows

1. Edit an existing evaluation period:
    - Adjust start/end times.
    - Adjust modality or assessment period where allowed.
2. Confirm:
    - Validation rules remain consistent (no ability to create invalid windows through edits).
    - Timezone hints still show correctly.

Once done, update the plan bullet:

-   Evaluation Assignment page after hardening (window rules, timezone hints, overlap and modality behavior). → [x] with a short note summarizing what combinations you tried and whether behavior matched expectations.

———

## 5. Final documentation updates in the plan

After you’ve done all of the above:

1. In docs/feature-specs-temp/plans/plan-evaluation-template-imports.md:
    - Turn the remaining [ ] items into [x] as you finish them.
    - For each, add:
        - A date.
        - A one-line summary of what you tested.
        - Links/filenames of any screenshots or sample files you saved under temp/ (optional but helpful).
2. If you want a dedicated QA log:
    - Create a new Markdown file under docs/manual-qa/ (e.g., docs/manual-qa/template-import-export.md).
    - Copy your notes there in a more narrative form (screenshots, scenarios tried, any edge cases found).

<end>

---

With that being said, upon doing the required manual validations/manual tasks to accomplish/manual interventions to do, here is what I have found (to give context as well I did not do the prepping step as I mainly utilize the dev compose stack and of containers for my local development and testing; but the other parts of the prepping step should be done but not by me, but you such as that of updating documentation and updating statuses to either complete or in progress and so on):

1. Issue title: DOCX/PDF template import – missing column mapping, weak parsing for open-ended questions, incomplete warnings, and inconsistent sample formatting

Summary:
During manual QA and validation of the new evaluation template import feature (steps 1.1–1.2 of my test checklist), I observed that the overall flow works and templates can be saved as drafts or fully saved as active templates. However, there are several issues and gaps specifically around DOCX/PDF imports, parsing robustness, warning behavior, and sample template formatting that should be addressed.

Context and scope:
The feature under test is the evaluation template import flow that accepts .xlsx, .csv, .docx, and .pdf files, shows a metadata step (including optional column mapping for some formats), surfaces warnings via a modal, and then allows the user to save the imported template either as a draft or as an active template.

Observed behavior:
When importing .xlsx and .csv files, the metadata step correctly shows the optional “column mapping” section, and the importer responds appropriately to deliberate mistakes or formatting issues in the sample files. For these formats, warnings are generally triggered as expected when I intentionally break or mis-format the downloadable samples/templates. In contrast, when importing .docx and .pdf files, the column mapping section does not appear at all on the metadata step. It is unclear whether this is intentional because DOCX/PDF do not rely on column headers. If this is by design, it should be explicitly confirmed; if not, DOCX/PDF should either support an equivalent mapping step or present a clear explanation of why mapping is not available.

I also observed issues with how DOCX/PDF imports handle open-ended questions. For example, I created a DOCX file using the recommended structure, applied the expected formatting for titles and criteria, and then added a single open-ended question labeled “Comments”. On import, most of the content was correctly read, parsed, and imported, but the open-ended question itself did not appear anywhere in the resulting template. This suggests that the parser is not consistently detecting or handling open-ended questions in DOCX/PDF, even when the document is sensibly structured. In general, the parsing and importing behavior for these two formats feels weaker and less flexible and adaptive than for XLSX/CSV.

Warning behavior is also inconsistent. For some types of problems, such as certain issues with criterion weights not being correctly read, or other low/less-critical missing, incomplete, or improperly formatted parts of the file, the modal warning is not triggered. The import may still proceed with partial warnings or degraded behavior, but there is no prominent, consolidated modal warning that clearly tells the user what is wrong. I would like these issues to be surfaced in the same modal warning that appears for other problems, so that users are immediately and explicitly informed whenever anything important or potentially confusing is wrong with their file.

On the positive side, the save behaviors themselves work correctly. After importing, I can save a template as a draft or fully complete all required fields and save it as active, and both flows behave as expected.

Formatting issues in sample DOCX/PDF:
The downloadable DOCX and PDF samples/templates use inconsistent fonts and sizes. In my tests I observed a mix of Calibri and Times New Roman across different pieces of text. The canonical, consistent font for these documents should be Times New Roman, with a fixed and documented font size scheme, and all sample templates should follow that strictly so they look professional and predictable.

Concerns about non-technical users and parsing flexibility:
Right now, DOCX/PDF parsing appears to assume that users understand how to apply the correct “styles” in their document editor, such as using a specific “Title” style for the form title and “Heading” styles for criteria, rather than all content being plain “Normal” text. If a non-technical user does not know how to convert plain text to the expected title or heading styles, their document may still look visually structured but the parser may not recognize sections correctly. In these cases, the current implementation either fails to parse parts of the document (for example, open-ended questions) or does not clearly warn the user. The overall import process, especially the reading and parsing of DOCX/PDF, should be improved so that it is more flexible, more adaptive to reasonable variations in user-created documents, and still accurate and precise in how it maps content into criteria, questions, and weights.

Expected behavior:
For DOCX and PDF imports, the metadata step should either show an appropriate mapping or configuration section that is clearly equivalent in power to the column mapping used for XLSX/CSV, or explicitly communicate that mapping is not needed and why. All relevant parsing problems, including missing or unrecognized open-ended questions, unrecognized criteria, and unread or invalid weights, should trigger consistent, prominent warnings, ideally via the modal warning that summarizes all issues found in the file. A correctly structured DOCX/PDF that follows the documented formatting guidelines should import all questions, including open-ended ones like “Comments”, and should not silently drop any items. Sample DOCX/PDF templates should use only Times New Roman with the agreed canonical font sizes for title, section headings, and body text.

Additional enhancement suggestion (typo detection):
As a side note, it would be very helpful to implement a robust but simple typo detection mechanism that can assist university admins when they create or edit evaluation form templates, both through imports and through manual creation or editing. This does not need to be overly complex, but even a basic typo detector that highlights likely misspellings in criterion names, question text, and other key fields would improve quality and reduce the likelihood of small but embarrassing errors in final evaluation forms.

Impact and priority:
Functionally, users can still complete the import flow and save templates, but the weaker DOCX/PDF parsing, the inconsistent warning behavior, and the inconsistent sample formatting will make the feature harder to use and more confusing, especially for non-technical users. These issues should be treated as important refinements to make the feature more robust, user-friendly, and aligned with the expected design.

---

2. Issue title: Export and round-trip import – PDF parsing failures, XLSX question type warnings, and export vs sample formatting misalignment

Summary:
During manual QA for the “Export and round-trip import for XLSX/CSV/DOCX” feature (with PDF also included in my tests), exporting an already registered template into the different file formats and then re-importing them generally works end-to-end. However, I encountered several critical to low-severity issues. These issues fall into three main areas: (1) serious parsing and warning problems for PDF round-trip imports, (2) unexpected warnings and question type downgrades for XLSX round-trip imports, and (3) significant misalignment between the formatting and layout of the downloadable sample templates and the actual exports across all formats.

Context and scope:
The feature under test allows a user to take an existing evaluation template already registered in the system, export it to XLSX, CSV, DOCX, and PDF, and then re-import those exported files back into the system. The goal of this manual QA step was to validate that the exported files are structurally correct, visually consistent with the downloadable samples, and that they can be round-tripped back into the system without data loss, incorrect parsing, or confusing warnings.

Observed behavior – PDF round-trip import issues:
When I exported the template to PDF and then attempted to re-import that PDF, the importer was not able to correctly parse the metadata or the questions, and it did not show any warning indicating that parsing had failed or degraded. For example, the template title “University of Cebu: Lapu-Lapu and Mandaue Standard Evaluation Form” was only partially parsed and imported as “University of Cebu: Lapu-Lapu”, dropping the rest of the title. This indicates that the metadata parsing for PDF is incomplete or incorrect. The question parsing was also clearly broken. A full question such as “Provides calendar of activities at the start of the semester or on a monthly or weekly basis to guide on their course activities and requirements” was split into multiple separate questions. In the resulting import, one question became something like “monthly or weekly basis to guide on their course activities and” and another question became “requirements”, instead of keeping the original full sentence as a single question. No modal warning or explicit error was shown to the user about these parsing failures. The PDF round-trip export/import therefore appears to be highly flawed: the layout and formatting of the PDF are likely not aligned with what the parser expects, and the PDF parsing and importing logic is not robust enough to reliably reconstruct metadata and questions. This behavior also reinforces the earlier issues observed in the previous manual validation step, where PDF parsing and imports were already identified as weak and in need of improvement.

Observed behavior – XLSX round-trip import warnings:
For DOCX and CSV exports, the round-trip import worked correctly in my tests, with content and structure mostly preserved as expected. However, when I exported the same template to XLSX and then imported that XLSX file back into the system, the preview displayed a warning message similar to the following: “Warnings detected in the preview; Unknown question type ‘QuestionType.LIKERT’. Defaulted to rating scale questions; Unknown question type ‘QuestionType.OPEN_ENDED’. Defaulted to rating scale questions; Some questions did not have a section title, so they were grouped under ‘General’. Update them if needed.” In other words, question types that should be recognized as Likert and open-ended were instead treated as unknown and automatically downgraded to generic rating scale questions. This suggests that the XLSX export is still writing out internal or code-style values such as “QuestionType.LIKERT” and “QuestionType.OPEN_ENDED”, while the importer appears to have been updated to expect more human-readable labels or different values. As a result, the importer no longer recognizes these question types and falls back to defaults, which is both confusing and potentially breaks the intended semantics of the questions. The grouping of some questions under a generic “General” section also indicates that the exported XLSX may not be providing clear section titles or that the importer is not correctly mapping them back.

Formatting and layout misalignment between exports and downloadable samples:
On closer inspection of the exported files, I noticed a severe misalignment between how the downloadable sample templates are formatted and how the actual exports are formatted. For XLSX, the downloadable samples were previously configured to use Segoe UI with a font size of 12, with a reasonable “AutoFit Column Width” style behavior for columns and rows so that content is readable without manual resizing, and an additional tab containing metadata information. None of this formatting or structure is present in the XLSX export produced from a real template. The exported XLSX did not use the Segoe UI 12 font setup, did not apply the same column and row sizing behavior, and did not include a separate metadata tab similar to the sample. This creates a clear discrepancy between what admins see in the sample and what they get when exporting real data. For CSV, the downloadable sample includes metadata information, but the exported CSV does not carry that metadata in the same way, which is another misalignment. For DOCX and PDF, the situation is slightly different. They still retain some of the earlier formatting specifications from previous iterations, but they do not fully apply the agreed canonical formatting either. For example, Times New Roman is not consistently used, and required formatting guidelines such as 1.5 line spacing and no extra paragraph spacing are not consistently followed. This is an issue not only in the downloadable samples themselves, but also in how the exports are generated, since ideally all four formats should exhibit consistent, predictable formatting and layout. Overall, even though the downloadable samples are primarily intended as guides, their formatting and layout should be mirrored as closely as possible by the exports for each file type, so that admins see a consistent experience between “sample” and “real” files.

Expected behavior:
For PDF, the exported file should be structured and formatted in a way that allows the importer to reliably reconstruct the full template title, all metadata, and all questions as originally defined, without silently truncating or splitting titles and questions. If the importer fails to parse any part of the PDF correctly, it should present clear warnings or errors in the modal so that users immediately know what went wrong and what was not imported. For XLSX, question types such as Likert and open-ended should round-trip cleanly, with question type values written in a format that matches what the importer expects, so no “unknown question type” warnings appear for correctly exported data. Section titles should also be preserved so that questions are not unexpectedly grouped under “General”. For formatting and layout, the exports for XLSX, CSV, DOCX, and PDF should adhere closely to the same style and structure as the downloadable sample templates. XLSX exports should use Segoe UI 12, apply sensible column and row sizing akin to “AutoFit Column Width”, and include a metadata tab similar to the sample. CSV exports should represent metadata in a way consistent with the sample. DOCX and PDF exports should consistently use Times New Roman with the agreed sizes and spacing, and should follow the same layout conventions used in the sample templates.

Impact and severity:
Functionally, the round-trip flow works in the sense that exports can be generated and re-imported. However, the issues described above significantly reduce reliability and usability. PDF exports are currently unsafe to rely on because they can silently truncate titles and split questions into multiple incorrect questions without warning the user. XLSX exports risk downgrading or misrepresenting question types and regrouping questions, which can change the meaning of the evaluation form. The formatting and layout misalignment between downloadable samples and actual exports also undermines the consistency of the admin experience and could confuse users, especially those relying on the samples as a model for how their exported files will look. Taken together, these issues should be treated as a mix of critical (PDF parsing and silent failures), high (XLSX question type warnings and misclassification), and medium to low (formatting and parity with samples) severity, and they warrant targeted fixes to bring the export/import behavior in line with the intended design and user expectations.

Additional information:
To give you proper context, you may look into these files that were exports using the chosen form template (made from importing a docx file that I personally made) so you can properly analyze and see how they greatly do differ from what a university admin can get when they get a sample. What I really want is that similar to how samples are structured and formatted they should be aligned as well when it comes to exports so we maintain a core principle of this project, `Consistency`. These are the files: (PDF Export) temp/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.pdf, (DOCX Export) temp/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.docx, (XLSX) temp/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.xlsx, and (CSV) temp/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.csv

---

3. Issue title: PDF vs DOCX parity – inconsistent typography, line spacing, and paragraph spacing across samples and exports

This issue relates to the third manual QA task focused specifically on PDF vs DOCX parity for evaluation template layouts. In earlier validation, particularly in “Issue 2: Export and round-trip import – PDF parsing failures, XLSX question type warnings, and export vs sample formatting misalignment”, I already described functional and parsing-related problems, especially for PDF. In this issue, I am focusing instead on the visual and formatting parity between DOCX and PDF outputs, both for downloadable samples and for exports of real templates, and how they compare to the documented formatting requirements.

From a structural and layout perspective, the current DOCX and PDF outputs are now generally aligned. Based on my manual checks and the captured references (for example, the screenshots at temp/manual-qa/pdf-parity-2025-11-23.png for PDF and temp/manual-qa/docx-parity-2025-11-23.png for DOCX), the overall visual structure, ordering of sections, and general layout between DOCX and PDF look very similar and are much closer than in previous iterations. In other words, if you look at the two side-by-side, they are now effectively “parity” in terms of what elements appear and where they appear on the page.

However, both DOCX and PDF still fail to follow the specified canonical formatting requirements. The agreed standard for these evaluation templates is that all DOCX and PDF samples and exports must use Times New Roman as the font, with the required line spacing set to 1.5 and no extra paragraph spacing. In the current implementation, neither the downloadable DOCX/PDF samples nor the exported DOCX/PDF files consistently apply this formatting. There are still places where other fonts are used or inherited, and the line spacing and paragraph spacing do not match the specification. As a result, while the content and structure are close to parity, the typography and spacing are not.

There is also a misalignment between the downloadable samples and the exports in terms of polish. The downloadable DOCX and PDF samples were previously updated to have cleaner, more intentional formatting, while some of the exports still appear a bit rougher or have not fully caught up to the same styling changes that were made to the samples. Even though they now look much closer than before, the exports still do not consistently apply the required Times New Roman font and the 1.5 line spacing with no paragraph spacing. This inconsistency can be seen when comparing the screenshots for the latest PDF and DOCX outputs mentioned above. The net effect is that samples and exports are “visually similar” but not truly aligned with the final, documented formatting standard.

The expected behavior is that all DOCX and PDF outputs associated with this feature, regardless of whether they are downloadable samples or exports generated from real templates, should apply the exact same canonical formatting rules. Every DOCX and PDF file should use Times New Roman for all text, should use the agreed line spacing of 1.5, and should remove any extra paragraph spacing so that templates look clean, compact, and consistent. When a university admin downloads a sample or exports a real template, they should see virtually identical typography and spacing, and there should be no need to manually fix fonts or spacing in a word processor.

In terms of severity and impact, this issue does not break the functional import/export flow, but it is important from a usability, professionalism, and maintainability perspective. University admins and other stakeholders will use these documents as official evaluation forms, and inconsistent fonts, spacing, and visual appearance can make the system look unpolished or confusing. It also undermines the notion of “parity” between DOCX and PDF when small but noticeable formatting differences persist. I recommend treating this as a formatting and parity refinement that should be addressed so that, once fixed, DOCX and PDF truly match each other and fully comply with the specified typography and spacing standards.

---

4. Issue title: Manual QA – Evaluation Assignment window and term metadata: template reuse, automation gaps, overlap rules, and editing/versioning behavior

Summary:
During manual QA of the “Evaluation Assignment window and term metadata” flow, several functional issues and design gaps were identified. First, there is a bug where an active template that has already been used once cannot be reused for another clearly non-overlapping evaluation window, especially after a refresh. Second, there is no built-in way to create repeated or “multi-assignment” evaluation windows in a more automated manner, even though many universities may rely on a single template across many terms. Third, while the overlapping versus non-overlapping rules for evaluation windows behave correctly in the main scenarios tested, these rules are only verified through manual QA and are not backed by automated tests. Fourth, there is no ability to edit existing evaluation windows, and attempts to edit templates that are assigned to future windows fail with a 409 Conflict, even though the UI suggests that such edits should be allowed. On top of these, there is a conceptual need to define and implement a clear lifecycle and versioning model for templates that are used across multiple evaluation windows starting at different times.

Context and scope:
The manual QA task under review is the “Manual QA: Evaluation Assignment window and term metadata” step. The feature under test allows a university admin to create evaluation windows defined by academic year, term, modality, assessment phase (for example AY 2025–2026, 2nd Semester, Online, Finals), plus start and end timestamps. Each evaluation window is associated with one or more evaluation templates, which define the actual questions and criteria for evaluations. These assignments are what kickstart the entire evaluation process: once an evaluation window opens, students or other target respondents can submit evaluations, and in future phases these submissions will feed into analysis and reporting (which are out of scope for the current test). The focus of this QA is on how windows are created, how templates are selected and reused, how overlapping rules are enforced, and how editing and lifecycle rules behave around these assignments.

Issue 1 – Template reuse bug for non-overlapping evaluation assignments

Observed behavior:
The first issue arises when attempting to schedule two evaluation assignments using the same template in non-overlapping windows. In the first scenario, a template originally intended for students was used for department heads. When creating the initial evaluation assignment, the system correctly warned that the template audience did not match the target, and upon explicit confirmation it allowed the assignment to proceed. The first window was successfully created without any functional problems.

The second evaluation assignment was intended to reuse the same template but on strictly non-overlapping dates and the same term metadata. Concretely, the first window was defined for AY 2025–2026, 2nd Semester, Finals, Online modality, starting on December 16, 2025 at 6:00 AM and ending on December 31, 2025 at 11:59 PM. The second planned window was defined to start on January 1, 2026 at 6:00 AM and end on January 31, 2026 at 11:59 PM. These windows are clearly sequential and non-overlapping in time, with a clean handoff from one evaluation period to the next, and represent a realistic scenario where a university might reuse the same evaluation form for consecutive finals periods.

However, when progressing through the UI to create the second assignment, the template selection step showed no available templates. It appeared that once the first assignment had been created, the system treated the template as globally ineligible for further use, even though the next window was scheduled for a different date range and was not overlapping. This contradicts the expected behavior, where an active template should be reusable across multiple evaluation windows, as long as the resulting windows themselves obey the overlapping rules for term, modality, and assessment.

Further exploration showed that this behavior is sensitive to application state and refreshes. On a fresh database reset, repeating the exact steps but avoiding any refresh of the browser tab or internal application refresh allowed the plan to succeed; the second non-overlapping assignment could then be created with the same template. Once a refresh occurred, the problem reappeared and the template again disappeared from the available options when creating a new assignment. This suggests that either the frontend is caching eligibility incorrectly and not refetching after changes, or the backend is using a coarse rule such as “if this template has any assignment at all, do not show it again,” ignoring the schedule and term metadata.

Expected behavior and desired flow:
An active evaluation template should remain eligible for use in multiple evaluation windows as long as those windows do not violate the overlapping rules for the specific combination of academic year, term, modality, and assessment. The eligibility logic should be centered on whether there is a conflict between existing windows and the new window being created, not on whether a template has been used at least once. Universities may legitimately use one standard template across several semesters, across different year levels, or even across different assessment phases, so the system must support this reuse in a reliable, repeatable way.

From an implementation standpoint, template eligibility for selection should be determined on the backend based on the current set of windows and their date ranges, and the frontend should simply render whatever is returned. Eligibility must not depend on transient UI state that gets lost or corrupted after a refresh. The rule should be that if a template is allowed to be associated with multiple windows, then it remains visible whenever the new window being configured does not overlap with existing windows that use the same term and modality constraints.

Issue 2 – Missing capability for simpler “multiple assignments” and recurring usage

Observed gap:
While investigating the template reuse behavior, it became clear that there is a broader, more structural gap in the feature set. The system currently provides no straightforward way to define multiple evaluation windows or recurring windows in a single flow, even though this is a common need. Imagine a university that uses a single, standardized evaluation template for almost all terms and years. In that scenario, the admin has to repeatedly create evaluation windows one-by-one, selecting the same template each time and manually entering various dates and term metadata. Over the span of multiple years and many semesters, this becomes tedious and error-prone.

In one of the partner universities informing this project, their legacy system automatically activates evaluations when grades are ready for release. Student access to grades is gated behind completion of evaluations, which effectively motivates participation. Replicating this exact mechanism is not realistic in the current system because grade data lives outside the project’s scope and is not accessible. However, the underlying problem remains: how do we minimize repetitive manual work for admins and make the evaluation assignment process itself more automated and aligned to the academic calendar?

Desired behavior and high-level suggestions:
The desired flow is that once a template is chosen as the standard evaluation form for a course, department, or institution, it should be easy to set up either a series of evaluation windows or a recurring pattern without manually re-entering all details each time. Several possible approaches can be considered.

One option is to allow a single “assignment configuration” to contain multiple windows. In this approach, the admin could specify an evaluation template and then add several term/date pairs under it, each representing a future evaluation period. The system would then create individual evaluation windows internally, all tied to the same template, without requiring separate manual runs through the wizard.

Another option is to add a limited scheduling concept where the admin can define rules such as “open this evaluation every end of semester for the next N years” or “open this evaluation one week before final exams and close it two weeks afterward.” The system would expand these rules into concrete evaluation windows, again tied to one or more templates.

Any such solution must be designed carefully to remain intuitive. The UI should make it clear which windows have been created, which template each window uses, and what the resulting schedule looks like on a calendar. The design should also consider how these automated windows interact with editing and versioning rules described later. At this stage, the main requirement is to recognize that purely manual, one-by-one assignment is not enough and that there should be a plan to implement some form of multi-assignment or recurring scheduling capability.

Issue 3 – Overlapping and non-overlapping rules, edge cases, and need for automated tests

Observed behavior:
Because of the template reuse bug described in Issue 1, additional active templates were created to continue testing the overlapping and non-overlapping logic. With these additional templates, the system behaved correctly for the primary overlap scenarios.

For clearly non-overlapping windows, the system allowed creation without issue. For overlapping windows sharing the same term, modality, and assessment, when a new assignment was attempted that overlapped an existing one, the system correctly prevented the operation and displayed a message similar to “Another evaluation period is already scheduled for this term, modality, and assessment (AY 2025–2026 · 2nd Semester · Online, final).” Nested overlaps (for example, a new window that starts inside an existing one and ends inside or after it) were also blocked, indicating that the overlap detection is not simplistic.

An important edge case was also tested: two windows touching at a boundary without overlapping. In this example, Window A was defined from January 1, 2026 at 6:00 AM to January 31, 2026 at 11:59 PM. Window B was defined from January 31, 2026 at 11:59 PM to February 28, 2026 at 11:59 PM. The system allowed this configuration, which means it treats the exact shared boundary as non-overlapping. This is desirable, because it is reasonable to allow a new evaluation period to start exactly when the prior one finishes, without requiring an artificial gap.

Limitations and need for test coverage:
Even though these tests indicate that the overlap logic works for the cases manually explored, they depend entirely on manual QA. There may be other edge cases that were not covered, such as windows that overlap across academic years, subtle time zone or daylight savings issues (if applicable), or combinations where modality or assessment changes while the term stays the same. Without explicit backend and frontend automated tests, any future changes to the assignment logic, time handling, or term metadata could introduce regressions that are hard to detect.

A concrete follow-up is to encode all of the manually tested cases into automated tests. There should be tests that assert that clearly non-overlapping windows are allowed, that straightforward overlaps are blocked, that nested overlaps are blocked, and that boundary-touching windows are allowed. These tests should also be parameterized across multiple combinations of term, modality, and assessment. Similarly, other manual QA scenarios performed for evaluation assignments and related features should be turned into automated tests where possible, so that manual QA is reserved for exploratory and UI-level validation rather than basic correctness checks.

Issue 4 – Missing editing of evaluation windows and incomplete editing/versioning rules for assigned templates

Observed behavior:
The fourth major area concerns editing after assignments are created. Currently there appears to be no feature that allows a university admin to edit an existing evaluation window (for example, adjusting the end date or correcting the modality). As a result, the specific manual test case that aims to verify editing of evaluation windows cannot be completed, because there is no UI control or action that supports it. This means that any mistake in date configuration or term metadata requires deleting and recreating windows, if deletion is even available.

In contrast, templates that have been assigned to future evaluation windows present a more confusing behavior. In the evaluation form templates list, templates with a status of “assigned” to windows whose start date lies in the future still display an enabled “Edit” action button. This makes sense conceptually; if a template is only used in windows that have not started, admins should be able to refine or correct the questions and criteria before the evaluations begin. However, when actually editing such a template and attempting to save changes, the operation fails. The UI displays a generic error message such as “Something went wrong while saving the template. Please try again.” Meanwhile, in the backend service logs, a 409 Conflict response is recorded. This indicates that the backend is enforcing a stricter rule—likely “do not allow editing of any assigned template”—while the frontend suggests editing is allowed as long as windows are in the future. This misalignment leads to confusion for admins and suggests that the lifecycle rules around templates and windows have not been fully designed or implemented.

Desired behavior and lifecycle logic:
There is a need for a clear, consistent lifecycle and versioning model that defines how templates and evaluation windows behave over time. Conceptually, the following expectations emerge from the manual QA observations and from the real-world scenarios described.

First, if a template is assigned to one or more evaluation windows, and all of those windows have start dates in the future (whether near or far), the system should allow editing of both the template and the windows. The admin may still be in the planning phase, and adjustments to questions, wording, or weighting, as well as adjustments to start and end dates, are often needed. In this state, there should be no technical barrier to editing, and the UI should clearly communicate that such changes are safe and expected.

Second, if a template is assigned to multiple evaluation windows and at least one of those windows has already started or is ongoing while others remain in the future, the system should introduce a versioning model rather than a simple all-or-nothing lock. In this model, the template effectively becomes versioned. When the first window starts, the system associates that specific window with the current version of the template. If the admin then edits the template, a new version is created. Any windows that have not yet started would be updated to use the new version, and the windows that have already started would remain bound to the version they started with. This ensures that ongoing and past evaluations remain consistent, while still allowing improvements or corrections for future evaluations. Ideally, when creating or editing an evaluation window, the admin could see which version of the template it is using and, if appropriate, select from the available versions.

Third, if a template is assigned only to evaluation windows that have all started or are currently ongoing, the system should not allow further edits to the template content or to the windows unless a separate, explicitly designed “cancel” or “abort” feature exists. For now, a simple rule is sufficient: once an evaluation window starts, any changes that would affect the evaluators’ experience or the interpretation of the collected data should not be allowed. Similarly, editing an ongoing window’s term metadata or schedule should either be blocked or handled under a separate cancellation flow. At the UI level, the “Edit” button for such templates should be disabled, and an explanation should be provided (for example, that the template is locked because it is used in active or past windows). The backend must enforce the same rule so that API calls cannot bypass the UI lock.

These lifecycle rules are intertwined with the template reuse and multiple-assignment concepts. For example, a template that is used in many windows over several years will accumulate multiple versions if edits are made over time. The system must ensure that when admins reuse a template for a new window, they are aware of which version they are using, particularly if other windows using different versions are still ongoing or have already completed. This is more complex than a simple “assigned or not assigned” flag, which is why this requires a dedicated design and spec rather than scattered ad hoc checks.

Recommendations and next steps:
To move from the current state to a robust and user-friendly evaluation assignment system, several concrete steps are recommended. The template reuse bug for non-overlapping windows should be investigated and fixed so that templates can be reliably reused, regardless of refresh behavior, as long as the new windows do not overlap with existing ones. A design exercise should be undertaken to define a minimal but useful “multiple assignments” or recurring scheduling capability, so universities that rely on a single template for many terms are not forced into repetitive manual work. The overlapping and non-overlapping rules that have been manually verified should be codified into backend and frontend automated tests to protect against regressions and to cover additional edge cases not explored yet. Finally, a clear lifecycle and versioning model for templates and evaluation windows should be formalized and implemented, including corrections to the current behavior where the UI suggests editing is possible but the backend rejects it with a 409 Conflict. Together, these changes will ensure that the evaluation assignment window and term metadata feature supports realistic institutional workflows, remains predictable over time, and can be safely evolved without breaking core behavior.

---

With all that being said, considering the highly critical issues already found and the additional issues documented elsewhere, plus the need to introduce new features that range from simple adjustments to logically complex behaviors, I want separate planning documents to be created instead of a single combined one. Each major issue cluster or feature gap related to these evaluation flows should have its own dedicated planning document, written as a markdown file under `docs/feature-specs-temp/plans/`. Each of these planning documents should fully encapsulate the relevant problems, constraints, and the required new implementations, features, flows, and processes.

Each planning document must be highly thorough and highly detailed. It should be written in a way that, once it is handed to a human developer or to you, an AI Agentic Coding Agent or Tool, you can immediately and clearly understand what needs to be done, what to implement, how the system is supposed to behave, and why the decisions were made that way, with minimal ambiguity and with lesser or no hallucinations. This means the document should explicitly describe the current behavior, the issues or gaps observed, the desired target behavior, the rationale and design principles behind the proposed changes, important edge cases, and any constraints or trade-offs. It should also contain a dedicated section for a task list or implementation plan that breaks the work into granular, concrete tasks (including backend changes, frontend changes, tests, and any necessary migrations or data considerations) that can be tracked for progress.

These new planning documents should still be connected to and consistent with the existing planning documents. Where needed, they should reference and extend earlier plans such as `docs/feature-specs-temp/plans/plan-evaluation-template-imports.md` and other related plans in `docs/feature-specs-temp/plans/`. If parts of those existing plans are now outdated or need refinement because of the newly discovered issues, the new planning documents should clearly state what is being superseded, clarified, or added, and how they relate back to the original documents. Cross-references between old and new plans should be explicit enough that a developer or an AI Agentic Coding Tool can navigate them without confusion.

In terms of structure and writing style, each new plan should follow the same general format and tone as the existing planning documents within `docs/feature-specs-temp/plans/*`, such as `plan-evaluation-template-imports.md`, `plan-dokploy-vps-deployment.md`, `plan-evaluation-assignment-window-and-term-metadata.md`, `plan-evaluation-templates-wizard-adjustments.md`, and similar files in that directory. This means using similar kinds of sections (for example, restating the current situation, outlining problems and gaps, describing the proposed approach, detailing implementation notes, listing risks, and enumerating tasks) so that all plans in this directory feel consistent and can be read and executed as part of a unified planning system.
