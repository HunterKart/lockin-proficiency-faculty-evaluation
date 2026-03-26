# Feature Specification: Evaluation Assignment Module

**Feature Branch**: `009-evaluation-assignment`
**Created**: 2026-03-20
**Status**: Ready for implementation
**Input**: User description: "Fully specify the Evaluation Assignment module, using the approved feature brief as primary authority and the current-state analysis as supporting context, so the currently semi-integrated frontend and disabled backend can be rebuilt into a complete, functional module."

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Schedule a Valid Assignment (Priority: P1)

A University Admin creates a scheduled evaluation assignment for a specific school year, semester, teaching modality, and supported assessment term, chooses either one shared template or separate templates for students and department heads, reviews the summary, and saves the assignment with confidence that unsafe scheduling choices are blocked.

**Why this priority**: One-off assignment scheduling is the core operational value of the module and the prerequisite for downstream evaluation flows.

**Independent Test**: From the Assignment workspace, create a future Midterm or Final assignment by completing the `Academic Term` section first, then the schedule window, then the template specification, confirm it with the required phrase, and verify that invalid overlaps are blocked before the review opens and that the scheduled record immediately appears with the correct academic term details, template specification, notification preference, and status.

**Acceptance Scenarios**:

1. **Given** an admin has at least one eligible school year and the required templates, **When** they create a future assignment in separate-template mode and confirm it, **Then** the system saves a scheduled assignment and shows it in the Assignment workspace with the selected school year, semester, modality, assessment term, schedule window, and assigned templates.
2. **Given** an admin chooses shared-template mode and a valid shared template is available, **When** they review and confirm the assignment, **Then** the system saves one scheduled assignment that applies the shared template to both evaluator groups.
3. **Given** the selected template mode has no valid templates available, **When** the admin tries to proceed, **Then** the system blocks scheduling, explains what is missing, and provides a clear path back to Evaluation Form.
4. **Given** a template is already used by one or more assignments, **When** an admin reviews template summaries and follows the related assignment link, **Then** the system shows assigned counts and opens the Assignment workspace with the relevant assignment context already filtered.
5. **Given** an admin finishes the `Academic Term` section and schedule inputs but the proposed window overlaps an existing assignment, **When** they click `Review schedule`, **Then** the system keeps the composer open, shows inline schedule feedback plus a toast, and blocks the review step until the conflict is resolved.
6. **Given** an admin has entered scheduling inputs but has not saved yet, **When** they try to close the composer, leave the Assignment view, choose a template-recovery action that would leave for Evaluation Form, or refresh/close the browser tab, **Then** the system warns that the draft will be discarded and lets them either continue editing or discard changes intentionally.

---

### User Story 2 - Manage School Years for Planning (Priority: P1)

A University Admin manages school years inside the same module so they can create future planning years, choose which current terms are available for planning in each year, adjust term availability later when it is safe to do so, keep older years retained but inactive, and use newly created eligible years immediately for assignment scheduling.

**Why this priority**: Assignment scheduling depends on school years, and requiring engineering help for routine academic-year setup would keep the module operationally incomplete.

**Independent Test**: Open the school-year manager, add a new year by entering the starting year and selecting one or more available terms, confirm the derived year range from the dedicated preview card, explicitly confirm the save when only one term is selected, edit an existing year's terms from the manager action column, and then use the updated year in the assignment flow during the same session.

**Acceptance Scenarios**:

1. **Given** an admin adds a new future school year by entering the starting year and selecting one or more available terms from the current term set, **When** the year is saved, **Then** the system derives the ending year automatically, stores only the selected terms for that university, marks the year active by default, and makes it selectable for assignment planning in the same session.
2. **Given** an admin enters a school year that already exists for the same university, **When** the create form validates the year, **Then** the system warns immediately, disables the create action, and still blocks any duplicate save attempt if the request is submitted later.
3. **Given** an admin adds or views a genuinely past school year, **When** the record is stored or displayed, **Then** the system keeps it retained but inactive and does not allow it to be used for new assignment scheduling.
4. **Given** an eligible future school year already exists but is inactive, **When** the admin reactivates it from the school-year manager, **Then** the system marks it active and makes it selectable for assignment planning within the same session.
5. **Given** an admin edits a school year's terms from the manager, **When** they remove only unused terms or add missing canonical terms, **Then** the system saves the updated term set and immediately reflects it in the planner.
6. **Given** a selected term already has linked assignment or roster records, **When** an admin opens the edit-terms modal, **Then** the system shows that term as locked and does not allow it to be removed.
7. **Given** two admins are managing the same school year and one saves a change first, **When** the second admin submits an older version of that record, **Then** the system rejects the stale change and requires a refresh or re-review before retrying.

