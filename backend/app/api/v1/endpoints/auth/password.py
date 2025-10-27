import logging

from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import Response
from fastapi_users import exceptions as user_exceptions
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import neutral_auth_error_response
from app.core.config import settings
from app.core.rate_limiter import limiter
from app.schemas.auth import (
    ForgotPasswordRequest,
    ResetPasswordRequest,
    ResetPasswordValidateRequest,
)
from app.services.auth.audit import AuditEvent, AuthAuditAction, log_auth_event
from app.services.auth.throttling import AuthThrottlingService, get_auth_throttling_service
from app.services.auth.user_manager import (
    ResetPasswordReuseError,
    ResetTokenAlreadyUsedError,
    ResetTokenExpiredError,
    UserManager,
    get_user_manager,
)

logger = logging.getLogger(__name__)

router = APIRouter(tags=['auth'])


@router.post(
    '/forgot-password',
    status_code=status.HTTP_202_ACCEPTED,
    summary='Request password reset email',
)
@limiter.limit(settings.auth_forgot_password_rate_limit)
async def forgot_password(
    request: Request,
    payload: ForgotPasswordRequest,
    user_manager: UserManager = Depends(get_user_manager),  # noqa: B008
    throttling: AuthThrottlingService = Depends(get_auth_throttling_service),  # noqa: B008
) -> Response:
    """Handle forgot-password submissions with neutral response."""

    request_id = getattr(request.state, 'request_id', None)
    email = payload.email

    try:
        user = await user_manager.get_by_email(email)
    except user_exceptions.UserNotExists:
        return Response(status_code=status.HTTP_202_ACCEPTED)

    allowed = await throttling.register_reset_email_request(user.id)
    if not allowed:
        logger.info(
            'forgot_password.rate_limited',
            extra={'user_id': user.id, 'request_id': request_id},
        )
        return Response(status_code=status.HTTP_202_ACCEPTED)

    try:
        await user_manager.forgot_password(user, request)
    except user_exceptions.UserInactive:
        logger.info(
            'forgot_password.inactive_user',
            extra={'user_id': user.id, 'request_id': request_id},
        )
        return Response(status_code=status.HTTP_202_ACCEPTED)
    return Response(status_code=status.HTTP_202_ACCEPTED)


@router.post(
    '/reset-password',
    status_code=status.HTTP_200_OK,
    summary='Reset password using a single-use token',
)
async def reset_password(
    request: Request,
    payload: ResetPasswordRequest,
    user_manager: UserManager = Depends(get_user_manager),  # noqa: B008
) -> Response:
    """Reset the password when a valid token is provided."""

    request_id = getattr(request.state, 'request_id', None)
    ip_address = _client_ip(request)
    session: AsyncSession = user_manager.user_db.session

    try:
        await user_manager.reset_password(payload.token, payload.password, request)
    except ResetTokenExpiredError as exc:
        user_id = exc.token.user_id
        university_id = exc.token.university_id
        await session.rollback()
        await _log_reset_event(
            session,
            action=AuthAuditAction.RESET_TOKEN_EXPIRED,
            user_id=user_id,
            university_id=university_id,
            ip_address=ip_address,
            request_id=request_id,
        )
        await session.commit()
        return neutral_auth_error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            request_id=request_id,
        )
    except ResetTokenAlreadyUsedError as exc:
        user_id = exc.token.user_id
        university_id = exc.token.university_id
        await session.rollback()
        await _log_reset_event(
            session,
            action=AuthAuditAction.RESET_TOKEN_USED,
            user_id=user_id,
            university_id=university_id,
            ip_address=ip_address,
            request_id=request_id,
        )
        await session.commit()
        return neutral_auth_error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            request_id=request_id,
        )
    except ResetPasswordReuseError:
        await session.rollback()
        return neutral_auth_error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            request_id=request_id,
        )
    except (
        user_exceptions.InvalidResetPasswordToken,
        user_exceptions.InvalidPasswordException,
        user_exceptions.UserInactive,
    ):
        await session.rollback()
        return neutral_auth_error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            request_id=request_id,
        )

    await session.commit()
    return Response(status_code=status.HTTP_200_OK)


@router.post(
    '/reset-password/validate',
    status_code=status.HTTP_204_NO_CONTENT,
    summary='Validate a reset password token without consuming it',
)
async def validate_reset_password_token(
    request: Request,
    payload: ResetPasswordValidateRequest,
    user_manager: UserManager = Depends(get_user_manager),  # noqa: B008
) -> Response:
    """Verify whether a token is still valid before showing the reset form."""

    request_id = getattr(request.state, 'request_id', None)
    ip_address = _client_ip(request)
    session: AsyncSession = user_manager.user_db.session

    try:
        await user_manager.validate_reset_password_token(payload.token)
    except ResetTokenExpiredError as exc:
        user_id = exc.token.user_id
        university_id = exc.token.university_id
        await session.rollback()
        await _log_reset_event(
            session,
            action=AuthAuditAction.RESET_TOKEN_EXPIRED,
            user_id=user_id,
            university_id=university_id,
            ip_address=ip_address,
            request_id=request_id,
        )
        await session.commit()
        return neutral_auth_error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            request_id=request_id,
        )
    except ResetTokenAlreadyUsedError as exc:
        user_id = exc.token.user_id
        university_id = exc.token.university_id
        await session.rollback()
        await _log_reset_event(
            session,
            action=AuthAuditAction.RESET_TOKEN_USED,
            user_id=user_id,
            university_id=university_id,
            ip_address=ip_address,
            request_id=request_id,
        )
        await session.commit()
        return neutral_auth_error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            request_id=request_id,
        )
    except (
        user_exceptions.InvalidResetPasswordToken,
        user_exceptions.UserInactive,
    ):
        await session.rollback()
        return neutral_auth_error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            request_id=request_id,
        )

    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _client_ip(request: Request) -> str:
    if request.client:
        return request.client.host or ''
    return ''


async def _log_reset_event(
    session: AsyncSession,
    *,
    action: AuthAuditAction,
    user_id: int,
    university_id: int,
    ip_address: str,
    request_id: str | None,
) -> None:
    details = {'request_id': request_id} if request_id else None
    event = AuditEvent(
        action=action,
        ip_address=ip_address,
        university_id=university_id,
        actor_user_id=user_id,
        details=details,
    )
    await log_auth_event(session, event)
