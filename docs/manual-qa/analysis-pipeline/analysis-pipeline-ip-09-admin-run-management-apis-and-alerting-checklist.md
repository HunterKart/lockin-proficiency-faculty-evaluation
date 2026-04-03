# Analysis Pipeline IP-09 Admin Run-Management APIs And Alerting Checklist

**Status:** Planned

Use this checklist when `IP-9` lands.

## Before You Start

- `IP-8` must already be complete.
- Prepare fixtures for one `FAILED`, one `COMPLETED`, and one `COMPLETED/PARTIAL` run.

## Checklist

- Confirm admins can list runs with real metadata.
- Confirm admins can open run detail with batch, fallback, and error counts.
- Confirm rerun succeeds only for `FAILED`.
- Confirm rerun of `COMPLETED` is rejected with the exact domain contract.
- Confirm `COMPLETED/PARTIAL` escalation is explicit and auditable.
- Confirm `FAILED` and `COMPLETED/PARTIAL` generate both inbox and email side effects.

## Evidence To Record

- Exact integration test command and result
- Example API responses inspected manually
- Any notification side-effect mismatches

