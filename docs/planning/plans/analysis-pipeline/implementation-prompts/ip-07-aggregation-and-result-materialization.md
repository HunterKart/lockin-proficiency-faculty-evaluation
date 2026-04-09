# IP-07 Prompt - Aggregation And Result Materialization

## Goal

Implement `IP-7` only: Pipeline Phase 2 aggregation and result materialization so `CP-7` passes before startup reconciliation or API exposure.

## Context

- Phase authority: `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`, `IP-7`
- Checkpoint target: `CP-7`
- Relevant repo paths:
  - `apps/backend/app/services/evaluations/analysis_aggregation.py`
  - `apps/backend/app/services/evaluations/analysis_results.py`
  - `apps/backend/tests/integration/test_evaluation_analysis_aggregation.py`
- Assigned QA doc:
  - `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-07-aggregation-and-result-materialization-checklist.md`

## Constraints

- Stay inside `IP-7`; do not start startup reconciliation or public APIs.
- Keep subject rows quantitative-only.
- Keep `partial_fallback` separate from `score_composition`.
- Derive `low_confidence_response_count` from authoritative response rows only.

## Required repo authorities

- `.specify/memory/constitution.md`
- `AGENTS.md`
- `apps/backend/AGENTS.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- `docs/planning/plans/analysis_pipeline_feature_spec_v2.md`

## Preconditions

- `IP-6b` is completed and marked in the development plan.

## Required subagents

- Mandatory: `sql-pro`, `backend-developer`, `test-automator`
- Required before sign-off: `reviewer`

## Execution steps

1. Add aggregation and materialization services.
2. Materialize faculty, subject, department, and university rows.
3. Apply the approved `score_composition` enum values and separate `partial_fallback`.
4. Surface `faculty_with_no_results` and `low_confidence_response_count`.
5. Add the exact aggregation integration coverage named in the development plan.
6. Stop at `CP-7`; do not start reconciliation or APIs.

## Validation

Run:

```bash
pytest apps/backend/tests/integration/test_evaluation_analysis_aggregation.py -q
```

Confirm exact 60/40 calculations and exact subject-level field exclusions.

## Documentation updates required before close-out

- Update `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- Update the `IP-7` row in `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- Update `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-07-aggregation-and-result-materialization-checklist.md`

## Done when

- all four result granularities materialize correctly
- subject rows stay quantitative-only
- composition values and `partial_fallback` are exact
- exclusion and low-confidence counts are correct
- `CP-7` is recorded as complete

## Final deliverables

- The scoped backend diff for `IP-7`
- Exact validation commands and outcomes
- Updated progress ledger, development-plan status row, and QA checklist

