# University Registration: Multi‑Step Wizard Plan and Task List

This document is an implementation‑ready plan to redesign the public university registration into a three‑step wizard with strict validations, database migrations, Turnstile verification on final submission, and full automated tests. It is self‑contained and doubles as a trackable checklist. No code changes occur until this plan is approved.

References to current implementation (clickable):

-   Frontend single‑page form: `frontend/src/routes/public/signup/register-university.tsx:72`
-   Public API endpoint: `backend/app/api/v1/endpoints/public_university_registration.py:54`
-   Intake service + attachment validation: `backend/app/services/registration/intake.py:120`
-   Registration models: `backend/app/models/university.py:53` (requests), `backend/app/models/university.py:137` (universities)
-   Registration queries (Super Admin views): `backend/app/services/registration/queries.py:1`
-   Turnstile client component: `frontend/src/components/verification/CaptchaTurnstile.tsx:1`
-   Turnstile server verification service: `backend/app/services/security/verification_provider.py:16`
-   Router path bindings: `frontend/src/routes/paths.ts:5`, `frontend/src/routes/router.tsx:66`
-   Existing UI test for single‑page form (to be refactored): `frontend/src/test/register-university.test.tsx:1`

## 1) Current State Summary

-   Single‑page registration form collects: university details, registrant details, confirmations, and attachments. See `frontend/src/routes/public/signup/register-university.tsx:72`.
-   Frontend validation uses Zod; attachments currently 10 MB each (25 MB total) and types PDF/PNG/JPEG.
-   Backend endpoint parses `FormData`, validates essentials, validates attachments, stores metadata in `documents`, and writes request rows. See `public_university_registration.py:54` and `intake.py:120`.
-   Address fields are nullable; website is stored in `details` JSON (no dedicated column).
-   Approval creates the university and first admin with synthesized username/school_id; no pre‑approval account storage.
-   Turnstile is integrated elsewhere, not on this endpoint.

## 2) Target Experience and Scope

Three‑step wizard at `/signup/register-university`:

Step 1 — University Details

-   Required: University Name, University Acronym (auto‑suggest; editable), Street, Country, Province (new), City, Postal Code.
-   Optional: Official Website (new column) and Supporting Documents (file uploads).
-   Acronym auto‑suggestion: derive from first letters of significant words, ignoring common stop words: the, of, a, an, and, for, to, in, at, with. Preserve manual edits.
-   Official Website: normalize by adding scheme (`https://`) if missing and lowercasing the host; require hostname contains at least one dot; do not guess TLDs; do not auto‑add subdomains (no automatic `www`). Clearly reject single‑label hosts (e.g., `university`).
-   Attachments: 5 files max, each ≤ 5 MB, combined ≤ 15 MB; allowed types: PDF (`application/pdf`), PNG (`image/png`), JPEG (`image/jpeg`), DOCX (`application/vnd.openxmlformats-officedocument.wordprocessingml.document`). Reject legacy `.doc` with a clear message.

Step 2 — Registrant (Future First University Admin)

-   Personal: School ID (required, trimmed, ≤ 100 chars), First Name (required), Middle Name (optional), Last Name (required), Job Title/Position (required).
-   Account (pre‑approval): Email (required, syntactically valid), Username (required; suggested `{acronym}-{schoolId}`; editable). Username rules: lowercase only, no spaces; allowed characters are letters, digits, dash (`-`) and dot (`.`); length ≤ 50; no leading/trailing dash or dot.
-   No password/PIN collected at this stage.

Step 3 — Preview & Final Submission

-   Summarize all data; allow back navigation with state preserved.
-   Required confirmations: authorization statement + terms & conditions (terms opens modal reusing landing content).
-   Cloudflare Turnstile: if backend Turnstile is enabled, require a valid token to submit; hide the widget and allow normal submission when disabled.
-   On success: show Request ID and review ETA.

## 3) Frontend Plan (React 19, TanStack Router/Query, Zod)

3.1 Wizard Structure

-   Keep route path `publicPaths.signupRegisterUniversity` and implement a single route with internal step state, exposing `?step=1|2|3` for deep‑linking.
-   A parent component holds draft state; non‑file fields persist to `localStorage` under `register-university-draft-v1` (debounced). Clear draft on successful submission.
-   File attachments remain in memory; they are not persisted across full reloads. Include UI copy to set expectations.

    3.2 Validation and Data Modeling

