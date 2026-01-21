# UI/UX Implementation Report: Template Wizard (Import Mode) — Step 1 + Step 5

## 1. Scope

This report documents the UI/UX changes implemented for the Evaluation Template import workflow.

- **In scope**: Frontend layout/styling and copy changes in the Template Wizard (Import Mode), including the evaluator-facing preview.
- **Out of scope**: Backend logic, parsing/validation rules, payload shape, and submission behavior.

## 2. Files Touched

- `frontend/src/features/evaluations/admin/TemplateWizard.tsx`
- `frontend/src/test/evaluations/template-wizard.test.tsx`

## 3. Step 5 — Preview of Evaluation Form (Read-only)

### 3.1 Goal

Replace the previous heavy preview with a compact, evaluator-facing, read-only layout that is faster to render and easier to scan.

### 3.2 Key Changes

- **Step 5 import title**
  - Import-mode Step 5 title changed to: **Preview of Evaluation Form**.

- **Criterion numbering + hierarchy**
  - Criterion numbering changed from numeric to **Roman numerals** (`I, II, III, …`).
  - Criterion titles styled as **uppercase** to improve scanning.

- **Likert criteria preview structure**
  - Each criterion renders as a **single grouped section**.
  - Each Likert question renders as a **single row**:
    - Prompt on the left.
    - Likert scale options aligned horizontally on the right.
    - Likert labels remain visible under each number (e.g., Strongly disagree → Strongly agree).

- **Required indicator convention**
  - Removed the word **“Required”** from the preview UI.
  - Required questions are indicated via a **red asterisk (`*`) at the end of the question prompt**.

- **Open-ended preview structure**
  - Open-ended section updated to match the Likert hierarchy:
    - Single grouped container with header **OPEN-ENDED QUESTIONS**.
    - Subtle count indicator: **`1–3 Questions`** (top-right).
    - Each question is a full-width row:
      - Prompt on the left.
      - **OPTIONAL** label on the right when applicable.
      - A read-only multiline field under each prompt.
  - Open-ended textarea styling updated for contrast:
    - White background via `bg-background`.
    - Maintains readability even when disabled (`disabled:opacity-100`).
    - Placeholder: **Explain**.

## 4. Step 1 — Upload Template (Import Mode)

### 4.1 Analyze CTA layout + messaging

- **Centered Analyze File block**
  - Analyze button is centered with a consistent width (`max-w-sm`).
  - Helper message below the button is centered.
  - “Looking for a starting point?” disclosure trigger is centered under the helper text.

- **Starting point overlay alignment**
  - The “Get Started with a Template” overlay (Popover) was changed to open centered (`align="center"`).

### 4.2 Confirm Changes → Saved Changes

- Confirm UI text updated for clearer state semantics:
  - Status label changed from **Changes confirmed** → **Saved Changes**.
  - Confirm button state label changed from **Confirmed** → **Saved Changes**.
  - Confirm action row was adjusted to a centered layout.

### 4.3 Minimum analysis duration (progress visibility)

- Added a **minimum analysis duration** so the progress bar is visible even if the API responds quickly.
  - Default: **~3 seconds** minimum.
  - Test environment: **disabled** (`import.meta.env.MODE === 'test'`) to keep tests fast.

### 4.4 Progress bar placement

- The Step 1 analysis progress indicator was repositioned to appear:
  - **Above** the Analyze button.
  - **Centered** (matches the Analyze button alignment).

## 5. Testing Notes

- Updated `frontend/src/test/evaluations/template-wizard.test.tsx` to align with the new preview conventions:
  - Removed assertions that relied on the literal word “Required”.
  - Updated preview scale checks (no longer dependent on radio input roles).

## 6. Summary of Outcomes

- Step 5 preview is now **lighter, read-only, evaluator-facing**, and follows standard form conventions (asterisk required markers).
- Step 1 import UX is more **centered, guided, and visually coherent**, with a guaranteed progress display period to reduce “blink” feedback.
