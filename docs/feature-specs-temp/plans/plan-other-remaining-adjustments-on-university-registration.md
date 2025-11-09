# Plan — Remaining Adjustments for Public University Registration

This document is a self‑contained action and implementation plan that addresses the issues identified in docs/feature-specs-temp/prompts/other-remaining-adjustments-on-university-registration.md. It focuses on the multi‑step public university registration flow at `/signup/register-university` and is designed to double as a trackable checklist. It includes narrative context, technical approach, and explicit acceptance criteria, followed by a granular markdown task list that can be updated during execution.

Do not implement code changes until this plan is approved. Once approved, execution should keep the checkbox list up to date.

## Scope and Goals

-   Scope: Frontend public registration wizard at `frontend/src/routes/public/signup/register-university.tsx`, related public API calls in `frontend/src/api/public.ts`, and any UI building blocks used by that route (e.g., `Form`, `Checkbox`, layout styles). No backend changes are required for these issues.
-   Primary goals:
    -   Prevent redundant address content and present a clean, non‑duplicated preview (Issue 1).
    -   Ensure the preview layout remains aligned with long values (Issue 2).
    -   Make the Step 3 checkboxes consistent, polished, and accessible with long labels (Issue 3).
    -   Reorganize Step 2 fields into three sections with clearer structure and labels (Issue 4).
    -   Immediately enforce the “pending request” block after a successful submission with no visual flash of the form (Issue 5).
    -   Add a “Contact us” path in the blocking experience for guests with a pending request (Issue 6).

## Current Behavior (Summary)

-   Step 3 preview composes the address via `[, street, city, province, country, postalCode].filter(Boolean).join(', ')`, which can produce duplicates when the street contains parts of the full address.
-   Step 3 layout uses `flex items-baseline` rows in the preview; long values can misalign rows.
-   Step 3 checkboxes share the same component but render unevenly when labels are long; layout/line‑height leads to visual imbalance.
-   Step 2 “Registrant” section combines personal info and contact/job info; it doesn’t follow the requested three‑section structure.
-   Status gating uses `getUniversityRegistrationStatus()` with caching (`staleTime`) and shows the form while the first fetch occurs; after a successful submission, the UI relies on a later status refetch to block, causing a temporary form flash.
-   The blocking view has only a single “Understood” button.

## Proposed Changes (Narrative + Technical Approach)

### A. Prevent Redundant Address Content + Clean Preview (Issue 1)

Problem: If users type a full address into Street and also fill City/Province/Country/Postal Code, the preview shows duplicates.

Approach (aligned to decisions):

-   Keep global React Hook Form mode as `onBlur`.
-   Implement targeted “real‑time” validation only for Street via `useWatch` + `trigger('street')`, watching Street, City, Province/State, Country, and Postal Code. Only start after Street has been blurred once and is non‑empty.
-   Treat redundancy as non‑blocking advisory (not an error). Do not prevent progressing/submitting. Show advisory copy under Street; de‑duplicate only in the Step 3 preview.
    -   Suggested advisory copy: “We’ll automatically remove duplicate city, province, country, or postal code details from this line in the preview.”
-   Duplicate detection rules (precision):
    -   Only consider comma‑delimited segments for duplication. Split Street on commas; normalize segments by trimming, lowercasing, and stripping leading/trailing punctuation.
    -   Avoid fuzzy matching: do not treat “Cebu” and “Cebu City” as duplicates unless they match exactly as comma‑separated segments after normalization; do not drop tokens mid‑word (e.g., “city”, “province”).
    -   Postal code: only treat duplicated when a Street segment exactly equals the postal code token after normalization; ignore numeric overlaps where the postal code appears inside a larger number.
-   Implement a pure helper `formatAddressForPreview(street, city, province, country, postalCode)` to compose a clean, de‑duplicated line. Preserve Street punctuation/order; omit only the exact duplicated segments.
-   Use shadcn/ui Form primitives to surface the advisory as a non‑blocking description, not a blocking error.

Acceptance Criteria:

-   Street redundancy never blocks continuing or submitting; an advisory message appears under Street once Street was blurred at least once and duplicates are detected.
-   The Step 3 preview always shows a single, non‑duplicated combined address. Normal inputs pass without unnecessary friction.

### B. Harden Preview Layout for Long Values (Issue 2)

Problem: Long values cause misalignment in the Step 3 preview rows.

Approach:

-   Use shadcn/ui + Tailwind utilities (avoid new global CSS). Scope changes to the preview container.
-   Top‑align rows (`items-start`) and ensure values wrap (`min-w-0 whitespace-normal break-words`). Keep fixed label column width (retain `dt.w-40`).

Acceptance Criteria:

-   Long values wrap within the value column without shifting labels; labels remain top‑aligned and vertically consistent. No global layout regressions.

### C. Make Checkboxes Consistent and Polished (Issue 3)

