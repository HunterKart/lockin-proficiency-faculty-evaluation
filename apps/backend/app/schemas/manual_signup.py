from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.core.identifiers import normalize_person_name, normalize_school_id
from app.schemas.common import CamelCaseModel

RoleName = Literal['student', 'faculty', 'department_head']


class UniversitySummary(CamelCaseModel):
    id: int
    name: str
    acronym: str


class DepartmentSummary(CamelCaseModel):
    id: int
    name: str


class ProgramSummary(CamelCaseModel):
    id: int
    department_id: int = Field(..., alias='departmentId')
    name: str
    program_code: str = Field(..., alias='programCode')


class ProgramsLookup(BaseModel):
    mode: Literal['byDepartment']


class AccessCodeVerifyRequest(CamelCaseModel):
    access_code: str = Field(
        ...,
        min_length=1,
        max_length=64,
        pattern=r'^[A-Za-z0-9-]+$',
    )
    verification_token: str | None = None

    model_config = ConfigDict(str_strip_whitespace=True)


class AccessCodeVerifyResponse(CamelCaseModel):
    ticket: str
    ticket_expires_at: datetime = Field(..., alias='ticketExpiresAt')
    role: RoleName
    university: UniversitySummary
    departments: list[DepartmentSummary]
    programs_lookup: ProgramsLookup = Field(..., alias='programsLookup')


class SignupDetailsPayload(CamelCaseModel):
    school_id: str = Field(..., min_length=1, max_length=100)
    email: EmailStr
    first_name: str = Field(..., min_length=1, max_length=50)
    last_name: str = Field(..., min_length=1, max_length=50)
    username: str | None = None
    department_id: int
    program_id: int | None = None

    model_config = ConfigDict(str_strip_whitespace=True)

    @field_validator('school_id')
    @classmethod
    def validate_school_id(cls, value: str) -> str:
        return normalize_school_id(value)

    @field_validator('first_name')
    @classmethod
    def validate_first_name(cls, value: str) -> str:
        return normalize_person_name(value, field_label='First name')

    @field_validator('last_name')
    @classmethod
    def validate_last_name(cls, value: str) -> str:
        return normalize_person_name(value, field_label='Last name')


class SignupDetailsConfirmRequest(CamelCaseModel):
    ticket: str
    details: SignupDetailsPayload


class SignupDetailsConfirmResponse(CamelCaseModel):
    ok: bool


class SignupCreateAccountRequest(CamelCaseModel):
    ticket: str
    details: SignupDetailsPayload
    password: str = Field(..., min_length=8, max_length=25)
    confirm_password: str = Field(..., min_length=8, max_length=25, alias='confirmPassword')

    model_config = ConfigDict(str_strip_whitespace=True)


class SignupCreateAccountResponse(CamelCaseModel):
    pending: bool
    email: EmailStr
    otp_expires_at: datetime = Field(..., alias='otpExpiresAt')
    resend_available_at: datetime = Field(..., alias='resendAvailableAt')


class PendingSignupStatusResponse(CamelCaseModel):
    email: EmailStr
    otp_expires_at: datetime = Field(..., alias='otpExpiresAt')
    resend_available_at: datetime = Field(..., alias='resendAvailableAt')
    verify_locked_until: datetime | None = Field(None, alias='verifyLockedUntil')
    resend_locked_until: datetime | None = Field(None, alias='resendLockedUntil')
    email_change_locked_until: datetime | None = Field(None, alias='emailChangeLockedUntil')
    email_change_remaining: int | None = Field(None, alias='emailChangeRemaining', ge=0)


class PendingSignupDiscardResponse(CamelCaseModel):
    ok: bool
    cleaned: bool


class PendingSignupResumeRequest(CamelCaseModel):
    identifier: str = Field(..., min_length=1)
    password: str = Field(..., min_length=1)
    verification_token: str | None = None

    model_config = ConfigDict(str_strip_whitespace=True)


class PendingPasswordResetRequest(CamelCaseModel):
    identifier: str = Field(..., min_length=1)
    verification_token: str | None = None

    model_config = ConfigDict(str_strip_whitespace=True)


class PendingPasswordResetRequestResponse(CamelCaseModel):
    message: str


