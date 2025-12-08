Now that we’ve finished the planning and proper breakdown of the required implementations and adjustments for the evaluation flows—and have already delivered Clusters 2 and 3—I confirm the plans are sound and aligned with my intentions. I authorize you to proceed in focused implementation mode starting with this cluster.

Use the following document as the primary execution plan and living source of truth for this run. It already encodes overlap resolution with Clusters 2 and 3 via milestone-based tasks and `(verify)` / `(extend)` tags:

-   `docs/feature-specs-temp/plans/plan-evaluation-cluster-1-docx-pdf-import-hardening-and-warnings.md`

Treat `AGENTS.md`, `.specify/memory/constitution.md`, `README.md`, and the files under `helpful-standards/` as authoritative for style, architecture, UX, and workflow. Follow existing patterns in this repository and keep changes minimal, coherent, and well-tested.

For cross-cluster context, this cluster is closely related to:

-   Cluster 2 — `docs/feature-specs-temp/plans/plan-evaluation-cluster-2-template-export-roundtrip-consistency.md` (completed)
-   Cluster 3 — `docs/feature-specs-temp/plans/plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md` (completed)
-   Cluster 4 — `docs/feature-specs-temp/plans/plan-evaluation-cluster-4-assignment-reuse-scheduling-and-versioning.md`

---

## Critical First Step: Avoid Re-Implementing Completed Work

Before making any code or structural changes for Cluster 1, align yourself with the reconciled Cluster 1 plan and the completed Clusters 2 and 3 so you do not redo completed work.

1. Read and internalize:
    - `docs/feature-specs-temp/plans/plan-evaluation-cluster-1-docx-pdf-import-hardening-and-warnings.md` (including its Milestones 1–4 and `(verify)` / `(extend)` tags).
    - `docs/feature-specs-temp/plans/plan-evaluation-cluster-2-template-export-roundtrip-consistency.md`.
    - `docs/feature-specs-temp/plans/plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md`.
2. Using these plans plus the current codebase and tests, interpret each Cluster 1 checklist item in terms of its tag:
    - `(verify)`: confirm existing behavior from Clusters 2 and 3 is still correct; do **not** re-implement it.
    - `(extend)`: implement new or refined behavior/tests described in Cluster 1 on top of the established baseline.
    - `(verify→extend)`: first confirm current behavior matches expectations, then apply the minimal additional logic/tests required by Cluster 1.
3. Treat the Cluster 1 milestones as the authoritative execution map:
    - Do **not** broadly re-split or rewrite the checklist unless you discover a genuine specification gap or inconsistency.
    - When closing tasks, mark them `[x]` in the Cluster 1 plan with concise notes that reference the relevant milestone and issue.

Do **not** re-implement functionality that is already correct under Clusters 2 or 3; treat them as the established baseline for export consistency, DOCX/PDF parity, and warning taxonomy.

---

## Execution Approach for Cluster 1 (Using Milestones 1–4)

Using the reconciled Cluster 1 plan and its milestone-based checklist, proceed to implement the **net-new or incremental** Cluster 1 work. Group tasks into cohesive sets, for example (these roughly map to Milestones 1–4):

-   **Group A – DOCX/PDF metadata-step UX and format guidance (Milestone 4 + parts of Milestone 1)**  
    Column-mapping messaging, helper copy, and format-specific visibility for non-columnar formats.

-   **Group B – Open-ended question detection heuristics (Milestone 2)**  
    Heading/synonym detection, canonical vs. legacy paths, lazy-authoring support, and related warnings for DOCX/PDF imports.

-   **Group C – Warning surfacing in Template Wizard (Milestone 1 + parts of Milestone 4)**  
    Wiring parser outcomes to the warnings modal and Review step with clear user-facing copy for DOCX/PDF imports.

