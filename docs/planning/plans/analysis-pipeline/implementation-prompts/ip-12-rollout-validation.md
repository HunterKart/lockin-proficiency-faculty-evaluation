# IP-12 Prompt - Rollout Validation

## Goal

Implement `IP-12` only: validate the full feature-flagged rollout path so `CP-12` passes without enabling production automatically.

## Context

- Phase authority: `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`, `IP-12`
- Checkpoint target: `CP-12`
- Relevant repo paths:
  - `apps/backend/tests/integration/test_evaluation_analysis_rollout.py`
  - `apps/backend/app/main.py`
  - worker and queue startup surfaces used by `analysis` and `analysis-ml`
- Assigned QA doc:
  - `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-12-rollout-validation-checklist.md`

## Constraints

- Stay inside `IP-12`; do not enable production automatically.
- Validate one normal path, one failure path, and one reconciliation path.
- Confirm both `analysis` and `analysis-ml` workers are ready.
- Confirm staged model payload, KeyBERT embedder, and spaCy model are locally available before worker startup.

## Required repo authorities

- `.specify/memory/constitution.md`
- `AGENTS.md`
- `apps/backend/AGENTS.md`
- `apps/frontend/AGENTS.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`

## Preconditions

- `IP-11` is completed and marked in the development plan.
- The dedicated validation environment is feature-flagged and can run both queues.

## Required subagents

- Mandatory: `backend-developer`, `test-automator`, `reviewer`
- Use `debugger` if any of the three validation paths fail.

## Execution steps

1. Prepare the validation environment with both queues and required assets.
2. Validate the normal, failure, and reconciliation paths end to end.
3. Confirm loader self-checks, alerting, and reconciliation behavior.
4. Add the exact rollout integration coverage named in the development plan.
5. Stop after recording results; production enablement remains a separate explicit action.

## Validation

Run:

```bash
pytest apps/backend/tests/integration/test_evaluation_analysis_rollout.py -q
make test-backend
npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/analysis-results-pages.test.tsx
```

Record queue availability and worker-self-check outcomes explicitly.

## Documentation updates required before close-out

- Update `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- Update the `IP-12` row in `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- Update `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-12-rollout-validation-checklist.md`
- Update current operator docs if rollout validation changes real runbook steps

## Done when

- migrations, workers, and self-checks pass in the validation environment
- normal, failure, and reconciliation paths all complete with expected signals
- alerts and reconciliation are observable
- production remains disabled pending explicit follow-up
- `CP-12` is recorded as complete

## Final deliverables

- The scoped rollout-validation diff
- Exact validation commands and outcomes
- Updated progress ledger, development-plan status row, and QA checklist

