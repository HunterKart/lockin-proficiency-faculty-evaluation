from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import delete, select
from sqlalchemy.orm import selectinload

from app.models.academic import Subject
from app.models.department import Department
from app.models.evaluations import EvaluationPeriod, EvaluationPeriodTemplate, EvaluationTemplate
from app.models.evaluations_analysis import (
    AnalysisEvaluatorRole,
    AnalysisRunStatus,
    EvaluationAnalysisQualitativeResponse,
    EvaluationAnalysisRun,
    EvaluationDepartmentResult,
    EvaluationFacultyQualitativeResult,
    EvaluationFacultyQuantitativeResult,
    EvaluationFacultyResult,
    EvaluationSubjectResult,
    EvaluationUniversityResult,
)
from app.models.user import User
from app.schemas.evaluations.analysis_results import (
    AnalysisResultEmptyReason,
    AnalysisResultEmptyState,
    AnalysisResultEvaluatorSource,
    AnalysisResultEvaluatorSourceState,
    AnalysisResultPeriodMetadata,
    AnalysisResultWarningState,
    CriterionScoreItem,
    DepartmentDetailCollections,
    DepartmentDetailResponse,
    DepartmentFacultyResultItem,
    DepartmentResultSummary,
    DepartmentScopeMetadata,
    DepartmentSummaryCollections,
    DepartmentSummaryResponse,
    FacultyDetailCollections,
    FacultyDetailResponse,
    FacultyQualitativeResponseItem,
    FacultyResultSummary,
    FacultyScopeMetadata,
    FacultySubjectScoreItem,
    FacultySummaryCollections,
    FacultySummaryResponse,
    KeywordSummaryItem,
    QualitativeResponseKeyphraseItem,
    SentimentDistributionItem,
    UniversityDepartmentResultItem,
    UniversityDetailCollections,
    UniversityDetailResponse,
    UniversityResultSummary,
    UniversityScopeMetadata,
    UniversitySummaryCollections,
    UniversitySummaryResponse,
)
from app.services.evaluations.analysis_aggregation import (
    AnalysisAggregationResult,
    EvaluationAnalysisAggregationService,
)
from app.services.evaluations.analysis_runs import _period_labels
from app.services.evaluations.base import BaseEvaluationService

_VISIBLE_RUN_STATUSES = (
    AnalysisRunStatus.COMPLETED,
    AnalysisRunStatus.COMPLETED_PARTIAL,
)


@dataclass(frozen=True, slots=True)
class _ResolvedResultRun:
    period: EvaluationPeriod | None
    run: EvaluationAnalysisRun | None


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
        period_id: int,
        aggregation,
    ) -> None:
        run = await self.session.get(EvaluationAnalysisRun, run_id)
        if run is None:  # pragma: no cover
            raise RuntimeError(f'Analysis run {run_id} is missing during result materialization.')
        if int(run.period_id) != int(period_id):  # pragma: no cover
            raise RuntimeError(
                f'Analysis run {run_id} period mismatch during result materialization.'
            )
        self.apply_aggregates(run=run, aggregates=aggregation)
        await self.session.flush()

    async def get_faculty_summary(
        self,
        *,
        user: User,
        period_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> FacultySummaryResponse:
        scope = await self._build_faculty_scope(user=user)
        resolved = await self._resolve_run_for_university(
            university_id=user.university_id,
            period_id=period_id,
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

        criterion_titles = self._criterion_title_map(resolved.period)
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
        period_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> FacultyDetailResponse:
        scope = await self._build_faculty_scope(user=user)
        resolved = await self._resolve_run_for_university(
            university_id=user.university_id,
            period_id=period_id,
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
        period_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> DepartmentSummaryResponse:
        scope = await self._build_department_scope(user=user)
        resolved = await self._resolve_run_for_university(
            university_id=user.university_id,
            period_id=period_id,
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
        )
        criterion_titles = self._criterion_title_map(resolved.period)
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
        period_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> DepartmentDetailResponse:
        scope = await self._build_department_scope(user=user)
        resolved = await self._resolve_run_for_university(
            university_id=user.university_id,
            period_id=period_id,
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
        period_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> UniversitySummaryResponse:
        scope = UniversityScopeMetadata(university_id=user.university_id)
        resolved = await self._resolve_run_for_university(
            university_id=user.university_id,
            period_id=period_id,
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

        criterion_titles = self._criterion_title_map(resolved.period)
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
        period_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> UniversityDetailResponse:
        scope = UniversityScopeMetadata(university_id=user.university_id)
        resolved = await self._resolve_run_for_university(
            university_id=user.university_id,
            period_id=period_id,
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

    async def _resolve_run_for_university(
        self,
        *,
        university_id: int,
        period_id: int | None,
    ) -> _ResolvedResultRun:
        period_options = (
            selectinload(EvaluationPeriod.assignments)
            .selectinload(EvaluationPeriodTemplate.template)
            .selectinload(EvaluationTemplate.criteria),
        )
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
                .options(selectinload(EvaluationAnalysisRun.period))
                .where(
                    EvaluationAnalysisRun.period_id == period_id,
                    EvaluationAnalysisRun.status.in_(_VISIBLE_RUN_STATUSES),
                )
            )
            return _ResolvedResultRun(period=period, run=run)

        run = await self.session.scalar(
            select(EvaluationAnalysisRun)
            .join(EvaluationPeriod, EvaluationPeriod.id == EvaluationAnalysisRun.period_id)
            .options(
                selectinload(EvaluationAnalysisRun.period)
                .selectinload(EvaluationPeriod.assignments)
                .selectinload(EvaluationPeriodTemplate.template)
                .selectinload(EvaluationTemplate.criteria)
            )
            .where(
                EvaluationPeriod.university_id == university_id,
                EvaluationAnalysisRun.status.in_(_VISIBLE_RUN_STATUSES),
            )
            .order_by(EvaluationAnalysisRun.triggered_at.desc(), EvaluationAnalysisRun.id.desc())
            .limit(1)
        )
        return _ResolvedResultRun(period=run.period if run is not None else None, run=run)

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
    ) -> list[DepartmentFacultyResultItem]:
        faculty_ids = [int(row.faculty_id) for row in aggregation.faculty_composite_results]
        faculty_map = await self._faculty_user_map(faculty_ids)
        quantitative_map = {
            int(row.faculty_id): row for row in aggregation.faculty_quantitative_results
        }
        qualitative_map = {
            int(row.faculty_id): row for row in aggregation.faculty_qualitative_results
        }
        items: list[DepartmentFacultyResultItem] = []
        for composite in aggregation.faculty_composite_results:
            faculty_meta = faculty_map.get(int(composite.faculty_id))
            if faculty_meta is None or faculty_meta.get('department_id') != department_id:
                continue
            quantitative = quantitative_map[int(composite.faculty_id)]
            qualitative = qualitative_map[int(composite.faculty_id)]
            items.append(
                DepartmentFacultyResultItem(
                    faculty_id=int(composite.faculty_id),
                    faculty_name=str(faculty_meta['faculty_name']),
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
            .options(selectinload(EvaluationAnalysisQualitativeResponse.keyphrases))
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
        period_label, school_year_label, semester = _period_labels(resolved.period)
        return AnalysisResultPeriodMetadata(
            period_id=int(resolved.period.id) if resolved.period is not None else None,
            run_id=int(resolved.run.id) if resolved.run is not None else None,
            period_label=period_label if resolved.period is not None else None,
            school_year_label=school_year_label or None,
            semester=semester or None,
            assessment_period=(
                resolved.period.assessment_period if resolved.period is not None else None
            ),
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
