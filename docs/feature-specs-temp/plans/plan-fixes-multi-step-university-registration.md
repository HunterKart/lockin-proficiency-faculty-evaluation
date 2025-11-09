# University Registration — Remediation Plan and Task List (Multi‑Step Wizard)

This document is the authoritative action/implementation plan to resolve the issues identified in `docs/feature-specs-temp/issues-and-adjustments-to-multi-step-university-registration.md`. It is self‑contained and doubles as a trackable checklist. No code/database changes should occur until this plan is explicitly approved.

References (current implementation)

-   Route: `frontend/src/routes/public/signup/register-university.tsx:1`
-   Tests: `frontend/src/test/register-university.test.tsx:1`
-   API client: `frontend/src/api/public.ts:30`
-   Endpoint: `backend/app/api/v1/endpoints/public_university_registration.py:1`
-   Intake service: `backend/app/services/registration/intake.py:1`
-   Router bindings: `frontend/src/routes/router.tsx:17`, `frontend/src/routes/paths.ts:5`
-   Styles/tokens: `frontend/src/styles/globals.css:1`

Scope

-   Page: `/signup/register-university`
-   Fixes target three areas: (1) session‑only persistence, (2) user‑friendly adaptive validation/error messages, and (3) modern drag‑and‑drop upload UI that matches project tokens/aesthetic.
-   Out of scope: backend data model/schema changes; new endpoints; auth flows.
-   Fresh visit semantics: Treat every mount of the registration route as a fresh visit. Any re‑entry to the route (including SPA navigation away and back, or browser back/forward returning to the route) must reset the wizard to step 1 with empty fields.

---

## Issue 1 — Persistence Should Be Session‑Only (In‑Page, No Cross‑Reload Storage)

Problem

-   Current behavior saves draft form values to `localStorage` under a fixed key, hydrating on mount. This causes values to persist across page reloads and browser restarts, which is explicitly undesired per the spec.

Root cause (where to look)

-   `STORAGE_KEY` defined at `frontend/src/routes/public/signup/register-university.tsx:36`.
-   Draft hydration and saving implemented in `useEffect` hooks (same file). Successful submission clears the storage key (`window.localStorage.removeItem(STORAGE_KEY)`).

Plan of change

-   Remove all usage of `localStorage` for draft reads/writes in the route.
-   Keep form state in memory only; values remain while user stays on the page and navigates steps, but refresh/new visit starts fresh.
-   Add a concise note on the form to set expectations: entries are not saved if the page is refreshed or left (similar tone to the current attachments note).
-   Do not introduce `sessionStorage`/cookies as substitutes.
-   Define a “fresh visit” as every mount of the registration route component. Navigating away (component unmounts) and returning (mounts) must present an empty form and reset step state.

Acceptance criteria

-   Navigating between steps preserves the inputs in the same visit.
-   Performing a full page reload shows an empty form (no values prefilled).
-   Closing and reopening the browser shows an empty form.
-   No usage of `localStorage`, `sessionStorage`, or cookies for draft values.
-   Attachments remain in memory only (as today) and reset on refresh; copy explicitly states this.
-   Navigating away from the route and returning (SPA navigation or browser back/forward) shows an empty form and step index reset to the start.

---

## Issue 2 — Validation and Error Messages Must Be Plain, Adaptive, and Friendly

Problem

-   Some Zod validations show overly technical or generic messages (e.g., default min length text). Users should see simple messages that adapt to the specific error type: required/blank vs too short vs invalid format.

Root cause (where to look)

-   `registrationSchema` in `frontend/src/routes/public/signup/register-university.tsx` has inconsistent per‑rule messages (e.g., `.min(2)` without a friendly message in places). Wizard banner shows a generic message for step gating.

Plan of change (frontend)

-   Introduce small helper(s) to express common patterns cleanly:
    -   Required trimmed string with distinct messages for blank vs too short (and optional max length message).
    -   Email validity with friendly message.
    -   Username pattern rule with friendly guidance (lowercase, digits, dot/dash, no leading/trailing dot/dash).
