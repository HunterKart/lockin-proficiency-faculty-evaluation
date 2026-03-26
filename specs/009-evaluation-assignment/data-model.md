# Data Model: Evaluation Assignment Module

**Feature**: `specs/009-evaluation-assignment/spec.md`
**Plan**: `specs/009-evaluation-assignment/plan.md`
**Date**: 2026-03-20

This model extends the existing evaluation and academic tables already present in the repository. The goal is to satisfy feature 009 with minimal schema churn while keeping downstream evaluator-task work compatible.

## 1. Evaluation Assignment

**Backed by**: `evaluation_periods`

Represents one ordinary scheduled evaluation assignment for one university and one academic slice.

### Fields

| Field                  | Type                      | Source   | Notes                                                                 |
| ---------------------- | ------------------------- | -------- | --------------------------------------------------------------------- |
| `id`                   | bigint/int                | existing | Primary key                                                           |
| `university_id`        | FK -> `universities.id`   | existing | Tenant scope                                                          |
| `term_id`              | FK -> `school_terms.id`   | existing | Semester within one school year                                       |
| `modality_id`          | FK -> `modalities.id`     | existing | Online / Face-to-Face / Hybrid                                        |
| `assessment_period`    | string(32)                | existing | Constrained by service/config to `midterm` or `final` for this module |
| `state`                | enum                      | existing | `scheduled`, `active`, `ended`, `archived`                            |
| `start_at`             | datetime(tz)              | existing | Persisted in PST-compatible timezone-aware form                       |
| `end_at`               | datetime(tz)              | existing | Persisted in PST-compatible timezone-aware form                       |
| `summary_snapshot`     | JSON nullable             | existing | Snapshot for stable display/audit summaries                           |
| `created_by`           | FK -> `users.id`          | existing | Creator                                                               |
| `updated_by`           | FK -> `users.id` nullable | existing | Last human updater                                                    |
| `created_at`           | datetime(tz)              | existing | Audit stamp                                                           |
| `updated_at`           | datetime(tz)              | existing | Audit stamp                                                           |
| `template_mode`        | enum/string               | new      | `shared` or `separate`                                                |
| `notification_enabled` | boolean                   | new      | Defaults to `true`                                                    |
| `version`              | integer                   | new      | Optimistic locking counter; starts at `1`                             |

### Invariants

- One assignment belongs to exactly one university.
- One assignment belongs to exactly one school term, one modality, and one assessment term.
- Every one-off create/update request supplies both `school_year_id` and `term_id`, and the selected term must belong to the selected school year.
- Multi-year batch creates supply `start_school_year_id` plus fixed slots; generated assignments derive their concrete `term_id` values from the covered school year plus each slot's semester.
- Persisted school-year identity is derived from `term.school_year_id`; assignment storage does not duplicate a second `school_year_id` foreign key.
- `start_at < end_at`.
- `start_at` may be on the current PST day but must be at least 2 hours after the current PST time when creating.
- `end_at` must be no earlier than the start date plus 3 calendar days at `23:59` PST.
- Total duration must not exceed 365 days.
- Overlaps are forbidden only against other `scheduled` or `active` assignments with the same `(university_id, term_id, modality_id, assessment_period)`.
- Boundary-touching windows are valid: `existing.end_at == new.start_at` is not an overlap.

### `summary_snapshot` content

`summary_snapshot` remains a denormalized display cache, not the source of truth. It should be updated on create and every successful pre-start edit, and should include:

- school year label
- semester label
- modality label
- assessment-period label
- start/end timestamps
- template mode
- notification preference
- selected template labels and pinned version numbers
- whether the pinned template version metadata came from the legacy migration fallback path when applicable

## 2. Evaluation Assignment Template Binding

**Backed by**: `evaluation_period_templates`

Represents the template binding for one evaluator role within one assignment.

### Fields

| Field                 | Type                                    | Source   | Notes                                                 |
| --------------------- | --------------------------------------- | -------- | ----------------------------------------------------- |
| `period_id`           | FK -> `evaluation_periods.id`           | existing | Parent assignment                                     |
| `evaluator_role`      | enum                                    | existing | `student` or `department_head` in first-wave bindings |
| `template_id`         | FK -> `evaluation_templates.id`         | existing | Selected template                                     |
| `assigned_state`      | enum                                    | existing | `scheduled`, `active`, `released`                     |
| `assigned_at`         | datetime(tz) nullable                   | existing | When the template became bound                        |
| `released_at`         | datetime(tz) nullable                   | existing | When the binding stopped being active                 |
| `assigned_by`         | FK -> `users.id`                        | existing | Admin who made the binding                            |
| `template_version_id` | FK -> `evaluation_template_versions.id` | new      | Pinned immutable version snapshot                     |

