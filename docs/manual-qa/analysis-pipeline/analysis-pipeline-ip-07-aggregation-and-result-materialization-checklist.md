# Analysis Pipeline IP-07 Aggregation And Result Materialization Checklist

**Status:** Completed

Use this checklist as the primary manual-QA artifact for `IP-7`.

Manual QA was not executed directly in this session. The steps below are the exact remaining human verification path.

## Required Environment

- `IP-6b` must already be complete.
- Backend migrations must already be applied.
- On a fresh Docker stack, do not run the seed or verifier until `alembic current` reports the head revision. A partially migrated database can fail with missing-column errors that are environmental, not IP-7 regressions.
- Use the shared seeded QA flow in [docs/manual-qa/analysis-pipeline/analysis-pipeline-seed-and-checklist.md](/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/docs/manual-qa/analysis-pipeline/analysis-pipeline-seed-and-checklist.md).
- Set `analysis_pipeline_enabled=true`.
- For deterministic `low_confidence_response_count` expectations in this checklist, run with `analysis_pipeline_gemini_enabled=false`.

## Automated Evidence Already Recorded

- `apps/backend/.venv/bin/pytest apps/backend/tests/integration/test_evaluation_analysis_aggregation.py apps/backend/tests/integration/test_evaluation_analysis_runs.py -q` passed (`12 passed`).
- `apps/backend/.venv/bin/pytest apps/backend/tests/unit/test_analysis_models.py apps/backend/tests/integration/test_evaluation_analysis_ingestion.py apps/backend/tests/integration/test_evaluation_analysis_aggregation.py apps/backend/tests/integration/test_evaluation_analysis_runs.py apps/backend/tests/integration/test_analysis_pipeline_qa.py -q` passed (`25 passed`).
- `REDIS_URL=memory:// apps/backend/.venv/bin/python -m pytest -q apps/backend/tests` passed (`552 passed`).
- `apps/backend/.venv/bin/ruff check apps/backend/app/models/evaluations_analysis.py apps/backend/app/services/evaluations/analysis_ingestion.py apps/backend/app/services/evaluations/analysis_aggregation.py apps/backend/app/services/evaluations/analysis_runs.py apps/backend/app/services/evaluations/analysis_manual_qa.py apps/backend/app/jobs/evaluation_analysis.py apps/backend/tests/unit/test_analysis_models.py apps/backend/tests/integration/test_evaluation_analysis_ingestion.py apps/backend/tests/integration/test_evaluation_analysis_aggregation.py apps/backend/tests/integration/test_evaluation_analysis_runs.py apps/backend/tests/integration/test_analysis_pipeline_qa.py apps/backend/alembic/versions/0037_analysis_subject_quantitative_intermediates.py` passed.
- Docker-backed seeded QA passed after `alembic upgrade head`, first-run verification (`shared run_id=1 analysis=completed`, `separate run_id=2 analysis=completed`), and replay-safe rerun (`analysis=noop` for both periods) with `ANALYSIS_PIPELINE_GEMINI_ENABLED=false`.

## Manual QA Steps

1. Seed the reusable analysis QA data.

```bash
cd apps/backend
./.venv/bin/python scripts/seed_evaluator_execution_qa.py --include-analysis
```

Docker equivalent for a fresh stack:

```bash
docker compose -f infra/docker-compose.dev.yml exec backend /opt/venv/bin/alembic -c alembic.ini upgrade head
docker compose -f infra/docker-compose.dev.yml exec backend /opt/venv/bin/alembic -c alembic.ini current
docker compose -f infra/docker-compose.dev.yml exec backend /opt/venv/bin/python scripts/seed_evaluator_execution_qa.py --include-analysis
```

Expected result:

- The shared and separate analysis QA periods exist under the seed key `dev_manual_qa_analysis_pipeline_v1`.
- On Docker, `alembic current` already reports the head revision before the seed command runs.

2. Run the reusable seeded analysis verifier twice.

