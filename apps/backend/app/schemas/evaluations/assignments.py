from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.evaluations import IntendedEvaluator, PeriodState
from app.schemas.common import ErrorDetail, ErrorResponse


class AssignmentMetaResponse(BaseModel):
    server_now: datetime
    min_window_days: int
    max_window_days: int
    allowed_assessment_periods: list[Literal['midterm', 'final']]
    min_start_lead_hours: int
    action_lock_minutes: int
    default_start_time: str
    default_end_time: str
    min_end_offset_days: int
    default_notification_enabled: bool
    template_availability: AssignmentTemplateAvailabilitySummary


class AssignmentTemplateAvailabilitySummary(BaseModel):
    has_any_eligible_templates: bool
    has_shared_templates: bool
    has_separate_templates: bool
    shared_count: int
    student_count: int
    department_head_count: int


class AssignmentPagination(BaseModel):
    page: int
    page_size: int
    total_items: int
    total_pages: int


class AssignmentListSummary(BaseModel):
    total: int
    scheduled: int
    active: int
    ended: int
    archived: int


class AssignmentTemplateRead(BaseModel):
    template_id: int
    template_name: str
    intended_evaluator: IntendedEvaluator
    template_version_id: int
    template_version_number: int

    model_config = ConfigDict(use_enum_values=True, from_attributes=True)


class AssignmentSharedTemplateSetupRead(BaseModel):
    mode: Literal['shared']
    shared_template: AssignmentTemplateRead


class AssignmentSeparateTemplateSetupRead(BaseModel):
    mode: Literal['separate']
    student_template: AssignmentTemplateRead
    department_head_template: AssignmentTemplateRead


AssignmentTemplateSetupRead = Annotated[
    AssignmentSharedTemplateSetupRead | AssignmentSeparateTemplateSetupRead,
    Field(discriminator='mode'),
]


class AssignmentAuditEvent(BaseModel):
    id: int
    action: Literal[
        'EVALUATION_ASSIGNMENT_CREATED',
        'EVALUATION_ASSIGNMENT_UPDATED',
        'EVALUATION_ASSIGNMENT_ARCHIVED',
        'EVALUATION_ASSIGNMENT_RESTORED',
    ]
    label: str
    actor_name: str | None = None
    happened_at: datetime
    details: dict[str, Any] | None = None


class AssignmentSummary(BaseModel):
    id: int
    school_year_id: int
    school_year_label: str
    term_id: int
    semester: str
    modality_id: int
    modality_label: str
    assessment_period: Literal['midterm', 'final']
    state: PeriodState
    notification_enabled: bool
    version: int
    start_at: datetime
    end_at: datetime
    template_setup: AssignmentTemplateSetupRead

    model_config = ConfigDict(use_enum_values=True, from_attributes=True)


class AssignmentDetail(AssignmentSummary):
    created_at: datetime
    updated_at: datetime
    can_edit: bool
    can_archive: bool
    can_restore: bool
    audit_events: list[AssignmentAuditEvent]


class AssignmentSharedTemplateSetupWrite(BaseModel):
    mode: Literal['shared']
    shared_template_id: int = Field(..., ge=1)


class AssignmentSeparateTemplateSetupWrite(BaseModel):
    mode: Literal['separate']
    student_template_id: int = Field(..., ge=1)
    department_head_template_id: int = Field(..., ge=1)


AssignmentTemplateSetupWrite = Annotated[
    AssignmentSharedTemplateSetupWrite | AssignmentSeparateTemplateSetupWrite,
    Field(discriminator='mode'),
]


class AssignmentWriteBaseRequest(BaseModel):
    school_year_id: int
    term_id: int
    modality_id: int
    assessment_period: Literal['midterm', 'final']
    start_at: datetime
    end_at: datetime
    template_setup: AssignmentTemplateSetupWrite
    notification_enabled: bool


class AssignmentCreateRequest(AssignmentWriteBaseRequest):
    confirmation_phrase: Literal['SCHEDULE']


class AssignmentValidateRequest(AssignmentWriteBaseRequest):
    pass


class AssignmentReplaceRequest(AssignmentWriteBaseRequest):
    version: int


class AssignmentBatchWindow(BaseModel):
    assessment_period: Literal['midterm', 'final']
    start_at: datetime
    end_at: datetime


class AssignmentBatchCreateRequest(BaseModel):
    school_year_id: int
    term_id: int
    modality_id: int
    template_setup: AssignmentTemplateSetupWrite
    notification_enabled: bool
    windows: list[AssignmentBatchWindow] = Field(min_length=2)
    confirmation_phrase: Literal['SCHEDULE']


