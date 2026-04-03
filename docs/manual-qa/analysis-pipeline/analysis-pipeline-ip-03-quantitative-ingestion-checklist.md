# Analysis Pipeline IP-03 Quantitative Ingestion Checklist

**Status:** Planned

Use this checklist when `IP-3` lands.

## Before You Start

- `IP-2` must already be complete.
- Prepare hand-calculable Likert fixtures for both shared and separate template modes.

## Checklist

- Run quantitative ingestion and confirm intermediate rows are written.
- Confirm sums, counts, averages, and weighted sums match hand calculations exactly.
- Confirm both shared-template and separate-template periods ingest correctly.
- Confirm normalized weights are durable and audit-visible when used.
- Confirm no qualitative rows are created in this phase.

## Evidence To Record

- Exact integration test command and result
- Fixture IDs used for manual spot checks
- Any drift between expected and persisted quantitative values

