from __future__ import annotations

import hashlib
from collections.abc import Sequence

from fastapi import APIRouter, Depends, Request, UploadFile, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.core.config import settings
from app.core.rate_limiter import limiter
from app.db.session import get_session
from app.models.university import (
    RegistrationRequestStatus,
    UniversityRegistrationRequest,
)
from app.services.auth.cookie import (
    apply_no_store_headers,
    expire_refresh_cookie,
    set_auth_cookie,
    set_refresh_cookie,
)
from app.services.auth.session_store import AuthSessionStore, get_session_store
from app.services.registration.intake import (
    IntakeAttachment,
    RegistrationIntakeError,
    RegistrationSubmissionPayload,
    submit_registration,
)
from app.services.registration.triage import (
    RegistrationTriageError,
    complete_activation,
    get_activation_token_status,
    resend_activation_for_token,
)
from app.services.security.verification_provider import (
    TurnstileVerificationService,
    get_turnstile_verification_service,
)

router = APIRouter(prefix='/public', tags=['public-registration'])

REGISTRATION_COOKIE_NAME = 'registration_request_token'
REVIEW_ETA_TEXT = 'within two to three business days'
STATUS_RATE_LIMIT = '60/minute'
GEO_COUNTRY_ERROR = 'Select a valid country.'
GEO_STATE_ERROR = 'Select a valid state/province for the chosen country.'
GEO_CITY_ERROR = 'Select a valid city for the chosen country and state/province.'
PENDING_STATUSES = {
    RegistrationRequestStatus.PENDING_REVIEW.value,
    RegistrationRequestStatus.PENDING_CONTRACT.value,
}
BLOCKING_STATUSES = {
    RegistrationRequestStatus.PENDING_REVIEW.value,
    RegistrationRequestStatus.PENDING_CONTRACT.value,
    RegistrationRequestStatus.APPROVED.value,
}