-   Split validation into three sub‑schemas and compose them on final submit:

    -   Step 1: university fields; website optional but, if provided, must normalize and validate (scheme added, dot‑host enforced).
    -   Step 2: registrant personal and account fields; username rules enforced; schoolId trimmed and ≤ 100 chars.
    -   Step 3: confirmations; Turnstile token required only when backend indicates verification enabled.

    3.3 Field Behaviors

-   Acronym auto‑suggest: generate on University Name changes only when Acronym is empty or equal to the previous suggestion; never overwrite manual edits.
-   Username auto‑suggest: generate on Acronym or School ID changes when Username is empty or still equal to the last suggestion; normalized to allowed charset; no leading/trailing dash/dot; length ≤ 50.
-   Website normalization: on blur, add `https://` if missing, lowercase host, and require a hostname containing at least one dot. Do not add subdomains automatically; do not infer TLDs. Server remains source of truth.
-   Attachments: enforce 5 files max, 5 MB each, 15 MB total; accept PDF/PNG/JPEG/DOCX; reject `.doc` with clear helper text (“Please upload a .docx file instead of .doc”).
-   Terms modal: reuse source content from landing page (`frontend/src/content/terms.ts`) via a dialog component.

    3.4 Turnstile Integration (Final Step)

-   Reuse `CaptchaTurnstile`. Read site key from `VITE_TURNSTILE_SITE_KEY`.
-   When Turnstile is enabled, disable Submit until a token is present; reset the widget and token on server‑side verification failures; keep form values.
-   When Turnstile is disabled, hide the widget and allow normal submission.

    3.5 API Client

-   Continue posting `FormData` to `/api/v1/public/university-registration`.
-   Include all fields from Steps 1–2, confirmations, attachments, and (when shown) `verificationToken`.

    3.6 UX & Accessibility

-   Step navigation preserves state; progress indicator shows current step.
-   On Next/Submit, focus the first invalid field; show inline messages. Follow token styles in `globals.css` for placeholders.
-   Respect `prefers-reduced-motion`; show pointer cursor on interactive controls; well‑defined disabled states.

## 4) Backend Plan (FastAPI, SQLAlchemy, Alembic, Pydantic v2)

4.1 Database Migrations (MySQL 8)

-   Add columns (both tables):
    -   `official_website` VARCHAR(255) NULL
    -   `province` VARCHAR(100) NOT NULL
-   Make NOT NULL in both tables: `street`, `city`, `country`, `postal_code`.
-   Deterministic backfill before NOT NULL: `UPDATE ... SET street='' WHERE street IS NULL` (same for `city`, `country`, `postal_code` and `province` if needed), then ALTER to NOT NULL. This guarantees the migration runs in all envs.
-   Keep Alembic revision IDs ≤ 32 characters; rely on existing MySQL autocommit env.
-   Downgrade reverts NOT NULL to NULL and drops added columns.

    4.2 ORM Model Updates

-   Add mapped columns for `official_website` (nullable str) and `province` (non‑nullable str) to `UniversityRegistrationRequest` and `University`.
-   Update `queries.get_registration_request_detail` to prefer the new columns; fall back to `details` for legacy data.

    4.3 Intake and Validation

-   Extend `RegistrationSubmissionPayload` to include `province` and `official_website` (mapped from `website` input).
-   Add `verificationToken` parsing in the endpoint.
-   `normalize_official_website(str) -> str`:
    -   Trim; parse; if no scheme, prefix `https://`.
    -   Lowercase host; require hostname contains at least one dot; reject single‑label hosts and empty/invalid hosts.
    -   Do not infer TLDs; do not add subdomains automatically.
-   Attachment policy constants in `app/schemas/university_registration.py`:
    -   `MAX_ATTACHMENT_SIZE_BYTES = 5 * 1024 * 1024`
    -   `MAX_TOTAL_ATTACHMENT_SIZE_BYTES = 15 * 1024 * 1024`
    -   `ALLOWED_ATTACHMENT_MIME_TYPES` includes DOCX: `application/vnd.openxmlformats-officedocument.wordprocessingml.document`
-   Error messages updated, including legacy `.doc` guidance (“Please upload a .docx file instead of .doc”).

    4.3.1 Minimal Security Checks for Attachments

-   PDF: ensure header starts with `%PDF-`.
-   PNG: ensure magic number `89 50 4E 47 0D 0A 1A 0A`.
-   JPEG: ensure starts with `FF D8` and ends with `FF D9` (when feasible).
-   DOCX: ensure a ZIP signature (`50 4B 03 04`) and filename ends with `.docx`.
-   If a check fails, reject with type‑specific messaging. Continue to persist only metadata and files under our controlled storage path; no direct public serving.

    4.4 Pre‑Approval Account Storage & Lifecycle

