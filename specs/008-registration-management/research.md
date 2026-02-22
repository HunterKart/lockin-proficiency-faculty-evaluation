# Phase 0 Research: Registration Management (Access Codes)

**Feature**: `specs/008-registration-management/spec.md`  
**Plan**: `specs/008-registration-management/plan.md`  
**Date**: 2026-02-20

This document captures the technical design decisions needed before implementation, grounded in existing repository patterns and the accepted feature brief.

## Repository References (Required / Recommended)

- Governance + workflow:
  - `README.md`
  - `AGENTS.md`
  - `.specify/memory/constitution.md`
  - `helpful-standards/*` (general rules, dev guidelines, testing, error handling, UI/UX)
- Dependencies / stack:
  - `frontend/package.json`
  - `backend/requirements-dev.txt`
- Feature context + current state:
  - `docs/feature-specs-temp/plans/registration-management-module-feature-brief.md` (accepted functional brief)
  - `docs/feature-specs-temp/plans/registration-management-module-analysis.md` (codebase inspection and gap list)
  - `specs/007-manual-university-signup/reg-management-admin.md` (historical mocked UI sync reference; may be outdated for feature 008)
  - `specs/007-manual-university-signup/access-code-seeding.md` (existing access code mechanics)
- Schema reference (non-locking, update if needed):
  - `docs/database-schema.md`

## Decision 1: Status model (Active / Used / Expired / Revoked)

**Decision**: Keep the existing database enum `registration_codes.status = active|inactive` and interpret `inactive` as **Revoked** for this module. Compute **Used** and **Expired** as derived statuses for display and filtering, using authoritative server time.

**Derived status mapping (mutually exclusive)**:
1) If `deleted_at != null` → Permanently Deleted (not returned by list/detail; treated as not found)  
2) Else if `archived_at != null` → Archived (returned only by archived list view; not counted in KPIs)  
3) Else if `status != active` → Revoked  
4) Else if `expires_at != null` and `expires_at <= now()` → Expired  
5) Else if `max_uses` is not unlimited and `current_uses >= max_uses` → Used  
6) Else → Active

**Server guardrail**: Only codes whose derived status is **Active** are eligible for “Edit Limits”, “Extend Expiry”, or “Revoke”. This enforces the brief’s rule that terminal codes must not be edited back into redeemability.

**Precedence note**:
- Revoked always wins over other terminal conditions.
- For non-revoked rows where both expiry and max-usage conditions are true, Expired wins over Used.

**Rationale**:
- Avoids a risky enum migration that could break the already-working manual signup flow.
- Still guarantees “Active but unusable” never occurs, because admin lists/details always use derived status rules with server time.

**Alternatives considered**:
- Expand DB status to store `used|expired|revoked`: rejected for higher migration risk and extra state-sync complexity.
- Store a “terminal latch” field: not needed if server enforces “mutate only when derived Active”.

## Decision 2: Unlimited uses representation

**Decision**: Represent “unlimited uses” with a sentinel integer value in `registration_codes.max_uses`:

- `MAX_USES_UNLIMITED = 2_147_483_647` (fits MySQL `INT`)
- API uses `usesLimit: null` to mean unlimited; DB stores the sentinel.

**Rationale**:
- Preserves existing manual signup logic (`current_uses < max_uses`) without changing public endpoint behavior.
- Keeps schema changes minimal and avoids nullable-int edge cases in SQL comparisons and conditional updates.

**Alternatives considered**:
- Make `max_uses` nullable: rejected because it requires touching multiple correctness-critical checks/updates in manual signup.
- Add `is_unlimited` boolean: rejected because it duplicates logic already representable in a single column.

## Decision 3: Archiving, 7-day restore, and “automatic” permanent deletion

**Decision**: Add explicit archive metadata to `registration_codes` and implement permanent deletion as a server-enforced “purge state”.

**Schema additions** (see `data-model.md`):
- `archived_at`, `archived_by_user_id`
- `soft_delete_expires_at` (restore deadline; set to `now() + 7 days` when archived)
- `deleted_at` (marks the record as permanently deleted)

**Rules**:
- Only terminal codes (Used/Expired/Revoked) can be archived.
- Restore is allowed only when `now() <= soft_delete_expires_at` and `deleted_at` is null.
- After the restore deadline passes, the code is permanently deleted:
  - set `deleted_at = now()` (system action)
  - hide it from all list/detail endpoints (treat as “not found”)
  - write an audit log entry for the permanent deletion

**How “automatic deletion” happens (no new infra required)**:
- Opportunistic purge: on admin list/details/archive endpoints, run a quick idempotent purge step for expired archived codes for the tenant.
- This keeps deletion automatic from the admin perspective (no manual delete action), while avoiding new infrastructure requirements.

**Optional upgrade (future-hardening)**:
- Use RQ scheduled jobs (`queue.enqueue_in(timedelta(days=7), ...)`) to perform purges close to the deadline.
- This requires running at least one worker with scheduler enabled (`rq worker --with-scheduler`) per RQ docs.

**Rationale**:
- Matches the project’s existing “restore window” pattern (`soft_delete_expires_at` is already used by evaluation templates).
- Meets the feature requirement that codes disappear and become non-restorable after 7 days.
- Keeps the purge implementation idempotent and safe to run via request-triggered cleanup or via a scheduled job later.

