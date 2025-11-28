In a previous series of sessions, we completed the core planning and the first major implementation passes for this feature cluster (Cluster 2 — Export & round-trip import consistency), and successfully aligned canonical round-trips and legacy handling according to the initial plan. We are now starting a fresh session dedicated to implementing the remaining follow-up work identified during manual QA, with the current codebase and updated plan as the baseline state.

With that, I provide my explicit approval for you to proceed with implementing the remaining Cluster 2 follow-up items and tasks. Please switch into focused implementation mode for Cluster 2 until all blocking follow-up work is addressed, before moving on to other clusters.

Use the following documents as the primary execution plan and sources of truth for this run:

-   Main plan: `docs/feature-specs-temp/plans/plan-evaluation-cluster-2-template-export-roundtrip-consistency.md`
-   QA report: `docs/feature-specs-temp/prompts/cluster-2-template-export-roundtrip-consistency-observation-report.md`
-   Manual QA checklist: `temp/cluster-2-export-roundtrip-manual-qa-checklist.md`

Treat `AGENTS.md`, `.specify/memory/constitution.md`, `README.md`, and all files under `helpful-standards/` as authoritative references for style, architecture, testing, and workflow. For cross-cluster context, remember that this cluster is tightly connected to:

-   Cluster 1 — `docs/feature-specs-temp/plans/plan-evaluation-cluster-1-docx-pdf-import-hardening-and-warnings.md`
-   Cluster 3 — `docs/feature-specs-temp/plans/plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md`
-   Cluster 4 — `docs/feature-specs-temp/plans/plan-evaluation-cluster-4-assignment-reuse-scheduling-and-versioning.md`

Earlier Cluster 2 work (already done and pushed) includes:

-   Export format versioning and metadata across XLSX/CSV/DOCX/PDF, with importer-side detection and legacy handling.
-   Canonical XLSX/CSV schemas (three-sheet XLSX: Criteria/Questions/Metadata; CSV metadata section + questions header) and backward-compatible handling of older encodings.
-   DOCX/PDF export semantics and importer behaviour for `(Required)/(Optional)` markers, including handling of long/wrapped questions and human-authored files like the UCLM samples.
-   Template Wizard format guidance and high-level warnings UX for different formats.
-   Backend tests asserting canonical round-trips and basic legacy/external import robustness.
-   Docs & QA alignment for the initial contracts, schemas, and round-trip stance.

For this new implementation run, focus on the **Follow-up from QA (2025-11-27)** section in the Cluster 2 plan, especially the unchecked items under:

-   A. XLSX/CSV metadata readability and column sizing.
-   C. Warning and error UX (Template Wizard), including severity-based modals and Review-step warnings block behaviour.
-   D. Legacy and external PDF handling (long-question splitting and “General” weight policy).
-   E. Invalid question types and keyword-based auto-healing (plus avoidance of spurious “General” grouping).
-   F. Miscellaneous documentation and discoverability improvements.

Treat these follow-up tasks as the single source of truth for what remains blocking versus polish. In particular:

-   Implement the agreed **severity-based warning model**:
    -   Show a warning modal after “Generate Preview” when there are structural warnings or medium/high-severity semantic/best-effort warnings (missing `export_format_version`, legacy/external layout, structural reconstruction issues, parse failures).
    -   Do **not** show modals for benign informational notices (e.g., canonical v2 PDF “best-effort” message alone).
    -   Render the “Import warnings + acknowledgement” block only when warnings exist, and place it at the bottom of the Review step.
    -   Surface fatal inline-only errors (such as “No recognizable rows were found in the uploaded file.”) via prominent modals, in addition to any inline context.

-   Implement the explicit **“General” weight policy** for external PDFs that require auto-creating a General criterion:
    -   Keep all recognised criteria weights exactly as parsed.
    -   Compute `S` = sum of recognised weights.
    -   If `S < 100`, assign `General` weight `100 − S` and emit a semantic/normalization warning.
    -   If `S == 100`, assign `General` weight `0` and warn that General was added with 0% and needs review.
    -   If `S > 100`, assign `General` weight `0` and emit a high-severity warning that source weights exceed 100% and must be manually adjusted.

-   Implement **keyword-based auto-healing** for invalid `question_type` values in tabular formats:
    -   Values containing “likert” → treat as Likert.
    -   Values containing “open_ended” / “open-ended” → treat as open-ended.
    -   Only fall back to a default when no known keyword is present.
    -   Always emit a semantic warning describing each auto-heal (e.g., `question_type "freeform-likert" auto-healed to "likert".`).
    -   Ensure such invalid-but-recognisable types do **not** trigger spurious “General” grouping when `criterion_label` / `criterion_code` is present.

