# Analysis Pipeline IP-01 Foundation Checklist

**Status:** Completed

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

## Current Execution Evidence

- Migration command: `docker compose -f infra/docker-compose.dev.yml exec backend /opt/venv/bin/alembic -c alembic.ini upgrade head`
- Migration result: `Passed`
- Repo migration target: `make migrate-dc`
- Repo migration target result: `Passed`
- Test command: `cd apps/backend && .venv/bin/pytest tests/unit/test_config_settings.py tests/unit/test_analysis_models.py tests/integration/test_evaluation_analysis_schema.py -q`
- Test result: `21 passed in 3.06s`
- Follow-up needed: `None. CP-1 passed.`
