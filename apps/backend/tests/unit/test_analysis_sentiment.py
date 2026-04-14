from __future__ import annotations

import json
import logging
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
import torch
from app.services.evaluations.analysis_sentiment import (
    AnalysisSentimentReleaseError,
    AuthoritativeSentimentService,
    GeminiSentimentContractError,
    GeminiSentimentError,
    GeminiSentimentFallbackService,
    GeminiSentimentInferenceResult,
    PrimarySentimentInferenceResult,
    PrimarySentimentInferenceService,
    build_gemini_sentiment_prompt,
    neutral_gemini_sentiment_result,
    resolve_model_release_path,
    should_route_to_gemini_fallback,
)
from app.services.evaluations.gemini_pool import GeminiCooldownStore
from google.genai import errors as genai_errors

BACKEND_ROOT = Path(__file__).resolve().parents[2]
STAGED_RELEASE_PATH = (
    BACKEND_ROOT
    / 'models'
    / 'sentiment'
    / 'releases'
    / 'hunterkart-proficiency-xlm-roberta-sentiment-analysis'
)
_REQUIRED_RELEASE_FILES = (
    'artifact-manifest.json',
    'config.json',
    'label_map.json',
    'metrics.json',
    'model.safetensors',
    'special_tokens_map.json',
    'tokenizer.json',
    'tokenizer_config.json',
    'training_config.yaml',
)


class _TokenizerSpy:
    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []

    def __call__(
        self,
        text: str,
        *,
        truncation: bool,
        max_length: int,
        return_tensors: str,
    ) -> dict[str, torch.Tensor]:
        self.calls.append(
            {
                'text': text,
                'truncation': truncation,
                'max_length': max_length,
                'return_tensors': return_tensors,
            }
        )
        return {
            'input_ids': torch.tensor([[101, 102, 103]], dtype=torch.long),
            'attention_mask': torch.tensor([[1, 1, 1]], dtype=torch.long),
        }


class _ModelSpy:
    def __init__(self, logits: list[float], *, num_labels: int = 3) -> None:
        self.logits = torch.tensor([logits], dtype=torch.float32)
        self.eval_called = False
        self.config = SimpleNamespace(num_labels=num_labels)

    def eval(self) -> None:
        self.eval_called = True

    def __call__(self, **inputs: torch.Tensor) -> SimpleNamespace:
        assert 'input_ids' in inputs
        return SimpleNamespace(logits=self.logits)


class _GeminiResponseStub:
    def __init__(
        self,
        *,
        text: str | None = None,
        parsed: object = None,
        response_id: str | None = 'response-123',
        model_version: str | None = 'gemini-2.5-flash-lite',
        usage_metadata: object | None = None,
    ) -> None:
        self.text = text
        self.parsed = parsed
        self.response_id = response_id
        self.model_version = model_version
        self.usage_metadata = usage_metadata


class _GeminiClientSpy:
    def __init__(
        self,
        *,
        response: _GeminiResponseStub | None = None,
        error: Exception | None = None,
    ) -> None:
        self.response = response
        self.error = error
        self.calls: list[dict[str, object]] = []
        self.models = self

    def generate_content(self, *, model: str, contents: str, config: object) -> _GeminiResponseStub:
        self.calls.append(
            {
                'model': model,
                'contents': contents,
                'config': config,
            }
        )
        if self.error is not None:
            raise self.error
        assert self.response is not None
        return self.response


class _PrimaryServiceStub:
    def __init__(self, result: PrimarySentimentInferenceResult) -> None:
        self.result = result
        self.infer_calls: list[str] = []

    def prepare_text(self, text: str):
        raise AssertionError(f'prepare_text should not be called in this unit test: {text!r}')

    def infer(self, text: str) -> PrimarySentimentInferenceResult:
        self.infer_calls.append(text)
        return self.result


class _GeminiServiceStub:
    def __init__(
        self,
        *,
        result: GeminiSentimentInferenceResult | None = None,
        error: GeminiSentimentError | None = None,
    ) -> None:
        self.result = result
        self.error = error
        self.calls: list[dict[str, object]] = []

    def infer(
        self,
        text: str,
        *,
        metadata: dict[str, object] | None = None,
    ) -> GeminiSentimentInferenceResult:
        self.calls.append({'text': text, 'metadata': metadata})
        if self.error is not None:
            raise self.error
        assert self.result is not None
        return self.result


