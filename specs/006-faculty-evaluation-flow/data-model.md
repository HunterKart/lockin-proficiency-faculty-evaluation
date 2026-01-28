# Data Model — Faculty Evaluation Lifecycle

## Overview

The evaluation lifecycle introduces relational entities that complement the existing identity, academic-structure, and tenancy tables. All new tables live in MySQL 8 (utf8mb4) and follow existing conventions: numeric PKs (or ULIDs where noted), PST-aware `created_at`/`updated_at`, soft-delete timestamps only when required, and optimistic-locking `version` columns on user-editable records.

## Entities

### 0. Academic Reference Tables (Global)

Global academic metadata is shared across universities for this phase and will be extended with tenant overrides later.

#### `school_years`

| Field | Type | Notes |
|-------|------|-------|
| `id` | BIGINT PK | Surrogate key |
| `year_start` | SMALLINT | Gregorian year (e.g., 2024) |
| `year_end` | SMALLINT | Typically `year_start + 1`; validation ensures end > start |

#### `school_terms`

| Field | Type | Notes |
|-------|------|-------|
| `id` | BIGINT PK |
| `school_year_id` | BIGINT FK → `school_years.id` | Cascade delete |
| `semester` | ENUM('1st Semester','2nd Semester','Summer') | Unique per school year |

#### `modalities`

| Field | Type | Notes |
|-------|------|-------|
| `id` | BIGINT PK |
| `name` | ENUM('Online','Face-to-Face','Hybrid') UNIQUE | Acts as lookup label |

These reference tables are seeded with AY 2024–2025 and AY 2025–2026 for all three semesters plus the three core modalities; additional rows can be appended via future tooling.

### 1. `evaluation_templates`

| Field | Type | Notes |
|-------|------|-------|
| `id` | BIGINT PK | Surrogate key |
| `university_id` | INT FK → `universities.id` | Tenant scoping |
| `code` | VARCHAR(32) UNIQUE | Human-readable short code |
| `name` | VARCHAR(255) | Display name |
| `intended_evaluator` | ENUM('student','department_head','shared') | Label only; warnings when mismatched |
| `likert_scale` | ENUM('4_point','5_point','7_point') | Drives answer validation |
| `status` | ENUM('draft','active','assigned','archived') | Lifecycle (draft⇄active⇄assigned→archived) |
| `version` | INT | Incremented on each save; used for optimistic locking |
| `soft_delete_expires_at` | DATETIME NULL | Set to `created_at+30 days` when archived; null otherwise |
| `locked_at` | DATETIME NULL | When assigned, populated with first period start; null when fully released |
| `created_by` | INT FK → `users.id` | Template author |
| `updated_by` | INT FK → `users.id` | Last editor |
| `created_at`/`updated_at` | DATETIME TZ | PST via `app.core.timezone` |

**Rules**
- Between one and ten criteria per template (validated in service layer; FK relationships remain unchanged).
- Transition matrix: `draft -> active` (validation pass), `active -> draft` (when editing), `active -> assigned` (when period attaches), `assigned -> active` (once all linked periods end), `active/draft -> archived` (if unassigned), `archived -> deleted` (after soft delete window or manual purge).

### 2. `evaluation_template_versions`

Stores immutable snapshots for auditing + preview share links.

| Field | Type | Notes |
|-------|------|-------|
| `id` | BIGINT PK |
| `template_id` | BIGINT FK → `evaluation_templates.id` |
| `version_number` | INT | Mirrors `evaluation_templates.version` |
| `payload` | JSON | Serialized structure: criteria, questions, Likert scale, instructions |
| `created_at` | DATETIME |

### 3. `template_criteria`

| Field | Type | Notes |
|-------|------|-------|
| `id` | BIGINT PK |
| `template_id` | BIGINT FK | On delete cascade |
| `order_index` | TINYINT | 0–9 (enforced via validation) |
| `title` | VARCHAR(255) |
| `description` | TEXT NULL |
| `weight_pct` | DECIMAL(5,2) | Must total 100.00 per template |

