from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict

from app.models.evaluations import TemplateMode
from app.models.evaluations_analysis import (
    AnalysisRunStatus,
    AnalysisScoreComposition,
    AnalysisTimeframeSourceKind,
)


class AnalysisRunPagination(BaseModel):
    page: int
    page_size: int
    total_items: int
    total_pages: int


class AnalysisRunListItem(BaseModel):
    id: int
    timeframe_id: int
    period_id: int | None = None
    source_kind: AnalysisTimeframeSourceKind
    archive_id: int | None = None
    period_label: str
    school_year_label: str
    semester: str
    assessment_period: str | None = None
    status: AnalysisRunStatus
    triggered_at: datetime
    completed_at: datetime | None = None
    form_config_type: TemplateMode | None = None
    score_composition: AnalysisScoreComposition | None = None
    submission_count: int
    qualitative_response_count: int
    can_rerun: bool
    requires_explicit_escalation: bool

    model_config = ConfigDict(use_enum_values=True)


class AnalysisRunFilterOptions(BaseModel):
    school_year_labels: list[str]
    semesters: list[str]


class AnalysisRunPage(BaseModel):
    data: list[AnalysisRunListItem]
    pagination: AnalysisRunPagination
    filters: AnalysisRunFilterOptions


class AnalysisRunBatchSummary(BaseModel):
    total: int
    pending: int
    in_progress: int
    completed: int
    skipped: int
    failed: int


class AnalysisRunFallbackSummary(BaseModel):
    response_gemini_count: int
    response_primary_fallback_count: int
    keyphrase_gemini_count: int
    keyphrase_primary_fallback_count: int
    total_fallback_count: int


class AnalysisRunDetail(AnalysisRunListItem):
    no_responses: bool
    has_incomplete_results_warning: bool
    batch_summary: AnalysisRunBatchSummary
    fallback_summary: AnalysisRunFallbackSummary
    error_count: int
    error_summary: list[dict[str, Any]]


class AnalysisRunActionResponse(BaseModel):
    run: AnalysisRunDetail
