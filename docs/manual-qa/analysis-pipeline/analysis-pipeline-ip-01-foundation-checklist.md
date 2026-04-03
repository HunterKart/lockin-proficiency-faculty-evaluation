# Analysis Pipeline IP-01 Foundation Checklist

**Status:** Planned

Use this checklist when `IP-1` lands.

## Before You Start

- Apply the latest backend migrations.
- Use a local database that can be reset safely.
- Keep `analysis_pipeline_enabled = false`.

## Checklist

- Confirm the new `analysis_pipeline_*` settings exist with the planned defaults.
- Confirm invalid analysis setting values are rejected explicitly.
- Confirm `evaluation_low_confidence_threshold` remains independent from analysis settings.
- Confirm the companion ORM models import without errors.
- Confirm the additive migration applies cleanly and creates the planned analysis tables.
- Confirm no existing evaluator execution table or behavior changed unexpectedly.

## Evidence To Record

- Exact migration command and result
- Exact test command and result
- Any schema or config follow-up needed

