# IP-05 Prompt - Qualitative Ingestion With Primary Model Only

## Goal

Implement `IP-5` only: wire the standalone primary model into qualitative ingestion so `CP-5` passes without Gemini fallback or keyphrase analysis.

## Context

- Phase authority: `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`, `IP-5`
- Checkpoint target: `CP-5`
- Relevant repo paths:
  - `apps/backend/app/services/evaluations/analysis_ingestion.py`
  - `apps/backend/app/services/evaluations/analysis_sentiment.py`
  - `apps/backend/tests/integration/test_evaluation_analysis_ingestion.py`
- Assigned QA doc:
  - `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-05-qualitative-ingestion-primary-only-checklist.md`

## Constraints

- Stay inside `IP-5`; do not add Gemini routing or keyphrase work.
- Below-threshold primary-only rows must remain `analysis_source = primary` and `low_confidence = false`.
- Do not read, reuse, or mutate `evaluation_low_confidence_threshold`.

## Required repo authorities

- `.specify/memory/constitution.md`
- `AGENTS.md`
- `apps/backend/AGENTS.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- `docs/planning/plans/analysis_pipeline_feature_spec_v2.md`

## Preconditions

- `IP-4` is completed and marked in the development plan.

## Required subagents

- Mandatory: `backend-developer`, `test-automator`
- Required before sign-off: `reviewer`

## Execution steps

1. Extend ingestion for open-ended answers only.
2. Apply the planned skip, truncate, and sanitize rules.
3. Persist both `primary_*` and authoritative fields with `analysis_source = primary`.
4. Extend the integration coverage for qualitative rows.
5. Stop at `CP-5`; Gemini and keyphrases stay out of scope.

## Validation

Run:

```bash
pytest apps/backend/tests/integration/test_evaluation_analysis_ingestion.py -q
```

Assert exact `analysis_source`, `low_confidence`, and primary-to-authoritative field equality for below-threshold rows.

## Documentation updates required before close-out

- Update `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- Update the `IP-5` row in `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- Update `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-05-qualitative-ingestion-primary-only-checklist.md`

## Done when

- quantitative and qualitative intermediate rows coexist correctly
- below-threshold primary-only rows keep `analysis_source = primary`
- `low_confidence = true` is not used in this phase
- the legacy low-confidence setting is untouched
- `CP-5` is recorded as complete

## Final deliverables

- The scoped backend diff for `IP-5`
- Exact validation commands and outcomes
- Updated progress ledger, development-plan status row, and QA checklist

