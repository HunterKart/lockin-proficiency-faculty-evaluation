# Plan: CAPTCHA Rule Matrix and Phased Remediation

**Date**: 2026-02-06  
**Status**: Batches 0-3 implemented (full repository merge-gate still recommended)  
**Primary focus**: Manual university signup + related CAPTCHA surfaces  

## 1) Why this plan exists

QA findings confirmed that CAPTCHA behavior is inconsistent and confusing across signup and registration flows:

1. Manual signup Step 1 (`Verify Invitation`) currently shows CAPTCHA even though Step 4 also uses CAPTCHA.
2. Manual signup Step 4 currently combines copy and behavior for resend + change-email in one shared CAPTCHA area.
3. Some CAPTCHA widgets appear too early (before meaningful user action), making the flow feel noisy.

This plan defines exact rules per action before implementation so future batches are clear, testable, and low risk.

## 2) Scope and constraints

### In scope

- Manual signup routes:
  - `apps/frontend/src/routes/public/signup/verify-invitation.tsx`
  - `apps/frontend/src/routes/public/signup/email-verification.tsx`
  - `apps/backend/app/api/v1/endpoints/public_manual_signup.py`
- Manual university registration route:
  - `apps/frontend/src/routes/public/signup/register-university.tsx`
  - `apps/backend/app/api/v1/endpoints/public_university_registration.py`
- Public password reset route:
  - `apps/frontend/src/routes/public/forgot-password.tsx`
  - `apps/backend/app/api/v1/endpoints/auth/password.py`
- Authenticated profile security routes:
  - `apps/frontend/src/features/profile/EmailChange.tsx`
  - `apps/frontend/src/features/profile/PasswordChangeForm.tsx`
  - `apps/frontend/src/features/profile/PinChange.tsx`
  - `apps/backend/app/api/v1/endpoints/users.py`
  - `apps/backend/app/api/v1/endpoints/auth/password.py`
  - `apps/backend/app/api/v1/endpoints/auth/pin.py`

### Out of scope (Batch 0)

- No code changes to apps/frontend/backend behavior.
- No migration/database changes.
- No copy polishing outside agreed rule wording decisions.

## 3) Approved decisions (from stakeholder clarifications)

1. **Manual signup Step 4 CAPTCHA coverage**
   - CAPTCHA is required for:
     - `Verify Code`
     - `Change email`
   - CAPTCHA is **not required** for:
     - `Resend Code`
   - `Resend Code` must remain protected by existing cooldown/lock policies and clear user-facing countdown/limit messages.

2. **Policy-driven flows render behavior**
   - CAPTCHA should render only when both are true:
     - meaningful user input exists
     - policy requires friction/verification

3. **Backend enforcement**
   - Security checks must be server-enforced for actions that require CAPTCHA.
   - Enforcement should be balanced to avoid unnecessary friction.

## 4) Current-state audit summary (as-is)

## 4.1 Frontend render and submit gating

- `verify-invitation.tsx`
  - CAPTCHA renders whenever `SITE_KEY` exists and app is not in test mode.
  - Submit is blocked until both access code and CAPTCHA token exist.
- `email-verification.tsx`
  - Resume card has its own CAPTCHA token/state.
  - Main Step 4 area uses one shared CAPTCHA/token for resend + change-email actions.
  - Current copy says: _“Complete the verification challenge to resend or change your email.”_
  - `Verify Code` action currently does not consume CAPTCHA token.
- `register-university.tsx`
  - CAPTCHA is always visible in Step 3 review section (if enabled).
  - Submit button disable state is tied to CAPTCHA token, not explicit terms checkbox state.
- `forgot-password.tsx`
  - Standard flow: CAPTCHA depends on policy hints.
  - Manual-signup pending flow: CAPTCHA is always shown when Turnstile is available.
- `EmailChange.tsx`, `PasswordChangeForm.tsx`, `PinChange.tsx`
  - CAPTCHA displays only when policy returns `verification.required=true` and not passed.

