from __future__ import annotations

import math
from collections import defaultdict
from dataclasses import dataclass
from statistics import mean
from typing import Literal

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import Settings
from app.models.academic import SchoolTerm, Subject, SubjectOffering
from app.models.department import Department
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationSubmission,
    EvaluationTask,
    EvaluationTemplate,
    IntendedEvaluator,
    LikertScale,
    QuestionType,
    TemplateMode,
)
from app.models.evaluations_analysis import (
    AnalysisEvaluatorRole,
    AnalysisRunStatus,
    EvaluationAnalysisQualitativeResponse,
    EvaluationAnalysisQuantitativeAccumulator,
    EvaluationAnalysisRun,
    EvaluationAnalysisSubjectQuantitativeAccumulator,
    EvaluationAnalysisTimeframe,
    EvaluationDepartmentResult,
    EvaluationFacultyQualitativeResult,
    EvaluationFacultyQuantitativeResult,
    EvaluationFacultyResult,
    EvaluationSubjectResult,
    EvaluationUniversityResult,
)
from app.models.historical_evaluations import (
    HistoricalEvaluationArchive,
    HistoricalEvaluationRecord,
)
from app.models.major_department import MajorDepartment
from app.models.user import User
from app.schemas.evaluations.analysis_results import (
    AnalysisDashboardCollections,
    AnalysisDashboardComparison,
    AnalysisDashboardComparisonItem,
    AnalysisDashboardSummary,
    AnalysisDashboardTrendPoint,
    AnalysisDepartmentOption,
    AnalysisFeedbackBuckets,
    AnalysisOpenEndedResponseItem,
    AnalysisOpenEndedResponsesPage,
    AnalysisOverviewCollections,
    AnalysisOverviewCriteriaBreakdown,
    AnalysisOverviewCriteriaSection,
    AnalysisOverviewSummary,
    AnalysisRecordFilterOptions,
    AnalysisRecordPagination,
    AnalysisResultContextLabel,
    AnalysisResultDepartmentScope,
    AnalysisResultEmptyReason,
    AnalysisResultEmptyState,
    AnalysisResultEvaluatorSource,
    AnalysisResultEvaluatorSourceState,
    AnalysisResultPeriodMetadata,
    AnalysisResultPeriodRecordMetadata,
    AnalysisResultRollupNoticeCode,
    AnalysisResultSelectionKind,
    AnalysisResultUniversityScope,
    AnalysisResultWarningState,
    AnalysisSentimentCountSummary,
    AnalysisSubjectOption,
    AnalysisTemplateCriterionMetric,
    AnalysisTemplateDetailCollections,
    AnalysisTemplateDetailSection,
    AnalysisTemplateDetailSummary,
    AnalysisTemplateOpenEndedQuestion,
    AnalysisTemplateQuestionMetric,
    AnalysisTextResponseItem,
    CriterionScoreItem,
    DepartmentDashboardResponse,
    DepartmentDetailCollections,
    DepartmentDetailResponse,
    DepartmentFacultyResultItem,
    DepartmentOverviewResponse,
    DepartmentRecordItem,
    DepartmentRecordsResponse,
    DepartmentResultSummary,
    DepartmentScopeMetadata,
    DepartmentSummaryCollections,
    DepartmentSummaryResponse,
    DepartmentTemplateDetailResponse,
    FacultyDashboardResponse,
    FacultyDetailCollections,
    FacultyDetailResponse,
    FacultyOverviewResponse,
    FacultyQualitativeResponseItem,
    FacultyRecordItem,
    FacultyRecordsResponse,
    FacultyResultSummary,
    FacultyScopeMetadata,
    FacultySubjectScoreItem,
    FacultySummaryCollections,
    FacultySummaryResponse,
    FacultyTemplateDetailResponse,
    KeywordSummaryItem,
    QualitativeResponseKeyphraseItem,
    SentimentDistributionItem,
    UniversityDashboardResponse,
    UniversityDepartmentResultItem,
    UniversityDetailCollections,
    UniversityDetailResponse,
    UniversityOverviewResponse,
    UniversityRecordItem,
    UniversityRecordsResponse,
    UniversityResultSummary,
    UniversityScopeMetadata,
    UniversitySummaryCollections,
    UniversitySummaryResponse,
    UniversityTemplateDetailResponse,
)
from app.services.evaluations.analysis_aggregation import (
    NUMERICAL_SCORE_WEIGHT,
    QUALITATIVE_SCORE_WEIGHT,
    AnalysisAggregationResult,
    EvaluationAnalysisAggregationService,
)
from app.services.evaluations.analysis_keyphrases import is_low_signal_keyphrase
from app.services.evaluations.analysis_runs import _period_labels
from app.services.evaluations.analysis_timeframes import timeframe_labels_from_record
from app.services.evaluations.base import BaseEvaluationService
from app.services.evaluations.historical_analysis_support import (
    historical_archive_evaluator_role,
    historical_archive_template_mode,
    load_historical_template_structure,
)

_VISIBLE_RUN_STATUSES = (
    AnalysisRunStatus.COMPLETED,
    AnalysisRunStatus.COMPLETED_PARTIAL,
)
_ASSESSMENT_PERIOD_LABELS = {
    'midterm': 'Midterm',
    'final': 'Finals',
}
_LIKERT_SCALE_MAX = {
    LikertScale.FOUR_POINT: 4.0,
    LikertScale.FIVE_POINT: 5.0,
    LikertScale.SEVEN_POINT: 7.0,
}
_ASSESSMENT_PERIOD_SORT_ORDER = {
    'final': 2,
    'midterm': 1,
}
_SEMESTER_SORT_ORDER = {
    '1st semester': 1,
    '2nd semester': 2,
    'summer': 3,
}


@dataclass(frozen=True, slots=True)
class _ResolvedResultRun:
    period: EvaluationPeriod | None
    run: EvaluationAnalysisRun | None


@dataclass(frozen=True, slots=True)
class _ResultTemplateBinding:
    template_id: int
    template_name: str
    likert_scale: LikertScale | None
    questions: tuple[dict[str, object], ...]
    criteria: tuple[dict[str, object], ...]


@dataclass(frozen=True, slots=True)
class _ResolvedResultSelection:
    resolved_runs: tuple[_ResolvedResultRun, ...]
    selection_kind: AnalysisResultSelectionKind
    school_year_label: str | None = None
    semester: str | None = None
    assessment_period: str | None = None
    detail_available: bool = True
    rollup_notice_code: AnalysisResultRollupNoticeCode | None = None
    rollup_notice_message: str | None = None

    @property
    def anchor(self) -> _ResolvedResultRun:
        return (
            self.resolved_runs[0]
            if self.resolved_runs
            else _ResolvedResultRun(period=None, run=None)
        )

    @property
    def matched_run_count(self) -> int:
        return len(self.resolved_runs)


