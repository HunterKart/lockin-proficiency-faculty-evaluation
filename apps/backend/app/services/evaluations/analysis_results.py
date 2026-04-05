from __future__ import annotations

from sqlalchemy import delete

from app.models.evaluations_analysis import (
    EvaluationAnalysisRun,
    EvaluationDepartmentResult,
    EvaluationFacultyQualitativeResult,
    EvaluationFacultyQuantitativeResult,
    EvaluationFacultyResult,
    EvaluationSubjectResult,
    EvaluationUniversityResult,
)
from app.services.evaluations.analysis_aggregation import AnalysisAggregationResult
from app.services.evaluations.base import BaseEvaluationService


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
        aggregates: AnalysisAggregationResult,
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
        aggregation: AnalysisAggregationResult,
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


EvaluationAnalysisResultMaterializationService = EvaluationAnalysisResultsService


__all__ = [
    'EvaluationAnalysisResultMaterializationService',
    'EvaluationAnalysisResultsService',
]