## 4.2 Backend enforcement

- `public_manual_signup.py`
  - CAPTCHA currently required for:
    - `/access-code/verify`
    - `/pending/resume`
    - `/password/reset/request`
    - `/otp/resend`
    - `/email/change`
  - CAPTCHA is **not** required for:
    - `/otp/verify`
- `public_university_registration.py`
  - CAPTCHA is required for `/public/university-registration` when Turnstile is enabled.
- Auth/profile endpoints (`auth/password.py`, `auth/pin.py`, `users.py`)
  - CAPTCHA is enforced via policy services only when policy requires verification/friction.

## 4.3 Current test coupling

- Backend:
  - `apps/backend/tests/integration/public/test_manual_signup_turnstile.py` currently asserts CAPTCHA is required on:
    - access-code verify
    - pending resume
    - pending password reset request
    - resend
    - change email
- Frontend:
  - CAPTCHA behavior appears in tests around:
    - `apps/frontend/src/test/register-university.test.tsx`
    - `apps/frontend/src/test/forgot-password*.test.tsx`
    - manual signup flow tests (mostly in test mode where CAPTCHA is hidden)

## 5) Target action matrix (to-be)

| Surface | Action | Current behavior | Target behavior |
| --- | --- | --- | --- |
| Manual signup Step 1 | Verify access code | CAPTCHA required (UI + backend) | Remove CAPTCHA requirement from UI and backend for this action. |
| Manual signup Step 4 | Verify OTP code | No CAPTCHA enforcement | Require CAPTCHA for verification (UI + backend) once user has 6-digit code input. |
| Manual signup Step 4 | Resend OTP | CAPTCHA required (UI + backend) | Remove CAPTCHA requirement; keep throttle/cooldown/lock + visible countdown and lock messaging. |
| Manual signup Step 4 | Change email | CAPTCHA required, but shares main-page token/copy | Keep CAPTCHA required; move display and wording into change-email modal context only. |
| Manual signup Step 4 resume | Resume pending signup | CAPTCHA required | Keep CAPTCHA required (security-sensitive credential action). |
| Manual signup pending password reset request | Send reset request | CAPTCHA required | Keep CAPTCHA required; render only after meaningful identifier input. |
| Public university registration | Submit registration | CAPTCHA visible early in review step | Delay CAPTCHA render until submission prerequisites are meaningfully satisfied (including required confirmations). |
| Forgot password (policy-driven) | Request reset | CAPTCHA shown when policy requires | Keep policy-driven behavior; render only with meaningful input + friction/verification requirement. |
| Profile email change | Initiate email change | Policy-driven CAPTCHA | Keep policy-driven behavior; ensure render is tied to meaningful input + policy friction. |
| Profile password change | Change password | Policy-driven CAPTCHA | Keep policy-driven behavior; ensure render is tied to meaningful input + policy friction. |
| Profile PIN change | Change PIN | Policy-driven CAPTCHA | Keep policy-driven behavior; ensure render is tied to meaningful input + policy friction. |

## 6) Implementation batches (forward plan)

### Batch 1 - Manual signup core rule corrections

**Goal**: Align manual signup with approved CAPTCHA action rules.
**Execution status**: Completed on 2026-02-06.

**Planned changes**

- Remove Step 1 CAPTCHA from:
  - `apps/frontend/src/routes/public/signup/verify-invitation.tsx`
  - `apps/backend/app/api/v1/endpoints/public_manual_signup.py` (`/access-code/verify`)
- Split Step 4 CAPTCHA responsibilities in:
  - `apps/frontend/src/routes/public/signup/email-verification.tsx`
  - Add verify-specific CAPTCHA/token path.
  - Keep change-email CAPTCHA only inside modal context.
  - Remove resend dependency on CAPTCHA token.
