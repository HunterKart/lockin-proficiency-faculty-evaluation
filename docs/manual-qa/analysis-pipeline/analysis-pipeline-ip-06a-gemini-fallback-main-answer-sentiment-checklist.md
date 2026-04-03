# Analysis Pipeline IP-06A Gemini Fallback Main Answer Sentiment Checklist

**Status:** Planned

Use this checklist when `IP-6a` lands.

## Before You Start

- `IP-5` must already be complete.
- Prepare one below-threshold answer and one forced Gemini-failure scenario.

## Checklist

- Confirm below-threshold answers route to Gemini only when eligible.
- Confirm Gemini success changes only authoritative final fields.
- Confirm `primary_*` fields remain unchanged after Gemini success.
- Confirm Gemini failure yields `analysis_source = primary_fallback`.
- Confirm Gemini failure sets `low_confidence = true`.
- Confirm structured logs stay metadata-only.
- Confirm malformed Gemini payloads are rejected.

## Evidence To Record

- Exact unit and integration test commands and results
- Example run or response IDs checked manually
- Any logging or payload-normalization issues

