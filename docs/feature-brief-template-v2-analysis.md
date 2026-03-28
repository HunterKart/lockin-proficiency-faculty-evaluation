# Feature Brief Template (v2) Analysis and Rationale

This document analyzes the existing feature brief prompt template and proposes a v2 template designed to reduce downstream rework when using the Speckit workflow (especially `/speckit.specify`).

Primary artifacts reviewed:

- Existing template: `docs/temp/feature-brief-template.md`
- Proposed template: `docs/temp/feature-brief-template-v2.md`
- Speckit prompts: `.codex/prompts/speckit.specify.md`, `.codex/prompts/speckit.clarify.md`, `.codex/prompts/speckit.analyze.md`
- Spec template: `.specify/templates/spec-template.md`
- Example brief/spec pair:
  - Brief: `docs/feature-specs-temp/plans/registration-management-module-feature-brief.md`
  - Spec: `specs/008-registration-management/spec.md`

## Summary

The v1 template is directionally strong (what/why, non-technical, explicit open questions), but it has a few predictable failure modes in a Speckit pipeline:

- It references a "config line" without defining its required format.
- It provides no way to pick a sensible config automatically, so "mode" and "questions_first" choices are either manual or inconsistent.
- It does not explicitly optimize for Speckit's required outputs (prioritized, independently testable user journeys; testable requirements; measurable success criteria).
- It does not explicitly support the common usage pattern of "one shippable module bundle" (multiple related features shipping together) and therefore makes scope drift more likely.
- It discourages structure so strongly that downstream spec generation may need to infer priorities/slices, which increases guessing.
- It does not force resolution of vague terms (e.g., "unusually high") that Speckit will otherwise quantify by guessing.
- It does not consistently force working definitions for policy-like terms (for example: "university email") or require measurable success signals, which increases later churn.

v2 addresses these by (1) defining a strict config header, (2) adding a "Prioritized MVP Journeys" section explicitly aligned to Speckit's user-story requirements, (3) adding a bounded module-bundle mode, (4) making "Current State" conditional, and (5) adding anti-hallucination guardrails around vague adjectives and open questions.

## What Speckit Needs (Downstream Contract)

Speckit's `/speckit.specify` output template requires:

