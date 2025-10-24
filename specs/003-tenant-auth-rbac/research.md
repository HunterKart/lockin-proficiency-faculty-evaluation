# Research — Tenant-Aware Auth, RBAC, and Password Reset

Created: 2025-10-23 | Branch: 003-tenant-auth-rbac | Spec: specs/003-tenant-auth-rbac/spec.md

## Inputs
- Feature spec requirements (auth + RBAC + PIN + forgot/reset + throttling + seed)
- Constitution and helpful-standards (testing, UX, security, async)
- Tech stack and pinned deps: FastAPI, SQLAlchemy, MySQL 8, Alembic, Redis, RQ, FastAPI Users 14.0.1, email-validator, fastapi-mail
- Context7 docs: FastAPI Users CookieTransport/JWTStrategy, reset/verify routers

## Decisions

1) Session transport and “Remember me”
- Decision: Use FastAPI Users AuthenticationBackend with CookieTransport + JWTStrategy (JWT carried in HttpOnly cookie). Set short lifetime for normal cookie; extend `cookie_max_age` to 30 days only when “Remember me” is selected and role ∈ {student, faculty, department_head}. For elevated roles, ignore/disable persistence.
- Rationale: Matches FastAPI Users patterns; secure HttpOnly cookies; simple integration with existing stack; remember-me behavior aligns with cookie max-age.
- Alternatives considered:
  - Server-side session IDs in Redis: Strong control for invalidation but requires additional session storage and mapping; not necessary given `token_version` and cookie JWT strategy.
  - Bearer tokens only: Does not map easily to "remember me" UX without custom storage.

2) Username or email login
- Decision: Extend login to accept `identifier` (email or username). Lookup by email (case-insensitive) or username (exact) before password verification; return neutral errors.
- Rationale: Required by spec. FastAPI Users default email login can be adapted with a custom authenticate function that pre-resolves the user entity.
- Alternatives considered: Separate fields (email vs username) or separate endpoints; both complicate UX and are unnecessary.

3) Elevated admin/super-admin PIN step
- Decision: Split authentication into two phases for elevated roles. Phase 1 validates primary credentials but does not issue an auth cookie; returns `202 Accepted` with `pin_required=true` and a signed, short-lived `pin_challenge_id`. Phase 2 (`/auth/pin/verify`) validates the six-digit PIN (own throttling ladder) and issues the auth cookie on success.
- Rationale: Prevents session establishment before PIN verification and keeps neutral responses. Clean separation for throttling and audit.
- Alternatives considered: Issue full session then challenge; rejected to avoid creating privileged session before second factor.

4) Progressive throttling and account lock
- Decision: Use Redis per-account keys with a 60-minute rolling window and an additional 24-hour safety ceiling. Maintain counters and a `next_allowed_at` timestamp. Ladder: after 5 failures → 15s; next → 30s; next → 3m; next → 30m; next → hard-lock. PIN throttling tracked separately per account. A clean 60-minute gap resets ladder. Record events in `audit_logs`.
- Rationale: Redis provides O(1) checks and TTL-based windows; DB scanning is heavier and risks hot paths.
- Alternatives considered: DB-only counters; rejected for performance and operational complexity under load.

5) Forgot-password and reset flow
- Decision: Use FastAPI Users reset routers to generate signed tokens; integrate `on_after_forgot_password` to send email via fastapi-mail. Enforce single-use semantics by embedding a JTI that we persist in a new `verification_tokens` table (see #6). Neutral confirmations always. Rate-limit reset emails per account (3/hour, 10/day) using Redis counters.
- Rationale: Aligns with library best practices and spec requirements; durable single-use guarantee and audit.
- Alternatives considered: Purely library-managed tokens without persistence; rejected due to single-use and audit needs across flows.

6) Reusable email-verification tokens
- Decision: Add `verification_tokens` table (UUID primary key) with fields: `user_id`, `university_id`, `intent` (ENUM: RESET_PASSWORD, VERIFY_EMAIL, HIGH_RISK_APPROVAL), `jti` (or store hashed token), `expires_at`, `used_at`, `created_at`, optional `metadata` JSON. Tokens are signed (PyJWT) and include `sub`, `jti`, `intent`, and exp. On verify, ensure not expired and not used; mark `used_at`. Record send/verify in `audit_logs`.
- Rationale: Reusable module supporting multiple intents and durable single-use semantics required by spec; minimal, focused addition.
- Alternatives considered: Reuse `registration_codes`; rejected—different lifecycle and security semantics; codes are multi-use and long-lived.

7) Session invalidation on password reset
- Decision: Bump `users.token_version` on successful password reset. Cookie JWTs embed `token_version`; any mismatch invalidates old sessions automatically across devices. Also clear any Redis session mappings maintained for convenience.
- Rationale: Simple, stateless global invalidation compatible with FastAPI Users.
- Alternatives considered: Server-side session store only; heavier and unnecessary.

8) Seed data for UCLM tenant and 11 users
- Decision: Provide an Alembic revision that creates UCLM tenant + registration request and inserts 11 users with salted password hashes and PINs for admin/super-admin. Roles assigned via `roles` and `user_roles`. Store PIN as salted hash in `users.pin_hash`.
- Rationale: Repeatable, versioned setup via migrations; easy to run via `make migrate`/`make migrate-dc`.
- Alternatives considered: Ad-hoc seed script; acceptable, but Alembic keeps environments consistent.

## Best Practices (Tech Choices)
- FastAPI Users
  - CookieTransport + JWTStrategy recommended for cookie-based auth; use `cookie_max_age` to implement “remember me”.
  - Use `get_reset_password_router` and `get_verify_router`; hook `on_after_forgot_password` to send mail.
- email-validator
  - Validate email shape and domain; treat emails case-insensitively during lookup.
- fastapi-mail
  - SMTP via aiosmtplib; use environment-driven config; template reset/verification emails with clear, neutral copy.
- Redis
  - Use namespaced keys: `auth:login:{userId}`, `auth:pin:{userId}`, `auth:reset-email:{userId}` with TTLs for rolling windows.
- Observability
  - Record IP, tenant, user, time for success/failure events to `audit_logs`.

## Resolved Unknowns
- Session transport: default CookieTransport + JWTStrategy; single-use reset tokens via DB-backed JTI ensure durability. If strict server-side sessions are later required, swap without changing external contract.
- Email token module: generic `verification_tokens` supports reset and future intents.
- Neutral errors: All error paths return generic messages; logs capture detail with `requestId`.

