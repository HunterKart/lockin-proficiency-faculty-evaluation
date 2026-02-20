---

description: "Executable task list for implementing Registration Management (Access Codes)"
---

# Tasks: Registration Management (Access Codes)

**Input**: Design documents from `specs/008-registration-management/` (`plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`) plus validation notes in `specs/008-registration-management/spec-validation-report.md` and contextual references in:
- `docs/feature-specs-temp/plans/registration-management-module-analysis.md`
- `docs/feature-specs-temp/plans/registration-management-module-feature-brief.md`

**Tests**: Not included (no explicit automated test requirement in `spec.md`). Manual smoke validation is included via `specs/008-registration-management/quickstart.md`.

## Format: `- [ ] T### [P?] [US#?] Description with file path`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[US#]**: Which user story this task belongs to (required only in user story phases)
- Every task includes an exact file path in the description

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Add feature scaffolding (files/wiring) without implementing full behavior yet.

- [ ] T001 Create admin access code endpoints module in `backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [ ] T002 [P] Create access codes service module scaffold in `backend/app/services/registration/access_codes.py`
- [ ] T003 [P] Create access codes request/response schemas scaffold in `backend/app/schemas/access_codes.py`
- [ ] T004 [P] Create university-admin access codes API client scaffold in `frontend/src/api/university-admin/access-codes.ts`
- [ ] T005 Wire the new router into the API in `backend/app/api/v1/router.py`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: DB + shared domain primitives required by all user stories.

**⚠️ CRITICAL**: No user story work should start until this phase is complete.

- [ ] T006 Add admin/archiving/concurrency columns to `registration_codes` via Alembic migration `backend/alembic/versions/0028_reg_codes_admin_fields.py`
- [ ] T007 [P] Update SQLAlchemy model for new columns/FKs in `backend/app/models/registration_code.py`
- [ ] T008 [P] Implement DTOs to match OpenAPI in `backend/app/schemas/access_codes.py` (align with `specs/008-registration-management/contracts/access-codes.openapi.yaml`)
- [ ] T009 [P] Define access-code constants + conversions in `backend/app/services/registration/access_codes.py` (e.g., `MAX_USES_UNLIMITED`, `usesLimit ↔ max_uses` sentinel mapping)
- [ ] T010 Implement derived status helper in `backend/app/services/registration/access_codes.py` with precedence `revoked > expired > used` (align with `specs/008-registration-management/spec.md`)
- [ ] T011 Implement code generator in `backend/app/services/registration/access_codes.py` (format + ambiguity-safe alphabet per `specs/008-registration-management/spec.md`)
- [ ] T012 Implement access-code audit log helper + idempotency guard in `backend/app/services/registration/access_codes.py` (writes `AuditLog` in `backend/app/models/audit_log.py`)
- [ ] T013 Implement opportunistic purge for expired archived codes in `backend/app/services/registration/access_codes.py` (sets `deleted_at`, logs `ACCESS_CODE_DELETED`)

**Checkpoint**: Foundation ready — user story implementation can begin.

---

## Phase 3: User Story 1 - Generate and Distribute Access Codes (Priority: P1) 🎯 MVP

**Goal**: University admins can generate system-created codes and see them in KPIs + list for their tenant.

**Independent Test**: Open Access Codes as a university admin → generate a code → it appears immediately in the list and summary for that university (and is invisible to other universities).

### Implementation (US1)

- [ ] T014 [US1] Enforce university-admin RBAC + tenant scoping in `backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [ ] T015 [US1] Implement list query params parsing (tab/role/status/q/paging) in `backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [ ] T016 [US1] Implement list service (operational tab; KPIs excluding archived/deleted; role/status filters; smart search `q` matching code value + role/status terms but not creator identity; ordering) in `backend/app/services/registration/access_codes.py`
- [ ] T017 [US1] Implement GET list endpoint in `backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [ ] T018 [US1] Implement create service (system-generated only; creator metadata; uniqueness retry) in `backend/app/services/registration/access_codes.py`
- [ ] T019 [US1] Implement POST generate endpoint in `backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [ ] T020 [P] [US1] Implement list/create API wrappers + types in `frontend/src/api/university-admin/access-codes.ts`
- [ ] T021 [US1] Replace mocked records + KPI math with server list response in `frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`
- [ ] T022 [US1] Wire generate wizard submit to POST create endpoint in `frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`
- [ ] T023 [US1] Remove custom-code and initial-active toggles from the wizard UI in `frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`
- [ ] T024 [US1] Add loading/empty/error states driven by query results in `frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`

**Checkpoint**: Admin can generate and see codes (core MVP).

---

## Phase 4: User Story 2 - Manage Active Codes (Edit, Extend Expiry, Revoke) (Priority: P2)

**Goal**: Admins can view details and safely update Active codes or revoke them with typed confirmation.

**Independent Test**: Select an Active code → update its usage limit and/or expiry within rules → revoke it by typing “Revoke Access Code” → list/detail reflect terminal status and redemption is blocked immediately.

### Implementation (US2)

- [ ] T025 [US2] Implement detail service (includes `createdBy` fallback handling) in `backend/app/services/registration/access_codes.py`
- [ ] T026 [US2] Implement GET detail endpoint in `backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [ ] T027 [US2] Implement update service (Active-only; optimistic version; validations; audit log) in `backend/app/services/registration/access_codes.py`
- [ ] T028 [US2] Implement PATCH update endpoint (partial fields; `409` on version conflict) in `backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [ ] T029 [US2] Implement revoke service (Active-only; optimistic version; audit log) in `backend/app/services/registration/access_codes.py`
- [ ] T030 [US2] Implement POST revoke endpoint (typed phrase validation) in `backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [ ] T031 [P] [US2] Implement detail/update/revoke API wrappers + types in `frontend/src/api/university-admin/access-codes.ts`
- [ ] T032 [US2] Load details from API (hide-by-default reveal/copy UI remains client-only) in `frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`
- [ ] T033 [US2] Wire “Edit Limits” modal to PATCH update (send `version`) in `frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`
- [ ] T034 [US2] Wire “Extend Expiry” modal to PATCH update (send `version`) in `frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`
- [ ] T035 [US2] Replace Deactivate with Revoke typed-confirmation flow in `frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`
- [ ] T036 [US2] Disable edit/extend/revoke controls for terminal codes in `frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`

