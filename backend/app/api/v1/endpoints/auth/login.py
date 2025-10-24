from __future__ import annotations

import logging
from json import JSONDecodeError
from typing import Any

from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import JSONResponse
from fastapi.security import OAuth2PasswordRequestForm
from fastapi_users import exceptions as user_exceptions
from fastapi_users.exceptions import UserInactive
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response, neutral_auth_error_response
from app.core.config import settings
from app.core.rate_limiter import limiter
from app.db.session import get_session
from app.models.user import User, UserStatus
from app.schemas.auth import LoginRequest, LoginSuccessResponse, PinChallengeResponse
from app.services.auth.audit import AuditEvent, AuthAuditAction, log_auth_event
from app.services.auth.cookie import set_auth_cookie
from app.services.auth.pin import create_pin_challenge
from app.services.auth.rbac import (
    ELEVATED_ROLES,
    STANDARD_ROLES,
    choose_primary_role,
    fetch_role_names,
)
from app.services.auth.throttling import AuthThrottlingService, get_auth_throttling_service
from app.services.auth.user_manager import (
    DEFAULT_SESSION_TTL_SECONDS,
    UserManager,
    get_jwt_strategy,
    get_user_manager,
)

logger = logging.getLogger(__name__)

PERSISTENT_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60  # 30 days
LOGIN_THROTTLE_NAMESPACE = 'login'
LOGIN_INPUT_ERROR_CODE = 'AUTH_LOGIN_INPUT'
LOGIN_PAYLOAD_ERROR_CODE = 'AUTH_LOGIN_PAYLOAD'

router = APIRouter(tags=['auth'])


@router.post(
    '/login',
    status_code=status.HTTP_200_OK,
    summary='Login with email or username',
)
@limiter.limit(settings.auth_login_rate_limit)
async def login(
    request: Request,
    session: AsyncSession = Depends(get_session),  # noqa: B008 - FastAPI dependency pattern
    user_manager: UserManager = Depends(get_user_manager),  # noqa: B008
    throttling: AuthThrottlingService = Depends(get_auth_throttling_service),  # noqa: B008
) -> JSONResponse:
    """Authenticate a user and issue a session cookie."""

    request_id = getattr(request.state, 'request_id', None)
    ip_address = _client_ip(request)
    raw_payload: dict[str, Any] = {}
    try:
        body = await request.json()
    except (JSONDecodeError, ValueError):
        logger.info(
            'auth_login.invalid_payload',
            extra={'request_id': request_id},
        )
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code=LOGIN_PAYLOAD_ERROR_CODE,
            message='We could not read your login request. Please try again.',
            request_id=request_id,
        )

    if not isinstance(body, dict):
        logger.info(
            'auth_login.invalid_payload_type',
            extra={'request_id': request_id, 'received_type': type(body).__name__},
        )
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code=LOGIN_PAYLOAD_ERROR_CODE,
            message='We could not read your login request. Please try again.',
            request_id=request_id,
        )

    raw_payload = body

    try:
        payload = LoginRequest.model_validate(raw_payload)
    except ValidationError as exc:
        return _login_validation_error_response(
            validation_error=exc,
            raw_payload=raw_payload,
            request_id=request_id,
        )

    candidate_user = await _lookup_user_for_logging(user_manager, payload.identifier)
    if candidate_user is not None:
        throttle_state = await throttling.get_state(
            LOGIN_THROTTLE_NAMESPACE,
            str(candidate_user.id),
        )
        if not throttle_state.is_allowed():
            response = _throttle_response(
                request_id=request_id,
                retry_after=throttle_state.retry_after_seconds,
            )
            await _log_login_event(
                session,
                action=AuthAuditAction.LOGIN_FAILURE,
                user=candidate_user,
                ip_address=ip_address,
                request_id=request_id,
                reason='throttled',
            )
            await session.commit()
            return response

    credentials = OAuth2PasswordRequestForm(
        username=payload.identifier,
        password=payload.password,
        scope='',
    )

    try:
        user = await user_manager.authenticate(credentials)
    except UserInactive:
        await _log_login_event(
            session,
            action=AuthAuditAction.LOGIN_FAILURE,
            user=candidate_user,
            ip_address=ip_address,
            request_id=request_id,
        )
        await session.commit()
        return neutral_auth_error_response(
            status_code=status.HTTP_401_UNAUTHORIZED,
            request_id=request_id,
        )

    if user is None:
        await _log_login_event(
            session,
            action=AuthAuditAction.LOGIN_FAILURE,
            user=candidate_user,
            ip_address=ip_address,
            request_id=request_id,
        )
        retry_after = await _apply_login_failure(
            session,
            throttling,
            user=candidate_user,
            ip_address=ip_address,
            request_id=request_id,
        )
        await session.commit()
        response = neutral_auth_error_response(
            status_code=status.HTTP_401_UNAUTHORIZED,
            request_id=request_id,
        )
        if retry_after:
            response.headers['Retry-After'] = str(retry_after)
        return response

    user_roles = await fetch_role_names(session, user.id)
    role = choose_primary_role(user_roles)
    if role is None:
        logger.error(
            'auth_login.missing_role',
            extra={'user_id': user.id, 'request_id': request_id},
        )
        await _log_login_event(
            session,
            action=AuthAuditAction.LOGIN_FAILURE,
            user=user,
            ip_address=ip_address,
            request_id=request_id,
            reason='role_not_assigned',
        )
        await session.commit()
        return neutral_auth_error_response(
            status_code=status.HTTP_401_UNAUTHORIZED,
            request_id=request_id,
        )

    if role in ELEVATED_ROLES:
        await throttling.reset(LOGIN_THROTTLE_NAMESPACE, str(user.id))
        challenge_token = create_pin_challenge(user.id, user.token_version)
        response_body = PinChallengeResponse(pin_challenge_id=challenge_token)
        response = JSONResponse(
            status_code=status.HTTP_202_ACCEPTED,
            content=response_body.model_dump(by_alias=True),
        )
        await _log_login_event(
            session,
            action=AuthAuditAction.LOGIN_SUCCESS,
            user=user,
            ip_address=ip_address,
            request_id=request_id,
            extra={
                'pin_required': True,
                'remember_me_requested': bool(payload.remember_me),
            },
        )
        await session.commit()
        return response

    remember_me_allowed = role in STANDARD_ROLES
    remember_me = bool(payload.remember_me) and remember_me_allowed

    await throttling.reset(LOGIN_THROTTLE_NAMESPACE, str(user.id))

    lifetime_seconds = (
        PERSISTENT_SESSION_TTL_SECONDS if remember_me else DEFAULT_SESSION_TTL_SECONDS
    )
    token_strategy = get_jwt_strategy(lifetime_seconds=lifetime_seconds)
    token = await token_strategy.write_token(user)

    response_body = LoginSuccessResponse(role=role, tenant_id=user.university_id)
    response = JSONResponse(
        status_code=status.HTTP_200_OK,
        content=response_body.model_dump(by_alias=True),
    )
    set_auth_cookie(
        response,
        token,
        max_age=lifetime_seconds if remember_me else None,
    )

    await user_manager.on_after_login(user, request, response)

    await _log_login_event(
        session,
        action=AuthAuditAction.LOGIN_SUCCESS,
        user=user,
        ip_address=ip_address,
        request_id=request_id,
        extra={'remember_me': remember_me} if remember_me else None,
    )
    await session.commit()

    return response


