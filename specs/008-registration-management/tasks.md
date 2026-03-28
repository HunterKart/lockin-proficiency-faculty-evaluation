---

description: "Executable task list for implementing Registration Management (Access Codes)"
---

# Tasks: Registration Management (Access Codes)

**Input**: Design documents from `specs/008-registration-management/` (`plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`) plus validation notes in `specs/008-registration-management/spec-validation-report.md` and contextual references in:
- `docs/planning/plans/registration-management-module-analysis.md`
- `docs/planning/plans/registration-management-module-feature-brief.md`

**Tests**: Required (constitution + `spec.md` NFR-001). Add backend integration tests (pytest) and frontend tests (Vitest + Testing Library + MSW) covering new/changed behavior; manual smoke validation remains in `specs/008-registration-management/quickstart.md`.

## Format: `- [ ] T### [P?] [US#?] Description with file path`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[US#]**: Which user story this task belongs to (required only in user story phases)
- Every task includes an exact file path in the description
- Task IDs are stable identifiers and may not be sequential by phase; do not renumber without updating the Traceability Index
- Traceability: See “Traceability Index (Spec → Tasks)” for the authoritative mapping of `FR-*`/`NFR-*`/`SC-*` to mapped task IDs (primary + explicit supporting); keep it updated as tasks change.

## ⚠️ CRITICAL: Frontend UI Freeze (Hard Constraint)

The existing University Admin "Registration Management → Access Codes" UI is the accepted design baseline.
Implementation MUST wire the existing UI to real APIs and make only requirement-driven UI changes. Do NOT redesign, re-theme, or refactor the page into a different structure.

**Design baseline**: `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`

### Preserve (Non-Negotiable)

- Existing layout, visual hierarchy, spacing, and typography choices.
- Existing shadcn/ui component composition and Tailwind styling conventions. Minimal Tailwind class additions/edits are allowed only when required for 008 behaviors (loading/empty/error states, tabs, disabled states, validation messaging) and MUST NOT introduce a redesign or re-theme.
- Existing iconography and interaction patterns (progressive disclosure, row-click-to-details, toast patterns).

### Allowed UI Changes (Only What 008 Requires)

- Remove the Generate wizard "Custom Access Code" field and any "initial active" toggle (system-generated only).
- Replace "Deactivate" with "Revoke" and require typed confirmation phrase: `Revoke Access Code`.
- Keep the existing "Edit Limits" and "Extend Expiry" buttons and their layout, but open a shared "Edit Code" modal from either entrypoint; the modal can update limit + expiry in a single save (pre-focus per entrypoint; preserve existing visual language and composition).
- Add Operational/Terminal/Archived tabs and wire them to the server `tab` query.
- Replace mocked data with TanStack Query + real APIs for list/KPIs/details/audit (no layout changes; in-place integration only).
- Add Archive/Restore actions (restore window enforcement remains server-truth).
- Add non-blocking Generate wizard smart guidance and expiry presets per FR-042.

### Frontend File Allowlist (Hard)

Only the following frontend files may be created/modified for feature 008:

- `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`
- `apps/frontend/src/api/university-admin/access-codes.ts`
- `apps/frontend/src/test/api/university-admin-access-codes.ts`
- `apps/frontend/src/test/msw/server.ts`
- `apps/frontend/src/test/access-codes-management.test.tsx`

### Disallowed Frontend Changes

- Any other file under `apps/frontend/` not listed in the allowlist above.
- Especially disallowed: `apps/frontend/src/styles/globals.css`, `apps/frontend/src/components/ui/*`, `apps/frontend/src/routes/*`.

### Enforcement

If an implementation tool proposes changes outside the allowlist, discard those changes and re-run with the allowlist constraint enforced.
Do not "accept and tidy later" for UI/design diffs.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Add feature scaffolding (files/wiring) without implementing full behavior yet.

