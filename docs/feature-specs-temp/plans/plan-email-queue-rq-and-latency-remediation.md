# Plan: Email Queue (RQ) and Latency Remediation

**Date**: 2026-02-06  
**Status**: Ready for implementation in next session (not started)  
**Primary focus**: Remove 5-10s user-visible waits on email-triggering flows by moving email dispatch off the request path.

## 1) Locked decisions (approved)

1. Use queued send for all email-based flows, including authenticated email change.
2. Use Redis Queue (RQ worker) as the primary dispatch mechanism (not only FastAPI `BackgroundTasks`).
3. Keep SMTP tunables configurable with parity across dev/staging/prod, but treat tunables as secondary optimization.
4. Ensure UI/UX always informs users clearly that email is being sent/queued and what to do if email is delayed.

## 2) Investigation summary (why latency happens)

The main delay is backend request blocking on SMTP send work:

- Current email sender calls use `await mail.send_message(...)` in request flow.
- `fastapi-mail` opens a connection per send (`connect` + optional `login` + `send_message` + `quit`), which adds network/TLS overhead on every request.
- Some critical endpoints still send synchronously before returning success/next step.

Observed high-impact blocking call sites:

- `backend/app/services/auth/user_manager.py`: forgot-password hook awaits reset email send.
- `backend/app/services/auth/manual_signup.py`: pending reset request, resume OTP issuance, create-account OTP issuance, and change-email OTP issuance await email send.
- `backend/app/api/v1/endpoints/users.py`: authenticated email change send is synchronous and currently fails request on delivery error.
- `backend/app/services/registration/email.py`: confirmation/approval/rejection sends are synchronous.

Support context:

- RQ worker already exists in infra (`infra/docker-compose.dev.yml`, `infra/docker-compose.yml`).
- Dependency present (`rq==2.6.0` in backend requirements files).

## 3) Scope

### In scope

- Backend queue-based email dispatch for all auth/manual-signup/registration flows.
- UI messaging updates for queued email behavior in affected frontend flows.
- Config additions for SMTP timeout/local hostname with env parity.
- Tests and validation updates for async/queued semantics.

### Out of scope

- Email provider migration.
- Deliverability-level work (SPF/DKIM/DMARC tuning).
- Full observability platform rollout (only targeted logs/metrics fields needed for this feature).

## 4) Implementation phases (next session)

### Phase A - Queue foundation

Goal: introduce a single reusable email enqueue path.

Planned changes:

- Add queue service/helpers:
  - `backend/app/services/queue/` (new module for Redis connection + queue access).
  - Define enqueue wrapper with consistent job metadata (`request_id`, flow name, recipient hash, retry count).
- Add worker job module:
  - `backend/app/jobs/email_dispatch.py` (or equivalent).
  - Job functions for reset, manual signup OTP, email change verification, registration confirmation/approval/rejection.
- Ensure sender logic is callable inside worker context without request object dependencies.

Done when:

- API layer can enqueue a job and return immediately.
- Worker can process jobs and send actual email.

### Phase B - Migrate blocking flows to queued dispatch

Goal: remove synchronous SMTP waits from request/response paths.

Planned backend targets:

- `backend/app/services/auth/user_manager.py`
  - forgot password flow should enqueue reset email job instead of awaiting direct send.
- `backend/app/services/auth/manual_signup.py`
  - create-account OTP, resume/issue OTP, pending reset request, change-email OTP, resend OTP should enqueue jobs.
- `backend/app/api/v1/endpoints/users.py`
  - authenticated email change should enqueue verification email job and return accepted response.
  - update failure handling logic to reflect queue submission failures instead of SMTP failures.
- `backend/app/services/registration/email.py` + registration workflow call sites
  - move confirmation/approval/rejection sends to queued jobs.

Done when:

- No user-facing flow blocks on direct SMTP send.
- Endpoints respond fast after state commit + enqueue.

### Phase C - UI/UX alignment for queued behavior

Goal: preserve trust and clarity while asynchronous delivery happens.

Planned frontend targets:

- Manual signup Step 3/4 and resend surfaces:
  - `frontend/src/routes/public/signup/set-password.tsx`
  - `frontend/src/routes/public/signup/email-verification.tsx`
