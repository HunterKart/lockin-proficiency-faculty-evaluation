# Bug Report: Missing "Save as Draft" Functionality in Evaluation Form Wizard

**Date**: 2026-01-24
**Feature**: Evaluation Form Management (`/university-admin/dashboard?view=evaluation_form`)
**Severity**: High (Critical Feature Missing)

## Executive Summary

The "Save as Draft" functionality, a critical feature for allowing administrators to save incomplete work without activating it, is currently missing from the Evaluation Form Wizard interface (both "Create" and "Import" modes).

While the backend and internal logic support draft saving, the button to trigger this action is absent from the wizard's footer on the final step. Currently, users can only "Save/Activate" or "Import/Activate", forcing them to either complete the form fully or abandon their progress (unless they try to navigate away and catch the unsaved changes dialog).

## 1. Missing UI Element (Draft Action)

### Description
The final step of the wizard (Review) only displays a single primary action button:
-   **Create Mode**: "Save template" (which implies activation/completion).
-   **Import Mode**: "Import template" (which implies activation).
-   **Edit Mode**: "Update template".

There is no visible option to explicitly "Save as Draft".

### Steps to Reproduce
1.  Navigate to `/university-admin/dashboard?view=evaluation_form`.
2.  Click "Create template" (or "Import form").
3.  Proceed through the steps until the final "Review" step.
4.  Observe the footer actions.

### Observed Behavior
-   Only "Back" and the primary "Save/Import" buttons are visible.
-   Users who want to save their work for later without activating cannot do so explicitly.

### Root Cause Analysis
-   **File:** `frontend/src/features/evaluations/admin/TemplateWizard.tsx`
-   **Code Block:** Footer rendering logic (approx. lines 2500-2550).
-   **Missing Logic:** The conditional rendering for the final step (`stepIndex === steps.length - 1`) only renders the primary `Button` configured to call `handleSubmit('activate')`.
-   **Existing Capability:** The component *already* has a `handleSaveDraftAndExit` function and supports `intent='save_draft'`, but this is only exposed via the "Unsaved Changes" dialog, not as a primary workflow action.

### Recommended Fix
Add a secondary button to the footer on the final step (and potentially earlier steps if "Save and Exit" is desired throughout) to trigger `handleSubmit('save_draft')`.

**Suggested Implementation:**
```tsx
{stepIndex === steps.length - 1 ? (
  <>
    <Button
      variant="outline"
      type="button"
      onClick={() => handleSaveDraftAndExit()} // Or a dedicated handleSaveDraft() that doesn't force exit if not desired
      disabled={isSubmitting || isImporting || isSavingDraftToExit}
    >
      Save as draft
    </Button>
    <Button
      type="button"
      onClick={() => handleSubmit('activate')}
      // ... existing props
    >
      {/* ... existing labels */}
    </Button>
  </>
) : null}
```

---

## 2. Context & Alignment

-   **Backend Support**: The backend API (`TemplateUpsertPayload`) supports `intent: 'activate' | 'save_draft'`. Saving as draft correctly sets the template status to `draft`.
-   **Frontend State**: The `isSavingDraftToExit` state exists but is currently only used by the "Unsaved Changes" dialog.
-   **Impact**: Reinstating this button is a low-risk, high-value fix that restores intended functionality without requiring backend changes.

## Technical Debt / Cleanup
Ensure that `handleSaveDraftAndExit` (or a new handler) properly handles the UI feedback (e.g., toast notification) and navigation (redirecting to the list view) consistent with the primary save action.

---

## 3. Critical Interaction Gap (Hidden Draft Option)

### Analysis of "Missing" Draft Functionality
Investigation confirms that a "Save as draft and leave" button **technically exists** within the codebase, but it is buried inside the "Unsaved Changes" confirmation dialog (`frontend/src/features/evaluations/admin/TemplateWizard.tsx`).

**The Critical Failure:**
Because the application is currently missing proper **Navigation Guards** (as detailed in `bug-report-system-navigation-guards.md`), this dialog **fails to appear** when a user navigates away using the sidebar or browser back button. The user is instantly redirected, and the data is lost, meaning they never get the *chance* to see the "Save as Draft" option.

**Conclusion:**
The feature "seems missing" because its primary entry point (the interception of an exit attempt) is broken. Fixing the navigation guards will restore access to this option, but exposing a dedicated "Save as Draft" button in the footer (as recommended in Section 1) remains vital for discoverability and usability, ensuring users don't have to "try to leave" just to save their work.