```bash
cd apps/backend
ANALYSIS_PIPELINE_ENABLED=true ANALYSIS_PIPELINE_GEMINI_ENABLED=false ./.venv/bin/python scripts/run_analysis_pipeline_qa.py
ANALYSIS_PIPELINE_ENABLED=true ANALYSIS_PIPELINE_GEMINI_ENABLED=false ./.venv/bin/python scripts/run_analysis_pipeline_qa.py
```

Expected result:

- The first run prints two verified periods with `analysis=completed`.
- The second run is replay-safe and prints the same two periods with `analysis=noop`.
- Both runs end with `status=completed`.
- The verifier also proves the subject quantitative intermediates and the faculty, subject, department, and university result tables for both seeded periods.

3. Confirm the seeded run rows and `faculty_with_no_results` metadata.

```sql
SELECT
  r.id,
  p.template_mode,
  JSON_EXTRACT(p.summary_snapshot, '$.seed_variant') AS seed_variant,
  r.status,
  r.faculty_with_no_results
FROM evaluation_analysis_runs AS r
JOIN evaluation_periods AS p
  ON p.id = r.period_id
WHERE JSON_EXTRACT(p.summary_snapshot, '$.seed_key') = 'dev_manual_qa_analysis_pipeline_v1'
ORDER BY r.id;
```

Expected result:

- Exactly two run rows exist: one `shared` and one `separate`.
- Both runs have `status = completed`.
- Both runs store `faculty_with_no_results = []`.

4. Confirm result-row materialization counts for every granularity.

```sql
SELECT
  r.id AS run_id,
  JSON_UNQUOTE(JSON_EXTRACT(p.summary_snapshot, '$.seed_variant')) AS seed_variant,
  (
    SELECT COUNT(*)
    FROM evaluation_analysis_faculty_quantitative_results
    WHERE run_id = r.id
  ) AS faculty_quantitative_count,
  (
    SELECT COUNT(*)
    FROM evaluation_analysis_faculty_qualitative_results
    WHERE run_id = r.id
  ) AS faculty_qualitative_count,
  (
    SELECT COUNT(*)
    FROM evaluation_analysis_faculty_composite_results
    WHERE run_id = r.id
  ) AS faculty_result_count,
  (
    SELECT COUNT(*)
    FROM evaluation_analysis_subject_results
    WHERE run_id = r.id
  ) AS subject_result_count,
  (
    SELECT COUNT(*)
    FROM evaluation_analysis_department_results
    WHERE run_id = r.id
  ) AS department_result_count,
  (
    SELECT COUNT(*)
    FROM evaluation_analysis_university_results
    WHERE run_id = r.id
  ) AS university_result_count
FROM evaluation_analysis_runs AS r
JOIN evaluation_periods AS p
  ON p.id = r.period_id
WHERE JSON_EXTRACT(p.summary_snapshot, '$.seed_key') = 'dev_manual_qa_analysis_pipeline_v1'
ORDER BY r.id;
```

Expected result:

- Shared seeded run: counts are `1 / 1 / 1 / 1 / 1 / 1`.
- Separate seeded run: counts are `1 / 1 / 1 / 2 / 1 / 1`.

5. Confirm subject rows stay quantitative-only at the schema level.

```sql
SHOW COLUMNS FROM evaluation_analysis_subject_results;
```

Expected result:

- The table includes `id`, `run_id`, `period_id`, `faculty_id`, `subject_id`, `quantitative_score_normalized`, `overall_score`, `score_composition`, `created_at`, and `updated_at`.
- The table does not include `qualitative_score`, `dominant_sentiment`, `top_keywords`, `low_confidence_response_count`, or `partial_fallback`.

6. Confirm seeded quantitative expectations and composition flags.

