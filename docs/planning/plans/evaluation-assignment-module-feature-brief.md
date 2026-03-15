config: mode=thorough; questions_first=no; bundle=module

# Evaluation Assignment Module Feature Brief

## 0. Current State

The Evaluation Assignment module already exists as a partially integrated University Admin flow on the `eval-assignment-ui-cleanup` branch. The current frontend preview is the approved interaction baseline where it is already coherent: admins can reach the page, review backend-driven lists and metadata, use live academic-reference data, and move through placeholder create, detail, edit, archive, and school-year-management flows. However, the core write paths, persisted audit behavior, assignment-specific notifications, and full template-linked lifecycle handling are still incomplete or intentionally disabled.

Current-state truth for what is already implemented belongs first to the repository and the companion analysis document, [`evaluation-assignment-module-analysis.md`](./evaluation-assignment-module-analysis.md). This brief serves a different role: it organizes the intended module behavior and scope from current planning direction so later implementation and SpecKit work can preserve the product intent without confusing desired behavior with already-shipped behavior.

## 1. Overview

Evaluation Assignment is a university-admin-only module bundle with two tightly linked responsibilities. The first is managing evaluation assignments or periods: deciding when evaluations happen, for which academic slice they apply, and which evaluation form templates are used for students and department heads. The second is managing school years so universities can plan both current and future evaluation activity from within the same operational area.

The module is intentionally connected to Evaluation Form rather than duplicating template authoring inside Assignment. Evaluation Form remains responsible for template creation, activation, archival, preview, and version history, while Evaluation Assignment is responsible for deciding when and where those templates are used. The module also serves as an operational prerequisite for later evaluation-flow work, since the broader evaluation process depends on reliable assignment and timing setup.

## 2. Goals and Value

The main goal is to let University Admins manage evaluation timing and template assignment without off-system spreadsheets, ad hoc reminders, or developer intervention. Admins should be able to create a valid evaluation window, connect it to the correct evaluation form setup, review the full result before saving, and trust that the system protects them from unsafe or contradictory scheduling choices.

This module also matters because many universities operate on repeatable rhythms. They often reuse the same or similar templates across midterm and finals periods and plan ahead by school year. The module therefore needs to support both immediate one-off scheduling and a more repeatable planning mode, while preserving history, avoiding silent conflicts, and staying aligned with Evaluation Form.

## 3. Users, Roles, and Permissions

Direct users are University Admins associated with a specific university. They are the only users who can open this module, create or revise assignments, manage school years, review assignment details, inspect assignment audit activity, and use any consistent-planning functionality that later becomes part of the shipped module.

Students, faculty members, and department heads are indirect users. They do not manage assignments here, but they are affected by the schedule, templates, and notifications configured by University Admins. The module must not expose management controls to those roles, and it must not allow cross-university visibility or action.

## 4. Scope and Non-Goals

In scope is the full realization of the existing admin workspace as a functioning module: assignment listing and discovery, assignment details, single-assignment scheduling, pre-start editing, controlled retirement or archival behavior, school-year management, template-linked validation, audit visibility, and notification preferences tied to assignment scheduling. Also in scope is the continued relationship with Evaluation Form, including template availability, in-use visibility, version-sensitive reuse, and guardrails around assigned templates.

Also within the intended module direction is a repeatable planning capability for universities with stable evaluation cadences. That capability is currently best described as a consistent mode or blueprint-style flow that generates explicit future assignments rather than hiding scheduling inside opaque automation. It remains part of the planned module direction, but core one-off assignment writes and school-year management should be treated as the first implementation priority before this broader planning mode is finalized.

Out of scope are evaluator-facing submission flows, analytics or reporting, hard deletion of assignments, silent recurring automation that creates live periods without explicit admin action, and moving template-authoring responsibilities out of Evaluation Form. Expansion beyond the currently supported backend assessment periods should not be assumed without an explicit decision.

## 5. Prioritized MVP Journeys

1. **P1: Schedule a valid assignment.** A University Admin starts from the main Assignment workspace, opens the new-assignment flow, selects the academic slice, defines a valid schedule window, chooses the template mode, reviews the summary, and saves a scheduled assignment. This journey depends on timing guardrails, template-availability rules, template-role validation, and a clear confirmation step. It is done when a standard one-off assignment can be created without workarounds and immediately appears in the main workspace.

