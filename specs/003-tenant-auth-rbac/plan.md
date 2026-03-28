# Implementation Plan: Tenant-Aware Auth, RBAC, and Password Reset

**Branch**: `003-tenant-auth-rbac` | **Date**: 2025-10-23 | **Spec**: specs/003-tenant-auth-rbac/spec.md
**Input**: Feature specification from `specs/003-tenant-auth-rbac/spec.md`

**Note**: Filled via planning workflow. See `.specify/templates/commands/plan.md` for process.

## Summary

End-to-end access control for Proficiency: tenant-aware authentication with email/username login, role-based routing, admin/super-admin PIN step, “remember me” for standard roles, neutral messaging, forgot-password with signed single-use links, secure password rotation with session invalidation, progressive throttling, and reusable email verification tokens. Technical approach leverages FastAPI Users (v14) for core auth/reset/verification flows, email-validator for input validation, fastapi-mail for templated email delivery, Redis for throttling counters and session mapping, and Alembic-backed MySQL tables for durable verification tokens and existing identities.

## Technical Context

**Language/Version**: Python 3.12.10 (backend), Node 24.12.0+ (frontend)  
**Primary Dependencies**: FastAPI, SQLAlchemy[asyncio], Alembic, MySQL 8, Redis, RQ, FastAPI Users 14.0.1 (+ fastapi-users-db-sqlalchemy 7.0.0), email-validator 2.2.0, fastapi-mail 1.5.2  
**Storage**: MySQL (identities, roles, durable verification tokens, audit logs), Redis (sessions mapping per user, throttling state)  
**Testing**: Backend pytest + pytest-asyncio + httpx.ASGITransport + respx; Frontend Vitest + Testing Library + MSW  
**Target Platform**: Linux server (Docker Compose for dev/prod)  
**Project Type**: Web app (backend + frontend)  
**Performance Goals**: Auth and routing complete < 10s end-to-end for 95% cases; throttling logic O(1) per attempt; emails dispatched < 2 minutes from request  
**Constraints**: Neutral copy, no info leaks; async handlers; rate limiting on public endpoints; password policy 8–16 chars with letter+number+symbol; admins cannot persist sessions  
**Scale/Scope**: Initial single-tenant deployments; future multi-tenant ready per schema; up to campus-scale users

Clarification Resolved
- Session transport: Use FastAPI Users CookieTransport + JWTStrategy carried in an HttpOnly cookie. Standard logins issue browser-session cookies; “remember me” sets explicit `Max-Age`/`Expires` for 30 days. Leverage `users.token_version` for global invalidation. If strict server-side sessions are mandated later, we can swap to Redis-backed session IDs without changing external contracts.

## Constitution Check

GATE pre-Phase 0 (with explicit tasks ensuring compliance)
- Simplicity/Maintainability: Aligns to existing patterns under `apps/backend/app/*` and `apps/frontend/src/*`. PASS
- UX Consistency: Use shadcn/ui + Tailwind tokens; pointer cursor on interactive controls. PASS
- Testing: Mandatory tests added as tasks (T068–T069, T072–T073, T075–T076, T079–T080, T081, T082). PASS contingent on executing these tasks.
- Security/Config: .env for secrets; slowapi rate limiting tasks added (T061–T062); requestId middleware/task added (T063); parameterized SQLAlchemy; neutral errors. PASS contingent on executing these tasks.
- Async Backend: All handlers async; heavy tasks via RQ. PASS
- Tech Stack: Uses declared stack; FastAPI Users already pinned. PASS

No violations detected.

## Project Structure

### Documentation (this feature)

```text
specs/003-tenant-auth-rbac/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── contracts/
```

### Source Code (repository root)

```text
apps/backend/
├── app/
│   ├── api/v1/endpoints/auth/      # login, pin, forgot, reset, session, me
│   ├── core/                       # config, rate limits
│   ├── db/                         # session/base
│   ├── models/                     # SQLAlchemy models (users/roles exist, add verification_tokens)
│   ├── services/auth/              # user manager, throttling, email templates, RBAC helpers
│   └── main.py                     # mount routers
└── tests/
    ├── integration/auth/
    └── unit/auth/

apps/frontend/
└── src/
    ├── routes/auth/                # login, forgot, reset views (wire to API)
    ├── api/                        # client wrappers
    └── test/                       # existing Vitest suites (extend for flows)
```

**Structure Decision**: Existing apps/backend/frontend split retained; feature lives under backend `api/v1/endpoints/auth`, `services/auth`, and minimal additions to models. Frontend wires existing placeholders to API.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| New table: `verification_tokens` | Enforce signed, expiring, single-use tokens and reuse across intents with durable auditability | Purely ephemeral Redis tokens cannot guarantee single-use durability or support future flows requiring audit beyond TTL |
