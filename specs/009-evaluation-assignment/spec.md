# Feature Specification: Evaluation Assignment Module

**Feature Branch**: `009-evaluation-assignment`
**Created**: 2026-03-20
**Updated**: 2026-03-28
**Status**: Current behavior

## User Scenarios

### User Story 1 - Schedule A Valid One-Off Assignment

A University Admin creates one scheduled evaluation assignment for one school year, one semester, one modality, and one supported assessment period, reviews the summary, and saves it with confidence that invalid scheduling choices are blocked before the record is created.

Independent test:

- Create a future `midterm` or `final` assignment, complete the review step, type `SCHEDULE`, and confirm that the saved row immediately appears with the correct academic slice, template setup, notification flag, and state.

### User Story 2 - Manage School Years For Planning

A University Admin manages school years inside the Assignment module so they can create future planning years, safely edit term availability, activate eligible years, and keep in-use years from being retired accidentally.

Independent test:

- Create a new school year, edit its terms, use it in the assignment composer during the same session, and confirm that retirement is blocked when linked assignment data already exists.

### User Story 3 - Review And Revise A Pre-Start Assignment

A University Admin opens a scheduled assignment, reviews its details and audit history, corrects mistakes before start, archives or restores it when allowed, and cannot bypass lifecycle protections once the assignment is locked, active, ended, or downstream work exists.

Independent test:

- Update a scheduled assignment before start, verify the audit history, archive it with the required phrase, and restore it only while it remains pre-start and has no downstream activity.

## Scope Boundaries

### In Scope

- One-off scheduling only
- Assignment list, filters, detail, audit history, pre-start edit, archive, and restore
- Scheduler-backed lifecycle automation
- Recipient notifications
- In-module school-year management
- Template version pinning and template in-use visibility

### Out Of Scope

- Recurring or multi-year planning
- Batch assignment creation across academic years
- Selective cascade from template edits into existing assignments
- Hidden saved-plan resources or planner workspaces
- Evaluator-facing submission UIs or analytics

## Functional Requirements

