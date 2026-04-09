# Analysis Pipeline IP-03 Quantitative Ingestion Checklist

**Status:** Completed (`2026-04-03`)

Use this checklist when `IP-3` lands.

Reusable manual-QA workflow:

- `docs/manual-qa/analysis-pipeline/analysis-pipeline-seed-and-checklist.md`

## Before You Start

- `IP-2` must already be complete.
- Prepare hand-calculable Likert fixtures for both shared and separate template modes.

## Checklist

- [x] Seed the reusable analysis QA slice with `scripts/seed_evaluator_execution_qa.py --include-analysis`.
- [x] Run `scripts/run_analysis_pipeline_qa.py` and confirm the seeded shared and separate periods verify successfully.
- [x] Run quantitative ingestion and confirm intermediate rows are written.
- [x] Confirm sums, counts, averages, and weighted sums match hand calculations exactly.
- [x] Confirm both shared-template and separate-template periods ingest correctly.
- [x] Confirm normalized weights are durable and audit-visible when used.
- [x] Confirm no qualitative rows are created in this phase.

## Evidence To Record

- Exact integration test command and result
  `pytest apps/backend/tests/integration/test_evaluation_analysis_ingestion.py -q` passed (`2 passed in 0.70s`).
- Reusable manual-QA workflow
  `./.venv/bin/python scripts/seed_evaluator_execution_qa.py --include-analysis` seeds the evaluator and analysis QA slices.
  `./.venv/bin/python scripts/run_analysis_pipeline_qa.py` verifies the current `IP-3` persisted quantitative state and remains replay-safe on rerun.
- Focused regression follow-up
  `pytest apps/backend/tests/integration/test_evaluation_analysis_runs.py apps/backend/tests/unit/test_analysis_models.py apps/backend/tests/integration/test_evaluation_analysis_schema.py -q` passed (`8 passed in 1.78s`).
- Docker MySQL migration validation
  `make migrate-dc` passed after fixing the `0036_analysis_quantitative_ingestion.py` MySQL-safe alter-column path.
- Ready-to-merge routine
  `make fmt` passed.
  `make ci` passed.
  `cd apps/frontend && npm run build` passed.
- Fixture IDs used for manual spot checks
  Use the reusable seed-and-check guide for the current QA period IDs and exact persisted expectations.
- Any drift between expected and persisted quantitative values
  None. Persisted sums, counts, question averages, criterion averages, weighted sums, and run-level normalized-weight audit fields matched the hand-calculated expectations in both template modes.
