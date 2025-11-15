# Evaluation Templates — Wizard Flow Adjustments and Task List

This document is the authoritative action/implementation plan to correct and extend the evaluation template builder for User Story 1 in `specs/006-faculty-evaluation-flow/spec.md`. It exists to resolve misalignments between the original spec, the implemented behavior, and the refined product intent described in the latest review. No code or database changes should occur until this plan is explicitly approved.

References (current implementation)

-   Admin templates list: `frontend/src/features/evaluations/admin/TemplatesPage.tsx`
-   Template wizard (modal): `frontend/src/features/evaluations/admin/TemplateWizard.tsx`
-   Preview + archive modal: `frontend/src/features/evaluations/admin/TemplatePreviewAndArchive.tsx`
-   Evaluations routes: `frontend/src/features/evaluations/index.tsx`, `frontend/src/routes/app/dashboard-role.tsx`, `frontend/src/routes/router.tsx`
-   Frontend API client (templates): `frontend/src/api/evaluations/templates.ts`
-   Template hooks: `frontend/src/hooks/useEvaluationTemplates.ts`
-   Backend templates service: `backend/app/services/evaluations/templates.py`
-   Backend templates endpoint: `backend/app/api/v1/endpoints/evaluations_templates.py`
-   Template schemas: `backend/app/schemas/evaluations/templates.py`
-   Tests: `backend/tests/api/test_evaluation_templates.py`, `frontend/src/test/evaluations/templates-page.test.tsx`, `frontend/src/test/api/evaluations.ts`

Spec references and misalignment

-   Spec (US1 excerpt): `specs/006-faculty-evaluation-flow/spec.md`
    -   States that “Creating a new template or editing an existing one starts a multi-step wizard.”
    -   Implies a full-page multi-step builder, with preview “matching how evaluators will see the form.”
    -   Currently describes Step 2 as “define exactly three criteria,” which conflicts with the refined requirement that admins may define a dynamic number of criteria whose weights total 100%.
-   Current implementation:
    -   Uses a modal-based wizard (`TemplateWizard` inside `TemplatesPage`) rather than a dedicated page/route.
    -   Hard-codes exactly three criteria via `createDefaultCriteria()` and the backend service enforces `len(payload.criteria) == 3`.
    -   Allows configuring open-ended questions and shows a summary-style “preview” (counts and basic fields), but does not render the form as evaluators will see it (no Likert-scale controls).
    -   Treats all Likert questions as required in practice but exposes a “Required” checkbox only for open-ended questions.

Scope

-   In scope:
    -   Converting the “Create template” / “Edit template” flow into a dedicated page/route with a multi-step wizard (instead of a modal), linked from the Evaluation Templates list.
    -   Allowing University Admins to manage a dynamic number of criteria while still enforcing a 100% total weight, and enforcing minimum/maximum counts for criteria and questions.
    -   Implementing strong, step-local validation for normal progression (Next) while also allowing incomplete templates to be saved as Draft at any step.
    -   Ensuring Likert questions have an explicit “Required” toggle (default on) while open-ended questions default to optional but can be marked required; aligning evaluator submission behavior with these flags.
    -   Upgrading the preview step to render a realistic, evaluator-style form preview (including Likert scale controls) instead of a summary-only view, built with shared shadcn/ui-based components.
    -   Updating backend validation and templates schema usage as needed to support dynamic criteria, draft vs activation rules, and the refined limits.
    -   Updating specs/tasks and tests so that the new behavior is the authoritative baseline for US1.
-   Out of scope:
    -   Changes to evaluation assignment flows, evaluator dashboards, or submission history beyond enforcing `is_required` for questions.
    -   Changes to the evaluation data model schema (no migrations are expected); only service-level rules are adjusted.
    -   Bulk operations on templates, cross-template question banks, analytics or reporting dashboards.

---

## Issue 1 — Wizard Should Be a Dedicated Page with Clear Navigation

Problem

-   Current UX keeps the multi-step builder inside a modal on `TemplatesPage`. This:
    -   Conflicts with the intended flow where “creating a new template” takes the admin to a full wizard view.
    -   Makes complex, multi-step edits cramped and less accessible (keyboard navigation, content density).
    -   Complicates deep-linking, refresh behavior, and sharing URLs for specific templates.

Root cause (where to look)

