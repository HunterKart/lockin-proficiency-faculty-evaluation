"""Policy enforcement for authenticated password-change abuse protection."""

from __future__ import annotations

import json
import logging
from collections.abc import Awaitable, Callable
from contextlib import suppress
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from ipaddress import ip_address, ip_network

from redis import asyncio as redis

from app.core.config import settings
from app.core.telemetry import stable_hash
from app.core.timezone import ensure_timezone
from app.core.timezone import now as tz_now
from app.schemas.auth import (
    ForgotPasswordCooldownHint,
    ForgotPasswordDailyHint,
    ForgotPasswordIPBackstopHint,
    ForgotPasswordPolicyHints,
    ForgotPasswordResponse,
    ForgotPasswordVerificationHint,
)
from app.services.auth.throttling import get_redis_client
from app.services.security.models import VerificationOutcome

logger = logging.getLogger(__name__)

IDENTIFIER_PREFIX = 'auth:password-change'
ACCEPTED_WINDOW_SECONDS = 24 * 60 * 60


@dataclass(slots=True)
class PolicyProcessResult:
    response: ForgotPasswordResponse
    dispatch: bool
    idempotent_replay: bool


VerifyCallback = Callable[[str | None, str | None], Awaitable[VerificationOutcome]]


class PasswordChangePolicyService:
    """Encapsulates change-password rate limiting and policy hints."""

    def __init__(self, client: redis.Redis | None = None) -> None:
        self._redis = client or get_redis_client()
        self._daily_limit = settings.auth_password_change_daily_limit
        self._cooldown_seconds = settings.auth_password_change_cooldown_seconds
        self._verification_start = settings.auth_password_change_verification_start_index
        self._verification_end = settings.auth_password_change_verification_end_index
        self._ip_window_seconds = settings.auth_password_change_ip_window_seconds
        self._ip_friction_threshold = settings.auth_password_change_ip_friction_threshold
        self._ip_defer_threshold = settings.auth_password_change_ip_defer_threshold
        self._ip_defer_seconds = settings.auth_password_change_ip_defer_seconds
        self._ip_allowlist = tuple(settings.auth_password_change_ip_allowlist)
        self._secret = settings.secret_key

    async def process_request(
        self,
        identifier: str,
        *,
        ip_address: str | None,
        idempotency_key: str | None,
        verification_token: str | None,
        verify: VerifyCallback,
    ) -> PolicyProcessResult:
        """Evaluate policy and return response plus dispatch indicator."""

        now = tz_now()

        if idempotency_key:
            stored = await self._load_idempotent(identifier, idempotency_key)
            if stored is not None:
                self._log_decision(
                    identifier=identifier,
                    ip_address=ip_address,
                    policy=stored.policy,
                    dispatched=False,
                    idempotent_replay=True,
                )
                return PolicyProcessResult(response=stored, dispatch=False, idempotent_replay=True)

        attempt_count, oldest_score = await self._count_recent(identifier, now)
        attempt_index = attempt_count + 1
        cooldown_until = await self._read_cooldown(identifier, now)
        cooldown_active = cooldown_until is not None and cooldown_until > now
        cooldown_seconds = self._seconds_between(now, cooldown_until) if cooldown_active else None

        daily_limit_reached = attempt_count >= self._daily_limit
        next_allowed_at = None
        if daily_limit_reached and oldest_score is not None:
            next_allowed_at = ensure_timezone(
                datetime.fromtimestamp(oldest_score, tz=UTC)
                + timedelta(seconds=ACCEPTED_WINDOW_SECONDS)
            )

        ip_status, ip_retry_after = await self._evaluate_ip_backstop(ip_address, now)

        verification_required = (
            self._requires_verification(attempt_index) or ip_status == 'friction'
        )
        verification_passed: bool | None = None
        verification_error: str | None = None

        blocked = cooldown_active or daily_limit_reached or ip_status == 'deferred'

        if verification_required and not blocked:
            outcome = await verify(verification_token, ip_address)
            verification_passed = outcome.passed
            verification_error = outcome.error
            if not verification_passed:
                blocked = True
                await self._start_or_extend_cooldown(identifier, now)

        accepted = not blocked and not daily_limit_reached

        if accepted:
            await self._record_accepted(identifier, now, ip_address)
            dispatch = True
            cooldown_hint = ForgotPasswordCooldownHint(
                active=True,
                seconds_remaining=self._cooldown_seconds,
                ends_at=ensure_timezone(now + timedelta(seconds=self._cooldown_seconds)),
            )
            daily_hint = ForgotPasswordDailyHint(limit_reached=False, next_allowed_at=None)
            policy_hints = ForgotPasswordPolicyHints(
                accepted=True,
                attempt_index=attempt_index,
                cooldown=cooldown_hint,
                daily=daily_hint,
            )
        else:
            dispatch = False
            cooldown_hint = build_cooldown_hint(
                active=cooldown_active or (verification_required and not verification_passed),
                seconds_remaining=cooldown_seconds,
                default_seconds=self._cooldown_seconds,
                now=now,
                cooldown_until=cooldown_until,
            )
            daily_hint = ForgotPasswordDailyHint(
                limit_reached=daily_limit_reached,
                next_allowed_at=next_allowed_at,
            )
            policy_hints = ForgotPasswordPolicyHints(
                accepted=False,
                attempt_index=attempt_index,
                cooldown=cooldown_hint,
                daily=daily_hint,
            )

        policy_hints.verification = ForgotPasswordVerificationHint(
            required=verification_required,
            passed=verification_passed,
            provider='turnstile' if verification_required else None,
            error=verification_error,
        )
        policy_hints.ip_backstop = ForgotPasswordIPBackstopHint(
            status=ip_status,
            retry_after_seconds=ip_retry_after,
        )

        if policy_hints.cooldown.active and policy_hints.cooldown.ends_at is None:
            policy_hints.cooldown.ends_at = ensure_timezone(
                now + timedelta(seconds=self._cooldown_seconds)
            )
            if policy_hints.cooldown.seconds_remaining is None:
                policy_hints.cooldown.seconds_remaining = self._cooldown_seconds

        response = ForgotPasswordResponse(policy=policy_hints, request_id=None)

        if idempotency_key:
            await self._store_idempotent(identifier, idempotency_key, response)

        self._log_decision(
            identifier=identifier,
            ip_address=ip_address,
            policy=policy_hints,
            dispatched=dispatch,
            idempotent_replay=False,
        )

        return PolicyProcessResult(response=response, dispatch=dispatch, idempotent_replay=False)

    async def mark_action_completed(self, identifier: str) -> None:
        """Restart cooldown when a password change completes successfully."""

        now = tz_now()
        await self._start_or_extend_cooldown(identifier, now)

    async def _record_accepted(
        self,
        identifier: str,
        now: datetime,
        ip_addr: str | None,
    ) -> None:
        accepted_key = self._accepted_key(identifier)
        cooldown_until = now + timedelta(seconds=self._cooldown_seconds)
        pipe = self._redis.pipeline()
        pipe.zadd(accepted_key, {str(now.timestamp()): now.timestamp()})
        pipe.expire(accepted_key, ACCEPTED_WINDOW_SECONDS)
        pipe.setex(
            self._cooldown_key(identifier),
            self._cooldown_seconds,
            str(cooldown_until.timestamp()),
        )
        await pipe.execute()

        if ip_addr:
            await self._increment_ip_activity(ip_addr, now)

    async def _count_recent(self, identifier: str, now: datetime) -> tuple[int, float | None]:
        key = self._accepted_key(identifier)
        cutoff = now - timedelta(seconds=ACCEPTED_WINDOW_SECONDS)
        cutoff_ts = cutoff.timestamp()
        pipe = self._redis.pipeline()
        pipe.zremrangebyscore(key, 0, cutoff_ts)
        pipe.zcard(key)
        response = await pipe.execute()
        count = int(response[1]) if len(response) > 1 else 0
        if count == 0:
            return 0, None
        oldest = await self._redis.zrange(key, 0, 0, withscores=True)
        if not oldest:
            return count, None
        _, oldest_score = oldest[0]
        return count, float(oldest_score)

    async def _read_cooldown(self, identifier: str, now: datetime) -> datetime | None:
        raw = await self._redis.get(self._cooldown_key(identifier))
        if not raw:
            return None
        with suppress(ValueError, TypeError):
            parsed = datetime.fromtimestamp(float(raw), tz=UTC)
            if parsed > now:
                return ensure_timezone(parsed)
        return None

    async def _start_or_extend_cooldown(self, identifier: str, now: datetime) -> None:
        cooldown_until = now + timedelta(seconds=self._cooldown_seconds)
        await self._redis.setex(
            self._cooldown_key(identifier),
            self._cooldown_seconds,
            str(cooldown_until.timestamp()),
        )

    async def _evaluate_ip_backstop(
        self,
        ip_addr: str | None,
        now: datetime,
    ) -> tuple[str, int | None]:
        if not ip_addr or self._is_allowlisted(ip_addr):
            return 'none', None

        defer_key = self._ip_defer_key(ip_addr)
        raw_defer = await self._redis.get(defer_key)
        if raw_defer:
            with suppress(ValueError, TypeError):
                defer_until = datetime.fromtimestamp(float(raw_defer), tz=UTC)
                if defer_until > now:
                    remaining = self._seconds_between(now, defer_until)
                    return 'deferred', remaining

        state = await self._redis.hgetall(self._ip_key(ip_addr))
        count = int(state.get('count', 0) or 0)
        started_at = float(state.get('window_started_at', 0) or 0.0)
        window_start = datetime.fromtimestamp(started_at, tz=UTC) if started_at else now
        if (now - ensure_timezone(window_start)) > timedelta(seconds=self._ip_window_seconds):
            count = 0

        projected = count + 1
        if projected >= self._ip_defer_threshold:
            defer_until = now + timedelta(seconds=self._ip_defer_seconds)
            await self._redis.setex(defer_key, self._ip_defer_seconds, str(defer_until.timestamp()))
            return 'deferred', self._ip_defer_seconds

        if projected >= self._ip_friction_threshold:
            return 'friction', None

        return 'none', None

    async def _increment_ip_activity(self, ip_addr: str, now: datetime) -> None:
        if not ip_addr or self._is_allowlisted(ip_addr):
            return
        key = self._ip_key(ip_addr)
        state = await self._redis.hgetall(key)
        count = int(state.get('count', 0) or 0)
        started_at = float(state.get('window_started_at', 0) or 0.0)
        window_start = datetime.fromtimestamp(started_at, tz=UTC) if started_at else now
        if (now - ensure_timezone(window_start)) > timedelta(seconds=self._ip_window_seconds):
            count = 0
            window_start = now
        count += 1
        mapping = {
            'count': str(count),
            'window_started_at': str(window_start.timestamp()),
        }
        await self._redis.hset(key, mapping=mapping)
        ttl = self._ip_window_seconds + self._ip_defer_seconds
        await self._redis.expire(key, ttl)

    async def _load_idempotent(
        self,
        identifier: str,
        idempotency_key: str,
    ) -> ForgotPasswordResponse | None:
        stored = await self._redis.hget(self._idempotency_key(identifier), idempotency_key)
        if not stored:
            return None
        with suppress(json.JSONDecodeError):
            payload = json.loads(stored)
            return ForgotPasswordResponse.model_validate(payload)
        return None

    async def _store_idempotent(
        self,
        identifier: str,
        idempotency_key: str,
        response: ForgotPasswordResponse,
    ) -> None:
        key = self._idempotency_key(identifier)
        payload = response.model_dump(by_alias=True, mode='json')
        await self._redis.hset(key, idempotency_key, json.dumps(payload))
        ttl = max(self._cooldown_seconds, ACCEPTED_WINDOW_SECONDS)
        await self._redis.expire(key, ttl)

    def _requires_verification(self, attempt_index: int) -> bool:
        if attempt_index < self._verification_start:
            return False
        return attempt_index <= self._verification_end

    def _is_allowlisted(self, ip_addr: str) -> bool:
        if not self._ip_allowlist:
            return False
        try:
            candidate = ip_address(ip_addr)
        except ValueError:
            return False
        for entry in self._ip_allowlist:
            with suppress(ValueError):
                net = ip_network(entry, strict=False)
                if candidate in net:
                    return True
        return False

    @staticmethod
    def _seconds_between(now: datetime, future: datetime | None) -> int | None:
        if future is None:
            return None
        delta = int((future - now).total_seconds())
        return max(delta, 0)

    @staticmethod
    def _accepted_key(identifier: str) -> str:
        return f'{IDENTIFIER_PREFIX}:{identifier}:accepted'

    @staticmethod
    def _cooldown_key(identifier: str) -> str:
        return f'{IDENTIFIER_PREFIX}:{identifier}:cooldown'

    @staticmethod
    def _idempotency_key(identifier: str) -> str:
        return f'{IDENTIFIER_PREFIX}:{identifier}:idem'

    @staticmethod
    def _ip_key(ip_addr: str) -> str:
        return f'{IDENTIFIER_PREFIX}:ip:{ip_addr}'

    @staticmethod
    def _ip_defer_key(ip_addr: str) -> str:
        return f'{IDENTIFIER_PREFIX}:ip:{ip_addr}:defer'

    def _log_decision(
        self,
        *,
        identifier: str,
        ip_address: str | None,
        policy: ForgotPasswordPolicyHints,
        dispatched: bool,
        idempotent_replay: bool,
    ) -> None:
        try:
            identifier_hash = stable_hash(identifier, secret=self._secret, context='identifier')
        except Exception:  # pragma: no cover - defensive
            identifier_hash = None
        ip_hash = None
        if ip_address:
            with suppress(Exception):  # pragma: no cover - defensive
                ip_hash = stable_hash(ip_address, secret=self._secret, context='ip')

        logger.info(
            'password_change.policy_decision',
            extra={
                'identifier_hash': identifier_hash,
                'ip_hash': ip_hash,
                'attempt_index': policy.attempt_index,
                'accepted': policy.accepted,
                'dispatched': dispatched,
                'idempotent_replay': idempotent_replay,
                'cooldown_active': policy.cooldown.active,
                'cooldown_seconds_remaining': policy.cooldown.seconds_remaining,
                'cooldown_ends_at': policy.cooldown.ends_at.isoformat()
                if policy.cooldown.ends_at
                else None,
                'daily_limit_reached': policy.daily.limit_reached,
                'daily_next_allowed_at': policy.daily.next_allowed_at.isoformat()
                if policy.daily.next_allowed_at
                else None,
                'verification_required': policy.verification.required,
                'verification_passed': policy.verification.passed,
                'verification_error': policy.verification.error,
                'ip_backstop_status': policy.ip_backstop.status,
                'ip_retry_after_seconds': policy.ip_backstop.retry_after_seconds,
            },
        )


def build_cooldown_hint(
    *,
    active: bool,
    seconds_remaining: int | None,
    default_seconds: int,
    now: datetime,
    cooldown_until: datetime | None,
) -> ForgotPasswordCooldownHint:
    if cooldown_until:
        return ForgotPasswordCooldownHint(
            active=True,
            seconds_remaining=seconds_remaining,
            ends_at=cooldown_until,
        )
    if active:
        until = ensure_timezone(now + timedelta(seconds=default_seconds))
        return ForgotPasswordCooldownHint(
            active=True,
            seconds_remaining=default_seconds,
            ends_at=until,
        )
    return ForgotPasswordCooldownHint(active=False, seconds_remaining=None, ends_at=None)


def get_password_change_policy_service() -> PasswordChangePolicyService:
    """FastAPI dependency injection helper."""

    return PasswordChangePolicyService()
