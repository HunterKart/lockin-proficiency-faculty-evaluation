from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from app.core.timezone import ensure_timezone, now
from app.services.queue.core import get_rq_redis_connection

GEMINI_POOL_SENTIMENT = 'sentiment'
GEMINI_POOL_AI_SUGGESTIONS = 'ai_suggestions'
_RETRY_DELAY_RE = re.compile(r'^\s*(?P<seconds>\d+(?:\.\d+)?)s\s*$')


@dataclass(frozen=True, slots=True)
class GeminiApiKeyPool:
    pool_name: str
    api_keys: tuple[str, ...]

    @classmethod
    def from_settings(cls, *, settings: Any, pool_name: str) -> GeminiApiKeyPool:
        if pool_name == GEMINI_POOL_SENTIMENT:
            configured_keys = [
                key.strip()
                for key in getattr(settings, 'gemini_api_keys_sentiment', [])
                if isinstance(key, str) and key.strip()
            ]
            if not configured_keys and isinstance(getattr(settings, 'gemini_api_key', None), str):
                fallback_key = settings.gemini_api_key.strip()
                if fallback_key:
                    configured_keys = [fallback_key]
            return cls(pool_name=pool_name, api_keys=tuple(configured_keys))

        if pool_name == GEMINI_POOL_AI_SUGGESTIONS:
            configured_keys = [
                key.strip()
                for key in getattr(settings, 'gemini_api_keys_ai_suggestions', [])
                if isinstance(key, str) and key.strip()
            ]
            return cls(pool_name=pool_name, api_keys=tuple(configured_keys))

        raise ValueError(f'Unsupported Gemini API key pool: {pool_name}')

    @property
    def key_count(self) -> int:
        return len(self.api_keys)


@dataclass(frozen=True, slots=True)
class GeminiRetryDirective:
    retry_next_key: bool
    cooldown_until: datetime | None = None
    pool_cooldown_until: datetime | None = None
    retry_delay_seconds: int | None = None
    error_category: str = 'client_error'


class GeminiCooldownStore:
    def __init__(self, *, redis_connection: Any | None = None) -> None:
        self._redis = redis_connection
        self._memory_key_cooldowns: dict[str, datetime] = {}
        self._memory_pool_cooldowns: dict[str, datetime] = {}

    @classmethod
    def default(cls) -> GeminiCooldownStore:
        try:
            return cls(redis_connection=get_rq_redis_connection())
        except Exception:
            return cls(redis_connection=None)

    def active_pool_cooldown_until(
        self, *, pool_name: str, reference_time: datetime
    ) -> datetime | None:
        key = self._pool_key(pool_name=pool_name)
        return self._read_cooldown(
            key=key,
            memory_bucket=self._memory_pool_cooldowns,
            reference_time=reference_time,
        )

    def active_key_cooldown_until(
        self,
        *,
        pool_name: str,
        api_key: str,
        reference_time: datetime,
    ) -> datetime | None:
        key = self._key_key(pool_name=pool_name, api_key=api_key)
        return self._read_cooldown(
            key=key,
            memory_bucket=self._memory_key_cooldowns,
            reference_time=reference_time,
        )

    def set_key_cooldown(
        self,
        *,
        pool_name: str,
        api_key: str,
        cooldown_until: datetime,
    ) -> None:
        self._write_cooldown(
            key=self._key_key(pool_name=pool_name, api_key=api_key),
            memory_bucket=self._memory_key_cooldowns,
            cooldown_until=cooldown_until,
        )

    def set_pool_cooldown(self, *, pool_name: str, cooldown_until: datetime) -> None:
        self._write_cooldown(
            key=self._pool_key(pool_name=pool_name),
            memory_bucket=self._memory_pool_cooldowns,
            cooldown_until=cooldown_until,
        )

    def available_api_keys(
        self,
        *,
        pool_name: str,
        api_keys: tuple[str, ...],
        reference_time: datetime,
    ) -> tuple[str, ...]:
        pool_cooldown = self.active_pool_cooldown_until(
            pool_name=pool_name,
            reference_time=reference_time,
        )
        if pool_cooldown is not None:
            return ()
        return tuple(
            api_key
            for api_key in api_keys
            if self.active_key_cooldown_until(
                pool_name=pool_name,
                api_key=api_key,
                reference_time=reference_time,
            )
            is None
        )

    def _pool_key(self, *, pool_name: str) -> str:
        return f'gemini-cooldown:pool:{pool_name}'

    def _key_key(self, *, pool_name: str, api_key: str) -> str:
        key_hash = hashlib.sha256(api_key.encode('utf-8')).hexdigest()[:16]
        return f'gemini-cooldown:key:{pool_name}:{key_hash}'

    def _read_cooldown(
        self,
        *,
        key: str,
        memory_bucket: dict[str, datetime],
        reference_time: datetime,
    ) -> datetime | None:
        reference_time = ensure_timezone(reference_time)
        if self._redis is None:
            cooldown_until = memory_bucket.get(key)
            if cooldown_until is None or cooldown_until <= reference_time:
                memory_bucket.pop(key, None)
                return None
            return cooldown_until

        try:
            raw = self._redis.get(key)
        except Exception:
            self._redis = None
            return self._read_cooldown(
                key=key,
                memory_bucket=memory_bucket,
                reference_time=reference_time,
            )
        if not raw:
            return None
        decoded = raw.decode('utf-8') if isinstance(raw, bytes) else str(raw)
        try:
            cooldown_until = ensure_timezone(datetime.fromisoformat(decoded))
        except ValueError:
            self._redis.delete(key)
            return None
        if cooldown_until <= reference_time:
            self._redis.delete(key)
            return None
        return cooldown_until

    def _write_cooldown(
        self,
        *,
        key: str,
        memory_bucket: dict[str, datetime],
        cooldown_until: datetime,
    ) -> None:
        cooldown_until = ensure_timezone(cooldown_until)
        ttl_seconds = max(1, int((cooldown_until - ensure_timezone(now())).total_seconds()))
        if self._redis is None:
            memory_bucket[key] = cooldown_until
            return
        try:
            self._redis.set(key, cooldown_until.isoformat(), ex=ttl_seconds)
        except Exception:
            self._redis = None
            memory_bucket[key] = cooldown_until


