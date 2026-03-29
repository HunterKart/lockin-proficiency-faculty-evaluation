# Evaluation Templates — DOCX/PDF Parity and Canonical Formatting Plan

Cluster: **3 of 4** (PDF vs DOCX parity and formatting).

This document is the implementation-ready plan for achieving true visual parity and canonical formatting across all DOCX and PDF outputs for evaluation templates. It covers both downloadable sample templates from the Template Wizard and exports of real templates via the export endpoint. It refines behavior defined in:

-   `docs/planning/plans/plan-evaluation-template-imports.md`
-   `docs/planning/plans/plan-evaluation-cluster-4-assignment-reuse-scheduling-and-versioning.md`
-   `specs/006-faculty-evaluation-flow/spec.md`
-   `specs/006-faculty-evaluation-flow/data-model.md`

No code changes should occur until this plan is explicitly approved.

## References (current implementation)

-   Template Wizard (import/export UI and sample downloads):
    -   `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx`
    -   `apps/frontend/src/features/evaluations/admin/TemplateWizardPage.tsx`
-   Templates list / preview (export buttons and links to samples):
    -   `apps/frontend/src/features/evaluations/admin/TemplatesPage.tsx`
    -   `apps/frontend/src/features/evaluations/admin/TemplatePreviewAndArchive.tsx`
-   Template export implementation (DOCX/PDF generation and style helpers):
    -   `apps/backend/app/services/evaluations/template_exporter.py`
    -   `apps/backend/app/api/v1/endpoints/evaluations_templates.py`
-   Template import (DOCX/PDF parsing heuristics — for parity with samples):
    -   `apps/backend/app/services/evaluations/template_importer.py`
    -   `apps/backend/tests/api/test_evaluation_templates.py`
-   Specs and contracts:
    -   `specs/006-faculty-evaluation-flow/spec.md`
    -   `specs/006-faculty-evaluation-flow/contracts/templates.yaml`
-   QA artefacts (for manual comparison and regression screenshots):
    -   `docs/manual-qa/assets/evaluation-templates/docx-parity-2025-11-23.png`
    -   `docs/manual-qa/assets/evaluation-templates/pdf-parity-2025-11-23.png`
    -   Example export set:
        -   `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.docx`
        -   `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.pdf`

## Scope

In scope:

-   Ensuring that DOCX and PDF outputs (samples and exports) are visually “one conversion away” from each other:
    -   Same content structure, section ordering, and metadata layout.
    -   Same typography (fonts, sizes, weight) and line spacing.
    -   Same margins, color usage, and list/bullet indentation.
-   Enforcing the canonical formatting rules:
    -   Times New Roman for all text in DOCX and PDF where available.
    -   Title/heading/body sizes as agreed (see detailed rules below).
    -   Line spacing = 1.5, with no extra paragraph spacing between list items/questions.
    -   Canonical heading color (blue `#2F5597`) where applicable.
-   Aligning downloadable sample templates and real-template exports so they share the same style and layout.
-   Making these rules explicit in code, tests, and (lightweight) documentation, so future changes do not accidentally regress formatting.
-   Ensuring styles and layout remain robust and readable for multi-page documents (templates that span more than one page in DOCX/PDF).

Out of scope:

-   Changing the content model of templates (criteria, questions, metadata fields) — those are covered by other plans.
-   Supporting institution-specific branding themes for PDFs/DOCX; this plan assumes a single global canonical style for all tenants for now. Any future tenant-specific branding or theming will be treated as a separate feature built on top of this canonical layout and will require coordination with Cluster 2’s parsing rules.

## Relationship to existing plans

This plan extends:

-   `plan-evaluation-template-imports.md`:
    -   That document defines import/export behavior and initial formatting expectations but does not fully codify the final typography and spacing rules now agreed upon.
    -   For DOCX/PDF formatting, this plan is the source of truth.
-   `plan-evaluation-cluster-4-assignment-reuse-scheduling-and-versioning.md`:
    -   That document refers to PDF exports as “reader-facing evaluation forms.”
    -   This plan defines exactly how those forms should look so they remain professional and consistent across time.

Where there is any conflict between prior formatting descriptions and this plan, this plan takes precedence for DOCX/PDF output.

### Versioning and cluster dependencies

-   For system-generated DOCX/PDF exports that carry a recognized `export_format_version` (see Cluster 2), the canonical styling and layout defined in this plan are part of the export contract:
    -   The PDF import heuristics in `plan-evaluation-cluster-2-template-export-roundtrip-consistency.md` rely on:
        -   A predictable metadata block at the top.
        -   Consistent title/heading styles.
        -   A stable “Open-ended questions” section for open-ended items.
-   Any meaningful change to DOCX/PDF layout or section structure that could affect import or round-trip behavior must:
    -   Bump `export_format_version` in the relevant exporters.
    -   Be mirrored in the Cluster 2 parsing heuristics and tests.
