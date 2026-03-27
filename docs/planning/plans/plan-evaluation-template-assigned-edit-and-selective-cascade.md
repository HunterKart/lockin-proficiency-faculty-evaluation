# Evaluation Template Assigned-Edit and Selective-Cascade Plan

This document is the implementation-ready plan for refining assigned evaluation template behavior so University Admins can edit assigned templates under controlled conditions, keep archive behavior safe, and selectively cascade new template versions to linked scheduled assignments.

It is intentionally designed to preserve the research, decisions, caveats, and implementation direction discussed before execution begins. Future work on this scope must treat this file as a living source of truth rather than relying on chat memory alone.

No implementation should silently diverge from this document. If execution discovers a conflicting repo truth, a hidden constraint, or a better repo-aligned approach, update this file first or alongside the change.

## Source of truth and maintenance contract

- Treat this document as the primary planning authority for assigned-template editability, archive behavior while in use, disabled-action UX, and selective cascade of assigned-template edits.
- During implementation:
  - Update this document as progress happens.
  - Use the checklist near the end of this file to track delivery.
  - Record meaningful deviations, discoveries, or bug-driven refinements in the execution log instead of leaving them only in commit messages or chat.
- During later chats or sessions:
  - Read this file before resuming work on this scope.
  - Keep it in scope when making decisions, debugging regressions, or extending the behavior.
  - If implementation intentionally changes any locked decision here, revise the relevant section in this file in the same workstream.
- During debugging after rollout:
  - Use the research findings, constraints, and decision log in this file as a first-pass reference for expected behavior and known tradeoffs.

## Authority and verification note

- Repository truth still comes first from code, tests, config, and approved current docs.
- This plan is a repo-grounded execution document. It does not replace the repository, but it is the decision-locking reference for this specific scope unless later updated.
- Where older plans, specs, or chat context are less specific or stale, this document should be treated as authoritative for this scope.

## Verified as of

- Date: 2026-03-27
- Branch: `009-evaluation-assignment`
- Scope status: Implemented on this branch with targeted backend/frontend verification complete

## Purpose

This plan exists to resolve four tightly coupled issues:

- Assigned templates are currently locked too coarsely for editing compared with evaluation assignments.
- Archive behavior for templates in use needs to remain safe and consistent with lifecycle rules.
- The current UI direction for locked template actions is too obstructive and verbose.
- If assigned-template edits become allowed, the system needs a controlled way to decide which linked scheduled assignments adopt the new template version.

## Relationship to current implementation

This plan refines behavior across the template and assignment surfaces already present in:

- `apps/backend/app/services/evaluations/templates.py`
- `apps/backend/app/services/evaluations/assignment_lifecycle.py`
- `apps/backend/app/services/evaluations/assignments.py`
- `apps/backend/app/services/evaluations/assignment_usage.py`
- `apps/backend/app/api/v1/endpoints/evaluations_templates.py`
- `apps/backend/app/api/v1/endpoints/evaluations_periods.py`
- `apps/backend/app/schemas/evaluations/templates.py`
- `apps/backend/app/schemas/evaluations/assignments.py`
- `apps/frontend/src/features/evaluations/admin/TemplatesPage.tsx`
- `apps/frontend/src/features/evaluations/admin/TemplateWizardPage.tsx`
- `apps/frontend/src/features/evaluations/admin/TemplateWizard.tsx`
- `apps/frontend/src/features/evaluations/admin/TemplatePreviewAndArchive.tsx`
- `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`

## References

### Repository references

- Root repo rules: `AGENTS.md`
- Backend scoped rules: `apps/backend/AGENTS.md`
- Frontend scoped rules: `apps/frontend/AGENTS.md`
- Evaluation docs index: `docs/evaluations/README.md`
- Current-state analysis companion: `docs/planning/plans/evaluation-assignment-module-analysis.md`
- Existing assignment/versioning plan: `docs/planning/plans/plan-evaluation-cluster-4-assignment-reuse-scheduling-and-versioning.md`
- Spec planning artifacts:
  - `specs/009-evaluation-assignment/plan.md`
  - `specs/009-evaluation-assignment/research.md`

### External references used during research

- MDN HTML `disabled` attribute: <https://developer.mozilla.org/docs/Web/HTML/Reference/Attributes/disabled>
- MDN `aria-disabled`: <https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Attributes/aria-disabled>
- Radix Tooltip documentation and Context7 material for trigger behavior

