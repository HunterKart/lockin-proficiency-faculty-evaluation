# Registration Management Module (University Admin) - Access Codes (Contextual Analysis)

## Purpose (Non-binding)
This document is contextual reference material only, produced from in-depth codebase inspection plus recent git commits on this branch.

It is intended to:
- capture current-state facts and gaps so later specs/plans are more accurate
- reduce implementation bugs caused by missing context

It is NOT:
- a final specification
- a decision-locking document
- a replacement for authoritative specs under `specs/` or for the code itself

Treat anything labeled "draft", "proposal", or "recommended default" as tentative until the proper spec/planning phases.

## Authority Note (Current)

For feature 008 (“Registration Management - Access Codes”), the authoritative documents are:

- `specs/008-registration-management/spec.md`
- `specs/008-registration-management/contracts/access-codes.openapi.yaml`

This analysis doc remains useful for codebase facts and historical context, but any conflicts MUST be resolved in favor of the 008 spec/contract.

## Verified As Of
- Date: 2026-02-17
- Branch: `registration-management-admin`
- Commit: `7b4a23166e24dc8d828a342e8a5b954960998713`

## Key References (Contextual / Code Pointers)
- Feature 008 spec (authoritative): `specs/008-registration-management/spec.md`
- Feature 008 contract (authoritative): `specs/008-registration-management/contracts/access-codes.openapi.yaml`
- Historical UI/backend sync reference (may be outdated): `specs/007-manual-university-signup/reg-management-admin.md`
- Access code mechanics + seeding: `specs/007-manual-university-signup/access-code-seeding.md`
- Frontend mock UI: `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`
- Backend models:
  - `apps/backend/app/models/registration_code.py`
  - `apps/backend/app/models/audit_log.py`
  - `apps/backend/app/models/user.py`
- Migrations (table + seed):
  - `apps/backend/alembic/versions/0026_manual_signup_tables.py`
  - `apps/backend/alembic/versions/0027_manual_signup_seed.py`
- Public manual signup flow (uses/consumes codes):
  - `apps/backend/app/api/v1/endpoints/public_manual_signup.py`
  - `apps/backend/app/services/auth/manual_signup.py`
- Audit helper pattern (auth-only, but shows conventions): `apps/backend/app/services/auth/audit.py`
- Test fixture baseline (manual signup seed): `apps/backend/tests/integration/conftest.py`

## Terminology / Naming Note
- The UI calls these "Access Codes".
- The backend currently models them as `RegistrationCode` (`registration_codes` table, `code_value` field).
- In this doc, "Access Code" and "Registration Code" refer to the same underlying entity.

## 1) Current Frontend State (Mocked Only)
Primary file:
- `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`

What exists (mock behavior):
- List view with summary cards and client-side filtering (search, role filter, status filter).
- Generate Access Code wizard (3-step: configuration -> review -> success).
- Access Code Details modal with:
  - secure code reveal/copy UI
  - usage statistics
  - actions: Edit Limits, Extend Expiry, Deactivate
- Audit log panel (data is mocked).
- Row-click behavior: clicking a table row opens details; eye/reveal button stops propagation and does not open details.

What does NOT exist yet:
- Any API integration (UI uses `SEED_CODES` and local `AUDIT_LOGS`).
- Any TanStack Query integration/hook layer for access codes.
- True server-derived validation (most validations are UI-only placeholders today).

Recent UI commits on this branch (for context; not exhaustive):
- `a533486`: list page follows "Row Click = View Details"
- `6474a93`: button spacing fixes
- `d279f86`: extend expiry modal
- `49eb5ff`: edit limits modal

## 2) Backend Foundations That Already Exist

### 2.1 RegistrationCode model and table
Model:
- `apps/backend/app/models/registration_code.py`

Table (created in migration):
- `apps/backend/alembic/versions/0026_manual_signup_tables.py` (`registration_codes`)

