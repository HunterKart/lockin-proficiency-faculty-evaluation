from __future__ import annotations

from datetime import datetime
from enum import Enum

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.evaluations.analysis_results import (
    AnalysisResultEmptyState,
    AnalysisResultEvaluatorSource,
    AnalysisResultEvaluatorSourceState,
    AnalysisResultPeriodMetadata,
    AnalysisSubjectOption,
)


class AISuggestionScopeMode(str, Enum):
    SELF = 'self'
    FACULTY = 'faculty'


class AISuggestionSavedRunStatus(str, Enum):
    ACTIVE = 'active'
    ARCHIVED = 'archived'


class AISuggestionSavedRunStatusFilter(str, Enum):
    ALL = 'all'
    ACTIVE = 'active'
    ARCHIVED = 'archived'


class DepartmentHeadAISuggestionsListScope(str, Enum):
    ALL = 'all'
    SELF = 'self'
    FACULTY = 'faculty'


class AISuggestionItem(BaseModel):
    title: str = Field(min_length=1)
    description: str = Field(min_length=1)


class AISuggestionResult(BaseModel):
    summary: str = Field(min_length=1)
    key_takeaway: str = Field(min_length=1)
    confidence_percentage: int = Field(ge=0, le=100)
    strengths: list[AISuggestionItem] = Field(min_length=3, max_length=3)
    growth_areas: list[AISuggestionItem] = Field(min_length=3, max_length=3)
    suggestions: list[AISuggestionItem] = Field(min_length=3, max_length=3)


class AISuggestionsSavedSuggestionRef(BaseModel):
    id: int = Field(ge=1)
    generated_at: datetime


