# IP-06A Prompt - Gemini Fallback For Main Answer Sentiment

## Goal

Implement `IP-6a` only: add Gemini fallback for main answer sentiment so `CP-6a` passes with the final authoritative-field contract and metadata-only observability.

## Context

- Phase authority: `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`, `IP-6a`
- Checkpoint target: `CP-6a`
- Relevant repo paths:
  - `apps/backend/app/services/evaluations/analysis_sentiment.py`
  - `apps/backend/tests/unit/test_analysis_sentiment.py`
  - `apps/backend/tests/integration/test_evaluation_analysis_sentiment_fallback.py`
- Assigned QA doc:
  - `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-06a-gemini-fallback-main-answer-sentiment-checklist.md`

## Constraints

- Stay inside `IP-6a`; do not start keyphrase extraction.
- Keep `primary_*` fields unchanged on both Gemini success and failure.
- Do not add `gemini_*` storage columns.
- Keep Gemini logs metadata-only; do not store raw prompt, raw response, or evaluation text.

## Required repo authorities

- `.specify/memory/constitution.md`
- `AGENTS.md`
- `apps/backend/AGENTS.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- `docs/planning/plans/analysis_pipeline_feature_spec_v2.md`

## Preconditions

- `IP-5` is completed and marked in the development plan.
- Gemini settings and failure-contract expectations remain aligned with the planning package.

## Required subagents

- Mandatory: `backend-developer`, `test-automator`
- Required before sign-off: `reviewer`
- Use `debugger` if malformed Gemini output or queue placement behavior fails checkpoint validation.

## Execution steps

1. Extend `analysis_sentiment.py` with the confirmed Gemini prompt contract.
2. Route only below-threshold answers through Gemini when enabled.
3. Normalize Gemini output into final authoritative fields.
4. Preserve the `primary_fallback` contract on Gemini failure.
5. Add the exact unit and integration coverage named in the development plan.
6. Stop at `CP-6a`; do not start keyphrase work.

## Validation

Run:

```bash
pytest apps/backend/tests/unit/test_analysis_sentiment.py apps/backend/tests/integration/test_evaluation_analysis_sentiment_fallback.py -q
```

Confirm exact `analysis_source` values, unchanged `primary_*` fields, and exact malformed-payload rejection.

## Documentation updates required before close-out

- Update `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- Update the `IP-6a` row in `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- Update `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-06a-gemini-fallback-main-answer-sentiment-checklist.md`

## Done when

- Gemini success updates only authoritative final fields
- Gemini failure yields `analysis_source = primary_fallback` and `low_confidence = true`
- the exact three-key JSON contract is enforced
- empty-input fallback returns the neutral object
- `CP-6a` is recorded as complete

## Final deliverables

- The scoped backend diff for `IP-6a`
- Exact validation commands and outcomes
- Updated progress ledger, development-plan status row, and QA checklist

