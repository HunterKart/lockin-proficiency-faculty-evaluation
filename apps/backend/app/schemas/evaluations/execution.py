from __future__ import annotations

from datetime import datetime, time
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.evaluations import IntendedEvaluator, TaskStatus


class EvaluationFacultyContext(BaseModel):
    id: int
    display_name: str
    department_id: int | None = None
    department_name: str | None = None


class EvaluationSubjectContext(BaseModel):
    id: int
    subject_name_abbreviated: str
    subject_full_name: str | None = None


class EvaluationSubjectOfferingContext(BaseModel):
    id: int
    edp_code: str | None = None
    subject_type: str | None = None
    start_time: time | None = None
    end_time: time | None = None
    days: str | None = None
    room: str | None = None


class EvaluationPeriodContext(BaseModel):
    id: int
    term_id: int
    semester: str
    school_year_label: str | None = None
    modality_id: int
    modality_label: str | None = None
    assessment_period: Literal['midterm', 'final']
    start_at: datetime
    end_at: datetime
    due_at: datetime


class EvaluationQuestionSnapshot(BaseModel):
    id: int
    criterion_id: int | None = None
    criterion_title: str | None = None
    type: Literal['likert', 'open_ended']
    prompt: str
    placeholder: str | None = None
    is_required: bool
    order_index: int


class EvaluationTemplateSnapshot(BaseModel):
    template_id: int
    template_version_id: int
    template_name: str
    intended_evaluator: str
    likert_scale: str
    questions: list[EvaluationQuestionSnapshot]


class EvaluationDraftResponseInput(BaseModel):
    question_id: int = Field(..., ge=1)
    likert_value: int | None = None
    text_value: str | None = None


class EvaluationDraftState(BaseModel):
    task_id: int
    responses: list[EvaluationDraftResponseInput]
    progress_pct: int
    started_at: datetime | None = None
    draft_saved_at: datetime


class EvaluationPendingListItem(BaseModel):
    evaluation_id: int
    role: IntendedEvaluator
    status: TaskStatus
    faculty: EvaluationFacultyContext
    period: EvaluationPeriodContext
    subject: EvaluationSubjectContext | None = None
    subject_offering: EvaluationSubjectOfferingContext | None = None
    progress_pct: int
    draft_saved_at: datetime | None = None

    model_config = ConfigDict(use_enum_values=True)


class EvaluationPendingListResult(BaseModel):
    pagination: EvaluationPagination
    items: list[EvaluationPendingListItem]


class EvaluationOverviewPeriod(BaseModel):
    period_id: int
    school_year_label: str | None = None
    semester: str
    assessment_period: Literal['midterm', 'final']
    modality_label: str | None = None
    template_mode: Literal['shared', 'separate']
    start_at: datetime
    end_at: datetime
    state: Literal['scheduled', 'active', 'ended', 'archived']


class EvaluationExecutionOverviewResult(BaseModel):
    role: IntendedEvaluator
    active_periods: list[EvaluationOverviewPeriod]
    recently_ended_period: EvaluationOverviewPeriod | None = None
    upcoming_periods: list[EvaluationOverviewPeriod]

    model_config = ConfigDict(use_enum_values=True)


class EvaluationPendingDetail(EvaluationPendingListItem):
    template: EvaluationTemplateSnapshot
    draft: EvaluationDraftState | None = None
    can_submit: bool


class EvaluationDraftUpsertRequest(BaseModel):
    started_at: datetime | None = None
    responses: list[EvaluationDraftResponseInput]
    progress_pct: int | None = Field(default=None, ge=0, le=100)


class EvaluationDraftDiscardResult(BaseModel):
    task_id: int
    discarded: bool


class EvaluationSubmitRequest(BaseModel):
    started_at: datetime | None = None
    responses: list[EvaluationDraftResponseInput]
    acknowledged_warning_codes: list[str] | None = None


class EvaluationSubmissionItemRead(BaseModel):
    question_id: int | None = None
    question_prompt: str
    criterion_title: str | None = None
    response_type: Literal['likert', 'open_ended']
    likert_value: int | None = None
    text_value: str | None = None