-   **Group D – Style-light documents, General/“Unassigned”, and sample/test alignment (Milestone 3 + reuse of Cluster 2/3 fixtures)**  
    Confirm behavior for style-light DOCX/PDF, apply confidence scoring and General/“Unassigned” grouping, and ensure existing DOCX/PDF samples and tests reflect these semantics.

-   **Group E – Regression tests & compatibility checks (all milestones)**  
    Backend import tests, frontend Template Wizard warning/UX tests, and cross-format expectations aligned with the canonical schemas and milestones.

Respect dependencies: heuristics and warning categories should precede UI wiring and tests that depend on them; reuse existing samples/fixtures from Clusters 2 and 3, then extend tests for Cluster 1 deltas.

---

## Iterative Workflow

For each active task group:

1. **Inspect current implementation**

    - Trace relevant backend code paths (`template_importer`, warning plumbing, DOCX/PDF parsers).
    - Trace relevant frontend flows (Template Wizard metadata step, warnings modal, Review step).
    - Cross-check against the Cluster 1 plan and the baselines from Clusters 2 and 3.

2. **Implement focused changes**

    - Apply the minimal, coherent set of backend, frontend, tests, and configuration changes needed for the group.
    - Keep code aligned with repo patterns (error handling, logging, DTOs/services, hooks/components).
    - Add Alembic migrations only if truly required.

3. **Run targeted checks**

    - Backend pytest modules relevant to imports/warnings (e.g., `backend/tests/api/test_evaluation_templates.py`).
    - Frontend Vitest suites for Template Wizard warnings/UX.
    - Lint/type checks per `AGENTS.md` and `helpful-standards/`.

4. **Update the Cluster 1 plan document**
    - Move completed checklist items from `[ ]` to `[x]`.
    - Note key decisions/tradeoffs or deviations, referencing the relevant milestone and issue.
    - Capture follow-ups or edge cases as additional tasks/notes under the appropriate milestone.

Maintain an internal checklist so execution stays organized and aligned with cross-cluster dependencies.

---

## Assumptions and External References

Where details remain open:

-   Make conservative, reversible assumptions that fit existing patterns and stay consistent with Clusters 2 and 3 baselines and the milestone structure in Cluster 1.
-   Record important assumptions/tradeoffs in your final recap and, when helpful, in the Cluster 1 plan doc (under the relevant milestone).
-   Only seek clarification if there is a truly blocking ambiguity that cannot be resolved from:
    -   Codebase and tests.
    -   Cluster plans (1–4).
    -   Repo guidance (`AGENTS.md`, `.specify/memory/constitution.md`, `README.md`, `helpful-standards/`).

Use Context7 for any library/framework lookups and stay compatible with pinned versions and established conventions.

---

## Deliverables and Final Recap

For this run, deliver as much of the milestone-structured Cluster 1 plan as feasible in cohesive groups, with:

-   Working code that satisfies Cluster 1’s DOCX/PDF import hardening and warning behavior while remaining consistent with Clusters 2 and 3 baselines.
-   Updated backend and frontend tests asserting parsing, warnings, and domain rules.
-   Updated plan docs (and migrations/config if needed).

End with a concise summary that:

-   Groups changes by file/area (backend services/parsers, frontend flows, tests, docs, migrations).
-   Lists tests/checks run and their results.
-   Calls out remaining TODOs, risks, and open questions.
-   Notes any assumptions made, especially where Cluster 1 builds on or slightly adjusts behavior from Clusters 2 and 3.

Begin now by:

1. Reading `docs/feature-specs-temp/plans/plan-evaluation-cluster-1-docx-pdf-import-hardening-and-warnings.md` (plus the completed Cluster 2 and 3 plan docs) to internalize acceptance criteria, baselines, and Milestones 1–4.
2. Selecting the next appropriate milestone with remaining unchecked tasks and outlining cohesive task groups for its `(verify)` / `(extend)` items.
3. Starting implementation of that milestone with code changes, tests, and plan doc updates as tangible progress is made, then moving on to subsequent milestones.
