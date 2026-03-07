# Manual Signup Access Codes (Step 1) — Seeding and Mechanics

Date: 2026-01-18  
Feature: `007-manual-university-signup`

This document explains how **Access Codes** work for the manual university signup flow, with a focus on:

- how codes are **seeded** today (so the flow can be tested and demoed), and
- how codes are **validated and consumed** in the API (so a future “University Admin creates codes” feature has a clear starting point).

The goal is to be a practical reference for developers and future AI agents: it is written to read like a feature brief, but it also points to the concrete implementation files.

---

## 1) What an Access Code is (business meaning)

An **Access Code** is a university‑issued code that a user enters at **Step 1** of signup.

It answers two questions:

1) **Which university tenant** is this signup for?  
2) **Which role** is the user allowed to create through this code (student/faculty/department head)?

This allows signup to be self‑service while staying tenant‑safe and preventing users from choosing a role or tenant arbitrarily.

---

## 2) Where Access Codes live (data model)

Access Codes are stored in the `registration_codes` table (model: `RegistrationCode`).

Primary file references:

- Model: `apps/backend/app/models/registration_code.py`
- Migration (table creation): `apps/backend/alembic/versions/0026_manual_signup_tables.py`

Key fields:

- `university_id`: the tenant the code belongs to
- `role_id`: the role granted by the code
- `code_value`: the code string users type (stored in normalized form)
- `status`: `active` / `inactive`
- `expires_at`: optional expiry timestamp
- `max_uses` / `current_uses`: usage cap and current usage count

Important constraint:

- `code_value` is **globally unique** (constraint `uq_registration_codes_code_value`).
  - This means codes must not collide across universities.
  - Current seeded values include the university acronym in the string to keep them unique (example: `UCLM-STU-0001`).

---

## 3) Normalization rules (how codes are compared)

Access Code lookups are case‑insensitive and whitespace‑trimmed.

Current behavior:

- User input is normalized by trimming and uppercasing.
- Codes are stored in the database in normalized form (uppercase + trimmed).

Why this matters:

- It reduces user friction (e.g., ` uclm-stu-0001 ` still works).
- It makes support/debugging consistent because the database stores one canonical form.

Primary file references:

- API/service normalization: `apps/backend/app/services/auth/manual_signup.py`
- Seed normalization: `apps/backend/alembic/versions/0027_manual_signup_seed.py` (`normalized = code_value.strip().upper()`)

---

## 4) How seeding is done today (baseline demo data)

### 4.1 Why a seed migration exists

Until there is an admin UI for generating codes, the flow still needs “real” data to:

- demonstrate the end‑to‑end signup,
- run integration tests,
- support local development without manual SQL.

So we seed:

- a minimal academic structure (department + program), and
- one Access Code per eligible role (student/faculty/department head).

### 4.2 Seed migration entry point

The seed migration is:

- `apps/backend/alembic/versions/0027_manual_signup_seed.py`

What it does (high level):

1) Locates the target university tenant.
2) Ensures a department exists for that university.
3) Ensures a program exists under that department.
4) Inserts one `registration_codes` row per eligible role, if it does not already exist.

The seed is designed to be **idempotent** (safe to run more than once): it checks for existing rows before inserting.

### 4.3 How the migration chooses the university

The migration tries, in order:

1) Find `universities.id == 1`, else
2) Find `universities.acronym == 'UCLM'`

If neither is found, it raises an error so we do not silently seed codes for a missing tenant.

Why this matters for future work:

- A future admin‑created code feature should not hardcode a tenant ID like this.
- This migration is a “bootstrap” only; it’s acceptable for dev/demo, but not a pattern to copy into runtime code.

### 4.4 Seeded roles and example codes

Seeded role → code mapping (current baseline):

- student → `UCLM-STU-0001`
- faculty → `UCLM-FAC-0001`
- department_head → `UCLM-DH-0001`

Notes:

- These values are normalized on insert (uppercase).
- The database enforces global uniqueness of `code_value`, so codes include the tenant acronym to avoid collisions.

