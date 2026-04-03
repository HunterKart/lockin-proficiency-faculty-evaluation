# Analysis Pipeline IP-05 Qualitative Ingestion Primary-Only Checklist

**Status:** Planned

Use this checklist when `IP-5` lands.

## Before You Start

- `IP-4` must already be complete.
- Prepare open-ended answers with both high-confidence and below-threshold primary cases.

## Checklist

- Confirm a run writes both quantitative and qualitative intermediate rows.
- Confirm skipped, truncated, and below-minimum answers retain explicit flags.
- Confirm below-threshold primary-only answers persist with `analysis_source = primary`.
- Confirm those below-threshold primary-only answers keep `low_confidence = false`.
- Confirm authoritative sentiment fields equal `primary_*` fields in this phase.
- Confirm `evaluation_low_confidence_threshold` has no effect on analysis behavior.

## Evidence To Record

- Exact integration test command and result
- Example response IDs checked manually
- Any mismatch between primary and authoritative fields