-   Apply helpers to all required/validated fields:
    -   University: `universityName`, `acronym`, `website` (optional but if provided, validate), `street`, `city`, `province`, `country`, `postalCode`.
    -   Registrant: `registrantSchoolId`, `registrantFirstName`, `registrantMiddleName` (optional), `registrantLastName`, `registrantJobTitle`, `registrantEmail`, `registrantPhone` (optional), `registrantUsername`.
-   Keep the wizard‑level banner (“Please complete the required fields highlighted below…”) for step gating; rely on friendly field‑level messages for specifics.
-   Maintain alignment with backend messages so the overall UX remains consistent.
-   Wire normalization helpers on blur (not on change) for website and username fields to avoid disruptive changes as the user types.
-   When validation fails while advancing steps or submitting, automatically focus the first invalid field to improve accessibility.

Explicit message coverage (examples/templates)

-   Required: “<Field label> is required.”
-   Too short: “<Field label> must be at least <N> characters.”
-   Too long: “<Field label> must be <M> characters or fewer.”
-   Invalid email: “Enter a valid email address.”
-   Invalid website: “Enter a valid university website (example: https://university.edu).”
-   Username rules: “Use lowercase letters, numbers, dots, and hyphens only. Don’t start or end with a dot or hyphen.”

Plan of change (backend)

-   No server‑side validation changes required; error responses are already standardized with `requestId`.
-   Frontend should surface backend 400 errors with user‑facing messages in the wizard banner on submit. Keep a generic fallback for unexpected shapes. Toasts may remain as a brief secondary notification (e.g., “We couldn’t submit your registration. See details above.”).

Acceptance criteria (examples — not exhaustive)

-   Blank required field: “University name is required.”
-   Too short: “University name must be at least 2 characters.”
-   Email invalid: “Enter a valid email address.”
-   Username invalid: “Use lowercase letters, numbers, dots, and hyphens only. Don’t start or end with a dot or hyphen.”
-   Website invalid: “Enter a valid university website (example: https://university.edu).”
-   Postal code too long: “Postal code must be 20 characters or fewer.”
-   Step gating: attempting to continue with errors shows the wizard banner plus the specific friendly messages at each field.
-   No technical jargon appears in user‑visible validation messages.
-   On submit failure with a 400 that contains a user‑facing message, that message is displayed in the form banner; otherwise show the generic banner message.

---

## Issue 3 — Modern Drag‑and‑Drop Upload UX (Themed, Accessible, Composed)

Problem

-   Step 1 uses a basic file input with list rendering; there is no dropzone area, no visual drag‑over feedback, and the design feels plain relative to contemporary UX patterns.

Plan of change

-   Add a reusable headless dropzone component at `frontend/src/components/form/Dropzone.tsx` that:
    -   Provides a large tappable/keyboard‑focusable target that triggers the hidden file input on click/Enter/Space.
    -   Supports dragenter/dragover/dragleave/drop and toggles an “active” state with clear visual cues.
    -   Uses Tailwind + project tokens from `frontend/src/styles/globals.css`; match composition/aesthetic, not hardcoded colors from samples.
    -   Accepts multiple files; delegates to the route’s existing validation pipeline (size/type/aggregate).
-   Replace the plain input block in Step 1 with the dropzone, preserving the current file list, Remove buttons, and total size line. Keep the note that attachments reset on refresh.

Accessibility and resilience specifics

-   Client acceptance: allow if MIME type OR file extension matches allowed set (pdf, png, jpg/jpeg, docx), case‑insensitive; continue to reject legacy .doc. Server still validates content signatures.
-   Semantics: role="button", tabIndex=0, meaningful aria‑label (e.g., “Upload your supporting documents”), pointer cursor, visible focus styles.
-   Errors: use an aria‑live region to announce file validation errors.
-   Motion: respect prefers‑reduced‑motion; avoid excessive transitions.
-   Events: call preventDefault and stopPropagation for dragover/drop to prevent browser navigation on drop.

Acceptance criteria

-   Hover/drag‑over state clearly changes the dropzone’s visuals (border/background/iconography) and respects reduced‑motion preferences.
-   Drag‑dropping files appends them to the list and runs validations with existing friendly messages.
-   Clicking the zone opens a file picker (multiple selection allowed); keyboard users can activate it with Enter/Space.
-   No change to the rules: allowed file types, per‑file size, count limit, total size limit, and messages remain intact.
-   Dropping files never navigates away from the page.

---

## Testing Strategy

Frontend (Vitest + Testing Library + MSW)

-   Persistence
    -   Verify step navigation retains values within the same render/session.
    -   Unmount/remount the route to simulate a fresh visit; confirm fields are empty and step index resets.
    -   Spy on `window.localStorage`/`window.sessionStorage` to assert no calls occur during interactions.
-   Validation messages
    -   For several representative fields, test blank vs too short vs invalid format messages (exact strings).
    -   Confirm wizard‑level banner appears when step gating fails.
    -   On submit 400 with a server message, the banner shows the server‑provided message; otherwise, it shows the generic message.
-   File upload UX
    -   Simulate selecting files via the hidden input and validate the list and messages.
    -   Minimal drag‑and‑drop simulation (JSDOM limitations) — ensure focus + Enter triggers input; core file validation flows are exercised via `change` events.
    -   Smoke test dragenter/dragleave toggles active state if supported.

Backend (pytest + httpx ASGITransport)

-   Minimal regression checks to protect intake behavior and messages (no server changes expected):
    -   400 on missing required field returns standardized error with user‑friendly message and a requestId.
    -   400 on invalid website (single‑label host) returns the friendly website message.
    -   400 on legacy .doc file returns the explicit “Please upload a .docx file instead of .doc.” message.
    -   201 on a happy‑path submission returns `{ requestId, status, reviewEta }` and sets `registration_request_token` cookie (Turnstile can be mocked/disabled via settings or dependency override).
    -   Attachment validation: 400 on aggregate size and per‑file size/type violations with friendly messages.
    -   Rate limiter behavior left as‑is; if enabled in tests, assert 429 shape is standardized (optional).

Tooling & CI

-   Keep ESLint flat config patterns intact; avoid `console.*` in runtime code (use the headless logger if needed).
-   Run `make ci` before pushing.

---

## Rollout & Verification

-   Manual QA: verify three acceptance areas on modern Chrome/Firefox + mobile viewport; check Turnstile visibility is unchanged.
-   Accessibility: focusable dropzone, pointer cursor for interactive controls, ARIA roles/state where appropriate.
-   Performance: no heavy re‑renders; debounce not needed after removing storage writes.

---

## Risks & Mitigations

-   Risk: Removing storage could surprise users who relied on persistence.
    -   Mitigation: Add a concise note that entries will not be saved if you refresh/leave.
-   Risk: Drag‑and‑drop event handling inconsistencies across browsers.
    -   Mitigation: Keep the standard input as the source of truth; drop events only feed that pipeline. Test across major browsers.
-   Risk: Validation changes break existing flows or tests.
    -   Mitigation: Add explicit tests for representative fields; keep wizard banner semantics; run `make ci` and adjust tests iteratively.
-   Risk: Backend message mapping not surfaced leading to opaque errors.
    -   Mitigation: Display backend 400 message in the banner with a generic fallback; keep a brief toast if desired.
-   Risk: Accessibility regressions in custom dropzone.
    -   Mitigation: Implement role/ARIA/keyboard/focus and aria‑live; include an a11y sweep in QA.

---

# Task List (Trackable)

Use this task list to execute and track progress. Each task maps to the plan above and acceptance criteria.

## A) Preparation & Validation

-   [x] Re‑read `docs/feature-specs-temp/issues-and-adjustments-to-multi-step-university-registration.md` and confirm scope.
-   [x] Skim existing unit tests to identify assertions impacted by message tweaks: `frontend/src/test/register-university.test.tsx:1`.
-   [x] Run `make ci` locally to establish a pre‑change baseline.

## B) Issue 1 — Session‑Only Persistence

-   [x] Remove `localStorage` reads/hydration effect from `frontend/src/routes/public/signup/register-university.tsx`.
-   [x] Remove `localStorage` writes/debounced save effect from the same file.
-   [x] Remove the `STORAGE_KEY` constant and all references to it.
-   [x] Ensure successful submission still resets in‑memory state and attachments; leave any now‑dead code paths cleaned up.
-   [x] Add a concise note under the form intro: “Entries are not saved if you refresh or leave this page.”
-   [x] Verify that navigation between steps preserves values; a full reload/new visit starts with an empty form.
-   [x] Add a test that mount → fill → unmount → remount resets the wizard to step 1 with empty values.
-   [x] Add a test that spies on `localStorage`/`sessionStorage` and asserts no calls are made.

-## C) Issue 2 — Friendly, Adaptive Validation

-   [x] Add `frontend/src/lib/validation.ts` with helper(s) for common field patterns (required trimmed string with min/max; email; username rules), returning Zod schemas with friendly messages.
-   [x] Refactor `registrationSchema` in `frontend/src/routes/public/signup/register-university.tsx` to use these helpers consistently across all fields.
-   [x] Ensure the wizard‑level banner remains and field‑level messages are friendly and specific.
-   [x] Hook `normalizeWebsiteField` and `normalizeUsernameField` via `onBlur` on their respective inputs.
-   [x] Update/extend tests asserting exact messages for:
    -   [x] Blank vs too short for `universityName`.
    -   [x] Email invalid message for `registrantEmail`.
    -   [x] Username invalid pattern message for `registrantUsername`.
    -   [x] Postal code too long message.
-   [x] Confirm no technical jargon appears in rendered errors.
-   [x] On submit with a 400 containing a server message, assert the banner displays that message; otherwise assert the generic banner appears.

-## D) Issue 3 — Drag‑and‑Drop Upload UX

-   [x] Implement `frontend/src/components/form/Dropzone.tsx` (headless, accessible, keyboard‑activatable, uses tokens, respects `prefers-reduced-motion`).
-   [x] Replace the plain input block in Step 1 with the Dropzone, keeping a visually hidden file input wired to the same logic.
-   [x] Ensure `onDrop` and click flows call a single `addFiles(files: File[])` pathway that reuses current validations for type/size/count/aggregate.
-   [x] Style drag‑over/active state with clear visual cues; keep colors via project tokens (not hardcoded samples).
-   [x] Preserve the existing file list with Remove buttons and total size line.
-   [x] Accept by MIME type OR extension (pdf, png, jpg/jpeg, docx); continue rejecting `.doc`.
-   [x] Add role/ARIA/keyboard/focus semantics; aria‑live for file error messages.
-   [x] Prevent default navigation on dragover/drop and verify via a test where possible.

## E) Tests & CI

-   [x] Persistence tests: component remount shows empty form; in‑page step navigation retains values.
-   [x] Validation tests: friendly messages for representative fields; wizard banner behavior.
-   [x] File upload tests: selection via input; validation messages; minimal dropzone activation test (focus + Enter/drag state).
-   [x] Run `make ci` and fix any lints/types/tests.

## E2) Backend Tests (Regression Guards)

-   [x] Create tests using `httpx.ASGITransport` against the FastAPI app to validate:
    -   [x] 400 on missing required field returns standardized error with user‑friendly message and `requestId`.
    -   [x] 400 on invalid website returns the friendly website message.
    -   [x] 400 on legacy `.doc` upload returns the explicit `.docx` guidance message.
    -   [x] 201 success returns `{ requestId, status, reviewEta }` and sets `registration_request_token` cookie (mock/disable Turnstile as needed).
    -   [x] Attachment validation errors for per‑file size/type and aggregate size use friendly messages.

## F) QA & Handover

-   [x] Manual QA across Chrome/Firefox + mobile viewport. Verify Turnstile visibility unchanged when enabled.
-   [x] Accessibility sweep: focus order, ARIA attributes, pointer cursor on interactive controls.
-   [x] Update this task list with completion marks and brief notes where helpful.

## G) Non‑Goals (Explicit)

-   [x] Do not add query‑parameter based step deep‑linking (`?step=`) as part of this remediation.

---

## Approval Gate

This plan is ready for review. After explicit approval, proceed to implementation by following the checklist above and updating it as tasks are completed.