- [X] T001 Create admin access code endpoints module in `apps/backend/app/api/v1/endpoints/university_admin_access_codes.py` (Supports: FR-001)
- [X] T002 [P] Create access codes service module scaffold in `apps/backend/app/services/registration/access_codes.py` (Supports: FR-002, FR-024)
- [X] T003 [P] Create access codes request/response schemas scaffold in `apps/backend/app/schemas/access_codes.py` (Supports: FR-020, NFR-004)
- [X] T004 [P] Create university-admin access codes API client scaffold in `apps/frontend/src/api/university-admin/access-codes.ts` (Supports: FR-002, FR-010)
- [X] T005 Wire the new router into the API in `apps/backend/app/api/v1/router.py` (Supports: FR-001)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: DB + shared domain primitives required by all user stories.

**⚠️ CRITICAL**: No user story work should start until this phase is complete.

- [X] T006 Add admin/archiving/concurrency columns to `registration_codes` via Alembic migration `apps/backend/alembic/versions/0028_reg_codes_admin_fields.py`
- [X] T007 [P] Update SQLAlchemy model for new columns/FKs in `apps/backend/app/models/registration_code.py` (Supports: FR-004, FR-009)
- [X] T008 [P] Implement DTOs to match OpenAPI in `apps/backend/app/schemas/access_codes.py` (align with `specs/008-registration-management/contracts/access-codes.openapi.yaml`) (Supports: FR-020, NFR-004)
- [X] T009 [P] Define access-code constants + conversions in `apps/backend/app/services/registration/access_codes.py` (e.g., `MAX_USES_UNLIMITED`, `usesLimit ↔ max_uses` sentinel mapping)
- [X] T010 Implement derived status helper in `apps/backend/app/services/registration/access_codes.py` using authoritative server time via `app.core.timezone.now()`/`ensure_timezone()` with precedence `revoked > expired > used` (align with `specs/008-registration-management/spec.md`)
- [X] T011 Implement code generator in `apps/backend/app/services/registration/access_codes.py` (format + token derivation per `specs/008-registration-management/spec.md` FR-005; CSPRNG-generated ambiguity-safe `RANDOM_TOKEN` alphabet)
- [X] T012 Implement access-code audit log helper + idempotency guard in `apps/backend/app/services/registration/access_codes.py` (writes `AuditLog` in `apps/backend/app/models/audit_log.py`; supports admin/user/system actor semantics; no audit events for read-only actions per FR-019; enforce IP policy: request IP for request-triggered events, `0.0.0.0` sentinel for system/job events)
- [X] T013 Implement opportunistic purge for archived codes whose 7-day restore window has elapsed in `apps/backend/app/services/registration/access_codes.py` (sets `deleted_at`, logs `ACCESS_CODE_DELETED`, makes them non-discoverable + not restorable)

**Checkpoint**: Foundation ready — user story implementation can begin.

---

## Phase 3: User Story 1 - Generate and Distribute Access Codes (Priority: P1) 🎯 MVP

**Goal**: University admins can generate system-created codes and see them in KPIs + list for their tenant.

**Independent Test**: Open Access Codes as a university admin → generate a code → it appears within 10 seconds in the list and summary for that university (and is invisible to other universities).

### Implementation (US1)

- [X] T014 [US1] Enforce university-admin RBAC + tenant scoping in `apps/backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [X] T015 [US1] Implement list query params parsing (tab/role/status/q/paging) in `apps/backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [X] T016 [US1] Implement list service (operational tab; KPIs excluding archived/deleted; role/status filters; smart search `q` semantics per `specs/008-registration-management/spec.md` FR-014 (case-insensitive; whitespace tokens; AND semantics; role/status keywords; excludes creator identity); treat legacy/pre-seeded `registration_codes.code_value` values as opaque strings per FR-005 (no format assumptions); deterministic ordering per FR-013: `status_rank ASC`, API/UI `createdAt DESC` (query-layer `created_at DESC`), `id DESC`) in `apps/backend/app/services/registration/access_codes.py`
- [X] T017 [US1] Implement GET list endpoint in `apps/backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [X] T018 [US1] Implement create service (system-generated only; creator metadata; expiry validation uses authoritative server time; uniqueness retry) in `apps/backend/app/services/registration/access_codes.py`
- [X] T019 [US1] Implement POST generate endpoint in `apps/backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [X] T020 [P] [US1] Implement list/create API wrappers + types using `apiClient` from `apps/frontend/src/api/client.ts` in `apps/frontend/src/api/university-admin/access-codes.ts` (Supports: FR-002, FR-010, SC-001)
- [X] T021 [US1] Replace mocked records + KPI math with server list response in `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx` (UI freeze: preserve existing layout/classes; in-place integration only; no redesign.)
- [X] T022 [US1] Wire generate wizard submit to POST create endpoint in `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx` (UI freeze: preserve existing layout/classes; in-place integration only; no redesign.)
- [X] T023 [US1] Remove custom-code and initial-active toggles from the wizard UI in `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx` (UI freeze: preserve existing layout/classes; in-place integration only; no redesign.)
- [X] T024 [US1] Add loading/empty/error states driven by query results in `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx` (Supports: NFR-003) (UI freeze: preserve existing layout/classes; in-place integration only; no redesign.)
- [X] T064 [US1] Implement Generate wizard smart guidance in `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx` (no warning at `usesLimit <= 100`; non-blocking warning at `usesLimit = 101–500`; stronger warning at `usesLimit > 500`; show one-click `Switch to Unlimited` CTA when `usesLimit > 100`; quick expiry presets `+7 days`/`+30 days`/`+90 days`; warning copy matches `specs/008-registration-management/spec.md` “FR-042 Copy Contract”) (UI freeze: preserve existing layout/classes; in-place integration only; no redesign.)