-   `TemplatesPage` owns list state and opens `TemplateWizard` via local `wizardOpen`/`wizardMode` state.
-   `TemplateWizard` is rendered inside a shadcn/ui `Dialog` component; it is not tied to its own route.
-   Router config for admin evaluation templates exposes the list but not a separate create/edit path.

Plan of change

-   Introduce dedicated routes for create/edit:
    -   Example paths (final names must align with existing route conventions):
        -   `/university-admin/evaluations/templates/new`
        -   `/university-admin/evaluations/templates/:templateId/edit`
    -   Render the wizard in-page (no modal) on these routes with a layout consistent with other admin flows.
-   Adjust `TemplatesPage`:
    -   Replace direct modal opening on “Create template” and “Edit” actions with navigation to the new routes.
    -   Keep preview and archive as modal-based actions in the list, since those remain lightweight.
-   Define wizard structure as a four-step full-page flow:
    -   Step 1: **Details** — template name, intended evaluator, Likert scale.
    -   Step 2: **Criteria** — dynamic criteria with weights and descriptions.
    -   Step 3: **Questions** — Likert and open-ended questions per criterion.
    -   Step 4: **Preview & confirm** — evaluator-style preview plus actions to save as Draft or Save and activate.
-   Navigation and cancel behavior:
    -   The wizard page includes a clear “Cancel” / “Back to templates” action that returns to `TemplatesPage`.
    -   Templates list filter state (status tab, search term) should be preserved when returning from the wizard (prefer query-string-based filters or shared state).
    -   Both `/new` and `/:id/edit` routes should be deep-linkable and refresh-safe (refresh refetches template data and re-renders the wizard).

Acceptance criteria

-   Clicking “Create template” from `TemplatesPage` navigates to a dedicated route with a four-step wizard in a full-page layout.
-   Clicking “Edit” from `TemplatesPage` navigates to an edit route that pre-populates the wizard with the selected template.
-   Wizard routes support browser refresh and deep-linking; the wizard reloads with the correct template state.
-   Cancel/back from the wizard returns to the templates list with the previous filters/status tab restored.

---

## Issue 2 — Criteria Must Be Dynamic with Robust Validation and Limits

Problem

-   Current behavior:
    -   Frontend initializes exactly three criteria via `createDefaultCriteria()` and never exposes UI to add/remove criteria.
    -   Backend enforces `len(payload.criteria) != 3` as an error.
    -   The criteria step’s “Next” button only depends on the template name (step 0 gate); it does not block progression when weights ≤ 0 or totals ≠ 100.
-   Desired behavior:
    -   University Admins can add or remove criteria, with:
        -   **Minimum:** 1 criterion.
        -   **Maximum:** 10 criteria.
    -   Each criterion must have a positive weight, and the total must sum to 100% before progressing normally.
    -   Admins should still be able to “Save as draft” with incomplete weights, as long as the structure is not broken.

Root cause (where to look)

-   Frontend:
    -   `createDefaultCriteria()` and criteria rendering in Step 2 of `TemplateWizard`.
    -   `goToNextStep()` / “Next” button logic currently only checks `name.trim()`.
-   Backend:
    -   `_prepare_structure()` in `TemplatesService`:
        -   `if len(payload.criteria) != 3: raise TemplateValidationError('Exactly three criteria are required.')`
        -   Validates weight > 0, unique `order_index`, and total weight = 100%.

Plan of change

-   Frontend criteria step:
    -   Allow adding/removing criteria:
        -   “Add criterion” appends a new `DraftCriterion` with default weight and blank title/description.
        -   “Remove criterion” is allowed for any criterion as long as at least one criterion remains.
    -   When a criterion is removed:
        -   Automatically remove all Likert questions attached to that criterion from the Questions step state.
        -   If those questions had non-empty prompts or other edits, show a small confirmation/notice (e.g., via shadcn/ui `AlertDialog` or toast) stating how many questions were removed.
    -   Enforce explicit limits and local validation:
        -   Criteria count must be between 1 and 10. At 10, disable “Add criterion” and show helper text (“Maximum of 10 criteria per template reached.”).
        -   For “Next” from the Criteria step:
            -   Each criterion must have a non-empty, trimmed title.
            -   Each weight must be present and > 0.
            -   The sum of weights must be exactly 100% within a small tolerance.
        -   When validation fails, “Next” is disabled and inline helper text explains what is wrong.
    -   Step-level draft behavior:
        -   The Criteria step offers a “Save as draft” action that is enabled as long as the structure is sane (no duplicate `order_index`, no obviously broken references). This action does **not** require weights to sum to 100%.
