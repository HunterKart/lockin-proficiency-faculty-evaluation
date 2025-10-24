# Handoff — Tenant Auth & RBAC Foundation (2025-10-24)

## Snapshot
- Branch: `003-tenant-auth-rbac`
- Scope covered: Phase 1 setup + Phase 2 foundational infrastructure (models, migrations, auth services, middleware).
- FastAPI Users wired with cookie/JWT backend; username-or-email authentication supported; password complexity enforced.
- Redis-driven throttling service, request ID middleware, neutral auth error helper, audit logger, and RBAC utilities committed.
- Alembic revisions added for universities, users, roles/user_roles, audit_logs, verification_tokens (IDs `0003`–`0007`). Not yet stamped/applied.

## Completed Tasks
- T001–T005 (setup scaffolding)
- T006–T016 (models/migrations + Base wiring)
- T017–T021 (FastAPI Users integration, mail + throttling helpers)
- T022–T025 equivalents in scope: neutral errors, router mount, request ID middleware, audit helper, `/auth/me`, RBAC helper.
- Documentation touch-up: README mail config wording, quickstart migration reminder, DB schema section for `verification_tokens`.

## Remaining / Next Up
1. **T062** – Apply SlowAPI `@limiter.limit` decorators once `/auth/login`, `/auth/forgot-password`, `/auth/pin/verify` files exist.
2. **US1 Implementation** – Build `/auth/login`, `/auth/logout`, `/auth/session` endpoints leveraging new services. Account for remember-me max-age handling and neutral errors.
3. **US2 Implementation** – Add PIN challenge + verify endpoints using throttling service and audit logger; ensure elevated roles ignore remember-me.
4. **Mail + Audit Wiring** – Connect `AuthEmailSender` and `AuthAuditLogger` hooks inside forgot/reset flows when endpoints arrive.
5. **Tests** – Begin backend pytest suites for models/services as soon as endpoints materialize (see T068+). No tests executed yet; migrations un-run.

## Notes
- Redis DSN pulled from `settings.redis_dsn`; ensure env matches before running limiter or throttling in dev.
- FastAPI Users routers currently expose verify + reset + `/auth/me`; login/PIN/forgot/reset endpoints to be added per contracts.
- Remember to mark additional tasks in `specs/003-tenant-auth-rbac/tasks.md` as they complete and update migrations ordering if regenerated.


## Session Continuation (2025-10-23)

### Recent Work
- Implemented credential login endpoint with role-based response, remember-me, and audit logging.
- Added auth session introspection and logout routes leveraging FastAPI Users cookie backend.
- Delivered PIN verification endpoint with Redis throttling, neutral errors, and audit trails.
- Extended auth services for role selection, cookie helpers, PIN challenge tokens, and throttling DI.

### Open Tasks
- Wire frontend login and PIN modal flows (tasks T029–T037).
- Implement forgot-password rate limiting decorator and flows (T062, phase US3).
- Add backend tests for login and PIN flows (T068, T072) before integrating frontend tests.

### Notes
- New configuration keys: `auth_login_rate_limit`, `auth_forgot_password_rate_limit`, `auth_pin_verify_rate_limit`.
- PIN challenges expire after 5 minutes and embed user token version to guard replays.


## Session Continuation (2025-10-24)

### Recent Work
- Finished backend coverage for US1/US2: `/auth/login` now parses JSON payloads directly, issues remember-me cookies for standard roles, and returns PIN challenges for elevated users; `/auth/pin/verify` validates challenges, applies Redis-style throttling, and finalizes sessions with neutral errors.
- Added SQLite-based async test harness with in-memory throttling stub so rate-limited flows can be exercised without Redis; wrote integration suites for login and PIN endpoints (neutral failures, remember-me max-age, throttle resets).
- Replaced the placeholder login view with the real flow: API client layer, role→route mapping, remember-me gating, neutral copy, PIN modal, and elevated notice. Supporting MSW server + integration tests verify success, neutral errors, PIN success/error, and remember-me blocking.
- Updated tasks.md to reflect completion of T029–T037, T068–T073; tidy login UI tests to align with the production flow.

### Open Tasks
1. Phase 5+ items remain (forgot-password, reset-password, throttling hard-lock audit hooks, seed data).
2. Still need slowapi decorators for public auth endpoints (T062) once forgot/reset handlers are wired.
3. Frontend forgot/reset screens and associated MSW tests (T042, T076) pending after backend routes land.

### Notes
- `frontend/src/test/setup.ts` now boots MSW globally; add new handlers per feature to avoid unhandled warnings.
- Role dashboards currently point to placeholder routes; confirm actual router paths once dashboard pages land.

