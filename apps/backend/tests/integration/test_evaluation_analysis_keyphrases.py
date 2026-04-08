from __future__ import annotations

from dataclasses import dataclass

import app.jobs.evaluation_analysis as analysis_jobs
import app.jobs.evaluations as lifecycle_jobs
import app.services.evaluations.analysis_ingestion as analysis_ingestion_service
import app.services.evaluations.analysis_keyphrases as analysis_keyphrase_service
import app.services.evaluations.analysis_sentiment as analysis_sentiment_service
import pytest
from app.models.evaluations_analysis import (
    AnalysisKeyphraseSentimentSource,
    AnalysisSentimentLabel,
    AnalysisSource,
    EvaluationAnalysisKeyphrase,
    EvaluationAnalysisQualitativeResponse,
)
from app.services.evaluations.analysis_sentiment import GeminiSentimentInferenceResult
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from tests.integration.test_evaluation_analysis_ingestion import (
    _analysis_test_settings,
    _assert_decimal,
    _patch_task_materialization,
    _PreparedPrimaryCase,
    _run_period_analysis,
    _seed_shared_period,
)

pytestmark = pytest.mark.anyio('asyncio')


@dataclass(frozen=True, slots=True)
class _GeminiCase:
    result: GeminiSentimentInferenceResult | None = None
    error: Exception | None = None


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
    def __init__(self, mappings: dict[str, list[tuple[str, float]]]) -> None:
        self._mappings = mappings

    def extract_keywords(
        self,
        docs: str,
        *,
        candidates=None,
        keyphrase_ngram_range=(1, 1),
        stop_words='english',
        top_n=5,
    ) -> list[tuple[str, float]]:
        _ = (candidates, keyphrase_ngram_range, stop_words, top_n)
        return list(self._mappings[docs])


class _FakeAuthoritativeSentimentService:
    def __init__(
        self,
        *,
        primary_cases: dict[str, _PreparedPrimaryCase],
        gemini_cases: dict[str, _GeminiCase],
        threshold: float,
        gemini_enabled: bool,
    ) -> None:
        self._primary_cases = primary_cases
        self._gemini_cases = gemini_cases
        self._threshold = threshold
        self._gemini_enabled = gemini_enabled
        self.calls: list[dict[str, object] | None] = []

    def prepare_text(self, text: str) -> analysis_sentiment_service.PreparedPrimarySentimentText:
        case = self._primary_cases[text]
        return analysis_sentiment_service.PreparedPrimarySentimentText(
            text=case.prepared_text,
            truncated=case.truncated,
        )

    def analyze(
        self,
        text: str,
        *,
        metadata: dict[str, object] | None = None,
    ) -> analysis_sentiment_service.AuthoritativeSentimentResult:
        self.calls.append({'text': text, 'metadata': metadata})
        inference = self._primary_cases[text].inference
        if not self._gemini_enabled or inference.primary_confidence_score >= self._threshold:
            return analysis_sentiment_service.AuthoritativeSentimentResult(
                primary_sentiment_label=inference.primary_sentiment_label,
                primary_confidence_score=inference.primary_confidence_score,
                primary_sentiment_distribution=inference.primary_sentiment_distribution,
                sentiment_label=inference.primary_sentiment_label,
                confidence_score=inference.primary_confidence_score,
                sentiment_distribution=inference.primary_sentiment_distribution,
                analysis_source='primary',
                low_confidence=False,
            )

        gemini_case = self._gemini_cases[text]
        if gemini_case.error is not None:
            return analysis_sentiment_service.AuthoritativeSentimentResult(
                primary_sentiment_label=inference.primary_sentiment_label,
                primary_confidence_score=inference.primary_confidence_score,
                primary_sentiment_distribution=inference.primary_sentiment_distribution,
                sentiment_label=inference.primary_sentiment_label,
                confidence_score=inference.primary_confidence_score,
                sentiment_distribution=inference.primary_sentiment_distribution,
                analysis_source='primary_fallback',
                low_confidence=True,
            )

        assert gemini_case.result is not None
        return analysis_sentiment_service.AuthoritativeSentimentResult(
            primary_sentiment_label=inference.primary_sentiment_label,
            primary_confidence_score=inference.primary_confidence_score,
            primary_sentiment_distribution=inference.primary_sentiment_distribution,
            sentiment_label=gemini_case.result.sentiment_label,
            confidence_score=gemini_case.result.confidence_score,
            sentiment_distribution=gemini_case.result.sentiment_distribution,
            analysis_source='gemini',
            low_confidence=False,
        )


