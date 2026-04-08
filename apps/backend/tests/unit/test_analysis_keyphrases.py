from __future__ import annotations

from dataclasses import dataclass

import pytest
from app.core.config import Settings
from app.services.evaluations.analysis_keyphrases import (
    AnalysisKeyphraseAssetError,
    AnalysisKeyphraseService,
    KeyphraseAnalysisResult,
)
from app.services.evaluations.analysis_sentiment import AuthoritativeSentimentResult


@dataclass(frozen=True, slots=True)
class _FakeToken:
    text: str
    lemma_: str
    is_alpha: bool = True
    is_space: bool = False


class _FakeNlp:
    def __init__(self, mappings: dict[str, list[_FakeToken]]) -> None:
        self._mappings = mappings

    def __call__(self, text: str) -> list[_FakeToken]:
        return self._mappings[text]


class _FakeKeywordExtractor:
    def __init__(self, results: list[tuple[str, float]]) -> None:
        self._results = results
        self.calls: list[dict[str, object]] = []

    def extract_keywords(
        self,
        docs: str,
        *,
        candidates=None,
        keyphrase_ngram_range=(1, 1),
        stop_words='english',
        top_n=5,
    ) -> list[tuple[str, float]]:
        self.calls.append(
            {
                'docs': docs,
                'keyphrase_ngram_range': keyphrase_ngram_range,
                'stop_words': stop_words,
                'top_n': top_n,
            }
        )
        return list(self._results)


class _FakeSentimentService:
    def __init__(self, results: dict[str, AuthoritativeSentimentResult]) -> None:
        self._results = results
        self.calls: list[dict[str, object] | None] = []

    def analyze(
        self,
        text: str,
        *,
        metadata: dict[str, object] | None = None,
    ) -> AuthoritativeSentimentResult:
        self.calls.append({'text': text, 'metadata': metadata})
        return self._results[text]


def _build_result(
    *,
    primary_label: str,
    primary_confidence: float,
    primary_distribution: dict[str, float],
    label: str,
    confidence: float,
    distribution: dict[str, float],
    analysis_source: str,
    low_confidence: bool,
) -> AuthoritativeSentimentResult:
    return AuthoritativeSentimentResult(
        primary_sentiment_label=primary_label,
        primary_confidence_score=primary_confidence,
        primary_sentiment_distribution=primary_distribution,
        sentiment_label=label,
        confidence_score=confidence,
        sentiment_distribution=distribution,
        analysis_source=analysis_source,
        low_confidence=low_confidence,
    )