## Scope

In scope:

- Allowing assigned-template edits only when linked assignment state makes that safe.
- Keeping archive locked while a template is still in live use.
- Replacing hidden locked actions and verbose lock subtitles with concise disabled-action UX.
- Adding a save-time selective cascade flow for assigned-template edits.
- Extending backend contracts, lifecycle checks, and tests to support the above.
- Extending frontend flows, dialogs, and tests to support the above.
- Updating docs to match the delivered behavior.

Out of scope:

- Changing student or evaluator-facing submission behavior except where assignment version pinning already affects them.
- Introducing evaluator notification fanout for version-only cascades.
- Replacing the immutable template-version model.
- Building recurring scheduling or broader assignment lifecycle redesign.

## Problem summary

The current system blocks University Admins from editing or archiving assigned evaluation form templates, while evaluation assignments already use a finer-grained rule that allows edit and archive actions until the assignment is too close to its scheduled start time. This produces an inconsistency:

- Assignments can still be edited when scheduled and safely outside the 30-minute lock window.
- Templates linked to those same scheduled assignments cannot be edited at all.

At the same time, fully relaxing assigned-template edits would be risky without field-level restrictions and explicit handling of which linked scheduled assignments should adopt the new template version.

There is also a UX issue:

- Current WIP behavior hides template Edit and Archive actions and injects a verbose lock subtitle:
  - `Locked while used by scheduled or active assignments. Open in Assignment to manage the linked schedule first.`
- This is more obstructive and noisier than necessary.

## Research findings and current repo truth

### 1. Template edit and archive locking is currently coarse

In `apps/backend/app/services/evaluations/templates.py`:

- `update_template(...)` rejects edits for templates whose status is `assigned` or `archived`.
- `archive_template(...)` rejects archive for templates whose status is `assigned`.

Current behavior is effectively status-based, not usage-state-aware.

### 2. Assignment edit and archive behavior is already finer-grained

In `apps/backend/app/services/evaluations/assignment_lifecycle.py`:

- Assignment `can_edit` and `can_archive` already derive from:
  - current assignment state
  - configured action-lock threshold
  - scheduled start time
- Scheduled assignments remain editable and archivable until they are within the configured action-lock threshold.
- Active assignments are not editable/archivable in the same way.

This establishes an existing policy pattern the template side can align with.

### 3. Assignments pin immutable template versions already

The current data model and services already support immutable template version pinning:

- `evaluation_template_versions` stores immutable version snapshots.
- `evaluation_period_templates.template_version_id` pins the version used by an assignment.
- Assignment creation and update logic pins the current template version at assignment save time.

This means assigned-template edits do not need to mutate historical or already-pinned assignment versions in place.

### 4. Archive while in live use is not just a UI question

In `apps/backend/app/services/evaluations/assignment_lifecycle.py`, template lock-state recalculation forces templates with live scheduled or active references back into `assigned`.

This means allowing archive while live references remain would conflict with current lifecycle truth and would likely be overwritten. Archive therefore needs to stay blocked while live usage exists.

### 5. Assigned-template draft saves would create a status-model contradiction

The current assignment flows treat `active` and `assigned` templates as eligible for assignment-related usage. If an assigned template could be edited into an incomplete draft while remaining assigned, the status model would stop being coherent.

For that reason, this plan locks in:

- assigned-template edits must remain activation-ready
- draft-save behavior is unavailable while a template is assigned

### 6. Field-level edit restriction is necessary

If assigned-template edits become allowed, some fields are materially riskier than others. The highest-risk field is the intended evaluator audience. Changing that after assignments already exist would alter who the template is meant for and could invalidate existing assumptions in linked assignments.

The chosen restriction is:

- keep `intended_evaluator` locked while assigned
- allow edits to name, Likert scale, criteria, and questions when the template is otherwise editable

### 7. The current frontend disabled-action approach is not tooltip-friendly

The shared frontend `Button` component currently applies disabled pointer-event suppression. Combined with tooltip-trigger behavior, a truly disabled button would not support the desired muted-but-explainable hover/focus treatment cleanly.

Practical consequence:

- for locked template actions that still need explanation, use an `aria-disabled` guarded interaction pattern or equivalent wrapper strategy instead of relying on a native disabled control alone

### 8. Current WIP on the branch already trends toward a UX direction that should be changed

