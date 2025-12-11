# UX/UI Deep Dive Report: Interface Design & Visual Hierarchy (Step 1)

## 1. Executive Summary

The current interface (Step 1) suffers from a logical disconnect between the **Data Source** (the File) and the **Data Output** (the Metadata). Additionally, the visual hierarchy is cluttered with instructional text that overshadows critical verification elements like the filename.

This disconnect is not purely visual; it affects how users understand which element is "in control." Right now, the file, metadata, guidance, and navigation controls all compete for attention, and the interface does not clearly communicate that the file is the primary source of truth.

**Core Recommendation:** The interface must be refactored to follow a **"File-First / Verify-Second"** logic. Metadata inputs (Template Name, Evaluator) must be visually subordinate to the upload zone and should only become active _after_ the file analysis is complete. Step 1 should tell a single, obvious story: pick the right file, analyze it, then verify what was extracted.

## 2. Deep Analysis of Current Behavior & Issues

### A. The "Next" Button Trap

-   **Issue:** A global "Next" button exists in the footer _simultaneously_ with the "Generate preview" button.
-   **Impact:** Users are conditioned to click "Next" to move forward. If they click "Next" before "Generate preview," they bypass the parser logic. This is a critical critical failure path.

### B. Visual Clutter & Banner Blindness

-   **Issue:** The UI is dominated by massive gray boxes ("Format guidance," "Parsing tips").
-   **Impact:** The actual functional elements (inputs) are pushed down. Users ignore walls of text. The most important piece of data—the **Selected Filename**—is rendered in tiny 10px gray text, making it nearly invisible.

### C. The Data Dependency Logic Flaw

-   **Issue:** Metadata fields (Template Name, Evaluator) are currently editable _before_ a file is uploaded.
-   **Impact:** If a user manually types a name ("Math Exam") and then uploads a file, the parser might overwrite their manual entry with data found in the file ("Science Exam"). This causes user frustration and confusion about which data is the "Source of Truth."

## 3. Detailed Recommendations: The "Upload → Verify" Layout

We must restructure the page to force a linear data flow: **Upload → Analyze → Verify.**

### A. Zone 1: The Upload Hero (Top)

-   **Clean Design:** Remove the gray "Format Guidance" boxes. Move key constraints (e.g., "Supports PDF/DOCX") inside the drop-zone as subtle helper text.
-   **Selected File Visibility:** When a file is selected, the drop-zone should transform into a **Bold File Card**. This card must feature a large icon and the filename in **bold** text. This confirms to the user _exactly_ what they are about to analyze.

### B. Zone 2: The Verification Area (Middle - Initially Disabled)

-   **State Change:** The Metadata inputs (Template Name, Evaluator, Likert Scale) must be placed _below_ the upload zone. Initially, they should be **Disabled** (grayed out) or show a placeholder ("Waiting for analysis...").
-   **The "Unlock" Moment:** These fields only unlock and populate **after** the user clicks **[Analyze File]**.
    -   _Scenario 1 (Data Extracted):_ The parser fills the fields. The user verifies them.
    -   _Scenario 2 (No Data):_ The parser fills them with defaults (Filename, "Student"). The user can now override them (e.g., renaming the template).
-   **Why this works:** It gives the user a dedicated "Clean Up" phase. They verify the file's data _after_ the system has processed it, preventing the "Overwrite Frustration."

### C. Zone 3: Navigation & Action (Bottom)

-   **Hide the Trap:** The footer "Next" button must be **Hidden** or **Disabled** until the analysis is successful.
-   **Primary Action:** The **[Analyze File]** button should be positioned in the bottom-right (action area). Once analysis passes, this button transitions to **[Proceed to Editor]**.

## 4. Implementation Rationale

-   **Logical Integrity:** The UI now matches the system's data flow. The File dictates the Metadata, so the File UI comes first.
-   **Error Prevention:** Hiding the footer navigation prevents the user from accidentally skipping the parsing step.
-   **Clarity:** Increasing the filename visibility reduces the chance of uploading the wrong document.
-   **Reduced Cognitive Load:** Separating Step 1 into clearly defined zones (Upload, Verify, Navigate) reduces the sense of “everything at once” and gives users a straightforward mental model for what to do next.

---

## 5. Pre-Implementation Directive: Analysis & Verification Protocol

**To the AI Agentic Coding Tool & Developer:**

Before generating any code or applying changes based on this report, you are instructed to perform a rigorous "Pre-Code Analysis Phase." Do not rush into execution.

1.  **Critical Evaluation:** Read this entire report. Assess the logical flow of "Upload -> Analyze -> Verify." Does disabling the inputs initially create friction for users who _don't_ want to use the parser? (Note: In "Import Mode," parsing is the primary goal, so this should be valid, but verify this assumption).
2.  **Codebase Investigation:** Identify the React (or frontend) components responsible for Step 1. Specifically, look at how the `Next` button in the footer is controlled. Can it be conditionally hidden based on the `isAnalysisComplete` state?
3.  **Gap Analysis:** Research how the system currently handles "Defaults." If we switch to this new flow, we need to ensure the backend or frontend logic correctly assigns the filename to the `template_name` variable if the parser returns `null` for that field.
4.  **Planning Documentation:** Create a UI Refactor Specification. This document must detail the new component hierarchy, the CSS/Tailwind classes for the "Bold File Card," and the state logic for enabling/disabling inputs.

Only after this deep analysis and planning phase is approved should you proceed to code execution.

---

## 6. Implementation Notes & Affected Areas

This layout refactor is mostly a matter of restructuring existing pieces, not inventing new ones. The main work sits in the import-mode Step 1 UI and its supporting state:

-   **Frontend – Step 1 Layout**
    -   `frontend/src/features/evaluations/admin/TemplateWizard.tsx`
        -   Step selection and headings (`stepIndex`, `steps`, and the "Step X of Y" header).
        -   Import Mode Step 1 block (`stepIndex === 0 && isImportMode`), which currently renders:
            -   The `Dropzone` for file upload and the “Selected file” text.
            -   Format guidance and parsing tips boxes.
            -   Metadata inputs (Template name, Intended evaluator, Likert scale).
            -   Column mapping fields.
            -   The preview trigger button and helper text.
        -   Auto metadata extraction behavior: effect that calls `onImportMetadata` when `importFile` changes and updates `name`, `intendedEvaluator`, `likertScale`, plus `metadataStatus` and `metadataMessage`.
        -   Navigation gating logic: `canProceedFromFirstStep` and its use in the footer "Next" button.

-   **Frontend – Shared Components**
    -   `frontend/src/components/form/Dropzone.tsx`
        -   Used by Step 1 as the visual and interactive entry point for file selection. May be reused or wrapped to present a more “file card” style once a single file is chosen.

-   **Frontend – API & Defaults**
    -   `frontend/src/api/evaluations/templates.ts`
        -   `TemplateImportMetadata` and `TemplateImportPreview` types, which may suggest `suggested_name`, `detected_intended_evaluator`, and `detected_likert_scale`.
        -   Ensure defaults (e.g., filename-based template names, “Student” evaluator) are applied consistently when the parser provides no explicit metadata.

**Assumptions & Risks to Confirm**

-   Import Mode’s primary goal is file-driven configuration (not manual-only setup). Fully manual creation remains the responsibility of the “Create” mode.
-   Disabling metadata fields until after analysis is acceptable for all current import use cases. If certain universities expect to pre-fill metadata before uploading, that behavior should be validated and, if necessary, supported via a clearly labeled override rather than the default path.
