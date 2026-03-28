# Evaluation Assignment Composer Guidance Audit

> Working-tree note: this audit is based on the live local workspace, including unstaged edits. It does not treat branch `HEAD` as the current-state authority. `HEAD` is relevant only when explaining drift, not when describing present behavior.

## Purpose

This document records a focused UX audit of the one-off Evaluation Assignment composer in the current workspace, specifically the Academic Term and Schedule window guidance surfaces. It is a decision memo, not an implementation spec.

The goal is to determine whether the current helper-strip pattern should be preserved and refined, consolidated and repositioned, or replaced entirely.

## Sources Reviewed

- `apps/frontend/src/features/evaluations/admin/AssignmentPage.tsx`
- `apps/frontend/src/features/evaluations/admin/assignment-data.ts`
- `apps/frontend/src/api/evaluations/periods.ts`
- `apps/backend/app/schemas/evaluations/assignments.py`
- `apps/frontend/src/test/evaluations/assignment-page.test.tsx`
- `helpful-standards/ui-ux-principles.md`
- `apps/frontend/AGENTS.md`

## Scope

Primary scope:

- The Academic Term unavailable-semester helper strip.
- The Schedule window anchor-year helper strip.
- The Schedule window range summary strip.
- Section-level validation errors as comparison surfaces.

Reference-only scope:

- Template availability notices inside the same composer, only to compare hierarchy and tone.

Out of scope:

- Removed recurring planner behavior.
- Template-wizard warnings.
- Full implementation planning for a redesign.

## Current-State Inventory

### 1. Academic Term helper strip

Current behavior:

- Unavailable term reasons are computed from current planner occupancy and anchor-year availability in `AssignmentPage.tsx`.
- The condensed unavailable reason is usually reduced to `All slots already used.` even when a fuller backend-aware reason also exists.
- The UI renders all unavailable-semester reasons together in one muted strip below the Academic Term fields.

Evidence:

- Message construction: `AssignmentPage.tsx:3587` to `AssignmentPage.tsx:3592`
- Strip aggregation: `AssignmentPage.tsx:3633` to `AssignmentPage.tsx:3643`
- Strip placement: `AssignmentPage.tsx:5977` to `AssignmentPage.tsx:5984`

Observed effect:

- The message is detached from the disabled semester option it explains.
- Multiple semester reasons are flattened into one low-emphasis block, which weakens scannability and urgency.

### 2. Schedule window anchor-year helper strip

Current behavior:

- The anchor rule text is defined as `"{semester} dates for {school year} must use calendar year {year}."`
- After school year and semester are selected, the same anchor rule is shown in a muted strip above the date fields.
- The same rule is also enforced in validation and in the calendar year picker itself.

Evidence:

- Message definition: `AssignmentPage.tsx:728` to `AssignmentPage.tsx:757`
- Strip derivation: `AssignmentPage.tsx:4582` to `AssignmentPage.tsx:4589`
- Strip placement: `AssignmentPage.tsx:5998` to `AssignmentPage.tsx:6003`
- Validation reuse: `AssignmentPage.tsx:4828` to `AssignmentPage.tsx:4838`
- Test proving current expectation: `assignment-page.test.tsx:3549` to `assignment-page.test.tsx:3562`

Observed effect:

- The user sees the rule as prose, but the UI already communicates the same constraint more strongly by hiding invalid years in the calendar.
- Because the strip is not directly attached to the date control, it reads like general explanation rather than immediate field guidance.

### 3. Schedule window range summary strip

Current behavior:

- Once both dates are present, the UI shows a separate `Range: ...` strip below the start/end cards.
- The same chosen dates are already visible in the date fields and in the calendar footer state.

Evidence:

- Range derivation: `AssignmentPage.tsx:4578` to `AssignmentPage.tsx:4580`
- Range strip placement: `AssignmentPage.tsx:6096` to `AssignmentPage.tsx:6099`

Observed effect:

- This adds another strip-shaped message in the same section, but it does not communicate a new rule.
- It competes for attention with the actual scheduling controls and any real validation feedback.

### 4. Section-level validation errors

Current behavior:

- Academic and schedule failures render as destructive alerts, not muted helper strips.
- These errors already provide stronger hierarchy than the helper strips.

Evidence:

- Section error renderer: `AssignmentPage.tsx:1640` to `AssignmentPage.tsx:1651`
- Academic validation: `AssignmentPage.tsx:4795` to `AssignmentPage.tsx:4815`
- Schedule validation: `AssignmentPage.tsx:4817` onward

Observed effect:

- The hierarchy difference is clear: real errors are easy to notice, helper strips are easy to skip.
- This makes the current helper-strip pattern feel secondary even when it is trying to teach a prerequisite rule.

## Constraint-Delivery Map

### Academic Term constraints

Delivered by:

- Disabled school-year options labeled `Fully scheduled`.
- Disabled semester options labeled `Unavailable`.
- Academic Term helper strip listing unavailable semesters.
- Final academic validation errors if required selections are missing.

Interpretation:

- The select controls already carry meaningful state.
- The helper strip is acting as a detached explanation layer rather than the primary delivery mechanism.

