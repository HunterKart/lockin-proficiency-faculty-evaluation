from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from app.core.config import settings
from app.schemas.evaluations.analysis_results import (
    AnalysisDashboardTrendPoint,
    AnalysisResultEvaluatorSource,
    AnalysisResultPeriodRecordMetadata,
)
from app.services.evaluations.analysis_results import (
    EvaluationAnalysisResultsService,
    _ResolvedResultRun,
)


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


def test_select_group_run_handles_timeframe_only_run_without_period() -> None:
    service = EvaluationAnalysisResultsService(session=None, settings=settings)
    historical_run = _ResolvedResultRun(
        period=None,
        run=SimpleNamespace(id=4, triggered_at=1),
    )
    live_run = _ResolvedResultRun(
        period=SimpleNamespace(id=3, assessment_period='midterm'),
        run=SimpleNamespace(id=3, triggered_at=2),
    )

    selected = service._select_group_run(
        resolved_runs=[historical_run, live_run],
        anchor_period_id=3,
        desired_assessment='midterm',
    )

    assert selected is live_run


def test_keyword_summary_items_filter_low_signal_terms_from_stored_results() -> None:
    service = EvaluationAnalysisResultsService(session=None, settings=settings)

    items = service._keyword_summary_items(
        [
            {
                'normalized_keyphrase': 'sir',
                'frequency': 7,
                'sentiment_label': 'positive',
            },
            {
                'normalized_keyphrase': 'clear guidance',
                'frequency': 5,
                'sentiment_label': 'positive',
            },
            {
                'normalized_keyphrase': 'miss nikki',
                'frequency': 4,
                'sentiment_label': 'positive',
            },
        ]
    )

    assert [item.normalized_keyphrase for item in items] == ['clear guidance']


@pytest.mark.asyncio
async def test_resolve_selection_for_university_defaults_to_grouped_historical_rollup() -> None:
    service = EvaluationAnalysisResultsService(session=None, settings=settings)
    historical_a = _ResolvedResultRun(
        period=None,
        run=SimpleNamespace(
            id=7,
            timeframe=SimpleNamespace(
                source_kind=SimpleNamespace(value='historical_archive'),
                source_archive_id=10,
                source_archive=None,
            ),
            triggered_at=2,
        ),
    )
    historical_b = _ResolvedResultRun(
        period=None,
        run=SimpleNamespace(
            id=6,
            timeframe=SimpleNamespace(
                source_kind=SimpleNamespace(value='historical_archive'),
                source_archive_id=11,
                source_archive=None,
            ),
            triggered_at=1,
        ),
    )

    async def _list_visible_runs_for_university(*, university_id: int):
        del university_id
        return [historical_a, historical_b]

    service._list_visible_runs_for_university = _list_visible_runs_for_university  # type: ignore[method-assign]
    service._resolved_timeframe_labels = lambda resolved: (  # type: ignore[method-assign]
        'AY 2020-2021 · 2nd Semester · Finals',
        'AY 2020-2021',
        '2nd Semester',
    )
    service._resolved_assessment_period = lambda resolved: 'final'  # type: ignore[method-assign]

    selection = await service._resolve_selection_for_university(university_id=1)

    assert selection.matched_run_count == 2
    assert selection.selection_kind == 'rollup'
    assert selection.anchor is historical_a


@pytest.mark.asyncio
async def test_aggregate_for_source_reuses_request_local_cache() -> None:
    aggregate = SimpleNamespace(result='cached')
    aggregate_run_for_evaluator_source = AsyncMock(return_value=aggregate)
    service = EvaluationAnalysisResultsService(session=None, settings=settings)
    service._aggregation_service = SimpleNamespace(
        aggregate_run_for_evaluator_source=aggregate_run_for_evaluator_source
    )
    run = SimpleNamespace(id=7)

    first = await service._aggregate_for_source(
        run=run,
        evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
    )
    second = await service._aggregate_for_source(
        run=run,
        evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
    )

    assert first is aggregate
    assert second is aggregate
    assert aggregate_run_for_evaluator_source.await_count == 1


@pytest.mark.asyncio
async def test_count_scope_responses_reuses_request_local_cache() -> None:
    scalar = AsyncMock(return_value=4)
    service = EvaluationAnalysisResultsService(
        session=SimpleNamespace(scalar=scalar),
        settings=settings,
    )
    run = SimpleNamespace(
        id=3,
        timeframe=SimpleNamespace(source_archive_id=None),
        period_id=11,
    )

    first = await service._count_scope_responses(
        run=run,
        faculty_ids=[9, 10],
        evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
        subject_id=88,
    )
    second = await service._count_scope_responses(
        run=run,
        faculty_ids=[10, 9],
        evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
        subject_id=88,
    )

    assert first == 4
    assert second == 4
    assert scalar.await_count == 1


@pytest.mark.asyncio
async def test_faculty_ids_for_department_reuses_request_local_cache() -> None:
    execute = AsyncMock(
        return_value=SimpleNamespace(
            scalars=lambda: SimpleNamespace(all=lambda: [21, 22]),
        )
    )
    service = EvaluationAnalysisResultsService(
        session=SimpleNamespace(execute=execute),
        settings=settings,
    )

    first = await service._faculty_ids_for_department(department_id=12)
    second = await service._faculty_ids_for_department(department_id=12)

    assert first == [21, 22]
    assert second == [21, 22]
    assert execute.await_count == 1
