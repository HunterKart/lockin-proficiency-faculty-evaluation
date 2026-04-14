from __future__ import annotations

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import httpx
from app.services.evaluations.gemini_pool import (
    GEMINI_POOL_AI_SUGGESTIONS,
    GEMINI_POOL_SENTIMENT,
    GeminiApiKeyPool,
    GeminiCooldownStore,
    classify_gemini_retry,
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
    assert not should_retry_with_next_gemini_key(
        genai_errors.ClientError(
            429,
            {
                'error': {
                    'code': 429,
                    'status': 'RESOURCE_EXHAUSTED',
                    'message': 'quota hit',
                    'details': [
                        {
                            '@type': 'type.googleapis.com/google.rpc.RetryInfo',
                            'retryDelay': '54s',
                        }
                    ],
                }
            },
        )
    )
    assert should_retry_with_next_gemini_key(
        genai_errors.ServerError(
            503,
            {'error': {'code': 503, 'status': 'UNAVAILABLE', 'message': 'try again'}},
        )
    )


def test_retry_classifier_extracts_pool_cooldown_from_retry_info() -> None:
    reference_time = datetime(2026, 4, 14, 8, 0, tzinfo=UTC)

    directive = classify_gemini_retry(
        genai_errors.ClientError(
            429,
            {
                'error': {
                    'code': 429,
                    'status': 'RESOURCE_EXHAUSTED',
                    'message': 'quota hit',
                    'details': [
                        {
                            '@type': 'type.googleapis.com/google.rpc.RetryInfo',
                            'retryDelay': '54s',
                        }
                    ],
                }
            },
        ),
        reference_time=reference_time,
    )

    assert directive.retry_next_key is False
    assert directive.error_category == 'quota_cooldown'
    assert directive.retry_delay_seconds == 54
    assert directive.cooldown_until == reference_time + timedelta(seconds=54)
    assert directive.pool_cooldown_until == reference_time + timedelta(seconds=54)


def test_cooldown_store_hides_pool_and_key_until_expiry() -> None:
    store = GeminiCooldownStore(redis_connection=None)
    reference_time = datetime(2026, 4, 14, 8, 0, tzinfo=UTC)

    store.set_key_cooldown(
        pool_name=GEMINI_POOL_SENTIMENT,
        api_key='key-1',
        cooldown_until=reference_time + timedelta(seconds=20),
    )

    assert store.available_api_keys(
        pool_name=GEMINI_POOL_SENTIMENT,
        api_keys=('key-1', 'key-2'),
        reference_time=reference_time,
    ) == ('key-2',)

    store.set_pool_cooldown(
        pool_name=GEMINI_POOL_SENTIMENT,
        cooldown_until=reference_time + timedelta(seconds=20),
    )

    assert (
        store.available_api_keys(
            pool_name=GEMINI_POOL_SENTIMENT,
            api_keys=('key-1', 'key-2'),
            reference_time=reference_time,
        )
        == ()
    )
    assert should_retry_with_next_gemini_key(httpx.ReadTimeout('timeout'))
    assert not should_retry_with_next_gemini_key(
        genai_errors.ClientError(
            403,
            {'error': {'code': 403, 'status': 'PERMISSION_DENIED', 'message': 'bad key'}},
        )
    )