Problem: Two checkboxes in Step 3 render with uneven size/alignment due to label length and line‑height.

Approach:

-   Use shadcn/ui Checkbox and Form components (keep existing FormItem/FormControl/FormLabel structure).
-   Normalize label layout and typography via Tailwind utilities (e.g., `text-sm leading-normal`) and wrapper `flex items-start gap-3`.
-   Ensure label remains clickable and keyboard focus behavior stays on the checkbox input.

Acceptance Criteria:

-   Both checkboxes render with consistent size/alignment; long labels wrap cleanly.
-   Clicking labels toggles the checkbox; focus ring and keyboard behavior remain intact.

### D. Reorganize Step 2 into Three Sections (Issue 4)

Problem: The Step 2 form mixes fields and doesn’t read as three logical sections as requested.

Approach (flow preserved: submit only on Step 3):

-   Replace Step 2 content with three sections and exact headings:
    1. “Personal details”
        - Single row: First name, Middle name (optional), Last name (left→right).
        - School ID as full‑width below the row.
    2. “Role and contact information”
        - Job title / Position as full‑width.
        - A row with Work email (left) and Contact phone (optional, right).
    3. “Account setup”
        - Intro text (exact): “When approved, this registrant becomes the first university admin. You can adjust the suggested username before creating the account.”
        - Username full‑width with helper text on allowed characters.
-   Provide a single primary CTA at bottom of Step 2 labeled “Review details” (navigates to Step 3) using shadcn/ui Button (default variant). Keep all labels left‑aligned; include “(optional)” only in the label.

Acceptance Criteria:

-   Step 2 shows the three headings exactly as above and field order/layout match the description.
-   Middle name and Contact phone labels include “(optional)”.
-   A single primary “Review details” button appears at the bottom and moves to Step 3.

### E. Immediate Block After Submission; No Form Flash (Issue 5)

Problem: After submitting, returning to `/signup/register-university` briefly exposes the form until the status check updates and blocks.

Approach (precedence rules + UX):

-   Prime the cache to `{ allowed: false, requestId, status: 'submitted' }` on submission success via `queryClient.setQueryData`.
-   TanStack Query options for status: `staleTime: 0`, `refetchOnMount: 'always'` (optionally `refetchOnWindowFocus: false`).
-   Precedence:
    -   If cached `allowed === false`: show the blocked UI even while fetching or on error.
    -   If no cached data: while loading, show a loading placeholder (shadcn/ui Skeleton or Card with status text), not the form. On error, fall back to wizard with a gentle banner (current behavior).
    -   If cached `allowed === true` and fetching: prefer showing a short loading placeholder to avoid mid‑session flips.

Acceptance Criteria:

-   After submission, revisits to the route never flash the form. Either the blocked UI (from cache) or a loading placeholder appears until the fresh status arrives.
-   If status fetch errors but cache is blocked, keep the blocked UI.

### F. Add “Contact us” CTA in Blocking Experience (Issue 6)

Problem: Blocked guests have no direct path to ask for help.

Approach:

-   In the blocked screen, add a secondary shadcn/ui Button “Contact us” that navigates to `publicPaths.contact` via the router (not a plain anchor).
-   Also add a secondary/outline “Contact us” Button in the post‑submission Dialog.

Acceptance Criteria:

-   When blocked (allowed: false), users see “Contact us” and can navigate to `/contact`.
-   The post‑submission dialog also offers “Contact us” as a secondary action.

## Testing Plan

Use Vitest + Testing Library + MSW. Keep tests deterministic and aligned with `frontend/src/test` patterns.

-   Issue 1: Add tests for cross‑field Street validation and de‑duplicated preview composition.
-   Issue 2: Add assertions for classNames/structure that enforce top‑aligned rows and wrapping content.
-   Issue 3: Verify both checkboxes appear with the same structure, accessible names, and click‑label toggling.
-   Issue 4: Adjust/extend Step 2 tests to assert required headings and field order.
-   Issue 5: After a mocked successful submission, ensure the route remount shows blocking or loading—not the form. Optionally validate cache priming via observable effect, but prefer black‑box assertions.
-   Issue 6: Assert presence of “Contact us” button and navigation to `/contact` when blocked.

## Risks and Mitigations

-   Over‑aggressive Street validation could block legitimate inputs: keep checks strictly to clear duplicates of city/province/country/postal code and ignore common street prefixes/suffixes; message should guide rather than over‑police.
-   UI regressions in preview layout: limit CSS changes to the preview container; verify with existing tests and snapshots.
-   Query cache edge cases: prefer black‑box behavior in tests; document the cache‑priming intent to future maintainers.

---

## Task List (Trackable)

Update this list during execution. Each task maps back to the plan above and includes acceptance criteria alignment.

### A. Address Validation + Clean Preview (Issue 1)

