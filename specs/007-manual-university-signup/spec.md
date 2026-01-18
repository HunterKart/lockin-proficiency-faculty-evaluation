# Feature Specification: Manual University User Signup

**Feature Branch**: `007-manual-university-signup`  
**Created**: 2026-01-16  
**Status**: US1 implemented; US2/US3 pending  
**Input**: Product brief: `docs/feature-specs-temp/prompts/feature-brief-prompt-temp.md` (manual signup continuation; frontend flow already implemented)

## Implementation Status (as of 2026-01-17)

- **US1 (P1) end-to-end flow is implemented**: Access Code verify → account details → password → create account (pending) → pending status → OTP verify → activated user.
- **Concurrency parity**:
  - **MySQL**: `registration_codes` is loaded with `SELECT ... FOR UPDATE` during create-account to serialize consumption and reduce race edge cases; consumption is still enforced via an atomic `UPDATE ... WHERE current_uses < max_uses`.
  - **SQLite (tests)**: create-account uses a per-access-code lock to avoid SQLite/aiosqlite concurrency anomalies in the in-memory test DB (the functional requirement remains “exactly one success” for single-use codes).
- **Error handling (current)**:
  - Public failures are tenant-safe and include `requestId`.
  - “Details already used” conflicts are currently returned as a generic conflict (`DETAILS_CONFLICT`), with improved internal logging for integrity errors.
  - Explicit constraint-to-user-error mapping is intentionally deferred (tracked in `tasks.md`).

## User Scenarios & Testing *(mandatory)*

<!--
  IMPORTANT: User stories should be PRIORITIZED as user journeys ordered by importance.
  Each user story/journey must be INDEPENDENTLY TESTABLE - meaning if you implement just ONE of them,
  you should still have a viable MVP (Minimum Viable Product) that delivers value.
  
  Assign priorities (P1, P2, P3, etc.) to each story, where P1 is the most critical.
  Think of each story as a standalone slice of functionality that can be:
  - Developed independently
  - Tested independently
  - Deployed independently
  - Demonstrated to users independently
-->

### User Story 1 - Self-register with Access Code + Email Verification (Priority: P1)

A legitimate university end-user (student, faculty, or department head) can create their own account without waiting for a university admin import, using a university-provided Access Code to bind the signup to the correct university and role.

**Why this priority**: This is the primary path that removes onboarding bottlenecks while maintaining tenant/role safety.

**Independent Test**: A user can start at “Create University Account”, complete the four-step journey, and reach an activated account state with a “Account Created” confirmation and a working path to login.

**Acceptance Scenarios**:

1. **Given** a user has a valid Access Code for an allowed role, **When** they verify the code, complete account details, set a compliant password, and verify their email with the correct 6-digit code within the allowed time, **Then** the system activates the account under the correct university tenant and role and shows the “Account Created” success state followed by redirect to login.
2. **Given** a user has a valid Access Code for the student role, **When** they complete account details, **Then** department and program are required and must be selectable only from that university’s configured options.

---

### User Story 2 - Safeguards, Conflicts, and Verification Throttles (Priority: P2)

An in-progress signup remains safe and abuse-resistant: invalid Access Codes are handled without leaking tenant details, conflicts are explained clearly, and email verification resends / email changes are throttled to discourage spam and brute-force attempts.

**Why this priority**: The flow involves sensitive steps (eligibility codes and email verification) that are common targets for abuse and user error.

**Independent Test**: A tester can deliberately trigger invalid codes, duplicate emails/IDs, wrong verification codes, and repeated resend/change-email actions and observe correct blocking behavior with clear user-facing outcomes.

**Acceptance Scenarios**:

1. **Given** a user enters an invalid or expired Access Code, **When** they attempt to verify it, **Then** the system blocks progression and provides a clear error without revealing university or role details.
2. **Given** a user is on email verification, **When** they request resends repeatedly, **Then** the system enforces the escalating cooldown schedule with a real-time countdown and locks resends on the fifth attempt for a fixed wait period.
3. **Given** a user is on email verification, **When** they attempt to change their email more than three consecutive times in the same signup session, **Then** the system blocks further email changes and enforces an escalating cooldown consistent with resend throttling.

---

### User Story 3 - Backward Navigation Retains In-Progress Inputs (Priority: P3)

During a single signup attempt, a user can navigate back to earlier steps without losing what they already entered, reducing drop-off from accidental mis-entry or second thoughts.

**Why this priority**: The flow is multi-step; users commonly need to correct inputs, and losing progress causes frustration and abandonment.

**Independent Test**: A tester can enter data through Step 3, navigate backward to Step 2 and Step 1, and confirm previously entered values remain intact (without completing the full flow).

**Acceptance Scenarios**:

1. **Given** a user has completed some fields in Steps 1–3, **When** they move back to prior steps, **Then** their previously entered values are still present for the current signup attempt.
2. **Given** a user refreshes the page mid-flow, **When** the refresh completes, **Then** the signup flow resets and the user is warned that refresh discards in-progress registration.

