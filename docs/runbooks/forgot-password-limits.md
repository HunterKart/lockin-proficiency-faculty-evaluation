# Forgot Password Rate Limit Runbook

This runbook covers operational tasks for the forgot-password limiter, including clearing per-identifier counters, granting temporary IP relief, and disabling enforcement while keeping observability intact.

## Clearing an Identifier

1. Normalize the identifier before operating:
   - Email: trim, lowercase, convert domain to punycode (matches backend `normalize_email`).
   - Phone: convert to E.164 (matches backend `normalize_phone`).
2. Compute the Redis keys:
   - Accepted events: `auth:recovery:{identifier}:accepted`
   - Cooldown: `auth:recovery:{identifier}:cooldown`
   - Idempotency: `auth:recovery:{identifier}:idem`
3. Remove keys via `redis-cli` (or the management UI):

   ```bash
   redis-cli DEL "auth:recovery:{identifier}:accepted" \
             "auth:recovery:{identifier}:cooldown" \
             "auth:recovery:{identifier}:idem"
   ```

The limiter reads these keys lazily, so no additional cache invalidation is required.

## Granting Temporary IP Relief

1. Look up the hashed IP in logs (`forgot_password.policy_decision` includes `ip_hash`).
2. If you need to allowlist a CIDR or address temporarily, set the `AUTH_FORGOT_IP_ALLOWLIST` environment variable (comma-separated CIDRs/IPs) and recycle the API service.
3. To clear the short-term backstop counters for a specific IP, delete:

   ```bash
   redis-cli DEL "auth:recovery:ip:{ip}" "auth:recovery:ip:{ip}:defer"
   ```

## Disabling Enforcement (Emergency)

1. Set `AUTH_FORGOT_POLICY_ENABLED=false` in the environment.
2. Restart the backend API service. The endpoint reverts to the legacy user-based throttle but still returns the generic envelope.
3. Observability remains; logs continue noting `accepted=true` decisions.

## Observability Cheatsheet

- Logs (`forgot_password.policy_decision`): include hashed identifier/IP, attempt index, cooldown state, verification requirement, and dispatch outcome.
- Metrics (planned): emitted via logs for ingestion—accepted totals, cooldown blocks, daily blocks, verification outcomes, IP deferrals. Use log-based metrics until a collector is configured.

## References

- Backend config: `apps/backend/app/core/config.py`
- Policy service: `apps/backend/app/services/auth/forgot_policy.py`
- Turnstile verification: `apps/backend/app/services/security/verification_provider.py`
