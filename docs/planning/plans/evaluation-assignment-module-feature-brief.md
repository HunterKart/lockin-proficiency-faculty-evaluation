config: mode=thorough; questions_first=no; bundle=module

# Evaluation Assignment Module Feature Brief

## 0. Current State

The Evaluation Assignment module already exists as a partially integrated University Admin flow on the `eval-assignment-ui-cleanup` branch. The current frontend preview is the approved interaction baseline where it is already coherent: admins can reach the page, review backend-driven lists and metadata, use live academic-reference data, and move through placeholder create, detail, edit, archive, and school-year-management flows. However, the core write paths, persisted audit behavior, assignment-specific notifications, and full template-linked lifecycle handling are still incomplete or intentionally disabled.

Current-state truth for what is already implemented belongs first to the repository and the companion analysis document, [`evaluation-assignment-module-analysis.md`](./evaluation-assignment-module-analysis.md). This brief serves a different role: it organizes the intended module behavior and scope from current planning direction so later implementation and SpecKit work can preserve the product intent without confusing desired behavior with already-shipped behavior. That distinction matters for school years in particular: the current branch still exposes a mixed `system` plus `tenant` model as transitional implementation reality, but the intended product contract for future work is tenant-specific operational school-year management. It also matters for template selection: the current preview still follows a two-slot warning-and-confirm model, but the intended first-wave template-selection contract described below intentionally changes that behavior.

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

In scope is the full realization of the existing admin workspace as a functioning module: assignment listing and discovery, assignment details, single-assignment scheduling, explicit multi-window planning in one admin flow, pre-start editing, controlled retirement or archival behavior, school-year management, template-linked validation, minimal persisted audit visibility, and notification preferences tied to assignment scheduling. Also in scope is the continued relationship with Evaluation Form, including template availability, in-use visibility, version-sensitive reuse, and guardrails around assigned templates.

Also within the intended first-wave module scope is a repeatable planning capability for universities with stable evaluation cadences. For this brief, that capability is intentionally limited to explicit multi-window planning: an admin can configure multiple future assignment windows in one flow while reusing one approved template setup across that run, and the result is still a set of ordinary assignments rather than a hidden scheduler. Saved blueprint entities and recurring-rule automation remain follow-on work rather than first-wave requirements.

Out of scope are evaluator-facing submission flows, analytics or reporting, hard deletion of assignments, saved blueprint entities, silent recurring automation that creates live periods without explicit admin action, and moving template-authoring responsibilities out of Evaluation Form. Expansion beyond the currently supported backend assessment periods should not be assumed without an explicit decision.

## 5. Prioritized MVP Journeys

1. **P1: Schedule a valid assignment.** A University Admin starts from the main Assignment workspace, opens the new-assignment flow, selects the academic slice, defines a valid schedule window, chooses either a shared-template or separate-template setup, reviews the summary, and saves a scheduled assignment. This journey depends on timing guardrails, template-availability rules, template-mode rules, and a clear confirmation step. It is done when a standard one-off assignment can be created without workarounds and immediately appears in the main workspace.

2. **P1: Manage school years for planning.** A University Admin opens school-year management, reviews the school years used by their university, adds a new year by entering only the starting year, and immediately uses that year when configuring an assignment. This journey depends on tenant scoping, automatic end-year derivation, auto-active creation without extra setup, usable future-year planning behavior, and a simple active-versus-inactive lifecycle. It is done when admins can plan ahead without engineering assistance.

3. **P1: Review and revise a pre-start assignment.** A University Admin opens an assignment from the main list, reviews its details, checks audit activity, and updates or retires the assignment before it starts. This journey depends on state-aware edit restrictions, visible history, template-linked safety rules, and conflict protection when multiple admins touch the same record. It is done when pre-start mistakes can be corrected without losing traceability or compromising active evaluation periods.

