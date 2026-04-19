# Analysis Pipeline Seed And Checklist

This guide is the reusable manual-QA workflow for the current analysis-pipeline surface through `IP-8`, the split-worker recovery bundle, and the shared RQ worker Redis hardening bundle.

It extends the existing evaluator-execution QA seed family with an analysis-specific slice and a rerunnable verification script.

## Prerequisites

- Backend migrations are already applied.
- On a fresh Docker stack, wait for `docker compose -f infra/docker-compose.dev.yml exec backend /opt/venv/bin/alembic -c alembic.ini current` to report the Alembic head before seeding or running the analysis QA scripts. Running the seed or verifier against a partially migrated database is expected to fail.
- The backend is pointed at the database you want to validate.
- `analysis_pipeline_enabled=true` in the backend environment.
- Queue-backed validations now use the checked-in split worker topology:
  - `worker` handles `python scripts/run_rq_worker.py --with-scheduler email default`
  - `import-worker` handles `python scripts/run_rq_worker.py --with-scheduler imports`
  - `analysis-worker` handles `python scripts/run_rq_worker.py --with-scheduler analysis`
  - `analysis-ml-worker` handles `python scripts/run_rq_worker.py --with-scheduler --verify-analysis-ml-assets analysis-ml`
- The seeded verifier below runs the analysis pipeline in-process and does not itself require the queue workers, but startup-reconciliation and rollout checks should verify the split workers are up via `docker compose -f infra/docker-compose.dev.yml ps`.
- The in-process verifier suppresses lifecycle auto-enqueue before it runs analysis inline, so Docker-backed QA can leave live queue workers up without racing on the same `evaluation_analysis_runs` row.
- The staged sentiment-model release exists at `apps/backend/models/sentiment/releases/hunterkart-proficiency-xlm-roberta-sentiment-analysis/`.
- Before local backend QA, run `make setup`, `make bootstrap-backend`, or `make bootstrap-analysis-assets` at least once so backend dependency sync installs the locked spaCy pipeline and bootstrap can verify the remaining analysis assets.
- Before Docker-backed QA after dependency or Dockerfile changes, rebuild the backend and worker images with `make build` so the image contains the same local analysis assets.
- When using Docker for queue-backed phases, confirm `analysis-ml-worker` prints `analysis-ml worker assets verified (...)` and that each worker prints its `rq worker bootstrap (...)` line before relying on queue processing.

## Seed The QA Data

Local:

```bash
cd apps/backend
./.venv/bin/python scripts/seed_evaluator_execution_qa.py --include-analysis
```

Docker:

```bash
docker compose -f infra/docker-compose.dev.yml exec backend /opt/venv/bin/alembic -c alembic.ini upgrade head
docker compose -f infra/docker-compose.dev.yml exec backend /opt/venv/bin/alembic -c alembic.ini current
docker compose -f infra/docker-compose.dev.yml exec backend /opt/venv/bin/python scripts/seed_evaluator_execution_qa.py --include-analysis
```

Expected Docker migration result:

- `alembic current` reports the head revision before the seed script runs.

What this seeds:

- the existing evaluator-execution QA period and accounts
- one analysis `shared` QA period
- one analysis `separate` QA period
- a second seeded student reused for analysis-only submissions: `uclm-23232457` / `uclm-23232457`

## Run The Analysis QA Verification

Local:

```bash
cd apps/backend
./.venv/bin/python scripts/run_analysis_pipeline_qa.py
```

Docker:

```bash
docker compose -f infra/docker-compose.dev.yml exec backend /opt/venv/bin/alembic -c alembic.ini current
docker compose -f infra/docker-compose.dev.yml exec backend /opt/venv/bin/python scripts/run_analysis_pipeline_qa.py
```

Expected successful behavior:

