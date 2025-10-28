# Feature Specification: Authenticated Shell Foundation

**Feature Branch**: `004-auth-shell-foundation`  
**Created**: 2025-10-28  
**Status**: Draft  
**Input**: User description: "Deliver a shared, reusable authenticated shell with a persistent left side panel, role-aware navigation bound to existing routes (with placeholders where needed), a fully working Manage Profile (name/username edits, password change with re-auth, profile image upload constraints, email-change verification), a theme switcher with account-level persistence and local fallback, an in-shell notifications overlay with a benign empty state, and a Contact Us path that prefills known fields and reliably returns users to their dashboard. All analytics/evaluations/reports remain out of scope."

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Land in the authenticated shell by role (Priority: P1)

All authenticated users land on a role-appropriate Dashboard rendered inside a single application shell. The public-site navbar and footer never render inside the shell.

**Why this priority**: Establishes the shared foundation and guarantees consistency across all authenticated areas.

**Independent Test**: Log in with a user for each role and verify the shell appears, the left panel is expanded by default, and the correct Dashboard loads.

**Acceptance Scenarios**:

1. Given a valid session, When visiting any authenticated route, Then the shell renders with a left side panel and the public navbar/footer are absent.
2. Given a user role (student/faculty/department head/university admin/super admin), When authenticated, Then the user lands on the correct role-appropriate Dashboard.

---

### User Story 2 - Role-aware navigation and routing (Priority: P1)

Users see a role-specific navigation menu in the side panel. Every item navigates to an existing page or a standard placeholder. Unknown or unauthorized routes send users to their Dashboard with a plain-language explanation.

**Why this priority**: Prevents route drift and ensures all destinations are reachable for validation and early RBAC checks.

**Independent Test**: For each role, click through all listed menu items and confirm successful navigation; attempt to visit an unauthorized route and confirm redirection to Dashboard with explanation.

**Acceptance Scenarios**:

1. Given a faculty member, When selecting “Evaluation Insights”, Then the route resolves to the existing page or a standard placeholder with correct title and copy.
2. Given a student, When visiting a university-admin-only route, Then the system redirects to the student Dashboard and shows a short non-technical explanation.

---

### User Story 3 - Manage Profile is fully functional (Priority: P1)

From the panel header, users reach Manage Profile to edit display name and username, change password with validation and re-authentication, upload/replace a profile image under constraints, and request an email change that completes after verification; pending state is clearly indicated.

**Why this priority**: Delivers immediate self-service value and reduces support burden.

**Independent Test**: Update each field type independently and verify validations; attempt oversized/invalid images; initiate email change and verify pending + completion flow; verify sensitive actions require re-authentication.

**Acceptance Scenarios**:

1. Given no profile image, When opening the shell, Then a safe default avatar is displayed.
2. Given a new PNG ≤ 5 MB, When uploading a 1024×1024 image, Then it saves and renders crisply; images > 5 MB are rejected with helpful guidance; files > 2 MB warn about compression.
3. Given an email change request, When the user confirms via verification, Then the account email updates; until then, the current email remains active and the UI shows “pending verification”.

---

### User Story 4 - Theme switcher with persistence and fallback (Priority: P2)

Users toggle light/dark theme in the shell. The change applies instantly across shell and content and persists with the account; if account sync is unavailable, a local fallback applies and reconciles later.

**Why this priority**: Ensures a consistent, personalized experience across devices while tolerating connectivity issues.

**Independent Test**: Toggle theme and reload; verify persistence across routes and sessions; simulate offline mode and confirm local persistence, then reconciliation.

**Acceptance Scenarios**:

1. Given a user toggles theme, When navigating to any authenticated page, Then the selected theme remains applied.
2. Given temporary backend unavailability, When toggling theme, Then the theme still applies locally and later syncs to the account.

---

### User Story 5 - Notifications overlay anchor (Priority: P2)

Notifications are accessible from two places inside the shell: (1) the account footer dropdown (options: Account, Notifications, Log out) and (2) a bell icon at the upper‑right of the main content header. Clicking either opens the same in‑shell overlay with a clear title and a “No notifications yet” empty state. No data is fetched or stored in this phase.

**Why this priority**: Establishes a stable UI anchor for future notifications without backend coupling.

**Independent Test**: Open and close the overlay from both the account footer dropdown and the top‑right bell; confirm no navigation occurs and the current page state is preserved.

**Acceptance Scenarios**:

1. Given any authenticated page, When selecting Notifications from the account footer dropdown, Then an overlay opens in place with the benign empty state.
2. Given any authenticated page, When clicking the top‑right bell, Then the same overlay opens in place with the benign empty state.
3. Given the overlay is open from either trigger, When closing it, Then the user returns to the same page state with no route changes.

---

### User Story 6 - Contact Us round-trip (Priority: P2)

From within the shell, Contact Us opens the existing public contact page in place, prefilling name and email for authenticated users and providing an obvious “Back to Dashboard.” After submit or cancel, users return to their Dashboard without re-authentication.

**Why this priority**: Provides a clear help path while keeping users anchored in their workflow.

**Independent Test**: Open Contact Us from each applicable role, confirm prefilled fields, submit/cancel, and verify a return to the role Dashboard. Confirm the item is hidden for super admins.

**Acceptance Scenarios**:

1. Given a department head, When opening Contact Us from the shell, Then the form shows name and email prefilled and includes a clear Back to Dashboard.
2. Given a super admin, When viewing the side panel, Then Contact Us is not present; Tickets remains available elsewhere.

---

### User Story 7 - Collapsible panel and admin groups remember state (Priority: P3)

The side panel is expanded by default, collapsible to a narrow rail with icons and compact avatar, and never fully disappears. Admin expandable groups remember last open/closed state per user.

**Why this priority**: Preserves clarity while saving space and avoiding rediscovery costs.

**Independent Test**: Collapse/expand and reload; verify state persists. Toggle admin groups and reload; verify group state persists per user.

**Acceptance Scenarios**:

1. Given the panel is collapsed, When reloading the page, Then it remains collapsed with the current route clearly indicated via icon highlight and tooltip on hover/focus.
2. Given an admin, When toggling expandable groups and reloading, Then the last open/closed state is preserved per user.

### Edge Cases

-   Missing profile image shows a safe default avatar everywhere the header/profile block renders.
-   Image uploads: files > 5 MB are blocked with helpful guidance; 2–5 MB trigger a soft warning; non-PNG/JPEG are rejected with clear, non-technical messages.
-   Email change remains pending until verification completes; users retain current email during pending state and can resend/cancel; re-auth required for sensitive actions.
-   Side panel collapsed state and theme preference persist per account; if persistence service is temporarily unavailable, local fallback is used and reconciled later.
-   Expandable admin groups remember last state per user across sessions.
-   Contact Us excludes super admins; for other roles, submissions are visible only to super admins within Tickets; university admins do not see these.
-   Attempting an unauthorized route shows a short explanation and routes to the user’s Dashboard.
-   Collapsing the panel maintains current route indication via icon highlight; hovering/focusing reveals a tooltip; selecting an item does not cause unexpected panel scroll jumps.

## Requirements _(mandatory)_

### Functional Requirements