### Schedule window constraints

Delivered by:

- Anchor helper strip.
- Start-date calendar year/month bounds.
- Blocked-window disabled dates.
- Start-time minimums passed directly into the time field.
- Auto-adjusted end date and end time when the current choice falls outside current bounds.
- Schedule validation errors, including the same anchor-year rule.

Interpretation:

- The actual controls are already enforcing the rule set.
- The strip layer now overlaps with field behavior instead of cleanly complementing it.

## Ranked Findings

### 1. High: The anchor-year message is duplicated across three delivery layers

The same rule is conveyed as prose, as calendar constraints, and again as a validation error. The control behavior is more actionable than the strip, so the strip becomes easy to ignore until the user hits a restriction.

### 2. High: The Academic Term helper strip is too detached from the disabled option it explains

Semester unavailability is primarily experienced inside the select, but the explanation lives in a separate block below the entire field cluster. This forces the user to connect the disabled state and the explanation manually.

### 3. Medium: The schedule section has too many strip-shaped surfaces for too little signal

Anchor guidance, range summary, and destructive validation can all appear in the same section. Only one of those is truly actionable at a time, but the visual pattern is similar enough that the important one does not reliably win.

### 4. Medium: Current helper-strip styling is too close to passive informational chrome

The muted, rounded panel treatment is consistent with general informational surfaces elsewhere in the composer, which lowers urgency and makes prerequisite guidance feel optional.

### 5. Medium: Some helper copy is shorter than before, but the main UX problem is now pattern competition, not just wording length

The workspace already reduced some unavailable reasons to compact phrases such as `All slots already used.` The remaining problem is less about raw sentence length and more about where the guidance sits relative to the control that already enforces the rule.

## Root-Cause Matrix

### Academic Term helper strip

- Copy density: acceptable after recent simplification.
- Placement: weak.
- Visual hierarchy: weak.
- Timing: acceptable.
- Redundancy: moderate.
- Net issue: detached explanation for a control-level restriction.

### Schedule anchor helper strip

- Copy density: moderate.
- Placement: weak.
- Visual hierarchy: weak.
- Timing: good.
- Redundancy: high.
- Net issue: prose duplicates stronger embedded control behavior.

### Schedule range summary strip

- Copy density: light.
- Placement: acceptable.
- Visual hierarchy: unnecessary.
- Timing: acceptable.
- Redundancy: high.
- Net issue: low-value strip that adds noise rather than clarity.

## Recommendation

Decision: `Consolidate + reposition`.

Rationale:

- The current approach is not fundamentally broken. The composer already has the right kinds of guidance: pre-emptive notice, embedded control constraints, and hard validation.
- The main issue is that guidance is distributed across detached strips that compete with stronger signals from the controls themselves.
- A full pattern replacement is not justified yet because the underlying structure can likely be improved by tightening proximity, reducing duplicate surfaces, and reserving strip-style panels for only the most important pre-emptive rule at a given moment.

## Keep / Fix / Replace Judgment

### Keep

- Pre-emptive guidance for anchored terms should remain part of the experience.
- Term unavailability should remain visible before the user reaches review/submit.
- Strong destructive validation states should remain separate and prominent.

### Fix

- Move term-specific explanations closer to the affected control.
- Reduce the number of strip-shaped informational surfaces in the Schedule window.
- Let embedded control constraints do more of the explanation work where they are already self-evident.
- Reserve higher-emphasis guidance surfaces for constraints users need to understand before interacting, not after the control already proves the point.

### Replace only if later planning proves all of the following

- Inline or near-field guidance cannot make the anchored-year rule noticeable enough.
- Detached strip patterns still compete with field-level constraints after consolidation.
- The composer needs a clearly different guidance contract, not just smaller copy and better placement.

## Redesign Threshold

Preserve the current pattern family if later refinement can achieve all of the following:

- One primary explanatory surface per rule, not multiple parallel ones.
- Clear proximity between the notice and the affected control.
- Distinct hierarchy between passive information, pre-emptive warning, and blocking error.
- Less dependence on users reading general prose to understand a rule the controls already enforce.

Escalate to a bigger redesign only if later refinement still leaves:

- Detached helper copy that users can safely ignore until failure.
- Persistent duplication between strips, control behavior, and validation.
- No reliable visual distinction between optional informational context and prerequisite restrictions.

## Deferred Inputs For Follow-Up Planning

If a later implementation plan is approved, it should evaluate:

- Replacing the Academic Term strip with tighter control-adjacent unavailable-state explanation.
- Folding the anchor rule into the schedule field cluster instead of leaving it as a separate full-width strip.
- Removing the standalone `Range:` strip or merging that feedback into the existing field cluster.
- Defining one restrained guidance hierarchy for this composer so informational helper text does not visually imitate warnings or errors.

## Conclusion

The current workspace does not justify a full rebuild of the guidance pattern. The evidence supports a narrower next step: preserve the basic guidance structure, reduce redundant strip usage, and reposition the remaining guidance closer to the controls that already enforce the same rules.
