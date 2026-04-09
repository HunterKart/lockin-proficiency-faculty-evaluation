---
description: Project-specific testing guidelines for Proficiency across backend and frontend.
---

## Philosophy

- Test behavior, not implementation details. Keep tests fast, deterministic, and isolated.
- Cover critical paths for each role and endpoint/view. Prefer integration-level tests where they add clarity.

## Minimums & Gates

- Run `make ci` locally before pushing; GitHub CI in `.github/workflows/ci.yml` should cover the same lint, typecheck, and test surface, with frontend unit and integration tiers run explicitly and any extra build or migration checks treated as CI-only additions.
- `make test` is the local combined test command: backend pytest + frontend `test:unit` + frontend `test:integration`.
- Use `make test-backend`, `make test-frontend-unit`, and `make test-frontend-integration` as the canonical local checkpoints when you need to resume an interrupted long run without restarting the full aggregate gate.
- Aim for meaningful coverage; prioritize core modules and new code. Add regression tests for all bug fixes.
- For shared features used across roles, prefer testing the shared module once with role-variant scenarios over duplicating near-identical tests per role.

## Backend (pytest)

- Tooling: `pytest`, `pytest-asyncio`, `pytest-cov`, `httpx`, `respx`, `factory_boy` (see `apps/backend/requirements-dev.txt`).
- Structure: tests live under `apps/backend/tests`. Async tests use `@pytest.mark.asyncio`.
- HTTP: use `httpx.ASGITransport` as in `apps/backend/tests/conftest.py` to exercise FastAPI routes.
- Fixtures:
  - Add factories with `factory_boy` and `faker` for data generation.
  - For DB integration tests, use a separate test database and transaction rollbacks; do not reuse prod data.
  - For Redis/RQ, prefer unit tests with mocked queues; run Compose-based integration tests only when necessary.
- External services:
  - Mock outbound HTTP with `respx` (e.g., Google GenAI) to avoid network reliance.
  - For email, assert payload formation and transport invocation; do not depend on a live SMTP server.
- Logging & Errors:
  - Assert error responses do not leak internals and include a `requestId` when applicable.
  - Map expected status codes (422/401/403/404/500) and verify JSON shapes.

## Frontend (Vitest + Testing Library)

- Tooling: Vitest, @testing-library/*, jsdom, MSW (see `apps/frontend/package.json`).
- Config:
  - `apps/frontend/vitest.unit.config.ts` runs the fast unit tier (colocated tests outside `apps/frontend/src/test/**`) using `apps/frontend/src/test/setup.unit.ts`.
  - `apps/frontend/vitest.integration.config.ts` runs the integration tier (`apps/frontend/src/test/**/*.test.*`) using `apps/frontend/src/test/setup.integration.ts`.
  - `apps/frontend/vitest.config.ts` remains the default local Vitest config and mirrors the integration-style environment for ad hoc runs.
- Patterns:
  - Prefer role/name queries for accessibility.
  - Components are built on shadcn/ui: test behavior and accessible output; avoid snapshotting library internals or relying on implementation markup.
  - Mock API calls with MSW for integration tests; do not hit real backend in unit tests.
  - Unit tests: keep them small, fast, and local to the module/component/hook under test. Avoid rendering full route/app-shell flows unless the route boundary is the subject.
  - Integration tests: use `apps/frontend/src/test/**` for router/query/MSW-heavy flows that validate behavior across boundaries.
  - Choose the smallest tier that proves the behavior. Do not default to integration when a unit-tier check can give the same confidence.
  - Keep integration suites behavior-scoped. Prefer several smaller files grouped by workflow or concern over one large catch-all route suite.
  - Extract repeated router/query/MSW bootstrapping, default handlers, fixture builders, and readiness waits into nearby helper modules instead of copying long setup blocks across files.
  - Let the shared setup own cleanup of browser storage, auth hints, query clients, timers, and global stubs so tests do not depend on file order or leaked state.
  - `npm --prefix apps/frontend run test:integration -- --run` uses the repo's batched integration runner for whole-suite execution, with one file per batch by default for stability and a single retry in the integration tier for residual load-sensitive flakes. When debugging a hotspot, pass explicit file targets so the smallest failing scope runs directly.
  - Prefer explicit state-based waits (`findBy*`, `waitFor` on real readiness signals) over arbitrary sleeps.
  - Do not simulate network slowness with real `setTimeout` delays inside MSW handlers when a controllable deferred response can express the same intermediate-state assertion.
- Coverage: focus on core UI flows (submission, dashboards, admin actions) and error states.

## Data & Determinism

- Seed randomness in tests using factories (backend) or fixed inputs (frontend).
- Keep fixtures small; share only via module-level or package-level fixtures when needed.
- Reset or dispose shared test resources (query clients, mocks, global stubs, timers) through the shared test setup helpers instead of ad hoc teardown in each file.

## Timeout & Flake Triage

- Distinguish a shell, terminal, or agent-session interruption from a real test timeout. If the runner dies while a long suite was still legitimately executing, resume from the smallest unfinished checkpoint instead of widening timeouts or rerunning the entire aggregate gate.
- Identify the timeout source before changing code:
  - Vitest `testTimeout` / suite timeout (whole test too slow or hanging)
  - Testing Library async timeout (`findBy*` / `waitFor`) (UI readiness race or insufficient wait budget)
- Reproduce in the smallest scope first (single file or single test), then confirm behavior in a full-suite run if the failure is load-sensitive.
- Fix determinism first:
  - wait for a concrete UI state or network completion signal
  - remove real sleeps and use controlled deferred responses
  - ensure cleanup is not leaking state/timers/mocks between tests
- If one integration file is repeatedly the slowest or most failure-prone, treat suite shape as part of the bug: check for too many unrelated scenarios or repeated full route/app bootstraps and split/extract helpers before raising global timeouts.
- If a timeout increase is still required, apply it narrowly (file/suite-level integration tests) and document why; avoid broad global increases unless the whole suite genuinely needs it.

## When to Add E2E

- Add E2E tests sparingly for full critical flows once UI stabilizes (e.g., evaluation submission and reporting). Keep separate from unit/integration runs.

## References

- Backend dev deps: `apps/backend/requirements-dev.txt`
- Frontend test configs: `apps/frontend/vitest.config.ts`, `apps/frontend/vitest.unit.config.ts`, `apps/frontend/vitest.integration.config.ts`
- Frontend setup: `apps/frontend/src/test/setup.shared.ts`, `apps/frontend/src/test/setup.unit.ts`, `apps/frontend/src/test/setup.integration.ts`
- Backend rate limiting tests run with `REDIS_URL=memory://` (see `apps/backend/tests/conftest.py` and CI); do not depend on a live Redis service.
---
