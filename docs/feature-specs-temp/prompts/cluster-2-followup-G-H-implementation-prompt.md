Now that we’ve finished the planning and the proper breakdown into iterative and trackable tasks for the remaining Cluster 2 follow-ups (including the new G/H/I/J sections), and after performing a strict review of the updated plan across all four clusters, I can see that these refinements are well‑made and align with my intentions and expectations. With that, I provide my explicit approval for you to proceed with implementing this new set of follow-up tasks; please switch into focused implementation mode for Cluster 2, starting with the remaining items under the “Additional follow-up from QA (2025-11-29)” section.

Use the following document as the primary execution plan and living source of truth for this run:

-   docs/feature-specs-temp/plans/plan-evaluation-cluster-2-template-export-roundtrip-consistency.md

Treat AGENTS.md, .specify/memory/constitution.md, README.md, and all files under helpful-standards/ as authoritative references for style, architecture, testing, and workflow. Stay aligned with existing patterns in this repository. For cross-cluster context, remember that Cluster 2 work is tightly connected to:

-   Cluster 1 — docs/feature-specs-temp/plans/plan-evaluation-cluster-1-docx-pdf-import-hardening-and-warnings.md
-   Cluster 3 — docs/feature-specs-temp/plans/plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md
-   Cluster 4 — docs/feature-specs-temp/plans/plan-evaluation-cluster-4-assignment-reuse-scheduling-and-versioning.md

As you implement the remaining follow-ups, use the Cluster 2 plan (including sections G, H, I, and J) as the single source of truth for scope and acceptance criteria. In particular, treat the following as central themes for this run:

-   G: Warning severity ordering and grouping (Template Wizard) — now functionally complete, but use it as context.
-   H: PDF numbered-list prefixes for canonical exports — importer semantics and round-trip guarantees.
-   I: Warning severity layout and alignment (Template Wizard) — visual polish and alignment of warning rows.
-   J: Canonical PDF numbered prefixes — second pass — deeper heuristics and multi-question/multi-page robustness.

As you complete tasks or cohesive groups of tasks, update docs/feature-specs-temp/plans/plan-evaluation-cluster-2-template-export-roundtrip-consistency.md so it remains current and executable:

-   Move completed checklist items from “[ ]” to “[x]” under the relevant subsections (G/H/I/J).
-   Add short, dated notes under the appropriate “Notes (YYYY-MM-DD)” bullets summarizing key decisions, tradeoffs, or deviations.
-   Capture any new follow-ups or edge cases that emerge as additional tasks under the appropriate subsection.

Begin by carefully re-reading and internalizing the updated Cluster 2 plan, with particular attention to the new follow-up sections and their dependencies on Cluster 1 and Cluster 3:

-   G: severity ordering and grouping (for context; already implemented).
-   H: canonical PDF numbered-prefix handling (first-pass cleanup; already implemented but relevant for tests).
-   I: warning severity layout and alignment (UI/UX polish on metadata, modal, and review surfaces).
-   J: canonical PDF numbered prefixes — second pass (refinements for deeper canonical templates and multi-page cases).

From these sections, derive a concrete implementation checklist and group the remaining work into a small number of cohesive, logically related task groups. For example, for this follow-up run you might use groups such as:

-   Group 1: Warning layout and alignment (section I) — shared layout patterns for severity labels + text on all surfaces, plus visual/accessible regression checks.
-   Group 2: Canonical PDF prefix cleanup — second pass (section J) — instrumentation of PdfReader output, refined heuristics for scale-only lines and mixed numeric/sentence cases, and deep round-trip tests for long multi-question templates.
-   Group 3: Cross-cluster alignment and documentation — ensuring Cluster 3’s Issue 5 and related spec notes remain synchronized with the final behaviour delivered in Cluster 2.

Respect dependencies between tasks when forming these groups:

-   PDF import/export heuristics and tests (H/J) should remain compatible with the canonical DOCX/PDF layout and typography planned under Cluster 3.
-   Warning layout changes (I) must preserve the semantics and ARIA structure used by existing tests and accessibility patterns.

Work iteratively, tackling one cohesive group at a time:

1. For the active group, inspect the current implementation and tests in detail.
2. Implement or adjust backend, frontend, tests, and plan-doc notes as needed to satisfy the plan for that group, keeping changes minimal, focused, and consistent with existing code patterns.
3. Within each group, run targeted checks/tests appropriate for the areas you touched, for example:
    - Backend pytest modules: backend/tests/services/test_template_importer.py, backend/tests/services/test_template_examples.py, backend/tests/api/test_evaluation_templates.py.
    - Frontend Vitest suites: frontend/src/test/evaluations/template-wizard.test.tsx, frontend/src/test/evaluations/template-wizard-routing.test.tsx, and adjacent flows that depend on Template Wizard.
    - Lint and type checks: make fmt-check, make lint, make typecheck, in accordance with AGENTS.md and helpful-standards/.
4. After completing a cohesive group, reflect that progress back into docs/feature-specs-temp/plans/plan-evaluation-cluster-2-template-export-roundtrip-consistency.md:
    - Checklist items move from “[ ]” to “[x]”.
    - Important implementation decisions and tradeoffs are briefly recorded in Notes sections.
    - Newly discovered follow-ups are captured under the appropriate subsection.

Maintain and update your internal implementation checklist as you progress so that execution stays organized and aligned with dependencies across clusters. Do not try to finish everything in one pass; instead, aim for well-defined, reviewable increments.

Where the plan or my notes still leave details open, make conservative, reversible assumptions that are consistent with:

-   The existing codebase and patterns.
-   The four cluster plans (especially Clusters 2 and 3).
-   AGENTS.md, the constitution, README.md, and the helpful-standards/ guidelines.

Record these assumptions and any notable tradeoffs in your final recap (and, where useful, in the plan doc itself). Only pause to ask for further clarification if you encounter a truly blocking ambiguity that cannot be resolved by reasonable inference.

Use Context7/context7 MCP to consult up-to-date library or framework documentation (for example, for pdf parsing behaviour or React layout patterns), but always keep solutions compatible with the project’s pinned versions and established conventions.

Your deliverable for this run is to implement as much of the remaining Cluster 2 follow-up plan (sections I and J, plus any cross-cluster alignment work) as is reasonably possible, in cohesive groups, with:

-   Working code that adheres to the updated contracts and canonical formats.
-   Updated tests (backend and frontend) that assert round-trip behaviour, warning semantics, and UI alignment.
-   Plan docs and related specs updated to reflect the implemented behaviour and any residual TODOs.

At the end, provide a concise summary of what you changed, grouped by file or area, list the tests and checks you ran (for example, make ci, make test, npm run build), and highlight any remaining TODOs, risks, or assumptions that should be reviewed.

Begin now by:

1. Re-reading docs/feature-specs-temp/plans/plan-evaluation-cluster-2-template-export-roundtrip-consistency.md carefully, focusing on sections G–J and their dependencies.
2. Outlining your cohesive task groups and execution order explicitly for this follow-up.
3. Immediately starting implementation of the first group, including code changes, tests, and updates to the plan doc as you make tangible progress.