- Prioritized user journeys (P1/P2/P3) that are independently testable.
- Acceptance scenarios in Given/When/Then form.
- Testable functional requirements (FR-###) and measurable success criteria (SC-###).
- A small number of high-impact unresolved items (it limits `[NEEDS CLARIFICATION]` markers).

If the brief does not make priorities and slices explicit, `/speckit.specify` must invent them. That is usually where "rework" shows up: mismatched slicing, assumed roles/permissions, and numbers/thresholds guessed from vague language.

## Evidence From Repo Artifacts

The registration management brief includes "smart guidance, such as warning when a usage limit is unusually high" (brief). In the 008 spec, this became fully quantified warning thresholds and a copy contract (spec). Those specifics were not present in the brief, so they were necessarily guessed during spec generation.

This is not inherently wrong, but it is a classic rework trigger: once an implementation starts, the product owner often revisits these "soft guidance" thresholds/copy, and the diff ripples into frontend tests and behavior.

v2's approach is to treat vague guidance as a required decision point: quantify it roughly, convert it to an explicit assumption, or mark it as an open question.

## v1 Strengths (Keep)

- Strong instruction to focus on WHAT/WHY and avoid implementation details.
- Clear handling of ambiguities via Open Questions.
- Helpful sectioning that fits product communication.

## v1 Gaps (Fix)

1. Undefined config line.
2. No auto-detection of config defaults.
3. No explicit "single feature vs module bundle" mode.
4. No explicit "prioritized MVP journeys" contract.
5. Overly strict structure discouragement that can reduce extractability for spec generation.
6. No explicit rule to de-vague language into testable thresholds or explicit assumptions.
7. No explicit "Current State" capture rule (optional, but mandatory when partial implementation exists).

## v2 Changes (Decision-Complete)

v2 introduces:

- A strict config header:
  - `config: mode=<compact|standard|thorough>; questions_first=<yes|no>; bundle=<single|module>`
  - The header values are auto-detected from the brain-dump (defaults: `mode=standard`, `questions_first=yes`, `bundle=module`).
- Explicit support for bounded module bundles (`bundle=module`).
- A "Prioritized MVP Journeys" section where minimal list structure is allowed, specifically to produce:
  - priority ordering (P1/P2/P3),
  - independently testable slices,
  - a "done" definition per slice.
- Acceptance scenarios that must cover at least P1, with optional negative/edge scenarios.
- A conditional "Current State" section:
  - included only when partial implementation exists or is implied,
  - used to avoid rework caused by assuming greenfield behavior.
- Anti-hallucination guardrails:
  - do not invent behavior,
  - convert vague adjectives into thresholds, assumptions, or open questions.
  - force policy-like terms into working definitions, assumptions, or open questions.
- A stronger success criteria expectation: include at least two simple measurable signals (or convert missing numbers into an explicit open question).

## Rubric: What "Good Enough for /speckit.specify" Looks Like

Use this rubric to decide whether a feature brief is ready to feed into `/speckit.specify` (or whether another clarification pass is required first).

| Area | Pass Condition | Common Failure Mode | Typical Rework |
|------|----------------|---------------------|----------------|
| Scope | In/out boundaries are explicit | "Everything related to X" scope | Splitting tasks/spec mid-implementation |
| Priorities | P1/P2 slices are explicit and independently testable | No clear MVP slice | Incorrect story decomposition in spec |
| Roles & permissions | Roles and "must not be allowed" rules are explicit | Assumed permissions | Security changes + test rewrites |
| Rules & states | State transitions + invariants are stated when relevant | "Should be robust" wording | Backend behavior drift and edge bugs |
| Vague guidance | Vague terms are quantified or marked as assumptions/questions | "unusually high" / "fast" / "smart" | Threshold churn and UX changes |
| Acceptance scenarios | At least 1 per P1 journey, plus key negative cases | Only happy-path prose | Missing tests, unclear DoD |
| Current state | Included when partial implementation exists | Missing what already exists | Integration churn, duplicate work |
| Success criteria | At least 2 outcome signals exist | Generic "works well" | Unclear release readiness |

## Recommended Workflow (Practical)

1. First pass with `questions_first=yes`:
   - Generate the brief primarily to surface high-impact open questions.
   - Resolve answers in a short discussion (your current approach already does this well).
2. Second pass with `questions_first=no`:
   - Generate the finalized brief with open questions minimized.
   - Ensure P1/P2 journeys are explicit and bounded.
3. Feed the brief into `/speckit.specify`.
4. If `/speckit.specify` introduces `[NEEDS CLARIFICATION]`, run `/speckit.clarify` to encode those decisions into `spec.md` before planning.

## Lightweight Validation (Why v2 Should Reduce Rework)

v2 is designed to reduce rework by forcing the brief to encode the specific information that Speckit will otherwise guess:

- Prioritized slices: prevents Speckit from choosing an MVP boundary you disagree with.
- Quantification or explicit assumptions: prevents "smart guidance" and "fast" from turning into arbitrary thresholds.
- Conditional current state: prevents greenfield assumptions when you are actually integrating with an existing frontend module.

If you want a stronger proof for a specific upcoming module, the most reliable validation is to A/B a real brain-dump:

- Use v1 to produce a brief, then run `/speckit.specify`, and record where guesses appeared.
- Use v2 on the same brain-dump, then run `/speckit.specify`, and compare:
  - count of assumptions needed,
  - count/severity of `[NEEDS CLARIFICATION]`,
  - amount of manual edit you do before `/speckit.plan`.

## Files

- v1 template (unchanged): `docs/temp/feature-brief-template.md`
- v2 template (new): `docs/temp/feature-brief-template-v2.md`
