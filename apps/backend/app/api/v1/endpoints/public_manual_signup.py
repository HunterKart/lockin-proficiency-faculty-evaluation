import logging
from typing import Annotated

from fastapi import APIRouter, Body, Depends, Query, Request, status
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.core.config import settings
from app.core.rate_limiter import limiter
from app.db.session import get_session
from app.schemas.manual_signup import (
    AccessCodeVerifyRequest,
    OtpResendRequest,
    OtpVerifyRequest,
    PendingPasswordResetConfirmRequest,
    PendingPasswordResetRequest,
    PendingSignupDetailsUpdateRequest,
    PendingSignupDiscardResponse,
    PendingSignupResumeRequest,
    SignupCreateAccountRequest,
    SignupDetailsConfirmRequest,
    SignupEmailChangeRequest,
)
from app.services.auth.cookie import (
    MANUAL_SIGNUP_COOKIE_NAME,
    expire_manual_signup_cookie,
    set_manual_signup_cookie,
)
from app.services.auth.manual_signup import (
    CreateAccountOutcome,
    ManualSignupError,
    ManualSignupService,
)
from app.services.security.verification_provider import (
    TurnstileVerificationService,
    get_turnstile_verification_service,
)

router = APIRouter(prefix='/public/manual-signup', tags=['public-manual-signup'])

logger = logging.getLogger(__name__)


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


async def _require_turnstile(
    *,
    request: Request,
    verifier: TurnstileVerificationService,
    verification_token: str | None,
) -> JSONResponse | None:
    if not settings.turnstile_enabled:
        return None
    outcome = await verifier.verify(verification_token, _client_ip(request))
    if outcome.passed:
        return None
    return error_response(
        status_code=status.HTTP_400_BAD_REQUEST,
        code='HUMAN_VERIFICATION_FAILED',
        message='Please complete the verification challenge before continuing.',
        request_id=getattr(request.state, 'request_id', None),
    )


def _handle_error(request: Request, exc: ManualSignupError) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    logger.info(
        'manual_signup.error %s',
        exc.code,
        extra={
            'code': exc.code,
            'status_code': exc.status_code,
            'request_id': request_id,
        },
    )
    return error_response(
        status_code=exc.status_code,
        code=exc.code,
        message=exc.message,
        request_id=request_id,
        meta=exc.meta,
    )


@router.post('/access-code/verify', summary='Verify a university Access Code (Step 1)')
@limiter.limit(settings.manual_signup_access_code_verify_rate_limit)
async def verify_access_code(
    request: Request,
    payload: Annotated[AccessCodeVerifyRequest, Body(...)],
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    service = ManualSignupService(session)
    try:
        response = await service.verify_access_code(payload)
    except ManualSignupError as exc:
        return _handle_error(request, exc)
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=jsonable_encoder(response.model_dump(by_alias=True)),
    )


@router.get('/pending/details', summary='Get pending signup account details (Step 4 helper)')
@limiter.limit(settings.manual_signup_pending_status_rate_limit)
async def get_pending_details(
    request: Request,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    token = request.cookies.get(MANUAL_SIGNUP_COOKIE_NAME)
    if not token:
        return error_response(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code='PENDING_TOKEN_INVALID',
            message='Pending signup token is missing or invalid.',
            request_id=getattr(request.state, 'request_id', None),
        )
    service = ManualSignupService(session)
    try:
        response = await service.get_pending_details(token)
    except ManualSignupError as exc:
        return _handle_error(request, exc)
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=jsonable_encoder(response.model_dump(by_alias=True)),
    )


@router.post('/pending/details', summary='Update pending signup account details (Step 4 helper)')
@limiter.limit(settings.manual_signup_details_confirm_rate_limit)
async def update_pending_details(
    request: Request,
    payload: Annotated[PendingSignupDetailsUpdateRequest, Body(...)],
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    token = request.cookies.get(MANUAL_SIGNUP_COOKIE_NAME)
    if not token:
        return error_response(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code='PENDING_TOKEN_INVALID',
            message='Pending signup token is missing or invalid.',
            request_id=getattr(request.state, 'request_id', None),
        )
    service = ManualSignupService(session)
    try:
        response = await service.update_pending_details(token=token, payload=payload)
    except ManualSignupError as exc:
        return _handle_error(request, exc)
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=jsonable_encoder(response.model_dump(by_alias=True)),
    )


@router.get(
    '/pending/programs',
    summary='List programs for a pending signup department (Step 4 helper)',
)
@limiter.limit(settings.manual_signup_programs_rate_limit)
async def list_pending_programs(
    request: Request,
    department_id: int = Query(..., alias='departmentId'),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    token = request.cookies.get(MANUAL_SIGNUP_COOKIE_NAME)
    if not token:
        return error_response(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code='PENDING_TOKEN_INVALID',
            message='Pending signup token is missing or invalid.',
            request_id=getattr(request.state, 'request_id', None),
        )
    service = ManualSignupService(session)
    try:
        programs = await service.list_pending_programs(token=token, department_id=department_id)
    except ManualSignupError as exc:
        return _handle_error(request, exc)
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=jsonable_encoder(
            {'programs': [program.model_dump(by_alias=True) for program in programs]}
        ),
    )


