# IP-02 Prompt - Run Lifecycle And Trigger

## Goal

Implement `IP-2` only: add run lifecycle services, preflight, and period-end trigger wiring so `CP-2` passes without quantitative or qualitative processing.

## Context

- Phase authority: `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`, `IP-2`
- Checkpoint target: `CP-2`
- Relevant repo paths:
  - `apps/backend/app/jobs/evaluations.py`
  - `apps/backend/app/jobs/evaluation_analysis.py`
  - `apps/backend/app/services/evaluations/analysis_runs.py`
  - `apps/backend/app/services/evaluations/analysis_preflight.py`
- Assigned QA doc:
  - `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-02-run-lifecycle-and-trigger-checklist.md`

## Constraints

- Stay inside `IP-2`; batch processing remains stubbed.
- Reuse the existing delayed-RQ lifecycle pattern; do not introduce APScheduler.
- Keep retry ownership and terminal-state rules in `IP-2`; do not defer them.
- Keep orchestration on `analysis`, not `analysis-ml`.

## Required repo authorities

- `.specify/memory/constitution.md`
- `AGENTS.md`
- `apps/backend/AGENTS.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- `docs/planning/plans/analysis_pipeline_feature_spec_v2.md`

## Preconditions

- `IP-1` is completed and marked in the development plan.
- Foundation schema and enums are available locally.

## Required subagents

- Mandatory: `code-mapper`, `backend-developer`, `test-automator`
- Required before sign-off: `reviewer`
- Use `debugger` if run-state, replay-safety, or retry behavior fails checkpoint validation.

## Execution steps

1. Map the current ended-period path and queue helper usage before editing.
2. Add `analysis_runs.py`, `analysis_preflight.py`, and `evaluation_analysis.py`.
3. Wire one eligible run per ended period through the existing lifecycle boundary.
4. Implement typed failure taxonomy, skip logging, retry backoff, and terminal-state derivation.
5. Keep batch work stubbed so successful runs terminate without analysis results.
6. Stop once `CP-2` passes; do not begin `IP-3`.

## Validation

Run:

```bash
pytest apps/backend/tests/unit/test_evaluation_analysis_runs.py apps/backend/tests/integration/test_evaluation_analysis_runs.py -q
```

Confirm replay-safe duplicate handling, zero-response success, and distinct `COMPLETED/PARTIAL` behavior.

## Documentation updates required before close-out

- Update `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- Update the `IP-2` row in `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- Update `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-02-run-lifecycle-and-trigger-checklist.md`
- Update operator docs only if a current run-management step became real in this phase

## Done when

- one eligible ended period creates one run
- duplicate trigger attempts are replay-safe
- zero-response periods end with terminal success and `no_responses = true`
- preflight failures are actionable and terminal before batch creation
- `COMPLETED/PARTIAL` is real and distinct from `COMPLETED`
- `CP-2` is recorded as complete

## Final deliverables

- The scoped backend diff for `IP-2`
- Exact validation commands and outcomes
- Updated progress ledger, development-plan status row, and QA checklist

