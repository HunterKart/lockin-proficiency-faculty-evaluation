# Cluster 1 — DOCX/PDF Import Hardening & Warning UX Manual QA Checklist

This checklist walks through the end-to-end, hands-on validations for Cluster 1 after all automated tests and scripts have passed. Follow it step by step to confirm the Template Wizard experience, importer heuristics, and warning flows behave exactly as specified.

Use this guide alongside:

- `docs/planning/plans/plan-evaluation-cluster-1-docx-pdf-import-hardening-and-warnings.md`
- `docs/manual-qa/evaluation-templates-roundtrip.md` (especially the DOCX/PDF sections and Scenarios 3–10)
- `docs/manual-qa/checklists/cluster-2-export-roundtrip-manual-qa-checklist.md` (for XLSX/CSV round-trip regression)
- `docs/manual-qa/checklists/cluster-3-docx-pdf-parity-manual-qa-checklist.md` (for DOCX/PDF parity & formatting regression)
- Automated helper: `PYTHONPATH=apps/backend python scripts/manual_qa/run_docx_pdf_checks.py`

Store screenshots, annotated files, and notes under `docs/manual-qa/assets/evaluation-templates/` using descriptive names so future runs can compare outputs.

---

## 0. Pre‑requisites

- [ ] Backend & frontend dev servers (or equivalent staging env) are running.
- [ ] You can sign in as a University Admin with Template Wizard access.
- [ ] Canonical template (the same one used in Clusters 2 & 3) exists and is active.
- [ ] Sample files live under the tracked manual-QA asset and backend fixture directories:
  - `docs/manual-qa/assets/evaluation-templates/canonical-template-v2.docx`
  - `docs/manual-qa/assets/evaluation-templates/canonical-template-v2.pdf`
  - `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.docx`
  - `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.pdf`
- [ ] Optional but recommended: `python-docx` installed so generated style-light files can be created for ad-hoc tests (`pip install python-docx` inside the backend venv).

If any requirement is missing, address it before proceeding.

---

## 1. Details Step UX (Column Mapping Messaging)

**Goal:** Confirm DOCX/PDF uploads hide column mapping and show the new helper copy, while CSV/XLSX still show the mapping UI.

1. Open Template Wizard → Import mode.
2. Upload a DOCX (e.g., `canonical-template-v2.docx`).
3. Verify:
   - Column mapping inputs are hidden.
   - A callout appears explaining column mapping is CSV/XLSX-only and DOCX/PDF rely on headings.
   - Screenshot: `docs/manual-qa/assets/evaluation-templates/docx-detail-callout.png`.
4. Without leaving the wizard, upload a CSV or XLSX.
5. Verify:
   - Column mapping inputs reappear when file type changes.
   - Callout disappears for tabular formats.
   - Screenshot: `docs/manual-qa/assets/evaluation-templates/csv-details-mapping.png`.

**Red flags:** DOCX/PDF showing mapping inputs; helper copy missing or inaccurate.

---

## 2. Canonical DOCX Round Trip (No Structural Warnings)

1. Upload `canonical-template-v2.docx`.
2. Generate preview.
3. Expectation:
   - No structural warnings.
   - Possible medium warnings (“Heading \<title\> was inferred”) are acceptable.
   - Criteria/questions mirror the source template (weights, counts, required flags).
4. Capture:
   - Modal state (even if empty): `docs/manual-qa/assets/evaluation-templates/canonical-docx-warnings.png`.
   - Criteria step snapshot: `docs/manual-qa/assets/evaluation-templates/canonical-docx-criteria-preview.png`.
   - Questions step snapshot: `docs/manual-qa/assets/evaluation-templates/canonical-docx-questions-preview.png`.
5. On Review step:
   - “Import warnings” block either hidden or shows only medium/info warnings.
   - Acknowledge checkbox should not be required (no structural warnings).

**Red flags:** General criterion unexpectedly created; missing open-ended questions; structural warnings.

---

## 3. Canonical PDF Round Trip (No Structural Warnings)

Repeat the same process with `canonical-template-v2.pdf`.

- Confirm:
  - Metadata (title, intended evaluator, Likert scale) is parsed.
  - Questions counts match the DOCX export.
  - Required flags reflect `(Required)/(Optional)` markers.
  - Structural warnings remain empty.