-   **FR-001**: All authenticated pages MUST render inside one application shell with a left side panel and main content area; the public-site navbar and footer MUST NOT render within the shell.
-   **FR-002**: The side panel MUST be expanded by default, be collapsible to a narrow rail that shows clear icons and a compact avatar, and MUST never fully disappear.
-   **FR-003**: The side panel collapsed/expanded state MUST persist per account and restore on subsequent visits and devices; if account sync is unavailable, a local fallback MUST be used and reconciled later.
-   **FR-004**: The panel header MUST surface the branded dashboard entry point. The account footer block MUST show the user’s circular avatar (or default), full name, and school ID with a dropdown for Account/Notifications/Log out. The active role label MUST appear in the main dashboard header just below the page title so it remains visible even when the sidebar is collapsed.
-   **FR-005**: Navigation content MUST be role-aware per the enumerated menus and MUST bind labels to existing route names via a centralized role-to-menu configuration; destinations without pages MUST render a standard placeholder.
-   **FR-006**: Unknown or unauthorized routes MUST send the user to their Dashboard and show a short, plain-language explanation.
-   **FR-007**: University admin navigation groups (“Evaluation Results”, “Evaluation Management”) MUST be expandable/collapsible and remember last open/closed state per user.
-   **FR-008**: When the panel is collapsed, the current route MUST remain visibly indicated via icon highlight and a tooltip on hover/focus.
-   **FR-009**: Selecting a menu item MUST update content without unexpected side panel scroll jumps.
-   **FR-010**: Manage Profile MUST allow editing display name and username with inline validation and save confirmation.
-   **FR-011**: Manage Profile MUST allow password change that requires re-authentication and enforces password policy; re-auth MUST be scoped to sensitive actions only.
-   **FR-012**: Manage Profile MUST allow updating email via an out-of-band verification flow; the new email MUST only take effect after verification; until then, the current email remains active and the UI shows a clear “pending verification” state.
-   **FR-013**: Manage Profile MUST support profile image upload/replacement with constraints: PNG or JPEG only; recommended 1024×1024 source (accept down to 512×512); maximum file size 5 MB; files > 2 MB trigger a soft warning suggesting compression.
-   **FR-014**: A safe default avatar MUST be displayed if no profile image exists.
-   **FR-015**: The theme switcher in the side panel MUST toggle light/dark instantly across the shell and content and MUST persist per account; if account persistence is unavailable, a local fallback MUST apply and reconcile when possible.
-   **FR-016**: The account footer dropdown MUST include three options in this order: Account, Notifications, Log out. Selecting Notifications MUST open an in‑shell overlay titled “Notifications” with a benign “No notifications yet” state and MUST NOT perform backend calls in this phase; closing MUST restore the prior page state without navigation. A second trigger — a bell icon placed at the upper‑right of the main content header — MUST open the same overlay without navigation.
-   **FR-017**: The Contact Us control (for all roles except super admin) MUST open the existing public contact page in place, prefill name and email for authenticated users, include an obvious “Back to Dashboard,” and reliably return to the Dashboard after submit or cancel while preserving the session.
-   **FR-018**: Submissions from authenticated users MUST be visible only to super admins within Tickets; university admins MUST NOT see these submissions in this phase.
-   **FR-019**: A Log out control MUST be present at the bottom of the panel and MUST reuse existing sign-out behavior to end the session and return the user to the login screen.
-   **FR-020**: Role-specific menus MUST include exactly the following items and order by role (with Contact Us hidden for super admin):
    -   Student: Dashboard; Evaluation History; Contact Us; Log out.
    -   Faculty: Dashboard; Evaluation Insights; Performance Trends; AI Suggestions; Reports Center; Contact Us; Log out.
    -   Department Head: Dashboard; Evaluate Faculty; Evaluation History; Evaluation Insights; Performance Trends; AI Suggestions; Reports Center; Contact Us; Log out.
    -   University Admin: Dashboard; Evaluation Results (group: Evaluation Insights, Performance Trends, AI Suggestions, Reports Center); Evaluation Management (group: Evaluation Form, Evaluation Assignment, Flagged Evaluations); University Setup; Registration Management (tokens); Contact Us; Log out.
    -   Super Admin: Dashboard; University Registration Requests; User Management; System Logs; Tickets; Log out.
-   **FR-021**: Placeholder pages MUST render a standard empty state with correct page title, a one-sentence non-technical description of future content, and a brief “coming soon” note; placeholders MUST respect theme tokens and global spacing/typography.
-   **FR-022**: All authenticated routes MUST require a valid session and correct role; attempts to access unauthorized pages MUST redirect to Dashboard with a short explanation.
-   **FR-023**: The role-to-menu configuration MUST target the role dashboard route at `/$role/dashboard` and select destinations via an explicit `view` search parameter without introducing new route paths. Allowed values are enumerated under “Role Menu → Route Bindings (no new paths)”.
-   **FR-024**: Contact Us MUST reuse the existing public Contact component rendered inside the authenticated shell; the route remains on `dashboardRoleRoute` with `view=contact` (no navigation to `/contact`), the public header/footer do not render, and a Back to Dashboard affordance is present. Super admins do not see Contact Us.

#### Role Menu → Route Bindings (no new paths)

All items below bind to the same route: the role dashboard route at `/$role/dashboard` with a `view` search parameter. No new route paths are introduced in this phase. Placeholders are rendered for views that do not yet have pages. The header profile block routes to `?view=profile`. Notifications is not a route; it opens an overlay via the account footer dropdown or the top‑right bell.

-   Student

    -   Dashboard → `?view=home`
    -   Evaluation History → `?view=evaluation-history`
    -   Contact Us → `?view=contact`
    -   Log out → action (reuses existing sign-out flow)
  - Panel header (Manage Profile) → `?view=profile`

-   Faculty

    -   Dashboard → `?view=home`
    -   Evaluation Insights → `?view=insights`
    -   Performance Trends → `?view=performance-trends`
    -   AI Suggestions → `?view=ai-suggestions`
    -   Reports Center → `?view=reports-center`
    -   Contact Us → `?view=contact`
    -   Log out → action
  - Panel header (Manage Profile) → `?view=profile`

