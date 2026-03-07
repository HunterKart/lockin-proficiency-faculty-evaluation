# Plan: System-Wide Navigation Guards & Routing Consistency

**Date**: 2026-01-25  
**Severity**: High (Data loss + user frustration)  
**Primary reference**: `docs/planning/prompts/bug-report-system-navigation-guards.md`
**Related reference**: `docs/planning/prompts/bug-report-evaluation-form-save-draft.md`

## 1) Why this plan exists

We have confirmed two system-level issues that combine into a “data loss trap”:

1) **Unsaved work can be lost on in-app navigation** (sidebar links, logo click, browser Back) because we do not consistently block SPA navigation when a page has user-entered input.
2) **Sidebar navigation currently reuses the current query parameters**, causing “sticky” URL states (like `templateMode=create`) to leak into unrelated views and to break the expected return-to-list behavior.

This plan exists to fix both issues with a small, consistent policy that can be applied to any “input page” without re-inventing the solution per feature.

**Important (explicit inclusion):** This plan also **includes** the wizard’s missing “Save as draft and exit” footer action from `bug-report-evaluation-form-save-draft.md`. It is intentionally planned and shipped together with navigation guards because:
- the draft-save action is currently hidden behind an exit dialog, and
- without SPA navigation blocking, users can lose work without ever seeing that dialog.
**Adjusted UX note (intentional deviation):** The footer “Save as draft and exit” action is **hidden until eligible** (instead of always visible/disabled). This was an approved UX refinement during implementation.

## 2) Problem statement (plain language)

### A. Data loss risk
If a user types anything into a form (or form-like flow) and then navigates away:
- **Refresh / close tab** should warn the user (browser-native prompt).
- **Sidebar / logo / Back button / internal route change** should also warn the user (our own confirmation dialog).

Today, the Evaluation Template Wizard only covers refresh/tab close, not SPA navigation, so users can lose work instantly by clicking the sidebar.

### B. “Sticky URL” risk
Sidebar navigation currently builds links like:
- “Go to Home, but keep whatever query params we already have”

That behavior makes URL parameters “follow the user” even when those parameters only make sense inside a single view (e.g., wizard mode and template IDs). This can re-open an edit flow with a missing/invalid identifier and show an error screen instead of a clean list.

## 3) Decision summary (approved)

These decisions are aligned with the bug report and are explicitly approved for implementation.

1) **Top-level dashboard navigation resets state by default**  
   - Sidebar items and the dashboard logo should point to a clean URL by default: `{ view: targetView }`.
   - Any “preserve this across views” behavior must be an explicit allowlist (small and intentional), not an “inherit everything” merge.

2) **Navigation guard policy = two protections**
   - **Browser protection**: warn on refresh/tab close (`beforeunload` → browser-native prompt).
   - **In-app protection**: block internal navigation (TanStack Router blocking → our dialog).

3) **UI consistency**
   - Reuse the existing wizard dialog style (`Dialog`, not `AlertDialog`) and extract a shared component/helper so copy and button patterns stay consistent.

4) **AssignmentPage dirty-state policy (submission-impacting changes only)**
   - Treat the page as having “unsaved changes” when either:
     - the main `formState` differs from `INITIAL_FORM_STATE`, or
     - a small, explicit list of *submission-impacting* decision flags differs from initial state.
   - Explicitly exclude UI-only state (dialogs open, scrollers/refs, “manager open”, etc.) so we don’t warn when nothing meaningful would be lost.

5) **Import-mode draft save gating**
   - In create/edit modes: draft saving uses the simple rule (name present + unsaved changes).
   - In import mode: draft saving requires **name present + unsaved changes + file selected** (import has started).
   - Rationale: prevents “empty” import drafts while keeping the workflow flexible (save early, finish later).

## 3.1) QA review incorporation (2026-01-25)

This plan incorporates the QA review note captured during planning (not retained in the repository), specifically:
- Explicit file locations for shared primitives (to avoid scattered helpers).
- A strict “save first, then navigate” rule so “Save as draft and leave” can’t navigate away if saving fails.
- A recommended execution order that reduces rework (shared primitives → sidebar fix → wizard → other forms → tests).

## 4) Verified evidence in the codebase (as of 2026-01-25)

The bug report’s references match current code locations:

- Wizard has refresh/close protection via `beforeunload`: `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx`
- Wizard already has an unsaved-changes dialog: `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx`
- Sidebar currently merges search params (`{ ...currentSearch, view }`): `apps/frontend/src/components/layout/RoleSidebar.tsx`
- Dashboard route repair redirects can preserve existing search params: `apps/frontend/src/routes/router.tsx`
- Manual signup draft is in-memory (refresh loses it): `apps/frontend/src/lib/manual-signup/draft.ts`
- University registration currently shows a passive warning banner only: `apps/frontend/src/routes/public/signup/register-university.tsx`
- Evaluation assignment uses local state and has no guards: `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`
- Existing test coverage for wizard routing and “save draft from exit dialog”: `apps/frontend/src/test/evaluations/template-wizard-routing.test.tsx`
- The repo uses TanStack Router v1.x with blocker support (frontend depends on `@tanstack/react-router` ^1.133.21): `apps/frontend/package.json`

## 5) Target behavior (acceptance goals)

### A. Clean URLs on sidebar navigation
Starting from: `/university-admin/dashboard?view=evaluation_form&templateMode=create`
- Clicking “Home” → `/university-admin/dashboard?view=home`
- Clicking “Evaluation Form” → `/university-admin/dashboard?view=evaluation_form`

Returning to “Evaluation Form” via the sidebar should land on the templates list (not in create/edit/import wizard).

### B. No silent loss of unsaved input
For any page with user-entered input:
- Refresh/tab close → browser-native “Leave site?” prompt only when there is real user-entered progress.
- Sidebar/logo/back/internal route change → show our “Unsaved Changes” dialog and do not navigate until the user confirms.

### C. Wizard “save draft” appears only when eligible
The wizard footer offers **“Save as draft and exit” starting at Step 1** once eligibility is met (and stays visible while eligible), **hidden otherwise**. Eligibility requires:
- template name is non-empty (after trimming), and
- there are unsaved changes to save.

Additional guardrails from the bug reports:
- Default dropdown values alone should not enable draft saving.
- The “Save as draft and leave” button inside the unsaved-changes dialog follows the same eligibility rule (hidden unless name present + unsaved changes).

## 6) Implementation approach (what we will change)

### 6.1 Sidebar routing fix (Option B: reset by default)
**Primary change**: Sidebar navigation should not inherit the current search params.

- Update `buildViewSearch` so it generates a clean search object by default.
- Apply the same reset behavior to:
  - main sidebar items
  - submenu items
  - dashboard logo click
  - footer navigation buttons

**Optional allowlist** (only if we later find a real need):
- Add a small allowlist of truly global keys (example candidates: `notice`, `redirect`).
- Default remains “reset everything else”.

### 6.2 Dashboard redirect hygiene
Even after the sidebar fix, redirects that “repair” an invalid/missing `view` can preserve unrelated keys.

Plan:
- Keep useful keys for known flows (e.g., login redirect handling), but prune known view-local keys when redirecting to `view=home` (both “missing view” and “invalid view” repair redirects).
- Initial prune list (safe + directly involved in the reported bugs):
  - `templateMode`, `templateId` (wizard mode deep-linking)
  - `templateStatus`, `templateSearch` (templates list filters that should not “stick” across top-level views)

### 6.3 Shared navigation guard primitives
We will introduce a shared, reusable pattern so each page does not reinvent:
- when to warn
- what dialog copy to show
- how to proceed/cancel a blocked navigation attempt

**Strict locations (to avoid “utils sprawl”)**
- Hook: `apps/frontend/src/hooks/use-navigation-guard.ts`
- Component: `apps/frontend/src/components/common/UnsavedChangesDialog.tsx`

Baseline capabilities needed:
- A `beforeunload` helper that activates only when “dirty” is true.
- A router blocker helper that:
  - detects a navigation attempt while dirty
  - pauses navigation
  - exposes `proceed()` and `reset()` so a dialog can drive the outcome
  - can be disabled in tests to avoid flaky/unsupported browser behaviors in Vitest/jsdom (or provides a simple opt-out flag).

**Note (important detail)**: TanStack Router provides `useBlocker` (experimental) with a resolver mode that returns `status`, `proceed`, and `reset`. This matches our needs for a custom confirmation dialog.

**Avoiding double prompts (explicit decision)**:
- We will implement one shared hook (e.g., “unsaved changes guard”) that owns both protections consistently:
  - browser refresh/close via an explicit `beforeunload` listener
  - SPA navigation blocking via `useBlocker({ withResolver: true, enableBeforeUnload: false })`
- This keeps the policy clear (“two protections”) and prevents accidentally registering two competing `beforeunload` handlers.

### 6.4 Per-feature wiring (pages covered by this plan)