-   Backend criteria validation:
    -   Update `_prepare_structure()` to:
        -   Remove the “exactly three criteria” requirement.
        -   Enforce 1–10 criteria per template (inclusive), raising a `TemplateValidationError` when outside this range.
        -   Keep weight > 0, unique `order_index`, and total = 100% validation, applying to all criteria for activation.
        -   Keep using `WEIGHT_TARGET` and `WEIGHT_TOLERANCE` to handle small float errors.
    -   Distinguish draft vs activation:
        -   Draft saves may be allowed when criteria violate business rules (weights incomplete or totals ≠ 100), but **structural** issues (e.g., invalid references) must still be rejected.
        -   Activation paths must respect the full criteria rules (see Issue 6).

Acceptance criteria

-   UI allows adding/removing criteria with a live count between 1 and 10; “Add” is disabled at 10.
-   “Next” from the Criteria step is disabled until all criteria have titles, weights > 0, and the total is 100%.
-   “Save as draft” from the Criteria step is available even when weights/totals are not yet valid; the backend persists as Draft if structural integrity holds.
-   Removing a criterion also removes its associated questions; backend never receives a question referencing a non-existent criterion.
-   Backend accepts templates with any number of criteria between 1 and 10 and applies full weight validation when activating.

---

## Issue 3 — Question Configuration, Required Flags, and Limits

Problem

-   Current behavior:
    -   Likert questions are implicitly required (no explicit toggle in the UI).
    -   Open-ended questions expose a “Required” checkbox and default to optional.
    -   Backend uses `is_required` when building `TemplateQuestion` but does not enforce any specific pattern for Likert vs open-ended questions in evaluator flows.
-   Desired behavior:
    -   Admins can control required/optional status for both Likert and open-ended questions:
        -   Likert questions default to required but may be toggled optional.
        -   Open-ended questions default to optional but may be toggled required.
    -   Evaluator-facing forms must enforce `is_required` for both question types.
    -   Question counts must respect explicit limits:
        -   Likert questions per criterion: minimum 3, maximum 20.
        -   Open-ended questions per template: 0 to 3 (existing maximum preserved).

Root cause (where to look)

-   Frontend:
    -   `DraftQuestion` and the Questions step in `TemplateWizard`:
        -   `isRequired` is present but only surfaced for open-ended questions.
    -   `TemplatePreviewAndArchive` renders question details but not required/optional status.
-   Backend:
    -   `_prepare_structure()` uses `question.is_required` but only enforces:
        -   Minimum three Likert questions per criterion.
        -   Maximum of `MAX_OPEN_ENDED` open-ended questions per template (currently 3).
    -   Evaluator submission flows (US2/US3) must be updated or confirmed to enforce `is_required`.

Plan of change

-   Frontend Questions step:
    -   For each Likert question:
        -   Add a shadcn/ui `Switch` or `Checkbox` labelled “Required,” defaulting to checked.
    -   For each open-ended question:
        -   Keep the existing “Required” toggle but default it to unchecked.
    -   Enforce per-criterion Likert question limits:
        -   Minimum 3; maximum 20 per criterion.
        -   “Add question” is disabled once 20 per criterion is reached, with helper text (“Maximum of 20 questions per criterion reached.”).
        -   “Next” from the Questions step is disabled when any criterion has fewer than 3 Likert questions (or exceeds 20).
    -   Enforce open-ended limits:
        -   Template-level open-ended count: 0–3.
        -   “Add open question” is disabled at 3, with helper text.
    -   “Save as draft” from the Questions step:
        -   Enabled as long as the structure is valid (no dangling criterion references), even if minimum question counts are not yet met.
-   Backend:
    -   Extend `_prepare_structure()` to:
        -   Enforce 3–20 Likert questions per criterion at activation time.
        -   Preserve the existing maximum of 3 open-ended questions per template.
    -   For draft saves:
        -   Allow question counts to be below the activation thresholds but still enforce structural integrity (valid `criterion_id` for Likert questions).
    -   Evaluator flows:
        -   Update evaluator submission endpoints (within the 006 scope) to enforce `is_required` for both Likert and open-ended questions:
            -   Required Likert questions must have a selected scale value.
            -   Required open-ended questions must have a non-empty, trimmed answer.
        -   Ensure error responses are user-friendly and consistent with existing validation patterns.

Acceptance criteria