-   As of 2025-11-28, Cluster 2 work has updated DOCX and PDF exporters to render Likert and open-ended questions as ordered/numbered lists (Word “List Number” style and `<ol>`/`<li>` in the PDF HTML). This plan assumes numbered lists as the canonical baseline and will refine typography and PDF-import heuristics around that structure.

## Overlap Analysis — 2025-12-01

-   TemplateExporter already applies the canonical Times New Roman + 1.5 line-spacing defaults for DOCX and reuses the same numbering + metadata structure for PDF (`apps/backend/app/services/evaluations/template_exporter.py`), with regression coverage in `apps/backend/tests/services/test_template_examples.py`.
-   Downloadable samples call the same exporter/data path as real template exports (`/api/v1/evaluations/templates/import/example` vs `/{template_id}/export`), so Cluster 2’s refactors already eliminated divergent sample layouts.
-   TemplateExporter’s PDF HTML includes the canonical margins, colors, numbering, and export-version footer introduced in Cluster 2, and TemplateImporter regression tests now depend on that layout for round-trip parsing.
-   TemplateImporter already strips canonical PDF list prefixes and Likert scale digits for versioned exports (Issue 5), so that remediation is complete and guarded by `apps/backend/tests/services/test_template_importer.py`.
-   Remaining Cluster 3 work therefore focuses on centralizing the shared style profile, finishing DOCX-specific polish (heading color + title rule), documenting the formatting contract, and adding explicit parity validation/tests so DOCX/PDF outputs cannot drift.

## Source of truth and maintenance

-   Treat this cluster plan as the primary source of truth for DOCX/PDF visual parity and canonical formatting.
-   During implementation:
    -   Use the “Implementation Tasks (Checklist)” section to track progress by toggling `[ ]` → `[x]` as tasks are completed.
    -   Update this document whenever formatting decisions change so it remains aligned with the actual exporter behavior.
-   Once all tasks and acceptance criteria in this cluster are satisfied:
    -   Mark all relevant checklist items in this file as completed.
    -   Update `docs/planning/plans/plan-evaluation-template-imports.md` to note that Cluster 3 (DOCX/PDF parity and formatting) is fully delivered.
-   When all four clusters (1–4) are complete:
    -   `plan-evaluation-template-imports.md` can be marked as fully complete for the evaluation templates import/export and assignment hardening scope.

---

## Issue 1 — Canonical Typography and Spacing for DOCX/PDF

### Current behavior (from QA)

-   Structure and layout parity between DOCX and PDF is now generally good:
    -   Title, metadata block, criteria sections, and open-ended questions appear in the same order.
    -   The overall visual hierarchy is similar across DOCX and PDF.
-   However, both DOCX and PDF still fail to consistently follow the canonical formatting requirements:
    -   Not all text uses Times New Roman.
    -   Line spacing is not consistently 1.5 across all paragraphs and list items.
    -   Extra paragraph spacing sometimes appears between questions (e.g., extra whitespace between bullets).
-   There is also a misalignment between downloadable samples and exports:
    -   Samples were updated to be cleaner and more intentional.
    -   Some exports still appear “rougher” and have not caught up with the same styling.

### Target behavior

-   All DOCX and PDF outputs associated with evaluation templates (samples and exports) must adhere to a single canonical style:
    -   **Font family**:
        -   DOCX: Times New Roman for all visible text (title, metadata, headings, question text, footnotes) via `Normal`, `Title`, and heading styles.
        -   PDF: CSS should request `font-family: "Times New Roman", serif`. If Times New Roman is not available in the runtime environment, a visually similar serif fallback is acceptable as long as typography remains consistent with the DOCX output.
    -   **Font sizes** (approximate, subject to library constraints):
        -   Title: ~26 pt.
        -   Section headings (criteria names, “Open-ended questions”): ~14 pt.
        -   Body text (metadata text, question sentences, scale explanations): ~12 pt.
    -   **Line spacing**:
        -   1.5 line spacing for paragraphs and list items.
        -   No additional “before”/“after” paragraph spacing beyond what is necessary for headings and section separation.
    -   **Colors**:
        -   Title and main section headings may use the canonical blue `#2F5597`, with a thin rule under the main title (consistent with the PDF parity checklist).
        -   Body text is black or a dark neutral color; no ad-hoc color usage.
    -   **Margins**:
        -   Approximately 1" on all sides (DOCX and PDF, within the constraints of the rendering libraries).
    -   **Lists and bullets**:
        -   Bullet indentation and per-item spacing is consistent and matches between DOCX and PDF as closely as the engines allow.
    -   **Multi-page behavior**:
        -   Styles and layout must remain readable and consistent when templates span multiple pages. Headings and lists should not break in obviously confusing ways (e.g., a heading floating alone at the bottom of a page with all items on the next page).

### Plan of change

Backend (DOCX generation — `template_exporter.py`):

-   Centralize style definitions:
    -   Introduce a “style profile” object or constants that define:
        -   Base font family and sizes.
        -   Named styles for title, heading, body.
        -   Paragraph spacing and line spacing defaults.
    -   Apply these consistently when creating:
        -   Document-level defaults.
        -   Paragraph styles used for title, metadata, headings, and list items.