The branch contains WIP frontend changes that:

- hide Edit and Archive actions for assigned templates
- add a long inline lock subtitle/message
- block direct edit routes with a verbose banner

This plan intentionally replaces that direction with visible muted actions plus concise explanations.

### 9. Current batch archive behavior is skip-based in both backend and frontend

Current repository behavior is not just a list-action presentation issue:

- `apps/backend/app/services/evaluations/templates.py` batch archive currently archives eligible templates and reports assigned templates in a `failed` list instead of rejecting the whole selection.
- `apps/frontend/src/features/evaluations/admin/TemplatesPage.tsx` opens the bulk archive dialog even for mixed eligibility selections and currently tells admins that assigned templates will be skipped.

This means the follow-up must change both backend and frontend behavior to reach the plan's strict mixed-selection rule.

### 10. Current manual QA docs are ahead of the code for this follow-up

`docs/planning/handoffs/2026-03-27-evaluation-assignment-phase-7-manual-test-matrix.md` already includes assigned-template edit and selective-cascade scenarios as if they are part of the current ready-for-QA branch surface.

Repository code inspected during this realignment pass does not yet implement that behavior. Treat the assigned-template section in that matrix as target-state direction until this plan is delivered and the doc is updated in the same workstream.

## User-confirmed decisions locked by this plan

The following decisions were explicitly chosen during planning and should be treated as locked unless this document is later revised.

### 1. Assigned-template policy

Chosen direction: allow edit only, not archive.

- Assigned templates may be editable only when every linked live assignment is still:
  - `scheduled`
  - outside the assignment action-lock threshold
- Assigned templates remain non-archivable while any linked assignment is still `scheduled` or `active`

### 2. Locked-action UI behavior

Chosen direction: visible disabled-looking actions.

- Keep Edit and Archive visible in the template list/cards.
- Do not replace them with a long inline subtitle.
- Show concise explanations via tooltip/helper treatment.

### 3. Version adoption timing

Chosen direction: choose on save.

- When saving an assigned-template edit, the admin must be able to decide which linked scheduled assignments adopt the new template version.
- Assignments not selected remain pinned to their current version.

### 4. Cascade granularity

Chosen direction: pick specific assignments.

- The save flow must support a checklist of eligible linked scheduled assignments.
- The admin chooses exactly which eligible assignments move to the new version.

### 5. Cascade side effects

Chosen direction: audit only.

- Cascading an assigned-template edit to linked assignments should create audit history for affected assignments.
- It should not trigger evaluator notifications for version-only cascade changes.

### 6. Field-level edit restrictions while assigned

Chosen direction: lock audience only.

- While assigned, block edits to `intended_evaluator`.
- Allow edits to template name, Likert scale, criteria, and questions when the template is otherwise editable.

## Target behavior

### Assigned-template editability

- Templates with no live scheduled or active links remain editable under existing normal rules.
- Templates with linked live assignments are editable only if all live links are scheduled and still outside the configured action-lock threshold.
- Templates with any active linked assignment are not editable.
- Templates with any scheduled linked assignment inside the configured action-lock threshold are not editable.

### Assigned-template archive behavior

- Archive remains blocked while any linked assignment is still scheduled or active.
- Archive may only become available again once the template no longer has live scheduled or active links, consistent with lifecycle recalculation behavior.

### Field-level restrictions while assigned

- The edit flow must block `intended_evaluator` changes while the template is assigned.
- The rejection must be enforced in the backend, not only in the frontend.

### Selective cascade behavior

- Saving changes to an editable assigned template creates the next immutable template version.
- The admin chooses which eligible linked scheduled assignments move to the new version.
- Selection happens at the assignment row level, not the per-binding row level.
- Each selected assignment must be submitted as a versioned target so stale selections are rejected cleanly.
- Unselected assignments remain pinned to their existing version.
- Ineligible assignments remain pinned and show a concise reason.
- Active assignments never auto-adopt the new version.
- Shared-template assignments move both evaluator-role bindings together when selected.

### UX behavior for locked actions

- Edit and Archive actions stay visible.
- Unavailable actions appear muted/disabled-looking.
- The UI uses concise plain-language explanations instead of long obstructive copy.
- The backend remains the source of truth for whether the action is allowed.

## Proposed contract and API changes

### Template read models

Add action-state fields to template list/detail contracts:

