from __future__ import annotations

from dataclasses import dataclass
from typing import Any

GEMINI_POOL_SENTIMENT = 'sentiment'
GEMINI_POOL_AI_SUGGESTIONS = 'ai_suggestions'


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


def should_retry_with_next_gemini_key(error: Exception) -> bool:
    try:
        from google.genai import errors as genai_errors
    except Exception:  # pragma: no cover - only used when dependency import itself fails
        genai_errors = None

    if genai_errors is not None:
        if isinstance(error, genai_errors.ServerError):
            return True
        if isinstance(error, genai_errors.ClientError):
            return int(getattr(error, 'code', 0) or 0) == 429

    try:
        import httpx
    except Exception:  # pragma: no cover - defensive optional import
        httpx = None

    if httpx is not None and isinstance(error, (httpx.TimeoutException, httpx.TransportError)):
        return True

    try:
        import requests
    except Exception:  # pragma: no cover - defensive optional import
        requests = None

    if requests is not None and isinstance(error, requests.RequestException):
        return True

    return isinstance(error, (TimeoutError, ConnectionError))


__all__ = [
    'GEMINI_POOL_AI_SUGGESTIONS',
    'GEMINI_POOL_SENTIMENT',
    'GeminiApiKeyPool',
    'should_retry_with_next_gemini_key',
]
