from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.evaluations import AssignmentState, IntendedEvaluator, PeriodState


class TemplateAssignmentInput(BaseModel):
    role: IntendedEvaluator
    template_id: int
    force_mismatch: bool = False


class PeriodCreateRequest(BaseModel):
    term_id: int
    modality_id: int
    assessment_period: Literal['prelim', 'midterm', 'final', 'custom']
    start_at: datetime
    end_at: datetime
    template_assignments: list[TemplateAssignmentInput] = Field(min_length=1)
    allow_cross_role_templates: bool = False


class PeriodUpdateRequest(BaseModel):
    start_at: datetime | None = None
    end_at: datetime | None = None
    term_id: int | None = None
    modality_id: int | None = None
    template_assignments: list[TemplateAssignmentInput] | None = None
    unassign_templates: list[IntendedEvaluator] | None = None


class PeriodTemplateAssignmentRead(BaseModel):
    role: IntendedEvaluator
    template_id: int | None
    template_name: str | None = None
    intended_evaluator: IntendedEvaluator | None = None
    state: AssignmentState
    warnings: list[str] = Field(default_factory=list)

    model_config = ConfigDict(use_enum_values=True)


class PeriodSummarySnapshot(BaseModel):
    term_label: str
    modality_label: str
    assessment_period: str
    start_at: datetime
    end_at: datetime
    assignments: list[PeriodTemplateAssignmentRead]


class PeriodSummary(BaseModel):
    id: int
    term_id: int
    term_label: str
    modality_id: int
    modality_label: str
    assessment_period: str
    state: PeriodState
    start_at: datetime
    end_at: datetime
    template_assignments: list[PeriodTemplateAssignmentRead]
    summary_snapshot: PeriodSummarySnapshot | None = None

    model_config = ConfigDict(use_enum_values=True)


class PeriodEvaluatorCounts(BaseModel):
    students: int = 0
    department_heads: int = 0


class PeriodUsageMetrics(BaseModel):
    pending_tasks: int = 0
    submitted: int = 0


class PeriodRead(PeriodSummary):
    evaluator_counts: PeriodEvaluatorCounts | None = None
    usage_metrics: PeriodUsageMetrics | None = None


class PaginationMeta(BaseModel):
    page: int
    page_size: int
    total_items: int
    total_pages: int


class PeriodPage(BaseModel):
    data: list[PeriodSummary]
    pagination: PaginationMeta


class PeriodWindowMeta(BaseModel):
    min_window_days: int
    max_window_days: int
    max_start_lead_days: int


class TemplateUsagePeriod(BaseModel):
    period_id: int
    term_label: str
    modality_label: str
    modality_id: int
    assessment_period: str
    state: PeriodState
    evaluator_role: IntendedEvaluator
    start_at: datetime
    end_at: datetime

    model_config = ConfigDict(use_enum_values=True)


class TemplateUsage(BaseModel):
    template_id: int
    active_count: int
    scheduled_count: int
    periods: list[TemplateUsagePeriod]
