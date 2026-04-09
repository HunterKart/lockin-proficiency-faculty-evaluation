from __future__ import annotations

import inspect
from collections import defaultdict
from dataclasses import dataclass
from decimal import Decimal
from statistics import mean
from types import SimpleNamespace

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
    AnalysisScopeLevel,
    AnalysisScopeSourceKind,
    AnalysisScoreComposition,
    AnalysisSentimentLabel,
    EvaluationAnalysisQualitativeResponse,
    EvaluationAnalysisQuantitativeAccumulator,
    EvaluationAnalysisQuantitativeCriterionAccumulator,
    EvaluationAnalysisRun,
    EvaluationAnalysisScope,
    EvaluationAnalysisScopeSource,
    EvaluationAnalysisSubjectQuantitativeAccumulator,
    EvaluationDepartmentResult,
    EvaluationFacultyQualitativeResult,
    EvaluationFacultyQuantitativeResult,
    EvaluationFacultyResult,
    EvaluationSubjectResult,
    EvaluationUniversityResult,
)
from app.models.historical_evaluations import (
    HistoricalEvaluationAnalysisResponse,
    HistoricalEvaluationAnalysisStatus,
    HistoricalEvaluationArchive,
    HistoricalEvaluationOpenResponse,
    HistoricalEvaluationRecord,
)
from app.models.user import User
from app.schemas.evaluations.analysis_results import (
    AnalysisDashboardCollections,
    AnalysisDashboardComparison,
    AnalysisDashboardComparisonItem,
    AnalysisDashboardSummary,
    AnalysisDashboardTrendPoint,
    AnalysisDepartmentOption,
    AnalysisFeedbackBuckets,
    AnalysisOverviewCollections,
    AnalysisOverviewCriteriaBreakdown,
    AnalysisOverviewCriteriaSection,
    AnalysisOverviewSummary,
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
    AggregatedDepartmentResult,
    AggregatedUniversityResult,
    AnalysisAggregationResult,
    EvaluationAnalysisAggregationService,
)
from app.services.evaluations.analysis_runs import _period_labels
from app.services.evaluations.analysis_scopes import (
    AnalysisScopeRef,
    EvaluationAnalysisScopeService,
)
from app.services.evaluations.base import BaseEvaluationService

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
_UNMATERIALIZED_SCOPE_REASON = 'This scope does not expose materialized evaluation results yet.'
_DETAILS_UNAVAILABLE_FOR_ROLLUP_SCOPE_REASON = (
    'Template detail is unavailable for this rollup because its contributors do not share one '
    'compatible evaluation form template.'
)


@dataclass(frozen=True, slots=True)
class _RollupTemplateQuestion:
    template_question_id: int
    criterion_id: int | None
    prompt: str
    question_type: str
    order_index: int


@dataclass(frozen=True, slots=True)
class _RollupTemplateCriterion:
    criterion_id: int
    title: str
    description: str | None
    weight_pct: float
    order_index: int


@dataclass(frozen=True, slots=True)
class _RollupTemplateBinding:
    evaluator_role: AnalysisEvaluatorRole
    template_id: int | None
    template_name: str
    template_version_id: int | None
    template_version_number: int | None
    scale_max: float | None
    criteria: tuple[_RollupTemplateCriterion, ...]
    questions: tuple[_RollupTemplateQuestion, ...]


@dataclass(frozen=True, slots=True)
class _RollupTemplateBundle:
    mode: TemplateMode
    bindings_by_role: dict[AnalysisEvaluatorRole, _RollupTemplateBinding]

    @property
    def detail_signature(self) -> tuple[object, ...]:
        fragments: list[object] = [self.mode.value]
        for role in (AnalysisEvaluatorRole.STUDENT, AnalysisEvaluatorRole.DEPARTMENT_HEAD):
            binding = self.bindings_by_role.get(role)
            if binding is None:
                fragments.append((role.value, None, None))
                continue
            fragments.append(
                (
                    role.value,
                    binding.template_id,
                    binding.template_version_id,
                    binding.template_version_number,
                )
            )
        return tuple(fragments)


@dataclass(frozen=True, slots=True)
class _RollupQuestionAccumulator:
    faculty_id: int
    template_question_id: int
    criterion_id: int | None
    evaluator_role: AnalysisEvaluatorRole
    quantitative_sum: Decimal
    response_count: int
    question_average: Decimal


@dataclass(frozen=True, slots=True)
class _RollupSubjectQuestionAccumulator:
    faculty_id: int
    subject_id: int
    template_question_id: int
    criterion_id: int | None
    evaluator_role: AnalysisEvaluatorRole
    quantitative_sum: Decimal
    response_count: int
    question_average: Decimal


@dataclass(frozen=True, slots=True)
class _RollupCriterionAccumulator:
    faculty_id: int
    criterion_id: int
    evaluator_role: AnalysisEvaluatorRole
    criterion_average: Decimal
    criterion_weight: Decimal
    criterion_weight_normalized: Decimal
    weighted_sum: Decimal
    question_count: int


@dataclass(frozen=True, slots=True)
class _RollupSubjectScore:
    subject_id: int
    overall_score: float | None
    quantitative_score_normalized: float | None
    response_count: int
    score_composition: AnalysisScoreComposition


@dataclass(slots=True)
class _RollupFacultySourceMetric:
    faculty_key: int
    linked_faculty_id: int | None
    display_name: str
    department_id: int | None
    quantitative_score_normalized: float | None
    quantitative_response_count: int
    question_rows_by_role: dict[AnalysisEvaluatorRole, list[_RollupQuestionAccumulator]]
    criterion_rows_by_role: dict[AnalysisEvaluatorRole, list[_RollupCriterionAccumulator]]
    subject_rows: list[_RollupSubjectQuestionAccumulator]
    qualitative_rows: list[
        EvaluationAnalysisQualitativeResponse | HistoricalEvaluationAnalysisResponse
    ]
    has_student_source: bool
    has_department_head_source: bool


@dataclass(frozen=True, slots=True)
class _RollupFacultyMetric:
    faculty_key: int
    linked_faculty_id: int | None
    display_name: str
    department_id: int | None
    quantitative_score_normalized: float | None
    qualitative_score: float | None
    overall_score: float | None
    dominant_sentiment: AnalysisSentimentLabel | None
    score_composition: AnalysisScoreComposition | None
    partial_fallback: bool
    low_confidence_response_count: int
    criterion_averages: dict[str, float]
    question_averages: dict[str, float]
    sentiment_distribution_summary: dict[str, object]
    top_keywords: list[dict[str, object]]
    response_count: int
    subject_scores: tuple[_RollupSubjectScore, ...]
    qualitative_rows: tuple[
        EvaluationAnalysisQualitativeResponse | HistoricalEvaluationAnalysisResponse, ...
    ]


@dataclass(frozen=True, slots=True)
class _RollupScopeBundle:
    scope: AnalysisScopeRef
    records_period: AnalysisResultPeriodMetadata
    faculty_metrics: dict[int, _RollupFacultyMetric]
    detail_bundle: _RollupTemplateBundle | None
    source_metrics: tuple[_RollupFacultySourceMetric, ...]
    department_results: tuple[AggregatedDepartmentResult, ...]
    university_result: AggregatedUniversityResult


@dataclass(frozen=True, slots=True)
class _ResolvedScopeSelection:
    resolved: _ResolvedResultRun
    rollup: _RollupScopeBundle | None = None


