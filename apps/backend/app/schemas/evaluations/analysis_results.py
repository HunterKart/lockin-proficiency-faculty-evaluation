from __future__ import annotations

from enum import Enum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.evaluations_analysis import (
    AnalysisEvaluatorRole,
    AnalysisRunStatus,
    AnalysisScoreComposition,
    AnalysisSentimentLabel,
    AnalysisSkipReason,
    AnalysisSource,
)


class AnalysisResultEvaluatorSource(str, Enum):
    COMBINED = 'combined'
    STUDENT = 'student'
    DEPARTMENT_HEAD = 'department_head'


class AnalysisResultEmptyReason(str, Enum):
    NO_COMPLETED_RUN = 'no_completed_run'
    NO_SCOPE_RESULTS = 'no_scope_results'
    NO_RESULTS_FOR_FILTER = 'no_results_for_filter'


class AnalysisResultPeriodMetadata(BaseModel):
    period_id: int | None = None
    run_id: int | None = None
    period_label: str | None = None
    school_year_label: str | None = None
    semester: str | None = None
    assessment_period: str | None = None
    run_status: AnalysisRunStatus | None = None

    model_config = ConfigDict(use_enum_values=True)


class AnalysisResultEvaluatorSourceState(BaseModel):
    selected: AnalysisResultEvaluatorSource
    available: list[AnalysisResultEvaluatorSource] = Field(
        default_factory=lambda: [
            AnalysisResultEvaluatorSource.COMBINED,
            AnalysisResultEvaluatorSource.STUDENT,
            AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
        ]
    )

    model_config = ConfigDict(use_enum_values=True)


class AnalysisResultWarningState(BaseModel):
    has_warning: bool
    run_status: AnalysisRunStatus | None = None

    model_config = ConfigDict(use_enum_values=True)


class AnalysisResultEmptyState(BaseModel):
    is_empty: bool
    reason: AnalysisResultEmptyReason | None = None

    model_config = ConfigDict(use_enum_values=True)


class CriterionScoreItem(BaseModel):
    criterion_id: int
    criterion_title: str | None = None
    average_score: float


class KeywordSummaryItem(BaseModel):
    normalized_keyphrase: str
    frequency: int
    sentiment_label: AnalysisSentimentLabel | None = None

    model_config = ConfigDict(use_enum_values=True)


class SentimentDistributionItem(BaseModel):
    label: AnalysisSentimentLabel
    count: int
    percentage: float

    model_config = ConfigDict(use_enum_values=True)


class FacultySubjectScoreItem(BaseModel):
    subject_id: int
    subject_code: str | None = None
    subject_name: str
    overall_score: float | None = None
    quantitative_score_normalized: float | None = None
    score_composition: AnalysisScoreComposition

    model_config = ConfigDict(use_enum_values=True)


class QualitativeResponseKeyphraseItem(BaseModel):
    keyphrase_text: str
    normalized_keyphrase: str | None = None
    sentiment_label: AnalysisSentimentLabel | None = None

    model_config = ConfigDict(use_enum_values=True)


class FacultyQualitativeResponseItem(BaseModel):
    analysis_response_id: int
    evaluator_role: AnalysisEvaluatorRole
    sentiment_label: AnalysisSentimentLabel | None = None
    qualitative_score: float | None = None
    analysis_source: AnalysisSource
    low_confidence: bool
    truncated: bool
    skipped: bool
    skip_reason: AnalysisSkipReason | None = None
    keyphrases: list[QualitativeResponseKeyphraseItem] = Field(default_factory=list)

    model_config = ConfigDict(use_enum_values=True)


class DepartmentFacultyResultItem(BaseModel):
    faculty_id: int
    faculty_name: str
    overall_score: float | None = None
    quantitative_score_normalized: float | None = None
    qualitative_score: float | None = None
    dominant_sentiment: AnalysisSentimentLabel | None = None
    score_composition: AnalysisScoreComposition
    low_confidence_response_count: int
    partial_fallback: bool

    model_config = ConfigDict(use_enum_values=True)


class UniversityDepartmentResultItem(BaseModel):
    department_id: int
    department_name: str
    overall_score: float | None = None
    faculty_evaluated_count: int
    faculty_total_count: int
    dominant_sentiment: AnalysisSentimentLabel | None = None
    score_composition: AnalysisScoreComposition | None = None

    model_config = ConfigDict(use_enum_values=True)


class FacultyResultSummary(BaseModel):
    overall_score: float | None = None
    quantitative_score_normalized: float | None = None
    qualitative_score: float | None = None
    score_composition: AnalysisScoreComposition | None = None
    dominant_sentiment: AnalysisSentimentLabel | None = None
    low_confidence_response_count: int = 0
    partial_fallback: bool = False

    model_config = ConfigDict(use_enum_values=True)


