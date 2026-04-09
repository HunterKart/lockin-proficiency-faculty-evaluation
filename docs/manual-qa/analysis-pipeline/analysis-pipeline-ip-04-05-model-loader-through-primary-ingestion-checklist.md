# Analysis Pipeline IP-04-05 Model Loader Through Primary Ingestion Checklist

**Status:** Planned

Use this checklist when the approved `IP-4-5` bundle lands.

## Before You Start

- `IP-3` must already be complete.
- The staged sentiment release must be present locally.

## Checklist

- Confirm the standalone loader still passes all `IP-4` expectations.
- Confirm qualitative ingestion passes all `IP-5` expectations.
- Confirm below-threshold primary-only rows still remain `analysis_source = primary`.
- Confirm no Gemini routing or keyphrase work is present.
- Confirm both underlying checkpoints are closed in the same tranche.

## Evidence To Record

- Exact unit and integration test commands and results
- Underlying `IP-4` and `IP-5` status updates made
- Any cross-phase regression observed

