# Feature Specification: Super Admin & University Registration

**Feature Branch**: `005-super-admin-university-registration`  
**Created**: 2025-11-02  
**Status**: Draft  
**Input**: User description: "I now want to build the entirety of the available pages and features/functionalities/flows found and unique to the super admin for my project or system. Additionally, I also want to build alongside it the university registration page or to make it fully functional so that university registrations are going to work and be received by super admins for reviews (approval, rejections). To specify the what and the why further for these massive features that needs to be integrated, open and read docs/feature-specs-temp/super-admin-and-signup.md in full; add this as part of the argument or description as we utilize the `/prompts:speckit.specify`. Preserve all sections and details as lots of crucial nuances that further deepen the what and the why of the features are detailed in there; do not try to summarize."

Full supporting material (verbatim):

```text
### Feature Specification: Super Admin & University Registration

#### 1. Project Brief & Context (Discovery Summary)

-   **Problem Statement:** Currently, there is no formal system for university registration. The process is non-existent, forcing potential registrants to use the general "Contact Us" form. This is impractical and unprofessional, causing all university applications to be mixed with general support tickets.
-   **Business Impact:** This leads to significant inefficiency, confusion, and a high risk of important submissions being buried or lost. It's impossible to properly organize information, track status, or handle the sensitive/private data required for registration. This creates a flaky, difficult, and untrustworthy experience for both registrants and Super Admins and is incapable of scaling.
-   **Core Business Drivers:** The primary drivers for this project are **Efficiency** (reducing manual admin load), **Risk & Compliance** (securing sensitive data and providing an audit trail), **User Experience** (providing a smooth, professional process), and **Scalability**.
-   **Key Personas:**
    -   **Super Admin:** A high-level administrator who juggles multiple critical functions, including user support (Tickets), user management, and—most importantly—gatekeeping the platform by reviewing all new university registrations. The team is small (3-5 users) and needs to coordinate closely. They require a dedicated queue and a simple "claim" system to prevent redundant work.
    -   **Registrant:** A university-level employee (e.g., administrator, department head, or IT contact) tasked with registering their institution. Their technical aptitude is mixed, so the process must be simple, self-explanatory, and build trust.

---

#### 2. Purpose and value

This release delivers a complete Super Admin workspace and an end-to-end university registration flow that is safe, auditable, and unambiguous. It prevents decision collisions through a claim system with auto-expiry, turns external sign-ups into fully trackable requests, and closes the loop through either approval (with university and first admin provisioned) or rejection (with recorded reasons and resubmission guidance). Success is defined by accurate counts on the dashboard, swift triage with clear ownership, predictable notifications, robust audit logs, and a frictionless activation path for the first University Admin.

#### 3. Scope

The auth shell, role-based routing, side navigation, profile management, theme switching, and contact-us integration already exist and are used as prerequisites but are not modified. In scope are the Super Admin’s functional pages and actions; the public university sign-up page and its submission, review, and decision process; a minimal but reliable notification layer for in-app alerts to Super Admins and email messages to registrants; and the soft-deletion behavior for logs and users. Technology choices and database internals remain out of scope; we specify expected behaviors and outcomes.

#### 4. Roles and access

Only Super Admins can access the Super Admin area and act on university registration requests. Any Super Admin may view any request at any time, but only the Super Admin who has an active claim on a request can approve or reject it. “Unclaim” is allowed by the claimer; “reassign” is not supported. Regular users and University Admins have no access to these pages or actions.

#### 5. Lifecycle and status model

A university registration request has four visible states: submitted (created by a registrant and unclaimed), in review (claimed by a Super Admin), approved (decision recorded), and rejected (decision recorded). A claim auto-expires after **fifteen (15) minutes** of inactivity. **Inactivity is explicitly defined as the request's detail modal being closed.** The 15-minute timer begins once the Super Admin closes the modal or navigates away. If they keep the modal open, the claim remains active. If a claim expires while the details modal is open, decision buttons become disabled and the modal shows that the item is now unclaimed; the owner receives a notification that the claim expired and that they may reclaim it if they wish to continue. On approval, a university record is created with pending status and the first University Admin account is created with unverified status; both become usable only after activation completes. The university moves from pending to active when the first University Admin completes activation. Counts and filters everywhere respect these status definitions: “Total Universities” counts only active universities; “Total Users” counts users with statuses active, unverified, and locked (inactive are excluded); “Pending Requests” counts submitted and in review only.

#### 6. Super Admin dashboard

After successful authentication, Super Admins land on the dashboard designed for scan-and-act speed. Three summary cards surface key totals with the inclusion rules above: total active universities; total users excluding inactive while including active, unverified, and locked; and total pending university registration requests covering submitted and in review. Below the cards, a registration requests table shows the ten most recent pending requests ordered by newest request date first and updated automatically. Each row displays ID, university name, acronym, status, request date, decision date (blank if undecided), claimed/reviewed by (the claimer’s username or “Unclaimed”), and actions. “View” opens a details modal with full request data including university details, registrant details, and attachments; “Approve” and “Reject” are visible in the modal but enabled only for the current claimer; others see them disabled with a clear explanation. “Claim” on the row assigns the request to the current Super Admin and immediately enables decision controls in the modal. A separate system logs table lists the ten most recent auditable events and auto-updates. It shows ID, university acronym (or “—” if not applicable), action, and timestamp, with actions to “View” (modal with full context including actor, target, and identifiers) and “Archive,” which performs a soft deletion that hides the entry by default and schedules permanent removal after thirty days. Both tables refresh without page reload on a predictable interval, keep newest-first sorting stable, and handle empty-states with friendly, actionable copy.

#### 7. University Registration Requests workbench

This page provides full triage and history with clear separation by lifecycle stage. Tabs switch the main table to Pending (submitted), In-Review (claimed), and Completed (approved or rejected). The table mirrors the dashboard’s columns but lists all relevant records with pagination rather than a hard cap. The default page size is set for desktop use at twenty-five rows per page to avoid excessive scrolling while keeping context; smaller screens show fewer rows (approximately fifteen on tablets and ten on phones) to preserve readability without horizontal scrolling. Page navigation uses next/previous controls and preserves filters when moving between pages. Above the table, a compact control bar provides filters for university name, acronym, and time windows for request and decision dates, plus a search field that matches across university name, acronym, registrant name, registrant email, and ID. Clicking a row opens the details modal. “Claim” assigns the request to the viewer if unclaimed; “Unclaim” appears to the claimer and immediately reverts it to Pending/Unclaimed. Approve triggers a short confirmation step asking the claimer to select a predefined approval reason; on confirmation, the system marks the request approved, creates the pending university record, provisions the first University Admin as unverified, sends the activation email, writes an audit log with the decision reason, and sends an in-app notification to Super Admins. Reject follows the same pattern with a predefined reason list plus an “Other” option that reveals a free-text field; on confirmation, the system marks the request rejected, emails the registrant with the reason and explicit guidance that they may resubmit, writes an audit log with the reason, and sends an in-app notification to Super Admins. **If a registrant resubmits, the new submission must be linked to the original rejected request (e.g., via a `resubmission_of_request_id` reference). The UI must make this historical context clear to the Super Admin.** Decision buttons are never enabled unless the viewer is the current claimer and the claim is still active; if a claim expires during review, the modal surfaces a non-blocking message and disables decisions until the viewer reclaims.

#### 8. User Management

This page provides safe, auditable CRUD with clear guardrails. The main table lists ID, school ID, full name assembled from last and first names and of the optional middle name, username, email, university name, and status, then of created at and updated at columns, plus actions to Edit and Archive. Edit opens a modal with non-sensitive fields prefilled for update; sensitive items (passwords, PIN codes, secrets) are never displayed. Archive opens a confirmation modal that explains the impact and requires the typed phrase “Delete-NameOfUser-Confirm” to unlock the proceed button; on confirmation, the user is soft-deleted (status becomes inactive), hidden from default views, and excluded from all counts; the record is scheduled for permanent removal after thirty days. A “Create” control above the table lets Super Admins create a new user by completing a simple form; privileged roles that require a PIN (University Admins and Super Admins) receive a default PIN only when necessary for first login flows, and all newly created users receive credentials consistent with business rules (for example, defaults derived from university acronym and school ID) with a forced update or activation requirement on first login. Tabs segment the list by role—Students, Faculty, Department Head, University Admins, and Super Admins—to speed common tasks. Filters include university name and status, while the search field matches across name, username, email, and school ID. Pagination and responsive page sizes mirror the requests workbench.

#### 9. System Logs

This page provides a complete view of auditable events beyond the dashboard snapshot, with fast filtering and safe archival. The table mirrors the dashboard columns and actions and is paginated using the same page-size behavior. Filters include university acronym, action type, and time windows; search matches across all prominent columns. Archiving is soft and hides entries from default views; a toggle reveals archived entries when needed. The system logs at minimum: registration submission, claim, claim expiration, unclaim, approval (with reason), rejection (with reason), first admin activation completion, university status changes (pending to active), user create/edit/archive, ticket reply, log archive, and notification sends and failures. Each entry records actor, target, action, timestamp, and the necessary identifiers to reconstruct what happened.

#### 10. Tickets

This page lists inquiries from the contact form and enables Super Admins to read and respond from a single place. The table shows ID, name, email, and actions to View and Archive. View opens a modal showing the full message and a simple reply box to send a text response to the inquirer’s email; the system stores the reply, shows a “replied at” timestamp, and writes a log entry. Archive hides the inquiry using the same soft-delete semantics used elsewhere.

#### 11. Public university sign-up and submission flow

The public page collects the minimum information needed to verify legitimacy and provision the first University Admin on approval while avoiding unnecessary friction. The university section captures university name, acronym, official website or domain, address, and country/region. The registrant section captures first name, last name, job title/role, work email, and phone number. The form includes an optional attachments section for supporting documents such as proof of accreditation or affiliation. Attachments accept PDF, PNG, and JPEG only; up to five files may be attached; the maximum size per file is ten megabytes; the total combined upload limit is twenty-five megabytes. The form validates file type and size before upload, validates required fields and proper email formatting, and includes a required declaration that the registrant is authorized to act on behalf of the university plus acceptance of terms. On submission, the system creates a registration request in submitted status, stores any attachments, shows a friendly confirmation screen to the registrant, and sends a confirmation email stating that the request was received and will be reviewed within two business days. At the same time, an in-app notification alerts Super Admins that a new request arrived, and a log entry is written. The request appears immediately in the dashboard and in the Pending tab of the workbench.

**Status-Aware Public Page:** The public sign-up page must be status-aware (e.g., using a session or cookie) to handle returning registrants.

-   **If a user has a "Submitted" or "In Review" request:** The page will hide the form and display a message: "Your application is currently under review."
-   **If a user's request was "Approved":** The page will display: "Your application was approved. Please check your email to activate your account." It must also provide a **"Request a new activation link"** button to handle expired links.
-   **If a user's request was "Rejected":** The page will display the rejection reason and a **"Register Again"** button, which re-enables the form for resubmission.

#### 12. Approval, activation, and rejection details

When a Super Admin approves, the system confirms the intent with a short dialog requiring selection of a predefined approval reason, records the decision and reason, creates the university record with pending status, and provisions the first University Admin with unverified status. The registrant receives an activation email with a secure link. **This activation link must automatically expire after 24 hours.** Following that link brings them first to a page to create a six-digit numeric PIN with confirmation; the two fields must match, non-numeric input is rejected, and simple validations prevent trivial errors. After the PIN is set successfully, the account becomes verified, the university moves from pending to active, and the user is guided to the appropriate signed-in experience. If a Super Admin rejects, the confirmation dialog requires a predefined rejection reason or “Other” with a free-text field; the registrant receives a clear email with the reason and explicit guidance that they may resubmit at any time. **As defined in the workbench and public flow, this resubmission will be linked to the original rejection for context.** The action is logged and appears in Completed. In both cases, notifications to Super Admins confirm the outcome.

#### 13. Notifications

The notification layer is minimal but complete and consistent. On submission, the registrant receives a confirmation email with a two-business-day review expectation; Super Admins receive an in-app notification. On claim, the claimer receives an in-app confirmation and other Super Admins can see the claimed state; if a claim auto-expires after **fifteen (15) minutes** of inactivity **(as defined by the modal being closed)**, the former claimer receives an in-app notification and the request returns to unclaimed. On unclaim, the claimer receives confirmation and the item returns to Pending. On approval or rejection, the registrant receives a decision email with reason and next steps; Super Admins receive an in-app notification. All sends (including failures) are logged. Email templates are concise, consistent in tone, and brand-aligned; they include the university name, request ID, and a clear subject line.

#### 14. Real-time behavior, refresh cadence, and responsiveness

The dashboard cards and both dashboard tables refresh automatically every fifteen seconds so new submissions and logs become visible promptly without manual reload. The workbench pages (Requests and Logs) refresh every thirty seconds when idle and also perform immediate local updates after actions like claim, unclaim, approval, rejection, and archiving, so the UI always reflects the latest state. Pagination preserves filters and search across page changes. Desktop is the primary target; page sizes, column truncation, and modal layouts are tuned for comfortable use on laptops and desktops. The layout remains mobile-responsive: long tables reduce page size and switch to stacked cell layouts on narrow screens so content stays readable without horizontal scrolling.

#### 15. Data validation, empty states, and error handling

All forms perform clear, field-level validation with inline messaging. The sign-up form blocks invalid attachments, oversized uploads, missing required fields, and malformed emails. The activation PIN creation page rejects non-numeric input, mismatched entries, and invalid length; on success it gives immediate confirmation and advances automatically. Empty states for lists and tables explain what the user can do next (for example, “No pending requests yet—new submissions will appear here automatically”). When an action cannot proceed because the request is unclaimed or the claim has expired, the UI explains why and offers a one-click reclaim path. If an email fails to send, the system logs the failure and informs the actor non-blockingly, with guidance to retry.

#### 16. Compliance, safety, and audit expectations

Every significant action writes an immutable log entry with actor, target, action, timestamp, and relevant identifiers (request ID, university acronym, user ID). Destructive actions are soft by default. Archived logs are permanently removed after **thirty (30) days**. Archived users move to inactive, are excluded from counts and default lists, and are permanently removed after **thirty (30) days**. **This 30-day window is a confirmed internal business policy for data hygiene and is a firm requirement.** Attachments are visible only to Super Admins via the request details modal and are retained with the request record for audit purposes. Decision reasons (both predefined and custom) are stored with the decision for transparency.

#### 17. Predefined reasons

Approval reasons are short and factual, for example: verified accreditation, verified domain ownership, verified authorized contact, verified official documentation, strong reputation/coverage, other. Rejection reasons are equally clear, for example: unverifiable identity, unverifiable affiliation, insufficient documentation, mismatched domain, duplicate submission, not within supported institution types, other. These lists are static and not user-editable; “Other” always reveals a free-text field for a custom reason that becomes part of the audit record and email.

#### 18. Measurable success criteria

A new submission appears on the dashboard and in the Pending tab within one refresh interval without manual reload; two Super Admins attempting to claim the same unclaimed request will see only one successful claim and a clear message for the other; a claim that is left inactive **(detail modal closed) for fifteen (15) minutes** automatically expires, disables decision controls in any open view, notifies the former claimer, and returns the item to unclaimed; an approval creates a pending university and an unverified first University Admin, sends a working activation email **that expires in 24 hours**, logs the action with the reason, and moves the request to Completed; **a user visiting the public page with an expired link is correctly offered a "Resend Link" option**; completing activation by setting a valid six-digit numeric PIN marks the account verified, flips the university from pending to active, and allows sign-in; a rejection sends a working email with the selected or custom reason and guidance to resubmit and moves the request to Completed; **a subsequent resubmission is correctly linked to this original request**; user archiving requires the exact typed phrase, sets the user to inactive, excludes them from counts and default lists, and schedules removal after thirty days; the dashboard totals match independently verified sample counts given the status rules; and every action listed in the audit scope is present and correctly attributed in the System Logs page.

#### 19. What this delivers

A Super Admin can land on the dashboard, see real numbers that matter, pick up the latest university submissions without tripping over a colleague, make decisions with clear reasons, and trust that activation or resubmission guidance is sent automatically. The public can submit registrations with just enough friction to maintain quality. Operations remain transparent through logs, recoverable through soft-deletes, and predictable through consistent notifications and auto-refresh behavior—all without prescribing how the technology is implemented.
```

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Submit and Triage Registration (Priority: P1)