#### A) Evaluation Template Wizard
Goals:
- Block sidebar/back navigation when `hasUnsavedChanges=true`.
- When blocked, show the existing “Leave the template builder?” dialog.
- Support:
  - Continue editing → cancels the pending navigation
  - Leave without saving → proceeds with navigation
  - Save as draft and leave → saves draft, then proceeds with navigation (to the originally clicked target)
- Add a footer “Save as draft and exit” action that appears when eligible (hidden otherwise) from Step 1 onward.

Draft save rules (from `bug-report-evaluation-form-save-draft.md`):
- Applies to create, import, and edit wizard modes.
- Footer “Save as draft and exit” is **hidden** until template name is non-empty (trimmed) **and** there are unsaved changes to save.
- Exit-dialog “Save as draft and leave” follows the same rule (hidden unless eligible).
- In edit mode, saving with `intent='save_draft'` is allowed and intentionally sets the template back to Draft.

Import-mode guardrail (approved):
- In import mode, draft save actions (footer or dialog) also require that the user has selected an import file (import has started).

Navigation intent rules (to prevent surprises):
- Footer “Save as draft and exit” → returns to the templates list (the current wizard exit behavior).
- If the dialog opened due to blocked navigation (sidebar/back), “Save as draft and leave” → saves draft, then proceeds to the originally requested destination.

State correctness:
- After a successful draft save, update the wizard baseline snapshot so `hasUnsavedChanges` becomes false and repeated prompts do not appear.

Design note:
- Today, the wizard’s exit dialog calls `onCancel()` (return to templates list).
- With route blocking, we must store and resolve a **pending navigation** target. That means the dialog must be able to “proceed to the pending route”, not only “exit to list”.
- Use a single dialog + state machine for both cases:
  - user-initiated exits (Back to templates / cancel actions), and
  - router-blocked navigation attempts (sidebar/back button).

#### B) Manual University Signup (Steps 1–3)
Goal:
- Add `beforeunload` warning for Step 1–3 when there is actual user-entered progress.

Definition of “progress” (simple, non-overengineered):
- Step 1: access code field is non-empty after trimming.
- Step 2: any key fields are non-empty after trimming (school ID, email, first/last name, username), or department/program selection is made.
- Step 3: password or confirm password is non-empty.

We will not add SPA route-blocking here unless the flow later adds navigation that would discard state, because currently the larger risk is refresh/tab close (in-memory draft).

#### C) University registration (register-university)
Goal:
- Replace passive warning-only behavior with real guards:
  - `beforeunload` when the form is dirty
  - router blocking with a consistent dialog when user tries to navigate away

Dirty detection:
- Prefer `react-hook-form` dirty state.
- Include attachments if they are outside RHF state (so “added a file” counts as unsaved input).

#### D) Evaluation assignment (AssignmentPage)
Goal:
- Add `beforeunload` + router blocking when the schedule form differs from initial state.

Dirty detection:
- Compare current `formState` to `INITIAL_FORM_STATE`.
- Include a small, explicit allowlist of other *submission-impacting* state outside `formState` (for example: mismatch override decisions), if present.
- Explicitly exclude UI-only state (dialogs open, previews, scrollers, “show manager”, etc.).

## 7) Risk review (gaps + how we avoid them)

### Risk 1: “Double prompts” or inconsistent prompting
**What can go wrong**: browser-level prompting and router-level prompting can overlap or behave inconsistently across pages.

Options:
1) Use a single shared hook that owns both concerns consistently (recommended).
2) Let each page implement its own prompting rules (not recommended; will drift).

Recommendation: **Centralize the policy in shared helpers** and keep page-level code limited to “here is my dirty flag”.

### Risk 2: Users forced to lose “within-view filters”
**What can go wrong**: resetting query params on sidebar nav means filters like `templateStatus` won’t be preserved when switching away and back.

Options:
1) Reset everything across views (approved; simplest, clean URLs).
2) Allowlist a few keys to preserve globally (higher complexity; easy to get wrong).

Recommendation (approved): **Reset by default**. If product feedback later requires preserving specific keys, add a small allowlist with tests.

### Risk 3: Wizard “Save draft” flow after clicking a sidebar item
**What can go wrong**: user clicks “Home”, sees dialog, clicks “Save as draft and leave”, but ends up back on templates list instead of Home (or vice versa).

Options:
1) Always return to templates list after saving draft (simpler, but violates the user’s intent).
2) Proceed to the originally requested navigation target after saving draft (matches acceptance criteria).

Recommendation: **Proceed to the originally requested target** after successful draft save.

