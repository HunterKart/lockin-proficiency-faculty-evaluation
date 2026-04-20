from __future__ import annotations

from types import SimpleNamespace

import pytest
from app.services.evaluations.analysis_keyphrases import (
    AnalysisKeyphraseService,
    AnalysisKeyphraseSpacyModelError,
)


class _Token:
    def __init__(self, text: str, lemma: str, pos: str) -> None:
        self.text = text
        self.lemma_ = lemma
        self.pos_ = pos
        self.is_alpha = text.isalpha()
        self.is_space = False


def _fake_nlp(text: str) -> list[_Token]:
    mapping = {
        'clear': ('clear', 'ADJ'),
        'explanations': ('explanation', 'NOUN'),
        'timely': ('timely', 'ADJ'),
        'feedback': ('feedback', 'NOUN'),
        'teacher': ('teacher', 'NOUN'),
    }
    tokens: list[_Token] = []
    for part in text.split():
        lemma, pos = mapping.get(part.lower(), (part.lower(), 'NOUN'))
        tokens.append(_Token(part, lemma, pos))
    return tokens


def test_analyze_answer_returns_inherited_sentiment_for_spacy_candidates() -> None:
    service = AnalysisKeyphraseService(
        nlp=_fake_nlp,
        sentiment_service=object(),
        top_k=3,
    )

    results = service.analyze_answer(
        'clear explanations timely feedback teacher',
        parent_sentiment_label='positive',
    )

    assert [item.normalized_keyphrase for item in results] == [
        'clear',
        'clear explanation',
        'explanation',
    ]
    assert all(item.sentiment_source == 'inherited' for item in results)
    assert all(item.analysis_source is None for item in results)
    assert all(item.sentiment_label == 'positive' for item in results)


def test_normalize_for_frequency_lemmatizes_spacy_tokens() -> None:
    service = AnalysisKeyphraseService(
        nlp=_fake_nlp,
        sentiment_service=object(),
        top_k=5,
    )

    assert service.normalize_for_frequency('clear explanations') == 'clear explanation'


def test_validate_runtime_assets_requires_local_spacy_model() -> None:
    with pytest.raises(AnalysisKeyphraseSpacyModelError, match='must already be available'):
        AnalysisKeyphraseService.validate_runtime_assets(
            settings=SimpleNamespace(analysis_pipeline_spacy_model_name='missing-model'),
            spacy_loader=lambda *, model_name: (_ for _ in ()).throw(RuntimeError(model_name)),
        )


def test_analyze_answer_skips_overlong_candidates() -> None:
    service = AnalysisKeyphraseService(
        nlp=_fake_nlp,
        sentiment_service=object(),
        top_k=5,
    )

    results = service.analyze_answer('a' * 260, parent_sentiment_label='neutral')

    assert results == ()