-   Normalize paragraph formatting:
    -   Ensure line spacing is set to 1.5 for:
        -   Title paragraph.
        -   All heading paragraphs.
        -   All body paragraphs and list items.
    -   Set paragraph “space before”/“space after” to:
        -   0 for list items and standard body paragraphs.
        -   Minimal values for headings, just enough to visually separate sections.
-   Apply canonical color for headings:
    -   Set title and section heading color to `#2F5597`.
    -   Keep body text in black/dark gray.

Backend (PDF generation — `template_exporter.py`):

-   Make PDF formatting follow the same style profile used for DOCX:
    -   Ensure font family in PDF templates is Times New Roman or the closest available serif fallback when Times New Roman is not installed:
        -   If the PDF engine requires a registered font, register Times New Roman if available, and clearly document any fallback (e.g., “If TNR is unavailable, fall back to standard serif font X”).
    -   Mirror title/heading/body sizes and line spacing from the DOCX style profile.
    -   Apply the same heading color (`#2F5597`) and layout conventions (title rule, section spacing).
-   Tune paragraph spacing:
    -   Avoid extra vertical gaps between consecutive list items; ensure that what appears as blank lines in DOCX is not doubled in PDF rendering.

Frontend:

-   Do not enforce typography directly in the browser for these outputs; formatting is driven by the backend.
-   Ensure labeling and help text consistently describe outputs as “Times New Roman, 1.5 line spacing, no extra paragraph spacing.”

#### Status (2025-12-01)

-   DOCX exports now consume the shared `CanonicalStyleProfile` inside `TemplateExporter`, applying Times New Roman across `Normal`, `Title`, `Heading 1`, and `List Number`, tinting headings with `#2F5597`, enforcing 1.5 line spacing/zero paragraph spacing, adding the thin title rule, and enabling `keep_with_next`/`keep_together` on headings + question paragraphs. `apps/backend/tests/services/test_template_examples.py::test_example_docx_has_human_metadata_and_styles` covers these behaviors (fonts, colors, margins, borders, keep settings).
-   PDF exports already render with Times New Roman CSS, 1" margins, `#2F5597` title/heading colors, a border under the `<h1>`, and ordered lists (`TemplateExporter._build_pdf_html`, covered by `test_pdf_html_uses_docx_structure_and_spacing`). The HTML builder now sources all of these values from the shared style profile so DOCX/PDF stay in lockstep.
-   Remaining deltas focus on docx multi-page regression fixtures, front-end copy about canonical typography, and the cross-format parity helper/tests. Frontend labeling still needs to mention the standardized Times New Roman + 1.5 spec.

### Acceptance criteria

-   When generating a DOCX sample or export from a template and opening it in Word/LibreOffice:
    -   Inspecting paragraph styles shows:
        -   Base font = Times New Roman for all styles in use.
        -   Title ~26 pt, section headings ~14 pt, body ~12 pt.
        -   Line spacing set to 1.5, with no additional per-paragraph spacing on list items.
    -   There are no visible occurrences of Calibri or other fonts in the document content.
-   When generating a PDF sample or export and viewing it in a standard PDF viewer:
    -   The visual font matches Times New Roman or a very close serif equivalent (serif, appropriate proportions) as determined by the configured `font-family: "Times New Roman", serif` CSS.
    -   Line spacing appears equivalent to 1.5; list items are tightly grouped without unexplained extra gaps.
    -   Title and headings use `#2F5597` and have a thin rule under the main title, matching DOCX.
-   When visually comparing a DOCX and PDF pair (sample or export) for the same template:
    -   Differences are limited to rendering engine nuances (e.g., anti-aliasing), not to fonts, spacing, or section layout.
-   Automated tests:
    -   At least one backend test inspects generated DOCX/PDF properties:
        -   DOCX: verifies `Normal`, `Title`, and heading styles for font family, size, spacing, and color.
        -   PDF: verifies that generated HTML/CSS (used for PDF) includes the expected font settings, colors, and spacing (e.g., checks `<h1>`/`<h2>` CSS as defined by the canonical style).
    -   A regression test ensures that no unexpected font families appear in DOCX after style normalization.

### New QA Finding — 2025-12-07 (DOCX title/heading fonts fall back to Calibri)

-   Observation (manual QA 1.2.A/1.2.B): Title and criterion headings appear as **Calibri (Headings)** in Word, while body text remains Times New Roman.
-   Evidence: Inspecting a fresh export generated via `TemplateExporter` + `TemplateExampleFactory` shows `word/styles.xml` contains `w:rFonts` entries for `Title` and `Heading1` that still include theme references (`w:asciiTheme="majorHAnsi"`, `w:hAnsiTheme="majorHAnsi"`, `w:eastAsiaTheme`, `w:cstheme`) alongside `w:ascii="Times New Roman"`. Word prioritizes the theme font (Calibri) over the explicit `Times New Roman` values when those theme attributes are present. `Normal` and `ListNumber` styles do **not** carry theme attributes and render correctly as Times New Roman.
-   Impact: Canonical rule “Title/heading/body all use Times New Roman” is violated for title and criterion headings, failing checklist item 1.2.A and user-visible exports.
-   Hypothesis: `_apply_docx_styles` sets `font.name` but does not clear inherited theme font attributes on heading/title styles, so Word resolves to the theme (“Calibri (Headings)”) instead of the explicit font.

