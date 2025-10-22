from __future__ import annotations

from uuid import uuid4

from fastapi.responses import JSONResponse

from app.schemas.common import ErrorDetail, ErrorResponse


def error_response(
    *,
    status_code: int,
    code: str,
    message: str,
    request_id: str | None = None,
) -> JSONResponse:
    """Return a standardized error response with a request identifier."""

    trace_id = request_id or str(uuid4())
    payload = ErrorResponse(error=ErrorDetail(code=code, message=message), request_id=trace_id)
    return JSONResponse(status_code=status_code, content=payload.model_dump(by_alias=True))