4. **P2: Plan multiple future assignments in one run.** A University Admin configures one approved template setup and adds multiple future scheduling windows in a single planning flow so common evaluation schedules do not need to be recreated one-by-one. This journey depends on clear boundaries between explicit batch planning and deferred blueprint automation, visible review of every generated window, and ordinary assignment rules still applying to each created record. It is done when repeated future planning is materially faster than manual recreation while still preserving reviewable assignment records.

## 6. Core Workflows

An admin enters Evaluation Assignment and lands on a workspace that follows the operational feel of modules such as Registration Management and Evaluation Form. KPI cards summarize the current assignment surface area, search and filters narrow the visible records, and a table presents each assignment using its academic term context, schedule window, template usage, lifecycle state, and available actions. The top-level actions include opening the school-year manager and starting a new assignment.

Opening an assignment shows a deeper detail experience rather than sending the admin into a separate page. The details view surfaces the academic context, current state, schedule, assigned templates, and a supporting audit panel, then exposes only the actions still allowed at that stage. Pre-start assignments can be revised from this flow, while assignments that are already active or ended remain viewable but should no longer allow unsafe changes. The module should never encourage hard deletion of assignments that may already have downstream evaluation data attached.

Creating a new assignment follows a guided sequence. The admin first specifies the academic slice by choosing the school year, semester, teaching modality, and assessment term. The admin then defines the schedule window using explicit start and end date-time values. The last major step is template configuration, where the admin explicitly chooses between a shared-template mode and a separate-template mode. Shared mode uses one selector and should allow only templates labeled `shared`. Separate mode uses one student slot and one department-head slot, with each slot showing only templates appropriate for that evaluator role. If the chosen template mode has no valid templates available, the module should stop the flow clearly and offer a path back to Evaluation Form so the admin can create or activate what is missing.

Before saving, the module presents a final review step summarizing the entire assignment and allowing the admin to confirm or return for edits. The current preview uses the typed phrase `SCHEDULE`, and that should be treated as the working confirmation default unless a future product decision intentionally changes it. A notification preference is part of the intended scheduling flow, with the default expectation that participants are notified unless the admin explicitly opts out.

School-year management remains inside the same module instead of sending admins elsewhere for a basic planning prerequisite. Admins can review the school years used by their university, search and filter them, add new years by entering only the starting year, and rely on the system to derive the end year automatically. New tenant-owned years should become active on creation without a separate `active on creation` control, while genuinely past years should remain inactive by rule. Future planning years should remain usable for scheduling. Beyond one-off assignment creation, the first-wave module also includes explicit multi-window planning so admins can create several future assignments in one run while reusing one approved template setup. That capability should stay transparent and reviewable rather than relying on saved blueprints or hidden automation.

## 7. Behavior and Rules

Each assignment belongs to one university and one academic slice composed of school year, semester, teaching modality, and assessment term. For the first implementation wave, semester selection may include `1st Semester`, `2nd Semester`, or `Summer`, while supported assessment terms are locked to `midterm` and `final`. The schedule must always start in the future. Scheduling should align with the current backend-backed limits of a minimum `3`-day window, a maximum `45`-day window, and a maximum lead time of `365` days. Assignment times should be interpreted and displayed using Philippine Standard Time so behavior does not drift by user locale.

The current working lifecycle vocabulary is `scheduled`, `active`, `ended`, and `archived`, because that is what the current repo and preview already align on and what the intended first-wave contract now preserves. Scheduled assignments are the only ones that should remain editable through ordinary admin management. Only scheduled assignments should be archivable, and hard deletion is not part of the intended module behavior. Archival should remain reversible while the record is still pre-start and has no downstream evaluation activity, with restoration returning the assignment to `scheduled`. Active and ended assignments remain viewable but read-only for ordinary admin management.

Template selection must be role-safe and consistent with Evaluation Form labels. The first-wave contract uses an explicit template mode choice. In separate-template mode, the student slot should only show student-appropriate templates and the department-head slot should only show department-head-appropriate templates. In shared mode, the system should expose one selector and only allow templates labeled `shared`. Cross-role mismatch override is therefore not part of the ordinary first-wave assignment flow.

