config: mode=thorough; questions_first=no; bundle=module

## 0. Current State

The Evaluation Assignment module already exists as an incomplete admin-facing flow. On the `eval-assignment-ui-cleanup` branch, the frontend already reflects the intended interaction style and can show backend-driven listing, filtering, and school-year reference data, but assignment writes, notifications, persistent audit behavior, and full template lifecycle integration are still incomplete. This brief defines the planned target behavior that completes the module without discarding that interaction model. The current frontend preview is the interaction reference, and `docs/planning/plans/evaluation-assignment-module-analysis.md` is the main repository-validated companion for current-state truth.

## 1. Overview

Evaluation Assignment is a university-admin-only module bundle that defines when faculty evaluations happen, which evaluation form templates are used for each evaluator group, and which academic years are available for present and future planning. It includes the main assignment workspace, assignment details and management flows, school-year management, template-linked scheduling rules, reminder notifications, audit history, and a reusable planning mode for universities with a stable evaluation cadence. It depends on Evaluation Form and must remain behaviorally aligned with it.

## 2. Goals and Value

The main goal is to let university admins schedule evaluation periods that are valid, understandable, and ready for later evaluator-facing rollout. Admins should be able to define an evaluation window, attach the correct template setup, review the result, and trust that the system blocks unsafe scheduling decisions before they are saved. The module also exists to support repeatable planning, since many universities reuse the same forms and follow a familiar midterm and finals rhythm across school years.

## 3. Users, Roles, and Permissions

Direct users are University Admins associated with a specific university. They are the only users who can open this module, create or generate assignments, manage school years, review assignment details, cancel scheduled assignments, and view assignment audit history. Students, faculty members, and department heads are indirect users who are affected by timing, notification, and template decisions made here. The module must not expose management controls to those roles or allow cross-university visibility.

## 4. Scope and Non-Goals

In scope is the functional completion of the admin workspace: assignment listing and discovery, assignment detail viewing, single-assignment creation, pre-start editing and cancellation, school-year management, shared-template and separate-template assignment modes, scheduling guardrails, reminder and start notifications, audit history, and a blueprint flow that generates explicit future assignments for selected school years. Also in scope is the module’s relationship with Evaluation Form, including template availability, in-use visibility, and versioned template reuse. Out of scope are evaluator submission flows, analytics or reporting, hard deletion of assignments, fully automatic recurrence, physical data movement for historical school years, and any expansion of assessment periods beyond Midterms and Finals.

## 5. Prioritized MVP Journeys

1. **P1: Schedule a valid assignment.** A University Admin creates a Midterms or Finals assignment for a chosen school year, semester, modality, and window. It ends with a saved scheduled record that passed timing, template, and confirmation rules. It is done when a standard assignment can be scheduled without workarounds.

2. **P1: Manage school years for planning.** A University Admin reviews tenant-specific years, adds a new year, and immediately uses it in assignment creation. It depends on automatic year-range completion and active, inactive, and historical lifecycle rules. It is done when admins can plan ahead without engineering help.

3. **P1: Review, update, or cancel a scheduled assignment.** A University Admin opens assignment details and edits or cancels it before start. It is done when pre-start mistakes can be corrected without losing visible history.

4. **P2: Use a blueprint to generate future assignments.** A University Admin defines a reusable planning pattern and generates concrete future assignments for selected school years. It is done when repeated future planning is faster than recreating assignments one by one.

## 6. Core Workflows

An admin enters Evaluation Assignment and lands on a main workspace that summarizes the assignment surface area, supports search and filtering, and lists assignments by school year, semester, modality, assessment term, schedule, template usage, and state. Opening a row shows its details, schedule, assigned templates, audit history, and the actions still allowed at that stage.

When an admin creates a new assignment, the flow moves from academic context and timing into template selection and then into a final review step that requires the typed phrase `CONFIRM SCHEDULE` before commit. The system only shows templates that fit the selected mode, blocks invalid pairings, and redirects the admin back to Evaluation Form if there are no usable templates. After save, the assignment appears as a scheduled record, later triggers reminder and start notifications if enabled, and remains editable only until its start time.

School-year management stays inside the same module. Admins can review tenant-specific years, add a new year by entering only the start year, and immediately use planning years for future assignments. For stable university cadences, admins can also define a reusable blueprint and explicitly generate future assignments from it.

## 7. Behavior and Rules

Every assignment belongs to one university and one academic slice composed of school year, semester, teaching modality, and assessment term. For this brief, the supported assessment terms remain Midterms and Finals only. The system must prevent invalid timing by requiring a future start, a minimum duration of 7 days, a maximum duration of 45 days, and a maximum lead time of 365 days. All assignment times are interpreted and displayed using Philippine Standard Time so that scheduling behavior does not drift by browser locale.

