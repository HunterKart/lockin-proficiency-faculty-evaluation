# Bug Report & Policy: System-Wide Navigation Guards & Routing Consistency

**Date**: 2026-01-24
**Scope**: All forms with unsaved input (Evaluation Wizard, Manual Signup, etc.)
**Severity**: High (Data Loss / UX Frustration)

## Executive Summary

The application currently risks user data loss during navigation. One area (the Evaluation Template Wizard) protects browser refresh/tab close (`beforeunload`), but it does not consistently intercept internal Single Page Application (SPA) navigation (e.g., clicking sidebar links), which can cause immediate data loss.

Additionally, the sidebar's link generation logic creates "sticky" states where query parameters from one view (like `templateMode=create`) accidentally contaminate other views or persist when the user intends to reset the current view.

This document defines the **System-Wide Navigation Guard Policy** and the **Sidebar Routing Fix (Option B)** required to resolve these issues comprehensively.

---

## 1. The Policy: System-Wide Navigation Guards

**Requirement:** Any screen that accepts user input should prevent accidental data loss from:
- **System-level actions**: browser refresh, tab close, browser quit.
- **In-app navigation**: clicking sidebar links, dashboard logo, and other internal navigation.

### Scope of "Inputted Information"
-   **Trigger:** Any "form-level" dirty state (inputs, selects, textareas, file uploads).
-   **Exclusion:** Temporary UI toggles (e.g., expanding a section), view filters, or search bars in list views.

### Mechanism Standard
To ensure consistent behavior, implementation must pair two mechanisms:

1.  **System Guard (`beforeunload`)**:
    -   **Purpose:** Protects against browser refresh, tab close, or quitting the browser.
    -   **Behavior:** Browser-native confirmation dialog (text is browser-controlled).

2.  **Router Guard (`useBlocker`)**:
    -   **Purpose:** Protects against internal SPA navigation (Sidebar clicks, Back button, Logo click).
    -   **Behavior:** Custom application confirmation dialog.
    -   **UI Standard:** Use a consistent “Unsaved Changes” dialog with clear copy, such as:
        - “You have unsaved changes. If you leave this page, your progress will be lost.”

> Note: The current Evaluation Template Wizard already has an “Unsaved Changes” dialog implemented using the project’s `Dialog` component, not `AlertDialog`. For consistency and minimal churn, the recommended approach is to reuse/extract that existing pattern rather than introducing a second dialog style.

### Identified Gaps (To Be Fixed)

| Feature Area | Status | Missing Protection |
| :--- | :--- | :--- |
| **Evaluation Form Wizard** | ⚠️ Partial | Has `beforeunload`, but **missing `useBlocker`**. Sidebar/Back clicks cause immediate data loss. |
| **Manual University Signup** | ⚠️ Partial | Steps 1–3 store progress in an in-memory draft, so **normal in-app navigation does not immediately wipe data**, but **refresh/tab close does**. Needs `beforeunload` (and optionally a blocker for internal route changes if added later). |
| **University Registration** | ⚠️ Confirmed | Missing both `beforeunload` and `useBlocker`. Relies on a passive warning banner. |
| **Evaluation Assignment** | ⚠️ Confirmed | Uses local state (`formState`) but lacks any navigation protection. |

### Evidence (Current Code)
- Wizard has `beforeunload`: `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx:836`
- Wizard unsaved-changes dialog exists (triggered by wizard exit controls): `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx:2928`
- Sidebar inherits query params by default: `apps/frontend/src/components/layout/RoleSidebar.tsx:118`
- Router redirects can preserve search params for invalid/missing view: `apps/frontend/src/routes/router.tsx:184`
- Manual signup draft is stored in memory (lost on refresh): `apps/frontend/src/lib/manual-signup/draft.ts:34`
- University registration only shows a passive warning (“Your entries are not saved…”): `apps/frontend/src/routes/public/signup/register-university.tsx:1125`
- Evaluation assignment uses local state and has no guards: `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx:117`
- Edit mode error banner appears when `templateId` is missing/invalid: `apps/frontend/src/features/evaluations/admin/TemplateWizardPage.tsx:86`
- Edit-mode template ID parsing requires a numeric string; invalid values become “missing identifier”: `apps/frontend/src/features/evaluations/admin/TemplatesPage.tsx:90`

### Quick Reproduction Examples (Current Bugs)