@router.get('/programs', summary='List programs for a department (Step 2 helper)')
@limiter.limit(settings.manual_signup_programs_rate_limit)
async def list_programs(
    request: Request,
    ticket: str = Query(...),
    department_id: int = Query(..., alias='departmentId'),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    service = ManualSignupService(session)
    try:
        programs = await service.list_programs(ticket=ticket, department_id=department_id)
    except ManualSignupError as exc:
        return _handle_error(request, exc)
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=jsonable_encoder(
            {'programs': [program.model_dump(by_alias=True) for program in programs]}
        ),
    )


@router.post('/details/confirm', summary='Validate and confirm account details (Step 2)')
@limiter.limit(settings.manual_signup_details_confirm_rate_limit)
async def confirm_details(
    request: Request,
    payload: Annotated[SignupDetailsConfirmRequest, Body(...)],
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    service = ManualSignupService(session)
    try:
        response = await service.confirm_details(payload)
    except ManualSignupError as exc:
        return _handle_error(request, exc)
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=jsonable_encoder(response.model_dump(by_alias=True)),
    )


@router.post(
    '/create-account',
    summary='Create the account and start email verification (Step 3)',
)
@limiter.limit(settings.manual_signup_create_account_rate_limit)
async def create_account(
    request: Request,
    payload: Annotated[SignupCreateAccountRequest, Body(...)],
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    service = ManualSignupService(session)
    request_id = getattr(request.state, 'request_id', None)
    try:
        outcome: CreateAccountOutcome = await service.create_account(
            payload,
            client_ip=_client_ip(request),
            request_id=request_id,
        )
    except ManualSignupError as exc:
        return _handle_error(request, exc)

    response = JSONResponse(
        status_code=status.HTTP_201_CREATED,
        content=jsonable_encoder(outcome.response.model_dump(by_alias=True)),
    )
    set_manual_signup_cookie(
        response,
        outcome.pending_token,
        max_age=settings.manual_signup_pending_cookie_ttl_seconds,
        expires_at=outcome.pending_expires_at,
    )
    return response


@router.get('/pending', summary='Get pending signup status (refresh-safe Step 4)')
@limiter.limit(settings.manual_signup_pending_status_rate_limit)
async def get_pending_status(
    request: Request,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    token = request.cookies.get(MANUAL_SIGNUP_COOKIE_NAME)
    if not token:
        return error_response(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code='PENDING_TOKEN_INVALID',
            message='Pending signup token is missing or invalid.',
            request_id=getattr(request.state, 'request_id', None),
        )
    service = ManualSignupService(session)
    try:
        response = await service.get_pending_status(token)
    except ManualSignupError as exc:
        return _handle_error(request, exc)
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=jsonable_encoder(response.model_dump(by_alias=True)),
    )


@router.post('/pending/discard', summary='Discard pending signup and clear the pending session')
@limiter.limit(settings.manual_signup_pending_status_rate_limit)
async def discard_pending_signup(
    request: Request,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    token = request.cookies.get(MANUAL_SIGNUP_COOKIE_NAME)
    service = ManualSignupService(session)
    response: PendingSignupDiscardResponse = await service.discard_pending(token)
    json_response = JSONResponse(
        status_code=status.HTTP_200_OK,
        content=jsonable_encoder(response.model_dump(by_alias=True)),
    )
    expire_manual_signup_cookie(json_response)
    return json_response


@router.post('/pending/resume', summary='Resume a pending signup after cookie loss (Step 4)')
@limiter.limit(settings.manual_signup_pending_resume_rate_limit)
async def resume_pending_signup(
    request: Request,
    payload: Annotated[PendingSignupResumeRequest, Body(...)],
    session: AsyncSession = Depends(get_session),  # noqa: B008
    verifier: TurnstileVerificationService = Depends(get_turnstile_verification_service),  # noqa: B008
) -> JSONResponse:
    turnstile_response = await _require_turnstile(
        request=request,
        verifier=verifier,
        verification_token=payload.verification_token,
    )
    if turnstile_response is not None:
        return turnstile_response
    service = ManualSignupService(session)
    try:
        outcome = await service.resume_pending(payload)
    except ManualSignupError as exc:
        return _handle_error(request, exc)
    json_response = JSONResponse(
        status_code=status.HTTP_200_OK,
        content=jsonable_encoder(outcome.response.model_dump(by_alias=True)),
    )
    set_manual_signup_cookie(
        json_response,
        outcome.pending_token,
        max_age=settings.manual_signup_pending_cookie_ttl_seconds,
        expires_at=outcome.pending_expires_at,
    )
    return json_response


@router.post('/otp/verify', summary='Verify the 6-digit email OTP (Step 4)')
@limiter.limit(settings.manual_signup_otp_verify_rate_limit)
async def verify_otp(
    request: Request,
    payload: Annotated[OtpVerifyRequest, Body(...)],
    session: AsyncSession = Depends(get_session),  # noqa: B008
    verifier: TurnstileVerificationService = Depends(get_turnstile_verification_service),  # noqa: B008
) -> JSONResponse:
    token = request.cookies.get(MANUAL_SIGNUP_COOKIE_NAME)
    if not token:
        return error_response(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code='PENDING_TOKEN_INVALID',
            message='Pending signup token is missing or invalid.',
            request_id=getattr(request.state, 'request_id', None),
        )
    turnstile_response = await _require_turnstile(
        request=request,
        verifier=verifier,
        verification_token=payload.verification_token,
    )
    if turnstile_response is not None:
        return turnstile_response
    service = ManualSignupService(session)
    try:
        response = await service.verify_otp(token, payload)
    except ManualSignupError as exc:
        return _handle_error(request, exc)

    json_response = JSONResponse(
        status_code=status.HTTP_200_OK,
        content=jsonable_encoder(response.model_dump(by_alias=True)),
    )
    expire_manual_signup_cookie(json_response)
    return json_response


@router.post(
    '/password/reset/request',
    summary='Request a password reset for a pending manual-signup account',
)
@limiter.limit(settings.manual_signup_pending_password_reset_rate_limit)
async def request_pending_password_reset(
    request: Request,
    payload: Annotated[PendingPasswordResetRequest, Body(...)],
    session: AsyncSession = Depends(get_session),  # noqa: B008
    verifier: TurnstileVerificationService = Depends(get_turnstile_verification_service),  # noqa: B008
) -> JSONResponse:
    turnstile_response = await _require_turnstile(
        request=request,
        verifier=verifier,
        verification_token=payload.verification_token,
    )
    if turnstile_response is not None:
        return turnstile_response
    service = ManualSignupService(session)
    try:
        response = await service.request_pending_password_reset(payload)
    except ManualSignupError as exc:
        return _handle_error(request, exc)
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=jsonable_encoder(response.model_dump(by_alias=True)),
    )


@router.post(
    '/password/reset/confirm',
    summary='Confirm a pending manual-signup password reset',
)
@limiter.limit(settings.manual_signup_password_reset_confirm_rate_limit)
async def confirm_pending_password_reset(
    request: Request,
    payload: Annotated[PendingPasswordResetConfirmRequest, Body(...)],
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    service = ManualSignupService(session)
    try:
        response = await service.confirm_pending_password_reset(payload)
    except ManualSignupError as exc:
        return _handle_error(request, exc)
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=jsonable_encoder(response.model_dump(by_alias=True)),
    )


@router.post('/otp/resend', summary='Resend the 6-digit email OTP (Step 4)')
@limiter.limit(settings.manual_signup_otp_resend_rate_limit)
async def resend_otp(
    request: Request,
    payload: Annotated[OtpResendRequest, Body(...)],
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    token = request.cookies.get(MANUAL_SIGNUP_COOKIE_NAME)
    if not token:
        return error_response(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code='PENDING_TOKEN_INVALID',
            message='Pending signup token is missing or invalid.',
            request_id=getattr(request.state, 'request_id', None),
        )
    service = ManualSignupService(session)
    request_id = getattr(request.state, 'request_id', None)
    try:
        response = await service.resend_otp(token, payload, request_id=request_id)
    except ManualSignupError as exc:
        return _handle_error(request, exc)
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=jsonable_encoder(response.model_dump(by_alias=True)),
    )


@router.post('/email/change', summary='Change the pending signup email (Step 4)')
@limiter.limit(settings.manual_signup_email_change_rate_limit)
async def change_email(
    request: Request,
    payload: Annotated[SignupEmailChangeRequest, Body(...)],
    session: AsyncSession = Depends(get_session),  # noqa: B008
    verifier: TurnstileVerificationService = Depends(get_turnstile_verification_service),  # noqa: B008
) -> JSONResponse:
    token = request.cookies.get(MANUAL_SIGNUP_COOKIE_NAME)
    if not token:
        return error_response(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code='PENDING_TOKEN_INVALID',
            message='Pending signup token is missing or invalid.',
            request_id=getattr(request.state, 'request_id', None),
        )
    turnstile_response = await _require_turnstile(
        request=request,
        verifier=verifier,
        verification_token=payload.verification_token,
    )
    if turnstile_response is not None:
        return turnstile_response
    service = ManualSignupService(session)
    request_id = getattr(request.state, 'request_id', None)
    try:
        response = await service.change_email(token, payload, request_id=request_id)
    except ManualSignupError as exc:
        return _handle_error(request, exc)
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=jsonable_encoder(response.model_dump(by_alias=True)),
    )
