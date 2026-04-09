from __future__ import annotations

from types import SimpleNamespace

import httpx
from app.services.evaluations.gemini_pool import (
    GEMINI_POOL_AI_SUGGESTIONS,
    GEMINI_POOL_SENTIMENT,
    GeminiApiKeyPool,
    should_retry_with_next_gemini_key,
)
from google.genai import errors as genai_errors


def test_sentiment_pool_uses_dedicated_keys_before_legacy_fallback() -> None:
    settings = SimpleNamespace(
        gemini_api_keys_sentiment=['sentiment-1', 'sentiment-2'],
        gemini_api_key='legacy-key',
        gemini_api_keys_ai_suggestions=['ai-suggestions-1'],
    )

    pool = GeminiApiKeyPool.from_settings(settings=settings, pool_name=GEMINI_POOL_SENTIMENT)

    assert pool.api_keys == ('sentiment-1', 'sentiment-2')


def test_sentiment_pool_falls_back_to_single_legacy_key_when_dedicated_pool_is_empty() -> None:
    settings = SimpleNamespace(
        gemini_api_keys_sentiment=[],
        gemini_api_key='legacy-key',
        gemini_api_keys_ai_suggestions=[],
    )

    pool = GeminiApiKeyPool.from_settings(settings=settings, pool_name=GEMINI_POOL_SENTIMENT)

    assert pool.api_keys == ('legacy-key',)


def test_ai_suggestions_pool_remains_isolated_from_sentiment_fallback_key() -> None:
    settings = SimpleNamespace(
        gemini_api_keys_sentiment=['sentiment-1'],
        gemini_api_key='legacy-key',
        gemini_api_keys_ai_suggestions=['suggestions-1', 'suggestions-2'],
    )

    pool = GeminiApiKeyPool.from_settings(
        settings=settings,
        pool_name=GEMINI_POOL_AI_SUGGESTIONS,
    )

    assert pool.api_keys == ('suggestions-1', 'suggestions-2')


def test_retry_classifier_rotates_only_on_retryable_gemini_or_transport_errors() -> None:
    assert should_retry_with_next_gemini_key(
        genai_errors.ClientError(
            429,
            {'error': {'code': 429, 'status': 'RESOURCE_EXHAUSTED', 'message': 'quota hit'}},
        )
    )
    assert should_retry_with_next_gemini_key(
        genai_errors.ServerError(
            503,
            {'error': {'code': 503, 'status': 'UNAVAILABLE', 'message': 'try again'}},
        )
    )
    assert should_retry_with_next_gemini_key(httpx.ReadTimeout('timeout'))
    assert not should_retry_with_next_gemini_key(
        genai_errors.ClientError(
            403,
            {'error': {'code': 403, 'status': 'PERMISSION_DENIED', 'message': 'bad key'}},
        )
    )
