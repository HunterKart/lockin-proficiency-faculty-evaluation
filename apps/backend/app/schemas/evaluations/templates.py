from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.evaluations import IntendedEvaluator, LikertScale, QuestionType, TemplateStatus


class TemplateImportPreviewData(BaseModel):
    criteria: list[TemplateCriterionInput] = Field(default_factory=list)
    questions: list[TemplateQuestionInput] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    structural_warnings: list[str] = Field(default_factory=list)
    suggested_name: str | None = None
    detected_intended_evaluator: IntendedEvaluator | None = None
    detected_likert_scale: LikertScale | None = None

    model_config = ConfigDict(arbitrary_types_allowed=True)


class TemplateImportPreviewResponse(BaseModel):
    data: TemplateImportPreviewData


class TemplateImportMetadata(BaseModel):
    suggested_name: str | None = None
    detected_intended_evaluator: IntendedEvaluator | None = None
    detected_likert_scale: LikertScale | None = None
    warnings: list[str] = Field(default_factory=list)


class TemplateImportMetadataResponse(BaseModel):
    data: TemplateImportMetadata


class TemplateNameCheckResponse(BaseModel):
    available: bool


class TemplateImportConfirmRequest(BaseModel):
    """Payload used to confirm an imported template."""

    name: str
    intended_evaluator: IntendedEvaluator
    likert_scale: LikertScale
    criteria: list[TemplateCriterionInput]
    questions: list[TemplateQuestionInput]
    intent: Literal['activate', 'save_draft'] = 'activate'
    source: Literal['import'] = 'import'


class TemplateCriterionInput(BaseModel):
    id: int | None = None
    title: str
    description: str | None = None
    weight_pct: float
    order_index: int = Field(ge=0)


class TemplateQuestionInput(BaseModel):
    id: int | None = None
    criterion_id: int | None = None
    type: QuestionType
    prompt: str
    placeholder: str | None = None
    is_required: bool = True
    order_index: int = Field(ge=0)


class TemplateMutationBase(BaseModel):
    name: str
    intended_evaluator: IntendedEvaluator
    likert_scale: LikertScale
    criteria: list[TemplateCriterionInput]
    questions: list[TemplateQuestionInput]
    intent: Literal['activate', 'save_draft'] = 'activate'


class TemplateCreateRequest(TemplateMutationBase):
    pass


class TemplateAssignmentCascadeTarget(BaseModel):
    period_id: int = Field(..., ge=1)
    version: int = Field(..., ge=1)


class TemplateAssignmentCascadeRequest(BaseModel):
    mode: Literal['keep_existing', 'cascade_selected'] = 'keep_existing'
    period_targets: list[TemplateAssignmentCascadeTarget] | None = None


class TemplateUpdateRequest(TemplateMutationBase):
    version: int
    assignment_cascade: TemplateAssignmentCascadeRequest | None = None


class TemplateArchiveRequest(BaseModel):
    confirmation_phrase: str = Field(..., max_length=255)


class TemplatesBatchArchiveRequest(BaseModel):
    template_ids: list[int] = Field(min_length=1)
    confirmation_phrase: str = Field(..., max_length=255)


class TemplatesBatchActionFailure(BaseModel):
    id: int
    reason: str


class TemplatesBatchArchiveResponse(BaseModel):
    archived: list[int] = Field(default_factory=list)
    failed: list[TemplatesBatchActionFailure] = Field(default_factory=list)


class TemplatesBatchUnarchiveRequest(BaseModel):
    template_ids: list[int] = Field(min_length=1)


class TemplatesBatchUnarchiveResponse(BaseModel):
    unarchived: list[int] = Field(default_factory=list)
    failed: list[TemplatesBatchActionFailure] = Field(default_factory=list)


class TemplatesBatchExportRequest(BaseModel):
    template_ids: list[int] = Field(min_length=1)
    format: Literal['csv', 'xlsx', 'docx', 'pdf'] = 'xlsx'


class TemplatesBatchArchivePhraseRequest(BaseModel):
    template_ids: list[int] = Field(min_length=1)


class TemplatesBatchArchivePhraseResponse(BaseModel):
    phrase: str


class TemplateCriterionRead(BaseModel):
    id: int
    order_index: int
    title: str
    description: str | None = None
    weight_pct: float

    model_config = ConfigDict(from_attributes=True)


class TemplateQuestionRead(BaseModel):
    id: int
    criterion_id: int | None = None
    type: QuestionType
    prompt: str
    placeholder: str | None = None
    is_required: bool
    order_index: int

    model_config = ConfigDict(use_enum_values=True, from_attributes=True)


class TemplateAssignedCounts(BaseModel):
    active: int = 0
    scheduled: int = 0


class TemplateSummary(BaseModel):
    id: int
    code: str
    name: str
    intended_evaluator: IntendedEvaluator
    status: TemplateStatus
    likert_scale: LikertScale
    version: int
    created_at: datetime
    updated_at: datetime
    assigned_counts: TemplateAssignedCounts | None = None
    can_edit: bool = True
    can_archive: bool = True
    edit_lock_message: str | None = None
    archive_lock_message: str | None = None

    model_config = ConfigDict(use_enum_values=True, from_attributes=True)


class TemplateRead(TemplateSummary):
    criteria: list[TemplateCriterionRead]
    questions: list[TemplateQuestionRead]
    activation_ready: bool = True
    activation_blockers: list[str] = Field(default_factory=list)


class PaginationMeta(BaseModel):
    page: int
    page_size: int
    total_items: int
    total_pages: int


class TemplateListSummary(BaseModel):
    total: int
    draft: int
    active: int
    assigned: int
    archived: int


class TemplatePage(BaseModel):
    data: list[TemplateSummary]
    pagination: PaginationMeta
    summary: TemplateListSummary