- Enforce server-side CAPTCHA on OTP verify action:
  - `apps/backend/app/schemas/manual_signup.py` (`OtpVerifyRequest`)
  - `apps/backend/app/api/v1/endpoints/public_manual_signup.py` (`/otp/verify`)
- Remove server-side CAPTCHA enforcement from resend action:
  - `apps/backend/app/api/v1/endpoints/public_manual_signup.py` (`/otp/resend`)

**Done when**

- Step 1 no longer requests CAPTCHA.
- Step 4 default CTA (`Verify Code`) requires CAPTCHA.
- Resend works without CAPTCHA, with cooldown/lock messaging still active.
- Change-email CAPTCHA is modal-scoped and clearly worded.

### Batch 2 - Early-render cleanup for public forms

**Goal**: Prevent CAPTCHA from appearing before meaningful interaction on public form surfaces.
**Execution status**: Completed on 2026-02-06.

**Planned changes**

- `apps/frontend/src/routes/public/signup/register-university.tsx`
  - Gate CAPTCHA render on meaningful Step 3 readiness, including required confirmations.
  - Align submit enabled/disabled behavior with visible prerequisites.
- `apps/frontend/src/routes/public/forgot-password.tsx`
  - For manual-signup pending flow, render CAPTCHA only after meaningful identifier input.
  - Preserve existing backend-enforced security behavior.

**Done when**

- CAPTCHA no longer appears immediately on these surfaces without user progress.
- Submission affordances do not suggest readiness earlier than intended.

### Batch 3 - Policy-driven consistency pass (profile + shared patterns)

**Goal**: Standardize CAPTCHA trigger semantics in policy-driven authenticated flows.
**Execution status**: Completed on 2026-02-06.

**Planned changes**

- `apps/frontend/src/features/profile/EmailChange.tsx`
- `apps/frontend/src/features/profile/PasswordChangeForm.tsx`
- `apps/frontend/src/features/profile/PinChange.tsx`

Potentially extract a small shared helper for:
- meaningful-input checks
- friction-required gating logic

**Done when**

- All policy-driven flows follow one consistent rule: meaningful input + policy friction requirement.
- No regression in policy-based backend acceptance responses.

## 7) Validation plan

### Backend tests to update/add

- Update `apps/backend/tests/integration/public/test_manual_signup_turnstile.py`:
  - remove expectation that Step 1 verify requires CAPTCHA
  - add expectation that OTP verify now requires CAPTCHA
  - remove expectation that resend requires CAPTCHA
  - keep expectations for resume, pending reset request, change-email (unless later changed by decision)
- Run targeted suites:
  - `apps/backend/tests/integration/public/test_manual_signup_turnstile.py`
  - `apps/backend/tests/integration/public/test_manual_signup_throttling.py`
  - `apps/backend/tests/integration/public/test_manual_signup.py`
  - auth/profile policy tests as needed

### Frontend tests to update/add

- Add/adjust tests for:
  - Step 4 copy and modal-scoped CAPTCHA messaging in `email-verification.tsx`
  - resend behavior without CAPTCHA dependency
  - delayed CAPTCHA render in `register-university.tsx`
  - delayed/manual flow render behavior in `forgot-password.tsx`
- Use existing MSW + Vitest patterns under `apps/frontend/src/test`.

### Ready-to-merge gate (implementation batches)

- `make fmt`
- `make ci`
- `cd apps/frontend && npm run build`

### Validation run status (2026-02-06)

- Completed:
  - `cd apps/backend && ruff check app/api/v1/endpoints/public_manual_signup.py app/schemas/manual_signup.py tests/integration/public/test_manual_signup.py tests/integration/public/test_manual_signup_turnstile.py`
  - `cd apps/backend && pytest tests/integration/public/test_manual_signup.py tests/integration/public/test_manual_signup_turnstile.py -q`
  - `cd apps/frontend && npm run typecheck`
  - `cd apps/frontend && npx eslint src/routes/public/signup/verify-invitation.tsx src/routes/public/signup/email-verification.tsx src/routes/public/forgot-password.tsx src/routes/public/signup/register-university.tsx src/features/profile/EmailChange.tsx src/features/profile/PasswordChangeForm.tsx src/features/profile/PinChange.tsx src/api/manual-signup.ts`
  - `cd apps/frontend && npm test -- --run src/test/signup-university-flow.test.tsx src/test/register-university.test.tsx src/test/forgot-password.test.tsx`