### 4. `template_questions`

| Field | Type | Notes |
|-------|------|-------|
| `id` | BIGINT PK |
| `template_id` | BIGINT FK |
| `criterion_id` | BIGINT FK nullable (null when open-ended question) |
| `type` | ENUM('likert','open_ended') |
| `prompt` | TEXT |
| `placeholder` | VARCHAR(255) NULL |
| `is_required` | BOOLEAN |
| `order_index` | SMALLINT | Sequencing within criterion or tail section |

**Validation**
- At least three and no more than twenty-five `likert` rows per criterion when activating.
- Up to five `open_ended` rows per template; always appended after `likert` sections.
- `is_required` defaults to `true` for `likert` questions and `false` for `open_ended` questions, but admins may toggle either way; evaluator submissions must respect the stored flag.

### 5. `evaluation_periods`

| Field | Type | Notes |
|-------|------|-------|
| `id` | BIGINT PK |
| `university_id` | INT FK |
| `term_id` | BIGINT FK → `school_terms.id` |
| `modality_id` | BIGINT FK → `modalities.id` |
| `assessment_period` | ENUM('prelim','midterm','final','custom') |
| `state` | ENUM('scheduled','active','ended','archived') |
| `start_at` / `end_at` | DATETIME (PST) | Validated start>=now, end>start |
| `summary_snapshot` | JSON | Cached summary for preview modal |
| `created_by` | INT FK → `users.id` |
| `updated_by` | INT FK |
| `created_at`/`updated_at` | DATETIME |

**Notes**
- `term_label` strings displayed in the UI are derived from `school_years.year_start/year_end`, `school_terms.semester`, and the linked `modalities.name` (e.g., `AY 2025 - 2026 · 1st Semester · Face-to-Face`).

### 6. `evaluation_period_templates`

Associates templates with periods per evaluator role; supports scheduled unassign.

| Field | Type | Notes |
|-------|------|-------|
| `period_id` | BIGINT FK → `evaluation_periods.id` |
| `template_id` | BIGINT FK → `evaluation_templates.id` |
| `evaluator_role` | ENUM('student','department_head') |
| `assigned_state` | ENUM('scheduled','active','released') |
| `assigned_at` | DATETIME |
| `released_at` | DATETIME NULL |
| `assigned_by` | INT FK → `users.id` |
| PK | (`period_id`,`evaluator_role`) ensures one template per role per period |

### 7. `evaluation_tasks`

Represents evaluator-specific pending work.

| Field | Type | Notes |
|-------|------|-------|
| `id` | BIGINT PK |
| `period_id` | BIGINT FK |
| `template_id` | BIGINT FK |
| `template_version_id` | BIGINT FK → `evaluation_template_versions.id` | Snapshot used for submissions |
| `evaluator_id` | INT FK → `users.id` |
| `evaluator_role` | ENUM('student','department_head') |
| `faculty_id` | INT FK → `faculty_profiles.id` |
| `subject_id` | INT FK → `subjects.id` NULL for department-head-only tasks |
| `status` | ENUM('pending','started','submitted','expired') |
| `due_at` | DATETIME | Mirrors `period.end_at` |
| `started_at` | DATETIME NULL |
| `submitted_at` | DATETIME NULL |
| `created_at` | DATETIME |
| UNIQUE KEY | (`period_id`,`evaluator_id`,`faculty_id`,`subject_id`) enforcing one task per combination |

### 8. `evaluation_submissions`

