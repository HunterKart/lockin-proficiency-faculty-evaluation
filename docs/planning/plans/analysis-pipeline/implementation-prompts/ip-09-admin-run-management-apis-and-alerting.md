# IP-09 Prompt - Admin Run-Management APIs And Alerting

## Goal

Implement `IP-9` only: admin run-management APIs and alerting so `CP-9` passes before results-query APIs or frontend wiring.

## Context

- Phase authority: `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`, `IP-9`
- Checkpoint target: `CP-9`
- Relevant repo paths:
  - `apps/backend/app/api/v1/endpoints/evaluations_analysis.py`
  - `apps/backend/app/api/v1/router.py`
  - `apps/backend/app/services/notifications/`
  - `apps/backend/tests/integration/test_evaluation_analysis_admin_api.py`
- Assigned QA doc:
  - `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-09-admin-run-management-apis-and-alerting-checklist.md`

## Constraints

- Stay inside `IP-9`; do not start result-query endpoints.
- Keep reruns allowed only from `FAILED`.
- Reuse the existing inbox and email infrastructure; do not create a dedicated analysis-only email template family.
- Keep `COMPLETED/PARTIAL` escalation explicit and auditable.

## Required repo authorities

- `.specify/memory/constitution.md`
- `AGENTS.md`
- `apps/backend/AGENTS.md`
- `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- `docs/planning/plans/analysis_pipeline_feature_spec_v2.md`

## Preconditions

- `IP-8` is completed and marked in the development plan.

## Required subagents

- Mandatory: `code-mapper`, `backend-developer`, `test-automator`, `reviewer`
- Use `debugger` if domain-state or alerting side effects fail checkpoint validation.

## Execution steps

1. Map the admin API surface and existing notification wiring before editing.
2. Add run list, run detail, rerun, and escalation behavior.
3. Reuse inbox and email dispatch patterns for `FAILED` and `COMPLETED/PARTIAL`.
4. Add the exact integration coverage named in the development plan.
5. Stop at `CP-9`; do not start results-query endpoints.

## Validation

Run:

```bash
pytest apps/backend/tests/integration/test_evaluation_analysis_admin_api.py -q
```

Confirm exact HTTP status codes, domain errors, and inbox or email side-effect counts.

## Documentation updates required before close-out

- Update `docs/planning/plans/analysis-pipeline/analysis-pipeline-implementation-progress.md`
- Update the `IP-9` row in `docs/planning/plans/analysis-pipeline/analysis-pipeline-development-plan.md`
- Update `docs/manual-qa/analysis-pipeline/analysis-pipeline-ip-09-admin-run-management-apis-and-alerting-checklist.md`
- Update operator docs only if this phase makes a new admin workflow current

## Done when

- admins can list and inspect runs
- rerun succeeds only from `FAILED`
- rerun of `COMPLETED` is rejected with the exact domain contract
- `COMPLETED/PARTIAL` escalation is explicit and auditable
- `FAILED` and `COMPLETED/PARTIAL` runs trigger both inbox and email side effects
- `CP-9` is recorded as complete

## Final deliverables

- The scoped backend diff for `IP-9`
- Exact validation commands and outcomes
- Updated progress ledger, development-plan status row, and QA checklist