1) **Evaluation Template Wizard: internal navigation loses work**
   - Go to `/university-admin/dashboard?view=evaluation_form`.
   - Click “Create template”, type a template name.
   - Click a different sidebar item (e.g., “Home”).
   - Result: navigation happens immediately and the wizard’s “Unsaved Changes” dialog does not appear.

2) **Sidebar query param “stickiness”**
   - While in the wizard (`?view=evaluation_form&templateMode=create`), click “Home” in the sidebar.
   - Result: URL can become `?view=home&templateMode=create` (and other wizard params can linger).
   - Clicking “Evaluation Form” can keep `templateMode` around, which prevents a clean restart of the evaluation form view.

3) **Severe: returning from other pages can break edit mode**
   - Go to `/university-admin/dashboard?view=evaluation_form` and open an existing template in **Edit** mode.
   - Click another sidebar page (e.g., “Evaluation Assignment”), then click “Evaluation Form” again.
   - Result: the app can land back on the edit wizard route but with a corrupted or unreadable `templateId`, which triggers the “Missing template identifier” error screen instead of returning to the templates list.
   - Evidence screenshot captured during QA (not retained in the repository) showed an odd `templateId=...` value and the page message “Missing template identifier. Return to the templates list and try again.”

---

## 2. The Fix: Sidebar Routing Logic (Option B)

### Description of Issue
The current sidebar implementation blindly merges the *current* URL parameters into *new* links using logic like `{ ...currentSearch, view: targetView }`.

**Consequences:**
1.  **Stuck in Modes:** If a user is in `?view=evaluation_form&templateMode=create` and clicks "Evaluation Form" in the sidebar to restart, the `templateMode` persists, trapping them in the wizard.
2.  **Cross-View Contamination:** If a user is in the wizard and clicks "Home" (`?view=home`), the URL becomes `?view=home&templateMode=create`. This is messy and can cause bugs if they return to the evaluation view later.
3.  **Broken Edit Return:** When leaving edit mode and coming back via the sidebar, the retained `templateMode` + `templateId` can result in a missing/invalid template identifier and show an error screen instead of the templates list.

### Recommended Fix: "Option B" (System-Wide Reset)
Top-level navigation should represent a “clean state” by default. This repo already preserves “within-view” filters when switching between the Evaluation Templates list and the wizard (that behavior is handled inside the evaluation templates page). The sidebar does not need to carry over arbitrary query params to achieve that.

**Implementation Plan:**
-   **File:** `apps/frontend/src/components/layout/RoleSidebar.tsx`
-   **Action:** Update `buildViewSearch` to **stop inheriting current parameters**.
-   **New Logic:**
    -   Sidebar links (and the “Proficiency” Logo) should strictly point to `{ view: targetView }`.
    -   Do **not** preserve unknown query params by default.
    -   If the product later requires preserving specific keys across top-level navigation, add an explicit allowlist (small and intentional), not “inherit everything”.

### Known Nuance (Follow-up Candidate)
Even after the sidebar stops inheriting query params, the dashboard route’s redirect logic currently preserves existing search params when it repairs missing/invalid `view`. That is useful for some flows, but it can also keep unrelated keys around. If “clean URLs” becomes a broader goal, consider pruning known “view-local” keys (like `templateMode`) when redirecting to `view=home`.

---

## 3. Implementation Checklist

> **Disclaimer:** The implementation checklist below provides a baseline for addressing the identified gaps. However, these tasks can be further fleshed out and expanded during implementation. This document's primary purpose remains a proper report on existing bug issues and a comprehensive codebase analysis to ensure alignment and precision in future changes.

### A. Sidebar & Layout
- [ ] **RoleSidebar.tsx**: Change `buildViewSearch` to create clean links (remove `...currentSearch`).
- [ ] **RoleSidebar.tsx**: Ensure the "Proficiency" logo also resets params (acts as "Return to Dashboard").

**Expected Behavior**
- Clicking any sidebar navigation item moves to the requested `view` without carrying over unrelated query params from the current view.
- The dashboard logo behaves the same way (clean navigation to `view=home`).

**Acceptance Criteria (Done When)**
- Starting from `/university-admin/dashboard?view=evaluation_form&templateMode=create`:
  - Clicking “Home” results in `/university-admin/dashboard?view=home` (no `templateMode` remains).
  - Clicking “Evaluation Form” results in `/university-admin/dashboard?view=evaluation_form` unless the user explicitly enters wizard mode from the templates page controls.