### Risk 4: “Save then proceed” timing issues (async race)
**What can go wrong**: the user clicks a sidebar item, the “Unsaved Changes” dialog opens, and they choose “Save as draft and leave”. If we proceed with navigation too early (before the save succeeds), the app may navigate away even though saving failed, causing loss and confusion.

Requirement for the shared dialog’s “Save & leave” action:
1) Enter an `isSaving` UI state (disable buttons to prevent double clicks).
2) Await the save operation (promise).
3) Only call `proceed()` if the save resolves successfully.
4) If saving fails, call `reset()` (stay on the page), surface the error, and allow retry.

### Risk 5: Blocking triggers when the user didn’t really “change anything”
**What can go wrong**: auto-filled fields or default values mark the page as dirty and cause prompts too often.

Options:
1) Use library-provided dirty tracking carefully (RHF `isDirty`, wizard snapshot diffs).
2) Hand-roll per-field comparisons everywhere (easy to miss cases; more bugs).

Recommendation: **Use existing dirty signals** where available and keep manual “progress detection” only where necessary (manual signup steps).

### Risk 6: Tests become flaky due to navigation guards
**What can go wrong**: `beforeunload` and route blocking can cause unexpected behavior in tests (jsdom doesn’t perfectly emulate browser navigation).

Options:
1) Make the shared guard hook accept a `disabled` flag and default it to `import.meta.env.TEST` (recommended).
2) Leave guards always-on and patch tests later (not recommended; slows development and causes unreliable CI).

Recommendation: **Provide a clean test opt-out** in the shared hook so unit tests can focus on UI/state without browser quirks.

## 8) Work breakdown checklist (implementation tasks)

This checklist is intentionally organized into phases. Complete each phase (including quick validation) before moving to the next.

### Phase 1 — Shared guard + dialog (foundation)
- [x] Create `apps/frontend/src/hooks/use-navigation-guard.ts` to encapsulate `beforeunload` + TanStack Router blocking (resolver pattern).
- [x] Create `apps/frontend/src/components/common/UnsavedChangesDialog.tsx` (generic dialog UI, based on the wizard’s current dialog style).
- [x] Ensure the shared “Save & leave” path follows the required timing rules (save first, then proceed; failure stays put).
- [x] Ensure the shared guard can be disabled in tests (default to `import.meta.env.TEST`) to avoid jsdom/flaky behavior.

### Phase 2 — Sidebar + routing hygiene (stop sticky URLs)
- [x] Update `apps/frontend/src/components/layout/RoleSidebar.tsx` to stop inheriting current search params.
- [x] Ensure logo click uses the same clean search behavior (acts as “Return to Dashboard”).
- [x] Review `apps/frontend/src/routes/router.tsx` redirect behavior for missing/invalid `view` and prune known view-local keys on redirect to home.

### Phase 3 — Template Wizard (highest complexity integration)
- [x] Implement route blocking in `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx` using the existing `hasUnsavedChanges`.
- [x] Refactor the existing wizard unsaved dialog so it can resolve a pending navigation attempt (cancel/proceed).
- [x] Add footer “Save as draft and exit” starting at Step 1 **only when eligible** (hidden otherwise), based on the draft rules from the bug report.
- [x] Apply the same eligibility rules to the dialog’s “Save as draft and leave” action (hidden unless eligible).
- [x] Ensure draft saving works for edit mode and intentionally returns the template to Draft status.
- [x] Ensure successful draft save resets wizard “dirty” state (baseline snapshot update) to prevent repeat prompts.
- [x] In import mode, additionally require “file selected” before enabling any draft-save action (footer or dialog).
- [x] Split create/edit wizard “Questions” into two dedicated steps (“Likert Questions” + “Open-Ended Questions”) to stay consistent with import mode and reduce user confusion.
- [x] Ensure “Save template” (activate intent) exits back to the templates list on success and shows a toast indicating success or failure.
- [x] Fix the critical “Save template triggers unsaved-changes dialog and creates duplicates” bug by ensuring successful save paths bypass the blocker and navigate only after save completion.

### Addendum — Toast motion polish
- [x] Add a gentle toast slide-in/out animation (slide left on enter, right on exit) with responsive offsets and reduced-motion fallback.

### Addendum — Manual signup discard guard
- [x] Block external navigation on Steps 1–3 and use “Leave and discard inputs” (clears manual signup draft on leave).