-   [x] Keep form mode as `onBlur` globally; set up `useWatch` on Street + City + Province/State + Country + Postal Code; after Street’s first blur and if non‑empty, call `trigger('street')` on relevant changes.
-   [x] Implement non‑blocking advisory logic for Street redundancy (do not fail schema). Show advisory under Street using shadcn/ui Form primitives with suggested copy (or equivalent) when duplicates are detected.
-   [x] Implement `formatAddressForPreview(street, city, province, country, postalCode)` helper (pure function) with exact comma‑segment matching and normalization; omit only exact duplicates.
-   [x] Use the helper in Step 3 preview instead of naive `join(', ')`.
-   [x] Tests: cover duplicate vs non‑duplicate cases (e.g., “Cebu” vs “Cebu City”, postal overlaps inside larger numbers) and verify advisory visibility rules + clean preview.

### B. Preview Layout Resilience (Issue 2)

-   [x] Scope changes to the preview container; use shadcn/ui + Tailwind utilities.
-   [x] Change rows to `items-start`; ensure values wrap (`min-w-0 whitespace-normal break-words`); keep `dt.w-40` fixed.
-   [x] Tests: assert DOM/class structure enabling top alignment and wrapping for long values.

### C. Checkbox Consistency (Issue 3)

-   [x] Ensure use of shadcn/ui Checkbox and Form structure (FormItem/FormControl/FormLabel) with `flex items-start gap-3` and `text-sm leading-normal`.
-   [x] Confirm focus ring and keyboard behavior remain on the checkbox input; label remains clickable.
-   [x] Tests: clicking label toggles checkbox; both checkboxes render consistently with long labels.
-   [x] QA follow-up: finalize spacing/vertical alignment so long checkbox labels sit flush beside the input (no visual sag/offset) without excessive gap between items.

### D. Step 2 Reorganization (Issue 4)

-   [x] Replace Step 2 layout with three sections and exact headings as specified.
-   [x] Personal details: one row (First, Middle optional, Last); School ID full‑width below.
-   [x] Role & contact: Job title full‑width; row with Work email (left) and Contact phone (optional, right).
-   [x] Account setup: include exact intro sentence; Username full‑width with helper.
-   [x] Add a single primary “Review details” Button at bottom to navigate to Step 3.
-   [x] Ensure consistent spacing and left‑aligned labels; optional signifier appears only in field labels.
-   [x] Tests: update Step 2 tests to assert headings, field order/labels, and presence of the “Review details” CTA.

### E. Immediate Blocking After Submission (Issue 5)

-   [x] On `submitUniversityRegistration` success, set cache to `{ allowed: false, requestId, status: 'submitted' }` via `queryClient.setQueryData`.
-   [x] Status query options: `staleTime: 0`, `refetchOnMount: 'always'` (consider `refetchOnWindowFocus: false`).
-   [x] Implement precedence: cache blocked → show blocked (even on loading/error); no cache → show loading placeholder; cache allowed true + fetching → show loading placeholder.
-   [x] Implement loading placeholder with shadcn/ui Skeleton or Card.
-   [x] Tests: after a mocked successful submission, remount shows blocked or loading—not the form; cached blocked + status error keeps blocked.

### F. “Contact us” in Blocking Experience (Issue 6)

-   [x] Add secondary “Contact us” Button to the blocked UI (navigate via router to `publicPaths.contact`).
-   [x] Add secondary/outline “Contact us” Button to the post‑submission Dialog.
-   [x] Tests: when blocked, assert the “Contact us” button exists and routes to `/contact`; post‑submission dialog also exposes it.

### G. Housekeeping

-   [x] Use shadcn/ui components and Tailwind utilities; avoid new global CSS.
-   [x] Re‑run and fix affected tests; add new tests for the above issues.
-   [x] Run `make ci` locally before opening a PR.

### H. Backend Street Persistence Hotfix

-   [x] Mirror the frontend street de-duplication rules on the backend intake service so stored `street` values remove redundant city/province/country/postal segments while preserving raw input for audit.
-   [x] Add helper utilities (`_normalize_segment`, `_deduplicate_street_segments`, etc.) in `app.services.registration.intake` and ensure they only drop comma-delimited exact matches (no fuzzy logic); fall back to the original street if all segments are removed.
-   [x] Persist `details.rawStreet`, `details.streetCleaned`, and `details.streetCleanFallback` metadata alongside the cleaned street.
-   [x] Add integration tests (public registration suite) covering: redundant street cleaned, embedded postal digits preserved, and fallback path when everything is removed.

## Handoff Notes

-   All planned changes are isolated to the frontend registration route and associated UI. No backend changes are required.
-   Use the added helper and Zod cross‑field checks to keep preview and validation behavior consistent.
-   Keep the status gating behavior in mind when adjusting React Query options; the intent is: never show the form while status is loading or if cache says blocked.

## Approval

Please review and approve this plan. After approval, execution will proceed and this task list will be updated as work completes.