class PendingPasswordResetConfirmRequest(CamelCaseModel):
    token: str = Field(..., min_length=1)
    new_password: str = Field(..., min_length=8, max_length=25, alias='newPassword')
    confirm_password: str = Field(..., min_length=8, max_length=25, alias='confirmPassword')

    model_config = ConfigDict(str_strip_whitespace=True)


class PendingPasswordResetConfirmResponse(CamelCaseModel):
    ok: bool


class OtpVerifyRequest(CamelCaseModel):
    code: str = Field(..., pattern=r'^[0-9]{6}$')
    verification_token: str | None = None

    model_config = ConfigDict(str_strip_whitespace=True)


class OtpVerifyResponse(CamelCaseModel):
    activated: bool


class OtpResendRequest(CamelCaseModel):
    verification_token: str | None = None


class OtpResendResponse(CamelCaseModel):
    otp_expires_at: datetime = Field(..., alias='otpExpiresAt')
    resend_available_at: datetime = Field(..., alias='resendAvailableAt')
    resend_locked_until: datetime | None = Field(None, alias='resendLockedUntil')


class SignupEmailChangeRequest(CamelCaseModel):
    old_email: EmailStr = Field(..., alias='oldEmail')
    new_email: EmailStr = Field(..., alias='newEmail')
    password: str = Field(..., min_length=8)
    verification_token: str | None = None

    model_config = ConfigDict(str_strip_whitespace=True)


class SignupEmailChangeResponse(CamelCaseModel):
    email: EmailStr
    otp_expires_at: datetime = Field(..., alias='otpExpiresAt')
    resend_available_at: datetime = Field(..., alias='resendAvailableAt')
    email_change_locked_until: datetime | None = Field(None, alias='emailChangeLockedUntil')


class PendingSignupDetailsResponse(CamelCaseModel):
    role: RoleName
    university_acronym: str = Field(..., alias='universityAcronym')
    email: EmailStr
    school_id: str = Field(..., min_length=1, max_length=100)
    first_name: str = Field(..., min_length=1, max_length=50)
    last_name: str = Field(..., min_length=1, max_length=50)
    username: str = Field(..., min_length=8, max_length=25)
    department_id: int = Field(..., alias='departmentId')
    program_id: int | None = Field(None, alias='programId')
    departments: list[DepartmentSummary]
    programs: list[ProgramSummary]


class PendingSignupDetailsUpdateRequest(CamelCaseModel):
    school_id: str = Field(..., min_length=1, max_length=100)
    first_name: str = Field(..., min_length=1, max_length=50)
    last_name: str = Field(..., min_length=1, max_length=50)
    department_id: int = Field(..., alias='departmentId')
    program_id: int | None = Field(None, alias='programId')

    model_config = ConfigDict(str_strip_whitespace=True)

    @field_validator('school_id')
    @classmethod
    def validate_school_id(cls, value: str) -> str:
        return normalize_school_id(value)

    @field_validator('first_name')
    @classmethod
    def validate_first_name(cls, value: str) -> str:
        return normalize_person_name(value, field_label='First name')

    @field_validator('last_name')
    @classmethod
    def validate_last_name(cls, value: str) -> str:
        return normalize_person_name(value, field_label='Last name')


__all__ = [
    'AccessCodeVerifyRequest',
    'AccessCodeVerifyResponse',
    'DepartmentSummary',
    'OtpResendRequest',
    'OtpResendResponse',
    'OtpVerifyRequest',
    'OtpVerifyResponse',
    'PendingPasswordResetConfirmRequest',
    'PendingPasswordResetConfirmResponse',
    'PendingPasswordResetRequest',
    'PendingPasswordResetRequestResponse',
    'PendingSignupDiscardResponse',
    'PendingSignupResumeRequest',
    'PendingSignupStatusResponse',
    'ProgramSummary',
    'ProgramsLookup',
    'RoleName',
    'SignupCreateAccountRequest',
    'SignupCreateAccountResponse',
    'SignupDetailsConfirmRequest',
    'SignupDetailsConfirmResponse',
    'SignupDetailsPayload',
    'SignupEmailChangeRequest',
    'SignupEmailChangeResponse',
    'PendingSignupDetailsResponse',
    'PendingSignupDetailsUpdateRequest',
    'UniversitySummary',
]
