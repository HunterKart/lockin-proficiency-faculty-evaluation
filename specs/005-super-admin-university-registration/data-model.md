# Data Model — 005-super-admin-university-registration

This feature refines the identity and operations layer to support the Super Admin workspace, public university intake, and notification loop defined in the spec. Changes focus on registration lifecycle data, attachment metadata, notification reuse, and activation flows.

References: docs/database-schema.md (Core Identity & Tenancy, Operational tables), AGENTS.md (Do/Don’t rules), README.md (role definitions), research.md (Phase 0 decisions).

---

## New / Updated Entities

- **UniversityRegistrationRequest (update)** — table `university_registration_requests`
  - **New columns**
    - `registrant_first_name VARCHAR(100) NOT NULL`
    - `registrant_last_name VARCHAR(100) NOT NULL`
    - `registrant_job_title VARCHAR(150) NOT NULL`
    - `registrant_phone VARCHAR(30) NULL`
    - `has_authority TINYINT(1) NOT NULL DEFAULT 0` — registrant affirmed they are authorized.
    - `accepted_terms TINYINT(1) NOT NULL DEFAULT 0` — registrant accepted terms/privacy statement.
    - `public_lookup_hash CHAR(64) NOT NULL UNIQUE` — SHA-256 hash of the opaque cookie token used by the public status page.
    - `claim_status ENUM('unclaimed','active','expired') NOT NULL DEFAULT 'unclaimed'`
    - `claimed_by_user_id INT NULL` (FK → `users.id`, ON DELETE SET NULL)
    - `claim_started_at DATETIME NULL`
    - `claim_last_active_at DATETIME NULL`
    - `decision_outcome ENUM('approved','rejected') NULL`
    - `decision_code VARCHAR(100) NULL` — predefined reason key (e.g., `verified_accreditation`, `duplicate_submission`, `other`).
    - `decision_note TEXT NULL` — free-text note when `other` selected or extra guidance.
    - `decision_by_user_id INT NULL` (FK → `users.id`, ON DELETE SET NULL)
    - `decision_at DATETIME NULL`
    - `resubmission_of_request_id INT NULL` (self FK → `university_registration_requests.id`, ON DELETE SET NULL)
    - `latest_child_request_id INT NULL` (self FK) — helps locate the most recent resubmission in the chain.
    - `resubmission_sequence INT NOT NULL DEFAULT 1` — monotonically increasing counter per chain.
    - `approval_email_sent_at DATETIME NULL`
    - `activation_completed_at DATETIME NULL`
  - **Modified columns / constraints**
    - Replace `contact_person_name`/`contact_person_email` with the new registrant fields above (`contact_person_email` renamed to `registrant_email` for code clarity).
    - Drop `UNIQUE KEY uk_contact_person_email` to permit resubmissions from the same address.
    - Update `status` enum comment to clarify counts (`submitted`, `in_review`, `approved`, `rejected`).
    - Add composite index `idx_requests_claim` (`claim_status`, `claimed_by_user_id`).
    - Add composite index `idx_requests_resubmission` (`resubmission_of_request_id`, `resubmission_sequence`).

- **Document (update)** — table `documents`
  - Add `original_filename VARCHAR(255) NOT NULL` to preserve the client-supplied name shown in the Super Admin UI.
  - Add `uploaded_by_user_id INT NULL` (FK → `users.id`, ON DELETE SET NULL) to support future reuse; stored as NULL for public submissions.

- **Notification (reuse)** — table `notifications`
  - No structural change; document standard `action_type` values for this feature (`UNIVERSITY_REQUEST_SUBMITTED`, `UNIVERSITY_REQUEST_CLAIMED`, `UNIVERSITY_CLAIM_EXPIRED`, `UNIVERSITY_REQUEST_UNCLAIMED`, `UNIVERSITY_REQUEST_APPROVED`, `UNIVERSITY_REQUEST_REJECTED`).
  - Populate `delivery_methods` with `["IN_APP"]` for V1 in-app notifications targeting Super Admins (per research decision).

- **AuditLog (reuse)** — table `audit_logs`
  - No schema change; ensure new events include `{ action, target_entity, target_id, request_id }` combinations for dashboard/system log parity.

- **VerificationToken (update)** — table `verification_tokens`
  - Extend `intent` enum with `UNIVERSITY_ACTIVATION` to cover approval activation links.
  - Store `{ "registration_request_id": <id> }` inside `metadata` to keep the linkage auditable.

- **University (update)** — table `universities`
  - `university_registration_requests_id` becomes NOT NULL once approval completes (ensure migration updates comment clarifying tie-back).
  - Add `activated_at DATETIME NULL` to capture when the first University Admin completes activation (used for dashboard metrics).

- **User (reuse)**
  - No structural change required; user archiving already driven by status transitions (`inactive`). Ensure retention job respects 30-day permanent deletion rule referenced in spec.

## Relationships

- `university_registration_requests` (1) — (N) `documents`
- Self-referential `university_registration_requests` chain via `resubmission_of_request_id` and `latest_child_request_id`
- `users` (1) — (N) `university_registration_requests` (claims/decisions) via `claimed_by_user_id` and `decision_by_user_id`
- `universities` (1) — (N) `notifications` (Super Admin notifications use `university_id IS NULL`)
- `verification_tokens` (1) — (1) University Admin activation invitation via `intent='UNIVERSITY_ACTIVATION'` and metadata pointer

## Validation Rules

- Registration intake
  - All registrant fields required except phone (optional but validated when present).
  - `has_authority` and `accepted_terms` must be TRUE to accept submission.
  - Attachments: ≤5 files, ≤10 MB each, aggregate ≤25 MB, MIME ∈ {application/pdf, image/png, image/jpeg}. Server calculates totals; rejects + logs partial uploads.
  - `public_lookup_hash` derived from secure random token; regenerate on each submission/resubmission.

- Claim lifecycle
  - Claim attempt fails if `claim_status='active'` and not owned by requester.
  - Heartbeat required every ≤60 s while modal open; backend expires claim when `NOW() - claim_last_active_at ≥ 15 minutes`.

- Decisions
  - `decision_outcome` triggers validations: approval requires selection from APPROVAL reason list; rejection requires selection from REJECTION reason list, `decision_note` mandatory when reason = `other`.
  - On approval, ensure a university row + first admin user are created atomically; `approval_email_sent_at` stored when email queued.

- Activation & resend
  - Activation token TTL = 24 hours; resend invalidates previous tokens.
  - PIN must be 6 digits, numeric, with confirmation match.

- Notifications
  - Insert notification records synchronously with each audited action; `delivery_methods` must include `IN_APP` for Super Admin recipients.

## Migration Plan (Alembic)

1. Alter `university_registration_requests`:
   - Rename contact columns to `registrant_*` variants.
   - Add new registrant/claim/decision/resubmission columns.
   - Drop email unique constraint and add new indexes.
   - Backfill existing rows with defaults (`claim_status='unclaimed'`, `resubmission_sequence=1`).
2. Add `original_filename` and `uploaded_by_user_id` to `documents` (nullable) with FK.
3. Update `verification_tokens.intent` enum to include `UNIVERSITY_ACTIVATION`.
4. Add `activated_at` to `universities` (nullable, backfill NULL).
5. Create data migration script to populate `public_lookup_hash` for existing requests using random UUIDs (only dev data currently).

## Out of Scope

- Real-time push notifications (WebSocket/SSE) — deferred to notification V2.
- External object storage (S3, GCS) for attachments — current phase keeps local disk.
- Cross-tenant notification preferences or digest scheduling.
- Custom decision reason management UI (lists remain static constants in application code).
