# Analysis Pipeline IP-12 Rollout Validation Checklist

**Status:** Completed (`IP-12` rollout validation passed in Docker dev on `2026-04-09`)

Use this checklist as the primary rollout-validation closeout artifact for `IP-12`.

## Environment Used

- Docker dev stack:
  - `docker compose -f infra/docker-compose.dev.yml up -d db redis backend worker analysis-worker analysis-ml-worker frontend`
- Frontend host used for the live UI checks:
  - `http://localhost:5173`
- Shared seeded data source for dashboard and results verification:
  - reproduction command: `docker compose -f infra/docker-compose.dev.yml exec backend /opt/venv/bin/python scripts/run_dashboard_manual_qa.py`
  - this command was not rerun in this session; the existing `Dashboard Manual QA University` (`DMQ`) tenant was reused for the live UI checks
- Admin-only failure and partial-state verification:
  - this session used temporary DMQ-only fixture runs on dedicated periods to exercise rerun and escalation states in `/university-admin/dashboard?view=analysis_runs`
  - those temporary periods and runs were removed before the records-route checks because leaving admin-only periods without full template bindings can break results aggregation

## Automated Validation Already Run

- `apps/backend/.venv/bin/ruff check apps/backend/tests/integration/test_evaluation_analysis_rollout.py` passed on `2026-04-09`.
- `apps/backend/.venv/bin/pytest -q apps/backend/tests/integration/test_evaluation_analysis_rollout.py` passed on `2026-04-09` with `3 passed`.
- `make test-backend` passed on `2026-04-09` with `625 passed`.
- `npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/analysis-results-records-overview-flow.test.tsx src/test/evaluations/analysis-results-template-detail-flow.test.tsx` passed on `2026-04-09`.
- `npm --prefix apps/frontend run test:integration -- --run src/test/evaluations/analysis-admin-run-management.test.tsx` passed on `2026-04-09`.
- `npm --prefix apps/frontend run build` passed on `2026-04-09` after the queued-rerun status copy fix on the admin run-management screen.

## Worker, Queue, And Runtime Evidence Captured

- `docker compose -f infra/docker-compose.dev.yml ps` showed `backend`, `worker`, `analysis-worker`, `analysis-ml-worker`, `db`, `redis`, and `frontend` running.
- `docker compose -f infra/docker-compose.dev.yml exec backend /opt/venv/bin/alembic -c alembic.ini current` returned `0037_analysis_subject_quant (head)`.
- `docker compose -f infra/docker-compose.dev.yml logs --tail=80 analysis-ml-worker analysis-worker worker backend` captured the checked-in bootstrap lines:
  - `worker`: `rq worker bootstrap (queues=email,default ... with_scheduler=True)`
  - `analysis-worker`: `rq worker bootstrap (queues=analysis ... with_scheduler=True)`
  - `analysis-ml-worker`: `rq worker bootstrap (queues=analysis-ml ... with_scheduler=True)`
- The same log capture recorded the required asset self-check:
  - `analysis-ml worker assets verified (release=hunterkart-proficiency-xlm-roberta-sentiment-analysis, keybert=sentence-transformers/paraphrase-xlm-r-multilingual-v1, spacy=en_core_web_sm)`
- Idle soak:
  - start: `2026-04-09T04:52:42+08:00`
  - end: `2026-04-09T05:08:38+08:00`
  - restart counts before and after stayed `0 -> 0` for `backend`, `worker`, `analysis-worker`, and `analysis-ml-worker`

## Manual QA Performed In This Session

- Environment used:
  - Docker dev stack with the live frontend at `http://localhost:5173`
- Accounts used:
  - university admin: `dmq.admin` / `AdminQA7!` with pin `246810`
  - faculty: `dmq.fac.01.01` / `FacultyQA7!`
  - department head: `dmq.head.01` / `DeptHeadQA7!`

1. Sign in as `dmq.admin` and open `http://localhost:5173/university-admin/dashboard?view=analysis_runs`.
   Expected result: the `Analysis Runs` table loads real rows, shows live status badges, opens detail dialogs, and keeps `Reports Center` outside rollout activation.
   Personally verified: yes.
2. In the same admin session, open a temporary `FAILED` run.
   Expected result: the dialog shows `Failed`, exposes the seeded `error_summary`, and renders `Rerun analysis`.
   Personally verified: yes.
3. Trigger `Rerun analysis` for that failed run.
   Expected result: the run transitions to a queued state and the UI reflects `Pending` with queued-state copy instead of the completed-run lock copy.
   Personally verified: yes. A live regression was found here and fixed in `AnalysisRunManagementPage.tsx`, then the focused integration suite and frontend build were rerun successfully.
4. In the same admin session, open a temporary `COMPLETED/PARTIAL` run.
   Expected result: the dialog shows the incomplete-results warning, exposes `Escalate to failed`, and does not offer rerun until escalation completes.
   Personally verified: yes.
5. Sign in as `dmq.admin` and open `http://localhost:5173/university-admin/dashboard?view=home`, then `http://localhost:5173/university-admin/dashboard?view=evaluation_insights`.
   Expected result: the dashboard and university-level records surface load live data, show the explicit request-failure card for the current-period dashboard fetch when present, and the records page returns non-empty rows after the temporary admin-only fixture periods are removed.
   Personally verified: yes.
6. Sign in as `dmq.fac.01.01` and open `http://localhost:5173/faculty/dashboard?view=home`, then `http://localhost:5173/faculty/dashboard?view=evaluation_insights`.
   Expected result: the faculty dashboard and records pages load live data; the records list contains the three seeded periods and the request returns `200` after the temporary admin fixtures are removed.
   Personally verified: yes.
7. Sign in as `dmq.head.01` and open `http://localhost:5173/department-head/dashboard?view=home`, then `http://localhost:5173/department-head/dashboard?view=evaluation_insights`.
   Expected result: the department and self dashboard scopes remain available, the records page loads live department data, and the request returns `200` after the temporary admin fixtures are removed.
   Personally verified: yes.

## Manual QA Still Required

- None for `IP-12`.

## Deferred Frontend Surfaces Recorded For Rollout

- `Reports Center` remains preview-only and excluded from rollout activation in `IP-12` because dedicated backend report and export contracts are still missing.
- `AI Suggestions` remain placeholder-only and excluded from rollout activation in `IP-12` because no live backend contract or reusable consumer path exists yet.
- Passing rollout validation for dashboards, records, and admin run management does not change either deferred surface to production-ready.

## Remaining Rollout Preconditions Before Any Production Activation

- Production remains disabled pending a separate explicit activation step.
- Any future activation should reuse the checked-in worker topology and the same worker-asset self-check path validated here.