class ActivationCompletePayload(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    password: str
    password_confirmation: str = Field(..., alias='passwordConfirmation')
    pin: str
    pin_confirmation: str = Field(..., alias='pinConfirmation')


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


async def _consume_attachments(
    files: Sequence[UploadFile] | None,
) -> list[IntakeAttachment]:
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


def _hash_lookup_token(token: str) -> str:
    return hashlib.sha256(token.encode('utf-8')).hexdigest()


async def _resolve_latest_request(
    session: AsyncSession, request_record: UniversityRegistrationRequest
) -> UniversityRegistrationRequest:
    visited: set[int] = set()
    current = request_record
    while current.latest_child_request_id:
        if current.id in visited:
            break
        visited.add(current.id)
        next_request = await session.get(
            UniversityRegistrationRequest, current.latest_child_request_id
        )
        if next_request is None:
            break
        current = next_request
    return current


async def _get_request_from_token(
    session: AsyncSession, token: str | None
) -> UniversityRegistrationRequest | None:
    if not token:
        return None
    lookup_hash = _hash_lookup_token(token)
    stmt = select(UniversityRegistrationRequest).where(
        UniversityRegistrationRequest.public_lookup_hash == lookup_hash
    )
    result = await session.execute(stmt)
    record = result.scalar_one_or_none()
    if record is None:
        return None
    return await _resolve_latest_request(session, record)


async def _find_latest_request_by_email(
    session: AsyncSession, email: str
) -> UniversityRegistrationRequest | None:
    normalized = email.strip().lower()
    if not normalized:
        return None
    stmt = (
        select(UniversityRegistrationRequest)
        .where(func.lower(UniversityRegistrationRequest.registrant_email) == normalized)
        .order_by(
            UniversityRegistrationRequest.created_at.desc(),
            UniversityRegistrationRequest.id.desc(),
        )
        .limit(1)
    )
    result = await session.execute(stmt)
    return result.scalar_one_or_none()


def _blocks_resubmission(request: UniversityRegistrationRequest | None) -> bool:
    if request is None:
        return False
    return request.status in BLOCKING_STATUSES


@router.post(
    '/university-registration',
    summary='Submit a new university registration request',
    status_code=status.HTTP_201_CREATED,
)
@limiter.limit(settings.registration_public_submission_rate_limit)
async def create_university_registration(
    request: Request,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    verifier: TurnstileVerificationService = Depends(get_turnstile_verification_service),  # noqa: B008
) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    client_ip = request.client.host if request.client else '0.0.0.0'
    cookie_token = request.cookies.get(REGISTRATION_COOKIE_NAME)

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

        def _optional_int(field: str, *, code: str, message: str) -> int | None:
            text = _optional(field)
            if text is None:
                return None
            try:
                return int(text)
            except ValueError as exc:  # pragma: no cover - defensive
                raise RegistrationIntakeError(code, message) from exc

        def _require_city_id() -> int:
            text = _optional('cityId')
            if text is None:
                raise RegistrationIntakeError('GEO_CITY_INVALID', GEO_CITY_ERROR)
            try:
                return int(text)
            except ValueError as exc:
                raise RegistrationIntakeError('GEO_CITY_INVALID', GEO_CITY_ERROR) from exc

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

        verification_token = _optional('verificationToken')

        if settings.turnstile_enabled:
            outcome = await verifier.verify(verification_token, client_ip)
            if not outcome.passed:
                raise RegistrationIntakeError(
                    'HUMAN_VERIFICATION_FAILED',
                    'Please complete the verification challenge before submitting.',
                )

        attachments_payload = await _consume_attachments(file_items or None)

        country_iso2 = _optional('countryIso2')
        if not country_iso2:
            raise RegistrationIntakeError('GEO_COUNTRY_INVALID', GEO_COUNTRY_ERROR)
        city_id = _require_city_id()
        state_id = _optional_int('stateId', code='GEO_STATE_INVALID', message=GEO_STATE_ERROR)
        state_iso2 = _optional('stateIso2')

        payload = RegistrationSubmissionPayload(
            university_name=_require('universityName'),
            acronym=_require('acronym'),
            official_website=_optional('website'),
            street=_require('street'),
            postal_code=_require('postalCode'),
            registrant_first_name=_require('registrantFirstName'),
            registrant_last_name=_require('registrantLastName'),
            registrant_middle_name=_optional('registrantMiddleName'),
            registrant_job_title=_require('registrantJobTitle'),
            registrant_email=_require('registrantEmail'),
            registrant_phone=_optional('registrantPhone'),
            registrant_school_id=_require('registrantSchoolId'),
            registrant_username=_optional('registrantUsername'),
            has_authority=_parse_bool(_require('hasAuthority'), field='hasAuthority'),
            accepted_terms=_parse_bool(_require('acceptedTerms'), field='acceptedTerms'),
            country_iso2=country_iso2,
            state_iso2=state_iso2,
            state_id=state_id,
            city_id=city_id,
        )
        pending_cookie_request = await _get_request_from_token(session, cookie_token)
        if _blocks_resubmission(pending_cookie_request):
            return error_response(
                status_code=status.HTTP_409_CONFLICT,
                code='DUPLICATE_PENDING',
                message='You already have a pending university registration.',
                request_id=request_id,
            )

        latest_email_request = await _find_latest_request_by_email(
            session, payload.registrant_email
        )
        if _blocks_resubmission(latest_email_request):
            return error_response(
                status_code=status.HTTP_409_CONFLICT,
                code='DUPLICATE_PENDING',
                message='You already have an active university registration request.',
                request_id=request_id,
            )
        registration, lookup_token = await submit_registration(
            session,
            payload=payload,
            attachments=attachments_payload,
            ip_address=client_ip,
            request_trace_id=request_id,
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
            'reviewEta': REVIEW_ETA_TEXT,
        },
    )
    json_response.set_cookie(
        key=REGISTRATION_COOKIE_NAME,
        value=lookup_token,
        httponly=True,
        secure=True,
        samesite='lax',
        max_age=90 * 24 * 60 * 60,
        path='/',
    )
    return json_response