Assignment states are `scheduled`, `active`, `ended`, and `cancelled`. Scheduled assignments are the only assignments that admins may still modify or cancel. Active and ended assignments are read-only, and cancellation must preserve a visible record rather than erase the assignment.

Template selection must be role-safe. In separate-template mode, the student slot may only use student-labeled templates and the department-head slot may only use department-head-labeled templates. In shared mode, only shared-labeled templates may be used. Invalid combinations are blocked before save, and the flow must stop with a clear path back to template creation or activation if no valid templates exist.

Template reuse is allowed, but it must preserve history. Template changes for future use follow a versioned model: active and past assignments stay pinned to the version they were scheduled with, while newer changes can be used for later assignments or future regeneration. Older versions remain previewable, and templates still linked to scheduled or active assignments cannot be archived.

School years are tenant-specific and carry three behavioral states: active, inactive, and historical. Active years are usable for scheduling, inactive years remain visible but cannot be used for new scheduling, and historical years are created automatically once a year is 10 or more years old and become read-only. Future years must remain available for planning.

Consistent mode uses reusable blueprints, not hidden perpetual automation. A blueprint captures a repeatable pattern, template mode, template choice, timing intent, and notification preference, but it does not itself become a live assignment. Reminder notifications go out 3 days before start, start notifications go out when the window opens, and audit history captures creation, edits, cancellation, reminder/start/end milestones, and blueprint generation.

## 8. Edge Cases and Constraints

This module depends on Evaluation Form being able to expose usable active templates, shared templates, and older template versions for preview. If template availability or version visibility becomes inconsistent, assignment planning becomes unreliable. The workspace should also stay responsive; as a working expectation, most list searches and filter changes should update within about 1 second for normal single-university workloads.

The module must handle multiple admins safely. If one admin edits or cancels a scheduled assignment while another admin is viewing stale details, the second admin must not silently overwrite the newer state. The same rule applies to school-year changes and blueprint generation. Notification behavior must remain isolated so that changing one assignment or blueprint does not unintentionally affect another.

## 9. Acceptance Scenarios

1. **Given** a University Admin with valid templates, **when** the admin schedules a Midterms or Finals assignment using a future 7-to-45-day window and confirms it with `CONFIRM SCHEDULE`, **then** the assignment is saved as scheduled and appears in the main workspace with the correct academic slice and template setup.

2. **Given** a University Admin tries to create an assignment with a start in the past, a window shorter than 7 days, a window longer than 45 days, or a start more than 365 days ahead, **when** the admin attempts to continue, **then** the system blocks the save and clearly explains which timing rule failed.

3. **Given** a University Admin chooses the wrong template type for a slot or reaches a mode with no valid templates, **when** the admin attempts to continue, **then** the system blocks the configuration and directs the admin to use only valid templates or return to Evaluation Form.

4. **Given** a scheduled assignment that has not yet started, **when** a University Admin edits it or cancels it, **then** the system allows the change, preserves an audit trail, and keeps the resulting record visible in the module.

5. **Given** an active or ended assignment, **when** a University Admin opens its details, **then** the assignment remains viewable but its scheduling controls are no longer editable or cancellable.

6. **Given** a University Admin adds a future school year, **when** the creation is confirmed, **then** that year becomes part of the university’s scheduling options without requiring engineering setup, while historical years remain visible but read-only.

7. **Given** a University Admin creates a blueprint and generates assignments for selected future school years, **when** generation completes, **then** each produced assignment exists as an ordinary scheduled record that follows the same timing and template rules as one-off assignments.

8. **Given** a template is already linked to scheduled or active assignments, **when** a University Admin tries to archive that template, **then** the archive action is blocked and the system explains that in-use templates must remain available until those assignments no longer depend on them.

## 10. Assumptions

This brief assumes the approved frontend preview remains the product’s interaction baseline, even though backend behavior is still incomplete today. It also assumes Evaluation Form owns template creation, activation, archival, and preview, while Evaluation Assignment owns when and where those templates are used. One assignment window is treated as the normal model for each school year, semester, modality, and assessment-term slice in MVP, and newly added planning years are assumed usable for future scheduling by default unless an admin later marks them inactive.

## 11. Open Questions

No material open questions remain that should block later technical specification. Any remaining refinements are secondary and should not change the module’s core scope or rules.

## 12. Success Criteria

This module is successful when University Admins can create, review, adjust, cancel, and plan evaluation assignments without developer assistance or off-system tracking. A standard one-off assignment should be completable in a single guided flow within a few minutes, and blueprint-driven planning should be materially faster than recreating future assignments one by one. Most assignment list searches and filter updates should respond within about 1 second for normal single-university workloads, and common scheduling errors such as invalid windows, role-template mismatches, or missing template prerequisites should be blocked before save.
