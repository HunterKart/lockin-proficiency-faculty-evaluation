from __future__ import annotations

from app.core.config import settings
from app.schemas.evaluations.analysis_results import (
    AnalysisDashboardTrendPoint,
    AnalysisResultPeriodRecordMetadata,
)
from app.services.evaluations.analysis_results import EvaluationAnalysisResultsService


def _trend_point(overall_score: float | None) -> AnalysisDashboardTrendPoint:
    return AnalysisDashboardTrendPoint(
        period=AnalysisResultPeriodRecordMetadata(),
        overall_score=overall_score,
    )


def test_resolve_trend_point_comparison_marks_first_recorded_when_no_prior_term() -> None:
    service = EvaluationAnalysisResultsService(session=None, settings=settings)

    comparison_state, delta = service._resolve_trend_point_comparison(
        trend_points=[],
        current_score=0.794,
        has_hidden_previous=False,
    )

    assert comparison_state == 'first_recorded'
    assert delta is None


def test_resolve_trend_point_comparison_marks_hidden_previous() -> None:
    service = EvaluationAnalysisResultsService(session=None, settings=settings)

    comparison_state, delta = service._resolve_trend_point_comparison(
        trend_points=[],
        current_score=0.794,
        has_hidden_previous=True,
    )

    assert comparison_state == 'hidden_previous'
    assert delta is None


def test_resolve_trend_point_comparison_returns_visible_delta() -> None:
    service = EvaluationAnalysisResultsService(session=None, settings=settings)

    comparison_state, delta = service._resolve_trend_point_comparison(
        trend_points=[_trend_point(0.8)],
        current_score=0.842,
        has_hidden_previous=False,
    )

    assert comparison_state == 'comparable'
    assert delta == 4.2