def test_keyphrase_analysis_extracts_routes_and_normalizes_exactly() -> None:
    extractor = _FakeKeywordExtractor(
        [
            ('clarity', 0.91),
            ('active listening', 0.83),
            ('steady guidance', 0.79),
        ]
    )
    nlp = _FakeNlp(
        {
            'clarity': [_FakeToken(text='clarity', lemma_='clarity')],
            'active listening': [
                _FakeToken(text='active', lemma_='active'),
                _FakeToken(text='listening', lemma_='listen'),
            ],
            'steady guidance': [
                _FakeToken(text='steady', lemma_='steady'),
                _FakeToken(text='guidance', lemma_='guidance'),
            ],
        }
    )
    sentiment_service = _FakeSentimentService(
        {
            'active listening': _build_result(
                primary_label='positive',
                primary_confidence=0.81,
                primary_distribution={'positive': 0.81, 'neutral': 0.14, 'negative': 0.05},
                label='positive',
                confidence=0.81,
                distribution={'positive': 0.81, 'neutral': 0.14, 'negative': 0.05},
                analysis_source='primary',
                low_confidence=False,
            ),
            'steady guidance': _build_result(
                primary_label='positive',
                primary_confidence=0.42,
                primary_distribution={'positive': 0.42, 'neutral': 0.33, 'negative': 0.25},
                label='neutral',
                confidence=0.7,
                distribution={'positive': 0.15, 'neutral': 0.7, 'negative': 0.15},
                analysis_source='gemini',
                low_confidence=False,
            ),
        }
    )
    service = AnalysisKeyphraseService(
        extractor=extractor,
        nlp=nlp,
        sentiment_service=sentiment_service,
        top_k=5,
    )

    results = service.analyze_answer(
        'The faculty showed clarity with active listening and steady guidance.',
        parent_sentiment_label='positive',
        metadata={'run_id': 44, 'response_id': 88, 'submission_item_id': 99},
    )

    assert results == (
        KeyphraseAnalysisResult(
            keyphrase_text='clarity',
            normalized_keyphrase='clarity',
            sentiment_source='inherited',
            sentiment_label='positive',
            analysis_source=None,
            confidence_score=None,
            low_confidence=False,
        ),
        KeyphraseAnalysisResult(
            keyphrase_text='active listening',
            normalized_keyphrase='active listen',
            sentiment_source='analyzed',
            sentiment_label='positive',
            analysis_source='primary',
            confidence_score=0.81,
            low_confidence=False,
        ),
        KeyphraseAnalysisResult(
            keyphrase_text='steady guidance',
            normalized_keyphrase='steady guidance',
            sentiment_source='analyzed',
            sentiment_label='neutral',
            analysis_source='gemini',
            confidence_score=0.7,
            low_confidence=False,
        ),
    )
    assert extractor.calls == [
        {
            'docs': 'The faculty showed clarity with active listening and steady guidance.',
            'keyphrase_ngram_range': (1, 2),
            'stop_words': None,
            'top_n': 5,
        }
    ]
    assert sentiment_service.calls == [
        {
            'text': 'active listening',
            'metadata': {
                'run_id': 44,
                'response_id': 88,
                'submission_item_id': 99,
                'analysis_target': 'keyphrase',
                'keyphrase_index': 1,
            },
        },
        {
            'text': 'steady guidance',
            'metadata': {
                'run_id': 44,
                'response_id': 88,
                'submission_item_id': 99,
                'analysis_target': 'keyphrase',
                'keyphrase_index': 2,
            },
        },
    ]


def test_normalize_for_frequency_falls_back_to_lowercase_when_lemma_is_not_trustworthy() -> None:
    service = AnalysisKeyphraseService(
        extractor=_FakeKeywordExtractor([]),
        nlp=_FakeNlp(
            {
                'mahusay teaching': [
                    _FakeToken(text='mahusay', lemma_=''),
                    _FakeToken(text='teaching', lemma_='teach'),
                ]
            }
        ),
        sentiment_service=_FakeSentimentService({}),
        top_k=5,
    )

    assert service.normalize_for_frequency('Mahusay Teaching') == 'mahusay teaching'


def test_count_frequencies_groups_on_normalized_keyphrase() -> None:
    service = AnalysisKeyphraseService(
        extractor=_FakeKeywordExtractor([]),
        nlp=_FakeNlp({}),
        sentiment_service=_FakeSentimentService({}),
        top_k=5,
    )

    counts = service.count_frequencies(
        (
            KeyphraseAnalysisResult(
                keyphrase_text='Teaching Methods',
                normalized_keyphrase='teach method',
                sentiment_source='analyzed',
                sentiment_label='positive',
                analysis_source='primary',
                confidence_score=0.9,
                low_confidence=False,
            ),
            KeyphraseAnalysisResult(
                keyphrase_text='Teaching Method',
                normalized_keyphrase='teach method',
                sentiment_source='analyzed',
                sentiment_label='positive',
                analysis_source='primary',
                confidence_score=0.88,
                low_confidence=False,
            ),
            KeyphraseAnalysisResult(
                keyphrase_text='Clarity',
                normalized_keyphrase='clarity',
                sentiment_source='inherited',
                sentiment_label='positive',
                analysis_source=None,
                confidence_score=None,
                low_confidence=False,
            ),
        )
    )

    assert counts == {'teach method': 2, 'clarity': 1}