A registrant submits a university application via the public page with required fields and optional attachments. Super Admins receive an in-app notification, see the request on the dashboard and in the Requests workbench, claim it to take ownership, and proceed to approve or reject with a predefined reason.

**Why this priority**: Enables the core business flow from public intake to administrative decision, addressing the current absence of a formal process.

**Independent Test**: End-to-end from public submission to Super Admin decision can be exercised without other stories (e.g., dashboard exists but not needed to validate triage and decision).

**Acceptance Scenarios**:

1. Given a registrant completes required fields and valid attachments, When they submit, Then a new request is created in Submitted, a confirmation screen is shown, a confirmation email is sent, an in-app notification is sent to Super Admins, and the request appears in Pending lists.
2. Given two Super Admins click Claim for the same unclaimed request, When they submit concurrently, Then exactly one claim succeeds and the other sees a clear message that the item is already claimed.
3. Given a Super Admin has the details modal open and is not the claimer, When they view actions, Then Approve/Reject controls are disabled with an explanation that only the current claimer can decide.
4. Given a request is claimed by a Super Admin, When the claimer selects Approve and confirms a predefined approval reason, Then the request is marked Approved, decision reason is recorded, notifications/logs are written, a pending university and first unverified admin are created, and the item moves to Completed.
5. Given a request is claimed by a Super Admin, When the claimer selects Reject and confirms a reason (including Other with free text), Then the request is marked Rejected, the reason is recorded, registrant receives a decision email with guidance to resubmit, logs/notifications are written, and the item moves to Completed.