### Known Issues
- Docker backend currently fails to boot due to a circular import. Full log for reference:

  ```
  2025-10-24 07:59:39.499 | INFO:     Stopping reloader process [1]
  2025-10-24 07:59:40.250 | INFO:     Will watch for changes in these directories: ['/app']
  2025-10-24 07:59:40.250 | INFO:     Uvicorn running on http://0.0.0.0:8000 (Press CTRL+C to quit)
  2025-10-24 07:59:40.250 | INFO:     Started reloader process [1] using StatReload
  2025-10-24 07:59:41.097 | Process SpawnProcess-1:
  2025-10-24 07:59:41.098 | Traceback (most recent call last):
  2025-10-24 07:59:41.099 |   File "/usr/local/lib/python3.12/multiprocessing/process.py", line 314, in _bootstrap
  2025-10-24 07:59:41.099 |     self.run()
  2025-10-24 07:59:41.099 |   File "/usr/local/lib/python3.12/multiprocessing/process.py", line 108, in run
  2025-10-24 07:59:41.099 |     self._target(*self._args, **self._kwargs)
  2025-10-24 07:59:41.099 |   File "/opt/venv/lib/python3.12/site-packages/uvicorn/_subprocess.py", line 80, in subprocess_started
  2025-10-24 07:59:41.099 |     target(sockets=sockets)
  2025-10-24 07:59:41.099 |   File "/opt/venv/lib/python3.12/site-packages/uvicorn/server.py", line 67, in run
  2025-10-24 07:59:41.099 |     return asyncio_run(self.serve(sockets=sockets), loop_factory=self.config.get_loop_factory())
  2025-10-24 07:59:41.099 |            ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  2025-10-24 07:59:41.099 |   File "/usr/local/lib/python3.12/asyncio/runners.py", line 195, in run
  2025-10-24 07:59:41.099 |     return runner.run(main)
  2025-10-24 07:59:41.099 |            ^^^^^^^^^^^^^^^^
  2025-10-24 07:59:41.099 |   File "/usr/local/lib/python3.12/asyncio/runners.py", line 118, in run
  2025-10-24 07:59:41.099 |     return self._loop.run_until_complete(task)
  2025-10-24 07:59:41.099 |            ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  2025-10-24 07:59:41.099 |   File "/usr/local/lib/python3.12/asyncio/base_events.py", line 691, in run_until_complete
  2025-10-24 07:59:41.099 |     return future.result()
  2025-10-24 07:59:41.099 |            ^^^^^^^^^^^^^^^
  2025-10-24 07:59:41.099 |   File "/opt/venv/lib/python3.12/site-packages/uvicorn/server.py", line 71, in serve
  2025-10-24 07:59:41.099 |     await self._serve(sockets)
  2025-10-24 07:59:41.099 |   File "/opt/venv/lib/python3.12/site-packages/uvicorn/server.py", line 78, in _serve
  2025-10-24 07:59:41.099 |     config.load()
  2025-10-24 07:59:41.099 |   File "/opt/venv/lib/python3.12/site-packages/uvicorn/config.py", line 439, in load
  2025-10-24 07:59:41.099 |     self.loaded_app = import_from_string(self.app)
  2025-10-24 07:59:41.099 |                       ^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  2025-10-24 07:59:41.099 |   File "/opt/venv/lib/python3.12/site-packages/uvicorn/importer.py", line 19, in import_from_string
  2025-10-24 07:59:41.099 |     module = importlib.import_module(module_str)
  2025-10-24 07:59:41.099 |              ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  2025-10-24 07:59:41.099 |   File "/usr/local/lib/python3.12/importlib/__init__.py", line 90, in import_module
  2025-10-24 07:59:41.099 |     return _bootstrap._gcd_import(name[level:], package, level)
  2025-10-24 07:59:41.099 |            ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  2025-10-24 07:59:41.099 |   File "<frozen importlib._bootstrap>", line 1387, in _gcd_import
  2025-10-24 07:59:41.099 |   File "<frozen importlib._bootstrap>", line 1360, in _find_and_load
  2025-10-24 07:59:41.099 |   File "<frozen importlib._bootstrap>", line 1331, in _find_and_load_unlocked
  2025-10-24 07:59:41.099 |   File "<frozen importlib._bootstrap>", line 935, in _load_unlocked
  2025-10-24 07:59:41.099 |   File "<frozen importlib._bootstrap_external>", line 999, in exec_module
  2025-10-24 07:59:41.099 |   File "<frozen importlib._bootstrap>", line 488, in _call_with_frames_removed
  2025-10-24 07:59:41.099 |   File "/app/app/main.py", line 11, in <module>
  2025-10-24 07:59:41.099 |     from app.api.v1.router import api_router
  2025-10-24 07:59:41.099 |   File "/app/app/api/v1/router.py", line 3, in <module>
  2025-10-24 07:59:41.099 |     from app.api.v1.endpoints import auth, health, public_contact
  2025-10-24 07:59:41.099 |   File "/app/app/api/v1/endpoints/auth/__init__.py", line 7, in <module>
  2025-10-24 07:59:41.099 |     from app.api.v1.endpoints.auth import login, me, pin_verify, session
  2025-10-24 07:59:41.099 |   File "/app/app/api/v1/endpoints/auth/login.py", line 15, in <module>
  2025-10-24 07:59:41.099 |     from app.models.user import User
  2025-10-24 07:59:41.099 |   File "/app/app/models/user.py", line 11, in <module>
  2025-10-24 07:59:41.099 |     from app.db.base import Base
  2025-10-24 07:59:41.099 |   File "/app/app/db/base.py", line 16, in <module>
  2025-10-24 07:59:41.099 |     from app.models.user import User  # noqa: F401  # isort: skip
  2025-10-24 07:59:41.099 |     ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  2025-10-24 07:59:41.099 | ImportError: cannot import name 'User' from partially initialized module 'app.models.user' (most likely due to a circular import) (/app/app/models/user.py)
  ```
- Needs a change to how models are registered during uvicorn boot (e.g., move the eager imports out of `app.db.base` or use late imports) before moving on with remaining tasks.
