# Analysis Pipeline IP-04 Model Loader And Primary Inference Checklist

**Status:** Planned

Use this checklist when `IP-4` lands.

## Before You Start

- `IP-3` must already be complete.
- Ensure the staged sentiment release is present locally.

## Checklist

- Confirm the loader fails fast when a required release file is missing.
- Confirm malformed metadata is rejected explicitly.
- Confirm `label_map.json` is the only label-mapping source.
- Confirm runtime max length is exactly `256`.
- Confirm known input texts return the planned `primary_*` output shape.
- Confirm no DB writes happen in this phase.

## Evidence To Record

- Exact unit test command and result
- Missing-file and malformed-metadata cases exercised
- Any loader initialization caveats

