# Phase 1 Data Model: Registration Management (Access Codes)

**Feature**: `specs/008-registration-management/spec.md`  
**Research**: `specs/008-registration-management/research.md`  
**Date**: 2026-02-20

This document defines the minimal data model changes needed to implement Registration Management (University Admin → Access Codes) while reusing the existing manual signup access code foundation (`registration_codes`) and the shared audit log (`audit_logs`).

## Updated Entities

### 1) `registration_codes` (Access Codes / Registration Codes)

**Purpose**: A tenant-scoped eligibility code used by manual signup and managed by university admins.

**Existing baseline fields (already in code + migrations)**:
- `id`: integer primary key
- `university_id`: FK → `universities.id` (tenant binding)
- `role_id`: FK → `roles.id` (intended role binding)
- `code_value`: string (globally unique), normalized (trim + uppercase)
- `max_uses`: integer (default 1)
- `current_uses`: integer (default 0)
- `status`: enum `active|inactive` (`inactive` is treated as Revoked for admin UX)
- `expires_at`: nullable datetime (timezone-aware)
- `created_at`: datetime (timezone-aware)

**New fields (for admin management + archiving + concurrency)**:
- `created_by_user_id`: nullable FK → `users.id`
  - Set for admin-generated codes; may be null for legacy seeded codes.
  - API detail payload may return `createdBy: null` for legacy rows; clients must render a fallback label (for example, `System (Legacy)`).
- `updated_by_user_id`: nullable FK → `users.id`
- `updated_at`: datetime (timezone-aware)
- `version`: integer optimistic-lock version (default 1)
- `archived_at`: nullable datetime
- `archived_by_user_id`: nullable FK → `users.id`
- `soft_delete_expires_at`: nullable datetime
  - When archived, set to `archived_at + 7 days` (restore deadline).
- `deleted_at`: nullable datetime
  - Set when the restore window expires (permanent deletion marker).

**Derived status (for list/details/KPIs)**:
The API derives a mutually exclusive status for display and filtering:

1) `deleted_at != null` → Permanently Deleted (not returned by API)  
2) `archived_at != null` → Archived (returned only in Archived tab view)  
3) `status != active` → Revoked  
4) `expires_at != null && expires_at <= now()` → Expired  
5) `max_uses` limited && `current_uses >= max_uses` → Used  
6) otherwise → Active

This ordering is intentional and deterministic:
- Revoked always wins when `status != active`.
- If a non-revoked code is both expired and maxed-out, Expired wins over Used.

**Unlimited uses**:
- Store `max_uses = 2_147_483_647` as the “unlimited uses” sentinel.
- API exposes this as `usesLimit = null` for the UI.

**Validation rules**:
- `code_value` must be unique and normalized before persistence.
- Only “Active” (derived) codes can be edited (limits/expiry) or revoked.
- `max_uses` cannot be reduced below `current_uses`.
- `expires_at` cannot be set in the past.
- Only terminal codes (Used/Expired/Revoked) can be archived.
- Restore requires `now() <= soft_delete_expires_at` and `deleted_at == null`.
- Permanent deletion after the restore window is automatic from the admin perspective; no manual cleanup action is exposed.

**Indexes / constraints (high level)**:
- Unique: `registration_codes.code_value`
- Required: tenant scoping index on `registration_codes.university_id` (already exists)
- Add indexes to support fast queries:
  - `(university_id, archived_at)` or `(university_id, archived_at, deleted_at)`
  - `(university_id, status)` (optional)
  - `(university_id, expires_at)` (optional)

**Relationships**:
- `registration_codes.university_id` → `universities.id`
- `registration_codes.role_id` → `roles.id`
- `users.registration_code_id` → `registration_codes.id` (already exists; remains nullable)

---

### 2) `audit_logs`

**Purpose**: Immutable history for significant lifecycle actions and successful activations tied to an access code.

**Existing baseline fields** (already in code):  
`action`, `timestamp`, `ip_address` (required), `actor_user_id` (nullable), `university_id` (nullable), `target_entity`, `target_id`, `details` JSON.

**How this feature uses it**:
- `target_entity = "registration_code"` (or similar canonical string)
- `target_id = registration_codes.id`
- `university_id = registration_codes.university_id`
- `actor_user_id`:
  - admin user id for admin actions (create/update/revoke/archive/restore)
  - created user id for successful activations (redeemed)
  - null for system events (expiry/purge)
- `details` JSON carries structured metadata for UI descriptions (e.g., previous/new limits/expiry, archived restore deadline).

## State Transitions (High Level)

### Admin lifecycle actions

- **Create**: inserts a new `registration_codes` row (Active), sets `created_by_user_id`, writes `ACCESS_CODE_CREATED` audit event.
- **Edit limits / expiry** (Active only): updates relevant fields, increments `version`, updates `updated_at/by`, writes `ACCESS_CODE_UPDATED` audit event.
- **Revoke** (Active only): sets `status=inactive`, increments `version`, updates `updated_at/by`, writes `ACCESS_CODE_REVOKED` audit event.
- **Archive** (terminal only): sets `archived_at`, `archived_by_user_id`, `soft_delete_expires_at = now()+7d`, increments `version`, writes `ACCESS_CODE_ARCHIVED`.
- **Restore** (within restore window only): clears `archived_at/by` and `soft_delete_expires_at`, increments `version`, writes `ACCESS_CODE_RESTORED`. Restored codes remain terminal (Used/Expired/Revoked) based on derived status rules.
- **Permanent deletion** (after restore window): sets `deleted_at`, clears archive fields as needed, writes `ACCESS_CODE_DELETED`. Permanently deleted codes are treated as not found and excluded from all views.
  - This is a logical tombstone for API behavior. Physical row hard-delete is optional later and not required for feature correctness.

### Registrant activation (manual signup)

- Manual signup increments `current_uses` only on successful account creation/activation commit point.
- When a limited-use code reaches max usage, log `ACCESS_CODE_MAX_USAGE_REACHED` once.
  - Enforce "once" by checking whether an existing event for this `target_id` + action already exists before insert.
- Successful activation logs `ACCESS_CODE_REDEEMED` (includes user identity in audit `details`).

### Expiry

- Expired is derived by comparing `expires_at` to authoritative server time.
- Log `ACCESS_CODE_EXPIRED` once on first observation (admin list/details is preferred; public verify should not emit noisy logs).
  - Enforce "once" with the same idempotency guard used for max-usage transitions.

## Notes

- All timestamps use timezone-aware datetimes and the helpers in `app.core.timezone` (`now()`, `ensure_timezone()`).
- `docs/database-schema.md` is a reference only; align the actual schema with the repository’s SQLAlchemy models and Alembic migrations.
