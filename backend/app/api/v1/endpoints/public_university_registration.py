from __future__ import annotations

from collections.abc import Sequence
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Request, UploadFile, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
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
async def create_university_registration(
    request: Request,
    university_name: Annotated[str, Form(..., alias='universityName')],
    acronym: Annotated[str, Form(...)],
    website: Annotated[str, Form(...)],
    street: Annotated[str, Form(...)],
    city: Annotated[str, Form(...)],
    country: Annotated[str, Form(...)],
    registrant_first_name: Annotated[str, Form(..., alias='registrantFirstName')],
    registrant_last_name: Annotated[str, Form(..., alias='registrantLastName')],
    registrant_job_title: Annotated[str, Form(..., alias='registrantJobTitle')],
    registrant_email: Annotated[str, Form(..., alias='registrantEmail')],
    has_authority_raw: Annotated[str, Form(..., alias='hasAuthority')],
    accepted_terms_raw: Annotated[str, Form(..., alias='acceptedTerms')],
    postal_code: Annotated[str | None, Form(alias='postalCode')] = None,
    registrant_phone: Annotated[str | None, Form(alias='registrantPhone')] = None,
    attachments: Annotated[list[UploadFile] | None, File()] = None,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    client_ip = request.client.host if request.client else '0.0.0.0'

    try:
        attachments_payload = await _consume_attachments(attachments)
        payload = RegistrationSubmissionPayload(
            university_name=university_name.strip(),
            acronym=acronym.strip(),
            website=website.strip(),
            street=street.strip(),
            city=city.strip(),
            country=country.strip(),
            postal_code=postal_code.strip() if postal_code else None,
            registrant_first_name=registrant_first_name.strip(),
            registrant_last_name=registrant_last_name.strip(),
            registrant_job_title=registrant_job_title.strip(),
            registrant_email=registrant_email.strip(),
            registrant_phone=registrant_phone.strip() if registrant_phone else None,
            has_authority=_parse_bool(has_authority_raw, field='hasAuthority'),
            accepted_terms=_parse_bool(accepted_terms_raw, field='acceptedTerms'),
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
