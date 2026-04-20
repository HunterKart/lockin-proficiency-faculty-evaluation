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
    AnalysisTimeframeSourceKind,
)


class AnalysisResultEvaluatorSource(str, Enum):
    COMBINED = 'combined'
    STUDENT = 'student'
    DEPARTMENT_HEAD = 'department_head'


class AnalysisResultEmptyReason(str, Enum):
    NO_COMPLETED_RUN = 'no_completed_run'
    NO_SCOPE_RESULTS = 'no_scope_results'
    NO_RESULTS_FOR_FILTER = 'no_results_for_filter'


class AnalysisResultSelectionKind(str, Enum):
    SINGLE_RUN = 'single_run'
    ROLLUP = 'rollup'


class AnalysisResultRollupNoticeCode(str, Enum):
    COMPLETED_ONLY = 'completed_only'
    DETAIL_UNAVAILABLE = 'detail_unavailable'


class AnalysisResultPeriodMetadata(BaseModel):
    timeframe_id: int | None = None
    period_id: int | None = None
    run_id: int | None = None
    period_label: str | None = None
    school_year_label: str | None = None
    semester: str | None = None
    assessment_period: str | None = None
    run_status: AnalysisRunStatus | None = None
    source_kind: AnalysisTimeframeSourceKind | None = None
    selection_kind: AnalysisResultSelectionKind = AnalysisResultSelectionKind.SINGLE_RUN
    matched_run_count: int = 0
    detail_available: bool = True
    rollup_notice_code: AnalysisResultRollupNoticeCode | None = None
    rollup_notice_message: str | None = None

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


class AnalysisResultDepartmentScope(str, Enum):
    DEPARTMENT = 'department'
    SELF = 'self'


class AnalysisResultUniversityScope(str, Enum):
    UNIVERSITY = 'university'
    DEPARTMENT = 'department'


class AnalysisResultContextLabel(str, Enum):
    OVERALL = 'overall'
    SELECTED_SUBJECT = 'selected_subject'


class AnalysisResultPeriodRecordMetadata(BaseModel):
    timeframe_id: int | None = None
    period_id: int | None = None
    run_id: int | None = None
    period_label: str | None = None
    school_year_label: str | None = None
    semester: str | None = None
    assessment_period: str | None = None
    assessment_period_label: str | None = None
    run_status: AnalysisRunStatus | None = None
    source_kind: AnalysisTimeframeSourceKind | None = None
    selection_kind: AnalysisResultSelectionKind = AnalysisResultSelectionKind.SINGLE_RUN
    matched_run_count: int = 0
    detail_available: bool = True
    rollup_notice_code: AnalysisResultRollupNoticeCode | None = None
    rollup_notice_message: str | None = None

    model_config = ConfigDict(use_enum_values=True)


class AnalysisDepartmentOption(BaseModel):
    department_id: int
    department_name: str


class AnalysisSubjectOption(BaseModel):
    subject_id: int
    subject_code: str | None = None
    subject_name: str


class FacultyRecordItem(BaseModel):
    period: AnalysisResultPeriodRecordMetadata
    student_overall_score: float | None = None
    department_head_overall_score: float | None = None
    overall_score: float | None = None


class DepartmentRecordItem(BaseModel):
    period: AnalysisResultPeriodRecordMetadata
    overall_score: float | None = None


class UniversityRecordItem(BaseModel):
    period: AnalysisResultPeriodRecordMetadata
    overall_score: float | None = None


class AnalysisRecordFilterOptions(BaseModel):
    school_year_labels: list[str] = Field(default_factory=list)
    semesters: list[str] = Field(default_factory=list)
    assessment_periods: list[Literal['midterm', 'final']] = Field(default_factory=list)


class AnalysisRecordPagination(BaseModel):
    page: int = 1
    page_size: int = 5
    total_items: int = 0
    total_pages: int = 0


class FacultyRecordsResponse(BaseModel):
    scope: FacultyScopeMetadata
    empty_state: AnalysisResultEmptyState
    filters: AnalysisRecordFilterOptions = Field(default_factory=AnalysisRecordFilterOptions)
    pagination: AnalysisRecordPagination = Field(default_factory=AnalysisRecordPagination)
    records: list[FacultyRecordItem] = Field(default_factory=list)


class DepartmentRecordsResponse(BaseModel):
    scope: DepartmentScopeMetadata
    empty_state: AnalysisResultEmptyState
    filters: AnalysisRecordFilterOptions = Field(default_factory=AnalysisRecordFilterOptions)
    pagination: AnalysisRecordPagination = Field(default_factory=AnalysisRecordPagination)
    records: list[DepartmentRecordItem] = Field(default_factory=list)