---

### User Story 2 - Claim Expiry and Reclaim (Priority: P2)

A Super Admin’s claim auto-expires after 15 minutes of inactivity as defined by the details modal being closed. The UI disables decision controls for any open views and presents a path to reclaim.

**Why this priority**: Prevents decision collisions and stale ownership; critical for small teams coordinating work.

**Independent Test**: Can be tested by claiming, closing the modal, waiting 15 minutes, and verifying state/notifications without other stories.

**Acceptance Scenarios**:

1. Given a request is claimed, When the claimer closes the details modal and 15 minutes elapse without reopening, Then the claim expires, the item becomes Unclaimed, the former claimer is notified, and decision controls disable in any open view.
2. Given a claim expired, When the former claimer (or another Super Admin) clicks Reclaim, Then the request becomes claimed by them and decision controls re-enable.

---

### User Story 3 - Activation After Approval (Priority: P2)

Upon approval, the registrant receives a 24-hour activation link, sets a six-digit numeric PIN, and gains access as the first University Admin; the university status switches from Pending to Active.

**Why this priority**: Completes the approval loop and turns decisions into usable accounts and institutions.

**Independent Test**: Start from an Approved request and verify email delivery, link expiry behavior, PIN setup, and status transitions.

**Acceptance Scenarios**:

1. Given a request is Approved, When the registrant opens the activation email within 24 hours, Then they can set a six-digit numeric PIN (two matching fields) and the account becomes verified; the university flips to Active.
2. Given an activation link expired after 24 hours, When the registrant visits the link, Then they are offered a clear “Request a new activation link” flow.

---

### User Story 4 - Status-Aware Public Page (Priority: P2)

Returning registrants with an existing request see status-aware messaging instead of the form (Under Review, Approved with activation prompt, Rejected with resubmission option).

**Why this priority**: Reduces confusion and prevents duplicate submissions while guiding next steps.

**Independent Test**: Simulate returning visitor contexts and verify correct display for Submitted/In Review, Approved, and Rejected states.

**Acceptance Scenarios**:

1. Given a returning registrant with a Submitted or In Review request, When visiting the public page, Then the form is hidden and a message indicates the application is under review.
2. Given a returning registrant with an Approved request, When visiting the public page, Then a message indicates approval with a “Request a new activation link” action.
3. Given a returning registrant with a Rejected request, When visiting the public page, Then the rejection reason is shown with a “Register Again” action.

---

### User Story 5 - Dashboard Visibility and Auto-Refresh (Priority: P3)

Super Admins land on a dashboard with accurate totals and the latest pending requests and logs, auto-refreshing on a predictable cadence without manual reload.