Key columns (current):
- `id` (int, PK)
- `university_id` (FK -> `universities.id`, CASCADE)
- `role_id` (FK -> `roles.id`, CASCADE)
- `code_value` (string, length 64, globally unique via `uq_registration_codes_code_value`)
- `max_uses` (int, default 1)
- `current_uses` (int, default 0)
- `status` (`active` | `inactive`)
- `expires_at` (nullable datetime with timezone)
- `created_at` (server default `now()`)

Relationships:
- `University.registration_codes` exists (`apps/backend/app/models/university.py`)
- `User.registration_code_id` exists (`apps/backend/app/models/user.py`)

### 2.2 AuditLog model and table
Model:
- `apps/backend/app/models/audit_log.py`

Important columns (current):
- `action` (string)
- `ip_address` (string, NOT NULL) - any new audit logging must provide this
- `actor_user_id` (nullable FK -> `users.id`)
- `university_id` (nullable FK -> `universities.id`)
- `target_entity` (nullable string)
- `target_id` (nullable int)
- `details` (nullable JSON)
- `timestamp` (server default `now()`)

Note: there is no general-purpose `AuditLogService` today. Existing code logs audit entries by directly constructing `AuditLog(...)` (e.g., registration triage), and auth has a small helper logger for auth-only events (`apps/backend/app/services/auth/audit.py`).

### 2.3 Manual signup flow already uses RegistrationCode (public endpoints)
Public endpoints (already live):
- `POST /api/v1/public/manual-signup/access-code/verify` (Step 1)
- `POST /api/v1/public/manual-signup/create-account` (Step 3 "commit point" that consumes a use)

Key mechanics (source: `apps/backend/app/services/auth/manual_signup.py`):
- Normalization: access code input is trimmed + uppercased.
- Verification rules (Step 1):
  - role must be one of `student|faculty|department_head`
  - `status` must be `active`
  - `expires_at` must not be in the past (if set)
  - `current_uses < max_uses`
- Consumption (Step 3):
  - On MySQL: locks the code row with `SELECT ... FOR UPDATE` before updating
  - Uses a conditional atomic update to increment `current_uses` only when `current_uses < max_uses`
  - Links the created user via `users.registration_code_id`

Implication: the core data model and "use counting" are already implemented for public signup; the missing piece is University Admin management endpoints + supporting schemas and audit logging.

## 3) Derived Status Mapping (UI vs DB)
The UI currently displays four statuses: `Active`, `Used`, `Expired`, `Inactive` (legacy naming). Feature 008 uses `revoked` as the canonical product/API terminology (legacy/internal `inactive` maps to `revoked`).

The DB only stores two states: `active|inactive` (`RegistrationCode.status`).

Draft mapping (recommended default; non-binding):
1. If `status == inactive` -> `Revoked` (UI may label this as Inactive until aligned)
2. Else if `expires_at != null` and `expires_at <= now()` -> `Expired`
3. Else if `current_uses >= max_uses` -> `Used`
4. Else -> `Active`

Notes:
- Today, `Used` and `Expired` are not stored; they must be derived from fields.
- Manual signup currently treats `expires_at` + use caps as hard blockers regardless of `status` value.

## 4) What Is Missing for University Admin Access Codes

### 4.1 Admin API endpoints
Current state:
- There are no `/university-admin/...` access code management endpoints under `apps/backend/app/api/v1/endpoints/`.

Draft endpoint prefix (from UI/backend-sync doc; confirm in later spec):
- `/api/v1/university-admin/registration/access-codes`

Draft endpoints (non-binding):
- `GET /university-admin/registration/access-codes`
  - list + filters + paging (search/role/status/page/pageSize)
  - optional: return summary counts if the UI wants server-truth for the cards
- `POST /university-admin/registration/access-codes`
  - create/generate code
  - returns the created record including the full code value for the success step
- `GET /university-admin/registration/access-codes/{id}`
  - details for the modal
- `PATCH /university-admin/registration/access-codes/{id}`
  - edit usage limit / extend expiry
- `POST /university-admin/registration/access-codes/{id}/revoke`
- `GET /university-admin/registration/access-codes/{id}/audit-log`

Suggested endpoint module name (non-binding):
- `apps/backend/app/api/v1/endpoints/university_admin_access_codes.py`