### Phase 4 — Other guarded forms (apply shared policy)
- [x] Add `beforeunload` guards for manual signup steps:
  - `apps/frontend/src/routes/public/signup/verify-invitation.tsx`
  - `apps/frontend/src/routes/public/signup/account-details.tsx`
  - `apps/frontend/src/routes/public/signup/set-password.tsx`
- [x] Add `beforeunload` + router blocking to:
  - `apps/frontend/src/routes/public/signup/register-university.tsx`
  - `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`
  - (AssignmentPage) define a small explicit list of non-`formState` submission-impacting flags (if any) that should trigger the guard, and ensure UI-only state does not.

### Phase 5 — Tests + validation (prove no regressions)
- [x] Add/extend Vitest coverage for:
  - sidebar query-param reset behavior
  - wizard blocking on sidebar navigation
  - wizard footer “Save as draft and exit” eligibility/visibility rules (hidden unless name required + unsaved changes)
  - wizard exit dialog “Save as draft and leave” eligibility/visibility rules
  - “Save as draft and leave” proceeds to the originally clicked destination (and does not proceed if saving fails)
  - “Save template” exits without triggering the unsaved-changes dialog and does not double-submit (duplicate templates)
  - AssignmentPage guard only triggers on submission-impacting changes (not on UI-only state)
- [x] Run the repo’s standard gate at the final checkpoint: `make ci` (and `cd apps/frontend && npm run build`).

## 10) Post-implementation addendum (2026-01-27)

This section documents the specific high-severity issues discovered during initial QA, the root cause, and the concrete adjustments shipped so the plan stays aligned with actual behavior.

### A) Critical bug: “Save template” triggered the unsaved-changes dialog and created duplicates

**Observed behavior (create mode):**
- At the final “Review” step, clicking **Save template** showed the wizard’s “Leave the template builder?” dialog (as if the user tried to navigate away).
- Despite the dialog, the template was already created in the database.
- Clicking **Save template** again could create another copy (duplicate) with the same content but different IDs.

**Root cause (frontend sequencing + guard interaction):**
- The wizard was marking itself “clean” after submit, but the *exit navigation* path was still being treated as a guarded navigation.
- The template list page (`TemplatesPage`) previously auto-closed the wizard on submit. Combined with the wizard’s blocker, this could surface the unsaved dialog during a legitimate post-save exit, leaving the user on the wizard screen even though the backend had already persisted the template.
- With the wizard still on-screen, the user could re-click **Save template**, causing another create request and producing duplicates.

**Fix shipped (save-first, then allow-navigation):**
- The wizard now owns the activate flow via an explicit handler that:
  1) calls `handleSubmit('activate')`,
  2) shows a success/error toast based on result,
  3) exits to the templates list **only on true success** by using a one-shot “allow navigation” bypass for the blocker.
- Draft-save flows now also exit via the same one-shot bypass (instead of navigating while the blocker is still armed).
- The template list page no longer force-closes the wizard on submit; the wizard is the single source of truth for when it should exit.

**Key files touched:**
- Wizard logic + save/exit sequencing: `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx`
- Template list no longer auto-closes on submit: `apps/frontend/src/features/evaluations/admin/TemplatesPage.tsx`
- Regression test for “save exits without unsaved dialog”: `apps/frontend/src/test/evaluations/template-wizard-routing.test.tsx`

### B) Create/Edit parity: dedicated Open-Ended Questions step

**Observed behavior:**
- Import mode had a dedicated **Open-Ended Questions** step.
- Create/Edit mode previously mixed open-ended questions into the same step as rating questions, which caused confusion during QA and made the wizard feel inconsistent across modes.

**Fix shipped:**
- Create/Edit mode now mirrors import mode with a dedicated **Likert Questions** step and a dedicated **Open-Ended Questions** step.
- Review remains the final step for all modes.

**Key file touched:**
- Step structure + rendering: `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx`

### C) User feedback: activation toasts and exit behavior

**Requirement implemented:**
- After a successful **Save template / Import template / Update template** (activate intent), the wizard exits back to the templates list and shows a toast indicating the outcome.
- If activation is blocked and the template stays in Draft (activation blockers), the wizard remains on the review surface to show blockers and a toast indicates that it was saved as Draft.

## 9) What we are not doing yet (non-goals)

- No backend changes (unless a real blocker appears during implementation).
- No persistence for the manual signup draft across refresh (we can plan this as a later improvement if needed).
- No broad refactor of dashboard routing beyond what’s needed for clean URLs and guard correctness.
- No “save draft and keep editing” variant; draft saving in this plan is always “save then leave” (either to templates list or to the user’s requested destination).