class UniversityRecordsResponse(BaseModel):
    scope: UniversityScopeMetadata
    empty_state: AnalysisResultEmptyState
    filters: AnalysisRecordFilterOptions = Field(default_factory=AnalysisRecordFilterOptions)
    pagination: AnalysisRecordPagination = Field(default_factory=AnalysisRecordPagination)
    records: list[UniversityRecordItem] = Field(default_factory=list)


class AnalysisDashboardSummary(BaseModel):
    overall_score: float | None = None
    response_count: int = 0
    previous_term_overall_score: float | None = None
    has_previous_term: bool = False


class AnalysisDashboardTrendPoint(BaseModel):
    period: AnalysisResultPeriodRecordMetadata
    overall_score: float | None = None
    delta_from_previous_term_pp: float | None = None
    comparison_state: Literal['first_recorded', 'hidden_previous', 'comparable'] = 'first_recorded'


class AnalysisDashboardComparisonItem(BaseModel):
    label: str
    overall_score: float | None = None
    highlighted: bool = False


class AnalysisDashboardComparison(BaseModel):
    title: str = ''
    items: list[AnalysisDashboardComparisonItem] = Field(default_factory=list)
    is_single_member_scope: bool = False


class AnalysisDashboardCollections(BaseModel):
    trend_points: list[AnalysisDashboardTrendPoint] = Field(default_factory=list)
    sentiment_distribution: list[SentimentDistributionItem] = Field(default_factory=list)
    criterion_scores: list[CriterionScoreItem] = Field(default_factory=list)
    strengths: list[CriterionScoreItem] = Field(default_factory=list)
    concerns: list[CriterionScoreItem] = Field(default_factory=list)
    keyword_summary: list[KeywordSummaryItem] = Field(default_factory=list)
    comparison_chart: AnalysisDashboardComparison = Field(
        default_factory=AnalysisDashboardComparison
    )


class AnalysisDashboardBaseResponse(BaseModel):
    period: AnalysisResultPeriodMetadata
    incomplete_result_warning: AnalysisResultWarningState
    empty_state: AnalysisResultEmptyState
    summary: AnalysisDashboardSummary
    collections: AnalysisDashboardCollections
    available_departments: list[AnalysisDepartmentOption] = Field(default_factory=list)
    self_available: bool | None = None


class FacultyDashboardResponse(AnalysisDashboardBaseResponse):
    scope: FacultyScopeMetadata


class DepartmentDashboardResponse(AnalysisDashboardBaseResponse):
    scope: DepartmentScopeMetadata


class UniversityDashboardResponse(AnalysisDashboardBaseResponse):
    scope: UniversityScopeMetadata


class AnalysisTextResponseItem(BaseModel):
    analysis_response_id: int
    template_question_id: int | None = None
    prompt: str | None = None
    evaluator_role: AnalysisEvaluatorRole
    authored_by_current_user: bool = False
    text: str
    sentiment_label: AnalysisSentimentLabel | None = None
    qualitative_score: float | None = None
    analysis_source: AnalysisSource
    low_confidence: bool
    truncated: bool
    skipped: bool
    skip_reason: AnalysisSkipReason | None = None
    keyphrases: list[QualitativeResponseKeyphraseItem] = Field(default_factory=list)

    model_config = ConfigDict(use_enum_values=True)


class AnalysisSentimentCountSummary(BaseModel):
    positive: int = 0
    neutral: int = 0
    negative: int = 0


class AnalysisFeedbackBuckets(BaseModel):
    positive: list[AnalysisTextResponseItem] = Field(default_factory=list)
    neutral: list[AnalysisTextResponseItem] = Field(default_factory=list)
    negative: list[AnalysisTextResponseItem] = Field(default_factory=list)


class AnalysisOverviewCriteriaSection(BaseModel):
    label: str
    evaluator_source: AnalysisResultEvaluatorSource
    criteria: list[CriterionScoreItem] = Field(default_factory=list)

    model_config = ConfigDict(use_enum_values=True)


class AnalysisOverviewCriteriaBreakdown(BaseModel):
    template_mode: str | None = None
    combined_sections: list[AnalysisOverviewCriteriaSection] = Field(default_factory=list)
    student_sections: list[AnalysisOverviewCriteriaSection] = Field(default_factory=list)
    department_head_sections: list[AnalysisOverviewCriteriaSection] = Field(default_factory=list)


class AnalysisOverviewSummary(BaseModel):
    academic_term_label: str | None = None
    respondents_count: int = 0
    overall_score: float | None = None


class AnalysisOverviewCollections(BaseModel):
    comparison_chart: AnalysisDashboardComparison = Field(
        default_factory=AnalysisDashboardComparison
    )
    criteria_breakdown: AnalysisOverviewCriteriaBreakdown = Field(
        default_factory=AnalysisOverviewCriteriaBreakdown
    )
    student_feedback: AnalysisFeedbackBuckets = Field(default_factory=AnalysisFeedbackBuckets)
    department_head_remarks: list[AnalysisTextResponseItem] = Field(default_factory=list)
    feedback: AnalysisFeedbackBuckets = Field(default_factory=AnalysisFeedbackBuckets)


