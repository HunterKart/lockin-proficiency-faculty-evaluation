# Progress Log — Tenant-Aware Auth, RBAC, and Password Reset (Planning)

**Date**: 2025-10-24  
**Branch**: `003-tenant-auth-rbac`

## What’s Done

- Feature specification authored and validated:
  - specs/003-tenant-auth-rbac/spec.md
- Implementation plan created with architecture/stack and constitution gates:
  - specs/003-tenant-auth-rbac/plan.md
- Research decisions consolidated (sessions, PIN, throttling, tokens, email):
  - specs/003-tenant-auth-rbac/research.md
- Data model for reusable verification tokens and state transitions:
  - specs/003-tenant-auth-rbac/data-model.md
- OpenAPI contracts for auth endpoints (login, pin, forgot, reset, session, me):
  - specs/003-tenant-auth-rbac/contracts/openapi.yaml
- Quickstart for setup, seeding, and manual tests:
  - specs/003-tenant-auth-rbac/quickstart.md
- Tasks list generated and enhanced to satisfy Constitution requirements:
  - specs/003-tenant-auth-rbac/tasks.md
- DB schema documentation updated with `verification_tokens` table (durable, single-use, intent-bound):
  - docs/database-schema.md

## Key Decisions (from research.md)

- Session transport: FastAPI Users CookieTransport + JWTStrategy in HttpOnly cookie; “remember me” extends cookie max-age only for standard roles; global invalidation via `users.token_version`.
- Admin/Super Admin PIN: Two-step flow; session only issued after PIN verification; separate throttling namespace for PIN.
- Throttling: 60-minute rolling window ladder (15s → 30s → 3m → 30m → lock), 24-hour safety ceiling; neutral messages; per-account.
- Email verification tokens: New `verification_tokens` table (UUID PK, `user_id`, `university_id`, `intent`, `jti`, `expires_at`, `used_at`, `metadata`). Single-use and auditable across intents.
- Forgot/Reset: Neutral confirmations; rate-limited emails; reset policy 8–16 chars with letter+number+symbol; must differ from current; invalidate all sessions on success.

## Constitution Compliance Gates (now explicit in plan/tasks)

- Tests required for all new code (backend pytest + httpx; frontend Vitest + Testing Library): T068–T069, T072–T073, T075–T076, T079–T080, T081, T082.
- Rate limiting with slowapi configured and enforced on public endpoints: T061–T062.
- requestId propagation included in error responses and logs: T063.

## Highlights from tasks.md (execution roadmap)

- Foundational (Phase 2):
  - Models + alembic (users/roles/user_roles/universities/audit_logs/verification_tokens): T006–T015
  - Base wiring/imports + FastAPI Users adapter and cookie transport: T016–T019
  - Mail send helpers (fastapi-mail): T020
  - Redis throttling service: T021
  - Neutral error helpers and router mounts: T022–T024
  - Slowapi limiter + decorators: T061–T062
  - RequestID middleware: T063; Audit logging helper: T064; GET /me: T065; Minimal RBAC helper: T066
- US1 (P1) Standard login: endpoints + remember-me + session context + routing; events and tests: T025–T032, T067–T069
- US2 (P1) PIN step: 202 challenge → verify; enforced non-persistent cookies for elevated roles; events and tests: T033–T037, T070–T073
- US3 (P2) Forgot password: router + rate limits + neutral UX; tests: T038–T042, T074–T076
- US4 (P2) Reset password: single-use tokens, policy “different from current”, invalidate sessions; tests: T043–T047, T077–T080
- US5 (P2) Throttling & locks: integrate ladder and lock; unit tests: T048–T051, T081
- US6 (P3) Seeding UCLM tenant + 11 users; verification tests: T052–T055, T082

## Database Foundations

- docs/database-schema.md extended with `verification_tokens` DDL; migrations to implement this and core identity tables are planned under T006–T015.

## Immediate Next Steps (recommended order)

1) Phase 2 — Foundational
- Create models and alembic revisions (T006–T015), then wire base imports (T016).
- Implement FastAPI Users adapter + cookie transport (T017–T019).
- Add mail helper and throttling service (T020–T021).
- Add neutral error helper and mount routers (T022–T024).
- Configure slowapi (T061–T062) and RequestID middleware (T063); add audit helper (T064), GET /me (T065), and minimal RBAC helper (T066).

2) Phase 3 — US1 MVP
- Implement login/session/logout endpoints (T025–T028), wire frontend login (T029–T032), record events (T067), and add tests (T068–T069).

## Notes & Risks

- Elevated role persistence must be ignored server-side regardless of client flag (T070).
- Reset must enforce “different from current” (T077) and TTL=60m (T078).
- All auth-facing endpoints must include requestId in error responses and logs (T063) and be slowapi-limited (T061–T062).

## Hand-off Checklist

- Confirm env for SMTP and Redis per README; set `MAIL_*` and `REDIS_*` values.
- Run `make migrate`/`make migrate-dc` after migrations are added.
- Use specs/003-tenant-auth-rbac/contracts/openapi.yaml for endpoint reference during implementation.
- Execute tests per story; ensure `make ci` passes before merging.

*** End of entry ***
