Now that we’ve finished the planning and proper breakdown of the required implementations and adjustments for the evaluation flows, and after a strict review of all four clusters, I confirm that the plans are sound and align with my intentions. I authorize you to proceed in focused implementation mode starting with this cluster.

Use the following document as the primary execution plan and living source of truth for this run:

-   `docs/feature-specs-temp/plans/plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md`

Treat `AGENTS.md`, `.specify/memory/constitution.md`, `README.md`, and the files under `helpful-standards/` as authoritative for style, architecture, UX, and workflow. Follow existing patterns in this repository and keep changes minimal, coherent, and well‑tested.

For cross‑cluster context, this cluster is closely related to:

-   Cluster 1 — `docs/feature-specs-temp/plans/plan-evaluation-cluster-1-docx-pdf-import-hardening-and-warnings.md`
-   Cluster 2 — `docs/feature-specs-temp/plans/plan-evaluation-cluster-2-template-export-roundtrip-consistency.md`
-   Cluster 4 — `docs/feature-specs-temp/plans/plan-evaluation-cluster-4-assignment-reuse-scheduling-and-versioning.md`

---

## Critical First Step: Avoid Re‑Implementing Cluster 2

Before making any code or structural changes for Cluster 3, your first and highest‑priority task is to perform a careful overlap analysis between Cluster 2 and Cluster 3 so that you do not re‑implement work that is already complete.

1. Read and internalize both plan docs:

    - `docs/feature-specs-temp/plans/plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md`
    - `docs/feature-specs-temp/plans/plan-evaluation-cluster-2-template-export-roundtrip-consistency.md`

2. Using these plan docs together with the current codebase and tests, determine for each relevant Cluster 3 task (especially those touching exports, round‑trips, and canonical formats) whether it is:

    - **Already satisfied** by Cluster 2 implementations.
    - **Partially satisfied**, requiring only incremental changes or extensions.
    - **Net‑new**, with no meaningful overlap with Cluster 2.

3. Reflect your findings back into the Cluster 3 plan document _before_ implementing anything:
    - Update `docs/feature-specs-temp/plans/plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md` so that:
        - Items fully handled by Cluster 2 work are clearly annotated and, where appropriate, moved from `[ ]` to `[x]` with a brief note (for example, “Handled via Cluster 2 implementation in <area>”).
        - Items that need only incremental adjustments are clarified or split (for example, one part marked already satisfied and a second part describing the additional Cluster 3‑specific work).
        - Remaining net‑new tasks are clearly visible and non‑redundant.
    - Use conservative, well‑reasoned inference from the code, tests, and plans to decide whether something is already covered; only pause for clarification if there is a genuine blocking ambiguity.

Do **not** re‑implement functionality that is already correct under Cluster 2. Treat Cluster 2 as the established baseline for export round‑trip semantics and canonical structures, and build Cluster 3 on top of that baseline.

---

## Execution Approach for Cluster 3 (After Overlap Cleanup)

Once the overlap analysis is complete and the Cluster 3 plan doc has been updated to reflect what is already covered vs. what remains, proceed to implement the **remaining, net‑new or incremental** Cluster 3 work.

From the (now de‑duplicated) Cluster 3 tasks, derive a concrete implementation checklist and group the work into a small number of cohesive task groups. Aim for groups that are logically and technically coherent, for example:

-   **Group A – DOCX structural and semantic parity**  
    Ensure DOCX exports accurately represent the internal template/criteria model (headings, lists, spacing, section hierarchy, labels, etc.) and remain consistent with the export semantics defined and implemented under Cluster 2.

-   **Group B – PDF layout and typography parity**  
    Align PDF outputs with DOCX in terms of content, ordering, hierarchy, margins, fonts, headers/footers, page breaks, and other layout rules, while respecting Cluster 2’s PDF semantics and round‑trip stance.

-   **Group C – Cross‑format parity rules (DOCX/PDF/XLSX/CSV)**  
    Enforce cross‑format invariants (canonical ordering, visibility and inclusion rules for criteria/questions/metadata, consistent naming and labeling) so that all export formats present a coherent, predictable view of the template and evaluation structure, consistent with the canonical schemas and versions defined in Cluster 2.

-   **Group D – UX and formatting‑related flows**  
    Adjust any Template Wizard screens, previews, warnings, or user‑visible formatting controls that relate to DOCX/PDF parity and formatting, ensuring clear guidance and consistent messaging where parity may be limited or degraded.

-   **Group E – Tests and validation**  
    Add or update backend and frontend tests that assert the desired DOCX/PDF parity and formatting behavior, plus any cross‑format invariants, building on the round‑trip and warning tests introduced in Cluster 2.

