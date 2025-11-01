# Email-Change Policy + Account Setup Wizard — Implementation Plan

This plan applies the robust forgot-password protections (rate limits, cooldowns, IP backstop, CAPTCHA, idempotency, neutral responses, and observability) to the authenticated email‑change flow in the profile page. The plan is repo‑aligned and references concrete files and patterns already present.

Sections:

-   Goals & Non‑Goals
-   References (backend & frontend)
-   Backend changes
-   Frontend changes
-   Tests
-   Ops / Runbooks
-   Routine checks
-   Execution order

---

## Goals & Non‑Goals

Goals

-   Mirror forgot‑password policy protections for authenticated email change:
    -   Rolling daily limit, cooldown between accepted requests
    -   IP backstop with friction/deferral
    -   CAPTCHA (Cloudflare Turnstile) on attempts n..m and when IP friction applies
    -   Idempotency (client key → baked response)
    -   Neutral, generic envelope with machine‑readable `policy` hints
-   Enable `users.email` to be nullable to support bulk imports (bulk imports is an out of scope functionality but will be implemented in later sessions)
-   Consistent logs with `requestId`, hashed identifiers/IP, and feature flags/limits.

Non‑Goals

-   No changes to public registration flows.
-   No changes to SSO providers or external identity systems.

## Key References

Forgot‑password security (implemented and to be mirrored)

-   Handoff: `progress/forgot-password-policy-handoff.md`
-   Policy engine: `backend/app/services/auth/forgot_policy.py`
-   Verifier: `backend/app/services/security/verification_provider.py`
-   Envelope & hints: `backend/app/schemas/auth.py` (ForgotPassword\* types)
-   Endpoint: `backend/app/api/v1/endpoints/auth/password.py` (forgot/reset)

Existing profile/email endpoints & UI

-   Backend: `backend/app/api/v1/endpoints/users.py` (email change: initiate/confirm/status)
-   Frontend profile: `frontend/src/features/profile/EmailChange.tsx`
-   Password change: backend `password.py:/password/change`, FE `PasswordChangeForm.tsx`

Router + session

-   Router: `frontend/src/routes/router.tsx` (dashboard routes, search params)
-   Session APIs: `frontend/src/api/auth.ts`

Utilities

-   Redis client: `backend/app/services/auth/throttling.py` (get_redis_client)
-   Identifier normalization: `backend/app/core/identifiers.py`
-   Telemetry hashing: `backend/app/core/telemetry.py`
-   Timezone utils: `backend/app/core/timezone.py`

## Backend Changes

### 1) Email‑Change Policy Service

-   Add `backend/app/services/auth/email_change_policy.py` as a near‑clone of `forgot_policy.py`:
    -   Replace `IDENTIFIER_PREFIX = 'auth:recovery'` with `IDENTIFIER_PREFIX = 'auth:email-change'`.
    -   Public methods:
        -   `async def process_request(identifier, *, ip_address, idempotency_key, verification_token, verify) -> PolicyProcessResult`
        -   `async def mark_action_completed(identifier: str) -> None` (same behavior as `mark_reset_completed`, restarts cooldown after a successful confirm)
    -   Keep: accepted window (24h), cooldown handling, idempotency store, IP friction/defer, verification window gates, log with `stable_hash`.
    -   Dependency provider: `get_email_change_policy_service()` analogous to forgot.

Identifier

-   Use normalized email for the identifier key: `normalize_email(new_email)`.

Settings wiring (see §4)

-   Read `AUTH_EMAIL_CHANGE_*` knobs or reuse forgot defaults.

### 2) Schemas (Pydantic)

-   Extend `backend/app/schemas/auth.py` with email‑change start schema and response envelope reusing hint types for consistency:
    -   `class EmailChangeStartRequest(BaseModel)`
        -   `new_email: EmailStr`, `old_email: EmailStr | None` (optional when user has no email),
        -   `current_password: str`
        -   `verification_token: str | None` (alias `verificationToken`)
        -   `idempotency_key: str | None` (alias `idempotencyKey`)
    -   `class EmailChangeResponse(CamelCaseModel)`
        -   `message: str = 'If change can proceed, you will receive a confirmation.'` (neutral)
        -   `policy: ForgotPasswordPolicyHints` (intentionally reused for identical client behavior)
        -   `request_id: str | None` (alias `requestId`)

