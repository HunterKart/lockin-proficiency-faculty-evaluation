from __future__ import annotations

from types import SimpleNamespace

import pytest
from app.services.evaluations.analysis_keyphrases import (
    AnalysisKeyphraseService,
    AnalysisKeyphraseSpacyModelError,
    is_low_signal_keyphrase,
)


class _Token:
    def __init__(self, text: str, lemma: str, pos: str, *, is_stop: bool = False) -> None:
        self.text = text
        self.lemma_ = lemma
        self.pos_ = pos
        self.is_alpha = text.isalpha()
        self.is_space = False
        self.is_stop = is_stop


def _fake_nlp(text: str) -> list[_Token]:
    mapping = {
        'clear': ('clear', 'ADJ'),
        'explanations': ('explanation', 'NOUN'),
        'helpful': ('helpful', 'ADJ'),
        'timely': ('timely', 'ADJ'),
        'feedback': ('feedback', 'NOUN'),
        'sir': ('sir', 'NOUN'),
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

    normalized = [item.normalized_keyphrase for item in results]

    assert normalized[:2] == ['clear explanation', 'timely feedback']
    assert 'clear' not in normalized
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


def test_analyze_answer_filters_low_signal_terms_and_honorific_phrases() -> None:
    service = AnalysisKeyphraseService(
        nlp=_fake_nlp,
        sentiment_service=object(),
        top_k=5,
    )

    results = service.analyze_answer(
        'sir helpful feedback clear explanations',
        parent_sentiment_label='positive',
    )

    normalized = [item.normalized_keyphrase for item in results]

    assert normalized[:2] == ['helpful feedback', 'clear explanation']
    assert 'sir' not in normalized
    assert all('sir ' not in item for item in normalized)


def test_is_low_signal_keyphrase_blocks_honorific_and_filler_terms() -> None:
    assert is_low_signal_keyphrase('sir') is True
    assert is_low_signal_keyphrase('miss nikki') is True
    assert is_low_signal_keyphrase('time') is True
    assert is_low_signal_keyphrase('clear guidance') is False
