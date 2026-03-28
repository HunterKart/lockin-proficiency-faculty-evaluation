# Cluster 3 — DOCX/PDF Parity & Formatting Manual QA Checklist

This file is a _step‑by‑step workbook_ for the **remaining manual work in Cluster 3**: visually validating DOCX/PDF parity, typography, and layout, and capturing updated artefacts (screenshots + sample exports).

Use it alongside:

-   `docs/planning/plans/plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md`
-   `specs/006-faculty-evaluation-flow/spec.md` (see “DOCX/PDF Canonical Formatting Rules”)
-   `docs/manual-qa/evaluation-templates-roundtrip.md` (Scenarios 3, 4, 6, 7, 8)

All automated tests and lint checks for Cluster 3 are already passing. The remaining tasks are **purely manual**:

-   Export canonical DOCX/PDF samples and real‑template exports.
-   Open them in Word/LibreOffice + a PDF viewer and compare typography, spacing, and section structure.
-   Re‑import DOCX/PDF via the Template Wizard to spot any UX or warning regressions.
-   Capture screenshots and store them under `docs/manual-qa/assets/evaluation-templates/` for future auditors.

You can edit this file as you go (check items off, add notes), or just treat it as a detailed guide.

---

## 0. Pre‑requisites

Before you start, make sure all of the following are true:

-   [x] Backend dev server or a test/staging backend is running with the latest Cluster 3 changes.
-   [x] Frontend dev server (or the corresponding test/staging UI) is running.
-   [x] You can log in as a **University Admin** with access to:
    -   Evaluation Templates list.
    -   Template Wizard (Import mode).
-   [x] At least one **canonical evaluation template** exists and is **Active**. Recommended shape (matches tests):
    -   3 criteria (e.g. Instruction Clarity, Engagement, Student Support).
    -   Each has ~3–6 Likert questions.
    -   1–2 open‑ended questions.
    -   Likert scale: 5‑point.
-   [x] (Optional but recommended) A **heavier template** exists with ≥25 questions so that DOCX/PDF exports span multiple pages; if not, you can temporarily duplicate questions in the canonical template.
-   [x] You have access to:
    -   Microsoft Word or LibreOffice for DOCX.
    -   A modern PDF viewer (Edge/Chrome/Preview/Adobe Reader).

All manual artefacts (screenshots, exported files) should be stored under:

-   `docs/manual-qa/assets/evaluation-templates/`

Use meaningful filenames; examples are provided in each step.

---

## 1. Canonical DOCX Export — Visual Formatting Check

**Goal:** Confirm that DOCX exports follow the canonical typography/layout defined in Cluster 3:

-   Times New Roman for all visible text.
-   Title 26 pt, headings 14 pt, body 12 pt.
-   1.5 line spacing, no extra gaps between list items.
-   Title rule in `#2F5597`, 1" margins.
-   Correct section ordering (Title → metadata → criteria → “Open‑ended questions”).

### 1.1 Export canonical DOCX

1. Log in as a **University Admin**.
2. Go to **Evaluation Templates**.
3. Identify your canonical Active template (from the pre‑requisites). If you’re unsure, pick the template whose structure most closely matches the example in the spec/tests.
4. From that row, use the **Export** action and select **DOCX**.
5. When the download completes, save the file to:
    - `docs/manual-qa/assets/evaluation-templates/canonical-template-v3.docx` (you can adjust the suffix if needed).

### 1.2 Inspect DOCX in Word/LibreOffice

Open `canonical-template-v3.docx` in Word (or LibreOffice Writer) and check the following.

**1.2.A — Title and metadata**

-   [x] The first visible element is the **template title**, matching the name shown in the UI (no missing words or slugified variants).
-   [x] Immediately below, there are two lines of metadata:
    -   `Intended evaluator: <Role>` (e.g. `Student`).
    -   `Likert Scale Range/Scale Used: <Description>` (e.g. `5-Point`).
-   [x] The title text is clearly larger than the rest (≈26 pt) and in **Times New Roman**.
-   [x] There is a **thin horizontal rule** directly under the title, in a blue similar to `#2F5597`.

> Screenshot suggestion: `docs/manual-qa/assets/evaluation-templates/cluster3-docx-title-metadata.png` capturing title, rule, and metadata.

**1.2.B — Typography & spacing**

-   [x] Put the cursor in the title and open the **Font** dialog:
    -   Font family: `Times New Roman`.
    -   Size: ≈`26 pt`.
-   [x] Put the cursor in a criterion heading and open the Font dialog:
    -   Font family: `Times New Roman`.
    -   Size: ≈`14 pt`.
    -   Color: a blue matching the title (canonical `#2F5597`).
-   [x] Put the cursor in a question line (Likert question):
    -   Font family: `Times New Roman`.
    -   Size: ≈`12 pt`.
