# Database Schema Reference

**Status:** Live-only reference  
**Last Verified:** 2026-04-19

This document describes the current live schema in plain language.

Verification source on 2026-04-19:

- running Docker dev MySQL table inventory
- SQLAlchemy models under `apps/backend/app/models/`
- Alembic migration history under `apps/backend/alembic/versions/`

This file intentionally does **not** keep planned-only tables or speculative future schema.

## How To Read This

Status meanings:

- `Live feature` means application behavior depends on the table directly.
- `Live support` means the table supports a live feature, import flow, audit trail, or derived read model.
- `Pending verification` means the table exists and is still documented by code or migrations, but removal has not been proven safe.

Important naming note:

- `evaluation_tasks` does **not** mean submitted evaluations. It stores pending evaluator work items.
- `evaluation_task_drafts` stores in-progress unsent answers for a task.
- `evaluation_submissions` stores the final submitted answers for a task.

## Relationship Snapshot

- `universities` is the tenant root. Most business tables hang off a university directly or indirectly.
- `users`, `user_roles`, `departments`, `programs`, `subjects`, `subject_offerings`, and `enrollments` describe the live academic and account structure.
- `evaluation_templates`, `evaluation_periods`, and `evaluation_period_templates` define what evaluation forms are active for a period.
- `evaluation_tasks`, `evaluation_task_drafts`, and `evaluation_submissions` describe pending work, unsent progress, and submitted responses.
- `evaluation_analysis_*` tables store analysis pipeline runtime state, intermediate accumulators, and materialized reporting outputs.
- `historical_evaluation_*` tables store imported or archived older evaluation data outside the live submission path.
- `university_setup_import_*` tables store University Setup import sessions and staged row-level analysis results.

## Core Identity And Tenancy

| Table | Status | Purpose | Key Notes |
| --- | --- | --- | --- |
| `universities` | Live feature | Tenant institutions using Proficiency. | Root for university-scoped data. |
| `university_registration_requests` | Live feature | Tracks onboarding applications and claim/review workflow for a new university. | Links to submitted documents and final tenant activation. |
| `documents` | Live support | Metadata for files uploaded during university registration and related onboarding flows. | Attached to registration requests. |
| `roles` | Live support | Seeded catalog of user role names. | Used through `user_roles` and registration flows. |
| `users` | Live feature | User accounts within a university. | Holds identity, status, password hash, and core profile fields. |
| `user_roles` | Live support | Join table between users and roles. | Supports multi-role accounts. |
| `registration_codes` | Live feature | Controlled signup or onboarding codes by university and role. | Used during account creation. |
| `verification_tokens` | Live support | Single-use verification tokens for password reset, email verification, university activation, and similar flows. | Audit-friendly token store. |
| `signup_email_otps` | Live support | OTP state for manual signup email verification. | Includes resend and lockout counters. |
| `user_preferences` | Live support | Per-user UI preferences such as theme mode and panel state. | One row per user. |
| `contact_inquiries` | Live feature | Public or admin-visible contact form submissions. | Read by support/admin flows. |
| `audit_logs` | Live support | Immutable activity and security log entries. | Cross-cutting audit trail. |
| `notifications` | Live support | In-app notification records. | Used for platform/admin notifications. |

## Geo Reference

| Table | Status | Purpose | Key Notes |
| --- | --- | --- | --- |
| `countries` | Live support | Canonical country lookup data. | Queried by geo endpoints and onboarding forms. |
| `states` | Live support | Canonical state or province lookup data. | Linked to countries. |
| `cities` | Live support | Canonical city lookup data. | Linked to country and optional state. |
| `geo_reference_countries_raw` | Pending verification | Raw staging copy of country seed data. | Created by migration `0019_geo_reference_staging`; not mapped in ORM. |
| `geo_reference_states_raw` | Pending verification | Raw staging copy of state seed data. | Still referenced by migration and geo SQL seed workflow. |
| `geo_reference_cities_raw` | Pending verification | Raw staging copy of city seed data. | Still referenced by migration and geo SQL seed workflow. |

## Academic Structure And University Setup

| Table | Status | Purpose | Key Notes |
| --- | --- | --- | --- |
| `major_departments` | Live feature | Top-level academic grouping used above departments where the tenant uses that structure. | Helps organization and historical taxonomy resolution. |
| `departments` | Live feature | Department records within a university. | Used by users, programs, subject offerings, and reporting filters. |
| `programs` | Live feature | Academic programs under a department or university structure. | Often linked to student users and enrollments. |
| `school_years` | Live feature | Academic year records per university. | Parent of school terms. |
| `school_terms` | Live feature | Academic terms or semesters within a school year. | Used by offerings and evaluation periods. |
| `modalities` | Live support | Delivery mode catalog such as face-to-face, online, or hybrid. | Used by subject offerings and evaluation periods. |
| `subjects` | Live feature | Subject catalog entries owned by a university. | Parent of subject offerings. |
| `subject_offerings` | Live feature | Scheduled teaching assignments for a subject, faculty member, term, and modality. | Central link for student-owned evaluation tasks and submissions. |
| `enrollments` | Live feature | Student enrollment records in subject offerings. | Feeds evaluation assignment eligibility and university setup views. |
| `enrollment_listing` | Live support | Read-model projection for faster enrollment admin listing and filtering. | Derived/support table, not the source of truth. |
| `university_setup_import_sessions` | Live feature | High-level record for a University Setup import file and its analysis/apply lifecycle. | Tracks status, counts, staged file metadata, and jobs. |
| `university_setup_import_rows` | Live support | Row-level validation results for a University Setup import session. | Stores per-row payload and warnings/errors. |

