# IP-12 Prompt - Rollout Validation

## Goal

Implement `IP-12` only: validate the full feature-flagged rollout path so `CP-12` passes without enabling production automatically, and record the deferred status of `Reports Center` and `AI Suggestions` so rollout sign-off stays exact.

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
- Do not wire, implement, or validate `Reports Center` or `AI Suggestions` as production-ready surfaces in this phase.
- Record both surfaces explicitly as deferred rollout exclusions:
  - `Reports Center` awaits dedicated backend report/export contracts.
  - `AI Suggestions` await separate contract and implementation planning.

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
5. Record the deferred `Reports Center` and `AI Suggestions` state in the phase docs so rollout validation does not imply either surface is production-ready.
6. Stop after recording results; production enablement remains a separate explicit action.

## Validation

Run:

```bash
pytest apps/backend/tests/integration/test_evaluation_analysis_rollout.py -q
make test-backend
npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/analysis-results-records-overview-flow.test.tsx src/test/evaluations/analysis-results-template-detail-flow.test.tsx
npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/analysis-admin-run-management.test.tsx
```

Record queue availability and worker-self-check outcomes explicitly.

## Documentation updates required before close-out

- Update `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- Update the `IP-12` row in `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- Update `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-12-rollout-validation-checklist.md`
- Update current operator docs if rollout validation changes real runbook steps
- Record the exact deferred-state note for `Reports Center` and `AI Suggestions` in the updated `IP-12` checklist and progress handoff

## Done when

- migrations, workers, and self-checks pass in the validation environment
- normal, failure, and reconciliation paths all complete with expected signals
- alerts and reconciliation are observable
- the `IP-12` artifacts explicitly state that `Reports Center` and `AI Suggestions` remain deferred and excluded from rollout activation
- production remains disabled pending explicit follow-up
- `CP-12` is recorded as complete

## Final deliverables

- The scoped rollout-validation diff
- Exact validation commands and outcomes
- Updated progress ledger, development-plan status row, and QA checklist
- Explicit deferred-surface documentation for `Reports Center` and `AI Suggestions`
