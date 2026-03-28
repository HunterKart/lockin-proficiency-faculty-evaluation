# Quickstart — Faculty Evaluation Lifecycle

## 1. Prerequisites

- Python 3.12.10, Node.js ≥ 24.12.0, pnpm or npm (repo uses npm lockfiles).
- MySQL 8 + Redis (provided via `make up` compose stack).
- `.env` files for apps/backend/frontend copied from their `.example` variants.

## 2. Environment Setup

```bash
make setup                 # installs Python + Node dependencies
cp apps/backend/.env.example apps/backend/.env
cp apps/frontend/.env.example apps/frontend/.env
# Configure backend .env
echo "EVALUATION_TEMPLATE_LOCK_MIN_EVALUATORS=5" >> apps/backend/.env
echo "EVALUATION_MAX_TEMPLATE_OVERLAP=3" >> apps/backend/.env
echo "EVALUATION_LOW_CONFIDENCE_THRESHOLD=0" >> apps/backend/.env
# Configure frontend .env
echo "VITE_API_BASE_URL=http://localhost:8000" >> apps/frontend/.env
```

- Run the dev stack: `make up`.
- Apply migrations (existing + upcoming evaluation tables): `make migrate-dc`.

## 3. Backend Workflow

| Task | Command |
|------|---------|
| Run FastAPI server | `make dev-backend` |
| Generate Alembic revision for evaluation tables | `cd apps/backend && alembic revision -m "add evaluation lifecycle"` |
| Apply migrations | `make migrate` or `make migrate-dc` |
| Run tests | `make test BACKEND=1` or simply `make test` |
| Lint/typecheck | `make fmt-check && make lint` |

Recommended module entry points:
- Models: `apps/backend/app/models/evaluations.py` (new module) for templates, criteria, questions, periods, tasks, submissions, flags.
- Services: `apps/backend/app/services/evaluations/templates.py`, `assignments.py`, `submissions.py`, `integrity.py`.
- Routers: `apps/backend/app/api/v1/endpoints/evaluations_templates.py`, `evaluations_periods.py`, `evaluations_tasks.py`.

## 4. Frontend Workflow

| Task | Command |
|------|---------|
| Run dev server | `make dev-frontend` |
| Build | `cd apps/frontend && npm run build` |
| Lint / Typecheck | `cd apps/frontend && npm run lint && npm run typecheck` |
| Tests (Vitest) | `cd apps/frontend && npm run test` |

Implementation notes:
- Place shared hooks under `apps/frontend/src/hooks/useEvaluationTemplates.ts`, `useEvaluationTasks.ts`.
- Feature folders: `apps/frontend/src/features/evaluations/admin` (template wizard, assignment page), `.../student`, `.../department-head`, `.../shared`.
- Use MSW handlers under `apps/frontend/src/test/api/evaluations.ts` that mirror the OpenAPI contracts.

## 5. Background Workers & Integrity Checks

- Start the worker queue locally: `make rq-worker`.
- Client nudges run inside the SPA, but server-side low-confidence + recycled-content checks use RQ jobs defined in `apps/backend/app/workers/evaluations.py`.
- Configure detection thresholds via backend env variables:
  - `EVALUATION_LOW_VARIANCE_THRESHOLD=0` (strict zero variance)
  - `EVALUATION_REUSED_TEXT_MIN_SIMILARITY=0.85`

## 6. Data Seeding & Testing

1. Seed demo templates by running a management script (to be created) under `apps/backend/app/cli/seed_evaluations.py`.
2. Use `apps/backend/tests/factories/evaluations.py` to generate templates/periods/tasks for pytest suites.
3. MSW fixtures should cover:
   - Template listing per tab
   - Period creation warnings (label mismatch)
   - Pending evaluations for both students and department heads
   - Submission success + repeat-submission error
4. Run `make ci` before committing to ensure lint, typecheck, pytest, and Vitest all pass.

## 7. Observability & QA

- Every API response must include `requestId`; ensure new routers adopt the shared error handling helpers.
- Add structured logs for: template archival, period assignment changes, evaluator submission flags, asynchronous integrity job completion.
- Verify anonymity manually by attempting to retrieve another evaluator’s history (should 403) and ensuring admin reporting endpoints return aggregated data only when the evaluator count ≥ configurable minimum.