-   [x] For a question paragraph (right‑click → Paragraph… or similar):
    -   Line spacing: `1.5`.
    -   Space Before: `0 pt`.
    -   Space After: `0 pt`.
    -   Indents are consistent across questions within the same section.

> Screenshot suggestion: `docs/manual-qa/assets/evaluation-templates/cluster3-docx-typography.png` showing the Paragraph/Font dialogs and a few questions.

**1.2.C — Margins & section flow**

-   [x] Check **Page Layout → Margins** (or equivalent): top/bottom/left/right ≈`1"`.
-   [x] Scroll through the document and verify the **section order**:
    1. Title.
    2. Metadata block.
    3. Each criterion heading with weight (e.g. `Instruction Clarity (40.00%)`).
    4. Ordered list of Likert questions for that criterion.
    5. Final `Open-ended questions` heading, followed by an ordered list of open‑ended prompts (if your template has them).
-   [x] Confirm **headings do not appear “orphaned”** at the bottom of a page with all their items on the next page (for multi‑page templates this is best‑effort but should be rare).

> Screenshot suggestion: `docs/manual-qa/assets/evaluation-templates/cluster3-docx-criteria-openended.png` with at least one criterion section and the “Open‑ended questions” section.

**Red flags (DOCX)**

-   Any run of text in a different font (e.g. Calibri) inside normal content.
-   Extra blank lines between bullets/questions that are not intentionally added.
-   Missing title rule or obviously wrong color.
-   Section ordering inconsistent with the template as shown in the UI.

If you see any of these, add a short note to this file and/or open a ticket referencing the screenshot.

---

## 2. Canonical PDF Export — Visual Parity Check

**Goal:** Confirm PDFs produced from the same template match the DOCX visually:

-   Same ordering of title, metadata, sections, and questions.
-   Typography appears as Times New Roman or a very similar serif.
-   1.5‑ish line spacing and tight grouping of list items.
-   Title/heading color and rule are visually consistent with DOCX.

### 2.1 Export canonical PDF

1. From the **same canonical template** used in Step 1, export as **PDF**.
2. Save as:
    - `docs/manual-qa/assets/evaluation-templates/canonical-template-v3.pdf`.

### 2.2 Inspect PDF in your viewer

Open `canonical-template-v3.pdf` in your preferred viewer.

**2.2.A — Title and metadata**

-   [x] Title text matches the DOCX title exactly (same words, punctuation, and ordering).
-   [x] The same metadata lines appear directly under the title.
-   [x] There is a thin rule under the title in blue, visually matching the DOCX.

> Screenshot: `docs/manual-qa/assets/evaluation-templates/cluster3-pdf-title-metadata.png` (align with the DOCX title screenshot for easy comparison).

**2.2.B — Typography and spacing**

-   [x] Zoom in on body text and headings:
    -   Overall look should clearly resemble Times New Roman (serif, proportions) even if your viewer cannot show the exact font name.
    -   Title is visibly larger than headings; headings are larger than body text.
-   [x] Compare line spacing between PDF questions and DOCX questions (visually):
    -   Lines within a question block should look ~1.5 spaced, not cramped or double‑spaced.
    -   Spacing between bullet items should be consistent.

> Screenshot: `docs/manual-qa/assets/evaluation-templates/cluster3-pdf-typography.png` showing a block of questions under one criterion.

**2.2.C — Section ordering and counts**

-   [x] Walk through each page and verify:
    -   Criterion headings appear in the same order as DOCX.
    -   Each heading shows the same weight (e.g. `(40.00%)`).
    -   The final section heading is `Open-ended questions` if open‑ended questions exist.
-   [x] Count questions per section (roughly) and compare with DOCX.
    -   You should not see extra or missing questions.

> Screenshot: `docs/manual-qa/assets/evaluation-templates/cluster3-pdf-criteria-openended.png` mirroring the DOCX criteria/open‑ended screenshot.

**Red flags (PDF)**

-   Sections or questions missing compared with DOCX.
-   Title or section headings using obviously different colors/sizes.
-   Extra blank pages or obviously broken page breaks mid‑heading.

---

## 3. Multi‑Page DOCX/PDF Parity (Stress Test)

**Goal:** Validate that formatting and structure remain correct when templates span multiple pages.

You can either:

-   Reuse an existing “heavy” template with many questions, or
-   Temporarily duplicate questions in the canonical template to make it longer.

### 3.1 Prepare a multi‑page template

1. From **Evaluation Templates**, either:
    - Open your canonical template in **Edit**, duplicate some Likert questions in each criterion until the preview suggests multiple pages in exports (≈25+ total questions), then **save as draft**; or
    - Use a separate heavy template you already have.
2. Activate this template if needed so it appears in the list for export.