class AssignmentPage(BaseModel):
    data: list[AssignmentSummary]
    pagination: AssignmentPagination
    summary: AssignmentListSummary


class AssignmentBatchCreateResponse(BaseModel):
    data: list[AssignmentSummary]


class AssignmentBatchWindowError(BaseModel):
    window_index: int = Field(..., ge=0)
    field: str | None = None
    code: str
    message: str


class AssignmentBatchValidationErrorMeta(BaseModel):
    window_errors: list[AssignmentBatchWindowError] = Field(min_length=1)


class AssignmentBatchValidationErrorDetail(ErrorDetail):
    code: Literal['ASSIGNMENT_BATCH_VALIDATION_FAILED']
    meta: AssignmentBatchValidationErrorMeta


class AssignmentBatchValidationErrorResponse(ErrorResponse):
    error: AssignmentBatchValidationErrorDetail


class VersionedActionRequest(BaseModel):
    version: int


class AssignmentArchiveRequest(VersionedActionRequest):
    confirmation_phrase: str


class TemplateUsageFilterContext(BaseModel):
    template_id: int


class TemplateUsagePeriod(BaseModel):
    period_id: int
    school_year_label: str
    semester: str
    modality_label: str
    assessment_period: Literal['midterm', 'final']
    state: PeriodState
    start_at: datetime
    end_at: datetime

    model_config = ConfigDict(use_enum_values=True, from_attributes=True)


class TemplateUsageResponse(BaseModel):
    template_id: int
    scheduled_count: int
    active_count: int
    periods: list[TemplateUsagePeriod]
    filter_context: TemplateUsageFilterContext


class PeriodTemplateAssignment(BaseModel):
    role: str
    template_id: int
    template_name: str | None = None
    intended_evaluator: str | None = None
    state: str
    warnings: list[str] | None = None


class PeriodSummarySnapshot(BaseModel):
    term_label: str | None = None
    modality_label: str | None = None
    assessment_period: str
    assessment_period_label: str | None = None
    start_at: datetime
    end_at: datetime
    assignments: list[PeriodTemplateAssignment] = Field(default_factory=list)
    school_year_label: str | None = None
    semester: str | None = None
    notification_enabled: bool | None = None
    template_mode: Literal['shared', 'separate'] | None = None
    template_setup: AssignmentTemplateSetupRead | dict[str, Any] | None = None


class PeriodSummary(BaseModel):
    id: int
    term_id: int
    term_label: str
    modality_id: int
    modality_label: str
    assessment_period: str
    state: Literal['scheduled', 'active', 'ended', 'archived']
    start_at: datetime
    end_at: datetime
    template_assignments: list[PeriodTemplateAssignment]
    summary_snapshot: PeriodSummarySnapshot | dict[str, Any] | None = None
    school_year_id: int | None = None
    school_year_label: str | None = None
    semester: str | None = None
    notification_enabled: bool | None = None
    version: int | None = None
    template_setup: AssignmentTemplateSetupRead | dict[str, Any] | None = None


PeriodPaginationMeta = AssignmentPagination


class PeriodPage(BaseModel):
    data: list[PeriodSummary]
    pagination: PeriodPaginationMeta


PeriodMetaResponse = AssignmentMetaResponse


__all__ = [
    'AssignmentArchiveRequest',
    'AssignmentAuditEvent',
    'AssignmentBatchCreateRequest',
    'AssignmentBatchCreateResponse',
    'AssignmentBatchValidationErrorDetail',
    'AssignmentBatchValidationErrorMeta',
    'AssignmentBatchValidationErrorResponse',
    'AssignmentBatchWindow',
    'AssignmentBatchWindowError',
    'AssignmentCreateRequest',
    'AssignmentDetail',
    'AssignmentMetaResponse',
    'AssignmentPage',
    'AssignmentPagination',
    'AssignmentReplaceRequest',
    'AssignmentSeparateTemplateSetupRead',
    'AssignmentSeparateTemplateSetupWrite',
    'AssignmentSharedTemplateSetupRead',
    'AssignmentSharedTemplateSetupWrite',
    'AssignmentSummary',
    'AssignmentTemplateRead',
    'AssignmentTemplateSetupRead',
    'AssignmentTemplateSetupWrite',
    'AssignmentValidateRequest',
    'AssignmentWriteBaseRequest',
    'PeriodMetaResponse',
    'PeriodPage',
    'PeriodPaginationMeta',
    'PeriodSummary',
    'PeriodSummarySnapshot',
    'PeriodTemplateAssignment',
    'TemplateUsageFilterContext',
    'TemplateUsagePeriod',
    'TemplateUsageResponse',
    'VersionedActionRequest',
]
