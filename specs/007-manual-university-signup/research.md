# Phase 0 Research: Manual University User Signup

**Feature**: `specs/007-manual-university-signup/spec.md`  
**Plan**: `specs/007-manual-university-signup/plan.md`  
**Date**: 2026-01-16

This document captures the design decisions needed before implementation, grounded in existing repository patterns (public endpoints, standardized error responses, Turnstile verification, and mail sending).

## Decision 1: Where “durable” signup state starts

**Decision**: Create durable server-side state only when Step 3 completes and email verification begins (Step 4). Before that, use short-lived, client-held state (router state) plus a signed, expiring server-issued ticket for Access Code results.

**Rationale**:
- Matches the product rule: refresh resets Steps 1–3, but Step 4 becomes durable.
- Avoids creating a long-lived server session too early (reduces attack surface and cleanup needs).

**Alternatives considered**:
- Persist a server session from Step 1: rejected because it violates “refresh resets flow” and increases abuse risk.
- Persist everything only client-side (localStorage): rejected because Step 4 requires server-enforced resend/change-email throttles.

## Decision 2: Access Code modeling + verification output

**Decision**: Add a `registration_codes` table (tenant + role bound) and verify codes through a public endpoint that returns:
- a signed, short-lived “Access Code ticket” (contains university + role + registrationCodeId; expires quickly), and
- tenant-scoped department/program options (for Step 2).

**Rationale**:
- Keeps Access Code verification deterministic and auditable.
- Ensures Step 2 validation can be server-enforced without making Step 1 durable.
- Supports future admin-issued codes while keeping seeded codes distinguishable.

**Alternatives considered**:
- Encode tenant/role directly in the Access Code string: rejected (spec says tenant/role not embedded).
- Store Step 1 output in an in-memory cache: rejected (not stable across restarts and harder to test).

## Decision 3: Departments/programs availability

**Decision**: Implement tenant-scoped `departments` and `programs` tables (per `docs/database-schema.md`) and expose read-only public listings scoped to the derived university for signup. Return departments during Step 1, and fetch programs only after a department is selected (to keep responses small at scale).

**Rationale**:
- The signup flow requires server validation that department/program belong to the derived university.
- These entities are foundational for later evaluation features, so implementing them now unblocks multiple areas.

**Alternatives considered**:
- Hardcode department/program data for initial universities: rejected (non-scalable; conflicts with multi-tenant design).

## Decision 3.1: Store “home department” on the user record

**Decision**: Add `users.department_id` as a “home department” field used by manual signup for all roles.

**Rationale**:
- The feature brief requires faculty/department heads to select a department, and there is no simple “home department” column today.
- This is a simple, reusable attribute for many future use cases (profiles, filtering, dashboards), without forcing the signup flow to create term-based affiliation rows.

**Guardrails**:
- For student signups: still require `program_id`, and validate the selected program belongs to the selected department and university.

**Alternatives considered**:
- Only store `program_id` for students and derive department via joins: rejected because the UI collects department explicitly and we want a stable “home department” value for non-students too.
- Use the term-based `faculty_department_affiliations` table: rejected for signup because it depends on the existence of an active term and adds complexity unrelated to account creation.

## Decision 4: When to create the user record
## Decision 4: When to create the user record

**Decision**: Create the `users` row at Step 3 (password set), as `status=unverified` and `is_verified=false`, and only transition to active after OTP verification.

**Rationale**:
- Ensures email OTP can reference a concrete user record (simple FK, clear ownership).
- Matches existing user lifecycle (`UserStatus.UNVERIFIED` already exists).
- Avoids “password is required” DB constraints blocking earlier user creation.

**Alternatives considered**:
- Create user only after OTP success: rejected (would require a separate “pending registration” table that mirrors user fields anyway).
- Create user at Step 2 with a placeholder password: rejected (weakens invariants; complicates password policy/auditing).

## Decision 5: OTP storage and invalidation