@dataclass(frozen=True, slots=True)
class _ResolvedResultRun:
    period: EvaluationPeriod | None
    run: EvaluationAnalysisRun | None
    selected_scope: AnalysisScopeRef | None = None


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
        await self._analysis_scope_service().ensure_period_scope_sources(period_id=period_id)
        await self.session.flush()

    def _analysis_scope_service(self) -> EvaluationAnalysisScopeService:
        return EvaluationAnalysisScopeService(session=self.session, settings=self.settings)

    def _aggregation_decimal(self, value) -> Decimal:
        return self._aggregation_helper()._to_decimal(value)

    def _quantize_decimal(self, value: Decimal | None) -> Decimal | None:
        if value is None:
            return None
        return self._aggregation_helper()._quantize(value)

    def _scale_max_for_likert(self, value: LikertScale | str | None) -> float | None:
        if value is None:
            return None
        if isinstance(value, str):
            try:
                value = LikertScale(value)
            except ValueError:
                return None
        scale_max = _LIKERT_SCALE_MAX.get(value)
        return float(scale_max) if scale_max is not None else None

    def _build_rollup_template_binding_from_payload(
        self,
        *,
        evaluator_role: AnalysisEvaluatorRole,
        template_id: int | None,
        template_name: str,
        template_version_id: int | None,
        template_version_number: int | None,
        likert_scale: LikertScale | str | None,
        payload: dict | None,
    ) -> _RollupTemplateBinding:
        raw_payload = payload if isinstance(payload, dict) else {}
        raw_criteria = raw_payload.get('criteria', [])
        raw_questions = raw_payload.get('questions', [])
        criteria = tuple(
            _RollupTemplateCriterion(
                criterion_id=int(item.get('id') or 0),
                title=str(item.get('title') or ''),
                description=item.get('description'),
                weight_pct=float(item.get('weight_pct') or 0.0),
                order_index=int(item.get('order_index') or 0),
            )
            for item in raw_criteria
            if isinstance(item, dict) and item.get('id') is not None
        )
        questions = tuple(
            _RollupTemplateQuestion(
                template_question_id=int(item.get('id') or 0),
                criterion_id=(
                    int(item.get('criterion_id')) if item.get('criterion_id') is not None else None
                ),
                prompt=str(item.get('prompt') or ''),
                question_type=str(item.get('type') or ''),
                order_index=int(item.get('order_index') or 0),
            )
            for item in raw_questions
            if isinstance(item, dict) and item.get('id') is not None
        )
        return _RollupTemplateBinding(
            evaluator_role=evaluator_role,
            template_id=template_id,
            template_name=template_name,
            template_version_id=template_version_id,
            template_version_number=template_version_number,
            scale_max=self._scale_max_for_likert(likert_scale),
            criteria=tuple(sorted(criteria, key=lambda item: item.order_index)),
            questions=tuple(sorted(questions, key=lambda item: item.order_index)),
        )

    def _build_rollup_template_binding_from_template(
        self,
        *,
        evaluator_role: AnalysisEvaluatorRole,
        template: EvaluationTemplate,
        template_version_id: int | None,
        template_version_number: int | None,
    ) -> _RollupTemplateBinding:
        payload = {
            'criteria': [
                {
                    'id': int(criterion.id),
                    'title': criterion.title,
                    'description': criterion.description,
                    'weight_pct': float(criterion.weight_pct),
                    'order_index': int(criterion.order_index),
                }
                for criterion in sorted(template.criteria, key=lambda item: int(item.order_index))
            ],
            'questions': [
                {
                    'id': int(question.id),
                    'criterion_id': (
                        int(question.criterion_id) if question.criterion_id is not None else None
                    ),
                    'prompt': question.prompt,
                    'type': question.type.value,
                    'order_index': int(question.order_index),
                }
                for question in sorted(template.questions, key=lambda item: int(item.order_index))
            ],
        }
        return self._build_rollup_template_binding_from_payload(
            evaluator_role=evaluator_role,
            template_id=int(template.id),
            template_name=template.name,
            template_version_id=template_version_id,
            template_version_number=template_version_number,
            likert_scale=template.likert_scale,
            payload=payload,
        )

    def _build_rollup_template_bundle_for_period(
        self,
        *,
        period: EvaluationPeriod,
    ) -> _RollupTemplateBundle:
        bindings_by_role: dict[AnalysisEvaluatorRole, _RollupTemplateBinding] = {}
        for assignment in period.assignments:
            role = AnalysisEvaluatorRole(assignment.evaluator_role.value)
            template = assignment.template
            template_version = assignment.template_version
            if template_version is not None and isinstance(template_version.payload, dict):
                bindings_by_role[role] = self._build_rollup_template_binding_from_payload(
                    evaluator_role=role,
                    template_id=int(template.id) if template is not None else None,
                    template_name=template.name if template is not None else '',
                    template_version_id=int(template_version.id),
                    template_version_number=int(template_version.version_number),
                    likert_scale=(template.likert_scale if template is not None else None),
                    payload=template_version.payload,
                )
            elif template is not None:
                bindings_by_role[role] = self._build_rollup_template_binding_from_template(
                    evaluator_role=role,
                    template=template,
                    template_version_id=(
                        int(template_version.id) if template_version is not None else None
                    ),
                    template_version_number=(
                        int(template_version.version_number)
                        if template_version is not None
                        else int(template.version)
                    ),
                )
        return _RollupTemplateBundle(
            mode=period.template_mode,
            bindings_by_role=bindings_by_role,
        )

    def _build_rollup_template_bundle_for_archive(
        self,
        *,
        archive: HistoricalEvaluationArchive,
    ) -> _RollupTemplateBundle:
        if archive.template_version is not None and isinstance(
            archive.template_version.payload, dict
        ):
            student_binding = self._build_rollup_template_binding_from_payload(
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                template_id=int(archive.template_id),
                template_name=archive.template_name_snapshot,
                template_version_id=int(archive.template_version.id),
                template_version_number=int(archive.template_version.version_number),
                likert_scale=(
                    archive.template.likert_scale if archive.template is not None else None
                ),
                payload=archive.template_version.payload,
            )
        elif archive.template is not None:
            student_binding = self._build_rollup_template_binding_from_template(
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                template=archive.template,
                template_version_id=(
                    int(archive.template_version.id)
                    if archive.template_version is not None
                    else None
                ),
                template_version_number=int(archive.template_version_number),
            )
        else:
            student_binding = self._build_rollup_template_binding_from_payload(
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                template_id=int(archive.template_id),
                template_name=archive.template_name_snapshot,
                template_version_id=(
                    int(archive.template_version.id)
                    if archive.template_version is not None
                    else None
                ),
                template_version_number=int(archive.template_version_number),
                likert_scale=LikertScale.FIVE_POINT,
                payload={'criteria': [], 'questions': []},
            )
        return _RollupTemplateBundle(
            mode=TemplateMode.SHARED,
            bindings_by_role={AnalysisEvaluatorRole.STUDENT: student_binding},
        )

    def _rollup_bundle_matches_source(
        self,
        *,
        bundle: _RollupTemplateBundle,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> bool:
        if evaluator_source is AnalysisResultEvaluatorSource.STUDENT:
            return AnalysisEvaluatorRole.STUDENT in bundle.bindings_by_role
        if evaluator_source is AnalysisResultEvaluatorSource.DEPARTMENT_HEAD:
            return AnalysisEvaluatorRole.DEPARTMENT_HEAD in bundle.bindings_by_role
        if bundle.mode is TemplateMode.SEPARATE:
            return (
                AnalysisEvaluatorRole.STUDENT in bundle.bindings_by_role
                and AnalysisEvaluatorRole.DEPARTMENT_HEAD in bundle.bindings_by_role
            )
        return bool(bundle.bindings_by_role)

    def _resolve_rollup_detail_bundle(
        self,
        *,
        bundles: list[_RollupTemplateBundle],
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> _RollupTemplateBundle | None:
        if not bundles:
            return None
        first_bundle = bundles[0]
        if not self._rollup_bundle_matches_source(
            bundle=first_bundle,
            evaluator_source=evaluator_source,
        ):
            return None
        if evaluator_source is AnalysisResultEvaluatorSource.COMBINED:
            reference_signature = first_bundle.detail_signature
            if any(
                (
                    not self._rollup_bundle_matches_source(
                        bundle=bundle, evaluator_source=evaluator_source
                    )
                )
                or bundle.detail_signature != reference_signature
                for bundle in bundles[1:]
            ):
                return None
            return first_bundle

        role = self._evaluator_role_filter(evaluator_source)
        if role is None:
            return None
        reference_binding = first_bundle.bindings_by_role.get(role)
        if reference_binding is None:
            return None
        reference_signature = (
            first_bundle.mode.value,
            reference_binding.template_id,
            reference_binding.template_version_id,
            reference_binding.template_version_number,
        )
        for bundle in bundles[1:]:
            if not self._rollup_bundle_matches_source(
                bundle=bundle, evaluator_source=evaluator_source
            ):
                return None
            binding = bundle.bindings_by_role.get(role)
            if binding is None:
                return None
            signature = (
                bundle.mode.value,
                binding.template_id,
                binding.template_version_id,
                binding.template_version_number,
            )
            if signature != reference_signature:
                return None
        return first_bundle

    def _criterion_titles_from_rollup_bundle(
        self,
        detail_bundle: _RollupTemplateBundle | None,
    ) -> dict[int, str]:
        if detail_bundle is None:
            return {}
        titles: dict[int, str] = {}
        for binding in detail_bundle.bindings_by_role.values():
            for criterion in binding.criteria:
                titles[int(criterion.criterion_id)] = criterion.title
        return titles

    async def _load_rollup_scope_sources(
        self,
        *,
        university_id: int,
        scope_ref: AnalysisScopeRef,
    ) -> tuple[list[_ResolvedResultRun], list[HistoricalEvaluationArchive]]:
        scope_sources = await self._analysis_scope_service().scope_sources_for_scope(
            scope_id=scope_ref.scope_id
        )

        live_runs: list[_ResolvedResultRun] = []
        period_ids = [
            int(source.period_id)
            for source in scope_sources
            if source.source_kind is AnalysisScopeSourceKind.LIVE_PERIOD
            and source.period_id is not None
        ]
        for period_id in period_ids:
            resolved = await self._resolve_run_for_university(
                university_id=university_id,
                period_id=period_id,
                scope_id=None,
            )
            if resolved.run is not None:
                live_runs.append(resolved)

        archive_ids = [
            int(source.historical_archive_id)
            for source in scope_sources
            if (
                source.source_kind is AnalysisScopeSourceKind.HISTORICAL_ARCHIVE
                and source.historical_archive_id is not None
            )
        ]
        if not archive_ids:
            return live_runs, []

        archives = (
            (
                await self.session.execute(
                    select(HistoricalEvaluationArchive)
                    .options(
                        selectinload(HistoricalEvaluationArchive.records).selectinload(
                            HistoricalEvaluationRecord.sections
                        ),
                        selectinload(HistoricalEvaluationArchive.records)
                        .selectinload(HistoricalEvaluationRecord.open_responses)
                        .selectinload(HistoricalEvaluationOpenResponse.analyzed_response)
                        .selectinload(HistoricalEvaluationAnalysisResponse.keyphrases),
                        selectinload(HistoricalEvaluationArchive.analyzed_responses).selectinload(
                            HistoricalEvaluationAnalysisResponse.keyphrases
                        ),
                        selectinload(HistoricalEvaluationArchive.template).selectinload(
                            EvaluationTemplate.criteria
                        ),
                        selectinload(HistoricalEvaluationArchive.template).selectinload(
                            EvaluationTemplate.questions
                        ),
                        selectinload(HistoricalEvaluationArchive.template_version),
                    )
                    .where(
                        HistoricalEvaluationArchive.id.in_(archive_ids),
                        HistoricalEvaluationArchive.university_id == university_id,
                        HistoricalEvaluationArchive.analysis_status
                        == HistoricalEvaluationAnalysisStatus.ANALYZED,
                    )
                    .order_by(HistoricalEvaluationArchive.id.asc())
                )
            )
            .scalars()
            .all()
        )
        return live_runs, list(archives)

    def _role_context_from_rollup_binding(
        self,
        *,
        binding: _RollupTemplateBinding,
    ):
        question_to_criterion = {
            question.template_question_id: int(question.criterion_id)
            for question in binding.questions
            if question.question_type == QuestionType.LIKERT.value
            and question.criterion_id is not None
        }
        criterion_weights = {
            criterion.criterion_id: self._aggregation_decimal(criterion.weight_pct)
            for criterion in binding.criteria
        }
        scale_max = (
            self._aggregation_decimal(binding.scale_max)
            if binding.scale_max is not None
            else Decimal('5')
        )
        return SimpleNamespace(
            scale_max=scale_max,
            question_to_criterion=question_to_criterion,
            criterion_weights=criterion_weights,
        )

    def _historical_faculty_key(
        self,
        *,
        record: HistoricalEvaluationRecord,
        synthetic_ids: dict[str, int],
    ) -> tuple[int, int | None, str]:
        if record.faculty_user_id is not None:
            faculty_id = int(record.faculty_user_id)
            display_name = (
                self._full_name_from_fragments(
                    record.faculty_first_name,
                    record.faculty_last_name,
                )
                or f'Faculty {faculty_id}'
            )
            return faculty_id, faculty_id, display_name

        raw_key = (
            f'{record.faculty_school_id or ""}|'
            f'{record.faculty_last_name or ""}|'
            f'{record.faculty_first_name or ""}'
        ).strip()
        faculty_key = synthetic_ids.get(raw_key)
        if faculty_key is None:
            faculty_key = -1 * (len(synthetic_ids) + 1)
            synthetic_ids[raw_key] = faculty_key
        display_name = self._full_name_from_fragments(
            record.faculty_first_name,
            record.faculty_last_name,
        ) or (record.faculty_school_id or f'Historical Faculty {abs(faculty_key)}')
        return faculty_key, None, display_name

    def _full_name_from_fragments(
        self,
        first_name: str | None,
        last_name: str | None,
    ) -> str:
        return ' '.join(fragment for fragment in [first_name, last_name] if fragment).strip()

    def _parse_rollup_rating_values(self, value: str) -> list[int]:
        normalized = str(value or '').strip()
        if not normalized:
            return []
        try:
            return [int(part.strip()) for part in normalized.split(',') if part.strip()]
        except ValueError:
            return []

    def _weighted_mean(
        self,
        values: list[tuple[float, int]],
    ) -> float | None:
        weighted_total = Decimal('0')
        total_weight = 0
        for value, weight in values:
            if weight <= 0:
                continue
            weighted_total += self._aggregation_decimal(value) * Decimal(weight)
            total_weight += int(weight)
        if total_weight <= 0:
            return None
        return self._as_float(self._quantize_decimal(weighted_total / Decimal(total_weight)))

    def _rollup_question_rows_from_live(
        self,
        rows: list[EvaluationAnalysisQuantitativeAccumulator],
    ) -> list[_RollupQuestionAccumulator]:
        return [
            _RollupQuestionAccumulator(
                faculty_id=int(row.faculty_id),
                template_question_id=int(row.template_question_id),
                criterion_id=int(row.criterion_id) if row.criterion_id is not None else None,
                evaluator_role=row.evaluator_role,
                quantitative_sum=self._aggregation_decimal(row.quantitative_sum),
                response_count=int(row.response_count),
                question_average=self._aggregation_decimal(row.question_average),
            )
            for row in rows
        ]

    def _rollup_subject_rows_from_live(
        self,
        rows: list[EvaluationAnalysisSubjectQuantitativeAccumulator],
    ) -> list[_RollupSubjectQuestionAccumulator]:
        return [
            _RollupSubjectQuestionAccumulator(
                faculty_id=int(row.faculty_id),
                subject_id=int(row.subject_id),
                template_question_id=int(row.template_question_id),
                criterion_id=int(row.criterion_id) if row.criterion_id is not None else None,
                evaluator_role=row.evaluator_role,
                quantitative_sum=self._aggregation_decimal(row.quantitative_sum),
                response_count=int(row.response_count),
                question_average=self._aggregation_decimal(row.question_average),
            )
            for row in rows
        ]

    def _rollup_criterion_rows_from_live(
        self,
        rows: list[EvaluationAnalysisQuantitativeCriterionAccumulator],
    ) -> list[_RollupCriterionAccumulator]:
        return [
            _RollupCriterionAccumulator(
                faculty_id=int(row.faculty_id),
                criterion_id=int(row.criterion_id),
                evaluator_role=row.evaluator_role,
                criterion_average=self._aggregation_decimal(row.criterion_average),
                criterion_weight=self._aggregation_decimal(row.criterion_weight),
                criterion_weight_normalized=self._aggregation_decimal(
                    row.criterion_weight_normalized
                ),
                weighted_sum=self._aggregation_decimal(row.weighted_sum),
                question_count=int(row.question_count),
            )
            for row in rows
        ]

    def _max_response_count_from_question_rows(
        self,
        rows: list[_RollupQuestionAccumulator],
    ) -> int:
        if not rows:
            return 0
        return max(int(row.response_count) for row in rows)

    async def _load_live_rollup_source_metrics(
        self,
        *,
        resolved: _ResolvedResultRun,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> tuple[_RollupTemplateBundle, list[_RollupFacultySourceMetric]]:
        period = resolved.period
        run = resolved.run
        if period is None or run is None:
            return (
                _RollupTemplateBundle(mode=TemplateMode.SHARED, bindings_by_role={}),
                [],
            )

        bundle = self._build_rollup_template_bundle_for_period(period=period)
        role_filter = self._evaluator_role_filter(evaluator_source)

        question_rows_by_role: dict[AnalysisEvaluatorRole, list[_RollupQuestionAccumulator]] = {}
        criterion_rows_by_role: dict[AnalysisEvaluatorRole, list[_RollupCriterionAccumulator]] = {}
        for role in (AnalysisEvaluatorRole.STUDENT, AnalysisEvaluatorRole.DEPARTMENT_HEAD):
            if role_filter is not None and role is not role_filter:
                continue
            if role not in bundle.bindings_by_role:
                continue
            live_question_rows = (
                (
                    await self.session.execute(
                        select(EvaluationAnalysisQuantitativeAccumulator).where(
                            EvaluationAnalysisQuantitativeAccumulator.run_id == run.id,
                            EvaluationAnalysisQuantitativeAccumulator.evaluator_role == role,
                        )
                    )
                )
                .scalars()
                .all()
            )
            question_rows_by_role[role] = self._rollup_question_rows_from_live(
                list(live_question_rows)
            )

            live_criterion_rows = (
                (
                    await self.session.execute(
                        select(EvaluationAnalysisQuantitativeCriterionAccumulator).where(
                            EvaluationAnalysisQuantitativeCriterionAccumulator.run_id == run.id,
                            EvaluationAnalysisQuantitativeCriterionAccumulator.evaluator_role
                            == role,
                        )
                    )
                )
                .scalars()
                .all()
            )
            criterion_rows_by_role[role] = self._rollup_criterion_rows_from_live(
                list(live_criterion_rows)
            )

        subject_rows: list[_RollupSubjectQuestionAccumulator] = []
        if evaluator_source is not AnalysisResultEvaluatorSource.DEPARTMENT_HEAD and (
            AnalysisEvaluatorRole.STUDENT in bundle.bindings_by_role
        ):
            live_subject_rows = (
                (
                    await self.session.execute(
                        select(EvaluationAnalysisSubjectQuantitativeAccumulator).where(
                            EvaluationAnalysisSubjectQuantitativeAccumulator.run_id == run.id,
                            EvaluationAnalysisSubjectQuantitativeAccumulator.evaluator_role
                            == AnalysisEvaluatorRole.STUDENT,
                        )
                    )
                )
                .scalars()
                .all()
            )
            subject_rows = self._rollup_subject_rows_from_live(list(live_subject_rows))

        qualitative_rows = await self._load_scope_qualitative_rows(
            run_id=run.id,
            faculty_ids=None,
            evaluator_source=evaluator_source,
        )

        qualitative_by_faculty: dict[
            int, list[EvaluationAnalysisQualitativeResponse | HistoricalEvaluationAnalysisResponse]
        ] = defaultdict(list)
        for row in qualitative_rows:
            qualitative_by_faculty[int(row.faculty_id)].append(row)

        faculty_ids = sorted(
            set(qualitative_by_faculty)
            | {int(row.faculty_id) for rows in question_rows_by_role.values() for row in rows}
        )

        helper = self._aggregation_helper()
        metrics: list[_RollupFacultySourceMetric] = []
        for faculty_id in faculty_ids:
            student_question_rows = list(
                row
                for row in question_rows_by_role.get(AnalysisEvaluatorRole.STUDENT, [])
                if row.faculty_id == faculty_id
            )
            department_question_rows = list(
                row
                for row in question_rows_by_role.get(AnalysisEvaluatorRole.DEPARTMENT_HEAD, [])
                if row.faculty_id == faculty_id
            )
            student_criterion_rows = list(
                row
                for row in criterion_rows_by_role.get(AnalysisEvaluatorRole.STUDENT, [])
                if row.faculty_id == faculty_id
            )
            department_criterion_rows = list(
                row
                for row in criterion_rows_by_role.get(AnalysisEvaluatorRole.DEPARTMENT_HEAD, [])
                if row.faculty_id == faculty_id
            )
            if (
                bundle.mode is TemplateMode.SEPARATE
                and evaluator_source is AnalysisResultEvaluatorSource.COMBINED
            ):
                quantitative_score_normalized = self._as_float(
                    helper._build_separate_quantitative_values(
                        student_question_rows=student_question_rows,
                        department_question_rows=department_question_rows,
                        student_criterion_rows=student_criterion_rows,
                        department_criterion_rows=department_criterion_rows,
                        student_context=self._role_context_from_rollup_binding(
                            binding=bundle.bindings_by_role[AnalysisEvaluatorRole.STUDENT]
                        ),
                        department_context=self._role_context_from_rollup_binding(
                            binding=bundle.bindings_by_role[AnalysisEvaluatorRole.DEPARTMENT_HEAD]
                        ),
                        base_score_composition=AnalysisScoreComposition.COMPOSITE,
                    )[3]
                )
                quantitative_response_count = self._max_response_count_from_question_rows(
                    student_question_rows
                ) + self._max_response_count_from_question_rows(department_question_rows)
            else:
                if evaluator_source is AnalysisResultEvaluatorSource.COMBINED:
                    scoped_rows = student_question_rows + department_question_rows
                    scoped_role = (
                        AnalysisEvaluatorRole.STUDENT
                        if AnalysisEvaluatorRole.STUDENT in bundle.bindings_by_role
                        else AnalysisEvaluatorRole.DEPARTMENT_HEAD
                    )
                else:
                    scoped_role = (
                        AnalysisEvaluatorRole.STUDENT
                        if evaluator_source is not AnalysisResultEvaluatorSource.DEPARTMENT_HEAD
                        else AnalysisEvaluatorRole.DEPARTMENT_HEAD
                    )
                    scoped_rows = (
                        student_question_rows
                        if scoped_role is AnalysisEvaluatorRole.STUDENT
                        else department_question_rows
                    )
                if scoped_rows and scoped_role in bundle.bindings_by_role:
                    quantitative_score_normalized = self._as_float(
                        helper._build_shared_quantitative_values(
                            question_rows=scoped_rows,
                            context=self._role_context_from_rollup_binding(
                                binding=bundle.bindings_by_role[scoped_role]
                            ),
                        )[3]
                    )
                    if evaluator_source is AnalysisResultEvaluatorSource.COMBINED:
                        quantitative_response_count = self._max_response_count_from_question_rows(
                            student_question_rows
                        ) + self._max_response_count_from_question_rows(department_question_rows)
                    else:
                        quantitative_response_count = self._max_response_count_from_question_rows(
                            scoped_rows
                        )
                else:
                    quantitative_score_normalized = None
                    quantitative_response_count = 0

            if quantitative_response_count <= 0 and qualitative_by_faculty.get(faculty_id):
                quantitative_response_count = len(
                    {
                        int(getattr(row, 'response_id', getattr(row, 'record_id', row.id)))
                        for row in qualitative_by_faculty[faculty_id]
                    }
                )

            metrics.append(
                _RollupFacultySourceMetric(
                    faculty_key=faculty_id,
                    linked_faculty_id=faculty_id,
                    display_name=f'Faculty {faculty_id}',
                    department_id=None,
                    quantitative_score_normalized=quantitative_score_normalized,
                    quantitative_response_count=quantitative_response_count,
                    question_rows_by_role={
                        AnalysisEvaluatorRole.STUDENT: student_question_rows,
                        AnalysisEvaluatorRole.DEPARTMENT_HEAD: department_question_rows,
                    },
                    criterion_rows_by_role={
                        AnalysisEvaluatorRole.STUDENT: student_criterion_rows,
                        AnalysisEvaluatorRole.DEPARTMENT_HEAD: department_criterion_rows,
                    },
                    subject_rows=[row for row in subject_rows if int(row.faculty_id) == faculty_id],
                    qualitative_rows=list(qualitative_by_faculty.get(faculty_id, [])),
                    has_student_source=bool(student_question_rows)
                    or any(
                        getattr(row, 'evaluator_role', None) is AnalysisEvaluatorRole.STUDENT
                        for row in qualitative_by_faculty.get(faculty_id, [])
                    ),
                    has_department_head_source=bool(department_question_rows)
                    or any(
                        getattr(row, 'evaluator_role', None)
                        is AnalysisEvaluatorRole.DEPARTMENT_HEAD
                        for row in qualitative_by_faculty.get(faculty_id, [])
                    ),
                )
            )

        return bundle, metrics

    async def _load_historical_rollup_source_metrics(
        self,
        *,
        archive: HistoricalEvaluationArchive,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> tuple[_RollupTemplateBundle, list[_RollupFacultySourceMetric]]:
        bundle = self._build_rollup_template_bundle_for_archive(archive=archive)
        if evaluator_source is AnalysisResultEvaluatorSource.DEPARTMENT_HEAD:
            return bundle, []

        student_binding = bundle.bindings_by_role.get(AnalysisEvaluatorRole.STUDENT)
        if student_binding is None:
            return bundle, []

        helper = self._aggregation_helper()
        role_context = self._role_context_from_rollup_binding(binding=student_binding)
        criteria_by_section_number = {
            index: criterion for index, criterion in enumerate(student_binding.criteria, start=1)
        }
        questions_by_criterion_id: dict[int, list[_RollupTemplateQuestion]] = defaultdict(list)
        for question in student_binding.questions:
            if (
                question.question_type == QuestionType.LIKERT.value
                and question.criterion_id is not None
            ):
                questions_by_criterion_id[int(question.criterion_id)].append(question)
        for question_list in questions_by_criterion_id.values():
            question_list.sort(key=lambda item: item.order_index)

        synthetic_ids: dict[str, int] = {}
        record_scope_map: dict[int, tuple[int, int | None, str]] = {}
        question_pool: dict[tuple[int, int], tuple[Decimal, int, int | None]] = {}
        subject_question_pool: dict[tuple[int, int, int], tuple[Decimal, int, int | None]] = {}
        faculty_record_counts: dict[int, int] = defaultdict(int)
        display_name_by_faculty: dict[int, str] = {}
        qualitative_rows_by_faculty: dict[
            int, list[EvaluationAnalysisQualitativeResponse | HistoricalEvaluationAnalysisResponse]
        ] = defaultdict(list)

        for record in archive.records:
            faculty_key, linked_faculty_id, display_name = self._historical_faculty_key(
                record=record,
                synthetic_ids=synthetic_ids,
            )
            record_scope_map[int(record.id)] = (faculty_key, linked_faculty_id, display_name)
            display_name_by_faculty[faculty_key] = display_name
            faculty_record_counts[faculty_key] += 1

            sections_by_number = {
                int(section.section_number): section for section in record.sections
            }
            for section_number, criterion in criteria_by_section_number.items():
                section = sections_by_number.get(section_number)
                if section is None:
                    continue
                values = self._parse_rollup_rating_values(section.rating_values_csv)
                if not values:
                    continue
                questions = questions_by_criterion_id.get(int(criterion.criterion_id), [])
                for question, rating_value in zip(questions, values, strict=False):
                    pool_key = (faculty_key, int(question.template_question_id))
                    current_sum, current_count, current_criterion_id = question_pool.get(
                        pool_key,
                        (Decimal('0'), 0, question.criterion_id),
                    )
                    question_pool[pool_key] = (
                        current_sum + Decimal(rating_value),
                        current_count + 1,
                        current_criterion_id,
                    )
                    if record.subject_id is not None:
                        subject_pool_key = (
                            faculty_key,
                            int(record.subject_id),
                            int(question.template_question_id),
                        )
                        (
                            subject_sum,
                            subject_count,
                            subject_criterion_id,
                        ) = subject_question_pool.get(
                            subject_pool_key,
                            (Decimal('0'), 0, question.criterion_id),
                        )
                        subject_question_pool[subject_pool_key] = (
                            subject_sum + Decimal(rating_value),
                            subject_count + 1,
                            subject_criterion_id,
                        )

        for row in archive.analyzed_responses:
            faculty_key: int | None = None
            linked_faculty_id: int | None = None
            display_name = ''
            if row.record_id in record_scope_map:
                faculty_key, linked_faculty_id, display_name = record_scope_map[int(row.record_id)]
            elif row.record is not None:
                faculty_key, linked_faculty_id, display_name = self._historical_faculty_key(
                    record=row.record,
                    synthetic_ids=synthetic_ids,
                )
            if faculty_key is None:
                continue
            display_name_by_faculty[faculty_key] = display_name
            qualitative_rows_by_faculty[faculty_key].append(row)

        faculty_keys = sorted(set(faculty_record_counts) | set(qualitative_rows_by_faculty))
        metrics: list[_RollupFacultySourceMetric] = []
        for faculty_key in faculty_keys:
            scoped_question_rows = [
                _RollupQuestionAccumulator(
                    faculty_id=faculty_key,
                    template_question_id=question_id,
                    criterion_id=criterion_id,
                    evaluator_role=AnalysisEvaluatorRole.STUDENT,
                    quantitative_sum=total_sum,
                    response_count=response_count,
                    question_average=helper._quantize(total_sum / Decimal(response_count)),
                )
                for (row_faculty_key, question_id), (
                    total_sum,
                    response_count,
                    criterion_id,
                ) in sorted(question_pool.items())
                if row_faculty_key == faculty_key and response_count > 0
            ]

            quantitative_score_normalized = None
            if scoped_question_rows:
                quantitative_score_normalized = self._as_float(
                    helper._build_shared_quantitative_values(
                        question_rows=scoped_question_rows,
                        context=role_context,
                    )[3]
                )

            scoped_subject_rows = [
                _RollupSubjectQuestionAccumulator(
                    faculty_id=faculty_key,
                    subject_id=subject_id,
                    template_question_id=question_id,
                    criterion_id=criterion_id,
                    evaluator_role=AnalysisEvaluatorRole.STUDENT,
                    quantitative_sum=total_sum,
                    response_count=response_count,
                    question_average=helper._quantize(total_sum / Decimal(response_count)),
                )
                for (row_faculty_key, subject_id, question_id), (
                    total_sum,
                    response_count,
                    criterion_id,
                ) in sorted(subject_question_pool.items())
                if row_faculty_key == faculty_key and response_count > 0
            ]

            linked_faculty_id = next(
                (
                    candidate_linked_id
                    for (
                        candidate_faculty_key,
                        candidate_linked_id,
                        _candidate_name,
                    ) in record_scope_map.values()
                    if candidate_faculty_key == faculty_key
                ),
                None,
            )

            metrics.append(
                _RollupFacultySourceMetric(
                    faculty_key=faculty_key,
                    linked_faculty_id=linked_faculty_id,
                    display_name=display_name_by_faculty.get(
                        faculty_key,
                        f'Historical Faculty {abs(faculty_key)}',
                    ),
                    department_id=None,
                    quantitative_score_normalized=quantitative_score_normalized,
                    quantitative_response_count=int(faculty_record_counts.get(faculty_key, 0)),
                    question_rows_by_role={
                        AnalysisEvaluatorRole.STUDENT: scoped_question_rows,
                        AnalysisEvaluatorRole.DEPARTMENT_HEAD: [],
                    },
                    criterion_rows_by_role={
                        AnalysisEvaluatorRole.STUDENT: [],
                        AnalysisEvaluatorRole.DEPARTMENT_HEAD: [],
                    },
                    subject_rows=scoped_subject_rows,
                    qualitative_rows=list(qualitative_rows_by_faculty.get(faculty_key, [])),
                    has_student_source=bool(scoped_question_rows)
                    or bool(qualitative_rows_by_faculty.get(faculty_key)),
                    has_department_head_source=False,
                )
            )

        return bundle, metrics

    async def _linked_faculty_metadata(
        self,
        *,
        faculty_ids: list[int],
    ) -> dict[int, tuple[str, int | None]]:
        if not faculty_ids:
            return {}
        rows = (
            await self.session.execute(
                select(User.id, User.first_name, User.last_name, User.department_id).where(
                    User.id.in_(faculty_ids)
                )
            )
        ).all()
        return {
            int(user_id): (
                self._full_name_from_fragments(first_name, last_name) or f'Faculty {user_id}',
                int(department_id) if department_id is not None else None,
            )
            for user_id, first_name, last_name, department_id in rows
        }

    async def _department_counts_for_university(
        self,
        *,
        university_id: int,
    ) -> tuple[dict[int, int], dict[int, str]]:
        counts_rows = (
            await self.session.execute(
                select(User.department_id, Department.name, User.id)
                .join(Department, Department.id == User.department_id)
                .where(
                    User.university_id == university_id,
                    User.department_id.is_not(None),
                )
                .order_by(Department.name.asc(), User.id.asc())
            )
        ).all()
        department_counts: dict[int, set[int]] = defaultdict(set)
        department_names: dict[int, str] = {}
        for department_id, department_name, user_id in counts_rows:
            if department_id is None:
                continue
            department_counts[int(department_id)].add(int(user_id))
            department_names[int(department_id)] = department_name
        return (
            {department_id: len(user_ids) for department_id, user_ids in department_counts.items()},
            department_names,
        )

    def _build_rollup_overall_score(
        self,
        *,
        quantitative_score_normalized: float | None,
        qualitative_score: float | None,
    ) -> tuple[float | None, AnalysisScoreComposition | None, bool]:
        if quantitative_score_normalized is not None and qualitative_score is not None:
            return (
                self._as_float(
                    self._quantize_decimal(
                        (
                            self._aggregation_decimal(quantitative_score_normalized)
                            * NUMERICAL_SCORE_WEIGHT
                        )
                        + (self._aggregation_decimal(qualitative_score) * QUALITATIVE_SCORE_WEIGHT)
                    )
                ),
                AnalysisScoreComposition.COMPOSITE,
                False,
            )
        if quantitative_score_normalized is not None:
            return (
                quantitative_score_normalized,
                AnalysisScoreComposition.QUANTITATIVE_ONLY,
                True,
            )
        if qualitative_score is not None:
            return (
                qualitative_score,
                AnalysisScoreComposition.QUALITATIVE_ONLY,
                False,
            )
        return (None, None, False)

    def _build_subject_scores_for_rollup(
        self,
        *,
        metrics: list[_RollupFacultySourceMetric],
        detail_bundle: _RollupTemplateBundle | None,
    ) -> tuple[_RollupSubjectScore, ...]:
        if detail_bundle is None:
            return ()
        student_binding = detail_bundle.bindings_by_role.get(AnalysisEvaluatorRole.STUDENT)
        if student_binding is None:
            return ()
        helper = self._aggregation_helper()
        subject_rows = [row for metric in metrics for row in metric.subject_rows]
        if not subject_rows:
            return ()
        subject_results = helper._build_subject_results(
            role_contexts={
                AnalysisEvaluatorRole.STUDENT: self._role_context_from_rollup_binding(
                    binding=student_binding
                )
            },
            subject_question_rows=subject_rows,
        )
        response_counts: dict[int, int] = defaultdict(int)
        for row in subject_rows:
            response_counts[int(row.subject_id)] = max(
                response_counts[int(row.subject_id)],
                int(row.response_count),
            )
        return tuple(
            _RollupSubjectScore(
                subject_id=int(result.subject_id),
                overall_score=self._as_float(result.overall_score),
                quantitative_score_normalized=self._as_float(result.quantitative_score_normalized),
                response_count=int(response_counts.get(int(result.subject_id), 0)),
                score_composition=result.score_composition,
            )
            for result in subject_results
        )

    async def _build_rollup_scope_bundle(
        self,
        *,
        university_id: int,
        scope_ref: AnalysisScopeRef,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> _RollupScopeBundle:
        live_runs, historical_archives = await self._load_rollup_scope_sources(
            university_id=university_id,
            scope_ref=scope_ref,
        )
        source_metrics: list[_RollupFacultySourceMetric] = []
        source_bundles: list[_RollupTemplateBundle] = []
        for resolved in live_runs:
            bundle, metrics = await self._load_live_rollup_source_metrics(
                resolved=resolved,
                evaluator_source=evaluator_source,
            )
            if metrics:
                source_bundles.append(bundle)
                source_metrics.extend(metrics)
        for archive in historical_archives:
            bundle, metrics = await self._load_historical_rollup_source_metrics(
                archive=archive,
                evaluator_source=evaluator_source,
            )
            if metrics:
                source_bundles.append(bundle)
                source_metrics.extend(metrics)

        detail_bundle = self._resolve_rollup_detail_bundle(
            bundles=source_bundles,
            evaluator_source=evaluator_source,
        )
        linked_faculty_map = await self._linked_faculty_metadata(
            faculty_ids=sorted(
                {
                    int(metric.linked_faculty_id)
                    for metric in source_metrics
                    if metric.linked_faculty_id is not None
                }
            )
        )
        department_counts, department_names = await self._department_counts_for_university(
            university_id=university_id
        )

        for metric in source_metrics:
            if metric.linked_faculty_id is None:
                continue
            linked_display_name, linked_department_id = linked_faculty_map.get(
                int(metric.linked_faculty_id),
                (None, None),
            )
            if linked_display_name:
                metric.display_name = linked_display_name
            metric.department_id = linked_department_id

        grouped_metrics: dict[int, list[_RollupFacultySourceMetric]] = defaultdict(list)
        for metric in source_metrics:
            grouped_metrics[int(metric.faculty_key)].append(metric)

        helper = self._aggregation_helper()
        faculty_metrics: dict[int, _RollupFacultyMetric] = {}
        for faculty_key, metrics in grouped_metrics.items():
            linked_faculty_id = next(
                (
                    metric.linked_faculty_id
                    for metric in metrics
                    if metric.linked_faculty_id is not None
                ),
                None,
            )
            display_name = (
                linked_faculty_map.get(int(linked_faculty_id), (None, None))[0]
                if linked_faculty_id is not None
                else None
            ) or metrics[0].display_name
            department_id = (
                linked_faculty_map.get(int(linked_faculty_id), (None, None))[1]
                if linked_faculty_id is not None
                else None
            )

            qualitative_rows = [row for metric in metrics for row in metric.qualitative_rows]
            qualitative_result = helper._build_faculty_qualitative_result(
                faculty_id=abs(int(faculty_key)),
                qualitative_rows=qualitative_rows,
            )
            qualitative_score = (
                self._as_float(qualitative_result.result.qualitative_score)
                if qualitative_result is not None
                else None
            )
            dominant_sentiment = (
                qualitative_result.result.dominant_sentiment
                if qualitative_result is not None
                else None
            )
            sentiment_distribution_summary = (
                qualitative_result.result.sentiment_distribution_summary
                if qualitative_result is not None
                else helper._empty_sentiment_distribution_summary(total_skipped=0)
            )
            top_keywords = (
                qualitative_result.result.top_keywords if qualitative_result is not None else []
            )
            low_confidence_response_count = (
                qualitative_result.result.low_confidence_response_count
                if qualitative_result is not None
                else 0
            )

            if detail_bundle is not None:
                student_rows = [
                    row
                    for metric in metrics
                    for row in metric.question_rows_by_role.get(AnalysisEvaluatorRole.STUDENT, [])
                ]
                department_head_rows = [
                    row
                    for metric in metrics
                    for row in metric.question_rows_by_role.get(
                        AnalysisEvaluatorRole.DEPARTMENT_HEAD, []
                    )
                ]
                student_criterion_rows = [
                    row
                    for metric in metrics
                    for row in metric.criterion_rows_by_role.get(AnalysisEvaluatorRole.STUDENT, [])
                ]
                department_head_criterion_rows = [
                    row
                    for metric in metrics
                    for row in metric.criterion_rows_by_role.get(
                        AnalysisEvaluatorRole.DEPARTMENT_HEAD, []
                    )
                ]
                if (
                    detail_bundle.mode is TemplateMode.SEPARATE
                    and evaluator_source is AnalysisResultEvaluatorSource.COMBINED
                ):
                    (
                        question_averages,
                        criterion_averages,
                        _quantitative_score,
                        normalized_score,
                        _score_comp,
                    ) = helper._build_separate_quantitative_values(
                        student_question_rows=student_rows,
                        department_question_rows=department_head_rows,
                        student_criterion_rows=student_criterion_rows,
                        department_criterion_rows=department_head_criterion_rows,
                        student_context=self._role_context_from_rollup_binding(
                            binding=detail_bundle.bindings_by_role[AnalysisEvaluatorRole.STUDENT]
                        ),
                        department_context=self._role_context_from_rollup_binding(
                            binding=detail_bundle.bindings_by_role[
                                AnalysisEvaluatorRole.DEPARTMENT_HEAD
                            ]
                        ),
                        base_score_composition=AnalysisScoreComposition.COMPOSITE,
                    )
                    quantitative_score_normalized = self._as_float(normalized_score)
                else:
                    if evaluator_source is AnalysisResultEvaluatorSource.COMBINED:
                        scoped_rows = student_rows + department_head_rows
                        scoped_role = (
                            AnalysisEvaluatorRole.STUDENT
                            if AnalysisEvaluatorRole.STUDENT in detail_bundle.bindings_by_role
                            else AnalysisEvaluatorRole.DEPARTMENT_HEAD
                        )
                    else:
                        scoped_role = (
                            AnalysisEvaluatorRole.STUDENT
                            if evaluator_source is not AnalysisResultEvaluatorSource.DEPARTMENT_HEAD
                            else AnalysisEvaluatorRole.DEPARTMENT_HEAD
                        )
                        scoped_rows = (
                            student_rows
                            if scoped_role is AnalysisEvaluatorRole.STUDENT
                            else department_head_rows
                        )
                    scoped_binding = detail_bundle.bindings_by_role.get(scoped_role)
                    if scoped_rows and scoped_binding is not None:
                        (
                            question_averages,
                            criterion_averages,
                            _quantitative_score,
                            normalized_score,
                        ) = helper._build_shared_quantitative_values(
                            question_rows=scoped_rows,
                            context=self._role_context_from_rollup_binding(binding=scoped_binding),
                        )
                        quantitative_score_normalized = self._as_float(normalized_score)
                    else:
                        question_averages = {}
                        criterion_averages = {}
                        quantitative_score_normalized = None
            else:
                question_averages = {}
                criterion_averages = {}
                quantitative_score_normalized = self._weighted_mean(
                    [
                        (metric.quantitative_score_normalized, metric.quantitative_response_count)
                        for metric in metrics
                        if metric.quantitative_score_normalized is not None
                    ]
                )

            response_count = sum(metric.quantitative_response_count for metric in metrics)
            qualitative_response_count = len(
                {
                    int(getattr(row, 'response_id', getattr(row, 'record_id', row.id)))
                    for row in qualitative_rows
                }
            )
            response_count = max(response_count, qualitative_response_count)
            overall_score, score_composition, partial_fallback = self._build_rollup_overall_score(
                quantitative_score_normalized=quantitative_score_normalized,
                qualitative_score=qualitative_score,
            )
            faculty_metrics[faculty_key] = _RollupFacultyMetric(
                faculty_key=int(faculty_key),
                linked_faculty_id=linked_faculty_id,
                display_name=display_name,
                department_id=department_id,
                quantitative_score_normalized=quantitative_score_normalized,
                qualitative_score=qualitative_score,
                overall_score=overall_score,
                dominant_sentiment=dominant_sentiment,
                score_composition=score_composition,
                partial_fallback=partial_fallback,
                low_confidence_response_count=int(low_confidence_response_count),
                criterion_averages=criterion_averages,
                question_averages=question_averages,
                sentiment_distribution_summary=sentiment_distribution_summary,
                top_keywords=top_keywords,
                response_count=int(response_count),
                subject_scores=self._build_subject_scores_for_rollup(
                    metrics=metrics,
                    detail_bundle=detail_bundle,
                ),
                qualitative_rows=tuple(qualitative_rows),
            )

        criterion_values_by_department: dict[int, dict[int, list[Decimal]]] = defaultdict(
            lambda: defaultdict(list)
        )
        faculty_by_department: dict[int, list[_RollupFacultyMetric]] = defaultdict(list)
        for metric in faculty_metrics.values():
            if metric.department_id is None:
                continue
            faculty_by_department[int(metric.department_id)].append(metric)
            for criterion_id_raw, value in metric.criterion_averages.items():
                criterion_values_by_department[int(metric.department_id)][
                    int(criterion_id_raw)
                ].append(self._aggregation_decimal(value))

        department_results: list[AggregatedDepartmentResult] = []
        for department_id, faculty_rows in sorted(faculty_by_department.items()):
            evaluated = [row for row in faculty_rows if row.overall_score is not None]
            overall_scores = [
                self._aggregation_decimal(row.overall_score)
                for row in evaluated
                if row.overall_score is not None
            ]
            criterion_map = {
                str(criterion_id): float(helper._mean_decimal(values))
                for criterion_id, values in criterion_values_by_department[
                    int(department_id)
                ].items()
                if values
            }
            dominant_candidates = [
                row.dominant_sentiment for row in evaluated if row.dominant_sentiment is not None
            ]
            compositions = {
                row.score_composition for row in evaluated if row.score_composition is not None
            }
            department_results.append(
                AggregatedDepartmentResult(
                    department_id=int(department_id),
                    dept_overall_score=helper._mean_decimal(overall_scores),
                    criterion_averages=criterion_map,
                    dominant_sentiment=helper._resolve_mode(dominant_candidates),
                    faculty_evaluated_count=len(evaluated),
                    faculty_total_count=int(
                        department_counts.get(int(department_id), len(faculty_rows))
                    ),
                    score_composition=next(iter(compositions)) if len(compositions) == 1 else None,
                )
            )

        evaluated_department_results = [
            row for row in department_results if row.dept_overall_score is not None
        ]
        faculty_scores = [
            self._aggregation_decimal(metric.overall_score)
            for metric in faculty_metrics.values()
            if metric.overall_score is not None
        ]
        university_overall = (
            helper._mean_decimal([row.dept_overall_score for row in evaluated_department_results])
            if evaluated_department_results
            else helper._mean_decimal(faculty_scores)
        )
        university_criterion_values: dict[int, list[Decimal]] = defaultdict(list)
        for department_result in department_results:
            for criterion_id_raw, value in department_result.criterion_averages.items():
                university_criterion_values[int(criterion_id_raw)].append(
                    self._aggregation_decimal(value)
                )
        university_result = AggregatedUniversityResult(
            university_overall_score=university_overall,
            department_score_breakdown={
                str(row.department_id): float(self._aggregation_decimal(row.dept_overall_score))
                for row in evaluated_department_results
                if row.dept_overall_score is not None
            },
            criterion_averages={
                str(criterion_id): float(helper._mean_decimal(values))
                for criterion_id, values in university_criterion_values.items()
                if values
            },
            dominant_sentiment=helper._resolve_mode(
                [
                    row.dominant_sentiment
                    for row in department_results
                    if row.dominant_sentiment is not None
                ]
            ),
            departments_evaluated_count=len(evaluated_department_results),
            departments_total_count=max(len(department_names), len(department_results)),
            total_faculty_evaluated=sum(
                1 for metric in faculty_metrics.values() if metric.overall_score is not None
            ),
            score_composition=(
                next(
                    iter(
                        {
                            row.score_composition
                            for row in department_results
                            if row.score_composition is not None
                        }
                    ),
                    None,
                )
                if len(
                    {
                        row.score_composition
                        for row in department_results
                        if row.score_composition is not None
                    }
                )
                == 1
                else None
            ),
        )

        return _RollupScopeBundle(
            scope=scope_ref,
            records_period=self._rollup_period_metadata(
                scope_ref=scope_ref,
                detail_bundle=detail_bundle,
            ),
            faculty_metrics=faculty_metrics,
            detail_bundle=detail_bundle,
            source_metrics=tuple(source_metrics),
            department_results=tuple(department_results),
            university_result=university_result,
        )

    def _rollup_period_metadata(
        self,
        *,
        scope_ref: AnalysisScopeRef,
        detail_bundle: _RollupTemplateBundle | None,
    ) -> AnalysisResultPeriodMetadata:
        return AnalysisResultPeriodMetadata(
            scope_id=int(scope_ref.scope_id),
            scope_level=scope_ref.scope_level.value,
            scope_label=scope_ref.scope_label,
            period_id=None,
            run_id=None,
            period_label=scope_ref.scope_label,
            school_year_label=scope_ref.academic_year_label,
            semester=scope_ref.semester_label,
            assessment_period=scope_ref.assessment_period_label,
            run_status=None,
            details_available=detail_bundle is not None,
            details_unavailable_reason=(
                None if detail_bundle is not None else _DETAILS_UNAVAILABLE_FOR_ROLLUP_SCOPE_REASON
            ),
        )

    async def _resolve_selection_for_university(
        self,
        *,
        university_id: int,
        period_id: int | None,
        scope_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource | None = None,
    ) -> _ResolvedScopeSelection:
        resolved = await self._resolve_run_for_university(
            university_id=university_id,
            period_id=period_id,
            scope_id=scope_id,
        )
        if (
            resolved.run is not None
            or resolved.selected_scope is None
            or resolved.selected_scope.scope_level is AnalysisScopeLevel.PERIOD
            or evaluator_source is None
        ):
            return _ResolvedScopeSelection(resolved=resolved)
        rollup = await self._build_rollup_scope_bundle(
            university_id=university_id,
            scope_ref=resolved.selected_scope,
            evaluator_source=evaluator_source,
        )
        return _ResolvedScopeSelection(resolved=resolved, rollup=rollup)

    async def _readable_rollup_scope_refs(
        self,
        *,
        university_id: int,
    ) -> list[AnalysisScopeRef]:
        scopes = (
            await self.session.execute(
                select(EvaluationAnalysisScope)
                .where(
                    EvaluationAnalysisScope.university_id == university_id,
                    EvaluationAnalysisScope.scope_level.in_(
                        (
                            AnalysisScopeLevel.SEMESTER,
                            AnalysisScopeLevel.ACADEMIC_YEAR,
                        )
                    ),
                )
                .order_by(
                    EvaluationAnalysisScope.academic_year_label.desc(),
                    EvaluationAnalysisScope.semester_label.desc(),
                    EvaluationAnalysisScope.id.desc(),
                )
            )
        ).scalars()
        return [
            self._analysis_scope_service().serialize_scope(scope=scope) for scope in scopes.all()
        ]

    def _scope_level_sort_value(self, scope_level: str | None) -> int:
        if scope_level == AnalysisScopeLevel.PERIOD.value:
            return 3
        if scope_level == AnalysisScopeLevel.SEMESTER.value:
            return 2
        if scope_level == AnalysisScopeLevel.ACADEMIC_YEAR.value:
            return 1
        return 0

    def _record_sort_key(
        self,
        period: AnalysisResultPeriodRecordMetadata,
    ) -> tuple[int, int, int, int]:
        year_start, year_end = self._school_year_sort_value(period.school_year_label)
        return (
            year_start * 1000000 + year_end * 1000,
            self._semester_sort_value(period.semester),
            self._scope_level_sort_value(period.scope_level),
            self._assessment_period_sort_value(period.assessment_period),
        )

    async def _build_rollup_trend_points(
        self,
        *,
        university_id: int,
        anchor_scope: AnalysisScopeRef,
        score_resolver,
    ) -> list[AnalysisDashboardTrendPoint]:
        scope_refs = [
            scope_ref
            for scope_ref in await self._readable_rollup_scope_refs(university_id=university_id)
            if scope_ref.scope_level is anchor_scope.scope_level
        ]
        if not scope_refs:
            return []
        scope_refs.sort(
            key=lambda item: self._record_sort_key(
                AnalysisResultPeriodRecordMetadata(
                    scope_id=item.scope_id,
                    scope_level=item.scope_level.value,
                    scope_label=item.scope_label,
                    period_id=None,
                    run_id=None,
                    period_label=item.scope_label,
                    school_year_label=item.academic_year_label,
                    semester=item.semester_label,
                    assessment_period=item.assessment_period_label,
                    assessment_period_label=item.assessment_period_label,
                    run_status=None,
                    details_available=False,
                    details_unavailable_reason=None,
                )
            ),
            reverse=True,
        )
        anchor_index = next(
            (
                index
                for index, scope_ref in enumerate(scope_refs)
                if scope_ref.scope_id == anchor_scope.scope_id
            ),
            None,
        )
        if anchor_index is None:
            return []

        selected_scope_refs = scope_refs[anchor_index : anchor_index + 8]
        hidden_previous_scope_refs = scope_refs[anchor_index + len(selected_scope_refs) :]
        hidden_previous = False
        for scope_ref in hidden_previous_scope_refs:
            bundle = await self._build_rollup_scope_bundle(
                university_id=university_id,
                scope_ref=scope_ref,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            score = score_resolver(bundle)
            if inspect.isawaitable(score):
                score = await score
            if score is not None:
                hidden_previous = True
                break

        trend_points: list[AnalysisDashboardTrendPoint] = []
        for scope_ref in reversed(selected_scope_refs):
            bundle = await self._build_rollup_scope_bundle(
                university_id=university_id,
                scope_ref=scope_ref,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            score = score_resolver(bundle)
            if inspect.isawaitable(score):
                score = await score
            if score is None:
                continue
            comparison_state, delta_from_previous_term_pp = self._resolve_trend_point_comparison(
                trend_points=trend_points,
                current_score=score,
                has_hidden_previous=hidden_previous,
            )
            trend_points.append(
                AnalysisDashboardTrendPoint(
                    period=AnalysisResultPeriodRecordMetadata(
                        **bundle.records_period.model_dump(),
                        assessment_period_label=scope_ref.assessment_period_label,
                    ),
                    overall_score=score,
                    delta_from_previous_term_pp=delta_from_previous_term_pp,
                    comparison_state=comparison_state,
                )
            )
        return trend_points

    async def get_faculty_summary(
        self,
        *,
        user: User,
        period_id: int | None,
        scope_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> FacultySummaryResponse:
        scope = await self._build_faculty_scope(user=user)
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            period_id=period_id,
            scope_id=scope_id,
            evaluator_source=evaluator_source,
        )
        if selection.rollup is not None:
            faculty_metric = self._rollup_faculty_metric(
                bundle=selection.rollup,
                faculty_id=int(user.id),
            )
            if faculty_metric is None or faculty_metric.overall_score is None:
                return FacultySummaryResponse(
                    scope=scope,
                    period=selection.rollup.records_period,
                    evaluator_source=self._build_evaluator_source_state(evaluator_source),
                    incomplete_result_warning=self._build_warning_state(run=None),
                    empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                    summary=FacultyResultSummary(),
                    collections=FacultySummaryCollections(),
                )
            return FacultySummaryResponse(
                scope=scope,
                period=selection.rollup.records_period,
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
                summary=FacultyResultSummary(
                    overall_score=faculty_metric.overall_score,
                    quantitative_score_normalized=faculty_metric.quantitative_score_normalized,
                    qualitative_score=faculty_metric.qualitative_score,
                    score_composition=faculty_metric.score_composition,
                    dominant_sentiment=faculty_metric.dominant_sentiment,
                    low_confidence_response_count=faculty_metric.low_confidence_response_count,
                    partial_fallback=faculty_metric.partial_fallback,
                ),
                collections=FacultySummaryCollections(
                    criterion_scores=self._criterion_score_items(
                        faculty_metric.criterion_averages,
                        criterion_titles=self._criterion_titles_from_rollup_bundle(
                            selection.rollup.detail_bundle
                        ),
                    ),
                    sentiment_distribution=self._sentiment_distribution_items(
                        faculty_metric.sentiment_distribution_summary
                    ),
                    keyword_summary=self._keyword_summary_items(faculty_metric.top_keywords),
                ),
            )
        resolved = selection.resolved
        if resolved.run is None:
            return FacultySummaryResponse(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=None),
                empty_state=self._empty_state_for_missing_run(resolved=resolved),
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
        scope_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> FacultyDetailResponse:
        scope = await self._build_faculty_scope(user=user)
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            period_id=period_id,
            scope_id=scope_id,
            evaluator_source=evaluator_source,
        )
        if selection.rollup is not None:
            faculty_metric = self._rollup_faculty_metric(
                bundle=selection.rollup,
                faculty_id=int(user.id),
            )
            if faculty_metric is None or faculty_metric.overall_score is None:
                return FacultyDetailResponse(
                    scope=scope,
                    period=selection.rollup.records_period,
                    evaluator_source=self._build_evaluator_source_state(evaluator_source),
                    incomplete_result_warning=self._build_warning_state(run=None),
                    empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                    summary=FacultyResultSummary(),
                    collections=FacultyDetailCollections(),
                )
            subject_map = await self._subject_map(
                [item.subject_id for item in faculty_metric.subject_scores]
            )
            return FacultyDetailResponse(
                scope=scope,
                period=selection.rollup.records_period,
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
                summary=FacultyResultSummary(
                    overall_score=faculty_metric.overall_score,
                    quantitative_score_normalized=faculty_metric.quantitative_score_normalized,
                    qualitative_score=faculty_metric.qualitative_score,
                    score_composition=faculty_metric.score_composition,
                    dominant_sentiment=faculty_metric.dominant_sentiment,
                    low_confidence_response_count=faculty_metric.low_confidence_response_count,
                    partial_fallback=faculty_metric.partial_fallback,
                ),
                collections=FacultyDetailCollections(
                    subject_results=[
                        FacultySubjectScoreItem(
                            subject_id=item.subject_id,
                            subject_code=subject_map.get(int(item.subject_id), {}).get('code'),
                            subject_name=subject_map.get(int(item.subject_id), {}).get(
                                'name', f'Subject {item.subject_id}'
                            ),
                            overall_score=item.overall_score,
                            quantitative_score_normalized=item.quantitative_score_normalized,
                            score_composition=item.score_composition,
                        )
                        for item in faculty_metric.subject_scores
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
                        for row in faculty_metric.qualitative_rows
                    ],
                ),
            )
        resolved = selection.resolved
        if resolved.run is None:
            return FacultyDetailResponse(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=None),
                empty_state=self._empty_state_for_missing_run(resolved=resolved),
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
        scope_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> DepartmentSummaryResponse:
        scope = await self._build_department_scope(user=user)
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            period_id=period_id,
            scope_id=scope_id,
            evaluator_source=evaluator_source,
        )
        if selection.rollup is not None:
            department_result = next(
                (
                    row
                    for row in selection.rollup.department_results
                    if int(row.department_id) == int(user.department_id)
                ),
                None,
            )
            if department_result is None or department_result.dept_overall_score is None:
                return DepartmentSummaryResponse(
                    scope=scope,
                    period=selection.rollup.records_period,
                    evaluator_source=self._build_evaluator_source_state(evaluator_source),
                    incomplete_result_warning=self._build_warning_state(run=None),
                    empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                    summary=DepartmentResultSummary(),
                    collections=DepartmentSummaryCollections(),
                )
            faculty_items = await self._department_rollup_faculty_items(
                faculty_metrics=selection.rollup.faculty_metrics,
                department_id=int(user.department_id),
                preview_limit=5,
            )
            return DepartmentSummaryResponse(
                scope=scope,
                period=selection.rollup.records_period,
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=None),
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
                        criterion_titles=self._criterion_titles_from_rollup_bundle(
                            selection.rollup.detail_bundle
                        ),
                    ),
                    faculty_results_preview=faculty_items,
                ),
            )
        resolved = selection.resolved
        if resolved.run is None:
            return DepartmentSummaryResponse(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=None),
                empty_state=self._empty_state_for_missing_run(resolved=resolved),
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
        scope_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> DepartmentDetailResponse:
        scope = await self._build_department_scope(user=user)
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            period_id=period_id,
            scope_id=scope_id,
            evaluator_source=evaluator_source,
        )
        if selection.rollup is not None:
            department_result = next(
                (
                    row
                    for row in selection.rollup.department_results
                    if int(row.department_id) == int(user.department_id)
                ),
                None,
            )
            if department_result is None or department_result.dept_overall_score is None:
                return DepartmentDetailResponse(
                    scope=scope,
                    period=selection.rollup.records_period,
                    evaluator_source=self._build_evaluator_source_state(evaluator_source),
                    incomplete_result_warning=self._build_warning_state(run=None),
                    empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                    summary=DepartmentResultSummary(),
                    collections=DepartmentDetailCollections(),
                )
            faculty_items = await self._department_rollup_faculty_items(
                faculty_metrics=selection.rollup.faculty_metrics,
                department_id=int(user.department_id),
                preview_limit=None,
            )
            return DepartmentDetailResponse(
                scope=scope,
                period=selection.rollup.records_period,
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=None),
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
        resolved = selection.resolved
        if resolved.run is None:
            return DepartmentDetailResponse(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=None),
                empty_state=self._empty_state_for_missing_run(resolved=resolved),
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
        scope_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> UniversitySummaryResponse:
        scope = UniversityScopeMetadata(university_id=user.university_id)
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            period_id=period_id,
            scope_id=scope_id,
            evaluator_source=evaluator_source,
        )
        if selection.rollup is not None:
            if selection.rollup.university_result.university_overall_score is None:
                return UniversitySummaryResponse(
                    scope=scope,
                    period=selection.rollup.records_period,
                    evaluator_source=self._build_evaluator_source_state(evaluator_source),
                    incomplete_result_warning=self._build_warning_state(run=None),
                    empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                    summary=UniversityResultSummary(),
                    collections=UniversitySummaryCollections(),
                )
            department_items = await self._university_rollup_department_items(
                department_results=selection.rollup.department_results,
                preview_limit=5,
            )
            university_result = selection.rollup.university_result
            return UniversitySummaryResponse(
                scope=scope,
                period=selection.rollup.records_period,
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=None),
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
                        criterion_titles=self._criterion_titles_from_rollup_bundle(
                            selection.rollup.detail_bundle
                        ),
                    ),
                    department_results_preview=department_items,
                ),
            )
        resolved = selection.resolved
        if resolved.run is None:
            return UniversitySummaryResponse(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=None),
                empty_state=self._empty_state_for_missing_run(resolved=resolved),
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
        scope_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> UniversityDetailResponse:
        scope = UniversityScopeMetadata(university_id=user.university_id)
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            period_id=period_id,
            scope_id=scope_id,
            evaluator_source=evaluator_source,
        )
        if selection.rollup is not None:
            if selection.rollup.university_result.university_overall_score is None:
                return UniversityDetailResponse(
                    scope=scope,
                    period=selection.rollup.records_period,
                    evaluator_source=self._build_evaluator_source_state(evaluator_source),
                    incomplete_result_warning=self._build_warning_state(run=None),
                    empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                    summary=UniversityResultSummary(),
                    collections=UniversityDetailCollections(),
                )
            department_items = await self._university_rollup_department_items(
                department_results=selection.rollup.department_results,
                preview_limit=None,
            )
            university_result = selection.rollup.university_result
            return UniversityDetailResponse(
                scope=scope,
                period=selection.rollup.records_period,
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=None),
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
        resolved = selection.resolved
        if resolved.run is None:
            return UniversityDetailResponse(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=self._build_evaluator_source_state(evaluator_source),
                incomplete_result_warning=self._build_warning_state(run=None),
                empty_state=self._empty_state_for_missing_run(resolved=resolved),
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

        for scope_ref in await self._readable_rollup_scope_refs(university_id=user.university_id):
            bundle = await self._build_rollup_scope_bundle(
                university_id=user.university_id,
                scope_ref=scope_ref,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            faculty_metric = self._rollup_faculty_metric(
                bundle=bundle,
                faculty_id=int(user.id),
            )
            if faculty_metric is None or faculty_metric.overall_score is None:
                continue
            records.append(
                FacultyRecordItem(
                    period=AnalysisResultPeriodRecordMetadata(
                        **bundle.records_period.model_dump(),
                        assessment_period_label=scope_ref.assessment_period_label,
                    ),
                    student_overall_score=faculty_metric.overall_score,
                    department_head_overall_score=None,
                    overall_score=faculty_metric.overall_score,
                )
            )

        records.sort(key=lambda item: self._record_sort_key(item.period), reverse=True)

        return FacultyRecordsResponse(
            scope=scope,
            empty_state=self._records_empty_state(visible_runs=visible_runs, records=records),
            records=records,
        )

    async def get_department_records(
        self,
        *,
        user: User,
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

        for scope_ref in await self._readable_rollup_scope_refs(university_id=user.university_id):
            bundle = await self._build_rollup_scope_bundle(
                university_id=user.university_id,
                scope_ref=scope_ref,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            department_result = next(
                (
                    row
                    for row in bundle.department_results
                    if int(row.department_id) == int(user.department_id)
                ),
                None,
            )
            if department_result is None or department_result.dept_overall_score is None:
                continue
            records.append(
                DepartmentRecordItem(
                    period=AnalysisResultPeriodRecordMetadata(
                        **bundle.records_period.model_dump(),
                        assessment_period_label=scope_ref.assessment_period_label,
                    ),
                    overall_score=self._as_float(department_result.dept_overall_score),
                )
            )

        records.sort(key=lambda item: self._record_sort_key(item.period), reverse=True)

        return DepartmentRecordsResponse(
            scope=scope,
            empty_state=self._records_empty_state(visible_runs=visible_runs, records=records),
            records=records,
        )

    async def get_university_records(
        self,
        *,
        user: User,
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

        for scope_ref in await self._readable_rollup_scope_refs(university_id=user.university_id):
            bundle = await self._build_rollup_scope_bundle(
                university_id=user.university_id,
                scope_ref=scope_ref,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            if bundle.university_result.university_overall_score is None:
                continue
            records.append(
                UniversityRecordItem(
                    period=AnalysisResultPeriodRecordMetadata(
                        **bundle.records_period.model_dump(),
                        assessment_period_label=scope_ref.assessment_period_label,
                    ),
                    overall_score=self._as_float(bundle.university_result.university_overall_score),
                )
            )

        records.sort(key=lambda item: self._record_sort_key(item.period), reverse=True)

        return UniversityRecordsResponse(
            scope=UniversityScopeMetadata(university_id=user.university_id),
            empty_state=self._records_empty_state(visible_runs=visible_runs, records=records),
            records=records,
        )

    async def get_faculty_dashboard(
        self,
        *,
        user: User,
        period_id: int | None,
        scope_id: int | None,
    ) -> FacultyDashboardResponse:
        return await self._build_dashboard_for_faculty_scope(
            scope=await self._build_faculty_scope(user=user),
            university_id=user.university_id,
            period_id=period_id,
            scope_id=scope_id,
            faculty_id=user.id,
        )

    async def get_department_dashboard(
        self,
        *,
        user: User,
        period_id: int | None,
        scope_id: int | None,
        scope: AnalysisResultDepartmentScope,
    ) -> DepartmentDashboardResponse:
        if scope is AnalysisResultDepartmentScope.SELF:
            return await self._get_department_self_dashboard(
                user=user,
                period_id=period_id,
                scope_id=scope_id,
            )
        return await self._get_department_scope_dashboard(
            user=user,
            period_id=period_id,
            scope_id=scope_id,
            department_id=int(user.department_id),
            scope_metadata=await self._build_department_scope(user=user),
            include_self_available=True,
        )

    async def get_university_dashboard(
        self,
        *,
        user: User,
        period_id: int | None,
        scope_id: int | None,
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
                scope_id=scope_id,
                department_id=int(department_id),
                scope_metadata=university_scope,
                available_departments=await self._department_options(user.university_id),
                scope_label=department_name or f'Department {department_id}',
                include_self_available=False,
            )

        available_departments = await self._department_options(user.university_id)
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            period_id=period_id,
            scope_id=scope_id,
            evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
        )
        resolved = selection.resolved
        if selection.rollup is not None:
            if selection.rollup.university_result.university_overall_score is None:
                return UniversityDashboardResponse(
                    scope=university_scope,
                    period=selection.rollup.records_period,
                    incomplete_result_warning=self._build_warning_state(run=None),
                    empty_state=AnalysisResultEmptyState(
                        is_empty=True,
                        reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                    ),
                    summary=AnalysisDashboardSummary(),
                    collections=AnalysisDashboardCollections(),
                    available_departments=available_departments,
                )
            criterion_scores = (
                self._criterion_score_items(
                    selection.rollup.university_result.criterion_averages,
                    criterion_titles=self._criterion_titles_from_rollup_bundle(
                        selection.rollup.detail_bundle
                    ),
                )
                if selection.rollup.detail_bundle is not None
                else []
            )
            trend_points = await self._build_rollup_trend_points(
                university_id=user.university_id,
                anchor_scope=selection.rollup.scope,
                score_resolver=lambda bundle: self._as_float(
                    bundle.university_result.university_overall_score
                ),
            )
            previous_score = trend_points[-2].overall_score if len(trend_points) >= 2 else None
            qualitative_rows = self._rollup_scope_qualitative_rows(
                metrics=list(selection.rollup.source_metrics),
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            return UniversityDashboardResponse(
                scope=university_scope,
                period=selection.rollup.records_period,
                incomplete_result_warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
                summary=AnalysisDashboardSummary(
                    overall_score=self._as_float(
                        selection.rollup.university_result.university_overall_score
                    ),
                    response_count=self._rollup_scope_response_count(
                        metrics=list(selection.rollup.source_metrics),
                        evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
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
                        title='Department Scores',
                        items=[
                            AnalysisDashboardComparisonItem(
                                label=item.department_name,
                                overall_score=item.overall_score,
                                highlighted=False,
                            )
                            for item in await self._university_rollup_department_items(
                                department_results=selection.rollup.department_results,
                                preview_limit=None,
                            )
                        ],
                        is_single_member_scope=False,
                    ),
                ),
                available_departments=available_departments,
            )
        if resolved.run is None:
            return UniversityDashboardResponse(
                scope=university_scope,
                period=self._build_period_metadata(resolved=resolved),
                incomplete_result_warning=self._build_warning_state(run=None),
                empty_state=self._empty_state_for_missing_run(resolved=resolved),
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
            criterion_titles=self._criterion_title_map(resolved.period),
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
                response_count=await self._count_scope_responses(period_id=resolved.run.period_id),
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
                        for item in await self._university_department_items(
                            aggregation=aggregation,
                            preview_limit=None,
                        )
                    ],
                    is_single_member_scope=False,
                ),
            ),
            available_departments=available_departments,
        )

    async def get_faculty_overview(
        self,
        *,
        user: User,
        period_id: int | None,
        scope_id: int | None,
    ) -> FacultyOverviewResponse:
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            period_id=period_id,
            scope_id=scope_id,
            evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
        )
        if selection.rollup is not None:
            return await self._build_rollup_overview_for_faculty_scope(
                scope=await self._build_faculty_scope(user=user),
                bundle=selection.rollup,
                faculty_id=user.id,
            )
        resolved = selection.resolved
        return await self._build_overview_for_faculty_scope(
            scope=await self._build_faculty_scope(user=user),
            university_id=user.university_id,
            period_id=int(resolved.period.id) if resolved.period is not None else period_id,
            faculty_id=user.id,
            resolved=resolved,
        )

    async def get_department_overview(
        self,
        *,
        user: User,
        period_id: int | None,
        scope_id: int | None,
        scope: AnalysisResultDepartmentScope,
    ) -> DepartmentOverviewResponse:
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            period_id=period_id,
            scope_id=scope_id,
            evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
        )
        if selection.rollup is not None:
            if scope is AnalysisResultDepartmentScope.SELF:
                return await self._build_rollup_overview_for_faculty_scope(
                    scope=await self._build_department_scope(user=user),
                    bundle=selection.rollup,
                    faculty_id=user.id,
                )
            return await self._build_rollup_overview_for_department_scope(
                scope=await self._build_department_scope(user=user),
                bundle=selection.rollup,
                department_id=int(user.department_id),
                self_available=(
                    self._rollup_faculty_metric(
                        bundle=selection.rollup,
                        faculty_id=int(user.id),
                    )
                    is not None
                ),
            )
        resolved = selection.resolved
        if scope is AnalysisResultDepartmentScope.SELF:
            return await self._build_overview_for_faculty_scope(
                scope=await self._build_department_scope(user=user),
                university_id=user.university_id,
                period_id=int(resolved.period.id) if resolved.period is not None else period_id,
                faculty_id=user.id,
                resolved=resolved,
            )
        return await self._build_overview_for_department_scope(
            scope=await self._build_department_scope(user=user),
            university_id=user.university_id,
            period_id=int(resolved.period.id) if resolved.period is not None else period_id,
            department_id=int(user.department_id),
            self_available=await self._self_available(
                university_id=user.university_id,
                period_id=int(resolved.period.id) if resolved.period is not None else period_id,
                faculty_id=user.id,
            ),
            resolved=resolved,
        )

    async def get_university_overview(
        self,
        *,
        user: User,
        period_id: int | None,
        scope_id: int | None,
        scope: AnalysisResultUniversityScope,
        department_id: int | None,
    ) -> UniversityOverviewResponse | None:
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            period_id=period_id,
            scope_id=scope_id,
            evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
        )
        if selection.rollup is not None:
            if scope is AnalysisResultUniversityScope.DEPARTMENT:
                if not await self._department_exists_in_university(
                    university_id=user.university_id,
                    department_id=int(department_id),
                ):
                    return None
                department_name = await self.session.scalar(
                    select(Department.name).where(Department.id == int(department_id))
                )
                return await self._build_rollup_overview_for_department_scope(
                    scope=UniversityScopeMetadata(university_id=user.university_id),
                    bundle=selection.rollup,
                    department_id=int(department_id),
                    available_departments=await self._department_options(user.university_id),
                    scope_label=department_name or f'Department {department_id}',
                )
            return await self._build_rollup_overview_for_university_scope(
                scope=UniversityScopeMetadata(university_id=user.university_id),
                bundle=selection.rollup,
                available_departments=await self._department_options(user.university_id),
            )
        resolved = selection.resolved
        if scope is AnalysisResultUniversityScope.DEPARTMENT:
            if not await self._department_exists_in_university(
                university_id=user.university_id,
                department_id=int(department_id),
            ):
                return None
            return await self._build_overview_for_department_scope(
                scope=UniversityScopeMetadata(university_id=user.university_id),
                university_id=user.university_id,
                period_id=int(resolved.period.id) if resolved.period is not None else period_id,
                department_id=int(department_id),
                available_departments=await self._department_options(user.university_id),
                resolved=resolved,
            )
        return await self._build_overview_for_university_scope(
            scope=UniversityScopeMetadata(university_id=user.university_id),
            university_id=user.university_id,
            period_id=int(resolved.period.id) if resolved.period is not None else period_id,
            available_departments=await self._department_options(user.university_id),
            resolved=resolved,
        )

    async def get_faculty_template_detail(
        self,
        *,
        user: User,
        period_id: int | None,
        scope_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
        subject_id: int | None,
    ) -> FacultyTemplateDetailResponse:
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            period_id=period_id,
            scope_id=scope_id,
            evaluator_source=evaluator_source,
        )
        if selection.rollup is not None:
            return await self._build_rollup_template_detail_for_faculty_scope(
                scope=await self._build_faculty_scope(user=user),
                bundle=selection.rollup,
                faculty_id=user.id,
                evaluator_source=evaluator_source,
                subject_id=subject_id,
            )
        resolved = selection.resolved
        return await self._build_template_detail_for_faculty_scope(
            scope=await self._build_faculty_scope(user=user),
            university_id=user.university_id,
            period_id=int(resolved.period.id) if resolved.period is not None else period_id,
            faculty_id=user.id,
            evaluator_source=evaluator_source,
            subject_id=subject_id,
            resolved=resolved,
        )

    async def get_department_template_detail(
        self,
        *,
        user: User,
        period_id: int | None,
        scope_id: int | None,
        scope: AnalysisResultDepartmentScope,
        evaluator_source: AnalysisResultEvaluatorSource,
        subject_id: int | None,
    ) -> DepartmentTemplateDetailResponse:
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            period_id=period_id,
            scope_id=scope_id,
            evaluator_source=evaluator_source,
        )
        if selection.rollup is not None:
            if scope is AnalysisResultDepartmentScope.SELF:
                return await self._build_rollup_template_detail_for_faculty_scope(
                    scope=await self._build_department_scope(user=user),
                    bundle=selection.rollup,
                    faculty_id=user.id,
                    evaluator_source=evaluator_source,
                    subject_id=subject_id,
                )
            return await self._build_rollup_template_detail_for_department_scope(
                scope=await self._build_department_scope(user=user),
                bundle=selection.rollup,
                department_id=int(user.department_id),
                evaluator_source=evaluator_source,
                self_available=(
                    self._rollup_faculty_metric(
                        bundle=selection.rollup,
                        faculty_id=int(user.id),
                    )
                    is not None
                ),
            )
        resolved = selection.resolved
        if scope is AnalysisResultDepartmentScope.SELF:
            return await self._build_template_detail_for_faculty_scope(
                scope=await self._build_department_scope(user=user),
                university_id=user.university_id,
                period_id=int(resolved.period.id) if resolved.period is not None else period_id,
                faculty_id=user.id,
                evaluator_source=evaluator_source,
                subject_id=subject_id,
                resolved=resolved,
            )
        return await self._build_template_detail_for_department_scope(
            scope=await self._build_department_scope(user=user),
            university_id=user.university_id,
            period_id=int(resolved.period.id) if resolved.period is not None else period_id,
            department_id=int(user.department_id),
            evaluator_source=evaluator_source,
            self_available=await self._self_available(
                university_id=user.university_id,
                period_id=int(resolved.period.id) if resolved.period is not None else period_id,
                faculty_id=user.id,
            ),
            resolved=resolved,
        )

    async def get_university_template_detail(
        self,
        *,
        user: User,
        period_id: int | None,
        scope_id: int | None,
        scope: AnalysisResultUniversityScope,
        department_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> UniversityTemplateDetailResponse | None:
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            period_id=period_id,
            scope_id=scope_id,
            evaluator_source=evaluator_source,
        )
        if selection.rollup is not None:
            if scope is AnalysisResultUniversityScope.DEPARTMENT:
                if not await self._department_exists_in_university(
                    university_id=user.university_id,
                    department_id=int(department_id),
                ):
                    return None
                return await self._build_rollup_template_detail_for_department_scope(
                    scope=UniversityScopeMetadata(university_id=user.university_id),
                    bundle=selection.rollup,
                    department_id=int(department_id),
                    evaluator_source=evaluator_source,
                    available_departments=await self._department_options(user.university_id),
                )
            return await self._build_rollup_template_detail_for_university_scope(
                scope=UniversityScopeMetadata(university_id=user.university_id),
                bundle=selection.rollup,
                evaluator_source=evaluator_source,
                available_departments=await self._department_options(user.university_id),
            )
        resolved = selection.resolved
        if scope is AnalysisResultUniversityScope.DEPARTMENT:
            if not await self._department_exists_in_university(
                university_id=user.university_id,
                department_id=int(department_id),
            ):
                return None
            return await self._build_template_detail_for_department_scope(
                scope=UniversityScopeMetadata(university_id=user.university_id),
                university_id=user.university_id,
                period_id=int(resolved.period.id) if resolved.period is not None else period_id,
                department_id=int(department_id),
                evaluator_source=evaluator_source,
                available_departments=await self._department_options(user.university_id),
                resolved=resolved,
            )
        return await self._build_template_detail_for_university_scope(
            scope=UniversityScopeMetadata(university_id=user.university_id),
            university_id=user.university_id,
            period_id=int(resolved.period.id) if resolved.period is not None else period_id,
            evaluator_source=evaluator_source,
            available_departments=await self._department_options(user.university_id),
            resolved=resolved,
        )

    async def _resolve_run_for_university(
        self,
        *,
        university_id: int,
        period_id: int | None,
        scope_id: int | None = None,
    ) -> _ResolvedResultRun:
        selected_scope: AnalysisScopeRef | None = None
        resolved_period_id = period_id
        if scope_id is not None:
            selected_scope, resolved_period_id = await self._resolve_period_scope_selector(
                university_id=university_id,
                scope_id=scope_id,
            )
            if selected_scope is not None and resolved_period_id is None:
                return _ResolvedResultRun(period=None, run=None, selected_scope=selected_scope)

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
        if resolved_period_id is not None:
            period = await self.session.scalar(
                select(EvaluationPeriod)
                .options(*period_options)
                .where(
                    EvaluationPeriod.id == resolved_period_id,
                    EvaluationPeriod.university_id == university_id,
                )
            )
            if period is None:
                return _ResolvedResultRun(period=None, run=None, selected_scope=selected_scope)
            run = await self.session.scalar(
                select(EvaluationAnalysisRun)
                .options(selectinload(EvaluationAnalysisRun.period))
                .where(
                    EvaluationAnalysisRun.period_id == resolved_period_id,
                    EvaluationAnalysisRun.status.in_(_VISIBLE_RUN_STATUSES),
                )
            )
            return _ResolvedResultRun(period=period, run=run, selected_scope=selected_scope)

        visible_runs = await self._list_visible_runs_for_university(university_id=university_id)
        if not visible_runs:
            return _ResolvedResultRun(period=None, run=None, selected_scope=selected_scope)
        return visible_runs[0]

    async def _resolve_period_scope_selector(
        self,
        *,
        university_id: int,
        scope_id: int,
    ) -> tuple[AnalysisScopeRef | None, int | None]:
        scope_service = self._analysis_scope_service()
        scope = await scope_service.resolve_scope(university_id=university_id, scope_id=scope_id)
        if scope is None:
            return (None, None)

        scope_ref = scope_service.serialize_scope(scope=scope)
        if scope.scope_level is not AnalysisScopeLevel.PERIOD:
            return (scope_ref, None)

        period_id = await self.session.scalar(
            select(EvaluationAnalysisScopeSource.period_id).where(
                EvaluationAnalysisScopeSource.scope_id == scope_id,
                EvaluationAnalysisScopeSource.source_kind == AnalysisScopeSourceKind.LIVE_PERIOD,
                EvaluationAnalysisScopeSource.period_id.is_not(None),
            )
        )
        return (scope_ref, int(period_id) if period_id is not None else None)

    async def _list_visible_runs_for_university(
        self,
        *,
        university_id: int,
    ) -> list[_ResolvedResultRun]:
        runs = (
            (
                await self.session.execute(
                    select(EvaluationAnalysisRun)
                    .join(EvaluationPeriod, EvaluationPeriod.id == EvaluationAnalysisRun.period_id)
                    .options(
                        selectinload(EvaluationAnalysisRun.period)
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
                        EvaluationPeriod.university_id == university_id,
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

    def _empty_state_for_missing_run(
        self,
        *,
        resolved: _ResolvedResultRun,
    ) -> AnalysisResultEmptyState:
        if resolved.selected_scope is not None:
            return AnalysisResultEmptyState(
                is_empty=True,
                reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
            )
        return AnalysisResultEmptyState(
            is_empty=True,
            reason=AnalysisResultEmptyReason.NO_COMPLETED_RUN,
        )

    def _build_record_period_metadata(
        self,
        *,
        resolved: _ResolvedResultRun,
    ) -> AnalysisResultPeriodRecordMetadata:
        period_label, school_year_label, semester = _period_labels(resolved.period)
        return AnalysisResultPeriodRecordMetadata(
            scope_id=(
                int(resolved.selected_scope.scope_id)
                if resolved.selected_scope is not None
                else None
            ),
            scope_level=(
                resolved.selected_scope.scope_level.value
                if resolved.selected_scope is not None
                else ('period' if resolved.period is not None else None)
            ),
            scope_label=(
                resolved.selected_scope.scope_label
                if resolved.selected_scope is not None
                else (period_label if resolved.period is not None else None)
            ),
            period_id=int(resolved.period.id) if resolved.period is not None else None,
            run_id=int(resolved.run.id) if resolved.run is not None else None,
            period_label=period_label if resolved.period is not None else None,
            school_year_label=school_year_label or None,
            semester=semester or None,
            assessment_period=(
                resolved.period.assessment_period if resolved.period is not None else None
            ),
            assessment_period_label=self._assessment_period_label(
                resolved.period.assessment_period if resolved.period is not None else None
            ),
            run_status=resolved.run.status if resolved.run is not None else None,
            details_available=self._period_details_available(resolved=resolved),
            details_unavailable_reason=self._period_details_unavailable_reason(resolved=resolved),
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

    async def _self_available(
        self,
        *,
        university_id: int,
        period_id: int | None,
        faculty_id: int,
    ) -> bool:
        if period_id is None:
            return False
        resolved = await self._resolve_run_for_university(
            university_id=university_id,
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
        period_id: int,
        faculty_ids: list[int] | None = None,
        department_id: int | None = None,
        evaluator_source: AnalysisResultEvaluatorSource | None = None,
        subject_id: int | None = None,
    ) -> int:
        stmt = select(EvaluationSubmission.id).where(EvaluationSubmission.period_id == period_id)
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

    async def _faculty_ids_for_department(self, *, department_id: int) -> list[int]:
        faculty_ids = (
            (await self.session.execute(select(User.id).where(User.department_id == department_id)))
            .scalars()
            .all()
        )
        return [int(faculty_id) for faculty_id in faculty_ids]

    async def _load_scope_qualitative_rows(
        self,
        *,
        run_id: int,
        faculty_ids: list[int] | None = None,
        evaluator_source: AnalysisResultEvaluatorSource | None = None,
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
        return list((await self.session.execute(stmt)).scalars().all())

    def _build_scope_sentiment_distribution(
        self,
        qualitative_rows: list[
            EvaluationAnalysisQualitativeResponse | HistoricalEvaluationAnalysisResponse
        ],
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
        qualitative_rows: list[
            EvaluationAnalysisQualitativeResponse | HistoricalEvaluationAnalysisResponse
        ],
    ) -> list[KeywordSummaryItem]:
        analyzed_rows = [row for row in qualitative_rows if not row.skipped]
        keyword_rows = self._aggregation_helper()._build_top_keywords(analyzed_rows=analyzed_rows)
        return self._keyword_summary_items(keyword_rows)

    def _build_text_response_item(
        self,
        row: EvaluationAnalysisQualitativeResponse | HistoricalEvaluationAnalysisResponse,
        *,
        current_user_id: int | None = None,
    ) -> AnalysisTextResponseItem | None:
        submission_item = getattr(row, 'submission_item', None)
        open_response = getattr(row, 'open_response', None)
        text_value = getattr(submission_item, 'text_value', None) or getattr(
            open_response,
            'response_text',
            None,
        )
        if text_value is None:
            return None
        return AnalysisTextResponseItem(
            analysis_response_id=int(row.id),
            template_question_id=row.template_question_id,
            prompt=getattr(submission_item, 'question_prompt', None)
            or getattr(open_response, 'question_prompt_snapshot', None),
            evaluator_role=row.evaluator_role,
            authored_by_current_user=bool(
                current_user_id is not None
                and getattr(getattr(row, 'submission', None), 'evaluator_id', None)
                == current_user_id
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
        rows: list[EvaluationAnalysisQualitativeResponse | HistoricalEvaluationAnalysisResponse],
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
        rows: list[EvaluationAnalysisQualitativeResponse | HistoricalEvaluationAnalysisResponse],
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
        _, school_year_label, semester = _period_labels(resolved.period)
        year_start, year_end = self._school_year_sort_value(school_year_label)
        return (
            year_start,
            year_end,
            self._semester_sort_value(semester),
            self._assessment_period_sort_value(resolved.period.assessment_period),
            resolved.run.triggered_at,
            int(resolved.run.id),
        )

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
            if int(resolved.period.id) == anchor_period_id:
                return resolved
        if desired_assessment is not None:
            for resolved in resolved_runs:
                if resolved.period.assessment_period == desired_assessment:
                    return resolved
        return sorted(
            resolved_runs,
            key=lambda item: (
                self._assessment_period_sort_value(item.period.assessment_period),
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
    ) -> AnalysisDashboardComparison:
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
        scope_id: int | None,
    ) -> DepartmentDashboardResponse:
        return await self._build_dashboard_for_faculty_scope(
            scope=await self._build_department_scope(user=user),
            university_id=user.university_id,
            period_id=period_id,
            scope_id=scope_id,
            faculty_id=user.id,
        )

    async def _build_dashboard_for_faculty_scope(
        self,
        *,
        scope: FacultyScopeMetadata | DepartmentScopeMetadata,
        university_id: int,
        period_id: int | None,
        scope_id: int | None,
        faculty_id: int,
        self_available: bool | None = None,
    ) -> FacultyDashboardResponse | DepartmentDashboardResponse:
        selection = await self._resolve_selection_for_university(
            university_id=university_id,
            period_id=period_id,
            scope_id=scope_id,
            evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
        )
        if selection.rollup is not None:
            faculty_metric = self._rollup_faculty_metric(
                bundle=selection.rollup,
                faculty_id=int(faculty_id),
            )
            if self_available is None and isinstance(scope, DepartmentScopeMetadata):
                self_available = faculty_metric is not None
            if faculty_metric is None or faculty_metric.overall_score is None:
                return self._dashboard_response(
                    scope=scope,
                    period=selection.rollup.records_period,
                    warning=self._build_warning_state(run=None),
                    empty_state=AnalysisResultEmptyState(
                        is_empty=True,
                        reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                    ),
                    summary=AnalysisDashboardSummary(),
                    collections=AnalysisDashboardCollections(),
                    self_available=self_available,
                )

            scoped_metrics = self._rollup_scope_source_metrics_for_faculty(
                bundle=selection.rollup,
                faculty_id=faculty_id,
            )
            criterion_scores = (
                self._criterion_score_items(
                    faculty_metric.criterion_averages,
                    criterion_titles=self._criterion_titles_from_rollup_bundle(
                        selection.rollup.detail_bundle
                    ),
                )
                if selection.rollup.detail_bundle is not None
                else []
            )
            trend_points = await self._build_rollup_trend_points(
                university_id=university_id,
                anchor_scope=selection.rollup.scope,
                score_resolver=lambda bundle: (
                    metric.overall_score
                    if (
                        metric := self._rollup_faculty_metric(
                            bundle=bundle,
                            faculty_id=int(faculty_id),
                        )
                    )
                    is not None
                    else None
                ),
            )
            previous_score = trend_points[-2].overall_score if len(trend_points) >= 2 else None
            department_id = None
            if isinstance(scope, FacultyScopeMetadata):
                department_id = scope.department_id
            elif isinstance(scope, DepartmentScopeMetadata):
                department_id = scope.department_id
            qualitative_rows = self._rollup_scope_qualitative_rows(
                metrics=scoped_metrics,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            return self._dashboard_response(
                scope=scope,
                period=selection.rollup.records_period,
                warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
                summary=AnalysisDashboardSummary(
                    overall_score=faculty_metric.overall_score,
                    response_count=self._rollup_scope_response_count(
                        metrics=scoped_metrics,
                        evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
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
                    comparison_chart=await self._build_rollup_faculty_comparison_chart(
                        bundle=selection.rollup,
                        faculty_id=faculty_id,
                        department_id=department_id,
                    ),
                ),
                self_available=self_available,
            )

        resolved = selection.resolved
        if resolved.run is None:
            if self_available is None and isinstance(scope, DepartmentScopeMetadata):
                self_available = False
            return self._dashboard_response(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                warning=self._build_warning_state(run=None),
                empty_state=self._empty_state_for_missing_run(resolved=resolved),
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
            criterion_titles=self._criterion_title_map(resolved.period),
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
                    period_id=resolved.run.period_id,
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
                ),
            ),
            self_available=self_available,
        )

    async def _get_department_scope_dashboard(
        self,
        *,
        user: User,
        period_id: int | None,
        scope_id: int | None,
        department_id: int,
        scope_metadata: DepartmentScopeMetadata | UniversityScopeMetadata,
        available_departments: list[AnalysisDepartmentOption] | None = None,
        scope_label: str | None = None,
        include_self_available: bool,
    ) -> DepartmentDashboardResponse | UniversityDashboardResponse:
        selection = await self._resolve_selection_for_university(
            university_id=user.university_id,
            period_id=period_id,
            scope_id=scope_id,
            evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
        )
        resolved = selection.resolved
        if include_self_available and selection.rollup is not None:
            self_available = (
                self._rollup_faculty_metric(
                    bundle=selection.rollup,
                    faculty_id=int(user.id),
                )
                is not None
            )
        else:
            self_available = (
                await self._self_available(
                    university_id=user.university_id,
                    period_id=(
                        int(resolved.period.id) if resolved.period is not None else period_id
                    ),
                    faculty_id=user.id,
                )
                if include_self_available
                else None
            )
        if selection.rollup is not None:
            scoped_metrics = self._rollup_scope_source_metrics_for_department(
                bundle=selection.rollup,
                department_id=department_id,
            )
            department_result = next(
                (
                    row
                    for row in selection.rollup.department_results
                    if int(row.department_id) == int(department_id)
                ),
                None,
            )
            if department_result is None or department_result.dept_overall_score is None:
                return self._dashboard_response(
                    scope=scope_metadata,
                    period=selection.rollup.records_period,
                    warning=self._build_warning_state(run=None),
                    empty_state=AnalysisResultEmptyState(
                        is_empty=True,
                        reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                    ),
                    summary=AnalysisDashboardSummary(),
                    collections=AnalysisDashboardCollections(),
                    available_departments=available_departments,
                    self_available=self_available,
                )
            criterion_scores = (
                self._criterion_score_items(
                    department_result.criterion_averages,
                    criterion_titles=self._criterion_titles_from_rollup_bundle(
                        selection.rollup.detail_bundle
                    ),
                )
                if selection.rollup.detail_bundle is not None
                else []
            )
            trend_points = await self._build_rollup_trend_points(
                university_id=user.university_id,
                anchor_scope=selection.rollup.scope,
                score_resolver=lambda bundle: self._as_float(
                    next(
                        (
                            row.dept_overall_score
                            for row in bundle.department_results
                            if int(row.department_id) == int(department_id)
                        ),
                        None,
                    )
                ),
            )
            previous_score = trend_points[-2].overall_score if len(trend_points) >= 2 else None
            qualitative_rows = self._rollup_scope_qualitative_rows(
                metrics=scoped_metrics,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            return self._dashboard_response(
                scope=scope_metadata,
                period=selection.rollup.records_period,
                warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
                summary=AnalysisDashboardSummary(
                    overall_score=self._as_float(department_result.dept_overall_score),
                    response_count=self._rollup_scope_response_count(
                        metrics=scoped_metrics,
                        evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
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
                                    selection.rollup.university_result.university_overall_score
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
        if resolved.run is None:
            return self._dashboard_response(
                scope=scope_metadata,
                period=self._build_period_metadata(resolved=resolved),
                warning=self._build_warning_state(run=None),
                empty_state=self._empty_state_for_missing_run(resolved=resolved),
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

        faculty_ids = await self._faculty_ids_for_department(department_id=department_id)
        qualitative_rows = await self._load_scope_qualitative_rows(
            run_id=resolved.run.id,
            faculty_ids=faculty_ids,
        )
        criterion_scores = self._criterion_score_items(
            department_result.criterion_averages,
            criterion_titles=self._criterion_title_map(resolved.period),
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
                    period_id=resolved.run.period_id,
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
        if resolved.period is None:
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
        template_mode = resolved.period.template_mode.value if resolved.period is not None else None
        combined_sections: list[AnalysisOverviewCriteriaSection] = []
        if resolved.period is not None and resolved.period.template_mode is TemplateMode.SEPARATE:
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

    async def _build_rollup_overview_for_faculty_scope(
        self,
        *,
        scope: FacultyScopeMetadata | DepartmentScopeMetadata,
        bundle: _RollupScopeBundle,
        faculty_id: int,
        self_available: bool | None = None,
    ) -> FacultyOverviewResponse | DepartmentOverviewResponse:
        faculty_metric = self._rollup_faculty_metric(
            bundle=bundle,
            faculty_id=int(faculty_id),
        )
        if self_available is None and isinstance(scope, DepartmentScopeMetadata):
            self_available = faculty_metric is not None
        if faculty_metric is None or faculty_metric.overall_score is None:
            return self._overview_response(
                scope=scope,
                period=bundle.records_period,
                warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                ),
                summary=AnalysisOverviewSummary(),
                collections=AnalysisOverviewCollections(),
                self_available=self_available,
            )

        scoped_metrics = self._rollup_scope_source_metrics_for_faculty(
            bundle=bundle,
            faculty_id=faculty_id,
        )
        student_criterion_map = self._rollup_quantitative_values(
            metrics=scoped_metrics,
            detail_bundle=bundle.detail_bundle,
            evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
        )[1]
        department_head_criterion_map = self._rollup_quantitative_values(
            metrics=scoped_metrics,
            detail_bundle=bundle.detail_bundle,
            evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
        )[1]
        criterion_titles = self._criterion_titles_from_rollup_bundle(bundle.detail_bundle)
        student_rows = self._rollup_scope_qualitative_rows(
            metrics=scoped_metrics,
            evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
        )
        department_rows = self._rollup_scope_qualitative_rows(
            metrics=scoped_metrics,
            evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
        )
        department_id = (
            scope.department_id
            if isinstance(scope, (FacultyScopeMetadata, DepartmentScopeMetadata))
            else None
        )
        return self._overview_response(
            scope=scope,
            period=bundle.records_period,
            warning=self._build_warning_state(run=None),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisOverviewSummary(
                academic_term_label=self._rollup_academic_term_label(bundle=bundle),
                respondents_count=self._rollup_scope_response_count(
                    metrics=scoped_metrics,
                    evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
                ),
                overall_score=faculty_metric.overall_score,
            ),
            collections=AnalysisOverviewCollections(
                comparison_chart=await self._build_rollup_faculty_comparison_chart(
                    bundle=bundle,
                    faculty_id=faculty_id,
                    department_id=department_id,
                ),
                criteria_breakdown=self._build_overview_criteria_breakdown_for_template_mode(
                    template_mode=(bundle.detail_bundle.mode if bundle.detail_bundle else None),
                    combined_criteria=(
                        self._criterion_score_items(
                            faculty_metric.criterion_averages,
                            criterion_titles=criterion_titles,
                        )
                        if bundle.detail_bundle is not None
                        else []
                    ),
                    student_criteria=(
                        self._criterion_score_items(
                            student_criterion_map,
                            criterion_titles=criterion_titles,
                        )
                        if bundle.detail_bundle is not None
                        else []
                    ),
                    department_head_criteria=(
                        self._criterion_score_items(
                            department_head_criterion_map,
                            criterion_titles=criterion_titles,
                        )
                        if bundle.detail_bundle is not None
                        else []
                    ),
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

    async def _build_rollup_overview_for_department_scope(
        self,
        *,
        scope: DepartmentScopeMetadata | UniversityScopeMetadata,
        bundle: _RollupScopeBundle,
        department_id: int,
        available_departments: list[AnalysisDepartmentOption] | None = None,
        self_available: bool | None = None,
        scope_label: str | None = None,
    ) -> DepartmentOverviewResponse | UniversityOverviewResponse:
        department_result = next(
            (
                row
                for row in bundle.department_results
                if int(row.department_id) == int(department_id)
            ),
            None,
        )
        if department_result is None or department_result.dept_overall_score is None:
            return self._overview_response(
                scope=scope,
                period=bundle.records_period,
                warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                ),
                summary=AnalysisOverviewSummary(),
                collections=AnalysisOverviewCollections(),
                available_departments=available_departments,
                self_available=self_available,
            )

        scoped_metrics = self._rollup_scope_source_metrics_for_department(
            bundle=bundle,
            department_id=department_id,
        )
        student_criterion_map = self._rollup_quantitative_values(
            metrics=scoped_metrics,
            detail_bundle=bundle.detail_bundle,
            evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
        )[1]
        department_head_criterion_map = self._rollup_quantitative_values(
            metrics=scoped_metrics,
            detail_bundle=bundle.detail_bundle,
            evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
        )[1]
        criterion_titles = self._criterion_titles_from_rollup_bundle(bundle.detail_bundle)
        student_rows = self._rollup_scope_qualitative_rows(
            metrics=scoped_metrics,
            evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
        )
        department_rows = self._rollup_scope_qualitative_rows(
            metrics=scoped_metrics,
            evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
        )
        return self._overview_response(
            scope=scope,
            period=bundle.records_period,
            warning=self._build_warning_state(run=None),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisOverviewSummary(
                academic_term_label=self._rollup_academic_term_label(bundle=bundle),
                respondents_count=self._rollup_scope_response_count(
                    metrics=scoped_metrics,
                    evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
                ),
                overall_score=self._as_float(department_result.dept_overall_score),
            ),
            collections=AnalysisOverviewCollections(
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
                                bundle.university_result.university_overall_score
                            ),
                            highlighted=False,
                        ),
                    ],
                ),
                criteria_breakdown=self._build_overview_criteria_breakdown_for_template_mode(
                    template_mode=(bundle.detail_bundle.mode if bundle.detail_bundle else None),
                    combined_criteria=(
                        self._criterion_score_items(
                            department_result.criterion_averages,
                            criterion_titles=criterion_titles,
                        )
                        if bundle.detail_bundle is not None
                        else []
                    ),
                    student_criteria=(
                        self._criterion_score_items(
                            student_criterion_map,
                            criterion_titles=criterion_titles,
                        )
                        if bundle.detail_bundle is not None
                        else []
                    ),
                    department_head_criteria=(
                        self._criterion_score_items(
                            department_head_criterion_map,
                            criterion_titles=criterion_titles,
                        )
                        if bundle.detail_bundle is not None
                        else []
                    ),
                ),
                student_feedback=self._bucket_feedback(student_rows),
                department_head_remarks=self._remark_items(department_rows),
            ),
            available_departments=available_departments,
            self_available=self_available,
        )

    async def _build_rollup_overview_for_university_scope(
        self,
        *,
        scope: UniversityScopeMetadata,
        bundle: _RollupScopeBundle,
        available_departments: list[AnalysisDepartmentOption] | None = None,
    ) -> UniversityOverviewResponse:
        if bundle.university_result.university_overall_score is None:
            return self._overview_response(
                scope=scope,
                period=bundle.records_period,
                warning=self._build_warning_state(run=None),
                empty_state=AnalysisResultEmptyState(
                    is_empty=True,
                    reason=AnalysisResultEmptyReason.NO_SCOPE_RESULTS,
                ),
                summary=AnalysisOverviewSummary(),
                collections=AnalysisOverviewCollections(),
                available_departments=available_departments,
            )

        scoped_metrics = list(bundle.source_metrics)
        criterion_titles = self._criterion_titles_from_rollup_bundle(bundle.detail_bundle)
        student_criterion_map = self._rollup_quantitative_values(
            metrics=scoped_metrics,
            detail_bundle=bundle.detail_bundle,
            evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
        )[1]
        department_head_criterion_map = self._rollup_quantitative_values(
            metrics=scoped_metrics,
            detail_bundle=bundle.detail_bundle,
            evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
        )[1]
        qualitative_rows = self._rollup_scope_qualitative_rows(
            metrics=scoped_metrics,
            evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
        )
        return self._overview_response(
            scope=scope,
            period=bundle.records_period,
            warning=self._build_warning_state(run=None),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisOverviewSummary(
                academic_term_label=self._rollup_academic_term_label(bundle=bundle),
                respondents_count=self._rollup_scope_response_count(
                    metrics=scoped_metrics,
                    evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
                ),
                overall_score=self._as_float(bundle.university_result.university_overall_score),
            ),
            collections=AnalysisOverviewCollections(
                comparison_chart=AnalysisDashboardComparison(
                    title='Department Scores',
                    items=[
                        AnalysisDashboardComparisonItem(
                            label=item.department_name,
                            overall_score=item.overall_score,
                        )
                        for item in await self._university_rollup_department_items(
                            department_results=bundle.department_results,
                            preview_limit=None,
                        )
                    ],
                ),
                criteria_breakdown=self._build_overview_criteria_breakdown_for_template_mode(
                    template_mode=(bundle.detail_bundle.mode if bundle.detail_bundle else None),
                    combined_criteria=(
                        self._criterion_score_items(
                            bundle.university_result.criterion_averages,
                            criterion_titles=criterion_titles,
                        )
                        if bundle.detail_bundle is not None
                        else []
                    ),
                    student_criteria=(
                        self._criterion_score_items(
                            student_criterion_map,
                            criterion_titles=criterion_titles,
                        )
                        if bundle.detail_bundle is not None
                        else []
                    ),
                    department_head_criteria=(
                        self._criterion_score_items(
                            department_head_criterion_map,
                            criterion_titles=criterion_titles,
                        )
                        if bundle.detail_bundle is not None
                        else []
                    ),
                ),
                feedback=self._bucket_feedback(qualitative_rows),
            ),
            available_departments=available_departments,
        )

    async def _rollup_subject_options_for_faculty_metric(
        self,
        *,
        faculty_metric: _RollupFacultyMetric,
    ) -> list[AnalysisSubjectOption]:
        subject_map = await self._subject_map(
            [item.subject_id for item in faculty_metric.subject_scores]
        )
        options = [
            AnalysisSubjectOption(
                subject_id=item.subject_id,
                subject_code=subject_map.get(int(item.subject_id), {}).get('code'),
                subject_name=subject_map.get(int(item.subject_id), {}).get(
                    'name', f'Subject {item.subject_id}'
                ),
            )
            for item in faculty_metric.subject_scores
        ]
        options.sort(
            key=lambda item: (
                (item.subject_code or item.subject_name).lower(),
                item.subject_id,
            )
        )
        return options

    async def _build_rollup_template_detail_for_faculty_scope(
        self,
        *,
        scope: FacultyScopeMetadata | DepartmentScopeMetadata,
        bundle: _RollupScopeBundle,
        faculty_id: int,
        evaluator_source: AnalysisResultEvaluatorSource,
        subject_id: int | None,
        self_available: bool | None = None,
    ) -> FacultyTemplateDetailResponse | DepartmentTemplateDetailResponse:
        faculty_metric = self._rollup_faculty_metric(
            bundle=bundle,
            faculty_id=int(faculty_id),
        )
        if self_available is None and isinstance(scope, DepartmentScopeMetadata):
            self_available = faculty_metric is not None
        if faculty_metric is None or faculty_metric.overall_score is None:
            return self._template_detail_response(
                scope=scope,
                period=bundle.records_period,
                evaluator_source=evaluator_source,
                warning=self._build_warning_state(run=None),
                empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                summary=AnalysisTemplateDetailSummary(),
                collections=AnalysisTemplateDetailCollections(),
                self_available=self_available,
                subject_options=[],
                selected_subject_id=None,
            )

        subject_allowed = evaluator_source in (
            AnalysisResultEvaluatorSource.COMBINED,
            AnalysisResultEvaluatorSource.STUDENT,
        )
        subject_options = (
            await self._rollup_subject_options_for_faculty_metric(faculty_metric=faculty_metric)
            if subject_allowed and bundle.detail_bundle is not None
            else []
        )
        valid_subject_ids = {option.subject_id for option in subject_options}
        selected_subject_id = subject_id if subject_id in valid_subject_ids else None
        scoped_metrics = self._rollup_scope_source_metrics_for_faculty(
            bundle=bundle,
            faculty_id=faculty_id,
        )
        qualitative_rows = self._rollup_scope_qualitative_rows(
            metrics=scoped_metrics,
            evaluator_source=evaluator_source,
        )
        qualitative_score, sentiment_distribution, dominant_sentiment = self._qualitative_summary(
            qualitative_rows
        )
        overall_numerical_score = (
            self._rollup_quantitative_values(
                metrics=scoped_metrics,
                detail_bundle=bundle.detail_bundle,
                evaluator_source=evaluator_source,
                subject_id=selected_subject_id,
            )[2]
            if bundle.detail_bundle is not None
            else faculty_metric.quantitative_score_normalized
        )
        overall_evaluation_score = faculty_metric.overall_score
        if selected_subject_id is not None:
            subject_result = next(
                (
                    row
                    for row in faculty_metric.subject_scores
                    if int(row.subject_id) == int(selected_subject_id)
                ),
                None,
            )
            if subject_result is not None:
                overall_evaluation_score = subject_result.overall_score

        return self._template_detail_response(
            scope=scope,
            period=bundle.records_period,
            evaluator_source=evaluator_source,
            warning=self._build_warning_state(run=None),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisTemplateDetailSummary(
                template_mode=bundle.detail_bundle.mode.value if bundle.detail_bundle else None,
                respondents_count=self._rollup_scope_response_count(
                    metrics=scoped_metrics,
                    evaluator_source=evaluator_source,
                    subject_id=selected_subject_id,
                ),
                numerical_weight=float(NUMERICAL_SCORE_WEIGHT),
                qualitative_weight=float(QUALITATIVE_SCORE_WEIGHT),
                overall_numerical_score=overall_numerical_score,
                overall_numerical_score_context=(
                    AnalysisResultContextLabel.SELECTED_SUBJECT
                    if selected_subject_id is not None
                    else AnalysisResultContextLabel.OVERALL
                ),
                qualitative_score=qualitative_score,
                qualitative_score_context=AnalysisResultContextLabel.OVERALL,
                dominant_sentiment=dominant_sentiment,
                sentiment_distribution=sentiment_distribution,
                overall_evaluation_score=overall_evaluation_score,
                overall_evaluation_score_context=AnalysisResultContextLabel.OVERALL,
            ),
            collections=AnalysisTemplateDetailCollections(
                sections=(
                    self._build_rollup_template_sections(
                        detail_bundle=bundle.detail_bundle,
                        metrics=scoped_metrics,
                        evaluator_source=evaluator_source,
                        subject_id=selected_subject_id,
                    )
                    if bundle.detail_bundle is not None
                    else []
                )
            ),
            self_available=self_available,
            subject_options=subject_options,
            selected_subject_id=selected_subject_id,
        )

    async def _build_rollup_template_detail_for_department_scope(
        self,
        *,
        scope: DepartmentScopeMetadata | UniversityScopeMetadata,
        bundle: _RollupScopeBundle,
        department_id: int,
        evaluator_source: AnalysisResultEvaluatorSource,
        available_departments: list[AnalysisDepartmentOption] | None = None,
        self_available: bool | None = None,
    ) -> DepartmentTemplateDetailResponse | UniversityTemplateDetailResponse:
        department_result = next(
            (
                row
                for row in bundle.department_results
                if int(row.department_id) == int(department_id)
            ),
            None,
        )
        if department_result is None or department_result.dept_overall_score is None:
            return self._template_detail_response(
                scope=scope,
                period=bundle.records_period,
                evaluator_source=evaluator_source,
                warning=self._build_warning_state(run=None),
                empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                summary=AnalysisTemplateDetailSummary(),
                collections=AnalysisTemplateDetailCollections(),
                available_departments=available_departments,
                self_available=self_available,
            )

        scoped_metrics = self._rollup_scope_source_metrics_for_department(
            bundle=bundle,
            department_id=department_id,
        )
        qualitative_rows = self._rollup_scope_qualitative_rows(
            metrics=scoped_metrics,
            evaluator_source=evaluator_source,
        )
        qualitative_score, sentiment_distribution, dominant_sentiment = self._qualitative_summary(
            qualitative_rows
        )
        overall_numerical_score = self._rollup_quantitative_values(
            metrics=scoped_metrics,
            detail_bundle=bundle.detail_bundle,
            evaluator_source=evaluator_source,
        )[2]
        return self._template_detail_response(
            scope=scope,
            period=bundle.records_period,
            evaluator_source=evaluator_source,
            warning=self._build_warning_state(run=None),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisTemplateDetailSummary(
                template_mode=bundle.detail_bundle.mode.value if bundle.detail_bundle else None,
                respondents_count=self._rollup_scope_response_count(
                    metrics=scoped_metrics,
                    evaluator_source=evaluator_source,
                ),
                numerical_weight=float(NUMERICAL_SCORE_WEIGHT),
                qualitative_weight=float(QUALITATIVE_SCORE_WEIGHT),
                overall_numerical_score=overall_numerical_score,
                qualitative_score=qualitative_score,
                dominant_sentiment=dominant_sentiment,
                sentiment_distribution=sentiment_distribution,
                overall_evaluation_score=self._as_float(department_result.dept_overall_score),
            ),
            collections=AnalysisTemplateDetailCollections(
                sections=(
                    self._build_rollup_template_sections(
                        detail_bundle=bundle.detail_bundle,
                        metrics=scoped_metrics,
                        evaluator_source=evaluator_source,
                    )
                    if bundle.detail_bundle is not None
                    else []
                )
            ),
            available_departments=available_departments,
            self_available=self_available,
        )

    async def _build_rollup_template_detail_for_university_scope(
        self,
        *,
        scope: UniversityScopeMetadata,
        bundle: _RollupScopeBundle,
        evaluator_source: AnalysisResultEvaluatorSource,
        available_departments: list[AnalysisDepartmentOption] | None = None,
    ) -> UniversityTemplateDetailResponse:
        if bundle.university_result.university_overall_score is None:
            return self._template_detail_response(
                scope=scope,
                period=bundle.records_period,
                evaluator_source=evaluator_source,
                warning=self._build_warning_state(run=None),
                empty_state=self._empty_state_for_scope(evaluator_source=evaluator_source),
                summary=AnalysisTemplateDetailSummary(),
                collections=AnalysisTemplateDetailCollections(),
                available_departments=available_departments,
            )

        scoped_metrics = list(bundle.source_metrics)
        qualitative_rows = self._rollup_scope_qualitative_rows(
            metrics=scoped_metrics,
            evaluator_source=evaluator_source,
        )
        qualitative_score, sentiment_distribution, dominant_sentiment = self._qualitative_summary(
            qualitative_rows
        )
        overall_numerical_score = self._rollup_quantitative_values(
            metrics=scoped_metrics,
            detail_bundle=bundle.detail_bundle,
            evaluator_source=evaluator_source,
        )[2]
        return self._template_detail_response(
            scope=scope,
            period=bundle.records_period,
            evaluator_source=evaluator_source,
            warning=self._build_warning_state(run=None),
            empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
            summary=AnalysisTemplateDetailSummary(
                template_mode=bundle.detail_bundle.mode.value if bundle.detail_bundle else None,
                respondents_count=self._rollup_scope_response_count(
                    metrics=scoped_metrics,
                    evaluator_source=evaluator_source,
                ),
                numerical_weight=float(NUMERICAL_SCORE_WEIGHT),
                qualitative_weight=float(QUALITATIVE_SCORE_WEIGHT),
                overall_numerical_score=overall_numerical_score,
                qualitative_score=qualitative_score,
                dominant_sentiment=dominant_sentiment,
                sentiment_distribution=sentiment_distribution,
                overall_evaluation_score=self._as_float(
                    bundle.university_result.university_overall_score
                ),
            ),
            collections=AnalysisTemplateDetailCollections(
                sections=(
                    self._build_rollup_template_sections(
                        detail_bundle=bundle.detail_bundle,
                        metrics=scoped_metrics,
                        evaluator_source=evaluator_source,
                    )
                    if bundle.detail_bundle is not None
                    else []
                )
            ),
            available_departments=available_departments,
        )

    def _build_overview_criteria_breakdown_for_template_mode(
        self,
        *,
        template_mode: TemplateMode | None,
        combined_criteria: list[CriterionScoreItem],
        student_criteria: list[CriterionScoreItem],
        department_head_criteria: list[CriterionScoreItem],
    ) -> AnalysisOverviewCriteriaBreakdown:
        template_mode_value = template_mode.value if template_mode is not None else None
        combined_sections: list[AnalysisOverviewCriteriaSection] = []
        if template_mode is TemplateMode.SEPARATE:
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
            template_mode=template_mode_value,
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

    def _rollup_evaluator_roles(
        self,
        evaluator_source: AnalysisResultEvaluatorSource,
    ) -> tuple[AnalysisEvaluatorRole, ...]:
        if evaluator_source is AnalysisResultEvaluatorSource.STUDENT:
            return (AnalysisEvaluatorRole.STUDENT,)
        if evaluator_source is AnalysisResultEvaluatorSource.DEPARTMENT_HEAD:
            return (AnalysisEvaluatorRole.DEPARTMENT_HEAD,)
        return (
            AnalysisEvaluatorRole.STUDENT,
            AnalysisEvaluatorRole.DEPARTMENT_HEAD,
        )

    def _rollup_scope_source_metrics_for_faculty(
        self,
        *,
        bundle: _RollupScopeBundle,
        faculty_id: int,
    ) -> list[_RollupFacultySourceMetric]:
        return [
            metric
            for metric in bundle.source_metrics
            if int(metric.faculty_key) == int(faculty_id)
            or (
                metric.linked_faculty_id is not None
                and int(metric.linked_faculty_id) == int(faculty_id)
            )
        ]

    def _rollup_faculty_metric(
        self,
        *,
        bundle: _RollupScopeBundle,
        faculty_id: int,
    ) -> _RollupFacultyMetric | None:
        direct_metric = bundle.faculty_metrics.get(int(faculty_id))
        if direct_metric is not None:
            return direct_metric
        return next(
            (
                metric
                for metric in bundle.faculty_metrics.values()
                if metric.linked_faculty_id is not None
                and int(metric.linked_faculty_id) == int(faculty_id)
            ),
            None,
        )

    def _rollup_scope_source_metrics_for_department(
        self,
        *,
        bundle: _RollupScopeBundle,
        department_id: int,
    ) -> list[_RollupFacultySourceMetric]:
        return [
            metric
            for metric in bundle.source_metrics
            if metric.department_id is not None and int(metric.department_id) == int(department_id)
        ]

    def _rollup_scope_qualitative_rows(
        self,
        *,
        metrics: list[_RollupFacultySourceMetric],
        evaluator_source: AnalysisResultEvaluatorSource,
        subject_id: int | None = None,
    ) -> list[EvaluationAnalysisQualitativeResponse | HistoricalEvaluationAnalysisResponse]:
        roles = set(self._rollup_evaluator_roles(evaluator_source))
        rows: list[
            EvaluationAnalysisQualitativeResponse | HistoricalEvaluationAnalysisResponse
        ] = []
        for metric in metrics:
            for row in metric.qualitative_rows:
                if getattr(row, 'evaluator_role', None) not in roles:
                    continue
                if subject_id is not None and int(getattr(row, 'subject_id', 0) or 0) != int(
                    subject_id
                ):
                    continue
                rows.append(row)
        return rows

    def _rollup_scope_response_count(
        self,
        *,
        metrics: list[_RollupFacultySourceMetric],
        evaluator_source: AnalysisResultEvaluatorSource,
        subject_id: int | None = None,
    ) -> int:
        qualitative_rows = self._rollup_scope_qualitative_rows(
            metrics=metrics,
            evaluator_source=evaluator_source,
            subject_id=subject_id,
        )
        qualitative_count = len(
            {
                int(getattr(row, 'response_id', getattr(row, 'record_id', row.id)))
                for row in qualitative_rows
            }
        )
        quantitative_count = 0
        for metric in metrics:
            for role in self._rollup_evaluator_roles(evaluator_source):
                if subject_id is not None:
                    scoped_rows = [
                        row
                        for row in metric.subject_rows
                        if row.evaluator_role is role and int(row.subject_id) == int(subject_id)
                    ]
                else:
                    scoped_rows = list(metric.question_rows_by_role.get(role, []))
                quantitative_count += max(
                    (int(row.response_count) for row in scoped_rows),
                    default=0,
                )
        return max(qualitative_count, quantitative_count)

    def _build_rollup_template_section(
        self,
        *,
        binding: _RollupTemplateBinding,
        label: str,
        evaluator_source: AnalysisResultEvaluatorSource,
        quantitative_rows: list[_RollupQuestionAccumulator | _RollupSubjectQuestionAccumulator],
        qualitative_rows: list[
            EvaluationAnalysisQualitativeResponse | HistoricalEvaluationAnalysisResponse
        ],
        context_label: AnalysisResultContextLabel,
    ) -> AnalysisTemplateDetailSection:
        question_metrics = self._question_metric_map(quantitative_rows)
        criteria: list[AnalysisTemplateCriterionMetric] = []
        for criterion in binding.criteria:
            criterion_questions = [
                question
                for question in binding.questions
                if question.question_type == QuestionType.LIKERT.value
                and question.criterion_id is not None
                and int(question.criterion_id) == int(criterion.criterion_id)
            ]
            question_items = [
                AnalysisTemplateQuestionMetric(
                    template_question_id=int(question.template_question_id),
                    prompt=question.prompt,
                    question_type=question.question_type,
                    average_score=question_metrics.get(int(question.template_question_id), {}).get(
                        'average_score'
                    ),
                    response_count=int(
                        question_metrics.get(int(question.template_question_id), {}).get(
                            'response_count'
                        )
                        or 0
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
                    criterion_id=int(criterion.criterion_id),
                    title=criterion.title,
                    description=criterion.description,
                    weight_pct=self._as_float(criterion.weight_pct),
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
                template_question_id=int(question.template_question_id),
                prompt=question.prompt,
                average_qualitative_score=(
                    mean(score_by_question.get(int(question.template_question_id), []))
                    if score_by_question.get(int(question.template_question_id), [])
                    else None
                ),
                responses=text_items_by_question.get(int(question.template_question_id), []),
            )
            for question in binding.questions
            if question.question_type == QuestionType.OPEN_ENDED.value
        ]
        return AnalysisTemplateDetailSection(
            label=label,
            evaluator_source=evaluator_source,
            template_id=binding.template_id,
            template_name=binding.template_name,
            scale_max=binding.scale_max,
            context_label=context_label,
            criteria=criteria,
            open_ended_questions=open_ended_questions,
        )

    def _rollup_academic_term_label(self, *, bundle: _RollupScopeBundle) -> str | None:
        return (
            bundle.records_period.scope_label
            or bundle.records_period.period_label
            or bundle.records_period.school_year_label
        )

    def _rollup_template_quantitative_rows(
        self,
        *,
        metrics: list[_RollupFacultySourceMetric],
        evaluator_role: AnalysisEvaluatorRole,
        subject_id: int | None = None,
    ) -> list[_RollupQuestionAccumulator | _RollupSubjectQuestionAccumulator]:
        if subject_id is not None:
            return [
                row
                for metric in metrics
                for row in metric.subject_rows
                if row.evaluator_role is evaluator_role and int(row.subject_id) == int(subject_id)
            ]
        return [
            row
            for metric in metrics
            for row in metric.question_rows_by_role.get(evaluator_role, [])
        ]

    def _rollup_quantitative_values(
        self,
        *,
        metrics: list[_RollupFacultySourceMetric],
        detail_bundle: _RollupTemplateBundle | None,
        evaluator_source: AnalysisResultEvaluatorSource,
        subject_id: int | None = None,
    ) -> tuple[dict[str, float], dict[str, float], float | None]:
        if detail_bundle is None:
            return ({}, {}, None)
        helper = self._aggregation_helper()
        if subject_id is not None:
            if evaluator_source is AnalysisResultEvaluatorSource.DEPARTMENT_HEAD:
                return ({}, {}, None)
            student_binding = detail_bundle.bindings_by_role.get(AnalysisEvaluatorRole.STUDENT)
            if student_binding is None:
                return ({}, {}, None)
            subject_rows = self._rollup_template_quantitative_rows(
                metrics=metrics,
                evaluator_role=AnalysisEvaluatorRole.STUDENT,
                subject_id=subject_id,
            )
            if not subject_rows:
                return ({}, {}, None)
            question_averages, criterion_averages, _quantitative_score, normalized_score = (
                helper._build_shared_quantitative_values(
                    question_rows=subject_rows,
                    context=self._role_context_from_rollup_binding(binding=student_binding),
                )
            )
            return (question_averages, criterion_averages, self._as_float(normalized_score))

        student_rows = self._rollup_template_quantitative_rows(
            metrics=metrics,
            evaluator_role=AnalysisEvaluatorRole.STUDENT,
        )
        department_head_rows = self._rollup_template_quantitative_rows(
            metrics=metrics,
            evaluator_role=AnalysisEvaluatorRole.DEPARTMENT_HEAD,
        )
        student_criterion_rows = [
            row
            for metric in metrics
            for row in metric.criterion_rows_by_role.get(AnalysisEvaluatorRole.STUDENT, [])
        ]
        department_head_criterion_rows = [
            row
            for metric in metrics
            for row in metric.criterion_rows_by_role.get(AnalysisEvaluatorRole.DEPARTMENT_HEAD, [])
        ]
        if (
            detail_bundle.mode is TemplateMode.SEPARATE
            and evaluator_source is AnalysisResultEvaluatorSource.COMBINED
        ):
            if (
                not student_rows
                and not department_head_rows
                and not student_criterion_rows
                and not department_head_criterion_rows
            ):
                return ({}, {}, None)
            (
                question_averages,
                criterion_averages,
                _quantitative_score,
                normalized_score,
                _score_composition,
            ) = helper._build_separate_quantitative_values(
                student_question_rows=student_rows,
                department_question_rows=department_head_rows,
                student_criterion_rows=student_criterion_rows,
                department_criterion_rows=department_head_criterion_rows,
                student_context=self._role_context_from_rollup_binding(
                    binding=detail_bundle.bindings_by_role[AnalysisEvaluatorRole.STUDENT]
                ),
                department_context=self._role_context_from_rollup_binding(
                    binding=detail_bundle.bindings_by_role[AnalysisEvaluatorRole.DEPARTMENT_HEAD]
                ),
                base_score_composition=AnalysisScoreComposition.COMPOSITE,
            )
            return (question_averages, criterion_averages, self._as_float(normalized_score))

        if evaluator_source is AnalysisResultEvaluatorSource.COMBINED:
            scoped_rows = student_rows + department_head_rows
            evaluator_role = (
                AnalysisEvaluatorRole.STUDENT
                if AnalysisEvaluatorRole.STUDENT in detail_bundle.bindings_by_role
                else AnalysisEvaluatorRole.DEPARTMENT_HEAD
            )
        else:
            evaluator_role = (
                AnalysisEvaluatorRole.STUDENT
                if evaluator_source is not AnalysisResultEvaluatorSource.DEPARTMENT_HEAD
                else AnalysisEvaluatorRole.DEPARTMENT_HEAD
            )
            scoped_rows = (
                student_rows
                if evaluator_role is AnalysisEvaluatorRole.STUDENT
                else department_head_rows
            )
        scoped_binding = detail_bundle.bindings_by_role.get(evaluator_role)
        if scoped_binding is None or not scoped_rows:
            return ({}, {}, None)
        question_averages, criterion_averages, _quantitative_score, normalized_score = (
            helper._build_shared_quantitative_values(
                question_rows=scoped_rows,
                context=self._role_context_from_rollup_binding(binding=scoped_binding),
            )
        )
        return (question_averages, criterion_averages, self._as_float(normalized_score))

    def _build_rollup_template_sections(
        self,
        *,
        detail_bundle: _RollupTemplateBundle,
        metrics: list[_RollupFacultySourceMetric],
        evaluator_source: AnalysisResultEvaluatorSource,
        subject_id: int | None = None,
    ) -> list[AnalysisTemplateDetailSection]:
        sections: list[AnalysisTemplateDetailSection] = []
        context_label = (
            AnalysisResultContextLabel.SELECTED_SUBJECT
            if subject_id is not None
            else AnalysisResultContextLabel.OVERALL
        )
        if (
            detail_bundle.mode is TemplateMode.SEPARATE
            and evaluator_source is AnalysisResultEvaluatorSource.COMBINED
        ):
            role_specs = (
                (
                    AnalysisEvaluatorRole.STUDENT,
                    'Student Evaluation',
                    AnalysisResultEvaluatorSource.STUDENT,
                    context_label,
                ),
                (
                    AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                    'Department Head Evaluation',
                    AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
                    AnalysisResultContextLabel.OVERALL,
                ),
            )
        else:
            evaluator_role = (
                AnalysisEvaluatorRole.STUDENT
                if evaluator_source is not AnalysisResultEvaluatorSource.DEPARTMENT_HEAD
                else AnalysisEvaluatorRole.DEPARTMENT_HEAD
            )
            role_specs = (
                (
                    evaluator_role,
                    'Combined'
                    if evaluator_source is AnalysisResultEvaluatorSource.COMBINED
                    else (
                        'Student Evaluation'
                        if evaluator_source is AnalysisResultEvaluatorSource.STUDENT
                        else 'Department Head Evaluation'
                    ),
                    evaluator_source,
                    context_label
                    if evaluator_role is AnalysisEvaluatorRole.STUDENT
                    else AnalysisResultContextLabel.OVERALL,
                ),
            )

        for evaluator_role, label, role_source, role_context_label in role_specs:
            binding = detail_bundle.bindings_by_role.get(evaluator_role)
            if binding is None:
                continue
            quantitative_rows = (
                self._rollup_template_quantitative_rows(
                    metrics=metrics,
                    evaluator_role=AnalysisEvaluatorRole.STUDENT,
                    subject_id=subject_id,
                )
                + self._rollup_template_quantitative_rows(
                    metrics=metrics,
                    evaluator_role=AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                )
                if detail_bundle.mode is TemplateMode.SHARED
                and role_source is AnalysisResultEvaluatorSource.COMBINED
                else self._rollup_template_quantitative_rows(
                    metrics=metrics,
                    evaluator_role=evaluator_role,
                    subject_id=(
                        subject_id if evaluator_role is AnalysisEvaluatorRole.STUDENT else None
                    ),
                )
            )
            qualitative_rows = self._rollup_scope_qualitative_rows(
                metrics=metrics,
                evaluator_source=role_source,
                subject_id=subject_id if evaluator_role is AnalysisEvaluatorRole.STUDENT else None,
            )
            sections.append(
                self._build_rollup_template_section(
                    binding=binding,
                    label=label,
                    evaluator_source=role_source,
                    quantitative_rows=quantitative_rows,
                    qualitative_rows=qualitative_rows,
                    context_label=role_context_label,
                )
            )
        return sections

    async def _build_rollup_faculty_comparison_chart(
        self,
        *,
        bundle: _RollupScopeBundle,
        faculty_id: int,
        department_id: int | None,
    ) -> AnalysisDashboardComparison:
        faculty_metric = self._rollup_faculty_metric(
            bundle=bundle,
            faculty_id=int(faculty_id),
        )
        department_result = (
            None
            if department_id is None
            else next(
                (
                    row
                    for row in bundle.department_results
                    if int(row.department_id) == int(department_id)
                ),
                None,
            )
        )
        department_items = (
            []
            if department_id is None
            else await self._department_rollup_faculty_items(
                faculty_metrics=bundle.faculty_metrics,
                department_id=int(department_id),
                preview_limit=None,
            )
        )
        return AnalysisDashboardComparison(
            title='Your Score vs Department Average',
            items=[
                AnalysisDashboardComparisonItem(
                    label='Your Score',
                    overall_score=(
                        faculty_metric.overall_score if faculty_metric is not None else None
                    ),
                    highlighted=True,
                ),
                AnalysisDashboardComparisonItem(
                    label='Department Average',
                    overall_score=(
                        self._as_float(department_result.dept_overall_score)
                        if department_result is not None
                        else None
                    ),
                    highlighted=False,
                ),
            ],
            is_single_member_scope=len(department_items) <= 1,
        )

    async def _build_overview_for_faculty_scope(
        self,
        *,
        scope: FacultyScopeMetadata | DepartmentScopeMetadata,
        university_id: int,
        period_id: int | None,
        faculty_id: int,
        self_available: bool | None = None,
        resolved: _ResolvedResultRun | None = None,
    ) -> FacultyOverviewResponse | DepartmentOverviewResponse:
        if resolved is None:
            resolved = await self._resolve_run_for_university(
                university_id=university_id,
                period_id=period_id,
            )
        if resolved.run is None:
            if self_available is None and isinstance(scope, DepartmentScopeMetadata):
                self_available = False
            return self._overview_response(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                warning=self._build_warning_state(run=None),
                empty_state=self._empty_state_for_missing_run(resolved=resolved),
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
        criterion_titles = self._criterion_title_map(resolved.period)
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
                    period_id=resolved.run.period_id,
                    faculty_ids=[faculty_id],
                ),
                overall_score=self._faculty_overall_score(faculty_bundle),
            ),
            collections=AnalysisOverviewCollections(
                comparison_chart=await self._build_faculty_comparison_chart(
                    aggregation=combined,
                    faculty_id=faculty_id,
                    department_id=department_id,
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
        period_id: int | None,
        department_id: int,
        available_departments: list[AnalysisDepartmentOption] | None = None,
        self_available: bool | None = None,
        resolved: _ResolvedResultRun | None = None,
    ) -> DepartmentOverviewResponse | UniversityOverviewResponse:
        if resolved is None:
            resolved = await self._resolve_run_for_university(
                university_id=university_id,
                period_id=period_id,
            )
        if resolved.run is None:
            return self._overview_response(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                warning=self._build_warning_state(run=None),
                empty_state=self._empty_state_for_missing_run(resolved=resolved),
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
        faculty_ids = await self._faculty_ids_for_department(department_id=department_id)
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
                    period_id=resolved.run.period_id,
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
                        criterion_titles=self._criterion_title_map(resolved.period),
                    ),
                    student_criteria=self._criterion_score_items(
                        self._find_department_result(
                            aggregation=student,
                            department_id=department_id,
                        ).criterion_averages,
                        criterion_titles=self._criterion_title_map(resolved.period),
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
                        criterion_titles=self._criterion_title_map(resolved.period),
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
        period_id: int | None,
        available_departments: list[AnalysisDepartmentOption] | None = None,
        resolved: _ResolvedResultRun | None = None,
    ) -> UniversityOverviewResponse:
        if resolved is None:
            resolved = await self._resolve_run_for_university(
                university_id=university_id,
                period_id=period_id,
            )
        if resolved.run is None:
            return self._overview_response(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                warning=self._build_warning_state(run=None),
                empty_state=self._empty_state_for_missing_run(resolved=resolved),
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
                respondents_count=await self._count_scope_responses(
                    period_id=resolved.run.period_id
                ),
                overall_score=self._as_float(combined.university_result.university_overall_score),
            ),
            collections=AnalysisOverviewCollections(
                comparison_chart=AnalysisDashboardComparison(
                    title='Department Scores',
                    items=[
                        AnalysisDashboardComparisonItem(
                            label=item.department_name,
                            overall_score=item.overall_score,
                        )
                        for item in await self._university_department_items(
                            aggregation=combined,
                            preview_limit=None,
                        )
                    ],
                ),
                criteria_breakdown=self._build_overview_criteria_breakdown(
                    resolved=resolved,
                    combined_criteria=self._criterion_score_items(
                        combined.university_result.criterion_averages,
                        criterion_titles=self._criterion_title_map(resolved.period),
                    ),
                    student_criteria=self._criterion_score_items(
                        student.university_result.criterion_averages,
                        criterion_titles=self._criterion_title_map(resolved.period),
                    ),
                    department_head_criteria=self._criterion_score_items(
                        department_head.university_result.criterion_averages,
                        criterion_titles=self._criterion_title_map(resolved.period),
                    ),
                ),
                feedback=self._bucket_feedback(qualitative_rows),
            ),
            available_departments=available_departments,
        )

    async def _subject_options_for_faculty_period(
        self,
        *,
        faculty_id: int,
        period_id: int,
    ) -> list[AnalysisSubjectOption]:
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
                    EvaluationTask.period_id == period_id,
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
            | _RollupQuestionAccumulator
            | _RollupSubjectQuestionAccumulator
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
        rows: list[EvaluationAnalysisQualitativeResponse | HistoricalEvaluationAnalysisResponse],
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
        period: EvaluationPeriod | None,
    ) -> dict[IntendedEvaluator, EvaluationPeriodTemplate]:
        if period is None:
            return {}
        return {assignment.evaluator_role: assignment for assignment in period.assignments}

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
        binding: EvaluationPeriodTemplate,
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
        payload_questions = self._template_payload_questions(binding)
        payload_criteria = self._template_payload_criteria(binding)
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
                responses=text_items_by_question.get(int(question['id']), []),
            )
            for question in payload_questions
            if question.get('type') == QuestionType.OPEN_ENDED.value
        ]
        return AnalysisTemplateDetailSection(
            label=label,
            evaluator_source=evaluator_source,
            template_id=int(binding.template_id),
            template_name=binding.template.name,
            scale_max=_LIKERT_SCALE_MAX.get(binding.template.likert_scale),
            context_label=context_label,
            criteria=criteria,
            open_ended_questions=open_ended_questions,
        )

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
        period_id: int | None,
        faculty_id: int,
        evaluator_source: AnalysisResultEvaluatorSource,
        subject_id: int | None,
        self_available: bool | None = None,
        resolved: _ResolvedResultRun | None = None,
    ) -> FacultyTemplateDetailResponse | DepartmentTemplateDetailResponse:
        if resolved is None:
            resolved = await self._resolve_run_for_university(
                university_id=university_id,
                period_id=period_id,
            )
        resolved_period_id = int(resolved.period.id) if resolved.period is not None else period_id
        subject_options = (
            await self._subject_options_for_faculty_period(
                faculty_id=faculty_id,
                period_id=resolved_period_id,
            )
            if resolved_period_id is not None
            else []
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
                empty_state=self._empty_state_for_missing_run(resolved=resolved),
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

        bindings = self._template_bindings(resolved.period)
        sections: list[AnalysisTemplateDetailSection] = []
        context_label = (
            AnalysisResultContextLabel.SELECTED_SUBJECT
            if selected_subject_id is not None
            else AnalysisResultContextLabel.OVERALL
        )
        if resolved.period is not None and resolved.period.template_mode is TemplateMode.SEPARATE:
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
                template_mode=resolved.period.template_mode.value if resolved.period else None,
                respondents_count=await self._count_scope_responses(
                    period_id=resolved.run.period_id,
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
        period_id: int | None,
        department_id: int,
        evaluator_source: AnalysisResultEvaluatorSource,
        available_departments: list[AnalysisDepartmentOption] | None = None,
        self_available: bool | None = None,
        resolved: _ResolvedResultRun | None = None,
    ) -> DepartmentTemplateDetailResponse | UniversityTemplateDetailResponse:
        if resolved is None:
            resolved = await self._resolve_run_for_university(
                university_id=university_id,
                period_id=period_id,
            )
        if resolved.run is None:
            return self._template_detail_response(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=evaluator_source,
                warning=self._build_warning_state(run=None),
                empty_state=self._empty_state_for_missing_run(resolved=resolved),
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

        faculty_ids = await self._faculty_ids_for_department(department_id=department_id)
        bindings = self._template_bindings(resolved.period)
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
        if resolved.period is not None and resolved.period.template_mode is TemplateMode.SHARED:
            roles = ((AnalysisEvaluatorRole.STUDENT, 'Combined', evaluator_source),)
        elif evaluator_source is not AnalysisResultEvaluatorSource.COMBINED:
            roles = tuple(role for role in roles if role[2] is evaluator_source)
        for role, label, role_source in roles:
            binding = bindings.get(IntendedEvaluator(role.value))
            if binding is None:
                continue
            if (
                resolved.period is not None
                and resolved.period.template_mode is TemplateMode.SHARED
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
                template_mode=resolved.period.template_mode.value if resolved.period else None,
                respondents_count=await self._count_scope_responses(
                    period_id=resolved.run.period_id,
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
        period_id: int | None,
        evaluator_source: AnalysisResultEvaluatorSource,
        available_departments: list[AnalysisDepartmentOption] | None = None,
        resolved: _ResolvedResultRun | None = None,
    ) -> UniversityTemplateDetailResponse:
        if resolved is None:
            resolved = await self._resolve_run_for_university(
                university_id=university_id,
                period_id=period_id,
            )
        if resolved.run is None:
            return self._template_detail_response(
                scope=scope,
                period=self._build_period_metadata(resolved=resolved),
                evaluator_source=evaluator_source,
                warning=self._build_warning_state(run=None),
                empty_state=self._empty_state_for_missing_run(resolved=resolved),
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

        bindings = self._template_bindings(resolved.period)
        sections: list[AnalysisTemplateDetailSection] = []
        if resolved.period is not None and resolved.period.template_mode is TemplateMode.SEPARATE:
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
            if resolved.period is not None and resolved.period.template_mode is TemplateMode.SHARED:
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
                template_mode=resolved.period.template_mode.value if resolved.period else None,
                respondents_count=await self._count_scope_responses(
                    period_id=resolved.run.period_id,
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

    async def _department_rollup_faculty_items(
        self,
        *,
        faculty_metrics: dict[int, _RollupFacultyMetric],
        department_id: int,
        preview_limit: int | None,
    ) -> list[DepartmentFacultyResultItem]:
        items = [
            DepartmentFacultyResultItem(
                faculty_id=metric.linked_faculty_id or metric.faculty_key,
                faculty_name=metric.display_name,
                overall_score=metric.overall_score,
                quantitative_score_normalized=metric.quantitative_score_normalized,
                qualitative_score=metric.qualitative_score,
                dominant_sentiment=metric.dominant_sentiment,
                score_composition=metric.score_composition or AnalysisScoreComposition.COMPOSITE,
                low_confidence_response_count=metric.low_confidence_response_count,
                partial_fallback=metric.partial_fallback,
            )
            for metric in faculty_metrics.values()
            if int(metric.department_id or 0) == int(department_id)
            and metric.overall_score is not None
        ]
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

    async def _university_rollup_department_items(
        self,
        *,
        department_results: tuple[AggregatedDepartmentResult, ...],
        preview_limit: int | None,
    ) -> list[UniversityDepartmentResultItem]:
        department_names = await self._department_name_map(
            [int(row.department_id) for row in department_results]
        )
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
            for row in department_results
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
            scope_id=(
                int(resolved.selected_scope.scope_id)
                if resolved.selected_scope is not None
                else None
            ),
            scope_level=(
                resolved.selected_scope.scope_level.value
                if resolved.selected_scope is not None
                else ('period' if resolved.period is not None else None)
            ),
            scope_label=(
                resolved.selected_scope.scope_label
                if resolved.selected_scope is not None
                else (period_label if resolved.period is not None else None)
            ),
            period_id=int(resolved.period.id) if resolved.period is not None else None,
            run_id=int(resolved.run.id) if resolved.run is not None else None,
            period_label=period_label if resolved.period is not None else None,
            school_year_label=school_year_label or None,
            semester=semester or None,
            assessment_period=(
                resolved.period.assessment_period if resolved.period is not None else None
            ),
            run_status=resolved.run.status if resolved.run is not None else None,
            details_available=self._period_details_available(resolved=resolved),
            details_unavailable_reason=self._period_details_unavailable_reason(resolved=resolved),
        )

    def _period_details_available(
        self,
        *,
        resolved: _ResolvedResultRun,
    ) -> bool:
        if resolved.selected_scope is None:
            return True
        if resolved.selected_scope.scope_level is not AnalysisScopeLevel.PERIOD:
            return False
        return resolved.run is not None

    def _period_details_unavailable_reason(
        self,
        *,
        resolved: _ResolvedResultRun,
    ) -> str | None:
        if resolved.selected_scope is None:
            return None
        if resolved.selected_scope.scope_level is not AnalysisScopeLevel.PERIOD:
            return _DETAILS_UNAVAILABLE_FOR_ROLLUP_SCOPE_REASON
        if resolved.run is None:
            return _UNMATERIALIZED_SCOPE_REASON
        return None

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