The module depends on Evaluation Form for template availability and lifecycle integrity. If no usable templates exist for the chosen mode, the admin must receive a clear explanation and a direct path back to Evaluation Form. For first-wave assignment selection, both `active` and `assigned` templates should be selectable, while archived templates should not be selectable for new assignments. Selection eligibility is separate from lifecycle locks: an assigned template may still be reused for a new assignment, but it remains locked for edit and archive while it is assigned. The working model is that active or past assignments remain pinned to the template version they were scheduled with, while future planning can still reuse current or newer valid versions. First-wave in-use visibility should require assigned counts in template summaries plus a direct way to jump into Evaluation Assignment with the relevant filter context, without requiring a dedicated usage-detail endpoint in the first wave.

School years are a tenant-specific product contract even when different universities may logically share similar dates. Adding a new school year should require only the starting year, with the end year derived automatically, and the new tenant-owned year should become active by default without a separate creation toggle. Future years should remain usable for planning. At the product level, school years use only `active` and `inactive` states. Older years remain retained records rather than moving into a separate historical or archived state. The current repo's mixed `system` plus `tenant` model should therefore be treated as transitional implementation reality, not as the long-term behavioral contract for the brief.

Auditability, notifications, and consistent planning are part of the intended first-wave module behavior, but they are intentionally limited to a minimal contract. The first-wave audit surface should persist assignment `create`, `edit`, `archive`, and `restore` events. The first-wave notification behavior uses the existing notify preference to control email and in-app notifications for all affected evaluator roles, including students, faculty, and department heads. When the notify option is enabled, notifications should cover scheduling or update actions, a reminder around `3` days before the start, and another notification at the actual start of the assignment. The first-wave planning mode should create explicit future assignments from a multi-window batch flow rather than creating live periods silently in the background. One planning run should reuse one approved template setup across many explicit windows, and the result should still be ordinary assignments rather than a hidden scheduler or saved blueprint entity. Multiple admins may work in the same university at the same time, so assignment and school-year writes must not allow silent overwrites. The required first-wave protection is optimistic stale-write rejection with a forced refresh or re-review before retrying. Realtime or websocket collaboration behavior is a future enhancement rather than part of the first-wave contract.

## 8. Edge Cases and Constraints

This module is only reliable if it stays behaviorally aligned with Evaluation Form. Template availability, template labels, assigned-template restrictions, and version visibility all affect whether Assignment can behave coherently. A mismatch between the two modules would make scheduling confusing and high-risk, so any later implementation needs to preserve clear cross-navigation, accurate in-use visibility, and compatibility with template version history.

The module must also handle stale data and concurrent admin activity safely. If one admin edits or retires an assignment while another admin is still viewing older details, the second admin must not silently overwrite the newer state. The same expectation applies to school-year changes and any later blueprint or consistent-planning flow. Ongoing and ended assignments need stronger protection than scheduled assignments because they are more likely to be connected to downstream evaluation data.

Operationally, the workspace should remain responsive enough to behave like the repo’s other admin modules. As a working expectation, most list searches and filter changes should update within about one second for normal single-university workloads. The module should also avoid dead-end states: when templates are unavailable, when the chosen schedule is invalid, or when a school year is not eligible for the desired action, the admin should receive a clear explanation and a path to recover.

## 9. Acceptance Scenarios

1. **Given** a University Admin with usable templates and a valid school year, **when** the admin creates a Midterm or Finals assignment within the current configured scheduling limits and confirms it using the working phrase `SCHEDULE`, **then** the system saves a scheduled assignment, returns the admin to the workspace, and shows the correct academic slice, schedule, template setup, and status.

2. **Given** a University Admin tries to create an assignment with a start in the past, a window outside the current configured limits, or an unsupported assessment term, **when** the admin attempts to continue, **then** the system blocks the save and clearly explains which scheduling rule failed.

3. **Given** a University Admin reaches either shared mode or separate mode with no valid templates available for that mode, **when** the admin tries to continue with scheduling, **then** the system stops the flow, explains what is missing, and offers a clear route back to Evaluation Form so the admin can create or activate the required template.

