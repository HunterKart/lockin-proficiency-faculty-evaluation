from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

import pytest
from app.services.evaluations import analysis_sentiment
from app.services.evaluations.analysis_sentiment import (
    AnalysisSentimentReleaseError,
    AuthoritativeSentimentService,
    PreparedPrimarySentimentText,
    PrimarySentimentInferenceResult,
    PrimarySentimentInferenceService,
)


class _FakeTokenizer:
    def encode(
        self,
        text: str,
        *,
        add_special_tokens: bool = True,
        truncation: bool = False,
        max_length: int | None = None,
    ) -> list[int]:
        _ = (add_special_tokens, truncation, max_length)
        return list(range(len(text.split())))

    def decode(
        self,
        token_ids: list[int],
        *,
        skip_special_tokens: bool = False,
        clean_up_tokenization_spaces: bool = True,
    ) -> str:
        _ = (skip_special_tokens, clean_up_tokenization_spaces)
        return ' '.join(f'tok-{token_id}' for token_id in token_ids)

    def __call__(
        self,
        text: str,
        *,
        truncation: bool,
        max_length: int,
        return_tensors: str,
    ) -> dict[str, object]:
        _ = (text, truncation, max_length, return_tensors)
        return {'input_ids': [[1, 2, 3]]}


class _FakeModel:
    config = SimpleNamespace(num_labels=3)

    def eval(self) -> None:
        return None


class _StubPrimaryService:
    def __init__(self, result: PrimarySentimentInferenceResult) -> None:
        self._result = result

    def prepare_text(self, text: str) -> PreparedPrimarySentimentText:
        return PreparedPrimarySentimentText(text=text, truncated=False)

    def infer(self, text: str) -> PrimarySentimentInferenceResult:
        _ = text
        return self._result


def test_resolve_model_release_path_requires_release_name() -> None:
    settings = SimpleNamespace(
        analysis_pipeline_model_root='models/sentiment/releases',
        analysis_pipeline_model_release_name='../bad',
    )

    with pytest.raises(
        AnalysisSentimentReleaseError,
        match='staged local release name',
    ):
        analysis_sentiment.resolve_model_release_path(settings=settings)


def test_primary_sentiment_prepare_text_truncates_to_runtime_max_length(
    monkeypatch,
) -> None:
    monkeypatch.setattr(
        analysis_sentiment,
        '_load_release_metadata',
        lambda release_path: analysis_sentiment._ReleaseMetadata(
            label_order=('negative', 'neutral', 'positive')
        ),
    )
    service = PrimarySentimentInferenceService(
        release_path=Path('/tmp/fake-release'),
        tokenizer_loader=lambda *args, **kwargs: _FakeTokenizer(),
        model_loader=lambda *args, **kwargs: _FakeModel(),
    )

    prepared = service.prepare_text(' '.join(f'token-{index}' for index in range(400)))

    assert prepared.truncated is True
    assert len(prepared.text.split()) == analysis_sentiment._RUNTIME_MAX_LENGTH


def test_authoritative_sentiment_service_keeps_primary_contract_when_low_confidence() -> None:
    result = PrimarySentimentInferenceResult(
        primary_sentiment_label='neutral',
        primary_confidence_score=0.42,
        primary_sentiment_distribution={
            'positive': 0.25,
            'neutral': 0.42,
            'negative': 0.33,
        },
    )
    service = AuthoritativeSentimentService(
        settings=SimpleNamespace(analysis_pipeline_primary_confidence_threshold=0.55),
        primary_service=_StubPrimaryService(result),
    )

    authoritative = service.analyze('feedback')

    assert authoritative.analysis_source == 'primary'
    assert authoritative.low_confidence is True
    assert authoritative.sentiment_label == 'neutral'
    assert authoritative.confidence_score == pytest.approx(0.42)
    assert authoritative.sentiment_distribution == result.primary_sentiment_distribution


def test_authoritative_sentiment_service_keeps_primary_contract_when_confident() -> None:
    result = PrimarySentimentInferenceResult(
        primary_sentiment_label='positive',
        primary_confidence_score=0.88,
        primary_sentiment_distribution={
            'positive': 0.88,
            'neutral': 0.07,
            'negative': 0.05,
        },
    )
    service = AuthoritativeSentimentService(
        settings=SimpleNamespace(analysis_pipeline_primary_confidence_threshold=0.55),
        primary_service=_StubPrimaryService(result),
    )

    authoritative = service.analyze('feedback')

    assert authoritative.analysis_source == 'primary'
    assert authoritative.low_confidence is False
    assert authoritative.sentiment_label == 'positive'