-   Department Head

    -   Dashboard → `?view=home`
    -   Evaluate Faculty → `?view=evaluate-faculty`
    -   Evaluation History → `?view=evaluation-history`
    -   Evaluation Insights → `?view=insights`
    -   Performance Trends → `?view=performance-trends`
    -   AI Suggestions → `?view=ai-suggestions`
    -   Reports Center → `?view=reports-center`
    -   Contact Us → `?view=contact`
    -   Log out → action

-   University Admin

    -   Dashboard → `?view=home`
    -   Evaluation Results
        -   Evaluation Insights → `?view=insights`
        -   Performance Trends → `?view=performance-trends`
        -   AI Suggestions → `?view=ai-suggestions`
        -   Reports Center → `?view=reports-center`
    -   Evaluation Management
        -   Evaluation Form → `?view=evaluation-form`
        -   Evaluation Assignment → `?view=evaluation-assignment`
        -   Flagged Evaluations → `?view=flagged-evaluations`
    -   University Setup → `?view=university-setup`
    -   Registration Management (tokens) → `?view=registration-management`
    -   Contact Us → `?view=contact`
    -   Log out → action

-   Super Admin
    -   Dashboard → `?view=home`
    -   University Registration Requests → `?view=university-registration-requests`
    -   User Management → `?view=user-management`
    -   System Logs → `?view=system-logs`
    -   Tickets → `?view=tickets`
    -   Log out → action

### Key Entities _(include if feature involves data)_

-   **User Account**: Carries identity, role, school ID; owns preferences such as theme and side panel state; links to profile fields (display name, username, email) and profile image.
-   **Profile Image**: User-uploaded avatar constrained to PNG/JPEG; recommended 1024×1024 source; 5 MB cap; default avatar when absent.
-   **Email Change Verification**: A verification token/process used to confirm new email before it replaces the current one; exposes “pending verification” state to the UI.
-   **Navigation Configuration**: Centralized mapping of role → ordered menu labels → existing route names; drives the side panel content and routing.
-   **Return Path**: A preserved path/state that enables Contact Us round-trip back to the user’s Dashboard after submit or cancel.

## Success Criteria _(mandatory)_

### Measurable Outcomes

-   **SC-001**: After login, 100% of users land on a role-appropriate Dashboard inside the authenticated shell with no public navbar/footer present.
-   **SC-002**: For each role, 100% of listed navigation items route successfully to an existing page or a standard placeholder with correct title and copy.
-   **SC-003**: Side panel collapsed/expanded state persists across reloads and devices for 95% of tests; current route remains visibly indicated in collapsed mode.
-   **SC-004**: Manage Profile supports all flows: edit name/username, password change with re-auth and policy validation, profile image upload within constraints, and email change with a clear pending state and successful verification; each flow succeeds end-to-end in ≥ 95% of attempts in test runs.
-   **SC-005**: Theme toggle applies within 100 ms across shell and content and persists with the account across reloads/devices; during simulated backend unavailability, local fallback keeps the theme consistent and later reconciles.
-   **SC-006**: Notifications overlay opens/closes from both triggers (account footer dropdown and top‑right bell) without navigation and shows the benign empty state in 100% of interactions.
-   **SC-007**: Contact Us from the shell prefills name/email for authenticated users and reliably returns to the Dashboard after submit or cancel with no re-authentication required in 100% of tests (for roles where it is present).
-   **SC-008**: RBAC prevents cross-role access; unauthorized or unknown routes consistently redirect to Dashboard with a short explanation in 100% of attempts.
-   **SC-009**: In quick usability checks, ≥ 90% of first-time users find Manage Profile, Contact Us (where applicable), and Log out within 10 seconds without instructions and correctly understand placeholder pages.

## Assumptions & Dependencies

-   Existing authentication, session, and RBAC guard are in place from prior work; this phase relies on them for route protection and role routing.
-   Existing route names already defined in the repository will be used; no renaming or relocation of routes occurs in this phase. Placeholders will be added only where pages are missing.
-   A reusable email-verification capability exists (from previous milestone) to support email-change verification and exposes a “pending verification” state to the UI.
-   Theme tokens and global spacing/typography from the public site are available and reused within the authenticated shell for visual continuity.
-   Account-level preference persistence is available for theme and panel state; if temporarily unavailable, local device fallback is permitted with reconciliation when possible.
-   Contact Us already exists as a public page. This phase adds an in-shell path that prefills known fields and reliably returns to Dashboard; visibility of submissions is restricted to super admins via Tickets.