- `can_edit: boolean`
- `can_archive: boolean`
- `edit_lock_message: string | null`
- `archive_lock_message: string | null`

These should be backend-owned so frontend behavior stays consistent across list/detail views and future surfaces.

### Template update contract

Extend the template update request with selective-cascade intent:

- `assignment_cascade.mode: 'keep_existing' | 'cascade_selected'`
- `assignment_cascade.period_targets?: Array<{ period_id: number; version: number }>`

Behavior:

- `keep_existing`: create the new template version, but leave all linked assignments pinned where they already are
- `cascade_selected`: repoint only the selected eligible scheduled assignments to the new template version
- zero selected assignments are normalized to `keep_existing`
- stale or mismatched assignment versions cause the whole save to fail without partial cascade changes

### Template usage/read contract

Extend template usage detail for save-time impact review using one row per assignment:

- linked assignment period id
- linked assignment period version
- assignment template mode
- affected evaluator roles for this template within that assignment
- pinned template version id
- pinned template version number
- whether the assignment is eligible for cascade
- concise lock reason when it is not eligible

This keeps the checklist aligned with how admins reason about scheduled assignments while still making shared-template impact explicit.

## Implementation plan

## 1. Backend lifecycle and contract work

- Replace the coarse assigned-template lock check with explicit template action-state computation based on linked assignment lifecycle.
- Reuse the assignment action-lock threshold and scheduled-start logic already present on the assignment side.
- Expose `can_edit`, `can_archive`, and concise lock reasons from template read services.
- Enforce those same rules inside template mutation paths so frontend state cannot bypass them.
- Preserve existing optimistic-lock protections.

## 2. Backend template update behavior

- Permit assigned-template updates only when `can_edit` is true.
- When the template is assigned:
  - reject `save_draft`
  - reject `intended_evaluator` changes
  - preserve status as `assigned` after save
- Create the next immutable template version snapshot on successful save.

## 3. Backend selective cascade behavior

- Support `keep_existing` as the default no-cascade path.
- Support `cascade_selected` for only the selected eligible scheduled assignments.
- Require `cascade_selected` targets to include both `period_id` and `version`.
- Validate eligibility and assignment versions again at commit time to prevent stale selection races.
- Fail the entire save if any selected assignment is no longer eligible or its version is stale by commit time.
- Repoint eligible selected assignments to the new template version atomically.
- Increment each cascaded assignment version as part of the update.
- Rewrite affected assignment summary snapshots as part of the repoint.
- Append assignment audit entries with a detail marker indicating the update came from template cascade.
- Do not emit evaluator update notifications for these version-only cascades.
- For shared-template assignments, repoint both role bindings together because the selection unit is the assignment, not an individual binding row.

## 4. Backend archive behavior

- Keep archive blocked for templates with live scheduled or active references.
- Apply the same eligibility rule to single and bulk archive flows so the user-facing behavior is consistent.
- Treat bulk archive as all-or-nothing for the selected template set.
- Revalidate every selected template at submit time and reject the whole batch if any selected template is no longer archivable.

## 5. Frontend list/detail action behavior

- Keep Edit and Archive visible in template rows/cards.
- Remove the current verbose lock subtitle/message.
- Render unavailable actions in a muted state with concise tooltip/helper copy.
- Use an interaction pattern that supports hover/focus explanations without depending on native disabled pointer suppression.
- Keep bulk archive visible, but disable it when the current selection contains any non-archivable template and show concise count-based helper copy instead of skip-based destructive behavior.

## 6. Frontend direct edit routing

- Allow direct edit-route access for assigned templates only when the backend says `can_edit = true`.
- Keep the route blocked only when the template is actually ineligible to edit.
- Replace verbose banners with short, plain-language feedback.

## 7. Frontend template wizard behavior

- While editing an assigned template:
  - hide or disable `Save as draft and exit`
  - keep audience selection locked
  - allow other approved content edits
- Before final save, present a linked-assignment impact flow for cascade choice.

## 8. Frontend selective cascade dialog

Create or extend frontend modal/dialog support for an impact review flow that:

- lists linked scheduled assignments as assignment rows
- shows checkbox selection for eligible rows
- displays the affected evaluator roles for each row, including clear shared-template rows that affect both roles
- carries each selected row forward as a versioned assignment target
- shows concise read-only reasons for ineligible rows
- allows zero selected assignments, which maps to `keep_existing`
- makes it clear that active or locked assignments stay pinned to their existing version

