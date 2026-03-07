# Plan: Email Queue (RQ), Latency Remediation, and Pending-Signup Lifecycle Fixes

**Date**: 2026-02-06  
**Status**: Implemented and validated in local environment (2026-02-06)  
**Primary focus**: Remove 5-10s user-visible waits on email-triggering flows and fix manual-signup orphan/usage-accounting flaws.

## 1) Locked decisions (approved)

1. Use queued send for all email-based flows, including authenticated email change.
2. Use Redis Queue (RQ worker) as the primary dispatch mechanism (not only FastAPI `BackgroundTasks`).
3. Use a dedicated `email` queue (worker listens to both `email` and `default`).
4. For authenticated email change: if enqueue fails, cancel the pending verification record and return a user-safe error.
5. Keep SMTP tunables configurable with parity across dev/staging/prod, but treat tunables as secondary optimization.
6. Ensure UI/UX always informs users clearly that email is being sent/queued and what to do if email is delayed.

## 2) Closed decision (clarified scope)

This decision applies to **university registration decision emails only** (`approve`/`reject` notifications in super-admin workflows), not to manual user signup.

- Resolved behavior: **do not block approval/rejection** when enqueue of notification email fails; persist business decision, log/audit enqueue failure, and allow retry/resend path.

## 3) Investigation summary (why latency and related issues happen)

Primary latency cause: backend request path blocks on SMTP send (`await mail.send_message(...)`).

Observed blocking call sites:

- `apps/backend/app/services/auth/user_manager.py` forgot-password hook.
- `apps/backend/app/services/auth/manual_signup.py` create-account OTP, resume OTP issuance, pending reset request, change-email OTP.
- `apps/backend/app/api/v1/endpoints/public_manual_signup.py` OTP resend currently uses FastAPI `BackgroundTasks` (same app process, not queue worker).
- `apps/backend/app/api/v1/endpoints/users.py` authenticated email change initiates synchronous send and rolls back on send error.
- `apps/backend/app/services/registration/intake.py` registration confirmation email.
- `apps/backend/app/services/registration/triage.py` approval/rejection emails.

Additional severe issue confirmed in manual signup lifecycle:

- `create_account` increments `registration_codes.current_uses` and creates `users` row (`status=unverified`) before OTP verification.
- If user abandons flow and later re-enters from earlier steps, conflicts can occur against existing pending data.
- There is no explicit lifecycle cleanup/reclaim path for stale pending signups, so access-code usage can remain consumed indefinitely.

Support context:

- RQ worker service already exists in infra (`infra/docker-compose.dev.yml`, `infra/docker-compose.yml`).
- Dependency present (`rq==2.6.0`).
- `fastapi-mail` in this repo supports `TIMEOUT` and `LOCAL_HOSTNAME` settings via `ConnectionConfig`.

## 4) Scope

### In scope

- Backend queue-based email dispatch for auth/manual-signup/registration flows.
- Dedicated `email` queue wiring and worker command updates.
- Queue-aware failure semantics (including email-change rollback on enqueue failure).
- Manual-signup pending-account lifecycle hardening:
  - remove dead-end conflicts from abandoned signups,
  - reclaim access-code usage for stale abandoned pending signups,
  - preserve legitimate resume behavior.
- UI messaging updates for queued email behavior in affected frontend flows.
- Config additions for SMTP timeout/local hostname and queue defaults with env parity.
- Tests and validation updates for async/queued semantics and pending-signup lifecycle fixes.

### Out of scope

- Email provider migration.
- Deliverability-level work (SPF/DKIM/DMARC tuning).
- Broad observability platform rollout.
- Unrelated auth or role-management refactors.

## 5) Implementation phases

### Phase A - Queue foundation

Goal: introduce a single reusable enqueue path for email jobs.

Planned changes:

- Add queue service/helpers in `apps/backend/app/services/queue/`:
  - cached Redis connection,
  - named queue access (`email`, `default`),
  - enqueue wrapper with consistent metadata (`request_id`, flow name, recipient hash, dedupe key where available).
- Add worker job module `apps/backend/app/jobs/email_dispatch.py`:
  - job callables for reset, manual-signup OTP, email-change verification, registration confirmation/approval/rejection.
- Configure retry/timeouts/TTLs with explicit defaults.
- Ensure all job callables are import-path safe for RQ workers.

Done when:

- API/service layer can enqueue email jobs and return without SMTP wait.
- Worker can process queued jobs in `email` queue.

### Phase B - Migrate blocking email flows

Goal: remove synchronous SMTP waits from request/response paths.

Planned backend targets:

- `apps/backend/app/services/auth/user_manager.py` forgot-password send -> enqueue.
- `apps/backend/app/services/auth/manual_signup.py` create-account OTP, resume/issue OTP, pending reset request, change-email OTP -> enqueue.
- `apps/backend/app/api/v1/endpoints/public_manual_signup.py` resend OTP -> enqueue (replace `BackgroundTasks` path).
- `apps/backend/app/api/v1/endpoints/users.py` email-change initiate -> enqueue and preserve rollback on enqueue failure.
- `apps/backend/app/services/registration/intake.py` + `apps/backend/app/services/registration/triage.py` registration emails -> enqueue.

Done when:

- No user-facing email flow blocks on direct SMTP send.
- Email-change initiation still guarantees no dangling pending token when enqueue fails.

### Phase C - Manual-signup pending lifecycle and access-code accounting fix

Goal: prevent abandoned pending users from causing dead-end conflicts and leaked access-code usage.

Planned changes:

- Add pending-signup lifecycle policy (new service module under `apps/backend/app/services/auth/`):
  - define stale-abandon threshold,
  - detect stale pending user (`status=unverified`, inactive, unresolved OTP state).
- Update create-account/resume behavior:
  - if matching pending account already exists and is still recoverable, resume/update it instead of hard conflict,
  - avoid double-consuming access code for the same pending identity.
- Add reclaim path for stale abandoned pending users:
  - delete/close stale pending account artifacts safely,
  - decrement `registration_codes.current_uses` with floor protection and lock-safe update,
  - preserve active/verified users and valid in-progress pending accounts.
- Add audit events for reclaim actions and abnormal states.

Done when:

- Re-entering manual signup after abandonment no longer dead-ends in conflict for valid recoverable cases.
- Access-code usage is reclaimed for stale abandoned pending signups according to policy.

### Phase D - UI/UX alignment for queued behavior

Goal: preserve user trust while delivery happens asynchronously.

Planned frontend targets:

- `apps/frontend/src/routes/public/forgot-password.tsx`
- `apps/frontend/src/routes/public/signup/email-verification.tsx`
- `apps/frontend/src/features/profile/EmailChange.tsx`
- Optional text tune-up in `apps/frontend/src/routes/public/signup/set-password.tsx` if needed for step-transition clarity.

Message guidelines:

- Immediate success means request accepted and email queued.
- Add fallback guidance (wait briefly, check spam, retry/resend where available).
- Avoid copy that implies guaranteed immediate inbox arrival.

Done when:

- Flows feel immediate and messages are consistent with queued behavior.

### Phase E - Config parity and secondary tunables

Goal: enable safe environment-level optimization.

Planned changes:

- Extend `apps/backend/app/core/config.py` with:
  - mail timeout,
  - optional mail local hostname,
  - queue name/default queue config where needed.
- Wire into `apps/backend/app/services/auth/email.py` and queue helpers.
- Propagate env examples:
  - `apps/backend/.env.example`
  - `infra/dokploy-env-strat/environment.staging.env.example`
  - `infra/dokploy-env-strat/environment.production.env.example`

Done when:

- Keys exist across environments with sane defaults.

### Phase F - Validation and safety checks

Goal: verify correctness, latency improvement, and no regression in protections.

Backend validation focus:

- enqueue success/failure handling per flow semantics,
- rate-limit/cooldown/lockout/CAPTCHA behavior unchanged,
- token/state persistence correctness when queueing fails,
- manual-signup abandonment/re-entry and access-code reclaim scenarios.

Frontend validation focus:

- immediate UI progression after submit actions,
- clear queued-delivery and retry guidance,
- no false-success messaging when enqueue fails.

Validation gate:

- `make fmt`
- `make ci`
- `cd apps/frontend && npm run build`

## 6) Risks and mitigations

1. Queue enqueue fails and user assumes email was sent.
   - Mitigation: return explicit enqueue-failure handling per flow, include `request_id`, actionable UI copy.

2. Worker downtime delays queued mail.
   - Mitigation: worker health checks, queue-depth monitoring, retry policy.

3. Duplicate sends from retries/idempotency gaps.
   - Mitigation: stable dedupe keys (token id / verification jti / request id where applicable).

4. Manual-signup reclaim logic removes valid pending users.
   - Mitigation: strict stale criteria, conservative thresholds, targeted tests for boundary conditions.

5. Access-code counter drift under concurrent requests.
   - Mitigation: lock-safe updates (`FOR UPDATE`/atomic guarded updates) and bounded decrement logic.

## 7) Acceptance criteria

