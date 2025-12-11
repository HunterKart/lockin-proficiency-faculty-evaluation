# UX/UI Deep Dive Report: Import Workflow & Error Handling Strategy

## 1. Executive Summary

The current import workflow within the Template Wizard (Import Mode) suffers from a "Split Experience" that creates unpredictability and user disorientation. Currently, the system branches into two radically different behaviors based on the parser's result: it either automatically skips validation (Success Path) or blocks the user with a modal (Error Path).

At a deeper level, this split behavior makes it difficult for users to form a stable mental model of the import flow. The same action ("generate preview") can produce two completely different navigation outcomes depending on invisible internal conditions like structural warnings.

**Core Recommendation:** We must abolish the "Auto-Skip" logic. We will replace the blocking Modal and the automatic navigation with a unified **"Pre-Flight Summary"** state that always occurs on Step 1. Every import, regardless of warnings, should pass through this summary state so the user can consciously review what the system found before proceeding.

## 2. Deep Analysis of Current Behavior & Issues

### A. The "Auto-Skip" Phenomenon (Success Path)

-   **Current Behavior:** If the parser detects no _structural_ errors, the system immediately forces the user from Step 1 (Upload) to Step 2 (Criteria Editor).
-   **The Problem (Change Blindness):** This transition happens so fast that users often miss "Low Severity" warnings. For example, if the parser normalizes weights (e.g., rounding 33.33% to 33%) or defaults a question category, the user is unaware that data transformation occurred. They assume the import was a 100% perfect match, leading to potential data integrity issues later in the evaluation process.
-   **The Problem (Loss of Control):** Technical users (University Admins) often want to verify _what_ the system found (e.g., "Did it catch all 15 questions?") before they commit to editing. Auto-skipping robs them of this verification step.

### B. The "Modal Dead-End" (Error Path)

-   **Current Behavior:** If _structural_ errors are found, a modal dialog interrupts the user. The modal contains a "Continue to preview" button.
-   **The Problem (State Confusion):** When the user clicks "Continue" inside the modal, the modal closes, but the system dumps the user back onto Step 1 with no clear indication of what happened. This creates a "False Floor"—the user clicked "Continue," expecting progress, but the UI remained static. This is confusing for non-technical users and frustrating for technical users.

In both paths, the underlying issue is that the "real" state of the system (what was parsed, which warnings exist, what changed) is not clearly surfaced in a single, stable, on-screen summary. Users are either moved forward too quickly or left staring at the same step with little sense of how the system has changed underneath them.

## 3. Detailed Recommendations: The Unified Summary Flow

To resolve the inconsistency, every upload scenario must follow the exact same linear path. We effectively turn Step 1 into a two-phase process: **Selection** and **Analysis**.

### The New Workflow Logic

1.  **Phase 1: Analysis Trigger**

    -   The user uploads a file and clicks **[Analyze File]**.
    -   _Crucial Change:_ The system does **not** navigate away. It stays on Step 1.

2.  **Phase 2: The Result Card (The "Summary State")**

    -   Instead of a modal, a dedicated **Result Card** component renders dynamically below the analysis button. This card handles three distinct states:

    -   **Scenario A: Success (Green Banner)**

        -   **Content:** "✔ Analysis Complete. Found [X] Criteria, [Y] Questions."
        -   **UX Goal:** Confidence. It confirms the parser read the file correctly.
        -   **Action:** The primary button changes to **[Proceed to Editor]**.

    -   **Scenario B: Warnings (Yellow Banner)**

        -   **Content:** "⚠ Analysis Complete with Notes." It lists non-blocking issues (e.g., "3 Questions were uncategorized," "Weights normalized").
        -   **UX Goal:** Transparency. It forces the user to acknowledge adjustments.
        -   **Action:** The primary button changes to **[Review in Editor]**.

    -   **Scenario C: Critical Failure (Red Banner)**
        -   **Content:** "❌ Analysis Failed." Lists specific structural reasons (e.g., "File corrupted," "Encoding unrecognized").
        -   **UX Goal:** Clarity. It explains why they cannot proceed.
        -   **Action:** The primary button becomes **Disabled** until a valid file is re-uploaded.

3.  **Phase 3: Conscious Navigation**
    -   The user must manually click **[Proceed]** to enter Step 2. This manual click serves as the user's "digital signature" that they accept the import results.

## 4. Implementation Rationale

