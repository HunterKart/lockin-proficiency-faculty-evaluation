from __future__ import annotations

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import httpx
from app.services.evaluations.gemini_pool import (
    GEMINI_POOL_AI_SUGGESTIONS,
    GeminiApiKeyPool,
    GeminiCooldownStore,
    classify_gemini_retry,
    should_retry_with_next_gemini_key,
)
from google.genai import errors as genai_errors


def test_ai_suggestions_pool_reads_only_dedicated_keys() -> None:
    settings = SimpleNamespace(
        gemini_api_keys_ai_suggestions=['suggestions-1', 'suggestions-2'],
    )

    pool = GeminiApiKeyPool.from_settings(
        settings=settings,
        pool_name=GEMINI_POOL_AI_SUGGESTIONS,
    )

    assert pool.api_keys == ('suggestions-1', 'suggestions-2')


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
        pool_name=GEMINI_POOL_AI_SUGGESTIONS,
        api_key='key-1',
        cooldown_until=reference_time + timedelta(seconds=20),
    )

    assert store.available_api_keys(
        pool_name=GEMINI_POOL_AI_SUGGESTIONS,
        api_keys=('key-1', 'key-2'),
        reference_time=reference_time,
    ) == ('key-2',)

    store.set_pool_cooldown(
        pool_name=GEMINI_POOL_AI_SUGGESTIONS,
        cooldown_until=reference_time + timedelta(seconds=20),
    )

    assert (
        store.available_api_keys(
            pool_name=GEMINI_POOL_AI_SUGGESTIONS,
            api_keys=('key-1', 'key-2'),
            reference_time=reference_time,
        )
        == ()
    )


def test_retry_classifier_rotates_only_on_retryable_errors() -> None:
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
    assert should_retry_with_next_gemini_key(httpx.ReadTimeout('timeout'))
