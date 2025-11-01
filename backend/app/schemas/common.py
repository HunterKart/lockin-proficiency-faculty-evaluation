from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field


def _to_camel(value: str) -> str:
    segments = value.split('_')
    if not segments:
        return value
    head, *tail = segments
    return head + ''.join(part.capitalize() for part in tail)


class CamelCaseModel(BaseModel):
    model_config = ConfigDict(alias_generator=_to_camel, populate_by_name=True)


class ErrorDetail(BaseModel):
    code: str = Field(
        ...,
        min_length=1,
        max_length=64,
        description='Machine-readable error code.',
    )
    message: str = Field(
        ...,
        min_length=1,
        description='Human-readable summary of what went wrong.',
    )
    meta: dict[str, Any] | None = Field(
        default=None,
        description='Optional structured metadata for the error.',
    )


class ErrorResponse(BaseModel):
    error: ErrorDetail
    request_id: str = Field(
        ...,
        alias='requestId',
        description='Trace identifier for support follow-up.',
    )

    model_config = ConfigDict(populate_by_name=True)