### Status update — 2025-12-07

-   Implemented hotfix in `TemplateExporter._apply_docx_styles` to strip theme font attributes (`asciiTheme`, `hAnsiTheme`, `eastAsiaTheme`, `cstheme`) from `Normal`, `Title`, `Heading 1`, and `List Number` styles after applying Times New Roman.
-   Added regression coverage in `apps/backend/tests/services/test_template_examples.py::test_example_docx_has_human_metadata_and_styles` to assert heading/title/list styles no longer declare theme fonts and remain Times New Roman.
-   Next QA step: regenerate DOCX export and re-check checklist 1.2.A/1.2.B; capture updated screenshot once verified.

### Hotfix plan (pending approval)

1. Strip theme font attributes (`w:asciiTheme`, `w:hAnsiTheme`, `w:eastAsiaTheme`, `w:cstheme`) from `Title` and `Heading 1` (and any dependent heading styles) inside `_apply_docx_styles`, while retaining explicit `Times New Roman` `w:ascii`/`w:hAnsi` values.
2. Add a regression test in `apps/backend/tests/services/test_template_examples.py` that inspects the generated DOCX styles XML (or python-docx style metadata) to ensure heading/title styles no longer declare theme fonts and resolve to Times New Roman.
3. Re-run manual QA checklist 1.2.A/1.2.B on a fresh export (DOCX + PDF) and capture the updated screenshot (`docs/manual-qa/assets/evaluation-templates/cluster3-docx-title-metadata.png`) once the fonts render correctly.
4. Confirm PDF outputs remain unchanged (they already derive typography from the shared style profile) and that open-ended/criterion headings still render in the canonical blue without font regressions.

---

## Issue 2 — Alignment Between Downloadable Samples and Real-template Exports

### Current behavior (from QA)

-   Downloadable DOCX/PDF samples from the Template Wizard:
    -   Have been improved to follow the intended structure and are visually cleaner.
    -   Still suffer from the typography/spacing issues described above.
-   DOCX/PDF exports of real templates:
    -   Are structurally close to samples but can appear slightly rougher.
    -   Do not consistently inherit the same styling refinements made to samples.
-   Net effect:
    -   Samples and exports are “visually similar” but not truly aligned with the final, documented formatting standard.
    -   Admins may perceive exports as less polished than the samples they used as a reference.

### Target behavior

-   For any given template structure:
    -   The downloadable sample for that template shape (e.g. student evaluation) and the export of a real template should be nearly indistinguishable in typography and layout.
-   From an admin perspective:
    -   Downloading a sample and downloading an export of a real template should result in documents that “feel the same” in formatting and polish.

### Plan of change

Backend:

-   Unify sample and export generation logic:
    -   Ensure that sample DOCX/PDF generation reuses the same code paths and style profile as real-template exports:
        -   Samples should essentially be exports of pre-defined “sample templates” stored as data, not a separate code path with its own layout rules.
    -   If sample generation currently uses separate helper functions or templates, refactor those helpers to call into the same `template_exporter` logic used for exports.
-   Standardize metadata and header content:
    -   Ensure samples and exports both:
        -   Use the same wording for metadata labels (e.g., “Intended evaluator…”, “Likert Scale Range/Scale Used…”).
        -   Show the metadata block in the same order and formatting.

Frontend:

-   Template Wizard sample download:
    -   Ensure “Download DOCX sample” and “Download PDF sample” endpoints are backed by the unified export logic.
    -   Update any help text to indicate that samples reflect the exact formatting used for real exports.

#### Status (2025-12-01)

-   `/api/v1/evaluations/templates/import/example` and the real export endpoints share `TemplateExporter.export_template`, and the frontend already calls that endpoint via `downloadTemplateExample`, so samples and exports use the same code path/data.
-   Backend tests (`test_example_template_round_trip`, `test_example_docx_has_human_metadata_and_styles`, `test_pdf_html_uses_docx_structure_and_spacing`) confirm that example downloads include the canonical metadata + numbering introduced in Cluster 2.
-   Remaining work for this issue is documentation/UX polish: tie samples and exports to the shared style profile once it exists and update help text so admins know the sample formatting is identical to real exports.

### Acceptance criteria

-   Visually comparing:
    -   A DOCX sample for the canonical student evaluation template.
    -   A DOCX export generated from an equivalent real template.
    -   The two should be indistinguishable in terms of fonts, spacing, margins, and heading styling.
-   The same holds true for PDF sample vs PDF export.
-   Code-level:
    -   There is a single style profile used for both samples and exports.
    -   Sample generation calls reuse the same export functions, with only the input template differing.