def _write_fake_release(
    tmp_path: Path,
    *,
    label_map: dict[str, object] | None = None,
    config: dict[str, object] | None = None,
    manifest: dict[str, object] | None = None,
    training_config_text: str | None = None,
) -> Path:
    release_path = tmp_path / 'fake-release'
    release_path.mkdir()

    (release_path / 'label_map.json').write_text(
        json.dumps(
            label_map
            or {
                'labels': ['negative', 'neutral', 'positive'],
                'label_to_id': {'negative': 0, 'neutral': 1, 'positive': 2},
            }
        ),
        encoding='utf-8',
    )
    (release_path / 'config.json').write_text(
        json.dumps(
            config
            or {
                'id2label': {'0': 'negative', '1': 'neutral', '2': 'positive'},
                'label2id': {'negative': 0, 'neutral': 1, 'positive': 2},
            }
        ),
        encoding='utf-8',
    )
    (release_path / 'artifact-manifest.json').write_text(
        json.dumps(
            manifest
            or {
                'labels': ['negative', 'neutral', 'positive'],
                'label_to_id': {'negative': 0, 'neutral': 1, 'positive': 2},
                'training_config': {'max_length': 256},
            }
        ),
        encoding='utf-8',
    )
    (release_path / 'training_config.yaml').write_text(
        training_config_text or 'max_length: 256\n',
        encoding='utf-8',
    )

    for filename in _REQUIRED_RELEASE_FILES:
        target = release_path / filename
        if target.exists():
            continue
        target.write_text('{}', encoding='utf-8')

    return release_path


def test_resolve_model_release_path_uses_backend_relative_root() -> None:
    settings = SimpleNamespace(
        analysis_pipeline_model_root='models/sentiment/releases',
        analysis_pipeline_model_release_name='hunterkart-proficiency-xlm-roberta-sentiment-analysis',
    )

    assert resolve_model_release_path(settings=settings) == STAGED_RELEASE_PATH


def test_resolve_model_release_path_rejects_slash_form_identifier() -> None:
    settings = SimpleNamespace(
        analysis_pipeline_model_root='models/sentiment/releases',
        analysis_pipeline_model_release_name='hunterkart/proficiency-xlm-roberta-sentiment-analysis',
    )

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='staged local release name, not a path',
    ):
        resolve_model_release_path(settings=settings)


def test_loader_rejects_missing_required_release_file(tmp_path: Path) -> None:
    release_path = _write_fake_release(tmp_path)
    (release_path / 'tokenizer.json').unlink()

    with pytest.raises(AnalysisSentimentReleaseError, match='Missing: tokenizer.json'):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7]),
        )


def test_loader_rejects_required_path_that_is_not_a_file(tmp_path: Path) -> None:
    release_path = _write_fake_release(tmp_path)
    (release_path / 'tokenizer.json').unlink()
    (release_path / 'tokenizer.json').mkdir()

    with pytest.raises(AnalysisSentimentReleaseError, match='Missing: tokenizer.json'):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7]),
        )


def test_loader_rejects_malformed_label_map_metadata(tmp_path: Path) -> None:
    release_path = _write_fake_release(
        tmp_path,
        label_map={
            'labels': ['negative', 'neutral', 'positive'],
            'label_to_id': {'negative': 0, 'neutral': 1},
        },
    )

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='label_map.json label_to_id must match the declared labels order',
    ):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7]),
        )


def test_loader_rejects_invalid_config_json(tmp_path: Path) -> None:
    release_path = _write_fake_release(tmp_path)
    (release_path / 'config.json').write_text('{', encoding='utf-8')

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='config.json is not valid JSON',
    ):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7]),
        )


def test_loader_rejects_metadata_drift_from_label_map(tmp_path: Path) -> None:
    release_path = _write_fake_release(
        tmp_path,
        manifest={
            'labels': ['positive', 'neutral', 'negative'],
            'label_to_id': {'positive': 0, 'neutral': 1, 'negative': 2},
            'training_config': {'max_length': 256},
        },
    )

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='artifact-manifest.json label order drifted from label_map.json',
    ):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7]),
        )


def test_loader_rejects_config_label_drift_from_label_map(tmp_path: Path) -> None:
    release_path = _write_fake_release(
        tmp_path,
        config={
            'id2label': {'0': 'positive', '1': 'neutral', '2': 'negative'},
            'label2id': {'positive': 0, 'neutral': 1, 'negative': 2},
        },
    )

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='config.json label mapping drifted from label_map.json',
    ):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7]),
        )


