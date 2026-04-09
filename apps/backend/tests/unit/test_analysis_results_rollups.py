from __future__ import annotations

import pytest
from app.core.config import settings
from app.models.evaluations_analysis import (
    AnalysisScopeLevel,
    AnalysisScoreComposition,
)
from app.models.user import User
from app.schemas.evaluations.analysis_results import (
    AnalysisResultEvaluatorSource,
    AnalysisResultPeriodMetadata,
    FacultyScopeMetadata,
)
from app.services.evaluations.analysis_aggregation import (
    AggregatedUniversityResult,
)
from app.services.evaluations.analysis_results import (
    EvaluationAnalysisResultsService,
    _ResolvedResultRun,
    _ResolvedScopeSelection,
    _RollupFacultyMetric,
    _RollupScopeBundle,
)
from app.services.evaluations.analysis_scopes import AnalysisScopeRef

pytestmark = pytest.mark.asyncio


def _service() -> EvaluationAnalysisResultsService:
    return EvaluationAnalysisResultsService(session=None, settings=settings)  # type: ignore[arg-type]


def _linked_rollup_bundle(*, faculty_user_id: int) -> _RollupScopeBundle:
    return _RollupScopeBundle(
        scope=AnalysisScopeRef(
            scope_id=44,
            scope_level=AnalysisScopeLevel.ACADEMIC_YEAR,
            academic_year_label='2023-2024',
            semester_label=None,
            assessment_period_label=None,
            scope_label='AY 2023-2024',
        ),
        records_period=AnalysisResultPeriodMetadata(
            scope_id=44,
            scope_level='academic_year',
            scope_label='AY 2023-2024',
            school_year_label='AY 2023-2024',
            semester=None,
            assessment_period=None,
            details_available=False,
            details_unavailable_reason='Rollup detail is unavailable for mixed template data.',
        ),
        faculty_metrics={
            -900: _RollupFacultyMetric(
                faculty_key=-900,
                linked_faculty_id=faculty_user_id,
                display_name='Farah Historical',
                department_id=18,
                quantitative_score_normalized=0.864,
                qualitative_score=0.792,
                overall_score=0.835,
                dominant_sentiment=None,
                score_composition=AnalysisScoreComposition.COMPOSITE,
                partial_fallback=False,
                low_confidence_response_count=0,
                criterion_averages={},
                question_averages={},
                sentiment_distribution_summary={},
                top_keywords=[],
                response_count=1,
                subject_scores=(),
                qualitative_rows=(),
            )
        },
        detail_bundle=None,
        source_metrics=(),
        department_results=(),
        university_result=AggregatedUniversityResult(
            university_overall_score=None,
            department_score_breakdown={},
            criterion_averages={},
            dominant_sentiment=None,
            departments_evaluated_count=0,
            departments_total_count=0,
            total_faculty_evaluated=0,
            score_composition=None,
        ),
    )


async def test_rollup_faculty_metric_resolves_by_linked_faculty_id() -> None:
    service = _service()
    bundle = _linked_rollup_bundle(faculty_user_id=42)

    metric = service._rollup_faculty_metric(bundle=bundle, faculty_id=42)

    assert metric is not None
    assert metric.linked_faculty_id == 42
    assert metric.overall_score == 0.835


async def test_faculty_summary_uses_linked_rollup_metric_for_historical_scopes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    faculty_user_id = 42
    service = _service()
    bundle = _linked_rollup_bundle(faculty_user_id=faculty_user_id)
    user = User(
        id=faculty_user_id,
        university_id=7,
        first_name='Farah',
        last_name='Historical',
        department_id=18,
    )

    async def _fake_build_scope(*, user: User) -> FacultyScopeMetadata:
        return FacultyScopeMetadata(
            faculty_id=int(user.id),
            faculty_name='Farah Historical',
            department_id=int(user.department_id),
            department_name='Historical Analytics',
        )

    async def _fake_resolve_selection_for_university(**_kwargs) -> _ResolvedScopeSelection:
        return _ResolvedScopeSelection(
            resolved=_ResolvedResultRun(period=None, run=None),
            rollup=bundle,
        )

    monkeypatch.setattr(service, '_build_faculty_scope', _fake_build_scope)
    monkeypatch.setattr(
        service,
        '_resolve_selection_for_university',
        _fake_resolve_selection_for_university,
    )

    response = await service.get_faculty_summary(
        user=user,
        period_id=None,
        scope_id=44,
        evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
    )

    assert response.empty_state.is_empty is False
    assert response.period.scope_id == 44
    assert response.summary.overall_score == 0.835
    assert response.summary.score_composition == AnalysisScoreComposition.COMPOSITE