### Invariants

- Primary key stays `(period_id, evaluator_role)`.
- Shared-template mode still persists two rows:
  - `student`
  - `department_head`
- Shared mode requires both rows to reference the same `template_id` and `template_version_id`.
- Separate mode requires role-appropriate templates:
  - student row -> student template
  - department-head row -> department-head template
- The public create/update API still accepts one shared-template selection in shared mode; the service expands it into the two persisted role rows internally.
- Archived templates are never valid for new or updated scheduled assignments.
- Active templates and already-assigned templates remain selectable when otherwise eligible.

## 3. School Year

**Backed by**: `school_years`

Tenant-scoped operational year used for assignment planning.

### Fields

| Field           | Type                             | Source   | Notes                                            |
| --------------- | -------------------------------- | -------- | ------------------------------------------------ |
| `id`            | bigint/int                       | existing | Primary key                                      |
| `university_id` | FK -> `universities.id` nullable | existing | Tenant owner; legacy global rows may have `null` |
| `year_start`    | smallint                         | existing | Input field for create                           |
| `year_end`      | smallint                         | existing | Always derived as `year_start + 1`               |
| `is_active`     | boolean                          | existing | Only lifecycle state persisted for this feature  |
| `version`       | integer                          | new      | Optimistic locking counter; starts at `1`        |

### Invariants

- Operational Assignment behavior treats tenant-owned rows as the planning source after cutover.
- Duplicate `(university_id, year_start, year_end)` rows are forbidden.
- Create accepts only `year_start`; `year_end` is derived.
- New future/present years default to `is_active = true`.
- New genuinely past years are forced inactive.
- Past years remain inactive and cannot be reactivated.
- Multi-year batch creation may auto-create missing future tenant-owned school years needed for the configured covered span.
- Legacy system rows are transitional compatibility data only; tenant-owned operational years must be seeded before Assignment hides those rows from manager/selectors.

## 4. Multi-Year Scheduling Payload

**Backed by**: request/response contracts for `POST /api/v1/evaluations/periods/batch` and `POST /api/v1/evaluations/periods/batch/validate`

Represents one non-persisted scheduling payload that reuses one shared template and one modality across a configurable range of academic years.

### Batch header fields

| Field                           | Type                                    | Source | Notes                                                  |
| ------------------------------- | --------------------------------------- | ------ | ------------------------------------------------------ |
| `start_school_year_id`          | FK -> `school_years.id`                 | new    | First covered academic year                            |
| `shared_template_id`            | FK -> `evaluation_templates.id`         | new    | Shared template reused across the full run             |
| `shared_template_version_id`    | FK -> `evaluation_template_versions.id` | new    | Pinned immutable version snapshot in preview           |
| `modality_id`                   | FK -> `modalities.id`                   | new    | Shared modality                                        |
| `academic_year_count`           | integer                                 | new    | Additional academic years covered after the start year |
| `enabled_slot_count`            | integer                                 | new    | Derived count of enabled fixed slots                   |
| `generated_assignment_count`    | integer                                 | new    | Derived total number of generated assignments          |
| `notification_enabled`          | boolean                                 | new    | Shared notification preference                         |
| `template_snapshot`             | JSON                                    | new    | Stable template display snapshot used by the UI review |
| `covered_school_years_snapshot` | JSON                                    | new    | Covered school-year labels and auto-created flags      |

### Fixed slot fields

| Field               | Type         | Source | Notes                                           |
| ------------------- | ------------ | ------ | ----------------------------------------------- |
| `semester`          | enum/string  | new    | One of `1st Semester`, `2nd Semester`, `Summer` |
| `assessment_period` | enum/string  | new    | `midterm` or `final`                            |
| `first_start_at`    | datetime(tz) | new    | First-year PST schedule seed                    |
| `first_end_at`      | datetime(tz) | new    | First-year PST schedule seed                    |

### Invariants

