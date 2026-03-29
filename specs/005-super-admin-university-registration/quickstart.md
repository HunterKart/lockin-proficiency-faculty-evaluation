# Quickstart — 005-super-admin-university-registration

Action checklist to implement the Super Admin workspace and public university registration flow in alignment with repository standards.

---

## Prerequisites

- `make setup`
- Ensure environment variables follow README guidance (backend `.env`, frontend `.env` with `VITE_API_BASE_URL`).
- Alembic head clean (`make alembic-check`).
- Review `docs/database-schema.md` and research.md decisions before starting migrations.

---

## Backend (FastAPI, SQLAlchemy[asyncio], Alembic)

1. **Migrations**
   - Alter `university_registration_requests` (new registrant/claim/decision/resubmission columns; drop email unique; add indexes).
   - Add `original_filename` & `uploaded_by_user_id` to `documents`.
   - Extend `verification_tokens.intent` enum with `UNIVERSITY_ACTIVATION`.
   - Add `activated_at` to `universities`.
   - Backfill seeds for `public_lookup_hash` (UUID→SHA-256) and set `resubmission_sequence=1`.

2. **Domain services** (`apps/backend/app/services/`)
   - Registration intake service: validate payload, enforce attachment rules (≤5, ≤10 MB, total ≤25 MB), persist documents, issue `public_lookup_hash`, queue notification + audit log.
   - Claim service: row-lock on claim, enforce ownership, record heartbeats, release expired claims (shared helper used by sweep job and request endpoints).
   - Decision service: approve (create university + first admin, generate activation token/email, log + notify) and reject (store reason, email registrant, log + notify).

3. **Endpoints** (`apps/backend/app/api/v1/endpoints/`)
   - `public_university_registration.py`: `POST /public/university-registration`, `GET /public/university-registration/status`, `POST /public/university-registration/status/resend-activation`, activation token verify/complete routes.
   - `super_admin_registration_requests.py`: list/filter, detail, claim/unclaim/heartbeat, approve, reject.
   - `super_admin_dashboard.py`: metrics summary, recent logs/requests.
   - `super_admin_notifications.py`: list + acknowledge.
   - `super_admin_users.py`: CRUD + archive with phrase check.
   - `super_admin_system_logs.py`: list + archive.
   - `super_admin_tickets.py`: list, detail, reply, archive.

4. **Background jobs**
   - Add RQ job (e.g., `registration_claim_sweeper`) scheduled every 2 minutes to expire stale claims.
   - Ensure job logs outcomes + sends notifications for each auto-expired request.

5. **Support modules**
   - Attachment storage utility (safe path builder under `app/static/uploads/registration_documents/`).
   - Notification factory mapping actions to `notifications` records + email fallbacks.
   - Audit logging helpers for consistent `action`, `target_entity`, `target_id` codes.

6. **Testing (pytest + httpx + respx)**
   - Intake submission (happy path, attachment limit violations, declaration missing, rate limiting).
   - Claim flow (exclusive claim, heartbeat, expiry, reclaim behavior).
   - Approve/reject flows (reason validation, email + notification side effects, activation token TTL).
   - Public status/resend endpoints (cookie context, approved vs rejected messages).
   - Dashboard metrics queries (counts align with sample fixtures).
   - Rate limiting keeps public submission within `REGISTRATION_PUBLIC_SUBMISSION_RATE_LIMIT` (expect 429 once threshold exceeded).

---

## Frontend (React 19, Vite, Tailwind CSS v4, shadcn/ui, TanStack Router/Query)

1. **UI foundations**
   - Generate needed components with shadcn/ui CLI (modal, drawer, button, table, badge, toast, tooltip, separator, tabs, accordion, popover, sheet, skeleton).
   - Create layout for Super Admin workspace under `apps/frontend/src/features/super-admin/` (routes wired via TanStack Router). Ensure responsive breakpoints align with spec (table collapse on small screens).

2. **Dashboard**
   - Metrics cards + tables (requests/logs) using polling (15 s) via TanStack Query; preserve filters/state; empty-state messaging.
   - Notification bell + popover; integrate Sonner toasts for new alerts; share query cache with request/workbench screens.

3. **Requests workbench**
   - Tabs (Pending, In Review, Completed) with sticky filter bar (search, name/acronym, date ranges).
   - Detail modal showing full registrant/university data, attachments (download), claim controls, timer display (counts down 15 min), decision forms (reason select + note when `other`).
   - Heartbeat on modal open (keepalive every 55 s); stop and show disabled state when modal closes or claim expires.
   - Bridge into the Super Admin shell via `view=university_registration_requests` so it is accessible from the role sidebar navigation.

4. **User management**
   - Table with role tabs, filters, search, pagination; modal for edit/create; archive flow requiring typed phrase; toasts for actions.

5. **System logs**
   - Paginated table with filter controls, archived toggle, detail modal referencing audit payload.

6. **Tickets**
   - Table with search; detail modal with reply form; display reply history; archive control.

7. **Public registration page**
   - Intake form with sections (university, registrant, attachments, declaration). Drag-and-drop upload with progress + validation messages.
   - Confirmation screen with expectation copy; store cookie token via backend Set-Cookie.
   - Status-aware screen: show “Under Review”, “Approved” (activation CTA/resend), “Rejected” (reason + re-enable form). Resubmission reuses latest payload but allows editing before submit.

8. **Activation view**
   - Token validation screen (handles expired/resend). PIN form (two fields, numeric keypad UI, validation). Success state guiding to login.

9. **Testing (Vitest + Testing Library + MSW)**
   - Intake form validations + attachment limits.
   - Status-aware render states (submitted, approved, rejected) using MSW handlers.
   - Claim modal: buttons gated by ownership, auto-disable on expiry (mock heartbeat/expiry responses).
   - Notifications polling and toast behavior (simulate new notification payload).
   - User archive typed-phrase confirmation guard.
   - Tickets reply test ensures log entry toast and table update.

---

## Infra & Tooling

- Schedule claim sweeper via existing RQ scheduler configuration (update `infra/docker-compose.dev.yml` if needed).
- Ensure email preview pipeline in dev uses console/backend mail sandbox.
- Update `.specify/scripts/bash/update-agent-context.sh codex` after new dependencies or architectural notes are added (per plan workflow).

---

## Run & Verify

1. Apply migrations → `make migrate` (or `make migrate-dc` when using Docker stack).
2. Start services → `make dev-backend` and `make dev-frontend`.
3. Seed sample data for Super Admin via existing fixtures or factory-boy scripts to exercise UI.
4. Manual QA checklist
   - Submit a registration with attachments; verify dashboard counts update within 15 s.
   - Claim request, close modal, wait 15 min (or tweak clock) → claim auto-expires, notification appears, request returns to Pending.
   - Approve request → pending university + unverified admin created; activation email logged; status-aware public page shows “Approved”.
   - Complete activation PIN → university moves to Active, admin status verified, login succeeds.
   - Reject request → email + public status show reason; resubmit and ensure chain appears in Super Admin UI.
   - Verify User management, System Logs, Tickets flows (archive toggles, replies) and associated notifications.
5. CI gate: `make ci` (ruff, pytest, type-check, vitest).