2. **P1: Manage school years for planning.** A University Admin opens school-year management, reviews university-specific years, adds a new year by entering only the starting year, and immediately uses that year when configuring an assignment. This journey depends on tenant scoping, automatic end-year derivation, usable future-year planning behavior, and clear lifecycle rules for years that are inactive or far in the past. It is done when admins can plan ahead without engineering assistance.

3. **P1: Review and revise a pre-start assignment.** A University Admin opens an assignment from the main list, reviews its details, checks audit activity, and updates or retires the assignment before it starts. This journey depends on state-aware edit restrictions, visible history, template-linked safety rules, and conflict protection when multiple admins touch the same record. It is done when pre-start mistakes can be corrected without losing traceability or compromising active evaluation periods.

4. **P2: Reuse a stable planning pattern.** A University Admin defines or uses a repeatable planning pattern for future school years so common evaluation schedules do not need to be recreated from scratch every cycle. This journey depends on clear boundaries between blueprint intent and live assignments, template-version expectations, and explicit generation of ordinary assignments. It is done when repeated future planning is materially faster than manual recreation while still preserving reviewable assignment records.

## 6. Core Workflows

An admin enters Evaluation Assignment and lands on a workspace that follows the operational feel of modules such as Registration Management and Evaluation Form. KPI cards summarize the current assignment surface area, search and filters narrow the visible records, and a table presents each assignment using its academic term context, schedule window, template usage, lifecycle state, and available actions. The top-level actions include opening the school-year manager and starting a new assignment.

Opening an assignment shows a deeper detail experience rather than sending the admin into a separate page. The details view surfaces the academic context, current state, schedule, assigned templates, and a supporting timeline or audit panel, then exposes only the actions still allowed at that stage. Pre-start assignments can be revised from this flow, while assignments that are already active or ended remain viewable but should no longer allow unsafe changes. The module should never encourage hard deletion of assignments that may already have downstream evaluation data attached.

Creating a new assignment follows a guided sequence. The admin first specifies the academic slice by choosing the school year, semester, teaching modality, and assessment term. The admin then defines the schedule window using explicit start and end date-time values. The last major step is template configuration, where the admin chooses between separate templates for students and department heads or one shared template for both. If the chosen template mode has no valid templates available, the module should stop the flow clearly and offer a path back to Evaluation Form so the admin can create or activate what is missing.

Before saving, the module presents a final review step summarizing the entire assignment and allowing the admin to confirm or return for edits. The current preview uses the typed phrase `SCHEDULE`, and that should be treated as the working confirmation default unless a future product decision intentionally changes it. The current preview also uses a warning-and-confirm flow for template-role mismatches; that remains the safest working baseline until a different policy is deliberately chosen. A notification preference is part of the intended scheduling flow, with the default expectation that participants are notified unless the admin explicitly opts out.

School-year management remains inside the same module instead of sending admins elsewhere for a basic planning prerequisite. Admins can review the years available to their university, search and filter them, add new years by entering only the starting year, and rely on the system to derive the end year. Future planning years should remain usable for scheduling. Beyond one-off assignment creation, the intended module direction also includes a consistent-planning mode that allows admins to reuse common schedule and template patterns while still generating explicit future assignments rather than background automation.

## 7. Behavior and Rules

Each assignment belongs to one university and one academic slice composed of school year, semester, teaching modality, and assessment term. The current backend allow-list supports `midterm` and `final`, while the preview still exposes `summer`; that mismatch should be treated as an explicit decision point rather than an assumed current capability. The schedule must always start in the future. As a working MVP default, scheduling should align with the current backend limits of a minimum `3`-day window, a maximum `45`-day window, and a maximum lead time of `365` days. If stakeholders later want a stricter minimum such as `7` days, that should be treated as an intentional product change rather than an assumed present rule. Assignment times should be interpreted and displayed using Philippine Standard Time so behavior does not drift by user locale.

