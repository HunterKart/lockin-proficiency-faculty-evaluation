# Feature Specification: Tenant-Aware Auth, RBAC, and Password Reset

**Feature Branch**: `003-tenant-auth-rbac`  
**Created**: 2025-10-23  
**Status**: Draft  
**Input**: User description: "We are turning the existing login and forgot-password pages into fully working access control so the rest of the system can be safely gated. The “why” is to provide reliable authentication, simple tenant-aware RBAC authorization, and a reusable email-verification capability, with pragmatic defenses against misuse—without overcomplicating the product.  The environment starts with seed data so a developer can bring up a realistic tenant. First, create the UCLM university and its university_registration_request using: University of Cebu: Lapu-Lapu and Mandaue (UCLM), A. C. Cortes Avenue, Mandaue City, Philippines, 6014. Then seed twelve users for that tenant: four students, three faculty, three department heads, one university admin, and one super admin. All accounts have unique credentials stored as salted hashes; admin and super admin also have a six-digit PIN. Login accepts email or username plus password and returns neutral errors that do not reveal which field was wrong. On success, a session is issued and RBAC routes the user to their current placeholder dashboard by role. Session cookies are treated as server-trusted: when “remember me” is unchecked we use a browser-session cookie that survives refresh but ends when all browser windows close; selecting “remember me” extends the cookie to 30 days. Every cookie is HttpOnly, Secure, SameSite=Lax and can be bound to a deployment-defined domain. Admin and super admin complete a second step: after primary credentials pass, a modal requires their six-digit PIN; only then is the session finalized. “Remember me” persists sessions for students, faculty, and department heads only; elevated roles receive a gentle notice explaining persistence is disabled for security. Forgot-password begins with a single email field and a neutral confirmation regardless of whether the account exists. If valid, the system sends a one-time, time-limited verification link. Following the link opens a restricted reset view where the user sets and confirms a new password; the new password must be 8–16 characters and include at least one letter (uppercase or lowercase), one number, and one symbol, and it must differ from the current password. On submission, the password is rotated, all existing sessions (including “remember me”) are invalidated, and the user is redirected to login with a clear success message. Expired or already-used links show an explanation and a path to request a new email. The email-verification module implemented here is reusable. It issues signed, expiring, single-use tokens bound to an account and intent; sends templated messages with clear copy; and records send/verify events. It will later support other flows (e.g., sign-up confirmations or high-risk approvals) without changes. Security and abuse controls are simple and effective. Passwords are stored only as salted hashes. Progressive throttling applies per account inside a 60-minute rolling window: upon five failures in the last hour, the user must wait 15 seconds before retrying; a subsequent failure escalates to 30 seconds; the next to 3 minutes; the next to 30 minutes; the next failure hard-locks the account. If there is a clean 60-minute gap with no failures, the ladder resets. Separately, a 24-hour safety ceiling ensures that if the pattern still reaches the hard-lock point within the last day, the account locks. The same progression applies to the admin/super-admin PIN step. Reset emails are rate-limited. Success and failure events record time, user, IP, and tenant for observability; user-facing messages remain neutral.Authorization is role-based and intentionally minimal. After authentication, a user carries role and tenant context that drives both routing and access checks. Students, faculty, and department heads operate within their tenant; university admins have elevated tenant-scoped permissions; super admins have platform-level permissions. Username-based login remains supported. Operational boundaries for this iteration keep the product focused. Account unlock and PIN reset are out of scope; they occur through manual, offline verification by university admins or super admins and will be audited in a future feature. Sensitive actions may later require re-authentication even within an active session; that policy is not expanded here. Success is defined by a working end-to-end experience aligned to the above. The UCLM tenant and registration request exist; twelve users are seeded with roles and PINs where applicable; standard users can log in and are routed by role; admins and super admins pass the PIN step; “remember me” persists up to 30 days for non-elevated roles and is blocked with a gentle notice for elevated roles; forgot-password works with email verification, restricted reset view, token expiry and single-use behavior, password rotation, session invalidation, and redirect to login; throttling and hard-lock behavior follow the 60-minute rolling window with the 24-hour safety ceiling and are observable in logs; copy is neutral and consistent; no implementation detail leaks to end users."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Standard user login with role routing and optional persistence (Priority: P1)

