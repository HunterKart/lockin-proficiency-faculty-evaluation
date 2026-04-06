# Analysis Pipeline IP-08 Startup Reconciliation Checklist

**Status:** Completed

Use this checklist as the primary manual-QA artifact for `IP-8`.

Latest direct execution: `2026-04-06` on the running Docker dev stack.

## Required Environment

- `IP-7` must already be complete.
- Backend migrations must already be applied.
- Redis, MySQL, the backend app, `analysis-worker`, and `analysis-ml-worker` must already be available.
- On Docker, `docker compose -f infra/docker-compose.dev.yml ps` should show `worker`, `analysis-worker`, and `analysis-ml-worker` running before the temporary reconciliation restart begins.
- Use an explicit recent cutover timestamp so the post-cutover and pre-cutover paths are both observable.
- Keep `ANALYSIS_PIPELINE_ENABLED=true` and `ANALYSIS_PIPELINE_RECONCILIATION_ENABLED=true` for the restart under test.
- `IP-8` only re-enqueues `IN_PROGRESS` runs that are actually stale. Use a `started_at` value comfortably older than the current `analysis` job timeout window (`120` seconds) and the `analysis-ml` batch timeout window (`600` seconds).

## Automated Evidence Already Recorded

- `pytest apps/backend/tests/integration/test_evaluation_analysis_reconciliation.py -q` passed (`8 passed`).
- `apps/backend/.venv/bin/ruff check apps/backend/app/main.py apps/backend/app/jobs/evaluation_analysis.py apps/backend/app/services/evaluations/analysis_runs.py apps/backend/tests/integration/test_evaluation_analysis_reconciliation.py` passed.

## Manual QA Steps

1. Seed the reusable analysis QA data and run it once so the database contains ended periods and completed runs to mutate.

```bash
cd apps/backend
./.venv/bin/python scripts/seed_evaluator_execution_qa.py --include-analysis
ANALYSIS_PIPELINE_ENABLED=true ANALYSIS_PIPELINE_GEMINI_ENABLED=false ./.venv/bin/python scripts/run_analysis_pipeline_qa.py
```

Expected result:

- The shared and separate analysis QA periods exist under the seed key `dev_manual_qa_analysis_pipeline_v1`.
- The seeded verifier finishes with `status=completed`.
- Two completed analysis runs now exist and can be repurposed for startup-reconciliation QA.

2. Pick one seeded run to strand after cutover and one seeded period to leave ended before cutover with no run.

```sql
SELECT
  r.id AS run_id,
  r.period_id,
  JSON_UNQUOTE(JSON_EXTRACT(p.summary_snapshot, '$.seed_variant')) AS seed_variant,
  r.status,
  p.end_at
FROM evaluation_analysis_runs AS r
JOIN evaluation_periods AS p
  ON p.id = r.period_id
WHERE JSON_EXTRACT(p.summary_snapshot, '$.seed_key') = 'dev_manual_qa_analysis_pipeline_v1'
ORDER BY r.id;
```

Expected result:

- Exactly two seeded run rows exist.
- Record one `run_id` and `period_id` pair for the stranded post-cutover path.
- Record the other `period_id` for the pre-cutover no-run path.

3. Mutate the seeded rows for the restart test.

Replace `<STRANDED_RUN_ID>`, `<STRANDED_PERIOD_ID>`, `<PRE_CUTOVER_PERIOD_ID>`, `<POST_CUTOVER_END_AT>`, and `<PRE_CUTOVER_END_AT>` with concrete values. Use a `POST_CUTOVER_END_AT` later than your chosen cutover and a `PRE_CUTOVER_END_AT` earlier than it. Set the stranded run's `started_at` to at least several minutes before the restart so it is clearly stale.

If you are reusing a previously completed seeded run, clear its persisted intermediate and materialized rows first. With the current transaction boundaries, a true stale `IN_PROGRESS` batch does not retain committed batch outputs; leaving completed-run rows in place creates a false duplicate-row failure during this synthetic restart test.