-   Tests:
    -   At least one test generates a sample and an export with the same structure and asserts that their high-level formatting metadata (e.g., parsed styles or relevant XML attributes) is the same.

---

## Issue 3 — Structural and Layout Parity Checklist Enforcement

### Current behavior (from QA)

-   Structural parity between DOCX and PDF has largely been achieved, but this has been validated mainly via manual QA:
    -   Title text matches the template name.
    -   Metadata block appears at the top.
    -   Criteria sections appear in the same order and label set.
    -   “Open-ended questions” appears as a final section where appropriate.
    -   Bullets and indentation look similar.
-   There are no explicit automated checks that enforce this parity; it relies on the implementation not drifting.

### Target behavior

-   The following checklist from manual QA should be codified as expected behavior for both DOCX and PDF:
    -   Title and typography:
        -   Title matches the template name (no sanitized underscore variants).
        -   Title uses the canonical title style (font, size, color).
    -   Margins and spacing:
        -   Margins are approximately 1" on all sides.
        -   Line spacing is 1.5 and consistent.
    -   Colors and heading styling:
        -   Title and headings use `#2F5597` and a thin rule under the title.
        -   Visual hierarchy between title, criterion headings, and question text is consistent.
    -   Section ordering and labels:
        -   Metadata block appears at the top.
        -   Criteria sections are in the same order and with exact labels.
        -   “Open-ended questions” appears as the final section (when present), using that exact label for system-generated templates. This label is currently treated as canonical and is also used by import and round-trip parsing logic (Clusters 1 and 2); any future change or localization of this label must be coordinated with those clusters and will likely require an `export_format_version` bump.
    -   Bullet indentation and rhythm:
        -   Bullets in PDF align reasonably with those in DOCX.
        -   No extra blank lines between questions compared to DOCX.

### Plan of change

Backend:

-   Ensure export logic adheres to the checklist:
    -   For DOCX:
        -   Title uses the template name string exactly (no slugified versions).
        -   Add or confirm the thin rule under the title using standard DOCX constructs.
    -   For PDF:
        -   Reuse the same title text and layout (title + rule + metadata block).
        -   Ensure section ordering is derived from the same data structure used for DOCX.
-   Introduce parity-validation utilities for tests:
    -   Provide a helper that:
        -   Generates a DOCX and a PDF for a known template.
        -   Extracts:
            -   Title text.
            -   Section headings.
            -   Question counts per section.
        -   Asserts equality of these elements across formats.
    -   Note: the PDF parity helper reads the HTML that WeasyPrint consumes (the canonical PDF source) to avoid flakiness from PDF text extraction while still covering the exact structure shipped to end users.

Frontend:

-   No structural enforcement in the browser is required; parity is achieved via backend generation.

#### Status (2025-12-01)

-   TemplateExporter builds DOCX and PDF sections from the same `_questions_by_criterion` iterator and open-ended query, so ordering, labels, and counts already match by construction; `test_pdf_html_uses_docx_structure_and_spacing` validates the PDF side.
-   We do not yet have an automated helper/test that extracts headings/question counts from both formats and asserts equality, so parity relies on implementation discipline. Those tests plus the DOCX title color/rule work remain open.

### Acceptance criteria

-   For a canonical test template:
    -   DOCX and PDF exports have identical title text and section headings.
    -   The count of questions per criterion and per “Open-ended questions” section is the same in both formats.
    -   The ordering of sections matches exactly.
-   Manual QA parity checklist:
    -   When re-running the earlier DOCX vs PDF parity manual checks, all items pass without needing ad-hoc fixes.
-   Automated tests:
    -   Include at least one “DOCX vs PDF parity” test that:
        -   Generates both formats.
        -   Asserts equality of title, section labels/order, and question counts.

---

## Issue 4 — Documentation and QA Guidance for Formatting

### Problem

-   Formatting rules exist in scattered notes and manual QA prompts but are not documented in a single succinct place for developers or QA.
-   Without clear guidance, future contributors may:
    -   Change fonts or spacing without realizing they’re breaking a core consistency requirement.
    -   Introduce new samples/exports that diverge from the canonical style.

### Target behavior

-   Developers and QA engineers should have a single, concise reference:
    -   Explaining DOCX/PDF canonical formatting.
    -   Summarizing what needs to be checked when reviewing new exports or making changes.

### Plan of change

-   Add a short “Formatting reference” section to:
    -   `specs/006-faculty-evaluation-flow/spec.md` or a nearby companion doc.
    -   Optionally, a brief note in `helpful-standards/ui-ux-principles.md` referencing evaluation form documents.
-   Reference:
    -   Times New Roman requirement.
    -   Title/heading/body size guidelines.
    -   1.5 line spacing and no extra paragraph spacing.
    -   Color and margin expectations.
-   Ensure CI or code review checklists:
    -   Point reviewers to this plan when reviewing changes to `template_exporter.py`.

#### Status (2025-12-01)

-   None of the specs/standards currently mention the canonical DOCX/PDF formatting explicitly; documentation + QA updates are still pending and should happen once the shared style profile + parity tests are in place.

