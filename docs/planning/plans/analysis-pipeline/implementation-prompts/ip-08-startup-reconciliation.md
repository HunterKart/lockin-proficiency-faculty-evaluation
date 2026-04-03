# IP-08 Prompt - Startup Reconciliation

## Goal

Implement `IP-8` only: startup reconciliation and cutover-aware re-enqueueing so `CP-8` passes safely.

## Context

- Phase authority: `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`, `IP-8`
- Checkpoint target: `CP-8`
- Relevant repo paths:
  - `apps/backend/app/main.py`
  - `apps/backend/app/services/evaluations/analysis_runs.py`
  - `apps/backend/app/jobs/evaluation_analysis.py`
  - `apps/backend/tests/integration/test_evaluation_analysis_reconciliation.py`
- Assigned QA doc:
  - `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-08-startup-reconciliation-checklist.md`

## Constraints

- Stay inside `IP-8`; do not start admin APIs.
- Reuse existing run-state logic and the `analysis` queue.
- Enforce `analysis_pipeline_reconciliation_cutover_at`.
- Do not re-enqueue historical periods before cutover.

## Required repo authorities

- `.specify/memory/constitution.md`
- `AGENTS.md`
- `apps/backend/AGENTS.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`

## Preconditions

- `IP-7` is completed and marked in the development plan.

## Required subagents

- Mandatory: `code-mapper`, `backend-developer`, `test-automator`
- Required before sign-off: `reviewer`
- Use `debugger` if stranded-run detection or cutover filtering behaves unexpectedly.

## Execution steps

1. Map startup flow and analysis queue entrypoints before editing `main.py`.
2. Add cutover-aware reconciliation using existing run-state and enqueue services.
3. Add the integration coverage named in the development plan.
4. Stop at `CP-8`; do not begin admin or results APIs.

## Validation

Run:

```bash
pytest apps/backend/tests/integration/test_evaluation_analysis_reconciliation.py -q
```

Confirm exact re-enqueue counts and exact no-op behavior for pre-cutover periods.

## Documentation updates required before close-out

- Update `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- Update the `IP-8` row in `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- Update `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-08-startup-reconciliation-checklist.md`

## Done when

- stranded `IN_PROGRESS` runs are detected and re-enqueued
- pre-cutover historical periods are not re-enqueued
- stranded runs do not remain indefinitely non-terminal
- `CP-8` is recorded as complete

## Final deliverables

- The scoped backend diff for `IP-8`
- Exact validation commands and outcomes
- Updated progress ledger, development-plan status row, and QA checklist