---

## 5) How Step 1 “Verify Access Code” works (API mechanics)

### 5.1 API entry point

Endpoint:

- `POST /api/v1/public/manual-signup/access-code/verify`

Primary file references:

- Router: `apps/backend/app/api/v1/endpoints/public_manual_signup.py`
- Service: `apps/backend/app/services/auth/manual_signup.py`

### 5.2 What the verification does

When a user submits an Access Code, the service:

1) Normalizes the input (trim + uppercase).
2) Looks up a matching `registration_codes` row.
3) Verifies eligibility and availability:
   - role must be one of the allowed roles for this flow,
   - status must be `active`,
   - if `expires_at` exists, it must not be expired,
   - `current_uses < max_uses` must still be true.
4) Returns a successful response **without consuming the code**.

### 5.3 Tenant safety and user‑safe failures

For invalid codes, the endpoint returns a neutral “invalid/expired code” style message and does not disclose tenant or role details.

This is important because the endpoint is public.

### 5.4 Output of Step 1

On success, Step 1 returns:

- a short‑lived signed **ticket** (used for Step 2–3),
- the derived university summary,
- the derived role name,
- departments for the derived university (and a “programs by department” lookup mode).

The **ticket** acts as proof that the user passed Step 1, without creating durable server state yet.

Primary file references:

- Ticket issuance/verification helpers: `apps/backend/app/services/auth/manual_signup_tokens.py`

---

## 6) When the Access Code is consumed (usage counting)

Access Codes are **not** consumed during Step 1.

They are consumed during Step 3 (Create Account):

- `POST /api/v1/public/manual-signup/create-account`

What “consume” means:

- `registration_codes.current_uses` is incremented (atomically) and the created user links to `registration_code_id`.

Why it is done at Step 3:

- Step 1 is easy to abandon; consuming early would waste codes.
- Step 3 is the “commit point” where we create a pending account.

Concurrency detail (important for future admin issuance):

- The backend uses a conditional atomic update (`current_uses < max_uses`) so single‑use codes can’t be double‑consumed under concurrent requests.
- On MySQL, the code row is also locked (`SELECT … FOR UPDATE`) during account creation to tighten safety under load.

Primary file references:

- Consumption logic: `apps/backend/app/services/auth/manual_signup.py` (`create_account`)

---

## 7) Testing reference (how tests seed codes)

Integration tests seed minimal data independently from Alembic seed migrations.

Primary file references:

- `apps/backend/tests/integration/conftest.py` (`manual_signup_seed` fixture)

This fixture:

- creates a university record,
- creates roles,
- creates a department and program,
- creates one code per eligible role.

This keeps tests deterministic and independent of the dev seed migration.

---

## 8) Guidance for the future “University Admin creates Access Codes” feature

This section is not an implementation, but a checklist of rules implied by the current foundation.

### 8.1 Data to create

An admin “create access code” action should create a `registration_codes` row with:

- `university_id` = the admin’s tenant
- `role_id` = one of the eligible roles
- `code_value` = normalized (trim + uppercase)
- `status` = typically `active`
- optional `expires_at`
- `max_uses` and `current_uses` (default 1 and 0)

### 8.2 Validation rules to keep consistent

- Normalize before storing and before lookup (trim + uppercase).
- Enforce role eligibility (do not allow admin roles to be issued via this public flow).
- Keep `code_value` unique across the whole system.
  - Because uniqueness is global today, the safest pattern is to include the tenant acronym/prefix.

### 8.3 Operational considerations

- Rotating/invalidating codes should be possible via `status = inactive` and/or `expires_at`.
- If a code is leaked, changing `status` should immediately block new signups without breaking already‑created pending users.
- Reporting should use `current_uses` and `max_uses` to show how many slots remain.

### 8.4 What not to copy from the seed migration

- Do not hardcode tenant IDs (the seed migration does this only for bootstrap/demo).
- Do not run Alembic‑style data insertion at runtime; use normal application services and authorization.