- A multi-year batch reuses one shared template only; separate-template mode remains a one-off assignment concern.
- Only the fixed slot set is valid:
  - `1st Semester - Midterm`
  - `1st Semester - Final`
  - `2nd Semester - Midterm`
  - `2nd Semester - Final`
  - `Summer - Midterm`
  - `Summer - Final`
- Each run normally enables 2 to 6 slots. A 1-slot run is allowed only when the draft plus existing assignments already satisfy 1st Semester and 2nd Semester coverage for every covered year.
- `1st Semester` slot dates must fall in the starting calendar year of the selected academic year.
- `2nd Semester` and `Summer` slot dates must fall in the ending calendar year of the selected academic year.
- The same slot schedules recur by adding one calendar year for each later covered academic year.
- Saving a batch may create missing future school years, but it must remain atomic with assignment generation.

## 5. Legacy Data Bridge Notes

The approved implementation includes an explicit bridge for existing data instead of assuming the repository is already in the target state.

- Existing `evaluation_period_templates` bindings gain `template_version_id` during migration.
- When a legacy binding has no trustworthy historical template-version mapping, migration pins it to the linked template's current immutable version row at migration time.
- That fallback is a legacy approximation and should remain traceable in migrated summary/audit details.
- Visible system `school_years` rows are seeded into tenant-owned operational rows before Assignment stops depending on mixed reads.
- System rows may remain in the database for compatibility, but they are not the long-term operational planning source for this module.

## 6. School Term

**Backed by**: `school_terms`

Existing semester rows associated with a school year.

### Notes

- Create requests choose one or more terms from the current enum set, and only those terms are created for the new school year.
- Term-edit requests may add missing canonical terms or remove unused terms from an existing school year.
- Terms with linked `evaluation_periods` or `subject_offerings` are locked and cannot be removed from that school year.
- Current enum values remain:
  - `1st Semester`
  - `2nd Semester`
  - `Summer`
- Feature 009 restricts the assignment `assessment_period`, not the term semester set.

## 7. Planned Roster Eligibility Foundation

**Backed by**: planned repo-owned `subjects`, `subject_offerings`, `enrollments`

Feature 009 owns the repo-backed roster schema required for student eligibility if those tables are not already present in Alembic history.

### Relevant invariants

- `subjects` are tenant-scoped academic catalog rows keyed by one university and one home department.
- `subject_offerings` represent one faculty-taught offering for one subject, one university, one school term, and one optional modality.
- `enrollments` link one student to one subject offering and stay unique per `(student_id, subject_offering_id)`.
- Student eligibility uses only subject offerings that match the assignment `university_id`, `term_id`, and `modality_id`.
- Feature 009 does not add a second source of truth for faculty department membership; student eligibility depends on roster tables, while department-head eligibility depends on roles plus `users.department_id`.

## 8. Assignment Audit Event

**Backed by**: `audit_logs`

Visible assignment activity shown in the assignment detail experience.

### Stored shape

| Field           | Type                             | Source   | Notes                                                             |
| --------------- | -------------------------------- | -------- | ----------------------------------------------------------------- |
| `id`            | bigint/int                       | existing | Primary key                                                       |
| `university_id` | FK -> `universities.id` nullable | existing | Tenant scope                                                      |
| `actor_user_id` | FK -> `users.id` nullable        | existing | Admin actor or `null` for system events if ever needed            |
| `action`        | string                           | existing | Standardized assignment action code                               |
| `target_entity` | string                           | existing | `evaluation_period`                                               |
| `target_id`     | int                              | existing | Assignment id                                                     |
| `details`       | JSON nullable                    | existing | Change summary for UI                                             |
| `ip_address`    | string                           | existing | Request IP, or `0.0.0.0` for system events if any are later added |
| `timestamp`     | datetime(tz)                     | existing | Event timestamp                                                   |

### Visible first-wave actions

- `EVALUATION_ASSIGNMENT_CREATED`
- `EVALUATION_ASSIGNMENT_UPDATED`
- `EVALUATION_ASSIGNMENT_ARCHIVED`
- `EVALUATION_ASSIGNMENT_RESTORED`

## 9. Recipient Notification

**Backed by**: `notifications`

In-app notification delivered to affected student and department-head evaluators.

### Fields