-   **Cognitive Load Reduction:** By removing the branching logic (sometimes a jump, sometimes a modal), we create a predictable rhythm: _Upload → Analyze → Verify → Proceed_. Users learn this pattern quickly.
-   **Safety Net:** The "Yellow State" ensures that Admins are aware of low-severity changes. This prevents the "I didn't know the system changed my weights" complaint during the grading period.
-   **Stronger Sense of Control:** Requiring an explicit "Proceed" action after the Pre-Flight Summary reinforces that the admin is in charge of when to move into the editor. This is especially important for technical users who want to double-check counts and warnings.
-   **Better Alignment With Actual Behavior:** The Pre-Flight Summary mirrors what the system already knows (criteria, questions, warnings, structural issues). Surfacing that knowledge on Step 1 reduces surprises later in the Criteria and Questions steps.

---

## 5. Pre-Implementation Directive: Analysis & Verification Protocol

**To the AI Agentic Coding Tool & Developer:**

Before generating any code or applying changes based on this report, you are instructed to perform a rigorous "Pre-Code Analysis Phase." Do not rush into execution.

1.  **Critical Evaluation:** Read this entire report. Question the recommendations. Do they solve the root cause? Do they introduce new friction points? If a recommendation seems flawed or incomplete, flag it immediately for user review.
2.  **Codebase Investigation:** Explore the existing file structure. Identify the specific files responsible for the current state machine (e.g., where `structural_warnings.length` triggers the modal). Map out which components handle the navigation logic.
3.  **Gap Analysis:** Identify potential regressions. For example, if we remove the auto-skip, how does this affect existing automated tests? Does the API return the necessary summary data (counts of questions/criteria) to populate the new "Result Card," or do we need backend adjustments?
4.  **Planning Documentation:** Create a robust implementation plan or technical specification document. This plan must list the specific files to be modified, the new state variables required (e.g., `isAnalysisComplete`, `importStatus`), and a step-by-step task list.

Only after this deep analysis and planning phase is approved should you proceed to code execution.

---

## 6. Implementation Notes & Affected Areas

The recommendations above are intentionally high-level and UX-focused. To ground them in the current codebase, the following areas are most likely to be affected:

-   **Frontend – Import Wizard (React)**
    -   `frontend/src/features/evaluations/admin/TemplateWizard.tsx`
        -   Import Mode Step 1 logic (look for `stepIndex === 0` and `isImportMode`).
        -   Import-related state: `importFile`, `importWarnings`, `structuralWarnings`, `warningDialogOpen`, `hasGeneratedPreview`, `hasPendingWarningGate`, `importError`.
        -   Preview handler: `handleGeneratePreview` (currently responsible for calling the preview API and, in some cases, advancing steps).
        -   Navigation gating: `canProceedFromFirstStep`, `handleWarningDialogContinue`, and any code that mutates `stepIndex` based on preview results.
        -   Warning modal: the dialog that surfaces structural warnings and exposes the "Continue to preview" action.
    -   `frontend/src/features/evaluations/admin/TemplateWizardPage.tsx`
        -   Hosts the wizard and passes `mode="import"` along with `onImportPreview`/`onImportMetadata` props. This file should not require major changes but is part of the import flow surface area.

-   **Frontend – API & Types**
    -   `frontend/src/api/evaluations/templates.ts`
        -   `TemplateImportPreview` and `TemplateImportPreviewResponse` (source of criteria/questions/warnings/structural_warnings used to populate the Pre-Flight Summary).
        -   `importTemplatePreview` function (used by `handleGeneratePreview`).

-   **Backend – Import Endpoints**
    -   `backend/app/api/v1/endpoints/evaluations_templates.py`
        -   `import_template_preview` and `import_template_metadata` endpoints, including error handling for unsupported types, size limits, and parse errors.
        -   Ensure the importer continues to populate `warnings`, `structural_warnings`, and any suggested metadata fields (e.g., `suggested_name`) that will appear in the summary state.

-   **Tests & Fixtures**
    -   Frontend API mocks in `frontend/src/test/api/evaluations.ts` for template import preview and example preview.
    -   Backend tests in `backend/tests/api/test_evaluation_templates.py` for:
        -   Import example preview (`test_import_example_preview_returns_structure`).
        -   Import example download endpoints.
    -   When implementing the Pre-Flight Summary, update or add tests to assert:
        -   The three summary states (Success, Warnings, Failure) render correctly on Step 1.
        -   Step 2 cannot be reached until a successful preview has completed and any required warning gates have been cleared.

**Assumptions & Risks to Confirm**

-   In Import Mode, there is no requirement to bypass parsing and jump straight into manual template creation. If such a requirement exists, it may need a separate mode or explicit “manual-only” path.
-   Existing users may already rely on the current auto-advance behavior. Communicate the new Pre-Flight Summary flow clearly in release notes or onboarding tips to avoid surprise.
