from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import select
from sqlalchemy.orm import selectinload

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
    AnalysisScoreComposition,
    AnalysisSentimentLabel,
    AnalysisTimeframeSourceKind,
    EvaluationAnalysisKeyphrase,
    EvaluationAnalysisQualitativeResponse,
    EvaluationAnalysisQuantitativeAccumulator,
    EvaluationAnalysisQuantitativeCriterionAccumulator,
    EvaluationAnalysisRun,
    EvaluationAnalysisSubjectQuantitativeAccumulator,
)
from app.models.historical_evaluations import (
    HistoricalEvaluationArchive,
    HistoricalEvaluationRecord,
)
from app.models.user import User
from app.services.evaluations.analysis_keyphrases import is_domain_generic_keyphrase
from app.services.evaluations.base import BaseEvaluationService
from app.services.evaluations.historical_analysis_support import (
    criterion_weight_map,
    historical_archive_evaluator_role,
    load_historical_template_structure,
)

_FOUR_DECIMAL_PLACES = Decimal('0.0001')
_LIKERT_SCALE_MAX = {
    LikertScale.FOUR_POINT: Decimal('4'),
    LikertScale.FIVE_POINT: Decimal('5'),
    LikertScale.SEVEN_POINT: Decimal('7'),
}
_LIKERT_SCALE_MIN = Decimal('1')
_PERCENT_BASE = Decimal('100')
NUMERICAL_SCORE_WEIGHT = Decimal('0.60')
QUALITATIVE_SCORE_WEIGHT = Decimal('0.40')


@dataclass(frozen=True, slots=True)
class AggregatedFacultyQuantitativeResult:
    faculty_id: int
    question_averages: dict[str, float]
    criterion_averages: dict[str, float]
    quantitative_score: Decimal | None
    quantitative_score_normalized: Decimal | None
    completion_rate: Decimal | None
    submitted_count: int
    expected_count: int
    score_composition: AnalysisScoreComposition
    partial_fallback: bool


@dataclass(frozen=True, slots=True)
class AggregatedFacultyQualitativeResult:
    faculty_id: int
    qualitative_score: Decimal | None
    dominant_sentiment: AnalysisSentimentLabel | None
    sentiment_distribution_summary: dict[str, object]
    top_keywords: list[dict[str, object]]
    low_confidence_response_count: int


@dataclass(frozen=True, slots=True)
class AggregatedFacultyCompositeResult:
    faculty_id: int
    overall_score: Decimal | None
    score_composition: AnalysisScoreComposition
    partial_fallback: bool


@dataclass(frozen=True, slots=True)
class AggregatedSubjectResult:
    faculty_id: int
    subject_id: int
    quantitative_score_normalized: Decimal | None
    overall_score: Decimal | None
    score_composition: AnalysisScoreComposition


@dataclass(frozen=True, slots=True)
class AggregatedDepartmentResult:
    department_id: int
    dept_overall_score: Decimal | None
    criterion_averages: dict[str, float]
    dominant_sentiment: AnalysisSentimentLabel | None
    faculty_evaluated_count: int
    faculty_total_count: int
    score_composition: AnalysisScoreComposition | None


@dataclass(frozen=True, slots=True)
class AggregatedUniversityResult:
    university_overall_score: Decimal | None
    department_score_breakdown: dict[str, float]
    criterion_averages: dict[str, float]
    dominant_sentiment: AnalysisSentimentLabel | None
    departments_evaluated_count: int
    departments_total_count: int
    total_faculty_evaluated: int
    score_composition: AnalysisScoreComposition | None


@dataclass(frozen=True, slots=True)
class AnalysisAggregationResult:
    faculty_quantitative_results: tuple[AggregatedFacultyQuantitativeResult, ...]
    faculty_qualitative_results: tuple[AggregatedFacultyQualitativeResult, ...]
    faculty_composite_results: tuple[AggregatedFacultyCompositeResult, ...]
    subject_results: tuple[AggregatedSubjectResult, ...]
    department_results: tuple[AggregatedDepartmentResult, ...]
    university_result: AggregatedUniversityResult
    faculty_with_no_results: tuple[int, ...]


@dataclass(frozen=True, slots=True)
class _RoleAggregationContext:
    evaluator_role: AnalysisEvaluatorRole
    scale_max: Decimal
    question_to_criterion: dict[int, int]
    criterion_weights: dict[int, Decimal]


@dataclass(frozen=True, slots=True)
class _FacultyQuantitativeComputation:
    result: AggregatedFacultyQuantitativeResult
    criterion_averages_decimal: dict[int, Decimal]


@dataclass(frozen=True, slots=True)
class _FacultyQualitativeComputation:
    result: AggregatedFacultyQualitativeResult


@dataclass(frozen=True, slots=True)
class _FacultyAggregate:
    faculty_id: int
    department_id: int | None
    quantitative: AggregatedFacultyQuantitativeResult
    qualitative: AggregatedFacultyQualitativeResult
    composite: AggregatedFacultyCompositeResult
    criterion_averages_decimal: dict[int, Decimal]


@dataclass(frozen=True, slots=True)
class _FacultyScope:
    expected_counts: dict[int, int]
    submitted_counts: dict[int, int]
    department_by_faculty: dict[int, int | None]


