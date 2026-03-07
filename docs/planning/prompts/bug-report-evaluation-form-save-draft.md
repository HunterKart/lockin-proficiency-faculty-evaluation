# Bug Report: Evaluation Template Wizard Lacks an Explicit “Save as Draft” Action

**Date**: 2026-01-24
**Feature**: Evaluation Form Management (`/university-admin/dashboard?view=evaluation_form`)
**Severity**: High (Critical Feature Missing)

## Executive Summary

Administrators can’t explicitly save an in-progress evaluation template as a draft from the wizard’s main flow (Create/Import/Edit). The wizard footer does not provide a first-class “Save as draft” action during the flow, including at Step 1 where users often decide to stop and continue later. Today, the explicit draft-save action is only available inside an “unsaved changes” exit dialog.

This is a workflow and discoverability problem:
- Draft saving is supported (frontend payload + backend intent).
- Draft saving is not offered as a first-class action where users naturally expect it (the wizard footer, starting at Step 1).
- Users can miss the draft path entirely unless they try to exit via the wizard’s own exit controls.

Separately, the wizard currently protects browser refresh/close (via `beforeunload`), but it does not reliably intercept internal SPA navigation (e.g., sidebar clicks). That can prevent users from ever seeing the exit dialog where “Save as draft and leave” exists.

### Draft Save Rule (Recommended)
To avoid creating empty/meaningless drafts and unnecessary writes:
- “Save as draft and exit” should be **visible** starting at Step 1.
- It should be **disabled until**:
  - the template name is provided (non-empty after trimming), and
  - there are unsaved changes to save.

Default dropdown values alone should not enable draft saving.

## 1. Missing UI Element (Draft Action)

### Description
Across the wizard flow (starting at Step 1), the footer only provides navigation and the primary action:
- “Cancel” / “Back” / “Next”
- Final step primary action:
  - **Create Mode**: “Save template”
  - **Import Mode**: “Import template”
  - **Edit Mode**: “Update template”

There is no visible option to explicitly “Save as draft and exit” while the user is actively working.

### Scope (Recommended)
- **Create mode**: Show “Save as draft and exit” starting at Step 1.
- **Import mode**: Show “Save as draft and exit” starting at Step 1. (In practice, this becomes usable once the user provides a name; import Step 1 includes a name field after analysis/verification.)
- **Edit mode**: Show “Save as draft and exit” starting at Step 1.
  - If an admin saves with `intent='save_draft'`, the template status becomes **Draft** even if it was previously **Active**. This is intentional for workflows where multiple admins collaborate and want a clear “in progress / not final” state while edits are ongoing.
  - Note: the backend also enforces version conflict detection (a different admin’s update returns a conflict), so “save as draft” is a workflow signal, not a locking mechanism.

### Steps to Reproduce
1.  Navigate to `/university-admin/dashboard?view=evaluation_form`.
2.  Click "Create template" (or "Import form").
3.  On Step 1, observe the footer actions.
4.  Proceed to the final “Review” step and observe the footer actions.
5.  (After the fix) Leave the template name empty and verify the draft action remains disabled.

### Observed Behavior
-   The wizard footer does not offer a “Save as draft and exit” action on Step 1.
-   The final step also does not offer a “Save as draft and exit” action; it only offers the primary save action.

### Important Clarification (Current Behavior)
The primary save action in the footer triggers the “activate” path (`intent='activate'`). However, the backend can still store the template as **Draft** when it is not “activation-ready” (i.e., it has blockers). This means some users may *sometimes* see a draft result even though they didn’t choose “save draft” intentionally.

This is still a UX problem because:
- Users cannot *choose* to save a draft on purpose.
- Users cannot predict whether clicking “Save template” will activate or become draft.
- The wizard copy and button labels don’t communicate this nuance clearly.

### Root Cause Analysis
-   **File:** `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx`
-   **Code Block:** Footer rendering logic does not render a “Save as draft and exit” action on any step. The final step only renders the primary save button that calls `handleSubmit('activate')`.
-   **Existing Capability:** The component already supports `intent='save_draft'` and has a `handleSaveDraftAndExit()` helper, but it is only exposed inside the “Leave the template builder?” dialog.