def _parse_retry_delay_seconds(value: object) -> int | None:
    if not isinstance(value, str):
        return None
    match = _RETRY_DELAY_RE.match(value)
    if match is None:
        return None
    seconds = float(match.group('seconds'))
    if seconds <= 0:
        return None
    return max(1, int(seconds))


def classify_gemini_retry(
    error: Exception,
    *,
    reference_time: datetime | None = None,
) -> GeminiRetryDirective:
    current_time = ensure_timezone(reference_time or now())
    try:
        from google.genai import errors as genai_errors
    except Exception:  # pragma: no cover
        genai_errors = None

    if genai_errors is not None:
        if isinstance(error, genai_errors.ServerError):
            return GeminiRetryDirective(retry_next_key=True)
        if isinstance(error, genai_errors.ClientError):
            code = int(getattr(error, 'code', 0) or 0)
            details = getattr(error, 'details', None)
            error_payload = details.get('error', {}) if isinstance(details, dict) else {}
            detail_entries = error_payload.get('details', [])
            retry_delay_seconds = None
            for entry in detail_entries if isinstance(detail_entries, list) else ():
                if not isinstance(entry, dict):
                    continue
                retry_delay_seconds = _parse_retry_delay_seconds(entry.get('retryDelay'))
                if retry_delay_seconds is not None:
                    break
            cooldown_until = (
                current_time + timedelta(seconds=retry_delay_seconds)
                if retry_delay_seconds is not None
                else None
            )
            if code == 429:
                return GeminiRetryDirective(
                    retry_next_key=False,
                    cooldown_until=cooldown_until,
                    pool_cooldown_until=cooldown_until,
                    retry_delay_seconds=retry_delay_seconds,
                    error_category='quota_cooldown',
                )
            return GeminiRetryDirective(retry_next_key=False)

    try:
        import httpx
    except Exception:  # pragma: no cover
        httpx = None

    if httpx is not None and isinstance(error, (httpx.TimeoutException, httpx.TransportError)):
        return GeminiRetryDirective(retry_next_key=True)

    try:
        import requests
    except Exception:  # pragma: no cover
        requests = None

    if requests is not None and isinstance(error, requests.RequestException):
        return GeminiRetryDirective(retry_next_key=True)

    if isinstance(error, (TimeoutError, ConnectionError)):
        return GeminiRetryDirective(retry_next_key=True)
    return GeminiRetryDirective(retry_next_key=False)


def should_retry_with_next_gemini_key(error: Exception) -> bool:
    return classify_gemini_retry(error).retry_next_key


__all__ = [
    'GEMINI_POOL_AI_SUGGESTIONS',
    'GEMINI_POOL_SENTIMENT',
    'GeminiApiKeyPool',
    'GeminiCooldownStore',
    'GeminiRetryDirective',
    'classify_gemini_retry',
    'should_retry_with_next_gemini_key',
]