**Checkpoint**: Admin can generate and see codes (core MVP).

---

## Phase 4: User Story 2 - Manage Active Codes (Edit, Extend Expiry, Revoke) (Priority: P2)

**Goal**: Admins can view details and safely update Active codes or revoke them with typed confirmation.

**Independent Test**: Select an Active code → update its usage limit and/or expiry within rules → revoke it by typing “Revoke Access Code” → list/detail reflect terminal status and subsequent redemption/activation attempts are rejected after revoke succeeds.

### Implementation (US2)

- [X] T025 [US2] Implement detail service (includes `createdBy` fallback handling) in `apps/backend/app/services/registration/access_codes.py`
- [X] T026 [US2] Implement GET detail endpoint in `apps/backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [X] T027 [US2] Implement update service (Active-only; optimistic version; validations using authoritative server time; audit log) in `apps/backend/app/services/registration/access_codes.py`
- [X] T028 [US2] Implement PATCH update endpoint (partial fields; `409` on version conflict) in `apps/backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [X] T029 [US2] Implement revoke service (Active-only; optimistic version; audit log) in `apps/backend/app/services/registration/access_codes.py`
- [X] T030 [US2] Implement POST revoke endpoint (typed phrase validation) in `apps/backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [X] T031 [P] [US2] Implement detail/update/revoke API wrappers + types using `apiClient` from `apps/frontend/src/api/client.ts` in `apps/frontend/src/api/university-admin/access-codes.ts` (Supports: FR-020, FR-030)
- [X] T032 [US2] Load details from API (hide-by-default reveal/copy UI remains client-only) in `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx` (UI freeze: preserve existing layout/classes; in-place integration only; no redesign.)
- [X] T033 [US2] Keep the existing “Edit Limits” and “Extend Expiry” buttons and layout, but have both open a shared “Edit Code” modal that can update limit + expiry in a single save (pre-focus per entrypoint) in `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx` (UI freeze: preserve existing layout/classes; in-place integration only; no redesign.)
- [X] T034 [US2] Wire the unified “Edit Code” modal to PATCH update (send `version`) in `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx` (UI freeze: preserve existing layout/classes; in-place integration only; no redesign.)
- [X] T035 [US2] Replace Deactivate with Revoke typed-confirmation flow in `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx` (UI freeze: preserve existing layout/classes; in-place integration only; no redesign.)
- [X] T036 [US2] Disable edit/extend/revoke controls for terminal codes in `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx` (UI freeze: preserve existing layout/classes; in-place integration only; no redesign.)

**Checkpoint**: Admin can manage Active codes safely (edit/extend/revoke).

---

## Phase 5: User Story 3 - Operational Oversight (Search/Filter, Audit History, Archiving, Concurrency Safety) (Priority: P3)

**Goal**: Admins can search/filter, view audit history, archive/restore terminal codes, and the system prevents silent overwrites and handles lifecycle automation (purge after 7 days).

**Independent Test**: Search/filter works, audit log shows lifecycle + successful activations, terminal codes can be archived and restored within 7 days (still terminal), and stale admin versions get a clear `409` requiring refresh.

### Implementation (US3)

- [X] T037 [US3] Extend list service to support `tab=terminal` and `tab=archived` (terminal excludes Active; archived excluded from KPIs) in `apps/backend/app/services/registration/access_codes.py`
- [X] T038 [US3] Call opportunistic purge on list/detail/restore flows in `apps/backend/app/services/registration/access_codes.py`
- [X] T039 [US3] Implement archive service (terminal-only; optimistic version; sets restore window) in `apps/backend/app/services/registration/access_codes.py`
- [X] T040 [US3] Implement POST archive endpoint (returns `204`; `409` on version conflict) in `apps/backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [X] T041 [US3] Implement restore service (window enforcement; if window elapsed then purge + treat as deleted; optimistic version; restored codes remain terminal) in `apps/backend/app/services/registration/access_codes.py`
- [X] T042 [US3] Implement POST restore endpoint (`404` if window elapsed / already deleted; `409` on version conflict) in `apps/backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [X] T043 [US3] Implement derived-status audit events (log-once Expired/MaxUsageReached/Deleted; system actor semantics; de-dup per code per action; do not emit derived events from public verify) in `apps/backend/app/services/registration/access_codes.py`
- [X] T044 [US3] Implement audit-log query + formatting to `AccessCodeAuditLogEntry` in `apps/backend/app/services/registration/access_codes.py` (ensure derived transition events are de-duplicated in the audit-log view before pagination and pagination meta is computed after de-dup; enforce actorUser semantics per actorType; action values match `specs/008-registration-management/spec.md` “Audit Action Taxonomy” (and OpenAPI enum); no extra PII beyond `UserSummary`; `title`/`description` must not include literal access-code values; API response must not expose `ip_address`)
- [X] T045 [US3] Implement GET audit-log endpoint in `apps/backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [X] T046 [US3] Emit `ACCESS_CODE_REDEEMED` (and log-once `ACCESS_CODE_MAX_USAGE_REACHED` when applicable) only after successful activation commit point in `apps/backend/app/services/auth/manual_signup.py` (no audit entry on failed attempts; preserve atomic max-uses guard; actorType=user with `UserSummary` only; ensure access-code value comparisons remain trim+uppercase normalized per FR-005 legacy clause)
- [X] T047 [US3] Pass request client IP to manual-signup audit logging by updating `apps/backend/app/api/v1/endpoints/public_manual_signup.py` (FR-022 policy for request-triggered events)
- [X] T048 [P] [US3] Implement archive/restore/audit-log API wrappers + types using `apiClient` from `apps/frontend/src/api/client.ts` in `apps/frontend/src/api/university-admin/access-codes.ts` (Supports: FR-021, FR-034, FR-036)
- [X] T049 [US3] Add Operational/Terminal/Archived tabs and drive list query by `tab` in `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx` (UI freeze: preserve existing layout/classes; in-place integration only; no redesign.)
- [X] T050 [US3] Implement debounced smart search (~250–300ms; local input state; send raw `q` after debounce/Enter/blur; semantics are server-side per `spec.md` FR-014) + server-driven role/status filters in `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx` (UI freeze: preserve existing layout/classes; in-place integration only; no redesign.)
- [X] T051 [US3] Replace mocked audit log panel with API-backed audit log in `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx` (UI freeze: preserve existing layout/classes; in-place integration only; no redesign.)
- [X] T052 [US3] Add Archive/Restore actions to details modal (respect terminal-only + restore window) in `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx` (UI freeze: preserve existing layout/classes; in-place integration only; no redesign.)
- [X] T053 [US3] Standardize `409` conflict UX (toast + forced refresh) in `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx` (UI freeze: preserve existing layout/classes; in-place integration only; no redesign.)