**Decision**: Add a dedicated `signup_email_otps` table (one active row per user during signup) that stores:
- a hash of the latest 6-digit code (never store raw codes),
- the expiry time (5 minutes),
- resend and change-email counters + lockouts.

When resending or changing email, overwrite the stored hash and expiry; the previous code is invalid automatically.

**Rationale**:
- Keeps OTP semantics separate from `verification_tokens` (which is currently used for signed links/tokens).
- Enables strict server-side enforcement of expiry, “latest code wins”, and cooldowns across page refreshes.

**Alternatives considered**:
- Reuse `verification_tokens` with metadata for OTP: rejected (mixes “signed token link” and “numeric OTP” semantics under the same intent and complicates queries).
- Store OTP and throttles in Redis only: rejected (durability requirement for Step 4, and higher risk of state loss on cache eviction).

## Decision 6: Resend + change-email throttling model

**Decision**: Enforce throttles in the DB record (`signup_email_otps`) with explicit timestamps:
- resend cooldown schedule: 30s → 60s → 90s → 120s; on 5th attempt lock for 5 minutes.
- change-email: allow 3 consecutive changes; after the third change lock for 5 minutes; attempts during lock restart the 5-minute timer.

Expose status endpoints that return `secondsRemaining` so the frontend can render a countdown.

**Rationale**:
- DB-backed timestamps survive refresh and keep enforcement consistent.
- Keeps logic testable with deterministic “now()” handling (project timezone helpers).

**Alternatives considered**:
- Implement cooldowns purely client-side: rejected (easy to bypass, breaks abuse controls).

## Decision 6.1: Pending-signup cookie details (Step 4 refresh safety)

**Decision**: Use an HttpOnly cookie to identify the pending signup for Step 4 refresh safety.

**Recommended cookie details**:
- Name: `manual_signup_token`
- HttpOnly: yes (not readable by JavaScript)
- SameSite: Lax (works for normal navigation while reducing CSRF risk)
- Secure: true in production (false in local dev if needed)
- Path: `/api/v1/public/manual-signup`
- Expiry: short (example: 30 minutes) and renewed as needed during Step 4 actions

**Rationale**:
- The feature brief requires Step 4 to survive refresh; a secure cookie is a good fit for that.
- Keeping it short-lived reduces risk if a device is shared.

## Decision 7: Bot protection (Turnstile)

**Decision**: Reuse `TurnstileVerificationService` and require a successful token (when enabled/configured) for:
- Access Code verification
- OTP resend
- email change during verification

**Rationale**:
- Matches existing public-registration and auth flows.
- Makes abuse harder without inventing a new verification mechanism.

**Alternatives considered**:
- Always require Turnstile even when disabled: rejected (must remain configuration-driven).

## Decision 8: Account activation gate in login

**Decision**: Block authentication for unverified/unactivated accounts by requiring `user.status == active` (or `is_verified == true`) at login.

**Rationale**:
- The spec explicitly requires email verification before the account becomes active.
- Without this, `UNVERIFIED` users could login today (current auth path does not block them).

**Alternatives considered**:
- Allow login but gate all routes behind “verify email”: rejected (higher UX complexity and not aligned with current auth patterns).

**Dependency reference (Context7)**:
- FastAPI Users supports requiring verification at login via its auth router configuration (e.g., `requires_verification=True`). Our backend uses a custom login flow, but the underlying principle is the same: do not authenticate unverified accounts.

## Decision 8.1: Align password policy across the system

**Decision**: Make password rules consistent across backend and frontend to match the feature brief:
8–25 characters and must include at least one letter, one number, and one symbol/special character.

**Rationale**:
- The feature brief explicitly sets these rules.
- The backend currently enforces a different max length and other flows use schema constraints; inconsistency will cause confusing failures.

**Implementation note**:
- Update the backend password validator and any request schemas that still cap at 16 so manual signup and password reset behave consistently.

