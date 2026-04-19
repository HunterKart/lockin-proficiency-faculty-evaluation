from __future__ import annotations

import math
from collections import defaultdict
from dataclasses import dataclass
from statistics import mean
from typing import Literal

from sqlalchemy import delete, select
from sqlalchemy.orm import selectinload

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
from app.services.evaluations.analysis_runs import _period_labels
from app.services.evaluations.analysis_timeframes import timeframe_labels_from_record
from app.services.evaluations.base import BaseEvaluationService
from app.services.evaluations.historical_analysis_support import (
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


class EvaluationAnalysisResultsService(BaseEvaluationService):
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
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> FacultySummaryResponse:
        scope = await self._build_faculty_scope(user=user)
        resolved = await self._resolve_run_for_university(
            university_id=user.university_id,
            timeframe_id=timeframe_id,
        )
        if resolved.run is None:
            return FacultySummaryResponse(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=FacultyResultSummary(),
                collections=FacultySummaryCollections(),
            )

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
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=resolved.run),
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
            period=self._build_period_metadata(resolved=resolved),
            evaluator_source=self._build_evaluator_source_state(evaluator_source),
            incomplete_result_warning=self._build_warning_state(run=resolved.run),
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

    async def get_faculty_detail(
        self,
        *,
        user: User,
        timeframe_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> FacultyDetailResponse:
        scope = await self._build_faculty_scope(user=user)
        resolved = await self._resolve_run_for_university(
            university_id=user.university_id,
            timeframe_id=timeframe_id,
        )
        if resolved.run is None:
            return FacultyDetailResponse(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=FacultyResultSummary(),
                collections=FacultyDetailCollections(),
            )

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
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=resolved.run),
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
            period=self._build_period_metadata(resolved=resolved),
            evaluator_source=self._build_evaluator_source_state(evaluator_source),
            incomplete_result_warning=self._build_warning_state(run=resolved.run),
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

    async def get_department_summary(
        self,
        *,
        user: User,
        timeframe_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> DepartmentSummaryResponse:
        scope = await self._build_department_scope(user=user)
        resolved = await self._resolve_run_for_university(
            university_id=user.university_id,
            timeframe_id=timeframe_id,
        )
        if resolved.run is None:
            return DepartmentSummaryResponse(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=DepartmentResultSummary(),
                collections=DepartmentSummaryCollections(),
            )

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
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=resolved.run),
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
            period=self._build_period_metadata(resolved=resolved),
            evaluator_source=self._build_evaluator_source_state(evaluator_source),
            incomplete_result_warning=self._build_warning_state(run=resolved.run),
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

    async def get_department_detail(
        self,
        *,
        user: User,
        timeframe_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> DepartmentDetailResponse:
        scope = await self._build_department_scope(user=user)
        resolved = await self._resolve_run_for_university(
            university_id=user.university_id,
            timeframe_id=timeframe_id,
        )
        if resolved.run is None:
            return DepartmentDetailResponse(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=DepartmentResultSummary(),
                collections=DepartmentDetailCollections(),
            )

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
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=resolved.run),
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
            period=self._build_period_metadata(resolved=resolved),
            evaluator_source=self._build_evaluator_source_state(evaluator_source),
            incomplete_result_warning=self._build_warning_state(run=resolved.run),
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

    async def get_university_summary(
        self,
        *,
        user: User,
        timeframe_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> UniversitySummaryResponse:
        scope = UniversityScopeMetadata(university_id=user.university_id)
        resolved = await self._resolve_run_for_university(
            university_id=user.university_id,
            timeframe_id=timeframe_id,
        )
        if resolved.run is None:
            return UniversitySummaryResponse(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=UniversityResultSummary(),
                collections=UniversitySummaryCollections(),
            )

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
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=resolved.run),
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
            period=self._build_period_metadata(resolved=resolved),
            evaluator_source=self._build_evaluator_source_state(evaluator_source),
            incomplete_result_warning=self._build_warning_state(run=resolved.run),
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

    async def get_university_detail(
        self,
        *,
        user: User,
        timeframe_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> UniversityDetailResponse:
        scope = UniversityScopeMetadata(university_id=user.university_id)
        resolved = await self._resolve_run_for_university(
            university_id=user.university_id,
            timeframe_id=timeframe_id,
        )
        if resolved.run is None:
            return UniversityDetailResponse(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=UniversityResultSummary(),
                collections=UniversityDetailCollections(),
            )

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
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=resolved.run),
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
            period=self._build_period_metadata(resolved=resolved),
            evaluator_source=self._build_evaluator_source_state(evaluator_source),
            incomplete_result_warning=self._build_warning_state(run=resolved.run),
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
        for resolved in visible_runs:
            combined = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            combined_bundle = self._find_faculty_bundle(aggregation=combined, faculty_id=user.id)
            if combined_bundle is None:
                continue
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
            records.append(
                FacultyRecordItem(
                    period=self._build_record_period_metadata(resolved=resolved),
                    student_overall_score=self._faculty_overall_score(student_bundle),
                    department_head_overall_score=self._faculty_overall_score(department_bundle),
                    overall_score=self._faculty_overall_score(combined_bundle),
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
        for resolved in visible_runs:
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
            records.append(
                DepartmentRecordItem(
                    period=self._build_record_period_metadata(resolved=resolved),
                    overall_score=self._as_float(department_result.dept_overall_score),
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
        for resolved in visible_runs:
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            if aggregation.university_result.university_overall_score is None:
                continue
            records.append(
                UniversityRecordItem(
                    period=self._build_record_period_metadata(resolved=resolved),
                    overall_score=self._as_float(
                        aggregation.university_result.university_overall_score
                    ),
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
    ) -> FacultyDashboardResponse:
        scope = await self._build_faculty_scope(user=user)
        resolved = await self._resolve_dashboard_run_for_university(
            university_id=user.university_id,
            period_id=period_id,
        )
        if resolved.run is None:
            return FacultyDashboardResponse(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                incomplete_result_warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=AnalysisDashboardSummary(),
                collections=AnalysisDashboardCollections(),
            )

        aggregation = await self._aggregate_for_source(
            run=resolved.run,
            evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
        )
        faculty_bundle = self._find_faculty_bundle(aggregation=aggregation, faculty_id=user.id)
        if faculty_bundle is None:
            return FacultyDashboardResponse(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                incomplete_result_warning=self._build_warning_state(run=resolved.run),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                ),
                summary=AnalysisDashboardSummary(),
                collections=AnalysisDashboardCollections(),
            )

        qualitative_rows = await self._load_qualitative_rows_for_scope(
            run_id=resolved.run.id,
            faculty_id=user.id,
            evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
        )
        criterion_titles = self._criterion_title_map(resolved.period)
        criterion_scores = self._criterion_score_items(
            faculty_bundle['quantitative'].criterion_averages,
            criterion_titles=criterion_titles,
        )
        response_count = await self._count_scope_responses(
            run=resolved.run,
            faculty_ids=[user.id],
        )
        trend_points = await self._build_trend_points(
            university_id=user.university_id,
            anchor_resolved=resolved,
            score_resolver=self._faculty_trend_score_resolver(user.id),
        )
        comparison_chart = await self._build_faculty_comparison_chart(
            aggregation=aggregation,
            faculty_id=user.id,
            department_id=user.department_id,
            run=resolved.run,
        )
        previous_score = trend_points[-2].overall_score if len(trend_points) >= 2 else None
        return FacultyDashboardResponse(
            scope=scope,
            period=self._build_period_metadata(resolved=resolved),
            incomplete_result_warning=self._build_warning_state(run=resolved.run),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisDashboardSummary(
                overall_score=self._faculty_overall_score(faculty_bundle),
                response_count=response_count,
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
        )

    async def get_department_dashboard(
        self,
        *,
        user: User,
        period_id: int | None,
        scope: AnalysisResultDepartmentScope,
    ) -> DepartmentDashboardResponse:
        if scope is AnalysisResultDepartmentScope.SELF:
            return await self._get_department_self_dashboard(user=user, period_id=period_id)
        return await self._get_department_scope_dashboard(
            user=user,
            period_id=period_id,
            department_id=int(user.department_id),
            scope_metadata=await self._build_department_scope(user=user),
            include_self_available=True,
        )

    async def get_university_dashboard(
        self,
        *,
        user: User,
        period_id: int | None,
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
                department_id=int(department_id),
                scope_metadata=university_scope,
                available_departments=await self._department_options(user.university_id),
                scope_label=department_name or f'Department {department_id}',
                include_self_available=False,
            )

        resolved = await self._resolve_dashboard_run_for_university(
            university_id=user.university_id,
            period_id=period_id,
        )
        available_departments = await self._department_options(user.university_id)
        if resolved.run is None:
            return UniversityDashboardResponse(
                scope=university_scope,
                period=self._build_period_metadata(resolved=resolved),
                incomplete_result_warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=AnalysisDashboardSummary(),
                collections=AnalysisDashboardCollections(),
                available_departments=available_departments,
            )

        aggregation = await self._aggregate_for_source(
            run=resolved.run,
            evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
        )
        if aggregation.university_result.university_overall_score is None:
            return UniversityDashboardResponse(
                scope=university_scope,
                period=self._build_period_metadata(resolved=resolved),
                incomplete_result_warning=self._build_warning_state(run=resolved.run),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                ),
                summary=AnalysisDashboardSummary(),
                collections=AnalysisDashboardCollections(),
                available_departments=available_departments,
            )

        qualitative_rows = await self._load_scope_qualitative_rows(run_id=resolved.run.id)
        criterion_scores = self._criterion_score_items(
            aggregation.university_result.criterion_averages,
            criterion_titles=self._criterion_title_map_for_resolved(resolved),
        )
        trend_points = await self._build_trend_points(
            university_id=user.university_id,
            anchor_resolved=resolved,
            score_resolver=self._university_trend_score_resolver(),
        )
        previous_score = trend_points[-2].overall_score if len(trend_points) >= 2 else None
        return UniversityDashboardResponse(
            scope=university_scope,
            period=self._build_period_metadata(resolved=resolved),
            incomplete_result_warning=self._build_warning_state(run=resolved.run),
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
                    title='Major Department Scores',
                    items=await self._major_department_comparison_items(
                        run=resolved.run,
                        aggregation=aggregation,
                    ),
                    is_single_member_scope=False,
                ),
            ),
            available_departments=available_departments,
        )

    async def get_faculty_overview(
        self,
        *,
        user: User,
        timeframe_id: int,
    ) -> FacultyOverviewResponse:
        return await self._build_overview_for_faculty_scope(
            scope=await self._build_faculty_scope(user=user),
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            faculty_id=user.id,
        )

    async def get_department_overview(
        self,
        *,
        user: User,
        timeframe_id: int,
        scope: AnalysisResultDepartmentScope,
    ) -> DepartmentOverviewResponse:
        if scope is AnalysisResultDepartmentScope.SELF:
            return await self._build_overview_for_faculty_scope(
                scope=await self._build_department_scope(user=user),
                university_id=user.university_id,
                timeframe_id=timeframe_id,
                faculty_id=user.id,
            )
        return await self._build_overview_for_department_scope(
            scope=await self._build_department_scope(user=user),
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            department_id=int(user.department_id),
            self_available=await self._self_available(
                university_id=user.university_id,
                timeframe_id=timeframe_id,
                faculty_id=user.id,
            ),
        )

    async def get_university_overview(
        self,
        *,
        user: User,
        timeframe_id: int,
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
                department_id=int(department_id),
                available_departments=await self._department_options(user.university_id),
            )
        return await self._build_overview_for_university_scope(
            scope=UniversityScopeMetadata(university_id=user.university_id),
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            available_departments=await self._department_options(user.university_id),
        )

    async def get_faculty_template_detail(
        self,
        *,
        user: User,
        timeframe_id: int,
        evaluator_source: AnalysisResultEvaluatorSource,
        subject_id: int | None,
    ) -> FacultyTemplateDetailResponse:
        return await self._build_template_detail_for_faculty_scope(
            scope=await self._build_faculty_scope(user=user),
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            faculty_id=user.id,
            evaluator_source=evaluator_source,
            subject_id=subject_id,
        )

    async def get_department_template_detail(
        self,
        *,
        user: User,
        timeframe_id: int,
        scope: AnalysisResultDepartmentScope,
        evaluator_source: AnalysisResultEvaluatorSource,
        subject_id: int | None,
    ) -> DepartmentTemplateDetailResponse:
        if scope is AnalysisResultDepartmentScope.SELF:
            return await self._build_template_detail_for_faculty_scope(
                scope=await self._build_department_scope(user=user),
                university_id=user.university_id,
                timeframe_id=timeframe_id,
                faculty_id=user.id,
                evaluator_source=evaluator_source,
                subject_id=subject_id,
            )
        return await self._build_template_detail_for_department_scope(
            scope=await self._build_department_scope(user=user),
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            department_id=int(user.department_id),
            evaluator_source=evaluator_source,
            self_available=await self._self_available(
                university_id=user.university_id,
                timeframe_id=timeframe_id,
                faculty_id=user.id,
            ),
        )

    async def get_university_template_detail(
        self,
        *,
        user: User,
        timeframe_id: int,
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
                department_id=int(department_id),
                evaluator_source=evaluator_source,
                available_departments=await self._department_options(user.university_id),
            )
        return await self._build_template_detail_for_university_scope(
            scope=UniversityScopeMetadata(university_id=user.university_id),
            university_id=user.university_id,
            timeframe_id=timeframe_id,
            evaluator_source=evaluator_source,
            available_departments=await self._department_options(user.university_id),
        )

    async def get_faculty_open_ended_responses(
        self,
        *,
        user: User,
        timeframe_id: int,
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
        timeframe_id: int,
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
        timeframe_id: int,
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
                        EvaluationAnalysisRun.status.in_(_VISIBLE_RUN_STATUSES),
                    )
                )
            )
            .scalars()
            .all()
        )
        resolved_runs = [_ResolvedResultRun(period=run.period, run=run) for run in runs]
        resolved_runs.sort(key=self._visible_run_sort_key, reverse=True)
        return resolved_runs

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
            evaluator_source=self._build_evaluator_source_state(evaluator_source),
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
        timeframe_id: int,
        faculty_id: int,
        evaluator_source: AnalysisResultEvaluatorSource,
        subject_id: int | None,
        template_question_id: int | None,
        sentiment: str | None,
        page: int,
        page_size: int,
    ) -> AnalysisOpenEndedResponsesPage:
        resolved = await self._resolve_run_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
        )
        if resolved.run is None:
            return self._open_ended_responses_page(items=[], page=page, page_size=page_size)

        bindings = self._template_bindings(resolved)
        subject_allowed = evaluator_source in (
            AnalysisResultEvaluatorSource.COMBINED,
            AnalysisResultEvaluatorSource.STUDENT,
        )
        selected_subject_id = subject_id if subject_allowed else None
        items: list[AnalysisOpenEndedResponseItem] = []

        if self._resolved_template_mode(resolved) == TemplateMode.SEPARATE.value:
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
                qualitative_rows = await self._load_scope_qualitative_rows(
                    run_id=resolved.run.id,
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
                qualitative_rows = await self._load_scope_qualitative_rows(
                    run_id=resolved.run.id,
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
        timeframe_id: int,
        department_id: int,
        evaluator_source: AnalysisResultEvaluatorSource,
        template_question_id: int | None,
        sentiment: str | None,
        page: int,
        page_size: int,
    ) -> AnalysisOpenEndedResponsesPage:
        resolved = await self._resolve_run_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
        )
        if resolved.run is None:
            return self._open_ended_responses_page(items=[], page=page, page_size=page_size)

        faculty_ids = await self._faculty_ids_for_department(
            department_id=department_id,
            run=resolved.run,
        )
        if not faculty_ids:
            return self._open_ended_responses_page(items=[], page=page, page_size=page_size)

        bindings = self._template_bindings(resolved)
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
        if self._resolved_template_mode(resolved) == TemplateMode.SHARED.value:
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
                self._resolved_template_mode(resolved) == TemplateMode.SHARED.value
                and evaluator_source is AnalysisResultEvaluatorSource.COMBINED
            ):
                qualitative_rows = await self._load_scope_qualitative_rows(
                    run_id=resolved.run.id,
                    faculty_ids=faculty_ids,
                )
            else:
                qualitative_rows = await self._load_scope_qualitative_rows(
                    run_id=resolved.run.id,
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
        timeframe_id: int,
        evaluator_source: AnalysisResultEvaluatorSource,
        template_question_id: int | None,
        sentiment: str | None,
        page: int,
        page_size: int,
    ) -> AnalysisOpenEndedResponsesPage:
        resolved = await self._resolve_run_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
        )
        if resolved.run is None:
            return self._open_ended_responses_page(items=[], page=page, page_size=page_size)

        bindings = self._template_bindings(resolved)
        items: list[AnalysisOpenEndedResponseItem] = []
        if self._resolved_template_mode(resolved) == TemplateMode.SEPARATE.value:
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
                self._resolved_template_mode(resolved) == TemplateMode.SHARED.value
                and evaluator_source is AnalysisResultEvaluatorSource.COMBINED
            ):
                qualitative_rows = await self._load_scope_qualitative_rows(run_id=resolved.run.id)
            else:
                qualitative_rows = await self._load_scope_qualitative_rows(
                    run_id=resolved.run.id,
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
        faculty_id: int,
    ) -> bool:
        resolved = await self._resolve_run_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
            period_id=period_id,
        )
        if resolved.run is None:
            return False
        aggregation = await self._aggregate_for_source(
            run=resolved.run,
            evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
        )
        return self._find_faculty_bundle(aggregation=aggregation, faculty_id=faculty_id) is not None

    async def _count_scope_responses(
        self,
        *,
        run: EvaluationAnalysisRun,
        faculty_ids: list[int] | None = None,
        department_id: int | None = None,
        evaluator_source: AnalysisResultEvaluatorSource | None = None,
        subject_id: int | None = None,
    ) -> int:
        if run.timeframe.source_archive_id is not None:
            if evaluator_source is AnalysisResultEvaluatorSource.DEPARTMENT_HEAD:
                return 0
            stmt = select(HistoricalEvaluationRecord.id).where(
                HistoricalEvaluationRecord.archive_id == run.timeframe.source_archive_id,
                HistoricalEvaluationRecord.faculty_user_id.is_not(None),
            )
            if faculty_ids is not None:
                stmt = stmt.where(HistoricalEvaluationRecord.faculty_user_id.in_(faculty_ids))
            if department_id is not None:
                stmt = stmt.where(HistoricalEvaluationRecord.department_id == department_id)
            if subject_id is not None:
                stmt = stmt.where(HistoricalEvaluationRecord.subject_id == subject_id)
            rows = (await self.session.execute(stmt)).scalars().all()
            return len(rows)

        stmt = select(EvaluationSubmission.id).where(
            EvaluationSubmission.period_id == run.period_id
        )
        role_filter = self._submission_role_filter(evaluator_source)
        if faculty_ids is not None:
            stmt = stmt.where(EvaluationSubmission.faculty_id.in_(faculty_ids))
        if department_id is not None:
            faculty_ids = await self._faculty_ids_for_department(department_id=department_id)
            if not faculty_ids:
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
        rows = (await self.session.execute(stmt)).scalars().all()
        return len(rows)

    async def _faculty_ids_for_department(
        self,
        *,
        department_id: int,
        run: EvaluationAnalysisRun | None = None,
    ) -> list[int]:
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
            return [int(faculty_id) for faculty_id in faculty_ids.all() if faculty_id is not None]
        faculty_ids = (
            (await self.session.execute(select(User.id).where(User.department_id == department_id)))
            .scalars()
            .all()
        )
        return [int(faculty_id) for faculty_id in faculty_ids]

    async def _historical_department_id_for_faculty(
        self,
        *,
        run: EvaluationAnalysisRun,
        faculty_id: int,
    ) -> int | None:
        if run.timeframe.source_archive_id is None:
            return None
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
            return None
        return next(iter(department_ids))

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
        return EvaluationAnalysisAggregationService(
            session=self.session,
            settings=self.settings,
        )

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
            return TemplateMode.SHARED.value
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
            _, school_year_label, semester = _period_labels(resolved.period)
            key = (school_year_label or '', semester or '')
            if key not in groups:
                group_order.append(key)
            groups[key].append(resolved)

        _, anchor_school_year, anchor_semester = _period_labels(anchor_resolved.period)
        anchor_key = (anchor_school_year or '', anchor_semester or '')
        if anchor_key not in groups:
            return []

        anchor_index = group_order.index(anchor_key)
        desired_assessment = (
            anchor_resolved.period.assessment_period if anchor_resolved.period is not None else None
        )
        selected_groups = group_order[anchor_index : anchor_index + 8]
        selected_candidates: list[tuple[_ResolvedResultRun, float | None]] = []
        for key in reversed(selected_groups):
            selected = self._select_group_run(
                resolved_runs=groups[key],
                anchor_period_id=int(anchor_resolved.period.id),
                desired_assessment=desired_assessment,
            )
            score = await score_resolver(selected)
            selected_candidates.append((selected, score))

        has_hidden_previous = False
        hidden_group_keys = group_order[anchor_index + len(selected_groups) :]
        for key in hidden_group_keys:
            selected = self._select_group_run(
                resolved_runs=groups[key],
                anchor_period_id=int(anchor_resolved.period.id),
                desired_assessment=desired_assessment,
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
    ) -> DepartmentDashboardResponse:
        return await self._build_dashboard_for_faculty_scope(
            scope=await self._build_department_scope(user=user),
            university_id=user.university_id,
            period_id=period_id,
            faculty_id=user.id,
        )

    async def _build_dashboard_for_faculty_scope(
        self,
        *,
        scope: FacultyScopeMetadata | DepartmentScopeMetadata,
        university_id: int,
        period_id: int | None,
        faculty_id: int,
        self_available: bool | None = None,
    ) -> FacultyDashboardResponse | DepartmentDashboardResponse:
        resolved = await self._resolve_dashboard_run_for_university(
            university_id=university_id,
            period_id=period_id,
        )
        if resolved.run is None:
            if self_available is None and isinstance(scope, DepartmentScopeMetadata):
                self_available = False
            return self._dashboard_response(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=AnalysisDashboardSummary(),
                collections=AnalysisDashboardCollections(),
                self_available=self_available,
            )

        aggregation = await self._aggregate_for_source(
            run=resolved.run,
            evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
        )
        faculty_bundle = self._find_faculty_bundle(aggregation=aggregation, faculty_id=faculty_id)
        if self_available is None and isinstance(scope, DepartmentScopeMetadata):
            self_available = faculty_bundle is not None
        if faculty_bundle is None:
            return self._dashboard_response(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                warning=self._build_warning_state(run=resolved.run),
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
        department_id = None
        if isinstance(scope, FacultyScopeMetadata):
            department_id = scope.department_id
        elif isinstance(scope, DepartmentScopeMetadata):
            department_id = scope.department_id
        return self._dashboard_response(
            scope=scope,
            period=self._build_period_metadata(resolved=resolved),
            warning=self._build_warning_state(run=resolved.run),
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
                comparison_chart=await self._build_faculty_comparison_chart(
                    aggregation=aggregation,
                    faculty_id=faculty_id,
                    department_id=department_id,
                    run=resolved.run,
                ),
            ),
            self_available=self_available,
        )

    async def _get_department_scope_dashboard(
        self,
        *,
        user: User,
        period_id: int | None,
        department_id: int,
        scope_metadata: DepartmentScopeMetadata | UniversityScopeMetadata,
        available_departments: list[AnalysisDepartmentOption] | None = None,
        scope_label: str | None = None,
        include_self_available: bool,
    ) -> DepartmentDashboardResponse | UniversityDashboardResponse:
        resolved = await self._resolve_dashboard_run_for_university(
            university_id=user.university_id,
            period_id=period_id,
        )
        self_available = (
            await self._self_available(
                university_id=user.university_id,
                period_id=int(period_id),
                faculty_id=user.id,
            )
            if include_self_available and period_id is not None
            else None
        )
        if resolved.run is None:
            return self._dashboard_response(
                scope=scope_metadata,
                period=self._build_period_metadata(resolved=resolved),
                warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=AnalysisDashboardSummary(),
                collections=AnalysisDashboardCollections(),
                available_departments=available_departments,
                self_available=self_available,
            )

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
                period=self._build_period_metadata(resolved=resolved),
                warning=self._build_warning_state(run=resolved.run),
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
            period=self._build_period_metadata(resolved=resolved),
            warning=self._build_warning_state(run=resolved.run),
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
        timeframe_id: int,
        faculty_id: int,
        self_available: bool | None = None,
    ) -> FacultyOverviewResponse | DepartmentOverviewResponse:
        resolved = await self._resolve_run_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
        )
        if resolved.run is None:
            if self_available is None and isinstance(scope, DepartmentScopeMetadata):
                self_available = False
            return self._overview_response(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=AnalysisOverviewSummary(),
                collections=AnalysisOverviewCollections(),
                self_available=self_available,
            )

        combined = await self._aggregate_for_source(
            run=resolved.run,
            evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
        )
        faculty_bundle = self._find_faculty_bundle(aggregation=combined, faculty_id=faculty_id)
        if self_available is None and isinstance(scope, DepartmentScopeMetadata):
            self_available = faculty_bundle is not None
        if faculty_bundle is None:
            return self._overview_response(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                warning=self._build_warning_state(run=resolved.run),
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
        department_id = (
            scope.department_id
            if isinstance(scope, (FacultyScopeMetadata, DepartmentScopeMetadata))
            else None
        )
        return self._overview_response(
            scope=scope,
            period=self._build_period_metadata(resolved=resolved),
            warning=self._build_warning_state(run=resolved.run),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisOverviewSummary(
                academic_term_label=self._academic_term_label(resolved),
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

    async def _build_overview_for_department_scope(
        self,
        *,
        scope: DepartmentScopeMetadata | UniversityScopeMetadata,
        university_id: int,
        timeframe_id: int,
        department_id: int,
        available_departments: list[AnalysisDepartmentOption] | None = None,
        self_available: bool | None = None,
    ) -> DepartmentOverviewResponse | UniversityOverviewResponse:
        resolved = await self._resolve_run_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
        )
        if resolved.run is None:
            return self._overview_response(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=AnalysisOverviewSummary(),
                collections=AnalysisOverviewCollections(),
                available_departments=available_departments,
                self_available=self_available,
            )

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
                period=self._build_period_metadata(resolved=resolved),
                warning=self._build_warning_state(run=resolved.run),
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
            period=self._build_period_metadata(resolved=resolved),
            warning=self._build_warning_state(run=resolved.run),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisOverviewSummary(
                academic_term_label=self._academic_term_label(resolved),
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
                student_feedback=self._bucket_feedback(
                    student_rows,
                ),
                department_head_remarks=self._remark_items(
                    department_rows,
                ),
            ),
            available_departments=available_departments,
            self_available=self_available,
        )

    async def _build_overview_for_university_scope(
        self,
        *,
        scope: UniversityScopeMetadata,
        university_id: int,
        timeframe_id: int,
        available_departments: list[AnalysisDepartmentOption] | None = None,
    ) -> UniversityOverviewResponse:
        resolved = await self._resolve_run_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
        )
        if resolved.run is None:
            return self._overview_response(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=AnalysisOverviewSummary(),
                collections=AnalysisOverviewCollections(),
                available_departments=available_departments,
            )

        combined = await self._aggregate_for_source(
            run=resolved.run,
            evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
        )
        if combined.university_result.university_overall_score is None:
            return self._overview_response(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                warning=self._build_warning_state(run=resolved.run),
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
            period=self._build_period_metadata(resolved=resolved),
            warning=self._build_warning_state(run=resolved.run),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisOverviewSummary(
                academic_term_label=self._academic_term_label(resolved),
                respondents_count=await self._count_scope_responses(run=resolved.run),
                overall_score=self._as_float(combined.university_result.university_overall_score),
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

    async def _subject_options_for_faculty_period(
        self,
        *,
        resolved: _ResolvedResultRun,
        faculty_id: int,
    ) -> list[AnalysisSubjectOption]:
        if resolved.run is not None and resolved.run.timeframe.source_archive_id is not None:
            rows = (
                await self.session.execute(
                    select(
                        HistoricalEvaluationRecord.subject_id,
                        Subject.subject_name_abbreviated,
                        Subject.subject_full_name,
                        HistoricalEvaluationRecord.subject_title,
                    )
                    .outerjoin(Subject, Subject.id == HistoricalEvaluationRecord.subject_id)
                    .where(
                        HistoricalEvaluationRecord.archive_id
                        == resolved.run.timeframe.source_archive_id,
                        HistoricalEvaluationRecord.faculty_user_id == faculty_id,
                        HistoricalEvaluationRecord.subject_id.is_not(None),
                    )
                    .distinct()
                    .order_by(
                        Subject.subject_name_abbreviated.asc(),
                        HistoricalEvaluationRecord.id.asc(),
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
            return {
                IntendedEvaluator.STUDENT: _ResultTemplateBinding(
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
        timeframe_id: int,
        faculty_id: int,
        evaluator_source: AnalysisResultEvaluatorSource,
        subject_id: int | None,
        self_available: bool | None = None,
    ) -> FacultyTemplateDetailResponse | DepartmentTemplateDetailResponse:
        resolved = await self._resolve_run_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
        )
        subject_options = await self._subject_options_for_faculty_period(
            resolved=resolved,
            faculty_id=faculty_id,
        )
        subject_allowed = evaluator_source in (
            AnalysisResultEvaluatorSource.COMBINED,
            AnalysisResultEvaluatorSource.STUDENT,
        )
        selected_subject_id = subject_id if subject_allowed else None
        if resolved.run is None:
            if self_available is None and isinstance(scope, DepartmentScopeMetadata):
                self_available = False
            return self._template_detail_response(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=evaluator_source,
                warning=self._build_warning_state(run=None),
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

        source_aggregation = await self._aggregate_for_source(
            run=resolved.run,
            evaluator_source=evaluator_source,
        )
        combined_aggregation = (
            source_aggregation
            if evaluator_source is AnalysisResultEvaluatorSource.COMBINED
            else await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
        )
        source_bundle = self._find_faculty_bundle(
            aggregation=source_aggregation,
            faculty_id=faculty_id,
        )
        if self_available is None and isinstance(scope, DepartmentScopeMetadata):
            self_available = source_bundle is not None
        if source_bundle is None:
            return self._template_detail_response(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=evaluator_source,
                warning=self._build_warning_state(run=resolved.run),
                empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                summary=AnalysisTemplateDetailSummary(),
                collections=AnalysisTemplateDetailCollections(),
                self_available=self_available,
                subject_options=subject_options,
                selected_subject_id=selected_subject_id,
            )

        bindings = self._template_bindings(resolved)
        sections: list[AnalysisTemplateDetailSection] = []
        context_label = (
            AnalysisResultContextLabel.SELECTED_SUBJECT
            if selected_subject_id is not None
            else AnalysisResultContextLabel.OVERALL
        )
        if self._resolved_template_mode(resolved) == TemplateMode.SEPARATE.value:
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
                quantitative_rows = await self._load_template_quantitative_rows(
                    run_id=resolved.run.id,
                    faculty_ids=[faculty_id],
                    evaluator_role=role,
                    subject_id=selected_subject_id
                    if role is AnalysisEvaluatorRole.STUDENT
                    else None,
                )
                qualitative_rows = await self._load_scope_qualitative_rows(
                    run_id=resolved.run.id,
                    faculty_ids=[faculty_id],
                    evaluator_source=role_source,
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
                student_rows = await self._load_template_quantitative_rows(
                    run_id=resolved.run.id,
                    faculty_ids=[faculty_id],
                    evaluator_role=AnalysisEvaluatorRole.STUDENT,
                    subject_id=selected_subject_id,
                )
                department_rows = await self._load_template_quantitative_rows(
                    run_id=resolved.run.id,
                    faculty_ids=[faculty_id],
                    evaluator_role=AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                )
                if evaluator_source is AnalysisResultEvaluatorSource.STUDENT:
                    quantitative_rows = student_rows
                    qualitative_rows = await self._load_scope_qualitative_rows(
                        run_id=resolved.run.id,
                        faculty_ids=[faculty_id],
                        evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
                    )
                elif evaluator_source is AnalysisResultEvaluatorSource.DEPARTMENT_HEAD:
                    quantitative_rows = department_rows
                    qualitative_rows = await self._load_scope_qualitative_rows(
                        run_id=resolved.run.id,
                        faculty_ids=[faculty_id],
                        evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
                    )
                else:
                    quantitative_rows = student_rows + department_rows
                    qualitative_rows = await self._load_scope_qualitative_rows(
                        run_id=resolved.run.id,
                        faculty_ids=[faculty_id],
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

        qualitative_rows_overall = await self._load_scope_qualitative_rows(
            run_id=resolved.run.id,
            faculty_ids=[faculty_id],
            evaluator_source=evaluator_source,
        )
        qualitative_score, sentiment_distribution, dominant_sentiment = self._qualitative_summary(
            qualitative_rows_overall
        )
        overall_numerical_score = self._faculty_quantitative_score(
            aggregation=source_aggregation,
            faculty_id=faculty_id,
        )
        if selected_subject_id is not None and evaluator_source in (
            AnalysisResultEvaluatorSource.COMBINED,
            AnalysisResultEvaluatorSource.STUDENT,
        ):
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
                overall_numerical_score = self._as_float(
                    subject_result.quantitative_score_normalized
                )
        return self._template_detail_response(
            scope=scope,
            period=self._build_period_metadata(resolved=resolved),
            evaluator_source=evaluator_source,
            warning=self._build_warning_state(run=resolved.run),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisTemplateDetailSummary(
                template_mode=self._resolved_template_mode(resolved),
                respondents_count=await self._count_scope_responses(
                    run=resolved.run,
                    faculty_ids=[faculty_id],
                    evaluator_source=evaluator_source,
                    subject_id=selected_subject_id,
                ),
                numerical_weight=float(NUMERICAL_SCORE_WEIGHT),
                qualitative_weight=float(QUALITATIVE_SCORE_WEIGHT),
                overall_numerical_score=overall_numerical_score,
                overall_numerical_score_context=context_label,
                qualitative_score=qualitative_score,
                qualitative_score_context=AnalysisResultContextLabel.OVERALL,
                dominant_sentiment=dominant_sentiment,
                sentiment_distribution=sentiment_distribution,
                overall_evaluation_score=self._faculty_overall_score(source_bundle),
                overall_evaluation_score_context=AnalysisResultContextLabel.OVERALL
                if selected_subject_id is not None
                else AnalysisResultContextLabel.OVERALL,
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
        timeframe_id: int,
        department_id: int,
        evaluator_source: AnalysisResultEvaluatorSource,
        available_departments: list[AnalysisDepartmentOption] | None = None,
        self_available: bool | None = None,
    ) -> DepartmentTemplateDetailResponse | UniversityTemplateDetailResponse:
        resolved = await self._resolve_run_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
        )
        if resolved.run is None:
            return self._template_detail_response(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=evaluator_source,
                warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=AnalysisTemplateDetailSummary(),
                collections=AnalysisTemplateDetailCollections(),
                available_departments=available_departments,
                self_available=self_available,
            )

        aggregation = await self._aggregate_for_source(
            run=resolved.run,
            evaluator_source=evaluator_source,
        )
        department_result = self._find_department_result(
            aggregation=aggregation,
            department_id=department_id,
        )
        if department_result is None or department_result.dept_overall_score is None:
            return self._template_detail_response(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=evaluator_source,
                warning=self._build_warning_state(run=resolved.run),
                empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                summary=AnalysisTemplateDetailSummary(),
                collections=AnalysisTemplateDetailCollections(),
                available_departments=available_departments,
                self_available=self_available,
            )

        faculty_ids = await self._faculty_ids_for_department(
            department_id=department_id,
            run=resolved.run,
        )
        bindings = self._template_bindings(resolved)
        sections: list[AnalysisTemplateDetailSection] = []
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
        if self._resolved_template_mode(resolved) == TemplateMode.SHARED.value:
            roles = ((AnalysisEvaluatorRole.STUDENT, 'Combined', evaluator_source),)
        elif evaluator_source is not AnalysisResultEvaluatorSource.COMBINED:
            roles = tuple(role for role in roles if role[2] is evaluator_source)
        for role, label, role_source in roles:
            binding = bindings.get(IntendedEvaluator(role.value))
            if binding is None:
                continue
            if (
                self._resolved_template_mode(resolved) == TemplateMode.SHARED.value
                and evaluator_source is AnalysisResultEvaluatorSource.COMBINED
            ):
                quantitative_rows = await self._load_template_quantitative_rows(
                    run_id=resolved.run.id,
                    faculty_ids=faculty_ids,
                    evaluator_role=AnalysisEvaluatorRole.STUDENT,
                ) + await self._load_template_quantitative_rows(
                    run_id=resolved.run.id,
                    faculty_ids=faculty_ids,
                    evaluator_role=AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                )
                qualitative_rows = await self._load_scope_qualitative_rows(
                    run_id=resolved.run.id,
                    faculty_ids=faculty_ids,
                )
            else:
                quantitative_rows = await self._load_template_quantitative_rows(
                    run_id=resolved.run.id,
                    faculty_ids=faculty_ids,
                    evaluator_role=role,
                )
                qualitative_rows = await self._load_scope_qualitative_rows(
                    run_id=resolved.run.id,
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

        qualitative_rows = await self._load_scope_qualitative_rows(
            run_id=resolved.run.id,
            faculty_ids=faculty_ids,
            evaluator_source=evaluator_source,
        )
        qualitative_score, sentiment_distribution, dominant_sentiment = self._qualitative_summary(
            qualitative_rows
        )
        return self._template_detail_response(
            scope=scope,
            period=self._build_period_metadata(resolved=resolved),
            evaluator_source=evaluator_source,
            warning=self._build_warning_state(run=resolved.run),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisTemplateDetailSummary(
                template_mode=self._resolved_template_mode(resolved),
                respondents_count=await self._count_scope_responses(
                    run=resolved.run,
                    department_id=department_id,
                    evaluator_source=evaluator_source,
                ),
                numerical_weight=float(NUMERICAL_SCORE_WEIGHT),
                qualitative_weight=float(QUALITATIVE_SCORE_WEIGHT),
                overall_numerical_score=self._department_quantitative_score(
                    aggregation=aggregation,
                    faculty_ids=faculty_ids,
                ),
                qualitative_score=qualitative_score,
                dominant_sentiment=dominant_sentiment,
                sentiment_distribution=sentiment_distribution,
                overall_evaluation_score=self._as_float(department_result.dept_overall_score),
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
        timeframe_id: int,
        evaluator_source: AnalysisResultEvaluatorSource,
        available_departments: list[AnalysisDepartmentOption] | None = None,
    ) -> UniversityTemplateDetailResponse:
        resolved = await self._resolve_run_for_university(
            university_id=university_id,
            timeframe_id=timeframe_id,
        )
        if resolved.run is None:
            return self._template_detail_response(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=evaluator_source,
                warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
                ),
                summary=AnalysisTemplateDetailSummary(),
                collections=AnalysisTemplateDetailCollections(),
                available_departments=available_departments,
            )

        aggregation = await self._aggregate_for_source(
            run=resolved.run,
            evaluator_source=evaluator_source,
        )
        if aggregation.university_result.university_overall_score is None:
            return self._template_detail_response(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=evaluator_source,
                warning=self._build_warning_state(run=resolved.run),
                empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                summary=AnalysisTemplateDetailSummary(),
                collections=AnalysisTemplateDetailCollections(),
                available_departments=available_departments,
            )

        bindings = self._template_bindings(resolved)
        sections: list[AnalysisTemplateDetailSection] = []
        if self._resolved_template_mode(resolved) == TemplateMode.SEPARATE.value:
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
            if self._resolved_template_mode(resolved) == TemplateMode.SHARED.value:
                quantitative_rows = await self._load_template_quantitative_rows(
                    run_id=resolved.run.id,
                    faculty_ids=None,
                    evaluator_role=AnalysisEvaluatorRole.STUDENT,
                ) + await self._load_template_quantitative_rows(
                    run_id=resolved.run.id,
                    faculty_ids=None,
                    evaluator_role=AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                )
                qualitative_rows = await self._load_scope_qualitative_rows(run_id=resolved.run.id)
            else:
                quantitative_rows = await self._load_template_quantitative_rows(
                    run_id=resolved.run.id,
                    faculty_ids=None,
                    evaluator_role=role,
                )
                qualitative_rows = await self._load_scope_qualitative_rows(
                    run_id=resolved.run.id,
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

        qualitative_rows = await self._load_scope_qualitative_rows(
            run_id=resolved.run.id,
            evaluator_source=evaluator_source,
        )
        qualitative_score, sentiment_distribution, dominant_sentiment = self._qualitative_summary(
            qualitative_rows
        )
        return self._template_detail_response(
            scope=scope,
            period=self._build_period_metadata(resolved=resolved),
            evaluator_source=evaluator_source,
            warning=self._build_warning_state(run=resolved.run),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisTemplateDetailSummary(
                template_mode=self._resolved_template_mode(resolved),
                respondents_count=await self._count_scope_responses(
                    run=resolved.run,
                    evaluator_source=evaluator_source,
                ),
                numerical_weight=float(NUMERICAL_SCORE_WEIGHT),
                qualitative_weight=float(QUALITATIVE_SCORE_WEIGHT),
                overall_numerical_score=self._university_quantitative_score(
                    aggregation=aggregation,
                ),
                qualitative_score=qualitative_score,
                dominant_sentiment=dominant_sentiment,
                sentiment_distribution=sentiment_distribution,
                overall_evaluation_score=self._as_float(
                    aggregation.university_result.university_overall_score
                ),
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
        aggregation_service = EvaluationAnalysisAggregationService(
            session=self.session,
            settings=self.settings,
        )
        return await aggregation_service.aggregate_run_for_evaluator_source(
            run=run,
            evaluator_role_filter=self._evaluator_role_filter(evaluator_source),
        )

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
        return {
            int(user_id): {
                'faculty_name': f'{first_name} {last_name}'.strip(),
                'department_id': int(department_id) if department_id is not None else None,
            }
            for user_id, first_name, last_name, department_id in rows
        }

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
        )

    def _build_evaluator_source_state(
        self,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> AnalysisResultEvaluatorSourceState:
        return AnalysisResultEvaluatorSourceState(selected=evaluator_source)

    def _build_warning_state(
        self,
        *,
        run: EvaluationAnalysisRun | None,
    ) -> AnalysisResultWarningState:
        return AnalysisResultWarningState(
            has_warning=run is not None and run.status is AnalysisRunStatus.COMPLETED_PARTIAL,
            run_status=run.status if run is not None else None,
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
