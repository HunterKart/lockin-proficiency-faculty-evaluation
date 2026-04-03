# Analysis Pipeline IP-02 Run Lifecycle And Trigger Checklist

**Status:** Completed

Use this checklist when `IP-2` lands.

## Before You Start

- `IP-1` must already be complete.
- Use a test environment where ending an evaluation period is safe.

## Checklist

- End one eligible period and confirm exactly one analysis run is created.
- Re-trigger the same ended period path and confirm duplicate handling is replay-safe.
- Test a zero-response period and confirm it ends with terminal success and `no_responses = true`.
- Confirm preflight failures stop before any batch is created.
- Confirm `COMPLETED/PARTIAL` is distinguishable from `COMPLETED`.
- Confirm actionable error summaries are stored for preflight failures.

## Evidence To Record

- Exact unit and integration test commands and results
- Run IDs and terminal states checked manually
- Any retry or run-state anomalies observed

## Recorded Evidence

- `pytest apps/backend/tests/unit/test_evaluation_analysis_runs.py apps/backend/tests/integration/test_evaluation_analysis_runs.py -q` passed (`7 passed`).
- `REDIS_URL=memory:// apps/backend/.venv/bin/python -m pytest -q apps/backend/tests` passed (`475 passed`) after moving the reusable integration fixtures into `tests.integration.shared_fixtures`, loading that plugin from the root backend conftest, and removing the duplicate `pytest_plugins` declaration from `tests/test_tickets_visibility.py`.
- `make fmt`, `make lint`, `make typecheck`, `make ci`, and `cd apps/frontend && npm run build` passed after the phase-local import-order fixes, the shared-fixture centralization, and the follow-up cleanup of the two pre-existing backend Ruff import-order failures that were blocking merge readiness.
- Automated coverage confirmed one ended-period trigger creates one pending run, duplicate trigger attempts keep the run count at `1`, and the completed run reaches terminal `completed`.
- Automated coverage confirmed zero-response periods finish as terminal success with `no_responses = true` and no batch or result rows.
- Automated coverage confirmed preflight failures stop before batch creation and persist actionable `error_summary` payloads on the run.
- `COMPLETED/PARTIAL` terminal-state derivation remains explicitly covered in unit tests even though `IP-2` keeps batch work stubbed.
- No retry, run-state, or suite-collection anomalies were observed after the recovery rerun.