**Why this priority**: Improves situational awareness and reduces manual refresh friction.

**Independent Test**: Seed sample data, verify inclusion rules for totals, and observe 15-second auto-refresh without page reload.

**Acceptance Scenarios**:

1. Given data changes server-side, When waiting at most one refresh interval, Then dashboard cards and tables reflect the latest counts and records.
2. Given long-running sessions, When auto-refresh occurs, Then sorting (newest-first) and empty-state behavior remain stable and readable.

---

### User Story 6 - User Management (Priority: P3)

Super Admins can list, filter, search, create, edit (non-sensitive fields), and archive users with a typed phrase confirmation; archived users are excluded from counts and default views and scheduled for removal after 30 days.

**Why this priority**: Ensures safe, auditable user lifecycle management aligned with business rules.

**Independent Test**: Operate entirely within the Users page to verify CRUD, archive confirmation, and count behaviors.

**Acceptance Scenarios**:

1. Given a user is archived after typing the exact phrase, When confirming, Then the status becomes Inactive, they are excluded from totals by rule, and a removal is scheduled for 30 days later.
2. Given role-specific tabs, When switching tabs and filtering, Then pagination and search persist as users navigate pages.

---

### User Story 7 - System Logs and Archival (Priority: P3)

Super Admins can browse, filter, search, and archive logs; logs capture all significant actions with actor, target, action, timestamp, and identifiers. Archived logs are hidden by default and permanently removed after 30 days.

