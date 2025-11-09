# Plan — Further Adjustments for Public University Registration

This document presents a detailed, self‑contained action and implementation plan for the fixes and enhancements requested in docs/feature-specs-temp/further-adjustments-on-university-registrations.md. It focuses on the public multi‑step university registration flow at `/signup/register-university`, addressing and reflecting your confirmed decisions:

-   Issue 1: Replace the current post‑submission behavior with a modal confirmation experience that shows the Request ID, communicates the review ETA (“within two to three business days”), blocks immediate re‑submission attempts, and performs an automatic five‑second redirect to the landing page, with an immediate “Go to Home now” option.
-   Issue 2: Prevent duplicate submissions by guests who already have a pending registration request, with a clear informational page (including Request ID and ETA) and a simple way back to the landing page. Use strict initial client‑side gating (with one retry + jitter and graceful fallback) and robust server‑side checks (cookie + email‑based soft duplicate detection).

The plan includes acceptance criteria and a granular, trackable task list to enable step‑by‑step execution and handover.

## Scope and Goals

-   Scope: Public registration route (`frontend/src/routes/public/signup/register-university.tsx`), public registration backend endpoint(s) (`backend/app/api/v1/endpoints/public_university_registration.py`), and registration intake service (`backend/app/services/registration/intake.py`).
-   Out of scope: Admin triage tooling and internal workflows for request processing (unless required for status checks), authentication flows, and unrelated UI polish.
-   High‑level goals:
    -   Deliver a modal‑based, accessible confirmation experience immediately after submission.
    -   Enforce a duplicate‑submission block for guests with a pending request; allow normal access once resolved.
    -   Keep error handling and copy aligned with helpful‑standards and project conventions.

## Current Behavior (Summary)

-   Frontend: After successful submission, the wizard resets to step 1 and renders an inline summary below the form. No gating logic prevents re‑access to the form for guests with a pending submission.
-   Backend: On submission, returns `{ requestId, status, reviewEta }` and sets an HttpOnly `registration_request_token` cookie for public lookup. No status endpoint exists. No server‑side guard for duplicate submissions by cookie.

## Proposed Changes (Narrative)

### A. Modal Confirmation + Auto‑Redirect (Frontend)

After a successful submission, show a modal dialog (shadcn/ui Dialog) instead of resetting the wizard and rendering an inline banner. The modal must display and behave as follows:

-   Thank‑you message and the specific Request ID.
-   Statement of review ETA: “within two to three business days”.
-   A clear note: while the current request is pending, a new university registration cannot be submitted.
-   A visible progress indicator tied to a five‑second countdown (based on the shadcn/ui `Progress` component), after which the app redirects to the landing page (`/`).
-   Provide a primary “Go to Home now” button to navigate immediately to `/` and cancel the countdown.

Accessibility and UX:

-   Use shadcn/ui Dialog for focus trapping and screen reader semantics. Disable ESC, click‑outside, and remove the close icon.
-   Use shadcn/ui `Progress` for the countdown with `aria-valuenow`, `aria-valuemin`, and `aria-valuemax`; update value discretely to respect `prefers-reduced-motion`.
-   Announce countdown text within an `aria-live="polite"` region; set initial focus into the dialog.

Implementation notes:

-   Keep `setResult({ requestId, reviewEta })` for modal content but do not reset the wizard or show the inline summary block.
-   Start the countdown in a `useEffect` when `result` appears; navigate to `publicPaths.home` once elapsed.

### B. Public Status Check Endpoint (Backend) + Cookie Lifecycle

Introduce `GET /api/v1/public/university-registration/status` that inspects the HttpOnly `registration_request_token` cookie and reports whether a guest is allowed to access the registration form.

Response shape (always 200 on success):

-   `{ allowed: boolean, requestId: number | null, status: string | null }`

Behavior:

-   If no cookie: `{ allowed: true, requestId: null, status: null }`.
-   If cookie maps to a pending request (`submitted` or `in_review`): `{ allowed: false, requestId, status }`.
-   If cookie maps to a resolved request (`approved` or `rejected`) or is stale: `{ allowed: true, requestId, status }` and the endpoint clears the cookie (mirror original attributes: `path=/`, `SameSite=Lax`, `Secure` when applicable) to prevent future false blocks.

Error handling:

-   Use simple 200 responses for expected cases; avoid leaking PII. Align with `helpful-standards/error-handling-guidelines.md` for structure if/when returning errors.
-   Apply a static per‑route rate limit via the existing limiter (e.g., 60 requests/min/IP) to prevent abuse.

