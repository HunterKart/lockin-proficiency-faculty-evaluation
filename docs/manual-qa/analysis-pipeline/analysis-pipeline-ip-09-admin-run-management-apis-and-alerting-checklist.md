# Analysis Pipeline IP-09 Admin Run-Management APIs And Alerting Checklist

**Status:** Completed

Use this checklist to manually verify the landed `IP-9` admin run-management and alerting APIs.

## Before You Start

- `IP-8` must already be complete.
- Prepare fixtures for one `FAILED`, one `COMPLETED` with visible materialized results, one `COMPLETED` with no visible results, and one `COMPLETED/PARTIAL` run.
- Run the backend with `ANALYSIS_PIPELINE_ENABLED=true`.
- Sign in as a `UNIVERSITY_ADMIN` account that belongs to the same university as the seeded runs.

## Checklist

1. Run the automated checkpoint first:
   `pytest apps/backend/tests/integration/test_evaluation_analysis_admin_api.py -q`
   Expected result: `8 passed`.
2. Request `GET /api/v1/evaluations/analysis/runs` as the seeded university admin.
   Expected result: `200 OK` with one row each for the seeded `FAILED`, `COMPLETED`, and `COMPLETED/PARTIAL` runs, including real `period_label`, `school_year_label`, `semester`, `assessment_period`, `status`, `triggered_at`, `completed_at`, `can_rerun`, and `requires_explicit_escalation` fields.
3. Request `GET /api/v1/evaluations/analysis/runs/{partial_run_id}` for the seeded `COMPLETED/PARTIAL` run.
   Expected result: `200 OK` with exact `batch_summary`, `fallback_summary`, `error_count`, and `error_summary` content, plus `has_incomplete_results_warning=true`, `can_rerun=false`, and `requires_explicit_escalation=true`.
4. Request `POST /api/v1/evaluations/analysis/runs/{failed_run_id}/rerun`.
   Expected result: `202 Accepted`; the run resets to `pending`, prior batch state is cleared, and the period is re-queued once.
5. Request `POST /api/v1/evaluations/analysis/runs/{completed_run_id}/rerun`.
   Expected result: `409 Conflict` with error code `ANALYSIS_RUN_RERUN_NOT_ALLOWED`, message `Only failed analysis runs can be re-triggered.`, and meta `{"status":"completed"}`.
6. Request `POST /api/v1/evaluations/analysis/runs/{partial_run_id}/escalate-to-failed`.
   Expected result: `200 OK`; the run status becomes `failed`, the latest `error_summary` entry records the `admin_escalation` event and actor user id, and an audit log row is written for the escalation.
7. Inspect inbox notifications and queued email jobs after one seeded `FAILED` run alert, one seeded `COMPLETED/PARTIAL` run alert, and one manual escalation.
   Expected result: the admin receives two action types, `EVALUATION_ANALYSIS_RUN_FAILED` and `EVALUATION_ANALYSIS_RUN_COMPLETED_PARTIAL`; the seeded failed run plus escalation produce two failed notifications total, and email dispatch is queued once per alertable event for recipients with email addresses.
8. Inspect inbox notifications and queued email jobs after the seeded successful `COMPLETED` run with visible results.
   Expected result: faculty with materialized faculty results, department heads, and university admins in the same university receive `EVALUATION_ANALYSIS_RESULTS_AVAILABLE`; users in other universities and faculty without materialized results do not receive it. The no-visible-results run does not create this notification.

## Evidence To Record

- Automated checkpoint:
  `pytest apps/backend/tests/integration/test_evaluation_analysis_admin_api.py -q`
  Recorded session result on `2026-04-06`: `8 passed`.
- Cross-phase regression sweep:
  `pytest apps/backend/tests/integration/test_evaluation_analysis_admin_api.py apps/backend/tests/unit/test_evaluation_analysis_runs.py apps/backend/tests/integration/test_evaluation_analysis_runs.py apps/backend/tests/integration/test_evaluation_analysis_aggregation.py apps/backend/tests/integration/test_evaluation_analysis_reconciliation.py apps/backend/tests/integration/test_analysis_pipeline_qa.py apps/backend/tests/integration/test_evaluation_assignment_notifications.py -q`
  Recorded session result on `2026-04-06`: `48 passed`.
- Example `GET /api/v1/evaluations/analysis/runs` response payload for the seeded admin university.
- Example `GET /api/v1/evaluations/analysis/runs/{partial_run_id}` response payload showing batch, fallback, and error counts.
- The exact `409` rerun rejection payload for the seeded `COMPLETED` run.
- Notification rows or inbox screenshots plus queued-email evidence for failed, partial, escalated, and results-available runs.
- Any mismatch between expected notification counts and observed inbox or email side effects.
