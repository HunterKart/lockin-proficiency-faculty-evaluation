from __future__ import annotations

from collections import Counter
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any, Protocol

if TYPE_CHECKING:
    from app.services.evaluations.analysis_sentiment import AuthoritativeSentimentService

_KEYPHRASE_NGRAM_RANGE = (1, 2)
_STOP_WORDS = None
_SPACY_INVALID_LEMMAS = {'', '-pron-'}
_DOMAIN_GENERIC_KEYPHRASES = frozenset(
    {
        'department',
        'faculty',
        'faculty member',
        'instructor',
        'student',
        'subject',
        'teacher',
    }
)


class _KeywordExtractor(Protocol):
    def extract_keywords(
        self,
        docs: str,
        *,
        candidates: list[str] | None = None,
        keyphrase_ngram_range: tuple[int, int] = (1, 1),
        stop_words: str | list[str] | None = 'english',
        top_n: int = 5,
    ) -> list[tuple[str, float]]: ...


class _Token(Protocol):
    text: str
    lemma_: str
    is_alpha: bool
    is_space: bool


class _LanguagePipeline(Protocol):
    def __call__(self, text: str) -> Sequence[_Token]: ...


@dataclass(frozen=True, slots=True)
class KeyphraseAnalysisResult:
    keyphrase_text: str
    normalized_keyphrase: str
    sentiment_source: str
    sentiment_label: str
    analysis_source: str | None
    confidence_score: float | None
    low_confidence: bool


class AnalysisKeyphraseError(RuntimeError):
    """Base error for keyphrase extraction and normalization."""


class AnalysisKeyphraseAssetError(AnalysisKeyphraseError):
    """Raised when required local keyphrase assets are unavailable."""


class AnalysisKeyphraseEmbedderAssetError(AnalysisKeyphraseAssetError):
    """Raised when the configured embedding model is unavailable locally."""


class AnalysisKeyphraseSpacyModelError(AnalysisKeyphraseAssetError):
    """Raised when the configured spaCy model is unavailable locally."""


def is_domain_generic_keyphrase(value: str | None) -> bool:
    if value is None:
        return False

    normalized_value = ' '.join(part for part in str(value).strip().lower().split())
    if not normalized_value:
        return False
    return normalized_value in _DOMAIN_GENERIC_KEYPHRASES


def _build_sentence_transformer(*, model_name: str) -> Any:
    from sentence_transformers import SentenceTransformer

    return SentenceTransformer(model_name, local_files_only=True)


def _build_keybert(*, embedding_model: Any) -> _KeywordExtractor:
    from keybert import KeyBERT

    return KeyBERT(model=embedding_model)


def _load_spacy_model(*, model_name: str) -> _LanguagePipeline:
    import spacy

    return spacy.load(model_name)