-   Store pre‑approval account details as JSON under `details.preApprovalAccount`:
    -   `schoolId` (trimmed, ≤ 100 chars), `username` (validated), `email` (copy of registrant_email), `middleName` (optional string).
-   On approval:
    -   Use stored values to create the first admin user: `school_id`, `username`, `first_name` (registrant_first_name), `middle_name` (JSON), `last_name` (registrant_last_name), `email` (registrant_email).
    -   Password remains a random temporary; activation flow handles password/PIN later.
-   On rejection: set `details.preApprovalAccount = null` and write an audit log entry for traceability.

    4.5 Endpoint Changes (Public Submission)

-   Accept `province` and (when enabled) `verificationToken` in form data.
-   If `settings.turnstile_enabled` is true, verify the token via `get_turnstile_verification_service()` with client IP; on failure return 400 with a user‑safe error.
-   Persist normalized `official_website` and `province`; keep `details` JSON for backward compatibility.
-   Note: The endpoint now requires `province`, `postalCode`, `registrantSchoolId`, `registrantUsername`, and (when enabled) `verificationToken`. Update the frontend in the same release so submissions continue to succeed.

    4.6 Approval Flow Changes

-   In `triage.approve_request`, prefer `details.preApprovalAccount` values; otherwise fall back to synthesized defaults (as today). Include middle name when present.

## 5) Test Plan

5.1 Frontend (Vitest + Testing Library + MSW)

-   Wizard navigation: forward/back preserves inputs; back preserves state; reload loses attachments but restores non‑file fields from localStorage.
-   Acronym auto‑suggest: suggested only when Acronym empty or equal to prior suggestion; manual edits persist.
-   Username auto‑suggest: suggested only when Username empty or equal to prior suggestion; validation enforces lowercase, digits, `-` and `.`, ≤ 50 chars, no leading/trailing dash/dot.
-   Website normalization and validation: `university.edu` becomes `https://university.edu`; single‑label hosts (e.g., `university`) rejected.
-   Attachments: 6th file blocked; any file > 5 MB rejected; total > 15 MB rejected; `.docx` accepted; `.doc` rejected with message.
-   Confirmations required on Step 3; terms modal opens and is accessible.
-   Turnstile: when enabled, Submit disabled until token; on server failure, token resets and values persist. When disabled, no widget and normal submission proceeds.
-   Final payload shape (including `province` and `verificationToken` when applicable) asserted via MSW.

    5.2 Backend (pytest + httpx.ASGITransport)

-   Endpoint parses `province` and (when enabled) `verificationToken`; rejects when Turnstile fails.
-   Website normalization: adds scheme, enforces dot‑host, rejects single‑label hosts, preserves path/query; round‑trip tests.
-   Attachment validation: thresholds, total size, and types enforced; `.doc` rejected with clear message; minimal magic‑number checks exercised.
-   Pre‑approval lifecycle: approval uses JSON values to create user; rejection purges JSON; list/detail endpoints render with new columns falling back to legacy JSON when needed.

    5.3 CI

-   Update suites and ensure `make ci` green.

## 6) Acceptance Criteria

Step 1 — University

-   Valid inputs enable Next; invalid inputs show inline errors and focus the first invalid field.
-   University Name “The University of the East” suggests “UE” (ignoring stop words); user can override and keep edits.
-   Website: `university.edu` normalizes to `https://university.edu`; a single‑label host like `university` is rejected with a clear error; no subdomain auto‑injection.
-   Attachments: 6th file blocked; > 5 MB single file rejected; > 15 MB total rejected; `.docx` accepted; `.doc` rejected with the guidance message.

Step 2 — Registrant

-   School ID required, trimmed, ≤ 100 chars; Middle Name optional; Job Title required.
-   Username suggestion respects rules; invalid username shows clear error (lowercase, digits, `-` and `.`, ≤ 50 chars, no leading/trailing dash/dot).
-   Email must be syntactically valid only.

Step 3 — Preview & Submit

-   Both confirmations required; terms open in a modal without leaving the wizard.
-   When Turnstile is enabled, a valid token is required to submit; otherwise hidden and submission is allowed normally.
-   On success, a confirmation section shows Request ID and review ETA; state resets.

Backend Persistence

-   `official_website` and `province` persist for both tables; `street/city/country/postal_code` are non‑nullable.
-   Pre‑approval account data lives under `details.preApprovalAccount`, is used on approval, and is purged on rejection (audit trail remains via logs).