| Field              | Type                             | Source   | Notes                                                 |
| ------------------ | -------------------------------- | -------- | ----------------------------------------------------- |
| `id`               | integer                          | existing | Primary key                                           |
| `university_id`    | FK -> `universities.id` nullable | existing | Tenant scope                                          |
| `recipient_id`     | integer                          | existing | User id                                               |
| `recipient_type`   | string                           | existing | Role label, for example `Student` or `DepartmentHead` |
| `actor_id`         | integer nullable                 | existing | University Admin or system actor                      |
| `actor_type`       | string nullable                  | existing | Actor label                                           |
| `action_type`      | string                           | existing | Assignment notification type                          |
| `content`          | text                             | existing | Human-readable inbox message                          |
| `delivery_methods` | JSON list[str]                   | existing | Expected values include `IN_APP` and `EMAIL`          |
| `status`           | enum/string                      | existing | `unread`, `read`, `archived`                          |
| `read_at`          | datetime(tz) nullable            | existing | Acknowledgement timestamp                             |
| `created_at`       | datetime(tz)                     | existing | Delivery timestamp                                    |
| `updated_at`       | datetime(tz)                     | existing | Delivery timestamp                                    |

### Notes

- No schema change is required for first-wave in-app notifications.
- Email delivery is tracked operationally through queued email jobs; it does not need a separate database table for this feature.
- Notifications remain text-first. Deep-link payloads are not required by the spec.

## 9. Evaluation Task and Submission (existing downstream guards)

**Backed by**: `evaluation_tasks`, `evaluation_submissions`

Feature 009 does not redesign these tables, but they matter for restore rules and future lifecycle compatibility.

### Relevant invariants

- Restoring an archived assignment is forbidden if any `evaluation_tasks` exist for the assignment.
- Restoring is also forbidden if any `evaluation_submissions` exist for the assignment.
- Activation-time task creation should reuse the same `template_version_id` pinned at assignment schedule time.
- Student task materialization is derived from `enrollments` joined to `subject_offerings` that match the assignment's `university_id`, `term_id`, and `modality_id`, producing one task per unique `(period_id, evaluator_id, faculty_id, subject_id)` combination.
- Department-head task materialization uses `users.department_id` as the only home-department source of truth for both the department head and the faculty member, requires the evaluator to hold the `department_head` role and the target to hold the `faculty` role, does not require a matching `subject_offering` or teaching-load row, and produces one task per unique `(period_id, evaluator_id, faculty_id)` combination with `subject_id = NULL`.
- Faculty or department-head users without a home department are ineligible for department-head task creation and department-head notifications until their user record is corrected; feature 009 does not depend on a separate faculty-affiliation table.
- Department-head tasks exclude self-target pairs where `evaluator_id == faculty_id`.

## 10. Derived Read Models

These are contract-level projections, not new tables.

### Assignment list/detail read model

Includes:

- academic slice labels
- school-year id/label derived through `EvaluationAssignment.term.school_year`
- state
- notification preference
- assignment version
- user-facing `template_setup`:
  - shared mode -> one shared template summary with pinned version metadata
  - separate mode -> one student template summary plus one department-head template summary with pinned version metadata
- allowed action flags (`can_edit`, `can_archive`, `can_restore`)
- visible audit events for detail

### Template usage summary

Includes:

- `scheduled_count`
- `active_count`
- list of referencing assignments
- filter context for opening Assignment already scoped to the template

Counts are distinct by assignment id, not by role binding row.

### School-year manager row

Includes:

- `version`
- `is_active`
- `terms`
- optional compatibility fields `owned_by_tenant` and `source`

## 11. Relationships

- `SchoolYear 1 -> many SchoolTerm`
- `SchoolTerm 1 -> many EvaluationAssignment`
- `EvaluationAssignment 1 -> many EvaluationAssignmentTemplateBinding`
- `EvaluationAssignmentTemplateBinding many -> 1 EvaluationTemplate`
- `EvaluationAssignmentTemplateBinding many -> 1 EvaluationTemplateVersion`
- `EvaluationAssignment 1 -> many AssignmentAuditEvent` (derived via `audit_logs.target_entity/target_id`)
- `EvaluationAssignment 1 -> many EvaluationTask`
- `EvaluationTask 1 -> 0..1 EvaluationSubmission`
- `Notification many -> 1 recipient user` (logical relationship)

## 12. State Transitions

### Evaluation Assignment

```text
scheduled --(admin archive before start)--> archived
archived --(admin restore before start, no tasks/submissions)--> scheduled
scheduled --(lifecycle job at start_at)--> active
active --(lifecycle job at end_at)--> ended
```
