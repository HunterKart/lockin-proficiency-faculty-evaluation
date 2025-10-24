# Data Model — Tenant-Aware Auth, RBAC, and Password Reset

Created: 2025-10-23 | Branch: 003-tenant-auth-rbac | Spec: specs/003-tenant-auth-rbac/spec.md

## Entities & Relationships

1) User Account (existing)
- Fields (relevant): `id`, `university_id`, `username`, `email`, `password_hash`, `pin_hash` (nullable; for admin/super-admin), `status` (active/inactive/unverified/locked), `token_version`, timestamps
- Relationships: many-to-many `roles` via `user_roles`; belongs to `universities`
- Validation:
  - Email validated (case-insensitive match for lookup)
  - Username unique within tenant (see schema uniqueness across `university_id`, `school_id` and application-level for usernames)
  - Password policy: 8–16 chars; ≥1 letter, ≥1 number, ≥1 symbol; must differ from current hash
  - PIN: six digits; stored as salted hash when role ∈ {admin, super_admin}
- States:
  - `unverified` → `active` when email verified (if enforced) or upon seeding
  - `locked` when throttling reaches hard-lock

2) Role (existing)
- Values: `student`, `faculty`, `department_head`, `university_admin`, `super_admin`
- Drives routing and access scope; carried in session claims

3) Tenant (University) (existing)
- Fields: `id`, `name`, `acronym`, address fields, `status` (pending/active/inactive)
- Relationship: optional link to `university_registration_requests`

4) University Registration Request (existing)
- Fields: institution name/acronym, contact, address, `status` lifecycle, optional docs

5) VerificationToken (new)
- Purpose: Durable, reusable token module for reset-password and future flows
- Table: `verification_tokens`
- Fields:
  - `id` UUID PK
  - `user_id` INT NOT NULL → `users.id`
  - `university_id` INT NOT NULL → `universities.id`
  - `intent` ENUM('RESET_PASSWORD','VERIFY_EMAIL','HIGH_RISK_APPROVAL') NOT NULL
  - `jti` CHAR(36) NOT NULL UNIQUE (if storing hashed token instead, use `token_hash` CHAR(64) UNIQUE)
  - `expires_at` DATETIME NOT NULL
  - `used_at` DATETIME NULL
  - `metadata` JSON NULL
  - `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
- Constraints:
  - Single-use: mark `used_at` at verification; reject reuse
  - Expiry: reject when `expires_at` < now
  - Tenant-aware: `university_id` must match requesting user’s tenant

6) Security Event (existing audit_logs)
- Records: `action`, `actor_user_id`, `university_id`, `ip_address`, `details` JSON, `timestamp`
- Actions of interest: `AUTH_LOGIN_SUCCESS`, `AUTH_LOGIN_FAILURE`, `AUTH_LOCKED`, `PIN_SUCCESS`, `PIN_FAILURE`, `FORGOT_PASSWORD_SENT`, `RESET_SUCCESS`, `RESET_TOKEN_USED`, `RESET_TOKEN_EXPIRED`

7) Redis Ephemeral State (no DB table)
- Throttling keys: `auth:login:{userId}` and `auth:pin:{userId}` store failure counters, timestamps, next-allowed
- Email rate-limit keys: `auth:reset-email:{userId}:1h`, `:24h`
- Session mapping (optional convenience): `auth:sessions:{userId}` set of active session IDs; cleared on reset

## Validation Rules
- Password policy (server): regex-enforced for 8–16 chars with required character classes; compare against current hash to prevent reuse
- PIN policy: exactly six digits; throttle on failure
- Neutral errors: same generic message for invalid identifier/password and invalid PIN
- Email lookup: case-insensitive for email, exact for username

## State Transitions
- Login (standard roles): invalid → neutral error; valid → session cookie issued → route by role
- Login (elevated roles): valid primary → `pin_required` + challenge; valid PIN → session cookie issued; invalid PIN → neutral error + throttle
- Forgot-password: always 202; if account exists and within rate limit → token issued + email sent
- Reset: token valid & unused → rotate password, bump `token_version`, invalidate sessions, redirect with success
- Throttling: after 5 failures, ladder delays apply; next failure after 30m delay locks account; 60-minute quiet window resets ladder; 24h ceiling locks if threshold reached within last day

