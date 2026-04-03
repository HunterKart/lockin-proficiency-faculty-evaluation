# IP-11 Prompt - Frontend Wiring

## Goal

Implement `IP-11` only: wire the admin run-management UI and results or insights screens to the frozen `IP-9` and `IP-10` contracts so `CP-11` passes without redesigning unrelated evaluation pages.

## Context

- Phase authority: `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`, `IP-11`
- Checkpoint target: `CP-11`
- Relevant repo paths:
  - `apps/frontend/src/api/evaluations/`
  - `apps/frontend/src/hooks/`
  - `apps/frontend/src/features/evaluations/`
  - `apps/frontend/src/test/evaluations/analysis-results-pages.test.tsx`
- Assigned QA docs:
  - `docs/manual-qa/analysis-pipeline/analysis-pipeline-admin-run-management-checklist.md`
  - `docs/manual-qa/analysis-pipeline/analysis-pipeline-results-and-insights-checklist.md`

## Constraints

- Stay inside `IP-11`; do not change backend contracts unless a proven bug forces a separate fix.
- `uncodixfy` is required for any visible UI edits.
- Use `frontend-design` only if this phase adds a net-new visible surface or materially restructures one.
- Keep AI Suggestions pages out of scope.
- Adapt normalized backend contracts into current screen-specific view models in the frontend layer; do not push placeholder UI structures back into the backend.

## Required repo authorities

- `.specify/memory/constitution.md`
- `AGENTS.md`
- `apps/frontend/AGENTS.md`
- `helpful-standards/ui-ux-principles.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`

## Preconditions

- `IP-9` and `IP-10` are completed and marked in the development plan.
- Backend contracts are frozen enough for UI mapping.

## Required subagents

- Mandatory: `frontend-developer`, `test-automator`, `reviewer`
- Mandatory skill: `uncodixfy`
- Conditional skill: `frontend-design`
- Use `backend-developer` only if implementation proves a contract bug instead of a frontend adaptation issue.
- Use `debugger` if async state, cache behavior, or integration tests fail unexpectedly.

## Execution steps

1. Map the current result shells, admin surface needs, and the frozen backend contracts before editing.
2. Add the analysis API clients and query hooks.
3. Wire admin run management first, then replace placeholder data in the six existing results or insights shells.
4. Implement explicit loading, empty, request-failure, and `COMPLETED/PARTIAL` warning states.
5. Replace hidden local-key assumptions with explicit backend-to-UI mapping code.
6. Add the exact integration coverage named in the development plan.
7. Stop at `CP-11`; rollout activation remains out of scope.

## Validation

Run:

```bash
npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/analysis-results-pages.test.tsx
```

Also run any dedicated admin run-management integration test that lands in this tranche and finish with:

```bash
npm --prefix apps/frontend run build
```

## Documentation updates required before close-out

- Update `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- Update the `IP-11` row in `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- Update `docs/manual-qa/analysis-pipeline/analysis-pipeline-admin-run-management-checklist.md`
- Update `docs/manual-qa/analysis-pipeline/analysis-pipeline-results-and-insights-checklist.md`
- Update current UI or operator docs only if this phase makes new real screens or states current behavior

## Done when

- the admin run-management surface uses real API data
- results and insights pages render real API data without silent contract drift
- loading, empty, failure, and `COMPLETED/PARTIAL` warning states are explicit
- blocked reruns of `COMPLETED` are visibly handled
- AI Suggestions pages remain untouched
- `CP-11` is recorded as complete

## Final deliverables

- The scoped frontend diff for `IP-11`
- Exact validation commands and outcomes
- Updated progress ledger, development-plan status row, and both QA checklists