```sql
DELETE FROM evaluation_analysis_keyphrases
WHERE analysis_response_id IN (
  SELECT id
  FROM evaluation_analysis_responses
  WHERE run_id = <STRANDED_RUN_ID>
);

DELETE FROM evaluation_analysis_responses
WHERE run_id = <STRANDED_RUN_ID>;

DELETE FROM evaluation_analysis_quantitative_criterion_accumulators
WHERE run_id = <STRANDED_RUN_ID>;

DELETE FROM evaluation_analysis_subject_quantitative_accumulators
WHERE run_id = <STRANDED_RUN_ID>;

DELETE FROM evaluation_analysis_quantitative_accumulators
WHERE run_id = <STRANDED_RUN_ID>;

DELETE FROM evaluation_analysis_faculty_composite_results
WHERE run_id = <STRANDED_RUN_ID>;

DELETE FROM evaluation_analysis_faculty_qualitative_results
WHERE run_id = <STRANDED_RUN_ID>;

DELETE FROM evaluation_analysis_faculty_quantitative_results
WHERE run_id = <STRANDED_RUN_ID>;

DELETE FROM evaluation_analysis_subject_results
WHERE run_id = <STRANDED_RUN_ID>;

DELETE FROM evaluation_analysis_department_results
WHERE run_id = <STRANDED_RUN_ID>;

DELETE FROM evaluation_analysis_university_results
WHERE run_id = <STRANDED_RUN_ID>;

UPDATE evaluation_analysis_batches
SET status = 'in_progress',
    started_at = DATE_SUB(NOW(), INTERVAL 10 MINUTE),
    completed_at = NULL,
    retry_count = 0,
    error_tier = NULL,
    error_summary = NULL
WHERE run_id = <STRANDED_RUN_ID>;

UPDATE evaluation_analysis_runs
SET status = 'in_progress',
    completed_at = NULL,
    started_at = DATE_SUB(NOW(), INTERVAL 10 MINUTE),
    error_summary = NULL,
    batches_completed = 0,
    batches_skipped = 0
WHERE id = <STRANDED_RUN_ID>;

UPDATE evaluation_periods
SET state = 'ended',
    end_at = '<POST_CUTOVER_END_AT>'
WHERE id = <STRANDED_PERIOD_ID>;

DELETE FROM evaluation_analysis_runs
WHERE period_id = <PRE_CUTOVER_PERIOD_ID>;

UPDATE evaluation_periods
SET state = 'ended',
    end_at = '<PRE_CUTOVER_END_AT>'
WHERE id = <PRE_CUTOVER_PERIOD_ID>;
```

Expected result:

- The stranded run remains the only run row for `<STRANDED_PERIOD_ID>` and now has `status = in_progress` with a clearly stale `started_at`.
- All intermediate and materialized rows for `<STRANDED_RUN_ID>` are cleared before the restart so the synthetic stranded state matches a real stale `IN_PROGRESS` batch.
- `<PRE_CUTOVER_PERIOD_ID>` is still `ended` but now has no associated analysis run.
- The deleted pre-cutover run cascades its old intermediate and result rows, so the restart is observing a true no-run case.

4. Start a second backend process with reconciliation enabled and the explicit cutover timestamp.

Local example:

```bash
cd apps/backend
ANALYSIS_PIPELINE_ENABLED=true \
ANALYSIS_PIPELINE_RECONCILIATION_ENABLED=true \
ANALYSIS_PIPELINE_RECONCILIATION_CUTOVER_AT=<CUTOVER_AT> \
make dev-backend
```

Docker example:

```bash
docker compose -f infra/docker-compose.dev.yml exec -T \
  -e ANALYSIS_PIPELINE_ENABLED=true \
  -e ANALYSIS_PIPELINE_RECONCILIATION_ENABLED=true \
  -e ANALYSIS_PIPELINE_RECONCILIATION_CUTOVER_AT=<CUTOVER_AT> \
  backend \
  bash -lc '. /opt/venv/bin/activate && exec uvicorn app.main:app --host 0.0.0.0 --port 18011'
```

Expected result:

- The temporary backend process reaches `Application startup complete`, which confirms the startup hook ran.
- Startup reconciliation runs once during that process startup.
- The checked-in `analysis-worker` log shows one analysis job for `<STRANDED_PERIOD_ID>` on the `analysis` queue.
- The checked-in `analysis-ml-worker` log shows one resumed batch job for the stranded `run_id`.
- No analysis job is logged for `<PRE_CUTOVER_PERIOD_ID>`.
- If the chosen container port is already in use, rerun the temporary backend process on any other unused container port; the startup hook still runs before the bind step.

5. Confirm the post-restart run states.

```sql
SELECT
  period_id,
  status,
  started_at,
  completed_at
FROM evaluation_analysis_runs
WHERE period_id IN (<STRANDED_PERIOD_ID>, <PRE_CUTOVER_PERIOD_ID>)
ORDER BY period_id;
```

Expected result:

- `<STRANDED_PERIOD_ID>` still has exactly one run row.
- That run eventually reaches a terminal status, normally `completed` for the seeded no-response path or `completed` after replay-safe recompute for the seeded data you stranded.
- `<PRE_CUTOVER_PERIOD_ID>` still has zero run rows.

6. Confirm exact queue eligibility behavior.

```sql
SELECT
  p.id AS period_id,
  p.end_at,
  r.id AS run_id,
  r.status
FROM evaluation_periods AS p
LEFT JOIN evaluation_analysis_runs AS r
  ON r.period_id = p.id
WHERE p.id IN (<STRANDED_PERIOD_ID>, <PRE_CUTOVER_PERIOD_ID>)
ORDER BY p.id;
```

Expected result:

- The stranded post-cutover period shows one reused `run_id`.
- The pre-cutover ended period still shows `run_id = NULL`.
- No duplicate run row is created during reconciliation.

## Evidence To Record

- Exact `CUTOVER_AT`, `POST_CUTOVER_END_AT`, and `PRE_CUTOVER_END_AT` values used.
- The stranded `run_id` and both `period_id` values checked.
- The worker-log lines showing the queued `analysis` job for the stranded period only.
- The `analysis-ml-worker` log lines showing the resumed batch job for the stranded `run_id`.
- Any cutover-filtering, duplicate-run, or replay issues observed.

## Latest Manual QA Execution Record

- Environment:
  - Docker services already running from `infra/docker-compose.dev.yml`
  - Checked-in split workers present: `worker`, `analysis-worker`, `analysis-ml-worker`
  - Temporary backend startup executed via `docker compose ... exec -e ... backend ... uvicorn app.main:app --port 18011`
- Exact values used:
  - `CUTOVER_AT = 2026-04-05T21:45:00+08:00`
  - `POST_CUTOVER_END_AT = 2026-04-05 21:50:00`
  - `PRE_CUTOVER_END_AT = 2026-04-05 21:40:00`
  - `STRANDED_RUN_ID = 1`
  - `STRANDED_PERIOD_ID = 2`
  - `PRE_CUTOVER_PERIOD_ID = 3`
- Observed worker evidence:
  - `2026-04-06 00:03:03 analysis: evaluation.analysis.run:2 (evaluation-period-2-analysis)`
  - `2026-04-06 00:03:07 analysis-ml: evaluation.analysis.batch:1:0 (evaluation-analysis-run-1-batch-1)`
  - `2026-04-06 00:03:16 analysis: Job OK (evaluation-period-2-analysis)`
- Observed post-run DB state:
  - period `2` reused `run_id = 1` and reached `status = completed`
  - period `3` still had `run_id = NULL`
  - `run_id = 1` rematerialized result rows again (`faculty_composite_results = 1`, `subject_results = 1`, `university_results = 1`)
- Notes:
  - Direct live QA initially exposed a real bug: naive MySQL `started_at` values were being interpreted as UTC, which caused stale `IN_PROGRESS` runs to be skipped as if they were fresh. The fix was applied and the live QA was rerun successfully.
  - A first synthetic rerun attempt also failed falsely when a previously completed seeded run was flipped to `in_progress` without clearing its existing outputs. The checklist now clears those rows first so the manual mutation matches a real stale `IN_PROGRESS` batch.
  - The checked-in Docker worker topology now already includes `analysis-worker` and `analysis-ml-worker`; only the one-off backend startup still needs the temporary reconciliation env overrides because the long-running backend service keeps reconciliation disabled by default.
