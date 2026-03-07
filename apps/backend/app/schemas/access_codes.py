from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import ConfigDict, Field, model_validator

from app.schemas.common import CamelCaseModel

RoleName = Literal['student', 'faculty', 'department_head']
AccessCodeStatus = Literal['active', 'used', 'expired', 'revoked']
AccessCodeTab = Literal['operational', 'active', 'closed', 'archived']
AccessCodeAuditActorType = Literal['system', 'admin', 'user']
AccessCodeAuditAction = Literal[
    'ACCESS_CODE_CREATED',
    'ACCESS_CODE_UPDATED',
    'ACCESS_CODE_REVOKED',
    'ACCESS_CODE_ARCHIVED',
    'ACCESS_CODE_RESTORED',
    'ACCESS_CODE_REACTIVATED',
    'ACCESS_CODE_DELETED',
    'ACCESS_CODE_REDEEMED',
    'ACCESS_CODE_MAX_USAGE_REACHED',
    'ACCESS_CODE_EXPIRED',
]


class UserSummary(CamelCaseModel):
    id: int
    full_name: str = Field(..., min_length=1, max_length=200)


class AccessCodeSummary(CamelCaseModel):
    total_generated: int = Field(..., ge=0)
    active: int = Field(..., ge=0)
    used: int = Field(..., ge=0)
    expired: int = Field(..., ge=0)
    revoked: int = Field(..., ge=0)


class PaginationMeta(CamelCaseModel):
    page: int = Field(..., ge=1)
    page_size: int = Field(..., ge=1)
    total_items: int = Field(..., ge=0)
    total_pages: int = Field(..., ge=0)


class AccessCodeListItem(CamelCaseModel):
    id: int
    code: str
    role: RoleName
    status: AccessCodeStatus
    uses_current: int = Field(..., ge=0)
    uses_limit: int | None = Field(default=None, ge=1)
    expires_at: datetime | None = None
    created_at: datetime
    updated_at: datetime | None = None
    archived_at: datetime | None = None
    restore_until: datetime | None = None
    version: int = Field(..., ge=1)


class AccessCodeListResponse(CamelCaseModel):
    summary: AccessCodeSummary
    data: list[AccessCodeListItem]
    pagination: PaginationMeta


class AccessCodeDetail(AccessCodeListItem):
    created_by: UserSummary | None = None
    updated_by: UserSummary | None = None


class AccessCodeCreateRequest(CamelCaseModel):
    model_config = ConfigDict(extra='forbid')

    role: RoleName
    uses_limit: int | None = Field(..., ge=1)
    expires_at: datetime | None


class AccessCodePreviewRequest(CamelCaseModel):
    model_config = ConfigDict(extra='forbid')

    role: RoleName
    uses_limit: int | None = Field(..., ge=1)
    expires_at: datetime | None


class AccessCodePreviewResponse(CamelCaseModel):
    reservation_id: str = Field(..., min_length=1, max_length=255)
    code: str
    role: RoleName
    uses_limit: int | None = Field(default=None, ge=1)
    expires_at: datetime | None = None
    expires_in_seconds: int = Field(..., ge=1)


class AccessCodeConfirmRequest(CamelCaseModel):
    model_config = ConfigDict(extra='forbid')

    reservation_id: str = Field(..., min_length=1, max_length=255)


class AccessCodeUpdateRequest(CamelCaseModel):
    model_config = ConfigDict(extra='forbid')

    version: int = Field(..., ge=1)
    uses_limit: int | None = Field(default=None, ge=1)
    expires_at: datetime | None = None

    @model_validator(mode='after')
    def validate_changes_present(self) -> AccessCodeUpdateRequest:
        if 'uses_limit' not in self.model_fields_set and 'expires_at' not in self.model_fields_set:
            raise ValueError('At least one field must be provided for update.')
        return self


class AccessCodeRevokeRequest(CamelCaseModel):
    model_config = ConfigDict(extra='forbid')

    version: int = Field(..., ge=1)
    confirmation_phrase: str = Field(..., min_length=1, max_length=200)


class AccessCodeArchiveRequest(CamelCaseModel):
    model_config = ConfigDict(extra='forbid')

    version: int = Field(..., ge=1)
    confirmation_phrase: str = Field(..., min_length=1, max_length=200)


class AccessCodeRestoreRequest(CamelCaseModel):
    model_config = ConfigDict(extra='forbid')

    version: int = Field(..., ge=1)


class AccessCodeReactivateRequest(CamelCaseModel):
    model_config = ConfigDict(extra='forbid')

    version: int = Field(..., ge=1)


class AccessCodeAuditLogEntry(CamelCaseModel):
    id: int
    action: AccessCodeAuditAction
    title: str
    description: str
    timestamp: datetime
    actor_type: AccessCodeAuditActorType
    actor_user: UserSummary | None = None


class AccessCodeAuditLogResponse(CamelCaseModel):
    data: list[AccessCodeAuditLogEntry]
    pagination: PaginationMeta
