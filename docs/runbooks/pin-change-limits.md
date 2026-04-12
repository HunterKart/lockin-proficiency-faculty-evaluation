# PIN Change Limits & Verification — Runbook

This runbook documents the abuse protections, configuration knobs, and expected behaviors for the authenticated PIN change flow.

## Overview

- Endpoint: POST /api/v1/auth/pin/change
- Audience: Elevated roles only — university_admin, platform_admin
- Envelope: Neutral policy hints using ForgotPasswordPolicyHints (cooldown, daily window, IP backstop, verification) identical to password/email change
- Human verification: Cloudflare Turnstile when required
- Idempotency: Uses client-provided idempotencyKey to avoid double-counting attempts

## Settings (ENV)

- AUTH_PIN_CHANGE_POLICY_ENABLED (bool, default: true)
- AUTH_PIN_CHANGE_RATE_LIMIT (slowapi string, default: 20/minute)
- AUTH_PIN_CHANGE_DAILY_LIMIT (int, default: 5)
- AUTH_PIN_CHANGE_COOLDOWN_SECONDS (int, default: 900)
- AUTH_PIN_CHANGE_VERIFICATION_START_INDEX (int, default: 3)
- AUTH_PIN_CHANGE_VERIFICATION_END_INDEX (int, default: 5)
- AUTH_PIN_CHANGE_IP_WINDOW_SECONDS (int, default: 120)
- AUTH_PIN_CHANGE_IP_FRICTION_THRESHOLD (int, default: 20)
- AUTH_PIN_CHANGE_IP_DEFER_THRESHOLD (int, default: 50)
- AUTH_PIN_CHANGE_IP_DEFER_SECONDS (int, default: 60)
- AUTH_PIN_CHANGE_IP_ALLOWLIST (CSV or JSON list; CIDR supported)

## Policy Behavior

- Rolling window: 24h acceptance history per identifier: user:{userId}
- Cooldown: restarted when verification fails or on successful change
- Daily limit: blocks after limit; hints include nextAllowedAt
- Verification: required between start..end attempt indices, or when IP backstop is in friction state
- IP backstop: friction (requires verification) and deferred (429-style neutral 202 with retryAfter)
- Idempotency: repeated calls with the same idempotencyKey return cached hints

## Expected Responses

- 202 Accepted: policy gated (cooldown/daily/verification/IP)
- 200 OK: change applied (changed=true)
- 400 Neutral: invalid current PIN or same-as-current
- 403 Forbidden: non-elevated roles

## Audit

- PIN_CHANGE_SUCCESS, PIN_CHANGE_FAILURE recorded with reason codes and request_id when available

## Ops Guidance

- If friction is observed broadly, check IP backstop counters in Redis for hot spots
- Use IP allowlist for internal subnets under testing
- If users are locked out by rate limit strings, lower AUTH_PIN_CHANGE_RATE_LIMIT or advise spacing attempts
- Ensure TURNSTILE_ENABLED and secret are configured in non-local envs for human verification