## Evaluation Configuration And Period Management

| Table | Status | Purpose | Key Notes |
| --- | --- | --- | --- |
| `evaluation_templates` | Live feature | Top-level evaluation form definitions. | Stores template metadata, evaluator intent, status, and lifecycle. |
| `evaluation_template_versions` | Live support | Immutable snapshots of templates used once work is assigned. | Protects submissions from later template edits. |
| `template_criteria` | Live support | Weighted criteria under a template. | Used for score composition and question grouping. |
| `template_questions` | Live support | Ordered questions under a template and optional criterion. | Supports both Likert and open-ended questions. |
| `evaluation_periods` | Live feature | Evaluation windows for a university, term, modality, and assessment period. | Main runtime period table. |
| `evaluation_period_templates` | Live support | Per-period mapping from evaluator role to template version. | Connects student and department-head assignment rules to a period. |

## Evaluation Execution

| Table | Status | Purpose | Key Notes |
| --- | --- | --- | --- |
| `evaluation_tasks` | Live feature | Pending evaluator work items for an active or scheduled evaluation period. | Not a submission table. One task represents one assignment to complete. |
| `evaluation_task_drafts` | Live feature | In-progress unsent answers for a task. | Stores autosave payload and progress percent. |
| `evaluation_submissions` | Live feature | Final submitted evaluation records tied to a task and template snapshot. | Stores summary flags and overall score context. |
| `evaluation_submission_items` | Live support | Individual question responses within a submission. | Keeps per-question text or Likert answers. |
| `evaluation_submission_flags` | Live support | Integrity or review flags attached to a submission. | Covers low variance, recycled content, manual review, and similar checks. |

## Analysis Pipeline And AI Suggestions

| Table | Status | Purpose | Key Notes |
| --- | --- | --- | --- |
| `evaluation_analysis_timeframes` | Live support | Unifies live periods and historical archives into one analysis timeframe concept. | Lets reporting talk about one comparable time slice. |
| `evaluation_analysis_runs` | Live feature | High-level analysis run state for a timeframe. | Tracks run status, batch counts, composition mode, and error summary. |
| `evaluation_analysis_batches` | Live support | Batch-level runtime state inside an analysis run. | Used for retries, progress, and partial-failure handling. |
| `evaluation_analysis_responses` | Live support | Row-level normalized response material used by the analysis pipeline. | Supports batch processing and traceability. |
| `evaluation_analysis_quantitative_accumulators` | Live support | Intermediate quantitative rollups by faculty, question, and evaluator role. | Support table, not a final reporting surface. |
| `evaluation_analysis_quantitative_criterion_accumulators` | Live support | Intermediate criterion-level quantitative rollups. | Support table for score calculation. |
| `evaluation_analysis_subject_quantitative_accumulators` | Live support | Intermediate subject-level quantitative rollups. | Support table for subject result materialization. |
| `evaluation_analysis_keyphrases` | Live support | Extracted keyphrase analysis artifacts for qualitative responses. | Used by qualitative insights and reporting. |
| `evaluation_analysis_subject_results` | Live feature | Materialized subject-level reporting outputs. | Used by reporting and dashboard queries. |
| `evaluation_analysis_department_results` | Live feature | Materialized department-level reporting outputs. | Supports department views and aggregations. |
| `evaluation_analysis_faculty_quantitative_results` | Live feature | Materialized faculty quantitative outputs. | Reporting-ready table. |
| `evaluation_analysis_faculty_qualitative_results` | Live feature | Materialized faculty qualitative outputs. | Reporting-ready table. |
| `evaluation_analysis_faculty_composite_results` | Live feature | Materialized faculty composite outputs across sources. | Supports combined result views. |
| `evaluation_analysis_university_results` | Live feature | Materialized university-level reporting outputs. | Highest-level rolled-up results. |
| `evaluation_ai_suggestion_runs` | Live feature | Saved AI-generated suggestion snapshots for faculty and department-head result views. | Replaces the older planned `ai_suggestions` concept with a live run/snapshot model. |

## Historical Evaluation Archive

| Table | Status | Purpose | Key Notes |
| --- | --- | --- | --- |
| `historical_evaluation_archives` | Live feature | Top-level archive/import records for historical evaluation datasets. | Can represent imported files or auto-archived live submissions. |
| `historical_evaluation_records` | Live feature | Row-level historical evaluation records inside an archive. | Stores taxonomy snapshots plus resolved links when available. |
| `historical_evaluation_sections` | Live support | Section-level grouping for historical evaluation payloads. | Supports structured archive playback and reporting. |
| `historical_evaluation_open_responses` | Live support | Open-ended historical responses linked to archived records. | Supports historical qualitative analysis and display. |

## What This Document Removed

The previous version of this file mixed live schema with planned-only tables. The following names were removed from the live reference because they are not current live ORM-backed tables in this branch:

- `ai_suggestions`
- `background_tasks`
- `generated_reports`
- `numerical_aggregates`
- `open_ended_keywords`
- `open_ended_sentiments`
- `sentiment_aggregates`
- `university_settings`

Those names remain part of older design history only. They are not current live table names.

## Current Cleanup Notes

- No live table drop is being pursued in this initiative.
- No physical table rename is being pursued in this initiative.
- The main confirmed schema problem right now is stale documentation, not a proven set of removable live application tables.
- The three `geo_reference_*_raw` staging tables remain unresolved and are deferred for future investigation rather than changed now.