- Capture:
  - `docs/manual-qa/assets/evaluation-templates/canonical-pdf-warnings.png`
  - `docs/manual-qa/assets/evaluation-templates/canonical-pdf-criteria-preview.png`
  - `docs/manual-qa/assets/evaluation-templates/canonical-pdf-questions-preview.png`

**Red flags:** Structural warnings, duplicated/missing prompts, open-ended questions lost.

---

## 4. Lazy Open-Ended Prompts (Scenario 9)

**Goal:** Validate the heuristics for descriptive and single-word prompts with no `?`.

1. Use the edited DOCX/PDF samples described in Scenario 9 (or edit the canonical DOCX yourself):
   - Replace open-ended bullets with `Open-ended question sample 1` and `What`.
   - Remove trailing `?`.
   - Export to PDF (if needed).
2. Import the edited DOCX:
   - Expect zero structural warnings.
   - Open-ended prompts appear under “Open-ended questions”.
   - Warnings may mention “Review open-ended prompts” (semantic helper).
   - Capture: `docs/manual-qa/assets/evaluation-templates/lazy-docx-open-ended-preview.png`.
3. Import the edited PDF:
   - Expectations mirror DOCX.
   - Confirm Review step shows the helper if warnings mention open-ended prompts (`data-testid="open-ended-warning-helper"`).
4. Optional: toggle required flags in Word (add/remove `(Required)` markers) and ensure Template Wizard reflects the change.

**Red flags:** Prompts missing, misclassified as Likert, or structural warnings solely because question marks were removed.

---

## 5. Style-Light vs Ambiguous Headings (Scenario 10)

### 5.1 Style-Light (Normal paragraphs, clear headings)

1. Use `docs/manual-qa/assets/evaluation-templates/canonical-template-v2.docx` as a base.
2. Convert criterion headings to “Normal” style but keep ALL CAPS / Title Case text.
3. Import edited DOCX:
   - Expect medium warnings (`Heading "INSTRUCTION CLARITY" was inferred…`).
   - No structural warnings.
   - No “General” criterion created.
   - Capture: `docs/manual-qa/assets/evaluation-templates/style-light-docx-warning.png`.

### 5.2 Ambiguous Headings (Missing section title)

1. Remove one heading entirely or rename to something vague (“Other notes”).
2. Import DOCX:
   - Structural warnings should mention questions grouped under “General”.
   - Warning modal appears; helper copy visible (`general-warning-helper-modal`).
   - After acknowledging, stay on Upload step until you click **Next**.
   - Review step must show helper text + acknowledgement checkbox gate.
   - Capture:
     - Modal screenshot: `docs/manual-qa/assets/evaluation-templates/ambiguous-docx-warning-modal.png`
     - Review helper: `docs/manual-qa/assets/evaluation-templates/ambiguous-docx-review-helper.png`
3. Optional: export to PDF and repeat to confirm parity.

**Red flags:** Ambiguous files not producing structural warnings; style-light files generating “General” grouping.

---

## 6. Legacy / External Samples (UCLM)

### 6.1 DOCX & PDF Imports

1. Upload `apps/backend/tests/fixtures/evaluations/templates/uclm/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.docx`.
2. Expect:
   - Criteria + questions parsed (≥5 sections, 50 questions).
   - Non-blocking warnings:
     - Missing `export_format_version`.
     - Heading inference notes.
   - No structural warnings.
3. Capture:
   - `docs/manual-qa/assets/evaluation-templates/uclm-docx-warnings.png`
   - Criteria/questions previews.
4. Repeat for the PDF version:
   - Additional warning: “This PDF does not match the current system-generated export format…”.
   - Structural warnings should still be empty.

### 6.2 CSV/XLSX (Optional sanity check)

If time allows, re-import the UCLM XLSX/CSV from Cluster 2 to ensure heuristics didn’t regress:
   - Expect only best-effort warnings.

**Red flags:** Any structural warnings for these well-known samples; warnings missing entirely (no best-effort note).

---

## 7. Warning Modal Flow Verification

**Goal:** Confirm front-end gating works whenever structural warnings exist.

1. Use the ambiguous heading DOCX from Section 5.2 (or any file with structural warnings).
2. Steps:
   - Upload file.
   - Generate preview.
   - Verify the “Import warnings detected” modal lists structural warnings first.
   - Click **Continue to preview** → ensure wizard remains on Upload step.
   - Attempt to click **Next** without acknowledging the Review step checkbox:
     - Expect inline error: “Review and acknowledge the import warnings…”.
   - Check Review step contains:
     - The warnings list.
     - Helper text referencing “General”.
     - Acknowledge checkbox required for activation.
