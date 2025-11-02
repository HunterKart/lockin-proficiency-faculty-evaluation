# 2025-10-31 — Auth token TTL updates and email-change password verification

## Summary
- **Forgot-password TTL reduced to 30 minutes**
- **Email-change verification TTL set to 60 minutes**
- **Email-change initiation now requires current_password**, verified on backend
- **Tests updated** to reflect new API contract and TTLs
- **All checks green** (format, lint, typecheck, tests) and frontend build successful
- **Committed and pushed** on branch `004-auth-shell-foundation`

## Changes
- **Backend: token expiries**
  - Forgot password token lifetime: `60m → 30m`
    - File: `backend/app/services/auth/user_manager.py`
    - Also aligned email copy to say “30 minutes”
      - File: `backend/app/services/auth/email.py`
  - Email-change token lifetime: `24h → 60m`
    - File: `backend/app/api/v1/endpoints/users.py`

- **Backend: email-change password verification**
  - `POST /api/v1/users/me/email/change-initiate` now requires `current_password`
  - Verifies via `UserManager.password_helper.verify_and_update(...)`; upgrades hash if needed
  - Error on mismatch: `400 EMAIL_CHANGE_PASSWORD_INVALID`
  - Files:
    - `backend/app/api/v1/endpoints/users.py`

- **Tests**
  - Added `current_password` to email-change initiate requests in tests
  - Files:
    - `backend/tests/integration/users/test_email_change.py`
    - `backend/tests/test_users_profile.py`

## Verification
- **Formatting**: `make fmt` ✓
- **CI (lint, typecheck, tests)**: `make ci` ✓ (all tests pass)
- **Frontend build**: `npm run build` ✓

## Commit
- **Message**: `feat(profile-auth): tighten password workflows and token security`
- **Branch**: `004-auth-shell-foundation`
- **Head**: `0659c88` (pushed to origin)
