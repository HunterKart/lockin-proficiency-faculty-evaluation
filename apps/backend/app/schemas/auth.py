from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.models.role import RoleName
from app.schemas.common import CamelCaseModel


class LoginRequest(BaseModel):
    identifier: str = Field(..., min_length=1, description='Email (case-insensitive) or username')
    password: str = Field(..., min_length=1, description='Account password')
    remember_me: bool = Field(
        default=False, alias='rememberMe', description='Persist session on this device'
    )

    model_config = ConfigDict(populate_by_name=True, str_strip_whitespace=True)

    @field_validator('identifier')
    @classmethod
    def ensure_identifier_not_blank(cls, value: str) -> str:
        if not value:
            raise ValueError('Identifier is required.')
        return value

    @field_validator('password')
    @classmethod
    def ensure_password_not_blank(cls, value: str) -> str:
        if not value:
            raise ValueError('Password is required.')
        return value


class LoginSuccessResponse(BaseModel):
    role: RoleName
    tenant_id: int = Field(..., alias='tenantId')
    redirect_path: str = Field(..., alias='redirectPath')

    model_config = ConfigDict(populate_by_name=True)


class PinChallengeResponse(BaseModel):
    pin_required: bool = Field(default=True, description='Whether a secondary PIN step is required')
    pin_challenge_id: str = Field(
        ...,
        description='Signed challenge identifier used to verify the PIN',
        min_length=1,
    )

    model_config = ConfigDict(populate_by_name=True)


class AuthSessionResponse(BaseModel):
    user_id: int = Field(..., alias='userId')
    role: RoleName
    tenant_id: int = Field(..., alias='tenantId')
    redirect_path: str = Field(..., alias='redirectPath')

    model_config = ConfigDict(populate_by_name=True)


class PinVerifyRequest(BaseModel):
    pin_challenge_id: str = Field(
        ...,
        alias='pin_challenge_id',
        min_length=1,
        description='Challenge token obtained from the login step',
    )
    pin: str = Field(
        ...,
        min_length=6,
        max_length=6,
        pattern=r'^[0-9]{6}$',
        description='Six-digit PIN for elevated roles',
    )

    model_config = ConfigDict(populate_by_name=True)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr = Field(..., description='Account email address for password reset')
    verification_token: str | None = Field(
        default=None,
        alias='verificationToken',
        description='Turnstile verification token when human verification is required',
        min_length=1,
    )
    idempotency_key: str | None = Field(
        default=None,
        alias='idempotencyKey',
        description='Client-provided token to avoid double-counting attempts',
        min_length=1,
    )

    model_config = ConfigDict(str_strip_whitespace=True, populate_by_name=True)


class ForgotPasswordCooldownHint(CamelCaseModel):
    active: bool = Field(
        default=False, description='Whether a cooldown is active for this identifier'
    )
    seconds_remaining: int | None = Field(
        default=None,
        alias='secondsRemaining',
        ge=0,
        description='Seconds remaining before another request is allowed',
    )
    ends_at: datetime | None = Field(
        default=None,
        alias='endsAt',
        description='ISO timestamp for when the cooldown ends',
    )


class ForgotPasswordDailyHint(CamelCaseModel):
    limit_reached: bool = Field(
        default=False,
        alias='limitReached',
        description='Whether the rolling daily limit has been reached',
    )
    next_allowed_at: datetime | None = Field(
        default=None,
        alias='nextAllowedAt',
        description='Absolute time when a new request can proceed after the daily window advances',
    )


class ForgotPasswordVerificationHint(CamelCaseModel):
    required: bool = Field(default=False, description='Whether human verification is required')
    passed: bool | None = Field(
        default=None,
        description='Whether the current verification token passed',
    )
    provider: str | None = Field(
        default=None,
        description='Verification provider identifier (e.g., turnstile)',
    )
    error: str | None = Field(
        default=None,
        description='Optional error code describing why verification failed',
    )


class ForgotPasswordIPBackstopHint(CamelCaseModel):
    status: str = Field(
        default='none',
        description='IP backstop status: none, friction, or deferred',
    )
    retry_after_seconds: int | None = Field(
        default=None,
        alias='retryAfterSeconds',
        ge=0,
        description='Seconds until the IP backstop allows new attempts when deferred',
    )


class ForgotPasswordPolicyHints(CamelCaseModel):
    accepted: bool = Field(
        default=False, description='Whether the request was accepted for dispatch'
    )
    attempt_index: int | None = Field(
        default=None,
        alias='attemptIndex',
        ge=1,
        description='Attempt index within the rolling window if applicable',
    )
    cooldown: ForgotPasswordCooldownHint = Field(default_factory=ForgotPasswordCooldownHint)
    daily: ForgotPasswordDailyHint = Field(default_factory=ForgotPasswordDailyHint)
    verification: ForgotPasswordVerificationHint = Field(
        default_factory=ForgotPasswordVerificationHint
    )
    ip_backstop: ForgotPasswordIPBackstopHint = Field(
        default_factory=ForgotPasswordIPBackstopHint,
        alias='ipBackstop',
    )


