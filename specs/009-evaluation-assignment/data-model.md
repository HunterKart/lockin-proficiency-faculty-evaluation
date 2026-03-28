# Data Model: Evaluation Assignment Module

**Feature**: `specs/009-evaluation-assignment/spec.md`
**Updated**: 2026-03-28

This snapshot reflects the simplified current behavior.

## 1. Evaluation Assignment

**Backed by**: `evaluation_periods`

Represents one ordinary scheduled evaluation assignment for one university and one academic slice.

### Core Fields

| Field                  | Notes                                      |
| ---------------------- | ------------------------------------------ |
| `id`                   | Primary key                                |
| `university_id`        | Tenant scope                               |
| `term_id`              | Canonical academic relation                |
| `modality_id`          | Teaching modality                          |
| `assessment_period`    | `midterm` or `final`                       |
| `state`                | `scheduled`, `active`, `ended`, `archived` |
| `start_at`             | PST-compatible timezone-aware datetime     |
| `end_at`               | PST-compatible timezone-aware datetime     |
| `template_mode`        | `shared` or `separate`                     |
| `notification_enabled` | Assignment notification preference         |
| `summary_snapshot`     | Stable display snapshot                    |
| `version`              | Optimistic locking counter                 |

### Invariants

- Each assignment belongs to exactly one university, one term, one modality, and one assessment period.
- Public create and update requests provide both `school_year_id` and `term_id`; the server validates the pair and persists only `term_id`.
- `start_at < end_at`.
- New creates must satisfy the 2-hour lead rule, minimum end-offset rule, and maximum window rule.
- No two non-archived assignments in the same university may have overlapping schedule windows, even across different school years.
- Within one school year, each semester + assessment-period slot may be used by only one non-archived assignment.
- `scheduled`, `active`, and `ended` assignments keep reserving windows and slots; `archived` releases them.
- Modality is informational for scheduling context and does not change overlap or slot-conflict evaluation.
- Boundary-touching windows remain valid because overlap checks use half-open intervals.
- Existing assignments created during earlier recurring-planning work remain ordinary assignment rows; there is no separate recurring-plan resource.

## 2. Template Binding

**Backed by**: `evaluation_period_templates`

Represents one evaluator-role template binding inside one assignment.

### Core Fields

| Field                 | Notes                                         |
| --------------------- | --------------------------------------------- |
| `period_id`           | Parent assignment                             |
| `evaluator_role`      | `student` or `department_head`                |
| `template_id`         | Selected template                             |
| `template_version_id` | Pinned immutable template version             |
| `assigned_state`      | Lifecycle tracking for template release logic |

### Invariants

- Shared mode persists two bindings that point to the same template and same template version.
- Separate mode persists one student binding and one department-head binding.
- Existing assignments stay pinned to the version they were scheduled with.
- Editing an assigned template creates a newer version for future use only; no automatic repoint occurs.

## 3. School Year

**Backed by**: `school_years`

Tenant-scoped operational year used for assignment planning.

### Core Fields

| Field           | Notes                         |
| --------------- | ----------------------------- |
| `id`            | Primary key                   |
| `university_id` | Tenant owner                  |
| `year_start`    | Input year                    |
| `year_end`      | Derived as `year_start + 1`   |
| `is_active`     | Only persisted lifecycle flag |
| `version`       | Optimistic locking counter    |

### Invariants

- Lifecycle states are operationally `active` and `inactive` only.
- Duplicate `(university_id, year_start, year_end)` rows are forbidden.
- New present or future years default to active.
- New genuinely past years are forced inactive.
- Past years cannot be manually reactivated.
- Manual inactivation is blocked once linked core evaluation data exists.
- In the current implementation pass, linked core evaluation data means any persisted assignment attached to any term in the school year.

## 4. School Term

**Backed by**: `school_terms`

Existing semester rows associated with a school year.

### Invariants

- Canonical values remain `1st Semester`, `2nd Semester`, and `Summer`.
- New school-year creation persists only the selected canonical terms.
- Term-edit requests may add missing canonical terms.
- Terms with linked `evaluation_periods` or `subject_offerings` are locked and cannot be removed.

## 5. Assignment Audit Event

**Backed by**: `audit_logs`

Visible history shown in assignment detail.

### Supported Actions

- `EVALUATION_ASSIGNMENT_CREATED`
- `EVALUATION_ASSIGNMENT_UPDATED`
- `EVALUATION_ASSIGNMENT_ARCHIVED`
- `EVALUATION_ASSIGNMENT_RESTORED`

## 6. Lifecycle Side Effects

Lifecycle automation remains backed by scheduler-driven jobs plus persisted evaluator tasks.

### Invariants

- Activation materializes evaluator tasks exactly once per eligible target combination.
- Restore is blocked once persisted evaluator tasks or evaluation submissions exist.
- Template live-use archive protection is recalculated from `scheduled` and `active` assignment references.
- Template edit lock state is recalculated from live assignment references:
  - any `active` reference blocks template edit entirely
  - `scheduled`-only references keep template edit partially available, but `likert_scale` remains locked
