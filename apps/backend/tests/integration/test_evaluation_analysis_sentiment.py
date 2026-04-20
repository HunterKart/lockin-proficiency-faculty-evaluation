from __future__ import annotations

import app.jobs.evaluation_analysis as analysis_jobs
import app.jobs.evaluations as lifecycle_jobs
import app.services.evaluations.analysis_sentiment as analysis_sentiment_service
import pytest
from app.models.evaluations_analysis import (
    AnalysisSentimentLabel,
    AnalysisSource,
    EvaluationAnalysisQualitativeResponse,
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

pytestmark = pytest.mark.asyncio


class _FakeAuthoritativeSentimentService:
    def __init__(
        self,
        *,
        primary_cases: dict[str, _PreparedPrimaryCase],
        threshold: float,
    ) -> None:
        self._primary_cases = primary_cases
        self._threshold = threshold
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


@pytest.mark.asyncio
async def test_primary_only_sentiment_keeps_primary_fields_and_marks_low_confidence(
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
    patch_noop_keyphrase_service(monkeypatch)

    below_threshold_text = 'Student feedback that stays uncertain enough to remain low confidence.'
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
        threshold=patched_settings.analysis_pipeline_primary_confidence_threshold,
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
    low_confidence_row = row_by_raw_text[below_threshold_text]
    assert low_confidence_row.analysis_source is AnalysisSource.PRIMARY
    assert low_confidence_row.low_confidence is True
    assert low_confidence_row.primary_sentiment_label is AnalysisSentimentLabel.POSITIVE
    assert low_confidence_row.sentiment_label is AnalysisSentimentLabel.POSITIVE
    assert low_confidence_row.primary_sentiment_distribution == {
        'positive': 0.4,
        'neutral': 0.35,
        'negative': 0.25,
    }
    assert (
        low_confidence_row.sentiment_distribution
        == low_confidence_row.primary_sentiment_distribution
    )
    _assert_decimal(low_confidence_row.primary_confidence_score, '0.4000')
    _assert_decimal(low_confidence_row.confidence_score, '0.4000')
    _assert_decimal(low_confidence_row.qualitative_score, '0.5750')

    primary_row = row_by_raw_text[high_confidence_text]
    assert primary_row.analysis_source is AnalysisSource.PRIMARY
    assert primary_row.low_confidence is False
    assert primary_row.primary_sentiment_label is AnalysisSentimentLabel.POSITIVE
    assert primary_row.sentiment_label is AnalysisSentimentLabel.POSITIVE
    assert primary_row.primary_sentiment_distribution == primary_row.sentiment_distribution
    _assert_decimal(primary_row.primary_confidence_score, '0.8000')
    _assert_decimal(primary_row.confidence_score, '0.8000')

    assert [call['text'] for call in fake_authoritative_service.calls] == [
        below_threshold_text,
        high_confidence_text,
    ]