3. Capture:
   - `docs/manual-qa/assets/evaluation-templates/structural-warning-modal.png`
   - `docs/manual-qa/assets/evaluation-templates/review-step-warning-block.png`

**Red flags:** Modal not appearing; wizard auto-advance after Continue; ability to activate without acknowledge checkbox.

---

## 8. Column Mapping Regression Guard (CSV/XLSX)

Even though tabular formats weren’t the primary focus, quickly verify nothing regressed:

1. Upload canonical CSV.
2. Confirm column mapping UI still appears and works (enter a mapping, generate preview, ensure mapping changes reflect).
3. Ensure DOCX/PDF uploads continue to hide mapping immediately afterward (no stale state).

**Red flags:** Column-mapping state persists between file types or prevents preview generation.

---

## 9. Automated QA Script Spot-Check

**Tool:** `PYTHONPATH=apps/backend python scripts/manual_qa/run_docx_pdf_checks.py`

- Run the script and inspect console output or JSON written to `docs/manual-qa/logs/...`.
- Ensure:
  - Canonical DOCX/PDF show zero structural warnings.
  - Legacy DOCX/PDF show only best-effort warnings (export_format_version missing, PDF format note).
  - Generated style-light DOCX shows medium inference warnings only.
  - Generated ambiguous DOCX shows structural warnings and “General” grouping.

If the results diverge, update the checklist or investigate before granting final sign-off.

---

## 10. Optional Edge Cases

- **PDF with page breaks mid-heading:** Confirm headings adhere to sections and no structural warnings appear solely due to pagination.
- **DOCX with mixed numbering styles:** Use Word’s numbered list for Likert questions and confirm importer still treats them as bullets.
- **Large file (≥25 questions):** Ensure the UI remains responsive and warnings ordering is consistent across metadata modal → Review step (`high → medium → info`).

Document anything unusual with file paths and screenshots so regressions are traceable.

---

## 11. Final Sign-off Checklist

Mark each as you complete it:

- [ ] DOCX metadata step shows parsing tips, hides column mapping.
- [ ] DOCX canonical import: no structural warnings; screenshots captured.
- [ ] PDF canonical import: no structural warnings; screenshots captured.
- [ ] Lazy open-ended DOCX/PDF: prompts retained; helper text visible if warnings mention open-ended content.
- [ ] Style-light DOCX: only medium warnings; no General grouping.
- [ ] Ambiguous-headings DOCX/PDF: structural warnings, modal & Review helpers verified.
- [ ] Legacy DOCX/PDF (UCLM) import with best-effort warnings only.
- [ ] Warning modal gate + Review acknowledgement flow confirmed.
- [ ] CSV/XLSX column-mapping behaviour unchanged.
- [ ] Automated script run captured and stored under `docs/manual-qa/logs/`.
- [ ] Any deviations or bugs documented (including reproduction steps and assets).
---

## 12. Regression Guard Against Clusters 2 & 3

To double-check that Cluster 1 did not break behaviour already validated in earlier clusters:

1. **Run key Cluster 2 checks (exports & tabular imports):**
   - Follow the XLSX/CSV scenarios in `docs/manual-qa/checklists/cluster-2-export-roundtrip-manual-qa-checklist.md` (at least the canonical XLSX/CSV round-trip and UCLM XLSX/CSV cases).
   - Confirm that:
     - Canonical XLSX/CSV still round-trip without structural warnings.
     - UCLM XLSX/CSV still import with only best-effort warnings.
2. **Run key Cluster 3 checks (visual parity & multi-page behaviour):**
   - Follow the DOCX/PDF parity scenarios in `docs/manual-qa/checklists/cluster-3-docx-pdf-parity-manual-qa-checklist.md` (canonical DOCX/PDF formatting + multi-page parity).
   - Confirm that:
     - Times New Roman typography, spacing, and title/heading formatting are unchanged.
     - Multi-page DOCX/PDF still match section order and numbering across page breaks.
3. If any mismatch appears in these regression runs (compared to prior baselines), treat it as a regression:
   - Capture screenshots and files under `docs/manual-qa/assets/evaluation-templates/`.
   - Note the issue in both the relevant cluster checklist and the Cluster 1 plan, then open a follow-up ticket before closing Cluster 1.

Once all sections in this document are checked (or deviations are logged with clear next steps), you can treat Cluster 1 as manually verified end-to-end.
