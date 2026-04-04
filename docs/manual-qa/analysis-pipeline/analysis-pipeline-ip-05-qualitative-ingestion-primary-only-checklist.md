# Analysis Pipeline IP-05 Qualitative Ingestion Primary-Only Checklist

**Status:** Updated for `IP-5`

Use this checklist for `CP-5` closeout and any rerun of the primary-only qualitative ingestion slice.

## Before You Start

- `IP-4` must already be complete.
- The staged sentiment release must exist at `apps/backend/models/sentiment/releases/hunterkart-proficiency-xlm-roberta-sentiment-analysis/`.
- Set `ANALYSIS_PIPELINE_ENABLED=true` for the backend environment you are validating.

## Checklist

- Confirm a run writes both quantitative and qualitative intermediate rows.
- Confirm skipped, truncated, and below-minimum answers retain explicit flags.
- Confirm below-threshold primary-only answers persist with `analysis_source = primary`.
- Confirm those below-threshold primary-only answers keep `low_confidence = false`.
- Confirm authoritative sentiment fields equal `primary_*` fields in this phase.
- Confirm `evaluation_low_confidence_threshold` has no effect on analysis behavior.

## Automated Evidence From This Implementation

- `pytest apps/backend/tests/integration/test_evaluation_analysis_ingestion.py -q`
  - expected: `3 passed`
- Additional regression coverage run while updating the reusable QA path:
  - `pytest apps/backend/tests/integration/test_analysis_pipeline_qa.py -q`
  - expected: `4 passed`
  - current non-blocking warning surface: Alembic `path_separator` deprecation warnings and the known Python 3.12 `sentencepiece` `Swig*` warnings

## Live Manual QA Path

This session updated the runnable manual-QA path but did **not** execute it against a live backend database outside pytest. The remaining live manual QA steps are:

1. Seed the shared analysis QA data:
   - `cd apps/backend && ./.venv/bin/python scripts/seed_evaluator_execution_qa.py --include-analysis`
2. Run the reusable analysis QA verification:
   - `cd apps/backend && ./.venv/bin/python scripts/run_analysis_pipeline_qa.py`
3. Confirm the shared seeded run contains one below-threshold primary-only response:
   - expected text: `Some lessons helped, some did not.`
   - expected outcome: `analysis_source = primary`, `low_confidence = false`, and `primary_*` fields equal authoritative fields even though `primary_confidence_score < 0.55`
4. Confirm the separate seeded run contains one truncated response and one skipped historical-import response:
   - expected truncated row: `truncated = true`, `analysis_source = primary`, `low_confidence = false`
   - expected skipped row: `skip_reason = below_minimum_length`, all sentiment fields null
5. Confirm the sanitized seeded row persists the cleaned text:
   - expected `raw_text`: `Great & steady guidance` followed by `Second line` on the next line

## Evidence To Record

- Exact integration test command and result
- Exact seed and verification commands used for live manual QA, if run
- Example response IDs checked manually
- Any mismatch between primary and authoritative fields or between seeded expectations and persisted flags