### 4.2 Admin-facing schemas
Current state:
- Only public manual signup schemas exist: `apps/backend/app/schemas/manual_signup.py`
- There are no schemas for university-admin access code management.

Draft schema module (non-binding):
- `apps/backend/app/schemas/access_codes.py`

Draft schema set (non-binding):
- create request (role, max uses/unlimited, expires_at/no-expiry; system-generated-only code string)
- update request (max uses/unlimited, expires_at/no-expiry)
- list/detail response (fields UI needs)
- audit log entry response (title/description/timestamp/actor plus raw fields as needed)

### 4.3 Audit logging integration
Scope reference (historical): `specs/007-manual-university-signup/reg-management-admin.md`  
Source of truth for feature 008: `specs/008-registration-management/spec.md` and `specs/008-registration-management/contracts/access-codes.openapi.yaml`

Important constraints:
- Audit logs MUST NOT include: code reveal, code copy, viewing audit log, emails sent, exports.
- Audit logs SHOULD include:
  - code lifecycle: created/updated/deactivated/expired/max usage reached
  - registrations: user registered using this code

Reality today:
- The system has the `audit_logs` table, but the manual signup flow does not currently emit access-code audit events.

Draft action strings (non-binding):
- `ACCESS_CODE_CREATED`
- `ACCESS_CODE_UPDATED`
- `ACCESS_CODE_REVOKED`
- `ACCESS_CODE_REDEEMED`

Implementation note to remember later:
- `audit_logs.ip_address` is NOT NULL, so endpoints/jobs that emit audit logs must always supply an IP (or choose and document a safe fallback like `'0.0.0.0'`).

## 5) Open Decisions (Should Be Resolved in the Proper Spec/Plan)
These were open questions as of the “Verified As Of” snapshot above. For feature 008, they are now resolved in the 008 spec/plan/research/data-model; this section remains for historical context only.

1. `createdBy` field
- UI mock expects a display string.
- Backend `registration_codes` currently does NOT track `created_by_user_id`.
- Options:
  - add `created_by_user_id` to `registration_codes` (recommended default)
  - derive createdBy from the audit log "created" entry only (harder to query efficiently)

2. "Unlimited uses"
- DB `max_uses` is a required integer.
- Options:
  - sentinel value (recommended default; e.g., `2_147_483_647`)
  - allow `max_uses = null` and update manual signup checks accordingly

3. "Expired" and "Max usage reached" audit events
- These events are derived, not currently written.
- Options:
  - log on first observation (e.g., on attempted redemption or on admin list computation)
  - periodic job that materializes events
  - do not persist them; derive only for display (but then UI must not imply audit entries exist)

4. Return shape for timestamps
- UI mock uses display-ready strings.
- Backend generally should return ISO timestamps and format on the frontend (recommended default).

## 6) Risks / Considerations (Reality Checks)
- Tenant safety: all admin access code queries must be hard-filtered by `session_user.university_id`.
- Uniqueness: `code_value` is globally unique across the system; custom codes must handle collisions.
- Concurrency: manual signup consumption is already atomic; admin updates to `max_uses` must not allow `max_uses < current_uses`.
- Timezone: the app standardizes timestamps to Asia/Manila (`apps/backend/app/core/timezone.py`) and the MySQL engine sets `SET time_zone = '+08:00'` (`apps/backend/app/db/session.py`).

## 7) Test Pointers (For Later Implementation)
Existing relevant tests:
- Manual signup integration tests and fixtures seed registration codes in `apps/backend/tests/integration/conftest.py` (`manual_signup_seed`).

Suggested scenarios to cover when implementing admin endpoints:
- Derived status correctness at boundaries (expiry now, uses == max, inactive overrides).
- Create code: auto vs custom, normalization (trim/uppercase), uniqueness collisions.
- Update code: extend expiry/no-expiry, usage limit increase/decrease, unlimited semantics.
- Deactivate: only allowed when derived status is Active (per UI rules).
- Audit logging: only required event categories; no logs for reveal/copy/view.
