## Database Schema Reference

This document is a mixed live-schema and planning reference. The sections for the academic roster, evaluation configuration, and evaluator execution workflow have been updated to match the current implemented schema in this branch. Any remaining future-only sections are explicitly labeled as planned direction and should not be treated as live tables.

For current implementation truth, use:

- SQLAlchemy models under `apps/backend/app/models/`
- Alembic migrations under `apps/backend/alembic/versions/`
- The authority order in `docs/README.md` and `AGENTS.md`

The DDL below is preserved because it still has reference value when reading older design decisions, table intent, and future schema directions across the broader system. When a section is marked as planned, treat it as directional unless a migration or model confirms the same shape.

All tables use the `InnoDB` storage engine to support transactions and foreign key constraints. Character sets are defined as `utf8mb4` with `utf8mb4_unicode_ci` collation to provide full Unicode support.

---

### Auth & Verification Extension

To support signed, expiring, single-use email verification tokens that are reusable across flows (reset-password, verify-email, future high-risk approvals) with durable auditability, we add a minimal `verification_tokens` table. Sessions remain cookie-transported JWTs with global invalidation via `users.token_version`; no dedicated `sessions` table is introduced.

```sql
-- =================================================================
-- Auth & Verification Extension
-- =================================================================

-- -----------------------------------------------------------------
-- Table: verification_tokens
-- Purpose: Durable, single-use tokens bound to a user + tenant + intent.
-- -----------------------------------------------------------------
CREATE TABLE `verification_tokens` (
    `id` CHAR(36) NOT NULL PRIMARY KEY COMMENT 'UUID v4 string',
    `user_id` INT NOT NULL,
    `university_id` INT NOT NULL,
    `intent` ENUM('RESET_PASSWORD','VERIFY_EMAIL','HIGH_RISK_APPROVAL') NOT NULL,
    `jti` CHAR(36) NOT NULL UNIQUE COMMENT 'JWT ID embedded in the signed token',
    `expires_at` DATETIME NOT NULL,
    `used_at` DATETIME NULL,
    `metadata` JSON NULL,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT `fk_verif_tokens_user_id` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_verif_tokens_university_id` FOREIGN KEY (`university_id`) REFERENCES `universities` (`id`) ON DELETE CASCADE,
    INDEX `idx_verif_tokens_user_intent` (`user_id`, `intent`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

Notes:

- Tokens are signed (e.g., PyJWT) and embed `sub` (user), `jti` (mapped to this table), `intent`, and standard `exp`.
- Single-use is enforced by setting `used_at` at verification and rejecting subsequent attempts.
- All send/verify outcomes should be recorded in `audit_logs` for observability.

### **Group 1: Core Identity & Tenancy Tables**

This group of tables forms the foundational layer for multi-tenancy and user identity management. It includes the core entities for universities (tenants), user accounts, roles, and the university registration process.

```sql
-- =================================================================
-- Group 1: Core Identity & Tenancy Tables (Refined)
-- =================================================================

-- -----------------------------------------------------------------
-- Table: universities
-- Purpose: Represents a single, isolated tenant institution.
-- -----------------------------------------------------------------
CREATE TABLE `universities` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `university_registration_requests_id` INT NULL COMMENT 'Links to the university registration record for auditing and tracking.',
    `name` VARCHAR(255) NOT NULL COMMENT 'The official name of the university.',
    `acronym` VARCHAR(30) NOT NULL COMMENT 'The acronym version of the name of the university (e.g., University of Cebu: Lapu-Lapu Mandaue City -> UCLM)',
    `street` VARCHAR(255) NOT NULL,
    `city` VARCHAR(100) NOT NULL,
    `province` VARCHAR(100) NOT NULL,
    `country` VARCHAR(100) NOT NULL,
    `country_iso2` CHAR(2) NULL COMMENT 'Canonical ISO 3166-1 alpha-2 code coming from the geo reference dataset.',
    `state_iso2` VARCHAR(255) NULL COMMENT 'Canonical ISO/state code for the selected province when available.',
    `state_id` MEDIUMINT UNSIGNED NULL COMMENT 'State/province identifier from the reference dataset.',
    `city_id` MEDIUMINT UNSIGNED NULL COMMENT 'City identifier from the reference dataset.',
    `postal_code` VARCHAR(20) NOT NULL,
    `official_website` VARCHAR(255) NULL,
    `logo_path` VARCHAR(255) NULL COMMENT 'This is basically for storing the logo of the university',
    `status` ENUM('pending', 'active', 'inactive') NOT NULL DEFAULT 'pending' COMMENT 'The current state of the university account.',
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_registration_requests_university_id` FOREIGN KEY (`university_registration_requests_id`) REFERENCES `university_registration_requests` (`id`) ON DELETE SET NULL,
    INDEX `idx_universities_name` (`name`),
    INDEX `idx_universities_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: university_registration_requests
-- Purpose: Tracks the application process for a new university.
-- -----------------------------------------------------------------
CREATE TABLE `university_registration_requests` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `university_name` VARCHAR(255) NOT NULL,
    `acronym` VARCHAR(30) NOT NULL,
    `registrant_first_name` VARCHAR(100) NOT NULL,
    `registrant_last_name` VARCHAR(100) NOT NULL,
    `registrant_job_title` VARCHAR(150) NOT NULL,
    `registrant_email` VARCHAR(255) NOT NULL,
    `registrant_phone` VARCHAR(30) NULL,
    `has_authority` TINYINT(1) NOT NULL DEFAULT 0,
    `accepted_terms` TINYINT(1) NOT NULL DEFAULT 0,
    `public_lookup_hash` VARCHAR(64) NOT NULL UNIQUE,
    `street` VARCHAR(255) NOT NULL,
    `city` VARCHAR(100) NOT NULL,
    `province` VARCHAR(100) NOT NULL,
    `country` VARCHAR(100) NOT NULL,
    `postal_code` VARCHAR(20) NOT NULL,
    `official_website` VARCHAR(255) NULL,
    `status` ENUM('submitted', 'in_review', 'approved', 'rejected') NOT NULL DEFAULT 'submitted',
    `claim_status` ENUM('unclaimed','active','expired') NOT NULL DEFAULT 'unclaimed',
    `claimed_by_user_id` INT NULL,
    `claim_started_at` DATETIME NULL,
    `claim_last_active_at` DATETIME NULL,
    `decision_outcome` ENUM('approved','rejected') NULL,
    `decision_code` VARCHAR(100) NULL,
    `decision_note` TEXT NULL,
    `decision_by_user_id` INT NULL,
    `decision_at` DATETIME NULL,
    `resubmission_of_request_id` INT NULL,
    `latest_child_request_id` INT NULL,
    `resubmission_sequence` INT NOT NULL DEFAULT 1,
    `approval_email_sent_at` DATETIME NULL,
    `activation_completed_at` DATETIME NULL,
    `details` JSON NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_requests_status` (`status`),
    INDEX `idx_requests_claim_status` (`claim_status`),
    CONSTRAINT `fk_requests_claimed_by` FOREIGN KEY (`claimed_by_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_requests_decision_by` FOREIGN KEY (`decision_by_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_requests_resub_parent` FOREIGN KEY (`resubmission_of_request_id`) REFERENCES `university_registration_requests` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_requests_resub_child` FOREIGN KEY (`latest_child_request_id`) REFERENCES `university_registration_requests` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: documents
-- Purpose: Stores metadata for uploaded files, primarily for registration.
-- -----------------------------------------------------------------
CREATE TABLE `documents` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `request_id` INT NOT NULL COMMENT 'Foreign key to the registration request.',
    `filename` VARCHAR(255) NOT NULL,
    `storage_path` VARCHAR(1024) NOT NULL UNIQUE COMMENT 'The unique path to the file in storage.',
    `mime_type` VARCHAR(100) NOT NULL,
    `file_size` BIGINT NOT NULL COMMENT 'File size in bytes.',
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT `fk_documents_request_id` FOREIGN KEY (`request_id`) REFERENCES `university_registration_requests` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Geo Reference Tables
-- Purpose: Canonical Country/State/City dataset used by the registration flow.
-- These tables are populated from the CountryStateCity dataset via Alembic migration 0018.
-- -----------------------------------------------------------------
CREATE TABLE `countries` (
    `id` MEDIUMINT UNSIGNED NOT NULL PRIMARY KEY,
    `name` VARCHAR(191) NOT NULL,
    `iso3` CHAR(3) NULL,
    `iso2` CHAR(2) NULL,
    `numeric_code` CHAR(3) NULL,
    `phonecode` VARCHAR(32) NULL,
    `created_at` DATETIME(6) NULL,
    `updated_at` DATETIME(6) NULL,
    KEY `idx_countries_iso2` (`iso2`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `states` (
    `id` MEDIUMINT UNSIGNED NOT NULL PRIMARY KEY,
    `name` VARCHAR(255) NOT NULL,
    `country_id` MEDIUMINT UNSIGNED NOT NULL,
    `country_code` CHAR(2) NOT NULL,
    `iso2` VARCHAR(255) NULL,
    `created_at` DATETIME(6) NULL,
    `updated_at` DATETIME(6) NULL,
    KEY `idx_states_country` (`country_id`),
    KEY `idx_states_country_iso2` (`country_id`, `iso2`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `cities` (
    `id` MEDIUMINT UNSIGNED NOT NULL PRIMARY KEY,
    `name` VARCHAR(255) NOT NULL,
    `state_id` MEDIUMINT UNSIGNED NULL,
    `state_code` VARCHAR(255) NULL,
    `country_id` MEDIUMINT UNSIGNED NOT NULL,
    `country_code` CHAR(2) NOT NULL,
    `latitude` FLOAT NULL,
    `longitude` FLOAT NULL,
    `created_at` DATETIME(6) NULL,
    `updated_at` DATETIME(6) NULL,
    KEY `idx_cities_country` (`country_id`),
    KEY `idx_cities_state` (`state_id`),
    KEY `idx_cities_country_state` (`country_id`, `state_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: roles
-- Purpose: A static, seeded table defining user roles within the system.
-- -----------------------------------------------------------------
CREATE TABLE `roles` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `name` VARCHAR(50) NOT NULL UNIQUE COMMENT 'Seeded values: student, faculty, department_head, university_admin, platform_admin'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: registration_codes
-- Purpose: Manages codes or tokens for controlled user self-registration.
-- -----------------------------------------------------------------
CREATE TABLE `registration_codes` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `university_id` INT NOT NULL,
    `role_id` INT NOT NULL,
    `code_value` VARCHAR(50) NOT NULL UNIQUE,
    `max_uses` INT NOT NULL DEFAULT 1,
    `current_uses` INT NOT NULL DEFAULT 0,
    `status` ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
    `expires_at` TIMESTAMP NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT `fk_reg_codes_university_id` FOREIGN KEY (`university_id`) REFERENCES `universities` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_reg_codes_role_id` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`) ON DELETE CASCADE,
    INDEX `idx_reg_codes_university_id` (`university_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: users
-- Purpose: Represents an individual user account within a university.
-- -----------------------------------------------------------------
CREATE TABLE `users` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `university_id` INT NOT NULL,
    `department_id` INT NULL COMMENT 'Home department for faculty/department-head scoping and the direct department link when one applies.',
    `school_id` VARCHAR(100) NOT NULL COMMENT 'The university-issued ID.',
    `first_name` VARCHAR(100) NOT NULL,
    `last_name` VARCHAR(100) NOT NULL,
    `middle_name` VARCHAR(100),
    `username` VARCHAR(50) NOT NULL COMMENT 'Automatically derived from the university acronym plus school ID (e.g., uclm-23210792) and treated as immutable after account creation.',
    `email` VARCHAR(255) NULL UNIQUE,
    `password_hash` VARCHAR(255) NOT NULL,
    `is_active` TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'FastAPI Users active flag.',
    `is_superuser` TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Platform-level privileges for platform admins.',
    `is_verified` TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Marks email/identity verification.',
    `pin_hash` VARCHAR(255) NULL COMMENT 'Hashed 6-digit PIN for MFA; only for admins and platform admins.',
    `status` ENUM('active', 'inactive', 'unverified', 'locked') NOT NULL DEFAULT 'unverified',
    `program_id` INT NULL COMMENT 'Foreign key to programs table; for students; this will also be a way to gather information as well on what department the student belongs to through JOINS.',
    `registration_code_id` INT NULL COMMENT 'The registration code used to sign up, if any.',
    `token_version` INT NOT NULL DEFAULT 1 COMMENT 'Incremented to invalidate all active JWTs for this user.',
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY `uq_users_university_school_id` (`university_id`, `school_id`),
    UNIQUE KEY `uq_users_university_username` (`university_id`, `username`),
    UNIQUE KEY `uq_users_email` (`email`),
    CONSTRAINT `fk_users_university_id` FOREIGN KEY (`university_id`) REFERENCES `universities` (`id`) ON DELETE CASCADE,
    -- Note: fk_users_department_id and fk_users_program_id will be added after Group 2 tables are defined.
    CONSTRAINT `fk_users_reg_code_id` FOREIGN KEY (`registration_code_id`) REFERENCES `registration_codes` (`id`) ON DELETE SET NULL,
    INDEX `idx_users_status` (`status`),
    INDEX `idx_users_department_id` (`department_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: user_roles (Junction Table)
-- Purpose: Assigns roles to users, enabling many-to-many relationship.
-- -----------------------------------------------------------------
CREATE TABLE `user_roles` (
    `user_id` INT NOT NULL,
    `role_id` INT NOT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`user_id`, `role_id`),
    CONSTRAINT `fk_user_roles_user_id` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_user_roles_role_id` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

```

---

### **Group 2: Academic Structure Tables**

This group reflects the live roster and academic hierarchy used by the current backend. `subjects`, `subject_offerings`, and `enrollments` are now implemented, and offering-level ownership is the source of truth for EDP code, subject type, and evaluator eligibility.

Important live rules:

- `subjects` belong to the university, not to a department.
- `subject_offerings` own `edp_code`, `subject_type`, and nullable scheduling fields.
- `users.department_id` remains the live home-department source for faculty and department heads.
- There is no standalone `assessment_periods` table in the live schema. `evaluation_periods.assessment_period` is restricted to `midterm` or `final`.

```sql
-- =================================================================
-- Group 2: Academic Structure Tables (Live)
-- =================================================================

-- -----------------------------------------------------------------
-- Table: major_departments
-- Purpose: Represents tenant-scoped top-level academic categories.
-- -----------------------------------------------------------------
CREATE TABLE `major_departments` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `university_id` INT NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `code` VARCHAR(50) NOT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_major_departments_university_id` FOREIGN KEY (`university_id`) REFERENCES `universities` (`id`) ON DELETE CASCADE,
    UNIQUE KEY `uk_major_departments_university_name` (`university_id`, `name`),
    UNIQUE KEY `uk_major_departments_university_code` (`university_id`, `code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: departments
-- Purpose: Represents a tenant-scoped academic department within a major department.
-- -----------------------------------------------------------------
CREATE TABLE `departments` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `university_id` INT NOT NULL,
    `major_department_id` INT NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `short_name` VARCHAR(50),
    `head_user_id` INT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_departments_university_id` FOREIGN KEY (`university_id`) REFERENCES `universities` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_departments_major_department_id` FOREIGN KEY (`major_department_id`) REFERENCES `major_departments` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `fk_departments_head_user_id` FOREIGN KEY (`head_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
    KEY `ix_departments_major_department_id` (`major_department_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: programs
-- Purpose: Represents a specific academic program or degree.
-- -----------------------------------------------------------------
CREATE TABLE `programs` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `university_id` INT NOT NULL,
    `department_id` INT NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `program_code` VARCHAR(50) NOT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_programs_university_id` FOREIGN KEY (`university_id`) REFERENCES `universities` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_programs_department_id` FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`) ON DELETE CASCADE,
    UNIQUE KEY `uk_university_program_code` (`university_id`, `program_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: subjects
-- Purpose: University-owned subject catalog entries.
-- -----------------------------------------------------------------
CREATE TABLE `subjects` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `university_id` INT NOT NULL,
    `subject_name_abbreviated` VARCHAR(50) NOT NULL,
    `subject_full_name` VARCHAR(255) NULL,
    `created_at` DATETIME NOT NULL DEFAULT (now()),
    `updated_at` DATETIME NOT NULL DEFAULT (now()),
    PRIMARY KEY (`id`),
    KEY `ix_subjects_university_id` (`university_id`),
    CONSTRAINT `subjects_ibfk_1` FOREIGN KEY (`university_id`) REFERENCES `universities` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: school_years
-- Purpose: University-scoped academic years.
-- -----------------------------------------------------------------
CREATE TABLE `school_years` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `year_start` SMALLINT NOT NULL,
    `year_end` SMALLINT NOT NULL,
    `university_id` INT DEFAULT NULL,
    `is_active` TINYINT(1) NOT NULL,
    `version` INT NOT NULL DEFAULT '1',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_school_year_university` (`university_id`, `year_start`, `year_end`),
    KEY `ix_school_years_university_id` (`university_id`),
    KEY `ix_school_years_university_active_years` (`university_id`, `is_active`, `year_start`, `year_end`),
    CONSTRAINT `fk_school_years_university_id` FOREIGN KEY (`university_id`) REFERENCES `universities` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: school_terms
-- Purpose: University-scoped academic terms within a school year.
-- -----------------------------------------------------------------
CREATE TABLE `school_terms` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `school_year_id` BIGINT NOT NULL,
    `semester` ENUM('1st Semester', '2nd Semester', 'Summer') NOT NULL,
    `university_id` INT DEFAULT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_school_term` (`school_year_id`, `semester`),
    KEY `ix_school_terms_school_year_id` (`school_year_id`),
    KEY `ix_school_terms_university_id` (`university_id`),
    CONSTRAINT `fk_school_terms_university_id` FOREIGN KEY (`university_id`) REFERENCES `universities` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_school_terms_year_id` FOREIGN KEY (`school_year_id`) REFERENCES `school_years` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: modalities
-- Purpose: Seeded instruction-mode reference.
-- -----------------------------------------------------------------
CREATE TABLE `modalities` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `name` ENUM('Online', 'Face-to-Face', 'Hybrid') NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: subject_offerings
-- Purpose: Term-specific and faculty-specific delivery of a subject.
-- -----------------------------------------------------------------
CREATE TABLE `subject_offerings` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `university_id` INT NOT NULL,
    `subject_id` BIGINT NOT NULL,
    `faculty_id` INT NOT NULL,
    `school_term_id` BIGINT NOT NULL,
    `modality_id` BIGINT DEFAULT NULL,
    `created_at` DATETIME NOT NULL DEFAULT (now()),
    `updated_at` DATETIME NOT NULL DEFAULT (now()),
    `edp_code` VARCHAR(50) NOT NULL,
    `subject_type` ENUM('Standard', 'Elective', 'Lab', 'Other') NOT NULL,
    `start_time` TIME DEFAULT NULL,
    `end_time` TIME DEFAULT NULL,
    `days` VARCHAR(32) DEFAULT NULL,
    `room` VARCHAR(120) DEFAULT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_subject_offerings_university_edp_code` (`university_id`, `edp_code`),
    KEY `subject_id` (`subject_id`),
    KEY `school_term_id` (`school_term_id`),
    KEY `modality_id` (`modality_id`),
    KEY `ix_subject_offerings_assignment_lookup` (`university_id`, `school_term_id`, `modality_id`),
    KEY `ix_subject_offerings_faculty_term` (`faculty_id`, `school_term_id`),
    CONSTRAINT `subject_offerings_ibfk_1` FOREIGN KEY (`university_id`) REFERENCES `universities` (`id`) ON DELETE CASCADE,
    CONSTRAINT `subject_offerings_ibfk_2` FOREIGN KEY (`subject_id`) REFERENCES `subjects` (`id`) ON DELETE CASCADE,
    CONSTRAINT `subject_offerings_ibfk_3` FOREIGN KEY (`faculty_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
    CONSTRAINT `subject_offerings_ibfk_4` FOREIGN KEY (`school_term_id`) REFERENCES `school_terms` (`id`) ON DELETE CASCADE,
    CONSTRAINT `subject_offerings_ibfk_5` FOREIGN KEY (`modality_id`) REFERENCES `modalities` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: enrollments
-- Purpose: Student-to-offering roster membership.
-- -----------------------------------------------------------------
CREATE TABLE `enrollments` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `university_id` INT NOT NULL,
    `student_id` INT NOT NULL,
    `subject_offering_id` BIGINT NOT NULL,
    `created_at` DATETIME NOT NULL DEFAULT (now()),
    `updated_at` DATETIME NOT NULL DEFAULT (now()),
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_enrollments_student_offering` (`student_id`, `subject_offering_id`),
    KEY `ix_enrollments_university_student` (`university_id`, `student_id`),
    KEY `ix_enrollments_subject_offering_id` (`subject_offering_id`),
    CONSTRAINT `enrollments_ibfk_1` FOREIGN KEY (`university_id`) REFERENCES `universities` (`id`) ON DELETE CASCADE,
    CONSTRAINT `enrollments_ibfk_2` FOREIGN KEY (`student_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
    CONSTRAINT `enrollments_ibfk_3` FOREIGN KEY (`subject_offering_id`) REFERENCES `subject_offerings` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

```

---

### **Group 3: Evaluation Configuration Tables**

This group reflects the live evaluation template and assignment foundation. Template versions are pinned at assignment time, and `evaluation_periods.assessment_period` is restricted in-schema to `midterm` or `final`.

```sql
-- =================================================================
-- Group 3: Evaluation Configuration Tables (Live)
-- =================================================================

-- -----------------------------------------------------------------
-- Table: evaluation_templates
-- Purpose: Editable evaluation template definitions.
-- -----------------------------------------------------------------
CREATE TABLE `evaluation_templates` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `university_id` INT NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `intended_evaluator` ENUM('student', 'department_head', 'shared') NOT NULL,
    `likert_scale` ENUM('4_point', '5_point', '7_point') NOT NULL,
    `status` ENUM('draft', 'active', 'assigned', 'archived') NOT NULL DEFAULT 'draft',
    `version` INT NOT NULL DEFAULT '1',
    `soft_delete_expires_at` DATETIME DEFAULT NULL,
    `locked_at` DATETIME DEFAULT NULL,
    `created_by` INT NOT NULL,
    `updated_by` INT DEFAULT NULL,
    `created_at` DATETIME NOT NULL DEFAULT (now()),
    `updated_at` DATETIME NOT NULL DEFAULT (now()),
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_evaluation_templates_university_code` (`university_id`, `code`),
    UNIQUE KEY `uq_evaluation_templates_university_name` (`university_id`, `name`),
    KEY `created_by` (`created_by`),
    KEY `updated_by` (`updated_by`),
    KEY `ix_evaluation_templates_university_id` (`university_id`),
    CONSTRAINT `evaluation_templates_ibfk_1` FOREIGN KEY (`university_id`) REFERENCES `universities` (`id`) ON DELETE CASCADE,
    CONSTRAINT `evaluation_templates_ibfk_2` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `evaluation_templates_ibfk_3` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: evaluation_template_versions
-- Purpose: Immutable snapshots pinned to periods and evaluator tasks.
-- -----------------------------------------------------------------
CREATE TABLE `evaluation_template_versions` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `template_id` BIGINT NOT NULL,
    `version_number` INT NOT NULL,
    `payload` JSON NOT NULL,
    `created_at` DATETIME NOT NULL DEFAULT (now()),
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_template_versions_template` (`template_id`, `version_number`),
    CONSTRAINT `evaluation_template_versions_ibfk_1` FOREIGN KEY (`template_id`) REFERENCES `evaluation_templates` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: template_criteria
-- Purpose: Ordered, weighted criterion blocks inside a template.
-- -----------------------------------------------------------------
CREATE TABLE `template_criteria` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `template_id` BIGINT NOT NULL,
    `order_index` INT NOT NULL,
    `title` VARCHAR(255) NOT NULL,
    `description` TEXT NULL,
    `weight_pct` DECIMAL(5, 2) NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_template_criteria_order` (`template_id`, `order_index`),
    KEY `ix_template_criteria_template_id` (`template_id`),
    CONSTRAINT `template_criteria_ibfk_1` FOREIGN KEY (`template_id`) REFERENCES `evaluation_templates` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: template_questions
-- Purpose: Ordered prompt definitions inside a template.
-- -----------------------------------------------------------------
CREATE TABLE `template_questions` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `template_id` BIGINT NOT NULL,
    `criterion_id` BIGINT DEFAULT NULL,
    `type` ENUM('likert', 'open_ended') NOT NULL,
    `prompt` TEXT NOT NULL,
    `placeholder` VARCHAR(255) DEFAULT NULL,
    `is_required` TINYINT(1) NOT NULL DEFAULT '1',
    `order_index` INT NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_template_questions_order` (`template_id`, `order_index`),
    KEY `criterion_id` (`criterion_id`),
    KEY `ix_template_questions_template_id` (`template_id`),
    CONSTRAINT `template_questions_ibfk_1` FOREIGN KEY (`template_id`) REFERENCES `evaluation_templates` (`id`) ON DELETE CASCADE,
    CONSTRAINT `template_questions_ibfk_2` FOREIGN KEY (`criterion_id`) REFERENCES `template_criteria` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: evaluation_periods
-- Purpose: Live evaluation windows.
-- -----------------------------------------------------------------
CREATE TABLE `evaluation_periods` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `university_id` INT NOT NULL,
    `term_id` BIGINT NOT NULL,
    `assessment_period` VARCHAR(32) NOT NULL,
    `state` ENUM('scheduled', 'active', 'ended', 'archived') NOT NULL DEFAULT 'scheduled',
    `start_at` DATETIME NOT NULL,
    `end_at` DATETIME NOT NULL,
    `summary_snapshot` JSON DEFAULT NULL,
    `created_by` INT NOT NULL,
    `updated_by` INT DEFAULT NULL,
    `created_at` DATETIME NOT NULL DEFAULT (now()),
    `updated_at` DATETIME NOT NULL DEFAULT (now()),
    `modality_id` BIGINT NOT NULL,
    `template_mode` ENUM('shared', 'separate') NOT NULL DEFAULT 'separate',
    `notification_enabled` TINYINT(1) NOT NULL DEFAULT '1',
    `version` INT NOT NULL DEFAULT '1',
    PRIMARY KEY (`id`),
    KEY `created_by` (`created_by`),
    KEY `updated_by` (`updated_by`),
    KEY `ix_evaluation_periods_university_id` (`university_id`),
    KEY `ix_evaluation_periods_term_id` (`term_id`),
    KEY `fk_evaluation_periods_modality_id` (`modality_id`),
    KEY `ix_evaluation_periods_slice_state_window` (`university_id`, `term_id`, `modality_id`, `assessment_period`, `state`, `start_at`, `end_at`),
    CONSTRAINT `evaluation_periods_ibfk_1` FOREIGN KEY (`university_id`) REFERENCES `universities` (`id`) ON DELETE CASCADE,
    CONSTRAINT `evaluation_periods_ibfk_2` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `evaluation_periods_ibfk_3` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_evaluation_periods_modality_id` FOREIGN KEY (`modality_id`) REFERENCES `modalities` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `fk_evaluation_periods_term_id` FOREIGN KEY (`term_id`) REFERENCES `school_terms` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `ck_evaluation_periods_assessment_period` CHECK ((`assessment_period` IN ('midterm', 'final')))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: evaluation_period_templates
-- Purpose: Role-scoped template bindings for a live period.
-- -----------------------------------------------------------------
CREATE TABLE `evaluation_period_templates` (
    `period_id` BIGINT NOT NULL,
    `template_id` BIGINT NOT NULL,
    `evaluator_role` ENUM('student', 'department_head', 'shared') NOT NULL,
    `assigned_state` ENUM('scheduled', 'active', 'released') NOT NULL DEFAULT 'scheduled',
    `assigned_at` DATETIME DEFAULT NULL,
    `released_at` DATETIME DEFAULT NULL,
    `assigned_by` INT NOT NULL,
    `template_version_id` BIGINT NOT NULL,
    PRIMARY KEY (`period_id`, `evaluator_role`),
    KEY `assigned_by` (`assigned_by`),
    KEY `ix_evaluation_period_templates_template_id` (`template_id`),
    KEY `ix_evaluation_period_templates_template_version_id` (`template_version_id`),
    CONSTRAINT `evaluation_period_templates_ibfk_1` FOREIGN KEY (`period_id`) REFERENCES `evaluation_periods` (`id`) ON DELETE CASCADE,
    CONSTRAINT `evaluation_period_templates_ibfk_2` FOREIGN KEY (`template_id`) REFERENCES `evaluation_templates` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `evaluation_period_templates_ibfk_3` FOREIGN KEY (`assigned_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `fk_evaluation_period_templates_template_version_id` FOREIGN KEY (`template_version_id`) REFERENCES `evaluation_template_versions` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

```

---

### **Group 4: Evaluator Execution, Draft, Submission & History Tables**

This group reflects the live evaluator-owned execution model. Students evaluate faculty through enrolled subject offerings; department heads evaluate faculty in their home department without offering context. The backend APIs under `/api/v1/me/evaluations/*` read and mutate these tables.

Live execution rules:

- Student `evaluation_tasks`, `evaluation_task_drafts`, and `evaluation_submissions` must carry non-null `subject_offering_id` and non-null `subject_id`.
- Department-head execution rows keep both `subject_id` and `subject_offering_id` null.
- `evaluation_tasks.identity_key` is the role-safe uniqueness key:
  - student: `subject_offering:{subject_offering_id}`
  - department_head: `faculty:{faculty_id}`
- Final submit is one immutable submission per task.
- Required open-ended answers are validated in both frontend and backend at `30` minimum and `2000` maximum characters.

```sql
-- =================================================================
-- Group 4: Evaluator Execution, Draft, Submission & History Tables (Live)
-- =================================================================

-- -----------------------------------------------------------------
-- Table: evaluation_tasks
-- Purpose: Pending evaluator work items.
-- -----------------------------------------------------------------
CREATE TABLE `evaluation_tasks` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `period_id` BIGINT NOT NULL,
    `template_id` BIGINT NOT NULL,
    `template_version_id` BIGINT NOT NULL,
    `evaluator_id` INT NOT NULL,
    `evaluator_role` ENUM('student', 'department_head', 'shared') NOT NULL,
    `faculty_id` BIGINT NOT NULL,
    `subject_id` BIGINT DEFAULT NULL,
    `status` ENUM('pending', 'started', 'submitted', 'expired') NOT NULL DEFAULT 'pending',
    `due_at` DATETIME NOT NULL,
    `started_at` DATETIME DEFAULT NULL,
    `submitted_at` DATETIME DEFAULT NULL,
    `created_at` DATETIME NOT NULL DEFAULT (now()),
    `subject_offering_id` BIGINT DEFAULT NULL,
    `identity_key` VARCHAR(128) NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_evaluation_tasks_identity` (`period_id`, `evaluator_role`, `evaluator_id`, `identity_key`),
    KEY `template_id` (`template_id`),
    KEY `template_version_id` (`template_version_id`),
    KEY `ix_evaluation_tasks_period_id` (`period_id`),
    KEY `ix_evaluation_tasks_evaluator_id` (`evaluator_id`),
    KEY `ix_evaluation_tasks_subject_offering_id` (`subject_offering_id`),
    KEY `ix_evaluation_tasks_evaluator_status_due` (`evaluator_role`, `evaluator_id`, `status`, `due_at`),
    CONSTRAINT `evaluation_tasks_ibfk_1` FOREIGN KEY (`period_id`) REFERENCES `evaluation_periods` (`id`) ON DELETE CASCADE,
    CONSTRAINT `evaluation_tasks_ibfk_2` FOREIGN KEY (`template_id`) REFERENCES `evaluation_templates` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `evaluation_tasks_ibfk_3` FOREIGN KEY (`template_version_id`) REFERENCES `evaluation_template_versions` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `evaluation_tasks_ibfk_4` FOREIGN KEY (`evaluator_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_evaluation_tasks_subject_offering_id` FOREIGN KEY (`subject_offering_id`) REFERENCES `subject_offerings` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `ck_evaluation_tasks_role_offering` CHECK (((`evaluator_role` = 'student' AND `subject_id` IS NOT NULL AND `subject_offering_id` IS NOT NULL) OR (`evaluator_role` = 'department_head' AND `subject_id` IS NULL AND `subject_offering_id` IS NULL)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: evaluation_task_drafts
-- Purpose: Mutable autosave state for a pending evaluator task.
-- -----------------------------------------------------------------
CREATE TABLE `evaluation_task_drafts` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `task_id` BIGINT NOT NULL,
    `evaluator_id` INT NOT NULL,
    `evaluator_role` VARCHAR(32) NOT NULL,
    `faculty_id` BIGINT NOT NULL,
    `subject_id` BIGINT DEFAULT NULL,
    `subject_offering_id` BIGINT DEFAULT NULL,
    `draft_payload` JSON NOT NULL,
    `progress_pct` INT NOT NULL DEFAULT '0',
    `started_at` DATETIME DEFAULT NULL,
    `last_saved_at` DATETIME NOT NULL,
    `created_at` DATETIME NOT NULL DEFAULT (now()),
    `updated_at` DATETIME NOT NULL DEFAULT (now()),
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_evaluation_task_drafts_task` (`task_id`),
    KEY `evaluator_id` (`evaluator_id`),
    KEY `ix_evaluation_task_drafts_evaluator_saved` (`evaluator_role`, `evaluator_id`, `last_saved_at`),
    KEY `ix_evaluation_task_drafts_subject_offering_id` (`subject_offering_id`),
    CONSTRAINT `evaluation_task_drafts_ibfk_1` FOREIGN KEY (`task_id`) REFERENCES `evaluation_tasks` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `evaluation_task_drafts_ibfk_2` FOREIGN KEY (`evaluator_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
    CONSTRAINT `evaluation_task_drafts_ibfk_3` FOREIGN KEY (`subject_offering_id`) REFERENCES `subject_offerings` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `ck_evaluation_task_drafts_progress` CHECK ((`progress_pct` >= 0 AND `progress_pct` <= 100)),
    CONSTRAINT `ck_evaluation_task_drafts_role_offering` CHECK (((`evaluator_role` = 'student' AND `subject_id` IS NOT NULL AND `subject_offering_id` IS NOT NULL) OR (`evaluator_role` = 'department_head' AND `subject_id` IS NULL AND `subject_offering_id` IS NULL)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

Notes:

- `draft_payload.responses` stores the current autosaved evaluator responses.
- Warning and block attempts also store `draft_payload.validation_state` plus `draft_payload.last_validated_at` so the latest suspicious-response result is retained during the submission flow.
- Ordinary draft saves clear any previous validation snapshot.

-- -----------------------------------------------------------------
-- Table: evaluation_submissions
-- Purpose: Immutable final submission per task.
-- -----------------------------------------------------------------
CREATE TABLE `evaluation_submissions` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `task_id` BIGINT NOT NULL,
    `template_version_id` BIGINT NOT NULL,
    `period_id` BIGINT NOT NULL,
    `evaluator_id` INT NOT NULL,
    `evaluator_role` ENUM('student', 'department_head', 'shared') NOT NULL,
    `faculty_id` BIGINT NOT NULL,
    `subject_id` BIGINT DEFAULT NULL,
    `overall_score` DECIMAL(5, 2) DEFAULT NULL,
    `nudges_triggered` JSON DEFAULT NULL,
    `low_confidence` TINYINT(1) NOT NULL DEFAULT '0',
    `recycled_content` TINYINT(1) NOT NULL DEFAULT '0',
    `flag_summary` JSON DEFAULT NULL,
    `validation_summary` JSON DEFAULT NULL,
    `submitted_at` DATETIME NOT NULL DEFAULT (now()),
    `created_at` DATETIME NOT NULL DEFAULT (now()),
    `subject_offering_id` BIGINT DEFAULT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_evaluation_submissions_task` (`task_id`),
    KEY `template_version_id` (`template_version_id`),
    KEY `period_id` (`period_id`),
    KEY `evaluator_id` (`evaluator_id`),
    KEY `ix_evaluation_submissions_subject_offering_id` (`subject_offering_id`),
    KEY `ix_evaluation_submissions_evaluator_submitted` (`evaluator_role`, `evaluator_id`, `submitted_at`),
    CONSTRAINT `evaluation_submissions_ibfk_1` FOREIGN KEY (`task_id`) REFERENCES `evaluation_tasks` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `evaluation_submissions_ibfk_2` FOREIGN KEY (`template_version_id`) REFERENCES `evaluation_template_versions` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `evaluation_submissions_ibfk_3` FOREIGN KEY (`period_id`) REFERENCES `evaluation_periods` (`id`) ON DELETE CASCADE,
    CONSTRAINT `evaluation_submissions_ibfk_4` FOREIGN KEY (`evaluator_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_evaluation_submissions_subject_offering_id` FOREIGN KEY (`subject_offering_id`) REFERENCES `subject_offerings` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `ck_evaluation_submissions_role_offering` CHECK (((`evaluator_role` = 'student' AND `subject_id` IS NOT NULL AND `subject_offering_id` IS NOT NULL) OR (`evaluator_role` = 'department_head' AND `subject_id` IS NULL AND `subject_offering_id` IS NULL)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

Notes:

- `nudges_triggered` remains the legacy version `1` compatibility payload for `fast_completion` and `identical_ratings` only.
- `validation_summary` stores the full version `2` suspicious-response summary for successful submissions, including final outcome, score, submission flags, triggered rules, per-question issues, and validation timestamp.

-- -----------------------------------------------------------------
-- Table: evaluation_submission_items
-- Purpose: Immutable per-question answer snapshot for history.
-- -----------------------------------------------------------------
CREATE TABLE `evaluation_submission_items` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `submission_id` BIGINT NOT NULL,
    `template_question_id` BIGINT DEFAULT NULL,
    `question_prompt` TEXT NOT NULL,
    `criterion_title` VARCHAR(255) DEFAULT NULL,
    `response_type` ENUM('likert', 'open_ended') NOT NULL,
    `likert_value` INT DEFAULT NULL,
    `text_value` TEXT NULL,
    `validation_metadata` JSON DEFAULT NULL,
    `created_at` DATETIME NOT NULL DEFAULT (now()),
    PRIMARY KEY (`id`),
    KEY `template_question_id` (`template_question_id`),
    KEY `ix_evaluation_submission_items_submission_id` (`submission_id`),
    CONSTRAINT `evaluation_submission_items_ibfk_1` FOREIGN KEY (`submission_id`) REFERENCES `evaluation_submissions` (`id`) ON DELETE CASCADE,
    CONSTRAINT `evaluation_submission_items_ibfk_2` FOREIGN KEY (`template_question_id`) REFERENCES `template_questions` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

Notes:

- `validation_metadata` stores per-response suspicious-response metadata such as `outcome`, `score`, `response_flags`, `triggered_rules`, response fingerprints, and `validated_at`.

-- -----------------------------------------------------------------
-- Table: evaluation_submission_flags
-- Purpose: Internal integrity and moderation flags.
-- -----------------------------------------------------------------
CREATE TABLE `evaluation_submission_flags` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `submission_id` BIGINT NOT NULL,
    `flag_type` ENUM('low_variance', 'empty_open_ended', 'recycled_content', 'manual_review') NOT NULL,
    `confidence` DECIMAL(5, 2) DEFAULT NULL,
    `context` JSON DEFAULT NULL,
    `detected_by` ENUM('client', 'server') NOT NULL,
    `detected_at` DATETIME NOT NULL DEFAULT (now()),
    PRIMARY KEY (`id`),
    KEY `ix_evaluation_submission_flags_submission_id` (`submission_id`),
    CONSTRAINT `evaluation_submission_flags_ibfk_1` FOREIGN KEY (`submission_id`) REFERENCES `evaluation_submissions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

```

Evaluator execution workflow:

- `GET /api/v1/me/evaluations/pending?role=student|department_head` returns pending owned tasks.
- `GET /api/v1/me/evaluations/pending/{evaluation_id}` returns owned detail plus current draft state.
- `PUT /api/v1/me/evaluations/pending/{evaluation_id}/draft` upserts autosave state.
- `DELETE /api/v1/me/evaluations/pending/{evaluation_id}/draft` discards the active draft.
- `POST /api/v1/me/evaluations/pending/{evaluation_id}/submission` creates the immutable submission, stores items and flags, marks the task submitted, and clears the draft atomically.
- `GET /api/v1/me/evaluations/history?role=student|department_head` returns owned submission history.
- `GET /api/v1/me/evaluations/history/{submission_id}` returns owned immutable history detail.

Cutover notes:

- Migration `0033_eval_exec_foundation` is additive and establishes evaluator execution, draft persistence, offering-scoped student tasks, and role-conditional `subject_offering_id`.
- Migration `0034_subject_offering_cutover` is the final ownership cutover for `edp_code` and `subject_type`. It is irreversible in-place because subject-owned `department_id`, `edp_code`, and `subject_type` are removed. Rollback posture is restore-from-backup or forward-fix.

---

### **Group 5: Processed Data & Analysis Tables (Planned Direction, Not Live)**

This group remains planned direction and is not part of the current Alembic history. The tables below are preserved for future analysis/reporting design work only.

```sql
-- =================================================================
-- Group 5: Processed Data & Analysis Tables (Planned Direction)
-- =================================================================

-- -----------------------------------------------------------------
-- Table: numerical_aggregates
-- Purpose: Stores the final, calculated quantitative scores for a single submission.
-- -----------------------------------------------------------------
CREATE TABLE `numerical_aggregates` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `submission_id` INT NOT NULL UNIQUE,
    `per_question_median_scores` JSON NOT NULL COMMENT 'Stores the median score for each Likert question.',
    `per_criterion_average_scores` JSON NOT NULL COMMENT 'Stores the average score for each criterion.',
    `quant_score_raw` DECIMAL(10, 4) NOT NULL COMMENT 'The initial weighted mean score from Likert answers.',
    `z_quant` DECIMAL(10, 4) NOT NULL COMMENT 'The normalized Z-score for the quantitative part.',
    `final_score_60_40` DECIMAL(10, 4) NOT NULL COMMENT 'The final combined score (60% quant, 40% qual).',
    `cohort_n` INT NOT NULL COMMENT 'The size (N) of the comparison group.',
    `cohort_mean` DECIMAL(10, 4) NOT NULL COMMENT 'The mean score (μ) of the cohort.',
    `cohort_std_dev` DECIMAL(10, 4) NOT NULL COMMENT 'The standard deviation (σ) of the cohort.',
    `is_final_snapshot` BOOLEAN NOT NULL DEFAULT FALSE COMMENT 'Set to true when the evaluation period is locked.',
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_num_agg_submission_id` FOREIGN KEY (`submission_id`) REFERENCES `evaluation_submissions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: open_ended_sentiments
-- Purpose: Stores the detailed sentiment analysis for a single open-ended answer.
-- -----------------------------------------------------------------
CREATE TABLE `open_ended_sentiments` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `open_ended_answer_id` INT NOT NULL UNIQUE,
    `predicted_sentiment_label` ENUM('positive', 'neutral', 'negative') NOT NULL,
    `predicted_sentiment_label_score` FLOAT NOT NULL,
    `positive_score` FLOAT NOT NULL,
    `neutral_score` FLOAT NOT NULL,
    `negative_score` FLOAT NOT NULL,
    `accuracy` FLOAT,
    `confidence` FLOAT,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_sentiment_answer_id` FOREIGN KEY (`open_ended_answer_id`) REFERENCES `evaluation_open_ended_answers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: open_ended_keywords
-- Purpose: Stores a keyword or phrase extracted from an open-ended answer.
-- -----------------------------------------------------------------
CREATE TABLE `open_ended_keywords` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `open_ended_answer_id` INT NOT NULL,
    `sentiment_label` ENUM('positive', 'neutral', 'negative') NOT NULL COMMENT 'The sentiment label pertaining to the extracted keyword',
    `keyword` VARCHAR(255) NOT NULL,
    `relevance_score` FLOAT NOT NULL,
    `is_single_polarity` BOOLEAN NOT NULL DEFAULT 0,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_keyword_answer_id` FOREIGN KEY (`open_ended_answer_id`) REFERENCES `evaluation_open_ended_answers` (`id`) ON DELETE CASCADE,
    UNIQUE KEY `uk_answer_keyword` (`open_ended_answer_id`, `keyword`),
    INDEX `idx_keyword` (`keyword`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: sentiment_aggregates
-- Purpose: Stores the aggregated and normalized qualitative scores for a submission.
-- -----------------------------------------------------------------
CREATE TABLE `sentiment_aggregates` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `submission_id` INT NOT NULL UNIQUE,
    `average_positive_score` DECIMAL(10, 4) NOT NULL COMMENT 'Average positive sentiment across all answers.',
    `average_neutral_score` DECIMAL(10, 4) NOT NULL COMMENT 'Average neutral sentiment across all answers.',
    `average_negative_score` DECIMAL(10, 4) NOT NULL COMMENT 'Average negative sentiment across all answers.',
    `qual_score_raw` DECIMAL(10, 4) NOT NULL COMMENT 'The raw qualitative score, averaged from sentiment results.',
    `z_qual` DECIMAL(10, 4) NOT NULL COMMENT 'The normalized Z-score for the qualitative part.',
    `is_final_snapshot` BOOLEAN NOT NULL DEFAULT FALSE COMMENT 'Set to true when the evaluation period is locked.',
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_sent_agg_submission_id` FOREIGN KEY (`submission_id`) REFERENCES `evaluation_submissions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

```

---

### **Group 6: AI & Reporting Tables (Planned Direction, Not Live)**

This group also remains planned direction and is not part of the current live schema. References here may still point to older planning concepts such as `assessment_periods`.

```sql
-- =================================================================
-- Group 6: AI & Reporting Tables (Planned Direction)
-- =================================================================

-- -----------------------------------------------------------------
-- Table: ai_suggestions
-- Purpose: Stores AI-generated suggestion reports for user review.
-- -----------------------------------------------------------------
CREATE TABLE `ai_suggestions` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `university_id` INT NOT NULL,
    `generated_for_user_id` INT NOT NULL COMMENT 'The user who is the subject of the report.',
    `generated_by_user_id` INT NOT NULL COMMENT 'The user who ran the report generation.',
    `context_school_term_id` INT NOT NULL,
    `context_assessment_period_id` INT NOT NULL,
    `suggestion_title` VARCHAR(255) NOT NULL,
    `suggestion_content` LONGTEXT NOT NULL COMMENT 'The full markdown or text content from the Gemini API.',
    `prompt_sent_to_api` LONGTEXT NOT NULL COMMENT 'The full prompt sent to the API, for auditing.',
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_ai_suggestions_university_id` FOREIGN KEY (`university_id`) REFERENCES `universities` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_ai_suggestions_for_user_id` FOREIGN KEY (`generated_for_user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_ai_suggestions_by_user_id` FOREIGN KEY (`generated_by_user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_ai_suggestions_term_id` FOREIGN KEY (`context_school_term_id`) REFERENCES `school_terms` (`id`),
    CONSTRAINT `fk_ai_suggestions_period_id` FOREIGN KEY (`context_assessment_period_id`) REFERENCES `assessment_periods` (`id`),
    INDEX `idx_ai_suggestions_for_user` (`generated_for_user_id`),
    INDEX `idx_ai_suggestions_by_user` (`generated_by_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: generated_reports
-- Purpose: Manages the lifecycle of asynchronously generated report files.
-- -----------------------------------------------------------------
CREATE TABLE `generated_reports` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `university_id` INT NOT NULL,
    `requested_by_user_id` INT NOT NULL,
    `report_type` VARCHAR(100) NOT NULL COMMENT 'e.g., Faculty Performance Summary',
    `report_parameters` JSON NOT NULL COMMENT 'Stores the filters used to generate the report.',
    `status` ENUM('queued', 'generating', 'ready', 'failed') NOT NULL DEFAULT 'queued',
    `file_format` ENUM('PDF', 'CSV') NOT NULL,
    `storage_path` VARCHAR(1024) NULL COMMENT 'The server path to the final generated file.',
    `error_message` TEXT NULL COMMENT 'Stores error details if the job failed.',
    `expires_at` TIMESTAMP NOT NULL COMMENT 'When the generated file can be safely deleted.',
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_reports_university_id` FOREIGN KEY (`university_id`) REFERENCES `universities` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_reports_requested_by_id` FOREIGN KEY (`requested_by_user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
    INDEX `idx_reports_status` (`status`),
    INDEX `idx_reports_requested_by` (`requested_by_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

```

---

### **Group 7: System & Operations Tables**

This group of tables supports cross-cutting operational concerns such as background job monitoring, security auditing, user notifications, and tenant-specific configuration. They are essential for the overall health, maintainability, and administration of the platform.

```sql
-- =================================================================
-- Group 7: System & Operations Tables (Final & Verified)
-- =================================================================

-- -----------------------------------------------------------------
-- Table: background_tasks
-- Purpose: A unified, observable record for all asynchronous jobs.
-- -----------------------------------------------------------------
CREATE TABLE `background_tasks` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `university_id` INT NOT NULL,
    `job_type` ENUM(
        'ACADEMIC_STRUCTURE_IMPORT',
        'USER_IMPORT',
        'HISTORICAL_USER_ENROLLMENT_IMPORT',
        'HISTORICAL_EVALUATION_IMPORT',
        'PERIOD_CANCELLATION',
        'REPORT_GENERATION',
        'RECYCLED_CONTENT_CHECK',
        'QUANTITATIVE_ANALYSIS',
        'QUALITATIVE_ANALYSIS',
        'FINAL_AGGREGATION'
    ) NOT NULL,
    `status` ENUM(
        'queued',
        'processing',
        'cancellation_requested',
        'completed_success',
        'completed_partial_failure',
        'failed',
        'cancelled'
    ) NOT NULL DEFAULT 'queued',
    `submitted_by_user_id` INT NOT NULL,
    `job_parameters` JSON,
    `progress` TINYINT UNSIGNED NOT NULL DEFAULT 0,
    `result_message` TEXT,
    `result_storage_path` VARCHAR(1024) NULL,
    `log_output` TEXT COMMENT 'Stores exception tracebacks or detailed log output for debugging.',
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `started_at` DATETIME NULL,
    `completed_at` DATETIME NULL,
    `rows_total` INT NULL,
    `rows_processed` INT NULL,
    `rows_failed` INT NULL,
    CONSTRAINT `fk_tasks_university_id` FOREIGN KEY (`university_id`) REFERENCES `universities` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_tasks_submitted_by_id` FOREIGN KEY (`submitted_by_user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
    INDEX `idx_tasks_status` (`status`),
    INDEX `idx_tasks_job_type` (`job_type`),
    INDEX `idx_tasks_submitted_by` (`submitted_by_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: audit_logs
-- Purpose: A permanent, immutable record of significant actions.
-- -----------------------------------------------------------------
CREATE TABLE `audit_logs` (
    `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
    `university_id` INT NULL,
    `actor_user_id` INT NULL,
    `action` VARCHAR(100) NOT NULL,
    `target_entity` VARCHAR(100) NULL,
    `target_id` INT NULL,
    `details` JSON,
    `ip_address` VARCHAR(45) NOT NULL,
    `timestamp` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT `fk_audit_university_id` FOREIGN KEY (`university_id`) REFERENCES `universities` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_audit_actor_user_id` FOREIGN KEY (`actor_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
    INDEX `idx_audit_action` (`action`),
    INDEX `idx_audit_target` (`target_entity`, `target_id`),
    INDEX `idx_audit_actor` (`actor_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: notifications
-- Purpose: Manages notifications sent to users and platform admins.
-- -----------------------------------------------------------------
CREATE TABLE `notifications` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `university_id` INT NULL COMMENT 'NULL for platform-level notifications to Platform Admins.',
    `recipient_id` INT NOT NULL,
    `recipient_type` VARCHAR(50) NOT NULL COMMENT 'e.g., ''User'', ''SuperAdmin''',
    `actor_id` INT NULL,
    `actor_type` VARCHAR(50) NULL COMMENT 'e.g., ''User'', ''SuperAdmin'', ''System''',
    `action_type` VARCHAR(100) NOT NULL COMMENT 'e.g., IMPORT_COMPLETE',
    `content` TEXT NOT NULL,
    `delivery_methods` JSON NOT NULL COMMENT 'e.g., [\"IN_APP\", \"EMAIL\"]',
    `metadata` JSON NULL COMMENT 'Optional structured context for notification presentation, target routing, and event dedupe.',
    `status` ENUM('unread', 'read', 'archived') NOT NULL DEFAULT 'unread',
    `read_at` DATETIME NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_notifications_university_id` FOREIGN KEY (`university_id`) REFERENCES `universities` (`id`) ON DELETE CASCADE,
    INDEX `idx_notifications_recipient` (`recipient_id`, `recipient_type`),
    INDEX `idx_notifications_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------
-- Table: university_settings
-- Purpose: Stores tenant-specific, configurable key-value settings.
-- -----------------------------------------------------------------
CREATE TABLE `university_settings` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `university_id` INT NOT NULL,
    `setting_name` VARCHAR(100) NOT NULL COMMENT 'e.g., score_weight_quantitative',
    `setting_value` VARCHAR(255) NOT NULL COMMENT 'e.g., 0.60',
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_settings_university_id` FOREIGN KEY (`university_id`) REFERENCES `universities` (`id`) ON DELETE CASCADE,
    UNIQUE KEY `uk_university_setting_name` (`university_id`, `setting_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

```

---
