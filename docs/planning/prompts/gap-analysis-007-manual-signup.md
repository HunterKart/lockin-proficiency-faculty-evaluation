# Gap Analysis & Remediation Report: 007-manual-university-signup

**Target Feature**: Manual University User Signup (`specs/007-manual-university-signup`)
**Date**: 2026-01-17
**Status**: Critical Review Complete

## 1. Executive Summary

The specifications for `007-manual-university-signup` are logically sound and aligned with the project's architectural vision. However, a deep investigation of the current codebase reveals **critical gaps between the "assumed" state of the data model and the "actual" state**.

Specifically, the core academic structure models (`Department`, `Program`) do not exist in the code, despite being documented in the schema. Furthermore, the signup flow introduces specific lifecycle risks (the "Zombie User" problem) and concurrency hazards (Access Code race conditions) that are not fully addressed in the implementation plan.

This document serves as a handoff guide for developers or agents to address these gaps before or during the implementation of User Story 1.

---

## 2. Critical Technical Gaps

### A. Missing Core Models (High Impact)
**Observation:**
The specification and `docs/database-schema.md` reference `departments` and `programs` tables.
**Reality:**
Inspection of `apps/backend/app/models/` reveals that **these models do not exist**. `apps/backend/app/models/academic.py` currently contains only `SchoolYear`, `SchoolTerm`, and `Modality`.
**Remediation:**
*   You must implement `Department` and `Program` models from scratch (likely in new files `apps/backend/app/models/department.py` and `apps/backend/app/models/program.py`).
*   These must be created *before* updating the `User` model, as `User` will depend on them for Foreign Keys.

### B. Access Code Race Condition (High Impact)
**Observation:**
The spec implies `RegistrationCode` usage should be limited (e.g., `max_uses=1`). The validation happens at Step 1, but the increment happens at Step 3.
**Risk:**
Between Step 1 and Step 3, multiple users could verify the same "single-use" code. If they submit Step 3 simultaneously, a standard "read-modify-write" approach (`code.current_uses += 1`) will fail to prevent overuse, resulting in more accounts than allowed.
**Remediation:**
*   Implementation Task T032 must use an **atomic database update** query.
*   *Required Logic:* `UPDATE registration_codes SET current_uses = current_uses + 1 WHERE id = :id AND current_uses < max_uses`
*   If the number of affected rows is 0, the transaction must rollback and raise a specific `409 Conflict` (Code Exhausted) error.

### C. The "Zombie User" Lockout (Critical Lifecycle Risk)
**Observation:**
*   Step 3: Creates `User` record (consumes Email/School ID) and increments Access Code usage.
*   Step 4: Verifies Email via OTP.
*   Session: Bound by a `manual_signup_token` cookie (TTL 2 hours).
**Risk:**
If a user completes Step 3 but **abandons Step 4** (or clears cookies/loses session):
1.  **Access Code is burned:** `current_uses` was incremented.
2.  **Identity is taken:** `users` table has the Email and School ID.
3.  **User is bricked:** They cannot resume (cookie lost), cannot start over (Code used), and cannot re-register (ID taken).
**Remediation:**
*   **Short-Term (MVP):** Implement an admin-facing or strict background cleanup policy, OR allow the `create-account` endpoint to "take over" an existing *unverified* user record if the credentials match (requires careful security modeling).
*   **Recommended:** Ensure the "Access Code Consumption" is reversible if the user remains unverified for X hours, or implement a "Resend Verification" flow that does *not* require the lost cookie (e.g., via a "Forgot/Resend Link" triggered by email, similar to password reset).

---

## 3. Schema & Migration Gaps

### A. `User` Model Nullability
**Observation:**
The spec adds `department_id` to `User`.
**Constraint:**
Existing `User` records (Super Admins, Devs) do not have departments.
**Remediation:**
*   The `department_id` column in the database **MUST be Nullable**.
*   The API/Service layer must enforce "Required" status for specific roles (Student, Faculty) during validation, but the database schema itself must remain flexible to support system admins.

### B. Foreign Key Implementation
**Observation:**
`apps/backend/app/models/user.py` currently has placeholder fields:
```python
program_id: Mapped[int | None] = mapped_column(nullable=True, comment='FK...')
```
**Remediation:**
*   These must be converted to real `ForeignKey` constraints pointing to the new `programs.id` and `registration_codes.id` columns.
*   **Order of Operations:**
    1.  Create `departments`, `programs`, `registration_codes` tables (Migrations).
    2.  Alter `users` table to add FK constraints (Migration).

---

## 4. UX & Operational Risks

### A. Admin "Chicken and Egg" Problem
**Observation:**
The University Admin interface for generating codes is Out of Scope.
**Impact:**
Developers will be the "Human API" for generating Access Codes for any new university until that feature is built.
**Remediation:**
*   Ensure the "Seed Migration" (Task T025) is comprehensive. Seed codes for **ALL** roles (Student, Faculty, Dept Head) for at least one test university so manual QA is possible without manual SQL injection.

### B. Conflict Messaging
**Observation:**
Spec FR-012/Decision 9 requires "neutral" error messages (e.g., "Unable to create account") when Email/ID is taken.
**Risk:**
Legitimate users who mistype their email or forget a previous signup will be blocked with no clear instruction on how to fix it.
**Remediation:**
*   Discuss with Product/Security: Consider relaxing this for *Registration* (claiming an ID) versus *Login*. Standard practice often allows "Email already taken" during signup to reduce support burden.

---

## 5. Actionable Checklist for Remediation

Use this checklist to augment the existing `tasks.md`:

- [ ] **Model Implementation**: Create `apps/backend/app/models/department.py` and `apps/backend/app/models/program.py`.
- [ ] **Model Implementation**: Create `apps/backend/app/models/registration_code.py`.
- [ ] **Migration Safety**: Ensure `User.department_id` is nullable in the schema.
- [ ] **Migration Order**: Ensure migrations create new tables *before* adding FKs to `users`.
- [ ] **Concurrency**: Implement atomic increment for `RegistrationCode` usage in `manual_signup.py`.
- [ ] **Seeding**: Expand T025 to seed codes for *all* eligible roles.
- [ ] **Lifecycle**: Acknowledge the "Zombie User" risk; ensure `make clean` or similar dev tools can reset this state for local testing.
