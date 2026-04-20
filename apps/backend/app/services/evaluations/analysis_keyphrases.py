from __future__ import annotations

from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any, Protocol

if TYPE_CHECKING:
    from app.services.evaluations.analysis_sentiment import (
        AuthoritativeSentimentService,
    )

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
_LOW_SIGNAL_KEYPHRASES = frozenset(
    {
        'activity',
        'activities',
        'comment',
        'comments',
        'day',
        'days',
        'lot',
        'lots',
        'maam',
        'madam',
        'mam',
        'miss',
        'mister',
        'mrs',
        'ms',
        'period',
        'prof',
        'professor',
        'semester',
        'sir',
        'thing',
        'things',
        'time',
        'times',
        'way',
        'ways',
    }
)
_DOMAIN_GENERIC_START_TOKENS = frozenset(
    {
        'class',
        'classes',
        'department',
        'faculty',
        'instructor',
        'student',
        'students',
        'subject',
        'subjects',
        'teacher',
        'teachers',
    }
)
_LOW_SIGNAL_START_TOKENS = frozenset(
    {
        'maam',
        'madam',
        'mam',
        'miss',
        'mister',
        'mrs',
        'ms',
        'prof',
        'professor',
        'sir',
    }
)
_UNIGRAM_POS = frozenset({'ADJ', 'NOUN', 'PROPN', 'X'})
_BIGRAM_SECONDARY_POS = frozenset({'ADJ', 'NOUN', 'PROPN', 'VERB', 'X'})
_MIN_TOKEN_LENGTH = 3
_MAX_KEYPHRASE_LENGTH = 255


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


@dataclass(frozen=True, slots=True)
class _Candidate:
    keyphrase_text: str
    normalized_keyphrase: str
    score: int
    order: int


class AnalysisKeyphraseError(RuntimeError):
    """Base error for keyphrase extraction and normalization."""


class AnalysisKeyphraseAssetError(AnalysisKeyphraseError):
    """Raised when required local keyphrase assets are unavailable."""


class AnalysisKeyphraseSpacyModelError(AnalysisKeyphraseAssetError):
    """Raised when configured spaCy model is unavailable locally."""


def is_domain_generic_keyphrase(value: str | None) -> bool:
    if value is None:
        return False

    normalized_value = _normalize_keyphrase_value(value)
    if not normalized_value:
        return False
    return normalized_value in _DOMAIN_GENERIC_KEYPHRASES


def is_low_signal_keyphrase(value: str | None) -> bool:
    if value is None:
        return False

    normalized_value = _normalize_keyphrase_value(value)
    if not normalized_value:
        return False

    if normalized_value in _DOMAIN_GENERIC_KEYPHRASES:
        return True
    if normalized_value in _LOW_SIGNAL_KEYPHRASES:
        return True

    first_part = normalized_value.split(' ', 1)[0]
    return first_part in _LOW_SIGNAL_START_TOKENS


def _normalize_keyphrase_value(value: str | None) -> str:
    return ' '.join(part for part in str(value or '').strip().lower().split())


def _load_spacy_model(*, model_name: str) -> _LanguagePipeline:
    import spacy

    return spacy.load(model_name, disable=['ner'])


