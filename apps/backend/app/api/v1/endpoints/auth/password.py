import logging

from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import JSONResponse, Response
from fastapi_users import exceptions as user_exceptions
from fastapi_users.exceptions import InvalidPasswordException
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response, neutral_auth_error_response
from app.core.config import settings
from app.core.identifiers import normalize_email
from app.core.rate_limiter import limiter
from app.models.user import User
from app.schemas.auth import (
    ForgotPasswordPolicyHints,
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    PasswordChangeRequest,
    PasswordChangeResponse,
    ResetPasswordRequest,
    ResetPasswordValidateRequest,
)
from app.services.auth.audit import AuditEvent, AuthAuditAction, log_auth_event
from app.services.auth.dependencies import require_session_user
from app.services.auth.forgot_policy import (
    ForgotPasswordPolicyService,
    get_forgot_password_policy_service,
)
from app.services.auth.password_change_policy import (
    PasswordChangePolicyService,
    get_password_change_policy_service,
)
from app.services.auth.user_manager import (
    ResetPasswordReuseError,
    ResetTokenAlreadyUsedError,
    ResetTokenExpiredError,
    UserManager,
    get_user_manager,
)
from app.services.security.verification_provider import (
    TurnstileVerificationService,
    get_turnstile_verification_service,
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
    policy: ForgotPasswordPolicyService = Depends(get_forgot_password_policy_service),  # noqa: B008
    verifier: TurnstileVerificationService = Depends(get_turnstile_verification_service),  # noqa: B008
) -> JSONResponse:
    """Handle forgot-password submissions with neutral response and policy hints."""

    request_id = getattr(request.state, 'request_id', None)
    ip = _client_ip(request)
    normalized_identifier = normalize_email(payload.email)

    idempotency_key = payload.idempotency_key or request.headers.get('Idempotency-Key')
    if idempotency_key:
        idempotency_key = idempotency_key.strip() or None

    if not settings.auth_forgot_policy_enabled:
        await _legacy_dispatch(user_manager, payload.email, request, request_id)
        response = ForgotPasswordResponse(policy=policy_passthrough_hints())
        response = response.model_copy(update={'request_id': request_id})
        payload = response.model_dump(by_alias=True, mode='json')
        return JSONResponse(status_code=status.HTTP_202_ACCEPTED, content=payload)

    result = await policy.process_request(
        normalized_identifier,
        ip_address=ip,
        idempotency_key=idempotency_key,
        verification_token=payload.verification_token,
        verify=verifier.verify,
    )

    response = result.response.model_copy(update={'request_id': request_id}, deep=True)

    if result.dispatch:
        await _dispatch_reset_payload(user_manager, payload.email, request, request_id)

    payload = response.model_dump(by_alias=True, mode='json')
    return JSONResponse(status_code=status.HTTP_202_ACCEPTED, content=payload)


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
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='RESET_PASSWORD_REUSED',
            message='New password must be different from your current password.',
            request_id=request_id,
        )
    except InvalidPasswordException as exc:
        await session.rollback()
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='RESET_PASSWORD_INVALID',
            message=exc.reason,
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


def policy_passthrough_hints() -> ForgotPasswordPolicyHints:
    return ForgotPasswordPolicyHints(accepted=True, attempt_index=1)


@router.post(
    '/password/change',
    response_model=PasswordChangeResponse,
    status_code=status.HTTP_200_OK,
    summary='Change password (re-auth)',
)
@limiter.limit(settings.auth_password_change_rate_limit)
async def change_password(
    request: Request,
    payload: PasswordChangeRequest,
    user: User = Depends(require_session_user),  # noqa: B008
    user_manager: UserManager = Depends(get_user_manager),  # noqa: B008
    policy: PasswordChangePolicyService = Depends(get_password_change_policy_service),  # noqa: B008
    verifier: TurnstileVerificationService = Depends(get_turnstile_verification_service),  # noqa: B008
) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    ip_address = _client_ip(request)

    verified, updated_hash = user_manager.password_helper.verify_and_update(
        payload.current_password,
        user.hashed_password,
    )
    if not verified:
        return neutral_auth_error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            request_id=request_id,
        )
    if updated_hash is not None:
        user.hashed_password = updated_hash
        await user_manager.user_db.session.flush()

    try:
        await user_manager.validate_password(payload.new_password, user)
    except InvalidPasswordException:
        return neutral_auth_error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            request_id=request_id,
        )

    same_as_current, _ = user_manager.password_helper.verify_and_update(
        payload.new_password,
        user.hashed_password,
    )
    if same_as_current:
        return neutral_auth_error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            request_id=request_id,
        )

    idempotency_key = payload.idempotency_key or request.headers.get('Idempotency-Key')
    if idempotency_key:
        idempotency_key = idempotency_key.strip() or None

    identifier = f'user:{user.id}'

    if not settings.auth_password_change_policy_enabled:
        await _apply_password_change(user_manager, user, payload.new_password)
        response = PasswordChangeResponse(
            policy=policy_passthrough_hints(),
            request_id=request_id,
            changed=True,
        )
        return JSONResponse(
            status_code=status.HTTP_200_OK,
            content=response.model_dump(by_alias=True, mode='json'),
        )

    result = await policy.process_request(
        identifier,
        ip_address=ip_address or None,
        idempotency_key=idempotency_key,
        verification_token=payload.verification_token,
        verify=verifier.verify,
    )

    if not result.dispatch:
        response = PasswordChangeResponse(
            policy=result.response.policy,
            request_id=request_id,
            changed=False,
        )
        return JSONResponse(
            status_code=status.HTTP_202_ACCEPTED,
            content=response.model_dump(by_alias=True, mode='json'),
        )

    await _apply_password_change(user_manager, user, payload.new_password)
    await policy.mark_action_completed(identifier)
    response = PasswordChangeResponse(
        policy=result.response.policy,
        request_id=request_id,
        changed=True,
    )
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=response.model_dump(by_alias=True, mode='json'),
    )


async def _apply_password_change(user_manager: UserManager, user: User, new_password: str) -> None:
    updated_user = await user_manager._update(  # noqa: SLF001
        user,
        {
            'password': new_password,
            'token_version': user.token_version + 1,
        },
    )
    await user_manager.clear_user_sessions(updated_user.id)
    await user_manager.user_db.session.commit()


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


async def _legacy_dispatch(
    user_manager: UserManager,
    email: str,
    request: Request,
    request_id: str | None,
) -> None:
    try:
        user = await user_manager.get_by_email(email)
    except user_exceptions.UserNotExists:
        return

    try:
        await user_manager.forgot_password(user, request)
    except user_exceptions.UserInactive:
        logger.info(
            'forgot_password.inactive_user',
            extra={'user_id': user.id, 'request_id': request_id},
        )


async def _dispatch_reset_payload(
    user_manager: UserManager,
    email: str,
    request: Request,
    request_id: str | None,
) -> None:
    try:
        user = await user_manager.get_by_email(email)
    except user_exceptions.UserNotExists:
        return

    try:
        await user_manager.forgot_password(user, request)
    except user_exceptions.UserInactive:
        logger.info(
            'forgot_password.inactive_user',
            extra={'user_id': user.id, 'request_id': request_id},
        )