class EvaluationAnalysisAggregationService(BaseEvaluationService):
    async def aggregate_run(self, *, run: EvaluationAnalysisRun) -> AnalysisAggregationResult:
        return await self.aggregate_run_for_evaluator_source(run=run)

    async def aggregate_run_for_evaluator_source(
        self,
        *,
        run: EvaluationAnalysisRun,
        evaluator_role_filter: AnalysisEvaluatorRole | None = None,
    ) -> AnalysisAggregationResult:
        _period, role_contexts = await self._load_run_context(run=run)
        question_rows = await self._load_question_rows(
            run_id=run.id,
            evaluator_role_filter=evaluator_role_filter,
        )
        subject_question_rows = await self._load_subject_question_rows(
            run_id=run.id,
            evaluator_role_filter=evaluator_role_filter,
        )
        criterion_rows = await self._load_criterion_rows(
            run_id=run.id,
            evaluator_role_filter=evaluator_role_filter,
        )
        qualitative_rows = await self._load_qualitative_rows(
            run_id=run.id,
            evaluator_role_filter=evaluator_role_filter,
        )
        faculty_scope = await self._load_faculty_scope(run=run)
        subject_results = self._build_subject_results(
            role_contexts=role_contexts,
            subject_question_rows=subject_question_rows,
        )

        question_rows_by_scope: dict[
            tuple[int, AnalysisEvaluatorRole],
            list[EvaluationAnalysisQuantitativeAccumulator],
        ] = defaultdict(list)
        for row in question_rows:
            question_rows_by_scope[(int(row.faculty_id), row.evaluator_role)].append(row)

        criterion_rows_by_scope: dict[
            tuple[int, AnalysisEvaluatorRole],
            list[EvaluationAnalysisQuantitativeCriterionAccumulator],
        ] = defaultdict(list)
        for row in criterion_rows:
            criterion_rows_by_scope[(int(row.faculty_id), row.evaluator_role)].append(row)

        qualitative_rows_by_faculty: dict[int, list[EvaluationAnalysisQualitativeResponse]] = (
            defaultdict(list)
        )
        for row in qualitative_rows:
            qualitative_rows_by_faculty[int(row.faculty_id)].append(row)

        faculty_ids = sorted(
            set(faculty_scope.expected_counts)
            | set(faculty_scope.submitted_counts)
            | {int(row.faculty_id) for row in question_rows}
            | {int(row.faculty_id) for row in qualitative_rows}
        )

        faculty_with_no_results: list[int] = []
        faculty_aggregates: list[_FacultyAggregate] = []

        for faculty_id in faculty_ids:
            quantitative = self._build_faculty_quantitative_result(
                faculty_id=faculty_id,
                run=run,
                role_contexts=role_contexts,
                question_rows_by_scope=question_rows_by_scope,
                criterion_rows_by_scope=criterion_rows_by_scope,
                expected_count=faculty_scope.expected_counts.get(faculty_id, 0),
                submitted_count=faculty_scope.submitted_counts.get(faculty_id, 0),
            )
            qualitative = self._build_faculty_qualitative_result(
                faculty_id=faculty_id,
                qualitative_rows=qualitative_rows_by_faculty.get(faculty_id, []),
            )

            if quantitative is None and qualitative is None:
                faculty_with_no_results.append(faculty_id)
                continue

            composite = self._build_faculty_composite_result(
                run=run,
                quantitative=quantitative.result if quantitative is not None else None,
                qualitative=qualitative.result if qualitative is not None else None,
            )

            if quantitative is None:
                quantitative_result = AggregatedFacultyQuantitativeResult(
                    faculty_id=faculty_id,
                    question_averages={},
                    criterion_averages={},
                    quantitative_score=None,
                    quantitative_score_normalized=None,
                    completion_rate=self._safe_ratio(
                        numerator=faculty_scope.submitted_counts.get(faculty_id, 0),
                        denominator=faculty_scope.expected_counts.get(faculty_id, 0),
                    ),
                    submitted_count=faculty_scope.submitted_counts.get(faculty_id, 0),
                    expected_count=faculty_scope.expected_counts.get(faculty_id, 0),
                    score_composition=composite.score_composition,
                    partial_fallback=composite.partial_fallback,
                )
                criterion_averages_decimal: dict[int, Decimal] = {}
            else:
                quantitative_result = AggregatedFacultyQuantitativeResult(
                    faculty_id=quantitative.result.faculty_id,
                    question_averages=quantitative.result.question_averages,
                    criterion_averages=quantitative.result.criterion_averages,
                    quantitative_score=quantitative.result.quantitative_score,
                    quantitative_score_normalized=quantitative.result.quantitative_score_normalized,
                    completion_rate=quantitative.result.completion_rate,
                    submitted_count=quantitative.result.submitted_count,
                    expected_count=quantitative.result.expected_count,
                    score_composition=composite.score_composition,
                    partial_fallback=composite.partial_fallback,
                )
                criterion_averages_decimal = quantitative.criterion_averages_decimal

            qualitative_result = (
                qualitative.result
                if qualitative is not None
                else AggregatedFacultyQualitativeResult(
                    faculty_id=faculty_id,
                    qualitative_score=None,
                    dominant_sentiment=None,
                    sentiment_distribution_summary=self._empty_sentiment_distribution_summary(
                        total_skipped=0
                    ),
                    top_keywords=[],
                    low_confidence_response_count=0,
                )
            )

            faculty_aggregates.append(
                _FacultyAggregate(
                    faculty_id=faculty_id,
                    department_id=faculty_scope.department_by_faculty.get(faculty_id),
                    quantitative=quantitative_result,
                    qualitative=qualitative_result,
                    composite=composite,
                    criterion_averages_decimal=criterion_averages_decimal,
                )
            )

        department_results = self._build_department_results(
            faculty_aggregates=faculty_aggregates,
            faculty_scope=faculty_scope,
        )
        university_result = self._build_university_result(
            department_results=department_results,
        )

        missing_faculty_ids = tuple(sorted(faculty_with_no_results))
        subject_results = [
            row for row in subject_results if row.faculty_id not in missing_faculty_ids
        ]
        return AnalysisAggregationResult(
            faculty_quantitative_results=tuple(
                aggregate.quantitative for aggregate in faculty_aggregates
            ),
            faculty_qualitative_results=tuple(
                aggregate.qualitative for aggregate in faculty_aggregates
            ),
            faculty_composite_results=tuple(
                aggregate.composite for aggregate in faculty_aggregates
            ),
            subject_results=tuple(subject_results),
            department_results=tuple(department_results),
            university_result=university_result,
            faculty_with_no_results=missing_faculty_ids,
        )

    async def _load_run_context(
        self,
        *,
        run: EvaluationAnalysisRun,
    ) -> tuple[EvaluationPeriod | None, dict[AnalysisEvaluatorRole, _RoleAggregationContext]]:
        if run.timeframe.source_kind is AnalysisTimeframeSourceKind.HISTORICAL_ARCHIVE:
            archive = await self.session.scalar(
                select(HistoricalEvaluationArchive)
                .options(
                    selectinload(HistoricalEvaluationArchive.template),
                    selectinload(HistoricalEvaluationArchive.template_version),
                )
                .where(HistoricalEvaluationArchive.id == run.timeframe.source_archive_id)
            )
            if archive is None:
                raise RuntimeError(
                    'Historical archive '
                    f'{run.timeframe.source_archive_id} is missing during aggregation.'
                )
            structure = load_historical_template_structure(archive)
            weight_map = criterion_weight_map(
                structure,
                normalized_weights=run.normalized_weights,
            )
            base_context = _RoleAggregationContext(
                evaluator_role=historical_archive_evaluator_role(archive),
                scale_max=_LIKERT_SCALE_MAX[LikertScale(structure.likert_scale)],
                question_to_criterion={
                    question.template_question_id: int(question.criterion_id)
                    for question in structure.likert_questions
                    if question.criterion_id is not None
                },
                criterion_weights={
                    criterion_id: normalized_weight
                    for criterion_id, (_, normalized_weight) in weight_map.items()
                },
            )
            return None, {
                AnalysisEvaluatorRole.STUDENT: _RoleAggregationContext(
                    evaluator_role=AnalysisEvaluatorRole.STUDENT,
                    scale_max=base_context.scale_max,
                    question_to_criterion=dict(base_context.question_to_criterion),
                    criterion_weights=dict(base_context.criterion_weights),
                ),
                AnalysisEvaluatorRole.DEPARTMENT_HEAD: _RoleAggregationContext(
                    evaluator_role=AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                    scale_max=base_context.scale_max,
                    question_to_criterion=dict(base_context.question_to_criterion),
                    criterion_weights=dict(base_context.criterion_weights),
                ),
            }

        period = await self.session.scalar(
            select(EvaluationPeriod)
            .options(
                selectinload(EvaluationPeriod.assignments)
                .selectinload(EvaluationPeriodTemplate.template)
                .selectinload(EvaluationTemplate.criteria),
                selectinload(EvaluationPeriod.assignments)
                .selectinload(EvaluationPeriodTemplate.template)
                .selectinload(EvaluationTemplate.questions),
            )
            .where(EvaluationPeriod.id == run.period_id)
        )
        if period is None:  # pragma: no cover
            raise RuntimeError(f'Analysis period {run.period_id} is missing during aggregation.')

        bindings_by_role = {binding.evaluator_role: binding for binding in period.assignments}
        contexts: dict[AnalysisEvaluatorRole, _RoleAggregationContext] = {}
        for evaluator_role in (
            IntendedEvaluator.STUDENT,
            IntendedEvaluator.DEPARTMENT_HEAD,
        ):
            binding = bindings_by_role[evaluator_role]
            role = AnalysisEvaluatorRole(evaluator_role.value)
            weights_by_role = (run.normalized_weights or {}).get(role.value, {})
            contexts[role] = _RoleAggregationContext(
                evaluator_role=role,
                scale_max=_LIKERT_SCALE_MAX[binding.template.likert_scale],
                question_to_criterion={
                    int(question.id): int(question.criterion_id)
                    for question in binding.template.questions
                    if question.type is QuestionType.LIKERT and question.criterion_id is not None
                },
                criterion_weights={
                    int(criterion.id): Decimal(str(weights_by_role.get(str(criterion.id), 0.0)))
                    for criterion in binding.template.criteria
                },
            )
        return period, contexts

    async def _load_question_rows(
        self,
        *,
        run_id: int,
        evaluator_role_filter: AnalysisEvaluatorRole | None = None,
    ) -> list[EvaluationAnalysisQuantitativeAccumulator]:
        stmt = select(EvaluationAnalysisQuantitativeAccumulator).where(
            EvaluationAnalysisQuantitativeAccumulator.run_id == run_id
        )
        if evaluator_role_filter is not None:
            stmt = stmt.where(
                EvaluationAnalysisQuantitativeAccumulator.evaluator_role == evaluator_role_filter
            )
        return list((await self.session.execute(stmt)).scalars().all())

    async def _load_criterion_rows(
        self,
        *,
        run_id: int,
        evaluator_role_filter: AnalysisEvaluatorRole | None = None,
    ) -> list[EvaluationAnalysisQuantitativeCriterionAccumulator]:
        stmt = select(EvaluationAnalysisQuantitativeCriterionAccumulator).where(
            EvaluationAnalysisQuantitativeCriterionAccumulator.run_id == run_id
        )
        if evaluator_role_filter is not None:
            stmt = stmt.where(
                EvaluationAnalysisQuantitativeCriterionAccumulator.evaluator_role
                == evaluator_role_filter
            )
        return list((await self.session.execute(stmt)).scalars().all())

    async def _load_subject_question_rows(
        self,
        *,
        run_id: int,
        evaluator_role_filter: AnalysisEvaluatorRole | None = None,
    ) -> list[EvaluationAnalysisSubjectQuantitativeAccumulator]:
        stmt = select(EvaluationAnalysisSubjectQuantitativeAccumulator).where(
            EvaluationAnalysisSubjectQuantitativeAccumulator.run_id == run_id
        )
        if evaluator_role_filter is not None:
            stmt = stmt.where(
                EvaluationAnalysisSubjectQuantitativeAccumulator.evaluator_role
                == evaluator_role_filter
            )
        return list((await self.session.execute(stmt)).scalars().all())

    async def _load_qualitative_rows(
        self,
        *,
        run_id: int,
        evaluator_role_filter: AnalysisEvaluatorRole | None = None,
    ) -> list[EvaluationAnalysisQualitativeResponse]:
        stmt = (
            select(EvaluationAnalysisQualitativeResponse)
            .options(selectinload(EvaluationAnalysisQualitativeResponse.keyphrases))
            .where(EvaluationAnalysisQualitativeResponse.run_id == run_id)
        )
        if evaluator_role_filter is not None:
            stmt = stmt.where(
                EvaluationAnalysisQualitativeResponse.evaluator_role == evaluator_role_filter
            )
        return list((await self.session.execute(stmt)).scalars().all())

    async def _load_faculty_scope(
        self,
        *,
        run: EvaluationAnalysisRun,
    ) -> _FacultyScope:
        if run.timeframe.source_kind is AnalysisTimeframeSourceKind.HISTORICAL_ARCHIVE:
            archive_id = run.timeframe.source_archive_id
            record_rows = (
                await self.session.execute(
                    select(
                        HistoricalEvaluationRecord.faculty_user_id,
                        HistoricalEvaluationRecord.department_id,
                    ).where(
                        HistoricalEvaluationRecord.archive_id == archive_id,
                        HistoricalEvaluationRecord.faculty_user_id.is_not(None),
                    )
                )
            ).all()
            submitted_counts = dict(
                Counter(
                    int(faculty_id)
                    for faculty_id, _department_id in record_rows
                    if faculty_id is not None
                )
            )
            expected_counts = dict(submitted_counts)
            historical_departments_by_faculty: dict[int, set[int]] = defaultdict(set)
            for faculty_id, department_id in record_rows:
                if faculty_id is None or department_id is None:
                    continue
                historical_departments_by_faculty[int(faculty_id)].add(int(department_id))
            department_by_faculty: dict[int, int | None] = {
                faculty_id: (next(iter(department_ids)) if len(department_ids) == 1 else None)
                for faculty_id, department_ids in historical_departments_by_faculty.items()
            }
            return _FacultyScope(
                expected_counts=expected_counts,
                submitted_counts=submitted_counts,
                department_by_faculty=department_by_faculty,
            )

        period_id = run.period_id
        task_rows = (
            (
                await self.session.execute(
                    select(EvaluationTask.faculty_id).where(EvaluationTask.period_id == period_id)
                )
            )
            .scalars()
            .all()
        )
        expected_counts = dict(Counter(int(faculty_id) for faculty_id in task_rows))

        submission_rows = (
            (
                await self.session.execute(
                    select(EvaluationSubmission.faculty_id).where(
                        EvaluationSubmission.period_id == period_id
                    )
                )
            )
            .scalars()
            .all()
        )
        submitted_counts = dict(Counter(int(faculty_id) for faculty_id in submission_rows))

        faculty_ids = sorted(set(expected_counts) | set(submitted_counts))
        department_by_faculty: dict[int, int | None] = {}
        if faculty_ids:
            rows = (
                await self.session.execute(
                    select(User.id, User.department_id).where(User.id.in_(faculty_ids))
                )
            ).all()
            department_by_faculty = {
                int(user_id): int(department_id) if department_id is not None else None
                for user_id, department_id in rows
            }

        return _FacultyScope(
            expected_counts=expected_counts,
            submitted_counts=submitted_counts,
            department_by_faculty=department_by_faculty,
        )

    def _build_faculty_quantitative_result(
        self,
        *,
        faculty_id: int,
        run: EvaluationAnalysisRun,
        role_contexts: dict[AnalysisEvaluatorRole, _RoleAggregationContext],
        question_rows_by_scope: dict[
            tuple[int, AnalysisEvaluatorRole],
            list[EvaluationAnalysisQuantitativeAccumulator],
        ],
        criterion_rows_by_scope: dict[
            tuple[int, AnalysisEvaluatorRole],
            list[EvaluationAnalysisQuantitativeCriterionAccumulator],
        ],
        expected_count: int,
        submitted_count: int,
    ) -> _FacultyQuantitativeComputation | None:
        student_question_rows = question_rows_by_scope.get(
            (faculty_id, AnalysisEvaluatorRole.STUDENT),
            [],
        )
        department_question_rows = question_rows_by_scope.get(
            (faculty_id, AnalysisEvaluatorRole.DEPARTMENT_HEAD),
            [],
        )
        student_criterion_rows = criterion_rows_by_scope.get(
            (faculty_id, AnalysisEvaluatorRole.STUDENT),
            [],
        )
        department_criterion_rows = criterion_rows_by_scope.get(
            (faculty_id, AnalysisEvaluatorRole.DEPARTMENT_HEAD),
            [],
        )

        all_question_rows = student_question_rows + department_question_rows
        if (
            not all_question_rows
            and run.score_composition is not AnalysisScoreComposition.QUALITATIVE_ONLY
        ):
            return None

        completion_rate = self._safe_ratio(numerator=submitted_count, denominator=expected_count)
        if run.form_config_type is TemplateMode.SHARED:
            (
                question_averages,
                criterion_averages,
                quantitative_score,
                normalized_score,
            ) = self._build_shared_quantitative_values(
                question_rows=all_question_rows,
                context=role_contexts[AnalysisEvaluatorRole.STUDENT],
            )
            score_composition = run.score_composition
            criterion_averages_decimal = {
                int(criterion_id): Decimal(str(value))
                for criterion_id, value in criterion_averages.items()
            }
        else:
            (
                question_averages,
                criterion_averages,
                quantitative_score,
                normalized_score,
                score_composition,
            ) = self._build_separate_quantitative_values(
                student_question_rows=student_question_rows,
                department_question_rows=department_question_rows,
                student_criterion_rows=student_criterion_rows,
                department_criterion_rows=department_criterion_rows,
                student_context=role_contexts[AnalysisEvaluatorRole.STUDENT],
                department_context=role_contexts[AnalysisEvaluatorRole.DEPARTMENT_HEAD],
                base_score_composition=run.score_composition,
            )
            criterion_averages_decimal = {
                int(criterion_id): Decimal(str(value))
                for criterion_id, value in criterion_averages.items()
            }

        return _FacultyQuantitativeComputation(
            result=AggregatedFacultyQuantitativeResult(
                faculty_id=faculty_id,
                question_averages=question_averages,
                criterion_averages=criterion_averages,
                quantitative_score=quantitative_score,
                quantitative_score_normalized=normalized_score,
                completion_rate=completion_rate,
                submitted_count=submitted_count,
                expected_count=expected_count,
                score_composition=score_composition,
                partial_fallback=False,
            ),
            criterion_averages_decimal=criterion_averages_decimal,
        )

    def _build_shared_quantitative_values(
        self,
        *,
        question_rows: list[EvaluationAnalysisQuantitativeAccumulator],
        context: _RoleAggregationContext,
    ) -> tuple[dict[str, float], dict[str, float], Decimal | None, Decimal | None]:
        pooled_by_question: dict[int, tuple[Decimal, int]] = {}
        for row in question_rows:
            current_sum, current_count = pooled_by_question.get(
                int(row.template_question_id),
                (Decimal('0'), 0),
            )
            pooled_by_question[int(row.template_question_id)] = (
                current_sum + self._to_decimal(row.quantitative_sum),
                current_count + int(row.response_count),
            )

        question_averages_decimal = {
            question_id: self._quantize(total_sum / Decimal(total_count))
            for question_id, (total_sum, total_count) in pooled_by_question.items()
            if total_count > 0
        }
        criterion_averages_decimal = self._build_criterion_average_map(
            question_averages=question_averages_decimal,
            question_to_criterion=context.question_to_criterion,
        )
        quantitative_score = self._compute_weighted_quantitative_score(
            criterion_averages=criterion_averages_decimal,
            criterion_weights=context.criterion_weights,
        )
        return (
            self._serialize_decimal_map(question_averages_decimal),
            self._serialize_decimal_map(criterion_averages_decimal),
            quantitative_score,
            self._normalize_quantitative_score(
                quantitative_score=quantitative_score,
                scale_max=context.scale_max,
            ),
        )

    def _build_separate_quantitative_values(
        self,
        *,
        student_question_rows: list[EvaluationAnalysisQuantitativeAccumulator],
        department_question_rows: list[EvaluationAnalysisQuantitativeAccumulator],
        student_criterion_rows: list[EvaluationAnalysisQuantitativeCriterionAccumulator],
        department_criterion_rows: list[EvaluationAnalysisQuantitativeCriterionAccumulator],
        student_context: _RoleAggregationContext,
        department_context: _RoleAggregationContext,
        base_score_composition: AnalysisScoreComposition,
    ) -> tuple[
        dict[str, float],
        dict[str, float],
        Decimal | None,
        Decimal | None,
        AnalysisScoreComposition,
    ]:
        question_averages: dict[int, Decimal] = {}
        criterion_averages: dict[int, Decimal] = {}
        for row in student_question_rows + department_question_rows:
            question_averages[int(row.template_question_id)] = self._to_decimal(
                row.question_average
            )
        for row in student_criterion_rows + department_criterion_rows:
            criterion_averages[int(row.criterion_id)] = self._to_decimal(row.criterion_average)

        student_quantitative = self._sum_weighted_rows(student_criterion_rows)
        department_quantitative = self._sum_weighted_rows(department_criterion_rows)
        student_normalized = self._normalize_quantitative_score(
            quantitative_score=student_quantitative,
            scale_max=student_context.scale_max,
        )
        department_normalized = self._normalize_quantitative_score(
            quantitative_score=department_quantitative,
            scale_max=department_context.scale_max,
        )

        if student_normalized is not None and department_normalized is not None:
            combined_normalized = self._quantize(
                (student_normalized * Decimal('0.5')) + (department_normalized * Decimal('0.5'))
            )
            score_composition = base_score_composition
            quantitative_score = None
        elif student_normalized is not None:
            combined_normalized = student_normalized
            score_composition = AnalysisScoreComposition.SINGLE_SOURCE_STUDENT
            quantitative_score = student_quantitative
        elif department_normalized is not None:
            combined_normalized = department_normalized
            score_composition = AnalysisScoreComposition.SINGLE_SOURCE_DEPARTMENT_HEAD
            quantitative_score = department_quantitative
        else:
            combined_normalized = None
            score_composition = (
                AnalysisScoreComposition.QUALITATIVE_ONLY
                if base_score_composition is AnalysisScoreComposition.QUALITATIVE_ONLY
                else base_score_composition
            )
            quantitative_score = None

        return (
            self._serialize_decimal_map(question_averages),
            self._serialize_decimal_map(criterion_averages),
            quantitative_score,
            combined_normalized,
            score_composition,
        )

    def _build_faculty_qualitative_result(
        self,
        *,
        faculty_id: int,
        qualitative_rows: list[EvaluationAnalysisQualitativeResponse],
    ) -> _FacultyQualitativeComputation | None:
        if not qualitative_rows:
            return None

        analyzed_rows = [row for row in qualitative_rows if not row.skipped]
        low_confidence_response_count = sum(1 for row in analyzed_rows if bool(row.low_confidence))
        if not analyzed_rows:
            qualitative_score = None
            dominant_sentiment = None
            sentiment_distribution_summary = self._empty_sentiment_distribution_summary(
                total_skipped=len(qualitative_rows)
            )
            top_keywords: list[dict[str, object]] = []
        else:
            qualitative_score = self._quantize(
                sum(
                    (self._to_decimal(row.qualitative_score) for row in analyzed_rows),
                    Decimal('0'),
                )
                / Decimal(len(analyzed_rows))
            )
            dominant_sentiment = self._resolve_dominant_response_sentiment(analyzed_rows)
            sentiment_distribution_summary = self._build_sentiment_distribution_summary(
                qualitative_rows=qualitative_rows,
                analyzed_rows=analyzed_rows,
            )
            top_keywords = self._build_top_keywords(analyzed_rows=analyzed_rows)

        return _FacultyQualitativeComputation(
            result=AggregatedFacultyQualitativeResult(
                faculty_id=faculty_id,
                qualitative_score=qualitative_score,
                dominant_sentiment=dominant_sentiment,
                sentiment_distribution_summary=sentiment_distribution_summary,
                top_keywords=top_keywords,
                low_confidence_response_count=low_confidence_response_count,
            )
        )

    def _build_faculty_composite_result(
        self,
        *,
        run: EvaluationAnalysisRun,
        quantitative: AggregatedFacultyQuantitativeResult | None,
        qualitative: AggregatedFacultyQualitativeResult | None,
    ) -> AggregatedFacultyCompositeResult:
        faculty_id = quantitative.faculty_id if quantitative is not None else qualitative.faculty_id
        quantitative_normalized = (
            quantitative.quantitative_score_normalized if quantitative is not None else None
        )
        qualitative_score = qualitative.qualitative_score if qualitative is not None else None

        if quantitative is not None and quantitative.score_composition in {
            AnalysisScoreComposition.SINGLE_SOURCE_STUDENT,
            AnalysisScoreComposition.SINGLE_SOURCE_DEPARTMENT_HEAD,
        }:
            score_composition = quantitative.score_composition
            if (
                qualitative_score is not None
                and run.score_composition is not AnalysisScoreComposition.QUANTITATIVE_ONLY
            ):
                overall_score = self._quantize(
                    (self._required_decimal(quantitative_normalized) * NUMERICAL_SCORE_WEIGHT)
                    + (qualitative_score * QUALITATIVE_SCORE_WEIGHT)
                )
                partial_fallback = False
            else:
                overall_score = quantitative_normalized
                partial_fallback = (
                    run.score_composition is AnalysisScoreComposition.COMPOSITE
                    and qualitative_score is None
                )
            return AggregatedFacultyCompositeResult(
                faculty_id=faculty_id,
                overall_score=overall_score,
                score_composition=score_composition,
                partial_fallback=partial_fallback,
            )

        if run.score_composition is AnalysisScoreComposition.QUANTITATIVE_ONLY:
            return AggregatedFacultyCompositeResult(
                faculty_id=faculty_id,
                overall_score=quantitative_normalized,
                score_composition=AnalysisScoreComposition.QUANTITATIVE_ONLY,
                partial_fallback=False,
            )

        if run.score_composition is AnalysisScoreComposition.QUALITATIVE_ONLY:
            return AggregatedFacultyCompositeResult(
                faculty_id=faculty_id,
                overall_score=qualitative_score,
                score_composition=AnalysisScoreComposition.QUALITATIVE_ONLY,
                partial_fallback=False,
            )

        if quantitative_normalized is not None and qualitative_score is not None:
            return AggregatedFacultyCompositeResult(
                faculty_id=faculty_id,
                overall_score=self._quantize(
                    (quantitative_normalized * NUMERICAL_SCORE_WEIGHT)
                    + (qualitative_score * QUALITATIVE_SCORE_WEIGHT)
                ),
                score_composition=AnalysisScoreComposition.COMPOSITE,
                partial_fallback=False,
            )
        if quantitative_normalized is not None:
            return AggregatedFacultyCompositeResult(
                faculty_id=faculty_id,
                overall_score=quantitative_normalized,
                score_composition=AnalysisScoreComposition.COMPOSITE,
                partial_fallback=True,
            )
        return AggregatedFacultyCompositeResult(
            faculty_id=faculty_id,
            overall_score=qualitative_score,
            score_composition=AnalysisScoreComposition.QUALITATIVE_ONLY,
            partial_fallback=False,
        )

    def _build_subject_results(
        self,
        *,
        role_contexts: dict[AnalysisEvaluatorRole, _RoleAggregationContext],
        subject_question_rows: list[EvaluationAnalysisSubjectQuantitativeAccumulator],
    ) -> list[AggregatedSubjectResult]:
        student_context = role_contexts[AnalysisEvaluatorRole.STUDENT]
        by_subject: dict[tuple[int, int], dict[int, Decimal]] = defaultdict(dict)
        for row in subject_question_rows:
            by_subject[(int(row.faculty_id), int(row.subject_id))][
                int(row.template_question_id)
            ] = self._to_decimal(row.question_average)

        subject_results: list[AggregatedSubjectResult] = []
        for (faculty_id, subject_id), question_averages in sorted(by_subject.items()):
            criterion_averages = self._build_criterion_average_map(
                question_averages=question_averages,
                question_to_criterion=student_context.question_to_criterion,
            )
            quantitative_score = self._compute_weighted_quantitative_score(
                criterion_averages=criterion_averages,
                criterion_weights=student_context.criterion_weights,
            )
            normalized_score = self._normalize_quantitative_score(
                quantitative_score=quantitative_score,
                scale_max=student_context.scale_max,
            )
            subject_results.append(
                AggregatedSubjectResult(
                    faculty_id=faculty_id,
                    subject_id=subject_id,
                    quantitative_score_normalized=normalized_score,
                    overall_score=normalized_score,
                    score_composition=AnalysisScoreComposition.QUANTITATIVE_ONLY,
                )
            )
        return subject_results

    def _build_department_results(
        self,
        *,
        faculty_aggregates: list[_FacultyAggregate],
        faculty_scope: _FacultyScope,
    ) -> list[AggregatedDepartmentResult]:
        faculty_ids_by_department: dict[int, set[int]] = defaultdict(set)
        for faculty_id, department_id in faculty_scope.department_by_faculty.items():
            if department_id is not None:
                faculty_ids_by_department[int(department_id)].add(int(faculty_id))

        aggregates_by_department: dict[int, list[_FacultyAggregate]] = defaultdict(list)
        for aggregate in faculty_aggregates:
            if aggregate.department_id is not None:
                aggregates_by_department[int(aggregate.department_id)].append(aggregate)

        department_results: list[AggregatedDepartmentResult] = []
        for department_id in sorted(faculty_ids_by_department):
            scoped_faculty_ids = faculty_ids_by_department[department_id]
            evaluated = aggregates_by_department.get(department_id, [])
            criterion_values: dict[int, list[Decimal]] = defaultdict(list)
            sentiment_candidates: list[AnalysisSentimentLabel] = []
            compositions = {
                aggregate.composite.score_composition
                for aggregate in evaluated
                if aggregate.composite.overall_score is not None
            }
            for aggregate in evaluated:
                for criterion_id, value in aggregate.criterion_averages_decimal.items():
                    criterion_values[criterion_id].append(value)
                if aggregate.qualitative.dominant_sentiment is not None:
                    sentiment_candidates.append(aggregate.qualitative.dominant_sentiment)

            department_results.append(
                AggregatedDepartmentResult(
                    department_id=department_id,
                    dept_overall_score=self._mean_decimal(
                        [aggregate.composite.overall_score for aggregate in evaluated]
                    ),
                    criterion_averages=self._serialize_decimal_map(
                        {
                            criterion_id: self._mean_decimal(values)
                            for criterion_id, values in criterion_values.items()
                            if values
                        }
                    ),
                    dominant_sentiment=self._resolve_mode(sentiment_candidates),
                    faculty_evaluated_count=len(evaluated),
                    faculty_total_count=len(scoped_faculty_ids),
                    score_composition=next(iter(compositions)) if len(compositions) == 1 else None,
                )
            )

        return department_results

    def _build_university_result(
        self,
        *,
        department_results: list[AggregatedDepartmentResult],
    ) -> AggregatedUniversityResult:
        evaluated_departments = [
            department
            for department in department_results
            if department.dept_overall_score is not None and department.faculty_evaluated_count > 0
        ]
        criterion_values: dict[int, list[Decimal]] = defaultdict(list)
        for department in evaluated_departments:
            for criterion_id, value in department.criterion_averages.items():
                criterion_values[int(criterion_id)].append(Decimal(str(value)))

        compositions = {
            department.score_composition
            for department in evaluated_departments
            if department.score_composition is not None
        }
        return AggregatedUniversityResult(
            university_overall_score=self._mean_decimal(
                [department.dept_overall_score for department in evaluated_departments]
            ),
            department_score_breakdown={
                str(department.department_id): float(
                    self._required_decimal(department.dept_overall_score)
                )
                for department in evaluated_departments
            },
            criterion_averages=self._serialize_decimal_map(
                {
                    criterion_id: self._mean_decimal(values)
                    for criterion_id, values in criterion_values.items()
                    if values
                }
            ),
            dominant_sentiment=self._resolve_mode(
                [
                    department.dominant_sentiment
                    for department in evaluated_departments
                    if department.dominant_sentiment is not None
                ]
            ),
            departments_evaluated_count=len(evaluated_departments),
            departments_total_count=len(department_results),
            total_faculty_evaluated=sum(
                department.faculty_evaluated_count for department in department_results
            ),
            score_composition=next(iter(compositions)) if len(compositions) == 1 else None,
        )

    def _build_criterion_average_map(
        self,
        *,
        question_averages: dict[int, Decimal],
        question_to_criterion: dict[int, int],
    ) -> dict[int, Decimal]:
        values_by_criterion: dict[int, list[Decimal]] = defaultdict(list)
        for question_id, question_average in question_averages.items():
            criterion_id = question_to_criterion.get(question_id)
            if criterion_id is not None:
                values_by_criterion[int(criterion_id)].append(question_average)
        return {
            criterion_id: self._quantize(sum(values, Decimal('0')) / Decimal(len(values)))
            for criterion_id, values in values_by_criterion.items()
            if values
        }

    def _compute_weighted_quantitative_score(
        self,
        *,
        criterion_averages: dict[int, Decimal],
        criterion_weights: dict[int, Decimal],
    ) -> Decimal | None:
        if not criterion_averages:
            return None
        total = Decimal('0')
        for criterion_id, criterion_average in criterion_averages.items():
            total += criterion_average * (
                criterion_weights.get(criterion_id, Decimal('0')) / _PERCENT_BASE
            )
        return self._quantize(total)

    def _sum_weighted_rows(
        self,
        rows: list[EvaluationAnalysisQuantitativeCriterionAccumulator],
    ) -> Decimal | None:
        if not rows:
            return None
        return self._quantize(
            sum((self._to_decimal(row.weighted_sum) for row in rows), Decimal('0'))
        )

    def _normalize_quantitative_score(
        self,
        *,
        quantitative_score: Decimal | None,
        scale_max: Decimal,
    ) -> Decimal | None:
        if quantitative_score is None:
            return None
        return self._quantize(
            (quantitative_score - _LIKERT_SCALE_MIN) / (scale_max - _LIKERT_SCALE_MIN)
        )

    def _build_sentiment_distribution_summary(
        self,
        *,
        qualitative_rows: list[EvaluationAnalysisQualitativeResponse],
        analyzed_rows: list[EvaluationAnalysisQualitativeResponse],
    ) -> dict[str, object]:
        analyzed_count = len(analyzed_rows)
        counts = Counter(row.sentiment_label.value for row in analyzed_rows if row.sentiment_label)
        return {
            'positive': self._count_percentage_payload(
                count=counts.get(AnalysisSentimentLabel.POSITIVE.value, 0),
                total=analyzed_count,
            ),
            'neutral': self._count_percentage_payload(
                count=counts.get(AnalysisSentimentLabel.NEUTRAL.value, 0),
                total=analyzed_count,
            ),
            'negative': self._count_percentage_payload(
                count=counts.get(AnalysisSentimentLabel.NEGATIVE.value, 0),
                total=analyzed_count,
            ),
            'total_analyzed': analyzed_count,
            'total_skipped': len(qualitative_rows) - analyzed_count,
        }

    def _empty_sentiment_distribution_summary(self, *, total_skipped: int) -> dict[str, object]:
        return {
            'positive': {'count': 0, 'percentage': 0.0},
            'neutral': {'count': 0, 'percentage': 0.0},
            'negative': {'count': 0, 'percentage': 0.0},
            'total_analyzed': 0,
            'total_skipped': total_skipped,
        }

    def _count_percentage_payload(self, *, count: int, total: int) -> dict[str, object]:
        if total <= 0:
            percentage = Decimal('0')
        else:
            percentage = self._quantize((Decimal(count) / Decimal(total)) * _PERCENT_BASE)
        return {'count': count, 'percentage': float(percentage)}

    def _build_top_keywords(
        self,
        *,
        analyzed_rows: list[EvaluationAnalysisQualitativeResponse],
    ) -> list[dict[str, object]]:
        grouped: dict[str, list[EvaluationAnalysisKeyphrase]] = defaultdict(list)
        for row in analyzed_rows:
            for keyphrase in row.keyphrases:
                if keyphrase.normalized_keyphrase:
                    normalized_keyphrase = str(keyphrase.normalized_keyphrase)
                    if is_domain_generic_keyphrase(normalized_keyphrase):
                        continue
                    grouped[normalized_keyphrase].append(keyphrase)

        keywords: list[dict[str, object]] = []
        for normalized_keyphrase, rows in grouped.items():
            label_counts = Counter(
                row.sentiment_label.value for row in rows if row.sentiment_label is not None
            )
            label_confidence_totals: dict[str, Decimal] = defaultdict(lambda: Decimal('0'))
            for row in rows:
                if row.sentiment_label is None:
                    continue
                label_confidence_totals[row.sentiment_label.value] += self._to_decimal(
                    row.confidence_score or 0
                )
            dominant_label = max(
                label_counts,
                key=lambda label: (
                    label_counts[label],
                    label_confidence_totals[label],
                    label,
                ),
            )
            keywords.append(
                {
                    'normalized_keyphrase': normalized_keyphrase,
                    'frequency': len(rows),
                    'sentiment_label': dominant_label,
                }
            )

        keywords.sort(
            key=lambda keyword: (
                -int(keyword['frequency']),
                str(keyword['normalized_keyphrase']),
            )
        )
        return keywords[: int(self.settings.analysis_pipeline_keyphrase_top_k)]

    def _resolve_dominant_response_sentiment(
        self,
        rows: list[EvaluationAnalysisQualitativeResponse],
    ) -> AnalysisSentimentLabel | None:
        counts = Counter(
            row.sentiment_label.value for row in rows if row.sentiment_label is not None
        )
        if not counts:
            return None
        probability_totals: dict[str, Decimal] = defaultdict(lambda: Decimal('0'))
        for row in rows:
            if row.sentiment_distribution is None:
                continue
            for label, value in row.sentiment_distribution.items():
                probability_totals[str(label)] += Decimal(str(value))
        resolved = max(
            counts,
            key=lambda label: (counts[label], probability_totals[label], label),
        )
        return AnalysisSentimentLabel(resolved)

    def _resolve_mode(
        self,
        values: list[AnalysisSentimentLabel],
    ) -> AnalysisSentimentLabel | None:
        if not values:
            return None
        counts = Counter(value.value for value in values)
        return AnalysisSentimentLabel(max(counts, key=lambda label: (counts[label], label)))

    def _serialize_decimal_map(self, values: dict[int, Decimal | None]) -> dict[str, float]:
        return {
            str(key): float(self._required_decimal(value))
            for key, value in sorted(values.items())
            if value is not None
        }

    def _mean_decimal(
        self,
        values: list[Decimal | None] | list[Decimal],
    ) -> Decimal | None:
        resolved = [value for value in values if value is not None]
        if not resolved:
            return None
        return self._quantize(sum(resolved, Decimal('0')) / Decimal(len(resolved)))

    def _safe_ratio(self, *, numerator: int, denominator: int) -> Decimal | None:
        if denominator <= 0:
            return None
        return self._quantize(Decimal(numerator) / Decimal(denominator))

    def _to_decimal(self, value: Decimal | float | int | None) -> Decimal:
        return Decimal(str(value or 0))

    def _required_decimal(self, value: Decimal | None) -> Decimal:
        if value is None:  # pragma: no cover
            raise RuntimeError('Expected a decimal value during aggregation serialization.')
        return value

    def _quantize(self, value: Decimal) -> Decimal:
        return value.quantize(_FOUR_DECIMAL_PLACES, rounding=ROUND_HALF_UP)


__all__ = [
    'AggregatedDepartmentResult',
    'AggregatedFacultyCompositeResult',
    'AggregatedFacultyQualitativeResult',
    'AggregatedFacultyQuantitativeResult',
    'AggregatedSubjectResult',
    'AggregatedUniversityResult',
    'AnalysisAggregationResult',
    'EvaluationAnalysisAggregationService',
]