async def _lookup_user_for_logging(user_manager: UserManager, identifier: str) -> User | None:
    try:
        return await user_manager.get_by_email(identifier)
    except user_exceptions.UserNotExists:
        return await user_manager._get_by_username(identifier)  # noqa: SLF001


def _login_validation_error_response(
    *,
    validation_error: ValidationError,
    raw_payload: dict[str, Any],
    request_id: str | None,
) -> JSONResponse:
    fields = {error['loc'][-1] for error in validation_error.errors() if error.get('loc')}
    identifier_missing = 'identifier' in fields or not bool(
        str(raw_payload.get('identifier', '')).strip()
    )
    password_missing = 'password' in fields or not bool(
        str(raw_payload.get('password', '')).strip()
    )

    if identifier_missing and password_missing:
        message = 'Enter your email or username and password.'
    elif identifier_missing:
        message = 'Enter your email or username.'
    elif password_missing:
        message = 'Enter your password.'
    else:
        message = 'Check your login details and try again.'

    logger.info(
        'auth_login.validation_failed',
        extra={
            'request_id': request_id,
            'fields': sorted(fields),
            'identifier_present': not identifier_missing,
            'password_present': not password_missing,
        },
    )

    return error_response(
        status_code=status.HTTP_400_BAD_REQUEST,
        code=LOGIN_INPUT_ERROR_CODE,
        message=message,
        request_id=request_id,
    )


async def _apply_login_failure(
    session: AsyncSession,
    throttling: AuthThrottlingService,
    *,
    user: User | None,
    ip_address: str,
    request_id: str | None,
) -> int | None:
    if user is None:
        return None

    state = await throttling.register_failure(LOGIN_THROTTLE_NAMESPACE, str(user.id))
    if state.locked_until:
        await _lock_user_account(
            session,
            user_id=user.id,
            ip_address=ip_address,
            request_id=request_id,
        )
    return state.retry_after_seconds


async def _lock_user_account(
    session: AsyncSession,
    *,
    user_id: int,
    ip_address: str,
    request_id: str | None,
) -> None:
    db_user = await session.get(User, user_id)
    if db_user is None:
        return
    if db_user.status == UserStatus.LOCKED:
        return

    db_user.status = UserStatus.LOCKED
    session.add(db_user)
    await _log_login_event(
        session,
        action=AuthAuditAction.ACCOUNT_LOCKED,
        user=db_user,
        ip_address=ip_address,
        request_id=request_id,
        reason='throttle_lock',
    )


def _throttle_response(*, request_id: str | None, retry_after: int | None) -> JSONResponse:
    response = neutral_auth_error_response(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        request_id=request_id,
    )
    if retry_after:
        response.headers['Retry-After'] = str(retry_after)
    return response


async def _log_login_event(
    session: AsyncSession,
    *,
    action: AuthAuditAction,
    user: User | None,
    ip_address: str,
    request_id: str | None,
    reason: str | None = None,
    extra: dict[str, Any] | None = None,
) -> None:
    details: dict[str, Any] = {}
    if action == AuthAuditAction.LOGIN_FAILURE:
        details['reason'] = reason or 'invalid_credentials_or_inactive'
    elif reason:
        details['reason'] = reason

    if extra:
        details.update(extra)

    if request_id:
        details['request_id'] = request_id

    if not details:
        details = None

    event = AuditEvent(
        action=action,
        ip_address=ip_address,
        university_id=getattr(user, 'university_id', None),
        actor_user_id=getattr(user, 'id', None),
        details=details,
    )
    await log_auth_event(session, event)


def _client_ip(request: Request) -> str:
    if request.client:
        return request.client.host or ''
    return ''
