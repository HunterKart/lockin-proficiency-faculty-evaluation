# Bug Report & Policy: System-Wide Navigation Guards & Routing Consistency

**Date**: 2026-01-24
**Scope**: All forms with unsaved input (Evaluation Wizard, Manual Signup, etc.)
**Severity**: High (Data Loss / UX Frustration)

## Executive Summary

The application currently suffers from data loss risks during navigation. While some components handle browser refresh (`beforeunload`), they fail to intercept internal Single Page Application (SPA) navigation (e.g., clicking sidebar links, browser Back button).

Additionally, the sidebar's link generation logic creates "sticky" states where query parameters from one view (like `templateMode=create`) accidentally contaminate other views or persist when the user intends to reset the current view.

This document defines the **System-Wide Navigation Guard Policy** and the **Sidebar Routing Fix (Option B)** required to resolve these issues comprehensively.

---

## 1. The Policy: System-Wide Navigation Guards

**Requirement:** Any screen that accepts user input must prevent accidental data loss from *both* system-level actions (Refresh/Close) and application-level actions (Sidebar/Back/Link clicks).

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
    -   **Behavior:** Custom application Dialog (shadcn/ui `AlertDialog`).
    -   **UI Standard:** Must use a consistent "Unsaved Changes" dialog with a **concise yet descriptive warning** (e.g., "You have unsaved changes. If you leave this page, your progress will be lost.") to ensure users clearly understand the consequence of proceeding.

### Identified Gaps (To Be Fixed)

| Feature Area | Status | Missing Protection |
| :--- | :--- | :--- |
| **Evaluation Form Wizard** | ⚠️ Partial | Has `beforeunload`, but **missing `useBlocker`**. Sidebar/Back clicks cause immediate data loss. |
| **Manual University Signup** | ⚠️ Partial | Steps 1-3 have a "post-refresh" discard warning but **no active navigation blocking**. Needs both `beforeunload` and `useBlocker`. |
| **University Registration** | ⚠️ Confirmed | Missing both `beforeunload` and `useBlocker`. Relies on a passive warning banner. |
| **Evaluation Assignment** | ⚠️ Confirmed | Uses local state (`formState`) but lacks any navigation protection. |

---

## 2. The Fix: Sidebar Routing Logic (Option B)

### Description of Issue
The current sidebar implementation blindly merges the *current* URL parameters into *new* links using logic like `{ ...currentSearch, view: targetView }`.

**Consequences:**
1.  **Stuck in Modes:** If a user is in `?view=evaluation_form&templateMode=create` and clicks "Evaluation Form" in the sidebar to restart, the `templateMode` persists, trapping them in the wizard.
2.  **Cross-View Contamination:** If a user is in the wizard and clicks "Home" (`?view=home`), the URL becomes `?view=home&templateMode=create`. This is messy and can cause bugs if they return to the evaluation view later.

### Recommended Fix: "Option B" (System-Wide Reset)
Top-level navigation should represent a "Clean State" unless explicitly designed otherwise.

**Implementation Plan:**
-   **File:** `frontend/src/components/layout/RoleSidebar.tsx`
-   **Action:** Update `buildViewSearch` to **stop inheriting current parameters**.
-   **New Logic:**
    -   Sidebar links (and the "Proficiency" Logo) should strictly point to `{ view: targetView }`.
    -   Specific exceptions (if any) must be whitelisted, not inherited by default.

---

## 3. Implementation Checklist

> **Disclaimer:** The implementation checklist below provides a baseline for addressing the identified gaps. However, these tasks can be further fleshed out and expanded during implementation. This document's primary purpose remains a proper report on existing bug issues and a comprehensive codebase analysis to ensure alignment and precision in future changes.

### A. Sidebar & Layout
- [ ] **RoleSidebar.tsx**: Change `buildViewSearch` to create clean links (remove `...currentSearch`).
- [ ] **RoleSidebar.tsx**: Ensure the "Proficiency" logo also resets params (acts as "Return to Dashboard").

### B. Evaluation Form Wizard
- [ ] **TemplateWizard.tsx**: Implement `useBlocker` from `@tanstack/react-router`.
- [ ] **TemplateWizard.tsx**: Hook `useBlocker` to the existing `hasUnsavedChanges` state.
- [ ] **TemplateWizard.tsx**: Show the existing "Unsaved Changes" dialog when blocked.

### C. Manual University Signup
- [ ] **Signup Routes** (`frontend/src/routes/public/signup/*.tsx`):
    -   Identify the form components for Steps 1, 2, and 3.
    -   Add `useBlocker` logic to detect dirty state.
    -   Implement `beforeunload` listener for these steps.
    -   Ensure the "Unsaved Changes" dialog matches the Evaluation Wizard's design.

### D. Consistent UI
- [ ] **Shared Component**: Ensure the "Unsaved Changes" dialog is reusable (or standard `AlertDialog`) so Manual Signup and Evaluation Wizard look identical. Define standard copy that clearly warns: "If you leave, your progress will be lost."

### E. Other Forms (To Be Scheduled)
- [ ] **University Registration**: Add `useBlocker` and `beforeunload` to `frontend/src/routes/public/signup/register-university.tsx`.
- [ ] **Evaluation Assignment**: Add `useBlocker` and `beforeunload` to `frontend/src/features/evaluations/admin/AssignmentPage.tsx`.