- Forgot/reset flows:
  - `frontend/src/routes/public/forgot-password.tsx`
  - `frontend/src/routes/public/reset-password.tsx` (if messaging adjustments needed)
- Authenticated email change:
  - `frontend/src/features/profile/EmailChange.tsx`
- University registration notifications/confirmation UX where relevant.

Message guidelines:

- Immediate success state: request accepted / email queued or sent.
- Add clear fallback text: check spam folder, wait briefly, use resend where available.
- Avoid wording that implies guaranteed immediate inbox delivery.

Done when:

- Flows feel immediate and consistent.
- Users have explicit guidance when email arrival is delayed.

### Phase D - Config parity and secondary tunables

Goal: add tunables for safer environment-level optimization.

Planned changes:

- Extend config in `backend/app/core/config.py` with:
  - mail timeout setting
  - optional local hostname setting
- Wire into `backend/app/services/auth/email.py` connection config.
- Propagate env examples across dev/staging/prod docs/config templates:
  - `infra/dokploy-env-strat/environment.staging.env.example`
  - `infra/dokploy-env-strat/environment.production.env.example`
  - backend/local env examples if present.

Done when:

- Same keys available in all environments.
- Defaults are sensible and non-breaking.

### Phase E - Validation and safety checks

Goal: verify correctness, speed, and no regression in protections.

Backend validation focus:

- Queue enqueue success/failure handling.
- Rate-limit/cooldown/lockout behavior unchanged.
- Token/state persistence remains correct even if email job fails.

Frontend validation focus:

- Navigation/step progression is immediate after action.
- Correct status messages shown for queued delivery and retries.

Suggested commands:

- `make fmt`
- `make ci`
- `cd frontend && npm run build`

## 5) Risks and mitigations

1. Queue enqueue fails and user thinks email is sent.
   - Mitigation: fail request only on enqueue failure; log `request_id`; show actionable UI message.

2. Worker downtime causes delayed emails.
   - Mitigation: healthcheck/alerts for worker; expose queue depth in ops checklist; retry policy.

3. Behavior drift across multiple flows.
   - Mitigation: one shared enqueue abstraction and one shared UI messaging pattern.

4. Duplicate sends due to retries/idempotency gaps.
   - Mitigation: include stable dedupe identifiers where feasible (token id / verification jti / request id).

## 6) Acceptance criteria

- User-visible wait at submission points is no longer dominated by SMTP (target: response perceived as immediate, typically <1s to next UI step on normal app/network conditions).
- All email-based flows use queued job dispatch rather than direct synchronous SMTP calls.
- Authenticated email change now follows queued semantics with clear UX messaging.
- Existing security controls (rate limits, cooldowns, CAPTCHA rules, lockouts) remain intact.
- Full merge gate passes.

## 7) Next-session execution checklist

- [ ] Implement queue foundation (Phase A).
- [ ] Migrate auth/manual-signup/email-change/registration flows (Phase B).
- [ ] Align UI messages for queued behavior (Phase C).
- [ ] Add SMTP tunable config + env parity updates (Phase D).
- [ ] Run full validation chain and fix only in-scope regressions (Phase E).

## 8) Explicit boundaries for next session

Do now:

- Implement queue-based dispatch for all email-triggering flows covered in this plan.
- Keep user-facing responses immediate and clear while email delivery happens asynchronously.
- Preserve existing security controls (rate limits, lockouts, CAPTCHA policy rules) with no weakening.

Do not do now:

- Do not change email provider or deployment topology.
- Do not expand into broad deliverability operations work beyond minimal in-app messaging and logs.
- Do not mix unrelated refactors into this batch.

## 9) Copy-paste kickoff prompt for the next chat

```text
Continue implementation using docs/feature-specs-temp/plans/plan-email-queue-rq-and-latency-remediation.md as the source of truth.

Implement Phases A-E in order:
1) queue foundation with RQ,
2) migrate all listed blocking email flows to enqueue semantics,
3) align frontend UX messages for queued delivery,
4) add SMTP tunables/env parity as secondary optimization,
5) run full validation gate and report results.

Constraints:
- Keep changes scoped to this plan only.
- Preserve existing security/rate-limit/CAPTCHA protections.
- Do not commit or push unless explicitly asked.
```