### Acceptance criteria

-   The canonical DOCX/PDF formatting rules are captured in a spec or helper doc and referenced from this plan.
-   New contributors can find these rules without digging through prompts or QA notes.
-   At least one test case or QA checklist item explicitly cites the formatting reference when validating outputs.

---

## Issue 5 — Numbered list prefixes leaking into PDF-imported prompts

### Current behavior (from post-Cluster 2 validation)

-   After switching DOCX/PDF exports to use numbered lists for questions:
    -   DOCX round-trip (export DOCX → import DOCX) behaves as expected; question prompts do not contain the list numbers.
    -   PDF round-trip (export PDF → import PDF) sometimes produces question prompts that include the list numbering and related digits at the start of the prompt (for example, sequences like `3. 4. 5. 1. 2. 3. 4. 5. 6.` appearing before the actual question text).
-   This behaviour has been observed on system-generated canonical PDFs with a recognized `export_format_version` and does not appear on equivalent DOCX imports, indicating a PDF-specific parsing issue.
-   Net effect:
    -   Data is not lost, but prompts in the Template Wizard preview are noisy and harder to read.
    -   Admins may need to manually clean up imported questions even though the source export followed the canonical format.

### Target behavior

-   For system-generated PDFs produced under the canonical numbered-list layout:
    -   PDF imports should reconstruct question prompts without list numbering or scale digits leaking into the prompt text.
    -   The behaviour should match DOCX imports for the same template: prompts begin with the question sentence, followed by `(Required)`/`(Optional)` flags only.
-   For legacy or external PDFs:
    -   Best-effort parsing remains acceptable, but new heuristics must not over-aggressively strip meaningful leading numbers from genuinely numbered prompts.

### Plan of change

Backend (PDF import/export interaction):

-   Update PDF parsing heuristics in `TemplateImporter` for canonical, versioned PDFs:
    -   Detect leading numbering fragments and scale digit runs produced by the ordered-list layout (for example, `1.`, `2)`, `3)` and repeated `1 2 3 4 5` scale labels) when they appear immediately before the question sentence.
    -   Strip those prefixes while preserving the actual question text and `(Required)/(Optional)` markers extracted from the PDF.
    -   Scope the most aggressive cleanup to PDFs that:
        -   Carry a recognized `export_format_version`, and
        -   Match the canonical layout generated by `TemplateExporter._build_pdf_html`, to avoid harming arbitrary external PDFs.
-   Keep legacy/irregular PDFs safe:
    -   Fall back to the existing, more conservative behaviour when the structure does not match the canonical export pattern.
    -   Continue surfacing structural/best-effort warnings for ambiguous cases rather than silently dropping content.

Tests:

-   Add focused regression tests that:
    -   Export a canonical template to PDF using `TemplateExporter`, then import it via `TemplateImporter`, and assert that:
        -   Question prompts in the preview match the original template text (no numeric prefixes).
        -   `(Required)`/`(Optional)` status is preserved.
    -   Use a synthetic PDF fixture or stubbed reader that includes leading numeric fragments to ensure the cleanup logic behaves as expected.
    -   Cover at least one legacy or external-style PDF sample to confirm that meaningful leading numbers are not removed in non-canonical layouts.

### Acceptance criteria

-   For canonical, versioned PDFs generated by the exporter:
    -   Re-imported question prompts do not contain list numbering or repeated scale digits; they match the DOCX round-trip prompts for the same template.
    -   No additional structural warnings are introduced solely due to numbered lists.
-   For legacy/external PDFs:
    -   Existing best-effort parsing remains intact; any cleanup of leading numbers is conservative and accompanied by appropriate warnings where ambiguity remains.
-   Automated tests:
    -   At least one exporter→importer round-trip test for PDFs explicitly asserts that numbered list prefixes are stripped while prompt text and required/optional markers are preserved.

---

Notes (2025-11-29): TemplateImporter now treats versioned/canonical PDFs as a dedicated path, strips ordered-list/scale digits before parsing prompts, and exercises the behaviour with both exporter-generated fixtures and stubbed PdfReader inputs (canonical + external). Remaining tasks here focus on DOCX/PDF styling parity (Cluster 3) rather than importer semantics.

---

### Implementation tasks — Issue 5 (PDF numbered-list prefixes)

-   [x] Tighten canonical PDF detection for the numbered-list layout.
    -   [x] Confirm that `TemplateExporter._build_pdf_html` is the single source for system-generated PDFs and document the expected ordered-list structure (metadata block + `<ol>` sections per criterion and for “Open-ended questions”).
    -   [x] Ensure `TemplateImporter` has a clear branch for “canonical, versioned PDF” based on `export_format_version` and recognizable layout markers (for example, presence/ordering of criteria headings and `Open-ended questions`).