-   Improve XLSX/CSV metadata readability:
    -   Add an `exported_at_human` metadata row alongside the precise ISO 8601 `exported_at` value, using a human-readable format that includes the IANA timezone name (e.g., `Nov 27, 2025 2:44 PM (Asia/Manila)`).
    -   Adjust XLSX column width sizing so long `question_text` and `placeholder` content is reasonably readable on first open.
    -   Ensure CSV metadata follows the same `exported_at` / `exported_at_human` convention.

-   Update documentation and discoverability:
    -   Add a short note in the spec explaining how `export_format_version` is embedded in DOCX (core properties) and PDF (footer/metadata), and that this is expected behaviour.
    -   Ensure the Cluster 2 plan links explicitly to the QA report so auditors can see how manual QA maps to follow-up work.

When implementing these items:

-   Treat the “Follow-up from QA” section in the Cluster 2 plan as authoritative for scope and rationale.
-   For DOCX/PDF list formatting (switching bullets to numbered lists), treat those tasks as **non-blocking for Cluster 2** and primary responsibilities for Cluster 3. Keep them in mind but do not block Cluster 2 execution on them.
-   Use context7 / Context7 MCP to fetch up-to-date documentation for:
    -   Spreadsheet/CSV libraries used in the exporter (column sizing, date formatting).
    -   Document-generation libraries (DOCX/PDF for later Cluster 3 work).
    -   Front-end frameworks and UI libraries involved in the Template Wizard’s modal and step layout behaviour.

Work iteratively, in cohesive groups:

1. Read and internalize:
    -   `docs/feature-specs-temp/plans/plan-evaluation-cluster-2-template-export-roundtrip-consistency.md` (especially “Follow-up from QA (2025-11-27)”).
    -   `docs/feature-specs-temp/prompts/cluster-2-template-export-roundtrip-consistency-observation-report.md`.
2. Derive and outline your next cohesive task groups and execution order, for example:
    -   Group 1: Warning severity, modals, and Review-step warnings block (front-end + tests).
    -   Group 2: Legacy/external PDF fixes (long-question splitting + General weight policy + tests).
    -   Group 3: Auto-healing for invalid question types and prevention of spurious General grouping (backend + tests).
    -   Group 4: XLSX/CSV metadata readability (exported_at/exported_at_human, column widths).
    -   Group 5: Documentation updates and discoverability (spec notes, links to QA).
3. For the active group:
    -   Inspect the current implementation and tests in detail.
    -   Implement or adjust backend, frontend, tests, and plan-doc notes as required to satisfy the plan for that group, keeping changes minimal, focused, and consistent with existing patterns.
    -   Run targeted checks/tests:
        -   Backend pytest modules (e.g., `backend/tests/services/test_template_importer.py`, `backend/tests/services/test_template_examples.py`).
        -   Frontend Vitest suites (e.g., `frontend/src/test/evaluations/template-wizard.test.tsx`).
        -   Lint and type checks (`make lint`, `make typecheck`), following AGENTS.md and helpful-standards.
4. After completing each group:
    -   Update the Cluster 2 plan:
        -   Mark completed follow-up tasks from `[ ]` to `[x]`.
        -   Add short notes under “Notes (2025-11-23/24)” or a new dated note summarizing key decisions, tradeoffs, or deviations.
    -   If new follow-ups emerge, capture them as additional tasks under the relevant subsection in “Follow-up from QA”.

Where the plan or QA clarifications still leave details open during implementation, make conservative, reversible assumptions that are consistent with:

-   The codebase and existing patterns.
-   The Cluster 2/3/4 plans.
-   AGENTS.md, the constitution, README, and helpful-standards.

Record any assumptions and notable tradeoffs in your final recap and, where useful, in the plan doc itself. Only pause to ask for further clarification if you encounter a truly blocking ambiguity that cannot be resolved via reasonable inference.

Your deliverable for this run is to close out the blocking follow-up items in the Cluster 2 plan, with:

-   Working code that adheres to the agreed contracts, warning severity model, and canonical formats.
-   Updated backend and frontend tests that assert:
    -   Round-trip behaviour (canonical and legacy).
    -   Warning semantics and modal behaviour (by severity).
    -   The “General” weight policy and auto-healing logic for invalid question types.
-   Updated plan docs/spec notes that accurately reflect the implemented behaviour and QA outcomes.

End the run with:

-   A concise summary of changes, grouped by file/area.
-   A list of tests/checks run and their results.
-   A brief note on any remaining non-blocking follow-ups (for example, DOCX/PDF list formatting to be handled in Cluster 3).