**Checkpoint**: Operational oversight complete (search/filter/audit/archiving/concurrency).

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Documentation alignment, consistency, and production hardening.

- [X] T054 [P] Align error codes/messages and `requestId` usage and verify no secrets/PII are logged in `apps/backend/app/api/v1/endpoints/university_admin_access_codes.py` and `apps/backend/app/services/registration/access_codes.py`
- [X] T055 Verify indexes cover list/query patterns; adjust if needed in `apps/backend/alembic/versions/0028_reg_codes_admin_fields.py` (Supports: NFR-003)
- [X] T056 [P] Update smoke steps if needed in `specs/008-registration-management/quickstart.md` (Supports: NFR-001)
- [X] T057 [P] Reconcile any contract drift in `specs/008-registration-management/contracts/access-codes.openapi.yaml` (Supports: NFR-004)
- [X] T058 [P] Validate the UI microcopy against the spec (revoke phrase, archived labels, and FR-042 smart guidance copy contract) in `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx` (Supports: FR-029, FR-042) (UI freeze: preserve existing layout/classes; in-place integration only; no redesign.)
- [X] T065 [P] Run a doc-quality gate across `specs/008-registration-management/spec.md`, `specs/008-registration-management/plan.md`, `specs/008-registration-management/tasks.md`, and `specs/008-registration-management/contracts/access-codes.openapi.yaml` (verify `createdAt` ↔ `created_at` terminology parity, FR/NFR/SC support-tag completeness, and FR-042 copy matches `spec.md` “FR-042 Copy Contract” before implementation starts) (Supports: NFR-001, NFR-004)

