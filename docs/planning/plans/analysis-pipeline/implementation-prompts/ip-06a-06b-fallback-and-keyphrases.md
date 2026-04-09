# IP-06A-06B Bundle Prompt - Fallback And Keyphrases

## Goal

Implement `IP-6a` and `IP-6b` together only when one owner can land both fallback and keyphrase work coherently without reopening schema, aggregation, or API contracts.

## Context

- Underlying phase authority:
  - `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`, `IP-6a`
  - `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`, `IP-6b`
- Bundle checkpoint target: `CP-6b`
- Assigned QA doc:
  - `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-06a-06b-fallback-and-keyphrases-checklist.md`

## Constraints

- This bundle is allowed only after `IP-5` is completed.
- Preserve every `IP-6a` and `IP-6b` acceptance rule and validation command.
- Keep metadata-only Gemini observability and the approved KeyBERT plus spaCy runtime contract.
- Do not start aggregation.

## Required repo authorities

- `.specify/memory/constitution.md`
- `AGENTS.md`
- `apps/backend/AGENTS.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- `docs/planning/plans/analysis_pipeline_feature_spec_v2.md`

## Preconditions

- `IP-5` is completed and marked in the development plan.
- The same owner is ready to complete both checkpoints in one tranche.

## Required subagents

- Mandatory: `backend-developer`, `test-automator`, `reviewer`
- Use `debugger` if routing, fallback, or normalization behavior fails checkpoint validation.

## Execution steps

1. Land the main-answer Gemini fallback contract from `IP-6a`.
2. Land keyphrase extraction, single-word inheritance, and multi-word analysis from `IP-6b`.
3. Run both phase validation steps before close-out.
4. Stop at `CP-6b`; `IP-7` remains out of scope.

## Validation

Run:

```bash
pytest apps/backend/tests/unit/test_analysis_sentiment.py apps/backend/tests/integration/test_evaluation_analysis_sentiment_fallback.py apps/backend/tests/unit/test_analysis_keyphrases.py apps/backend/tests/integration/test_evaluation_analysis_keyphrases.py -q
```

## Documentation updates required before close-out

- Update `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- Update both `IP-6a` and `IP-6b` rows in `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- Update `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-06a-06b-fallback-and-keyphrases-checklist.md`

## Done when

- `CP-6a` and `CP-6b` both pass in the same tranche
- main-answer fallback semantics are exact
- keyphrase extraction and normalization semantics are exact
- both development-plan phase rows are marked accurately

## Final deliverables

- The combined backend diff for `IP-6a` and `IP-6b`
- Exact validation commands and outcomes
- Updated progress ledger, both development-plan status rows, and the bundle QA checklist