### Edge Cases

- Access Code is valid format but not eligible (expired, revoked, already used, or for a disallowed role).
- Access Code verification is attempted repeatedly (abuse / brute force).
- Department or program selection does not belong to the derived university tenant.
- Student tries to proceed without selecting a program.
- University-issued ID already exists for the same university tenant.
- Email is already associated with an existing account.
- Email verification code is wrong, expired, or superseded by a newer code.
- Resend is requested during cooldown windows; user must see time remaining until next allowed action.
- Email is changed repeatedly; change-email throttling blocks further attempts as specified.
- User abandons the flow after reaching email verification; pending registration must not become an active account.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST allow manual signup only for university end-user roles: student, faculty, and department head.
- **FR-002**: System MUST prevent manual signup for university admins and platform admins.
- **FR-003**: System MUST require Access Code verification as the gate to begin signup.
- **FR-004**: System MUST derive the university tenant and role from the Access Code, and the derived role MUST NOT be editable anywhere in the flow.
- **FR-005**: System MUST block progression when an Access Code is invalid, expired, revoked, already used, or otherwise ineligible.
- **FR-006**: When Access Code verification fails, the system MUST NOT disclose internal university/tenant identity or role details.
- **FR-007**: System MUST require account details before password setup: university-issued ID, email address, first name, last name, username, and department (plus program for students).
- **FR-008**: System MUST accept non-university email addresses as long as the email format is valid.
- **FR-009**: System MUST validate that the selected department belongs to the derived university tenant.
- **FR-010**: System MUST require program selection only when the derived role is student, and MUST validate that the selected program belongs to the derived university tenant.
- **FR-011**: System MUST prevent creating a new account when the university-issued ID is already associated with an existing account in the same university tenant.
- **FR-012**: System MUST prevent creating a new account when the email address is already associated with an existing account.
- **FR-013**: System MUST include an explicit “confirm details” checkpoint after account details entry and before password setup, allowing the user to review and go back to edit.
- **FR-014**: System MUST enforce the password policy: 8–25 characters, at least one letter, at least one number, and at least one symbol/special character.
- **FR-015**: System MUST require confirm-password to match the password exactly before proceeding.
- **FR-016**: After password setup succeeds, the system MUST initiate email verification by sending a 6-digit verification code to the provided email address.
- **FR-017**: Verification codes MUST expire 5 minutes after issuance; expired codes MUST be rejected.
- **FR-018**: When a newer verification code is issued (resend or email change), older codes MUST be rejected.
- **FR-019**: System MUST activate the account only after successful email verification, then show an “Account Created” success state with a clear path to login and an automatic redirect shortly after.
- *(Delivery note)*: FR-020–FR-024 are delivered in **User Story 2 (P2 hardening)**. User Story 1 may ship with resend/change-email disabled.
- **FR-020**: *(US2)* System MUST allow resending the verification code subject to escalating cooldown rules: 30 seconds, then 1 minute, then 1 minute 30 seconds, then 2 minutes; on the fifth resend attempt, resends MUST be blocked for 5 minutes.
- **FR-021**: *(US2)* System MUST present a real-time countdown showing time remaining until the next allowed resend attempt.
- **FR-022**: *(US2)* System MUST allow changing the email address during verification by collecting the old email and the replacement email and issuing a new verification code when allowed.
- **FR-023**: *(US2)* System MUST allow up to three consecutive email changes per signup session; after the third successful change, additional change-email attempts MUST be blocked for 5 minutes with a visible countdown (attempts during the cooldown restart the 5-minute timer).
- **FR-024**: *(US2)* When bot-abuse protection (Turnstile) is enabled/required by configuration, the system MUST require successful challenge completion before accepting requests for Access Code verification, pending-signup resume, manual-signup password reset requests, and for email verification resend/change-email actions.
- **FR-025**: During a single signup attempt, users MUST be able to navigate backward within the steps without losing what they already entered.
- **FR-026**: A full page refresh MUST reset the signup flow and discard in-progress inputs, and the user MUST be warned that refresh discards in-progress registration.
- **FR-027**: Once a user reaches email verification, the system MUST treat the signup as a pending registration (not an active account) and MUST reliably enforce verification and throttling rules for that pending registration.
- **FR-028**: System MUST prevent cross-tenant account creation (an Access Code may only create an account within its bound university tenant).
- **FR-029**: System MUST suggest an auto-filled username based on the university acronym and university-issued ID (e.g., `uclm-23210792`), while allowing the user to edit it.
- **FR-030**: System MUST enforce username requirements and uniqueness rules so accounts cannot be created with invalid or duplicate usernames within the same university tenant. Usernames MUST be 3–50 characters, use lowercase letters (`a–z`), numbers (`0–9`), dots (`.`), and hyphens (`-`) only, and MUST NOT begin or end with a dot or hyphen.
- **FR-031**: System MUST prevent manual-signup accounts from logging in until their account has successfully completed email verification and is active.
- **FR-032**: System MUST protect email verification from guessing by temporarily locking OTP verification after repeated wrong codes, using a progressive lockout schedule.
- **FR-033**: System MUST allow a user to resume a pending signup (Step 4) after losing the pending cookie/session by re-authenticating with their identifier (email or username) and password, without issuing a normal login session. If there is no valid OTP (expired/missing), the system MUST issue a new OTP subject to configured throttling and bot-protection rules.
- **FR-034**: Access Code consumption at account creation time MUST be concurrency-safe: it MUST atomically enforce `current_uses < max_uses` so “single-use” codes cannot be over-consumed under concurrent requests.
- **FR-035**: System MUST allow a pending manual-signup user (unverified/inactive) to request a password reset and set a new password via an email-based reset flow, without activating the account until OTP verification completes.