---

### User Story 3 - Review and Revise a Pre-Start Assignment (Priority: P1)

A University Admin opens an existing assignment, reviews its details and visible audit history, corrects mistakes before the assignment starts, and can archive or restore the assignment without losing traceability.

**Why this priority**: Scheduling mistakes are inevitable, and the module must support safe correction before a live evaluation window begins.

**Independent Test**: Open a scheduled assignment, change allowed fields before start, verify the update and audit entry, then archive and restore the same assignment while confirming the lifecycle rules remain enforced.

**Acceptance Scenarios**:

1. **Given** an assignment is still scheduled and more than 30 minutes away from its configured start time, **When** the admin updates its allowed details and saves, **Then** the system applies the change, preserves the assignment record, and adds a visible audit entry for the edit.
2. **Given** an assignment is still scheduled and more than 30 minutes away from its configured start time, **When** the admin types `Archive Assignment` and archives it, **Then** the system changes the assignment to `archived`, removes ordinary pre-start actions, and adds a visible audit entry for the archive action.
3. **Given** a scheduled assignment is archived before start and has no downstream evaluation activity, **When** the admin restores it, **Then** the system returns it to the scheduled state and records the restore in the visible audit history.
4. **Given** an assignment is already active or ended, **When** the admin attempts ordinary edit or archive actions, **Then** the system keeps the assignment viewable but blocks the unsafe change with a clear explanation.
5. **Given** two admins are working on the same assignment and one saves first, **When** the second admin tries to save out-of-date changes, **Then** the system rejects the save and requires a refresh or re-review before retrying.

---

### User Story 4 - Plan Multiple Future Assignments in One Run (Priority: P2)

A University Admin creates one multi-year evaluation scheduling run that reuses the same shared template and modality across a configurable academic-year range, enables only the approved semester/assessment slots, reviews the generated summary before confirmation, and saves the result as ordinary scheduled assignments rather than hidden external automation or a separate saved-plan resource.

**Why this priority**: Universities commonly reuse the same faculty-evaluation template and open consistent Midterm/Final windows across several academic years, so one multi-year scheduling run is materially faster and closer to real academic operations than recreating each year manually.

**Independent Test**: Start a multi-year planning flow, choose one starting academic year, one academic-year count, one teaching modality, one shared template, and at least two valid fixed slots, review the summary, type `SCHEDULE MULTIPLE`, and confirm that the assignments are saved, missing future academic years are auto-created when needed, and the generated assignments appear as ordinary scheduled assignments; then retry with an invalid slot and verify that the save is blocked with specific feedback before confirmation.

**Acceptance Scenarios**:

1. **Given** an admin configures a multi-year scheduling run with one shared template, one starting academic year, one academic-year count, one modality, and at least two fixed valid slots, **When** they review and confirm the run, **Then** the system auto-creates any missing future academic years required by the covered span and creates the resulting ordinary scheduled assignments for every enabled slot in every covered academic year.
2. **Given** a fixed slot violates timing, semester/year anchoring, eligibility, or conflict rules, **When** the admin attempts to review or confirm the run, **Then** the system blocks the run, identifies the failing rule with clear feedback, and requires correction before any assignments are created.

### Edge Cases

