from __future__ import annotations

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


class DepartmentHeadAISuggestionsGenerateRequest(BaseModel):
    scope: AISuggestionScopeMode
    period_id: int = Field(ge=1)
    faculty_id: int | None = Field(default=None, ge=1)
    evaluator_source: AnalysisResultEvaluatorSource = AnalysisResultEvaluatorSource.COMBINED

    @model_validator(mode='after')
    def validate_scope_fields(self) -> DepartmentHeadAISuggestionsGenerateRequest:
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


class DepartmentHeadAISuggestionFacultyOption(BaseModel):
    faculty_id: int
    faculty_name: str


class DepartmentHeadAISuggestionFacultyOptionsResponse(BaseModel):
    items: list[DepartmentHeadAISuggestionFacultyOption] = Field(default_factory=list)


class FacultyAISuggestionsGenerateRequest(BaseModel):
    period_id: int = Field(ge=1)
    subject_id: int | None = Field(default=None, ge=1)
    evaluator_source: AnalysisResultEvaluatorSource = AnalysisResultEvaluatorSource.COMBINED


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