### Non-Functional Requirements

- **NFR-001**: Backend handlers and dependencies MUST remain async (no blocking I/O in request handlers).
- **NFR-002**: Public manual-signup failures MUST be tenant-safe (no disclosure of derived university/role) and MUST include `requestId` in responses and logs.
- **NFR-003**: Verification and throttling rules MUST be configuration-driven (env/settings), including Turnstile gating when enabled.
- **NFR-004**: All persisted and compared datetimes MUST use the project timezone helpers in `app.core.timezone` (Asia/Manila, UTC+08:00).
- **NFR-005**: The feature MUST ship with backend integration tests per public endpoint and frontend MSW-based tests for the signup flow.
- **NFR-006**: Countdown and typing UX MUST remain responsive (avoid UI “blink” refresh loops). Any debounced user-input-driven requests (if introduced) SHOULD use a short delay (≈250–300ms). States MUST be accessible (clear loading/error/success states).

### Key Entities *(include if feature involves data)*

- **Terminology note**: The user-facing term is **Access Code**. Internally, the database may store these in `registration_codes`, but UI and public error messages MUST continue to use “Access Code”.
- **University-issued ID**: The university-provided identifier for the user. API payloads use `schoolId`; it is persisted in the database as `users.school_id`.
- **University Tenant**: The university context to which the signup will belong.
- **Access Code**: The eligibility credential that binds a signup to a specific university tenant and a specific role.
- **Allowed Role**: The end-user role derived from the Access Code (student, faculty, department head).
- **Department**: A selectable unit within the derived university tenant required for all allowed roles.
- **Program**: A selectable unit within the derived university tenant required only for students.
- **Pending Registration**: The in-progress signup state after email verification begins but before the account becomes active.
- **Verification Code**: A 6-digit code used to confirm email ownership for the pending registration.

### Assumptions

- Universities (tenants), departments, programs, and the allowed end-user roles already exist and are selectable for signup.
- Initial Access Codes are pre-seeded per university for the first rollout and remain distinguishable from future admin-issued codes for governance/reporting.
- Access Code matching is case-insensitive and whitespace-trimmed (server normalizes before lookup); code values may include the university acronym plus alphanumeric segments.
- Access Codes are 1–64 characters and use letters, numbers, and hyphens (`-`) only.
- Email delivery exists and can deliver 6-digit verification codes within typical email delivery expectations.
- “Signup session” is the single in-progress attempt started after Access Code verification; consecutive email-change limits apply within that attempt.

### Clarifications

- **FR-026 warning on refresh**: The warning requirement may be satisfied by showing a clear post-refresh banner/toast when the user lands on Step 2/3 without the in-progress draft state.
- **FR-031 login gating**: The login restriction may be enforced by creating manual-signup accounts in a pending/inactive state until OTP verification completes, then activating the account.
- **FR-034 concurrency**: Production uses DB-level row locking on `registration_codes` (MySQL `FOR UPDATE`) plus an atomic consumption update; tests use a per-access-code lock under SQLite to keep the in-memory test DB deterministic under concurrent requests.

### Dependencies

- Universities provide Access Codes to users out-of-band (e.g., via orientation, email, or HR/registrar communication).
- The platform’s existing bot-protection mechanism is available for reuse on this flow’s sensitive steps.

### Out of Scope

- A university-admin interface for generating, rotating, and managing Access Codes.
- Any manual-signup path for university admins or platform admins.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: At least 90% of users who start signup with a valid Access Code successfully reach “Account Created” in a single session.
- **SC-002**: Median time to complete signup (valid Access Code → “Account Created”) is under 6 minutes for first-time users.
- **SC-003**: At least 95% of users who reach email verification complete verification within 10 minutes (including resends and email changes, if used).
- **SC-004**: Support requests related to “missing import / can’t access system because account not created” decrease by at least 30% within 30 days of rollout (per university tenant where the feature is enabled).
- **SC-005**: Zero confirmed incidents of university admin or platform admin self-creating accounts through the manual signup flow.