This is expected to require additional frontend component work and is part of this scope.

## UX copy guidance

Copy in this scope must stay concise, plain-language, and non-obstructive.

Preferred style:

- `Edit unavailable while a linked assignment is active.`
- `Edit unavailable within 30 minutes of a linked assignment start.`
- `Archive unavailable while this template is in use.`
- `Audience can't be changed after this template is assigned.`

Avoid:

- multi-sentence lock banners when a short reason will do
- vague wording that does not explain why the action is blocked
- overly technical or internal phrasing

## Open questions

No material open questions remain for the current planning scope.

If implementation uncovers a real ambiguity, add it here before silently deciding in code.

## Risks and constraints

- This is a cross-app change touching backend contracts, lifecycle logic, versioning behavior, UI behavior, and tests.
- The selective cascade path must remain atomic to avoid mixed-version accidental partial saves.
- Bulk archive behavior must align with single-template archive logic or the UI will drift.
- Tooltip-compatible disabled-action UX must respect current shared button behavior and accessibility expectations.
- The branch already contains WIP in related frontend files; implementation must work with existing changes instead of assuming a clean baseline.
- The current manual test matrix already speaks in delivered tense for this follow-up; do not treat that as proof the feature is implemented until code, tests, and docs are aligned.

## Realignment execution map

Already true:

- Assignment lifecycle flags and the 30-minute action-lock calculation already exist on the assignment side and should be reused rather than reimplemented.
- Assignment bindings already pin immutable `template_version_id` values, and assignment `summary_snapshot` data already exists and can be rewritten during cascade.
- Template usage counts and the template-usage endpoint already exist, providing a natural surface to extend for save-time cascade impact review.

Must change:

- Template read models and responses need backend-owned action-state fields and assignment-level cascade impact detail.
- Template update and archive paths need lifecycle-aware enforcement, assigned-template field restrictions, selective cascade handling, and strict bulk-archive validation.
- Template list, direct edit routing, wizard behavior, and bulk archive UX need to move from hidden/fully blocked assigned-template behavior to visible muted actions with concise explanations and a save-time cascade flow.

May conflict:

- Current frontend code and tests assume assigned templates are fully locked for direct edit and ordinary actions.
- Current batch archive API and tests assume partial-success skip semantics.
- Current manual QA docs already describe the target behavior as if it were live.

Safest implementation order:

1. Backend contract additions and template action-state computation.
2. Backend template update, archive, cascade, and strict bulk-archive enforcement.
3. Frontend contract consumption plus list, route, and wizard changes.
4. Backend and frontend regression updates.
5. Documentation and manual-QA alignment after behavior is validated.

## Acceptance criteria

- Assigned templates are editable only when all live linked assignments are scheduled and outside the action-lock threshold.
- Assigned templates are not editable when any live linked assignment is active.
- Assigned templates are not editable when any live linked assignment is within the action-lock threshold.
- Assigned templates remain non-archivable while any linked assignment is scheduled or active.
- Assigned-template edits reject `intended_evaluator` changes in the backend.
- Assigned-template edits reject draft-save behavior while assigned.
- Saving an eligible assigned-template edit creates a new template version.
- The admin can choose exactly which eligible linked scheduled assignments adopt the new version.
- Cascade selection uses versioned assignment targets and rejects stale selections atomically.
- Unselected, ineligible, or active assignments remain pinned to their existing version.
- Shared-template assignments clearly indicate that both evaluator-role bindings move together when selected.
- Cascaded assignment version updates create audit history and do not send evaluator notifications.
- Template list/detail views keep Edit and Archive visible with concise disabled-state explanations instead of the current verbose lock subtitle.
- Bulk archive stays disabled when the current selection includes any non-archivable template; template bulk archive does not use skip semantics.
- Direct edit routes for eligible assigned templates work.
- Direct edit routes for ineligible assigned templates remain blocked with concise feedback.
- Backend and frontend test coverage exists for lifecycle, cascade, routing, and disabled-action UX regressions.

## Implementation checklist

### Discovery and contract

- [x] Re-verify the current backend template read/update/archive surfaces before code changes start
- [x] Add template action-state fields to backend schemas and responses
- [x] Extend template usage/read contracts with assignment version, affected-role, pinned-version, and cascade-eligibility detail
- [x] Update frontend API typings/hooks for the new contract shape