Students, faculty, and department heads can sign in using email or username and password. On success, they are routed to a role-appropriate placeholder dashboard. If “Remember me” is checked, the session persists on the device for up to 30 days.

**Why this priority**: Enables everyday access for the majority of users and gates the rest of the system behind authentication.

**Independent Test**: Attempt login with a seeded standard-role account; verify neutral errors on failure, correct routing on success, and session persistence behavior when “Remember me” is enabled.

**Acceptance Scenarios**:

1. Given a valid student account, when the user enters email and correct password, then they reach the student dashboard.
2. Given a valid department head account, when the user checks “Remember me” and signs in with username and correct password, then the session persists across browser restarts for up to 30 days on that device.
3. Given invalid credentials (wrong email/username or password), when attempting to sign in, then a neutral error is shown without indicating which field was incorrect.

---

### User Story 2 - Elevated admin two-step login with PIN (Priority: P1)

University admins and super admins must pass a second step after primary credentials: a modal prompts for a six-digit PIN. Only after a correct PIN is entered is the session finalized and the user routed to the appropriate dashboard. “Remember me” is not allowed for elevated roles; if checked, a gentle notice explains why.

**Why this priority**: Protects elevated permissions with a second factor unique to elevated roles.

**Independent Test**: Sign in as seeded admin and super admin; verify PIN modal appears after correct primary credentials; confirm session is not created until the correct PIN is provided; verify “Remember me” is disallowed with a friendly notice.

**Acceptance Scenarios**:

1. Given a valid admin account and correct password, when submitting the login form, then a PIN modal appears and no full session exists yet.
2. Given the PIN modal, when entering the correct six-digit PIN, then the session is established and the user reaches the admin dashboard.
3. Given the PIN modal, when entering an incorrect PIN, then a neutral error appears and throttling counters apply to the PIN step.
4. Given an elevated user who checked “Remember me,” when attempting to sign in, then a gentle notice explains that persistence is not allowed for security and the session does not persist.

---

### User Story 3 - Forgot password request (Priority: P2)

Any user can request a password reset by providing an email address. The confirmation screen is always neutral. If the email maps to an account, a one-time, time-limited verification link is sent and events are recorded. Requests are rate-limited.

**Why this priority**: Restores access without support intervention while preventing account enumeration and abuse.

**Independent Test**: Submit the form with a known email and with a non-existent email; verify identical confirmation and, for known email, receipt (or recording) of a reset email subject to rate limits.

**Acceptance Scenarios**:

1. Given an email not in the system, when submitting the forgot-password form, then a neutral confirmation message appears.
2. Given an email in the system, when submitting the form within rate limits, then a neutral confirmation appears and a reset link is issued for that account.
3. Given repeated submissions over the rate limit, when submitting again, then a neutral confirmation appears and no additional email is sent.

---

### User Story 4 - Password reset via verification link (Priority: P2)

Users follow a signed, expiring, single-use link to a restricted reset view where they set a new password that meets policy and differs from the current password. On success, all existing sessions are invalidated and the user is redirected to login with a clear success message.

**Why this priority**: Ensures secure password rotation and session hygiene.

**Independent Test**: Use a valid link to reach reset view; submit a compliant new password; verify redirect to login and invalidation of prior sessions. Attempt with expired or reused links to verify appropriate explanations and a path to request a new email.

**Acceptance Scenarios**:

1. Given a valid unused link, when the user submits a compliant new password different from the current one, then the password rotates, all sessions are invalidated, and the user is redirected to login with a success message.
2. Given an expired or already-used link, when visiting the link, then an explanation is shown and a clear path to request a new reset email is provided.
3. Given a non-compliant password (e.g., missing symbol), when submitting, then inline guidance indicates the policy and the password is not changed.

---

### User Story 5 - Progressive throttling and lock protections (Priority: P2)

Login and PIN verification enforce a 60-minute rolling window ladder: after five failures, retry delays escalate (15s, 30s, 3m, 30m), and the next failure hard-locks the account. A 24-hour safety ceiling locks accounts that still reach the hard-lock state within the last day. A clean 60-minute gap resets the ladder.

**Why this priority**: Thwarts brute-force and credential-stuffing while preserving legitimate access.