class AnalysisOverviewBaseResponse(BaseModel):
    period: AnalysisResultPeriodMetadata
    incomplete_result_warning: AnalysisResultWarningState
    empty_state: AnalysisResultEmptyState
    summary: AnalysisOverviewSummary
    collections: AnalysisOverviewCollections
    available_departments: list[AnalysisDepartmentOption] = Field(default_factory=list)
    self_available: bool | None = None


class FacultyOverviewResponse(AnalysisOverviewBaseResponse):
    scope: FacultyScopeMetadata


class DepartmentOverviewResponse(AnalysisOverviewBaseResponse):
    scope: DepartmentScopeMetadata


class UniversityOverviewResponse(AnalysisOverviewBaseResponse):
    scope: UniversityScopeMetadata


class AnalysisTemplateQuestionMetric(BaseModel):
    template_question_id: int | None = None
    prompt: str
    question_type: str
    average_score: float | None = None
    response_count: int = 0


class AnalysisTemplateOpenEndedQuestion(BaseModel):
    template_question_id: int | None = None
    prompt: str
    average_qualitative_score: float | None = None
    response_count: int = 0
    sentiment_counts: AnalysisSentimentCountSummary = Field(
        default_factory=AnalysisSentimentCountSummary
    )


class AnalysisOpenEndedResponseItem(AnalysisTextResponseItem):
    section_label: str


class AnalysisOpenEndedResponsesPage(BaseModel):
    items: list[AnalysisOpenEndedResponseItem] = Field(default_factory=list)
    pagination: AnalysisRecordPagination = Field(default_factory=AnalysisRecordPagination)


class AnalysisTemplateCriterionMetric(BaseModel):
    criterion_id: int
    title: str
    description: str | None = None
    weight_pct: float | None = None
    average_score: float | None = None
    questions: list[AnalysisTemplateQuestionMetric] = Field(default_factory=list)


class AnalysisTemplateDetailSection(BaseModel):
    label: str
    evaluator_source: AnalysisResultEvaluatorSource
    template_id: int | None = None
    template_name: str | None = None
    scale_max: float | None = None
    context_label: AnalysisResultContextLabel = AnalysisResultContextLabel.OVERALL
    criteria: list[AnalysisTemplateCriterionMetric] = Field(default_factory=list)
    open_ended_questions: list[AnalysisTemplateOpenEndedQuestion] = Field(default_factory=list)

    model_config = ConfigDict(use_enum_values=True)


class AnalysisTemplateDetailSummary(BaseModel):
    template_mode: str | None = None
    respondents_count: int = 0
    numerical_weight: float = 0.6
    qualitative_weight: float = 0.4
    overall_numerical_score: float | None = None
    overall_numerical_score_context: AnalysisResultContextLabel = AnalysisResultContextLabel.OVERALL
    qualitative_score: float | None = None
    qualitative_score_context: AnalysisResultContextLabel = AnalysisResultContextLabel.OVERALL
    dominant_sentiment: AnalysisSentimentLabel | None = None
    sentiment_distribution: list[SentimentDistributionItem] = Field(default_factory=list)
    overall_evaluation_score: float | None = None
    overall_evaluation_score_context: AnalysisResultContextLabel = (
        AnalysisResultContextLabel.OVERALL
    )

    model_config = ConfigDict(use_enum_values=True)


class AnalysisTemplateDetailCollections(BaseModel):
    sections: list[AnalysisTemplateDetailSection] = Field(default_factory=list)


class AnalysisTemplateDetailBaseResponse(BaseModel):
    period: AnalysisResultPeriodMetadata
    evaluator_source: AnalysisResultEvaluatorSourceState
    incomplete_result_warning: AnalysisResultWarningState
    empty_state: AnalysisResultEmptyState
    summary: AnalysisTemplateDetailSummary
    collections: AnalysisTemplateDetailCollections
    available_departments: list[AnalysisDepartmentOption] = Field(default_factory=list)
    self_available: bool | None = None
    subject_options: list[AnalysisSubjectOption] = Field(default_factory=list)
    selected_subject_id: int | None = None


class FacultyTemplateDetailResponse(AnalysisTemplateDetailBaseResponse):
    scope: FacultyScopeMetadata


class DepartmentTemplateDetailResponse(AnalysisTemplateDetailBaseResponse):
    scope: DepartmentScopeMetadata


class UniversityTemplateDetailResponse(AnalysisTemplateDetailBaseResponse):
    scope: UniversityScopeMetadata
