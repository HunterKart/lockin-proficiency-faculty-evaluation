# Analysis Pipeline IP-10 Result Query APIs Checklist

**Status:** Planned

Use this checklist when `IP-10` lands.

## Before You Start

- `IP-9` must already be complete.
- Prepare one completed run, one single-source run, and one `COMPLETED/PARTIAL` run.

## Checklist

- Confirm each scope exposes one summary endpoint and one insights or detail endpoint.
- Confirm responses use a stable top-level envelope.
- Confirm combined, student-only, and department-head-only filters work without rerunning analysis.
- Confirm valid no-data responses return explicit empty markers instead of `404` or ad hoc failures.
- Confirm the incomplete-result warning is present in partial-run responses.
- Confirm current placeholder dashboard shapes were not copied directly into backend contracts.

## Evidence To Record

- Exact integration test command and result
- Example API envelopes inspected manually
- Any contract gaps carried forward to `IP-11`