- What happens when a selected template becomes archived, ineligible, or unavailable after the admin opened the scheduling flow but before the save is confirmed?
- How does the system handle an attempted assignment whose window overlaps an existing scheduled or active assignment for the same university, school year and semester, modality, and assessment term?
- What happens when an admin enables fewer than two recurring slots, or attempts to simulate extra custom slots outside the approved fixed set?
- What happens when a recurring slot uses dates that do not align to the selected starting academic year, such as a `1st Semester` slot scheduled in the ending calendar year?
- What happens when the multi-year run needs academic years that do not yet exist in the tenant's operational school-year records?
- How does the system handle shared-template mode when only role-specific templates exist, or separate-template mode when one required role has no eligible templates?
- What happens when an admin has an unsaved one-off draft open and then tries to close the composer, switch Assignment views, follow a template-usage deep link, leave for Evaluation Form recovery, or refresh/close the browser tab?
- What happens when an admin tries to schedule using an inactive, duplicate, or past-only school year?
- How does the system handle an archive or restore attempt after downstream evaluation activity exists or after the assignment has already started?
- What happens when notifications are turned off for an assignment and the assignment is later updated before it starts, given that recipient targeting follows the same eligibility rules that later create evaluator tasks for student and department-head evaluators?
- What happens when an otherwise eligible student or department-head recipient has no deliverable email address at notification time, such as a username-only account with `email: null`?
- How does the system handle out-of-date save attempts when another admin changes the same school year or assignment while the current admin still has an older view open?
- What happens when the roster data required for student eligibility is missing, such as no matching `subject_offerings` or `enrollments` rows for the assignment term and modality?
- What happens when a department head or faculty record has no home department, belongs to a different university, or would otherwise create a self-target department-head evaluation pair?

## Scope Boundaries

**In scope for first wave**

- Assignment listing, filtering, detail review, one-off scheduling, multi-year assignment scheduling, pre-start editing, archiving, restoration, school-year management, template-linked validation, minimal assignment audit visibility, participant notification preferences, template in-use visibility that links back into Assignment, and backend-side activation-time evaluator-task materialization for eligible student and department-head evaluators.

**Out of scope for first wave**