The current working lifecycle vocabulary is `scheduled`, `active`, `ended`, and `archived`, because that is what the current repo and preview already align on. Scheduled assignments are the only ones that should remain editable. Active and ended assignments are read-only for ordinary admin management. Hard deletion is not part of the intended module behavior. Whether the product should introduce a distinct `cancelled` concept in addition to or instead of `archived` remains an open decision and should not be silently assumed during implementation.

Template selection must be role-safe and consistent with Evaluation Form labels. In separate-template mode, the student slot should use student-appropriate templates and the department-head slot should use department-head-appropriate templates. In shared mode, the system should use a shared template suitable for both evaluator groups. The current preview warns and requires explicit confirmation when an admin chooses a mismatched template. That warning-and-confirm pattern is the current working baseline because it matches the preview and historical behavior, but a future product decision could still choose a stricter hard-block if that proves more appropriate.

The module depends on Evaluation Form for template availability and lifecycle integrity. If no usable templates exist, the admin must receive a clear explanation and a direct path back to Evaluation Form. When a template is already used by assignments, the system should preserve assignment history and make in-use relationships visible. The working model is that active or past assignments remain pinned to the template version they were scheduled with, while future planning can still reuse current or newer valid versions. Current repo behavior already protects assigned templates from archival and uses optimistic locking for template edits, and future Assignment behavior needs to stay compatible with those constraints.

School years are tenant-specific even when different universities may logically share similar dates. Adding a new school year should require only the starting year, with the end year derived automatically. Future years should remain usable for planning. The current backend already distinguishes active and inactive behavior and uses current-year cutoffs for older years, but the product-level question of whether a separate historical or automatically archived school-year concept should exist is still unresolved. Until that is settled, the module should not assume destructive archival or data movement behavior for school years.

Auditability, notifications, and consistent planning remain part of the intended module behavior even though their final shape is not yet implementation-complete. The intended audit surface should at minimum capture assignment creation, edits, retirement or archival actions, and key schedule milestones. The intended notification behavior includes a configurable participant notification preference, with reminder behavior around `3` days before the start and another notification at the actual start of the assignment. The intended consistent-planning mode should create explicit future assignments from a reusable pattern rather than creating live periods silently in the background. Multiple admins may work in the same university at the same time, so assignment and school-year writes must not allow silent overwrites.

## 8. Edge Cases and Constraints

This module is only reliable if it stays behaviorally aligned with Evaluation Form. Template availability, template labels, assigned-template restrictions, and version visibility all affect whether Assignment can behave coherently. A mismatch between the two modules would make scheduling confusing and high-risk, so any later implementation needs to preserve clear cross-navigation, accurate in-use visibility, and compatibility with template version history.

The module must also handle stale data and concurrent admin activity safely. If one admin edits or retires an assignment while another admin is still viewing older details, the second admin must not silently overwrite the newer state. The same expectation applies to school-year changes and any later blueprint or consistent-planning flow. Ongoing and ended assignments need stronger protection than scheduled assignments because they are more likely to be connected to downstream evaluation data.

Operationally, the workspace should remain responsive enough to behave like the repo’s other admin modules. As a working expectation, most list searches and filter changes should update within about one second for normal single-university workloads. The module should also avoid dead-end states: when templates are unavailable, when the chosen schedule is invalid, or when a school year is not eligible for the desired action, the admin should receive a clear explanation and a path to recover.

## 9. Acceptance Scenarios

1. **Given** a University Admin with usable templates and a valid school year, **when** the admin creates a Midterm or Finals assignment within the current configured scheduling limits and confirms it using the working phrase `SCHEDULE`, **then** the system saves a scheduled assignment, returns the admin to the workspace, and shows the correct academic slice, schedule, template setup, and status.

2. **Given** a University Admin tries to create an assignment with a start in the past, a window outside the current configured limits, or an unsupported assessment term, **when** the admin attempts to continue, **then** the system blocks the save and clearly explains which scheduling rule failed.

3. **Given** a University Admin reaches a template mode with no valid templates available, **when** the admin tries to continue with scheduling, **then** the system stops the flow, explains what is missing, and offers a clear route back to Evaluation Form so the admin can create or activate the required template.

4. **Given** a University Admin selects a template whose role label does not match the intended evaluator slot, **when** the admin continues through the scheduling flow, **then** the system presents an explicit mismatch warning and requires confirmation before allowing the assignment to proceed.

