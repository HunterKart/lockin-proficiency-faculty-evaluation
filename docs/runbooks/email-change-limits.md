# Email Change Rate Limit Runbook

This runbook covers operational tasks for the authenticated email-change limiter, including clearing per-identifier counters, granting temporary IP relief, and disabling enforcement while keeping observability intact.

## Clearing an Identifier

1. Normalize the email to match backend `normalize_email` rules (trim, lowercase, punycode domain).
2. Compute the Redis keys:
   - Accepted events: `auth:email-change:{email}:accepted`
   - Cooldown: `auth:email-change:{email}:cooldown`
   - Idempotency: `auth:email-change:{email}:idem`
3. Remove keys via `redis-cli` (or the management UI):

   ```bash
   redis-cli DEL "auth:email-change:{email}:accepted" \
             "auth:email-change:{email}:cooldown" \
             "auth:email-change:{email}:idem"
   ```

The limiter reads these keys lazily, so no additional cache invalidation is required.

## Granting Temporary IP Relief

1. Look up the hashed IP in logs (`email_change.policy_decision` includes `ip_hash`).
2. To allowlist a CIDR or address temporarily, set the `AUTH_EMAIL_CHANGE_IP_ALLOWLIST` environment variable (comma-separated CIDRs/IPs) and recycle the API service.
3. To clear the short-term backstop counters for a specific IP, delete:

   ```bash
   redis-cli DEL "auth:email-change:ip:{ip}" "auth:email-change:ip:{ip}:defer"
   ```

## Disabling Enforcement (Emergency)

1. Set `AUTH_EMAIL_CHANGE_POLICY_ENABLED=false` in the environment.
2. Restart the backend API service. The endpoint still returns the neutral envelope but relies on legacy throttling.
3. Observability remains; logs continue noting `accepted=true` decisions.

## Observability Cheatsheet

- Logs (`email_change.policy_decision`): include hashed identifier/IP, attempt index, cooldown state, verification requirement, and dispatch outcome.
- Metrics: use log-based metrics until an ingest pipeline is configured.

## References

- Backend config: `apps/backend/app/core/config.py`
- Policy service: `apps/backend/app/services/auth/email_change_policy.py`
- Turnstile verification: `apps/backend/app/services/security/verification_provider.py`
