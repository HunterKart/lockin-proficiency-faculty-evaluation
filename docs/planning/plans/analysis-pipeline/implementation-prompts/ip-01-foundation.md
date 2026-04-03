# IP-01 Prompt - Foundation

## Goal

Implement `IP-1` only: add analysis-pipeline config, enums, ORM models, and the additive foundation migration so `CP-1` passes without starting run orchestration or inference wiring.

## Context

- Phase authority: `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`, `IP-1`
- Checkpoint target: `CP-1`
- Relevant repo paths:
  - `apps/backend/app/core/config.py`
  - `apps/backend/app/models/`
  - `apps/backend/alembic/versions/`
  - `apps/backend/tests/unit/test_config_settings.py`
- Assigned QA doc:
  - `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-01-foundation-checklist.md`

## Constraints

- Stay inside `IP-1`; do not start `IP-2`.
- Keep `analysis_pipeline_enabled = false`.
- Preserve the distinction between `evaluation_low_confidence_threshold` and `analysis_pipeline_primary_confidence_threshold`.
- Use one additive migration only; do not rewrite Alembic history.
- Keep analysis ORM ownership in a companion model file rather than expanding `evaluations.py`.

## Required repo authorities

- `.specify/memory/constitution.md`
- `AGENTS.md`
- `apps/backend/AGENTS.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- `docs/planning/plans/analysis_pipeline_feature_spec_v2.md`
- `docs/planning/plans/sentiment-model-staging-and-runtime-notes.md`

## Preconditions

- The planning package is aligned and implementation-ready.
- `IP-0` decisions remain unchanged.
- No later analysis phase is already in progress.

## Required subagents

- Mandatory: `code-mapper`, `sql-pro`, `backend-developer`, `test-automator`
- Required before sign-off: `reviewer`
- Use `debugger` only if schema or config validation fails unexpectedly.

## Execution steps

1. Map the config, model-package, and Alembic seams before editing.
2. Add the explicit `analysis_pipeline_*` settings and validation rules.
3. Add the analysis enums and companion ORM models.
4. Create the additive foundation migration with explicit names and preserved invariants.
5. Add or extend the exact unit and integration tests named in the development plan.
6. Stop once `CP-1` passes; do not wire jobs, queues, or inference code yet.

## Validation

Run:

```bash
cd apps/backend && .venv/bin/alembic upgrade head
pytest apps/backend/tests/unit/test_config_settings.py apps/backend/tests/unit/test_analysis_models.py apps/backend/tests/integration/test_evaluation_analysis_schema.py -q
```

Also review the diff to confirm no non-`IP-1` runtime behavior changed.

## Documentation updates required before close-out

- Update `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- Update the `IP-1` row in `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- Update `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-01-foundation-checklist.md`
- Update current-behavior docs only if `IP-1` makes a previously planned backend setup step current

## Done when

- `analysis_pipeline_enabled` remains off by default
- valid and invalid settings behave exactly as planned
- the companion models import cleanly
- the additive migration applies cleanly
- the phase-specific schema tests pass
- `CP-1` is recorded as complete in the development plan and progress ledger

## Final deliverables

- The scoped backend diff for `IP-1`
- Exact validation commands and outcomes
- Updated progress ledger, development-plan status row, and QA checklist

