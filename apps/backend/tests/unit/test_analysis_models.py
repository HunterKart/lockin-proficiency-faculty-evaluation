from __future__ import annotations

from app.db.base import import_all_models, metadata
from app.models.evaluations_analysis import (
    AnalysisBatchStatus,
    AnalysisScoreComposition,
    AnalysisSource,
    EvaluationAnalysisRun,
)

EXPECTED_ANALYSIS_TABLES = {
    'evaluation_analysis_runs',
    'evaluation_analysis_batches',
    'evaluation_analysis_quantitative_accumulators',
    'evaluation_analysis_subject_quantitative_accumulators',
    'evaluation_analysis_quantitative_criterion_accumulators',
    'evaluation_analysis_responses',
    'evaluation_analysis_keyphrases',
    'evaluation_analysis_faculty_quantitative_results',
    'evaluation_analysis_faculty_qualitative_results',
    'evaluation_analysis_faculty_composite_results',
    'evaluation_analysis_subject_results',
    'evaluation_analysis_department_results',
    'evaluation_analysis_university_results',
}


def test_analysis_models_import_into_metadata() -> None:
    import_all_models()

    assert EXPECTED_ANALYSIS_TABLES.issubset(metadata.tables.keys())
    assert EvaluationAnalysisRun.__tablename__ in metadata.tables


def test_analysis_score_composition_enum_matches_plan() -> None:
    assert [member.value for member in AnalysisScoreComposition] == [
        'composite',
        'quantitative_only',
        'qualitative_only',
        'single_source_student',
        'single_source_department_head',
    ]


def test_analysis_source_enum_matches_plan() -> None:
    assert [member.value for member in AnalysisSource] == [
        'primary',
        'gemini',
        'primary_fallback',
    ]


def test_analysis_batch_status_supports_skipped_batches() -> None:
    assert [member.value for member in AnalysisBatchStatus] == [
        'pending',
        'in_progress',
        'completed',
        'skipped',
        'failed',
    ]