class AnalysisKeyphraseService:
    @classmethod
    def _load_runtime_assets(
        cls,
        *,
        settings: Any,
        spacy_loader=None,
    ) -> _LanguagePipeline:
        spacy_loader = spacy_loader or _load_spacy_model
        spacy_model_name = str(settings.analysis_pipeline_spacy_model_name)
        try:
            return spacy_loader(model_name=spacy_model_name)
        except Exception as exc:  # pragma: no cover - dependency/runtime surface varies
            raise AnalysisKeyphraseSpacyModelError(
                'The configured spaCy model must already be available locally before '
                'analysis-ml starts. Runtime downloads are not allowed.'
            ) from exc

    def __init__(
        self,
        *,
        nlp: _LanguagePipeline,
        sentiment_service: AuthoritativeSentimentService,
        top_k: int,
    ) -> None:
        if top_k < 1:
            raise ValueError('Keyphrase top_k must be at least 1.')
        self._nlp = nlp
        self._sentiment_service = sentiment_service
        self._top_k = top_k

    @classmethod
    def from_settings(
        cls,
        *,
        settings: Any,
        sentiment_service: AuthoritativeSentimentService,
        spacy_loader=None,
    ) -> AnalysisKeyphraseService:
        nlp = cls._load_runtime_assets(
            settings=settings,
            spacy_loader=spacy_loader,
        )
        return cls(
            nlp=nlp,
            sentiment_service=sentiment_service,
            top_k=int(settings.analysis_pipeline_keyphrase_top_k),
        )

    @classmethod
    def validate_runtime_assets(
        cls,
        *,
        settings: Any,
        spacy_loader=None,
    ) -> None:
        cls._load_runtime_assets(settings=settings, spacy_loader=spacy_loader)

    def analyze_answer(
        self,
        text: str,
        *,
        parent_sentiment_label: str,
        metadata: Mapping[str, object] | None = None,
    ) -> tuple[KeyphraseAnalysisResult, ...]:
        _ = metadata
        candidates = self._extract_candidates(text)
        return tuple(
            KeyphraseAnalysisResult(
                keyphrase_text=candidate.keyphrase_text,
                normalized_keyphrase=candidate.normalized_keyphrase,
                sentiment_source='inherited',
                sentiment_label=parent_sentiment_label,
                analysis_source=None,
                confidence_score=None,
                low_confidence=False,
            )
            for candidate in candidates[: self._top_k]
        )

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
            and not is_low_signal_keyphrase(result.normalized_keyphrase)
        )
        return dict(counts)

    def _extract_candidates(self, text: str) -> tuple[_Candidate, ...]:
        doc = list(self._nlp(text))
        collected: dict[str, _Candidate] = {}
        order = 0

        for index, token in enumerate(doc):
            unigram = self._build_unigram_candidate(token=token, order=order)
            if unigram is not None:
                self._store_candidate(collected, unigram)
                order += 1

            if index + 1 >= len(doc):
                continue
            bigram = self._build_bigram_candidate(
                first=token,
                second=doc[index + 1],
                order=order,
            )
            if bigram is None:
                continue
            self._store_candidate(collected, bigram)
            order += 1

        return tuple(
            sorted(
                collected.values(),
                key=lambda candidate: (
                    -candidate.score,
                    -candidate.normalized_keyphrase.count(' '),
                    candidate.order,
                    candidate.normalized_keyphrase,
                ),
            )
        )

    def _build_unigram_candidate(self, *, token: _Token, order: int) -> _Candidate | None:
        if not self._is_candidate_token(token):
            return None
        if self._token_length(token) < _MIN_TOKEN_LENGTH:
            return None
        token_pos = self._token_pos(token)
        if token_pos and token_pos not in _UNIGRAM_POS:
            return None

        keyphrase_text = self._normalize_surface_text(str(getattr(token, 'text', '')))
        normalized_keyphrase = self.normalize_for_frequency(keyphrase_text)
        if (
            not normalized_keyphrase
            or is_low_signal_keyphrase(normalized_keyphrase)
            or normalized_keyphrase in _DOMAIN_GENERIC_START_TOKENS
            or not self._fits_storage_limits(
                keyphrase_text=keyphrase_text,
                normalized_keyphrase=normalized_keyphrase,
            )
        ):
            return None

        return _Candidate(
            keyphrase_text=keyphrase_text,
            normalized_keyphrase=normalized_keyphrase,
            score=2,
            order=order,
        )

    def _build_bigram_candidate(
        self,
        *,
        first: _Token,
        second: _Token,
        order: int,
    ) -> _Candidate | None:
        if not self._is_candidate_token(first) or not self._is_candidate_token(second):
            return None
        if self._token_length(first) < _MIN_TOKEN_LENGTH or self._token_length(second) < 2:
            return None
        if self._starts_with_generic_token(first) or self._starts_with_low_signal_token(first):
            return None

        second_pos = self._token_pos(second)
        if second_pos and second_pos not in _BIGRAM_SECONDARY_POS:
            return None

        keyphrase_text = self._normalize_surface_text(
            f'{getattr(first, "text", "")} {getattr(second, "text", "")}'
        )
        normalized_keyphrase = self.normalize_for_frequency(keyphrase_text)
        if (
            not normalized_keyphrase
            or is_low_signal_keyphrase(normalized_keyphrase)
            or self._starts_with_generic_phrase(normalized_keyphrase)
            or self._starts_with_low_signal_phrase(normalized_keyphrase)
            or not self._fits_storage_limits(
                keyphrase_text=keyphrase_text,
                normalized_keyphrase=normalized_keyphrase,
            )
        ):
            return None

        return _Candidate(
            keyphrase_text=keyphrase_text,
            normalized_keyphrase=normalized_keyphrase,
            score=self._score_bigram(first=first, second=second),
            order=order,
        )

    def _store_candidate(
        self,
        collected: dict[str, _Candidate],
        candidate: _Candidate,
    ) -> None:
        existing = collected.get(candidate.normalized_keyphrase)
        if existing is None or (candidate.score, -candidate.order) > (
            existing.score,
            -existing.order,
        ):
            collected[candidate.normalized_keyphrase] = candidate

    def _score_bigram(self, *, first: _Token, second: _Token) -> int:
        first_pos = self._token_pos(first)
        second_pos = self._token_pos(second)
        if first_pos == 'ADJ' and second_pos in {'NOUN', 'PROPN', 'VERB', 'X'}:
            return 5
        if first_pos in {'NOUN', 'PROPN', 'X'} and second_pos in {'NOUN', 'PROPN', 'X'}:
            return 4
        if second_pos in {'NOUN', 'PROPN', 'X'}:
            return 3
        return 2

    def _starts_with_generic_token(self, token: _Token) -> bool:
        normalized = self.normalize_for_frequency(str(getattr(token, 'text', '')))
        return normalized in _DOMAIN_GENERIC_START_TOKENS

    def _starts_with_generic_phrase(self, normalized_phrase: str) -> bool:
        first_part = normalized_phrase.split(' ', 1)[0]
        return first_part in _DOMAIN_GENERIC_START_TOKENS

    def _starts_with_low_signal_token(self, token: _Token) -> bool:
        normalized = self.normalize_for_frequency(str(getattr(token, 'text', '')))
        return normalized in _LOW_SIGNAL_START_TOKENS

    def _starts_with_low_signal_phrase(self, normalized_phrase: str) -> bool:
        first_part = normalized_phrase.split(' ', 1)[0]
        return first_part in _LOW_SIGNAL_START_TOKENS

    def _is_candidate_token(self, token: _Token) -> bool:
        if bool(getattr(token, 'is_space', False)):
            return False
        if not bool(getattr(token, 'is_alpha', False)):
            return False
        if bool(getattr(token, 'is_stop', False)):
            return False

        token_text = str(getattr(token, 'text', '')).strip()
        if not token_text:
            return False
        return any(character.isalpha() for character in token_text)

    def _token_length(self, token: _Token) -> int:
        return len(str(getattr(token, 'text', '')).strip())

    def _token_pos(self, token: _Token) -> str:
        return str(getattr(token, 'pos_', '')).strip().upper()

    def _is_trustworthy_lemma(self, value: str) -> bool:
        return value not in _SPACY_INVALID_LEMMAS and any(
            character.isalpha() for character in value
        )

    def _fits_storage_limits(
        self,
        *,
        keyphrase_text: str,
        normalized_keyphrase: str,
    ) -> bool:
        return (
            len(keyphrase_text) <= _MAX_KEYPHRASE_LENGTH
            and len(normalized_keyphrase) <= _MAX_KEYPHRASE_LENGTH
        )

    def _normalize_surface_text(self, value: str) -> str:
        return ' '.join(part for part in value.strip().split() if part)


__all__ = [
    'AnalysisKeyphraseAssetError',
    'AnalysisKeyphraseError',
    'AnalysisKeyphraseSpacyModelError',
    'AnalysisKeyphraseService',
    'KeyphraseAnalysisResult',
    'is_domain_generic_keyphrase',
    'is_low_signal_keyphrase',
]
