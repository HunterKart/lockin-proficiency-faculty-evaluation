# Phase 0 Research — 005-super-admin-university-registration

This document resolves open technical questions so design and implementation stay aligned with the repository’s patterns.

Sources referenced: AGENTS.md, .specify/memory/constitution.md, README.md, docs/database-schema.md, apps/frontend/package.json, apps/backend/requirements-dev.txt, existing Alembic schema definitions.

---

## Decisions

- **[In-app notifications (V1) delivery strategy]**
  - Decision: Use the existing `notifications` table (docs/database-schema.md:795) with `delivery_methods` containing `"IN_APP"` for Super Admin alerts. Expose `GET /api/v1/notifications/super-admin` (filter by `recipient_type='SuperAdmin'`, unread + recent read) and `POST /api/v1/notifications/{id}/acknowledge` to mark read. Insert notifications alongside audit log writes for submission, claim, claim expiry, unclaim, approval, and rejection events. Frontend consumes the feed through TanStack Query with a 15 s `refetchInterval`, matching SC-011’s “within one refresh interval” requirement, and displays a toast plus badge count on new entries.
  - Rationale: Reuses canonical notification storage, preserves auditability, and aligns with Constitution I/VI (no extra infrastructure). Polling keeps implementation lightweight yet fulfills “perceived real-time” without WebSockets.
  - Alternatives considered: (a) Build a new Redis pub/sub channel — rejected (more moving parts than V1 requires, harder to persist/read status). (b) Push notifications via WebSocket — rejected (higher complexity, violates Simplicity mandate for this phase).

- **[Claim lifecycle enforcement & expiry]**
  - Decision: Extend `university_registration_requests` with columns `{ claimed_by_user_id INT NULL, claim_started_at DATETIME NULL, claim_last_active_at DATETIME NULL, claim_status ENUM('unclaimed','active','expired') DEFAULT 'unclaimed' }`. Claim endpoint acquires a row-level lock, sets `claim_started_at = claim_last_active_at = timezone.now()`, and switches status to `in_review` + `claim_status='active'`. A `/claim/heartbeat` endpoint updates `claim_last_active_at` every 60 s while the details modal stays open; the frontend stops heartbeats when the modal closes. Service layer checks staleness (`now - claim_last_active_at ≥ 15 minutes`) before every write and automatically releases expired claims (sets columns to NULL/`'unclaimed'`, status back to `submitted`) while logging the expiry. An RQ scheduled job (running every 2 minutes) also sweeps for stale claims to prevent orphaned locks.
  - Rationale: Keeps logic in a single table (simpler migrations), provides deterministic concurrency via DB locking, and satisfies the spec definition of inactivity without long-running connections. Scheduled sweep + guard clauses ensure expiry even if the frontend crashes (Constitution V/VI).
  - Alternatives considered: (a) Separate `registration_claims` table — rejected (more joins with little benefit). (b) Redis TTL per claim — rejected (adds new state store and cross-source-of-truth issues).

- **[Resubmission linkage & status-aware public intake]**
  - Decision: Add `resubmission_of_request_id INT NULL` (self FK) and `latest_child_request_id INT NULL` to `university_registration_requests` so we can follow chains of resubmissions. Persist registrant context via a signed, HTTP-only cookie (`registration_request_token`) that stores a short-lived encrypted payload `{ request_id, registrant_email }`. The public page calls `GET /api/v1/public/university-registration/status` using that token to render `submitted/in_review`, `approved` (with resend activation endpoint), or `rejected` (with latest reason + “Register Again”). Resubmitting issues a new request that references the prior ID while updating the parent’s `latest_child_request_id`.
  - Rationale: Self-referential linkage maintains history without duplicating tables and lets Super Admin UI surface previous attempts. Cookie-based context keeps the public page stateless without exposing raw IDs in query params (Constitution IV security).
  - Alternatives considered: (a) Track status purely by email lookup — rejected (cannot disambiguate multiple concurrent applications, leaks PII). (b) Force registrant to create an account — rejected (adds friction contradicting spec’s “frictionless submission”).

- **[Attachment handling & validation]**
  - Decision: Reuse the `documents` table for registration uploads, storing files under `apps/backend/app/static/uploads/registration_documents/{request_id}/` with generated safe filenames. Server-side validation enforces: max 5 files, MIME type in {PDF, PNG, JPEG}, ≤10 MB per file, total ≤25 MB. Files are streamed to disk and metadata recorded in `documents` with `file_size` (bytes). Failed uploads roll back transactionally so partial sets aren’t persisted.
  - Rationale: Aligns with existing storage pattern (Constitution I), keeps attachments accessible to Super Admins only, and satisfies FR-001/FR-002/FR-020 without introducing external object storage dependencies.
  - Alternatives considered: (a) Store binaries in MySQL BLOBs — rejected (storage bloat, slower I/O). (b) Integrate cloud object storage now — deferred to future scale iteration.

- **[Approval activation flow & resend link]**
  - Decision: Reuse the `verification_tokens` table by adding a `UNIVERSITY_ACTIVATION` intent. On approval, transactionally create the university (`status='pending'`), provision the first University Admin user (`status='unverified'`, role `university_admin`), generate a verification token valid for 24 hours, and queue the activation email. `POST /api/v1/public/university-registration/activation/resend` regenerates a token and email while invalidating prior unused tokens. Activation endpoint verifies token, enforces 6-digit numeric PIN creation, marks the user `verified`, flips the university to `active`, and logs the decision.
  - Rationale: Builds on the durable token mechanism already standardized (docs/database-schema.md, verification section), reduces new schema, and satisfies FR-007/FR-011/FR-012/SC-005.
  - Alternatives considered: (a) Create a bespoke activation table — rejected (duplication). (b) Send static one-time PIN via email — rejected (higher risk; conflicts with spec requiring PIN setup).

- **[Notification acknowledgement & UI surfacing]**
  - Decision: Treat notification reads as optimistic updates: frontend marks notifications read via `POST /api/v1/notifications/{id}/acknowledge`, updates TanStack Query cache, and triggers a toast summarizing the event (e.g., “Claim expired — request P-103 returned to Pending”). Dashboard/workbench queries include counts of unread notifications so badges stay in sync. Auto-refresh on dashboard/workbench remains 15 s/30 s; notification polling shares the 15 s interval.
  - Rationale: Keeps UX consistent with Constitution II (clear feedback) while preventing repeated alerts. Optimistic updates feel instant yet stay eventually consistent with backend state.
  - Alternatives considered: (a) Lazy acknowledgement on next poll — rejected (delays feedback, allows badge flicker). (b) Bulk mark read only — rejected (reduces clarity for individuals events like claim expiry).

All open questions from Technical Context are now resolved; no `NEEDS CLARIFICATION` items remain.