**Why this priority**: Provides auditability and operational transparency.

**Independent Test**: Generate representative actions, verify corresponding log entries, and test archive/hide/show behaviors.

**Acceptance Scenarios**:

1. Given audited actions occur (submission, claim, expiration, unclaim, approve with reason, reject with reason, activation completion, user CRUD, ticket reply, notification send/failure), When viewing logs, Then entries are present with required fields and IDs.
2. Given a log is archived, When toggling the view to include archived, Then the entry is visible; otherwise hidden by default.

---

### User Story 8 - Tickets (Priority: P3)

Super Admins can view contact inquiries, reply by email from within the modal, and archive inquiries; replies are logged.

**Why this priority**: Centralizes support responses and keeps records consistent with audit policy.

**Independent Test**: Create a sample inquiry, reply via the modal, and verify that both the message and the log entry exist.

**Acceptance Scenarios**:

1. Given a new inquiry exists, When a Super Admin replies via the modal, Then the reply is stored, a “replied at” timestamp is displayed, and a log entry is written.
2. Given an inquiry, When archived, Then it is hidden by default and can be revealed via an archived toggle.

### Edge Cases

- Claim collision: Two Super Admins attempt to claim simultaneously; exactly one succeeds; the other sees a clear message.
- Claim expiry while view is open: Decision controls disable and the view shows Unclaimed with reclaim option and a notification to the former claimer.
- Approval attempt by non-claimer: Decision controls remain disabled with an explanation.
- Rejection with “Other”: Free-text reason is mandatory and stored with the record and email.
- Attachment validation: Unsupported types, per-file size >10MB, or total size >25MB are blocked before upload; partial failures are explained and recoverable.
- Status-aware public page: Returning registrants never see the blank form if they have a current request; expired activation links surface a “Request a new activation link” option.
- Pagination and filters: Navigating pages preserves filters and search; refresh does not discard filter state.
- User archive confirmation: Proceed button remains disabled until the exact phrase “Delete-NameOfUser-Confirm” is entered; mistyped phrases do not proceed.
- Soft-deletes and retention: Archived logs/users follow a 30-day permanent removal policy; counts exclude inactive users by rule.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST provide a public university registration form collecting university details, registrant details, and optional attachments with the specified file-type, per-file size, total size, and count limits.
- **FR-002**: The system MUST validate required fields and email format and block disallowed attachments prior to submission.
- **FR-003**: On successful submission, the system MUST create a registration request in Submitted status, show a confirmation screen, send a confirmation email to the registrant, notify Super Admins in-app, and write an audit log entry.
- **FR-004**: The Super Admin dashboard MUST display totals with the defined inclusion rules and show the 10 most recent pending requests and 10 most recent logs, refreshing automatically at a predictable interval without page reload.
- **FR-005**: The Requests workbench MUST allow claim/unclaim, show details (including attachments), and enable Approve/Reject only for the current claimer while the claim is active.
- **FR-006**: Claim ownership MUST auto-expire after 15 minutes of inactivity explicitly defined as the details modal being closed; upon expiry, the item returns to Unclaimed, decision controls disable, and the former claimer receives an in-app notification.
- **FR-007**: Approve MUST require selection of a predefined approval reason and MUST: (a) set the request to Approved, (b) record the reason, (c) create a pending university, (d) provision the first University Admin as Unverified, (e) send an activation email, (f) log the action, and (g) move the item to Completed.
- **FR-008**: Reject MUST require selection of a predefined rejection reason or “Other” with free text and MUST: (a) set the request to Rejected, (b) record the reason, (c) send a decision email including the reason and guidance to resubmit, (d) log the action, and (e) move the item to Completed.
- **FR-009**: If a registrant resubmits after rejection, the new submission MUST be linked to the original request, and this link MUST be visible in the UI to Super Admins.
- **FR-010**: The public page MUST be status-aware for returning registrants and display appropriate messaging/actions for Submitted/In Review, Approved (with “Request a new activation link”), and Rejected (with “Register Again”).
- **FR-011**: Activation links MUST expire after 24 hours; visiting an expired link MUST offer a path to request a new activation link.
- **FR-012**: Activation MUST require setting a six-digit numeric PIN with two matching fields; on success, the account becomes Verified and the university switches from Pending to Active.
- **FR-013**: The Users page MUST support listing, filtering, searching, creating, editing (non-sensitive fields), and archiving with a typed-phrase confirmation; archived users are excluded from totals and default lists and scheduled for permanent removal after 30 days.
- **FR-014**: The System Logs page MUST list auditable events with actor, target, action, timestamp, and identifiers; archiving a log hides it by default and schedules permanent removal after 30 days; a toggle reveals archived logs.
- **FR-015**: The Tickets page MUST list inquiries, allow reply within a modal (persist reply and show “replied at”), and support soft-archive.
- **FR-016**: Dashboard tables MUST refresh approximately every 15 seconds; workbench pages MUST refresh approximately every 30 seconds when idle and apply immediate local updates after actions.
- **FR-017**: Empty states MUST present friendly, actionable guidance describing next steps for each page.
- **FR-018**: All significant actions (submission, claim, expiration, unclaim, approve/reject with reasons, activation completion, user CRUD, ticket reply, notification send/failure) MUST be logged and discoverable in System Logs.
- **FR-019**: Decision reason lists MUST be static and non-editable by end users; selecting “Other” MUST reveal a mandatory free-text input.
- **FR-020**: Attachment visibility MUST be restricted to Super Admins within the request details context; attachments MUST remain associated with the request for audit.