### C. Duplicate Submission Guard on POST (Backend)

Harden the submission endpoint (`POST /api/v1/public/university-registration`) by rejecting a new submission when the cookie indicates an existing pending request.

-   If cookie‑based duplicate detected: return `409` with `{ error: { code: 'DUPLICATE_PENDING', message: 'You already have a pending university registration.' }, requestId }`.
-   Additionally, perform a case‑insensitive lookup for any pending request with the same `registrant_email`. If found, also return `409 DUPLICATE_PENDING` with a neutral message.
-   If no cookie or the referenced request is resolved and no pending email duplicate exists: accept the new submission (current behavior), set/refresh the cookie.

### D. Route‑Level Gating (Frontend)

Gate the wizard route based on the status endpoint:

-   On mount, call `GET /api/v1/public/university-registration/status` via `useQuery` and do not render an active wizard until the status resolves once.
-   If the call errors, immediately retry once with a small jitter. If it still fails, render the wizard (graceful degradation) and show a subtle inline note that status could not be confirmed; rely on server‑side 409 as a backstop.
-   If `{ allowed: false }`, show a blocking page (read‑only) that includes the Request ID and the “within two to three business days” ETA, explains that they cannot submit while pending, and provides a single primary “Understood” button that navigates to `/`.
-   If `{ allowed: true }`, render the wizard normally.
-   Ensure only eligible users (i.e., those with a pending request indicated by the status endpoint) see the blocking page; avoid blocking users without any prior submission.
-   Announce the blocking state via `aria-live="polite"` and place focus on the page heading when it renders.

### E. Copy Alignment

-   Update review ETA wording to “within two to three business days” consistently:
    -   Backend JSON response content in `public_university_registration.py`.
    -   Registration confirmation email call site in `registration/intake.py`. The HTML template already interpolates `{review_eta}`.
    -   Confirmation modal body text (frontend).
    -   Blocking page body text (frontend).

### F. Tests and QA

Add coverage for both issues on frontend and backend:

-   Backend tests (pytest + httpx.ASGITransport):
    -   `GET /status`: no cookie (allowed), pending cookie (blocked), resolved cookie (allowed + cookie cleared), and stale token (allowed + cookie cleared).
    -   `POST /university-registration`: with pending cookie → `409` DUPLICATE_PENDING; duplicate by registrant_email without cookie → `409` DUPLICATE_PENDING; without cookie and no email duplicate or resolved → `201` success.
    -   Resubmission chain: `latest_child_request_id` traversal follows to last child; loop guard prevents cycles.
    -   Optional: rate‑limit behavior sanity check if you have patterns; otherwise skip.
-   Frontend tests (Vitest + Testing Library + MSW):
    -   Submission shows the modal with exact copy + Request ID and uses shadcn/ui Progress; five‑second redirect to `/` using fake timers; inline summary is not present.
    -   “Go to Home now” button immediately navigates to `/` and cancels countdown.
    -   Route gating: blocked page appears when `{ allowed: false }`, includes Request ID and ETA, and “Understood” navigates to `/`.
    -   Initial gating: wizard is not active until status resolves; on error, one retry with jitter; on repeated failure, wizard renders with a subtle status‑unavailable note.
    -   Accessibility: modal has focus trap and `aria-live` for countdown; blocking page announces via `aria-live` and focuses heading.

## Acceptance Criteria

### Issue 1 — Post‑Submission Modal + Redirect

-   After a successful submission:
    -   A non‑dismissible modal opens immediately with text:
        -   “Thank you for submitting your registration. Your registration is linked to Request ID #<id> and is on our review queue. Expect an update within two to three business days.”
        -   “We’ll email you as soon as a decision is made. For the time being, you are not permitted to submit another university registration because you have a pending request.”
    -   The modal includes:
        -   A visible shadcn/ui Progress indicator tied to a five‑second countdown (with `aria-live` announcement) and
        -   A “Go to Home now” button that immediately navigates to `/`.
    -   After five seconds, the app navigates to `/` automatically.
    -   The inline summary block is not shown and the wizard does not visibly reset to Step 1.

### Issue 2 — Prevent Duplicate Submissions

-   A guest with a pending request who visits `/signup/register-university`:
    -   Sees an informational blocking page instead of the form.
    -   The page shows the specific Request ID and the “within two to three business days” ETA, clearly stating they cannot submit another while pending.
    -   Includes an “Understood” button that navigates to `/`.
-   A guest without a cookie or with a resolved request:
    -   Reaches the wizard normally and can submit as usual.