- when using Docker, `alembic current` already reports the head revision before the verifier runs
- the runner fails early if migrations are not at Alembic head
- the runner fails early if `analysis_pipeline_enabled` is off
- the runner fails early if the staged sentiment release is missing or incomplete
- for periods with qualitative work, the runner now fails early if the configured local spaCy keyphrase-runtime assets are unavailable locally or the Docker image is stale
- on the first pass, each seeded period reports `lifecycle=ended` and `analysis=completed`
- on the second pass, each seeded period reports `lifecycle=noop` and `analysis=noop`
- each seeded period keeps exactly one persisted analysis run with terminal status `completed`
- each seeded period now writes qualitative response rows in addition to the quantitative accumulators
- each seeded period now writes subject-scoped quantitative intermediates in `evaluation_analysis_subject_quantitative_accumulators`
- after backend dependency sync installs the locked spaCy pipeline and bootstrap or image build verifies the remaining analysis assets, non-skipped qualitative rows also write separate keyphrase rows in `evaluation_analysis_keyphrases`
- the verifier now proves the materialized faculty, subject, department, and university result rows rather than only checking Phase 1 intermediates
- every seeded qualitative row persists `analysis_source = primary`
- the shared seeded below-threshold row persists `low_confidence = true`
- non-skipped keyphrase rows inherit the parent authoritative sentiment and do not persist keyphrase-level `analysis_source` or `confidence_score`
- running the verification must not create new pending evaluator rows for the seeded student or department-head QA accounts
- because the analysis QA slice reuses the same evaluator accounts, Evaluation History may contain extra submitted rows after seeding, but the pending queues must stay clean

## Expected Values

### Shared period

- template mode: `shared`
- faculty: `Glende Brazil`
- original weights:
  - `student`: `30 / 60`
  - `department_head`: `30 / 60`
- normalized weights:
  - `student`: `33.3333 / 66.6667`
  - `department_head`: `33.3333 / 66.6667`

Question accumulators:

- `student` question 1: sum `5.0000`, count `1`, average `5.0000`
- `student` question 2: sum `3.0000`, count `1`, average `3.0000`
- `student` question 3: sum `4.0000`, count `1`, average `4.0000`
- `department_head` question 1: sum `3.0000`, count `1`, average `3.0000`
- `department_head` question 2: sum `1.0000`, count `1`, average `1.0000`
- `department_head` question 3: sum `2.0000`, count `1`, average `2.0000`

Criterion accumulators:

- `student` criterion 1: average `4.0000`, normalized weight `33.3333`, weighted sum `1.3333`
- `student` criterion 2: average `4.0000`, normalized weight `66.6667`, weighted sum `2.6667`
- `department_head` criterion 1: average `2.0000`, normalized weight `33.3333`, weighted sum `0.6667`
- `department_head` criterion 2: average `2.0000`, normalized weight `66.6667`, weighted sum `1.3333`

Subject quantitative intermediates:

- subject question 1: sum `5.0000`, count `1`, average `5.0000`
- subject question 2: sum `3.0000`, count `1`, average `3.0000`
- subject question 3: sum `4.0000`, count `1`, average `4.0000`

Qualitative expectations:

- qualitative response count: `2`
- no skipped rows
- no truncated rows
- one shared row must stay below threshold on the primary model:
  - text: `Some lessons helped, some did not.`
  - expected outcome: `analysis_source = primary`, `low_confidence = true`, and `primary_confidence_score < 0.55`

### Separate period

- template mode: `separate`
- faculty: `Christine Gepiga`
- original weights:
  - `student`: `60 / 40`
  - `department_head`: `20 / 20`
- normalized weights:
  - `student`: `60 / 40`
  - `department_head`: `50 / 50`

Question accumulators:

- `student` question 1: sum `10.0000`, count `2`, average `5.0000`
- `student` question 2: sum `6.0000`, count `2`, average `3.0000`
- `student` question 3: sum `8.0000`, count `2`, average `4.0000`
- `department_head` question 1: sum `7.0000`, count `1`, average `7.0000`
- `department_head` question 2: sum `5.0000`, count `1`, average `5.0000`

Criterion accumulators:

- `student` criterion 1: average `4.0000`, normalized weight `60.0000`, weighted sum `2.4000`
- `student` criterion 2: average `4.0000`, normalized weight `40.0000`, weighted sum `1.6000`
- `department_head` criterion 1: average `7.0000`, normalized weight `50.0000`, weighted sum `3.5000`
- `department_head` criterion 2: average `5.0000`, normalized weight `50.0000`, weighted sum `2.5000`

Subject quantitative intermediates:

- first subject question 1: sum `4.0000`, count `1`, average `4.0000`
- first subject question 2: sum `2.0000`, count `1`, average `2.0000`
- first subject question 3: sum `3.0000`, count `1`, average `3.0000`
- second subject question 1: sum `6.0000`, count `1`, average `6.0000`
- second subject question 2: sum `4.0000`, count `1`, average `4.0000`
- second subject question 3: sum `5.0000`, count `1`, average `5.0000`

Qualitative expectations:

- qualitative response count: `3`
- skipped qualitative rows: `1`
- truncated qualitative rows: `1`
- the separate student historical-import row should persist with `skip_reason = below_minimum_length`
- the separate student long-answer row should persist with `truncated = true`
- the separate department-head sanitized row should persist as:
  - `The class had uneven support and confusing lessons.`
  - `Second line`
- extracted keyphrase rows for that sanitized response should inherit the parent authoritative sentiment and keep `analysis_source = NULL`

## SQL Spot Checks

List the seeded analysis periods:

```sql
SELECT id, state, template_mode, summary_snapshot
FROM evaluation_periods
WHERE JSON_EXTRACT(summary_snapshot, '$.seed_key') = 'dev_manual_qa_analysis_pipeline_v1';
```

Check the run rows:

```sql
SELECT id, period_id, status, weight_normalization_applied, original_weights, normalized_weights
FROM evaluation_analysis_runs
WHERE period_id IN (
  SELECT id
  FROM evaluation_periods
  WHERE JSON_EXTRACT(summary_snapshot, '$.seed_key') = 'dev_manual_qa_analysis_pipeline_v1'
)
ORDER BY period_id;
```

Check the quantitative accumulators:

```sql
SELECT run_id, faculty_id, evaluator_role, template_question_id, quantitative_sum, response_count, question_average
FROM evaluation_analysis_quantitative_accumulators
WHERE run_id IN (
  SELECT id
  FROM evaluation_analysis_runs
  WHERE period_id IN (
    SELECT id
    FROM evaluation_periods
    WHERE JSON_EXTRACT(summary_snapshot, '$.seed_key') = 'dev_manual_qa_analysis_pipeline_v1'
  )
)
ORDER BY run_id, evaluator_role, template_question_id;
```

Check the criterion accumulators:

```sql
SELECT run_id, faculty_id, evaluator_role, criterion_id, question_average_map, criterion_average, criterion_weight, criterion_weight_normalized, weighted_sum, question_count
FROM evaluation_analysis_quantitative_criterion_accumulators
WHERE run_id IN (
  SELECT id
  FROM evaluation_analysis_runs
  WHERE period_id IN (
    SELECT id
    FROM evaluation_periods
    WHERE JSON_EXTRACT(summary_snapshot, '$.seed_key') = 'dev_manual_qa_analysis_pipeline_v1'
  )
)
ORDER BY run_id, evaluator_role, criterion_id;
```

Check the subject quantitative intermediates:

```sql
SELECT run_id, faculty_id, subject_id, template_question_id, quantitative_sum, response_count, question_average
FROM evaluation_analysis_subject_quantitative_accumulators
WHERE run_id IN (
  SELECT id
  FROM evaluation_analysis_runs
  WHERE period_id IN (
    SELECT id
    FROM evaluation_periods
    WHERE JSON_EXTRACT(summary_snapshot, '$.seed_key') = 'dev_manual_qa_analysis_pipeline_v1'
  )
)
ORDER BY run_id, subject_id, template_question_id;
```

Check the qualitative rows:

