# IP-04-05 Bundle Prompt - Model Loader Through Primary Ingestion

## Goal

Implement `IP-4` and `IP-5` together only when one owner can land both `CP-4` and `CP-5` coherently without reopening other phases.

## Context

- Underlying phase authority:
  - `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`, `IP-4`
  - `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`, `IP-5`
- Bundle checkpoint target: `CP-5`
- Assigned QA doc:
  - `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-04-05-model-loader-through-primary-ingestion-checklist.md`

## Constraints

- This bundle is allowed only after `IP-3` is completed.
- Do not start Gemini fallback or keyphrase work.
- Preserve every `IP-4` and `IP-5` acceptance rule and validation command.

## Required repo authorities

- `.specify/memory/constitution.md`
- `AGENTS.md`
- `apps/backend/AGENTS.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- `docs/planning/plans/sentiment-model-staging-and-runtime-notes.md`

## Preconditions

- `IP-3` is completed and marked in the development plan.
- The same owner is ready to complete both checkpoints in one tranche.

## Required subagents

- Mandatory: `backend-developer`, `test-automator`, `reviewer`
- Use `debugger` if the bundle causes mixed checkpoint failures.

## Execution steps

1. Land the standalone model-loader contract from `IP-4`.
2. Wire that loader into qualitative ingestion for `IP-5`.
3. Run both phase validation steps before closing the tranche.
4. Stop at `CP-5`; `IP-6a` remains out of scope.

## Validation

Run:

```bash
pytest apps/backend/tests/unit/test_analysis_sentiment.py apps/backend/tests/integration/test_evaluation_analysis_ingestion.py -q
```

If needed, also rerun the focused `IP-4` failure cases separately before sign-off.

## Documentation updates required before close-out

- Update `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- Update both `IP-4` and `IP-5` rows in `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- Update `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-04-05-model-loader-through-primary-ingestion-checklist.md`

## Done when

- `CP-4` and `CP-5` both pass in the same tranche
- the standalone loader remains trustworthy
- qualitative ingestion stays primary-only
- both development-plan phase rows are marked accurately

## Final deliverables

- The combined backend diff for `IP-4` and `IP-5`
- Exact validation commands and outcomes
- Updated progress ledger, both development-plan status rows, and the bundle QA checklist