def test_keyphrase_analysis_skips_domain_generic_terms_before_persistence() -> None:
    extractor = _FakeKeywordExtractor(
        [
            ('faculty', 0.95),
            ('clear guidance', 0.88),
        ]
    )
    nlp = _FakeNlp(
        {
            'faculty': [_FakeToken(text='faculty', lemma_='faculty')],
            'clear guidance': [
                _FakeToken(text='clear', lemma_='clear'),
                _FakeToken(text='guidance', lemma_='guidance'),
            ],
        }
    )
    sentiment_service = _FakeSentimentService(
        {
            'clear guidance': _build_result(
                primary_label='positive',
                primary_confidence=0.77,
                primary_distribution={'positive': 0.77, 'neutral': 0.18, 'negative': 0.05},
                label='positive',
                confidence=0.77,
                distribution={'positive': 0.77, 'neutral': 0.18, 'negative': 0.05},
                analysis_source='primary',
                low_confidence=False,
            )
        }
    )
    service = AnalysisKeyphraseService(
        extractor=extractor,
        nlp=nlp,
        sentiment_service=sentiment_service,
        top_k=5,
    )

    results = service.analyze_answer(
        'Faculty feedback mentioned faculty and clear guidance.',
        parent_sentiment_label='positive',
        metadata={'run_id': 17},
    )

    assert results == (
        KeyphraseAnalysisResult(
            keyphrase_text='clear guidance',
            normalized_keyphrase='clear guidance',
            sentiment_source='analyzed',
            sentiment_label='positive',
            analysis_source='primary',
            confidence_score=0.77,
            low_confidence=False,
        ),
    )
    assert sentiment_service.calls == [
        {
            'text': 'clear guidance',
            'metadata': {
                'run_id': 17,
                'analysis_target': 'keyphrase',
                'keyphrase_index': 1,
            },
        }
    ]


def test_count_frequencies_excludes_domain_generic_keyphrases() -> None:
    service = AnalysisKeyphraseService(
        extractor=_FakeKeywordExtractor([]),
        nlp=_FakeNlp({}),
        sentiment_service=_FakeSentimentService({}),
        top_k=5,
    )

    counts = service.count_frequencies(
        (
            KeyphraseAnalysisResult(
                keyphrase_text='Faculty',
                normalized_keyphrase='faculty',
                sentiment_source='inherited',
                sentiment_label='positive',
                analysis_source=None,
                confidence_score=None,
                low_confidence=False,
            ),
            KeyphraseAnalysisResult(
                keyphrase_text='Clear Guidance',
                normalized_keyphrase='clear guidance',
                sentiment_source='analyzed',
                sentiment_label='positive',
                analysis_source='primary',
                confidence_score=0.86,
                low_confidence=False,
            ),
            KeyphraseAnalysisResult(
                keyphrase_text='Clear Guidance',
                normalized_keyphrase='clear guidance',
                sentiment_source='analyzed',
                sentiment_label='positive',
                analysis_source='primary',
                confidence_score=0.79,
                low_confidence=False,
            ),
        )
    )

    assert counts == {'clear guidance': 2}


def test_from_settings_requires_local_assets_and_uses_local_only_sentence_transformer() -> None:
    settings = Settings(_env_file=None)
    recorded: dict[str, object] = {}

    def _fake_sentence_transformer_factory(*, model_name: str):
        recorded['model_name'] = model_name
        recorded['local_files_only'] = True
        return object()

    def _fake_keybert_factory(*, embedding_model: object):
        recorded['embedding_model'] = embedding_model
        return _FakeKeywordExtractor([])

    def _fake_spacy_loader(*, model_name: str):
        recorded['spacy_model_name'] = model_name
        return _FakeNlp({})

    service = AnalysisKeyphraseService.from_settings(
        settings=settings,
        sentiment_service=_FakeSentimentService({}),
        sentence_transformer_factory=_fake_sentence_transformer_factory,
        keybert_factory=_fake_keybert_factory,
        spacy_loader=_fake_spacy_loader,
    )

    assert isinstance(service, AnalysisKeyphraseService)
    assert recorded == {
        'model_name': 'sentence-transformers/paraphrase-xlm-r-multilingual-v1',
        'local_files_only': True,
        'embedding_model': recorded['embedding_model'],
        'spacy_model_name': 'en_core_web_sm',
    }

    with pytest.raises(AnalysisKeyphraseAssetError, match='must already be available locally'):
        AnalysisKeyphraseService.from_settings(
            settings=settings,
            sentiment_service=_FakeSentimentService({}),
            sentence_transformer_factory=lambda *, model_name: (_ for _ in ()).throw(
                RuntimeError(model_name)
            ),
            keybert_factory=_fake_keybert_factory,
            spacy_loader=_fake_spacy_loader,
        )
