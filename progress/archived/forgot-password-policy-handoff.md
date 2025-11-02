# Forgot‑Password Abuse Protection — Implementation Handoff

This document summarizes what was designed and implemented for the forgot‑password flow rate limiting and abuse protection, why it exists, how it works, what’s left, and how to reuse the same approach for the authenticated email‑change flow on the profile page.

## Outcomes (What Works Today)

- Per‑identifier protections (email/phone normalized) with:
  - Rolling daily limit: 5 accepted dispatches within 24 hours.
  - Cooldown: 15 minutes required between accepted requests; restarts after a successful password change.
  - Human verification: attempts 3–5 require Turnstile; attempt 6 is blocked by daily limit.
  - Idempotency: duplicate submits for the same attempt don’t double‑count or re‑start cooldown.
- IP backstop: gentle, short‑window counters apply friction quickly and defer briefly under heavy pressure across identifiers.
- Neutral responses: endpoint always returns generic success + machine‑readable hints. No account enumeration via status, timing, or wording.
- Observability: privacy‑preserving structured logs emit per attempt with hashed identifier/IP, reasons for friction, and dispatch outcome.
- Rollout and operations: feature‑flagged; runbook added for clearing counters and allowlisting IP ranges.

## High‑Level Architecture

- Backend policy service encapsulates the rules and storage keys, and is invoked by the public endpoint before dispatching any reset factor.
- Identifiers are normalized consistently (email: Unicode NFC, lowercased, punycode domain; phone: E.164) and used as limiter keys.
- Verification is integrated via a provider (Cloudflare Turnstile) that can be bypassed in non‑prod for testing.
- The endpoint always returns a uniform envelope with “policy hints” for the client to render state, while the server remains the source of truth.

## Key Code & Files

- Policy engine and plumbing
  - `backend/app/services/auth/forgot_policy.py` — core limiter with cooldown + rolling window + idempotency + IP backstop; logs decisions.
  - `backend/app/core/identifiers.py` — normalization helpers.
  - `backend/app/core/telemetry.py` — stable HMAC hashing for logs/metrics.
  - `backend/app/services/security/verification_provider.py` — Turnstile verification; production blocks on provider errors; non‑prod may bypass.
  - `backend/app/api/v1/endpoints/auth/password.py:35` — forgot‑password endpoint wires to policy service; dispatch happens only on `accepted=true`.
  - `backend/app/services/auth/user_manager.py:on_after_reset_password` — restarts cooldown after a successful reset.
- Public API contract
  - `backend/app/schemas/auth.py` — request adds `verificationToken` and `idempotencyKey`; response shape `ForgotPasswordResponse` + `policy` hints.
- Settings & env
  - `backend/app/core/config.py` — `AUTH_FORGOT_*` knobs + `TURNSTILE_*`; robust parser for `AUTH_FORGOT_IP_ALLOWLIST`.
  - `backend/.env`, `.env.example`, `.env.docker` — updated with safe defaults.
- Frontend integration
  - `frontend/src/api/auth.ts` — client types for hints and updated request call.
  - `frontend/src/components/verification/CaptchaTurnstile.tsx` — reusable Turnstile wrapper.
  - `frontend/src/routes/public/forgot-password.tsx` — renders verification on attempts 3–5, shows cooldown/daily/IP hints.
- Tests
  - `backend/tests/unit/auth/test_forgot_policy.py` — unit coverage of counter math, gating, daily limit, IP backstop, idempotency.
  - `backend/tests/integration/auth/test_forgot_password_policy.py` — realistic end‑to‑end flows + thresholds.
  - `backend/tests/integration/auth/test_forgot_password.py` — existing forgot‑password tests adapted for the new envelope.
- Ops runbook
  - `docs/runbooks/forgot-password-limits.md` — clear counters, allowlist IPs, toggle feature, and observability notes.

## Policy Hints Contract (Client‑Visible)

`POST /api/v1/auth/forgot-password` always returns 202 with:

- `message`: generic user‑safe text
- `requestId`: reference id (changes per request)
- `policy`:
  - `accepted: boolean` — whether factor dispatch will proceed
  - `attemptIndex: number | null` — index in rolling window (when relevant)
  - `cooldown: { active, secondsRemaining, endsAt }`
  - `daily: { limitReached, nextAllowedAt }`
  - `verification: { required, passed, provider, error }`
  - `ipBackstop: { status: 'none'|'friction'|'deferred', retryAfterSeconds }`

Client uses hints for rendering (countdowns/prompts); server enforces rules.

## Persistence Model (Redis)

- Per identifier (normalized):
  - `auth:recovery:<id>:accepted` (ZSET of timestamps in last 24h)
  - `auth:recovery:<id>:cooldown` (absolute time when next allowed)
  - `auth:recovery:<id>:idem` (idempotency cache → response baking)
- Per IP:
  - `auth:recovery:ip:<ip>` (short window counters)
  - `auth:recovery:ip:<ip>:defer` (brief deferral TTL)

## Settings (Back‑End)

- `AUTH_FORGOT_POLICY_ENABLED=true` — feature flag
- `AUTH_FORGOT_DAILY_LIMIT=5`
- `AUTH_FORGOT_COOLDOWN_SECONDS=900`
- `AUTH_FORGOT_VERIFICATION_START_INDEX=3`
- `AUTH_FORGOT_VERIFICATION_END_INDEX=5`
- `AUTH_FORGOT_IP_WINDOW_SECONDS=120`
- `AUTH_FORGOT_IP_FRICTION_THRESHOLD=20`
- `AUTH_FORGOT_IP_DEFER_THRESHOLD=50`
- `AUTH_FORGOT_IP_DEFER_SECONDS=60`
- `AUTH_FORGOT_IP_ALLOWLIST=[]` — JSON list or CSV string supported
- `TURNSTILE_ENABLED=false|true`, `TURNSTILE_SECRET_KEY=...`

