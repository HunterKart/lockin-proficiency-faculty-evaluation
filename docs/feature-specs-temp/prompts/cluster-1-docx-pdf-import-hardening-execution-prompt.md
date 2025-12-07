Now that we’ve finished the planning and proper breakdown of the required implementations and adjustments for the evaluation flows—and have already delivered Clusters 2 and 3—I confirm the plans are sound and aligned with my intentions. I authorize you to proceed in focused implementation mode starting with this cluster.

Use the following document as the primary execution plan and living source of truth for this run:

- `docs/feature-specs-temp/plans/plan-evaluation-cluster-1-docx-pdf-import-hardening-and-warnings.md`

Treat `AGENTS.md`, `.specify/memory/constitution.md`, `README.md`, and the files under `helpful-standards/` as authoritative for style, architecture, UX, and workflow. Follow existing patterns in this repository and keep changes minimal, coherent, and well-tested.

For cross-cluster context, this cluster is closely related to:

- Cluster 2 — `docs/feature-specs-temp/plans/plan-evaluation-cluster-2-template-export-roundtrip-consistency.md` (completed)
- Cluster 3 — `docs/feature-specs-temp/plans/plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md` (completed)
- Cluster 4 — `docs/feature-specs-temp/plans/plan-evaluation-cluster-4-assignment-reuse-scheduling-and-versioning.md`

---

## Critical First Step: Avoid Re-Implementing Completed Work

Before making any code or structural changes for Cluster 1, confirm what is already delivered in Clusters 2 and 3 so you do not redo completed work.

1. Read and internalize:
   - `docs/feature-specs-temp/plans/plan-evaluation-cluster-1-docx-pdf-import-hardening-and-warnings.md`
   - `docs/feature-specs-temp/plans/plan-evaluation-cluster-2-template-export-roundtrip-consistency.md`
   - `docs/feature-specs-temp/plans/plan-evaluation-cluster-3-docx-pdf-parity-and-formatting.md`
2. Using these plans plus the current codebase and tests, decide for each Cluster 1 task whether it is:
   - **Already satisfied** by completed work in Clusters 2 or 3.
   - **Partially satisfied** and only needs incremental adjustments.
   - **Net-new** for Cluster 1.
3. Reflect findings back into the Cluster 1 plan before implementing anything:
   - Annotate items handled by Clusters 2/3 and mark them `[x]` with a brief note (e.g., “Handled via Cluster 3 export typography fix”).
   - Split partially satisfied items into “already covered” vs. “remaining delta” where helpful.
   - Leave only net-new or delta work as open tasks.

Do **not** re-implement functionality that is already correct under Clusters 2 or 3; treat them as the established baseline for export consistency and DOCX/PDF parity.

---

## Execution Approach for Cluster 1 (After Overlap Cleanup)

Once overlap cleanup is done and the Cluster 1 plan doc reflects what remains, proceed to implement the **net-new or incremental** Cluster 1 work. Group tasks into cohesive sets, for example:

- **Group A – DOCX/PDF metadata-step UX**  
  Column-mapping messaging, helper copy, and format-specific visibility for non-columnar formats.

- **Group B – Open-ended question detection heuristics**  
  Heading/synonym detection, canonical vs. legacy paths, confidence scoring, and warning taxonomy for DOCX/PDF imports.

- **Group C – Warning surfacing in Template Wizard**  
  Wiring parser outcomes to the warnings modal and Review step with clear user-facing copy for DOCX/PDF imports.

- **Group D – Sample/fixture alignment**  
  Ensure DOCX/PDF samples and test fixtures match the strengthened heuristics; add/update fixtures as needed.

- **Group E – Regression tests & compatibility checks**  
  Backend import tests, frontend Template Wizard warning/UX tests, and cross-format expectations aligned with the canonical schemas.

Respect dependencies: heuristics and warning categories should precede UI wiring and tests that depend on them; sample updates should precede regression tests.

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
   - Note key decisions/tradeoffs or deviations.
   - Capture follow-ups or edge cases as additional tasks/notes.

Maintain an internal checklist so execution stays organized and aligned with cross-cluster dependencies.

---

## Assumptions and External References

Where details remain open:

- Make conservative, reversible assumptions that fit existing patterns and stay consistent with Clusters 2 and 3 baselines.
- Record important assumptions/tradeoffs in your final recap and, when helpful, in the Cluster 1 plan doc.
- Only seek clarification if there is a truly blocking ambiguity that cannot be resolved from:
  - Codebase and tests.
  - Cluster plans (1–4).
  - Repo guidance (`AGENTS.md`, `.specify/memory/constitution.md`, `README.md`, `helpful-standards/`).

Use Context7 for any library/framework lookups and stay compatible with pinned versions and established conventions.

---

## Deliverables and Final Recap

For this run, deliver as much of the (overlap-adjusted) Cluster 1 plan as feasible in cohesive groups, with:

- Working code that satisfies Cluster 1’s DOCX/PDF import hardening and warning behavior while remaining consistent with Clusters 2 and 3 baselines.
- Updated backend and frontend tests asserting parsing, warnings, and domain rules.
- Updated plan docs (and migrations/config if needed).

End with a concise summary that:

- Groups changes by file/area (backend services/parsers, frontend flows, tests, docs, migrations).
- Lists tests/checks run and their results.
- Calls out remaining TODOs, risks, and open questions.
- Notes any assumptions made, especially where Cluster 1 builds on or slightly adjusts behavior from Clusters 2 and 3.

Begin now by:

1. Reading `docs/feature-specs-temp/plans/plan-evaluation-cluster-1-docx-pdf-import-hardening-and-warnings.md` (plus the completed Cluster 2 and 3 plan docs) to internalize acceptance criteria and baselines.
2. Performing the overlap check (Cluster 1 vs. Clusters 2/3), updating the Cluster 1 plan to mark satisfied items and highlight remaining deltas.
3. Outlining cohesive task groups for the **remaining** Cluster 1 work, then starting implementation of the first group with code changes, tests, and plan doc updates as tangible progress is made.
