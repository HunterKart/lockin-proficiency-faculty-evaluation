# Analysis Pipeline IP-08 Startup Reconciliation Checklist

**Status:** Planned

Use this checklist when `IP-8` lands.

## Before You Start

- `IP-7` must already be complete.
- Choose a recent cutover timestamp that is easy to observe locally.

## Checklist

- Restart with a stranded `IN_PROGRESS` run and confirm it is re-enqueued.
- Restart with an ended period older than cutover and confirm it is not re-enqueued.
- Confirm stranded runs do not remain indefinitely non-terminal.
- Confirm reconciliation work stays on the `analysis` queue.

## Evidence To Record

- Exact integration test command and result
- Example run IDs and timestamps checked manually
- Any cutover-filtering or replay issues

