# Analysis Pipeline Admin Run Management Checklist

**Status:** Ready for manual QA (`IP-11` landed on `2026-04-06`; automated validation passed, manual UI verification still required)

Use this checklist for the live `IP-11` admin run-management wiring.

## Purpose And Scope

- Validate the admin-facing run-management surface only.
- Confirm list, detail, rerun, escalation, and failure-state behavior.

## Before You Start

- `IP-9` and `IP-10` must already be complete.
- Seed and verify the shared analysis QA dataset first by following [analysis-pipeline-seed-and-checklist.md](/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/docs/manual-qa/analysis-pipeline/analysis-pipeline-seed-and-checklist.md).
- Ensure the local frontend is pointed at a backend with `analysis_pipeline_enabled = true` and real analysis data.
- Start the frontend and authenticate as a university admin.

## Fixture And Role Requirements

- Use the seeded university-admin account:
  - username: `uclm.helen.bautista`
  - password: `AdminWork7!`
  - pin: `482915`
- Prepare at least one `FAILED`, one `COMPLETED`, and one `COMPLETED/PARTIAL` run in the same tenant.
- Make sure each seeded run has visible `period_label`, timestamps, and detail metadata in the admin endpoints.

## Automated Validation Already Recorded

- `npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/analysis-admin-run-management.test.tsx` passed on `2026-04-06`.
- `npm --prefix apps/frontend run build` passed on `2026-04-06`.

## Checklist

1. Open `/university-admin/dashboard?view=analysis_runs`.
   Expected result: the page heading is `Analysis Runs`, the table shows real run rows, and each row includes period metadata plus a status badge.
2. Reload the page once with the network tab open or with a deliberate slow backend response.
   Expected result: a loading state appears instead of a blank table; if the backend returns no rows, the page shows `No analysis runs yet`; if the request fails, the page shows an explicit request-failure state instead of stale content.
3. Open a seeded `FAILED` run from the table.
   Expected result: the detail dialog shows batch counts, fallback counts, any returned error summary entries, and a visible `Rerun analysis` button.
4. Trigger `Rerun analysis` for the failed run and wait for the detail view to refetch.
   Expected result: the UI shows a success toast, the run refetches, and the rerun path stays available only as long as the backend still reports the run as rerunnable.
5. Open a seeded `COMPLETED/PARTIAL` run.
   Expected result: the dialog shows the incomplete-results warning, does not show `Rerun analysis`, and exposes `Escalate to failed`.
6. Trigger `Escalate to failed` for the partial run and wait for the detail view to refetch.
   Expected result: the UI shows a success toast, the run transitions to a failed-like state from the frontend perspective, and `Rerun analysis` becomes available only after the backend reflects the escalation.
7. Open a seeded `COMPLETED` run.
   Expected result: the dialog shows a locked informational state, does not show `Rerun analysis`, and does not show `Escalate to failed`.
8. If your environment surfaces inbox or email side effects from IP-9, verify the same run actions there.
   Expected result: the observed operator-facing follow-up remains consistent with backend behavior for failed and escalated runs.

## Optional API Spot Checks

- Confirm the list view matches `GET /api/v1/evaluations/analysis/runs`.
- Confirm the detail dialog matches `GET /api/v1/evaluations/analysis/runs/{run_id}` after rerun or escalation refetches.

## Known Exclusions

- Results dashboards and insights pages
- AI Suggestions pages

## Evidence To Record

- Exact route verified, account used, and the run ids exercised.
- Whether the page showed loading, empty, failure, rerun, escalation, and locked states as expected.
- Exact frontend integration test command and result.
- Build command result.
- Any backend-side evidence captured for rerun or escalation, including request ids or notification traces if relevant.
