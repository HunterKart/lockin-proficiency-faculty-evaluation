# QA Risk Checklist: Smooth Refresh + Auth Re-entry Updates

## Why this file exists
This change set updates how list pages show loading states and how the app handles remembered sessions on page reopen. The items below are the places most likely to break and should be checked first.

## Highest-priority areas to test

### 1) Authenticated reopen and redirect flow
- Page/module: App shell and route landing behavior
- Main risk:
  - Brief public header/footer or landing content appears before dashboard redirect.
  - Users may get stuck on a placeholder if session check fails.
- Test quickly:
  - Log in, close tab, reopen app at `/`.
  - Log in with "Remember me", close browser, reopen app.
  - Repeat using an elevated role (University Admin / Super Admin): login -> PIN verify -> close browser -> reopen app.
  - Confirm it lands in the correct dashboard without showing public CTA links first.
  - Confirm unauthenticated users still see the public home page normally.
  - Confirm elevated roles with remembered sessions are not asked for PIN again on reopen while the session is still valid.

### 2) Public-to-dashboard transition while authenticated
- Page/module: Shell transition handling
- Main risk:
  - Public shell visibility during dashboard route transition may regress.
- Test quickly:
  - While authenticated, move from a public page (like `/contact`) to dashboard.
  - Confirm no public header/footer flash appears during transition.

### 3) Access Codes list (University Admin)
- Page/module: Registration Management -> Access Codes
- Main risk:
  - Filter/pagination behavior may show incorrect loading states.
  - Updating indicator may appear too early/late.
- Test quickly:
  - Change role/status filters and page size repeatedly.
  - Confirm table rows stay visible during refresh.
  - Confirm subtle `Updating...` appears only during slower refreshes.
  - Confirm initial load uses skeleton placeholders.

### 4) Registration Requests workbench (Super Admin)
- Page/module: Super Admin registration requests list
- Main risk:
  - Empty/loading/list switching behavior may regress.
  - Pagination feedback may not update correctly.
- Test quickly:
  - Switch status filters and pagination.
  - Confirm no disruptive full-content blink during refetch.
  - Confirm initial load skeleton and delayed `Updating...` behavior.

### 5) Evaluation Templates list
- Page/module: Evaluation Form templates page
- Main risk:
  - Initial load and filter refresh behavior may regress.
  - Legacy filter cleanup behavior could conflict with list rendering.
- Test quickly:
  - Open templates page with and without old URL params.
  - Change filters/search/page size.
  - Confirm first-load skeleton and delayed `Updating...` indicator.

### 6) Assignment page paginated tables
- Page/module: Assignment page (periods table + school year manager table)
- Main risk:
  - New skeleton/loading states may affect table visibility and actions.
  - Pagination refresh indicator may not sync with fetching.
- Test quickly:
  - Open Assignment page and verify periods section initial loading.
  - Open school year manager and verify initial loading and pagination updates.
  - Confirm `Updating...` appears during slower fetches only.

## Shared component risk

### 7) Shared pagination component
- Component: `TablePagination`
- Main risk:
  - New `isUpdating` UI may affect spacing or accessibility in all consuming pages.
- Test quickly:
  - Check all paginated lists for layout shifts.
  - Validate keyboard and screen reader behavior around the status text.

## Session marker storage behavior

### 8) Local storage session hinting
- Module: auth cache helper
- Main risk:
  - Stale marker could keep placeholder logic active unexpectedly.
- Test quickly:
  - Login -> confirm reopen flow works.
  - Logout -> revisit `/` and confirm normal public home shows.
  - Remembered-session-ended case should not trap users in a loading placeholder.
  - Remembered-session-ended case should redirect to `/login` and show a toast + inline banner: `Your session has ended. Please sign in again.`

## Email dispatch regression checks

### 9) Manual signup OTP email dispatch (RQ-backed)
- Page/module: Public manual signup email verification flow
- Main risk:
  - OTP resend/create-account appears successful even when email enqueue fails.
  - UI copy implies delivery is guaranteed.
- Test quickly:
  - Create a pending manual signup account and verify OTP email is received.
  - Use `Resend Code` and confirm the success text does not claim the email was "queued".
  - Simulate worker/queue outage (or stop worker) and confirm the flow shows a visible failure message instead of silent success.
  - Check `make logs-worker` and `/api/v1/admin/email/health` to determine whether the failure is enqueue, worker, or SMTP related.

## Suggested smoke-test order for QA handoff
1. Auth reopen flow (`/` with remembered session).
2. Logout and unauthenticated `/` behavior.
3. Access Codes filters + pagination.
4. Super Admin requests filters + pagination.
5. Templates filters + pagination.
6. Assignment periods + school years tables.
7. Quick pass on other pages using shared pagination.
8. Manual signup OTP create/resend delivery + failure visibility.
