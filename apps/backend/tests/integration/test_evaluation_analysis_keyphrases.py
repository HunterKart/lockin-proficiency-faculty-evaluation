from __future__ import annotations

from dataclasses import dataclass

import app.jobs.evaluation_analysis as analysis_jobs
import app.jobs.evaluations as lifecycle_jobs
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
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from tests.integration.test_evaluation_analysis_ingestion import (
    _analysis_test_settings,
    _patch_task_materialization,
    _PreparedPrimaryCase,
    _run_period_analysis,
    _seed_shared_period,
)

pytestmark = pytest.mark.asyncio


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


class _FakeAuthoritativeSentimentService:
    def __init__(
        self,
        *,
        primary_cases: dict[str, _PreparedPrimaryCase],
        threshold: float,
    ) -> None:
        self._primary_cases = primary_cases
        self._threshold = threshold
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
        return analysis_sentiment_service.AuthoritativeSentimentResult(
            primary_sentiment_label=inference.primary_sentiment_label,
            primary_confidence_score=inference.primary_confidence_score,
            primary_sentiment_distribution=inference.primary_sentiment_distribution,
            sentiment_label=inference.primary_sentiment_label,
            confidence_score=inference.primary_confidence_score,
            sentiment_distribution=inference.primary_sentiment_distribution,
            analysis_source='primary',
            low_confidence=inference.primary_confidence_score < self._threshold,
        )


def _patch_authoritative_sentiment_service(
    monkeypatch,
    *,
    primary_cases: dict[str, _PreparedPrimaryCase],
    threshold: float,
) -> _FakeAuthoritativeSentimentService:
    fake_service = _FakeAuthoritativeSentimentService(
        primary_cases=primary_cases,
        threshold=threshold,
    )
    monkeypatch.setattr(
        analysis_sentiment_service.AuthoritativeSentimentService,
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
        analysis_keyphrase_service.AnalysisKeyphraseService,
        'validate_runtime_assets',
        classmethod(lambda cls, *, settings: None),
    )
    monkeypatch.setattr(
        analysis_keyphrase_service.AnalysisKeyphraseService,
        'from_settings',
        classmethod(
            lambda cls, *, settings, sentiment_service: (
                analysis_keyphrase_service.AnalysisKeyphraseService(
                    nlp=_FakeNlp(lemma_map),
                    sentiment_service=authoritative_service,
                    top_k=settings.analysis_pipeline_keyphrase_top_k,
                )
            )
        ),
    )
    monkeypatch.setattr(
        analysis_keyphrase_service.AnalysisKeyphraseService,
        '_extract_candidates',
        lambda self, text: tuple(
            analysis_keyphrase_service._Candidate(
                keyphrase_text=keyphrase_text,
                normalized_keyphrase=self.normalize_for_frequency(keyphrase_text),
                score=0,
                order=order,
            )
            for order, (keyphrase_text, _weight) in enumerate(extractor_map[text])
            if self.normalize_for_frequency(keyphrase_text)
            and not analysis_keyphrase_service.is_domain_generic_keyphrase(
                self.normalize_for_frequency(keyphrase_text)
            )
        ),
    )


async def _load_run_keyphrases(
    db_session: AsyncSession,
    *,
    run_id: int,
) -> list[EvaluationAnalysisKeyphrase]:
    return list(
        (
            await db_session.execute(
                select(EvaluationAnalysisKeyphrase)
                .join(
                    EvaluationAnalysisQualitativeResponse,
                    EvaluationAnalysisQualitativeResponse.id
                    == EvaluationAnalysisKeyphrase.qualitative_response_id,
                )
                .where(EvaluationAnalysisQualitativeResponse.run_id == run_id)
                .order_by(
                    EvaluationAnalysisKeyphrase.qualitative_response_id,
                    EvaluationAnalysisKeyphrase.keyphrase_index,
                )
            )
        )
        .scalars()
        .all()
    )


@pytest.mark.asyncio
async def test_keyphrase_ingestion_inherits_parent_sentiment_and_filters_generic_terms(
    db_session: AsyncSession,
    university_factory,
    user_factory,
    monkeypatch,
) -> None:
    patched_settings = _analysis_test_settings(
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
    }
    fake_authoritative_service = _patch_authoritative_sentiment_service(
        monkeypatch,
        primary_cases=primary_cases,
        threshold=patched_settings.analysis_pipeline_primary_confidence_threshold,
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
            department_text: [
                ('department', 0.91),
                ('clarity', 0.88),
                ('steady planning', 0.8),
            ],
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

    rows = await _load_run_keyphrases(db_session, run_id=int(run.id))
    assert [row.keyphrase_text for row in rows] == [
        'clarity',
        'active listening',
        'malasakit support',
        'clarity',
        'steady planning',
    ]
    assert all(row.sentiment_source is AnalysisKeyphraseSentimentSource.INHERITED for row in rows)
    assert all(row.analysis_source is None for row in rows)
    assert all(row.confidence_score is None for row in rows)
    assert all(row.low_confidence is False for row in rows)
    assert [row.sentiment_label for row in rows[:3]] == [AnalysisSentimentLabel.POSITIVE] * 3
    assert [row.sentiment_label for row in rows[3:]] == [AnalysisSentimentLabel.NEUTRAL] * 2
    assert rows[2].normalized_keyphrase == 'malasakit support'
    assert [call['text'] for call in fake_authoritative_service.calls] == [
        student_text,
        department_text,
    ]


@pytest.mark.asyncio
async def test_low_confidence_primary_parent_keeps_keyphrases_inherited_without_fallback_fields(
    db_session: AsyncSession,
    university_factory,
    user_factory,
    monkeypatch,
) -> None:
    patched_settings = _analysis_test_settings(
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
                primary_sentiment_label='negative',
                primary_confidence_score=0.42,
                primary_sentiment_distribution={
                    'positive': 0.18,
                    'neutral': 0.4,
                    'negative': 0.42,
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
    }
    fake_authoritative_service = _patch_authoritative_sentiment_service(
        monkeypatch,
        primary_cases=primary_cases,
        threshold=patched_settings.analysis_pipeline_primary_confidence_threshold,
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

    student_parent = await db_session.scalar(
        select(EvaluationAnalysisQualitativeResponse).where(
            EvaluationAnalysisQualitativeResponse.run_id == run.id,
            EvaluationAnalysisQualitativeResponse.raw_text == student_text,
        )
    )
    assert student_parent is not None
    assert student_parent.analysis_source is AnalysisSource.PRIMARY
    assert student_parent.low_confidence is True

    inherited_row = await db_session.scalar(
        select(EvaluationAnalysisKeyphrase)
        .join(
            EvaluationAnalysisQualitativeResponse,
            EvaluationAnalysisQualitativeResponse.id
            == EvaluationAnalysisKeyphrase.qualitative_response_id,
        )
        .where(
            EvaluationAnalysisQualitativeResponse.run_id == run.id,
            EvaluationAnalysisKeyphrase.keyphrase_text == 'malasakit support',
        )
    )
    assert inherited_row is not None
    assert inherited_row.sentiment_source is AnalysisKeyphraseSentimentSource.INHERITED
    assert inherited_row.sentiment_label is AnalysisSentimentLabel.NEGATIVE
    assert inherited_row.analysis_source is None
    assert inherited_row.confidence_score is None
    assert inherited_row.low_confidence is False
    assert inherited_row.normalized_keyphrase == 'malasakit support'
    assert [call['text'] for call in fake_authoritative_service.calls] == [
        student_text,
        department_text,
    ]