## Decision 9: Username handling (auto-fill but editable)

**Decision**: Add a username field to Step 2 that is auto-filled using `{university_acronym}-{school_id}` (example: `uclm-23210792`), but allow the user to edit it.

**Rationale**:
- The database requires `username` and enforces uniqueness within a university tenant.
- Auto-fill reduces friction, but editability supports user preference and avoids conflicts.

**Rules**:
- Normalize to lowercase and trim whitespace.
- Replace spaces with hyphens (`-`) and remove any characters outside `a–z`, `0–9`, dot (`.`), and hyphen (`-`).
- Collapse repeated hyphens (`--` → `-`) and repeated dots (`..` → `.`).
- Disallow usernames that begin or end with a dot or hyphen.
- Length: 3–50 characters.
- Enforce uniqueness within the same university tenant (matches the existing DB constraint on `(university_id, username)`).
- If the requested username is unavailable, return “choose a different username” and optionally suggest variants (example: append `-2`, `-3`, etc.).

**Repository alignment**:
- These rules intentionally match the existing “university registration” username behavior:
  - Frontend uses a pattern equivalent to: “lowercase letters, numbers, dots, hyphens; 3–50; no dot/hyphen at the ends”.
  - Backend normalizes to lowercase and rejects usernames starting/ending with dot/hyphen.
  - Frontend already has reusable helpers for this in `apps/frontend/src/lib/strings/acronym.ts` (`generateUsernameSuggestion`, `sanitizeUsernameInput`).
  - Frontend’s existing validation regex is defined in `apps/frontend/src/routes/public/signup/register-university.tsx` as `usernamePattern`.

## Decision 9: Error responses and information disclosure

**Decision**: Use standardized error responses (`error_response`) and ensure public failures:
- do not reveal tenant identity or role when an Access Code is invalid/expired,
- include a `requestId` for all error responses,
- use clear, user-safe messages for conflicts (email already used, school ID already used).

**Rationale**:
- Aligns with `helpful-standards/error-handling-guidelines.md` and existing endpoints.

**Tradeoff decision**:
- For “email already used” and similar conflicts, prefer neutral, user-friendly wording that does not confirm whether an account exists (to reduce account-discovery abuse).

## Decision 10: Seeding initial Access Codes

**Decision**: Provide an Alembic seed migration for initial per-university Access Codes with a clear “seeded” marker, keeping revision IDs ≤ 32 characters.

**Rationale**:
- The spec expects seeded codes now but future admin-issued codes later; we need a durable foundation.

## Decision 11: OTP wrong-code brute-force protection

**Decision**: Add a progressive lockout for wrong OTP entries (separate from resend/change-email throttles).

**Rules (final)**:
- Track `verification_attempts` for the current OTP code.
- Allow the first **3** wrong codes with no lock.
- Starting on the **4th** wrong code, apply this progressive lockout schedule:
  - Attempt 4 → lock 30 seconds
  - Attempt 5 → lock 60 seconds
  - Attempt 6 → lock 5 minutes
  - Attempt 7 → lock 15 minutes
  - Attempt 8 and beyond → lock 60 minutes
- Attempts made while locked do not increment `verification_attempts`; instead return “try again in X seconds”.
- When a new OTP is issued (resend or change-email), reset `verification_attempts` to 0 and clear the verify-lock (the resend/change-email paths are already throttled and bot-protected).

**Rationale**:
- The flow is public-facing; OTP verification needs protection against guessing.
- This mirrors the “progressive restriction” approach used in other auth areas in the repo.

## Decision 12: Access Code normalization (case-insensitive + trimmed)

**Decision**: Treat Access Codes as case-insensitive and whitespace-trimmed at verification time.

**Rules (final)**:
- Normalize user input by trimming surrounding whitespace and uppercasing before lookup.
- Store seeded/admin-issued codes in normalized form (recommended: uppercase) so support/debugging is consistent.

