from __future__ import annotations

import logging
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.core.config import settings
from app.core.rate_limiter import limiter
from app.core.timezone import ensure_timezone, now
from app.db.session import get_session
from app.models.contact_inquiry import ContactInquiry
from app.schemas.contact_inquiry import (
    ContactInquiryCreate,
    ContactInquirySuccessResponse,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix='/public', tags=['Public'])


def _sanitize_errors(errors: list[dict[str, Any]]) -> list[dict[str, Any]]:
    sanitized: list[dict[str, Any]] = []
    for error in errors:
        sanitized.append({'loc': error.get('loc'), 'type': error.get('type')})
    return sanitized


@router.post(
    '/contact-inquiries',
    status_code=status.HTTP_200_OK,
    summary='Submit a public contact inquiry',
)
@limiter.limit(settings.public_contact_rate_limit)
async def submit_contact_inquiry(
    request: Request,
    session: AsyncSession = Depends(get_session),  # noqa: B008 - FastAPI dependency injection pattern
) -> JSONResponse:
    request_id = str(uuid4())

    try:
        raw_payload = await request.json()
    except Exception:
        logger.warning(
            'contact_inquiry.invalid_json',
            extra={'request_id': request_id, 'path': str(request.url.path)},
        )
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='INVALID_BODY',
            message='We could not read your submission. Please try again.',
            request_id=request_id,
        )

    try:
        payload = ContactInquiryCreate.model_validate(raw_payload)
    except ValidationError as exc:
        logger.warning(
            'contact_inquiry.validation_error',
            extra={'request_id': request_id, 'errors': _sanitize_errors(exc.errors())},
        )
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='VALIDATION_ERROR',
            message='Please include your name, work email, and a brief message.',
            request_id=request_id,
        )

    inquiry = ContactInquiry(name=payload.name, email=str(payload.email), message=payload.message)
    session.add(inquiry)

    try:
        await session.commit()
        await session.refresh(inquiry)
    except Exception as exc:  # noqa: BLE001 - bubble up sanitized error
        await session.rollback()
        logger.error(
            'contact_inquiry.persist_failed',
            exc_info=exc,
            extra={'request_id': request_id},
        )
        return error_response(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            code='SERVER_ERROR',
            message='We could not process your message right now. Please try again shortly.',
            request_id=request_id,
        )

    received_at = ensure_timezone(inquiry.created_at) if inquiry.created_at else now()
    response = ContactInquirySuccessResponse(received_at=received_at)
    return JSONResponse(status_code=status.HTTP_200_OK, content=response.model_dump(by_alias=True))