class ForgotPasswordResponse(CamelCaseModel):
    message: str = Field(
        default='If an account exists for that identifier, instructions will be sent shortly.',
        description='User-safe message explaining the neutral outcome',
    )
    policy: ForgotPasswordPolicyHints = Field(
        ..., description='Machine-readable hints for rendering client UX states'
    )
    request_id: str | None = Field(
        default=None,
        alias='requestId',
        description='Request identifier for troubleshooting',
    )


class EmailChangeStartRequest(BaseModel):
    new_email: EmailStr = Field(..., alias='new_email', description='New email to verify and apply')
    old_email: EmailStr | None = Field(
        default=None,
        alias='old_email',
        description='Current email to verify ownership; may be omitted if no email on file yet',
    )
    current_password: str = Field(..., alias='current_password', min_length=1)
    verification_token: str | None = Field(
        default=None,
        alias='verificationToken',
        min_length=1,
        description='Turnstile verification token when human verification is required',
    )
    idempotency_key: str | None = Field(
        default=None,
        alias='idempotencyKey',
        min_length=1,
        description='Client-provided token to avoid double-counting attempts',
    )

    model_config = ConfigDict(populate_by_name=True, str_strip_whitespace=True)


class EmailChangeResponse(ForgotPasswordResponse):
    message: str = Field(
        default='If this email can be updated, confirmation instructions will be sent shortly.',
        description='Neutral response for email-change initiation',
    )


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(..., alias='current_password', min_length=1)
    new_password: str = Field(
        ...,
        alias='new_password',
        min_length=8,
        max_length=25,
        description='New password (8-25 chars) with a letter, number, and symbol',
    )
    verification_token: str | None = Field(
        default=None,
        alias='verificationToken',
        min_length=1,
        description='Turnstile verification token when human verification is required',
    )
    idempotency_key: str | None = Field(
        default=None,
        alias='idempotencyKey',
        min_length=1,
        description='Client-provided token to avoid double-counting attempts',
    )

    model_config = ConfigDict(populate_by_name=True, str_strip_whitespace=True)


class PasswordChangeResponse(CamelCaseModel):
    message: str = Field(
        default='If the change can proceed, your password will be updated shortly.',
        description='Neutral response envelope for password change requests',
    )
    policy: ForgotPasswordPolicyHints = Field(
        ..., description='Machine-readable hints for rendering client UX states'
    )
    request_id: str | None = Field(
        default=None,
        alias='requestId',
        description='Request identifier for troubleshooting',
    )
    changed: bool = Field(
        default=False,
        description='Indicates whether the password was updated during this response',
    )


class PinChangeRequest(BaseModel):
    current_pin: str = Field(..., min_length=6, max_length=6, pattern=r'^[0-9]{6}$')
    new_pin: str = Field(..., min_length=6, max_length=6, pattern=r'^[0-9]{6}$')
    verification_token: str | None = Field(
        default=None,
        alias='verificationToken',
        min_length=1,
        description='Turnstile verification token when human verification is required',
    )
    idempotency_key: str | None = Field(
        default=None,
        alias='idempotencyKey',
        min_length=1,
        description='Client-provided token to avoid double-counting attempts',
    )

    model_config = ConfigDict(populate_by_name=True, str_strip_whitespace=True)


class PinChangeResponse(CamelCaseModel):
    message: str = Field(
        default='If the change can proceed, your PIN will be updated shortly.',
        description='Neutral response envelope for PIN change requests',
    )
    policy: ForgotPasswordPolicyHints = Field(
        ..., description='Machine-readable hints for rendering client UX states'
    )
    request_id: str | None = Field(
        default=None,
        alias='requestId',
        description='Request identifier for troubleshooting',
    )
    changed: bool = Field(
        default=False,
        description='Indicates whether the PIN was updated during this response',
    )


class ResetPasswordRequest(BaseModel):
    token: str = Field(..., min_length=1, description='Signed reset password token')
    password: str = Field(
        ...,
        min_length=8,
        max_length=25,
        description='New password (8-25 chars) with a letter, number, and symbol',
    )

    model_config = ConfigDict(str_strip_whitespace=True)


class ResetPasswordValidateRequest(BaseModel):
    token: str = Field(..., min_length=1, description='Signed reset password token to validate')

    model_config = ConfigDict(str_strip_whitespace=True)