**Rationale**:
- Reduces user friction from casing/spacing mistakes.
- Keeps Access Codes meaningful (e.g., include the university acronym) while remaining unique.

## Decision 13: Concurrency-safe Access Code consumption

**Decision**: Consume an Access Code only during Step 3 account creation, using an atomic database update that enforces `current_uses < max_uses`.

**Rules (final)**:
- Perform a single `UPDATE ... SET current_uses = current_uses + 1 ... WHERE current_uses < max_uses` (and status/expiry eligibility) inside the same DB transaction as user creation.
- If the update affects 0 rows, treat it as “code exhausted” and return a `409 Conflict` without creating a user.

**Implementation notes (parity + determinism)**:
- **Production (MySQL)**: lock the `registration_codes` row first (`SELECT ... FOR UPDATE`) inside the same transaction, then perform the atomic `UPDATE` consumption. This reduces race edge cases under load and aligns with the “single-use must not be over-consumed” requirement.
- **Tests (SQLite in-memory)**: concurrent requests can be non-deterministic due to SQLite/aiosqlite connection/transaction behavior. Use a per-access-code lock for create-account in tests to keep the concurrency regression deterministic while still asserting “exactly one success.”

**Rationale**:
- Prevents single-use codes from being over-consumed under concurrent requests.
- Avoids burning codes at Step 1 while still keeping code usage correct.

## Decision 14: Pending signup resume (cookie/session loss)

**Decision**: Add a dedicated “resume pending verification” endpoint that re-issues the pending signup cookie/token after the user re-authenticates with their identifier (email or username) and password, without issuing a normal login session.

**Rules (final)**:
- Require identifier + password and return only pending-signup context (email + OTP/resend timestamps).
- Do not disclose tenant/role details on failures; rate-limit and/or bot-protect the endpoint similar to other public auth surfaces.
- If the OTP is expired/missing, the resume endpoint attempts to issue a new OTP using the **same resend cooldown schedule and lock semantics** as `POST /otp/resend` (i.e., it updates resend counters/timestamps exactly as if the user pressed “Resend”).
  - If OTP issuance is blocked by the resend cooldown/lock, resume still succeeds but returns the current pending timestamps (no new OTP sent).

**Rationale**:
- Solves the “zombie user” / “bricked signup” issue without introducing email-link takeover risk (email ownership alone should not activate an attacker-chosen password).
- Keeps UX recoverable while staying aligned with existing auth patterns (password verification) and avoiding overengineering.

## Decision 15: Pending password reset (pre-activation)

**Decision**: Add manual-signup-specific password reset request/confirm endpoints for pending accounts (unverified + inactive).

**Rules (final)**:
- Request is tenant-safe and returns a neutral message regardless of whether the account exists.
- Confirm updates only the password; it MUST NOT activate the account (OTP verification is still required).
- When Turnstile is enabled/required, the reset request endpoint requires a verification token.
- Reuse the existing password reset token mechanics (same signed token + `verification_tokens` storage) and `RESET_PASSWORD` intent; the **only** difference is eligibility (pending manual-signup users only) and “does not activate account” semantics.

**Rationale**:
- Restores recoverability when a user forgets the Step 3 password before completing OTP verification, without weakening global password reset eligibility rules for inactive users.

## Dependency notes (Context7)

This feature is designed to work with existing repository dependencies (FastAPI, SQLAlchemy, fastapi-users, fastapi-mail, slowapi, Redis).
If implementation requires deeper integration details (e.g., fastapi-users lifecycle hooks or fastapi-mail message sending patterns), use Context7 to pull the current docs for those libraries and align them with the pinned versions in `apps/backend/requirements-dev.txt`.

Note: Context7 returned strong documentation coverage for `fastapi-users`. It did not surface a dedicated `fastapi-mail` library entry in the current index, so the implementation should follow the existing in-repo patterns in `apps/backend/app/services/auth/email.py`.
