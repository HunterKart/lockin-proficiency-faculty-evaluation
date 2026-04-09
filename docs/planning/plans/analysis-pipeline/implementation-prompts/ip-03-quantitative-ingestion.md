# IP-03 Prompt - Quantitative Ingestion

## Goal

Implement `IP-3` only: durable Pipeline Phase 1 quantitative ingestion so `CP-3` passes with exact persisted quantitative intermediates.

## Context

- Phase authority: `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`, `IP-3`
- Checkpoint target: `CP-3`
- Relevant repo paths:
  - `apps/backend/app/services/evaluations/analysis_ingestion.py`
  - `apps/backend/app/models/evaluations_analysis.py`
  - `apps/backend/tests/integration/test_evaluation_analysis_ingestion.py`
- Assigned QA doc:
  - `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-03-quantitative-ingestion-checklist.md`

## Constraints

- Stay inside `IP-3`; do not add qualitative inference or text processing.
- Reuse existing Likert constraints and form-mode semantics.
- Persist durable quantitative intermediates; do not compute final rollups yet.

## Required repo authorities

- `.specify/memory/constitution.md`
- `AGENTS.md`
- `apps/backend/AGENTS.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- `docs/planning/plans/analysis_pipeline_feature_spec_v2.md`

## Preconditions

- `IP-2` is completed and marked in the development plan.
- The run lifecycle path can create eligible runs under the feature flag.

## Required subagents

- Mandatory: `backend-developer`, `test-automator`
- Conditional: `sql-pro` if persistence or audit-field semantics become unclear
- Required before sign-off: `reviewer`

## Execution steps

1. Extend quantitative-only ingestion in `analysis_ingestion.py`.
2. Persist exact sums, counts, averages, weighted sums, and weight-normalization audit fields.
3. Handle both `TemplateMode.SHARED` and `TemplateMode.SEPARATE`.
4. Add the integration coverage named in the development plan.
5. Stop at `CP-3`; qualitative work remains absent.

## Validation

Run:

```bash
pytest apps/backend/tests/integration/test_evaluation_analysis_ingestion.py -q
```

Use hand-calculable fixtures and assert exact stored values.

## Documentation updates required before close-out

- Update `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- Update the `IP-3` row in `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- Update `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-03-quantitative-ingestion-checklist.md`

## Done when

- quantitative intermediates are durable and exact
- shared-template and separate-template cases both pass
- normalized weights are audit-visible
- `CP-3` is recorded as complete

## Final deliverables

- The scoped backend diff for `IP-3`
- Exact validation commands and outcomes
- Updated progress ledger, development-plan status row, and QA checklist

