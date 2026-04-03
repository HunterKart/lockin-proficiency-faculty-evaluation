# IP-04 Prompt - Model Loader And Primary Inference

## Goal

Implement `IP-4` only: a standalone primary sentiment loader and inference component so `CP-4` passes before any pipeline integration.

## Context

- Phase authority: `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`, `IP-4`
- Checkpoint target: `CP-4`
- Relevant repo paths:
  - `apps/backend/app/services/evaluations/analysis_sentiment.py`
  - `apps/backend/models/sentiment/releases/hunterkart-proficiency-xlm-roberta-sentiment-analysis/`
  - `apps/backend/tests/unit/test_analysis_sentiment.py`
- Assigned QA doc:
  - `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-04-model-loader-and-primary-inference-checklist.md`

## Constraints

- Stay inside `IP-4`; no DB writes and no ingestion wiring yet.
- Load only from the staged repo-owned release path.
- Treat `label_map.json` as the only inference-time label authority.
- Enforce runtime max length `256`.

## Required repo authorities

- `.specify/memory/constitution.md`
- `AGENTS.md`
- `apps/backend/AGENTS.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- `docs/planning/plans/sentiment-model-staging-and-runtime-notes.md`

## Preconditions

- `IP-3` is completed and marked in the development plan.
- Staged model artifacts are present locally.

## Required subagents

- Mandatory: `backend-developer`, `test-automator`
- Required before sign-off: `reviewer`
- Use `debugger` only if metadata drift or loader failures are not immediately explainable.

## Execution steps

1. Implement the standalone loader and strict metadata validation.
2. Normalize outputs into the exact `primary_*` contract.
3. Add the unit coverage named in the development plan.
4. Stop at `CP-4`; do not wire this into ingestion yet.

## Validation

Run:

```bash
pytest apps/backend/tests/unit/test_analysis_sentiment.py -q
```

Confirm missing-file, malformed-metadata, and max-length enforcement cases explicitly.

## Documentation updates required before close-out

- Update `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- Update the `IP-4` row in `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- Update `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-04-model-loader-and-primary-inference-checklist.md`

## Done when

- the loader fails fast on malformed or incomplete release payloads
- `label_map.json` is the only mapping source
- runtime max length is exactly `256`
- deterministic `primary_*` output shape is proven by unit tests
- `CP-4` is recorded as complete

## Final deliverables

- The scoped backend diff for `IP-4`
- Exact validation commands and outcomes
- Updated progress ledger, development-plan status row, and QA checklist

