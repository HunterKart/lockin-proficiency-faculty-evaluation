# Evaluation Assignment Phase 7 Manual Test Matrix

Date: 2026-03-27
Status: Ready for manual QA
Scope: Core admin flows, Phase 7A lifecycle automation, and Phase 7B recipient notifications

## Purpose

This document captures the manual verification scenarios for the completed Evaluation Assignment module through Phase 7. Use it to validate the shipped behavior against the current branch and to spot implementation drift that automated coverage may not surface clearly in UI flows.

## Environment Notes

- Start from the current Phase 7-complete branch.
- Use the supported worker topology with scheduler enabled.
- If the worker container predates the scheduler command change, recreate it:

```bash
docker compose -f infra/docker-compose.dev.yml up -d --no-deps --force-recreate worker
```

- Prefer following the smoke setup in [quickstart.md](/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/specs/009-evaluation-assignment/quickstart.md) when you need seeded fixtures or controlled near-start and near-end lifecycle windows.

## Core Admin Flows

| Scenario | Setup / Preconditions | Actions | Expected Result | Incorrect If |
|---|---|---|---|---|
| One-off scheduling | Admin account; valid school year; active templates | Create one assignment with notifications enabled and a valid future window | Save succeeds; assignment appears as `Scheduled`; referenced templates show as in use | Save fails unexpectedly; assignment appears in the wrong state; templates remain freely editable or archivable |
| Multi-year scheduling | Admin account; recurring-plan path available | Create a multi-year batch assignment run | All intended future periods are created | Missing years or periods; batch emits immediate recipient `scheduled` notifications |
| Pre-start replace | Existing `Scheduled` assignment | Edit the period before start, then save | Assignment updates in place; version increments; assignment remains pre-start | Replace is blocked too early; old window or templates remain; duplicate period appears |
| Archive and restore | Existing `Scheduled` assignment with no downstream tasks yet | Archive the assignment, then restore it | Archive succeeds; restore succeeds; assignment returns to a live pre-start state | Archived assignment still behaves live; restore is unavailable before start; reminder still fires while archived |
| School-year management | Admin account with school-year controls | Create, activate, and archive school years through the UI | Valid transitions succeed; invalid operations are blocked with clear messages | State rules are bypassed; assignment flows use invalid or archived school years |
| Template-usage jump | Template currently referenced by at least one assignment | Open template usage details and jump into Assignment | Usage details are visible and navigation lands on the correct assignment context | Usage count is stale; linked assignment is missing or wrong |

## Phase 7A Lifecycle Checks

| Scenario | Setup / Preconditions | Actions | Expected Result | Incorrect If |
|---|---|---|---|---|
| `scheduled -> active -> ended` | Quickstart lifecycle fixtures or equivalent controlled seed; scheduler-backed worker running | Wait through the near-start and near-end windows | The near-start period becomes `Active`; the near-end period becomes `Ended` without manual intervention | Status remains stale after the due time |
| Activation-time task creation | Fixture contains valid student, faculty, department-head, and subject-offering relationships | Let activation run, then inspect evaluation tasks | Exactly the valid student and department-head tasks are created; due dates match the period end | No tasks are created; duplicates appear; wrong targets or due dates are used |
| Negative eligibility exclusions | Seed or locate cross-university, nonfaculty, wrong-role, and null-department cases | Let activation run and inspect task rows | Excluded cases produce no tasks | Any excluded recipient or target receives a task |
| Self-target exclusion | Department head is also a possible faculty target in the same department | Let activation run | No task is created where evaluator and target are the same user | A self-evaluation task exists |
| Template lock while referenced, release after final live reference | One template is referenced by a scheduled or active period; another only by ended or archived periods | Inspect template status before and after the final live reference ends | Template stays locked while still referenced by a live period and releases only after the final live reference is gone | Template unlocks too early or stays locked forever |
| Restore blocked after tasks exist | Controlled archived assignment with activation-created tasks | Attempt to restore the archived assignment | Restore is rejected with a conflict that indicates downstream work already exists | Restore succeeds despite existing tasks or submissions |

## Phase 7B Notification Checks

| Scenario | Setup / Preconditions | Actions | Expected Result | Incorrect If |
|---|---|---|---|---|
| `scheduled` and `updated` delivery | One-off assignment with `notification_enabled = true`; recipient account available | Create a one-off assignment, then replace it before start | Recipient inbox shows `scheduled`, then `updated` | No inbox event appears; duplicate spam appears; batch-created periods emit immediate `scheduled` notices |
| `reminder` and `started` delivery | Assignment is still pre-start at reminder boundary; scheduler-backed worker running | Wait for the reminder boundary, then allow activation to occur | Recipient inbox shows `reminder`, then `started` after activation | Reminder never arrives; `started` appears before activation |
| Unread bell and acknowledge | Recipient has unread notifications | Open the bell overlay and acknowledge one notification | Unread indicator decrements and the acknowledged item updates immediately | Count does not change; wrong item updates; refresh is required to see the change |
| Opt-out suppression | Assignment ends with `notification_enabled = false` | Create or update the assignment | No assignment notifications are created or sent | Inbox or email still receives assignment notifications |
| Missing-email fallback | Recipient account has `email = NULL` | Trigger assignment notifications for that recipient | In-app inbox still receives notifications and the assignment flow succeeds | Write path fails or the recipient gets nothing because email is missing |

## Performance and Timing Checks

| Scenario | Setup / Preconditions | Actions | Expected Result | Incorrect If |
|---|---|---|---|---|
| `SC-001` one-off completion timing | Prerequisites already in place: valid templates, school year, and admin session | Time a standard one-off assignment creation flow | Completion stays within the success criterion; current smoke evidence was far under the threshold | Flow consistently exceeds the criterion or degrades sharply under normal dev conditions |
| `SC-003` list search and filter timing | Assignment list seeded with enough rows to exercise server-backed filtering | Run the documented search and filter interactions against the live list | Interactions stay within the success criterion; current smoke evidence was `10/10` under `1s` | Search or filters lag materially, stall, or exceed the criterion consistently |

## Operator Notes

- For lifecycle timing checks, prefer the controlled fixture path in [quickstart.md](/home/hunterkart/coding-projects/lockin-proficiency-faculty-evaluation/specs/009-evaluation-assignment/quickstart.md) instead of trying to create a public-API assignment only a few minutes in the future. The public API still enforces the configured minimum lead time.
- For restore-block validation after tasks already exist, use the controlled fixture or scripted path described in the quickstart rather than a normal pre-start restore flow.
- If a failure appears, capture:
  - the assignment or template ID
  - the current state shown in the UI
  - the exact action performed
  - whether the scheduler-backed worker was recreated after the compose command change
