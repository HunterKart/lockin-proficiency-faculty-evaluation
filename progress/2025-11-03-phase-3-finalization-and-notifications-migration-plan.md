# Phase 3 Finalization & Notifications Migration — Action Plan

Date: 2025-11-03
Branch/Feature: `005-super-admin-university-registration`
Scope: Finish remaining Phase 3 tasks (no Phase 4). Includes secure attachment downloads and fixing Docker notifications 500 via migration.

## Context Summary (What’s already done)

- Super Admin Requests Workbench integrated into shell (view=`university_registration_requests`).
- Notifications overlay wired (polling, toasts, unread badge; acknowledge on click).
- Requests API aligned to contract: paged list with filters; full detail payload (registrant/university/claim/decision/attachments/resubmission).
- Public submission endpoint rate-limited (SlowAPI) + tests.
- MSW handlers for notifications in frontend tests; CI green end-to-end.

Remaining Phase 3 gap to close:
- Secure, authorized attachment downloads for Super Admins (currently exposes static file URLs).

New production (Docker) issue to address:
- 500 on `GET /api/v1/super-admin/notifications?limit=20` due to missing `notifications` table in MySQL (error 1146). Tests pass because local test DB uses `Base.metadata.create_all` (not Alembic). We need an Alembic revision creating the table.

## A) Secure Attachment Download Gating (Phase 3 finishing)

Objective: Serve attachments via an authenticated route for Super Admins; stop exposing raw `/static` paths.

- Backend
  - Add route: `GET /api/v1/super-admin/requests/{requestId}/attachments/{documentId}/download`
    - AuthZ: requester is Super Admin.
    - Ownership checks: `document.request_id == requestId`.
    - Response: streamed file with correct `Content-Type` and `Content-Disposition` using `original_filename`.
    - Logs: include `requestId` and audited access events minimally.
  - Update detail payload generator to return the new API URL for `attachments[].downloadUrl` instead of `/static/...`.
  - Files to touch:
    - `backend/app/api/v1/endpoints/super_admin_registration_requests.py`
    - `backend/app/services/registration/queries.py`
    - `backend/app/models/document.py`
    - (uses existing storage under: `backend/app/static/uploads/registration_documents/`)

- Tests (pytest)
  - Happy path: submit with 1 attachment, fetch detail → URL points to API. `GET` download returns 200 + correct headers.
  - 403 for non‑Super Admin.
  - 404 when `documentId` not in `requestId`.
  - References:
    - `backend/tests/integration/super_admin/test_registration_requests.py`

- Frontend
  - No UI changes; links already use `downloadUrl`.
  - MSW: optional handler if any tests actually fetch download; otherwise assert link presence only.

- Docs
  - Update `specs/005-super-admin-university-registration/quickstart.md` and `README.md` (backend) to describe the secure download endpoint and auth requirement.

- Acceptance Criteria
  - Detail payload no longer exposes raw `/static` paths.
  - Clicking attachment link as Super Admin downloads the file with original filename.
  - All tests (backend + frontend) remain green; `make ci` passes.

## B) Notifications 500 in Docker — Migration & Validation

Objective: Eliminate 500 errors by adding the missing `notifications` table via Alembic.

- Root Cause
  - Model exists: `backend/app/models/notification.py` with `__tablename__ = 'notifications'`.
  - No Alembic migration creates this table. Docker uses Alembic; table absent → MySQL 1146 on queries from `super_admin_notifications.py`.

- Migration Plan (Alembic)
  - Create revision id ≤ 32 chars, e.g., `0015_notifications` (per repo guideline on MySQL `alembic_version.version_num`).
  - Create table `notifications` with columns:
    - `id INT PK AUTO_INCREMENT`
    - `university_id INT NULL` (FK → `universities.id`, ON DELETE CASCADE)
    - `recipient_id INT NOT NULL` (indexed)
    - `recipient_type VARCHAR(50) NOT NULL`
    - `actor_id INT NULL`
    - `actor_type VARCHAR(50) NULL`
    - `action_type VARCHAR(100) NOT NULL`
    - `content TEXT NOT NULL`
    - `delivery_methods JSON NOT NULL DEFAULT []`
    - `status ENUM('unread','read','archived') NOT NULL DEFAULT 'unread'` (named `notification_status`)
    - `read_at DATETIME(timezone=True) NULL`
    - `created_at DATETIME(timezone=True) NOT NULL DEFAULT NOW()`
    - `updated_at DATETIME(timezone=True) NOT NULL DEFAULT NOW()` with ON UPDATE NOW() equivalent
  - Indexes: `(recipient_id)`, `(created_at)`, optionally `(status)`.
  - Downgrade: drop table + enum (respect MySQL autocommit per repo docs).

- Run & Validate (Docker)
  - `make alembic-check` → ensure single head.
  - `make migrate-dc` (or `make migrate` locally) → apply new revision.
  - Verify endpoint: `GET /api/v1/super-admin/notifications?limit=20` returns `200` with `{ unreadCount, items }`; no 500 in logs.

- Tests
  - Optional: Add backend integration test to assert `200` and empty structure on a clean DB.

- Acceptance Criteria
  - No 500s on notifications route in Docker; logs clean.
  - CI remains green.

## C) Optional Hardening (defer unless requested)

- Guard notifications route to surface a user-safe 500 with code `DB_NOT_MIGRATED` if table check fails (log once), to aid diagnosis if migrations are ever skipped.
- Startup warning log for critical tables missing (non-blocking).

## Start-Next-Session Checklist

1) Confirm environment
   - Docker: `make up` then `make migrate-dc`
   - Non-Docker: `make migrate`
   - Ensure `REGISTRATION_PUBLIC_SUBMISSION_RATE_LIMIT` is set appropriately.

2) Implement A (secure downloads)
   - Backend route + payload change + tests.
   - Docs update.

3) Implement B (notifications migration)
   - Create `0015_notifications` Alembic revision per schema above.
   - Run migrations and verify in Docker logs.

4) Validate & Ship
   - `make fmt` → `make ci` → `make test`
   - Manual: submit with attachment, open detail, download link works; notifications page loads without 500.

## References (for quick navigation)

- Endpoints
  - `backend/app/api/v1/endpoints/super_admin_registration_requests.py`
  - `backend/app/api/v1/endpoints/super_admin_notifications.py`
  - `backend/app/api/v1/endpoints/public_university_registration.py`
- Services & Models
  - `backend/app/services/registration/queries.py`
  - `backend/app/services/registration/intake.py`
  - `backend/app/models/document.py`
  - `backend/app/models/notification.py`
- Migrations & Ops
  - `backend/alembic/versions/`
  - Golden commands: `make alembic-check`, `make migrate[-dc]`, `make ci`
- Frontend
  - `frontend/src/features/super-admin/registration/requests-workbench.tsx`
  - `frontend/src/api/admin/registration.ts`
  - `frontend/src/features/shell/NotificationsOverlay.tsx`
  - `frontend/src/features/super-admin/notifications/*`

## Approval Gate

Awaiting approval to implement A (secure downloads) and B (notifications migration). Once approved, I will execute the plan, validate in Docker, and report back.