Respect dependencies when forming and ordering these groups. For example, settle core formatting/parity decisions before writing tests that codify those rules; and ensure PDF behavior remains consistent with the semantics already established for exports and round‑trips in Cluster 2.

You do **not** need to complete the entire plan in a single pass. Work through one cohesive group at a time and keep the plan doc in sync as you go.

---

## Iterative Workflow

For each active task group:

1. **Inspect current implementation**

    - Trace relevant backend code paths (FastAPI endpoints, domain services, export utilities, DOCX/PDF generators, any formatting/templating helpers).
    - Trace relevant frontend flows (Template Wizard, previews, export triggers, formatting‑related options, and warning displays).
    - Cross‑check against the Cluster 3 plan and any notes in the other clusters, especially Cluster 2.

2. **Implement focused changes**

    - Make the minimal, coherent set of backend, frontend, tests, and configuration changes required to satisfy the plan for that group.
    - Keep code aligned with existing patterns in this repo (error handling, logging, DTOs, service boundaries, hooks/components, etc.).
    - If schema changes are needed, add Alembic migrations in line with the project’s migration standards.

3. **Run targeted checks**

    - Run focused backend tests (for example, `backend/tests/api/test_evaluation_templates.py` and any DOCX/PDF or export‑related suites).
    - Run focused frontend tests (for example, `frontend/src/test/evaluations/template-wizard.test.tsx` or other relevant Vitest suites).
    - Run lint and type checks as appropriate, following the guidance in `AGENTS.md` and `helpful-standards/`.

4. **Update the Cluster 3 plan document**
    - In `docs/feature-specs-temp/plans/plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md`:
        - Mark completed checklist items from `[ ]` to `[x]`.
        - Briefly document important implementation decisions, tradeoffs, or deviations, especially where they interact with Cluster 2’s export and round‑trip behavior.
        - Capture any newly discovered follow‑ups, edge cases, or technical debts as notes or additional tasks.

Maintain an internal checklist of completed vs. remaining groups and tasks so that execution stays organized and aligned with cross‑cluster dependencies.

---

## Assumptions and External References

Where the plan or my prior clarifications leave details open:

-   Make conservative, reversible assumptions that:
    -   Fit the existing codebase and UX patterns.
    -   Stay consistent with the decisions and implementations from the other clusters, especially Cluster 2’s export round‑trip semantics and canonical schemas.
    -   Align with `AGENTS.md`, `.specify/memory/constitution.md`, `README.md`, and `helpful-standards/`.
-   Clearly record important assumptions and tradeoffs:
    -   In your final recap for this run.
    -   In the Cluster 3 plan doc where it helps future work.
-   Only ask for further clarification if you encounter a truly blocking ambiguity that cannot be resolved from:
    -   The codebase and tests.
    -   The cluster plans (including Clusters 2 and 3).
    -   The repo‑level guidance documents.

When you need library or framework details, consult up‑to‑date documentation via the configured Context7/context7 MCP integration, and keep all solutions compatible with the project’s pinned versions and existing conventions.

---

## Deliverables and Final Recap

For this run, deliver as much of the (overlap‑adjusted) Cluster 3 plan as is reasonably achievable in cohesive, well‑ordered groups, with:

-   Working code that satisfies the Cluster 3 contracts for DOCX/PDF parity and formatting, while remaining consistent with Cluster 2’s export round‑trip behavior and canonical formats.
-   Updated backend and frontend tests that assert parity, formatting behavior, warning semantics, and key domain rules.
-   Updated plan docs and any required migrations or configuration changes.

At the end of the run, provide a concise summary that:

-   Groups changes by file or area (backend services, export utilities, frontend flows, tests, migrations, docs, etc.).
-   Lists the tests and checks you ran and their results.
-   Calls out remaining TODOs, risks, and open questions.
-   Explicitly notes any assumptions you made, especially where Cluster 3 builds on or slightly adjusts behavior established under Cluster 2.

Begin now by:

1. Reading both:

    - `docs/feature-specs-temp/plans/plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md`
    - `docs/feature-specs-temp/plans/plan-evaluation-cluster-2-template-export-roundtrip-consistency.md`
      in detail, internalizing Cluster 3’s acceptance criteria and its dependencies on Cluster 2’s work.

2. Performing the cross‑cluster overlap analysis (Cluster 2 vs. Cluster 3), updating the Cluster 3 plan doc to mark already‑satisfied and partially‑satisfied tasks, and clarifying the remaining net‑new work.

3. Outlining your cohesive task groups and execution order for the **remaining** Cluster 3 work, then immediately starting implementation of the first group, including code changes, tests, and updates to the Cluster 3 plan doc as you make tangible progress.