**Alternatives considered**:
- Hard-delete the `registration_codes` row: rejected initially because `users.registration_code_id` would be set null and we lose durable linkage; also needs a reliable scheduler.
- MySQL event scheduler: rejected (adds operational complexity and differs from existing patterns).

## Decision 4: Admin metadata and conflict detection (no silent overwrites)

**Decision**: Add optimistic locking fields to `registration_codes` and require a `version` for all write actions (edit, revoke, archive, restore).

- Add `version: int` (default 1)
- Add `updated_at`, `updated_by_user_id`
- Writes validate `payload.version == record.version` and return `409 Conflict` on mismatch with a clear “updated by another admin” message.

**Rationale**:
- Matches the existing optimistic-lock pattern already used in evaluation templates.
- Provides an explicit and testable “stale modal” safeguard.

**Alternatives considered**:
- Compare only `updated_at`: rejected (less explicit and more error-prone across timezones/serialization).

## Decision 5: Audit log scope and event taxonomy

**Decision**: Use the existing `audit_logs` table and log only the events that represent meaningful lifecycle actions or successful account activations tied to a code.

**Log events (examples)**:
- `ACCESS_CODE_CREATED`
- `ACCESS_CODE_UPDATED` (limits/expiry)
- `ACCESS_CODE_REVOKED`
- `ACCESS_CODE_ARCHIVED`
- `ACCESS_CODE_RESTORED`
- `ACCESS_CODE_DELETED` (permanent deletion after restore window)
- `ACCESS_CODE_REDEEMED` (successful activation/account creation using the code)
- `ACCESS_CODE_MAX_USAGE_REACHED` (transition to Used)
- `ACCESS_CODE_EXPIRED` (transition to Expired; logged once on first observation)

**Idempotency guard for "logged once" events**:
- Before writing `ACCESS_CODE_MAX_USAGE_REACHED` or `ACCESS_CODE_EXPIRED`, check if an event already exists for the same `target_entity`, `target_id`, and `action`; skip insert if present.

**Not logged** (per brief and UI sync rules):
- reveal code value
- copy code value
- viewing the audit log panel

**Implementation constraints**:
- `audit_logs.ip_address` is NOT NULL. For “system” events (purge), use a documented fallback like `0.0.0.0`.

**Rationale**:
- Keeps audit history meaningful and avoids noisy “view” logs.
- Supports the UI’s “progressive disclosure” design while still preserving traceability for real changes.

## Decision 6: API payload and timestamp shape

**Decision**: Use ISO-8601 timestamps in API responses and let the frontend format them for display. Use camelCase request/response fields for this module (aligned with existing auth and admin endpoints).

Update semantics:
- Create request remains explicit for role + limit/expiry intent.
- Update request requires `version` and allows changing either `usesLimit`, `expiresAt`, or both.

**Rationale**:
- Avoids backend returning “display-ready” strings that can drift from UI formatting.
- Keeps API contracts stable across locales.

**Alternatives considered**:
- Return display-ready strings: rejected (hard to maintain and not consistent with most modern API contracts).

## Decision 7: Frontend alignment (minimal change, no redesign)

**Decision**: Keep the current page layout and flows, but align behavior to the accepted brief. This is a hard UI freeze: the established UI/UX is the baseline and should not be redesigned or broadly refactored.

- Remove/disable “Custom code” input (codes are system-generated only).
- Replace “Deactivate” with “Revoke” and add typed confirmation phrase: `Revoke Access Code`.
- Add an “Archived” tab and restore action (within 7 days), plus automatic disappearance after the restore window.
- Update status labels to `active|used|expired|revoked` (UI can render Title Case).
- Wire to real APIs using TanStack Query and keep search input debounced (~250–300ms).

**Non-goals (explicit)**:
- Do not re-theme, re-layout, or rewrap the page into a new structure.
- Do not change global styles/tokens or shared shadcn/ui components as part of feature 008.
- Prefer in-place integration and minimal JSX movement; only touch UI where required by 008 behaviors.

**Enforcement**:
- The frontend allowlist and "do-not-touch" guidance are defined in `specs/008-registration-management/tasks.md` under "Frontend UI Freeze (Hard Constraint)".
- If implementation appears to require changes outside the allowlist, update the 008 artifacts first (do not slip unrelated frontend changes in under feature work).

## Decision 8: Testing strategy

**Decision**: Add both backend integration tests and frontend MSW tests.

- Backend: `backend/tests/integration/test_university_admin_access_codes.py`
  - tenant scoping, list filters, derived status correctness, edit/revoke guards, archive/restore rules, and version conflicts
  - concurrency cases: two admin updates (version conflict) and “last remaining use” activation behavior (no overflow)
- Frontend: Vitest + Testing Library + MSW
  - main list loads, search/filter, generate flow, details actions, revoke confirmation, archived tab behavior

## Decision 9: Legacy creator metadata compatibility

**Decision**: Keep `created_by_user_id` nullable for legacy seeded records and expose nullable `createdBy` in detail responses.

**UI behavior**:
- If `createdBy` is null, render a deterministic fallback label such as `System (Legacy)`.

**Rationale**:
- Avoids brittle backfill requirements while preserving complete behavior for newly generated codes.
