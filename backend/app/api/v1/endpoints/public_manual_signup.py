from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, Query, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.core.config import settings
from app.core.rate_limiter import limiter
from app.db.session import get_session
from app.schemas import manual_signup as signup_schemas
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

router = APIRouter(prefix='/public/manual-signup', tags=['public-manual-signup'])

logger = logging.getLogger(__name__)


def _handle_error(request: Request, exc: ManualSignupError) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    logger.info(
        'manual_signup.error',
        extra={'code': exc.code, 'status_code': exc.status_code, 'request_id': request_id},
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
    payload: signup_schemas.AccessCodeVerifyRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    service = ManualSignupService(session)
    try:
        response = await service.verify_access_code(payload)
    except ManualSignupError as exc:
        return _handle_error(request, exc)
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=response.model_dump(by_alias=True),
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
        content={'programs': [program.model_dump(by_alias=True) for program in programs]},
    )


@router.post('/details/confirm', summary='Validate and confirm account details (Step 2)')
@limiter.limit(settings.manual_signup_details_confirm_rate_limit)
async def confirm_details(
    request: Request,
    payload: signup_schemas.SignupDetailsConfirmRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    service = ManualSignupService(session)
    try:
        response = await service.confirm_details(payload)
    except ManualSignupError as exc:
        return _handle_error(request, exc)
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=response.model_dump(by_alias=True),
    )


@router.post('/create-account', summary='Create the account and start email verification (Step 3)')
@limiter.limit(settings.manual_signup_create_account_rate_limit)
async def create_account(
    request: Request,
    payload: signup_schemas.SignupCreateAccountRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    service = ManualSignupService(session)
    try:
        outcome: CreateAccountOutcome = await service.create_account(payload)
    except ManualSignupError as exc:
        return _handle_error(request, exc)

    response = JSONResponse(
        status_code=status.HTTP_201_CREATED,
        content=outcome.response.model_dump(by_alias=True),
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
        content=response.model_dump(by_alias=True),
    )


@router.post('/pending/resume', summary='Resume a pending signup after cookie loss (Step 4)')
@limiter.limit(settings.manual_signup_pending_resume_rate_limit)
async def resume_pending_signup(
    request: Request,
    payload: signup_schemas.PendingSignupResumeRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    service = ManualSignupService(session)
    try:
        response = await service.resume_pending(payload)
    except ManualSignupError as exc:
        return _handle_error(request, exc)
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=response.model_dump(by_alias=True),
    )


@router.post('/otp/verify', summary='Verify the 6-digit email OTP (Step 4)')
@limiter.limit(settings.manual_signup_otp_verify_rate_limit)
async def verify_otp(
    request: Request,
    payload: signup_schemas.OtpVerifyRequest,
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
        response = await service.verify_otp(token, payload)
    except ManualSignupError as exc:
        return _handle_error(request, exc)

    json_response = JSONResponse(
        status_code=status.HTTP_200_OK,
        content=response.model_dump(by_alias=True),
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
    payload: signup_schemas.PendingPasswordResetRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    service = ManualSignupService(session)
    try:
        response = await service.request_pending_password_reset(payload)
    except ManualSignupError as exc:
        return _handle_error(request, exc)
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=response.model_dump(by_alias=True),
    )


@router.post(
    '/password/reset/confirm',
    summary='Confirm a pending manual-signup password reset',
)
@limiter.limit(settings.manual_signup_password_reset_confirm_rate_limit)
async def confirm_pending_password_reset(
    request: Request,
    payload: signup_schemas.PendingPasswordResetConfirmRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    service = ManualSignupService(session)
    try:
        response = await service.confirm_pending_password_reset(payload)
    except ManualSignupError as exc:
        return _handle_error(request, exc)
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=response.model_dump(by_alias=True),
    )
