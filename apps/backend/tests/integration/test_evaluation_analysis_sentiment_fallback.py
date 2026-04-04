from __future__ import annotations

from dataclasses import dataclass

import app.jobs.evaluation_analysis as analysis_jobs
import app.jobs.evaluations as lifecycle_jobs
import app.services.evaluations.analysis_ingestion as analysis_ingestion_service
import app.services.evaluations.analysis_sentiment as analysis_sentiment_service
import pytest
from app.models.evaluations_analysis import (
    AnalysisSentimentLabel,
    AnalysisSource,
    EvaluationAnalysisQualitativeResponse,
)
from app.services.evaluations.analysis_sentiment import (
    GeminiSentimentContractError,
    GeminiSentimentInferenceResult,
)
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from tests.integration.analysis_keyphrase_fakes import patch_noop_keyphrase_service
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
        self.calls: list[dict[str, object]] = []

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
        primary_case = self._primary_cases[text]
        inference = primary_case.inference
        primary_result = analysis_sentiment_service.AuthoritativeSentimentResult(
            primary_sentiment_label=inference.primary_sentiment_label,
            primary_confidence_score=inference.primary_confidence_score,
            primary_sentiment_distribution=inference.primary_sentiment_distribution,
            sentiment_label=inference.primary_sentiment_label,
            confidence_score=inference.primary_confidence_score,
            sentiment_distribution=inference.primary_sentiment_distribution,
            analysis_source='primary',
            low_confidence=False,
        )
        if not self._gemini_enabled or inference.primary_confidence_score >= self._threshold:
            return primary_result

        self.calls.append({'text': text, 'metadata': metadata})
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
    cases: dict[str, _GeminiCase],
    threshold: float,
    gemini_enabled: bool,
) -> _FakeAuthoritativeSentimentService:
    fake_service = _FakeAuthoritativeSentimentService(
        primary_cases=primary_cases,
        gemini_cases=cases,
        threshold=threshold,
        gemini_enabled=gemini_enabled,
    )
    monkeypatch.setattr(
        analysis_ingestion_service.AuthoritativeSentimentService,
        'from_settings',
        classmethod(lambda cls, *, settings: fake_service),
    )
    return fake_service


