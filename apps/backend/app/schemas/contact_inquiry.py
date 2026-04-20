from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    field_serializer,
    field_validator,
)

from app.schemas.common import ErrorDetail, ErrorResponse


class ContactInquiryCreate(BaseModel):
    name: str = Field(
        ...,
        min_length=1,
        max_length=100,
        description='Full name provided via the public contact form.',
    )
    email: EmailStr = Field(
        ...,
        description='Email address used to reply to the inquiry.',
    )
    message: str = Field(
        ...,
        min_length=1,
        max_length=2000,
        description='Message body supplied by the visitor.',
    )

    @field_validator('name', 'message')
    @classmethod
    def strip_and_validate_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError('Must not be empty.')
        return cleaned

    @field_validator('email', mode='before')
    @classmethod
    def normalize_email(cls, value: str | EmailStr) -> str:
        raw_value = str(value).strip()
        local, _, domain = raw_value.partition('@')
        normalized = f'{local}@{domain.lower()}'
        if len(normalized) > 254:
            raise ValueError('Email address is too long.')
        return normalized


class ContactInquirySuccessResponse(BaseModel):
    status: Literal['ok'] = 'ok'
    received_at: datetime = Field(
        ...,
        alias='receivedAt',
        description='UTC timestamp when the inquiry was stored.',
    )

    model_config = ConfigDict(
        populate_by_name=True,
    )

    @field_serializer('received_at')
    def serialize_received_at(self, value: datetime) -> str:
        return value.isoformat()


PublicError = ErrorDetail
ContactErrorResponse = ErrorResponse

__all__ = [
    'ContactInquiryCreate',
    'ContactInquirySuccessResponse',
    'ContactErrorResponse',
    'PublicError',
]
