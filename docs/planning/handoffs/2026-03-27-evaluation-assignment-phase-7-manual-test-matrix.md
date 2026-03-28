# Evaluation Assignment Manual Test Matrix

**Updated**: 2026-03-27
**Scope**: Current shipped behavior after the simplification pass

## Assignment Creation

| Area | Preconditions | Action | Expected |
| --- | --- | --- | --- |
| One-off scheduling | Admin account, active school year, eligible templates | Create one assignment and confirm with `SCHEDULE` | Save succeeds and the row appears as `Scheduled` |
| Overlap blocking | Existing scheduled or active assignment in same slice | Create an overlapping one-off assignment | Review stays blocked and inline error feedback appears |
| No-template guard | No eligible templates for chosen mode | Open composer and attempt to continue | Composer blocks and offers the Evaluation Form recovery path |

## Assignment Lifecycle

| Area | Preconditions | Action | Expected |
| --- | --- | --- | --- |
| Pre-start edit | Assignment is `Scheduled` and more than 30 minutes before `start_at` | Edit and save | Update succeeds and audit history records `updated` |
| Archive | Assignment is editable and admin types `Archive Assignment` | Archive from detail | State becomes `archived` and audit history records `archived` |
| Restore | Archived assignment is still pre-start and has no downstream work | Restore from detail | State returns to `scheduled` and audit history records `restored` |
| Restore blocked | Archived assignment already has evaluator tasks or submissions | Attempt restore | Request is rejected with a conflict |

## Template Behavior

| Area | Preconditions | Action | Expected |
| --- | --- | --- | --- |
| Assigned template edit | Template is `Assigned` and backend exposes `can_edit = true` | Edit and save | Save succeeds and creates a newer template version |
| No cascade | Template is assigned to existing assignments | Edit and save the template | Existing assignments stay pinned to their current template version |
| Archive protection | Template has any `scheduled` or `active` references | Attempt archive | Archive stays blocked with live-use messaging |

## School-Year Management

| Area | Preconditions | Action | Expected |
| --- | --- | --- | --- |
| Create | Admin account | Create a future school year | Save succeeds and the year is immediately usable in the same session |
| Duplicate prevention | Same school year already exists | Try to create it again | Duplicate validation blocks the save |
| Safe term editing | School year has removable and locked terms | Edit term set | Unused terms may be removed; linked terms stay locked |
| In-use retirement block | School year already has linked assignments | Set `is_active=false` | Request fails with `SCHOOL_YEAR_IN_USE` |
| Past-year reactivation block | School year is genuinely past | Try to reactivate | Request fails with the past-year protection |

## Explicit Non-Goals For Current QA

- Do not test recurring or multi-year batch planning. That feature has been removed.
- Do not test selective cascade from template edits into assignments. That feature has been removed.