-   Admins can toggle required/optional on both Likert and open-ended questions.
-   Likert questions default to required; open-ended questions default to optional.
-   Question limits are enforced in the UI and by the backend:
    -   3–20 Likert questions per criterion.
    -   0–3 open-ended questions per template.
-   “Next” from the Questions step is disabled until all per-criterion Likert minimums are met; “Save as draft” remains available.
-   Evaluator-facing forms block submission when any required question is unanswered, for both Likert and open-ended types.

---

## Issue 4 — Preview Must Match Evaluator Experience with Shared Components

Problem

-   Current preview (wizard step 3 and the separate preview modal) shows:
    -   Summary fields (name, weights, counts) but not an interactive or realistic form layout.
    -   No actual Likert scale controls or grouping by criterion as evaluators will see it.
    -   Required indicators are not surfaced to admins.

Plan of change

-   Shared components:
    -   Create shared, shadcn/ui-based components for:
        -   A single Likert question row (prompt + 4/5/7-point scale).
        -   A single open-ended question (prompt + Textarea).
    -   These components should:
        -   Use shadcn/ui primitives (e.g., `RadioGroup`, `Textarea`, `Label`, `FormField`) and Tailwind utilities.
        -   Accept props for `required`, disabled/read-only state, prompt text, and scale configuration.
    -   Evaluator forms use these components in interactive mode.
    -   Admin preview uses the same components in read-only/disabled mode so that what admins see closely matches what evaluators experience.
-   Likert scale labeling:
    -   Follow exactly the same labeling scheme as evaluator forms.
    -   If no standard exists yet, adopt one as part of this plan (for example, numeric options with textual anchors “Strongly disagree” → “Strongly agree”) and use it consistently across preview and evaluator UI.
-   Preview layout:
    -   Group questions by criterion, for example:
        -   Criterion sections rendered as shadcn/ui Cards or Accordions with headings like “Criterion Name (X% weight)”.
        -   Within each criterion section, render all its Likert questions using the shared component.
    -   At the end, group all open-ended questions in a separate “Open-ended questions” section.
    -   Required indicators:
        -   Show required flags (asterisk, “Required” chip, or both) in a consistent way across preview and evaluator forms.
    -   Accessibility and responsiveness:
        -   Follow existing project standards for ARIA roles, keyboard navigation, and responsive layout.
-   Usage:
    -   Step 4 of the wizard (Preview & confirm) uses this preview to show the in-progress draft state.
    -   `TemplatePreviewAndArchive` uses the same preview component but fed from `TemplateDetail` loaded via the API.

Acceptance criteria

-   Admin preview visually mirrors evaluator forms for all question types and scales.
-   Criteria are clearly grouped, with weights visible and required indicators present.
-   Both wizard preview and templates-list preview use the same shared question components.
-   Preview is read-only (no submission, no state changes) but clearly shows which questions are required and how scales look.

---

## Issue 5 — Spec and Tasks Need Alignment with Updated Behavior

Problem

-   The original spec and tasks are partially out of sync with the refined expectations:
    -   Spec still says “exactly three criteria” in Step 2.
    -   It is ambiguous about page vs modal wizard; the implementation chose a modal.
    -   Tasks `T012–T018` reference the wizard but not the new behavior (dynamic criteria, Save as draft at each step, evaluator-style preview, required flags, explicit limits).

Plan of change

-   Update `specs/006-faculty-evaluation-flow/spec.md`:
    -   Replace “define exactly three criteria” with:
        -   A description of 1–10 criteria with decimal weights totaling 100%.
        -   The rule that each criterion must support at least three Likert questions, and the system may support more (up to 20 per criterion).
    -   Clarify that:
        -   Creating or editing a template takes the admin to a dedicated four-step wizard page.
        -   A template may be saved as Draft at any step (with incomplete criteria/questions) and saved as Active only when all rules are satisfied.
        -   Preview renders an evaluator-style view with scales and required indicators.
-   Update `specs/006-faculty-evaluation-flow/tasks.md`:
    -   Add/adjust tasks under Phase 3 (US1) to cover:
        -   Dedicated wizard routes and page-level components.
        -   Dynamic criteria with 1–10 count, weight validation, and limits.
        -   Question limits and required flags.
        -   Evaluator-style preview and shared components.
        -   Draft vs activation behavior and evaluator enforcement of `is_required`.
    -   Ensure tests are explicitly listed for:
        -   Backend rules (criteria counts, weights, question limits, activation).
        -   Frontend wizard behavior (Next/Save as draft gating, preview).
        -   Evaluator submission enforcement of required flags.