@pytest.mark.asyncio
async def test_gemini_fallback_updates_only_authoritative_fields_on_success(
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
    patch_noop_keyphrase_service(monkeypatch)

    below_threshold_text = 'Student feedback that stays uncertain enough to require fallback.'
    high_confidence_text = 'Department feedback with clear praise and confidence throughout.'

    primary_cases = {
        below_threshold_text: _PreparedPrimaryCase(
            prepared_text=below_threshold_text,
            inference=analysis_sentiment_service.PrimarySentimentInferenceResult(
                primary_sentiment_label='positive',
                primary_confidence_score=0.4,
                primary_sentiment_distribution={
                    'positive': 0.4,
                    'neutral': 0.35,
                    'negative': 0.25,
                },
            ),
        ),
        high_confidence_text: _PreparedPrimaryCase(
            prepared_text=high_confidence_text,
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
    }
    fake_authoritative_service = _patch_authoritative_sentiment_service(
        monkeypatch,
        primary_cases=primary_cases,
        cases={
            below_threshold_text: _GeminiCase(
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

    seeded = await _seed_shared_period(
        db_session,
        university_factory=university_factory,
        user_factory=user_factory,
        student_open_ended_texts=(below_threshold_text,),
        department_open_ended_texts=(high_confidence_text,),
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

    row_by_raw_text = {row.raw_text: row for row in qualitative_rows}
    gemini_row = row_by_raw_text[below_threshold_text]
    assert gemini_row.analysis_source is AnalysisSource.GEMINI
    assert gemini_row.low_confidence is False
    assert gemini_row.primary_sentiment_label is AnalysisSentimentLabel.POSITIVE
    assert gemini_row.primary_sentiment_distribution == {
        'positive': 0.4,
        'neutral': 0.35,
        'negative': 0.25,
    }
    _assert_decimal(gemini_row.primary_confidence_score, '0.4000')
    assert gemini_row.sentiment_label is AnalysisSentimentLabel.NEUTRAL
    assert gemini_row.sentiment_distribution == {
        'positive': 0.15,
        'neutral': 0.7,
        'negative': 0.15,
    }
    _assert_decimal(gemini_row.confidence_score, '0.7000')
    _assert_decimal(gemini_row.qualitative_score, '0.5000')

    primary_row = row_by_raw_text[high_confidence_text]
    assert primary_row.analysis_source is AnalysisSource.PRIMARY
    assert primary_row.low_confidence is False
    assert primary_row.primary_sentiment_label is AnalysisSentimentLabel.POSITIVE
    assert primary_row.sentiment_label is AnalysisSentimentLabel.POSITIVE
    assert primary_row.primary_sentiment_distribution == primary_row.sentiment_distribution
    _assert_decimal(primary_row.primary_confidence_score, '0.8000')
    _assert_decimal(primary_row.confidence_score, '0.8000')

    assert fake_authoritative_service.calls == [
        {
            'text': below_threshold_text,
            'metadata': {
                'run_id': run.id,
                'response_id': gemini_row.response_id,
                'submission_item_id': gemini_row.submission_item_id,
            },
        }
    ]


@pytest.mark.asyncio
async def test_gemini_failure_keeps_primary_as_authoritative_fallback(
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
    patch_noop_keyphrase_service(monkeypatch)

    below_threshold_text = 'Student feedback that triggers fallback but returns malformed JSON.'
    high_confidence_text = 'Department feedback that remains clearly positive.'

    primary_cases = {
        below_threshold_text: _PreparedPrimaryCase(
            prepared_text=below_threshold_text,
            inference=analysis_sentiment_service.PrimarySentimentInferenceResult(
                primary_sentiment_label='positive',
                primary_confidence_score=0.4,
                primary_sentiment_distribution={
                    'positive': 0.4,
                    'neutral': 0.35,
                    'negative': 0.25,
                },
            ),
        ),
        high_confidence_text: _PreparedPrimaryCase(
            prepared_text=high_confidence_text,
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
    }
    fake_authoritative_service = _patch_authoritative_sentiment_service(
        monkeypatch,
        primary_cases=primary_cases,
        cases={
            below_threshold_text: _GeminiCase(
                error=GeminiSentimentContractError(
                    'Gemini response is not valid JSON.',
                    error_category='invalid_json',
                )
            )
        },
        threshold=patched_settings.analysis_pipeline_primary_confidence_threshold,
        gemini_enabled=patched_settings.analysis_pipeline_gemini_enabled,
    )

    seeded = await _seed_shared_period(
        db_session,
        university_factory=university_factory,
        user_factory=user_factory,
        student_open_ended_texts=(below_threshold_text,),
        department_open_ended_texts=(high_confidence_text,),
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

    row_by_raw_text = {row.raw_text: row for row in qualitative_rows}
    fallback_row = row_by_raw_text[below_threshold_text]
    assert fallback_row.analysis_source is AnalysisSource.PRIMARY_FALLBACK
    assert fallback_row.low_confidence is True
    assert fallback_row.primary_sentiment_label is AnalysisSentimentLabel.POSITIVE
    assert fallback_row.sentiment_label is AnalysisSentimentLabel.POSITIVE
    assert fallback_row.primary_sentiment_distribution == {
        'positive': 0.4,
        'neutral': 0.35,
        'negative': 0.25,
    }
    assert fallback_row.sentiment_distribution == fallback_row.primary_sentiment_distribution
    _assert_decimal(fallback_row.primary_confidence_score, '0.4000')
    _assert_decimal(fallback_row.confidence_score, '0.4000')
    _assert_decimal(fallback_row.qualitative_score, '0.5750')

    primary_row = row_by_raw_text[high_confidence_text]
    assert primary_row.analysis_source is AnalysisSource.PRIMARY
    assert primary_row.low_confidence is False
    assert primary_row.primary_sentiment_label is AnalysisSentimentLabel.POSITIVE
    assert primary_row.sentiment_label is AnalysisSentimentLabel.POSITIVE
    assert primary_row.primary_sentiment_distribution == primary_row.sentiment_distribution
    _assert_decimal(primary_row.primary_confidence_score, '0.8000')
    _assert_decimal(primary_row.confidence_score, '0.8000')

    assert fake_authoritative_service.calls == [
        {
            'text': below_threshold_text,
            'metadata': {
                'run_id': run.id,
                'response_id': fallback_row.response_id,
                'submission_item_id': fallback_row.submission_item_id,
            },
        }
    ]
