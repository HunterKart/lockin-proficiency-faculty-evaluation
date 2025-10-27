---
trigger: model_decision
description: This rule shall be called on when it comes to anything related to creation of tests or doing testing. Project-specific testing guidelines for Proficiency across backend and frontend.
---

## Philosophy

-   Test behavior, not implementation details. Keep tests fast, deterministic, and isolated.
-   Cover critical paths for each role and endpoint/view. Prefer integration-level tests where they add clarity.

## Minimums & Gates

-   Run `make ci` locally before pushing; CI runs formatting, lint, typecheck (frontend), and tests.
-   Aim for meaningful coverage; prioritize core modules and new code. Add regression tests for all bug fixes.
-   For shared features used across roles, prefer testing the shared module once with role-variant scenarios over duplicating near-identical tests per role.

## Backend (pytest)

-   Tooling: `pytest`, `pytest-asyncio`, `pytest-cov`, `httpx`, `respx`, `factory_boy` (see `backend/requirements-dev.txt`).
-   Structure: tests live under `backend/tests`. Async tests use `@pytest.mark.asyncio`.
-   HTTP: use `httpx.ASGITransport` as in `backend/tests/conftest.py` to exercise FastAPI routes.
-   Fixtures:
    -   Add factories with `factory_boy` and `faker` for data generation.
    -   For DB integration tests, use a separate test database and transaction rollbacks; do not reuse prod data.
    -   For Redis/RQ, prefer unit tests with mocked queues; run Compose-based integration tests only when necessary.
-   External services:
    -   Mock outbound HTTP with `respx` (e.g., Google GenAI) to avoid network reliance.
    -   For email, assert payload formation and transport invocation; do not depend on a live SMTP server.
-   Logging & Errors:
    -   Assert error responses do not leak internals and include a `requestId` when applicable.
    -   Map expected status codes (422/401/403/404/500) and verify JSON shapes.

## Frontend (Vitest + Testing Library)

-   Tooling: Vitest, @testing-library/\*, jsdom, MSW (see `frontend/package.json`).
-   Config: `vitest.config.ts` sets `jsdom` env and `src/test/setup.ts` hook; extend setup to start MSW once API mocks are defined.
-   Patterns:
    -   Prefer role/name queries for accessibility.
    -   Components are built on shadcn/ui: test behavior and accessible output; avoid snapshotting library internals or relying on implementation markup.
    -   Mock API calls with MSW; do not hit real backend in unit tests.
    -   Keep tests colocated with components or under `src/test`; be consistent within a feature.
-   Coverage: focus on core UI flows (submission, dashboards, admin actions) and error states.

## Data & Determinism

-   Seed randomness in tests using factories (backend) or fixed inputs (frontend).
-   Keep fixtures small; share only via module-level or package-level fixtures when needed.

## When to Add E2E

-   Add E2E tests sparingly for full critical flows once UI stabilizes (e.g., evaluation submission and reporting). Keep separate from unit/integration runs.

## References

-   Backend dev deps: `backend/requirements-dev.txt`
-   Frontend test config: `frontend/vitest.config.ts`
-   Frontend setup: `frontend/src/test/setup.ts`
-   Backend rate limiting tests run with `REDIS_URL=memory://` (see `backend/tests/conftest.py` and CI); do not depend on a live Redis service.

---