- Evaluator-facing pending-task UIs, submission flows, analytics or reporting, hard deletion of assignments, grade-release detection or integration, recurring automation that silently creates live assignments outside the explicit plan workflow, moving template authoring out of Evaluation Form, faculty-facing completion or result-release notifications, and expanding assignment scheduling beyond Midterm and Final.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: The system MUST provide a University Admin-only Evaluation Assignment workspace for the current university that supports assignment discovery through search, filtering, summary information, and access to both school-year management and assignment creation.
- **FR-002**: The system MUST let University Admins create a one-off evaluation assignment by selecting a school year, semester, teaching modality, supported assessment term, start date-time, end date-time, template configuration, and notification preference.
- **FR-003**: The system MUST support Midterm and Final as the only assessment terms available for first-wave assignment scheduling.
- **FR-004**: The system MUST interpret and display assignment schedule times in Philippine Standard Time.
- **FR-005**: The system MUST require every new assignment to start at least 2 hours after the current Philippine Standard Time, end after it starts, end no earlier than the start date plus 3 calendar days at 11:59 PM Philippine Standard Time, and last no more than 365 days.
- **FR-006**: The system MUST block creation or update of an assignment whose window overlaps an existing scheduled or active assignment for the same university, school year and semester, teaching modality, and assessment term.
- **FR-007**: The system MUST allow non-overlapping future windows for the same university and academic slice, including boundary-touching windows where one assignment ends exactly when the next begins.
- **FR-008**: The system MUST require an explicit template mode choice for each assignment: shared-template mode or separate-template mode.
- **FR-009**: In shared-template mode, the system MUST allow exactly one template labeled for shared use and MUST apply that template to both student and department-head evaluator groups.
- **FR-010**: In separate-template mode, the system MUST require one student template and one department-head template and MUST show only templates eligible for that evaluator role in each slot.
- **FR-011**: The system MUST allow active templates and currently assigned templates to be selected for new assignments when they are otherwise eligible, MUST prevent archived templates from being selected for new assignments, and MUST keep currently assigned templates protected from ordinary edit and archive actions while they remain in use.
- **FR-012**: The system MUST block the scheduling flow when no valid templates exist for the chosen mode and MUST provide a clear route to Evaluation Form so the admin can create or activate what is missing.
- **FR-013**: The system MUST present a final review step that summarizes the academic context, schedule window, template specification, and notification preference before the assignment is saved, and it MUST open that review only after local and pre-review server validation pass.
- **FR-014**: The system MUST require the typed confirmation phrase `SCHEDULE` before a new one-off assignment is confirmed, and MUST require `SCHEDULE MULTIPLE` before a multi-year scheduling run is confirmed.
- **FR-015**: The system MUST create a successful assignment as an ordinary scheduled record that immediately appears in the Assignment workspace and the assignment detail experience.
- **FR-016**: The system MUST default participant notifications to enabled for new assignments and MUST allow the admin to opt out before saving.
- **FR-017**: When notifications are enabled, the system MUST determine recipients using the same eligibility rules that later create evaluator tasks for the assignment, covering affected student and department-head evaluators only, with student recipients derived from the assignment-matching enrolled subject offerings and department-head recipients derived from `department_head`-role users whose home department matches `faculty`-role users in the same university, excluding self-target pairs and without requiring a matching subject offering for department-head recipient selection; for assignment scheduling or update actions, a reminder about 3 days before the assignment starts, and another notification when the assignment starts, the system MUST create in-app notifications for every eligible recipient and MUST send email notifications for the same events only when the eligible recipient has a deliverable email address, and a missing email address such as `email: null` MUST NOT fail the assignment save path or queued notification flow.
- **FR-018**: The system MUST provide an assignment detail experience that shows the academic context, lifecycle state, schedule window, assigned templates, and visible audit activity for the selected assignment.
- **FR-019**: The system MUST use the assignment lifecycle states `scheduled`, `active`, `ended`, and `archived`, and when a scheduled assignment becomes `active`, the backend MUST materialize the persisted evaluator tasks required for that assignment as one student task per eligible student/faculty/subject combination derived from enrolled subject offerings that match the assignment university, term, and modality, plus one department-head task per eligible department-head/faculty combination where the evaluator has the `department_head` role, the faculty target has the `faculty` role, both users share the same home department within the same university, department-head eligibility does not depend on subject-offering or teaching-load matches, and `evaluator_id != faculty_id`, with `subject_id` left empty for department-head tasks.
- **FR-020**: The system MUST allow ordinary edits only while an assignment remains in the `scheduled` state and is still more than 30 minutes away from `start_at`, and the create-only 2-hour minimum lead rule from FR-005 MUST NOT block an otherwise allowed edit merely because live time has advanced after the original schedule was created.
- **FR-021**: The system MUST keep active and ended assignments viewable but read-only for ordinary admin management.
- **FR-022**: The system MUST allow archiving only for scheduled assignments that are still more than 30 minutes away from `start_at`, MUST require the typed confirmation phrase `Archive Assignment`, and MUST never hard-delete assignments as part of ordinary module behavior.
- **FR-023**: The system MUST allow restoration only for archived assignments that are still pre-start and have no downstream evaluation activity, where downstream evaluation activity for first wave means persisted evaluator tasks or evaluation submissions, and restoring such an assignment MUST return it to the `scheduled` state.
- **FR-024**: The system MUST persist and display assignment audit events for create, edit, archive, and restore actions.
- **FR-025**: The system MUST attach a version number to assignment and school-year records used for later edits or lifecycle actions, MUST reject an assignment or school-year save when the submitted version is no longer current because another admin changed that same record first, and MUST require refresh or re-review before retrying.
- **FR-026**: The system MUST provide an explicit multi-year planning flow that lets an admin define one shared evaluation template, one modality, one starting academic year, one additional-academic-year count, and one shared notification preference for the whole scheduling run.
- **FR-027**: The system MUST limit multi-year slots to the fixed valid set `1st Semester - Midterm`, `1st Semester - Final`, `2nd Semester - Midterm`, `2nd Semester - Final`, `Summer - Midterm`, and `Summer - Final`, and MUST require 2 to 6 enabled slots unless the run is only filling an uncovered 1st Semester or 2nd Semester gap that existing assignments already leave otherwise complete.
- **FR-028**: The system MUST require each enabled recurring slot to define first-year start and end date-times, MUST validate those schedules against the same one-off timing rules where applicable, and MUST additionally enforce semester/year anchoring based on the selected starting academic year.
- **FR-029**: The system MUST automatically create any missing future tenant school years required to cover the configured academic-year range instead of rejecting the plan because those future years do not yet exist.
- **FR-029a**: The system MUST use the same review-step pattern as one-off scheduling for multi-year runs, including the same `Review Schedule` trigger and a typed confirmation phrase of `SCHEDULE MULTIPLE`.
- **FR-029b**: The multi-year review summary MUST show the chosen template, modality, starting academic year, academic-year count, resulting covered span, enabled fixed slots, first-year start/end schedule details, and any future academic years that will be auto-created.
- **FR-029c**: The system MUST persist a successful multi-year scheduling run only as generated ordinary assignments for every covered academic year and enabled slot, and it MUST prevent partial writes when any required validation fails.
- **FR-030**: The system MUST keep active and past assignments tied to the template version selected when they were scheduled, and later template changes MUST not silently alter those assignments.
- **FR-031**: The system MUST expose template in-use visibility through assigned counts in template summaries and a direct way to open Evaluation Assignment with relevant filter context from Evaluation Form.
- **FR-032**: The system MUST provide a school-year manager within the Assignment module so University Admins can list, search, filter, create, activate, and retire school years for their own university without leaving the workspace.
- **FR-033**: The system MUST create a new school year from a starting year plus one or more selected terms from the current term set, and MUST derive the ending year automatically.
- **FR-033b**: The system MUST show the derived academic year inside a dedicated preview card in the create-school-year modal once the entered starting year is valid.
- **FR-033c**: The system MUST allow admins to edit only the term set of an existing school year from the manager action column.
- **FR-033d**: The system MUST lock any school-year term that already has linked assignment or roster records and MUST prevent that locked term from being removed.
- **FR-033a**: The system MUST warn when only one term is selected for a new school year and MUST require explicit confirmation before saving that one-term year.
- **FR-034**: The system MUST make a newly created school year active by default unless the created year is already a genuinely past year.
- **FR-035**: The system MUST treat school years as tenant-specific operational records for assignment planning and MUST prevent cross-university visibility or mutation of another university’s operational school-year data.
- **FR-036**: The system MUST limit school-year lifecycle states to `active` and `inactive`, keep older years retained rather than deleted, and allow future active years to be used for assignment planning.
- **FR-037**: The system MUST prevent duplicate school-year creation within the same university.
- **FR-037a**: The system MUST validate duplicate school-year creation before submit, warn the admin immediately when the year already exists, and disable the create action until the violation is resolved.
- **FR-038**: The system MUST keep genuinely past school years inactive and unavailable for new assignment scheduling.
- **FR-039**: The system MUST make newly created or reactivated eligible school years available for assignment planning within the same admin session.
- **FR-040**: The system MUST restrict management actions in this module to University Admins for their own university, while other roles may receive notifications or later participate in evaluations but cannot manage assignments here.

