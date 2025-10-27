from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.models.role import RoleName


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

    model_config = ConfigDict(str_strip_whitespace=True)


class ResetPasswordRequest(BaseModel):
    token: str = Field(..., min_length=1, description='Signed reset password token')
    password: str = Field(
        ...,
        min_length=8,
        max_length=16,
        description='New password that meets policy requirements',
    )

    model_config = ConfigDict(str_strip_whitespace=True)


class ResetPasswordValidateRequest(BaseModel):
    token: str = Field(..., min_length=1, description='Signed reset password token to validate')

    model_config = ConfigDict(str_strip_whitespace=True)
