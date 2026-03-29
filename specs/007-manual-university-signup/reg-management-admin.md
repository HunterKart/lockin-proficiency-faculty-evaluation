# Registration Management (University Admin) — Access Codes (Backend Sync)

This document is a backend-sync reference for the **University Admin → Registration Management → Access Codes** frontend UI.

Scope

- Frontend is implemented with **mock data only** (no API calls yet).
- Backend should use this as a guide for:
  - data fields needed by the UI
  - state transitions
  - audit log rules (strict)

Primary frontend implementation

- `apps/frontend/src/features/university-admin/registration/access-codes/AccessCodesPage.tsx`

---

## 0) Update policy (living doc)

This file is the **living backend-sync reference** for all University Admin → Registration Management → Access Codes UI work.

Rules

- When the Access Codes UI changes (new modals, actions, fields, validations, status rules, audit log scope), update this document.
- If a change affects data shape or API behavior, update **Section 4 (Data model)** and **Section 5 (Proposed endpoints)**.

Change log (template)

- Date:
- Change:
- UI impact:
- Data/API impact:

Recent changes

- 2026-01-25: Added “Edit Code Usage” modal (opened from Access Code Details → Edit Limits).
- 2026-01-25: Added “Extend Expiration Date” modal (opened from Access Code Details → Extend Expiry).

## 1) Screens / UI flows

### 1.1 Access Codes list page

Route context

- University Admin → Registration Management → Access Codes

UI elements

- Summary cards
  - Active Codes
  - Used Codes
  - Expired Codes
  - Total Generated

- Filters
  - Search (searches code text; UI currently also searches masked representation)
  - Role filter (All / Student / Faculty / Department Head)
  - Status filter (All / Active / Used / Expired / Inactive)

- Table columns
  - Code (masked in table)
  - Role
  - Status
  - Usage (current / limit)
  - Expiration (date or “No expiry”)
  - Minimal chevron indicator (row opens details)

Row interaction

- Clicking anywhere on a table row opens **Access Code Details** modal (this is the “View” action).
- Rows are keyboard focusable; pressing Enter/Space opens details.
- Exception: clicking the reveal (eye) button in the Access Code cell does not open the details modal.

Important

- There is no row-level Copy/Deactivate action on the list; those actions live inside Access Code Details.

### 1.2 Generate Access Code (3 steps)

Trigger

- “Generate Access Code” button on the list page.

Step 1: Configuration

- Choose role (Student / Faculty / Department Head)
- Code mode
  - Auto-generate (preview shown)
  - Custom code input
- Usage limit (number)
- Expiry
  - Toggle enable/disable
  - Expiration date picker
- Active status toggle

Step 2: Review Configuration

- Review role, code preview, usage limit, expiry, and initial status
- “Generate Code” proceeds to Step 3

Step 3: Code Successfully Generated (success state)

- Centered success card with:
  - title + subtitle
  - “SECURE CODE” block showing the full code
  - “Active” badge
  - copy icon
  - optional “Expires in 24 hours” pill (only shown if expiry was enabled)
  - actions:
    - Copy Code (primary)
    - Generate Another (resets to Step 1)
    - Back to Registration Management (returns to list)

Important

- This is **success only**. Failure is handled separately.

---

## 2) Access Code Details modal

How it opens

- From list table row → 3-dot menu → “View”.

Layout

- Centered modal.
- Access Code Details card on the left.
- Audit Log is a **separate panel** (separate card) that appears only after clicking “View Audit Log”.

### 2.1 Secure Access Code section

- Label: “Secure Access Code”
- Code is **masked by default** (UI uses `•••• •••• •••• ••••`)
- Eye icon toggles masked/revealed
- Copy button copies full code and shows toast

Important

- Revealing or copying MUST NOT create audit log entries.

### 2.2 Configuration section (read-only)

Fields displayed

- Assigned Role
- Created By
- Date Created
- Expiry Date

### 2.3 Usage Statistics

- Label: “Usage Statistics”
- Subtitle: “Redemptions tracked in real-time”
- Progress bar + numeric text
  - “X utilized”
  - “Y remaining”

### 2.4 Actions (bottom)

Buttons

- Edit Limits
- Extend Expiry
- Deactivate Code (destructive)

#### 2.4.1 Edit Limits → “Edit Code Usage” modal

Opens

- From Access Code Details modal → click “Edit Limits”

Modal