---

## Phase 7: Automated Tests (Required by Constitution)

**Purpose**: Lock in correctness, prevent regressions, and satisfy the quality gate (`make ci`).

- [X] T059 Add backend integration tests for university-admin access code APIs (US1–US3; tenant isolation; conflicts/`409`; archive/purge window) in `apps/backend/tests/integration/test_university_admin_access_codes.py`
  - Assertions checklist (non-exhaustive): smart search empty query behaves as “no search”; default ordering is stable (`status_rank`, then API/UI `createdAt`, then `id`, where `createdAt` maps to query-layer `created_at`); legacy/pre-seeded `code_value` values remain listable/searchable and are treated as opaque strings (no format assumptions) with trim/case-insensitive compare semantics (FR-005 legacy clause); no audit events for read-only actions (list/detail/audit-log loads + reveal/copy); audit-log payload uses `UserSummary` only (no PII beyond `id`/`fullName`) and omits `ip_address`; derived transition events (Expired/Max Usage Reached/Deleted) appear at most once per code per action; restore window boundary uses authoritative server time (`now() <= archivedAt + 7 days` restores; `now() > archivedAt + 7 days` is treated as permanently deleted + non-discoverable); system/job events persist with sentinel IP `0.0.0.0`; audit `title`/`description` do not contain literal access-code values.
- [X] T060 Add backend integration tests for manual-signup access code consumption + audit emission (include concurrency test for SC-003 max-uses non-overconsumption) in `apps/backend/tests/integration/public/test_manual_signup.py`
  - Assertions checklist (non-exhaustive): access-code validation compares using trim+uppercase normalization and remains tolerant of legacy/pre-seeded `code_value` formats (FR-005 legacy clause); usage increments only on successful activation; failed attempts do not consume usage and do not emit `ACCESS_CODE_REDEEMED`; concurrent “last remaining use” allows at most one success; `ACCESS_CODE_MAX_USAGE_REACHED` is log-once (no duplicates); unlimited sentinel never transitions to Used due to usage.
- [X] T061 Add MSW handlers for university-admin access code APIs in `apps/frontend/src/test/api/university-admin-access-codes.ts` and register them in `apps/frontend/src/test/msw/server.ts` (add reset helpers to `resetServerState()` if handler module is stateful)
- [X] T062 Add frontend integration tests for Access Codes management flows (happy paths + empty/error states + `409` conflict UX) in `apps/frontend/src/test/access-codes-management.test.tsx`
  - Assertions checklist (non-exhaustive): reveal/copy is client-only and does not trigger any audit-log side effects; legacy codes render creator as `System (Legacy)`; debounced search treats empty/whitespace query as “no search”; Generate wizard smart guidance shows no warning at `usesLimit <= 100`, warning at `usesLimit = 101–500`, and stronger warning at `usesLimit > 500`; `Switch to Unlimited` CTA is shown when `usesLimit > 100`; quick expiry presets (`+7 days`, `+30 days`, `+90 days`) remain non-blocking; warning copy is asserted exactly against `specs/008-registration-management/spec.md` “FR-042 Copy Contract” (tests are the copy lock); audit log renders admin/user/system actors without showing email/phone.