5. **Given** a scheduled assignment that has not yet started, **when** a University Admin opens its details and edits or retires it, **then** the system allows the action, preserves visible history, and prevents the change from silently erasing the assignment record.

6. **Given** an active or ended assignment, **when** a University Admin opens its details, **then** the system keeps the assignment viewable but disables ordinary edit actions that would change the live or completed evaluation period.

7. **Given** a University Admin adds a future school year, **when** the creation is confirmed, **then** the system derives the end year automatically, stores the year for that university, and makes it available for future assignment planning in the same module.

8. **Given** two University Admins open the same assignment or school-year record, **when** one admin saves a change first, **then** the second admin’s stale action is blocked and the system requires a refresh or re-review before another write can proceed.

9. **Given** the consistent-planning capability is enabled later, **when** a University Admin generates future assignments from a reusable pattern, **then** the result is a set of ordinary assignments that still follow the same timing, template, and review rules as one-off scheduling.

## 10. Assumptions

This brief assumes the current Assignment page preview remains the interaction baseline unless later design work intentionally replaces it. It also assumes Evaluation Form continues to own template authoring, activation, archival, preview, and version history, while Evaluation Assignment owns the timing and usage of those templates.

Where the current repository already establishes a working default, this brief uses that default unless a future product decision explicitly changes it. That includes the current confirmation phrase, the current scheduling limits, the current lifecycle vocabulary, and the current preview’s warning-and-confirm mismatch behavior. Those defaults are not meant to erase your broader intended module scope; they are meant to keep the brief safe until later decisions intentionally change them.

This brief also assumes MVP implementation should first complete one-off assignment writes and school-year management before treating consistent planning or blueprint-style generation as the primary delivery target. Those broader planning capabilities remain part of the intended module direction, but they should not block the core write-enabled module from becoming functional.

## 11. Open Questions

The biggest unresolved policy question is whether `summer` should become a supported assessment term, remain visible only in the preview, or be removed until backend support expands. This matters because it changes the scheduling model, the UI, and the contract surface for later implementation.

The assignment lifecycle still needs a clear decision on whether `archived` is enough or whether the product should introduce a distinct `cancelled` concept with different behavior and audit meaning. This matters because it changes state naming, action labeling, template interactions, and how historical records are interpreted by admins.

Template mismatch handling also needs a final product decision. The current preview and historical pattern use a warning-and-confirm flow, while parts of the earlier planning language implied a stronger block. This matters because it affects both admin flexibility and the strictness of template-role safety.

The schedule-window policy is not fully settled. The current backend uses a `3`-day minimum, while parts of the planning language suggested a `7`-day minimum and left some time-of-day rules ambiguous. This matters because it changes validation behavior, acceptance criteria, and administrator expectations during scheduling.

School-year lifecycle semantics are still partially unresolved. The current backend distinguishes active and inactive behavior and applies current-year-based cutoffs, while the broader planning intent discussed a more explicit historical or automatically archived state for much older years. This matters because it affects visibility, editability, and whether any data movement or separate archival model should exist at all.

Audit history, assignment notifications, and consistent-planning or blueprint behavior remain intended scope, but their exact event model and delivery sequence are not fully locked. This matters because those decisions affect persistence needs, background processing behavior, and whether those capabilities ship in the same implementation wave as core one-off assignment writes.

The concurrency model for assignment edits and school-year changes also needs a final decision. The product intent clearly requires protection against silent overwrite, but the exact stale-write strategy and versioning boundary are not yet locked. This matters because it affects correctness, user messaging, and how closely Assignment should mirror the optimistic-locking behavior already present in template editing.

## 12. Success Criteria

This module is successful when University Admins can create, review, adjust, and plan evaluation assignments without relying on external tracking or developer intervention. A standard one-off assignment should be completable in roughly five minutes or less once the required school year and templates already exist, and a newly added school year should be usable for planning in the same admin session.

Operationally, most list searches and filter changes should respond within about one second for normal single-university workloads. Product success also means the module prevents common scheduling mistakes before save, preserves visible history for meaningful assignment changes, and keeps the Evaluation Assignment and Evaluation Form modules aligned enough that admins can move between them without confusion or duplicate work.