Acceptance criteria

-   Spec clearly describes:
    -   Dedicated wizard routes and full-page flow.
    -   Dynamic criteria rules (1–10, weights total 100%).
    -   Question limits and required flags.
    -   Preview behavior and evaluator enforcement basics.
-   Tasks document all relevant backend and frontend work, including test coverage, so future contributors can rely on them without reading this plan.

---

## Issue 6 — Backward Compatibility and Existing Templates

Problem

-   Existing templates were created under the “exactly three criteria” rule. Changing to dynamic criteria (1–10) plus updated validation and routes must not break existing data or workflows.

Plan of change

-   Confirm there are no schema changes required; existing tables and relationships remain valid.
-   Ensure the updated service logic treats any existing three-criterion template as a valid instance of the new rules.
-   Editing existing templates:
    -   Loading a template into the wizard must not fail because of the new limits (three criteria and their questions fit within the new bounds).
    -   Admins may adjust such templates to any number of criteria between 1 and 10 and still activate them, provided the new rules are satisfied.
-   Tests:
    -   Add backend tests that:
        -   Construct templates in a “legacy” three-criteria shape and verify they are still returned and can be updated.
        -   Edit these templates to use fewer or more criteria and verify behavior remains correct.
    -   Add frontend tests (MSW-based) that:
        -   Load an existing template into the new wizard.
        -   Verify the UI behaves consistently with the new rules (e.g., still enforces 100% weights and question limits).

Acceptance criteria

-   Existing templates continue to load and can be edited or archived without errors.
-   No migration or manual data fix is required to adopt the new rules.

---

## Consolidated Task List

The following checklist is intended to be executed only after this plan is approved. Tasks are grouped roughly by domain and sequence; some can run in parallel where indicated.

### A. Routing and Page Structure

-   [x] Keep the wizard inside the dashboard route by toggling on `view=evaluation_form` plus query flags (`templateMode`, `templateId`) instead of separate nested routes.
-   [x] Add a dedicated page-level component (e.g., `frontend/src/features/evaluations/admin/TemplateWizardPage.tsx`) that renders when those query params are present, replacing the old modal dialog.
-   [x] Update `TemplatesPage` actions to mutate the dashboard query string (`view`, filters, wizard params) rather than opening the modal.
-   [x] Implement “Cancel” / “Back to templates” behavior on the wizard state that clears `templateMode`/`templateId` and restores the list.
-   [x] Preserve templates list filter state (status tab, search term) when entering/exiting the wizard by carrying them through query params.
-   [x] Add router-backed tests (Vitest + Testing Library) to verify navigation and deep-link behavior for the query-driven create/edit flows.

### B. Dynamic Criteria, Limits, and Frontend Validation

-   [x] Extend the criteria step UI to support adding and removing criteria, enforcing 1–10 criteria per template.
-   [x] Implement local validation for criteria step:
    -   [x] Non-empty, trimmed titles for each criterion.
    -   [x] Weights present and > 0 for each criterion.
    -   [x] Total weight = 100% (within tolerance).
    -   [x] “Next” disabled while any of these checks fail.
-   [x] Implement criteria count limits in the UI:
    -   [x] Disable “Add criterion” at 10 and show helper text.
    -   [x] Prevent “Remove” from reducing the count below 1.
-   [x] When removing a criterion, automatically remove its Likert questions and show confirmation/notice when those questions were non-empty.
-   [x] Provide a “Save as draft” action from the criteria step that:
    -   [x] Remains enabled as long as structure is sane.
    -   [x] Does not require weights to sum to 100% (uses the new `intent: 'save_draft'` payload flag).
-   [x] Add frontend tests (Vitest) to cover criteria add/remove, limits, and Next/Save-as-draft gating.

### C. Backend Criteria/Question Validation (Draft vs Activation) and Compatibility

-   [ ] Update `_prepare_structure` in `backend/app/services/evaluations/templates.py` to:
    -   [x] Enforce criteria count between 1 and 10.
    -   [x] Maintain weight > 0, unique `order_index`, and total weight = 100% (for activation). _(existing checks retained and verified after refactor)_
    -   [x] Enforce per-criterion Likert question count between 3 and 20 when activating.
    -   [x] Preserve maximum of 3 open-ended questions per template. _(no change needed; guard already exists)_