Compatibility

-   Super Admin list/detail endpoints remain functional via column‑first reads and JSON fallback.

## 7) Rollout & Data Safety

-   Deterministic migration sequence:
    1. Add `official_website` and `province` columns to both tables.
    2. `UPDATE` any NULLs in `street/city/country/postal_code` (and `province` if added to existing rows) to empty strings.
    3. `ALTER` those columns to NOT NULL.
-   No additional uniqueness constraints introduced for acronym (per decision).
-   Filesystem storage unchanged; attachments stored per request ID under `static/uploads` and never served directly.
-   Error responses include `requestId` where available; do not log secrets, PII, or Turnstile tokens.

## 8) Tasks (Trackable Checklist)

Backend: DB & Models

-   [x] Alembic migration (≤ 32 char ID): add `official_website` and `province` to both tables; UPDATE NULLs to '' for `street/city/country/postal_code` (and `province` if needed); ALTER to NOT NULL.
-   [x] Update SQLAlchemy models for both tables with the new columns.
-   [x] Update queries to prefer new columns; fallback to legacy JSON `details` for website.

Backend: Intake & Endpoint

-   [x] Add `province` and `verificationToken` parsing; normalize and validate `official_website` per rules.
-   [x] Update attachment constants (5 MB each, 15 MB total) and allowed types (PDF/PNG/JPEG/DOCX); reject `.doc` with specific message.
-   [x] Implement minimal magic‑number checks for PDFs/PNGs/JPEGs and ZIP signature for DOCX.
-   [x] Integrate Turnstile verification gated by `settings.turnstile_enabled`; return 400 with user‑safe errors on failure.
-   [x] Persist `details.preApprovalAccount` (schoolId, username, middleName, email) from Step 2.

Backend: Approval & Rejection

-   [x] On approval, consume `details.preApprovalAccount` to create the first admin (with middle name when present); fallback to current synthesis if absent.
-   [x] On rejection, purge `details.preApprovalAccount` and add an audit log entry.

Frontend: Wizard & UI

-   [x] Implement 3-step wizard with `?step` and localStorage draft (non-file fields only); visible progress indicator.
-   [x] Acronym auto-suggest with manual-edit protection.
-   [x] Username auto-suggest and validation (lowercase, digits, `-` and `.`, ≤ 50 chars, no leading/trailing dash/dot).
-   [x] Add Province field and revise labels/placeholders; include copy noting attachments won’t persist after reload.
-   [x] Tighten attachment validations and accept DOCX; show clear message for `.doc` uploads.
-   [x] Website normalization on blur; reflect normalized value in preview.
-   [x] Terms modal reuse; accessible dialog with headings and content from `frontend/src/content/terms.ts`.
-   [x] Turnstile on final step: show when enabled; otherwise hide; disable submit until token when shown; reset on failure.

Tests

-   [x] Frontend: wizard nav/persistence, acronym/username behavior, website rules, attachments limits/types, terms modal, Turnstile gating, payload shape, success confirmation.
-   [x] Backend: parsing/validation for province/token, website normalization, attachment policies + magic numbers, Turnstile pass/fail, approval using JSON data, rejection purge, queries compatibility.
-   [x] Ensure `make ci` passes; adjust MSW handlers and test stubs as needed.

Docs

-   [x] Update README with new fields, constraints, Turnstile envs, and flow notes.
-   [x] Update `docs/database-schema.md` with new columns and NOT NULL conversions.

## 9) File/Code Touchpoints (Planned)

-   Frontend

    -   `frontend/src/routes/public/signup/register-university.tsx:72` (refactor into wizard + child step components)
    -   `frontend/src/components/verification/CaptchaTurnstile.tsx:1` (reuse)
    -   `frontend/src/test/register-university.test.tsx:1` (rewrite for multi‑step)
    -   New: `frontend/src/lib/strings/acronym.ts` (or similar), `frontend/src/features/registration/*`

-   Backend
    -   `backend/app/api/v1/endpoints/public_university_registration.py:54` (parse province, verify token)
    -   `backend/app/services/registration/intake.py:120` (policy updates, normalization)
    -   `backend/app/services/security/verification_provider.py:16` (already exists)
    -   `backend/app/services/registration/triage.py:240` (use pre‑approval data on approval, purge on rejection)
    -   `backend/app/services/registration/queries.py:1` (website from column)
    -   Alembic: new migration file `backend/alembic/versions/00xx_registration_wizard_columns.py`

— End of plan. Awaiting approval to proceed with implementation.
