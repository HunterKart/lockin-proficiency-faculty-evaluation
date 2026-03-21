from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel


class PeriodTemplateAssignment(BaseModel):
    role: str
    template_id: int
    template_name: str | None = None
    intended_evaluator: str | None = None
    state: str
    warnings: list[str] | None = None


class PeriodSummarySnapshot(BaseModel):
    term_label: str
    modality_label: str
    assessment_period: str
    start_at: datetime
    end_at: datetime
    assignments: list[PeriodTemplateAssignment]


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


class PeriodPaginationMeta(BaseModel):
    page: int
    page_size: int
    total_items: int
    total_pages: int


class PeriodPage(BaseModel):
    data: list[PeriodSummary]
    pagination: PeriodPaginationMeta


class PeriodMetaResponse(BaseModel):
    min_window_days: int
    max_window_days: int
    max_start_lead_days: int
    allowed_assessment_periods: list[Literal['midterm', 'final']]
    default_notification_enabled: bool
