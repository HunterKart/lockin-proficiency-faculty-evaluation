# UX/UI Deep Dive Report: Interaction Trigger Mechanism

## 1. Executive Summary

During the review of the import functionality, a proposal was evaluated to remove the "Generate preview" button entirely and trigger the parsing logic immediately upon a file drop (Auto-Parsing). After a deep analysis of the data complexity (PDF/DOCX) and user personas, this report concludes that **Auto-Parsing is detrimental** to the user experience.

This conclusion is based not only on theoretical UX principles, but also on how the current import mode behaves in practice: parsing is heavy, error-prone for malformed inputs, and closely tied to warnings that can be surprising if surfaced prematurely.

**Core Recommendation:** We must **retain the manual button trigger**, but we must rename it to reflect the system's actual behavior and expectations.

## 2. Deep Analysis of Current Behavior & Issues

### The "Auto-Parsing" Risk

Parsing faculty evaluation templates is a computationally expensive and "fuzzy" process. It is not simple data entry.

-   **The "Error Noise" Problem:** If a user accidentally drags the wrong file (e.g., `Meeting_Notes.docx` instead of `Evaluation_Form.docx`), an auto-parsing system would immediately try to read it. It would fail and flash red error messages (e.g., "No Rating Scale Found").
-   **Psychological Impact:** This creates a negative feedback loop where the user feels reprimanded for a simple selection error. They haven't "submitted" the file yet, but the system is already judging it.
-   **Performance Impact:** PDF/DOCX parsing consumes server resources. Triggering a backend call every time a file is dropped (even if the user changes their mind 2 seconds later) causes unnecessary load and latency.

### The "Labeling" Issue

-   **Current Label:** "Generate preview."
-   **The Problem:** This label is weak and passive. It implies the system is merely creating a thumbnail image or a visual snapshot. In reality, the system is performing deep semantic analysis, identifying criteria, normalizing weights, and extracting logic. "Preview" under-sells the operation and misleads the user about the complexity of the task.

## 3. Detailed Recommendations: Retention & Renaming

### A. Retain the "Two-Step" Mental Model

We must preserve the distinction between **Selection** and **Processing**.

1.  **Selection (Upload):** The user puts the file in the "box." This is a reversible, low-stakes action.
2.  **Processing (Analyze):** The user tells the system, "I confirm this is the right file. Read it." This is a committed action.

### B. Rename the Trigger

We need a label that implies _work_ is being done and that _results_ (warnings/errors) might be returned.

-   **Recommended Label:** **[ Analyze File ]**
-   **Alternative:** **[ Process Template ]**
-   **Rationale:** "Analyze" sets the expectation that the system will scrutinize the file. If the system returns a warning (e.g., "Layout unclear"), the user is less surprised because they asked the system to "Analyze" it, not just "Preview" it.

## 4. Implementation Rationale

-   **Agency:** Non-technical users (Persona 3) often feel anxiety when systems act "magically." Letting them explicitly click a button gives them a sense of control and readiness.
-   **Resource Efficiency:** We ensure backend parsing logic is only executed on files the user is actually committed to testing.
-   **Expectation Setting:** Strong, action-oriented labels ("Analyze file") prime users to expect work and possible warnings, which reduces surprise when the system flags ambiguous layouts or partial matches.

---

## 5. Pre-Implementation Directive: Analysis & Verification Protocol

**To the AI Agentic Coding Tool & Developer:**

Before generating any code or applying changes based on this report, you are instructed to perform a rigorous "Pre-Code Analysis Phase." Do not rush into execution.

1.  **Critical Evaluation:** Read this entire report. Analyze if retaining the button conflicts with any other streamlined workflows. Verify if "Analyze File" fits the existing terminology within the application.
2.  **Codebase Investigation:** Locate the event handlers attached to the file upload component. Ensure that the "drop" event does _not_ trigger the API call, and that the API call remains bound exclusively to the button click event.
3.  **Gap Analysis:** Check for edge cases. For example, what happens if the user clicks "Analyze," then removes the file while it's loading? Does the button state handle `isLoading` correctly to prevent double submissions?
4.  **Planning Documentation:** Create a technical task list. This should include updating the button label strings, verifying the event binding logic, and ensuring the loading states are robust.

Only after this deep analysis and planning phase is approved should you proceed to code execution.

---

## 6. Implementation Notes & Affected Areas

The intent of this report is to shape behavior and language without over-complicating the current implementation. The following areas are especially relevant:

-   **Frontend – Interaction Wiring**
    -   `frontend/src/features/evaluations/admin/TemplateWizard.tsx`
        -   Step 1 import-mode section (`stepIndex === 0 && isImportMode`), where the file upload, metadata, and preview button are rendered together.
        -   Button for triggering parsing (`handleGeneratePreview`), currently labeled "Generate preview". This is the primary candidate for renaming to **Analyze file** (or similar).
        -   Loading / disabled state logic: `isPreviewing`, `isImporting`, and checks for the presence of `importFile` that govern whether the button is clickable.
        -   Helper text that references the button label (e.g., "Use Generate preview to parse criteria and questions.") should be updated to keep terminology consistent.
    -   `frontend/src/components/form/Dropzone.tsx`
        -   Confirm that `onFiles` only selects files and does **not** call any parsing APIs directly. The Dropzone should remain a low-stakes selection mechanism.

-   **Frontend – API Integration**
    -   `frontend/src/api/evaluations/templates.ts`
        -   `importTemplatePreview` is the heavy parsing call; ensure it is used only from the explicit trigger path and not accidentally from file-drop handlers.

-   **Behavioral Edge Cases to Check**
    -   What happens if:
        -   The user clicks the trigger while a previous request is still in flight?
        -   The user changes or clears the file after clicking the trigger but before the response returns?
    -   These should be covered by UI disable states (`isPreviewing`) and clear error messaging if a request fails.

**Assumptions & Risks to Confirm**

-   Import Mode is the primary place where deep parsing is expected; other flows (e.g., “Create” mode) do not depend on this trigger and should not be modified.
-   Renaming the button to "Analyze file" or "Process template" is acceptable within the broader design system and does not conflict with other terminology used in the app.