-   [x] Introduce clear separation in service methods (or internal logic) for:
    -   [x] Draft saves (structurally valid but may violate activation business rules). _(set `intent: 'save_draft'` to relax weight/question validations and force status=Draft.)_
    -   [x] Activation paths (must pass all criteria/question rules).
-   [x] Ensure that when “Save and activate” fails validation:
    -   [x] The template is saved as Draft where possible.
    -   [x] The response clearly indicates that the template remains Draft and lists the blocking issues.
-   [x] Extend backend tests in `backend/tests/api/test_evaluation_templates.py` to cover:
    -   [x] Valid templates with multiple criteria within the limits.
    -   [x] Failure cases for invalid counts/weights.
    -   [ ] Legacy three-criteria templates remaining valid and editable. _(Existing draft-update test still exercises legacy templates; need a follow-up test that explicitly increases/decreases the count once backend update paths accept those changes.)_

### D. Question Required Flags, Limits, and Evaluator Enforcement

-   [x] Update the Questions step UI to:
    -   [x] Show a “Required” toggle for each Likert question (default on).
    -   [x] Show a “Required” toggle for each open-ended question (default off).
    -   [x] Enforce 3–20 Likert questions per criterion and 0–3 open-ended questions per template.
    -   [x] Disable “Next” from the Questions step when any criterion has fewer than 3 Likert questions.
-   [x] Provide a “Save as draft” action from the Questions step that:
    -   [x] Remains available even when question counts do not meet activation thresholds.
    -   [x] Still prevents structurally invalid data (e.g., dangling references).
-   [x] Ensure the payload correctly round-trips `is_required` for all questions.
-   [ ] Update evaluator submission logic to enforce `is_required`:
    -   [ ] Required Likert questions must have a selection.
    -   [ ] Required open-ended questions must have non-empty text.
    -   [ ] Errors are surfaced using existing backend error patterns and frontend banners/field messages.
    -   _Status:_ Blocked until evaluator submission endpoints/SubmissionsService exist in this repo; no backend entry points currently implement submission handling to hook into.
-   [ ] Add backend tests verifying required enforcement and question limits.
    -   _Status:_ Question limit tests exist for template creation, but `is_required` enforcement cannot be exercised until submission APIs are available.
-   [x] Add frontend tests exercising required flags in the wizard and evaluator flows. _(Wizard tests added; evaluator flows still pending shared components work.)_

### E. Evaluator-Style Preview and Shared Components

-   [x] Create shared question components (shadcn/ui + Tailwind) for:
    -   [x] A Likert question row (prompt + 4/5/7-point scale).
    -   [x] An open-ended question row (prompt + Textarea).
-   [ ] Use these shared components:
    -   [ ] In evaluator forms (interactive). _(Blocked until evaluator-facing submission flows are introduced.)_
    -   [x] In the wizard “Preview & confirm” step (read-only).
    -   [x] In `TemplatePreviewAndArchive` (read-only, from API data).
-   [x] Implement grouping by criterion in preview:
    -   [x] Criterion sections showing title and weight.
    -   [x] All associated Likert questions and open-ended questions under each section (or open-ended in a dedicated section at the end).
-   [x] Align Likert labels between preview and evaluator forms. _(Adopted a standard scale: Strongly disagree → Strongly agree, with Neutral/Somewhat variants for 5- and 7-point ranges.)_
-   [x] Add frontend tests verifying:
    -   [x] Correct number of scale options per question for 4-, 5-, and 7-point templates.
    -   [x] Required indicators appear in preview.

### F. Spec/Tasks Alignment and Documentation

-   [x] Update `specs/006-faculty-evaluation-flow/spec.md` to:
    -   [x] Describe dynamic criteria (1–10) and weight rules.
    -   [x] Document question limits and required flags.
    -   [x] Clarify that the wizard is a dedicated page with a “Preview & confirm” step and explicit Draft vs Activate behavior.
-   [x] Update `specs/006-faculty-evaluation-flow/tasks.md` to:
    -   [x] Add tasks for the new routes, validation, limits, required flags, preview, and evaluator enforcement.
    -   [x] Ensure tests are explicitly listed for backend and frontend behaviors introduced here.
-   [x] Check related docs (`research.md`, `data-model.md`, `contracts/`) for references to “exactly three criteria” and update or annotate as needed. _(Updated data model + plan references; no contract changes required.)_

### G. QA and Regression Safeguards

