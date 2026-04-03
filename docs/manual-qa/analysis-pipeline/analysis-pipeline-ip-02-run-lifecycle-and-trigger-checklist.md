# Analysis Pipeline IP-02 Run Lifecycle And Trigger Checklist

**Status:** Planned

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