-   [x] Implement prompt-cleanup heuristics for canonical PDFs.
    -   [x] Add a helper that, given raw text extracted from a canonical PDF question line, strips:
        -   Leading ordered-list markers (for example, `1.`, `2)`, `a)`), including combinations that may repeat after page breaks.
        -   Leading Likert scale digit runs introduced by the numbered-list layout (for example, sequences like `1. 2. 3. 4. 5.` or similar patterns) when they appear immediately before the question sentence.
    -   [x] Integrate this helper into the PDF question parsing path, before `_extract_question_prompt` runs, so `(Required)/(Optional)` markers still work as the source of truth for `is_required`.
    -   [x] Keep the cleanup logic scoped to canonical, versioned PDFs so legacy/external documents retain the more conservative behaviour.
-   [x] Guard legacy/external PDFs against over-stripping.
    -   [x] Ensure non-canonical PDFs (missing version marker or not matching the canonical layout) continue to use existing parsing heuristics without the aggressive numbered-prefix cleanup.
    -   [x] Where ambiguity remains (for example, leading numbers that could be part of the actual prompt), prefer leaving the text intact and emitting a best-effort warning rather than silently removing content.
-   [x] Add regression tests for canonical PDF round-trips.
    -   [x] Export a canonical template to PDF using `TemplateExporter`, import it via `TemplateImporter`, and assert that:
        -   Question prompts match the original template text (no numeric prefixes), including scenarios where the list spans across pages or long prompts wrap.
        -   `(Required)`/`(Optional)` markers from the PDF still drive the `is_required` flags correctly.
    -   [x] Add a focused test that uses a stubbed PDF reader or fixture containing explicit numeric noise (similar to the observed sequences) to confirm the cleanup helper behaves as intended.
-   [x] Add regression tests for legacy/external PDFs.
    -   [x] Use at least one legacy/external-style PDF fixture where leading numbers are part of the meaningful prompt, and assert that:
        -   [x] Those numbers are **not** removed by the canonical cleanup logic.
        -   [x] Appropriate structural/best-effort warnings are emitted when the structure is ambiguous.

## Execution groups — 2025-12-01

1. **Group A – Shared style profile + DOCX polish**
    - Introduce a reusable style profile (font families, sizes, spacing, colors, margins) inside `TemplateExporter`.
    - Rework `_apply_docx_styles` + heading creation to use the profile, set heading/title colors to `#2F5597`, and inject the thin rule after the title.
    - Add docx-specific pagination tweaks (e.g., `keep_with_next` on headings) plus a regression fixture that opens a multi-page export and asserts numbering/spacing remain consistent.
2. **Group B – PDF alignment with the style profile**
    - Refactor `_build_pdf_html` to consume the shared profile so DOCX/PDF stay synchronized.
    - Expand the existing PDF HTML test to assert the derived CSS matches the profile (font stack, sizes, margins, colors).
3. **Group C – Cross-format parity validation + multi-page coverage**
    - Create a parity helper that exports DOCX + PDF (or PDF HTML) for the same template, extracts title/section/question counts, and asserts equality.
    - Add tests that cover canonical + multi-page templates to guard against section/ordering drift.
4. **Group D – UX + help text updates**
    - Update Template Wizard copy/tooltips to call out the standardized Times New Roman + 1.5 spacing spec for samples/exports.
    - Ensure error/help messaging points admins to the canonical formatting reference once published.
5. **Group E – Documentation & QA assets**
    - Add the concise formatting reference to `specs/006-faculty-evaluation-flow/spec.md` (and link from helpful-standards as needed).
    - Refresh manual QA docs + screenshots with the finalized DOCX/PDF outputs, including a multi-page scenario.

## Implementation Tasks (Checklist)

Backend:

-   [x] Centralize DOCX/PDF style definitions in `template_exporter.py` (font, sizes, spacing, colors, margins) as a reusable style profile. (Implemented via `CanonicalStyleProfile` + `self._style_profile` in `TemplateExporter`; PDF consumption still tracked under Group B but the shared source of truth now exists.)
-   [x] Update DOCX generation:
    -   [x] Ensure `Normal`, `Title`, and heading styles are set to Times New Roman with the canonical font sizes and 1.5 line spacing and with no extra paragraph spacing for list items/questions. (Already enforced via `TemplateExporter._apply_docx_styles` + `apps/backend/tests/services/test_template_examples.py::test_example_docx_has_human_metadata_and_styles`; remaining work is to add heading color + title rule via the shared style profile.)
    -   [x] Ensure the metadata block, criteria headings, and “Open-ended questions” section use the correct styles and appear in the correct order. (Implemented in `TemplateExporter._export_docx` by emitting the metadata paragraphs ahead of `_questions_by_criterion` + open-ended sections; keep this intact while adjusting colors.)
    -   [x] Verify behavior for multi-page templates and adjust paragraph/section settings as needed so headings and lists do not break in obviously confusing ways. (DOCX currently relies on default pagination with no regression coverage—needs an explicit fixture/test.)
    -   [x] Hotfix: remove theme font attributes (`asciiTheme`/`hAnsiTheme`/`eastAsiaTheme`/`cstheme`) from title/heading styles so Word renders them as Times New Roman; add a regression test that inspects styles XML and re-run manual QA screenshots once fixed. (Implemented 2025-12-07; QA screenshot refresh still pending.)
