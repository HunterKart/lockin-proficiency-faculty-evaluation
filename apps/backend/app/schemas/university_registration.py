from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import (
    AnyHttpUrl,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    NonNegativeInt,
    field_serializer,
)

from app.models.university import (
    RegistrationClaimStatus,
    RegistrationDecisionOutcome,
    RegistrationRequestStatus,
)

MAX_ATTACHMENTS: int = 5
MAX_ATTACHMENT_SIZE_BYTES: int = 5 * 1024 * 1024
MAX_TOTAL_ATTACHMENT_SIZE_BYTES: int = 15 * 1024 * 1024
ALLOWED_ATTACHMENT_MIME_TYPES: frozenset[str] = frozenset(
    {
        'application/pdf',
        'image/png',
        'image/jpeg',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }
)


class RegistrantDetails(BaseModel):
    first_name: str = Field(..., alias='firstName', max_length=100)
    last_name: str = Field(..., alias='lastName', max_length=100)
    job_title: str = Field(..., alias='jobTitle', max_length=150)
    email: EmailStr
    phone: str | None = Field(None, max_length=30)
    school_id: str | None = Field(None, alias='schoolId', max_length=100)
    username: str | None = Field(None, max_length=50)

    model_config = ConfigDict(
        populate_by_name=True,
        str_strip_whitespace=True,
    )


class UniversityDetails(BaseModel):
    name: str = Field(..., alias='name', max_length=255)
    acronym: str = Field(..., alias='acronym', max_length=30)
    website: AnyHttpUrl
    university_type: str = Field(..., alias='universityType')
    street: str = Field(..., max_length=255)
    city: str = Field(..., max_length=100)
    province: str = Field(..., max_length=100)
    country: str = Field(..., max_length=100)
    postal_code: str | None = Field(None, alias='postalCode', max_length=20)

    model_config = ConfigDict(
        populate_by_name=True,
        str_strip_whitespace=True,
    )


class AttachmentMetadata(BaseModel):
    id: int
    original_filename: str = Field(..., alias='originalFilename')
    mime_type: str = Field(..., alias='mimeType')
    file_size: NonNegativeInt = Field(..., alias='fileSize')
    download_url: str | None = Field(None, alias='downloadUrl')

    model_config = ConfigDict(populate_by_name=True)


class ActorSummary(BaseModel):
    id: int
    full_name: str = Field(..., alias='fullName')

    model_config = ConfigDict(populate_by_name=True)


class ClaimSummary(BaseModel):
    status: RegistrationClaimStatus
    claimed_by: ActorSummary | None = Field(None, alias='claimedBy')
    claim_started_at: datetime | None = Field(None, alias='claimStartedAt')
    last_heartbeat_at: datetime | None = Field(None, alias='lastHeartbeatAt')
    expires_at: datetime | None = Field(None, alias='expiresAt')
    is_owned_by_requester: bool = Field(False, alias='isOwnedByRequester')

    model_config = ConfigDict(populate_by_name=True)

    @field_serializer('claim_started_at', 'last_heartbeat_at', 'expires_at')
    def _serialize_dt(self, value: datetime | None) -> str | None:
        return value.isoformat() if value else None

    @field_serializer('status')
    def _serialize_status(self, value: RegistrationClaimStatus) -> str:
        return value.value


class StatusHistoryEntry(BaseModel):
    action: str
    status: RegistrationRequestStatus = Field(..., alias='status')
    actor: ActorSummary | None = None
    occurred_at: datetime = Field(..., alias='occurredAt')

    model_config = ConfigDict(populate_by_name=True)

    @field_serializer('occurred_at')
    def _serialize_dt(self, value: datetime | None) -> str | None:
        return value.isoformat() if value else None

    @field_serializer('status')
    def _serialize_status(self, value: RegistrationRequestStatus) -> str:
        return value.value


class DecisionSummary(BaseModel):
    outcome: RegistrationDecisionOutcome | None = None
    code: str | None = None
    note: str | None = None
    decided_by: ActorSummary | None = Field(None, alias='decidedBy')
    decided_at: datetime | None = Field(None, alias='decidedAt')

    model_config = ConfigDict(populate_by_name=True)

    @field_serializer('decided_at')
    def _serialize_decided_at(self, value: datetime | None) -> str | None:
        return value.isoformat() if value else None