def test_loader_rejects_training_config_max_length_drift(tmp_path: Path) -> None:
    release_path = _write_fake_release(
        tmp_path,
        training_config_text='max_length: 128\n',
    )

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='training_config.yaml max_length must remain 256',
    ):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7]),
        )


def test_loader_rejects_invalid_training_config_yaml(tmp_path: Path) -> None:
    release_path = _write_fake_release(
        tmp_path,
        training_config_text='max_length: [256\n',
    )

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='training_config.yaml is not valid YAML',
    ):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7]),
        )


def test_loader_rejects_model_num_labels_drift(tmp_path: Path) -> None:
    release_path = _write_fake_release(tmp_path)

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='Model config num_labels drifted from label_map.json',
    ):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7], num_labels=4),
        )


def test_loader_rejects_tokenizer_load_failures(tmp_path: Path) -> None:
    release_path = _write_fake_release(tmp_path)

    def _raise_tokenizer(*args: Any, **kwargs: Any) -> _TokenizerSpy:
        raise ValueError('bad tokenizer payload')

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='Failed to load the staged sentiment tokenizer',
    ):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=_raise_tokenizer,
            model_loader=lambda *args, **kwargs: _ModelSpy([0.1, 0.2, 0.7]),
        )


def test_loader_rejects_model_load_failures(tmp_path: Path) -> None:
    release_path = _write_fake_release(tmp_path)

    def _raise_model(*args: Any, **kwargs: Any) -> _ModelSpy:
        raise ValueError('bad model payload')

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='Failed to load the staged sentiment model',
    ):
        PrimarySentimentInferenceService(
            release_path=release_path,
            tokenizer_loader=lambda *args, **kwargs: _TokenizerSpy(),
            model_loader=_raise_model,
        )


def test_infer_uses_label_map_authority_and_enforces_max_length_256(tmp_path: Path) -> None:
    release_path = _write_fake_release(tmp_path)
    tokenizer = _TokenizerSpy()
    model = _ModelSpy([0.2, 0.1, 3.2])
    service = PrimarySentimentInferenceService(
        release_path=release_path,
        tokenizer_loader=lambda *args, **kwargs: tokenizer,
        model_loader=lambda *args, **kwargs: model,
    )

    result = service.infer('The response text can be any length; truncation is a runtime concern.')

    assert model.eval_called is True
    assert tokenizer.calls == [
        {
            'text': 'The response text can be any length; truncation is a runtime concern.',
            'truncation': True,
            'max_length': 256,
            'return_tensors': 'pt',
        }
    ]
    assert result.primary_sentiment_label == 'positive'
    assert result.primary_confidence_score == pytest.approx(
        result.primary_sentiment_distribution['positive']
    )
    assert list(result.primary_sentiment_distribution) == ['positive', 'neutral', 'negative']
    assert sum(result.primary_sentiment_distribution.values()) == pytest.approx(1.0)


def test_infer_rejects_unexpected_logits_shape(tmp_path: Path) -> None:
    release_path = _write_fake_release(tmp_path)
    tokenizer = _TokenizerSpy()

    class _BadShapeModel(_ModelSpy):
        def __init__(self) -> None:
            super().__init__([0.2, 0.1, 3.2])
            self.logits = torch.tensor([[[0.2, 0.1, 3.2]]], dtype=torch.float32)

    service = PrimarySentimentInferenceService(
        release_path=release_path,
        tokenizer_loader=lambda *args, **kwargs: tokenizer,
        model_loader=lambda *args, **kwargs: _BadShapeModel(),
    )

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='Model logits shape does not match the primary sentiment contract',
    ):
        service.infer('shape mismatch')


def test_staged_release_produces_primary_output_shape() -> None:
    service = PrimarySentimentInferenceService(release_path=STAGED_RELEASE_PATH)

    result = service.infer(
        'This faculty member explains concepts clearly and keeps the class engaging.'
    )

    assert result.primary_sentiment_label in {'negative', 'neutral', 'positive'}
    assert 0.0 <= result.primary_confidence_score <= 1.0
    assert list(result.primary_sentiment_distribution) == ['positive', 'neutral', 'negative']
    assert set(result.primary_sentiment_distribution) == {'positive', 'neutral', 'negative'}
    assert sum(result.primary_sentiment_distribution.values()) == pytest.approx(1.0)