4. **Given** a University Admin is configuring templates in separate mode, **when** the admin opens a role-specific selector, **then** the system only exposes templates valid for that evaluator role and prevents a mismatched cross-role selection through the ordinary first-wave flow.

5. **Given** a scheduled assignment that has not yet started, **when** a University Admin opens its details and edits, archives, or restores it, **then** the system allows the action within the scheduled-only guardrails, preserves visible history, and prevents the change from silently erasing the assignment record.

6. **Given** an active or ended assignment, **when** a University Admin opens its details, **then** the system keeps the assignment viewable but disables ordinary edit actions that would change the live or completed evaluation period.

7. **Given** a University Admin adds a future school year, **when** the creation is confirmed, **then** the system derives the end year automatically, stores the year for that university, marks it active by default without a separate creation toggle, and makes it available for future assignment planning in the same module.

8. **Given** two University Admins open the same assignment or school-year record, **when** one admin saves a change first, **then** the second admin’s stale action is blocked and the system requires a refresh or re-review before another write can proceed.

9. **Given** a University Admin uses the first-wave planning flow to define multiple future windows with one approved template setup, **when** the admin reviews and confirms the batch, **then** the system creates a set of ordinary assignments that still follow the same timing, template, and review rules as one-off scheduling.

10. **Given** an assignment is created, edited, archived, or restored, **when** the action succeeds, **then** the system persists a corresponding audit event and keeps it visible from the assignment details experience.

11. **Given** the notify option is enabled for a scheduled assignment, **when** the assignment is created or updated, reaches the `3`-day reminder point, or reaches its start time, **then** the system sends both email and in-app notifications to all affected students, faculty, and department heads.

## 10. Assumptions

This brief assumes the current Assignment page preview remains the interaction baseline unless later design work intentionally replaces it. It also assumes Evaluation Form continues to own template authoring, activation, archival, preview, and version history, while Evaluation Assignment owns the timing and usage of those templates.

Where the current repository already establishes a working default, this brief uses that default unless a future product decision explicitly changes it. That includes the current confirmation phrase, the current scheduling limits, and the current lifecycle vocabulary. Those defaults are not meant to erase your broader intended module scope; they are meant to keep the brief safe until later decisions intentionally change them.

This brief also assumes the intended school-year contract is tenant-specific even though the current branch still carries mixed `system` plus `tenant` school-year behavior as transitional repo reality. For planning purposes, that mixed model should be treated as compatibility or migration context rather than the desired end-state product rule.

This brief also assumes MVP implementation should first complete one-off assignment writes and school-year management alongside the minimal first-wave audit, notification, and explicit multi-window planning contracts. Broader planning capabilities may still evolve later, but they should not block the core write-enabled module from becoming functional.

This brief also assumes the first-wave template-selection contract intentionally differs from the current preview baseline. The approved contract is an explicit shared-versus-separate mode, shared mode is limited to templates labeled `shared`, separate mode uses hard-filtered role-specific slots, and realtime collaboration behavior is not required for the first implementation wave.

This brief also assumes repository code, tests, config, and the companion analysis document remain the current-state authority for Assignment behavior. Historical 006 artifacts and older assignment plans may inform rationale, but they are reference-only unless a later decision explicitly revives them.

## 11. Open Questions

No material open questions remain for the current feature brief. Future sessions may still refine follow-on work such as saved blueprint entities, recurring automation, or expanded audit and notification behavior, but those are outside the first-wave contract locked in this brief.

## 12. Success Criteria

This module is successful when University Admins can create, review, adjust, and plan evaluation assignments without relying on external tracking or developer intervention. A standard one-off assignment should be completable in roughly five minutes or less once the required school year and templates already exist, and a newly added school year should be usable for planning in the same admin session.

Operationally, most list searches and filter changes should respond within about one second for normal single-university workloads. Product success also means the module prevents common scheduling mistakes before save, preserves visible history for meaningful assignment changes, and keeps the Evaluation Assignment and Evaluation Form modules aligned enough that admins can move between them without confusion or duplicate work.