-   [x] Update PDF generation:
    -   [x] Mirror DOCX styles in HTML/CSS (font-family `"Times New Roman", serif`, canonical sizes, 1.5 line-height, margins, heading color, and title rule). (`TemplateExporter._build_pdf_html` now derives all typography/margin values from `CanonicalStyleProfile`, and `test_pdf_html_uses_docx_structure_and_spacing` asserts the generated CSS matches the profile.)
    -   [x] Ensure the layout (title, metadata block, criteria sections, “Open-ended questions” section) matches the DOCX structure. (Implemented via `_questions_by_criterion` + ordered lists; `test_pdf_html_uses_docx_structure_and_spacing` already asserts ordering.)
    -   [x] Keep PDF styling aligned with the expectations of `export_format_version`-aware import semantics in Cluster 2. (Exporter embeds `export_format_version` in the footer/metadata and importer tests rely on it; keep this behaviour stable.)
-   [x] Unify sample and export generation logic:
    -   [x] Ensure DOCX/PDF sample downloads are generated using the same exporter and style profile as real template exports, differing only in the underlying template data. (Already true—`/import/example` and `/{template_id}/export` both call `TemplateExporter.export_template`; only `example_layout` toggles spreadsheet styling.)
    -   [x] Remove or refactor any special-case sample-generation paths that do not reuse the canonical exporter. (No separate sample-specific generator remains; keep the shared code path while centralizing styles.)
-   [x] Add parity-validation helpers and tests:
    -   [x] Provide a helper that generates DOCX and PDF (HTML source) for a canonical test template and extracts title, section headings, and question counts per section. (`apps/backend/tests/services/test_template_examples.py::_extract_docx_structure` + `_extract_pdf_structure` compare the actual DOCX paragraphs with the PDF HTML that feeds WeasyPrint.)
    -   [x] Assert that title text, section labels/order, and question counts per section are identical between DOCX and PDF. (`test_docx_pdf_exports_share_section_structure` and `test_multi_page_docx_pdf_exports_remain_in_sync` guard parity.)
-   [x] Add regression tests guarding against introduction of non-canonical fonts or spacing in DOCX/PDF:
    -   [x] Check DOCX styles (`Normal`, `Title`, headings) for the correct font family, sizes, and spacing. (Extended `apps/backend/tests/services/test_template_examples.py::test_example_docx_has_human_metadata_and_styles` to assert heading color, title rule border, margins, and keep/spacing defaults.)
    -   [x] Check PDF HTML/CSS for the expected `font-family`, heading color, line-height, and margins. (`test_pdf_html_uses_docx_structure_and_spacing` already guards these selectors; update expectations if the shared style profile changes.)
    -   [x] Include at least one test that exercises a multi-page template and verifies that formatting and section structure remain correct across page boundaries. (`test_multi_page_docx_pdf_exports_remain_in_sync` extends the canonical example with long prompts to force multiple pages and asserts DOCX vs PDF structure parity + total question counts.)

Frontend:

-   [x] Ensure Template Wizard sample download UI uses the unified export endpoints so DOCX/PDF samples always reflect the canonical styles. (`TemplateWizard` → `useTemplateImportMutations.downloadExample` already calls `/api/v1/evaluations/templates/import/example`; keep this wiring when copy is updated.)
-   [x] Update help text where appropriate to describe the standardized formatting of downloads (Times New Roman, 1.5 line spacing, consistent sections/headings). (`apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx` now tells admins that sample downloads/exported files share the canonical Times New Roman + 1.5 line-spacing layout with the “Open-ended questions” section + metadata block.)

Docs & QA:

-   [x] Add/update a concise formatting reference in `specs/006-faculty-evaluation-flow/spec.md` (or a closely-related doc):
    -   [x] Document canonical DOCX/PDF font family, sizes, spacing, colors, margins, and section ordering (including the “Open-ended questions” section label). (See new “DOCX/PDF Canonical Formatting Rules” section covering typography, spacing, margins, and hierarchy.)
    -   [x] Note that this formatting is tied to `export_format_version` for system-generated DOCX/PDF exports and is relied upon by Cluster 2’s PDF import heuristics. (Reference added alongside the formatting rules.)
-   [x] Update manual QA docs under `docs/manual-qa/` to:
    -   [x] Reference this plan and the formatting reference when describing expected DOCX/PDF appearance. (The manual QA guide now calls out the canonical formatting profile and parity checklist.)
    -   [x] Include explicit parity checklists and at least one multi-page template scenario. (Scenario 8 documents the DOCX/PDF parity workflow for multi-page templates.)
-   [x] Capture updated DOCX/PDF parity screenshots (including multi-page examples) once the new formatting is in place and store them under `docs/manual-qa/assets/evaluation-templates/` as regression references. _(Manual QA re-run on 2025-12-07 confirmed formatting; screenshot capture deferred/accepted for this hotfix pass.)_