> Tip: You can archive/delete this helper template later; it’s just for QA.

### 3.2 Export multi‑page DOCX and PDF

1. From the template row, export as **DOCX** and **PDF**.
2. Save as:
    - `docs/manual-qa/assets/evaluation-templates/multipage-template-v3.docx`
    - `docs/manual-qa/assets/evaluation-templates/multipage-template-v3.pdf`

### 3.3 Inspect multi‑page DOCX

-   [x] Scroll through all pages and confirm:
    -   The title and metadata appear only on page 1.
    -   Criterion headings still look consistent (Times New Roman, blue, 14 pt).
    -   Where a criterion spans multiple pages, lists continue numbering sensibly.
    -   Headings typically “stick” with at least the first item on the same page; a heading with all its items on the next page should be rare.

> Screenshot: `docs/manual-qa/assets/evaluation-templates/cluster3-docx-multipage.png` showing a page break within a long criterion.

### 3.4 Inspect multi‑page PDF

-   [x] Open `multipage-template-v3.pdf` and compare page‑by‑page:
    -   Same title/metadata behavior as DOCX.
    -   Same ordering of sections.
    -   Similar numbering behavior around page breaks.
-   [x] Confirm question counts per section match the DOCX (you don’t have to count every question precisely—spot check one or two criteria).

> Screenshot: `docs/manual-qa/assets/evaluation-templates/cluster3-pdf-multipage.png` aligned with the DOCX multipage screenshot.

**Red flags (multi‑page)**

-   Numbered lists restarting unexpectedly at page boundaries.
-   Headings that consistently appear at the bottom of one page with all their items on the next.
-   Criteria or open‑ended sections missing entirely from one of the formats.

---

## 4. Template Wizard — Sample Downloads & Messaging

**Goal:** Confirm the Template Wizard’s sample downloads and help text reflect the canonical formatting rules.

### 4.1 View example layout & download sample

1. Open **Template Wizard → Import** mode.
2. In the “Need a starting point?” card:
    - Click **Download sample → DOCX** and save the file as `docs/manual-qa/assets/evaluation-templates/import-sample-docx-v3.docx`.
    - Click **Download sample → PDF** and save as `docs/manual-qa/assets/evaluation-templates/import-sample-pdf-v3.pdf`.
3. Click **View example layout** and confirm it loads successfully.

### 4.2 Check help text

-   [x] In the “Need a starting point?” card, confirm the descriptive copy mentions:
    -   Samples and exports share the same canonical formatting.
    -   Times New Roman typography.
    -   1.5 line spacing and consistent sections (including **Open‑ended questions**).

> Screenshot: `docs/manual-qa/assets/evaluation-templates/cluster3-wizard-sample-helptext.png` capturing the card and text.

### 4.3 Inspect sample DOCX/PDF

Repeat the **DOCX** and **PDF** checks from Sections 1–2, but using the **sample** files you downloaded (they should match the canonical formatting profile just like real exports).

-   [x] Sample DOCX formatting matches the canonical rules.
-   [x] Sample PDF formatting matches the canonical rules.

> Screenshots: reuse the same naming pattern with `import-sample-` prefixes if you want separate views.

**Red flags (Wizard)**

-   Help text that still refers to outdated formatting rules.
-   Samples that do not match the formatting of real exports.

---

## 5. Optional — DOCX/PDF Re‑Import Sanity Check

Automated tests already cover round‑trip semantics, but a quick UI sanity check is useful.

### 5.1 Re‑import canonical DOCX

1. Template Wizard → Import.
2. Upload `canonical-template-v3.docx`.
3. Click **Generate preview**.
4. Confirm:
    - No unexpected **structural** warnings.
    - Criteria and question counts match the source template.
    - Required/optional flags look correct.

### 5.2 Re‑import canonical PDF

1. Still in Import mode, upload `canonical-template-v3.pdf`.
2. Click **Generate preview**.
3. Confirm:
    - No noisy numeric prefixes are visible in prompts.
    - Criteria and question counts match the source template.
    - Any warnings are consistent with the expectations in Cluster 2 (best‑effort messaging, not structural failures for canonical exports).

> Screenshots are optional here unless you spot issues; if you do, capture the warning modal and the preview steps for debugging.

---

## 6. Hand‑Off Notes

Once you’ve walked through this checklist:

-   [x] Ensure all screenshots are saved under `docs/manual-qa/assets/evaluation-templates/` with descriptive names.
-   [x] If any red flags were observed, annotate them directly in this file (under the relevant section) and/or open tickets referencing the exact filenames.
-   [x] If everything looks good, you can mark the remaining Docs & QA item in the Cluster 3 plan (“Capture updated DOCX/PDF parity screenshots…”) as completed, referencing this checklist and the stored artefacts.
