from __future__ import annotations

from collections.abc import Sequence

from fastapi import APIRouter, Depends, Request, UploadFile, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.core.config import settings
from app.core.rate_limiter import limiter
from app.db.session import get_session
from app.services.registration.intake import (
    IntakeAttachment,
    RegistrationIntakeError,
    RegistrationSubmissionPayload,
    submit_registration,
)

router = APIRouter(prefix='/public', tags=['public-registration'])


def _parse_bool(value: str, *, field: str) -> bool:
    normalized = (value or '').strip().lower()
    if normalized in {'true', '1', 'yes', 'on'}:
        return True
    if normalized in {'false', '0', 'no', 'off'}:
        return False
    raise RegistrationIntakeError(
        code='INVALID_BOOLEAN',
        message=f'Invalid boolean value for {field}.',
    )


async def _consume_attachments(files: Sequence[UploadFile] | None) -> list[IntakeAttachment]:
    attachments: list[IntakeAttachment] = []
    if not files:
        return attachments

    for upload in files:
        data = await upload.read()
        attachments.append(
            IntakeAttachment(
                filename=upload.filename or 'document',
                content_type=upload.content_type,
                content=data,
            )
        )
        await upload.close()
    return attachments


@router.post(
    '/university-registration',
    summary='Submit a new university registration request',
    status_code=status.HTTP_201_CREATED,
)
@limiter.limit(settings.registration_public_submission_rate_limit)
async def create_university_registration(
    request: Request,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    client_ip = request.client.host if request.client else '0.0.0.0'

    try:
        form_data = await request.form()

        def _require(field: str) -> str:
            value = form_data.get(field)
            if value is None:
                raise RegistrationIntakeError(
                    'MISSING_FIELD',
                    'Please complete all required fields before submitting.',
                )
            if isinstance(value, UploadFile):
                raise RegistrationIntakeError(
                    'INVALID_FIELD',
                    'Attachments must be uploaded using the file input provided.',
                )
            text = str(value).strip()
            if not text:
                raise RegistrationIntakeError(
                    'MISSING_FIELD',
                    'Please complete all required fields before submitting.',
                )
            return text

        def _optional(field: str) -> str | None:
            value = form_data.get(field)
            if value is None:
                return None
            if isinstance(value, UploadFile):
                raise RegistrationIntakeError(
                    'INVALID_FIELD',
                    'Attachments must be uploaded using the file input provided.',
                )
            text = str(value).strip()
            return text or None

        raw_items: list[UploadFile] = []
        if hasattr(form_data, 'getlist'):
            raw_items = form_data.getlist('attachments')
        file_items: list[UploadFile] = [
            item for item in raw_items if hasattr(item, 'filename') and hasattr(item, 'read')
        ]
        if not file_items:
            maybe_file = form_data.get('attachments')
            if hasattr(maybe_file, 'filename') and hasattr(maybe_file, 'read'):
                file_items = [maybe_file]

        attachments_payload = await _consume_attachments(file_items or None)
        payload = RegistrationSubmissionPayload(
            university_name=_require('universityName'),
            acronym=_require('acronym'),
            website=_require('website'),
            street=_require('street'),
            city=_require('city'),
            country=_require('country'),
            postal_code=_optional('postalCode'),
            registrant_first_name=_require('registrantFirstName'),
            registrant_last_name=_require('registrantLastName'),
            registrant_job_title=_require('registrantJobTitle'),
            registrant_email=_require('registrantEmail'),
            registrant_phone=_optional('registrantPhone'),
            has_authority=_parse_bool(_require('hasAuthority'), field='hasAuthority'),
            accepted_terms=_parse_bool(_require('acceptedTerms'), field='acceptedTerms'),
        )
        registration, lookup_token = await submit_registration(
            session,
            payload=payload,
            attachments=attachments_payload,
            ip_address=client_ip,
        )
    except RegistrationIntakeError as exc:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code=exc.code,
            message=exc.message,
            request_id=request_id,
        )

    json_response = JSONResponse(
        status_code=status.HTTP_201_CREATED,
        content={
            'requestId': registration.id,
            'status': registration.status,
            'reviewEta': 'within two business days',
        },
    )
    json_response.set_cookie(
        key='registration_request_token',
        value=lookup_token,
        httponly=True,
        secure=True,
        samesite='lax',
        max_age=90 * 24 * 60 * 60,
        path='/',
    )
    return json_response