- Title: “Edit Code Usage”
- Subtitle: “Set the maximum number of times this code can be used.”
- Close actions: X button (top-right) or Cancel

Body

- Current usage summary card (read-only)
  - “Current code usage”
  - value shown as “{usesCurrent} uses”
- New Usage Limit
  - number-only input
- Unlimited uses
  - toggle that disables the New Usage Limit input when ON

Save behavior (frontend-only)

- Save Changes shows a success toast (e.g., “Changes saved”) and closes the modal.
- Conceptually this is a “Code Updated” lifecycle event, but the frontend does **not** write audit logs.

#### 2.4.2 Extend Expiry → “Extend Expiration Date” modal

Opens

- From Access Code Details modal → click “Extend Expiry”

Modal

- Title: “Extend Expiration Date”
- Close actions: X button (top-right) or Cancel

Body

- Current expiry summary card (read-only)
  - calendar-style date badge (month/day)
  - label: “CURRENT EXPIRY”
  - value: long date (e.g., “December 31, 2024”)
- New Expiration Date
  - date input field (editable)
  - calendar icon on the left
  - clicking the calendar icon opens a pop-out calendar; selecting a date fills the input
  - when “No Expiry” is selected, the calendar trigger is disabled
- Quick Select
  - “+ 30 Days” (adds 30 days from current expiry)
  - “+ 90 Days” (adds 90 days from current expiry)
  - “No Expiry” (sets no-expiry state)
- Informational notice (non-dismissible)
  - “Extending the expiry date will grant users additional time to redeem this access code. All usage limits will remain the same.”

Save behavior (frontend-only)

- Confirm Extension shows a success toast (e.g., “Expiry updated”) and closes the modal.
- Conceptually this is a “Code Updated” lifecycle event, but the frontend does **not** write audit logs.

Rules

- Deactivate is disabled unless code status is `Active`.
- No reactivation option.

### 2.5 View Audit Log progressive reveal

Trigger

- “View Audit Log” link inside Access Code Details.

Behavior

- Shows the Audit Log panel **without navigation**.
- Access Code Details remains visible.
- Audit Log panel has its own Close (X) and can be dismissed independently.

---

## 3) Audit Log — strict event scope

Audit logs MUST ONLY contain these categories:

1) Access Code lifecycle events

- Code Created
- Code Updated (limits, expiry, status)
- Code Deactivated
- Code Expired
- Code reached Max Usage

2) User registrations

- User registered using this access code

Explicitly NOT logged

- code reveal (eye icon)
- code copy
- viewing audit log
- email sent
- exports

If the data is not present, the UI should not imply it exists.

---

## 4) Data model (what UI needs)

### 4.1 Access code list item (UI shape)

The frontend currently uses:

- `id: string`
- `code: string` (full code)
- `role: 'Student' | 'Faculty' | 'Department Head'`
- `status: 'Active' | 'Used' | 'Expired' | 'Inactive'`
- `createdBy: string`
- `usesCurrent: number`
- `usesLimit: number`
- `expiresAt: string | null` (display-ready string, or null)
- `createdAt: string` (display-ready string)

Backend suggestion

- Backend can return ISO datetimes and let frontend format, but the UI currently assumes preformatted strings.
- If returning ISO, frontend should be updated later.

### 4.2 Audit log entry (UI shape)

- `id: string`
- `title: string`
- `description: string`
- `timestamp: string` (display-ready)
- `actor: 'System' | 'Admin' | 'User'`

---

## 5) Proposed endpoints (for alignment)

These are *suggestions* only to help apps/backend/frontend line up; final API design can differ.

- `GET /api/v1/university-admin/registration/access-codes`
  - list + filters + paging

- `POST /api/v1/university-admin/registration/access-codes`
  - create code (generate)
  - returns created code (full `code` value) for Step 3 success screen

- `GET /api/v1/university-admin/registration/access-codes/{id}`
  - details (includes createdBy, usage, expiry)

- `POST /api/v1/university-admin/registration/access-codes/{id}/deactivate`

- `PATCH /api/v1/university-admin/registration/access-codes/{id}`
  - edit limits / extend expiry

- `GET /api/v1/university-admin/registration/access-codes/{id}/audit-log`

---

## 6) Non-functional requirements observed by UI

- Copy actions should respond quickly and show toast feedback.
- Audit log should be view-only.
- Avoid returning sensitive internal data that should not be exposed to admins.
