# Analysis Pipeline IP-10 Result Query APIs Checklist

**Status:** Completed

Use this checklist to manually verify the landed `IP-10` result-query APIs.

## Before You Start

- `IP-9` must already be complete.
- Run the backend with `ANALYSIS_PIPELINE_ENABLED=true`.
- Prepare one completed run with combined data, one single-source student run, and one `COMPLETED/PARTIAL` run.
- Sign in with:
  - one `FACULTY` account for the faculty scope endpoints
  - one `DEPARTMENT_HEAD` account in the seeded department for the department scope endpoints
  - one `UNIVERSITY_ADMIN` account in the same university for the university scope endpoints

## Checklist

1. Run the automated checkpoint first:
   `pytest apps/backend/tests/integration/test_evaluation_analysis_results_api.py -q`
   Expected result: `25 passed`.
2. As the seeded faculty user, request:
   - `GET /api/v1/evaluations/analysis/results/faculty/summary?timeframe_id=<completed_timeframe_id>`
   - `GET /api/v1/evaluations/analysis/results/faculty/summary?timeframe_id=<completed_timeframe_id>&evaluator_source=student`
   - `GET /api/v1/evaluations/analysis/results/faculty/summary?timeframe_id=<completed_timeframe_id>&evaluator_source=department_head`
     Expected result: `200 OK` for all three requests, the exact top-level keys stay `scope`, `period`, `evaluator_source`, `incomplete_result_warning`, `empty_state`, `summary`, `collections`, and the quantitative or overall scores differ across `combined`, `student`, and `department_head` without creating a new run or mutating retained rows.
3. As the seeded faculty user, request `GET /api/v1/evaluations/analysis/results/faculty/detail?timeframe_id=<completed_timeframe_id>`.
   Expected result: `200 OK` with one `subject_results` row for the seeded student-taught subject and two `qualitative_responses` rows in the combined view; the `student` filter returns exactly one qualitative response row.
4. As the seeded department-head user, request:
   - `GET /api/v1/evaluations/analysis/results/department/summary?timeframe_id=<completed_timeframe_id>`
   - `GET /api/v1/evaluations/analysis/results/department/detail?timeframe_id=<completed_timeframe_id>`
     Expected result: `200 OK`; the summary exposes the same stable envelope with department-scoped counts and preview collections, and the detail response lists the seeded faculty member rather than dashboard-shaped placeholder arrays.
5. As the seeded university-admin user, request:
   - `GET /api/v1/evaluations/analysis/results/university/summary?timeframe_id=<completed_timeframe_id>`
   - `GET /api/v1/evaluations/analysis/results/university/detail?timeframe_id=<completed_timeframe_id>`
     Expected result: `200 OK`; the summary and detail responses keep the same stable envelope and list real department result rows with backend identifiers, not local frontend directory keys.
6. As the seeded faculty user, request `GET /api/v1/evaluations/analysis/results/faculty/summary?timeframe_id=<partial_timeframe_id>`.
   Expected result: `200 OK` with `incomplete_result_warning = {"has_warning": true, "run_status": "completed_partial"}`.
7. As the seeded faculty user, request `GET /api/v1/evaluations/analysis/results/faculty/summary?timeframe_id=<single_source_timeframe_id>&evaluator_source=department_head`.
   Expected result: `200 OK` with the same stable envelope, `empty_state = {"is_empty": true, "reason": "no_results_for_filter"}`, and empty collections instead of `404` or an ad hoc error payload.
8. Exercise the negative contracts:
   - as the seeded `FACULTY` user, request `GET /api/v1/evaluations/analysis/results/university/summary?timeframe_id=<completed_timeframe_id>`
   - as a `DEPARTMENT_HEAD` user with no `department_id`, request `GET /api/v1/evaluations/analysis/results/department/summary?timeframe_id=<completed_timeframe_id>`
   - with `ANALYSIS_PIPELINE_ENABLED=false`, request `GET /api/v1/evaluations/analysis/results/university/summary?timeframe_id=<completed_timeframe_id>` as the seeded `UNIVERSITY_ADMIN`
     Expected result: the three responses stay user-safe and explicit: `403 FORBIDDEN`, `409 ANALYSIS_SCOPE_UNAVAILABLE`, and `404 ANALYSIS_PIPELINE_DISABLED`, each with the standard error envelope and request id.
9. Exercise the default timeframe-resolution path:
   - as the seeded `FACULTY` user, request `GET /api/v1/evaluations/analysis/results/faculty/summary` with no `timeframe_id`
   - as the same user, request `GET /api/v1/evaluations/analysis/results/faculty/summary?timeframe_id=<foreign_university_timeframe_id>` against a completed run from another university
     Expected result: the missing-selector request resolves to the latest visible run inside the caller's own university, and the foreign-timeframe request does not leak tenant metadata; it returns the same empty envelope shape with `empty_state.reason = "no_completed_run"`.
10. Compare the inspected payloads against the current frontend shells.
    Expected result: the backend contract stays backend-native and normalized; it does not expose placeholder `trends[]`, `words[]`, `reportSections`, local department keys, or similar UI-only view-model shapes. The carried-forward frontend gaps remain `CG-1` through `CG-6` plus the UI-only source-token mapping noted for `IP-11`.

## Evidence To Record

- Automated checkpoint:
  `pytest apps/backend/tests/integration/test_evaluation_analysis_results_api.py -q`
  Recorded session result on `2026-04-10`: `25 passed`.
- Backend lint follow-up:
  `apps/backend/.venv/bin/ruff check apps/backend/app/api/v1/endpoints/evaluations_analysis_results.py apps/backend/app/services/evaluations/analysis_results.py apps/backend/app/services/evaluations/analysis_aggregation.py apps/backend/app/schemas/evaluations/analysis_results.py apps/backend/tests/integration/test_evaluation_analysis_results_api.py apps/backend/app/api/v1/router.py`
  Recorded session result on `2026-04-06`: `All checks passed!`.
- Example faculty summary, faculty detail, department detail, and university summary envelopes captured from a live authenticated run.
- Example `403`, `404`, and `409` error envelopes captured from a live authenticated run.
- Example missing-selector latest-run envelope and foreign-timeframe empty envelope captured from a live authenticated run.
- Confirmation that the filtered requests did not create a new run or mutate retained accumulator or qualitative rows.
- The carried-forward frontend adaptation gaps for `IP-11`: `CG-1` through `CG-6` plus the source-token mapping gap (`students` and `dept_head` remain frontend-only labels).

## Manual QA Status

- Manual QA was not run directly in this session.
- Remaining human path:
  - environment: local backend with auth enabled and `ANALYSIS_PIPELINE_ENABLED=true`
  - accounts or data: one seeded `FACULTY`, one seeded `DEPARTMENT_HEAD`, and one seeded `UNIVERSITY_ADMIN` in the same university plus completed, partial, and single-source runs
  - expected result: each endpoint returns the stable normalized envelope above, the partial run surfaces the warning contract, and the single-source filtered request returns an explicit empty envelope rather than an error
