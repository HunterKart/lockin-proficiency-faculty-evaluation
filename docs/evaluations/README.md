# Evaluations — Period Metadata Cheatsheet

This note summarizes how evaluation periods are keyed and validated after the 006 faculty-evaluation updates.

## Academic Terms

- School years and semesters live in `school_years` / `school_terms`. Every period references a concrete `school_terms.id`.
- Global/system years (seeded AY 2024–2025 and AY 2025–2026) remain read-only. Tenant-owned years carry `university_id` and `is_active`.
- Historical tenant years (`year_start <= current_year - 2`) are always inactive and cannot be reactivated. Present/future years (`year_start >= current_year - 1`) can be toggled via the School Year Manager.

## Modalities

- The `modalities` table stores canonical modality names (`Online`, `Face-to-Face`, `Hybrid`). Periods carry a required `modality_id`.
- Frontend selectors read from `/api/v1/academic/modalities` and surface the seeded labels.

## Period Windows and Confirmation

- Window limits are configurable in `app.core.config` (defaults: min 3 days, max 45 days, max lead 365 days). Backend `_validate_window` and frontend `validateForm()` enforce the same rules.
- Admins select an active school year, semester, and modality before scheduling; inactive years are hidden unless the manager filter switches to `Inactive` or `All`.
- The summary dialog shows the derived label (`AY YYYY - YYYY · Semester · Modality`) and requires typing `SCHEDULE` before locking templates.

Use this file as a quick reference when wiring future evaluator flows or documentation. For full requirements, see `specs/006-faculty-evaluation-flow/spec.md` and `contracts/assignments.yaml`.
