# Data Model — 004-auth-shell-foundation

This feature introduces minimal account-level preferences and an optional profile image path. It reuses the existing auth/session/verification building blocks; no evaluation data changes.

References: docs/database-schema.md (Core Identity & Auth), README.md (Auth caching guardrails), helpful-standards/*.

---

## New/Updated Entities

- **User (update)**
  - Add `profile_image_path VARCHAR(255) NULL`
  - Purpose: store the current avatar image path (PNG/JPEG). A safe default avatar is used when null.
  - Notes: Stored path refers to app-managed disk path in this phase (e.g., `app/static/uploads/profile_images/<userId>.<ext>`). Future milestone may move to object storage and signed URLs.

- **UserPreferences (new)**
  - Table: `user_preferences`
  - Columns
    - `user_id INT NOT NULL PRIMARY KEY` (FK → `users.id`, ON DELETE CASCADE)
    - `theme_mode ENUM('light','dark','system') NOT NULL DEFAULT 'system'`
    - `panel_collapsed BOOLEAN NOT NULL DEFAULT FALSE`
    - `admin_group_state JSON NULL` (remember expandable admin group state)
    - `created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP`
    - `updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`
  - Constraints
    - PK on `user_id` (also ensures 1:1 with users)
    - Indexing not required beyond PK for this phase

---

## Relationships

- `users (1) — (1) user_preferences`
- `users.profile_image_path` is a nullable attribute, not a separate relation

---

## Validation Rules (UI + Server)

- Profile image
  - PNG or JPEG only; ≤ 5 MB. Recommend 1024×1024 source (accept ≥ 512×512).
  - Files > 2 MB trigger soft warning; > 5 MB blocked.
- Username edit
  - Unique per (university_id, username) per existing unique constraint. Friendly error messages per error-handling guidelines.
- Theme/panel
  - `theme_mode ∈ {'light','dark','system'}`; `panel_collapsed ∈ {true,false}`.

---

## Migration Plan (Alembic)

1. Add `profile_image_path` to `users`.
2. Create `user_preferences` with `user_id` PK + FK (CASCADE).

---

## Out of Scope (this feature)

- Object storage for images (S3/GCS), thumbnails, signed URLs
- Multi-tenant overrides for preference defaults
- Any analytics/evaluation tables