def _patch_authoritative_sentiment_service(
    monkeypatch,
    *,
    primary_cases: dict[str, _PreparedPrimaryCase],
    gemini_cases: dict[str, _GeminiCase],
    threshold: float,
    gemini_enabled: bool,
) -> _FakeAuthoritativeSentimentService:
    fake_service = _FakeAuthoritativeSentimentService(
        primary_cases=primary_cases,
        gemini_cases=gemini_cases,
        threshold=threshold,
        gemini_enabled=gemini_enabled,
    )
    monkeypatch.setattr(
        analysis_ingestion_service.AuthoritativeSentimentService,
        'from_settings',
        classmethod(lambda cls, *, settings: fake_service),
    )
    return fake_service


def _patch_keyphrase_service(
    monkeypatch,
    *,
    extractor_map: dict[str, list[tuple[str, float]]],
    lemma_map: dict[str, list[_FakeToken]],
    authoritative_service: _FakeAuthoritativeSentimentService,
) -> None:
    monkeypatch.setattr(
        analysis_ingestion_service.AnalysisKeyphraseService,
        'validate_runtime_assets',
        classmethod(lambda cls, *, settings: None),
    )
    monkeypatch.setattr(
        analysis_ingestion_service.AnalysisKeyphraseService,
        'from_settings',
        classmethod(
            lambda cls, *, settings, sentiment_service: (
                analysis_keyphrase_service.AnalysisKeyphraseService(
                    extractor=_FakeKeywordExtractor(extractor_map),
                    nlp=_FakeNlp(lemma_map),
                    sentiment_service=authoritative_service,
                    top_k=settings.analysis_pipeline_keyphrase_top_k,
                )
            )
        ),
    )