Notes

-   Reusing `ForgotPasswordPolicyHints` avoids duplicating client rendering logic.

### 3) Endpoints: Authenticated Email Change

-   Update `backend/app/api/v1/endpoints/users.py`:

    -   In `POST /me/email/change-initiate`:
        1. Load user; allow `old_email` mismatch only if `user.email` is null (first‑time add). Otherwise enforce oldEmail matches current.
        2. Verify `current_password` using `user_manager.password_helper.verify_and_update`; persist upgraded hash if returned.
        3. Check uniqueness of `new_email` among other users.
        4. Policy gate BEFORE dispatch:
            - Compose `identifier = normalize_email(new_email)`
            - Read `idempotencyKey` from body or `Idempotency-Key` header.
            - Verify Turnstile via injected `TurnstileVerificationService`
            - If `policy.accepted==true`, record accepted attempt and send verification email as currently implemented.
            - Always return 202 with `EmailChangeResponse { message, policy, requestId }`
        5. On provider/network errors, respond with neutral 503 as currently implemented (no enumeration).
    -   In `POST /me/email/change-confirm`:
        -   On success (email set, token consumed): call `email_change_policy.mark_action_completed(normalize_email(new_email))` to restart cooldown; set `is_verified = True` if applicable.
    -   Keep `GET /me/email/change-status` as-is.

-   Add DI helpers:

    -   `get_email_change_policy_service()` in the new policy file.

-   Add per‑route rate limit to `change-initiate`: `@limiter.limit(settings.auth_email_change_rate_limit)` with default akin to forgot.

### 4) Settings & Feature Flags

-   Update `backend/app/core/config.py` with email‑change knobs (mirror forgot):

    -   `auth_email_change_policy_enabled: bool = True`
    -   `auth_email_change_daily_limit: int = 5`
    -   `auth_email_change_cooldown_seconds: int = 900`
    -   `auth_email_change_verification_start_index: int = 3`
    -   `auth_email_change_verification_end_index: int = 5`
    -   `auth_email_change_ip_window_seconds: int = 60`
    -   `auth_email_change_ip_friction_threshold: int = 10`
    -   `auth_email_change_ip_defer_threshold: int = 20`
    -   `auth_email_change_ip_defer_seconds: int = 60`
    -   `auth_email_change_ip_allowlist: tuple[str, ...]`
    -   `auth_email_change_rate_limit: str = '20/minute'` (SlowAPI decorator)

-   Use forgot values as defaults unless product direction differs.

### 5) Make `users.email` Nullable (Migration)

-   Model: `backend/app/models/user.py` → set `email: Mapped[str | None] = mapped_column(String(255), nullable=True, unique=True, index=True)`.
-   Alembic revision: create `backend/alembic/versions/00xx_make_users_email_nullable.py` with:

    ```py
    def upgrade():
        op.alter_column('users', 'email', existing_type=sa.String(length=255), nullable=True)

    def downgrade():
        op.alter_column('users', 'email', existing_type=sa.String(length=255), nullable=False)
    ```

-   MySQL behavior: UNIQUE index allows multiple NULLs; no additional change is required.
-   Audit adjacent codepaths:
    -   Login accepts username or email; ensure null email path is handled (already supported by login endpoint using identifier routing).

### 6) Observability & Neutral Responses

-   Log email‑change policy decisions with hashed identifiers/IP using `stable_hash` (same fields as forgot policy).
-   Always return neutral envelopes for start; never confirm presence/absence of a destination inbox beyond generic message.
-   Include `requestId` in responses and logs.

## Frontend Changes

### 1) API Client & Types