class EvaluationQuestionIssue(BaseModel):
    code: Literal[
        'meaningful_feedback_required',
        'invalid_text_detected',
        'avoid_symbols_only',
        'inappropriate_language_warning',
        'generic_response_warning',
    ]
    message: str
    severity: Literal['warn', 'block']
    rule_code: str


class EvaluationTriggeredRule(BaseModel):
    code: str
    scope: Literal['submission', 'response']
    action: Literal['warn', 'block', 'log']
    score: int = Field(..., ge=0)
    override: bool = False
    question_id: int | None = Field(default=None, ge=1)
    message: str
    acknowledgement_code: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class EvaluationValidationSummary(BaseModel):
    version: Literal[2] = 2
    outcome: Literal['allow', 'warn', 'block']
    total_score: int = Field(..., ge=0)
    submission_flags: list[str] = Field(default_factory=list)
    triggered_rules: list[EvaluationTriggeredRule] = Field(default_factory=list)
    question_issues: dict[int, list[EvaluationQuestionIssue]] = Field(default_factory=dict)
    validated_at: datetime


class EvaluationSubmittedResult(BaseModel):
    outcome: Literal['submitted']
    submission_id: int
    evaluation_id: int
    submitted_at: datetime
    status: Literal['submitted']
    validation: EvaluationValidationSummary


class EvaluationSubmitWarnResult(BaseModel):
    outcome: Literal['warn']
    evaluation_id: int
    confirmation_required: Literal[True]
    validation: EvaluationValidationSummary


class EvaluationSubmitBlockResult(BaseModel):
    outcome: Literal['block']
    evaluation_id: int
    confirmation_required: Literal[False]
    validation: EvaluationValidationSummary


EvaluationSubmitResult = Annotated[
    EvaluationSubmittedResult | EvaluationSubmitWarnResult | EvaluationSubmitBlockResult,
    Field(discriminator='outcome'),
]


class EvaluationHistoryListItem(BaseModel):
    submission_id: int
    evaluation_id: int
    role: IntendedEvaluator
    faculty: EvaluationFacultyContext
    period: EvaluationPeriodContext
    subject: EvaluationSubjectContext | None = None
    subject_offering: EvaluationSubjectOfferingContext | None = None
    submitted_at: datetime

    model_config = ConfigDict(use_enum_values=True)


class EvaluationHistoryFilterOptions(BaseModel):
    school_year_labels: list[str] = Field(default_factory=list)
    semesters: list[str] = Field(default_factory=list)
    assessment_periods: list[Literal['midterm', 'final']] = Field(default_factory=list)


class EvaluationHistoryListResult(BaseModel):
    pagination: EvaluationPagination
    filters: EvaluationHistoryFilterOptions
    items: list[EvaluationHistoryListItem]


class EvaluationPagination(BaseModel):
    page: int
    page_size: int
    total_items: int
    total_pages: int


class EvaluationHistoryDetail(EvaluationHistoryListItem):
    template: EvaluationTemplateSnapshot
    items_detail: list[EvaluationSubmissionItemRead]


__all__ = [
    'EvaluationDraftDiscardResult',
    'EvaluationDraftResponseInput',
    'EvaluationDraftState',
    'EvaluationDraftUpsertRequest',
    'EvaluationExecutionOverviewResult',
    'EvaluationFacultyContext',
    'EvaluationHistoryDetail',
    'EvaluationHistoryListItem',
    'EvaluationHistoryListResult',
    'EvaluationOverviewPeriod',
    'EvaluationPendingDetail',
    'EvaluationPendingListItem',
    'EvaluationPendingListResult',
    'EvaluationPagination',
    'EvaluationPeriodContext',
    'EvaluationQuestionSnapshot',
    'EvaluationSubjectContext',
    'EvaluationSubjectOfferingContext',
    'EvaluationSubmissionItemRead',
    'EvaluationSubmitRequest',
    'EvaluationSubmitResult',
    'EvaluationSubmitBlockResult',
    'EvaluationSubmitWarnResult',
    'EvaluationSubmittedResult',
    'EvaluationQuestionIssue',
    'EvaluationTriggeredRule',
    'EvaluationValidationSummary',
    'EvaluationTemplateSnapshot',
]