@pytest.mark.asyncio
async def test_keyphrase_ingestion_persists_inheritance_independent_analysis_and_multiword_gemini(
    db_session: AsyncSession,
    university_factory,
    user_factory,
    monkeypatch,
) -> None:
    patched_settings = _analysis_test_settings(
        analysis_pipeline_gemini_enabled=True,
        analysis_pipeline_primary_confidence_threshold=0.55,
    )
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    _patch_task_materialization(monkeypatch)

    student_text = 'Faculty showed clarity with active listening and malasakit support all term.'
    department_text = 'Department review highlighted steady planning and clarity every week.'
    primary_cases = {
        student_text: _PreparedPrimaryCase(
            prepared_text=student_text,
            inference=analysis_sentiment_service.PrimarySentimentInferenceResult(
                primary_sentiment_label='positive',
                primary_confidence_score=0.91,
                primary_sentiment_distribution={
                    'positive': 0.91,
                    'neutral': 0.06,
                    'negative': 0.03,
                },
            ),
        ),
        department_text: _PreparedPrimaryCase(
            prepared_text=department_text,
            inference=analysis_sentiment_service.PrimarySentimentInferenceResult(
                primary_sentiment_label='neutral',
                primary_confidence_score=0.82,
                primary_sentiment_distribution={
                    'positive': 0.12,
                    'neutral': 0.82,
                    'negative': 0.06,
                },
            ),
        ),
        'active listening': _PreparedPrimaryCase(
            prepared_text='active listening',
            inference=analysis_sentiment_service.PrimarySentimentInferenceResult(
                primary_sentiment_label='positive',
                primary_confidence_score=0.8,
                primary_sentiment_distribution={
                    'positive': 0.8,
                    'neutral': 0.15,
                    'negative': 0.05,
                },
            ),
        ),
        'malasakit support': _PreparedPrimaryCase(
            prepared_text='malasakit support',
            inference=analysis_sentiment_service.PrimarySentimentInferenceResult(
                primary_sentiment_label='positive',
                primary_confidence_score=0.41,
                primary_sentiment_distribution={
                    'positive': 0.41,
                    'neutral': 0.34,
                    'negative': 0.25,
                },
            ),
        ),
        'steady planning': _PreparedPrimaryCase(
            prepared_text='steady planning',
            inference=analysis_sentiment_service.PrimarySentimentInferenceResult(
                primary_sentiment_label='neutral',
                primary_confidence_score=0.76,
                primary_sentiment_distribution={
                    'positive': 0.18,
                    'neutral': 0.76,
                    'negative': 0.06,
                },
            ),
        ),
    }
    fake_authoritative_service = _patch_authoritative_sentiment_service(
        monkeypatch,
        primary_cases=primary_cases,
        gemini_cases={
            'malasakit support': _GeminiCase(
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
        },
        threshold=patched_settings.analysis_pipeline_primary_confidence_threshold,
        gemini_enabled=patched_settings.analysis_pipeline_gemini_enabled,
    )
    _patch_keyphrase_service(
        monkeypatch,
        extractor_map={
            student_text: [
                ('faculty', 0.93),
                ('clarity', 0.9),
                ('active listening', 0.82),
                ('malasakit support', 0.77),
            ],
            department_text: [('department', 0.91), ('clarity', 0.88), ('steady planning', 0.8)],
        },
        lemma_map={
            'faculty': [_FakeToken(text='faculty', lemma_='faculty')],
            'department': [_FakeToken(text='department', lemma_='department')],
            'clarity': [_FakeToken(text='clarity', lemma_='clarity')],
            'active listening': [
                _FakeToken(text='active', lemma_='active'),
                _FakeToken(text='listening', lemma_='listen'),
            ],
            'malasakit support': [
                _FakeToken(text='malasakit', lemma_=''),
                _FakeToken(text='support', lemma_='support'),
            ],
            'steady planning': [
                _FakeToken(text='steady', lemma_='steady'),
                _FakeToken(text='planning', lemma_='plan'),
            ],
        },
        authoritative_service=fake_authoritative_service,
    )

    seeded = await _seed_shared_period(
        db_session,
        university_factory=university_factory,
        user_factory=user_factory,
        student_open_ended_texts=(student_text,),
        department_open_ended_texts=(department_text,),
    )
    run = await _run_period_analysis(db_session, period=seeded.period)

    qualitative_rows = (
        (
            await db_session.execute(
                select(EvaluationAnalysisQualitativeResponse)
                .where(EvaluationAnalysisQualitativeResponse.run_id == run.id)
                .order_by(EvaluationAnalysisQualitativeResponse.submission_item_id)
            )
        )
        .scalars()
        .all()
    )
    assert len(qualitative_rows) == 2
    response_id_by_text = {row.raw_text: row.id for row in qualitative_rows}

    keyphrase_rows = (
        (
            await db_session.execute(
                select(EvaluationAnalysisKeyphrase)
                .where(
                    EvaluationAnalysisKeyphrase.qualitative_response_id.in_(
                        tuple(response_id_by_text.values())
                    )
                )
                .order_by(
                    EvaluationAnalysisKeyphrase.qualitative_response_id,
                    EvaluationAnalysisKeyphrase.keyphrase_index,
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(keyphrase_rows) == 5

    rows_by_response: dict[int, list[EvaluationAnalysisKeyphrase]] = {}
    for row in keyphrase_rows:
        rows_by_response.setdefault(row.qualitative_response_id, []).append(row)

    student_keyphrases = rows_by_response[response_id_by_text[student_text]]
    assert [row.keyphrase_text for row in student_keyphrases] == [
        'clarity',
        'active listening',
        'malasakit support',
    ]
    assert student_keyphrases[0].sentiment_source is AnalysisKeyphraseSentimentSource.INHERITED
    assert student_keyphrases[0].sentiment_label is AnalysisSentimentLabel.POSITIVE
    assert student_keyphrases[0].analysis_source is None
    assert student_keyphrases[0].confidence_score is None
    assert student_keyphrases[0].normalized_keyphrase == 'clarity'
    assert student_keyphrases[1].sentiment_source is AnalysisKeyphraseSentimentSource.ANALYZED
    assert student_keyphrases[1].sentiment_label is AnalysisSentimentLabel.POSITIVE
    assert student_keyphrases[1].analysis_source is AnalysisSource.PRIMARY
    _assert_decimal(student_keyphrases[1].confidence_score, '0.8000')
    assert student_keyphrases[1].normalized_keyphrase == 'active listen'
    assert student_keyphrases[2].sentiment_source is AnalysisKeyphraseSentimentSource.ANALYZED
    assert student_keyphrases[2].sentiment_label is AnalysisSentimentLabel.NEUTRAL
    assert student_keyphrases[2].analysis_source is AnalysisSource.GEMINI
    assert student_keyphrases[2].low_confidence is False
    _assert_decimal(student_keyphrases[2].confidence_score, '0.7000')
    assert student_keyphrases[2].normalized_keyphrase == 'malasakit support'

    department_keyphrases = rows_by_response[response_id_by_text[department_text]]
    assert [row.keyphrase_text for row in department_keyphrases] == ['clarity', 'steady planning']
    assert department_keyphrases[0].sentiment_source is AnalysisKeyphraseSentimentSource.INHERITED
    assert department_keyphrases[0].sentiment_label is AnalysisSentimentLabel.NEUTRAL
    assert department_keyphrases[0].analysis_source is None
    assert department_keyphrases[1].sentiment_source is AnalysisKeyphraseSentimentSource.ANALYZED
    assert department_keyphrases[1].sentiment_label is AnalysisSentimentLabel.NEUTRAL
    assert department_keyphrases[1].analysis_source is AnalysisSource.PRIMARY
    _assert_decimal(department_keyphrases[1].confidence_score, '0.7600')
    assert department_keyphrases[1].normalized_keyphrase == 'steady plan'
    assert 'faculty' not in [row.keyphrase_text for row in keyphrase_rows]
    assert 'department' not in [row.keyphrase_text for row in keyphrase_rows]

    assert [call['text'] for call in fake_authoritative_service.calls] == [
        student_text,
        'active listening',
        'malasakit support',
        department_text,
        'steady planning',
    ]
    assert 'clarity' not in [call['text'] for call in fake_authoritative_service.calls]


@pytest.mark.asyncio
async def test_multiword_keyphrase_uses_primary_fallback_when_gemini_fails(
    db_session: AsyncSession,
    university_factory,
    user_factory,
    monkeypatch,
) -> None:
    patched_settings = _analysis_test_settings(
        analysis_pipeline_gemini_enabled=True,
        analysis_pipeline_primary_confidence_threshold=0.55,
    )
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    _patch_task_materialization(monkeypatch)

    student_text = 'Faculty showed clarity with active listening and malasakit support all term.'
    department_text = 'Department review highlighted steady planning and clarity every week.'
    primary_cases = {
        student_text: _PreparedPrimaryCase(
            prepared_text=student_text,
            inference=analysis_sentiment_service.PrimarySentimentInferenceResult(
                primary_sentiment_label='positive',
                primary_confidence_score=0.91,
                primary_sentiment_distribution={
                    'positive': 0.91,
                    'neutral': 0.06,
                    'negative': 0.03,
                },
            ),
        ),
        department_text: _PreparedPrimaryCase(
            prepared_text=department_text,
            inference=analysis_sentiment_service.PrimarySentimentInferenceResult(
                primary_sentiment_label='neutral',
                primary_confidence_score=0.82,
                primary_sentiment_distribution={
                    'positive': 0.12,
                    'neutral': 0.82,
                    'negative': 0.06,
                },
            ),
        ),
        'active listening': _PreparedPrimaryCase(
            prepared_text='active listening',
            inference=analysis_sentiment_service.PrimarySentimentInferenceResult(
                primary_sentiment_label='positive',
                primary_confidence_score=0.8,
                primary_sentiment_distribution={
                    'positive': 0.8,
                    'neutral': 0.15,
                    'negative': 0.05,
                },
            ),
        ),
        'malasakit support': _PreparedPrimaryCase(
            prepared_text='malasakit support',
            inference=analysis_sentiment_service.PrimarySentimentInferenceResult(
                primary_sentiment_label='negative',
                primary_confidence_score=0.42,
                primary_sentiment_distribution={
                    'positive': 0.18,
                    'neutral': 0.4,
                    'negative': 0.42,
                },
            ),
        ),
        'steady planning': _PreparedPrimaryCase(
            prepared_text='steady planning',
            inference=analysis_sentiment_service.PrimarySentimentInferenceResult(
                primary_sentiment_label='neutral',
                primary_confidence_score=0.76,
                primary_sentiment_distribution={
                    'positive': 0.18,
                    'neutral': 0.76,
                    'negative': 0.06,
                },
            ),
        ),
    }
    fake_authoritative_service = _patch_authoritative_sentiment_service(
        monkeypatch,
        primary_cases=primary_cases,
        gemini_cases={'malasakit support': _GeminiCase(error=RuntimeError('boom'))},
        threshold=patched_settings.analysis_pipeline_primary_confidence_threshold,
        gemini_enabled=patched_settings.analysis_pipeline_gemini_enabled,
    )
    _patch_keyphrase_service(
        monkeypatch,
        extractor_map={
            student_text: [
                ('clarity', 0.9),
                ('active listening', 0.82),
                ('malasakit support', 0.77),
            ],
            department_text: [('clarity', 0.88), ('steady planning', 0.8)],
        },
        lemma_map={
            'clarity': [_FakeToken(text='clarity', lemma_='clarity')],
            'active listening': [
                _FakeToken(text='active', lemma_='active'),
                _FakeToken(text='listening', lemma_='listen'),
            ],
            'malasakit support': [
                _FakeToken(text='malasakit', lemma_=''),
                _FakeToken(text='support', lemma_='support'),
            ],
            'steady planning': [
                _FakeToken(text='steady', lemma_='steady'),
                _FakeToken(text='planning', lemma_='plan'),
            ],
        },
        authoritative_service=fake_authoritative_service,
    )

    seeded = await _seed_shared_period(
        db_session,
        university_factory=university_factory,
        user_factory=user_factory,
        student_open_ended_texts=(student_text,),
        department_open_ended_texts=(department_text,),
    )
    run = await _run_period_analysis(db_session, period=seeded.period)

    parent_rows = (
        (
            await db_session.execute(
                select(EvaluationAnalysisQualitativeResponse)
                .where(EvaluationAnalysisQualitativeResponse.run_id == run.id)
                .order_by(EvaluationAnalysisQualitativeResponse.submission_item_id)
            )
        )
        .scalars()
        .all()
    )
    student_parent = next(row for row in parent_rows if row.raw_text == student_text)
    assert student_parent.analysis_source is AnalysisSource.PRIMARY
    assert student_parent.low_confidence is False

    fallback_row = await db_session.scalar(
        select(EvaluationAnalysisKeyphrase).where(
            EvaluationAnalysisKeyphrase.qualitative_response_id == student_parent.id,
            EvaluationAnalysisKeyphrase.keyphrase_text == 'malasakit support',
        )
    )
    assert fallback_row is not None
    assert fallback_row.sentiment_source is AnalysisKeyphraseSentimentSource.ANALYZED
    assert fallback_row.sentiment_label is AnalysisSentimentLabel.NEGATIVE
    assert fallback_row.analysis_source is AnalysisSource.PRIMARY_FALLBACK
    assert fallback_row.low_confidence is True
    _assert_decimal(fallback_row.confidence_score, '0.4200')
    assert fallback_row.normalized_keyphrase == 'malasakit support'