- **FR-001**: The module MUST provide a University Admin-only Assignment workspace scoped to the current university.
- **FR-002**: The system MUST support one-off assignment creation only.
- **FR-003**: The only supported assessment periods are `midterm` and `final`.
- **FR-004**: Assignment schedule input and display MUST use Philippine Standard Time.
- **FR-005**: New assignments MUST start at least 2 hours after current PST, end after start, end no earlier than the start date plus 3 calendar days at `23:59` PST, and last no more than 365 days.
- **FR-006**: The system MUST block any overlapping schedule windows across all non-archived assignments in the same university, regardless of school year or modality; boundary-touching windows remain valid, and the composer MUST keep those boundary dates selectable while defaulting the start time to the earliest valid boundary time for that day.
- **FR-007**: Within one school year, each semester + assessment-period slot MUST be reserved by at most one non-archived assignment.
- **FR-008**: The system MUST support shared-template mode and separate-template mode.
- **FR-009**: Shared mode MUST pin one shared template version for both evaluator groups.
- **FR-010**: Separate mode MUST pin one student template version and one department-head template version.
- **FR-011**: Archived templates MUST be ineligible for new assignment scheduling.
- **FR-012**: Active and assigned templates MAY remain eligible for new assignments when otherwise valid.
- **FR-013**: The review step MUST summarize the one-off academic context, schedule window, template setup, and notification preference before create, and the start-date picker SHOULD open on the first month that still has selectable dates when earlier in-range months are fully blocked.
- **FR-014**: New one-off assignment creation MUST require the typed confirmation phrase `SCHEDULE`.
- **FR-015**: Successful create MUST persist one ordinary `scheduled` assignment record immediately visible in the workspace.
- **FR-016**: Participant notifications MUST default to enabled and remain configurable before save.
- **FR-016a**: Assignment `starting soon` notifications MUST be sent 3 days before `start_at`, or immediately when the assignment is created or edited inside that window, to every active student and department head in the same university regardless of enrollment records.
- **FR-016b**: Assignment `ending soon` notifications MUST be sent 3 days before `end_at`, or immediately when the assignment is inside that window, to every active student and department head in the same university regardless of enrollment records.
- **FR-016c**: Assignment reminder recipient queries MUST enforce tenant scoping by `university_id` and MUST NOT notify users from other universities.
- **FR-017**: The module MUST expose assignment detail with academic context, lifecycle state, schedule window, template setup, and visible audit events.
- **FR-018**: Assignment lifecycle states MUST remain `scheduled`, `active`, `ended`, and `archived`.
- **FR-019**: Ordinary edit MUST remain allowed only while an assignment is `scheduled` and more than 30 minutes away from `start_at`.
- **FR-020**: Active and ended assignments MUST remain viewable but read-only.
- **FR-021**: Archive MUST remain allowed only for pre-lock `scheduled` assignments and MUST require the phrase `Archive Assignment`.
- **FR-022**: Restore MUST remain allowed only for pre-start archived assignments with no downstream evaluation activity.
- **FR-023**: Assignment and school-year writes MUST use optimistic locking and reject stale versions with `409 Conflict`.
- **FR-024**: The module MUST provide an in-module school-year manager for listing, searching, creating, activating, inactivating, and term editing.
- **FR-025**: School years MUST use only `active` and `inactive` lifecycle states.
- **FR-026**: Past school years MUST remain inactive and MUST NOT be manually reactivated.
- **FR-027**: School-year term editing MUST allow adding missing canonical terms and MUST block removing terms that already have linked assignments or subject offerings.
- **FR-028**: Manual inactivation of a present or future school year MUST be blocked once linked core evaluation data exists.
- **FR-029**: For this implementation pass, linked core evaluation data means any persisted assignment attached to any term in the school year.
- **FR-030**: Assignment-template bindings MUST remain pinned to the version selected when the assignment was saved.
- **FR-031**: Editing an assigned template MUST create a newer version for future use only and MUST NOT automatically repoint existing assignments.
- **FR-032**: While assigned, template archive MUST remain blocked while any `scheduled` or `active` assignment still references the template.
- **FR-033**: While assigned, `intended_evaluator` and `likert_scale` MUST remain locked and `save_draft` MUST remain unavailable.
- **FR-034**: While assigned, template edit MUST be blocked whenever any linked assignment is `active`; if all live linked assignments are only `scheduled`, template edit MAY remain available for the remaining allowed fields.

## Key Entities

- **Evaluation Assignment**: One scheduled evaluation window for one university and one academic slice, including lifecycle state, schedule window, template bindings, notification flag, and optimistic-lock version.
- **Template Binding**: One pinned template version attached to one evaluator role inside one assignment.
- **School Year**: One tenant-scoped operational academic year with `active` or `inactive` status, canonical terms, and an optimistic-lock version.
- **Assignment Audit Event**: One visible history record for create, edit, archive, or restore.

## Assumptions

- Evaluation Form remains the source of truth for authoring, activating, archiving, previewing, and versioning templates.
- Assignment consumes eligible templates and controls where pinned versions are used.
- The recurring multi-year planner is intentionally removed from the current branch.
- Existing assignments created during earlier recurring-flow development remain valid ordinary assignment rows.
- Scheduler-backed lifecycle automation and recipient notifications remain part of the delivered feature surface.

## Success Criteria

- **SC-001**: University Admins can complete a standard one-off assignment in 5 minutes or less once the required school year and templates exist.
- **SC-002**: A newly added eligible school year becomes available for assignment planning within the same admin session.
- **SC-003**: Scheduling, lifecycle, template-lock, and stale-write violations are blocked before an unsafe change is committed.
- **SC-004**: Successful assignment create, edit, archive, and restore actions always produce visible audit history.
- **SC-005**: Manual retirement of an in-use school year is blocked consistently with a clear `409` conflict response.