def test_build_gemini_sentiment_prompt_matches_pd4_contract() -> None:
    assert build_gemini_sentiment_prompt('Faculty feedback here.') == (
        'You are a sentiment scoring function.\n'
        'Analyze the input text and return only a JSON object with exactly three keys: '
        '"positive", "neutral", and "negative".\n'
        'Each value must be a float between 0.0 and 1.0.\n'
        'The three values must sum to 1.0.\n'
        'If the input text is empty or whitespace-only, return {"positive": 0.0, "neutral": 1.0, '
        '"negative": 0.0}.\n'
        'Do not return any other keys, text, explanation, markdown, or code fences.\n'
        'Input text:\n'
        'Faculty feedback here.\n'
        'Output format:\n'
        '{"positive": <float>, "neutral": <float>, "negative": <float>}'
    )


def test_neutral_gemini_sentiment_result_uses_exact_three_key_contract() -> None:
    result = neutral_gemini_sentiment_result()

    assert result.sentiment_label == 'neutral'
    assert result.confidence_score == 1.0
    assert result.sentiment_distribution == {
        'positive': 0.0,
        'neutral': 1.0,
        'negative': 0.0,
    }


def test_gemini_fallback_service_returns_neutral_for_empty_input_without_api_call() -> None:
    client = _GeminiClientSpy(
        response=_GeminiResponseStub(parsed={'positive': 0.1, 'neutral': 0.2, 'negative': 0.7})
    )
    service = GeminiSentimentFallbackService(
        api_key='test-key',
        model_name='gemini-2.5-flash-lite',
        client_factory=lambda **kwargs: client,
    )

    result = service.infer('   \n\t  ')

    assert client.calls == []
    assert result == GeminiSentimentInferenceResult(
        sentiment_label='neutral',
        confidence_score=1.0,
        sentiment_distribution={'positive': 0.0, 'neutral': 1.0, 'negative': 0.0},
    )


def test_gemini_fallback_service_sends_exact_prompt_and_json_mode() -> None:
    client = _GeminiClientSpy(
        response=_GeminiResponseStub(parsed={'positive': 0.15, 'neutral': 0.25, 'negative': 0.6})
    )
    service = GeminiSentimentFallbackService(
        api_key='test-key',
        model_name='gemini-2.5-flash-lite',
        client_factory=lambda **kwargs: client,
    )

    result = service.infer('Mixed but mostly negative feedback.')

    assert result == GeminiSentimentInferenceResult(
        sentiment_label='negative',
        confidence_score=0.6,
        sentiment_distribution={'positive': 0.15, 'neutral': 0.25, 'negative': 0.6},
    )
    assert len(client.calls) == 1
    call = client.calls[0]
    assert call['model'] == 'gemini-2.5-flash-lite'
    assert call['contents'] == build_gemini_sentiment_prompt('Mixed but mostly negative feedback.')
    assert call['config'].response_mime_type == 'application/json'
    assert call['config'].response_json_schema == {
        'type': 'object',
        'properties': {
            'positive': {'type': 'number', 'minimum': 0.0, 'maximum': 1.0},
            'neutral': {'type': 'number', 'minimum': 0.0, 'maximum': 1.0},
            'negative': {'type': 'number', 'minimum': 0.0, 'maximum': 1.0},
        },
        'required': ['positive', 'neutral', 'negative'],
        'additionalProperties': False,
    }


def test_gemini_fallback_service_accepts_integer_json_numbers() -> None:
    client = _GeminiClientSpy(
        response=_GeminiResponseStub(parsed={'positive': 1, 'neutral': 0, 'negative': 0})
    )
    service = GeminiSentimentFallbackService(
        api_key='test-key',
        model_name='gemini-2.5-flash-lite',
        client_factory=lambda **kwargs: client,
    )

    result = service.infer('Positive feedback to normalize.')

    assert result == GeminiSentimentInferenceResult(
        sentiment_label='positive',
        confidence_score=1.0,
        sentiment_distribution={'positive': 1.0, 'neutral': 0.0, 'negative': 0.0},
    )


def test_gemini_fallback_service_logs_success_with_outcome_and_target(caplog) -> None:
    client = _GeminiClientSpy(
        response=_GeminiResponseStub(parsed={'positive': 0.1, 'neutral': 0.2, 'negative': 0.7})
    )
    service = GeminiSentimentFallbackService(
        api_key='test-key',
        model_name='gemini-2.5-flash-lite',
        client_factory=lambda **kwargs: client,
    )

    with caplog.at_level(logging.INFO):
        service.infer(
            'Mixed but mostly negative feedback.',
            metadata={'analysis_target': 'keyphrase'},
        )

    assert 'Gemini sentiment fallback success (keyphrase)' in caplog.text
    assert '(pool=sentiment key=1/1).' in caplog.text


