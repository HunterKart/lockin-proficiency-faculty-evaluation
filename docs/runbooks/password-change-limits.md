# Password Change Rate Limit Runbook

This runbook covers operational tasks for the authenticated password-change limiter, including clearing counters, granting temporary IP relief, and disabling enforcement while retaining observability.

## Clearing a User Identifier

1. Use the canonical limiter key: `user:{id}` where `{id}` is the numeric user ID.
2. Compute the Redis keys:
   - Accepted events: `auth:password-change:user:{id}:accepted`
   - Cooldown: `auth:password-change:user:{id}:cooldown`
   - Idempotency: `auth:password-change:user:{id}:idem`
3. Remove keys via `redis-cli` (or the management UI):

   ```bash
   redis-cli DEL "auth:password-change:user:{id}:accepted" \
             "auth:password-change:user:{id}:cooldown" \
             "auth:password-change:user:{id}:idem"
   ```

## Granting Temporary IP Relief

1. Look up the hashed IP in logs (`password_change.policy_decision` includes `ip_hash`).
2. To allowlist a CIDR or address temporarily, set the `AUTH_PASSWORD_CHANGE_IP_ALLOWLIST` environment variable (comma-separated CIDRs/IPs) and recycle the API service.
3. To clear the short-term backstop counters for a specific IP, delete:

   ```bash
   redis-cli DEL "auth:password-change:ip:{ip}" "auth:password-change:ip:{ip}:defer"
   ```

## Disabling Enforcement (Emergency)

1. Set `AUTH_PASSWORD_CHANGE_POLICY_ENABLED=false` in the environment.
2. Restart the backend API service. The endpoint still returns the neutral envelope but skips the limiter.
3. Observability remains; logs continue noting `accepted=true` decisions.

## Observability Cheatsheet

- Logs (`password_change.policy_decision`): include hashed identifier/IP, attempt index, cooldown state, verification requirement, and dispatch outcome.
- Metrics: use log-based metrics until an ingest pipeline is configured.

## References

- Backend config: `apps/backend/app/core/config.py`
- Policy service: `apps/backend/app/services/auth/password_change_policy.py`
- Turnstile verification: `apps/backend/app/services/security/verification_provider.py`