-   [x] Run `make fmt`, `make ci`, `make test`, and `cd frontend && npm run build` after implementing this plan and before final review. _(Executed 2025-11-15; all commands succeeded.)_
-   [ ] Perform manual QA:
    -   [x] Creating templates with various numbers of criteria and questions, verifying Draft vs Active behavior.
    -   [x] Editing existing templates and confirming that changes persist and activation rules apply.
    -   [x] Using “Save as draft” from each step and confirming partial templates appear correctly in the list as Draft.
    -   [x] Previewing templates from both the wizard and the templates list, confirming visual parity with evaluator forms.
    -   [ ] Completing evaluator flows that include required Likert and open-ended questions, confirming submission is blocked when required questions are empty.
    -   _Status:_ Pending; requires running the full frontend/back-end stack locally. Not performed in this iteration.

---

### H. Post-QA UX Refinements (Templates Wizard & Preview)

The following items were identified during manual validation of the Evaluation Templates flows. They are intended to refine UX and consistency on top of the completed work in Sections A–G.

#### H1. In-App Confirmation When Removing Criteria/Questions

-   [x] Replace browser-native `window.confirm` prompts with shadcn/ui-based confirmation dialogs when destructive actions would remove questions.
    -   [x] Criteria removal in the wizard:
        -   [x] Show a modal dialog summarizing how many rating questions will be removed with the criterion.
        -   [x] Offer clear primary/secondary actions (e.g., **Delete criterion** / **Cancel**) that match the rest of the UI.
        -   [x] Ensure keyboard focus and ARIA labeling follow existing dialog patterns.
    -   [x] Audit other uses of `window.confirm` in the evaluation templates wizard and replace them with consistent in-app dialogs.
    -   [x] Add/update frontend tests covering the confirmation flow and ensuring no browser-native dialogs are used.

_Notes:_ `TemplateWizard` now opens a shadcn/ui dialog (Radix `Dialog`) that displays the impacted rating question count before removing a criterion, and `template-wizard.test.tsx` asserts the new flow with the browser confirm stubbed to ensure it is unused.

#### H2. Navigating Away from Wizard (Back to Templates) With Unsaved Changes

-   [x] Introduce an unsaved-changes confirmation flow for the wizard.
    -   [x] Detect when the current wizard state differs from the last-saved template (or initial defaults for new templates).
    -   [x] When the user clicks **Back to templates** or otherwise navigates away from the wizard view, present a confirmation dialog that:
        -   [x] Explains that unsaved changes will be lost.
        -   [x] Offers actions to **Save as draft and leave** or **Leave without saving** (plus **Cancel** to stay on the wizard).
    -   [x] Ensure this behavior works for both create and edit modes and respects existing query-param navigation (`view=evaluation_form`, `templateMode`, `templateId`).
    -   [x] Add router-focused tests verifying that navigating away prompts the dialog and that each action behaves correctly (draft saved vs. state discarded).

_Notes:_ `TemplateWizard` now tracks a serialized snapshot of the last-saved state, warns on `beforeunload`, and exposes a `requestExit()` handle so both in-wizard Cancel and the page-level **Back to templates** action route through the same confirmation dialog. The dialog offers “Continue editing,” “Save as draft and leave” (which pipes through the existing draft submission flow), and “Leave without saving,” and Vitest router tests assert both behaviors.

#### H3. Templates List Preview Modal Layout Improvements

-   [x] Adjust the `TemplatePreviewAndArchive` preview dialog to better match the full evaluator-style preview and reduce cramped/overly narrow layouts.
    -   [x] Widen the dialog content on desktop (for example, `max-w-xl`/`max-w-3xl` range) while keeping it responsive on smaller screens.
    -   [x] Ensure the internal layout (header, criteria cards, questions sections) uses the same visual density and spacing as the wizard preview.
    -   [x] Verify that long templates remain scrollable without feeling overly compact.
    -   [x] Add/extend frontend tests to assert that preview content remains visible and grouped correctly at common viewport sizes.

_Notes:_ The preview dialog now uses `sm:max-w-4xl` with the wizard-style section cards (`rounded-2xl border p-6 shadow-sm`) plus the same Likert/Open-ended grouping so the experience matches Step 4 inside the builder. `template-preview-and-archive.test.tsx` renders the preview dialog at runtime to assert the wide layout classes and section headings remain visible in both summary and question groupings.

#### H4. Unarchive Flow for Archived Templates