## Rollout & Ops

- Guarded by `AUTH_FORGOT_POLICY_ENABLED`.
- Validate in staging; then canary in production.
- Runbook: clear identifier counters, allowlist a CIDR/IP, or flip the feature flag without losing logs.

## Validation Checklist

- Baseline acceptance (attempts 1–2) → accepted + cooldown.
- Attempts 3–5 → verification required; success leads to dispatch; failures don’t increment daily, but extend cooldown.
- Attempt 6 → daily limit block with `nextAllowedAt`.
- Cooldown restart after successful reset.
- Neutrality across existing/non‑existing identifiers.
- IP backstop friction and deferral across many identifiers from one IP.
- Idempotency: replaying the same attempt doesn’t double‑count.

## Notable Decisions & Rationale

- Verification failures do not consume daily count (fairness and UX) but set/extend cooldown to deter thrashing.
- Reference ID is per request (not per identifier) to assist ops/debug; it does not imply a new attempt was counted.
- IP backstop never discloses IP‑specific reasons to end users; hints are generic and conservative to minimize collateral damage.

---

# Reusing for Authenticated Email‑Change (Profile)

Implement the same protections for the start of the email‑change flow (accessible while authenticated on the profile page) with minimal deviation.

## Scope & Keys

- Scope: start‑change action that dispatches a confirmation factor (e.g., “confirm new email” link or OTP).
- Keying strategy:
  - Primary limiter key: normalized target email (prevents spamming any inbox).
  - Secondary qualifier: optionally include the authenticated `user_id` for idempotency scoping where needed.
  - Keep IP backstop semantics identical to forgot‑password.

## Reusable Components

- Policy engine: duplicate or refactor `ForgotPasswordPolicyService` into a generic `ActionPolicyService` with a namespace parameter (e.g., `auth:email-change`).
  - If refactoring: move shared logic into a base class; child classes only define namespace and action labels.
  - If duplicating: create `EmailChangePolicyService` in `backend/app/services/auth/email_change_policy.py` with the same methods:
    - `process_request(identifier, ip, idempotency_key, verification_token, verify)`
    - `mark_action_completed(identifier)` to restart cooldown after successful change
- Verification provider: reuse `TurnstileVerificationService` unchanged.
- Identifier normalization: reuse `normalize_email`.
- Hints schema: reuse `ForgotPasswordPolicyHints` or define `EmailChangePolicyHints` with the same fields for consistency.

## Backend Work Plan (Email‑Change)

1. Service
   - Create `backend/app/services/auth/email_change_policy.py` (copy from forgot policy, change `IDENTIFIER_PREFIX` to `auth:email-change`).
   - Wire logging `action` values to `EMAIL_CHANGE_*` audit enums if applicable.
2. Schemas
   - Add `EmailChangeStartRequest` and `EmailChangeResponse` mirroring forgot‑password fields (`verificationToken`, `idempotencyKey`, `policy`).
3. Endpoint
   - Add `POST /api/v1/auth/email/change/start` (authenticated).
   - Call policy service first; only proceed to dispatch confirmation factor on `accepted=true`.
   - On successful confirmation (separate endpoint), call `mark_action_completed` to restart cooldown.
4. Settings
   - Add `AUTH_EMAIL_CHANGE_*` knobs (daily limit/cooldown/verification range/IP thresholds) or reuse `AUTH_FORGOT_*` values if policy parity is desired.
5. Observability
   - Reuse stable hashing; logs include `identifier_hash` and `ip_hash` with email‑change action labels.
6. Tests
   - Unit: same matrix as forgot‑password (rolling window edges, cooldown restart after success, 3–5 verification, 6th block, idempotency, IP backstop).
   - Integration: end‑to‑end with authenticated client, exercising neutral envelope and UI prompts.

## Frontend Work Plan (Email‑Change)

1. API & Types
   - Add `startEmailChange(payload)` returning the same envelope hints.
2. UI (Profile view)
   - In `/view?=profile`, add an authenticated form for “Change email”.
   - Mirror the UX patterns from forgot‑password:
     - Always show neutral copy (“We’ve sent a confirmation if available”).
     - When `verification.required`, render the Turnstile widget; block submit until token is available.
     - Show `cooldown` countdown and `daily.nextAllowedAt` where applicable.
     - Expose `requestId` for support.
3. Idempotency
   - Generate a per‑attempt `idempotencyKey` and reuse while the form remains in a blocked state.
4. Accessibility & i18n
   - Reuse the same accessible strings and patterns for keyboard navigation.

## Notes for Reuse

- Keep the policy hints identical across flows so the frontend components can be shared (e.g., a `PolicyHintsPanel` rendering cooldown/daily/IP messages).
- Favor a base policy class with overridable `NAMESPACE` and action labels to minimize drift.
- Confirm that email‑change dispatch semantics are the same (single factor vs. dual factor) before reusing the envelope as‑is.

## Done vs. Next

- Done (forgot‑password): full implementation + tests + env + runbook; feature flag enabled by default in dev.
- Next (email‑change): implement `email_change_policy.py`, add authenticated endpoints, reuse UI patterns for verification/cooldown/daily, and add tests mirroring the forgot‑password scenarios.

---

## Quick Reference (Commands)

- Local dev: `make dev-backend`, `make dev-frontend`
- Docker dev stack: `make up`, `make migrate-dc`, `make down`
- Checks: `make fmt`, `make ci`
- Redis inspect (Docker): `docker compose -f infra/docker-compose.dev.yml exec redis redis-cli`