def _normalize_selector_field(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = value.strip()
    return normalized or None


def _validate_selector_fields(model: BaseModel) -> None:
    model.school_year_label = _normalize_selector_field(getattr(model, 'school_year_label', None))
    model.semester = _normalize_selector_field(getattr(model, 'semester', None))
    model.assessment_period = _normalize_selector_field(getattr(model, 'assessment_period', None))

    exact_selector_count = int(getattr(model, 'period_id', None) is not None) + int(
        getattr(model, 'timeframe_id', None) is not None
    )
    has_rollup_filters = any(
        getattr(model, field_name, None) is not None
        for field_name in ('school_year_label', 'semester', 'assessment_period')
    )

    if exact_selector_count > 1:
        raise ValueError('Exactly one of period_id or timeframe_id is required.')
    if exact_selector_count == 1 and has_rollup_filters:
        raise ValueError(
            'Do not combine period_id/timeframe_id with school_year_label, '
            'semester, or assessment_period.'
        )
    if exact_selector_count == 0 and model.school_year_label is None:
        raise ValueError(
            'Provide either one exact selector (period_id or timeframe_id) or school_year_label.'
        )
    if model.semester is not None and model.school_year_label is None:
        raise ValueError('semester requires school_year_label.')
    if model.assessment_period is not None and (
        model.school_year_label is None or model.semester is None
    ):
        raise ValueError('assessment_period requires both school_year_label and semester.')


class DepartmentHeadAISuggestionsGenerateRequest(BaseModel):
    scope: AISuggestionScopeMode
    period_id: int | None = Field(default=None, ge=1)
    timeframe_id: int | None = Field(default=None, ge=1)
    school_year_label: str | None = None
    semester: str | None = None
    assessment_period: str | None = None
    faculty_id: int | None = Field(default=None, ge=1)
    evaluator_source: AnalysisResultEvaluatorSource = AnalysisResultEvaluatorSource.COMBINED
    confirm_regenerate: bool = False

    @model_validator(mode='after')
    def validate_scope_fields(self) -> DepartmentHeadAISuggestionsGenerateRequest:
        _validate_selector_fields(self)
        if self.scope == AISuggestionScopeMode.SELF and self.faculty_id is not None:
            raise ValueError('faculty_id is not allowed when scope is self.')
        if self.scope == AISuggestionScopeMode.FACULTY and self.faculty_id is None:
            raise ValueError('faculty_id is required when scope is faculty.')
        return self


class DepartmentHeadAISuggestionsReadinessRequest(BaseModel):
    scope: AISuggestionScopeMode
    period_id: int | None = Field(default=None, ge=1)
    timeframe_id: int | None = Field(default=None, ge=1)
    school_year_label: str | None = None
    semester: str | None = None
    assessment_period: str | None = None
    faculty_id: int | None = Field(default=None, ge=1)
    evaluator_source: AnalysisResultEvaluatorSource = AnalysisResultEvaluatorSource.COMBINED

    @model_validator(mode='after')
    def validate_scope_fields(self) -> DepartmentHeadAISuggestionsReadinessRequest:
        _validate_selector_fields(self)
        if self.scope == AISuggestionScopeMode.SELF and self.faculty_id is not None:
            raise ValueError('faculty_id is not allowed when scope is self.')
        if self.scope == AISuggestionScopeMode.FACULTY and self.faculty_id is None:
            raise ValueError('faculty_id is required when scope is faculty.')
        return self


class DepartmentHeadAISuggestionsScopeMetadata(BaseModel):
    mode: AISuggestionScopeMode
    faculty_id: int
    faculty_name: str

    model_config = ConfigDict(use_enum_values=True)


class DepartmentHeadAISuggestionsGenerateResponse(BaseModel):
    scope: DepartmentHeadAISuggestionsScopeMetadata
    period: AnalysisResultPeriodMetadata
    respondent_count: int = 0
    filter_context_label: str
    evaluator_source: AnalysisResultEvaluatorSourceState
    empty_state: AnalysisResultEmptyState
    suggestion_result: AISuggestionResult | None = None
    saved_suggestion: AISuggestionsSavedSuggestionRef | None = None


class DepartmentHeadAISuggestionsReadinessResponse(BaseModel):
    scope: DepartmentHeadAISuggestionsScopeMetadata
    period: AnalysisResultPeriodMetadata
    respondent_count: int = 0
    filter_context_label: str
    evaluator_source: AnalysisResultEvaluatorSourceState
    empty_state: AnalysisResultEmptyState


class DepartmentHeadAISuggestionFacultyOption(BaseModel):
    faculty_id: int
    faculty_name: str


class DepartmentHeadAISuggestionFacultyOptionsResponse(BaseModel):
    items: list[DepartmentHeadAISuggestionFacultyOption] = Field(default_factory=list)


class FacultyAISuggestionsGenerateRequest(BaseModel):
    period_id: int | None = Field(default=None, ge=1)
    timeframe_id: int | None = Field(default=None, ge=1)
    school_year_label: str | None = None
    semester: str | None = None
    assessment_period: str | None = None
    subject_id: int | None = Field(default=None, ge=1)
    evaluator_source: AnalysisResultEvaluatorSource = AnalysisResultEvaluatorSource.COMBINED
    confirm_regenerate: bool = False

    @model_validator(mode='after')
    def validate_timeframe_fields(self) -> FacultyAISuggestionsGenerateRequest:
        _validate_selector_fields(self)
        return self


class FacultyAISuggestionsReadinessRequest(BaseModel):
    period_id: int | None = Field(default=None, ge=1)
    timeframe_id: int | None = Field(default=None, ge=1)
    school_year_label: str | None = None
    semester: str | None = None
    assessment_period: str | None = None
    subject_id: int | None = Field(default=None, ge=1)
    evaluator_source: AnalysisResultEvaluatorSource = AnalysisResultEvaluatorSource.COMBINED

    @model_validator(mode='after')
    def validate_timeframe_fields(self) -> FacultyAISuggestionsReadinessRequest:
        _validate_selector_fields(self)
        return self


class FacultyAISuggestionsScopeMetadata(BaseModel):
    mode: AISuggestionScopeMode = AISuggestionScopeMode.SELF
    faculty_id: int
    faculty_name: str

    model_config = ConfigDict(use_enum_values=True)


class FacultyAISuggestionsGenerateResponse(BaseModel):
    scope: FacultyAISuggestionsScopeMetadata
    period: AnalysisResultPeriodMetadata
    selected_subject: AnalysisSubjectOption | None = None
    respondent_count: int = 0
    filter_context_label: str
    evaluator_source: AnalysisResultEvaluatorSourceState
    empty_state: AnalysisResultEmptyState
    suggestion_result: AISuggestionResult | None = None
    saved_suggestion: AISuggestionsSavedSuggestionRef | None = None


class FacultyAISuggestionsReadinessResponse(BaseModel):
    scope: FacultyAISuggestionsScopeMetadata
    period: AnalysisResultPeriodMetadata
    selected_subject: AnalysisSubjectOption | None = None
    respondent_count: int = 0
    filter_context_label: str
    evaluator_source: AnalysisResultEvaluatorSourceState
    empty_state: AnalysisResultEmptyState


class AISuggestionSavedRunSnapshot(BaseModel):
    scope: DepartmentHeadAISuggestionsScopeMetadata
    period: AnalysisResultPeriodMetadata
    selected_subject: AnalysisSubjectOption | None = None
    respondent_count: int
    filter_context_label: str
    evaluator_source: AnalysisResultEvaluatorSourceState
    empty_state: AnalysisResultEmptyState
    suggestion_result: AISuggestionResult

    model_config = ConfigDict(use_enum_values=True)


class AISuggestionSavedRunSummary(BaseModel):
    id: int
    status: AISuggestionSavedRunStatus
    generated_at: datetime
    archived_at: datetime | None = None
    scope: DepartmentHeadAISuggestionsScopeMetadata
    period: AnalysisResultPeriodMetadata
    selected_subject: AnalysisSubjectOption | None = None
    respondent_count: int
    filter_context_label: str
    evaluator_source: AnalysisResultEvaluatorSourceState
    summary: str
    confidence_percentage: int = Field(ge=0, le=100)
    can_archive: bool = True
    can_delete: bool = False

    model_config = ConfigDict(use_enum_values=True)


class AISuggestionSavedRunDetail(BaseModel):
    id: int
    status: AISuggestionSavedRunStatus
    generated_at: datetime
    archived_at: datetime | None = None
    model_name: str
    scope: DepartmentHeadAISuggestionsScopeMetadata
    period: AnalysisResultPeriodMetadata
    selected_subject: AnalysisSubjectOption | None = None
    respondent_count: int
    filter_context_label: str
    evaluator_source: AnalysisResultEvaluatorSourceState
    empty_state: AnalysisResultEmptyState = Field(
        default_factory=lambda: AnalysisResultEmptyState(is_empty=False, reason=None)
    )
    suggestion_result: AISuggestionResult
    can_archive: bool = True
    can_delete: bool = False

    model_config = ConfigDict(use_enum_values=True)


class AISuggestionSavedRunPagination(BaseModel):
    page: int
    page_size: int
    total_items: int
    total_pages: int


class AISuggestionSavedRunListFilters(BaseModel):
    status: AISuggestionSavedRunStatusFilter
    scope: DepartmentHeadAISuggestionsListScope | None = None

    model_config = ConfigDict(use_enum_values=True)


class AISuggestionSavedRunListResponse(BaseModel):
    data: list[AISuggestionSavedRunSummary] = Field(default_factory=list)
    pagination: AISuggestionSavedRunPagination
    filters: AISuggestionSavedRunListFilters
