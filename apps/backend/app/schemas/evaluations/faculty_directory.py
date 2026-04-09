from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.evaluations.analysis_results import (
    AnalysisDepartmentOption,
    AnalysisResultEvaluatorSource,
    AnalysisResultPeriodRecordMetadata,
    AnalysisSubjectOption,
    FacultyTemplateDetailResponse,
)


class FacultyDirectoryAcademicYearOption(BaseModel):
    id: int | None = None
    scope_id: int | None = None
    label: str


class FacultyDirectorySemesterOption(BaseModel):
    id: int | None = None
    scope_id: int | None = None
    academic_year_id: int | None = None
    label: str


class FacultyDirectoryPeriodOption(BaseModel):
    period_id: int | None = None
    scope_id: int | None = None
    academic_year_id: int | None = None
    semester_id: int | None = None
    academic_year_label: str
    semester_label: str | None = None
    assessment_period: str | None = None
    assessment_period_label: str | None = None


class FacultyDirectoryScopeOption(AnalysisResultPeriodRecordMetadata):
    academic_year_id: int | None = None
    semester_id: int | None = None


class FacultyDirectoryFilterOptions(BaseModel):
    scopes: list[FacultyDirectoryScopeOption] = Field(default_factory=list)
    academic_years: list[FacultyDirectoryAcademicYearOption] = Field(default_factory=list)
    semesters: list[FacultyDirectorySemesterOption] = Field(default_factory=list)
    periods: list[FacultyDirectoryPeriodOption] = Field(default_factory=list)
    evaluation_sources: list[AnalysisResultEvaluatorSource] = Field(default_factory=list)
    subjects: list[AnalysisSubjectOption] = Field(default_factory=list)

    model_config = ConfigDict(use_enum_values=True)


class FacultyDirectoryDefaultValues(BaseModel):
    scope_id: int | None = None
    scope_level: Literal['period', 'semester', 'academic_year'] | None = None
    academic_year_id: int | None = None
    semester_id: int | None = None
    period_id: int | None = None
    evaluation_source: AnalysisResultEvaluatorSource = AnalysisResultEvaluatorSource.COMBINED
    subject_id: int | None = None

    model_config = ConfigDict(use_enum_values=True)


class FacultyDirectoryFacultyInfo(BaseModel):
    faculty_user_id: int
    faculty_id: str
    full_name: str
    department_name: str | None = None
    university_name: str | None = None


class FacultyDirectoryRatingLegendItem(BaseModel):
    label: str
    range: str


class FacultyDirectoryListPeriod(BaseModel):
    scope_id: int | None = None
    scope_level: Literal['period', 'semester', 'academic_year'] | None = None
    scope_label: str | None = None
    period_id: int | None = None
    academic_year_id: int | None = None
    semester_id: int | None = None
    academic_year_label: str
    semester_label: str | None = None
    assessment_period: str | None = None
    assessment_period_label: str | None = None
    details_available: bool = True
    details_unavailable_reason: str | None = None


class FacultyDirectoryListItem(BaseModel):
    faculty_user_id: int
    faculty_id: str
    full_name: str
    department: str | None = None
    latest_evaluation_score: float | None = None
    latest_evaluation_period: FacultyDirectoryListPeriod | None = None


class FacultyDirectoryListPagination(BaseModel):
    page: int
    page_size: int
    total_items: int
    total_pages: int


class FacultyDirectoryListResponse(BaseModel):
    items: list[FacultyDirectoryListItem] = Field(default_factory=list)
    available_departments: list[AnalysisDepartmentOption] = Field(default_factory=list)
    pagination: FacultyDirectoryListPagination


class FacultyDirectoryDetailResponse(BaseModel):
    faculty_info: FacultyDirectoryFacultyInfo
    filter_options: FacultyDirectoryFilterOptions
    default_values: FacultyDirectoryDefaultValues
    respondent_count: int = 0
    rating_legend: list[FacultyDirectoryRatingLegendItem] = Field(default_factory=list)
    report: FacultyTemplateDetailResponse


class FacultyDirectoryGenerateReportContextRequest(BaseModel):
    scope_id: int | None = Field(default=None, ge=1)
    scope_level: Literal['period', 'semester', 'academic_year'] | None = None
    academic_year_id: int | None = Field(default=None, ge=1)
    semester_id: int | None = Field(default=None, ge=1)
    period_id: int | None = Field(default=None, ge=1)
    evaluation_source: AnalysisResultEvaluatorSource = AnalysisResultEvaluatorSource.COMBINED
    subject_id: int | None = Field(default=None, ge=1)

    model_config = ConfigDict(use_enum_values=True)


class FacultyDirectoryGenerateReportContextResponse(BaseModel):
    report_context_token: str
    redirect_url_to_reports_center_step_3: str


class FacultyDirectoryResolvedReportContext(BaseModel):
    report_type: str = 'summary'
    scope: str = 'self'
    scope_id: int | None = None
    scope_level: Literal['period', 'semester', 'academic_year'] | None = None
    scope_label: str | None = None
    academic_year: str
    semester: str
    period: str
    evaluation_source: str
    subject: str | None = None
    department_name: str | None = None
    faculty_id: str
    faculty_name: str
    origin: str = 'faculty_directory'
