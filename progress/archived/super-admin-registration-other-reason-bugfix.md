# Super Admin “Other” Decision Reason Bugfix

**Date:** 2025-11-05  
**Scope:** `005-super-admin-university-registration`

## Issue

- Approving with the “Other (document in note)” reason always failed with `INVALID_REASON`.
- Notes labeled “Optional” created confusion because the action button stayed disabled without feedback.
- Error toasts only said “Please try again,” hiding actionable server messages (e.g., `NOTE_REQUIRED`).

## Root Cause

- Backend reason lookups keyed only by `code`, so the rejection “other” definition overwrote the approval version.  
  `_ensure_reason()` consequently rejected approval `reasonCode=other`.
- The frontend suppressed server messaging and didn’t visually mark the note fields as required when “Other” was chosen.

## Fix

1. Scope backend reason validation to the requested category to allow duplicate codes safely.  
   File: `backend/app/services/registration/triage.py`
2. Add regression coverage for approving/rejecting with `reasonCode=other` (including NOTE_REQUIRED guards).  
   File: `backend/tests/integration/super_admin/test_registration_requests.py`
3. Surface API error messages + logger events in the request detail modal and annotate “Additional notes” labels when required.  
   File: `frontend/src/features/super-admin/registration/request-detail-modal.tsx`
4. Extend Vitest/MSW suites to cover “Other” approval/rejection UX (button disabled until note present, payload validation).  
   File: `frontend/src/test/features/super-admin/registration.requests.test.tsx`

## Tests

- `make ci`