-   Backend:
    -   `GET /status` accurately reflects allowed/blocked state and clears stale/resolved cookies (mirroring attributes).
    -   `POST /university-registration` rejects duplicates with 409 and a user‑safe message when a pending cookie exists or when a pending request with the same registrant_email exists (case‑insensitive).
    -   Resolved requests lift the block; users may submit again once approved or rejected.

## File Touchpoints

-   Frontend
    -   `frontend/src/routes/public/signup/register-university.tsx`
    -   `frontend/src/api/public.ts`
    -   shadcn/ui additions: Dialog (already present) and Progress (add via CLI; keep `frontend/components.json` accurate)
    -   Tests: `frontend/src/test/register-university.test.tsx` (+ new tests if split)
-   Backend
    -   `backend/app/api/v1/endpoints/public_university_registration.py`
    -   `backend/app/services/registration/intake.py`
    -   Tests: `backend/tests/...` (new files under a `public_registration` module path)

## Trackable Task List (Checkboxes)

The following tasks are grouped by the narrative sections above. Each group concludes with verification steps tied to acceptance criteria.

### A. Modal Confirmation + Auto-Redirect (Frontend)

-   [x] Add modal state to `register-university.tsx` driven by `result`.
-   [x] Replace inline summary block with a shadcn/ui Dialog containing:
    -   [x] Thank-you copy with Request ID interpolation.
    -   [x] “within two to three business days” review ETA.
    -   [x] Pending-re-submission notice.
-   [x] Implement five-second countdown with visible shadcn/ui Progress (respect reduced motion):
    -   [x] Add Progress via shadcn CLI and import it.
    -   [x] Use `useEffect` + interval/timer; ensure cleanup on unmount.
    -   [x] Provide an accessible `aria-live="polite"` countdown message.
-   [x] Add a primary “Go to Home now” button that cancels the countdown and navigates to `/`.
-   [x] Navigate to `/` automatically after five seconds via `useNavigate` (500 ms in Vitest to keep suites fast).
-   [x] Ensure Dialog accessibility: focus trap, disable ESC and click-outside, hide close icon.
-   [x] Remove the existing inline result block so it no longer renders.
-   [x] Manual UX sweep for mobile and desktop; ensure pointer cursor on actionable controls.

Verification (Issue 1):

-   [x] Vitest: assert modal appears with exact copy and `#<id>`.
-   [x] Vitest: countdown auto-redirect verified by waiting for navigation.
-   [x] Vitest: inline summary not present post-submission.

### B. Public Status Check Endpoint (Backend)

-   [x] Implement `GET /api/v1/public/university-registration/status`:
    -   [x] Read `registration_request_token` cookie.
    -   [x] Hash token; lookup `UniversityRegistrationRequest.public_lookup_hash`.
    -   [x] Resolve latest relevant record (iterate `latest_child_request_id` to last child; loop guard).
    -   [x] Map status to `allowed` boolean.
    -   [x] Clear cookie when status is resolved or token is stale; mirror attributes (`path=/`, `SameSite=Lax`, `Secure` when applicable).
    -   [x] Return `{ allowed, requestId, status }` (200).
-   [x] Add static per‑route rate limiting via existing limiter (≈60 requests/min/IP).
-   [x] Align response/error handling with helpful‑standards; include `requestId` when applicable.

Verification (Issue 2, server side):

-   [x] Pytest: no cookie → `{ allowed: true }`.
-   [x] Pytest: pending cookie → `{ allowed: false, requestId, status }`.
-   [x] Pytest: resolved cookie → `{ allowed: true }` and `Set-Cookie` clears token.
-   [x] Pytest: stale token → `{ allowed: true }` and cookie cleared.

### C. Duplicate Submission Guard on POST (Backend)

-   [x] In `POST /api/v1/public/university-registration`, before processing:
    -   [x] Evaluate cookie as in the status endpoint.
    -   [x] If pending found → return 409 with `{ error: { code: 'DUPLICATE_PENDING', message: 'You already have a pending university registration.' }, requestId }`.
    -   [x] Otherwise, perform case‑insensitive lookup for any pending request with the same `registrant_email`; if found → return 409 DUPLICATE_PENDING with a neutral message.
    -   [x] If no duplicates, proceed as today and set/refresh cookie on success.

Verification (Issue 2, duplicate blocking):

-   [x] Pytest: with pending cookie → 409 with error shape; includes `requestId`.
-   [x] Pytest: no cookie or resolved → 201 with standard response.

### D. Route-Level Gating (Frontend)