```sql
SELECT run_id, evaluator_role, raw_text, skipped, skip_reason, truncated, analysis_source, low_confidence, primary_confidence_score, confidence_score
FROM evaluation_analysis_responses
WHERE run_id IN (
  SELECT id
  FROM evaluation_analysis_runs
  WHERE period_id IN (
    SELECT id
    FROM evaluation_periods
    WHERE JSON_EXTRACT(summary_snapshot, '$.seed_key') = 'dev_manual_qa_analysis_pipeline_v1'
  )
)
ORDER BY run_id, evaluator_role, id;
```

Check the keyphrase rows:

```sql
SELECT
  qr.run_id,
  qr.evaluator_role,
  qr.raw_text,
  qk.keyphrase_index,
  qk.keyphrase_text,
  qk.normalized_keyphrase,
  qk.sentiment_source,
  qk.sentiment_label,
  qk.analysis_source,
  qk.confidence_score,
  qk.low_confidence
FROM evaluation_analysis_keyphrases AS qk
JOIN evaluation_analysis_responses AS qr
  ON qr.id = qk.analysis_response_id
WHERE qr.run_id IN (
  SELECT id
  FROM evaluation_analysis_runs
  WHERE period_id IN (
    SELECT id
    FROM evaluation_periods
    WHERE JSON_EXTRACT(summary_snapshot, '$.seed_key') = 'dev_manual_qa_analysis_pipeline_v1'
  )
)
ORDER BY qr.run_id, qr.evaluator_role, qr.id, qk.keyphrase_index;
```

Expected keyphrase-row shape:

- inherited rows keep `sentiment_source = inherited`, `analysis_source = NULL`, `confidence_score = NULL`, and `low_confidence = 0`
- `normalized_keyphrase` always stores either the trusted spaCy lemma form or the lowercase surface-form fallback

For IP-7 result-table spot checks, continue with the phase checklist in [docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-07-aggregation-and-result-materialization-checklist.md](/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-07-aggregation-and-result-materialization-checklist.md).

Current seeded observation:

- the shared seeded answer-level low-confidence row persisted `analysis_source = primary` with `low_confidence = true`
- the separate seeded sanitized row persisted inherited keyphrase rows only

Recorded Docker-backed outcomes from the rebuilt backend image:

- seeded runs:
  - Gemini disabled first pass: `shared period_id=2 run_id=1 lifecycle=ended analysis=completed status=completed`
  - Gemini disabled first pass: `separate period_id=3 run_id=2 lifecycle=ended analysis=completed status=completed`
  - Gemini disabled rerun: both periods stayed replay-safe with `lifecycle=noop analysis=noop`
- response-level counts:
  - `period_id=2 analysis_source=primary count_rows=2`
  - `period_id=3 analysis_source=primary count_rows=3`
- keyphrase-level counts:
  - `period_id=2 analysis_source=NULL sentiment_source=inherited count_rows>=1`
  - `period_id=3 analysis_source=NULL sentiment_source=inherited count_rows>=1`

## Rerun And Reset Guidance

- Rerun the seed command whenever you want a fresh analysis QA slice.
- Rerun the verification script whenever you want to confirm the persisted analysis state again.
- The seed refreshes only its own analysis QA slice.
- The verification script is replay-safe. A completed run remains completed and no duplicate run row should appear for the same seeded period.

## Troubleshooting

- `analysis_pipeline_enabled is off`
  - enable `ANALYSIS_PIPELINE_ENABLED=true` in the backend environment, restart the backend, and rerun the script
- missing staged sentiment release
  - restore or stage the configured release under `apps/backend/models/sentiment/releases/`
- evaluator queue shows extra pending rows after verification
  - this is not expected behavior
  - confirm the backend build includes the overdue end-job and pending-filter fixes
  - `GET /api/v1/me/evaluations/pending?role=student|department_head` should still return only actionable rows
  - `GET /api/v1/me/evaluations/overview?role=student|department_head` should drive the queue empty states when no active schedule remains