class DepartmentResultSummary(BaseModel):
    overall_score: float | None = None
    faculty_evaluated_count: int = 0
    faculty_total_count: int = 0
    dominant_sentiment: AnalysisSentimentLabel | None = None
    score_composition: AnalysisScoreComposition | None = None

    model_config = ConfigDict(use_enum_values=True)


class UniversityResultSummary(BaseModel):
    overall_score: float | None = None
    departments_evaluated_count: int = 0
    departments_total_count: int = 0
    total_faculty_evaluated: int = 0
    dominant_sentiment: AnalysisSentimentLabel | None = None
    score_composition: AnalysisScoreComposition | None = None

    model_config = ConfigDict(use_enum_values=True)


class FacultySummaryCollections(BaseModel):
    criterion_scores: list[CriterionScoreItem] = Field(default_factory=list)
    sentiment_distribution: list[SentimentDistributionItem] = Field(default_factory=list)
    keyword_summary: list[KeywordSummaryItem] = Field(default_factory=list)


class FacultyDetailCollections(BaseModel):
    subject_results: list[FacultySubjectScoreItem] = Field(default_factory=list)
    qualitative_responses: list[FacultyQualitativeResponseItem] = Field(default_factory=list)


class DepartmentSummaryCollections(BaseModel):
    criterion_scores: list[CriterionScoreItem] = Field(default_factory=list)
    faculty_results_preview: list[DepartmentFacultyResultItem] = Field(default_factory=list)


class DepartmentDetailCollections(BaseModel):
    faculty_results: list[DepartmentFacultyResultItem] = Field(default_factory=list)


class UniversitySummaryCollections(BaseModel):
    criterion_scores: list[CriterionScoreItem] = Field(default_factory=list)
    department_results_preview: list[UniversityDepartmentResultItem] = Field(default_factory=list)


class UniversityDetailCollections(BaseModel):
    department_results: list[UniversityDepartmentResultItem] = Field(default_factory=list)


class FacultyScopeMetadata(BaseModel):
    scope: Literal['faculty'] = 'faculty'
    faculty_id: int
    faculty_name: str
    department_id: int | None = None
    department_name: str | None = None


class DepartmentScopeMetadata(BaseModel):
    scope: Literal['department'] = 'department'
    department_id: int
    department_name: str


class UniversityScopeMetadata(BaseModel):
    scope: Literal['university'] = 'university'
    university_id: int


class FacultySummaryResponse(BaseModel):
    scope: FacultyScopeMetadata
    period: AnalysisResultPeriodMetadata
    evaluator_source: AnalysisResultEvaluatorSourceState
    incomplete_result_warning: AnalysisResultWarningState
    empty_state: AnalysisResultEmptyState
    summary: FacultyResultSummary
    collections: FacultySummaryCollections


class FacultyDetailResponse(BaseModel):
    scope: FacultyScopeMetadata
    period: AnalysisResultPeriodMetadata
    evaluator_source: AnalysisResultEvaluatorSourceState
    incomplete_result_warning: AnalysisResultWarningState
    empty_state: AnalysisResultEmptyState
    summary: FacultyResultSummary
    collections: FacultyDetailCollections


class DepartmentSummaryResponse(BaseModel):
    scope: DepartmentScopeMetadata
    period: AnalysisResultPeriodMetadata
    evaluator_source: AnalysisResultEvaluatorSourceState
    incomplete_result_warning: AnalysisResultWarningState
    empty_state: AnalysisResultEmptyState
    summary: DepartmentResultSummary
    collections: DepartmentSummaryCollections


class DepartmentDetailResponse(BaseModel):
    scope: DepartmentScopeMetadata
    period: AnalysisResultPeriodMetadata
    evaluator_source: AnalysisResultEvaluatorSourceState
    incomplete_result_warning: AnalysisResultWarningState
    empty_state: AnalysisResultEmptyState
    summary: DepartmentResultSummary
    collections: DepartmentDetailCollections


class UniversitySummaryResponse(BaseModel):
    scope: UniversityScopeMetadata
    period: AnalysisResultPeriodMetadata
    evaluator_source: AnalysisResultEvaluatorSourceState
    incomplete_result_warning: AnalysisResultWarningState
    empty_state: AnalysisResultEmptyState
    summary: UniversityResultSummary
    collections: UniversitySummaryCollections


class UniversityDetailResponse(BaseModel):
    scope: UniversityScopeMetadata
    period: AnalysisResultPeriodMetadata
    evaluator_source: AnalysisResultEvaluatorSourceState
    incomplete_result_warning: AnalysisResultWarningState
    empty_state: AnalysisResultEmptyState
    summary: UniversityResultSummary
    collections: UniversityDetailCollections