-   [x] Add `getUniversityRegistrationStatus()` to `frontend/src/api/public.ts` targeting the new status endpoint.
-   [x] In `register-university.tsx`, `useQuery` on mount and initial gating:
    -   [x] While loading, show a short loading state and keep the wizard inactive.
    -   [x] On error, retry once with small jitter; on repeated failure, render wizard with a subtle status-unavailable note.
    -   [x] When `{ allowed: false }` → render informational blocking page with Request ID, ETA text, and an “Understood” button that navigates to `/`.
    -   [x] When `{ allowed: true }` → render wizard.
-   [x] Ensure blocking page is `aria-live="polite"`; focus the heading on render; ensure pointer cursor on the button.
-   [x] Keep copy concise and consistent with Issue 2 UX.

Verification (Issue 2, client side):

-   [x] Vitest + MSW: `{ allowed: false }` → blocking page, “Understood” → navigate `/`.
-   [x] Vitest + MSW: `{ allowed: true }` → wizard renders.
-   [x] Vitest + MSW: 500/error → wizard renders (degrade gracefully).

### E. Copy Alignment (ETA Consistency)

-   [x] Update backend response ETA to “within two to three business days”.
-   [x] Update `send_confirmation_email` call in intake service to pass the same ETA.
-   [x] Update confirmation modal and blocking page copy to use the same ETA.
-   [x] Verify email template interpolation remains correct (covered by `backend/tests/integration/super_admin/test_registration_emails.py`).

Verification:

-   [x] Pytest (light): response `reviewEta` matches expected string.
-   [x] Optional: unit test for intake call argument (same integration test asserts the payload, so no extra unit test required).

### F. Tests, Lint, and CI

-   [x] Backend: add new test module(s) for public registration status and duplicate guard (cookie + email).
-   [x] Backend: tests for resubmission chain traversal and loop guard.
-   [x] Frontend: update `register-university.test.tsx` and add tests for gating + modal (including “Go to Home now” and countdown).
-   [x] Ensure mocks align with `getTestApiBase()` and MSW `onUnhandledRequest: 'error'`.
-   [x] Keep countdown tests fast by shortening the duration under `MODE === 'test'` (no fake timers needed).
-   [x] Run `make ci` locally; fix lint/type issues (Ruff, Prettier, ESLint, TSC, backend/frontend test suites).
-   [x] Run `make ci` locally; fix lint/type issues (Ruff import order on backend, ESLint flat config on frontend).

## Risks and Mitigations

-   Risk: Missing shadcn/ui components (Dialog/Progress) → Mitigation: add Progress via shadcn/ui CLI; keep `frontend/components.json` updated; follow repo conventions.
-   Risk: Over‑blocking due to stale cookie → Mitigation: status endpoint clears cookies on resolved/stale tokens.
-   Risk: Accessibility regressions → Mitigation: use shadcn/ui Dialog semantics; add `aria-*` on progress; test with keyboard.
-   Risk: Breaking existing tests → Mitigation: update tests incrementally alongside code; ensure MSW handlers cover new calls.
-   Risk: False‑positive duplicate by email (shared inbox, multiple registrants) → Mitigation: keep message neutral, allow resubmission once existing pending is resolved; only use email (not school_id/username) to minimize over‑blocking.
-   Risk: CORS/credentials accidentally preventing cookie reads → Mitigation: verify axios `withCredentials: true` (already set) and backend CORS settings in dev.

## Rollout and Verification

1. Implement backend (status + POST guard + email duplicate check) with tests.
2. Implement frontend gating (initial load + retry), copy changes (modal + blocking page), and add tests.
3. Add modal confirmation + shadcn Progress + redirect; adjust tests.
4. Run `make ci`. Address any remaining issues; verify CORS/credentials in dev.
5. Final QA pass: submit flow in dev, confirm modal/redirect; attempt duplicate access to verify blocking and cookie clearing on resolved state.

## Handover Notes

-   Landing page is `publicPaths.home` (`/`).
-   Cookie name: `registration_request_token` (HttpOnly, SameSite=Lax). Lifecycle now: set on create; cleared by status endpoint when resolved/stale.
-   Keep error responses user‑safe and include `requestId` where applicable.
-   Prefer E2E‑like coverage via MSW (frontend) and ASGITransport (backend) per helpful‑standards.

## Documentation Updates

-   [x] README: Document `GET /api/v1/public/university-registration/status` with `{ allowed, requestId, status }` response and note cookie behavior.
-   [x] README: Note frontend uses the status endpoint to gate the wizard and the post-submission modal + redirect behavior for QA.