- [X] T063 Run the full quality gate locally via `Makefile` (`make ci`) and confirm green

---

## Traceability Index (Spec → Tasks)

This index maps `spec.md` requirement IDs to mapped task IDs (primary + explicit supporting; not exhaustive). Supporting scaffolding/polish tasks that intentionally do not map to a single `FR-*`/`NFR-*`/`SC-*` are listed separately under “Supporting Tasks (Non-Traceability)”. Update this index when tasks are added/removed or requirement scope changes.

### Functional Requirements

| Spec ID | Primary Task IDs | Notes |
|--------|-------------------|------|
| FR-001 | T014, T059 | University-admin RBAC + tenant scoping across all endpoints; validated by integration tests |
| FR-002 | T018, T019, T022 | Generate a new access code for a selected intended role |
| FR-003 | T011, T018, T023 | System-generated-only codes (no manual override of code string) |
| FR-004 | T006, T018, T014 | Code belongs to exactly one university and intended role |
| FR-005 | T011, T016, T018, T059, T060 | Code format + token derivation + uniqueness rules; legacy/pre-seeded `code_value` tolerance (opaque strings; trim+uppercase compare semantics) |
| FR-006 | T006, T009, T018, T027, T033 | Usage limit incl. “unlimited uses” representation |
| FR-007 | T006, T018, T027 | Expiry incl. “no expiry” |
| FR-008 | T018, T027 | Block past expiries on create/edit |
| FR-009 | T006, T018, T025 | Creator metadata + legacy fallback creator label |
| FR-010 | T016, T021 | KPI summaries per university |
| FR-011 | T016, T037 | KPIs exclude archived + permanently deleted |
| FR-012 | T016, T037 | Operational list excludes archived + permanently deleted |
| FR-013 | T016, T059 | Default list ordering (Active first, then Used/Expired/Revoked) with deterministic secondary sorting |
| FR-014 | T015, T016, T050 | Smart search matches code value + role/status terms |
| FR-015 | T016 | Smart search does not match creator identity |
| FR-016 | T015, T016, T050 | Explicit role/status filters + reset-to-default behavior |
| FR-017 | T037, T049 | Dedicated terminal view/tab |
| FR-018 | T032 | Hide-by-default code value reveal/copy in details UI |
| FR-019 | T012, T032, T045, T059 | No audit entries for read-only actions (list/detail/audit-log loads + reveal/copy) |
| FR-020 | T025, T026, T032 | Details include role/expiry/usage/creator metadata |
| FR-021 | T012, T044, T045, T046, T051, T059 | Per-code audit log view incl. lifecycle + activations; title/description do not leak literal code values |
| FR-022 | T012, T044, T047, T059 | Audit log includes timestamps + admin actor identity for admin actions; persisted IP policy and non-exposure in API |
| FR-023 | T046, T044 | Activation audit includes activated user identity + activation timestamp |
| FR-024 | T010, T043 | Mutually exclusive derived statuses with deterministic precedence |
| FR-025 | T010, T016, T060 | “Active” means redeemable (no “active but unusable” states) |
| FR-026 | T010, T060 | Max-usage reached ⇒ Used (terminal) + redemption blocked |
| FR-027 | T010, T018, T060 | Expired ⇒ Expired (terminal) + redemption blocked |
| FR-028 | T029, T030, T060 | Revoke Active-only; permanently block redemption (post-revoke attempts are rejected) |
| FR-029 | T030, T035 | Typed phrase confirmation for revocation |
| FR-030 | T027, T028, T033, T034 | Single-save edit of limit + expiry with safeguards |
| FR-031 | T027, T036 | Terminal codes are read-only and cannot be re-enabled |
| FR-032 | T046, T060 | Usage increments only on successful activation |
| FR-033 | T060 | Prevent usage overflow under concurrent activations |
| FR-034 | T039, T040, T052 | Archive terminal codes |
| FR-035 | T016, T037, T049 | Archived codes isolated from operational views; visible only in Archived tab |
| FR-036 | T039, T041, T042, T052 | Restore archived codes within 7 days |
| FR-037 | T041 | Restore returns to prior terminal status (never reactivates) |
| FR-038 | T013, T038, T041, T042, T059 | Automatic enforcement of deletion after 7 days (non-discoverable + not restorable) |
| FR-039 | T013, T037, T059 | Permanently deleted codes not restorable and not listed |
| FR-040 | T027, T028, T039, T040, T041, T042, T053, T059 | Optimistic concurrency + `409` conflict UX |
| FR-041 | T010, T018, T027, T060 | Authoritative server time for expiry/status across admin + registration |
| FR-042 | T064, T062 | Generate wizard smart guidance thresholds + quick expiry presets (non-blocking) |

