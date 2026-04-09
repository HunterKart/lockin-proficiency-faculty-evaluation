# Phase 1 Data Model: Manual University User Signup

**Feature**: `specs/007-manual-university-signup/spec.md`  
**Research**: `specs/007-manual-university-signup/research.md`  
**Date**: 2026-01-16

This document defines the minimal data model needed to implement the manual signup flow end-to-end, while aligning with the repository’s existing user/tenant models and `docs/database-schema.md`.

## New / Updated Entities

### 1) `registration_codes` (Access Codes)

**Purpose**: Bind a manual signup attempt to a specific university tenant and a specific role.

**Key fields (baseline aligns with `docs/database-schema.md`)**
- `id`: integer primary key
- `university_id`: FK → `universities.id` (tenant binding)
- `role_id`: FK → `roles.id` (role binding; only student/faculty/department_head are eligible for this flow)
- `code_value`: unique string (user-entered Access Code)
- `max_uses`: integer (default 1)
- `current_uses`: integer (default 0)
- `status`: enum (`active` / `inactive`)
- `expires_at`: nullable datetime
- `created_at`: datetime

**Optional extension (not in the current schema reference)**
- `source`: string/enum (e.g., `seeded`, `admin_issued`) to distinguish seeded codes from future admin-managed codes

**Validation rules**
- Only roles in `{student, faculty, department_head}` are eligible for manual signup verification.
- A code is **ineligible** when: status != active, expired, or `current_uses >= max_uses`.
- **Normalization**: Access Code matching is case-insensitive and whitespace-trimmed. Store `code_value` in a normalized form (recommended: uppercase + trimmed) and apply the same normalization to user input before lookup.

**Relationships**
- `registration_codes.university_id` → `universities.id`
- `registration_codes.role_id` → `roles.id`

---

### 2) `major_departments`

**Purpose**: Tenant-scoped top-level academic categories used to organize departments.

**Key fields**
- `id`: integer primary key
- `university_id`: FK → `universities.id`
- `name`: string (unique per university)
- `code`: string (unique per university)
- `created_at`, `updated_at`

**Validation rules**
- `name` unique within the same university tenant.
- `code` unique within the same university tenant.

---

### 3) `departments`

**Purpose**: Tenant-scoped list used by signup Step 2.

**Key fields**
- `id`: integer primary key
- `university_id`: FK → `universities.id`
- `major_department_id`: FK → `major_departments.id`
- `name`: string
- `short_name`: nullable string
- `head_user_id`: nullable FK → `users.id` (optional; not required for signup)
- `created_at`, `updated_at`

**Validation rules**
- Department names are not unique. Identity and tenancy rely on the department id and the owning
  university.

---

### 4) `programs`

**Purpose**: Tenant-scoped list used by signup Step 2 for students.

**Key fields**
- `id`: integer primary key
- `university_id`: FK → `universities.id`
- `department_id`: FK → `departments.id`
- `name`: string
- `program_code`: string (unique per university)
- `created_at`, `updated_at`

**Validation rules**
- `program_code` unique within the same university tenant.
- For student signup, the selected program must belong to the selected department and university.

---

### 5) `users` (add `department_id` + enforce missing FKs)

**Purpose**: Store the user created in Step 3 as `unverified` until Step 4 OTP verification completes.

**New/updated fields**
- Add `department_id`: nullable FK → `departments.id` (a “home department” field)
- Convert existing placeholders into real constraints:
  - `users.program_id`: FK → `programs.id` (nullable)
  - `users.registration_code_id`: FK → `registration_codes.id` (nullable)

**Validation rules (manual signup specific)**
- For student role: `department_id` required and `program_id` required, and the chosen program must belong to the chosen department.
- For faculty/department head: `department_id` required and `program_id` must be null.
- Email remains globally unique (`users.email` unique), consistent with current model.
- `users.school_id` remains unique within university (existing unique constraint).
- `users.username` is required and must be unique within the university tenant.
  - Username rules: 3–50 characters; lowercase letters (`a–z`), numbers (`0–9`), dots (`.`), hyphens (`-`) only; cannot begin or end with dot/hyphen.
  - Normalization: lowercase + trim; spaces become `-`; other characters are removed; repeated `--` and `..` collapse.

---

### 5) `signup_email_otps` (6-digit OTP verification for signup)

**Purpose**: Durable, server-enforced OTP verification and throttling state for Step 4.

**Key fields**
- `id`: integer primary key
- `user_id`: FK → `users.id` (unique per user; only one “active” signup OTP state at a time)
- `university_id`: FK → `universities.id` (redundant but simplifies queries/audit)
- `email`: string (current email being verified; snapshot used to display Step 4 status)
- `code_hash`: string (hash of the latest 6-digit code; never store the raw code)
- `expires_at`: datetime (5 minutes after issuance)
- `verification_attempts`: integer (counts wrong-code attempts)
- `verify_locked_until`: nullable datetime (progressive lockout for wrong-code brute-force)
- `last_sent_at`: datetime
- `resend_count`: integer
- `resend_available_at`: datetime (next allowed resend)
- `resend_locked_until`: nullable datetime (5-minute lock after the 5th attempt)
- `email_change_count`: integer (consecutive changes)
- `email_change_locked_until`: nullable datetime (5-minute lock after 3 changes; attempts during lock extend)
- `created_at`, `updated_at`

**Validation rules**
- OTP is valid only if:
  - `now() < expires_at`, and
  - the submitted 6-digit code matches `code_hash` (constant-time compare).
- When a new code is issued (resend or email change), overwrite `code_hash` and `expires_at`; old codes are automatically invalid.
- Throttle rules:
  - Resend cooldown schedule: 30s → 60s → 90s → 120s; on 5th resend attempt, lock for 5 minutes.
  - Change-email: allow 3 consecutive changes; then lock for 5 minutes; attempts during the lock restart the 5-minute timer.
- Wrong-code rules:
  - After repeated wrong codes, OTP verification is temporarily locked using the schedule in `research.md` (attempts 4+ apply progressively longer lockouts).

---

## State Transitions

### User activation

- Step 3 (password set):
  - Create `users` row with `status=unverified`, `is_verified=false`.
  - Create a `user_roles` row for the derived role from the Access Code.
  - Create/update `signup_email_otps` row and send the first OTP email.
- Step 4 (OTP verified):
  - Set `users.is_verified=true`.
  - Set `users.status=active`.
  - Mark OTP record as completed (either delete, or keep and set `expires_at` in the past and/or store a `verified_at` timestamp if desired for audit).

### Access Code usage

- Step 1 verify success:
  - Do not increment `current_uses` yet (avoid consuming codes when the user abandons early).
- Step 3 account creation success:
  - Increment `registration_codes.current_uses` and link `users.registration_code_id`.
  - The increment MUST be concurrency-safe (atomic) and enforce `current_uses < max_uses` at update time.
  - **Implementation note**: In MySQL, lock the `registration_codes` row (`SELECT ... FOR UPDATE`) inside the create-account transaction before consuming it. In SQLite-based tests, a per-access-code lock may be used to keep concurrent tests deterministic.

## Indexing and Constraints (high level)

- `registration_codes.code_value` unique index.
- `departments`: unique (`university_id`, `name`).
- `programs`: unique (`university_id`, `program_code`).
- `signup_email_otps`: unique (`user_id`).

## Notes

- All timestamps use timezone-aware datetimes and the project helpers in `app.core.timezone`.
- This design intentionally keeps OTP state in the database (not only Redis) to support refresh-safe Step 4 behavior and deterministic testing.