class EvaluationAnalysisResultsService(BaseEvaluationService):
    def __init__(self, *, session: AsyncSession, settings: Settings) -> None:
        super().__init__(session=session, settings=settings)
        self._aggregation_service: EvaluationAnalysisAggregationService | None = None
        self._aggregate_cache: dict[
            tuple[int, AnalysisResultEvaluatorSource],
            AnalysisAggregationResult,
        ] = {}
        self._count_scope_responses_cache: dict[
            tuple[
                int,
                tuple[int, ...] | None,
                int | None,
                AnalysisResultEvaluatorSource | None,
                int | None,
            ],
            int,
        ] = {}
        self._faculty_ids_for_department_cache: dict[tuple[int, int | None], list[int]] = {}
        self._historical_department_id_for_faculty_cache: dict[
            tuple[int, int],
            int | None,
        ] = {}
        self._available_departments_cache: dict[
            tuple[int, tuple[int, ...]],
            list[AnalysisDepartmentOption],
        ] = {}
        self._faculty_user_map_cache: dict[
            tuple[int, ...],
            dict[int, dict[str, int | None | str]],
        ] = {}

    async def reset_materialized_results(self, *, run_id: int) -> None:
        for model in (
            EvaluationUniversityResult,
            EvaluationDepartmentResult,
            EvaluationSubjectResult,
            EvaluationFacultyResult,
            EvaluationFacultyQualitativeResult,
            EvaluationFacultyQuantitativeResult,
        ):
            await self.session.execute(delete(model).where(model.run_id == run_id))

    def apply_aggregates(
        self,
        *,
        run: EvaluationAnalysisRun,
        aggregates,
    ) -> None:
        run.faculty_with_no_results = list(aggregates.faculty_with_no_results)

        self.session.add_all(
            [
                EvaluationFacultyQuantitativeResult(
                    run_id=run.id,
                    period_id=run.period_id,
                    faculty_id=result.faculty_id,
                    question_averages=result.question_averages,
                    criterion_averages=result.criterion_averages,
                    quantitative_score=result.quantitative_score,
                    quantitative_score_normalized=result.quantitative_score_normalized,
                    completion_rate=result.completion_rate,
                    submitted_count=result.submitted_count,
                    expected_count=result.expected_count,
                    score_composition=result.score_composition,
                    partial_fallback=result.partial_fallback,
                )
                for result in aggregates.faculty_quantitative_results
            ]
        )
        self.session.add_all(
            [
                EvaluationFacultyQualitativeResult(
                    run_id=run.id,
                    period_id=run.period_id,
                    faculty_id=result.faculty_id,
                    qualitative_score=result.qualitative_score,
                    dominant_sentiment=result.dominant_sentiment,
                    sentiment_distribution_summary=result.sentiment_distribution_summary,
                    top_keywords=result.top_keywords,
                    low_confidence_response_count=result.low_confidence_response_count,
                )
                for result in aggregates.faculty_qualitative_results
            ]
        )
        self.session.add_all(
            [
                EvaluationFacultyResult(
                    run_id=run.id,
                    period_id=run.period_id,
                    faculty_id=result.faculty_id,
                    overall_score=result.overall_score,
                    score_composition=result.score_composition,
                    partial_fallback=result.partial_fallback,
                )
                for result in aggregates.faculty_composite_results
            ]
        )
        self.session.add_all(
            [
                EvaluationSubjectResult(
                    run_id=run.id,
                    period_id=run.period_id,
                    faculty_id=result.faculty_id,
                    subject_id=result.subject_id,
                    quantitative_score_normalized=result.quantitative_score_normalized,
                    overall_score=result.overall_score,
                    score_composition=result.score_composition,
                )
                for result in aggregates.subject_results
            ]
        )
        self.session.add_all(
            [
                EvaluationDepartmentResult(
                    run_id=run.id,
                    period_id=run.period_id,
                    department_id=result.department_id,
                    dept_overall_score=result.dept_overall_score,
                    criterion_averages=result.criterion_averages,
                    dominant_sentiment=result.dominant_sentiment,
                    faculty_evaluated_count=result.faculty_evaluated_count,
                    faculty_total_count=result.faculty_total_count,
                    score_composition=result.score_composition,
                )
                for result in aggregates.department_results
            ]
        )
        if aggregates.university_result is not None:
            self.session.add(
                EvaluationUniversityResult(
                    run_id=run.id,
                    period_id=run.period_id,
                    university_overall_score=aggregates.university_result.university_overall_score,
                    department_score_breakdown=aggregates.university_result.department_score_breakdown,
                    criterion_averages=aggregates.university_result.criterion_averages,
                    dominant_sentiment=aggregates.university_result.dominant_sentiment,
                    departments_evaluated_count=aggregates.university_result.departments_evaluated_count,
                    departments_total_count=aggregates.university_result.departments_total_count,
                    total_faculty_evaluated=aggregates.university_result.total_faculty_evaluated,
                    score_composition=aggregates.university_result.score_composition,
                )
            )

    async def materialize_results(
        self,
        *,
        run_id: int,
        period_id: int | None,
        aggregation,
    ) -> None:
        run = await self.session.get(EvaluationAnalysisRun, run_id)
        if run is None:  # pragma: no cover
            raise RuntimeError(f'Analysis run {run_id} is missing during result materialization.')
        if run.period_id != period_id:  # pragma: no cover
            raise RuntimeError(
                f'Analysis run {run_id} period mismatch during result materialization.'
            )
        self.apply_aggregates(run=run, aggregates=aggregation)
        await self.session.flush()

    async def get_faculty_summary(
        self,
        *,
        user: User,
        timeframe_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> FacultySummaryResponse:
        scope = await self._build_faculty_scope(user=user)
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        if not selection.resolved_runs:
            return FacultySummaryResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=FacultyResultSummary(),
                collections=FacultySummaryCollections(),
            )
        if selection.matched_run_count == 1:
            resolved = selection.anchor
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=evaluator_source,
            )
            faculty_bundle = self._find_faculty_bundle(
                aggregation=aggregation,
                faculty_id=user.id,
            )
            if faculty_bundle is None:
                return FacultySummaryResponse(
                    scope=scope,
                    period=self._build_selection_period_metadata(selection),
                    evaluator_source=self._build_evaluator_source_state(evaluator_source),
                    incomplete_result_warning=self._build_selection_warning_state(selection),
                    empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                    summary=FacultyResultSummary(),
                    collections=FacultySummaryCollections(),
                )

            criterion_titles = self._criterion_title_map_for_resolved(resolved)
            qualitative_summary = faculty_bundle['qualitative']
            quantitative_summary = faculty_bundle['quantitative']
            composite_summary = faculty_bundle['composite']

            return FacultySummaryResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
                summary=FacultyResultSummary(
                    overall_score=self._as_float(composite_summary.overall_score),
                    quantitative_score_normalized=self._as_float(
                        quantitative_summary.quantitative_score_normalized
                    ),
                    qualitative_score=self._as_float(qualitative_summary.qualitative_score),
                    score_composition=composite_summary.score_composition,
                    dominant_sentiment=qualitative_summary.dominant_sentiment,
                    low_confidence_response_count=qualitative_summary.low_confidence_response_count,
                    partial_fallback=composite_summary.partial_fallback,
                ),
                collections=FacultySummaryCollections(
                    criterion_scores=self._criterion_score_items(
                        quantitative_summary.criterion_averages,
                        criterion_titles=criterion_titles,
                    ),
                    sentiment_distribution=self._sentiment_distribution_items(
                        qualitative_summary.sentiment_distribution_summary
                    ),
                    keyword_summary=self._keyword_summary_items(qualitative_summary.top_keywords),
                ),
            )

        overall_scores: list[tuple[float | None, int]] = []
        quantitative_scores: list[tuple[float | None, int]] = []
        qualitative_scores: list[tuple[float | None, int]] = []
        criterion_maps: list[tuple[dict[str, float] | dict, int]] = []
        low_confidence_response_count = 0
        partial_fallback = False
        score_composition: str | None = None
        has_scope_result = False

        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=evaluator_source,
            )
            faculty_bundle = self._find_faculty_bundle(aggregation=aggregation, faculty_id=user.id)
            if faculty_bundle is None:
                continue
            has_scope_result = True
            response_count = await self._count_scope_responses(
                run=resolved.run,
                faculty_ids=[user.id],
                evaluator_source=evaluator_source,
            )
            quantitative_summary = faculty_bundle['quantitative']
            qualitative_summary = faculty_bundle['qualitative']
            composite_summary = faculty_bundle['composite']
            overall_scores.append((self._as_float(composite_summary.overall_score), response_count))
            quantitative_scores.append(
                (
                    self._as_float(quantitative_summary.quantitative_score_normalized),
                    response_count,
                )
            )
            qualitative_scores.append(
                (self._as_float(qualitative_summary.qualitative_score), response_count)
            )
            criterion_maps.append((quantitative_summary.criterion_averages, response_count))
            low_confidence_response_count += int(qualitative_summary.low_confidence_response_count)
            partial_fallback = partial_fallback or bool(composite_summary.partial_fallback)
            score_composition = score_composition or composite_summary.score_composition

        if not has_scope_result:
            return FacultySummaryResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                summary=FacultyResultSummary(),
                collections=FacultySummaryCollections(),
            )

        qualitative_rows = await self._load_selection_scope_qualitative_rows(
            selection=selection,
            faculty_ids=[user.id],
            evaluator_source=evaluator_source,
        )
        sentiment_distribution = self._build_scope_sentiment_distribution(qualitative_rows)
        dominant_sentiment = None
        if sentiment_distribution:
            dominant_entry = max(sentiment_distribution, key=lambda item: item.count)
            dominant_sentiment = dominant_entry.label if dominant_entry.count > 0 else None
        criterion_scores = []
        if selection.detail_available:
            criterion_scores = self._criterion_score_items(
                self._weighted_average_map(criterion_maps),
                criterion_titles=self._criterion_title_map_for_resolved(selection.anchor),
            )
        return FacultySummaryResponse(
            scope=scope,
            period=self._build_selection_period_metadata(selection),
            evaluator_source=self._build_evaluator_source_state(evaluator_source),
            incomplete_result_warning=self._build_selection_warning_state(selection),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=FacultyResultSummary(
                overall_score=self._weighted_score(overall_scores),
                quantitative_score_normalized=self._weighted_score(quantitative_scores),
                qualitative_score=self._weighted_score(qualitative_scores),
                score_composition=score_composition,
                dominant_sentiment=dominant_sentiment,
                low_confidence_response_count=low_confidence_response_count,
                partial_fallback=partial_fallback,
            ),
            collections=FacultySummaryCollections(
                criterion_scores=criterion_scores,
                sentiment_distribution=sentiment_distribution,
                keyword_summary=self._build_scope_keyword_summary(qualitative_rows),
            ),
        )

    async def get_faculty_detail(
        self,
        *,
        user: User,
        timeframe_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> FacultyDetailResponse:
        scope = await self._build_faculty_scope(user=user)
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        if not selection.resolved_runs:
            return FacultyDetailResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=FacultyResultSummary(),
                collections=FacultyDetailCollections(),
            )
        if selection.matched_run_count == 1:
            resolved = selection.anchor
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=evaluator_source,
            )
            faculty_bundle = self._find_faculty_bundle(
                aggregation=aggregation,
                faculty_id=user.id,
            )
            if faculty_bundle is None:
                return FacultyDetailResponse(
                    scope=scope,
                    period=self._build_selection_period_metadata(selection),
                    evaluator_source=self._build_evaluator_source_state(evaluator_source),
                    incomplete_result_warning=self._build_selection_warning_state(selection),
                    empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                    summary=FacultyResultSummary(),
                    collections=FacultyDetailCollections(),
                )

            subject_rows = [
                subject_result
                for subject_result in aggregation.subject_results
                if int(subject_result.faculty_id) == int(user.id)
            ]
            subject_map = await self._subject_map([int(row.subject_id) for row in subject_rows])
            qualitative_rows = await self._load_qualitative_rows_for_scope(
                run_id=resolved.run.id,
                faculty_id=user.id,
                evaluator_source=evaluator_source,
            )
            qualitative_summary = faculty_bundle['qualitative']
            quantitative_summary = faculty_bundle['quantitative']
            composite_summary = faculty_bundle['composite']

            return FacultyDetailResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
                summary=FacultyResultSummary(
                    overall_score=self._as_float(composite_summary.overall_score),
                    quantitative_score_normalized=self._as_float(
                        quantitative_summary.quantitative_score_normalized
                    ),
                    qualitative_score=self._as_float(qualitative_summary.qualitative_score),
                    score_composition=composite_summary.score_composition,
                    dominant_sentiment=qualitative_summary.dominant_sentiment,
                    low_confidence_response_count=qualitative_summary.low_confidence_response_count,
                    partial_fallback=composite_summary.partial_fallback,
                ),
                collections=FacultyDetailCollections(
                    subject_results=[
                        FacultySubjectScoreItem(
                            subject_id=int(row.subject_id),
                            subject_code=subject_map.get(int(row.subject_id), {}).get('code'),
                            subject_name=subject_map.get(int(row.subject_id), {}).get(
                                'name', f'Subject {row.subject_id}'
                            ),
                            overall_score=self._as_float(row.overall_score),
                            quantitative_score_normalized=self._as_float(
                                row.quantitative_score_normalized
                            ),
                            score_composition=row.score_composition,
                        )
                        for row in sorted(subject_rows, key=lambda item: int(item.subject_id))
                    ],
                    qualitative_responses=[
                        FacultyQualitativeResponseItem(
                            analysis_response_id=int(row.id),
                            evaluator_role=row.evaluator_role,
                            sentiment_label=row.sentiment_label,
                            qualitative_score=self._as_float(row.qualitative_score),
                            analysis_source=row.analysis_source,
                            low_confidence=bool(row.low_confidence),
                            truncated=bool(row.truncated),
                            skipped=bool(row.skipped),
                            skip_reason=row.skip_reason,
                            keyphrases=[
                                QualitativeResponseKeyphraseItem(
                                    keyphrase_text=keyphrase.keyphrase_text,
                                    normalized_keyphrase=keyphrase.normalized_keyphrase,
                                    sentiment_label=keyphrase.sentiment_label,
                                )
                                for keyphrase in sorted(
                                    row.keyphrases,
                                    key=lambda item: int(item.keyphrase_index),
                                )
                            ],
                        )
                        for row in qualitative_rows
                    ],
                ),
            )

        overall_scores: list[tuple[float | None, int]] = []
        quantitative_scores: list[tuple[float | None, int]] = []
        qualitative_scores: list[tuple[float | None, int]] = []
        low_confidence_response_count = 0
        partial_fallback = False
        score_composition: str | None = None
        has_scope_result = False
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=evaluator_source,
            )
            faculty_bundle = self._find_faculty_bundle(aggregation=aggregation, faculty_id=user.id)
            if faculty_bundle is None:
                continue
            has_scope_result = True
            response_count = await self._count_scope_responses(
                run=resolved.run,
                faculty_ids=[user.id],
                evaluator_source=evaluator_source,
            )
            quantitative_summary = faculty_bundle['quantitative']
            qualitative_summary = faculty_bundle['qualitative']
            composite_summary = faculty_bundle['composite']
            overall_scores.append((self._as_float(composite_summary.overall_score), response_count))
            quantitative_scores.append(
                (
                    self._as_float(quantitative_summary.quantitative_score_normalized),
                    response_count,
                )
            )
            qualitative_scores.append(
                (self._as_float(qualitative_summary.qualitative_score), response_count)
            )
            low_confidence_response_count += int(qualitative_summary.low_confidence_response_count)
            partial_fallback = partial_fallback or bool(composite_summary.partial_fallback)
            score_composition = score_composition or composite_summary.score_composition
        if not has_scope_result:
            return FacultyDetailResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                summary=FacultyResultSummary(),
                collections=FacultyDetailCollections(),
            )

        qualitative_rows = await self._load_selection_qualitative_rows_for_scope(
            selection=selection,
            faculty_id=user.id,
            evaluator_source=evaluator_source,
        )
        sentiment_distribution = self._build_scope_sentiment_distribution(qualitative_rows)
        dominant_sentiment = None
        if sentiment_distribution:
            dominant_entry = max(sentiment_distribution, key=lambda item: item.count)
            dominant_sentiment = dominant_entry.label if dominant_entry.count > 0 else None
        return FacultyDetailResponse(
            scope=scope,
            period=self._build_selection_period_metadata(selection),
            evaluator_source=self._build_evaluator_source_state(evaluator_source),
            incomplete_result_warning=self._build_selection_warning_state(selection),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=FacultyResultSummary(
                overall_score=self._weighted_score(overall_scores),
                quantitative_score_normalized=self._weighted_score(quantitative_scores),
                qualitative_score=self._weighted_score(qualitative_scores),
                score_composition=score_composition,
                dominant_sentiment=dominant_sentiment,
                low_confidence_response_count=low_confidence_response_count,
                partial_fallback=partial_fallback,
            ),
            collections=FacultyDetailCollections(
                subject_results=await self._merged_faculty_subject_items(
                    selection=selection,
                    faculty_id=user.id,
                ),
                qualitative_responses=[
                    FacultyQualitativeResponseItem(
                        analysis_response_id=int(row.id),
                        evaluator_role=row.evaluator_role,
                        sentiment_label=row.sentiment_label,
                        qualitative_score=self._as_float(row.qualitative_score),
                        analysis_source=row.analysis_source,
                        low_confidence=bool(row.low_confidence),
                        truncated=bool(row.truncated),
                        skipped=bool(row.skipped),
                        skip_reason=row.skip_reason,
                        keyphrases=[
                            QualitativeResponseKeyphraseItem(
                                keyphrase_text=keyphrase.keyphrase_text,
                                normalized_keyphrase=keyphrase.normalized_keyphrase,
                                sentiment_label=keyphrase.sentiment_label,
                            )
                            for keyphrase in sorted(
                                row.keyphrases,
                                key=lambda item: int(item.keyphrase_index),
                            )
                        ],
                    )
                    for row in qualitative_rows
                ],
            ),
        )

    async def get_department_summary(
        self,
        *,
        user: User,
        timeframe_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> DepartmentSummaryResponse:
        scope = await self._build_department_scope(user=user)
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        if not selection.resolved_runs:
            return DepartmentSummaryResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=DepartmentResultSummary(),
                collections=DepartmentSummaryCollections(),
            )
        if selection.matched_run_count == 1:
            resolved = selection.anchor
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=evaluator_source,
            )
            department_result = next(
                (
                    row
                    for row in aggregation.department_results
                    if int(row.department_id) == int(user.department_id)
                ),
                None,
            )
            if department_result is None or department_result.dept_overall_score is None:
                return DepartmentSummaryResponse(
                    scope=scope,
                    period=self._build_selection_period_metadata(selection),
                    evaluator_source=self._build_evaluator_source_state(evaluator_source),
                    incomplete_result_warning=self._build_selection_warning_state(selection),
                    empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                    summary=DepartmentResultSummary(),
                    collections=DepartmentSummaryCollections(),
                )

            faculty_items = await self._department_faculty_items(
                aggregation=aggregation,
                department_id=int(user.department_id),
                preview_limit=5,
                run=resolved.run,
            )
            criterion_titles = self._criterion_title_map_for_resolved(resolved)
            return DepartmentSummaryResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
                summary=DepartmentResultSummary(
                    overall_score=self._as_float(department_result.dept_overall_score),
                    faculty_evaluated_count=department_result.faculty_evaluated_count,
                    faculty_total_count=department_result.faculty_total_count,
                    dominant_sentiment=department_result.dominant_sentiment,
                    score_composition=department_result.score_composition,
                ),
                collections=DepartmentSummaryCollections(
                    criterion_scores=self._criterion_score_items(
                        department_result.criterion_averages,
                        criterion_titles=criterion_titles,
                    ),
                    faculty_results_preview=faculty_items,
                ),
            )

        overall_scores: list[tuple[float | None, int]] = []
        criterion_maps: list[tuple[dict[str, float] | dict, int]] = []
        faculty_evaluated_count = 0
        faculty_total_count = 0
        score_composition: str | None = None
        has_scope_result = False
        all_faculty_ids: set[int] = set()
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=evaluator_source,
            )
            department_result = self._find_department_result(
                aggregation=aggregation,
                department_id=int(user.department_id),
            )
            if department_result is None or department_result.dept_overall_score is None:
                continue
            has_scope_result = True
            response_count = await self._count_scope_responses(
                run=resolved.run,
                department_id=int(user.department_id),
                evaluator_source=evaluator_source,
            )
            overall_scores.append(
                (self._as_float(department_result.dept_overall_score), response_count)
            )
            criterion_maps.append((department_result.criterion_averages, response_count))
            faculty_evaluated_count += int(department_result.faculty_evaluated_count or 0)
            faculty_total_count = max(
                faculty_total_count,
                int(department_result.faculty_total_count or 0),
            )
            score_composition = score_composition or department_result.score_composition
            all_faculty_ids.update(
                await self._faculty_ids_for_department(
                    department_id=int(user.department_id),
                    run=resolved.run,
                )
            )
        if not has_scope_result:
            return DepartmentSummaryResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                summary=DepartmentResultSummary(),
                collections=DepartmentSummaryCollections(),
            )

        qualitative_rows = await self._load_selection_scope_qualitative_rows(
            selection=selection,
            faculty_ids=sorted(all_faculty_ids),
            evaluator_source=evaluator_source,
        )
        sentiment_distribution = self._build_scope_sentiment_distribution(qualitative_rows)
        dominant_sentiment = None
        if sentiment_distribution:
            dominant_entry = max(sentiment_distribution, key=lambda item: item.count)
            dominant_sentiment = dominant_entry.label if dominant_entry.count > 0 else None
        criterion_scores = []
        if selection.detail_available:
            criterion_scores = self._criterion_score_items(
                self._weighted_average_map(criterion_maps),
                criterion_titles=self._criterion_title_map_for_resolved(selection.anchor),
            )
        return DepartmentSummaryResponse(
            scope=scope,
            period=self._build_selection_period_metadata(selection),
            evaluator_source=self._build_evaluator_source_state(evaluator_source),
            incomplete_result_warning=self._build_selection_warning_state(selection),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=DepartmentResultSummary(
                overall_score=self._weighted_score(overall_scores),
                faculty_evaluated_count=faculty_evaluated_count,
                faculty_total_count=faculty_total_count,
                dominant_sentiment=dominant_sentiment,
                score_composition=score_composition,
            ),
            collections=DepartmentSummaryCollections(
                criterion_scores=criterion_scores,
                faculty_results_preview=await self._merged_department_faculty_items(
                    selection=selection,
                    department_id=int(user.department_id),
                    preview_limit=5,
                ),
            ),
        )

    async def get_department_detail(
        self,
        *,
        user: User,
        timeframe_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> DepartmentDetailResponse:
        scope = await self._build_department_scope(user=user)
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        if not selection.resolved_runs:
            return DepartmentDetailResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=DepartmentResultSummary(),
                collections=DepartmentDetailCollections(),
            )
        if selection.matched_run_count == 1:
            resolved = selection.anchor
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=evaluator_source,
            )
            department_result = next(
                (
                    row
                    for row in aggregation.department_results
                    if int(row.department_id) == int(user.department_id)
                ),
                None,
            )
            if department_result is None or department_result.dept_overall_score is None:
                return DepartmentDetailResponse(
                    scope=scope,
                    period=self._build_selection_period_metadata(selection),
                    evaluator_source=self._build_evaluator_source_state(evaluator_source),
                    incomplete_result_warning=self._build_selection_warning_state(selection),
                    empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                    summary=DepartmentResultSummary(),
                    collections=DepartmentDetailCollections(),
                )

            faculty_items = await self._department_faculty_items(
                aggregation=aggregation,
                department_id=int(user.department_id),
                preview_limit=None,
                run=resolved.run,
            )
            return DepartmentDetailResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
                summary=DepartmentResultSummary(
                    overall_score=self._as_float(department_result.dept_overall_score),
                    faculty_evaluated_count=department_result.faculty_evaluated_count,
                    faculty_total_count=department_result.faculty_total_count,
                    dominant_sentiment=department_result.dominant_sentiment,
                    score_composition=department_result.score_composition,
                ),
                collections=DepartmentDetailCollections(faculty_results=faculty_items),
            )

        overall_scores: list[tuple[float | None, int]] = []
        faculty_evaluated_count = 0
        faculty_total_count = 0
        score_composition: str | None = None
        has_scope_result = False
        all_faculty_ids: set[int] = set()
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=evaluator_source,
            )
            department_result = self._find_department_result(
                aggregation=aggregation,
                department_id=int(user.department_id),
            )
            if department_result is None or department_result.dept_overall_score is None:
                continue
            has_scope_result = True
            response_count = await self._count_scope_responses(
                run=resolved.run,
                department_id=int(user.department_id),
                evaluator_source=evaluator_source,
            )
            overall_scores.append(
                (self._as_float(department_result.dept_overall_score), response_count)
            )
            faculty_evaluated_count += int(department_result.faculty_evaluated_count or 0)
            faculty_total_count = max(
                faculty_total_count,
                int(department_result.faculty_total_count or 0),
            )
            score_composition = score_composition or department_result.score_composition
            all_faculty_ids.update(
                await self._faculty_ids_for_department(
                    department_id=int(user.department_id),
                    run=resolved.run,
                )
            )
        if not has_scope_result:
            return DepartmentDetailResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                summary=DepartmentResultSummary(),
                collections=DepartmentDetailCollections(),
            )

        qualitative_rows = await self._load_selection_scope_qualitative_rows(
            selection=selection,
            faculty_ids=sorted(all_faculty_ids),
            evaluator_source=evaluator_source,
        )
        sentiment_distribution = self._build_scope_sentiment_distribution(qualitative_rows)
        dominant_sentiment = None
        if sentiment_distribution:
            dominant_entry = max(sentiment_distribution, key=lambda item: item.count)
            dominant_sentiment = dominant_entry.label if dominant_entry.count > 0 else None
        return DepartmentDetailResponse(
            scope=scope,
            period=self._build_selection_period_metadata(selection),
            evaluator_source=self._build_evaluator_source_state(evaluator_source),
            incomplete_result_warning=self._build_selection_warning_state(selection),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=DepartmentResultSummary(
                overall_score=self._weighted_score(overall_scores),
                faculty_evaluated_count=faculty_evaluated_count,
                faculty_total_count=faculty_total_count,
                dominant_sentiment=dominant_sentiment,
                score_composition=score_composition,
            ),
            collections=DepartmentDetailCollections(
                faculty_results=await self._merged_department_faculty_items(
                    selection=selection,
                    department_id=int(user.department_id),
                    preview_limit=None,
                )
            ),
        )

    async def get_university_summary(
        self,
        *,
        user: User,
        timeframe_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> UniversitySummaryResponse:
        scope = UniversityScopeMetadata(university_id=user.university_id)
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        if not selection.resolved_runs:
            return UniversitySummaryResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=UniversityResultSummary(),
                collections=UniversitySummaryCollections(),
            )
        if selection.matched_run_count == 1:
            resolved = selection.anchor
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=evaluator_source,
            )
            university_result = aggregation.university_result
            if (
                university_result.university_overall_score is None
                or university_result.departments_evaluated_count <= 0
            ):
                return UniversitySummaryResponse(
                    scope=scope,
                    period=self._build_selection_period_metadata(selection),
                    evaluator_source=self._build_evaluator_source_state(evaluator_source),
                    incomplete_result_warning=self._build_selection_warning_state(selection),
                    empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                    summary=UniversityResultSummary(),
                    collections=UniversitySummaryCollections(),
                )

            criterion_titles = self._criterion_title_map_for_resolved(resolved)
            department_items = await self._university_department_items(
                aggregation=aggregation,
                preview_limit=5,
            )
            return UniversitySummaryResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
                summary=UniversityResultSummary(
                    overall_score=self._as_float(university_result.university_overall_score),
                    departments_evaluated_count=university_result.departments_evaluated_count,
                    departments_total_count=university_result.departments_total_count,
                    total_faculty_evaluated=university_result.total_faculty_evaluated,
                    dominant_sentiment=university_result.dominant_sentiment,
                    score_composition=university_result.score_composition,
                ),
                collections=UniversitySummaryCollections(
                    criterion_scores=self._criterion_score_items(
                        university_result.criterion_averages,
                        criterion_titles=criterion_titles,
                    ),
                    department_results_preview=department_items,
                ),
            )

        overall_scores: list[tuple[float | None, int]] = []
        criterion_maps: list[tuple[dict[str, float] | dict, int]] = []
        departments_evaluated_count = 0
        departments_total_count = 0
        total_faculty_evaluated = 0
        score_composition: str | None = None
        has_scope_result = False
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=evaluator_source,
            )
            university_result = aggregation.university_result
            if (
                university_result.university_overall_score is None
                or university_result.departments_evaluated_count <= 0
            ):
                continue
            has_scope_result = True
            response_count = await self._count_scope_responses(
                run=resolved.run,
                evaluator_source=evaluator_source,
            )
            overall_scores.append(
                (self._as_float(university_result.university_overall_score), response_count)
            )
            criterion_maps.append((university_result.criterion_averages, response_count))
            departments_evaluated_count += int(university_result.departments_evaluated_count or 0)
            departments_total_count = max(
                departments_total_count,
                int(university_result.departments_total_count or 0),
            )
            total_faculty_evaluated += int(university_result.total_faculty_evaluated or 0)
            score_composition = score_composition or university_result.score_composition
        if not has_scope_result:
            return UniversitySummaryResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                summary=UniversityResultSummary(),
                collections=UniversitySummaryCollections(),
            )

        qualitative_rows = await self._load_selection_scope_qualitative_rows(
            selection=selection,
            evaluator_source=evaluator_source,
        )
        sentiment_distribution = self._build_scope_sentiment_distribution(qualitative_rows)
        dominant_sentiment = None
        if sentiment_distribution:
            dominant_entry = max(sentiment_distribution, key=lambda item: item.count)
            dominant_sentiment = dominant_entry.label if dominant_entry.count > 0 else None
        criterion_scores = []
        if selection.detail_available:
            criterion_scores = self._criterion_score_items(
                self._weighted_average_map(criterion_maps),
                criterion_titles=self._criterion_title_map_for_resolved(selection.anchor),
            )
        return UniversitySummaryResponse(
            scope=scope,
            period=self._build_selection_period_metadata(selection),
            evaluator_source=self._build_evaluator_source_state(evaluator_source),
            incomplete_result_warning=self._build_selection_warning_state(selection),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=UniversityResultSummary(
                overall_score=self._weighted_score(overall_scores),
                departments_evaluated_count=departments_evaluated_count,
                departments_total_count=departments_total_count,
                total_faculty_evaluated=total_faculty_evaluated,
                dominant_sentiment=dominant_sentiment,
                score_composition=score_composition,
            ),
            collections=UniversitySummaryCollections(
                criterion_scores=criterion_scores,
                department_results_preview=await self._merged_university_department_items(
                    selection=selection,
                    preview_limit=5,
                ),
            ),
        )

    async def get_university_detail(
        self,
        *,
        user: User,
        timeframe_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> UniversityDetailResponse:
        scope = UniversityScopeMetadata(university_id=user.university_id)
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        if not selection.resolved_runs:
            return UniversityDetailResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=UniversityResultSummary(),
                collections=UniversityDetailCollections(),
            )
        if selection.matched_run_count == 1:
            resolved = selection.anchor
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=evaluator_source,
            )
            university_result = aggregation.university_result
            if (
                university_result.university_overall_score is None
                or university_result.departments_evaluated_count <= 0
            ):
                return UniversityDetailResponse(
                    scope=scope,
                    period=self._build_selection_period_metadata(selection),
                    evaluator_source=self._build_evaluator_source_state(evaluator_source),
                    incomplete_result_warning=self._build_selection_warning_state(selection),
                    empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                    summary=UniversityResultSummary(),
                    collections=UniversityDetailCollections(),
                )

            department_items = await self._university_department_items(
                aggregation=aggregation,
                preview_limit=None,
            )
            return UniversityDetailResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
                summary=UniversityResultSummary(
                    overall_score=self._as_float(university_result.university_overall_score),
                    departments_evaluated_count=university_result.departments_evaluated_count,
                    departments_total_count=university_result.departments_total_count,
                    total_faculty_evaluated=university_result.total_faculty_evaluated,
                    dominant_sentiment=university_result.dominant_sentiment,
                    score_composition=university_result.score_composition,
                ),
                collections=UniversityDetailCollections(department_results=department_items),
            )

        overall_scores: list[tuple[float | None, int]] = []
        departments_evaluated_count = 0
        departments_total_count = 0
        total_faculty_evaluated = 0
        score_composition: str | None = None
        has_scope_result = False
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=evaluator_source,
            )
            university_result = aggregation.university_result
            if (
                university_result.university_overall_score is None
                or university_result.departments_evaluated_count <= 0
            ):
                continue
            has_scope_result = True
            response_count = await self._count_scope_responses(
                run=resolved.run,
                evaluator_source=evaluator_source,
            )
            overall_scores.append(
                (self._as_float(university_result.university_overall_score), response_count)
            )
            departments_evaluated_count += int(university_result.departments_evaluated_count or 0)
            departments_total_count = max(
                departments_total_count,
                int(university_result.departments_total_count or 0),
            )
            total_faculty_evaluated += int(university_result.total_faculty_evaluated or 0)
            score_composition = score_composition or university_result.score_composition
        if not has_scope_result:
            return UniversityDetailResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                summary=UniversityResultSummary(),
                collections=UniversityDetailCollections(),
            )

        qualitative_rows = await self._load_selection_scope_qualitative_rows(
            selection=selection,
            evaluator_source=evaluator_source,
        )
        sentiment_distribution = self._build_scope_sentiment_distribution(qualitative_rows)
        dominant_sentiment = None
        if sentiment_distribution:
            dominant_entry = max(sentiment_distribution, key=lambda item: item.count)
            dominant_sentiment = dominant_entry.label if dominant_entry.count > 0 else None
        return UniversityDetailResponse(
            scope=scope,
            period=self._build_selection_period_metadata(selection),
            evaluator_source=self._build_evaluator_source_state(evaluator_source),
            incomplete_result_warning=self._build_selection_warning_state(selection),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=UniversityResultSummary(
                overall_score=self._weighted_score(overall_scores),
                departments_evaluated_count=departments_evaluated_count,
                departments_total_count=departments_total_count,
                total_faculty_evaluated=total_faculty_evaluated,
                dominant_sentiment=dominant_sentiment,
                score_composition=score_composition,
            ),
            collections=UniversityDetailCollections(
                department_results=await self._merged_university_department_items(
                    selection=selection,
                    preview_limit=None,
                )
            ),
        )

    async def get_faculty_records(
        self,
        *,
        user: User,
        page: int = 1,
        page_size: int = 5,
        search: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
    ) -> FacultyRecordsResponse:
        scope = await self._build_faculty_scope(user=user)
        visible_runs = await self._list_visible_runs_for_university(
            university_id=user.university_id
        )
        records: list[FacultyRecordItem] = []
        for selection in self._group_visible_runs(visible_runs):
            combined_scores: list[tuple[float | None, int]] = []
            student_scores: list[tuple[float | None, int]] = []
            department_scores: list[tuple[float | None, int]] = []
            has_scope_result = False
            for resolved in selection.resolved_runs:
                combined = await self._aggregate_for_source(
                    run=resolved.run,
                    evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
                )
                combined_bundle = self._find_faculty_bundle(
                    aggregation=combined, faculty_id=user.id
                )
                if combined_bundle is None:
                    continue
                has_scope_result = True
                student = await self._aggregate_for_source(
                    run=resolved.run,
                    evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
                )
                department_head = await self._aggregate_for_source(
                    run=resolved.run,
                    evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
                )
                student_bundle = self._find_faculty_bundle(aggregation=student, faculty_id=user.id)
                department_bundle = self._find_faculty_bundle(
                    aggregation=department_head,
                    faculty_id=user.id,
                )
                combined_scores.append(
                    (
                        self._faculty_overall_score(combined_bundle),
                        await self._count_scope_responses(
                            run=resolved.run,
                            faculty_ids=[user.id],
                            evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
                        ),
                    )
                )
                student_scores.append(
                    (
                        self._faculty_overall_score(student_bundle),
                        await self._count_scope_responses(
                            run=resolved.run,
                            faculty_ids=[user.id],
                            evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
                        ),
                    )
                )
                department_scores.append(
                    (
                        self._faculty_overall_score(department_bundle),
                        await self._count_scope_responses(
                            run=resolved.run,
                            faculty_ids=[user.id],
                            evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
                        ),
                    )
                )
            if not has_scope_result:
                continue
            records.append(
                FacultyRecordItem(
                    period=self._build_selection_record_period_metadata(selection),
                    student_overall_score=self._weighted_score(student_scores),
                    department_head_overall_score=self._weighted_score(department_scores),
                    overall_score=self._weighted_score(combined_scores),
                )
            )

        filtered_records = self._filter_record_items(
            records=records,
            search=search,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        return FacultyRecordsResponse(
            scope=scope,
            empty_state=self._filtered_records_empty_state(
                visible_runs=visible_runs,
                all_records=records,
                filtered_records=filtered_records,
            ),
            filters=self._record_filter_options(records),
            pagination=self._record_pagination(
                page=page,
                page_size=page_size,
                total_items=len(filtered_records),
            ),
            records=self._paginate_record_items(
                records=filtered_records,
                page=page,
                page_size=page_size,
            ),
        )

    async def get_department_records(
        self,
        *,
        user: User,
        page: int = 1,
        page_size: int = 5,
        search: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
    ) -> DepartmentRecordsResponse:
        scope = await self._build_department_scope(user=user)
        visible_runs = await self._list_visible_runs_for_university(
            university_id=user.university_id
        )
        records: list[DepartmentRecordItem] = []
        for selection in self._group_visible_runs(visible_runs):
            weighted_scores: list[tuple[float | None, int]] = []
            has_scope_result = False
            for resolved in selection.resolved_runs:
                aggregation = await self._aggregate_for_source(
                    run=resolved.run,
                    evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
                )
                department_result = self._find_department_result(
                    aggregation=aggregation,
                    department_id=int(user.department_id),
                )
                if department_result is None or department_result.dept_overall_score is None:
                    continue
                has_scope_result = True
                weighted_scores.append(
                    (
                        self._as_float(department_result.dept_overall_score),
                        await self._count_scope_responses(
                            run=resolved.run,
                            department_id=int(user.department_id),
                        ),
                    )
                )
            if not has_scope_result:
                continue
            records.append(
                DepartmentRecordItem(
                    period=self._build_selection_record_period_metadata(selection),
                    overall_score=self._weighted_score(weighted_scores),
                )
            )

        filtered_records = self._filter_record_items(
            records=records,
            search=search,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        return DepartmentRecordsResponse(
            scope=scope,
            empty_state=self._filtered_records_empty_state(
                visible_runs=visible_runs,
                all_records=records,
                filtered_records=filtered_records,
            ),
            filters=self._record_filter_options(records),
            pagination=self._record_pagination(
                page=page,
                page_size=page_size,
                total_items=len(filtered_records),
            ),
            records=self._paginate_record_items(
                records=filtered_records,
                page=page,
                page_size=page_size,
            ),
        )

    async def get_university_records(
        self,
        *,
        user: User,
        page: int = 1,
        page_size: int = 5,
        search: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
    ) -> UniversityRecordsResponse:
        visible_runs = await self._list_visible_runs_for_university(
            university_id=user.university_id
        )
        records: list[UniversityRecordItem] = []
        for selection in self._group_visible_runs(visible_runs):
            weighted_scores: list[tuple[float | None, int]] = []
            has_scope_result = False
            for resolved in selection.resolved_runs:
                aggregation = await self._aggregate_for_source(
                    run=resolved.run,
                    evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
                )
                if aggregation.university_result.university_overall_score is None:
                    continue
                has_scope_result = True
                weighted_scores.append(
                    (
                        self._as_float(aggregation.university_result.university_overall_score),
                        await self._count_scope_responses(run=resolved.run),
                    )
                )
            if not has_scope_result:
                continue
            records.append(
                UniversityRecordItem(
                    period=self._build_selection_record_period_metadata(selection),
                    overall_score=self._weighted_score(weighted_scores),
                )
            )

        filtered_records = self._filter_record_items(
            records=records,
            search=search,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        return UniversityRecordsResponse(
            scope=UniversityScopeMetadata(university_id=user.university_id),
            empty_state=self._filtered_records_empty_state(
                visible_runs=visible_runs,
                all_records=records,
                filtered_records=filtered_records,
            ),
            filters=self._record_filter_options(records),
            pagination=self._record_pagination(
                page=page,
                page_size=page_size,
                total_items=len(filtered_records),
            ),
            records=self._paginate_record_items(
                records=filtered_records,
                page=page,
                page_size=page_size,
            ),
        )

    async def get_faculty_dashboard(
        self,
        *,
        user: User,
        period_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
    ) -> FacultyDashboardResponse:
        return await self._build_dashboard_for_faculty_scope(
            scope=await self._build_faculty_scope(user=user),
            university_id=user.university_id,
            period_id=period_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
            faculty_id=user.id,
        )

    async def get_department_dashboard(
        self,
        *,
        user: User,
        period_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        scope: AnalysisResultDepartmentScope,
    ) -> DepartmentDashboardResponse:
        if scope is AnalysisResultDepartmentScope.SELF:
            return await self._get_department_self_dashboard(
                user=user,
                period_id=period_id,
                source_kind=source_kind,
                school_year_label=school_year_label,
                semester=semester,
                assessment_period=assessment_period,
            )
        return await self._get_department_scope_dashboard(
            user=user,
            period_id=period_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
            department_id=int(user.department_id),
            scope_metadata=await self._build_department_scope(user=user),
            include_self_available=True,
        )

    async def get_university_dashboard(
        self,
        *,
        user: User,
        period_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        scope: AnalysisResultUniversityScope,
        department_id: int | None,
    ) -> UniversityDashboardResponse | None:
        university_scope = UniversityScopeMetadata(university_id=user.university_id)
        if scope is AnalysisResultUniversityScope.DEPARTMENT:
            if not await self._department_exists_in_university(
                university_id=user.university_id,
                department_id=int(department_id),
            ):
                return None
            department_name = await self.session.scalar(
                select(Department.name).where(Department.id == int(department_id))
            )
            return await self._get_department_scope_dashboard(
                user=user,
                period_id=period_id,
                source_kind=source_kind,
                school_year_label=school_year_label,
                semester=semester,
                assessment_period=assessment_period,
                department_id=int(department_id),
                scope_metadata=university_scope,
                scope_label=department_name or f'Department {department_id}',
                include_self_available=False,
            )
        return await self._build_dashboard_for_university_scope(
            scope=university_scope,
            university_id=user.university_id,
            period_id=period_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )

    async def get_faculty_overview(
        self,
        *,
        user: User,
        timeframe_id: int | None = None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
    ) -> FacultyOverviewResponse:
        return await self._build_overview_for_faculty_scope(
            scope=await self._build_faculty_scope(user=user),
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
            faculty_id=user.id,
        )

    async def get_department_overview(
        self,
        *,
        user: User,
        timeframe_id: int | None = None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        scope: AnalysisResultDepartmentScope,
    ) -> DepartmentOverviewResponse:
        if scope is AnalysisResultDepartmentScope.SELF:
            return await self._build_overview_for_faculty_scope(
                scope=await self._build_department_scope(user=user),
                university_id=user.university_id,
                timeframe_id=timeframe_id,
                source_kind=source_kind,
                school_year_label=school_year_label,
                semester=semester,
                assessment_period=assessment_period,
                faculty_id=user.id,
            )
        return await self._build_overview_for_department_scope(
            scope=await self._build_department_scope(user=user),
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
            department_id=int(user.department_id),
            self_available=await self._self_available(
                university_id=user.university_id,
                timeframe_id=timeframe_id,
                source_kind=source_kind,
                school_year_label=school_year_label,
                semester=semester,
                assessment_period=assessment_period,
                faculty_id=user.id,
            ),
        )

    async def get_university_overview(
        self,
        *,
        user: User,
        timeframe_id: int | None = None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        scope: AnalysisResultUniversityScope,
        department_id: int | None,
    ) -> UniversityOverviewResponse | None:
        if scope is AnalysisResultUniversityScope.DEPARTMENT:
            if not await self._department_exists_in_university(
                university_id=user.university_id,
                department_id=int(department_id),
            ):
                return None
            return await self._build_overview_for_department_scope(
                scope=UniversityScopeMetadata(university_id=user.university_id),
                university_id=user.university_id,
                timeframe_id=timeframe_id,
                source_kind=source_kind,
                school_year_label=school_year_label,
                semester=semester,
                assessment_period=assessment_period,
                department_id=int(department_id),
            )
        return await self._build_overview_for_university_scope(
            scope=UniversityScopeMetadata(university_id=user.university_id),
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )

    async def get_faculty_template_detail(
        self,
        *,
        user: User,
        timeframe_id: int | None = None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        evaluator_source: AnalysisResultEvaluatorSource,
        subject_id: int | None,
    ) -> FacultyTemplateDetailResponse:
        return await self._build_template_detail_for_faculty_scope(
            scope=await self._build_faculty_scope(user=user),
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
            faculty_id=user.id,
            evaluator_source=evaluator_source,
            subject_id=subject_id,
        )

    async def get_department_template_detail(
        self,
        *,
        user: User,
        timeframe_id: int | None = None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        scope: AnalysisResultDepartmentScope,
        evaluator_source: AnalysisResultEvaluatorSource,
        subject_id: int | None,
    ) -> DepartmentTemplateDetailResponse:
        if scope is AnalysisResultDepartmentScope.SELF:
            return await self._build_template_detail_for_faculty_scope(
                scope=await self._build_department_scope(user=user),
                university_id=user.university_id,
                timeframe_id=timeframe_id,
                source_kind=source_kind,
                school_year_label=school_year_label,
                semester=semester,
                assessment_period=assessment_period,
                faculty_id=user.id,
                evaluator_source=evaluator_source,
                subject_id=subject_id,
            )
        return await self._build_template_detail_for_department_scope(
            scope=await self._build_department_scope(user=user),
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
            department_id=int(user.department_id),
            evaluator_source=evaluator_source,
            self_available=await self._self_available(
                university_id=user.university_id,
                timeframe_id=timeframe_id,
                source_kind=source_kind,
                school_year_label=school_year_label,
                semester=semester,
                assessment_period=assessment_period,
                faculty_id=user.id,
            ),
        )

    async def get_university_template_detail(
        self,
        *,
        user: User,
        timeframe_id: int | None = None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        scope: AnalysisResultUniversityScope,
        department_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> UniversityTemplateDetailResponse | None:
        if scope is AnalysisResultUniversityScope.DEPARTMENT:
            if not await self._department_exists_in_university(
                university_id=user.university_id,
                department_id=int(department_id),
            ):
                return None
            return await self._build_template_detail_for_department_scope(
                scope=UniversityScopeMetadata(university_id=user.university_id),
                university_id=user.university_id,
                timeframe_id=timeframe_id,
                source_kind=source_kind,
                school_year_label=school_year_label,
                semester=semester,
                assessment_period=assessment_period,
                department_id=int(department_id),
                evaluator_source=evaluator_source,
            )
        return await self._build_template_detail_for_university_scope(
            scope=UniversityScopeMetadata(university_id=user.university_id),
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
            evaluator_source=evaluator_source,
        )

    async def get_faculty_open_ended_responses(
        self,
        *,
        user: User,
        timeframe_id: int | None = None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        evaluator_source: AnalysisResultEvaluatorSource,
        subject_id: int | None,
        template_question_id: int | None,
        sentiment: str | None,
        page: int,
        page_size: int,
    ) -> AnalysisOpenEndedResponsesPage:
        return await self._build_open_ended_responses_for_faculty_scope(
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
            faculty_id=user.id,
            evaluator_source=evaluator_source,
            subject_id=subject_id,
            template_question_id=template_question_id,
            sentiment=sentiment,
            page=page,
            page_size=page_size,
        )

    async def get_department_open_ended_responses(
        self,
        *,
        user: User,
        timeframe_id: int | None = None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        scope: AnalysisResultDepartmentScope,
        evaluator_source: AnalysisResultEvaluatorSource,
        subject_id: int | None,
        template_question_id: int | None,
        sentiment: str | None,
        page: int,
        page_size: int,
    ) -> AnalysisOpenEndedResponsesPage:
        if scope is AnalysisResultDepartmentScope.SELF:
            return await self._build_open_ended_responses_for_faculty_scope(
                university_id=user.university_id,
                timeframe_id=timeframe_id,
                source_kind=source_kind,
                school_year_label=school_year_label,
                semester=semester,
                assessment_period=assessment_period,
                faculty_id=user.id,
                evaluator_source=evaluator_source,
                subject_id=subject_id,
                template_question_id=template_question_id,
                sentiment=sentiment,
                page=page,
                page_size=page_size,
            )
        return await self._build_open_ended_responses_for_department_scope(
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
            department_id=int(user.department_id),
            evaluator_source=evaluator_source,
            template_question_id=template_question_id,
            sentiment=sentiment,
            page=page,
            page_size=page_size,
        )

    async def get_university_open_ended_responses(
        self,
        *,
        user: User,
        timeframe_id: int | None = None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        scope: AnalysisResultUniversityScope,
        department_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
        template_question_id: int | None,
        sentiment: str | None,
        page: int,
        page_size: int,
    ) -> AnalysisOpenEndedResponsesPage | None:
        if scope is AnalysisResultUniversityScope.DEPARTMENT:
            if not await self._department_exists_in_university(
                university_id=user.university_id,
                department_id=int(department_id),
            ):
                return None
            return await self._build_open_ended_responses_for_department_scope(
                university_id=user.university_id,
                timeframe_id=timeframe_id,
                source_kind=source_kind,
                school_year_label=school_year_label,
                semester=semester,
                assessment_period=assessment_period,
                department_id=int(department_id),
                evaluator_source=evaluator_source,
                template_question_id=template_question_id,
                sentiment=sentiment,
                page=page,
                page_size=page_size,
            )
        return await self._build_open_ended_responses_for_university_scope(
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
            evaluator_source=evaluator_source,
            template_question_id=template_question_id,
            sentiment=sentiment,
            page=page,
            page_size=page_size,
        )

    async def _resolve_run_for_university(
        self,
        *,
        university_id: int,
        timeframe_id: int | None = None,
        period_id: int | None = None,
    ) -> _ResolvedResultRun:
        period_options = (
            selectinload(EvaluationPeriod.assignments)
            .selectinload(EvaluationPeriodTemplate.template)
            .selectinload(EvaluationTemplate.criteria),
            selectinload(EvaluationPeriod.assignments)
            .selectinload(EvaluationPeriodTemplate.template)
            .selectinload(EvaluationTemplate.questions),
            selectinload(EvaluationPeriod.assignments).selectinload(
                EvaluationPeriodTemplate.template_version
            ),
            selectinload(EvaluationPeriod.term).selectinload(SchoolTerm.school_year),
        )
        timeframe_options = (
            selectinload(EvaluationAnalysisRun.timeframe)
            .selectinload(EvaluationAnalysisTimeframe.source_archive)
            .selectinload(HistoricalEvaluationArchive.template_version),
            selectinload(EvaluationAnalysisRun.timeframe)
            .selectinload(EvaluationAnalysisTimeframe.source_archive)
            .selectinload(HistoricalEvaluationArchive.template),
            selectinload(EvaluationAnalysisRun.timeframe).selectinload(
                EvaluationAnalysisTimeframe.source_archive
            ),
            selectinload(EvaluationAnalysisRun.timeframe)
            .selectinload(EvaluationAnalysisTimeframe.source_period)
            .selectinload(EvaluationPeriod.term)
            .selectinload(SchoolTerm.school_year),
        )
        if timeframe_id is not None:
            run = await self.session.scalar(
                select(EvaluationAnalysisRun)
                .options(
                    *timeframe_options,
                    selectinload(EvaluationAnalysisRun.period)
                    .selectinload(EvaluationPeriod.assignments)
                    .selectinload(EvaluationPeriodTemplate.template)
                    .selectinload(EvaluationTemplate.criteria),
                    selectinload(EvaluationAnalysisRun.period)
                    .selectinload(EvaluationPeriod.assignments)
                    .selectinload(EvaluationPeriodTemplate.template)
                    .selectinload(EvaluationTemplate.questions),
                    selectinload(EvaluationAnalysisRun.period)
                    .selectinload(EvaluationPeriod.assignments)
                    .selectinload(EvaluationPeriodTemplate.template_version),
                    selectinload(EvaluationAnalysisRun.period)
                    .selectinload(EvaluationPeriod.term)
                    .selectinload(SchoolTerm.school_year),
                )
                .join(
                    EvaluationAnalysisTimeframe,
                    EvaluationAnalysisTimeframe.id == EvaluationAnalysisRun.timeframe_id,
                )
                .where(
                    EvaluationAnalysisTimeframe.id == timeframe_id,
                    EvaluationAnalysisTimeframe.university_id == university_id,
                    EvaluationAnalysisRun.status.in_(_VISIBLE_RUN_STATUSES),
                )
            )
            if run is None:
                return _ResolvedResultRun(period=None, run=None)
            return _ResolvedResultRun(period=run.period, run=run)

        if period_id is not None:
            period = await self.session.scalar(
                select(EvaluationPeriod)
                .options(*period_options)
                .where(
                    EvaluationPeriod.id == period_id,
                    EvaluationPeriod.university_id == university_id,
                )
            )
            if period is None:
                return _ResolvedResultRun(period=None, run=None)
            run = await self.session.scalar(
                select(EvaluationAnalysisRun)
                .options(
                    selectinload(EvaluationAnalysisRun.period)
                    .selectinload(EvaluationPeriod.assignments)
                    .selectinload(EvaluationPeriodTemplate.template)
                    .selectinload(EvaluationTemplate.criteria),
                    selectinload(EvaluationAnalysisRun.period)
                    .selectinload(EvaluationPeriod.assignments)
                    .selectinload(EvaluationPeriodTemplate.template)
                    .selectinload(EvaluationTemplate.questions),
                    selectinload(EvaluationAnalysisRun.period)
                    .selectinload(EvaluationPeriod.assignments)
                    .selectinload(EvaluationPeriodTemplate.template_version),
                    selectinload(EvaluationAnalysisRun.period)
                    .selectinload(EvaluationPeriod.term)
                    .selectinload(SchoolTerm.school_year),
                    *timeframe_options,
                )
                .where(
                    EvaluationAnalysisRun.period_id == period_id,
                    EvaluationAnalysisRun.status.in_(_VISIBLE_RUN_STATUSES),
                )
            )
            return _ResolvedResultRun(period=period, run=run)

        visible_runs = await self._list_visible_runs_for_university(university_id=university_id)
        if not visible_runs:
            return _ResolvedResultRun(period=None, run=None)
        return visible_runs[0]

    async def _list_visible_runs_for_university(
        self,
        *,
        university_id: int,
    ) -> list[_ResolvedResultRun]:
        return await self._list_runs_for_university(
            university_id=university_id,
            visible_only=True,
        )

    async def _list_runs_for_university(
        self,
        *,
        university_id: int,
        visible_only: bool,
    ) -> list[_ResolvedResultRun]:
        runs = (
            (
                await self.session.execute(
                    select(EvaluationAnalysisRun)
                    .join(
                        EvaluationAnalysisTimeframe,
                        EvaluationAnalysisTimeframe.id == EvaluationAnalysisRun.timeframe_id,
                    )
                    .options(
                        selectinload(EvaluationAnalysisRun.period)
                        .selectinload(EvaluationPeriod.term)
                        .selectinload(SchoolTerm.school_year),
                        selectinload(EvaluationAnalysisRun.timeframe)
                        .selectinload(EvaluationAnalysisTimeframe.source_archive)
                        .selectinload(HistoricalEvaluationArchive.template_version),
                        selectinload(EvaluationAnalysisRun.timeframe)
                        .selectinload(EvaluationAnalysisTimeframe.source_archive)
                        .selectinload(HistoricalEvaluationArchive.template),
                        selectinload(EvaluationAnalysisRun.timeframe).selectinload(
                            EvaluationAnalysisTimeframe.source_archive
                        ),
                        selectinload(EvaluationAnalysisRun.timeframe)
                        .selectinload(EvaluationAnalysisTimeframe.source_period)
                        .selectinload(EvaluationPeriod.term)
                        .selectinload(SchoolTerm.school_year),
                        selectinload(EvaluationAnalysisRun.period)
                        .selectinload(EvaluationPeriod.assignments)
                        .selectinload(EvaluationPeriodTemplate.template)
                        .selectinload(EvaluationTemplate.criteria),
                        selectinload(EvaluationAnalysisRun.period)
                        .selectinload(EvaluationPeriod.assignments)
                        .selectinload(EvaluationPeriodTemplate.template)
                        .selectinload(EvaluationTemplate.questions),
                        selectinload(EvaluationAnalysisRun.period)
                        .selectinload(EvaluationPeriod.assignments)
                        .selectinload(EvaluationPeriodTemplate.template_version),
                    )
                    .where(
                        EvaluationAnalysisTimeframe.university_id == university_id,
                        *(
                            (EvaluationAnalysisRun.status.in_(_VISIBLE_RUN_STATUSES),)
                            if visible_only
                            else ()
                        ),
                    )
                )
            )
            .scalars()
            .all()
        )
        resolved_runs = [_ResolvedResultRun(period=run.period, run=run) for run in runs]
        resolved_runs.sort(key=self._visible_run_sort_key, reverse=True)
        return resolved_runs

    def _resolved_source_kind(
        self,
        resolved: _ResolvedResultRun,
    ) -> str | None:
        if resolved.run is None:
            return None
        return resolved.run.timeframe.source_kind.value

    def _selection_matches(
        self,
        resolved: _ResolvedResultRun,
        *,
        source_kind: str | None,
        school_year_label: str | None,
        semester: str | None,
        assessment_period: str | None,
    ) -> bool:
        if resolved.run is None:
            return False
        if source_kind and self._resolved_source_kind(resolved) != source_kind:
            return False
        period_label, resolved_school_year, resolved_semester = self._resolved_timeframe_labels(
            resolved
        )
        del period_label
        if school_year_label and resolved_school_year != school_year_label:
            return False
        if semester and resolved_semester != semester:
            return False
        if assessment_period and self._resolved_assessment_period(resolved) != assessment_period:
            return False
        return True

    def _binding_signature(
        self,
        binding: _ResultTemplateBinding,
    ) -> tuple[object, ...]:
        return (
            int(binding.template_id),
            binding.template_name,
            binding.likert_scale.value if binding.likert_scale is not None else None,
            tuple(
                (
                    int(criterion.get('id') or 0),
                    int(criterion.get('order_index') or 0),
                    str(criterion.get('title') or ''),
                    str(criterion.get('description') or ''),
                    float(criterion.get('weight_pct') or 0.0),
                )
                for criterion in binding.criteria
            ),
            tuple(
                (
                    int(question.get('id') or 0),
                    int(question.get('order_index') or 0),
                    str(question.get('type') or ''),
                    int(question.get('criterion_id') or 0)
                    if question.get('criterion_id') is not None
                    else None,
                    str(question.get('prompt') or ''),
                    bool(question.get('is_required')),
                )
                for question in binding.questions
            ),
        )

    def _selection_detail_available(
        self,
        resolved_runs: tuple[_ResolvedResultRun, ...],
    ) -> bool:
        if len(resolved_runs) <= 1:
            return True
        signatures = {
            (
                self._resolved_template_mode(resolved),
                tuple(
                    sorted(
                        (
                            role.value,
                            self._binding_signature(binding),
                        )
                        for role, binding in self._template_bindings(resolved).items()
                    )
                ),
            )
            for resolved in resolved_runs
        }
        return len(signatures) <= 1

    def _build_selection_notice(
        self,
        *,
        detail_available: bool,
        matched_all_count: int,
        matched_visible_count: int,
    ) -> tuple[AnalysisResultRollupNoticeCode | None, str | None]:
        messages: list[str] = []
        code: AnalysisResultRollupNoticeCode | None = None
        if matched_all_count > matched_visible_count:
            code = AnalysisResultRollupNoticeCode.COMPLETED_ONLY
            messages.append(
                'Showing completed results only. '
                'Some results for this term are still pending or missing.'
            )
        if not detail_available:
            code = AnalysisResultRollupNoticeCode.DETAIL_UNAVAILABLE
            messages.append(
                'Detailed breakdown is unavailable because this term contains '
                'multiple evaluation form versions. Summary results are still shown.'
            )
        return code, ' '.join(messages) or None

    def _build_selection(
        self,
        *,
        resolved_runs: tuple[_ResolvedResultRun, ...],
        school_year_label: str | None,
        semester: str | None,
        assessment_period: str | None,
        matched_all_count: int | None = None,
    ) -> _ResolvedResultSelection:
        if not resolved_runs:
            return _ResolvedResultSelection(
                resolved_runs=(),
                selection_kind=AnalysisResultSelectionKind.ROLLUP
                if any([school_year_label, semester, assessment_period])
                else AnalysisResultSelectionKind.SINGLE_RUN,
                school_year_label=school_year_label,
                semester=semester,
                assessment_period=assessment_period,
            )
        selection_kind = (
            AnalysisResultSelectionKind.ROLLUP
            if len(resolved_runs) > 1 or any([school_year_label, semester, assessment_period])
            else AnalysisResultSelectionKind.SINGLE_RUN
        )
        detail_available = self._selection_detail_available(resolved_runs)
        notice_code, notice_message = self._build_selection_notice(
            detail_available=detail_available,
            matched_all_count=matched_all_count or len(resolved_runs),
            matched_visible_count=len(resolved_runs),
        )
        return _ResolvedResultSelection(
            resolved_runs=resolved_runs,
            selection_kind=selection_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
            detail_available=detail_available,
            rollup_notice_code=notice_code,
            rollup_notice_message=notice_message,
        )

    async def _resolve_selection_for_university(
        self,
        *,
        university_id: int,
        timeframe_id: int | None = None,
        period_id: int | None = None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
    ) -> _ResolvedResultSelection:
        if timeframe_id is not None:
            resolved = await self._resolve_run_for_university(
                university_id=university_id,
                timeframe_id=timeframe_id,
            )
            return self._build_selection(
                resolved_runs=((resolved,) if resolved.run is not None else ()),
                school_year_label=school_year_label,
                semester=semester,
                assessment_period=assessment_period,
            )
        if period_id is not None:
            resolved = await self._resolve_run_for_university(
                university_id=university_id,
                period_id=period_id,
            )
            return self._build_selection(
                resolved_runs=((resolved,) if resolved.run is not None else ()),
                school_year_label=school_year_label,
                semester=semester,
                assessment_period=assessment_period,
            )
        if any([source_kind, school_year_label, semester, assessment_period]):
            visible_runs = await self._list_runs_for_university(
                university_id=university_id,
                visible_only=True,
            )
            filtered_visible = tuple(
                resolved
                for resolved in visible_runs
                if self._selection_matches(
                    resolved,
                    source_kind=source_kind,
                    school_year_label=school_year_label,
                    semester=semester,
                    assessment_period=assessment_period,
                )
            )
            all_runs = await self._list_runs_for_university(
                university_id=university_id,
                visible_only=False,
            )
            filtered_all = tuple(
                resolved
                for resolved in all_runs
                if self._selection_matches(
                    resolved,
                    source_kind=source_kind,
                    school_year_label=school_year_label,
                    semester=semester,
                    assessment_period=assessment_period,
                )
            )
            return self._build_selection(
                resolved_runs=filtered_visible,
                school_year_label=school_year_label,
                semester=semester,
                assessment_period=assessment_period,
                matched_all_count=len(filtered_all),
            )

        visible_runs = await self._list_visible_runs_for_university(university_id=university_id)
        grouped = self._group_visible_runs(visible_runs)
        if grouped:
            return grouped[0]
        return self._build_selection(
            resolved_runs=(),
            school_year_label=None,
            semester=None,
            assessment_period=None,
        )

    async def _resolve_selection_for_scope(
        self,
        *,
        university_id: int,
        faculty_id: int | None = None,
        department_id: int | None = None,
        timeframe_id: int | None = None,
        period_id: int | None = None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
    ) -> _ResolvedResultSelection:
        if any(
            [
                timeframe_id is not None,
                period_id is not None,
                source_kind,
                school_year_label,
                semester,
                assessment_period,
            ]
        ):
            return await self._resolve_selection_for_university(
                university_id=university_id,
                timeframe_id=timeframe_id,
                period_id=period_id,
                source_kind=source_kind,
                school_year_label=school_year_label,
                semester=semester,
                assessment_period=assessment_period,
            )

        grouped = self._group_visible_runs(
            await self._list_visible_runs_for_university(university_id=university_id)
        )
        if faculty_id is None and department_id is None:
            if grouped:
                return grouped[0]
            return self._build_selection(
                resolved_runs=(),
                school_year_label=None,
                semester=None,
                assessment_period=None,
            )

        for selection in grouped:
            if await self._selection_has_scope_data(
                selection=selection,
                faculty_ids=[faculty_id] if faculty_id is not None else None,
                department_id=department_id,
            ):
                return selection
        if grouped:
            return grouped[0]
        return self._build_selection(
            resolved_runs=(),
            school_year_label=None,
            semester=None,
            assessment_period=None,
        )

    async def _resolve_dashboard_run_for_university(
        self,
        *,
        university_id: int,
        period_id: int | None,
    ) -> _ResolvedResultRun:
        if period_id is not None:
            return await self._resolve_run_for_university(
                university_id=university_id,
                period_id=period_id,
            )

        visible_runs = await self._list_visible_runs_for_university(university_id=university_id)
        for resolved in visible_runs:
            if resolved.period is not None:
                return resolved
        return _ResolvedResultRun(period=None, run=None)

    async def _department_exists_in_university(
        self,
        *,
        university_id: int,
        department_id: int,
    ) -> bool:
        department = await self.session.scalar(
            select(Department.id).where(
                Department.id == department_id,
                Department.university_id == university_id,
            )
        )
        return department is not None

    async def _department_options(self, university_id: int) -> list[AnalysisDepartmentOption]:
        rows = (
            await self.session.execute(
                select(Department.id, Department.name)
                .where(Department.university_id == university_id)
                .order_by(Department.name.asc(), Department.id.asc())
            )
        ).all()
        return [
            AnalysisDepartmentOption(
                department_id=int(department_id),
                department_name=department_name,
            )
            for department_id, department_name in rows
        ]

    async def _available_departments_for_selection(
        self,
        *,
        university_id: int,
        selection: _ResolvedResultSelection,
    ) -> list[AnalysisDepartmentOption]:
        if not selection.resolved_runs:
            return []

        cache_key = (
            int(university_id),
            tuple(
                sorted(
                    int(resolved.run.id)
                    for resolved in selection.resolved_runs
                    if resolved.run is not None
                )
            ),
        )
        cached = self._available_departments_cache.get(cache_key)
        if cached is not None:
            return list(cached)

        available_ids: set[int] = set()
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            for item in aggregation.department_results:
                if item.department_id is None or item.dept_overall_score is None:
                    continue
                available_ids.add(int(item.department_id))

        if not available_ids:
            return []

        rows = (
            await self.session.execute(
                select(Department.id, Department.name)
                .where(
                    Department.university_id == university_id,
                    Department.id.in_(sorted(available_ids)),
                )
                .order_by(Department.name.asc(), Department.id.asc())
            )
        ).all()
        options = [
            AnalysisDepartmentOption(
                department_id=int(department_id),
                department_name=department_name,
            )
            for department_id, department_name in rows
        ]
        self._available_departments_cache[cache_key] = options
        return list(options)

    def _records_empty_state(
        self,
        *,
        visible_runs: list[_ResolvedResultRun],
        records: list[object],
    ) -> AnalysisResultEmptyState:
        if records:
            return AnalysisResultEmptyState(is_empty=False, reason=None)
        if not visible_runs:
            return AnalysisResultEmptyState(
                is_empty=True,
                reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
            )
        return AnalysisResultEmptyState(
            is_empty=True,
            reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
        )

    def _filtered_records_empty_state(
        self,
        *,
        visible_runs: list[_ResolvedResultRun],
        all_records: list[object],
        filtered_records: list[object],
    ) -> AnalysisResultEmptyState:
        if filtered_records:
            return AnalysisResultEmptyState(is_empty=False, reason=None)
        if all_records:
            return AnalysisResultEmptyState(
                is_empty=True,
                reason=AnalysisResultEmptyReason.NO_RESULTS_FOR_FILTER,
            )
        return self._records_empty_state(visible_runs=visible_runs, records=all_records)

    def _record_group_key(
        self,
        resolved: _ResolvedResultRun,
    ) -> tuple[str, str, str | None, str | None]:
        _, school_year_label, semester = self._resolved_timeframe_labels(resolved)
        return (
            self._resolved_source_kind(resolved) or '',
            school_year_label or '',
            semester or '',
            self._resolved_assessment_period(resolved),
        )

    def _group_visible_runs(
        self,
        visible_runs: list[_ResolvedResultRun],
    ) -> list[_ResolvedResultSelection]:
        groups: dict[tuple[str, str, str | None, str | None], list[_ResolvedResultRun]] = (
            defaultdict(list)
        )
        order: list[tuple[str, str, str | None, str | None]] = []
        for resolved in visible_runs:
            key = self._record_group_key(resolved)
            if key not in groups:
                order.append(key)
            groups[key].append(resolved)
        return [
            self._build_selection(
                resolved_runs=tuple(groups[key]),
                school_year_label=key[1] or None,
                semester=key[2] or None,
                assessment_period=key[3],
            )
            for key in order
        ]

    def _weighted_score(
        self,
        weighted_items: list[tuple[float | None, int]],
    ) -> float | None:
        total_weight = 0
        weighted_sum = 0.0
        for score, weight in weighted_items:
            if score is None or weight <= 0:
                continue
            weighted_sum += score * weight
            total_weight += weight
        if total_weight <= 0:
            return None
        return weighted_sum / total_weight

    def _selection_source_kind(
        self,
        selection: _ResolvedResultSelection,
    ) -> str | None:
        source_kinds = {
            self._resolved_source_kind(resolved)
            for resolved in selection.resolved_runs
            if self._resolved_source_kind(resolved) is not None
        }
        if len(source_kinds) == 1:
            return next(iter(source_kinds))
        return None

    def _selection_group_key(
        self,
        selection: _ResolvedResultSelection,
    ) -> tuple[str, str, str | None, str | None]:
        return (
            self._selection_source_kind(selection) or '',
            selection.school_year_label or '',
            selection.semester or '',
            selection.assessment_period,
        )

    async def _selection_response_count(
        self,
        *,
        selection: _ResolvedResultSelection,
        faculty_ids: list[int] | None = None,
        department_id: int | None = None,
        evaluator_source: AnalysisResultEvaluatorSource | None = None,
        subject_id: int | None = None,
    ) -> int:
        total = 0
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            total += await self._count_scope_responses(
                run=resolved.run,
                faculty_ids=faculty_ids,
                department_id=department_id,
                evaluator_source=evaluator_source,
                subject_id=subject_id,
            )
        return total

    async def _selection_has_scope_data(
        self,
        *,
        selection: _ResolvedResultSelection,
        faculty_ids: list[int] | None = None,
        department_id: int | None = None,
    ) -> bool:
        if not selection.resolved_runs:
            return False
        return (
            await self._selection_response_count(
                selection=selection,
                faculty_ids=faculty_ids,
                department_id=department_id,
            )
        ) > 0

    async def _available_evaluator_sources_for_selection(
        self,
        *,
        selection: _ResolvedResultSelection,
        faculty_ids: list[int] | None = None,
        department_id: int | None = None,
        subject_id: int | None = None,
    ) -> list[AnalysisResultEvaluatorSource]:
        available: list[AnalysisResultEvaluatorSource] = []
        student_count = await self._selection_response_count(
            selection=selection,
            faculty_ids=faculty_ids,
            department_id=department_id,
            evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
            subject_id=subject_id,
        )
        if student_count > 0:
            available.append(AnalysisResultEvaluatorSource.STUDENT)

        department_head_count = await self._selection_response_count(
            selection=selection,
            faculty_ids=faculty_ids,
            department_id=department_id,
            evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
        )
        if department_head_count > 0:
            available.append(AnalysisResultEvaluatorSource.DEPARTMENT_HEAD)

        if len(available) <= 1:
            return available
        return [AnalysisResultEvaluatorSource.COMBINED, *available]

    def _weighted_average_map(
        self,
        weighted_maps: list[tuple[dict[str, float] | dict, int]],
    ) -> dict[str, float]:
        totals: dict[str, float] = defaultdict(float)
        weights: dict[str, int] = defaultdict(int)
        for payload, weight in weighted_maps:
            if weight <= 0:
                continue
            for key, value in payload.items():
                numeric_value = self._as_float(value)
                if numeric_value is None:
                    continue
                totals[str(key)] += numeric_value * weight
                weights[str(key)] += weight
        return {
            key: totals[key] / weights[key]
            for key in sorted(weights.keys(), key=lambda item: int(item))
            if weights[key] > 0
        }

    async def _load_selection_scope_qualitative_rows(
        self,
        *,
        selection: _ResolvedResultSelection,
        faculty_ids: list[int] | None = None,
        evaluator_source: AnalysisResultEvaluatorSource | None = None,
        subject_id: int | None = None,
    ) -> list[EvaluationAnalysisQualitativeResponse]:
        rows: list[EvaluationAnalysisQualitativeResponse] = []
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            rows.extend(
                await self._load_scope_qualitative_rows(
                    run_id=resolved.run.id,
                    faculty_ids=faculty_ids,
                    evaluator_source=evaluator_source,
                    subject_id=subject_id,
                )
            )
        return rows

    async def _load_selection_qualitative_rows_for_scope(
        self,
        *,
        selection: _ResolvedResultSelection,
        faculty_id: int,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> list[EvaluationAnalysisQualitativeResponse]:
        rows: list[EvaluationAnalysisQualitativeResponse] = []
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            rows.extend(
                await self._load_qualitative_rows_for_scope(
                    run_id=resolved.run.id,
                    faculty_id=faculty_id,
                    evaluator_source=evaluator_source,
                )
            )
        return rows

    async def _load_selection_template_quantitative_rows(
        self,
        *,
        selection: _ResolvedResultSelection,
        faculty_ids: list[int] | None,
        evaluator_role: AnalysisEvaluatorRole,
        subject_id: int | None = None,
    ) -> list[
        EvaluationAnalysisQuantitativeAccumulator | EvaluationAnalysisSubjectQuantitativeAccumulator
    ]:
        rows: list[
            EvaluationAnalysisQuantitativeAccumulator
            | EvaluationAnalysisSubjectQuantitativeAccumulator
        ] = []
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            rows.extend(
                await self._load_template_quantitative_rows(
                    run_id=resolved.run.id,
                    faculty_ids=faculty_ids,
                    evaluator_role=evaluator_role,
                    subject_id=subject_id,
                )
            )
        return rows

    async def _subject_options_for_faculty_selection(
        self,
        *,
        selection: _ResolvedResultSelection,
        faculty_id: int,
    ) -> list[AnalysisSubjectOption]:
        options_by_id: dict[int, AnalysisSubjectOption] = {}
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            for option in await self._subject_options_for_faculty_period(
                resolved=resolved,
                faculty_id=faculty_id,
            ):
                options_by_id.setdefault(option.subject_id, option)
        return sorted(
            options_by_id.values(),
            key=lambda item: ((item.subject_code or item.subject_name).lower(), item.subject_id),
        )

    async def _merged_faculty_subject_items(
        self,
        *,
        selection: _ResolvedResultSelection,
        faculty_id: int,
    ) -> list[FacultySubjectScoreItem]:
        if not selection.resolved_runs:
            return []
        subject_scores: dict[int, list[tuple[float | None, int]]] = defaultdict(list)
        subject_quant_scores: dict[int, list[tuple[float | None, int]]] = defaultdict(list)
        subject_names = await self._subject_map(
            sorted(
                {
                    int(row.subject_id)
                    for resolved in selection.resolved_runs
                    if resolved.run is not None
                    for row in (
                        await self._aggregate_for_source(
                            run=resolved.run,
                            evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
                        )
                    ).subject_results
                    if int(row.faculty_id) == int(faculty_id)
                }
            )
        )
        compositions: dict[int, str] = {}
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            for row in aggregation.subject_results:
                if int(row.faculty_id) != int(faculty_id):
                    continue
                subject_id = int(row.subject_id)
                response_count = await self._count_scope_responses(
                    run=resolved.run,
                    faculty_ids=[faculty_id],
                    evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
                    subject_id=subject_id,
                )
                subject_scores[subject_id].append(
                    (self._as_float(row.overall_score), response_count)
                )
                subject_quant_scores[subject_id].append(
                    (self._as_float(row.quantitative_score_normalized), response_count)
                )
                compositions.setdefault(subject_id, row.score_composition)
        items = [
            FacultySubjectScoreItem(
                subject_id=subject_id,
                subject_code=subject_names.get(subject_id, {}).get('code'),
                subject_name=subject_names.get(subject_id, {}).get('name', f'Subject {subject_id}'),
                overall_score=self._weighted_score(scores),
                quantitative_score_normalized=self._weighted_score(
                    subject_quant_scores.get(subject_id, [])
                ),
                score_composition=compositions.get(subject_id, 'composite'),
            )
            for subject_id, scores in sorted(subject_scores.items(), key=lambda item: item[0])
        ]
        return items

    async def _merged_department_faculty_items(
        self,
        *,
        selection: _ResolvedResultSelection,
        department_id: int,
        preview_limit: int | None,
    ) -> list[DepartmentFacultyResultItem]:
        if not selection.resolved_runs:
            return []
        scores_by_faculty: dict[int, list[tuple[float | None, int]]] = defaultdict(list)
        quant_by_faculty: dict[int, list[tuple[float | None, int]]] = defaultdict(list)
        qual_by_faculty: dict[int, list[tuple[float | None, int]]] = defaultdict(list)
        qualitative_rows_by_faculty: dict[int, list[EvaluationAnalysisQualitativeResponse]] = (
            defaultdict(list)
        )
        low_confidence_by_faculty: dict[int, int] = defaultdict(int)
        composition_by_faculty: dict[int, str] = {}
        partial_fallback_by_faculty: dict[int, bool] = defaultdict(bool)
        all_faculty_ids = set(
            await self._faculty_ids_for_department(
                department_id=department_id,
                run=selection.anchor.run,
            )
        )
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            faculty_ids = await self._faculty_ids_for_department(
                department_id=department_id,
                run=resolved.run,
            )
            if not faculty_ids:
                continue
            all_faculty_ids.update(faculty_ids)
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            quantitative_map = {
                int(row.faculty_id): row for row in aggregation.faculty_quantitative_results
            }
            qualitative_map = {
                int(row.faculty_id): row for row in aggregation.faculty_qualitative_results
            }
            for composite in aggregation.faculty_composite_results:
                faculty_id = int(composite.faculty_id)
                if faculty_id not in faculty_ids:
                    continue
                weight = await self._count_scope_responses(
                    run=resolved.run,
                    faculty_ids=[faculty_id],
                    evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
                )
                quantitative = quantitative_map.get(faculty_id)
                qualitative = qualitative_map.get(faculty_id)
                scores_by_faculty[faculty_id].append(
                    (self._as_float(composite.overall_score), weight)
                )
                if quantitative is not None:
                    quant_by_faculty[faculty_id].append(
                        (self._as_float(quantitative.quantitative_score_normalized), weight)
                    )
                if qualitative is not None:
                    qual_by_faculty[faculty_id].append(
                        (self._as_float(qualitative.qualitative_score), weight)
                    )
                    low_confidence_by_faculty[faculty_id] += int(
                        qualitative.low_confidence_response_count
                    )
                    partial_fallback_by_faculty[faculty_id] = partial_fallback_by_faculty[
                        faculty_id
                    ] or bool(composite.partial_fallback)
                composition_by_faculty.setdefault(faculty_id, composite.score_composition)
            qualitative_rows = await self._load_scope_qualitative_rows(
                run_id=resolved.run.id,
                faculty_ids=faculty_ids,
            )
            for row in qualitative_rows:
                qualitative_rows_by_faculty[int(row.faculty_id)].append(row)

        faculty_map = await self._faculty_user_map(sorted(all_faculty_ids))
        items: list[DepartmentFacultyResultItem] = []
        for faculty_id, score_items in scores_by_faculty.items():
            qualitative_rows = qualitative_rows_by_faculty.get(faculty_id, [])
            distribution = self._build_scope_sentiment_distribution(qualitative_rows)
            dominant_sentiment = None
            if distribution:
                dominant_entry = max(distribution, key=lambda item: item.count)
                dominant_sentiment = dominant_entry.label if dominant_entry.count > 0 else None
            faculty_meta = faculty_map.get(faculty_id)
            items.append(
                DepartmentFacultyResultItem(
                    faculty_id=faculty_id,
                    faculty_name=(
                        str(faculty_meta['faculty_name'])
                        if faculty_meta is not None
                        else f'Faculty {faculty_id}'
                    ),
                    overall_score=self._weighted_score(score_items),
                    quantitative_score_normalized=self._weighted_score(
                        quant_by_faculty.get(faculty_id, [])
                    ),
                    qualitative_score=self._weighted_score(qual_by_faculty.get(faculty_id, [])),
                    dominant_sentiment=dominant_sentiment,
                    score_composition=composition_by_faculty.get(faculty_id, 'composite'),
                    low_confidence_response_count=low_confidence_by_faculty.get(faculty_id, 0),
                    partial_fallback=partial_fallback_by_faculty.get(faculty_id, False),
                )
            )
        items.sort(
            key=lambda item: (
                item.overall_score is None,
                -(item.overall_score or 0.0),
                item.faculty_name.lower(),
            )
        )
        if preview_limit is not None:
            return items[:preview_limit]
        return items

    async def _merged_university_department_items(
        self,
        *,
        selection: _ResolvedResultSelection,
        preview_limit: int | None,
    ) -> list[UniversityDepartmentResultItem]:
        scores_by_department: dict[int, list[tuple[float | None, int]]] = defaultdict(list)
        counts_by_department: dict[int, int] = defaultdict(int)
        totals_by_department: dict[int, int] = defaultdict(int)
        sentiments_by_department: dict[int, list[EvaluationAnalysisQualitativeResponse]] = (
            defaultdict(list)
        )
        composition_by_department: dict[int, str | None] = {}
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            for row in aggregation.department_results:
                department_id = int(row.department_id)
                weight = await self._count_scope_responses(
                    run=resolved.run,
                    department_id=department_id,
                )
                scores_by_department[department_id].append(
                    (self._as_float(row.dept_overall_score), weight)
                )
                counts_by_department[department_id] += int(row.faculty_evaluated_count or 0)
                totals_by_department[department_id] = max(
                    totals_by_department[department_id],
                    int(row.faculty_total_count or 0),
                )
                composition_by_department.setdefault(department_id, row.score_composition)
            qualitative_rows = await self._load_scope_qualitative_rows(run_id=resolved.run.id)
            faculty_department_ids: dict[int, int | None] = {}
            for faculty_id in {
                int(row.faculty_id) for row in qualitative_rows if row.faculty_id is not None
            }:
                faculty_department_ids[faculty_id] = (
                    await self._historical_department_id_for_faculty(
                        run=resolved.run,
                        faculty_id=faculty_id,
                    )
                    if resolved.run.timeframe.source_archive_id is not None
                    else None
                )
            if resolved.run.timeframe.source_archive_id is None:
                faculty_map = await self._faculty_user_map(
                    sorted(
                        {
                            int(row.faculty_id)
                            for row in qualitative_rows
                            if row.faculty_id is not None
                        }
                    )
                )
                for faculty_id, payload in faculty_map.items():
                    faculty_department_ids[faculty_id] = payload.get('department_id')  # type: ignore[assignment]
            for row in qualitative_rows:
                department_id = faculty_department_ids.get(int(row.faculty_id))
                if department_id is None:
                    continue
                sentiments_by_department[int(department_id)].append(row)

        department_names = await self._department_name_map(sorted(scores_by_department.keys()))
        items: list[UniversityDepartmentResultItem] = []
        for department_id, score_items in scores_by_department.items():
            qualitative_rows = sentiments_by_department.get(department_id, [])
            distribution = self._build_scope_sentiment_distribution(qualitative_rows)
            dominant_sentiment = None
            if distribution:
                dominant_entry = max(distribution, key=lambda item: item.count)
                dominant_sentiment = dominant_entry.label if dominant_entry.count > 0 else None
            items.append(
                UniversityDepartmentResultItem(
                    department_id=department_id,
                    department_name=department_names.get(
                        department_id, f'Department {department_id}'
                    ),
                    overall_score=self._weighted_score(score_items),
                    faculty_evaluated_count=counts_by_department.get(department_id, 0),
                    faculty_total_count=totals_by_department.get(department_id, 0),
                    dominant_sentiment=dominant_sentiment,
                    score_composition=composition_by_department.get(department_id),
                )
            )
        items.sort(
            key=lambda item: (
                item.overall_score is None,
                -(item.overall_score or 0.0),
                item.department_name.lower(),
            )
        )
        if preview_limit is not None:
            return items[:preview_limit]
        return items

    def _record_filter_options(
        self,
        records: list[FacultyRecordItem | DepartmentRecordItem | UniversityRecordItem],
    ) -> AnalysisRecordFilterOptions:
        school_year_labels: list[str] = []
        semesters: list[str] = []
        assessment_periods: list[Literal['midterm', 'final']] = []
        for record in records:
            period = record.period
            if period.school_year_label and period.school_year_label not in school_year_labels:
                school_year_labels.append(period.school_year_label)
            if period.semester and period.semester not in semesters:
                semesters.append(period.semester)
            if (
                period.assessment_period in {'midterm', 'final'}
                and period.assessment_period not in assessment_periods
            ):
                assessment_periods.append(period.assessment_period)
        return AnalysisRecordFilterOptions(
            school_year_labels=school_year_labels,
            semesters=semesters,
            assessment_periods=assessment_periods,
        )

    def _filter_record_items(
        self,
        *,
        records: list[FacultyRecordItem | DepartmentRecordItem | UniversityRecordItem],
        search: str | None,
        school_year_label: str | None,
        semester: str | None,
        assessment_period: str | None,
    ) -> list[FacultyRecordItem | DepartmentRecordItem | UniversityRecordItem]:
        normalized_search = (search or '').strip().lower()
        normalized_school_year = (school_year_label or '').strip()
        normalized_semester = (semester or '').strip()
        normalized_assessment_period = (assessment_period or '').strip()
        filtered: list[FacultyRecordItem | DepartmentRecordItem | UniversityRecordItem] = []
        for record in records:
            period = record.period
            search_text = ' '.join(
                value
                for value in [
                    period.period_label,
                    period.school_year_label,
                    period.semester,
                    period.assessment_period,
                    period.assessment_period_label,
                ]
                if value
            ).lower()
            if normalized_search and normalized_search not in search_text:
                continue
            if normalized_school_year and period.school_year_label != normalized_school_year:
                continue
            if normalized_semester and period.semester != normalized_semester:
                continue
            if (
                normalized_assessment_period
                and period.assessment_period != normalized_assessment_period
            ):
                continue
            filtered.append(record)
        return filtered

    def _record_pagination(
        self,
        *,
        page: int,
        page_size: int,
        total_items: int,
    ) -> AnalysisRecordPagination:
        safe_page = max(page, 1)
        safe_page_size = max(page_size, 1)
        total_pages = 0 if total_items == 0 else math.ceil(total_items / safe_page_size)
        return AnalysisRecordPagination(
            page=safe_page,
            page_size=safe_page_size,
            total_items=total_items,
            total_pages=total_pages,
        )

    def _paginate_record_items(
        self,
        *,
        records: list[FacultyRecordItem | DepartmentRecordItem | UniversityRecordItem],
        page: int,
        page_size: int,
    ) -> list[FacultyRecordItem | DepartmentRecordItem | UniversityRecordItem]:
        safe_page = max(page, 1)
        safe_page_size = max(page_size, 1)
        start_index = (safe_page - 1) * safe_page_size
        return records[start_index : start_index + safe_page_size]

    def _build_record_period_metadata(
        self,
        *,
        resolved: _ResolvedResultRun,
    ) -> AnalysisResultPeriodRecordMetadata:
        period_label, school_year_label, semester = self._resolved_timeframe_labels(resolved)
        assessment_period = self._resolved_assessment_period(resolved)
        return AnalysisResultPeriodRecordMetadata(
            timeframe_id=int(resolved.run.timeframe_id) if resolved.run is not None else None,
            period_id=int(resolved.period.id) if resolved.period is not None else None,
            run_id=int(resolved.run.id) if resolved.run is not None else None,
            period_label=period_label if resolved.run is not None else None,
            school_year_label=school_year_label or None,
            semester=semester or None,
            assessment_period=assessment_period,
            assessment_period_label=self._assessment_period_label(assessment_period),
            run_status=resolved.run.status if resolved.run is not None else None,
            source_kind=resolved.run.timeframe.source_kind if resolved.run is not None else None,
            selection_kind=AnalysisResultSelectionKind.SINGLE_RUN,
            matched_run_count=1 if resolved.run is not None else 0,
            detail_available=True,
        )

    def _dashboard_response(
        self,
        *,
        scope: FacultyScopeMetadata | DepartmentScopeMetadata | UniversityScopeMetadata,
        period: AnalysisResultPeriodMetadata,
        warning: AnalysisResultWarningState,
        empty_state: AnalysisResultEmptyState,
        summary: AnalysisDashboardSummary,
        collections: AnalysisDashboardCollections,
        available_departments: list[AnalysisDepartmentOption] | None = None,
        self_available: bool | None = None,
    ) -> FacultyDashboardResponse | DepartmentDashboardResponse | UniversityDashboardResponse:
        payload = dict(
            scope=scope,
            period=period,
            incomplete_result_warning=warning,
            empty_state=empty_state,
            summary=summary,
            collections=collections,
            available_departments=available_departments or [],
            self_available=self_available,
        )
        if isinstance(scope, FacultyScopeMetadata):
            return FacultyDashboardResponse(**payload)
        if isinstance(scope, DepartmentScopeMetadata):
            return DepartmentDashboardResponse(**payload)
        return UniversityDashboardResponse(**payload)

    def _overview_response(
        self,
        *,
        scope: FacultyScopeMetadata | DepartmentScopeMetadata | UniversityScopeMetadata,
        period: AnalysisResultPeriodMetadata,
        warning: AnalysisResultWarningState,
        empty_state: AnalysisResultEmptyState,
        summary: AnalysisOverviewSummary,
        collections: AnalysisOverviewCollections,
        available_departments: list[AnalysisDepartmentOption] | None = None,
        self_available: bool | None = None,
    ) -> FacultyOverviewResponse | DepartmentOverviewResponse | UniversityOverviewResponse:
        payload = dict(
            scope=scope,
            period=period,
            incomplete_result_warning=warning,
            empty_state=empty_state,
            summary=summary,
            collections=collections,
            available_departments=available_departments or [],
            self_available=self_available,
        )
        if isinstance(scope, FacultyScopeMetadata):
            return FacultyOverviewResponse(**payload)
        if isinstance(scope, DepartmentScopeMetadata):
            return DepartmentOverviewResponse(**payload)
        return UniversityOverviewResponse(**payload)

    def _template_detail_response(
        self,
        *,
        scope: FacultyScopeMetadata | DepartmentScopeMetadata | UniversityScopeMetadata,
        period: AnalysisResultPeriodMetadata,
        evaluator_source: AnalysisResultEvaluatorSource,
        available_evaluator_sources: list[AnalysisResultEvaluatorSource] | None = None,
        warning: AnalysisResultWarningState,
        empty_state: AnalysisResultEmptyState,
        summary: AnalysisTemplateDetailSummary,
        collections: AnalysisTemplateDetailCollections,
        available_departments: list[AnalysisDepartmentOption] | None = None,
        self_available: bool | None = None,
        subject_options: list[AnalysisSubjectOption] | None = None,
        selected_subject_id: int | None = None,
    ) -> (
        FacultyTemplateDetailResponse
        | DepartmentTemplateDetailResponse
        | UniversityTemplateDetailResponse
    ):
        payload = dict(
            scope=scope,
            period=period,
            evaluator_source=self._build_evaluator_source_state(
                evaluator_source,
                available=available_evaluator_sources,
            ),
            incomplete_result_warning=warning,
            empty_state=empty_state,
            summary=summary,
            collections=collections,
            available_departments=available_departments or [],
            self_available=self_available,
            subject_options=subject_options or [],
            selected_subject_id=selected_subject_id,
        )
        if isinstance(scope, FacultyScopeMetadata):
            return FacultyTemplateDetailResponse(**payload)
        if isinstance(scope, DepartmentScopeMetadata):
            return DepartmentTemplateDetailResponse(**payload)
        return UniversityTemplateDetailResponse(**payload)

    def _open_ended_responses_page(
        self,
        *,
        items: list[AnalysisOpenEndedResponseItem],
        page: int,
        page_size: int,
    ) -> AnalysisOpenEndedResponsesPage:
        pagination = self._record_pagination(
            page=page,
            page_size=page_size,
            total_items=len(items),
        )
        safe_page = max(page, 1)
        safe_page_size = max(page_size, 1)
        start_index = (safe_page - 1) * safe_page_size
        return AnalysisOpenEndedResponsesPage(
            items=items[start_index : start_index + safe_page_size],
            pagination=pagination,
        )

    async def _build_open_ended_responses_for_faculty_scope(
        self,
        *,
        university_id: int,
        timeframe_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        faculty_id: int,
        evaluator_source: AnalysisResultEvaluatorSource,
        subject_id: int | None,
        template_question_id: int | None,
        sentiment: str | None,
        page: int,
        page_size: int,
    ) -> AnalysisOpenEndedResponsesPage:
        selection = await self._resolve_selection_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        if not selection.resolved_runs or not selection.detail_available:
            return self._open_ended_responses_page(items=[], page=page, page_size=page_size)

        bindings = self._template_bindings(selection.anchor)
        subject_allowed = evaluator_source in (
            AnalysisResultEvaluatorSource.COMBINED,
            AnalysisResultEvaluatorSource.STUDENT,
        )
        selected_subject_id = subject_id if subject_allowed else None
        items: list[AnalysisOpenEndedResponseItem] = []

        if self._resolved_template_mode(selection.anchor) == TemplateMode.SEPARATE.value:
            role_specs = (
                (
                    AnalysisEvaluatorRole.STUDENT,
                    'Student Evaluation',
                    AnalysisResultEvaluatorSource.STUDENT,
                ),
                (
                    AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                    'Department Head Evaluation',
                    AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
                ),
            )
            if evaluator_source is not AnalysisResultEvaluatorSource.COMBINED:
                role_specs = tuple(
                    role_spec for role_spec in role_specs if role_spec[2] is evaluator_source
                )
            for role, label, role_source in role_specs:
                binding = bindings.get(IntendedEvaluator(role.value))
                if binding is None:
                    continue
                qualitative_rows = await self._load_selection_scope_qualitative_rows(
                    selection=selection,
                    faculty_ids=[faculty_id],
                    evaluator_source=role_source,
                    subject_id=(
                        selected_subject_id if role is AnalysisEvaluatorRole.STUDENT else None
                    ),
                )
                items.extend(
                    self._build_template_open_ended_response_items(
                        binding=binding,
                        label=label,
                        qualitative_rows=qualitative_rows,
                        current_user_id=faculty_id,
                    )
                )
        else:
            binding = bindings.get(IntendedEvaluator.STUDENT) or bindings.get(
                IntendedEvaluator.DEPARTMENT_HEAD
            )
            if binding is not None:
                qualitative_rows = await self._load_selection_scope_qualitative_rows(
                    selection=selection,
                    faculty_ids=[faculty_id],
                    evaluator_source=evaluator_source,
                    subject_id=selected_subject_id,
                )
                items.extend(
                    self._build_template_open_ended_response_items(
                        binding=binding,
                        label='Combined',
                        qualitative_rows=qualitative_rows,
                        current_user_id=faculty_id,
                    )
                )

        filtered_items = self._filter_open_ended_response_items(
            items=items,
            template_question_id=template_question_id,
            sentiment=sentiment,
        )
        return self._open_ended_responses_page(
            items=filtered_items,
            page=page,
            page_size=page_size,
        )

    async def _build_open_ended_responses_for_department_scope(
        self,
        *,
        university_id: int,
        timeframe_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        department_id: int,
        evaluator_source: AnalysisResultEvaluatorSource,
        template_question_id: int | None,
        sentiment: str | None,
        page: int,
        page_size: int,
    ) -> AnalysisOpenEndedResponsesPage:
        selection = await self._resolve_selection_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        if not selection.resolved_runs or not selection.detail_available:
            return self._open_ended_responses_page(items=[], page=page, page_size=page_size)

        faculty_ids: list[int] = sorted(
            {
                faculty_id
                for resolved in selection.resolved_runs
                if resolved.run is not None
                for faculty_id in (
                    await self._faculty_ids_for_department(
                        department_id=department_id,
                        run=resolved.run,
                    )
                )
            }
        )
        if not faculty_ids:
            return self._open_ended_responses_page(items=[], page=page, page_size=page_size)

        bindings = self._template_bindings(selection.anchor)
        items: list[AnalysisOpenEndedResponseItem] = []
        role_specs = (
            (
                AnalysisEvaluatorRole.STUDENT,
                'Student Evaluation',
                AnalysisResultEvaluatorSource.STUDENT,
            ),
            (
                AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                'Department Head Evaluation',
                AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
            ),
        )
        if self._resolved_template_mode(selection.anchor) == TemplateMode.SHARED.value:
            role_specs = ((AnalysisEvaluatorRole.STUDENT, 'Combined', evaluator_source),)
        elif evaluator_source is not AnalysisResultEvaluatorSource.COMBINED:
            role_specs = tuple(
                role_spec for role_spec in role_specs if role_spec[2] is evaluator_source
            )

        for role, label, role_source in role_specs:
            binding = bindings.get(IntendedEvaluator(role.value))
            if binding is None:
                continue
            if (
                self._resolved_template_mode(selection.anchor) == TemplateMode.SHARED.value
                and evaluator_source is AnalysisResultEvaluatorSource.COMBINED
            ):
                qualitative_rows = await self._load_selection_scope_qualitative_rows(
                    selection=selection,
                    faculty_ids=faculty_ids,
                )
            else:
                qualitative_rows = await self._load_selection_scope_qualitative_rows(
                    selection=selection,
                    faculty_ids=faculty_ids,
                    evaluator_source=role_source,
                )
            items.extend(
                self._build_template_open_ended_response_items(
                    binding=binding,
                    label=label,
                    qualitative_rows=qualitative_rows,
                )
            )

        filtered_items = self._filter_open_ended_response_items(
            items=items,
            template_question_id=template_question_id,
            sentiment=sentiment,
        )
        return self._open_ended_responses_page(
            items=filtered_items,
            page=page,
            page_size=page_size,
        )

    async def _build_open_ended_responses_for_university_scope(
        self,
        *,
        university_id: int,
        timeframe_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        evaluator_source: AnalysisResultEvaluatorSource,
        template_question_id: int | None,
        sentiment: str | None,
        page: int,
        page_size: int,
    ) -> AnalysisOpenEndedResponsesPage:
        selection = await self._resolve_selection_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        if not selection.resolved_runs or not selection.detail_available:
            return self._open_ended_responses_page(items=[], page=page, page_size=page_size)

        bindings = self._template_bindings(selection.anchor)
        items: list[AnalysisOpenEndedResponseItem] = []
        if self._resolved_template_mode(selection.anchor) == TemplateMode.SEPARATE.value:
            role_specs = (
                (
                    AnalysisEvaluatorRole.STUDENT,
                    'Student Evaluation',
                    AnalysisResultEvaluatorSource.STUDENT,
                ),
                (
                    AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                    'Department Head Evaluation',
                    AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
                ),
            )
        else:
            role_specs = (
                (
                    AnalysisEvaluatorRole.STUDENT,
                    'Combined',
                    AnalysisResultEvaluatorSource.COMBINED,
                ),
            )

        for role, label, role_source in role_specs:
            binding = bindings.get(IntendedEvaluator(role.value))
            if binding is None:
                continue
            if (
                self._resolved_template_mode(selection.anchor) == TemplateMode.SHARED.value
                and evaluator_source is AnalysisResultEvaluatorSource.COMBINED
            ):
                qualitative_rows = await self._load_selection_scope_qualitative_rows(
                    selection=selection
                )
            else:
                qualitative_rows = await self._load_selection_scope_qualitative_rows(
                    selection=selection,
                    evaluator_source=(
                        role_source
                        if role_source is not AnalysisResultEvaluatorSource.COMBINED
                        else evaluator_source
                    ),
                )
            items.extend(
                self._build_template_open_ended_response_items(
                    binding=binding,
                    label=label,
                    qualitative_rows=qualitative_rows,
                )
            )

        filtered_items = self._filter_open_ended_response_items(
            items=items,
            template_question_id=template_question_id,
            sentiment=sentiment,
        )
        return self._open_ended_responses_page(
            items=filtered_items,
            page=page,
            page_size=page_size,
        )

    async def _self_available(
        self,
        *,
        university_id: int,
        timeframe_id: int | None = None,
        period_id: int | None = None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        faculty_id: int,
    ) -> bool:
        selection = await self._resolve_selection_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
            period_id=period_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        if not selection.resolved_runs:
            return False
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            if (
                self._find_faculty_bundle(aggregation=aggregation, faculty_id=faculty_id)
                is not None
            ):
                return True
        return False

    async def _count_scope_responses(
        self,
        *,
        run: EvaluationAnalysisRun,
        faculty_ids: list[int] | None = None,
        department_id: int | None = None,
        evaluator_source: AnalysisResultEvaluatorSource | None = None,
        subject_id: int | None = None,
    ) -> int:
        cache_key = (
            int(run.id),
            tuple(sorted(int(faculty_id) for faculty_id in faculty_ids))
            if faculty_ids is not None
            else None,
            int(department_id) if department_id is not None else None,
            evaluator_source,
            int(subject_id) if subject_id is not None else None,
        )
        cached = self._count_scope_responses_cache.get(cache_key)
        if cached is not None:
            return cached

        if run.timeframe.source_archive_id is not None:
            stmt = select(func.count(HistoricalEvaluationRecord.id)).where(
                HistoricalEvaluationRecord.archive_id == run.timeframe.source_archive_id,
                HistoricalEvaluationRecord.faculty_user_id.is_not(None),
            )
            archive = run.timeframe.source_archive
            if archive is not None:
                archive_role = historical_archive_evaluator_role(archive)
                requested_role = self._evaluator_role_filter(
                    evaluator_source or AnalysisResultEvaluatorSource.COMBINED
                )
                if requested_role is not None and requested_role is not archive_role:
                    self._count_scope_responses_cache[cache_key] = 0
                    return 0
            if faculty_ids is not None:
                stmt = stmt.where(HistoricalEvaluationRecord.faculty_user_id.in_(faculty_ids))
            if department_id is not None:
                stmt = stmt.where(HistoricalEvaluationRecord.department_id == department_id)
            if subject_id is not None:
                stmt = stmt.where(HistoricalEvaluationRecord.subject_id == subject_id)
            count = int((await self.session.scalar(stmt)) or 0)
            self._count_scope_responses_cache[cache_key] = count
            return count

        stmt = select(func.count(EvaluationSubmission.id)).where(
            EvaluationSubmission.period_id == run.period_id
        )
        role_filter = self._submission_role_filter(evaluator_source)
        if faculty_ids is not None:
            stmt = stmt.where(EvaluationSubmission.faculty_id.in_(faculty_ids))
        if department_id is not None:
            faculty_ids = await self._faculty_ids_for_department(department_id=department_id)
            if not faculty_ids:
                self._count_scope_responses_cache[cache_key] = 0
                return 0
            stmt = stmt.where(EvaluationSubmission.faculty_id.in_(faculty_ids))
        if role_filter is not None:
            stmt = stmt.where(EvaluationSubmission.evaluator_role == role_filter)
        if subject_id is not None:
            if evaluator_source is AnalysisResultEvaluatorSource.COMBINED:
                stmt = stmt.where(
                    (EvaluationSubmission.evaluator_role == IntendedEvaluator.DEPARTMENT_HEAD)
                    | (EvaluationSubmission.subject_id == subject_id)
                )
            else:
                stmt = stmt.where(EvaluationSubmission.subject_id == subject_id)
        count = int((await self.session.scalar(stmt)) or 0)
        self._count_scope_responses_cache[cache_key] = count
        return count

    async def _faculty_ids_for_department(
        self,
        *,
        department_id: int,
        run: EvaluationAnalysisRun | None = None,
    ) -> list[int]:
        cache_key = (
            int(department_id),
            (
                int(run.timeframe.source_archive_id)
                if run is not None and run.timeframe.source_archive_id is not None
                else None
            ),
        )
        cached = self._faculty_ids_for_department_cache.get(cache_key)
        if cached is not None:
            return cached.copy()

        if run is not None and run.timeframe.source_archive_id is not None:
            faculty_ids = (
                await self.session.execute(
                    select(HistoricalEvaluationRecord.faculty_user_id)
                    .where(
                        HistoricalEvaluationRecord.archive_id == run.timeframe.source_archive_id,
                        HistoricalEvaluationRecord.department_id == department_id,
                        HistoricalEvaluationRecord.faculty_user_id.is_not(None),
                    )
                    .distinct()
                )
            ).scalars()
            result = [int(faculty_id) for faculty_id in faculty_ids.all() if faculty_id is not None]
            self._faculty_ids_for_department_cache[cache_key] = result
            return result.copy()
        faculty_ids = (
            (await self.session.execute(select(User.id).where(User.department_id == department_id)))
            .scalars()
            .all()
        )
        result = [int(faculty_id) for faculty_id in faculty_ids]
        self._faculty_ids_for_department_cache[cache_key] = result
        return result.copy()

    async def _historical_department_id_for_faculty(
        self,
        *,
        run: EvaluationAnalysisRun,
        faculty_id: int,
    ) -> int | None:
        if run.timeframe.source_archive_id is None:
            return None
        cache_key = (int(run.id), int(faculty_id))
        if cache_key in self._historical_department_id_for_faculty_cache:
            return self._historical_department_id_for_faculty_cache[cache_key]
        department_ids = {
            int(department_id)
            for department_id in (
                await self.session.execute(
                    select(HistoricalEvaluationRecord.department_id).where(
                        HistoricalEvaluationRecord.archive_id == run.timeframe.source_archive_id,
                        HistoricalEvaluationRecord.faculty_user_id == faculty_id,
                        HistoricalEvaluationRecord.department_id.is_not(None),
                    )
                )
            )
            .scalars()
            .all()
            if department_id is not None
        }
        if len(department_ids) != 1:
            self._historical_department_id_for_faculty_cache[cache_key] = None
            return None
        department_id = next(iter(department_ids))
        self._historical_department_id_for_faculty_cache[cache_key] = department_id
        return department_id

    async def _load_scope_qualitative_rows(
        self,
        *,
        run_id: int,
        faculty_ids: list[int] | None = None,
        evaluator_source: AnalysisResultEvaluatorSource | None = None,
        subject_id: int | None = None,
    ) -> list[EvaluationAnalysisQualitativeResponse]:
        stmt = (
            select(EvaluationAnalysisQualitativeResponse)
            .options(
                selectinload(EvaluationAnalysisQualitativeResponse.keyphrases),
                selectinload(EvaluationAnalysisQualitativeResponse.submission),
                selectinload(EvaluationAnalysisQualitativeResponse.submission_item),
            )
            .where(EvaluationAnalysisQualitativeResponse.run_id == run_id)
            .order_by(EvaluationAnalysisQualitativeResponse.id.asc())
        )
        if faculty_ids is not None:
            if not faculty_ids:
                return []
            stmt = stmt.where(EvaluationAnalysisQualitativeResponse.faculty_id.in_(faculty_ids))
        evaluator_role_filter = self._evaluator_role_filter(
            evaluator_source or AnalysisResultEvaluatorSource.COMBINED
        )
        if evaluator_role_filter is not None:
            stmt = stmt.where(
                EvaluationAnalysisQualitativeResponse.evaluator_role == evaluator_role_filter
            )
        if subject_id is not None:
            if evaluator_source is AnalysisResultEvaluatorSource.COMBINED:
                stmt = stmt.where(
                    (
                        EvaluationAnalysisQualitativeResponse.evaluator_role
                        == AnalysisEvaluatorRole.DEPARTMENT_HEAD
                    )
                    | (EvaluationAnalysisQualitativeResponse.subject_id == subject_id)
                )
            else:
                stmt = stmt.where(EvaluationAnalysisQualitativeResponse.subject_id == subject_id)
        return list((await self.session.execute(stmt)).scalars().all())

    def _build_scope_sentiment_distribution(
        self,
        qualitative_rows: list[EvaluationAnalysisQualitativeResponse],
    ) -> list[SentimentDistributionItem]:
        analyzed_rows = [
            row for row in qualitative_rows if not row.skipped and row.sentiment_label is not None
        ]
        summary = self._aggregation_helper()._build_sentiment_distribution_summary(
            qualitative_rows=qualitative_rows,
            analyzed_rows=analyzed_rows,
        )
        return self._sentiment_distribution_items(summary)

    def _build_scope_keyword_summary(
        self,
        qualitative_rows: list[EvaluationAnalysisQualitativeResponse],
    ) -> list[KeywordSummaryItem]:
        analyzed_rows = [row for row in qualitative_rows if not row.skipped]
        keyword_rows = self._aggregation_helper()._build_top_keywords(analyzed_rows=analyzed_rows)
        return self._keyword_summary_items(keyword_rows)

    def _build_text_response_item(
        self,
        row: EvaluationAnalysisQualitativeResponse,
        *,
        current_user_id: int | None = None,
    ) -> AnalysisTextResponseItem | None:
        text_value = getattr(row.submission_item, 'text_value', None) or row.response_text_snapshot
        if text_value is None:
            return None
        return AnalysisTextResponseItem(
            analysis_response_id=int(row.id),
            template_question_id=row.template_question_id,
            prompt=(
                getattr(row.submission_item, 'question_prompt', None)
                or row.question_prompt_snapshot
            ),
            evaluator_role=row.evaluator_role,
            authored_by_current_user=bool(
                current_user_id is not None
                and getattr(row.submission, 'evaluator_id', None) == current_user_id
            ),
            text=text_value,
            sentiment_label=row.sentiment_label,
            qualitative_score=self._as_float(row.qualitative_score),
            analysis_source=row.analysis_source,
            low_confidence=bool(row.low_confidence),
            truncated=bool(row.truncated),
            skipped=bool(row.skipped),
            skip_reason=row.skip_reason,
            keyphrases=[
                QualitativeResponseKeyphraseItem(
                    keyphrase_text=keyphrase.keyphrase_text,
                    normalized_keyphrase=keyphrase.normalized_keyphrase,
                    sentiment_label=keyphrase.sentiment_label,
                )
                for keyphrase in sorted(row.keyphrases, key=lambda item: int(item.keyphrase_index))
            ],
        )

    def _bucket_feedback(
        self,
        rows: list[EvaluationAnalysisQualitativeResponse],
        *,
        current_user_id: int | None = None,
    ) -> AnalysisFeedbackBuckets:
        buckets: dict[str, list[AnalysisTextResponseItem]] = {
            'positive': [],
            'neutral': [],
            'negative': [],
        }
        for row in rows:
            item = self._build_text_response_item(row, current_user_id=current_user_id)
            if item is None:
                continue
            label = getattr(row.sentiment_label, 'value', row.sentiment_label) or 'neutral'
            buckets.setdefault(label, []).append(item)
        return AnalysisFeedbackBuckets(
            positive=buckets['positive'],
            neutral=buckets['neutral'],
            negative=buckets['negative'],
        )

    def _remark_items(
        self,
        rows: list[EvaluationAnalysisQualitativeResponse],
        *,
        current_user_id: int | None = None,
    ) -> list[AnalysisTextResponseItem]:
        items: list[AnalysisTextResponseItem] = []
        for row in rows:
            item = self._build_text_response_item(row, current_user_id=current_user_id)
            if item is not None:
                items.append(item)
        return items

    def _aggregation_helper(self) -> EvaluationAnalysisAggregationService:
        if self._aggregation_service is None:
            self._aggregation_service = EvaluationAnalysisAggregationService(
                session=self.session,
                settings=self.settings,
            )
        return self._aggregation_service

    def _faculty_overall_score(self, faculty_bundle: dict[str, object] | None) -> float | None:
        if faculty_bundle is None:
            return None
        return self._as_float(faculty_bundle['composite'].overall_score)

    def _find_department_result(
        self,
        *,
        aggregation: AnalysisAggregationResult,
        department_id: int,
    ):
        return next(
            (
                row
                for row in aggregation.department_results
                if int(row.department_id) == int(department_id)
            ),
            None,
        )

    def _assessment_period_label(self, value: str | None) -> str | None:
        if value is None:
            return None
        normalized = str(value).strip().lower()
        return _ASSESSMENT_PERIOD_LABELS.get(normalized, normalized.replace('_', ' ').title())

    def _semester_sort_value(self, semester: str | None) -> int:
        normalized = str(semester or '').strip().lower()
        return _SEMESTER_SORT_ORDER.get(normalized, 0)

    def _visible_run_sort_key(
        self,
        resolved: _ResolvedResultRun,
    ) -> tuple[int, int, int, int, object, int]:
        _, school_year_label, semester = self._resolved_timeframe_labels(resolved)
        year_start, year_end = self._school_year_sort_value(school_year_label)
        return (
            year_start,
            year_end,
            self._semester_sort_value(semester),
            self._assessment_period_sort_value(self._resolved_assessment_period(resolved)),
            resolved.run.triggered_at,
            int(resolved.run.id),
        )

    def _resolved_timeframe_labels(
        self,
        resolved: _ResolvedResultRun,
    ) -> tuple[str, str, str]:
        if resolved.run is None:
            return ('Evaluation', '', '')
        if resolved.run.timeframe.source_archive_id is not None:
            labels = timeframe_labels_from_record(resolved.run.timeframe)
            return (
                labels.period_label,
                labels.school_year_display_label,
                labels.term_label or '',
            )
        return _period_labels(resolved.period)

    def _resolved_assessment_period(self, resolved: _ResolvedResultRun) -> str | None:
        if resolved.run is None:
            return None
        if resolved.run.timeframe.source_archive_id is not None:
            return resolved.run.timeframe.assessment_period
        return resolved.period.assessment_period if resolved.period is not None else None

    def _resolved_template_mode(self, resolved: _ResolvedResultRun) -> str | None:
        if resolved.run is None:
            return None
        if resolved.run.timeframe.source_archive_id is not None:
            archive = resolved.run.timeframe.source_archive
            if archive is None:
                return TemplateMode.SHARED.value
            return historical_archive_template_mode(archive).value
        return resolved.period.template_mode.value if resolved.period is not None else None

    def _school_year_sort_value(self, school_year_label: str | None) -> tuple[int, int]:
        label = str(school_year_label or '').strip()
        cleaned = label.replace('AY', '').replace('-', ' ').split()
        numbers = [int(fragment) for fragment in cleaned if fragment.isdigit()]
        if len(numbers) >= 2:
            return (numbers[0], numbers[1])
        if len(numbers) == 1:
            return (numbers[0], numbers[0])
        return (0, 0)

    def _assessment_period_sort_value(self, assessment_period: str | None) -> int:
        normalized = str(assessment_period or '').strip().lower()
        return _ASSESSMENT_PERIOD_SORT_ORDER.get(normalized, 0)

    def _top_criterion_scores(
        self,
        *,
        criterion_scores: list[CriterionScoreItem],
        reverse: bool,
    ) -> list[CriterionScoreItem]:
        ordered = sorted(
            criterion_scores,
            key=lambda item: (
                item.average_score is None,
                -(item.average_score or 0.0) if reverse else (item.average_score or 0.0),
                item.criterion_title or '',
                item.criterion_id,
            ),
        )
        return ordered[:3]

    def _faculty_trend_score_resolver(self, faculty_id: int):
        async def _resolver(resolved: _ResolvedResultRun) -> float | None:
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            bundle = self._find_faculty_bundle(aggregation=aggregation, faculty_id=faculty_id)
            return self._faculty_overall_score(bundle)

        return _resolver

    def _department_trend_score_resolver(self, department_id: int):
        async def _resolver(resolved: _ResolvedResultRun) -> float | None:
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            department_result = self._find_department_result(
                aggregation=aggregation,
                department_id=department_id,
            )
            return (
                None
                if department_result is None
                else self._as_float(department_result.dept_overall_score)
            )

        return _resolver

    def _university_trend_score_resolver(self):
        async def _resolver(resolved: _ResolvedResultRun) -> float | None:
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            return self._as_float(aggregation.university_result.university_overall_score)

        return _resolver

    async def _build_trend_points(
        self,
        *,
        university_id: int,
        anchor_resolved: _ResolvedResultRun,
        score_resolver,
    ) -> list[AnalysisDashboardTrendPoint]:
        visible_runs = await self._list_visible_runs_for_university(university_id=university_id)
        if not visible_runs:
            return []

        groups: dict[tuple[str, str], list[_ResolvedResultRun]] = defaultdict(list)
        group_order: list[tuple[str, str]] = []
        for resolved in visible_runs:
            _, school_year_label, semester = self._resolved_timeframe_labels(resolved)
            key = (school_year_label or '', semester or '')
            if key not in groups:
                group_order.append(key)
            groups[key].append(resolved)

        _, anchor_school_year, anchor_semester = self._resolved_timeframe_labels(anchor_resolved)
        anchor_key = (anchor_school_year or '', anchor_semester or '')
        if anchor_key not in groups:
            return []

        anchor_index = group_order.index(anchor_key)
        desired_assessment = self._resolved_assessment_period(anchor_resolved)
        selected_groups = group_order[anchor_index : anchor_index + 8]
        selected_candidates: list[tuple[_ResolvedResultRun, float | None]] = []
        for key in reversed(selected_groups):
            selected = (
                self._select_group_run(
                    resolved_runs=groups[key],
                    anchor_period_id=int(anchor_resolved.period.id),
                    desired_assessment=desired_assessment,
                )
                if anchor_resolved.period is not None
                else self._select_group_run_for_timeframe(
                    resolved_runs=groups[key],
                    desired_assessment=desired_assessment,
                )
            )
            score = await score_resolver(selected)
            selected_candidates.append((selected, score))

        has_hidden_previous = False
        hidden_group_keys = group_order[anchor_index + len(selected_groups) :]
        for key in hidden_group_keys:
            selected = (
                self._select_group_run(
                    resolved_runs=groups[key],
                    anchor_period_id=int(anchor_resolved.period.id),
                    desired_assessment=desired_assessment,
                )
                if anchor_resolved.period is not None
                else self._select_group_run_for_timeframe(
                    resolved_runs=groups[key],
                    desired_assessment=desired_assessment,
                )
            )
            if await score_resolver(selected) is not None:
                has_hidden_previous = True
                break

        trend_points: list[AnalysisDashboardTrendPoint] = []
        for selected, score in selected_candidates:
            if score is None:
                continue
            comparison_state, delta_from_previous_term_pp = self._resolve_trend_point_comparison(
                trend_points=trend_points,
                current_score=score,
                has_hidden_previous=has_hidden_previous,
            )
            trend_points.append(
                AnalysisDashboardTrendPoint(
                    period=self._build_record_period_metadata(resolved=selected),
                    overall_score=score,
                    delta_from_previous_term_pp=delta_from_previous_term_pp,
                    comparison_state=comparison_state,
                )
            )
        return trend_points

    async def _build_selection_trend_points(
        self,
        *,
        university_id: int,
        anchor_selection: _ResolvedResultSelection,
        score_resolver,
    ) -> list[AnalysisDashboardTrendPoint]:
        visible_runs = await self._list_visible_runs_for_university(university_id=university_id)
        if not visible_runs:
            return []

        grouped_selections = self._group_visible_runs(visible_runs)
        anchor_key = self._selection_group_key(anchor_selection)
        desired_source_kind = anchor_key[0]
        desired_assessment = anchor_selection.assessment_period
        filtered_groups = [
            selection
            for selection in grouped_selections
            if (
                not desired_source_kind
                or self._selection_source_kind(selection) == desired_source_kind
            )
            and selection.assessment_period == desired_assessment
        ]
        if not filtered_groups:
            return []

        filtered_keys = [self._selection_group_key(selection) for selection in filtered_groups]
        if anchor_key not in filtered_keys:
            return []
        anchor_index = filtered_keys.index(anchor_key)
        selected_groups = filtered_groups[anchor_index : anchor_index + 8]
        selected_candidates: list[tuple[_ResolvedResultSelection, float | None]] = []
        for selection in reversed(selected_groups):
            selected_candidates.append((selection, await score_resolver(selection)))

        has_hidden_previous = False
        for selection in filtered_groups[anchor_index + len(selected_groups) :]:
            if await score_resolver(selection) is not None:
                has_hidden_previous = True
                break

        trend_points: list[AnalysisDashboardTrendPoint] = []
        for selection, score in selected_candidates:
            if score is None:
                continue
            comparison_state, delta_from_previous_term_pp = self._resolve_trend_point_comparison(
                trend_points=trend_points,
                current_score=score,
                has_hidden_previous=has_hidden_previous,
            )
            trend_points.append(
                AnalysisDashboardTrendPoint(
                    period=self._build_selection_record_period_metadata(selection),
                    overall_score=score,
                    delta_from_previous_term_pp=delta_from_previous_term_pp,
                    comparison_state=comparison_state,
                )
            )
        return trend_points

    def _resolve_trend_point_comparison(
        self,
        *,
        trend_points: list[AnalysisDashboardTrendPoint],
        current_score: float,
        has_hidden_previous: bool,
    ) -> tuple[str, float | None]:
        if trend_points:
            previous_score = trend_points[-1].overall_score
            if previous_score is None:
                return ('first_recorded', None)
            return ('comparable', round((current_score - previous_score) * 100, 1))
        if has_hidden_previous:
            return ('hidden_previous', None)
        return ('first_recorded', None)

    def _select_group_run(
        self,
        *,
        resolved_runs: list[_ResolvedResultRun],
        anchor_period_id: int,
        desired_assessment: str | None,
    ) -> _ResolvedResultRun:
        for resolved in resolved_runs:
            if resolved.period is not None and int(resolved.period.id) == anchor_period_id:
                return resolved
        if desired_assessment is not None:
            for resolved in resolved_runs:
                if (
                    resolved.period is not None
                    and resolved.period.assessment_period == desired_assessment
                ):
                    return resolved
        return sorted(
            resolved_runs,
            key=lambda item: (
                (
                    self._assessment_period_sort_value(item.period.assessment_period)
                    if item.period is not None
                    else 0
                ),
                item.run.triggered_at,
                int(item.run.id),
            ),
            reverse=True,
        )[0]

    def _select_group_run_for_timeframe(
        self,
        *,
        resolved_runs: list[_ResolvedResultRun],
        desired_assessment: str | None,
    ) -> _ResolvedResultRun:
        if desired_assessment is not None:
            for resolved in resolved_runs:
                if self._resolved_assessment_period(resolved) == desired_assessment:
                    return resolved
        return sorted(
            resolved_runs,
            key=lambda item: (
                self._assessment_period_sort_value(self._resolved_assessment_period(item)),
                item.run.triggered_at if item.run is not None else 0,
                int(item.run.id) if item.run is not None else 0,
            ),
            reverse=True,
        )[0]

    async def _build_faculty_comparison_chart(
        self,
        *,
        aggregation: AnalysisAggregationResult,
        faculty_id: int,
        department_id: int | None,
        run: EvaluationAnalysisRun,
    ) -> AnalysisDashboardComparison:
        if run.timeframe.source_archive_id is not None:
            department_id = await self._historical_department_id_for_faculty(
                run=run,
                faculty_id=faculty_id,
            )
        faculty_bundle = self._find_faculty_bundle(aggregation=aggregation, faculty_id=faculty_id)
        department_result = (
            None
            if department_id is None
            else self._find_department_result(aggregation=aggregation, department_id=department_id)
        )
        department_items = (
            []
            if department_id is None
            else await self._department_faculty_items(
                aggregation=aggregation,
                department_id=int(department_id),
                preview_limit=None,
                run=run,
            )
        )
        return AnalysisDashboardComparison(
            title='Your Score vs Department Average',
            items=[
                AnalysisDashboardComparisonItem(
                    label='Your Score',
                    overall_score=self._faculty_overall_score(faculty_bundle),
                    highlighted=True,
                ),
                AnalysisDashboardComparisonItem(
                    label='Department Average',
                    overall_score=(
                        None
                        if department_result is None
                        else self._as_float(department_result.dept_overall_score)
                    ),
                    highlighted=False,
                ),
            ],
            is_single_member_scope=len(department_items) <= 1,
        )

    async def _get_department_self_dashboard(
        self,
        *,
        user: User,
        period_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
    ) -> DepartmentDashboardResponse:
        return await self._build_dashboard_for_faculty_scope(
            scope=await self._build_department_scope(user=user),
            university_id=user.university_id,
            period_id=period_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
            faculty_id=user.id,
        )

    async def _build_dashboard_for_faculty_scope(
        self,
        *,
        scope: FacultyScopeMetadata | DepartmentScopeMetadata,
        university_id: int,
        period_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        faculty_id: int,
        self_available: bool | None = None,
    ) -> FacultyDashboardResponse | DepartmentDashboardResponse:
        selection = await self._resolve_selection_for_scope(
            university_id=university_id,
            faculty_id=faculty_id,
            period_id=period_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        if not selection.resolved_runs:
            if self_available is None and isinstance(scope, DepartmentScopeMetadata):
                self_available = False
            return self._dashboard_response(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=AnalysisDashboardSummary(),
                collections=AnalysisDashboardCollections(),
                self_available=self_available,
            )

        if self_available is None and isinstance(scope, DepartmentScopeMetadata):
            self_available = await self._self_available(
                university_id=university_id,
                period_id=period_id,
                source_kind=source_kind,
                school_year_label=school_year_label,
                semester=semester,
                assessment_period=assessment_period,
                faculty_id=faculty_id,
            )

        if selection.matched_run_count == 1:
            resolved = selection.anchor
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            faculty_bundle = self._find_faculty_bundle(
                aggregation=aggregation, faculty_id=faculty_id
            )
            if faculty_bundle is None:
                return self._dashboard_response(
                    scope=scope,
                    period=self._build_selection_period_metadata(selection),
                    warning=self._build_selection_warning_state(selection),
                    empty_state=AnalysisResultEmptyState(
                        is_empty=True,
                        reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                    ),
                    summary=AnalysisDashboardSummary(),
                    collections=AnalysisDashboardCollections(),
                    self_available=self_available,
                )

            qualitative_rows = await self._load_scope_qualitative_rows(
                run_id=resolved.run.id,
                faculty_ids=[faculty_id],
            )
            criterion_scores = self._criterion_score_items(
                faculty_bundle['quantitative'].criterion_averages,
                criterion_titles=self._criterion_title_map_for_resolved(resolved),
            )
            trend_points = await self._build_trend_points(
                university_id=university_id,
                anchor_resolved=resolved,
                score_resolver=self._faculty_trend_score_resolver(faculty_id),
            )
            previous_score = trend_points[-2].overall_score if len(trend_points) >= 2 else None
            department_id = scope.department_id
            return self._dashboard_response(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
                summary=AnalysisDashboardSummary(
                    overall_score=self._faculty_overall_score(faculty_bundle),
                    response_count=await self._count_scope_responses(
                        run=resolved.run,
                        faculty_ids=[faculty_id],
                    ),
                    previous_term_overall_score=previous_score,
                    has_previous_term=previous_score is not None,
                ),
                collections=AnalysisDashboardCollections(
                    trend_points=trend_points,
                    sentiment_distribution=self._build_scope_sentiment_distribution(
                        qualitative_rows
                    ),
                    criterion_scores=criterion_scores,
                    strengths=self._top_criterion_scores(
                        criterion_scores=criterion_scores,
                        reverse=True,
                    ),
                    concerns=self._top_criterion_scores(
                        criterion_scores=criterion_scores,
                        reverse=False,
                    ),
                    keyword_summary=self._build_scope_keyword_summary(qualitative_rows),
                    comparison_chart=await self._build_faculty_comparison_chart(
                        aggregation=aggregation,
                        faculty_id=faculty_id,
                        department_id=department_id,
                        run=resolved.run,
                    ),
                ),
                self_available=self_available,
            )

        department_id = scope.department_id
        if (
            selection.anchor.run is not None
            and selection.anchor.run.timeframe.source_archive_id is not None
        ):
            department_id = (
                await self._historical_department_id_for_faculty(
                    run=selection.anchor.run,
                    faculty_id=faculty_id,
                )
                or department_id
            )
        overall_scores: list[tuple[float | None, int]] = []
        department_scores: list[tuple[float | None, int]] = []
        criterion_maps: list[tuple[dict[str, float] | dict, int]] = []
        has_scope_result = False
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            faculty_bundle = self._find_faculty_bundle(
                aggregation=aggregation, faculty_id=faculty_id
            )
            if faculty_bundle is None:
                continue
            has_scope_result = True
            response_count = await self._count_scope_responses(
                run=resolved.run,
                faculty_ids=[faculty_id],
            )
            overall_scores.append((self._faculty_overall_score(faculty_bundle), response_count))
            criterion_maps.append(
                (faculty_bundle['quantitative'].criterion_averages, response_count)
            )
            if department_id is not None:
                scoped_department_id = department_id
                if resolved.run.timeframe.source_archive_id is not None:
                    scoped_department_id = (
                        await self._historical_department_id_for_faculty(
                            run=resolved.run,
                            faculty_id=faculty_id,
                        )
                        or department_id
                    )
                department_result = self._find_department_result(
                    aggregation=aggregation,
                    department_id=int(scoped_department_id),
                )
                department_scores.append(
                    (
                        None
                        if department_result is None
                        else self._as_float(department_result.dept_overall_score),
                        response_count,
                    )
                )
        if not has_scope_result:
            return self._dashboard_response(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                ),
                summary=AnalysisDashboardSummary(),
                collections=AnalysisDashboardCollections(),
                self_available=self_available,
            )

        qualitative_rows = await self._load_selection_scope_qualitative_rows(
            selection=selection,
            faculty_ids=[faculty_id],
        )
        criterion_scores = (
            self._criterion_score_items(
                self._weighted_average_map(criterion_maps),
                criterion_titles=self._criterion_title_map_for_resolved(selection.anchor),
            )
            if selection.detail_available
            else []
        )

        async def _selection_score_resolver(
            candidate: _ResolvedResultSelection,
        ) -> float | None:
            weighted_scores: list[tuple[float | None, int]] = []
            for candidate_resolved in candidate.resolved_runs:
                if candidate_resolved.run is None:
                    continue
                candidate_aggregation = await self._aggregate_for_source(
                    run=candidate_resolved.run,
                    evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
                )
                candidate_bundle = self._find_faculty_bundle(
                    aggregation=candidate_aggregation,
                    faculty_id=faculty_id,
                )
                if candidate_bundle is None:
                    continue
                weight = await self._count_scope_responses(
                    run=candidate_resolved.run,
                    faculty_ids=[faculty_id],
                )
                weighted_scores.append((self._faculty_overall_score(candidate_bundle), weight))
            return self._weighted_score(weighted_scores)

        trend_points = await self._build_selection_trend_points(
            university_id=university_id,
            anchor_selection=selection,
            score_resolver=_selection_score_resolver,
        )
        previous_score = trend_points[-2].overall_score if len(trend_points) >= 2 else None
        department_items = (
            []
            if department_id is None
            else await self._merged_department_faculty_items(
                selection=selection,
                department_id=int(department_id),
                preview_limit=None,
            )
        )
        comparison_chart = AnalysisDashboardComparison(
            title='Your Score vs Department Average',
            items=[
                AnalysisDashboardComparisonItem(
                    label='Your Score',
                    overall_score=self._weighted_score(overall_scores),
                    highlighted=True,
                ),
                AnalysisDashboardComparisonItem(
                    label='Department Average',
                    overall_score=self._weighted_score(department_scores),
                    highlighted=False,
                ),
            ],
            is_single_member_scope=len(department_items) <= 1,
        )
        return self._dashboard_response(
            scope=scope,
            period=self._build_selection_period_metadata(selection),
            warning=self._build_selection_warning_state(selection),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisDashboardSummary(
                overall_score=self._weighted_score(overall_scores),
                response_count=await self._selection_response_count(
                    selection=selection,
                    faculty_ids=[faculty_id],
                ),
                previous_term_overall_score=previous_score,
                has_previous_term=previous_score is not None,
            ),
            collections=AnalysisDashboardCollections(
                trend_points=trend_points,
                sentiment_distribution=self._build_scope_sentiment_distribution(qualitative_rows),
                criterion_scores=criterion_scores,
                strengths=self._top_criterion_scores(
                    criterion_scores=criterion_scores,
                    reverse=True,
                ),
                concerns=self._top_criterion_scores(
                    criterion_scores=criterion_scores,
                    reverse=False,
                ),
                keyword_summary=self._build_scope_keyword_summary(qualitative_rows),
                comparison_chart=comparison_chart,
            ),
            self_available=self_available,
        )

    async def _get_department_scope_dashboard(
        self,
        *,
        user: User,
        period_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        department_id: int,
        scope_metadata: DepartmentScopeMetadata | UniversityScopeMetadata,
        available_departments: list[AnalysisDepartmentOption] | None = None,
        scope_label: str | None = None,
        include_self_available: bool,
    ) -> DepartmentDashboardResponse | UniversityDashboardResponse:
        self_available = (
            await self._self_available(
                university_id=user.university_id,
                period_id=period_id,
                source_kind=source_kind,
                school_year_label=school_year_label,
                semester=semester,
                assessment_period=assessment_period,
                faculty_id=user.id,
            )
            if include_self_available
            else None
        )
        selection = await self._resolve_selection_for_scope(
            university_id=user.university_id,
            department_id=department_id,
            period_id=period_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        if available_departments is None:
            available_departments = await self._available_departments_for_selection(
                university_id=user.university_id,
                selection=selection,
            )
        if not selection.resolved_runs:
            return self._dashboard_response(
                scope=scope_metadata,
                period=self._build_selection_period_metadata(selection),
                warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=AnalysisDashboardSummary(),
                collections=AnalysisDashboardCollections(),
                available_departments=available_departments,
                self_available=self_available,
            )
        if selection.matched_run_count == 1:
            resolved = selection.anchor
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            department_result = self._find_department_result(
                aggregation=aggregation,
                department_id=department_id,
            )
            if department_result is None or department_result.dept_overall_score is None:
                return self._dashboard_response(
                    scope=scope_metadata,
                    period=self._build_selection_period_metadata(selection),
                    warning=self._build_selection_warning_state(selection),
                    empty_state=AnalysisResultEmptyState(
                        is_empty=True,
                        reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                    ),
                    summary=AnalysisDashboardSummary(),
                    collections=AnalysisDashboardCollections(),
                    available_departments=available_departments,
                    self_available=self_available,
                )

            faculty_ids = await self._faculty_ids_for_department(
                department_id=department_id,
                run=resolved.run,
            )
            qualitative_rows = await self._load_scope_qualitative_rows(
                run_id=resolved.run.id,
                faculty_ids=faculty_ids,
            )
            criterion_scores = self._criterion_score_items(
                department_result.criterion_averages,
                criterion_titles=self._criterion_title_map_for_resolved(resolved),
            )
            trend_points = await self._build_trend_points(
                university_id=user.university_id,
                anchor_resolved=resolved,
                score_resolver=self._department_trend_score_resolver(department_id),
            )
            previous_score = trend_points[-2].overall_score if len(trend_points) >= 2 else None
            return self._dashboard_response(
                scope=scope_metadata,
                period=self._build_selection_period_metadata(selection),
                warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
                summary=AnalysisDashboardSummary(
                    overall_score=self._as_float(department_result.dept_overall_score),
                    response_count=await self._count_scope_responses(
                        run=resolved.run,
                        department_id=department_id,
                    ),
                    previous_term_overall_score=previous_score,
                    has_previous_term=previous_score is not None,
                ),
                collections=AnalysisDashboardCollections(
                    trend_points=trend_points,
                    sentiment_distribution=self._build_scope_sentiment_distribution(
                        qualitative_rows
                    ),
                    criterion_scores=criterion_scores,
                    strengths=self._top_criterion_scores(
                        criterion_scores=criterion_scores,
                        reverse=True,
                    ),
                    concerns=self._top_criterion_scores(
                        criterion_scores=criterion_scores,
                        reverse=False,
                    ),
                    keyword_summary=self._build_scope_keyword_summary(qualitative_rows),
                    comparison_chart=AnalysisDashboardComparison(
                        title='Department vs University Average',
                        items=[
                            AnalysisDashboardComparisonItem(
                                label=scope_label or 'Department',
                                overall_score=self._as_float(department_result.dept_overall_score),
                                highlighted=True,
                            ),
                            AnalysisDashboardComparisonItem(
                                label='University Average',
                                overall_score=self._as_float(
                                    aggregation.university_result.university_overall_score
                                ),
                                highlighted=False,
                            ),
                        ],
                        is_single_member_scope=False,
                    ),
                ),
                available_departments=available_departments,
                self_available=self_available,
            )

        overall_scores: list[tuple[float | None, int]] = []
        university_scores: list[tuple[float | None, int]] = []
        criterion_maps: list[tuple[dict[str, float] | dict, int]] = []
        all_faculty_ids: set[int] = set()
        has_scope_result = False
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            department_result = self._find_department_result(
                aggregation=aggregation,
                department_id=department_id,
            )
            if department_result is None or department_result.dept_overall_score is None:
                continue
            has_scope_result = True
            faculty_ids = await self._faculty_ids_for_department(
                department_id=department_id,
                run=resolved.run,
            )
            all_faculty_ids.update(faculty_ids)
            response_count = await self._count_scope_responses(
                run=resolved.run,
                department_id=department_id,
            )
            overall_scores.append(
                (self._as_float(department_result.dept_overall_score), response_count)
            )
            university_scores.append(
                (
                    self._as_float(aggregation.university_result.university_overall_score),
                    response_count,
                )
            )
            criterion_maps.append((department_result.criterion_averages, response_count))
        if not has_scope_result:
            return self._dashboard_response(
                scope=scope_metadata,
                period=self._build_selection_period_metadata(selection),
                warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                ),
                summary=AnalysisDashboardSummary(),
                collections=AnalysisDashboardCollections(),
                available_departments=available_departments,
                self_available=self_available,
            )

        qualitative_rows = await self._load_selection_scope_qualitative_rows(
            selection=selection,
            faculty_ids=sorted(all_faculty_ids),
        )
        criterion_scores = (
            self._criterion_score_items(
                self._weighted_average_map(criterion_maps),
                criterion_titles=self._criterion_title_map_for_resolved(selection.anchor),
            )
            if selection.detail_available
            else []
        )

        async def _selection_score_resolver(
            candidate: _ResolvedResultSelection,
        ) -> float | None:
            weighted_scores: list[tuple[float | None, int]] = []
            for candidate_resolved in candidate.resolved_runs:
                if candidate_resolved.run is None:
                    continue
                candidate_aggregation = await self._aggregate_for_source(
                    run=candidate_resolved.run,
                    evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
                )
                candidate_department_result = self._find_department_result(
                    aggregation=candidate_aggregation,
                    department_id=department_id,
                )
                if (
                    candidate_department_result is None
                    or candidate_department_result.dept_overall_score is None
                ):
                    continue
                weight = await self._count_scope_responses(
                    run=candidate_resolved.run,
                    department_id=department_id,
                )
                weighted_scores.append(
                    (
                        self._as_float(candidate_department_result.dept_overall_score),
                        weight,
                    )
                )
            return self._weighted_score(weighted_scores)

        trend_points = await self._build_selection_trend_points(
            university_id=user.university_id,
            anchor_selection=selection,
            score_resolver=_selection_score_resolver,
        )
        previous_score = trend_points[-2].overall_score if len(trend_points) >= 2 else None
        return self._dashboard_response(
            scope=scope_metadata,
            period=self._build_selection_period_metadata(selection),
            warning=self._build_selection_warning_state(selection),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisDashboardSummary(
                overall_score=self._weighted_score(overall_scores),
                response_count=await self._selection_response_count(
                    selection=selection,
                    department_id=department_id,
                ),
                previous_term_overall_score=previous_score,
                has_previous_term=previous_score is not None,
            ),
            collections=AnalysisDashboardCollections(
                trend_points=trend_points,
                sentiment_distribution=self._build_scope_sentiment_distribution(qualitative_rows),
                criterion_scores=criterion_scores,
                strengths=self._top_criterion_scores(
                    criterion_scores=criterion_scores,
                    reverse=True,
                ),
                concerns=self._top_criterion_scores(
                    criterion_scores=criterion_scores,
                    reverse=False,
                ),
                keyword_summary=self._build_scope_keyword_summary(qualitative_rows),
                comparison_chart=AnalysisDashboardComparison(
                    title='Department vs University Average',
                    items=[
                        AnalysisDashboardComparisonItem(
                            label=scope_label or 'Department',
                            overall_score=self._weighted_score(overall_scores),
                            highlighted=True,
                        ),
                        AnalysisDashboardComparisonItem(
                            label='University Average',
                            overall_score=self._weighted_score(university_scores),
                            highlighted=False,
                        ),
                    ],
                    is_single_member_scope=False,
                ),
            ),
            available_departments=available_departments,
            self_available=self_available,
        )

    async def _build_dashboard_for_university_scope(
        self,
        *,
        scope: UniversityScopeMetadata,
        university_id: int,
        period_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        available_departments: list[AnalysisDepartmentOption] | None = None,
    ) -> UniversityDashboardResponse:
        selection = await self._resolve_selection_for_scope(
            university_id=university_id,
            period_id=period_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        if available_departments is None:
            available_departments = await self._available_departments_for_selection(
                university_id=university_id,
                selection=selection,
            )
        if not selection.resolved_runs:
            return UniversityDashboardResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=AnalysisDashboardSummary(),
                collections=AnalysisDashboardCollections(),
                available_departments=available_departments or [],
            )

        if selection.matched_run_count == 1:
            resolved = selection.anchor
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            if aggregation.university_result.university_overall_score is None:
                return UniversityDashboardResponse(
                    scope=scope,
                    period=self._build_selection_period_metadata(selection),
                    incomplete_result_warning=self._build_selection_warning_state(selection),
                    empty_state=AnalysisResultEmptyState(
                        is_empty=True,
                        reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                    ),
                    summary=AnalysisDashboardSummary(),
                    collections=AnalysisDashboardCollections(),
                    available_departments=available_departments or [],
                )

            qualitative_rows = await self._load_scope_qualitative_rows(run_id=resolved.run.id)
            criterion_scores = self._criterion_score_items(
                aggregation.university_result.criterion_averages,
                criterion_titles=self._criterion_title_map_for_resolved(resolved),
            )
            trend_points = await self._build_trend_points(
                university_id=university_id,
                anchor_resolved=resolved,
                score_resolver=self._university_trend_score_resolver(),
            )
            previous_score = trend_points[-2].overall_score if len(trend_points) >= 2 else None
            return UniversityDashboardResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
                summary=AnalysisDashboardSummary(
                    overall_score=self._as_float(
                        aggregation.university_result.university_overall_score
                    ),
                    response_count=await self._count_scope_responses(run=resolved.run),
                    previous_term_overall_score=previous_score,
                    has_previous_term=previous_score is not None,
                ),
                collections=AnalysisDashboardCollections(
                    trend_points=trend_points,
                    sentiment_distribution=self._build_scope_sentiment_distribution(
                        qualitative_rows
                    ),
                    criterion_scores=criterion_scores,
                    strengths=self._top_criterion_scores(
                        criterion_scores=criterion_scores,
                        reverse=True,
                    ),
                    concerns=self._top_criterion_scores(
                        criterion_scores=criterion_scores,
                        reverse=False,
                    ),
                    keyword_summary=self._build_scope_keyword_summary(qualitative_rows),
                    comparison_chart=AnalysisDashboardComparison(
                        title='Major Department Scores',
                        items=await self._major_department_comparison_items(
                            run=resolved.run,
                            aggregation=aggregation,
                        ),
                        is_single_member_scope=False,
                    ),
                ),
                available_departments=available_departments or [],
            )

        overall_scores: list[tuple[float | None, int]] = []
        criterion_maps: list[tuple[dict[str, float] | dict, int]] = []
        has_scope_result = False
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            if aggregation.university_result.university_overall_score is None:
                continue
            has_scope_result = True
            response_count = await self._count_scope_responses(run=resolved.run)
            overall_scores.append(
                (
                    self._as_float(aggregation.university_result.university_overall_score),
                    response_count,
                )
            )
            criterion_maps.append(
                (aggregation.university_result.criterion_averages, response_count)
            )
        if not has_scope_result:
            return UniversityDashboardResponse(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                incomplete_result_warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                ),
                summary=AnalysisDashboardSummary(),
                collections=AnalysisDashboardCollections(),
                available_departments=available_departments or [],
            )

        qualitative_rows = await self._load_selection_scope_qualitative_rows(selection=selection)
        criterion_scores = (
            self._criterion_score_items(
                self._weighted_average_map(criterion_maps),
                criterion_titles=self._criterion_title_map_for_resolved(selection.anchor),
            )
            if selection.detail_available
            else []
        )

        async def _selection_score_resolver(
            candidate: _ResolvedResultSelection,
        ) -> float | None:
            weighted_scores: list[tuple[float | None, int]] = []
            for candidate_resolved in candidate.resolved_runs:
                if candidate_resolved.run is None:
                    continue
                candidate_aggregation = await self._aggregate_for_source(
                    run=candidate_resolved.run,
                    evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
                )
                if candidate_aggregation.university_result.university_overall_score is None:
                    continue
                weight = await self._count_scope_responses(run=candidate_resolved.run)
                weighted_scores.append(
                    (
                        self._as_float(
                            candidate_aggregation.university_result.university_overall_score
                        ),
                        weight,
                    )
                )
            return self._weighted_score(weighted_scores)

        trend_points = await self._build_selection_trend_points(
            university_id=university_id,
            anchor_selection=selection,
            score_resolver=_selection_score_resolver,
        )
        previous_score = trend_points[-2].overall_score if len(trend_points) >= 2 else None
        merged_departments = await self._merged_university_department_items(
            selection=selection,
            preview_limit=None,
        )
        return UniversityDashboardResponse(
            scope=scope,
            period=self._build_selection_period_metadata(selection),
            incomplete_result_warning=self._build_selection_warning_state(selection),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisDashboardSummary(
                overall_score=self._weighted_score(overall_scores),
                response_count=await self._selection_response_count(selection=selection),
                previous_term_overall_score=previous_score,
                has_previous_term=previous_score is not None,
            ),
            collections=AnalysisDashboardCollections(
                trend_points=trend_points,
                sentiment_distribution=self._build_scope_sentiment_distribution(qualitative_rows),
                criterion_scores=criterion_scores,
                strengths=self._top_criterion_scores(
                    criterion_scores=criterion_scores,
                    reverse=True,
                ),
                concerns=self._top_criterion_scores(
                    criterion_scores=criterion_scores,
                    reverse=False,
                ),
                keyword_summary=self._build_scope_keyword_summary(qualitative_rows),
                comparison_chart=AnalysisDashboardComparison(
                    title='Department Scores',
                    items=[
                        AnalysisDashboardComparisonItem(
                            label=item.department_name,
                            overall_score=item.overall_score,
                            highlighted=False,
                        )
                        for item in merged_departments
                    ],
                    is_single_member_scope=False,
                ),
            ),
            available_departments=available_departments or [],
        )

    def _academic_term_label(self, resolved: _ResolvedResultRun) -> str | None:
        if resolved.run is None:
            return None
        record = self._build_record_period_metadata(resolved=resolved)
        fragments = [
            fragment
            for fragment in (
                record.school_year_label,
                record.semester,
                record.assessment_period_label,
            )
            if fragment
        ]
        return ' · '.join(fragments) or None

    def _academic_term_label_for_selection(
        self,
        selection: _ResolvedResultSelection,
    ) -> str | None:
        if selection.matched_run_count <= 1:
            return self._academic_term_label(selection.anchor)
        record = self._build_selection_record_period_metadata(selection)
        fragments = [
            fragment
            for fragment in (
                record.school_year_label,
                record.semester,
                record.assessment_period_label,
            )
            if fragment
        ]
        return ' · '.join(fragments) or None

    def _build_overview_criteria_breakdown(
        self,
        *,
        resolved: _ResolvedResultRun,
        combined_criteria: list[CriterionScoreItem],
        student_criteria: list[CriterionScoreItem],
        department_head_criteria: list[CriterionScoreItem],
    ) -> AnalysisOverviewCriteriaBreakdown:
        template_mode = self._resolved_template_mode(resolved)
        combined_sections: list[AnalysisOverviewCriteriaSection] = []
        if template_mode == TemplateMode.SEPARATE.value:
            if student_criteria:
                combined_sections.append(
                    AnalysisOverviewCriteriaSection(
                        label='Student Evaluation',
                        evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
                        criteria=student_criteria,
                    )
                )
            if department_head_criteria:
                combined_sections.append(
                    AnalysisOverviewCriteriaSection(
                        label='Department Head Evaluation',
                        evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
                        criteria=department_head_criteria,
                    )
                )
        elif combined_criteria:
            combined_sections.append(
                AnalysisOverviewCriteriaSection(
                    label='Combined',
                    evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
                    criteria=combined_criteria,
                )
            )
        return AnalysisOverviewCriteriaBreakdown(
            template_mode=template_mode,
            combined_sections=combined_sections,
            student_sections=[
                AnalysisOverviewCriteriaSection(
                    label='Students',
                    evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
                    criteria=student_criteria,
                )
            ]
            if student_criteria
            else [],
            department_head_sections=[
                AnalysisOverviewCriteriaSection(
                    label='Department Head',
                    evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
                    criteria=department_head_criteria,
                )
            ]
            if department_head_criteria
            else [],
        )

    async def _build_overview_for_faculty_scope(
        self,
        *,
        scope: FacultyScopeMetadata | DepartmentScopeMetadata,
        university_id: int,
        timeframe_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        faculty_id: int,
        self_available: bool | None = None,
    ) -> FacultyOverviewResponse | DepartmentOverviewResponse:
        selection = await self._resolve_selection_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        if not selection.resolved_runs:
            if self_available is None and isinstance(scope, DepartmentScopeMetadata):
                self_available = False
            return self._overview_response(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=AnalysisOverviewSummary(),
                collections=AnalysisOverviewCollections(),
                self_available=self_available,
            )
        if self_available is None and isinstance(scope, DepartmentScopeMetadata):
            self_available = await self._self_available(
                university_id=university_id,
                timeframe_id=timeframe_id,
                source_kind=source_kind,
                school_year_label=school_year_label,
                semester=semester,
                assessment_period=assessment_period,
                faculty_id=faculty_id,
            )

        if selection.matched_run_count == 1:
            resolved = selection.anchor
            combined = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            faculty_bundle = self._find_faculty_bundle(aggregation=combined, faculty_id=faculty_id)
            if faculty_bundle is None:
                return self._overview_response(
                    scope=scope,
                    period=self._build_selection_period_metadata(selection),
                    warning=self._build_selection_warning_state(selection),
                    empty_state=AnalysisResultEmptyState(
                        is_empty=True,
                        reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                    ),
                    summary=AnalysisOverviewSummary(),
                    collections=AnalysisOverviewCollections(),
                    self_available=self_available,
                )

            student = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
            )
            department_head = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
            )
            criterion_titles = self._criterion_title_map_for_resolved(resolved)
            student_rows = await self._load_scope_qualitative_rows(
                run_id=resolved.run.id,
                faculty_ids=[faculty_id],
                evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
            )
            department_rows = await self._load_scope_qualitative_rows(
                run_id=resolved.run.id,
                faculty_ids=[faculty_id],
                evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
            )
            department_id = scope.department_id
            return self._overview_response(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
                summary=AnalysisOverviewSummary(
                    academic_term_label=self._academic_term_label_for_selection(selection),
                    respondents_count=await self._count_scope_responses(
                        run=resolved.run,
                        faculty_ids=[faculty_id],
                    ),
                    overall_score=self._faculty_overall_score(faculty_bundle),
                ),
                collections=AnalysisOverviewCollections(
                    comparison_chart=await self._build_faculty_comparison_chart(
                        aggregation=combined,
                        faculty_id=faculty_id,
                        department_id=department_id,
                        run=resolved.run,
                    ),
                    criteria_breakdown=self._build_overview_criteria_breakdown(
                        resolved=resolved,
                        combined_criteria=self._criterion_score_items(
                            faculty_bundle['quantitative'].criterion_averages,
                            criterion_titles=criterion_titles,
                        ),
                        student_criteria=self._criterion_score_items(
                            self._find_faculty_bundle(
                                aggregation=student,
                                faculty_id=faculty_id,
                            )['quantitative'].criterion_averages,
                            criterion_titles=criterion_titles,
                        )
                        if self._find_faculty_bundle(aggregation=student, faculty_id=faculty_id)
                        else [],
                        department_head_criteria=self._criterion_score_items(
                            self._find_faculty_bundle(
                                aggregation=department_head,
                                faculty_id=faculty_id,
                            )['quantitative'].criterion_averages,
                            criterion_titles=criterion_titles,
                        )
                        if self._find_faculty_bundle(
                            aggregation=department_head,
                            faculty_id=faculty_id,
                        )
                        else [],
                    ),
                    student_feedback=self._bucket_feedback(
                        student_rows,
                        current_user_id=faculty_id,
                    ),
                    department_head_remarks=self._remark_items(
                        department_rows,
                        current_user_id=faculty_id,
                    ),
                ),
                self_available=self_available,
            )

        criterion_titles = self._criterion_title_map_for_resolved(selection.anchor)
        overall_scores: list[tuple[float | None, int]] = []
        department_scores: list[tuple[float | None, int]] = []
        combined_criteria_maps: list[tuple[dict[str, float] | dict, int]] = []
        student_criteria_maps: list[tuple[dict[str, float] | dict, int]] = []
        department_criteria_maps: list[tuple[dict[str, float] | dict, int]] = []
        has_scope_result = False
        department_id = scope.department_id
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            combined = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            faculty_bundle = self._find_faculty_bundle(aggregation=combined, faculty_id=faculty_id)
            if faculty_bundle is None:
                continue
            has_scope_result = True
            response_count = await self._count_scope_responses(
                run=resolved.run,
                faculty_ids=[faculty_id],
            )
            overall_scores.append((self._faculty_overall_score(faculty_bundle), response_count))
            combined_criteria_maps.append(
                (faculty_bundle['quantitative'].criterion_averages, response_count)
            )
            student = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
            )
            student_bundle = self._find_faculty_bundle(aggregation=student, faculty_id=faculty_id)
            if student_bundle is not None:
                student_criteria_maps.append(
                    (student_bundle['quantitative'].criterion_averages, response_count)
                )
            department_head = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
            )
            department_bundle = self._find_faculty_bundle(
                aggregation=department_head,
                faculty_id=faculty_id,
            )
            if department_bundle is not None:
                department_criteria_maps.append(
                    (department_bundle['quantitative'].criterion_averages, response_count)
                )
            if resolved.run.timeframe.source_archive_id is not None:
                scoped_department_id = (
                    await self._historical_department_id_for_faculty(
                        run=resolved.run,
                        faculty_id=faculty_id,
                    )
                    or department_id
                )
            else:
                scoped_department_id = department_id
            if scoped_department_id is not None:
                department_result = self._find_department_result(
                    aggregation=combined,
                    department_id=int(scoped_department_id),
                )
                department_scores.append(
                    (
                        None
                        if department_result is None
                        else self._as_float(department_result.dept_overall_score),
                        response_count,
                    )
                )
        if not has_scope_result:
            return self._overview_response(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                ),
                summary=AnalysisOverviewSummary(),
                collections=AnalysisOverviewCollections(),
                self_available=self_available,
            )

        student_rows = await self._load_selection_scope_qualitative_rows(
            selection=selection,
            faculty_ids=[faculty_id],
            evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
        )
        department_rows = await self._load_selection_scope_qualitative_rows(
            selection=selection,
            faculty_ids=[faculty_id],
            evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
        )
        criteria_breakdown = self._build_overview_criteria_breakdown(
            resolved=selection.anchor,
            combined_criteria=(
                self._criterion_score_items(
                    self._weighted_average_map(combined_criteria_maps),
                    criterion_titles=criterion_titles,
                )
                if selection.detail_available
                else []
            ),
            student_criteria=(
                self._criterion_score_items(
                    self._weighted_average_map(student_criteria_maps),
                    criterion_titles=criterion_titles,
                )
                if selection.detail_available
                else []
            ),
            department_head_criteria=(
                self._criterion_score_items(
                    self._weighted_average_map(department_criteria_maps),
                    criterion_titles=criterion_titles,
                )
                if selection.detail_available
                else []
            ),
        )
        return self._overview_response(
            scope=scope,
            period=self._build_selection_period_metadata(selection),
            warning=self._build_selection_warning_state(selection),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisOverviewSummary(
                academic_term_label=self._academic_term_label_for_selection(selection),
                respondents_count=await self._selection_response_count(
                    selection=selection,
                    faculty_ids=[faculty_id],
                ),
                overall_score=self._weighted_score(overall_scores),
            ),
            collections=AnalysisOverviewCollections(
                comparison_chart=AnalysisDashboardComparison(
                    title='Your Score vs Department Average',
                    items=[
                        AnalysisDashboardComparisonItem(
                            label='Your Score',
                            overall_score=self._weighted_score(overall_scores),
                            highlighted=True,
                        ),
                        AnalysisDashboardComparisonItem(
                            label='Department Average',
                            overall_score=self._weighted_score(department_scores),
                            highlighted=False,
                        ),
                    ],
                    is_single_member_scope=False,
                ),
                criteria_breakdown=criteria_breakdown,
                student_feedback=self._bucket_feedback(
                    student_rows,
                    current_user_id=faculty_id,
                ),
                department_head_remarks=self._remark_items(
                    department_rows,
                    current_user_id=faculty_id,
                ),
            ),
            self_available=self_available,
        )

    async def _build_overview_for_department_scope(
        self,
        *,
        scope: DepartmentScopeMetadata | UniversityScopeMetadata,
        university_id: int,
        timeframe_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        department_id: int,
        available_departments: list[AnalysisDepartmentOption] | None = None,
        self_available: bool | None = None,
    ) -> DepartmentOverviewResponse | UniversityOverviewResponse:
        selection = await self._resolve_selection_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        if not selection.resolved_runs:
            return self._overview_response(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=AnalysisOverviewSummary(),
                collections=AnalysisOverviewCollections(),
                available_departments=available_departments,
                self_available=self_available,
            )
        if selection.matched_run_count == 1:
            resolved = selection.anchor
            combined = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            department_result = self._find_department_result(
                aggregation=combined,
                department_id=department_id,
            )
            if department_result is None or department_result.dept_overall_score is None:
                return self._overview_response(
                    scope=scope,
                    period=self._build_selection_period_metadata(selection),
                    warning=self._build_selection_warning_state(selection),
                    empty_state=AnalysisResultEmptyState(
                        is_empty=True,
                        reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                    ),
                    summary=AnalysisOverviewSummary(),
                    collections=AnalysisOverviewCollections(),
                    available_departments=available_departments,
                    self_available=self_available,
                )

            student = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
            )
            department_head = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
            )
            faculty_ids = await self._faculty_ids_for_department(
                department_id=department_id,
                run=resolved.run,
            )
            student_rows = await self._load_scope_qualitative_rows(
                run_id=resolved.run.id,
                faculty_ids=faculty_ids,
                evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
            )
            department_rows = await self._load_scope_qualitative_rows(
                run_id=resolved.run.id,
                faculty_ids=faculty_ids,
                evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
            )
            return self._overview_response(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
                summary=AnalysisOverviewSummary(
                    academic_term_label=self._academic_term_label_for_selection(selection),
                    respondents_count=await self._count_scope_responses(
                        run=resolved.run,
                        department_id=department_id,
                    ),
                    overall_score=self._as_float(department_result.dept_overall_score),
                ),
                collections=AnalysisOverviewCollections(
                    comparison_chart=AnalysisDashboardComparison(
                        title='Department vs University Average',
                        items=[
                            AnalysisDashboardComparisonItem(
                                label='Department',
                                overall_score=self._as_float(department_result.dept_overall_score),
                                highlighted=True,
                            ),
                            AnalysisDashboardComparisonItem(
                                label='University Average',
                                overall_score=self._as_float(
                                    combined.university_result.university_overall_score
                                ),
                                highlighted=False,
                            ),
                        ],
                    ),
                    criteria_breakdown=self._build_overview_criteria_breakdown(
                        resolved=resolved,
                        combined_criteria=self._criterion_score_items(
                            department_result.criterion_averages,
                            criterion_titles=self._criterion_title_map_for_resolved(resolved),
                        ),
                        student_criteria=self._criterion_score_items(
                            self._find_department_result(
                                aggregation=student,
                                department_id=department_id,
                            ).criterion_averages,
                            criterion_titles=self._criterion_title_map_for_resolved(resolved),
                        )
                        if self._find_department_result(
                            aggregation=student,
                            department_id=department_id,
                        )
                        else [],
                        department_head_criteria=self._criterion_score_items(
                            self._find_department_result(
                                aggregation=department_head,
                                department_id=department_id,
                            ).criterion_averages,
                            criterion_titles=self._criterion_title_map_for_resolved(resolved),
                        )
                        if self._find_department_result(
                            aggregation=department_head,
                            department_id=department_id,
                        )
                        else [],
                    ),
                    student_feedback=self._bucket_feedback(student_rows),
                    department_head_remarks=self._remark_items(department_rows),
                ),
                available_departments=available_departments,
                self_available=self_available,
            )

        criterion_titles = self._criterion_title_map_for_resolved(selection.anchor)
        overall_scores: list[tuple[float | None, int]] = []
        university_scores: list[tuple[float | None, int]] = []
        combined_maps: list[tuple[dict[str, float] | dict, int]] = []
        student_maps: list[tuple[dict[str, float] | dict, int]] = []
        department_maps: list[tuple[dict[str, float] | dict, int]] = []
        all_faculty_ids: set[int] = set()
        has_scope_result = False
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            combined = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            department_result = self._find_department_result(
                aggregation=combined,
                department_id=department_id,
            )
            if department_result is None or department_result.dept_overall_score is None:
                continue
            has_scope_result = True
            faculty_ids = await self._faculty_ids_for_department(
                department_id=department_id,
                run=resolved.run,
            )
            all_faculty_ids.update(faculty_ids)
            response_count = await self._count_scope_responses(
                run=resolved.run,
                department_id=department_id,
            )
            overall_scores.append(
                (self._as_float(department_result.dept_overall_score), response_count)
            )
            university_scores.append(
                (
                    self._as_float(combined.university_result.university_overall_score),
                    response_count,
                )
            )
            combined_maps.append((department_result.criterion_averages, response_count))
            student = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
            )
            student_result = self._find_department_result(
                aggregation=student,
                department_id=department_id,
            )
            if student_result is not None:
                student_maps.append((student_result.criterion_averages, response_count))
            department_head = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
            )
            department_head_result = self._find_department_result(
                aggregation=department_head,
                department_id=department_id,
            )
            if department_head_result is not None:
                department_maps.append((department_head_result.criterion_averages, response_count))
        if not has_scope_result:
            return self._overview_response(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                ),
                summary=AnalysisOverviewSummary(),
                collections=AnalysisOverviewCollections(),
                available_departments=available_departments,
                self_available=self_available,
            )

        student_rows = await self._load_selection_scope_qualitative_rows(
            selection=selection,
            faculty_ids=sorted(all_faculty_ids),
            evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
        )
        department_rows = await self._load_selection_scope_qualitative_rows(
            selection=selection,
            faculty_ids=sorted(all_faculty_ids),
            evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
        )
        return self._overview_response(
            scope=scope,
            period=self._build_selection_period_metadata(selection),
            warning=self._build_selection_warning_state(selection),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisOverviewSummary(
                academic_term_label=self._academic_term_label_for_selection(selection),
                respondents_count=await self._selection_response_count(
                    selection=selection,
                    department_id=department_id,
                ),
                overall_score=self._weighted_score(overall_scores),
            ),
            collections=AnalysisOverviewCollections(
                comparison_chart=AnalysisDashboardComparison(
                    title='Department vs University Average',
                    items=[
                        AnalysisDashboardComparisonItem(
                            label='Department',
                            overall_score=self._weighted_score(overall_scores),
                            highlighted=True,
                        ),
                        AnalysisDashboardComparisonItem(
                            label='University Average',
                            overall_score=self._weighted_score(university_scores),
                            highlighted=False,
                        ),
                    ],
                ),
                criteria_breakdown=self._build_overview_criteria_breakdown(
                    resolved=selection.anchor,
                    combined_criteria=(
                        self._criterion_score_items(
                            self._weighted_average_map(combined_maps),
                            criterion_titles=criterion_titles,
                        )
                        if selection.detail_available
                        else []
                    ),
                    student_criteria=(
                        self._criterion_score_items(
                            self._weighted_average_map(student_maps),
                            criterion_titles=criterion_titles,
                        )
                        if selection.detail_available
                        else []
                    ),
                    department_head_criteria=(
                        self._criterion_score_items(
                            self._weighted_average_map(department_maps),
                            criterion_titles=criterion_titles,
                        )
                        if selection.detail_available
                        else []
                    ),
                ),
                student_feedback=self._bucket_feedback(student_rows),
                department_head_remarks=self._remark_items(department_rows),
            ),
            available_departments=available_departments,
            self_available=self_available,
        )

    async def _build_overview_for_university_scope(
        self,
        *,
        scope: UniversityScopeMetadata,
        university_id: int,
        timeframe_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        available_departments: list[AnalysisDepartmentOption] | None = None,
    ) -> UniversityOverviewResponse:
        selection = await self._resolve_selection_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        if available_departments is None:
            available_departments = await self._available_departments_for_selection(
                university_id=university_id,
                selection=selection,
            )
        if not selection.resolved_runs:
            return self._overview_response(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=AnalysisOverviewSummary(),
                collections=AnalysisOverviewCollections(),
                available_departments=available_departments,
            )
        if selection.matched_run_count == 1:
            resolved = selection.anchor
            combined = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            if combined.university_result.university_overall_score is None:
                return self._overview_response(
                    scope=scope,
                    period=self._build_selection_period_metadata(selection),
                    warning=self._build_selection_warning_state(selection),
                    empty_state=AnalysisResultEmptyState(
                        is_empty=True,
                        reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                    ),
                    summary=AnalysisOverviewSummary(),
                    collections=AnalysisOverviewCollections(),
                    available_departments=available_departments,
                )

            student = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
            )
            department_head = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
            )
            qualitative_rows = await self._load_scope_qualitative_rows(run_id=resolved.run.id)
            return self._overview_response(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
                summary=AnalysisOverviewSummary(
                    academic_term_label=self._academic_term_label_for_selection(selection),
                    respondents_count=await self._count_scope_responses(run=resolved.run),
                    overall_score=self._as_float(
                        combined.university_result.university_overall_score
                    ),
                ),
                collections=AnalysisOverviewCollections(
                    comparison_chart=AnalysisDashboardComparison(
                        title='Major Department Scores',
                        items=await self._major_department_comparison_items(
                            run=resolved.run,
                            aggregation=combined,
                        ),
                    ),
                    criteria_breakdown=self._build_overview_criteria_breakdown(
                        resolved=resolved,
                        combined_criteria=self._criterion_score_items(
                            combined.university_result.criterion_averages,
                            criterion_titles=self._criterion_title_map_for_resolved(resolved),
                        ),
                        student_criteria=self._criterion_score_items(
                            student.university_result.criterion_averages,
                            criterion_titles=self._criterion_title_map_for_resolved(resolved),
                        ),
                        department_head_criteria=self._criterion_score_items(
                            department_head.university_result.criterion_averages,
                            criterion_titles=self._criterion_title_map_for_resolved(resolved),
                        ),
                    ),
                    feedback=self._bucket_feedback(qualitative_rows),
                ),
                available_departments=available_departments,
            )

        criterion_titles = self._criterion_title_map_for_resolved(selection.anchor)
        overall_scores: list[tuple[float | None, int]] = []
        combined_maps: list[tuple[dict[str, float] | dict, int]] = []
        student_maps: list[tuple[dict[str, float] | dict, int]] = []
        department_maps: list[tuple[dict[str, float] | dict, int]] = []
        has_scope_result = False
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            combined = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            if combined.university_result.university_overall_score is None:
                continue
            has_scope_result = True
            response_count = await self._count_scope_responses(run=resolved.run)
            overall_scores.append(
                (
                    self._as_float(combined.university_result.university_overall_score),
                    response_count,
                )
            )
            combined_maps.append((combined.university_result.criterion_averages, response_count))
            student = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
            )
            student_maps.append((student.university_result.criterion_averages, response_count))
            department_head = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
            )
            department_maps.append(
                (department_head.university_result.criterion_averages, response_count)
            )
        if not has_scope_result:
            return self._overview_response(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                ),
                summary=AnalysisOverviewSummary(),
                collections=AnalysisOverviewCollections(),
                available_departments=available_departments,
            )

        qualitative_rows = await self._load_selection_scope_qualitative_rows(selection=selection)
        merged_departments = await self._merged_university_department_items(
            selection=selection,
            preview_limit=None,
        )
        return self._overview_response(
            scope=scope,
            period=self._build_selection_period_metadata(selection),
            warning=self._build_selection_warning_state(selection),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisOverviewSummary(
                academic_term_label=self._academic_term_label_for_selection(selection),
                respondents_count=await self._selection_response_count(selection=selection),
                overall_score=self._weighted_score(overall_scores),
            ),
            collections=AnalysisOverviewCollections(
                comparison_chart=AnalysisDashboardComparison(
                    title='Department Scores',
                    items=[
                        AnalysisDashboardComparisonItem(
                            label=item.department_name,
                            overall_score=item.overall_score,
                            highlighted=False,
                        )
                        for item in merged_departments
                    ],
                ),
                criteria_breakdown=self._build_overview_criteria_breakdown(
                    resolved=selection.anchor,
                    combined_criteria=(
                        self._criterion_score_items(
                            self._weighted_average_map(combined_maps),
                            criterion_titles=criterion_titles,
                        )
                        if selection.detail_available
                        else []
                    ),
                    student_criteria=(
                        self._criterion_score_items(
                            self._weighted_average_map(student_maps),
                            criterion_titles=criterion_titles,
                        )
                        if selection.detail_available
                        else []
                    ),
                    department_head_criteria=(
                        self._criterion_score_items(
                            self._weighted_average_map(department_maps),
                            criterion_titles=criterion_titles,
                        )
                        if selection.detail_available
                        else []
                    ),
                ),
                feedback=self._bucket_feedback(qualitative_rows),
            ),
            available_departments=available_departments,
        )

    async def _subject_options_for_faculty_period(
        self,
        *,
        resolved: _ResolvedResultRun,
        faculty_id: int,
    ) -> list[AnalysisSubjectOption]:
        if resolved.run is not None and resolved.run.timeframe.source_archive_id is not None:
            subject_title_label = func.min(HistoricalEvaluationRecord.subject_title).label(
                'subject_title'
            )
            rows = (
                await self.session.execute(
                    select(
                        HistoricalEvaluationRecord.subject_id,
                        Subject.subject_name_abbreviated,
                        Subject.subject_full_name,
                        subject_title_label,
                    )
                    .outerjoin(Subject, Subject.id == HistoricalEvaluationRecord.subject_id)
                    .where(
                        HistoricalEvaluationRecord.archive_id
                        == resolved.run.timeframe.source_archive_id,
                        HistoricalEvaluationRecord.faculty_user_id == faculty_id,
                        HistoricalEvaluationRecord.subject_id.is_not(None),
                    )
                    .group_by(
                        HistoricalEvaluationRecord.subject_id,
                        Subject.subject_name_abbreviated,
                        Subject.subject_full_name,
                    )
                    .order_by(
                        Subject.subject_name_abbreviated.asc(),
                        subject_title_label.asc(),
                        HistoricalEvaluationRecord.subject_id.asc(),
                    )
                )
            ).all()
            return [
                AnalysisSubjectOption(
                    subject_id=int(subject_id),
                    subject_code=subject_code,
                    subject_name=subject_name
                    or subject_title
                    or subject_code
                    or f'Subject {subject_id}',
                )
                for subject_id, subject_code, subject_name, subject_title in rows
                if subject_id is not None
            ]

        rows = (
            await self.session.execute(
                select(
                    Subject.id,
                    Subject.subject_name_abbreviated,
                    Subject.subject_full_name,
                )
                .join(SubjectOffering, SubjectOffering.subject_id == Subject.id)
                .join(
                    EvaluationTask,
                    EvaluationTask.subject_offering_id == SubjectOffering.id,
                )
                .where(
                    EvaluationTask.period_id == resolved.run.period_id,
                    EvaluationTask.faculty_id == faculty_id,
                    EvaluationTask.subject_id == Subject.id,
                )
                .distinct()
                .order_by(Subject.subject_name_abbreviated.asc(), Subject.id.asc())
            )
        ).all()
        return [
            AnalysisSubjectOption(
                subject_id=int(subject_id),
                subject_code=subject_code,
                subject_name=subject_name or subject_code or f'Subject {subject_id}',
            )
            for subject_id, subject_code, subject_name in rows
        ]

    async def _load_template_quantitative_rows(
        self,
        *,
        run_id: int,
        faculty_ids: list[int] | None,
        evaluator_role: AnalysisEvaluatorRole,
        subject_id: int | None = None,
    ) -> list[
        EvaluationAnalysisQuantitativeAccumulator | EvaluationAnalysisSubjectQuantitativeAccumulator
    ]:
        if subject_id is not None and evaluator_role is AnalysisEvaluatorRole.STUDENT:
            stmt = select(EvaluationAnalysisSubjectQuantitativeAccumulator).where(
                EvaluationAnalysisSubjectQuantitativeAccumulator.run_id == run_id,
                EvaluationAnalysisSubjectQuantitativeAccumulator.evaluator_role == evaluator_role,
                EvaluationAnalysisSubjectQuantitativeAccumulator.subject_id == subject_id,
            )
            if faculty_ids is not None:
                if not faculty_ids:
                    return []
                stmt = stmt.where(
                    EvaluationAnalysisSubjectQuantitativeAccumulator.faculty_id.in_(faculty_ids)
                )
            return list((await self.session.execute(stmt)).scalars().all())

        stmt = select(EvaluationAnalysisQuantitativeAccumulator).where(
            EvaluationAnalysisQuantitativeAccumulator.run_id == run_id,
            EvaluationAnalysisQuantitativeAccumulator.evaluator_role == evaluator_role,
        )
        if faculty_ids is not None:
            if not faculty_ids:
                return []
            stmt = stmt.where(EvaluationAnalysisQuantitativeAccumulator.faculty_id.in_(faculty_ids))
        return list((await self.session.execute(stmt)).scalars().all())

    def _question_metric_map(
        self,
        rows: list[
            EvaluationAnalysisQuantitativeAccumulator
            | EvaluationAnalysisSubjectQuantitativeAccumulator
        ],
    ) -> dict[int, dict[str, float | int | None]]:
        totals: dict[int, dict[str, float | int | None]] = {}
        for row in rows:
            question_id = int(row.template_question_id)
            current = totals.setdefault(
                question_id,
                {
                    'weighted_sum': 0.0,
                    'response_count': 0,
                    'criterion_id': int(row.criterion_id) if row.criterion_id is not None else None,
                },
            )
            current['weighted_sum'] = float(current['weighted_sum']) + (
                float(row.question_average) * int(row.response_count)
            )
            current['response_count'] = int(current['response_count']) + int(row.response_count)
        metrics: dict[int, dict[str, float | int | None]] = {}
        for question_id, payload in totals.items():
            response_count = int(payload['response_count'])
            metrics[question_id] = {
                'average_score': (
                    float(payload['weighted_sum']) / response_count if response_count else None
                ),
                'response_count': response_count,
                'criterion_id': payload['criterion_id'],
            }
        return metrics

    def _qualitative_summary(
        self,
        rows: list[EvaluationAnalysisQualitativeResponse],
    ) -> tuple[float | None, list[SentimentDistributionItem], str | None]:
        qualitative_scores = [
            float(row.qualitative_score) for row in rows if row.qualitative_score is not None
        ]
        distribution = self._build_scope_sentiment_distribution(rows)
        dominant = None
        if distribution:
            top = max(distribution, key=lambda item: item.count)
            dominant = top.label if top.count > 0 else None
        return (
            mean(qualitative_scores) if qualitative_scores else None,
            distribution,
            dominant,
        )

    def _template_bindings(
        self,
        resolved: _ResolvedResultRun,
    ) -> dict[IntendedEvaluator, _ResultTemplateBinding]:
        if resolved.run is None:
            return {}
        if resolved.run.timeframe.source_archive_id is not None:
            archive = resolved.run.timeframe.source_archive
            if archive is None:
                return {}
            structure = load_historical_template_structure(archive)
            template_id = int(archive.template_id)
            template_name = archive.template_name_snapshot
            evaluator_role = historical_archive_evaluator_role(archive)
            return {
                IntendedEvaluator(evaluator_role.value): _ResultTemplateBinding(
                    template_id=template_id,
                    template_name=template_name,
                    likert_scale=(
                        LikertScale(structure.likert_scale)
                        if structure.likert_scale in {scale.value for scale in LikertScale}
                        else None
                    ),
                    questions=tuple(
                        {
                            'id': question.template_question_id,
                            'order_index': question.order_index,
                            'type': question.question_type,
                            'criterion_id': question.criterion_id,
                            'prompt': question.prompt,
                            'is_required': question.is_required,
                        }
                        for question in structure.questions
                    ),
                    criteria=tuple(
                        {
                            'id': criterion.criterion_id,
                            'order_index': criterion.order_index,
                            'title': criterion.title,
                            'description': criterion.description,
                            'weight_pct': criterion.weight_pct,
                        }
                        for criterion in structure.criteria
                    ),
                )
            }

        period = resolved.period
        if period is None:
            return {}
        return {
            assignment.evaluator_role: _ResultTemplateBinding(
                template_id=int(assignment.template_id),
                template_name=assignment.template.name,
                likert_scale=assignment.template.likert_scale,
                questions=tuple(self._template_payload_questions(assignment)),
                criteria=tuple(self._template_payload_criteria(assignment)),
            )
            for assignment in period.assignments
        }

    def _template_payload_questions(
        self,
        binding: EvaluationPeriodTemplate,
    ) -> list[dict[str, object]]:
        payload = (
            binding.template_version.payload
            if isinstance(binding.template_version.payload, dict)
            else {}
        )
        questions = payload.get('questions', [])
        if not isinstance(questions, list):
            return []
        return sorted(questions, key=lambda item: int(item.get('order_index', 0)))

    def _template_payload_criteria(
        self,
        binding: EvaluationPeriodTemplate,
    ) -> list[dict[str, object]]:
        payload = (
            binding.template_version.payload
            if isinstance(binding.template_version.payload, dict)
            else {}
        )
        criteria = payload.get('criteria', [])
        if not isinstance(criteria, list):
            return []
        return sorted(criteria, key=lambda item: int(item.get('order_index', 0)))

    def _build_template_section(
        self,
        *,
        binding: _ResultTemplateBinding,
        label: str,
        evaluator_source: AnalysisResultEvaluatorSource,
        quantitative_rows: list[
            EvaluationAnalysisQuantitativeAccumulator
            | EvaluationAnalysisSubjectQuantitativeAccumulator
        ],
        qualitative_rows: list[EvaluationAnalysisQualitativeResponse],
        context_label: AnalysisResultContextLabel,
    ) -> AnalysisTemplateDetailSection:
        question_metrics = self._question_metric_map(quantitative_rows)
        criteria: list[AnalysisTemplateCriterionMetric] = []
        payload_questions = list(binding.questions)
        payload_criteria = list(binding.criteria)
        for criterion in payload_criteria:
            criterion_id = int(criterion['id'])
            criterion_questions = [
                question
                for question in payload_questions
                if question.get('type') == QuestionType.LIKERT.value
                and int(question.get('criterion_id') or 0) == criterion_id
            ]
            question_items = [
                AnalysisTemplateQuestionMetric(
                    template_question_id=int(question['id']),
                    prompt=str(question.get('prompt') or ''),
                    question_type=str(question.get('type') or ''),
                    average_score=question_metrics.get(int(question['id']), {}).get(
                        'average_score'
                    ),
                    response_count=int(
                        question_metrics.get(int(question['id']), {}).get('response_count') or 0
                    ),
                )
                for question in criterion_questions
            ]
            averages = [
                question.average_score
                for question in question_items
                if question.average_score is not None
            ]
            criteria.append(
                AnalysisTemplateCriterionMetric(
                    criterion_id=criterion_id,
                    title=str(criterion.get('title') or ''),
                    description=criterion.get('description'),
                    weight_pct=self._as_float(criterion.get('weight_pct')),
                    average_score=mean(averages) if averages else None,
                    questions=question_items,
                )
            )

        text_items_by_question: dict[int, list[AnalysisTextResponseItem]] = defaultdict(list)
        score_by_question: dict[int, list[float]] = defaultdict(list)
        for row in qualitative_rows:
            item = self._build_text_response_item(row)
            if item is None or row.template_question_id is None:
                continue
            text_items_by_question[int(row.template_question_id)].append(item)
            if row.qualitative_score is not None:
                score_by_question[int(row.template_question_id)].append(
                    float(row.qualitative_score)
                )

        open_ended_questions = [
            AnalysisTemplateOpenEndedQuestion(
                template_question_id=int(question['id']),
                prompt=str(question.get('prompt') or ''),
                average_qualitative_score=(
                    mean(score_by_question.get(int(question['id']), []))
                    if score_by_question.get(int(question['id']), [])
                    else None
                ),
                response_count=len(text_items_by_question.get(int(question['id']), [])),
                sentiment_counts=self._sentiment_count_summary(
                    text_items_by_question.get(int(question['id']), [])
                ),
            )
            for question in payload_questions
            if question.get('type') == QuestionType.OPEN_ENDED.value
        ]
        return AnalysisTemplateDetailSection(
            label=label,
            evaluator_source=evaluator_source,
            template_id=int(binding.template_id),
            template_name=binding.template_name,
            scale_max=_LIKERT_SCALE_MAX.get(binding.likert_scale),
            context_label=context_label,
            criteria=criteria,
            open_ended_questions=open_ended_questions,
        )

    def _sentiment_count_summary(
        self,
        responses: list[AnalysisTextResponseItem],
    ) -> AnalysisSentimentCountSummary:
        return AnalysisSentimentCountSummary(
            positive=sum(1 for response in responses if response.sentiment_label == 'positive'),
            neutral=sum(1 for response in responses if response.sentiment_label == 'neutral'),
            negative=sum(1 for response in responses if response.sentiment_label == 'negative'),
        )

    def _build_template_open_ended_response_items(
        self,
        *,
        binding: _ResultTemplateBinding,
        label: str,
        qualitative_rows: list[EvaluationAnalysisQualitativeResponse],
        current_user_id: int | None = None,
    ) -> list[AnalysisOpenEndedResponseItem]:
        question_prompts = {
            int(question['id']): str(question.get('prompt') or '')
            for question in binding.questions
            if (
                question.get('type') == QuestionType.OPEN_ENDED.value
                and question.get('id') is not None
            )
        }
        items: list[AnalysisOpenEndedResponseItem] = []
        for row in qualitative_rows:
            if row.template_question_id is None:
                continue
            question_id = int(row.template_question_id)
            if question_id not in question_prompts:
                continue
            item = self._build_text_response_item(row, current_user_id=current_user_id)
            if item is None:
                continue
            payload = item.model_dump()
            payload['prompt'] = question_prompts[question_id]
            items.append(
                AnalysisOpenEndedResponseItem(
                    **payload,
                    section_label=label,
                )
            )
        return items

    def _filter_open_ended_response_items(
        self,
        *,
        items: list[AnalysisOpenEndedResponseItem],
        template_question_id: int | None,
        sentiment: str | None,
    ) -> list[AnalysisOpenEndedResponseItem]:
        filtered: list[AnalysisOpenEndedResponseItem] = []
        normalized_sentiment = (sentiment or '').strip()
        for item in items:
            if (
                template_question_id is not None
                and item.template_question_id != template_question_id
            ):
                continue
            if normalized_sentiment and item.sentiment_label != normalized_sentiment:
                continue
            filtered.append(item)
        return filtered

    def _faculty_quantitative_score(
        self,
        *,
        aggregation: AnalysisAggregationResult,
        faculty_id: int,
    ) -> float | None:
        bundle = self._find_faculty_bundle(aggregation=aggregation, faculty_id=faculty_id)
        return (
            None
            if bundle is None
            else self._as_float(bundle['quantitative'].quantitative_score_normalized)
        )

    def _department_quantitative_score(
        self,
        *,
        aggregation: AnalysisAggregationResult,
        faculty_ids: list[int],
    ) -> float | None:
        faculty_scores: list[float] = []
        faculty_map = {int(row.faculty_id): row for row in aggregation.faculty_quantitative_results}
        for faculty_id in faculty_ids:
            if faculty_id not in faculty_map:
                continue
            score = self._as_float(faculty_map[faculty_id].quantitative_score_normalized)
            if score is not None:
                faculty_scores.append(score)
        return mean(faculty_scores) if faculty_scores else None

    def _university_quantitative_score(
        self,
        *,
        aggregation: AnalysisAggregationResult,
    ) -> float | None:
        scores = [
            self._as_float(row.quantitative_score_normalized)
            for row in aggregation.faculty_quantitative_results
            if row.quantitative_score_normalized is not None
        ]
        filtered = [score for score in scores if score is not None]
        return mean(filtered) if filtered else None

    def _submission_role_filter(
        self,
        evaluator_source: AnalysisResultEvaluatorSource | None,
    ) -> IntendedEvaluator | None:
        if evaluator_source is AnalysisResultEvaluatorSource.STUDENT:
            return IntendedEvaluator.STUDENT
        if evaluator_source is AnalysisResultEvaluatorSource.DEPARTMENT_HEAD:
            return IntendedEvaluator.DEPARTMENT_HEAD
        return None

    async def _build_template_detail_for_faculty_scope(
        self,
        *,
        scope: FacultyScopeMetadata | DepartmentScopeMetadata,
        university_id: int,
        timeframe_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        faculty_id: int,
        evaluator_source: AnalysisResultEvaluatorSource,
        subject_id: int | None,
        self_available: bool | None = None,
    ) -> FacultyTemplateDetailResponse | DepartmentTemplateDetailResponse:
        selection = await self._resolve_selection_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        subject_options = await self._subject_options_for_faculty_selection(
            selection=selection,
            faculty_id=faculty_id,
        )
        subject_allowed = evaluator_source in (
            AnalysisResultEvaluatorSource.COMBINED,
            AnalysisResultEvaluatorSource.STUDENT,
        )
        selected_subject_id = subject_id if subject_allowed else None
        available_evaluator_sources = await self._available_evaluator_sources_for_selection(
            selection=selection,
            faculty_ids=[faculty_id],
            subject_id=selected_subject_id,
        )
        if not selection.resolved_runs:
            if self_available is None and isinstance(scope, DepartmentScopeMetadata):
                self_available = False
            return self._template_detail_response(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=evaluator_source,
                available_evaluator_sources=available_evaluator_sources,
                warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=AnalysisTemplateDetailSummary(),
                collections=AnalysisTemplateDetailCollections(),
                self_available=self_available,
                subject_options=subject_options,
                selected_subject_id=selected_subject_id,
            )

        if self_available is None and isinstance(scope, DepartmentScopeMetadata):
            self_available = await self._self_available(
                university_id=university_id,
                timeframe_id=timeframe_id,
                source_kind=source_kind,
                school_year_label=school_year_label,
                semester=semester,
                assessment_period=assessment_period,
                faculty_id=faculty_id,
            )

        source_rows = await self._load_selection_scope_qualitative_rows(
            selection=selection,
            faculty_ids=[faculty_id],
            evaluator_source=evaluator_source,
            subject_id=selected_subject_id,
        )
        qualitative_score, sentiment_distribution, dominant_sentiment = self._qualitative_summary(
            source_rows
        )

        overall_eval_scores: list[tuple[float | None, int]] = []
        overall_numerical_scores: list[tuple[float | None, int]] = []
        has_scope_result = False
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            source_aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=evaluator_source,
            )
            source_bundle = self._find_faculty_bundle(
                aggregation=source_aggregation,
                faculty_id=faculty_id,
            )
            if source_bundle is None:
                continue
            has_scope_result = True
            response_count = await self._count_scope_responses(
                run=resolved.run,
                faculty_ids=[faculty_id],
                evaluator_source=evaluator_source,
                subject_id=selected_subject_id,
            )
            overall_eval_scores.append((self._faculty_overall_score(source_bundle), response_count))
            numerical_score = self._faculty_quantitative_score(
                aggregation=source_aggregation,
                faculty_id=faculty_id,
            )
            if selected_subject_id is not None and evaluator_source in (
                AnalysisResultEvaluatorSource.COMBINED,
                AnalysisResultEvaluatorSource.STUDENT,
            ):
                combined_aggregation = (
                    source_aggregation
                    if evaluator_source is AnalysisResultEvaluatorSource.COMBINED
                    else await self._aggregate_for_source(
                        run=resolved.run,
                        evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
                    )
                )
                subject_result = next(
                    (
                        row
                        for row in combined_aggregation.subject_results
                        if int(row.faculty_id) == faculty_id
                        and int(row.subject_id) == selected_subject_id
                    ),
                    None,
                )
                if subject_result is not None:
                    subject_weight = await self._count_scope_responses(
                        run=resolved.run,
                        faculty_ids=[faculty_id],
                        evaluator_source=evaluator_source,
                        subject_id=selected_subject_id,
                    )
                    overall_numerical_scores.append(
                        (
                            self._as_float(subject_result.quantitative_score_normalized),
                            subject_weight,
                        )
                    )
                    continue
            overall_numerical_scores.append((numerical_score, response_count))

        if not has_scope_result:
            return self._template_detail_response(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=evaluator_source,
                available_evaluator_sources=available_evaluator_sources,
                warning=self._build_selection_warning_state(selection),
                empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                summary=AnalysisTemplateDetailSummary(),
                collections=AnalysisTemplateDetailCollections(),
                self_available=self_available,
                subject_options=subject_options,
                selected_subject_id=selected_subject_id,
            )

        sections: list[AnalysisTemplateDetailSection] = []
        context_label = (
            AnalysisResultContextLabel.SELECTED_SUBJECT
            if selected_subject_id is not None
            else AnalysisResultContextLabel.OVERALL
        )
        if selection.detail_available:
            bindings = self._template_bindings(selection.anchor)
            if self._resolved_template_mode(selection.anchor) == TemplateMode.SEPARATE.value:
                roles = (
                    (
                        AnalysisEvaluatorRole.STUDENT,
                        'Student Evaluation',
                        AnalysisResultEvaluatorSource.STUDENT,
                    ),
                    (
                        AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                        'Department Head Evaluation',
                        AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
                    ),
                )
                if evaluator_source is not AnalysisResultEvaluatorSource.COMBINED:
                    roles = tuple(role for role in roles if role[2] is evaluator_source)
                for role, label, role_source in roles:
                    binding = bindings.get(IntendedEvaluator(role.value))
                    if binding is None:
                        continue
                    quantitative_rows = await self._load_selection_template_quantitative_rows(
                        selection=selection,
                        faculty_ids=[faculty_id],
                        evaluator_role=role,
                        subject_id=selected_subject_id
                        if role is AnalysisEvaluatorRole.STUDENT
                        else None,
                    )
                    qualitative_rows = await self._load_selection_scope_qualitative_rows(
                        selection=selection,
                        faculty_ids=[faculty_id],
                        evaluator_source=role_source,
                        subject_id=selected_subject_id
                        if role_source is AnalysisResultEvaluatorSource.STUDENT
                        else None,
                    )
                    sections.append(
                        self._build_template_section(
                            binding=binding,
                            label=label,
                            evaluator_source=role_source,
                            quantitative_rows=quantitative_rows,
                            qualitative_rows=qualitative_rows,
                            context_label=(
                                context_label
                                if role is AnalysisEvaluatorRole.STUDENT
                                else AnalysisResultContextLabel.OVERALL
                            ),
                        )
                    )
            else:
                binding = bindings.get(IntendedEvaluator.STUDENT) or bindings.get(
                    IntendedEvaluator.DEPARTMENT_HEAD
                )
                if binding is not None:
                    student_rows = await self._load_selection_template_quantitative_rows(
                        selection=selection,
                        faculty_ids=[faculty_id],
                        evaluator_role=AnalysisEvaluatorRole.STUDENT,
                        subject_id=selected_subject_id,
                    )
                    department_rows = await self._load_selection_template_quantitative_rows(
                        selection=selection,
                        faculty_ids=[faculty_id],
                        evaluator_role=AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                    )
                    if evaluator_source is AnalysisResultEvaluatorSource.STUDENT:
                        quantitative_rows = student_rows
                        qualitative_rows = await self._load_selection_scope_qualitative_rows(
                            selection=selection,
                            faculty_ids=[faculty_id],
                            evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
                            subject_id=selected_subject_id,
                        )
                    elif evaluator_source is AnalysisResultEvaluatorSource.DEPARTMENT_HEAD:
                        quantitative_rows = department_rows
                        qualitative_rows = await self._load_selection_scope_qualitative_rows(
                            selection=selection,
                            faculty_ids=[faculty_id],
                            evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
                        )
                    else:
                        quantitative_rows = student_rows + department_rows
                        qualitative_rows = await self._load_selection_scope_qualitative_rows(
                            selection=selection,
                            faculty_ids=[faculty_id],
                            subject_id=selected_subject_id,
                        )
                    sections.append(
                        self._build_template_section(
                            binding=binding,
                            label='Combined',
                            evaluator_source=evaluator_source,
                            quantitative_rows=quantitative_rows,
                            qualitative_rows=qualitative_rows,
                            context_label=context_label,
                        )
                    )

        return self._template_detail_response(
            scope=scope,
            period=self._build_selection_period_metadata(selection),
            evaluator_source=evaluator_source,
            available_evaluator_sources=available_evaluator_sources,
            warning=self._build_selection_warning_state(selection),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisTemplateDetailSummary(
                template_mode=self._resolved_template_mode(selection.anchor),
                respondents_count=await self._selection_response_count(
                    selection=selection,
                    faculty_ids=[faculty_id],
                    evaluator_source=evaluator_source,
                    subject_id=selected_subject_id,
                ),
                numerical_weight=float(NUMERICAL_SCORE_WEIGHT),
                qualitative_weight=float(QUALITATIVE_SCORE_WEIGHT),
                overall_numerical_score=self._weighted_score(overall_numerical_scores),
                overall_numerical_score_context=context_label,
                qualitative_score=qualitative_score,
                qualitative_score_context=AnalysisResultContextLabel.OVERALL,
                dominant_sentiment=dominant_sentiment,
                sentiment_distribution=sentiment_distribution,
                overall_evaluation_score=self._weighted_score(overall_eval_scores),
                overall_evaluation_score_context=AnalysisResultContextLabel.OVERALL,
            ),
            collections=AnalysisTemplateDetailCollections(sections=sections),
            self_available=self_available,
            subject_options=subject_options,
            selected_subject_id=selected_subject_id,
        )

    async def _build_template_detail_for_department_scope(
        self,
        *,
        scope: DepartmentScopeMetadata | UniversityScopeMetadata,
        university_id: int,
        timeframe_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        department_id: int,
        evaluator_source: AnalysisResultEvaluatorSource,
        available_departments: list[AnalysisDepartmentOption] | None = None,
        self_available: bool | None = None,
    ) -> DepartmentTemplateDetailResponse | UniversityTemplateDetailResponse:
        selection = await self._resolve_selection_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        if available_departments is None:
            available_departments = await self._available_departments_for_selection(
                university_id=university_id,
                selection=selection,
            )
        available_evaluator_sources = await self._available_evaluator_sources_for_selection(
            selection=selection,
            department_id=department_id,
        )
        if not selection.resolved_runs:
            return self._template_detail_response(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=evaluator_source,
                available_evaluator_sources=available_evaluator_sources,
                warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=AnalysisTemplateDetailSummary(),
                collections=AnalysisTemplateDetailCollections(),
                available_departments=available_departments,
                self_available=self_available,
            )
        overall_eval_scores: list[tuple[float | None, int]] = []
        overall_numerical_scores: list[tuple[float | None, int]] = []
        all_faculty_ids: set[int] = set()
        has_scope_result = False
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=evaluator_source,
            )
            department_result = self._find_department_result(
                aggregation=aggregation,
                department_id=department_id,
            )
            if department_result is None or department_result.dept_overall_score is None:
                continue
            has_scope_result = True
            faculty_ids = await self._faculty_ids_for_department(
                department_id=department_id,
                run=resolved.run,
            )
            all_faculty_ids.update(faculty_ids)
            response_count = await self._count_scope_responses(
                run=resolved.run,
                department_id=department_id,
                evaluator_source=evaluator_source,
            )
            overall_eval_scores.append(
                (self._as_float(department_result.dept_overall_score), response_count)
            )
            overall_numerical_scores.append(
                (
                    self._department_quantitative_score(
                        aggregation=aggregation,
                        faculty_ids=faculty_ids,
                    ),
                    response_count,
                )
            )
        if not has_scope_result:
            return self._template_detail_response(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=evaluator_source,
                available_evaluator_sources=available_evaluator_sources,
                warning=self._build_selection_warning_state(selection),
                empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                summary=AnalysisTemplateDetailSummary(),
                collections=AnalysisTemplateDetailCollections(),
                available_departments=available_departments,
                self_available=self_available,
            )

        faculty_ids = sorted(all_faculty_ids)
        sections: list[AnalysisTemplateDetailSection] = []
        if selection.detail_available:
            bindings = self._template_bindings(selection.anchor)
            roles = (
                (
                    AnalysisEvaluatorRole.STUDENT,
                    'Student Evaluation',
                    AnalysisResultEvaluatorSource.STUDENT,
                ),
                (
                    AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                    'Department Head Evaluation',
                    AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
                ),
            )
            if self._resolved_template_mode(selection.anchor) == TemplateMode.SHARED.value:
                roles = ((AnalysisEvaluatorRole.STUDENT, 'Combined', evaluator_source),)
            elif evaluator_source is not AnalysisResultEvaluatorSource.COMBINED:
                roles = tuple(role for role in roles if role[2] is evaluator_source)
            for role, label, role_source in roles:
                binding = bindings.get(IntendedEvaluator(role.value))
                if binding is None:
                    continue
                if (
                    self._resolved_template_mode(selection.anchor) == TemplateMode.SHARED.value
                    and evaluator_source is AnalysisResultEvaluatorSource.COMBINED
                ):
                    quantitative_rows = await self._load_selection_template_quantitative_rows(
                        selection=selection,
                        faculty_ids=faculty_ids,
                        evaluator_role=AnalysisEvaluatorRole.STUDENT,
                    ) + await self._load_selection_template_quantitative_rows(
                        selection=selection,
                        faculty_ids=faculty_ids,
                        evaluator_role=AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                    )
                    qualitative_rows = await self._load_selection_scope_qualitative_rows(
                        selection=selection,
                        faculty_ids=faculty_ids,
                    )
                else:
                    quantitative_rows = await self._load_selection_template_quantitative_rows(
                        selection=selection,
                        faculty_ids=faculty_ids,
                        evaluator_role=role,
                    )
                    qualitative_rows = await self._load_selection_scope_qualitative_rows(
                        selection=selection,
                        faculty_ids=faculty_ids,
                        evaluator_source=role_source,
                    )
                sections.append(
                    self._build_template_section(
                        binding=binding,
                        label=label,
                        evaluator_source=role_source,
                        quantitative_rows=quantitative_rows,
                        qualitative_rows=qualitative_rows,
                        context_label=AnalysisResultContextLabel.OVERALL,
                    )
                )

        qualitative_rows = await self._load_selection_scope_qualitative_rows(
            selection=selection,
            faculty_ids=faculty_ids,
            evaluator_source=evaluator_source,
        )
        qualitative_score, sentiment_distribution, dominant_sentiment = self._qualitative_summary(
            qualitative_rows
        )
        return self._template_detail_response(
            scope=scope,
            period=self._build_selection_period_metadata(selection),
            evaluator_source=evaluator_source,
            available_evaluator_sources=available_evaluator_sources,
            warning=self._build_selection_warning_state(selection),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisTemplateDetailSummary(
                template_mode=self._resolved_template_mode(selection.anchor),
                respondents_count=await self._selection_response_count(
                    selection=selection,
                    department_id=department_id,
                    evaluator_source=evaluator_source,
                ),
                numerical_weight=float(NUMERICAL_SCORE_WEIGHT),
                qualitative_weight=float(QUALITATIVE_SCORE_WEIGHT),
                overall_numerical_score=self._weighted_score(overall_numerical_scores),
                qualitative_score=qualitative_score,
                dominant_sentiment=dominant_sentiment,
                sentiment_distribution=sentiment_distribution,
                overall_evaluation_score=self._weighted_score(overall_eval_scores),
            ),
            collections=AnalysisTemplateDetailCollections(sections=sections),
            available_departments=available_departments,
            self_available=self_available,
        )

    async def _build_template_detail_for_university_scope(
        self,
        *,
        scope: UniversityScopeMetadata,
        university_id: int,
        timeframe_id: int | None,
        source_kind: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        evaluator_source: AnalysisResultEvaluatorSource,
        available_departments: list[AnalysisDepartmentOption] | None = None,
    ) -> UniversityTemplateDetailResponse:
        selection = await self._resolve_selection_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
        )
        if available_departments is None:
            available_departments = await self._available_departments_for_selection(
                university_id=university_id,
                selection=selection,
            )
        available_evaluator_sources = [AnalysisResultEvaluatorSource.COMBINED]
        if not selection.resolved_runs:
            return self._template_detail_response(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=evaluator_source,
                available_evaluator_sources=available_evaluator_sources,
                warning=self._build_selection_warning_state(selection),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=AnalysisTemplateDetailSummary(),
                collections=AnalysisTemplateDetailCollections(),
                available_departments=available_departments,
            )
        overall_eval_scores: list[tuple[float | None, int]] = []
        overall_numerical_scores: list[tuple[float | None, int]] = []
        has_scope_result = False
        for resolved in selection.resolved_runs:
            if resolved.run is None:
                continue
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=evaluator_source,
            )
            if aggregation.university_result.university_overall_score is None:
                continue
            has_scope_result = True
            response_count = await self._count_scope_responses(
                run=resolved.run,
                evaluator_source=evaluator_source,
            )
            overall_eval_scores.append(
                (
                    self._as_float(aggregation.university_result.university_overall_score),
                    response_count,
                )
            )
            overall_numerical_scores.append(
                (
                    self._university_quantitative_score(aggregation=aggregation),
                    response_count,
                )
            )
        if not has_scope_result:
            return self._template_detail_response(
                scope=scope,
                period=self._build_selection_period_metadata(selection),
                evaluator_source=evaluator_source,
                available_evaluator_sources=available_evaluator_sources,
                warning=self._build_selection_warning_state(selection),
                empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                summary=AnalysisTemplateDetailSummary(),
                collections=AnalysisTemplateDetailCollections(),
                available_departments=available_departments,
            )

        sections: list[AnalysisTemplateDetailSection] = []
        if selection.detail_available:
            bindings = self._template_bindings(selection.anchor)
            if self._resolved_template_mode(selection.anchor) == TemplateMode.SEPARATE.value:
                role_specs = (
                    (
                        AnalysisEvaluatorRole.STUDENT,
                        'Student Evaluation',
                        AnalysisResultEvaluatorSource.STUDENT,
                    ),
                    (
                        AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                        'Department Head Evaluation',
                        AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
                    ),
                )
            else:
                role_specs = (
                    (
                        AnalysisEvaluatorRole.STUDENT,
                        'Combined',
                        AnalysisResultEvaluatorSource.COMBINED,
                    ),
                )
            for role, label, role_source in role_specs:
                binding = bindings.get(IntendedEvaluator(role.value))
                if binding is None:
                    continue
                if self._resolved_template_mode(selection.anchor) == TemplateMode.SHARED.value:
                    quantitative_rows = await self._load_selection_template_quantitative_rows(
                        selection=selection,
                        faculty_ids=None,
                        evaluator_role=AnalysisEvaluatorRole.STUDENT,
                    ) + await self._load_selection_template_quantitative_rows(
                        selection=selection,
                        faculty_ids=None,
                        evaluator_role=AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                    )
                    qualitative_rows = await self._load_selection_scope_qualitative_rows(
                        selection=selection
                    )
                else:
                    quantitative_rows = await self._load_selection_template_quantitative_rows(
                        selection=selection,
                        faculty_ids=None,
                        evaluator_role=role,
                    )
                    qualitative_rows = await self._load_selection_scope_qualitative_rows(
                        selection=selection,
                        evaluator_source=role_source,
                    )
                sections.append(
                    self._build_template_section(
                        binding=binding,
                        label=label,
                        evaluator_source=role_source,
                        quantitative_rows=quantitative_rows,
                        qualitative_rows=qualitative_rows,
                        context_label=AnalysisResultContextLabel.OVERALL,
                    )
                )

        qualitative_rows = await self._load_selection_scope_qualitative_rows(
            selection=selection,
            evaluator_source=evaluator_source,
        )
        qualitative_score, sentiment_distribution, dominant_sentiment = self._qualitative_summary(
            qualitative_rows
        )
        return self._template_detail_response(
            scope=scope,
            period=self._build_selection_period_metadata(selection),
            evaluator_source=evaluator_source,
            available_evaluator_sources=available_evaluator_sources,
            warning=self._build_selection_warning_state(selection),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisTemplateDetailSummary(
                template_mode=self._resolved_template_mode(selection.anchor),
                respondents_count=await self._selection_response_count(
                    selection=selection,
                    evaluator_source=evaluator_source,
                ),
                numerical_weight=float(NUMERICAL_SCORE_WEIGHT),
                qualitative_weight=float(QUALITATIVE_SCORE_WEIGHT),
                overall_numerical_score=self._weighted_score(overall_numerical_scores),
                qualitative_score=qualitative_score,
                dominant_sentiment=dominant_sentiment,
                sentiment_distribution=sentiment_distribution,
                overall_evaluation_score=self._weighted_score(overall_eval_scores),
            ),
            collections=AnalysisTemplateDetailCollections(sections=sections),
            available_departments=available_departments,
        )

    async def _aggregate_for_source(
        self,
        *,
        run: EvaluationAnalysisRun,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> AnalysisAggregationResult:
        cache_key = (int(run.id), evaluator_source)
        cached = self._aggregate_cache.get(cache_key)
        if cached is not None:
            return cached
        aggregation = await self._aggregation_helper().aggregate_run_for_evaluator_source(
            run=run,
            evaluator_role_filter=self._evaluator_role_filter(evaluator_source),
        )
        self._aggregate_cache[cache_key] = aggregation
        return aggregation

    async def _build_faculty_scope(self, *, user: User) -> FacultyScopeMetadata:
        department_name = None
        if user.department_id is not None:
            department_name = await self.session.scalar(
                select(Department.name).where(Department.id == user.department_id)
            )
        return FacultyScopeMetadata(
            faculty_id=user.id,
            faculty_name=self._display_name(user),
            department_id=user.department_id,
            department_name=department_name,
        )

    async def _build_department_scope(self, *, user: User) -> DepartmentScopeMetadata:
        department_name = await self.session.scalar(
            select(Department.name).where(Department.id == user.department_id)
        )
        return DepartmentScopeMetadata(
            department_id=int(user.department_id),
            department_name=department_name or f'Department {user.department_id}',
        )

    async def _subject_map(self, subject_ids: list[int]) -> dict[int, dict[str, str | None]]:
        if not subject_ids:
            return {}
        rows = (
            await self.session.execute(
                select(
                    Subject.id,
                    Subject.subject_name_abbreviated,
                    Subject.subject_full_name,
                ).where(Subject.id.in_(subject_ids))
            )
        ).all()
        return {int(subject_id): {'code': code, 'name': name} for subject_id, code, name in rows}

    async def _faculty_user_map(
        self,
        faculty_ids: list[int],
    ) -> dict[int, dict[str, int | None | str]]:
        if not faculty_ids:
            return {}
        cache_key = tuple(sorted(int(faculty_id) for faculty_id in faculty_ids))
        cached = self._faculty_user_map_cache.get(cache_key)
        if cached is not None:
            return dict(cached)
        rows = (
            await self.session.execute(
                select(
                    User.id,
                    User.first_name,
                    User.last_name,
                    User.department_id,
                ).where(User.id.in_(faculty_ids))
            )
        ).all()
        result = {
            int(user_id): {
                'faculty_name': f'{first_name} {last_name}'.strip(),
                'department_id': int(department_id) if department_id is not None else None,
            }
            for user_id, first_name, last_name, department_id in rows
        }
        self._faculty_user_map_cache[cache_key] = result
        return dict(result)

    async def _department_name_map(self, department_ids: list[int]) -> dict[int, str]:
        if not department_ids:
            return {}
        rows = (
            await self.session.execute(
                select(Department.id, Department.name).where(Department.id.in_(department_ids))
            )
        ).all()
        return {int(department_id): department_name for department_id, department_name in rows}

    async def _department_faculty_items(
        self,
        *,
        aggregation: AnalysisAggregationResult,
        department_id: int,
        preview_limit: int | None,
        run: EvaluationAnalysisRun | None = None,
    ) -> list[DepartmentFacultyResultItem]:
        scoped_faculty_ids = set(
            await self._faculty_ids_for_department(department_id=department_id, run=run)
        )
        if not scoped_faculty_ids:
            return []
        faculty_map = await self._faculty_user_map(sorted(scoped_faculty_ids))
        quantitative_map = {
            int(row.faculty_id): row for row in aggregation.faculty_quantitative_results
        }
        qualitative_map = {
            int(row.faculty_id): row for row in aggregation.faculty_qualitative_results
        }
        items: list[DepartmentFacultyResultItem] = []
        for composite in aggregation.faculty_composite_results:
            faculty_id = int(composite.faculty_id)
            if faculty_id not in scoped_faculty_ids:
                continue
            faculty_meta = faculty_map.get(faculty_id)
            quantitative = quantitative_map[faculty_id]
            qualitative = qualitative_map[faculty_id]
            items.append(
                DepartmentFacultyResultItem(
                    faculty_id=faculty_id,
                    faculty_name=(
                        str(faculty_meta['faculty_name'])
                        if faculty_meta is not None
                        else f'Faculty {faculty_id}'
                    ),
                    overall_score=self._as_float(composite.overall_score),
                    quantitative_score_normalized=self._as_float(
                        quantitative.quantitative_score_normalized
                    ),
                    qualitative_score=self._as_float(qualitative.qualitative_score),
                    dominant_sentiment=qualitative.dominant_sentiment,
                    score_composition=composite.score_composition,
                    low_confidence_response_count=qualitative.low_confidence_response_count,
                    partial_fallback=composite.partial_fallback,
                )
            )
        items.sort(
            key=lambda item: (
                item.overall_score is None,
                -(item.overall_score or 0.0),
                item.faculty_name.lower(),
            )
        )
        if preview_limit is not None:
            return items[:preview_limit]
        return items

    async def _major_department_comparison_items(
        self,
        *,
        run: EvaluationAnalysisRun,
        aggregation: AnalysisAggregationResult,
    ) -> list[AnalysisDashboardComparisonItem]:
        score_by_faculty = {
            int(row.faculty_id): self._as_float(row.overall_score)
            for row in aggregation.faculty_composite_results
            if row.overall_score is not None
        }
        score_by_faculty = {
            faculty_id: score for faculty_id, score in score_by_faculty.items() if score is not None
        }
        if not score_by_faculty:
            return []

        grouped_scores: dict[str, list[float]] = defaultdict(list)
        if run.timeframe.source_archive_id is not None:
            historical_rows = (
                await self.session.execute(
                    select(
                        HistoricalEvaluationRecord.faculty_user_id,
                        HistoricalEvaluationRecord.resolved_major_department_label,
                    )
                    .where(
                        HistoricalEvaluationRecord.archive_id == run.timeframe.source_archive_id,
                        HistoricalEvaluationRecord.faculty_user_id.is_not(None),
                        HistoricalEvaluationRecord.resolved_major_department_label.is_not(None),
                    )
                    .distinct()
                )
            ).all()
            labels_by_faculty: dict[int, set[str]] = defaultdict(set)
            for faculty_id, major_label in historical_rows:
                if faculty_id is None:
                    continue
                normalized_label = str(major_label or '').strip()
                if not normalized_label:
                    continue
                labels_by_faculty[int(faculty_id)].add(normalized_label)
            for faculty_id, labels in labels_by_faculty.items():
                score = score_by_faculty.get(faculty_id)
                if score is None or len(labels) != 1:
                    continue
                grouped_scores[next(iter(labels))].append(score)
        else:
            faculty_rows = (
                await self.session.execute(
                    select(User.id, MajorDepartment.name)
                    .join(Department, Department.id == User.department_id)
                    .join(
                        MajorDepartment,
                        MajorDepartment.id == Department.major_department_id,
                    )
                    .where(User.id.in_(sorted(score_by_faculty)))
                )
            ).all()
            for faculty_id, major_name in faculty_rows:
                score = score_by_faculty.get(int(faculty_id))
                normalized_label = str(major_name or '').strip()
                if score is None or not normalized_label:
                    continue
                grouped_scores[normalized_label].append(score)

        items = [
            AnalysisDashboardComparisonItem(
                label=label,
                overall_score=mean(scores),
                highlighted=False,
            )
            for label, scores in grouped_scores.items()
            if scores
        ]
        items.sort(
            key=lambda item: (
                item.overall_score is None,
                -(item.overall_score or 0.0),
                item.label.lower(),
            )
        )
        return items

    async def _university_department_items(
        self,
        *,
        aggregation: AnalysisAggregationResult,
        preview_limit: int | None,
    ) -> list[UniversityDepartmentResultItem]:
        department_ids = [int(row.department_id) for row in aggregation.department_results]
        department_names = await self._department_name_map(department_ids)
        items = [
            UniversityDepartmentResultItem(
                department_id=int(row.department_id),
                department_name=department_names.get(
                    int(row.department_id), f'Department {row.department_id}'
                ),
                overall_score=self._as_float(row.dept_overall_score),
                faculty_evaluated_count=row.faculty_evaluated_count,
                faculty_total_count=row.faculty_total_count,
                dominant_sentiment=row.dominant_sentiment,
                score_composition=row.score_composition,
            )
            for row in aggregation.department_results
            if row.dept_overall_score is not None
        ]
        items.sort(
            key=lambda item: (
                item.overall_score is None,
                -(item.overall_score or 0.0),
                item.department_name.lower(),
            )
        )
        if preview_limit is not None:
            return items[:preview_limit]
        return items

    async def _load_qualitative_rows_for_scope(
        self,
        *,
        run_id: int,
        faculty_id: int,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> list[EvaluationAnalysisQualitativeResponse]:
        stmt = (
            select(EvaluationAnalysisQualitativeResponse)
            .options(
                selectinload(EvaluationAnalysisQualitativeResponse.keyphrases),
                selectinload(EvaluationAnalysisQualitativeResponse.submission),
                selectinload(EvaluationAnalysisQualitativeResponse.submission_item),
            )
            .where(
                EvaluationAnalysisQualitativeResponse.run_id == run_id,
                EvaluationAnalysisQualitativeResponse.faculty_id == faculty_id,
            )
            .order_by(EvaluationAnalysisQualitativeResponse.id.asc())
        )
        evaluator_role_filter = self._evaluator_role_filter(evaluator_source)
        if evaluator_role_filter is not None:
            stmt = stmt.where(
                EvaluationAnalysisQualitativeResponse.evaluator_role == evaluator_role_filter
            )
        return list((await self.session.execute(stmt)).scalars().all())

    def _criterion_title_map(self, period: EvaluationPeriod | None) -> dict[int, str]:
        if period is None:
            return {}
        title_map: dict[int, str] = {}
        for assignment in getattr(period, 'assignments', []) or []:
            template = getattr(assignment, 'template', None)
            if template is None:
                continue
            for criterion in getattr(template, 'criteria', []) or []:
                title_map[int(criterion.id)] = criterion.title
        return title_map

    def _criterion_title_map_for_resolved(self, resolved: _ResolvedResultRun) -> dict[int, str]:
        if resolved.run is not None and resolved.run.timeframe.source_archive_id is not None:
            archive = resolved.run.timeframe.source_archive
            if archive is None:
                return {}
            structure = load_historical_template_structure(archive)
            return {criterion.criterion_id: criterion.title for criterion in structure.criteria}
        return self._criterion_title_map(resolved.period)

    def _find_faculty_bundle(
        self,
        *,
        aggregation: AnalysisAggregationResult,
        faculty_id: int,
    ) -> dict[str, object] | None:
        quantitative_map = {
            int(row.faculty_id): row for row in aggregation.faculty_quantitative_results
        }
        qualitative_map = {
            int(row.faculty_id): row for row in aggregation.faculty_qualitative_results
        }
        composite_map = {int(row.faculty_id): row for row in aggregation.faculty_composite_results}
        if faculty_id not in composite_map:
            return None
        return {
            'quantitative': quantitative_map[faculty_id],
            'qualitative': qualitative_map[faculty_id],
            'composite': composite_map[faculty_id],
        }

    def _criterion_score_items(
        self,
        criterion_averages: dict[str, float] | dict,
        *,
        criterion_titles: dict[int, str],
    ) -> list[CriterionScoreItem]:
        items: list[CriterionScoreItem] = []
        for criterion_id_raw, average_score in sorted(
            criterion_averages.items(),
            key=lambda item: int(item[0]),
        ):
            criterion_id = int(criterion_id_raw)
            items.append(
                CriterionScoreItem(
                    criterion_id=criterion_id,
                    criterion_title=criterion_titles.get(criterion_id),
                    average_score=float(average_score),
                )
            )
        return items

    def _sentiment_distribution_items(
        self,
        distribution_summary: dict[str, object],
    ) -> list[SentimentDistributionItem]:
        items: list[SentimentDistributionItem] = []
        for label in ('positive', 'neutral', 'negative'):
            payload = distribution_summary.get(label, {})
            items.append(
                SentimentDistributionItem(
                    label=label,
                    count=int(payload.get('count', 0)),
                    percentage=float(payload.get('percentage', 0.0)),
                )
            )
        return items

    def _keyword_summary_items(
        self,
        keyword_summary: list[dict[str, object]],
    ) -> list[KeywordSummaryItem]:
        return [
            KeywordSummaryItem(
                normalized_keyphrase=str(item.get('normalized_keyphrase') or ''),
                frequency=int(item.get('frequency') or 0),
                sentiment_label=item.get('sentiment_label'),
            )
            for item in keyword_summary
            if not is_low_signal_keyphrase(item.get('normalized_keyphrase'))
        ]

    def _build_period_metadata(
        self,
        *,
        resolved: _ResolvedResultRun,
    ) -> AnalysisResultPeriodMetadata:
        period_label, school_year_label, semester = self._resolved_timeframe_labels(resolved)
        return AnalysisResultPeriodMetadata(
            timeframe_id=int(resolved.run.timeframe_id) if resolved.run is not None else None,
            period_id=int(resolved.period.id) if resolved.period is not None else None,
            run_id=int(resolved.run.id) if resolved.run is not None else None,
            period_label=period_label if resolved.run is not None else None,
            school_year_label=school_year_label or None,
            semester=semester or None,
            assessment_period=self._resolved_assessment_period(resolved),
            run_status=resolved.run.status if resolved.run is not None else None,
            source_kind=resolved.run.timeframe.source_kind if resolved.run is not None else None,
            selection_kind=AnalysisResultSelectionKind.SINGLE_RUN,
            matched_run_count=1 if resolved.run is not None else 0,
            detail_available=True,
        )

    def _selection_run_status(
        self,
        selection: _ResolvedResultSelection,
    ) -> AnalysisRunStatus | None:
        if not selection.resolved_runs:
            return None
        if any(
            resolved.run is not None and resolved.run.status is AnalysisRunStatus.COMPLETED_PARTIAL
            for resolved in selection.resolved_runs
        ):
            return AnalysisRunStatus.COMPLETED_PARTIAL
        return selection.anchor.run.status if selection.anchor.run is not None else None

    def _build_selection_period_metadata(
        self,
        selection: _ResolvedResultSelection,
    ) -> AnalysisResultPeriodMetadata:
        if selection.matched_run_count <= 1:
            return self._build_period_metadata(resolved=selection.anchor)
        year = selection.school_year_label
        semester = selection.semester
        assessment = selection.assessment_period
        fragments = [
            fragment
            for fragment in (year, semester, self._assessment_period_label(assessment))
            if fragment
        ]
        source_kinds = {
            self._resolved_source_kind(resolved) for resolved in selection.resolved_runs
        }
        return AnalysisResultPeriodMetadata(
            timeframe_id=None,
            period_id=None,
            run_id=None,
            period_label=' · '.join(fragments) if fragments else 'Evaluation',
            school_year_label=year,
            semester=semester,
            assessment_period=assessment,
            run_status=self._selection_run_status(selection),
            source_kind=(
                selection.anchor.run.timeframe.source_kind
                if len(source_kinds) == 1 and selection.anchor.run is not None
                else None
            ),
            selection_kind=selection.selection_kind,
            matched_run_count=selection.matched_run_count,
            detail_available=selection.detail_available,
            rollup_notice_code=selection.rollup_notice_code,
            rollup_notice_message=selection.rollup_notice_message,
        )

    def _build_selection_record_period_metadata(
        self,
        selection: _ResolvedResultSelection,
    ) -> AnalysisResultPeriodRecordMetadata:
        if selection.matched_run_count <= 1:
            return self._build_record_period_metadata(resolved=selection.anchor)
        period = self._build_selection_period_metadata(selection)
        return AnalysisResultPeriodRecordMetadata(
            timeframe_id=period.timeframe_id,
            period_id=period.period_id,
            run_id=period.run_id,
            period_label=period.period_label,
            school_year_label=period.school_year_label,
            semester=period.semester,
            assessment_period=period.assessment_period,
            assessment_period_label=self._assessment_period_label(period.assessment_period),
            run_status=period.run_status,
            source_kind=period.source_kind,
            selection_kind=period.selection_kind,
            matched_run_count=period.matched_run_count,
            detail_available=period.detail_available,
            rollup_notice_code=period.rollup_notice_code,
            rollup_notice_message=period.rollup_notice_message,
        )

    def _build_evaluator_source_state(
        self,
        evaluator_source: AnalysisResultEvaluatorSource,
        *,
        available: list[AnalysisResultEvaluatorSource] | None = None,
    ) -> AnalysisResultEvaluatorSourceState:
        return AnalysisResultEvaluatorSourceState(
            selected=evaluator_source,
            available=available
            or [
                AnalysisResultEvaluatorSource.COMBINED,
                AnalysisResultEvaluatorSource.STUDENT,
                AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
            ],
        )

    def _build_warning_state(
        self,
        *,
        run: EvaluationAnalysisRun | None,
    ) -> AnalysisResultWarningState:
        return AnalysisResultWarningState(
            has_warning=run is not None and run.status is AnalysisRunStatus.COMPLETED_PARTIAL,
            run_status=run.status if run is not None else None,
        )

    def _build_selection_warning_state(
        self,
        selection: _ResolvedResultSelection,
    ) -> AnalysisResultWarningState:
        return AnalysisResultWarningState(
            has_warning=any(
                resolved.run is not None
                and resolved.run.status is AnalysisRunStatus.COMPLETED_PARTIAL
                for resolved in selection.resolved_runs
            ),
            run_status=self._selection_run_status(selection),
        )

    def _empty_state_for_scope(
        self,
        *,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> AnalysisResultEmptyState:
        return AnalysisResultEmptyState(
            is_empty=True,
            reason=(
                AnalysisResultEmptyReason.NO_SCOPE_RESULTS
                if evaluator_source is AnalysisResultEvaluatorSource.COMBINED
                else AnalysisResultEmptyReason.NO_RESULTS_FOR_FILTER
            ),
        )

    def _evaluator_role_filter(
        self,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> AnalysisEvaluatorRole | None:
        if evaluator_source is AnalysisResultEvaluatorSource.STUDENT:
            return AnalysisEvaluatorRole.STUDENT
        if evaluator_source is AnalysisResultEvaluatorSource.DEPARTMENT_HEAD:
            return AnalysisEvaluatorRole.DEPARTMENT_HEAD
        return None

    def _display_name(self, user: User) -> str:
        return f'{user.first_name} {user.last_name}'.strip()

    def _as_float(self, value) -> float | None:
        if value is None:
            return None
        return float(value)


EvaluationAnalysisResultMaterializationService = EvaluationAnalysisResultsService


__all__ = [
    'EvaluationAnalysisResultMaterializationService',
    'EvaluationAnalysisResultsService',
]