### Non-Functional Requirements

| Spec ID | Primary Task IDs | Notes |
|--------|-------------------|------|
| NFR-001 | T059, T060, T061, T062, T063 | Automated tests required; must pass `make ci` |
| NFR-002 | T010, T018, T027, T060 | Authoritative server time via `app.core.timezone` |
| NFR-003 | T015, T016, T050 | Pagination + debounced smart search with local input state |
| NFR-004 | T014, T047, T054, T059 | Tenant isolation; `requestId` user-safe errors; no secrets/PII logs; audit IP handling and API non-exposure |

### Success Criteria

| Spec ID | Primary Task IDs | Notes |
|--------|-------------------|------|
| SC-001 | T018, T019, T022 | Generate a code and reach “ready to copy” state quickly |
| SC-002 | T016, T017, T021 | New code appears quickly and is usable for registration |
| SC-003 | T060 | Concurrency correctness: zero over-consumption incidents |
| SC-004 | T029, T030, T060 | Revocation blocks redemption after revoke succeeds (no post-revoke successful activations) |
| SC-005 | T012, T044, T045, T046, T059, T060 | Audit coverage for lifecycle actions + activations |
| SC-006 | T013, T038, T041, T042, T059 | Archive window + enforced deletion + non-discoverability |

## Supporting Tasks (Non-Traceability)

These tasks are required for implementation completeness and long-term maintainability, but they are not mapped to a single `FR-*`/`NFR-*`/`SC-*` (they support multiple requirements or are documentation/contract alignment work). Inline `(Supports: ...)` tags provide cross-reference anchors; phase checkpoints remain authoritative for scheduling:

- **Scaffolding / wiring**: T001, T002, T003, T004, T005
- **Model + schema alignment**: T007, T008
- **Frontend API wrapper scaffolding**: T020, T031, T048
- **Frontend UI state scaffolding**: T024
- **Polish / docs / contract reconciliation**: T055, T056, T057, T058, T065

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — can start immediately.
- **Foundational (Phase 2)**: Depends on Setup completion — BLOCKS all user stories.
- **User Stories (Phase 3–5)**: Depend on Foundational completion.
- **Polish (Phase 6)**: Depends on all desired user stories.
- **Automated Tests (Phase 7)**: Depends on all implemented phases — BLOCKS completion/merge (must pass `make ci`).

### User Story Dependency Graph

```text
US1 (Generate + list + KPIs)
  └─> US2 (Detail + update + revoke)
        └─> US3 (Audit + archive/restore + tabs + concurrency ergonomics)
```

---

## Parallel Execution Examples

### User Story 1 (US1)

```text
[P] Implement `apps/frontend/src/api/university-admin/access-codes.ts`
    while implementing `apps/backend/app/services/registration/access_codes.py`
```

### User Story 2 (US2)

```text
[P] Implement `apps/frontend/src/api/university-admin/access-codes.ts` (detail/update/revoke)
    while implementing `apps/backend/app/api/v1/endpoints/university_admin_access_codes.py` (detail/update/revoke)
```

### User Story 3 (US3)

```text
[P] Implement `apps/frontend/src/api/university-admin/access-codes.ts` (archive/restore/audit)
    while implementing `apps/backend/app/services/auth/manual_signup.py` (redeem audit logging)
```

---

## Implementation Strategy

### MVP First (US1 Only)

1. Phase 1 → Phase 2 (foundation + schema)
2. Phase 3 (US1) backend + frontend
3. Validate US1 independently via `specs/008-registration-management/quickstart.md`

### Incremental Delivery

1. Add US2 (detail + update + revoke) and validate independently
2. Add US3 (audit + archive/restore + operational tabs) and validate independently
3. Finish with Phase 6 polish
