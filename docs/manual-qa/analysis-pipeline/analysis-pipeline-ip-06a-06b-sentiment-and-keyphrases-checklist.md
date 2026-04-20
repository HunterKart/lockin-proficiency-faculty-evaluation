# Analysis Pipeline IP-06A-06B Sentiment And Keyphrases Checklist

**Status:** Planned

Use this checklist when the approved `IP-6a-6b` bundle lands.

## Before You Start

- `IP-5` must already be complete.
- Local staged sentiment release and spaCy keyphrase-runtime assets must be available.

## Checklist

- Confirm the answer-level primary-only low-confidence path passes all `IP-6a` expectations.
- Confirm the keyphrase path passes all `IP-6b` expectations.
- Confirm metadata-only logging still holds after bundling.
- Confirm the approved local spaCy model is used.
- Confirm no runtime asset downloads occur.
- Confirm both underlying checkpoints are closed in the same tranche.

## Evidence To Record

- Exact unit and integration test commands and results
- Underlying `IP-6a` and `IP-6b` status updates made
- Any cross-phase regression observed