### Backend

- [x] Implement backend template `can_edit` and `can_archive` computation from linked assignment lifecycle
- [x] Replace coarse assigned-template write/archive guards with action-state enforcement
- [x] Block assigned-template draft saves
- [x] Block assigned-template `intended_evaluator` changes
- [x] Preserve `assigned` status after eligible assigned-template saves
- [x] Implement selective cascade request handling
- [x] Validate versioned cascade targets and reject stale selections atomically
- [x] Repoint selected eligible scheduled assignments atomically
- [x] Increment each cascaded assignment version during repoint
- [x] Rewrite affected assignment summary snapshots during cascade
- [x] Append assignment audit entries for template-cascade updates
- [x] Keep evaluator notifications suppressed for version-only cascade updates
- [x] Align single and bulk archive behavior
- [x] Reject mixed-eligibility bulk archive batches at submit time

### Frontend

- [x] Replace hidden locked actions with visible muted Edit and Archive actions
- [x] Remove the current verbose lock subtitle/message
- [x] Implement concise tooltip/helper copy for unavailable actions
- [x] Update direct edit-route gating to follow backend `can_edit`
- [x] Lock audience selection while editing assigned templates
- [x] Hide or disable `Save as draft and exit` while assigned
- [x] Build the linked-assignment selective-cascade dialog/modal flow
- [x] Show affected-role labels for each cascade row, including shared-template rows that affect both roles
- [x] Submit cascade intent from the wizard save flow
- [x] Keep zero-selected flow mapped to `keep_existing`
- [x] Disable bulk archive for mixed archivable and non-archivable selections with concise helper copy

### Tests

- [x] Add backend tests for template action-state matrix
- [x] Add backend regression tests for assigned-template edit restrictions
- [x] Add backend cascade tests for `keep_existing`
- [x] Add backend cascade tests for `cascade_selected`
- [x] Add backend stale-selection atomicity tests using versioned cascade targets
- [x] Add frontend tests for visible disabled-looking actions
- [x] Add frontend tests for concise lock copy
- [x] Add frontend tests for eligible and blocked direct edit routes
- [x] Add frontend tests for selective-cascade dialog behavior
- [x] Add frontend tests for affected-role display in cascade rows
- [x] Add frontend tests for zero-selection keep-existing behavior
- [x] Add frontend tests for strict mixed-selection bulk archive behavior

### Documentation and rollout

- [x] Update `docs/evaluations/README.md` with the delivered behavior
- [x] Update `docs/planning/handoffs/2026-03-27-evaluation-assignment-phase-7-manual-test-matrix.md` so assigned-template QA stays aligned with the delivered behavior
- [x] Add a supersede note in `specs/006-faculty-evaluation-flow/spec.md` for the legacy blanket assigned-template lock wording
- [x] Add a supersede note in `specs/009-evaluation-assignment/quickstart.md` for the legacy fully locked assigned-template wording
- [x] Update this plan with implementation notes and completed checklist items
- [x] Record any behavior changes or justified deviations in the execution log below

## Execution log

Use this section during implementation and debugging. Add dated entries for important changes, discoveries, regressions, or decisions.

### 2026-03-27

- Planning document created from repository inspection, targeted external research, and user-confirmed policy decisions.
- Locked decisions recorded:
  - assigned templates may be edited only when linked live assignments are all scheduled and outside the action-lock threshold
  - archive remains blocked while in live use
  - `intended_evaluator` remains locked while assigned
  - save-time selective cascade uses specific assignment selection
  - cascade side effects are audit-only
  - locked actions stay visible but muted, with concise explanations
- Resolution follow-up locked additional implementation details:
  - selective cascade submits versioned assignment targets, not bare assignment ids
  - cascade impact rows stay assignment-based and expose affected evaluator roles explicitly
  - shared-template selections move both role bindings together
  - template bulk archive is strict for the selected set and does not use skip semantics
- Realignment and verification pass completed against current repo truth before implementation.
- Confirmed current repo gaps relative to this plan:
  - template read models do not yet expose backend-owned action-state fields
  - template edit and archive enforcement is still coarse status-based
  - template usage data does not yet expose assignment-level cascade impact metadata
  - direct edit routing and wizard gating still treat assigned templates as fully locked
  - batch archive still uses partial-success skip semantics
  - the Phase 7 manual test matrix already describes this follow-up as if it were delivered