- **FR-021**: On approval or rejection, Super Admins MUST receive an in-app notification confirming the outcome.
- **FR-022**: On claim and unclaim, the claimer MUST receive an in-app confirmation; all Super Admins MUST see the current claimed/unclaimed state immediately.
- **FR-023**: The Requests workbench MUST support filters (university name, acronym, request/decision date windows) and search (university name, acronym, registrant name, registrant email, request ID); pagination MUST preserve filters and search across page navigation.
- **FR-024**: The System Logs page MUST support filters (university acronym, action type, time windows) and search across visible columns; archived entries remain hidden by default with a toggle to include them.
- **FR-025**: The Requests workbench MUST provide tabs for Pending (submitted), In-Review (claimed), and Completed (approved or rejected).
- **FR-026**: Default page size MUST be approximately 25 rows on desktop; approximately 15 on tablets; approximately 10 on phones; tables MUST switch to a stacked-cell layout on narrow screens to avoid horizontal scrolling.
- **FR-027**: Submission confirmation email MUST include the two-business-day review expectation, the university name, and the request ID.
- **FR-028**: Decision emails (approval/rejection) MUST include the selected or custom reason, the university name, and the request ID.
- **FR-029**: After activation (PIN set), the user MUST be guided to the appropriate signed-in experience for their role.
- **FR-030**: Reassign MUST NOT be supported; only the claimer may unclaim; only the claimer may approve or reject.
- **FR-031**: If an email send fails, the actor MUST be informed non-blockingly with guidance to retry; the failure MUST be logged.
- **FR-032**: If a request is Rejected, the public status-aware page MUST display the rejection reason and provide a “Register Again” action that re-enables the form for resubmission.