**Independent Test**: Simulate failure sequences for both login and PIN; verify delays, reset behavior after 60 minutes of quiet, and hard-lock within the 24-hour ceiling.

**Acceptance Scenarios**:

1. Given five failures in the last hour, when attempting another login, then the user must wait 15 seconds before retrying and receives a neutral message about waiting.
2. Given successive additional failures in the last hour, when retrying, then delays escalate to 30 seconds, 3 minutes, and 30 minutes as specified.
3. Given a subsequent failure after the 30-minute delay within the 24-hour ceiling, when retrying, then the account becomes hard-locked.
4. Given no failures for 60 minutes, when retrying, then the throttling ladder resets to baseline.

---

### User Story 6 - Seed tenant and users for development realism (Priority: P3)

The environment includes seed data: the UCLM university and its university registration request, plus twelve users (four students, three faculty, three department heads, one university admin, one super admin). All have unique credentials stored as salted hashes; the admin and super admin also have a six-digit PIN.

**Why this priority**: Supports realistic end-to-end testing, demos, and onboarding without manual setup.

**Independent Test**: After environment setup, verify the tenant exists with the specified attributes and all twelve users can perform their role-appropriate flows (including elevated PIN where applicable).

**Acceptance Scenarios**:

1. Given the development environment, when inspecting seed data, then UCLM exists with name and address as specified and a corresponding registration request.
2. Given the twelve seeded users, when attempting role-appropriate login flows, then each behaves according to its role (including PIN for elevated roles).

---

### Edge Cases

- Login failure always returns a neutral message regardless of whether the email/username or password is incorrect.
- After correct primary credentials, a wrong PIN shows a neutral error and contributes to PIN-specific throttling.
- Elevated users who check “Remember me” see a gentle notice and do not receive a persistent session.
- Reset link used twice: the first succeeds; subsequent visits show an explanation and a path to request a new email.
- Expired reset link: shows an explanation and a path to request a new email.
- New password identical to current: rejected with guidance to choose a different password.
- Username vs. email input: both supported; email is treated case-insensitively; usernames are matched as stored.
- Clean 60-minute gap: resets throttling ladder for both login and PIN steps.
- Logging: success and failure events record time, user, IP, and tenant; user-visible messages remain neutral.
- Session invalidation: upon password reset, all active sessions (including persistent ones) are invalidated across devices.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system must support login using either email or username plus password with neutral error messaging on failure.
- **FR-002**: On successful standard-role login (student, faculty, department head), the system must establish a session and route the user to a role-appropriate placeholder dashboard.
- **FR-003**: For standard roles, if “Remember me” is selected, the session must persist on that device for up to 30 days.
- **FR-004**: “Remember me” must be disabled for university admins and super admins; if selected, a gentle notice must explain that persistence is not allowed for security.
- **FR-005**: University admins and super admins must complete a second step: after correct primary credentials, prompt for a six-digit PIN via modal; only upon correct PIN entry is the session finalized and routing performed.
- **FR-006**: PIN verification must enforce the same progressive throttling ladder as primary login and use neutral error messaging.
- **FR-007**: The system must implement progressive throttling in a 60-minute rolling window per account: after five failures, require 15 seconds before retry; subsequent failures escalate to 30 seconds, then 3 minutes, then 30 minutes; the next failure hard-locks the account.
- **FR-008**: The system must reset the throttling ladder after a clean 60-minute gap without failures and must apply a 24-hour safety ceiling such that reaching the hard-lock point within the last day locks the account.
- **FR-009**: Forgot-password must accept an email address and always show a neutral confirmation; if the email maps to an account and rate limits permit, issue a signed, expiring, single-use reset link and record a send event.
- **FR-010**: Reset emails must be rate-limited per account to prevent abuse according to the assumptions in this specification.
- **FR-011**: The reset link must open a restricted reset view that requires the user to set and confirm a new password meeting policy: 8–16 characters, at least one letter (uppercase or lowercase), one number, and one symbol; it must differ from the current password.
- **FR-012**: Upon successful reset, the system must rotate the password, invalidate all existing sessions (including persistent sessions), and redirect the user to the login page with a clear success message.
- **FR-013**: Expired or already-used reset links must display an explanation and provide a straightforward path to request a new email.
- **FR-014**: The email-verification module must issue signed, expiring, single-use tokens bound to account and intent; send templated messages with clear copy; record send and verify events; and be reusable for other flows without changes to its contract.
- **FR-015**: Passwords must be stored only as salted hashes.
- **FR-016**: The system must record success and failure events with time, user, IP, and tenant for observability while keeping user-facing messages neutral.
- **FR-017**: Authorization must be role-based and minimal: users carry role and tenant context after authentication; students, faculty, and department heads operate within their tenant; university admins have elevated tenant-scoped permissions; super admins have platform-level permissions.
- **FR-018**: Username-based login must remain supported alongside email-based login.
- **FR-019**: Seed data must include the UCLM university and its university registration request with the provided name and address, plus twelve users for that tenant: four students, three faculty, three department heads, one university admin, and one super admin.
- **FR-020**: Seeded accounts must have unique credentials stored as salted hashes; the admin and super admin must each have a six-digit PIN.
- **FR-021**: The system must provide neutral, consistent copy for all user-visible messages across login, PIN, forgot-password, and reset flows.
- **FR-022**: Account unlock and PIN reset are out of scope and must not be implemented; these occur via manual offline verification by authorized administrators.