- User-visible wait at email-trigger points is no longer dominated by SMTP (target: perceived immediate progression, typically sub-second backend response in normal conditions).
- All listed email flows dispatch via queue jobs (not direct synchronous SMTP).
- Authenticated email-change initiate rolls back pending token and returns friendly error when enqueue fails.
- Worker processes `email` queue (and `default` remains available).
- Manual-signup abandonment no longer causes unrecoverable dead-end conflicts.
- Access-code usage for stale abandoned pending signups is reclaimed according to defined policy.
- Existing security controls remain intact.
- Full merge gate passes.

## 8) Execution checklist (completed)

- [x] Implement queue foundation and `email` queue wiring (Phase A).
- [x] Migrate blocking email flows and enforce flow-specific failure semantics (Phase B).
- [x] Implement pending-signup lifecycle + access-code reclaim fixes (Phase C).
- [x] Align frontend queued-delivery messaging (Phase D).
- [x] Add config/env parity updates (Phase E).
- [x] Run full validation chain and fix only in-scope regressions (Phase F).

## 9) Explicit boundaries for implementation session

Do now:

- Implement queue-based email dispatch and dedicated `email` queue usage.
- Implement manual-signup orphan/lifecycle and access-code reclaim fixes.
- Keep responses user-safe and preserve existing security constraints.

Do not do now:

- Do not change email provider/deployment topology.
- Do not add unrelated feature work.
- Do not include broad infra observability overhaul.

## 10) Copy-paste kickoff prompt for the next chat

```text
Continue implementation using docs/planning/plans/plan-email-queue-rq-and-latency-remediation.md as the source of truth.

Implement Phases A-F in order:
1) queue foundation with dedicated email queue,
2) migrate blocking email flows to enqueue semantics,
3) fix manual-signup pending lifecycle and access-code reclaim flaws,
4) align frontend queued-delivery UX messages,
5) add config/env parity (mail timeout/local hostname and queue settings),
6) run full validation gate and report results.

Constraints:
- Keep changes scoped to this plan only.
- Preserve existing security/rate-limit/CAPTCHA protections.
- Do not commit or push unless explicitly asked.
```

## 11) Implementation status log (2026-02-06)

- Queue foundation added under `apps/backend/app/services/queue/` and `apps/backend/app/jobs/email_dispatch.py`, with dedicated `email` queue configuration.
- Worker queue subscription updated to listen to `email default` in both dev/prod compose files.
- Blocking SMTP calls were migrated to queue enqueue flows across:
  - forgot password,
  - manual-signup OTP + related transitions,
  - authenticated email change initiation,
  - university registration intake + triage notifications.
- Authenticated email-change enqueue failure now rolls back pending change and returns friendly service-unavailable response.
- Manual-signup lifecycle hardening implemented:
  - stale pending reclaim with access-code usage recovery,
  - pending-account reuse for recoverable re-entry scenarios,
  - prevention of double-consuming access-code usage for equivalent pending state.
- Explicit pending-signup discard path implemented for intentional abandonment:
  - new `POST /api/v1/public/manual-signup/pending/discard` endpoint,
  - idempotent cleanup semantics (safe repeated calls),
  - access-code usage reclaim and pending-user deletion when eligible.
- Signup leave-guard behavior extended so discard/cleanup is executed consistently from:
  - access code verification step,
  - account details step,
  - set-password step,
  - email verification step (the previously missing path).
- Access-code exhaustion handling improved for abrupt-exit recovery:
  - `verify access code` now returns explicit `ACCESS_CODE_EXHAUSTED` (`409`) when capacity is fully consumed,
  - Step 1 UI now surfaces a direct "Resume Pending Signup" action that routes users to Step 4 resume flow instead of a dead-end generic error.
- Additional manual-signup hardening implemented:
  - Step 4 pending email-change now requires the current signup password before a new verification email can be issued to a different address,
  - backend validates that password before mutating pending email state,
  - default stale pending reclaim window reduced from 24h to 1h to narrow abuse dwell time for abandoned pending signups.
- Step 4 email-change UX guardrails tightened:
  - inline warning is shown when the entered new email matches the current email,
  - CAPTCHA is only shown/enabled when the email is valid and different and the current signup password is at least 8 characters.
- Frontend copy adjusted for queued email semantics in email verification and profile email-change UX.
- Test suite updates applied for enqueue-based behavior and manual-signup regression scenarios.

Validation results:

- `make fmt` passed.
- `make ci` passed (`backend: 291 passed`, `frontend: 197 passed`).
- `cd apps/frontend && npm run build` passed.