- Sidebar link generation does not inherit `templateMode`, `templateId`, or other “view-local” keys by default.
- If the user leaves edit mode via the sidebar and returns to “Evaluation Form”, they land on the templates list (not an edit screen with “Missing template identifier”).

### B. Evaluation Form Wizard
- [ ] **TemplateWizard.tsx**: Implement `useBlocker` from `@tanstack/react-router`.
- [ ] **TemplateWizard.tsx**: Hook `useBlocker` to the existing `hasUnsavedChanges` state.
- [ ] **TemplateWizard.tsx**: Show the existing “Unsaved Changes” dialog when blocked (reuse the current dialog pattern).
- [ ] **TemplateWizard.tsx**: Ensure “Save as draft and exit” is available in the footer starting at Step 1 (see `bug-report-evaluation-form-save-draft.md`).

**Expected Behavior**
- If the user has unsaved changes, in-app navigation attempts (sidebar click, browser back, internal route change) show the existing “Leave the template builder?” dialog instead of navigating immediately.

**Acceptance Criteria (Done When)**
- With `hasUnsavedChanges=true`:
  - Attempting to navigate away via the sidebar does not navigate immediately.
  - The “Leave the template builder?” dialog appears.
  - “Continue editing” cancels the navigation.
  - “Leave without saving” proceeds with navigation and discards changes.
  - “Save as draft and leave” saves via `intent='save_draft'` and then proceeds with navigation on success.
- Browser refresh/tab close still triggers the native `beforeunload` confirmation.
- The wizard footer offers “Save as draft and exit” starting at Step 1 so users do not have to “try leaving” to discover draft saving.
- The wizard footer “Save as draft and exit” action is disabled until the template name is provided (non-empty after trimming) and there are unsaved changes to save. Default dropdown values do not count as enabling input.
- The “Save as draft and leave” button inside the unsaved-changes dialog follows the same rule (disabled until template name is present).
- Edit mode supports “Save as draft” and will set the template back to Draft on save (intentional workflow behavior).

### C. Manual University Signup
- [ ] **Signup Routes** (`apps/frontend/src/routes/public/signup/*.tsx`):
    -   Identify the form components for Steps 1, 2, and 3.
    -   Implement `beforeunload` listener for these steps (because progress is in-memory and refresh/close loses it).
    -   Optional: add a route blocker only if/when these pages gain internal navigation that can discard state.

**Expected Behavior**
- If the user has entered information in Steps 1–3, refreshing or closing the tab warns them that progress will be lost.

**Acceptance Criteria (Done When)**
- After typing into Step 1 / Step 2 / Step 3:
  - Refresh/tab close triggers the native browser `beforeunload` confirmation.
  - The warning is only active when there is actual user-entered progress (not on an untouched form).

### D. Consistent UI
- [ ] **Shared Component**: Extract a reusable “Unsaved Changes” dialog component (based on the existing wizard dialog) so guarded pages share the same wording and actions. Keep copy simple: “You have unsaved changes. If you leave, your progress will be lost.”

**Expected Behavior**
- All guarded pages display the same confirmation dialog pattern and wording.

**Acceptance Criteria (Done When)**
- Pages that implement route blocking share one reusable dialog component (or a shared helper) rather than re-implementing copy and button sets.
- Copy is consistent and user-friendly (no jargon).

### E. Other Forms (To Be Scheduled)
- [ ] **University Registration**: Add `useBlocker` and `beforeunload` to `apps/frontend/src/routes/public/signup/register-university.tsx`.
- [ ] **Evaluation Assignment**: Add `useBlocker` and `beforeunload` to `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`.

**Expected Behavior**
- University registration and evaluation assignment flows warn on refresh/close and block internal navigation when user input would be lost.

**Acceptance Criteria (Done When)**
- In `register-university.tsx`:
  - If the form has been edited, refresh/tab close triggers `beforeunload`.
  - If the user attempts to navigate away (router navigation), a confirmation dialog appears and prevents immediate navigation.
- In `AssignmentPage.tsx`:
  - If the schedule form state differs from its initial state, refresh/tab close triggers `beforeunload`.
  - Sidebar navigation attempts show a confirmation dialog and prevent immediate navigation.
