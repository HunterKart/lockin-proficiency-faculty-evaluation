# IP-10 Prompt - Result Query APIs

## Goal

Implement `IP-10` only: normalized result-query APIs with query-time evaluator-source derivation so `CP-10` passes and the backend contract freezes for frontend wiring.

## Context

- Phase authority: `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`, `IP-10`
- Checkpoint target: `CP-10`
- Relevant repo paths:
  - `apps/backend/app/api/v1/endpoints/evaluations_analysis.py`
  - `apps/backend/app/services/evaluations/analysis_results.py`
  - `apps/backend/tests/integration/test_evaluation_analysis_results_api.py`
- Assigned QA doc:
  - `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-10-result-query-apis-checklist.md`

## Constraints

- Stay inside `IP-10`; do not begin frontend UI work.
- Define normalized backend-native response contracts here; do not mirror placeholder dashboard payloads.
- Keep evaluator-source derivation query-time only in v1.
- Do not add helper views, cache tables, or extra persisted derived result rows.

## Required repo authorities

- `.specify/memory/constitution.md`
- `AGENTS.md`
- `apps/backend/AGENTS.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- `docs/planning/plans/analysis_pipeline_feature_spec_v2.md`

## Preconditions

- `IP-9` is completed and marked in the development plan.

## Required subagents

- Mandatory: `code-mapper`, `backend-developer`, `test-automator`, `reviewer`
- Required before sign-off: `frontend-developer` for consumer-gap confirmation against the current result shells
- Use `debugger` if filter behavior or no-data contracts fail validation.

## Execution steps

1. Map the current backend result surfaces and placeholder frontend consumers before editing.
2. Add one summary endpoint and one insights or detail endpoint per scope.
3. Freeze one stable top-level response envelope with incomplete-result warning support.
4. Implement query-time evaluator-source derivation from retained intermediates only.
5. Resolve or explicitly carry forward the named frontend contract gaps from the development plan.
6. Add the exact integration coverage named in the development plan.
7. Stop at `CP-10`; frontend wiring belongs to `IP-11`.

## Validation

Run:

```bash
pytest apps/backend/tests/integration/test_evaluation_analysis_results_api.py -q
```

Confirm exact response keys, exact filter subsets, exact incomplete-result warning visibility, and explicit empty-state envelopes.

## Documentation updates required before close-out

- Update `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- Update the `IP-10` row in `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- Update `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-10-result-query-apis-checklist.md`
- Update any current backend contract doc if the API becomes a real shipped surface in the same tranche

## Done when

- each scope has one summary endpoint and one insights or detail endpoint
- result contracts are backend-native and normalized
- evaluator-source filters work without rerunning analysis
- valid no-data responses keep the same envelope
- the incomplete-result warning contract is explicit
- `CP-10` is recorded as complete

## Final deliverables

- The scoped backend diff for `IP-10`
- Exact validation commands and outcomes
- Updated progress ledger, development-plan status row, and QA checklist