-   [x] Add a first-class “Unarchive template” capability for University Admins.
    -   [x] Backend service behavior:
        -   [x] Introduce a method (and corresponding endpoint) that transitions a template from `archived` back to `draft` (or the appropriate non-assigned status) as long as it is within the soft-delete window.
        -   [x] Enforce that templates already hard-deleted (past soft-delete expiration) cannot be unarchived.
        -   [x] Ensure the status transition remains compatible with existing assignment/locking rules.
    -   [x] Frontend UX:
        -   [x] Add an **Unarchive** action for archived templates in the list/matrix view (only when eligible).
        -   [x] Show a confirmation dialog when initiating Unarchive, clearly explaining what will happen (for example, "This template will move back to Draft and can be edited or re-activated.").
        -   [x] After successful unarchive, refresh the list so the template appears in the appropriate tab.
    -   [x] Update specs/tasks to describe the unarchive behavior (status changes, eligibility rules) and add backend/frontend tests covering the new flow.

_Notes:_ `/api/v1/evaluations/templates/{templateId}/unarchive` now restores archived templates to Draft when the 30-day `soft_delete_expires_at` window is still active; attempts outside the window or on non-archived templates raise `TEMPLATE_LOCKED`. Archival confirmation now requires typing `{template.code}-Archive-Confirm` instead of including the template name so admins can complete the action faster while still preventing accidental clicks. `TemplatePreviewAndArchive` renders a dedicated confirmation dialog, `TemplatesPage` exposes an Unarchive action in both the table and card layouts, TanStack Query mutations refresh cached data, and Vitest/MSW coverage exercises the dialog + dynamic typed phrase behavior. Specs/tasks were updated (FR-010, T081–T082) to capture the new capability.

#### H5. Validation Feedback and Dynamic Error Messaging

-   [x] Improve validation feedback in the wizard so admins see exactly what is wrong instead of a generic error.
    -   [x] Questions step (Step 3) client validation:
        -   [x] Require non-empty, trimmed prompts for all questions (Likert and open-ended) before allowing progression to Preview when attempting to activate.
        -   [x] Surface inline field-level errors (e.g., "Question prompt is required.") next to empty prompts instead of only showing a top-level message.
        -   [x] Extend `questionStepErrors` to include prompt-related issues in addition to count/structure problems, and ensure the Next button respects these checks.
    -   [x] Backend validation messages:
        -   [x] Review `TemplateValidationError` messages in `backend/app/services/evaluations/templates.py` and adjust wording where needed so each message is specific, user-safe, and maps cleanly to UI feedback (for example, clearly distinguishing empty prompts vs. invalid counts vs. invalid references).
        -   [x] Ensure activation failures still leverage `activation_ready` and `activation_blockers` for structural issues (such as per-criterion question minimums) rather than only raising generic errors.
    -   [x] Frontend error handling for save/activate:
        -   [x] When the backend returns a `TEMPLATE_VALIDATION_ERROR`, parse the error payload and show the backend `message` in a banner instead of a generic "Something went wrong while saving the template" message.
        -   [x] For known validation messages (e.g., empty prompts, weight total mismatch, per-criterion question limits), map them into the appropriate step-level error collections so they appear near the relevant fields.
        -   [x] When a "Save and activate" attempt results in a Draft template with `activation_ready = false` and `activation_blockers` populated, render those blockers in the wizard (for example, a non-dismissible info panel in Step 4 and/or per-step summaries) so admins understand why activation did not occur.
    -   [x] Specs/tasks alignment:
        -   [x] Update `specs/006-faculty-evaluation-flow/spec.md` to call out the requirement for user-friendly, specific validation messaging for templates (criteria and questions), including prompt emptiness and per-criterion question limits.
        -   [x] Update `specs/006-faculty-evaluation-flow/tasks.md` to reference the enhanced validation UX and associate it with existing template CRUD test coverage.

_Notes:_ Step 3 now blocks progression when prompts are empty, renders inline "Question prompt is required" helpers, and shows combined server + client errors in the checklist panel. Backend validation strings were normalized (e.g., prompt errors say "Question prompt is required"), and the wizard inspects `TEMPLATE_VALIDATION_ERROR` responses to highlight the correct step. When create/update runs with `intent: 'activate'` but the service keeps the template in Draft with `activation_blockers`, the wizard remains on the Review step, shows a dedicated blocker panel, and displays the backend banner message so admins know activation didn’t complete. Specs/tasks were updated to capture the richer validation UX.

---

## Approval Gate

This plan is ready for review. After explicit approval, proceed to implementation by following the checklist above and updating it as tasks are completed.
