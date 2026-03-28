# Evaluation Assignment Phase 7B Handoff

> Historical note: this handoff preserves the pre-simplification Phase 7B implementation context. It remains useful for branch history, but current shipped behavior now follows the simplified one-off-only Evaluation Assignment scope. Use `specs/009-evaluation-assignment/spec.md`, `specs/009-evaluation-assignment/quickstart.md`, `specs/009-evaluation-assignment/data-model.md`, `specs/009-evaluation-assignment/contracts/evaluation-assignment.openapi.yaml`, and `docs/evaluations/README.md` for current behavior.

Date: 2026-03-27
Status: Implemented and validated on the current branch
Scope: Evaluation Assignment Phase 7B recipient notifications and authenticated inbox

## Purpose

This document preserves the implementation context for Phase 7B so a fresh session can resume without reconstructing prior chat history.

Phase 7A was already implemented on this branch before this handoff was created. This file captures the current baseline, the locked Phase 7B decisions, and the required execution order for the second slice of Phase 7.

## Execution Order

1. Create and maintain this handoff file.
2. Run `make ci` on the current branch before any Phase 7B feature work.
3. Fix blocking baseline regressions first.
4. Only after the baseline is green, implement Phase 7B notification and inbox work.
5. Re-run `make ci` after Phase 7B lands.

## What Phase 7A Shipped

- Scheduler-backed lifecycle automation for evaluation periods.
- Deterministic activation and end jobs on the RQ `default` queue.
- Activation-time evaluator-task materialization for student and department-head evaluators.
- Replay-safe lifecycle transitions and template lock/release recalculation.
- Worker topology updates for scheduler-backed execution in dev and Dokploy compose files.
- Focused backend integration coverage for activation, end transitions, replay safety, restore blocking, and template release behavior.
- Current docs updated to describe lifecycle automation as live and recipient notifications as deferred.

## Agreed Phase 7B Scope

Phase 7B covers:

- `T041` authenticated inbox DTOs
- `T042` assignment notification orchestration
- `T043` generic inbox list and acknowledge helpers
- `T044` authenticated notification endpoints and router wiring
- `T045` assignment email dispatch helpers
- `T048` authenticated frontend notification client
- `T049` live shared inbox overlay wiring
- `T050` backend notification API tests
- `T051` frontend assignment notification delivery coverage
- `T052` shared overlay behavior coverage updates
- `T064` backend notification orchestration and replay-safety integration tests
- `T065` targeted recipient eligibility edge-case coverage
- current-behavior doc updates for recipient inbox rollout

Phase 7B does not cover:

- `T055` final smoke-test checklist execution
- broader Phase 7C follow-up cleanup beyond what is needed to stabilize 7B

## Locked Product and Runtime Decisions

- Batch-created assignments do not emit immediate `scheduled` notifications.
- Immediate one-off create emits `EVALUATION_ASSIGNMENT_SCHEDULED`.
- Ordinary pre-start replace emits `EVALUATION_ASSIGNMENT_UPDATED`.
- Timed notification events are:
  - `EVALUATION_ASSIGNMENT_REMINDER`
  - `EVALUATION_ASSIGNMENT_STARTED`
- Start notifications fire from the activation job after the period becomes `active`.
- Reminder delivery uses one deterministic reminder job per period.
- Reminder jobs are reconciled after create, replace, and restore, and cancelled on archive.
- If the reminder boundary is already past but the assignment is still pre-start, the reminder is backfilled immediately after commit.
- Notifications are delivered only when the saved record ends with `notification_enabled = true`.
- Missing recipient email never blocks in-app notification delivery or the assignment write path.
- Recipient notifications stay text-first and inbox-first in Phase 7B.
- No deep-link payload or notification schema expansion is added in this slice.
- Non-super-admin recipient UX is inbox-only:
  - unread badge
  - live overlay list
  - mark-as-read action
  - loading, empty, and error states
  - no recipient toast layer
- The existing super-admin registration notification surface remains intact and separate.

## Worker and Runtime Assumptions

- Supported worker command shape:
  - `rq worker --with-scheduler email default`
- Lifecycle automation from Phase 7A remains the source of truth for `scheduled -> active -> ended`.
- Phase 7B reuses:
  - the existing `notifications` table for in-app delivery
  - the existing FastMail configuration for email sending
  - the existing RQ queue core
  - the shared eligibility resolver for student and department-head recipient selection
  - the existing shell overlay instead of introducing a second inbox UI

## What Remains for Phase 7C

- `T055` final feature smoke-test checklist execution in `specs/009-evaluation-assignment/quickstart.md`
- any smallest follow-up fixes directly exposed by that smoke run

## Repo Gate Status Before Phase 7B

Current branch state before running the new baseline gate:

- Phase 7A changes are present in the working tree and not yet committed.
- Required first baseline action: run `make ci`.
- Known regression already observed before this handoff:
  - Ruff import-order failures during `make lint`

### Exact known `make ci` failure output from the prior session

```text
python3 scripts/repo_sanity.py
repo-sanity tracked-layout passed.
repo-sanity local .venv check passed.
python3 scripts/secret_scan.py
secret-scan passed.
apps/backend/.venv/bin/python -m ruff format --check apps/backend
186 files already formatted
npm --prefix apps/frontend run format

> frontend@0.0.0 format
> prettier --check . --ignore-path .prettierignore

Checking formatting...
All matched files use Prettier code style!
apps/backend/.venv/bin/python -m ruff check apps/backend
I001 [*] Import block is un-sorted or un-formatted
  --> apps/backend/app/services/queue/core.py:1:1

I001 [*] Import block is un-sorted or un-formatted
  --> apps/backend/tests/integration/test_evaluation_assignment_module.py:1:1

Found 2 errors.
[*] 2 fixable with the `--fix` option.
make: *** [Makefile:67: lint] Error 1
```

## Baseline Triage Log

This section must be updated during implementation:

- First fresh `make ci` run in this session:
  - repo-sanity: passed
  - secret-scan: passed
  - backend format check: passed
  - frontend Prettier check: passed
  - backend lint: failed immediately on two Ruff `I001` import-order errors
- Blocking baseline regressions that must be fixed before 7B:
  - `apps/backend/app/services/queue/core.py`
  - `apps/backend/tests/integration/test_evaluation_assignment_module.py`
- No Phase 7C/manual-smoke-only deferrals were identified from this first run because the gate stopped at lint before reaching later stages.
- Baseline fix applied:
  - normalized imports in `apps/backend/app/services/queue/core.py`
  - normalized imports in `apps/backend/tests/integration/test_evaluation_assignment_module.py`
- Second full `make ci` run result:
  - passed end-to-end
  - backend tests: `420 passed`
  - frontend unit tests: `26 passed`
  - frontend integration tests: `289 passed`
  - Alembic head check: passed
- Baseline status before Phase 7B feature work:
  - green

## Implementation Notes

- Follow the authoritative feature artifacts in `specs/009-evaluation-assignment/`.
- Keep `specs/009-evaluation-assignment/tasks.md` updated as tasks are completed.
- Keep this handoff file current if the session state changes in a way that would matter to a fresh continuation.

## Implementation Status Update

Phase 7B is now implemented on this branch with the following surfaces landed:

- backend
  - generic inbox DTOs in `apps/backend/app/schemas/notifications.py`
  - generic inbox list/acknowledge service in `apps/backend/app/services/notifications/inbox.py`
  - assignment notification orchestration in `apps/backend/app/services/evaluations/assignment_notifications.py`
  - dedicated evaluation assignment email sender and job dispatch helper
  - authenticated notification endpoints at `GET /api/v1/notifications` and `POST /api/v1/notifications/{notificationId}/acknowledge`
  - evaluation period write flows now reconcile reminder jobs and immediate schedule/update fanout
  - activation job now emits `started` notifications and reminder jobs are replay-safe
- frontend
  - authenticated notification client in `apps/frontend/src/api/notifications.ts`
  - polling/invalidate-on-acknowledge hook in `apps/frontend/src/features/shell/use-notifications.ts`
  - live non-super-admin inbox panel in the shared shell overlay
  - overlay tests updated to cover live recipient notifications and acknowledge invalidation

Focused checks completed during implementation:

- `apps/backend/.venv/bin/python -m pytest -q apps/backend/tests/api/test_notifications.py apps/backend/tests/integration/test_evaluation_assignment_notifications.py apps/backend/tests/services/test_assignment_eligibility.py`
  - result: `12 passed`
- `npm --prefix apps/frontend run typecheck`
  - result: passed
- `npm --prefix apps/frontend run test:integration -- --run src/test/notifications-overlay.test.tsx src/test/evaluations/assignment-notifications.test.tsx`
  - result: `2 passed`

Additional stabilization completed after the focused checks:

- extracted shared evaluation-assignment workflow helpers into `apps/backend/tests/evaluation_assignment_workflow_support.py`
- rewired the new integration notification tests to use the shared helper instead of package-relative imports from `tests/integration`
- this removed the full-collection pytest import failure that appeared during the first post-implementation `make ci` run

Final validation:

- `make ci`
  - result: passed
  - backend tests: `428 passed`
  - frontend unit tests: `26 passed`
  - frontend integration tests: `290 passed`
- `npm --prefix apps/frontend run build`
  - result: passed

Remaining Phase 7 work after this slice:

- `T055` final smoke-test checklist execution in `specs/009-evaluation-assignment/quickstart.md`
- only the smallest follow-up fixes exposed by that Phase 7C smoke run
