from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_serializer


class UniversityDirectoryPrimaryAdmin(BaseModel):
    full_name: str = Field(..., alias='fullName')
    email: EmailStr | None = None

    model_config = ConfigDict(populate_by_name=True)


class UniversityDirectoryListItem(BaseModel):
    id: int
    name: str
    acronym: str
    university_type: str | None = Field(None, alias='universityType')
    onboarded_at: datetime | None = Field(None, alias='onboardedAt')
    status: str
    primary_admin: UniversityDirectoryPrimaryAdmin = Field(..., alias='primaryAdmin')

    model_config = ConfigDict(populate_by_name=True)

    @field_serializer('onboarded_at')
    def _serialize_onboarded_at(self, value: datetime | None) -> str | None:
        return value.isoformat() if value else None


class UniversityDirectorySummary(BaseModel):
    total: int
    active: int
    inactive: int


class UniversityDirectoryListResponse(BaseModel):
    items: list[UniversityDirectoryListItem]
    page: int
    page_size: int = Field(..., alias='pageSize')
    total: int
    summary: UniversityDirectorySummary

    model_config = ConfigDict(populate_by_name=True)


class UniversityAdminAccount(BaseModel):
    id: int
    full_name: str = Field(..., alias='fullName')
    email: EmailStr | None = None
    status: str

    model_config = ConfigDict(populate_by_name=True)


class UniversityOnboardingChecklist(BaseModel):
    account_activated: bool = Field(..., alias='accountActivated')
    has_university_admin: bool = Field(..., alias='hasUniversityAdmin')
    has_departments: bool = Field(..., alias='hasDepartments')
    has_non_admin_users: bool = Field(..., alias='hasNonAdminUsers')
    complete: bool

    model_config = ConfigDict(populate_by_name=True)


class UniversityDirectoryUniversityInfo(BaseModel):
    id: int
    name: str
    acronym: str
    university_type: str | None = Field(None, alias='universityType')
    address: str
    phone: str | None = None
    website: str | None = None
    status: str
    onboarded_at: datetime | None = Field(None, alias='onboardedAt')
    primary_admin: UniversityDirectoryPrimaryAdmin = Field(..., alias='primaryAdmin')

    model_config = ConfigDict(populate_by_name=True)

    @field_serializer('onboarded_at')
    def _serialize_onboarded_at(self, value: datetime | None) -> str | None:
        return value.isoformat() if value else None


class UniversityDirectoryDetail(BaseModel):
    university: UniversityDirectoryUniversityInfo
    admin_accounts: list[UniversityAdminAccount] = Field(
        default_factory=list, alias='adminAccounts'
    )
    onboarding: UniversityOnboardingChecklist

    model_config = ConfigDict(populate_by_name=True)


class UniversityAdminInvitationCreateRequest(BaseModel):
    first_name: str = Field(..., alias='firstName', min_length=1, max_length=100)
    last_name: str = Field(..., alias='lastName', min_length=1, max_length=100)
    email: EmailStr

    model_config = ConfigDict(populate_by_name=True, str_strip_whitespace=True)


class UniversityDirectoryStatusResponse(BaseModel):
    status: str


class UniversityAdminInvitationStatusResponse(BaseModel):
    state: str
    university_id: int = Field(..., alias='universityId')
    university_name: str = Field(..., alias='universityName')
    admin_name: str = Field(..., alias='adminName')
    admin_email: EmailStr | None = Field(None, alias='adminEmail')
    expires_at: datetime = Field(..., alias='expiresAt')

    model_config = ConfigDict(populate_by_name=True)

    @field_serializer('expires_at')
    def _serialize_expires_at(self, value: datetime) -> str:
        return value.isoformat()


class UniversityAdminInvitationCompleteRequest(BaseModel):
    password: str
    password_confirmation: str = Field(..., alias='passwordConfirmation')
    pin: str
    pin_confirmation: str = Field(..., alias='pinConfirmation')

    model_config = ConfigDict(populate_by_name=True)
