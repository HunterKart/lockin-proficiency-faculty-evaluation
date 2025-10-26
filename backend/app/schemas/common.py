from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field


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