class ResubmissionInfo(BaseModel):
    parent_request_id: int | None = Field(None, alias='parentRequestId')
    latest_child_request_id: int | None = Field(None, alias='latestChildRequestId')
    sequence: int = 1

    model_config = ConfigDict(populate_by_name=True)


class RegistrationRequestDetail(BaseModel):
    id: int
    status: RegistrationRequestStatus
    submitted_at: datetime = Field(..., alias='submittedAt')
    registrant: RegistrantDetails
    university: UniversityDetails
    claim: ClaimSummary
    decision: DecisionSummary
    attachments: list[AttachmentMetadata] = Field(default_factory=list)
    resubmission: ResubmissionInfo
    status_history: list[StatusHistoryEntry] = Field(default_factory=list, alias='statusHistory')
    approval_email_sent_at: datetime | None = Field(None, alias='approvalEmailSentAt')
    activation_completed_at: datetime | None = Field(None, alias='activationCompletedAt')

    model_config = ConfigDict(populate_by_name=True)

    @field_serializer('submitted_at', 'approval_email_sent_at', 'activation_completed_at')
    def _serialize_dt(self, value: datetime | None) -> str | None:
        return value.isoformat() if value else None

    @field_serializer('status')
    def _serialize_status(self, value: RegistrationRequestStatus) -> str:
        return value.value


class RegistrationListClaim(BaseModel):
    id: int
    full_name: str = Field(..., alias='fullName')

    model_config = ConfigDict(populate_by_name=True)


class RegistrationListRegistrant(BaseModel):
    full_name: str = Field(..., alias='fullName')
    job_title: str = Field(..., alias='jobTitle')
    email: EmailStr
    phone: str | None = None

    model_config = ConfigDict(populate_by_name=True)


class RegistrationRequestListItem(BaseModel):
    id: int
    university_name: str = Field(..., alias='universityName')
    acronym: str
    status: RegistrationRequestStatus
    submitted_at: datetime = Field(..., alias='submittedAt')
    decision_at: datetime | None = Field(None, alias='decisionAt')
    claim: ClaimSummary
    registrant: RegistrationListRegistrant

    model_config = ConfigDict(populate_by_name=True)

    @field_serializer('submitted_at', 'decision_at')
    def _serialize_dt(self, value: datetime | None) -> str | None:
        return value.isoformat() if value else None

    @field_serializer('status')
    def _serialize_status(self, value: RegistrationRequestStatus) -> str:
        return value.value


class PagedRegistrationRequestList(BaseModel):
    items: list[RegistrationRequestListItem]
    page: int
    page_size: int = Field(..., alias='pageSize')
    total: int

    model_config = ConfigDict(populate_by_name=True)


class RegistrationSubmission(BaseModel):
    university: UniversityDetails
    registrant: RegistrantDetails
    has_authority: bool = Field(..., alias='hasAuthority')
    accepted_terms: bool = Field(..., alias='acceptedTerms')

    model_config = ConfigDict(populate_by_name=True)


class PublicStatusState(BaseModel):
    state: Literal['pending_review', 'pending_contract', 'approved', 'rejected']
    request_id: int = Field(..., alias='requestId')
    activation_expires_at: datetime | None = Field(None, alias='activationExpiresAt')

    model_config = ConfigDict(populate_by_name=True)

    @field_serializer('activation_expires_at')
    def _serialize_activation(self, value: datetime | None) -> str | None:
        return value.isoformat() if value else None


__all__ = [
    'ALLOWED_ATTACHMENT_MIME_TYPES',
    'AttachmentMetadata',
    'ActorSummary',
    'ClaimSummary',
    'MAX_ATTACHMENT_SIZE_BYTES',
    'MAX_ATTACHMENTS',
    'MAX_TOTAL_ATTACHMENT_SIZE_BYTES',
    'PagedRegistrationRequestList',
    'PublicStatusState',
    'RegistrationClaimStatus',
    'RegistrationDecisionOutcome',
    'RegistrationListClaim',
    'RegistrationListRegistrant',
    'RegistrationRequestDetail',
    'RegistrationRequestListItem',
    'RegistrationRequestStatus',
    'RegistrationSubmission',
    'RegistrantDetails',
    'ResubmissionInfo',
    'StatusHistoryEntry',
    'UniversityDetails',
]