| Field | Type | Notes |
|-------|------|-------|
| `id` | BIGINT PK |
| `task_id` | BIGINT FK → `evaluation_tasks.id` (ON DELETE RESTRICT) |
| `template_version_id` | BIGINT FK |
| `period_id` | BIGINT FK |
| `evaluator_id` | INT FK |
| `evaluator_role` | ENUM('student','department_head') |
| `faculty_id` | INT FK |
| `subject_id` | INT FK NULL |
| `overall_score` | DECIMAL(5,2) NULL | Weighted average computed server-side |
| `nudges_triggered` | JSON | Captures client nudges shown (identical scores, fast completion, etc.) |
| `low_confidence` | BOOLEAN DEFAULT FALSE |
| `recycled_content` | BOOLEAN DEFAULT FALSE |
| `flag_summary` | JSON NULL | Additional server flags |
| `submitted_at` | DATETIME |
| `created_at` | DATETIME |

### 9. `evaluation_submission_items`

Stores each response for audit/anonymized analytics.

| Field | Type | Notes |
|-------|------|-------|
| `id` | BIGINT PK |
| `submission_id` | BIGINT FK → `evaluation_submissions.id` |
| `template_question_id` | BIGINT FK → `template_questions.id` |
| `question_prompt` | TEXT | Snapshot text |
| `criterion_title` | VARCHAR(255) NULL |
| `response_type` | ENUM('likert','open_ended') |
| `likert_value` | TINYINT NULL | Value relative to template scale (1–4/5/7) |
| `text_value` | TEXT NULL |
| `created_at` | DATETIME |

### 10. `evaluation_submission_flags`

| Field | Type | Notes |
|-------|------|-------|
| `id` | BIGINT PK |
| `submission_id` | BIGINT FK |
| `flag_type` | ENUM('low_variance','empty_open_ended','recycled_content','manual_review') |
| `confidence` | DECIMAL(5,2) NULL |
| `context` | JSON | e.g., matched submission ids |
| `detected_by` | ENUM('client','server') |
| `detected_at` | DATETIME |

### 11. `evaluation_template_usage_view` (materialized/reporting)

To enable the “Usage / Assignments” admin view, create either:
- A SQL VIEW joining `evaluation_templates` ← `evaluation_period_templates` ← `evaluation_periods` with computed counts by state, or
- A nightly materialized table `template_usage_rollups` for faster summaries.

This ensures admins can see “X active, Y scheduled” and drill-down to referencing periods.

## Relationships & State Transitions

- **Template Lifecycle**: `draft` ↔ `active` (via editor). `active -> assigned` when linked to at least one non-ended period; `assigned -> active` once all linked period templates reach `released`. `active/draft -> archived` when 30-day soft delete starts; `archived -> deleted` after countdown.
- **Period Lifecycle**: `scheduled -> active` at `start_at`; `active -> ended` at `end_at`; optional `ended -> archived` when data rolled up. Unassign is allowed only while `evaluation_period_templates.assigned_state = 'scheduled'`.
- **Task Lifecycle**: Created when a period template transitions to `active` (or via nightly job). `pending -> started` on form open; `started -> submitted` upon POST; `pending/start -> expired` if period ends before submission.
- **Submission Flags**: Inline client nudges recorded in `evaluation_submissions.nudges_triggered`; server checks run synchronously for low-variance + empty-open-ended; asynchronous text-similarity tasks update `evaluation_submission_flags` later without impacting response time.

## Validation Summary

- Between one and ten criteria per template; total weight must equal 100.00.
- Between three and twenty-five Likert questions per criterion (activation rule); ≤5 open-ended overall.
- Template editing disabled when any `evaluation_period_templates.assigned_state IN ('scheduled','active')` unless admin unassigns from scheduled periods.
- Period start must be ≥ now; end > start.
- Evaluator tasks enforce unique constraint; submissions require a matching `evaluation_tasks` row with `status='pending' or 'started'`.
- Anonymity: reporting layers only expose aggregated submissions when `COUNT(DISTINCT evaluator_id) >= configurable_min` (default 5) per faculty–subject–section–term; otherwise data is rolled up to department-by-term, aligning with spec clarification.