-   `frontend/src/api/users.ts`:
    -   Add `export type EmailChangeStartPayload = { new_email: string; old_email?: string; current_password: string; verificationToken?: string; idempotencyKey?: string }`
    -   Add `export type EmailChangePolicyHints = ForgotPasswordPolicyHints` (reuse)
    -   Add `export type EmailChangeResponse = { message: string; policy: EmailChangePolicyHints; requestId: string | null }`
    -   Add `export async function startEmailChange(payload: EmailChangeStartPayload): Promise<EmailChangeResponse>` → POST `/api/v1/users/me/email/change-initiate`

### 2) Email Change UI (Profile)

-   Update `frontend/src/features/profile/EmailChange.tsx`:
    -   Generate `idempotencyKey` per attempt with `crypto.randomUUID()`; reuse while blocked by policy.
    -   Show Turnstile when `policy.verification.required && !policy.verification.passed` using existing `CaptchaTurnstile`.
    -   Render `cooldown`, `daily`, and IP messages as in `forgot-password.tsx` (countdowns, defer state disables submit).
    -   Accept `old_email` optionally when the account has no email (based on profile fetch).
    -   Keep neutral copies; display `requestId` subtly.

### 3) Router Integration

-   Keep existing route guards; no hard redirects for setup—overlay the wizard via dashboard layout so query `view` remains intact.
-   Continue auto‑consume `email_change_token` if present in any dashboard URL.

## Tests

Backend (pytest)

-   Unit: `backend/tests/unit/auth/test_email_change_policy.py`
    -   Attempt window trimming; attempt index; cooldown start/extend; daily limit; idempotency; IP friction and defer; verification start/end windows; allowlist
-   Integration:
    -   `test_email_change_start_envelope`: start returns hints, neutral message; CAPTCHA required for attempts 3..5; 6th blocked by limit
    -   `test_email_change_confirm_success`: sets email + `is_verified`, marks cooldown

Frontend (Vitest + Testing Library + MSW)

-   Email step shows Turnstile and renders cooldown/daily/IP hints; idempotency refreshes per attempt
-   Profile `EmailChange` form mirrors forgot‑password UX and handles token auto‑consume

Testing notes

-   Per AGENTS.md: when mocking `@tanstack/react-router`, expose `useNavigate` and `useRouterState`; MSW for API mocks; use `placeholder:text-muted-foreground` utility for placeholders.

## Ops / Runbooks

-   Create `docs/runbooks/email-change-limits.md`:

    -   Clearing counters: Redis key prefixes `auth:email-change:*`
    -   IP allowlisting procedure; environment toggle `AUTH_EMAIL_CHANGE_POLICY_ENABLED`
    -   Observability: log fields for `identifier_hash`, `ip_hash`, attempt index, verification status
    -   Troubleshooting provider failures; staging bypass behavior

-   Update `.env.example` with new `AUTH_EMAIL_CHANGE_*` and `TURNSTILE_*` notes.

## Routine Checks

-   After implementation, run:
    1. `make fmt`
    2. `make ci`
    3. `cd frontend && npm run build`
-   Resolve any lint/type/test/build issues surfaced by these commands before finalizing.

## Execution Order (Granular)

1. Backend: add `email_change_policy.py` + DI helper; config knobs with defaults
2. Schemas: add `EmailChangeStartRequest` and `EmailChangeResponse`
3. Endpoints: wire policy into `change-initiate`; mark cooldown on confirm
4. Migration: make `users.email` nullable; update model; run `make migrate`
5. Frontend APIs: add `startEmailChange`
6. Profile EmailChange UI: add CAPTCHA/idempotency and policy hints
7. Tests: backend unit/integration; frontend unit/component
8. Docs/runbooks/env examples
9. Routine checks: `make fmt` → `make ci` → `cd frontend && npm run build`

---

Notes

-   Keep Alembic revision ID ≤ 32 chars (per AGENTS.md) to avoid MySQL `alembic_version.version_num` overflow.
-   Do not remove existing MySQL time zone hook; continue using `ensure_timezone` utilities and UTC-aware datetimes.
-   Prefer `DATETIME(timezone=True)` as already in models.