**Checkpoint**: Admin can manage Active codes safely (edit/extend/revoke).

---

## Phase 5: User Story 3 - Operational Oversight (Search/Filter, Audit History, Archiving, Concurrency Safety) (Priority: P3)

**Goal**: Admins can search/filter, view audit history, archive/restore terminal codes, and the system prevents silent overwrites and handles lifecycle automation (purge after 7 days).

**Independent Test**: Search/filter works, audit log shows lifecycle + successful activations, terminal codes can be archived and restored within 7 days (still terminal), and stale admin versions get a clear `409` requiring refresh.

### Implementation (US3)

- [ ] T037 [US3] Extend list service to support `tab=terminal` and `tab=archived` (terminal excludes Active; archived excluded from KPIs) in `backend/app/services/registration/access_codes.py`
- [ ] T038 [US3] Call opportunistic purge on list/detail flows in `backend/app/services/registration/access_codes.py`
- [ ] T039 [US3] Implement archive service (terminal-only; optimistic version; sets restore window) in `backend/app/services/registration/access_codes.py`
- [ ] T040 [US3] Implement POST archive endpoint (returns `204`; `409` on version conflict) in `backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [ ] T041 [US3] Implement restore service (window enforcement; optimistic version; restored codes remain terminal) in `backend/app/services/registration/access_codes.py`
- [ ] T042 [US3] Implement POST restore endpoint (`409` on version conflict) in `backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [ ] T043 [US3] Implement derived-status audit events (log-once Expired/MaxUsageReached) in `backend/app/services/registration/access_codes.py`
- [ ] T044 [US3] Implement audit-log query + formatting to `AccessCodeAuditLogEntry` in `backend/app/services/registration/access_codes.py`
- [ ] T045 [US3] Implement GET audit-log endpoint in `backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [ ] T046 [US3] Emit `ACCESS_CODE_REDEEMED` (and log-once `ACCESS_CODE_MAX_USAGE_REACHED` when applicable) on successful activation in `backend/app/services/auth/manual_signup.py`
- [ ] T047 [US3] Pass client IP to manual-signup audit logging by updating `backend/app/api/v1/endpoints/public_manual_signup.py`
- [ ] T048 [P] [US3] Implement archive/restore/audit-log API wrappers + types in `frontend/src/api/university-admin/access-codes.ts`
- [ ] T049 [US3] Add Operational/Terminal/Archived tabs and drive list query by `tab` in `frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`
- [ ] T050 [US3] Implement debounced smart search + server-driven role/status filters in `frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`
- [ ] T051 [US3] Replace mocked audit log panel with API-backed audit log in `frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`
- [ ] T052 [US3] Add Archive/Restore actions to details modal (respect terminal-only + restore window) in `frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`
- [ ] T053 [US3] Standardize `409` conflict UX (toast + forced refresh) in `frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`

**Checkpoint**: Operational oversight complete (search/filter/audit/archiving/concurrency).

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Documentation alignment, consistency, and production hardening.

- [ ] T054 [P] Align error codes/messages and `requestId` usage in `backend/app/api/v1/endpoints/university_admin_access_codes.py`
- [ ] T055 Verify indexes cover list/query patterns; adjust if needed in `backend/alembic/versions/0028_reg_codes_admin_fields.py`
- [ ] T056 [P] Update smoke steps if needed in `specs/008-registration-management/quickstart.md`
- [ ] T057 [P] Reconcile any contract drift in `specs/008-registration-management/contracts/access-codes.openapi.yaml`
- [ ] T058 [P] Validate the UI microcopy against the spec (revoke phrase, archived labels) in `frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — can start immediately.
- **Foundational (Phase 2)**: Depends on Setup completion — BLOCKS all user stories.
- **User Stories (Phase 3–5)**: Depend on Foundational completion.
- **Polish (Phase 6)**: Depends on all desired user stories.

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
[P] Implement `frontend/src/api/university-admin/access-codes.ts`
    while implementing `backend/app/services/registration/access_codes.py`
```

### User Story 2 (US2)

```text
[P] Implement `frontend/src/api/university-admin/access-codes.ts` (detail/update/revoke)
    while implementing `backend/app/api/v1/endpoints/university_admin_access_codes.py` (detail/update/revoke)
```

### User Story 3 (US3)

```text
[P] Implement `frontend/src/api/university-admin/access-codes.ts` (archive/restore/audit)
    while implementing `backend/app/services/auth/manual_signup.py` (redeem audit logging)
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