- Locked execution order for implementation:
  - backend action-state and contract work first
  - backend template-mutation, cascade, and strict bulk-archive logic second
  - frontend action-state rendering, direct-route gating, wizard restrictions, and cascade dialog third
  - regression coverage and documentation alignment last
- Backend implementation milestone completed and verified:
  - template list/detail contracts now expose backend-owned `can_edit`, `can_archive`, `edit_lock_message`, and `archive_lock_message`
  - template usage rows now expose period version, template mode, affected roles, pinned version metadata, and cascade eligibility/lock reasons
  - template mutation rules now enforce lifecycle-aware edit/archive eligibility, block assigned-template draft saves, block assigned-template audience changes, preserve `assigned` status on eligible live edits, and support atomic selective cascade
  - cascaded assignment updates now increment assignment versions, rewrite `summary_snapshot.template_setup`, and append assignment audit logs marked with `update_source = template_cascade`
  - single and bulk archive now share the same lifecycle-aware non-archivable behavior; mixed batch selections fail atomically instead of skipping live templates
  - focused backend verification completed with:
    - `pytest apps/backend/tests/services/test_assignment_lifecycle.py -q`
    - `pytest apps/backend/tests/api/test_evaluation_templates.py -q`
    - `pytest apps/backend/tests/api/test_evaluation_periods.py -q -k template_usage_returns_distinct_period_counts_and_filter_context`
    - combined rerun: `pytest apps/backend/tests/services/test_assignment_lifecycle.py apps/backend/tests/api/test_evaluation_templates.py apps/backend/tests/api/test_evaluation_periods.py -q -k 'template_usage_returns_distinct_period_counts_and_filter_context or not test_assignment_endpoints_require_university_admin_role'`
- Frontend and documentation milestone completed and verified:
  - frontend API types now consume backend-owned template action-state fields and assignment-level cascade metadata
  - the templates list now keeps Edit and Archive visible for non-archived templates, uses muted tooltip-backed unavailable actions, removes the old verbose assigned lock subtitle, and disables bulk archive when the current selection includes any non-archivable template
  - direct edit routing now follows backend `can_edit` instead of treating every assigned template as fully blocked
  - the template wizard now hides draft-save for assigned templates, locks the audience selector while assigned, and opens a linked-assignment selective-cascade review dialog on save for eligible assigned-template edits
  - the selective-cascade review now shows assignment-level rows, affected evaluator-role labels, current-version metadata, and zero-selection `keep_existing` behavior
  - docs were updated so the evaluations cheatsheet, manual QA matrix, and legacy spec/quickstart wording no longer describe the assigned-template refinement as merely planned
  - focused frontend verification completed with:
    - `npm --prefix apps/frontend run typecheck`
    - `npm --prefix apps/frontend run test:integration -- src/test/evaluations/template-wizard.test.tsx src/test/evaluations/template-wizard-routing.test.tsx src/test/evaluations/templates-list-actions.test.tsx`
    - `npm --prefix apps/frontend run build`
- Plain-language copy refinement and full ready-to-merge validation completed:
  - remaining new tooltip and helper copy was shortened to avoid jargon-heavy terms such as "pinned" and "adopt" in the admin template edit flow
  - the save-time assignment review dialog now prefers plain language such as "use the new version", "current version", and "used by" instead of more technical wording
  - the full repo routine passed after those copy adjustments:
    - `make fmt`
    - `make ci`
    - `npm --prefix apps/frontend run build`

## Debugging notes for later sessions

- If disabled-action tooltips do not show, inspect the shared button disabled styling and confirm the control is not using native disabled pointer suppression in the explanation path.
- If archive state appears to “flip back,” inspect assignment lifecycle recalculation logic before assuming the template archive path is broken.
- If selective cascade behaves inconsistently, verify:
  - template version creation
  - assignment repoint transaction boundaries
  - assignment summary snapshot regeneration
  - stale-selection validation at commit time
- If direct edit routing seems wrong, compare list/detail `can_edit` responses with route-loader or page-load gating behavior.

## Change log for future deviations

Add entries here if implementation deliberately changes a locked decision in this file.

- None yet.

## Carry-forward note

- Older specs or quickstarts that still describe all assigned templates as fully locked should be treated as historical context for this scope, not as the current decision source. When implementation is delivered, update those docs with a brief supersede note so later sessions do not drift back to the older rule.
