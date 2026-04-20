# AGENTS.md — Backend Guide

This file applies to work inside `apps/backend`. Read the root `AGENTS.md` first. The root file owns repo-wide rules and cross-app sharp edges; this file adds backend-local details only.

## Stack and entrypoints

- Stack: FastAPI (async), SQLAlchemy asyncio, MySQL 8, Alembic, Redis, RQ, slowapi, fastapi-users, fastapi-mail, Pydantic v2, pydantic-settings
- App entrypoint: `app/main.py`
- Settings: `app/core/config.py`
- API router: `app/api/v1/router.py`
- Endpoints: `app/api/v1/endpoints/`
- Services: `app/services/`
- Schemas: `app/schemas/`
- DB session and metadata: `app/db/session.py`, `app/db/base.py`
- Migrations: `alembic/`
- Tests: `tests/`

## Backend commands

- Dev server: `make dev-backend`
- Asset bootstrap: `make bootstrap-analysis-assets`
- Local migrations: `make migrate`
- Alembic graph check: `make alembic-check`
- Full backend tests: `REDIS_URL=memory:// apps/backend/.venv/bin/python -m pytest -q apps/backend/tests`

## Working rules

- Follow the root `AGENTS.md` caveman communication/compression policy for backend-scoped status notes, findings, summaries, and governance-doc maintenance. When `Caveman` plugin capabilities are available, use `caveman:caveman` in `full` mode by default for backend repo-facing natural-language output. Use `caveman:compress` for backend natural-language standards files when it is available and safe for the target file.
- For `intent-guard`, follow the root `AGENTS.md` rule and narrow scope to a concrete backend artifact first: endpoint, service, schema, migration, backend test, or spec/plan artifact. Do not use it for broad “review the backend” criticism or normal repair/debug work unless there is a bounded artifact to inspect.
- Keep route handlers async and thin; move domain logic into services.
- Add endpoints under `app/api/v1/endpoints/` and mount them in `app/api/v1/router.py`.
- Create Alembic migrations for schema changes, review them, then run `make migrate` or `make migrate-dc`.
- Use `app.core.timezone` helpers for application timestamps; avoid ad hoc `datetime.now()`.
- Do not bypass the MySQL `SET time_zone = '+08:00'` hook in `app/db/session.py`.
- Prefer `DateTime(timezone=True)` over `TIMESTAMP` unless a feature explicitly needs MySQL timestamp behavior.
- Keep `/api/v1/users/me/email/change-confirm` behavior intact: confirmed new emails promote `unverified` users to `active`, while locked and inactive users stay in their existing state.
- Public endpoints must preserve rate limiting and user-safe error responses with `requestId`.
- Prefer SQLAlchemy ORM and parameterized access over raw SQL.
- Use RQ for long-running or heavy jobs; keep payloads small and serializable.
- Keep imports grouped `stdlib -> third-party -> first-party`; run `make lint` after touching auth services, migrations, or shared backend modules.

## Migrations

- Treat migrations as append-only history. Do not edit or rename existing revisions.
- Keep revision identifiers at or below 32 characters for MySQL compatibility.
- Every `down_revision` must point to a real revision on disk.
- The MySQL Alembic environment uses autocommit; do not wrap MySQL migrations in explicit transactions.
- Any MySQL `op.alter_column(...)` or `batch_op.alter_column(...)` change that compiles to `CHANGE/MODIFY COLUMN` must include the current `existing_type`, including column renames via `new_column_name=...`. Missing `existing_type` breaks clean `make migrate-dc` and CI migration runs with `All MySQL CHANGE/MODIFY COLUMN operations require the existing type.`
- Prefer `alembic upgrade head` rather than `--sql` when targeting MySQL.
- Seed data inside migrations must be deterministic, self-contained, and idempotent.
- Before handing off migration work, run the narrowest proof that exercises the revision against MySQL, such as `make migrate`, `make migrate-dc`, or `make alembic-upgrade-debug`, instead of relying only on code review.

## Tests

- Primary stack: `pytest`, `pytest-asyncio`, `httpx.ASGITransport`, `respx`
- Keep backend tests under `apps/backend/tests`.
- Use `REDIS_URL=memory://` for isolated test runs unless a live Redis dependency is intentional.
- Prefer isolated test DB state and mocked Redis or RQ dependencies for unit tests.
- CI runs Alembic migrations against MySQL before tests, so schemas and migration history must stay in sync.
- Add regression coverage for fixes and keep tests deterministic.
- Evaluation-template regression fixtures live under `tests/fixtures/evaluations/templates/uclm/`.