### Key Entities _(include if feature involves data)_

- **Evaluation Assignment**: A scheduled evaluation window for one university and one academic slice, containing its lifecycle state, schedule window, template mode, selected template version references, notification preference, and version number used to block stale writes.
- **Academic Slice**: The combination of school year, semester, teaching modality, and assessment term that determines where an assignment applies and how conflict rules are evaluated.
- **School Year**: A tenant-scoped academic year defined by a starting year, derived ending year, active or inactive status, associated semester options used for planning, and a version number used to block stale writes.
- **Template Specification**: The approved template configuration for an assignment, either one shared template for both evaluator groups or separate templates for students and department heads.
- **Assignment Audit Event**: A visible history record describing a create, edit, archive, or restore action for a specific assignment.
- **Assignment Batch Plan**: One admin planning action that reuses one shared template, one modality, one starting academic year, one academic-year count, and one shared notification preference to generate ordinary future assignments from a fixed set of valid semester/assessment slots.
- **Evaluator Eligibility Rule**: The backend policy used for notifications and activation-time evaluator-task creation, where student eligibility comes from enrolled subject offerings that match the assignment term and modality, and department-head eligibility comes from matching `department_head`-role evaluators to `faculty`-role users in the same home department while excluding self-target pairs.
- **Roster Eligibility Foundation**: The planned backend-owned subject, subject-offering, and enrollment tables and ORM access surfaces that 009 uses to derive student eligibility and keep lifecycle side effects implementable in repo-managed environments.