### Evidence (Current Code)
- Wizard footer final action: `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx:2523`
- Draft save handler exists: `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx:1296`
- Draft action is only in exit dialog: `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx:2955`
- Browser refresh/close protection exists: `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx:836`
- Draft saving is supported by API payload: `apps/frontend/src/api/evaluations/templates.ts:78`
- Draft saving is supported by backend schema/service: `apps/backend/app/schemas/evaluations/templates.py:46` and `apps/backend/app/services/evaluations/templates.py:231`
- Existing test proves “Save as draft and leave” works via the exit dialog: `apps/frontend/src/test/evaluations/template-wizard-routing.test.tsx:257`

### Recommended Fix
Add a secondary action button to the wizard footer starting at Step 1 to trigger the existing draft flow. This allows users to stop at the step they are on (including Step 1) and continue later.

**Button behavior:** Save as draft and exit back to the templates list (reuse `handleSaveDraftAndExit()`).

This avoids introducing a second “save” mode (save-and-stay vs save-and-exit), and it matches an existing tested flow.

### Expected Behavior
- The wizard footer provides an explicit “Save as draft and exit” action starting at Step 1 (and remains available through the flow).
- Choosing “Save as draft and exit” saves the template with `intent='save_draft'` and returns the user to the templates list.
- The “Save as draft and exit” action is disabled until:
  - the template name is provided (non-empty after trimming), and
  - there are unsaved changes to save.

### Acceptance Criteria (Done When)
- The wizard footer (starting at Step 1) includes a secondary action: “Save as draft and exit”.
- The existing primary action remains unchanged:
  - Intermediate steps: “Next”
  - Final step: “Save template” / “Import template” / “Update template”
- Clicking “Save as draft and exit”:
  - Sends a request using `intent='save_draft'`.
  - On success, closes the wizard and returns to the templates list view.
  - Uses existing loading/disabled states so the user can’t double-submit.
- “Save as draft and exit” stays disabled until the template name is provided (non-empty after trimming) and there are unsaved changes to save. Default dropdown values do not count as “user input” for enabling draft saving.
- In edit mode, saving with `intent='save_draft'` is allowed and results in a Draft status (even if the template was previously Active).
- The change does not require backend updates (only UI/flow wiring).

**Suggested Implementation (Conceptual):**
```tsx
{stepIndex >= 0 ? (
  <>
    <Button
      variant="outline"
      type="button"
      onClick={() => handleSaveDraftAndExit()}
      disabled={
        isSubmitting ||
        isImporting ||
        isSavingDraftToExit ||
        name.trim().length === 0 ||
        !hasUnsavedChanges
      }
    >
      Save as draft and exit
    </Button>
    {/* Primary action remains step-specific: Next on intermediate steps; Save/Import/Update on final */}
  </>
) : null}
```

---

## 2. Context & Alignment

-   **Backend Support**: The backend supports `intent: 'activate' | 'save_draft'` and will set status appropriately.
-   **Frontend Support**: The wizard already builds payloads with `intent` and already implements `handleSaveDraftAndExit()`.
-   **Impact**: Adding an explicit footer draft action is low-risk, high-value, and does not require backend changes.

## Technical Debt / Cleanup
If the product later wants “Save draft and keep editing”, introduce it as a separate follow-up change (it requires clearer UI feedback, snapshot updates, and more nuanced user expectations).

---

## 3. Critical Interaction Gap (Hidden Draft Option)

### Analysis of "Missing" Draft Functionality
The draft action exists, but it is hidden inside an exit dialog, making it easy for users to miss.

**The Critical Failure:**
Because the app does not consistently block internal navigation when there are unsaved changes, users can lose work without seeing this dialog (and therefore never see “Save as draft and leave”).

**Conclusion:**
Fixing navigation guards helps prevent data loss, but it does not solve discoverability. The wizard should still provide an explicit “Save as draft” action in the main footer so users never have to “try to leave” just to find draft saving.
