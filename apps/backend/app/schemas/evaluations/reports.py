from __future__ import annotations

from enum import Enum

from pydantic import BaseModel, Field

from app.schemas.evaluations.analysis_results import (
    AnalysisResultEmptyState,
    AnalysisResultEvaluatorSourceState,
    AnalysisResultPeriodMetadata,
    AnalysisResultWarningState,
    AnalysisTemplateDetailCollections,
    AnalysisTemplateDetailSummary,
)


class ReportScope(str, Enum):
    SELF = 'self'
    DEPARTMENT = 'department'
    UNIVERSITY = 'university'


class ReportType(str, Enum):
    SUMMARY = 'summary'
    DATA_EXPORT = 'data_export'


class ReportEvaluationSource(str, Enum):
    COMBINED = 'combined'
    STUDENTS = 'students'
    DEPARTMENT_HEAD = 'department_head'


class ReportSemester(str, Enum):
    FIRST = 'first-semester'
    SECOND = 'second-semester'
    SUMMER = 'summer'


class ReportAssessmentPeriod(str, Enum):
    MIDTERM = 'midterm'
    FINAL = 'final'


class ReportOption(BaseModel):
    value: str
    label: str
    available: bool = True
    disabled_reason: str | None = None


class ReportTimeframeMap(BaseModel):
    academic_years: list[ReportOption] = Field(default_factory=list)
    semesters: dict[str, list[ReportOption]] = Field(default_factory=dict)
    periods: dict[str, dict[str, list[ReportOption]]] = Field(default_factory=dict)


class ReportAvailableSourcesResponse(BaseModel):
    combined: bool
    students: bool
    department_head: bool


class ReportSubjectOption(BaseModel):
    value: str
    label: str
    code: str | None = None
    name: str | None = None


class ReportAvailableSubjectsResponse(BaseModel):
    subjects: list[ReportSubjectOption] = Field(default_factory=list)


class ReportDepartmentOption(BaseModel):
    value: str
    label: str
    available: bool = True
    disabled_reason: str | None = None


class ReportAvailableDepartmentsResponse(BaseModel):
    departments: list[ReportDepartmentOption] = Field(default_factory=list)


class ReportGenerateRequest(BaseModel):
    report_type: ReportType
    scope: ReportScope
    academic_year: str = Field(min_length=1)
    semester: ReportSemester | None = None
    period: ReportAssessmentPeriod | None = None
    source: ReportEvaluationSource
    department_id: int | None = Field(default=None, ge=1)
    all_departments: bool = False
    faculty_user_id: int | None = Field(default=None, ge=1)
    subjects: list[str] = Field(default_factory=list)
    include_open_ended: bool = False


class ReportSummaryPreviewRequest(BaseModel):
    scope: ReportScope
    academic_year: str = Field(min_length=1)
    semester: ReportSemester | None = None
    period: ReportAssessmentPeriod | None = None
    source: ReportEvaluationSource
    department_id: int | None = Field(default=None, ge=1)
    all_departments: bool = False
    faculty_user_id: int | None = Field(default=None, ge=1)
    subjects: list[str] = Field(default_factory=list)


class ReportRatingLegendItem(BaseModel):
    label: str
    range: str
    tone: str = 'primary'


class ReportSummaryPreviewIdentity(BaseModel):
    label: str
    value: str
    subtext: str | None = None


class ReportSummaryPreviewTemplateDetail(BaseModel):
    period: AnalysisResultPeriodMetadata
    evaluator_source: AnalysisResultEvaluatorSourceState
    incomplete_result_warning: AnalysisResultWarningState
    empty_state: AnalysisResultEmptyState
    summary: AnalysisTemplateDetailSummary
    collections: AnalysisTemplateDetailCollections
    selected_subject_id: int | None = None


class ReportSummaryPreviewPeriod(BaseModel):
    timeframe_id: int
    period_id: int | None = None
    title: str
    template_detail: ReportSummaryPreviewTemplateDetail


class ReportSummaryPreviewResponse(BaseModel):
    university_name: str
    report_title: str
    identity: ReportSummaryPreviewIdentity
    legend: list[ReportRatingLegendItem] = Field(default_factory=list)
    periods: list[ReportSummaryPreviewPeriod] = Field(default_factory=list)
