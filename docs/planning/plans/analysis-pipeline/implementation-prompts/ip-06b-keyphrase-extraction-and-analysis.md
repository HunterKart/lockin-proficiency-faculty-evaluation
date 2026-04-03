# IP-06B Prompt - Keyphrase Extraction And Analysis

## Goal

Implement `IP-6b` only: add keyphrase extraction, single-word inheritance, multi-word analysis, and frequency normalization so `CP-6b` passes.

## Context

- Phase authority: `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`, `IP-6b`
- Checkpoint target: `CP-6b`
- Relevant repo paths:
  - `apps/backend/app/services/evaluations/analysis_keyphrases.py`
  - `apps/backend/tests/unit/test_analysis_keyphrases.py`
  - `apps/backend/tests/integration/test_evaluation_analysis_keyphrases.py`
- Assigned QA doc:
  - `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-06b-keyphrase-extraction-and-analysis-checklist.md`

## Constraints

- Stay inside `IP-6b`; do not begin aggregation.
- Use KeyBERT embedder `sentence-transformers/paraphrase-xlm-r-multilingual-v1`.
- Use spaCy model `en_core_web_sm`.
- Require setup or image-build provisioning; no runtime downloads.
- Keep the accepted v1 tradeoff: non-English phrases may normalize via lowercase fallback more often than English phrases.

## Required repo authorities

- `.specify/memory/constitution.md`
- `AGENTS.md`
- `apps/backend/AGENTS.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- `docs/planning/plans/analysis_pipeline_feature_spec_v2.md`

## Preconditions

- `IP-6a` is completed and marked in the development plan.

## Required subagents

- Mandatory: `backend-developer`, `test-automator`
- Required before sign-off: `reviewer`

## Execution steps

1. Add `analysis_keyphrases.py`.
2. Implement KeyBERT extraction with the approved embedder.
3. Apply single-word inheritance and multi-word independent analysis.
4. Implement spaCy-plus-lowercase normalization exactly as planned.
5. Add the exact unit and integration coverage named in the development plan.
6. Stop at `CP-6b`; do not start aggregation.

## Validation

Run:

```bash
pytest apps/backend/tests/unit/test_analysis_keyphrases.py apps/backend/tests/integration/test_evaluation_analysis_keyphrases.py -q
```

Assert exact single-word inheritance, multi-word routing, and normalized frequency outputs.

## Documentation updates required before close-out

- Update `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- Update the `IP-6b` row in `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- Update `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-06b-keyphrase-extraction-and-analysis-checklist.md`

## Done when

- keyphrase intermediates are separate from answer-level rows
- single-word keyphrases inherit parent authoritative sentiment
- multi-word keyphrases analyze independently and can use Gemini when eligible
- normalization uses spaCy lemma output when trustworthy and lowercase fallback otherwise
- `CP-6b` is recorded as complete

## Final deliverables

- The scoped backend diff for `IP-6b`
- Exact validation commands and outcomes
- Updated progress ledger, development-plan status row, and QA checklist