## Assumptions

- Evaluation Form remains the source of truth for template authoring, activation, archival, preview, and version history; Evaluation Assignment consumes eligible templates and controls when and where they are used.
- The current frontend preview remains the interaction baseline only where it does not conflict with the approved first-wave contract; the approved contract overrides preview behaviors such as assignment hard delete, ordinary cross-role mismatch overrides, and archived school-year labels.
- Non-overlapping windows for the same university and academic slice are allowed in first wave; only overlapping windows are treated as conflicts that must be blocked.
- A multi-year scheduling run reuses one starting academic year, one academic-year count, one teaching modality, one shared template specification, and one notification preference across the full run; each enabled slot defines only its first-year start and end date-times, and the run saves only when every enabled slot and generated academic-year dependency passes validation.
- Notification targeting for scheduling, update, reminder, and start events follows the same eligibility rules that later create evaluator tasks for the assignment, so recipient matching stays consistent across assignment management and later evaluator work for student and department-head evaluators only.
- Feature 009 owns the planned repo-backed roster foundation required for student eligibility: `subjects`, `subject_offerings`, and `enrollments` must be added to repo migration history and ORM metadata if they are not already present.
- For feature 009, `users.department_id` is the source of truth for a faculty or department head's home department. Department-head evaluator eligibility is based only on users with the `department_head` role whose home department matches `faculty`-role users in the same university; `departments.head_user_id` is not part of the first-wave selector logic.
- Student eligibility and activation-time student-task creation are derived from `enrollments` joined to `subject_offerings` that match the assignment university, term, and modality, producing one persisted student task per unique `(assignment, student, faculty, subject)` combination.
- Department-head eligibility and activation-time department-head task creation are derived from matching home departments across `department_head`-role evaluators and `faculty`-role targets in the same university, producing one persisted department-head task per unique `(assignment, department_head, faculty)` combination with no subject attached, without requiring subject-offering or teaching-load matches, and with self-target pairs excluded.
- Faculty or teacher recipients are treated as evaluatees rather than first-wave assignment-notification recipients, so faculty-facing completion, result-availability, or release notices remain follow-on work outside this module wave.
- Scheduled assignments do not persist evaluator tasks before start; when an assignment becomes active, the backend materializes evaluator tasks for eligible student and department-head evaluators, so restore remains a pre-start action and is blocked once persisted evaluator tasks or evaluation submissions exist.
- Existing mixed `system` plus `tenant` school-year data may remain during migration, but the delivered operational behavior and permission model for this module remain tenant-scoped.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: University Admins can complete a standard one-off assignment in 5 minutes or less once the required school year and templates already exist.
- **SC-002**: A newly added eligible school year becomes available for assignment planning within the same admin session and without leaving the Assignment module.
- **SC-003**: At least 90% of assignment list searches and filter changes reflect updated results within about 1 second when exercised against the documented single-university validation scenario for this feature.
- **SC-004**: 100% of attempts that violate scheduling rules, template eligibility rules, or protection against out-of-date changes are blocked before an unsafe review or save is allowed and return a clear recovery message.
- **SC-005**: 100% of successful assignment create, edit, archive, and restore actions produce a visible audit entry in the assignment detail experience.
- **SC-006**: Admins can configure at least two valid fixed slots in one multi-year scheduling run without recreating the template specification manually, and the generated assignments appear as normal assignment records immediately after confirmation.
- **FR-041**: The system MUST use cumulative progressive disclosure for one-off scheduling so the composer shows `Academic Term` first, reveals `Schedule window` only after the academic term section is complete, and reveals `Template specification` only after the schedule window is locally complete and valid.
- **FR-042**: The system MUST treat one-off pre-review validation as a blocking gate: if local validation or server-side overlap or template-eligibility validation fails, the system MUST keep the composer open and show both inline section feedback and a toast instead of opening the final review.
- **FR-043**: The system MUST protect unsaved one-off assignment drafts from accidental discard by warning before modal close, Assignment navigation, template-recovery exits to Evaluation Form, or browser unload when the draft is dirty, while allowing in-flow actions such as summary `Back` to return to the composer without prompting or clearing the draft.