### Key Entities *(include if feature involves data)*

- **Tenant (University)**: A logical organization within which users and permissions are scoped. Attributes include name and address.
- **University Registration Request**: A record of the institution’s onboarding details associated with a tenant.
- **User Account**: Credentials and profile for an individual; includes username, email, role, tenant association, password hash, and (for elevated roles) a PIN credential.
- **Role**: One of student, faculty, department head, university admin, super admin; determines routing and access scope.
- **Session**: An authenticated user context carrying user identity, role, and tenant; may be persistent (“Remember me”) for standard roles.
- **PIN Credential**: Six-digit value required for elevated roles post primary authentication; subject to throttling and lock rules.
- **Email Verification Token**: Signed, expiring, single-use token bound to an account and intent (e.g., reset-password); drives access to restricted actions.
- **Security Event**: Logged record of success/failure for authentication, PIN, reset requests, token verification; includes time, user, IP, and tenant.
- **Throttle Tracker**: Rolling window counters and timers per account for login and PIN attempts; supports delay and hard-lock behaviors.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Standard-role users can sign in and reach the correct dashboard in under 10 seconds from form submission in 95% of attempts.
- **SC-002**: Elevated users (admin, super admin) always encounter the PIN step after valid primary credentials; 100% of sessions are only finalized after correct PIN.
- **SC-003**: “Remember me” persists sessions for standard roles across browser restarts for up to 30 days on the same device in 99% of tests; it is never applied to elevated roles.
- **SC-004**: 100% of failed login or PIN attempts display neutral messaging that does not reveal whether the identifier or secret was incorrect.
- **SC-005**: Forgot-password confirmations are indistinguishable whether or not the account exists in 100% of tests; valid accounts receive a reset link (subject to rate limits) within 2 minutes.
- **SC-006**: Reset links are single-use and expire within the specified time window; 100% of reused or expired links show clear guidance to request a new email.
- **SC-007**: On successful reset, 100% of existing sessions (including persistent sessions) are invalidated and the user is redirected to login with a success message.
- **SC-008**: Throttling ladder timings and hard-lock behavior match the specification across both login and PIN steps in 100% of simulated sequences.
- **SC-009**: Security events consistently record time, user, IP, and tenant for 100% of auth, PIN, reset request, and token verification outcomes.
- **SC-010**: Seeded tenant and 11 users are available after environment setup; all role-specific flows function as specified.

## Assumptions & Dependencies

- Reset link lifetime is 60 minutes from issuance and is single-use.
- Reset email rate limits per account: maximum 3 successful sends per hour and 10 per 24 hours; additional requests return neutral confirmations without additional emails.
- Email delivery infrastructure is available; if not, send events are still recorded and surfaced to operators, and user-facing flow remains neutral.
- Email addresses are treated case-insensitively; usernames are matched as stored.
- Placeholder dashboards already exist per role for routing targets.
- Out-of-scope items (account unlock, PIN reset) will be handled manually and are audited in future work.