```sql
SELECT
  JSON_UNQUOTE(JSON_EXTRACT(p.summary_snapshot, '$.seed_variant')) AS seed_variant,
  fq.quantitative_score_normalized,
  fr.score_composition,
  fr.partial_fallback,
  fql.low_confidence_response_count
FROM evaluation_analysis_runs AS r
JOIN evaluation_periods AS p
  ON p.id = r.period_id
JOIN evaluation_analysis_faculty_quantitative_results AS fq
  ON fq.run_id = r.id
JOIN evaluation_analysis_faculty_composite_results AS fr
  ON fr.run_id = r.id
JOIN evaluation_analysis_faculty_qualitative_results AS fql
  ON fql.run_id = r.id
WHERE JSON_EXTRACT(p.summary_snapshot, '$.seed_key') = 'dev_manual_qa_analysis_pipeline_v1'
ORDER BY r.id;
```

Expected result:

- Shared seeded run: `quantitative_score_normalized = 0.5000`, `score_composition = composite`, `partial_fallback = 0`, `low_confidence_response_count = 0`.
- Separate seeded run: `quantitative_score_normalized = 0.6667`, `score_composition = composite`, `partial_fallback = 0`, `low_confidence_response_count = 0`.

7. Confirm subject-level normalized scores are exact and stay quantitative-only.

```sql
SELECT
  JSON_UNQUOTE(JSON_EXTRACT(p.summary_snapshot, '$.seed_variant')) AS seed_variant,
  sr.subject_id,
  sr.quantitative_score_normalized,
  sr.overall_score,
  sr.score_composition
FROM evaluation_analysis_runs AS r
JOIN evaluation_periods AS p
  ON p.id = r.period_id
JOIN evaluation_analysis_subject_results AS sr
  ON sr.run_id = r.id
WHERE JSON_EXTRACT(p.summary_snapshot, '$.seed_key') = 'dev_manual_qa_analysis_pipeline_v1'
ORDER BY r.id, sr.subject_id;
```

Expected result:

- Shared seeded run has exactly one subject row with `quantitative_score_normalized = 0.7500`, `overall_score = 0.7500`, and `score_composition = quantitative_only`.
- Separate seeded run has exactly two subject rows with `overall_score` values `0.3333` and `0.6667`, and both rows use `score_composition = quantitative_only`.

8. Confirm department and university rollups track the single evaluated faculty exactly.

```sql
SELECT
  JSON_UNQUOTE(JSON_EXTRACT(p.summary_snapshot, '$.seed_variant')) AS seed_variant,
  fr.overall_score AS faculty_overall_score,
  dr.dept_overall_score,
  dr.faculty_evaluated_count,
  dr.faculty_total_count,
  dr.score_composition AS department_score_composition,
  ur.university_overall_score,
  ur.departments_evaluated_count,
  ur.departments_total_count,
  ur.total_faculty_evaluated,
  ur.score_composition AS university_score_composition
FROM evaluation_analysis_runs AS r
JOIN evaluation_periods AS p
  ON p.id = r.period_id
JOIN evaluation_analysis_faculty_composite_results AS fr
  ON fr.run_id = r.id
JOIN evaluation_analysis_department_results AS dr
  ON dr.run_id = r.id
JOIN evaluation_analysis_university_results AS ur
  ON ur.run_id = r.id
WHERE JSON_EXTRACT(p.summary_snapshot, '$.seed_key') = 'dev_manual_qa_analysis_pipeline_v1'
ORDER BY r.id;
```

Expected result:

- For both seeded runs, `dept_overall_score = faculty_overall_score` and `university_overall_score = faculty_overall_score`.
- For both seeded runs, `faculty_evaluated_count = 1`, `faculty_total_count = 1`, `departments_evaluated_count = 1`, `departments_total_count = 1`, and `total_faculty_evaluated = 1`.
- For both seeded runs, department and university `score_composition` stay `composite`.

## Record In Evidence

- Exact command output from the two `run_analysis_pipeline_qa.py` executions.
- The SQL output for steps 3 through 8.
- Any mismatch in row counts, subject-only field boundaries, composition flags, or seeded numeric expectations.