@router.get(
    '/university-registration/status',
    summary='Check whether a guest may submit a new university registration',
)
@limiter.limit(STATUS_RATE_LIMIT)
async def get_university_registration_status(
    request: Request,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    cookie_token = request.cookies.get(REGISTRATION_COOKIE_NAME)
    reference_request: UniversityRegistrationRequest | None = None
    should_clear_cookie = False

    if cookie_token:
        reference_request = await _get_request_from_token(session, cookie_token)
        if reference_request is None:
            should_clear_cookie = True
        elif reference_request.status == RegistrationRequestStatus.REJECTED.value:
            should_clear_cookie = True
        elif reference_request.status == RegistrationRequestStatus.ARCHIVED.value:
            should_clear_cookie = True
            reference_request = None

    active_request = reference_request
    allowed = (
        active_request is None or active_request.status == RegistrationRequestStatus.REJECTED.value
    )

    response = JSONResponse(
        status_code=status.HTTP_200_OK,
        content={
            'allowed': allowed,
            'requestId': active_request.id if active_request else None,
            'status': active_request.status if active_request else None,
        },
    )

    if should_clear_cookie:
        response.delete_cookie(
            key=REGISTRATION_COOKIE_NAME,
            path='/',
            samesite='lax',
            secure=True,
            httponly=True,
        )

    return response


@router.get(
    '/university-registration/activation/{token_id}',
    summary='Validate a university activation link',
)
async def verify_university_activation_link(
    token_id: str,
    request: Request,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    try:
        payload = await get_activation_token_status(session, token_id=token_id)
    except RegistrationTriageError as exc:
        return error_response(
            status_code=exc.status_code,
            code=exc.code,
            message=exc.message,
            request_id=request_id,
        )
    return JSONResponse(status_code=status.HTTP_200_OK, content=payload)


@router.post(
    '/university-registration/activation/{token_id}/resend',
    summary='Request a new university activation link',
)
@limiter.limit('10/hour')
async def resend_university_activation_link(
    token_id: str,
    request: Request,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    try:
        payload = await resend_activation_for_token(
            session,
            token_id=token_id,
            ip_address=request.client.host if request.client else '0.0.0.0',
            request_trace_id=request_id,
        )
    except RegistrationTriageError as exc:
        return error_response(
            status_code=exc.status_code,
            code=exc.code,
            message=exc.message,
            request_id=request_id,
        )
    return JSONResponse(status_code=status.HTTP_200_OK, content=payload)


@router.post(
    '/university-registration/activation/{token_id}/complete',
    summary='Complete university activation',
)
@limiter.limit('10/hour')
async def complete_university_activation(
    token_id: str,
    request: Request,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    session_store: AuthSessionStore = Depends(get_session_store),  # noqa: B008
) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    try:
        payload = ActivationCompletePayload.model_validate(await request.json())
    except ValidationError:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='ACTIVATION_PAYLOAD_INVALID',
            message='Please complete password and PIN setup before continuing.',
            request_id=request_id,
        )
    try:
        result = await complete_activation(
            session,
            token_id=token_id,
            password=payload.password,
            password_confirmation=payload.password_confirmation,
            pin=payload.pin,
            pin_confirmation=payload.pin_confirmation,
            ip_address=request.client.host if request.client else '0.0.0.0',
            request_trace_id=request_id,
            session_store=session_store,
        )
    except RegistrationTriageError as exc:
        return error_response(
            status_code=exc.status_code,
            code=exc.code,
            message=exc.message,
            request_id=request_id,
        )

    response = JSONResponse(
        status_code=status.HTTP_200_OK,
        content={
            'redirectPath': result['redirectPath'],
            'tenantId': result['tenantId'],
        },
    )
    if result['rememberMe']:
        set_auth_cookie(
            response,
            result['sessionToken'],
            max_age=settings.auth_access_session_ttl_seconds,
            expires_at=result['accessExpiresAt'],
        )
    else:
        set_auth_cookie(response, result['sessionToken'], max_age=None)

    refresh_token = result['refreshToken']
    if refresh_token:
        if result['rememberMe']:
            set_refresh_cookie(
                response,
                refresh_token,
                expires_at=result['refreshExpiresAt'],
                max_age=settings.auth_persistent_session_ttl_seconds,
            )
        else:
            set_refresh_cookie(response, refresh_token, expires_at=None, max_age=None)
    else:
        expire_refresh_cookie(response)

    response.delete_cookie(
        key=REGISTRATION_COOKIE_NAME,
        path='/',
        samesite='lax',
        secure=True,
        httponly=True,
    )
    apply_no_store_headers(response)
    return response