class AnalysisKeyphraseService:
    @classmethod
    def _load_runtime_assets(
        cls,
        *,
        settings: Any,
        sentence_transformer_factory: Callable[..., Any] | None = None,
        keybert_factory: Callable[..., _KeywordExtractor] | None = None,
        spacy_loader: Callable[..., _LanguagePipeline] | None = None,
    ) -> tuple[_KeywordExtractor, _LanguagePipeline]:
        sentence_transformer_factory = sentence_transformer_factory or _build_sentence_transformer
        keybert_factory = keybert_factory or _build_keybert
        spacy_loader = spacy_loader or _load_spacy_model

        model_name = str(settings.analysis_pipeline_keybert_model_name)
        spacy_model_name = str(settings.analysis_pipeline_spacy_model_name)
        try:
            embedding_model = sentence_transformer_factory(model_name=model_name)
            extractor = keybert_factory(embedding_model=embedding_model)
        except Exception as exc:  # pragma: no cover - dependency/runtime surface varies
            raise AnalysisKeyphraseEmbedderAssetError(
                'The configured KeyBERT embedder must already be available locally before '
                'analysis-ml starts. Runtime downloads are not allowed.'
            ) from exc

        try:
            nlp = spacy_loader(model_name=spacy_model_name)
        except Exception as exc:  # pragma: no cover - dependency/runtime surface varies
            raise AnalysisKeyphraseSpacyModelError(
                'The configured spaCy model must already be available locally before '
                'analysis-ml starts. Runtime downloads are not allowed.'
            ) from exc

        return extractor, nlp

    def __init__(
        self,
        *,
        extractor: _KeywordExtractor,
        nlp: _LanguagePipeline,
        sentiment_service: AuthoritativeSentimentService,
        top_k: int,
    ) -> None:
        if top_k < 1:
            raise ValueError('Keyphrase top_k must be at least 1.')
        self._extractor = extractor
        self._nlp = nlp
        self._sentiment_service = sentiment_service
        self._top_k = top_k

    @classmethod
    def from_settings(
        cls,
        *,
        settings: Any,
        sentiment_service: AuthoritativeSentimentService,
        sentence_transformer_factory: Callable[..., Any] | None = None,
        keybert_factory: Callable[..., _KeywordExtractor] | None = None,
        spacy_loader: Callable[..., _LanguagePipeline] | None = None,
    ) -> AnalysisKeyphraseService:
        extractor, nlp = cls._load_runtime_assets(
            settings=settings,
            sentence_transformer_factory=sentence_transformer_factory,
            keybert_factory=keybert_factory,
            spacy_loader=spacy_loader,
        )

        return cls(
            extractor=extractor,
            nlp=nlp,
            sentiment_service=sentiment_service,
            top_k=int(settings.analysis_pipeline_keyphrase_top_k),
        )

    @classmethod
    def validate_runtime_assets(
        cls,
        *,
        settings: Any,
        sentence_transformer_factory: Callable[..., Any] | None = None,
        keybert_factory: Callable[..., _KeywordExtractor] | None = None,
        spacy_loader: Callable[..., _LanguagePipeline] | None = None,
    ) -> None:
        cls._load_runtime_assets(
            settings=settings,
            sentence_transformer_factory=sentence_transformer_factory,
            keybert_factory=keybert_factory,
            spacy_loader=spacy_loader,
        )

    def analyze_answer(
        self,
        text: str,
        *,
        parent_sentiment_label: str,
        metadata: Mapping[str, object] | None = None,
    ) -> tuple[KeyphraseAnalysisResult, ...]:
        extracted = self._extractor.extract_keywords(
            text,
            keyphrase_ngram_range=_KEYPHRASE_NGRAM_RANGE,
            stop_words=_STOP_WORDS,
            top_n=self._top_k,
        )

        results: list[KeyphraseAnalysisResult] = []
        for index, candidate in enumerate(extracted):
            keyphrase_text = self._normalize_surface_text(candidate[0])
            if not keyphrase_text:
                continue
            normalized_keyphrase = self.normalize_for_frequency(keyphrase_text)
            if not normalized_keyphrase or is_domain_generic_keyphrase(normalized_keyphrase):
                continue

            if self._is_single_word_keyphrase(keyphrase_text):
                results.append(
                    KeyphraseAnalysisResult(
                        keyphrase_text=keyphrase_text,
                        normalized_keyphrase=normalized_keyphrase,
                        sentiment_source='inherited',
                        sentiment_label=parent_sentiment_label,
                        analysis_source=None,
                        confidence_score=None,
                        low_confidence=False,
                    )
                )
                continue

            keyphrase_metadata = dict(metadata or {})
            keyphrase_metadata['analysis_target'] = 'keyphrase'
            keyphrase_metadata['keyphrase_index'] = index

            sentiment_result = self._sentiment_service.analyze(
                keyphrase_text,
                metadata=keyphrase_metadata,
            )
            results.append(
                KeyphraseAnalysisResult(
                    keyphrase_text=keyphrase_text,
                    normalized_keyphrase=normalized_keyphrase,
                    sentiment_source='analyzed',
                    sentiment_label=sentiment_result.sentiment_label,
                    analysis_source=sentiment_result.analysis_source,
                    confidence_score=sentiment_result.confidence_score,
                    low_confidence=sentiment_result.low_confidence,
                )
            )

        return tuple(results)

    def normalize_for_frequency(self, keyphrase_text: str) -> str:
        lowered = self._normalize_surface_text(keyphrase_text).lower()
        if not lowered:
            return ''

        normalized_tokens: list[str] = []
        for token in self._nlp(lowered):
            if bool(getattr(token, 'is_space', False)):
                continue

            token_text = str(getattr(token, 'text', '')).strip().lower()
            if not token_text:
                continue

            if bool(getattr(token, 'is_alpha', False)):
                lemma = str(getattr(token, 'lemma_', '')).strip().lower()
                if not self._is_trustworthy_lemma(lemma):
                    return lowered
                normalized_tokens.append(lemma)
            else:
                normalized_tokens.append(token_text)

        if not normalized_tokens:
            return lowered
        return ' '.join(normalized_tokens)

    def count_frequencies(self, keyphrases: Sequence[KeyphraseAnalysisResult]) -> dict[str, int]:
        counts = Counter(
            result.normalized_keyphrase
            for result in keyphrases
            if result.normalized_keyphrase
            and not is_domain_generic_keyphrase(result.normalized_keyphrase)
        )
        return dict(counts)

    def _is_single_word_keyphrase(self, value: str) -> bool:
        return len(value.split()) == 1

    def _is_trustworthy_lemma(self, value: str) -> bool:
        return value not in _SPACY_INVALID_LEMMAS and any(
            character.isalpha() for character in value
        )

    def _normalize_surface_text(self, value: str) -> str:
        return ' '.join(part for part in value.strip().split() if part)


__all__ = [
    'AnalysisKeyphraseAssetError',
    'AnalysisKeyphraseEmbedderAssetError',
    'AnalysisKeyphraseError',
    'AnalysisKeyphraseSpacyModelError',
    'AnalysisKeyphraseService',
    'KeyphraseAnalysisResult',
    'is_domain_generic_keyphrase',
]