- Pending (recommended before merge):
  - Full repository gate: `make fmt` -> `make ci` -> `cd apps/frontend && npm run build`

## 8) Risks and mitigation

1. **Risk**: UI and backend drift on which actions require CAPTCHA.  
   **Mitigation**: Keep this action matrix as source of truth; map every action to both UI and endpoint changes in PR checklist.

2. **Risk**: Over-hardening causes UX friction.  
   **Mitigation**: Restrict CAPTCHA to approved high-risk actions; use throttling for resend-only behavior.

3. **Risk**: Incomplete regression coverage for policy-driven flows.  
   **Mitigation**: Update both integration and frontend tests per surface before final merge gate.

## 9) Batch 0 completion checklist

- [x] Inventory all CAPTCHA touchpoints (frontend + backend + tests).
- [x] Map current behavior per action (render, submit gate, token payload, enforcement).
- [x] Record approved decisions from stakeholder clarifications.
- [x] Define target action matrix (current vs target).
- [x] Define phased delivery path (Batch 1–3).
- [x] Define validation/test impact plan.

## 10) Follow-up: Resend OTP UX + latency reduction

**Goal**: Make Step 4 resend interactions feel smooth (no page-refresh impression) and reduce perceived wait time.
**Execution status**: Completed on 2026-02-06.

### Implemented changes

- `apps/frontend/src/routes/public/signup/email-verification.tsx`
  - Added explicit resend success feedback: “We sent a new verification code. The previous code is now invalid.”
  - Stopped clearing OTP input immediately after resend to avoid jarring visual reset.
  - Kept resend cooldown/lock messaging and disabled states intact.
  - Added timed auto-clear for transient success message.
- `apps/backend/app/services/auth/manual_signup.py`
  - Refactored resend flow to persist OTP/cooldown state first, then return response payload plus queued email context.
- `apps/backend/app/api/v1/endpoints/public_manual_signup.py`
  - Added FastAPI `BackgroundTasks` dispatch for manual-signup resend OTP email delivery so the endpoint response is not blocked by mail send latency.
  - Preserved rate limits, cooldowns, lock behavior, and payload shape.
- `apps/frontend/src/test/signup-university-flow.throttling.test.tsx`
  - Added assertion for resend success feedback and stable OTP input.

### Validation status

- Completed:
  - `cd apps/frontend && npm run test -- --run src/test/signup-university-flow.throttling.test.tsx src/test/signup-university-flow.test.tsx src/test/manual-signup-captcha-rules.test.ts`
  - `cd apps/frontend && npm run typecheck`
  - `cd apps/frontend && npx eslint src/routes/public/signup/email-verification.tsx src/test/signup-university-flow.throttling.test.tsx src/lib/manual-signup/captcha-rules.ts src/test/manual-signup-captcha-rules.test.ts`
  - `cd apps/backend && ruff check app/api/v1/endpoints/public_manual_signup.py app/services/auth/manual_signup.py`
  - `cd apps/backend && pytest tests/integration/public/test_manual_signup.py tests/integration/public/test_manual_signup_turnstile.py -q`
  - `make fmt-check`

## 10) Change log

- 2026-02-06: Initial Batch 0 de-risk document created with approved clarifications and phased rollout.
- 2026-02-06: Implemented Batch 1-3 updates across manual signup, university registration, forgot-password, and profile security flows; updated apps/backend/frontend tests for new CAPTCHA enforcement rules.
