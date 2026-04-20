from __future__ import annotations

from collections.abc import Callable

import app.services.evaluations.analysis_keyphrases as analysis_keyphrase_service
from app.services.evaluations.analysis_keyphrases import KeyphraseAnalysisResult


class FakeKeyphraseService:
    def __init__(
        self,
        *,
        result_factory: Callable[[str, str], tuple[KeyphraseAnalysisResult, ...]],
    ) -> None:
        self._result_factory = result_factory
        self.calls: list[dict[str, object] | None] = []

    def analyze_answer(
        self,
        text: str,
        *,
        parent_sentiment_label: str,
        metadata: dict[str, object] | None = None,
    ) -> tuple[KeyphraseAnalysisResult, ...]:
        self.calls.append(
            {
                'text': text,
                'parent_sentiment_label': parent_sentiment_label,
                'metadata': metadata,
            }
        )
        return self._result_factory(text, parent_sentiment_label)


def patch_noop_keyphrase_service(monkeypatch) -> FakeKeyphraseService:
    fake_service = FakeKeyphraseService(result_factory=lambda text, parent: ())
    monkeypatch.setattr(
        analysis_keyphrase_service.AnalysisKeyphraseService,
        'validate_runtime_assets',
        classmethod(lambda cls, *, settings: None),
    )
    monkeypatch.setattr(
        analysis_keyphrase_service.AnalysisKeyphraseService,
        'from_settings',
        classmethod(lambda cls, *, settings, sentiment_service: fake_service),
    )
    return fake_service


def patch_generic_keyphrase_service(
    monkeypatch,
) -> FakeKeyphraseService:
    def _result_factory(
        text: str, parent_sentiment_label: str
    ) -> tuple[KeyphraseAnalysisResult, ...]:
        return (
            KeyphraseAnalysisResult(
                keyphrase_text='clarity',
                normalized_keyphrase='clarity',
                sentiment_source='inherited',
                sentiment_label=parent_sentiment_label,
                analysis_source=None,
                confidence_score=None,
                low_confidence=False,
            ),
            KeyphraseAnalysisResult(
                keyphrase_text='steady guidance',
                normalized_keyphrase='steady guidance',
                sentiment_source='inherited',
                sentiment_label=parent_sentiment_label,
                analysis_source=None,
                confidence_score=None,
                low_confidence=False,
            ),
        )

    fake_service = FakeKeyphraseService(result_factory=_result_factory)
    monkeypatch.setattr(
        analysis_keyphrase_service.AnalysisKeyphraseService,
        'validate_runtime_assets',
        classmethod(lambda cls, *, settings: None),
    )
    monkeypatch.setattr(
        analysis_keyphrase_service.AnalysisKeyphraseService,
        'from_settings',
        classmethod(lambda cls, *, settings, sentiment_service: fake_service),
    )
    return fake_service


__all__ = [
    'FakeKeyphraseService',
    'patch_generic_keyphrase_service',
    'patch_noop_keyphrase_service',
]