def test_gemini_fallback_service_logs_failure_with_error_category(caplog) -> None:
    client = _GeminiClientSpy(error=RuntimeError('boom'))
    service = GeminiSentimentFallbackService(
        api_key='test-key',
        model_name='gemini-2.5-flash-lite',
        client_factory=lambda **kwargs: client,
    )

    with caplog.at_level(logging.WARNING):
        with pytest.raises(GeminiSentimentError, match='Gemini sentiment request failed.'):
            service.infer('Needs fallback.', metadata={'analysis_target': 'response'})

    assert (
        'Gemini sentiment fallback failed (response): client_error [RuntimeError] boom'
        in caplog.text
    )
    assert '(pool=sentiment key=1/1).' in caplog.text


def test_gemini_fallback_service_short_circuits_pool_after_quota_error() -> None:
    quota_error = genai_errors.ClientError(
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
    first_client = _GeminiClientSpy(error=quota_error)
    second_client = _GeminiClientSpy(
        response=_GeminiResponseStub(parsed={'positive': 0.1, 'neutral': 0.8, 'negative': 0.1})
    )
    clients = iter([first_client, second_client])
    cooldown_store = GeminiCooldownStore(redis_connection=None)
    service = GeminiSentimentFallbackService(
        api_key=None,
        api_keys=['key-1', 'key-2'],
        model_name='gemini-2.5-flash-lite',
        client_factory=lambda **kwargs: next(clients),
        cooldown_store=cooldown_store,
    )

    with pytest.raises(GeminiSentimentError, match='cooling down'):
        service.infer('Below threshold feedback.')

    assert len(first_client.calls) == 1
    assert len(second_client.calls) == 0
    with pytest.raises(GeminiSentimentError, match='cooling down'):
        service.infer('Below threshold feedback again.')


def test_gemini_fallback_service_does_not_rotate_after_non_retryable_auth_error() -> None:
    forbidden_error = genai_errors.ClientError(
        403,
        {'error': {'code': 403, 'status': 'PERMISSION_DENIED', 'message': 'bad key'}},
    )
    first_client = _GeminiClientSpy(error=forbidden_error)
    service = GeminiSentimentFallbackService(
        api_key=None,
        api_keys=['key-1', 'key-2'],
        model_name='gemini-2.5-flash-lite',
        client_factory=lambda **kwargs: first_client,
        cooldown_store=GeminiCooldownStore(redis_connection=None),
    )

    with pytest.raises(GeminiSentimentError, match='Gemini sentiment request failed.'):
        service.infer('Below threshold feedback.')

    assert len(first_client.calls) == 1


def test_gemini_fallback_service_from_settings_prefers_sentiment_pool_over_legacy_key() -> None:
    settings = SimpleNamespace(
        gemini_api_keys_sentiment=['pool-key-1', 'pool-key-2'],
        gemini_api_key='legacy-key',
        analysis_pipeline_gemini_model='gemini-2.5-flash-lite',
    )

    service = GeminiSentimentFallbackService.from_settings(settings=settings)

    assert service._api_keys == ('pool-key-1', 'pool-key-2')


@pytest.mark.parametrize(
    ('response', 'message'),
    [
        (
            _GeminiResponseStub(
                parsed={'positive': 0.4, 'neutral': 0.3, 'negative': 0.3, 'extra': 0.0}
            ),
            'exactly positive, neutral, and negative keys',
        ),
        (
            _GeminiResponseStub(parsed={'positive': 0.4, 'neutral': 0.6}),
            'exactly positive, neutral, and negative keys',
        ),
        (
            _GeminiResponseStub(
                text=('```json\\n{"positive": 0.4, "neutral": 0.3, "negative": 0.3}\\n```')
            ),
            'not valid JSON',
        ),
        (
            _GeminiResponseStub(parsed={'positive': '1.0', 'neutral': 0.0, 'negative': 0.0}),
            'must be numeric',
        ),
        (
            _GeminiResponseStub(parsed={'positive': 1.2, 'neutral': -0.1, 'negative': -0.1}),
            'must be between 0.0 and 1.0',
        ),
        (
            _GeminiResponseStub(parsed={'positive': 0.4, 'neutral': 0.3, 'negative': 0.2}),
            'must sum to 1.0',
        ),
    ],
)
def test_gemini_fallback_service_rejects_malformed_payloads(
    response: _GeminiResponseStub,
    message: str,
) -> None:
    client = _GeminiClientSpy(response=response)
    service = GeminiSentimentFallbackService(
        api_key='test-key',
        model_name='gemini-2.5-flash-lite',
        client_factory=lambda **kwargs: client,
    )

    with pytest.raises(GeminiSentimentContractError, match=message):
        service.infer('Feedback to validate.')


def test_should_route_to_gemini_fallback_requires_enabled_and_strictly_below_threshold() -> None:
    enabled_settings = SimpleNamespace(
        analysis_pipeline_gemini_enabled=True,
        analysis_pipeline_primary_confidence_threshold=0.55,
    )
    disabled_settings = SimpleNamespace(
        analysis_pipeline_gemini_enabled=False,
        analysis_pipeline_primary_confidence_threshold=0.55,
    )

    assert should_route_to_gemini_fallback(
        settings=enabled_settings,
        primary_confidence_score=0.5499,
    )
    assert not should_route_to_gemini_fallback(
        settings=enabled_settings,
        primary_confidence_score=0.55,
    )
    assert not should_route_to_gemini_fallback(
        settings=disabled_settings,
        primary_confidence_score=0.2,
    )


def test_authoritative_sentiment_service_preserves_primary_fields_on_gemini_success() -> None:
    settings = SimpleNamespace(
        analysis_pipeline_gemini_enabled=True,
        analysis_pipeline_primary_confidence_threshold=0.55,
    )
    primary_service = _PrimaryServiceStub(
        PrimarySentimentInferenceResult(
            primary_sentiment_label='positive',
            primary_confidence_score=0.4,
            primary_sentiment_distribution={
                'positive': 0.4,
                'neutral': 0.35,
                'negative': 0.25,
            },
        )
    )
    gemini_service = _GeminiServiceStub(
        result=GeminiSentimentInferenceResult(
            sentiment_label='neutral',
            confidence_score=0.7,
            sentiment_distribution={
                'positive': 0.15,
                'neutral': 0.7,
                'negative': 0.15,
            },
        )
    )
    service = AuthoritativeSentimentService(
        settings=settings,
        primary_service=primary_service,
        gemini_service=gemini_service,
    )

    result = service.analyze('Needs fallback', metadata={'run_id': 7})

    assert primary_service.infer_calls == ['Needs fallback']
    assert gemini_service.calls == [{'text': 'Needs fallback', 'metadata': {'run_id': 7}}]
    assert result.primary_sentiment_label == 'positive'
    assert result.primary_confidence_score == 0.4
    assert result.primary_sentiment_distribution == {
        'positive': 0.4,
        'neutral': 0.35,
        'negative': 0.25,
    }
    assert result.sentiment_label == 'neutral'
    assert result.confidence_score == 0.7
    assert result.sentiment_distribution == {
        'positive': 0.15,
        'neutral': 0.7,
        'negative': 0.15,
    }
    assert result.analysis_source == 'gemini'
    assert result.low_confidence is False


def test_authoritative_sentiment_service_uses_primary_fallback_on_gemini_failure() -> None:
    settings = SimpleNamespace(
        analysis_pipeline_gemini_enabled=True,
        analysis_pipeline_primary_confidence_threshold=0.55,
    )
    primary_result = PrimarySentimentInferenceResult(
        primary_sentiment_label='positive',
        primary_confidence_score=0.4,
        primary_sentiment_distribution={
            'positive': 0.4,
            'neutral': 0.35,
            'negative': 0.25,
        },
    )
    primary_service = _PrimaryServiceStub(primary_result)
    gemini_service = _GeminiServiceStub(
        error=GeminiSentimentError(
            'client failed',
            error_category='client_error',
        )
    )
    service = AuthoritativeSentimentService(
        settings=settings,
        primary_service=primary_service,
        gemini_service=gemini_service,
    )

    result = service.analyze('Needs fallback')

    assert result.primary_sentiment_label == primary_result.primary_sentiment_label
    assert result.primary_confidence_score == primary_result.primary_confidence_score
    assert result.primary_sentiment_distribution == primary_result.primary_sentiment_distribution
    assert result.sentiment_label == primary_result.primary_sentiment_label
    assert result.confidence_score == primary_result.primary_confidence_score
    assert result.sentiment_distribution == primary_result.primary_sentiment_distribution
    assert result.analysis_source == 'primary_fallback'
    assert result.low_confidence is True
