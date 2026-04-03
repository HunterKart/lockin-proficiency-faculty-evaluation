# Analysis Pipeline IP-07 Aggregation And Result Materialization Checklist

**Status:** Planned

Use this checklist when `IP-7` lands.

## Before You Start

- `IP-6b` must already be complete.
- Prepare one hand-calculable data set with composite scoring and one single-source case.

## Checklist

- Confirm faculty, subject, department, and university rows materialize.
- Confirm subject rows remain quantitative-only.
- Confirm 60/40 calculations match hand calculations exactly.
- Confirm `score_composition` uses only approved enum values.
- Confirm `partial_fallback` is stored separately from `score_composition`.
- Confirm `faculty_with_no_results` and `low_confidence_response_count` are correct.

## Evidence To Record

- Exact integration test command and result
- Example result row IDs checked manually
- Any rollup or composition mismatches

