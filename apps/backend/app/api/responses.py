from __future__ import annotations

from typing import Any
from uuid import uuid4

from fastapi.responses import JSONResponse

from app.schemas.common import ErrorDetail, ErrorResponse

NEUTRAL_AUTH_ERROR_MESSAGE = 'Invalid credentials or not authorized.'
NEUTRAL_AUTH_ERROR_CODE = 'AUTH_NEUTRAL'


def error_response(
    *,
    status_code: int,
    code: str,
    message: str,
    request_id: str | None = None,
    meta: dict[str, Any] | None = None,
) -> JSONResponse:
    """Return a standardized error response with a request identifier."""

    trace_id = request_id or str(uuid4())
    payload = ErrorResponse(
        error=ErrorDetail(code=code, message=message, meta=meta),
        request_id=trace_id,
    )
    return JSONResponse(status_code=status_code, content=payload.model_dump(by_alias=True))


def neutral_auth_error_response(*, status_code: int, request_id: str | None = None) -> JSONResponse:
    """Return a neutral authentication error response."""

    return error_response(
        status_code=status_code,
        code=NEUTRAL_AUTH_ERROR_CODE,
        message=NEUTRAL_AUTH_ERROR_MESSAGE,
        request_id=request_id,
    )
