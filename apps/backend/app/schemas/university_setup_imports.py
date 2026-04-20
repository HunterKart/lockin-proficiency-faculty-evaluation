from __future__ import annotations

from typing import Any, Literal

from pydantic import Field

from app.schemas.common import CamelCaseModel

UniversitySetupImportStatusLiteral = Literal[
    'analysis_queued',
    'analyzing',
    'ready_for_apply',
    'analysis_failed',
    'apply_queued',
    'applying',
    'apply_failed',
    'completed',
    'expired',
]


class UniversitySetupImportPagination(CamelCaseModel):
    page: int = Field(..., ge=1)
    page_size: int = Field(..., ge=1, alias='pageSize')
    total_items: int = Field(..., ge=0, alias='totalItems')
    total_pages: int = Field(..., ge=1, alias='totalPages')


class UniversitySetupImportSessionBase(CamelCaseModel):
    session_id: int = Field(..., ge=1)
    status: UniversitySetupImportStatusLiteral
    source_filename: str
    rows_detected: int = Field(..., ge=0)
    valid_rows: int = Field(..., ge=0)
    warning_count: int = Field(..., ge=0)
    error_count: int = Field(..., ge=0)
    global_errors: list[str] = Field(default_factory=list)
    last_error_code: str | None = None
    last_error_message: str | None = None
    has_staged_rows: bool = False
    created_at: str
    updated_at: str
    completed_at: str | None = None
    expires_at: str


UniversitySetupImportTypeLiteral = Literal[
    'departments_programs',
    'subjects',
    'subject_offerings',
    'enrollments',
    'users',
    'historical_evaluations',
]

UniversitySetupImportOverviewStatusLiteral = Literal[
    'all',
    'in_progress',
    'ready_for_review',
    'failed',
    'completed',
]


class UniversitySetupImportOverviewSummary(CamelCaseModel):
    total_count: int = Field(..., ge=0)
    in_progress_count: int = Field(..., ge=0)
    ready_for_review_count: int = Field(..., ge=0)
    failed_count: int = Field(..., ge=0)
    completed_count: int = Field(..., ge=0)


class UniversitySetupImportOverviewItem(UniversitySetupImportSessionBase):
    import_type: UniversitySetupImportTypeLiteral
    created_by_user_id: int | None = Field(default=None, ge=1)
    created_by_display_name: str | None = None
    result_summary: dict[str, Any] | None = None


class UniversitySetupImportOverviewResponse(CamelCaseModel):
    items: list[UniversitySetupImportOverviewItem] = Field(default_factory=list)
    pagination: UniversitySetupImportPagination
    summary: UniversitySetupImportOverviewSummary


class UniversitySetupImportDiscardResponse(CamelCaseModel):
    session_id: int = Field(..., ge=1)
    discarded: bool = True


class UniversitySetupReadinessStatus(CamelCaseModel):
    view: str
    title: str
    status: Literal['ready', 'blocked', 'recommended']
    action_label: str
    action_view: str
    message: str
    count: int | None = Field(default=None, ge=0)


class UniversitySetupReadinessResponse(CamelCaseModel):
    items: list[UniversitySetupReadinessStatus] = Field(default_factory=list)


__all__ = [
    'UniversitySetupImportOverviewItem',
    'UniversitySetupImportOverviewResponse',
    'UniversitySetupImportOverviewStatusLiteral',
    'UniversitySetupImportOverviewSummary',
    'UniversitySetupImportPagination',
    'UniversitySetupImportDiscardResponse',
    'UniversitySetupReadinessResponse',
    'UniversitySetupReadinessStatus',
    'UniversitySetupImportSessionBase',
    'UniversitySetupImportStatusLiteral',
    'UniversitySetupImportTypeLiteral',
]