### Key Entities *(include if feature involves data)*

- **University Registration Request**: Represents an external university’s request to join. Attributes: request ID, university details (name, acronym, website/domain, address, country/region), registrant details (first name, last name, role, work email, phone), attachments (type, size, count), status (Submitted, In Review, Approved, Rejected), claimed by (user ref), claim state/timestamp, decision reason (predefined or custom), decision date, resubmission link to prior request when applicable.
- **University**: Represents an institution. Attributes: university ID, name, acronym, status (Pending, Active), created/updated timestamps; becomes Active upon first admin activation completion.
- **User**: Represents platform users including roles (Student, Faculty, Department Head, University Admin, Super Admin) and statuses (Active, Unverified, Locked, Inactive). Supports archive (soft-delete) with 30-day removal policy; excluded from totals when Inactive.
- **Audit Log Entry**: Immutable record of significant actions with actor, target, action, timestamp, identifiers (e.g., request ID, university acronym, user ID), and outcome (including notification send failures).
- **Attachment**: File associated with a registration request. Attributes: filename, type (PDF/PNG/JPEG), size, upload time, and link to the parent request.
- **Ticket (Inquiry)**: Message submitted via contact form. Attributes: ID, name, email, message, replied-at timestamp, archived state.
- **Activation Invitation**: Represents a time-bound activation for the first University Admin. Attributes: invite ID, recipient email, issued-at, expires-at (24h), consumed-at; status indicates expired or completed.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A new submission appears on the dashboard and in the Pending tab within one refresh interval (<= 15 seconds for dashboard, <= 30 seconds for workbench) without manual reload.
- **SC-002**: In claim collisions, only one claim succeeds; the losing attempt receives a clear message 100% of the time under test.
- **SC-003**: Claims left inactive (details modal closed) auto-expire precisely at 15 minutes (±1 minute), disable decision controls in open views, and notify former claimers.
- **SC-004**: 95% of activation emails are delivered within 2 minutes; activation links expire after 24 hours and offer a “Resend Link” path on expiry.
- **SC-005**: 95% of registrants can complete activation (PIN creation) in under 2 minutes with no errors when using valid inputs.
- **SC-006**: Dashboard totals match independently verified counts given inclusion rules across test datasets (0% discrepancy tolerated in tests).
- **SC-007**: 100% of significant actions listed are present in System Logs with required identifiers and correct attribution.
- **SC-008**: Archive operations hide items from default views immediately and schedule permanent removal at 30 days; archived users are excluded from totals.
- **SC-009**: File validation blocks 100% of disallowed attachment types and sizes; supports up to 5 files, 10MB per file, combined <= 25MB.
- **SC-010**: Status-aware public page routes 100% of returning registrants to the correct state view (Under Review, Approved with resend, Rejected with resubmit) based on their current request.
 - **SC-011**: Super Admins see in‑app notifications for submission, claim, claim expiry, unclaim, approval, and rejection within one refresh interval (perceived real‑time, achieved via predictable refresh/polling) without manual reload.

## Assumptions & Dependencies

- Assumption: The public page can identify returning registrants via a session/cookie or equivalent user context established at submission.
- Assumption: “30 days” refers to calendar days for permanent removal of archived logs and users.
- Assumption: Approval provisions exactly one initial University Admin (the registrant) for activation; further admins are out of scope for this feature.
- Assumption: Email content uses concise, brand-aligned templates; copy review is handled outside of this spec.
- Dependency: Existing authentication shell, role-based routing, and Super Admin role gating are already in place.
- Scope Note: Minimal in-app notifications (V1) are implemented within this feature and MUST function for key events (submission, claim, claim expiry, unclaim, approval, rejection). This serves as the project’s starting point for in‑app notifications; advanced notification features (e.g., inbox, preferences, batching) are out of scope for now.
- Dependency: Outbound email capability exists to deliver confirmation, decision, and activation emails.
- Dependency: An audit logging facility exists to persist required action records.
- Dependency: A scheduled cleanup process exists (or will be operated) to permanently remove archived logs/users after 30 days.
