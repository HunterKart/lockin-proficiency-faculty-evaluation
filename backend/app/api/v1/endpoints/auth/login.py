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
from app.models.user import User
from app.schemas.auth import LoginRequest, LoginSuccessResponse, PinChallengeResponse
from app.services.auth.audit import AuditEvent, AuthAuditAction, log_auth_event
from app.services.auth.cookie import (
    apply_no_store_headers,
    expire_persistent_cookie,
    set_auth_cookie,
    set_persistent_cookie,
)
from app.services.auth.pin import create_pin_challenge
from app.services.auth.rbac import (
    ELEVATED_ROLES,
    STANDARD_ROLES,
    choose_primary_role,
    fetch_role_names,
    redirect_path_for_role,
)
from app.services.auth.session_store import AuthSessionStore, get_session_store
from app.services.auth.throttling import (
    AuthThrottlingService,
    ThrottleDecision,
    get_auth_throttling_service,
)
from app.services.auth.user_manager import (
    REMEMBER_COOKIE_NAME,
    UserManager,
    get_user_manager,
)

logger = logging.getLogger(__name__)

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
    session_store: AuthSessionStore = Depends(get_session_store),  # noqa: B008
) -> JSONResponse:
    """Authenticate a user and issue a session cookie."""

    request_id = getattr(request.state, 'request_id', None)
    ip_address = _client_ip(request)
    ip_identifier = ip_address or None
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
    candidate_identifier = str(candidate_user.id) if candidate_user else None

    throttle_decision = await throttling.evaluate_login(
        user_identifier=candidate_identifier,
        ip_identifier=ip_address or None,
    )
    if not throttle_decision.allowed:
        status_code = status.HTTP_429_TOO_MANY_REQUESTS
        reason = 'throttled'
        if throttle_decision.lock_until is not None:
            status_code = status.HTTP_423_LOCKED
            reason = 'locked'
        response = _throttle_response(
            status_code=status_code,
            request_id=request_id,
            retry_after=throttle_decision.retry_after_seconds,
        )
        await _log_login_event(
            session,
            action=AuthAuditAction.LOGIN_FAILURE,
            user=candidate_user,
            ip_address=ip_address,
            request_id=request_id,
            reason=reason,
            extra={'throttle': throttle_decision.sources} if throttle_decision.sources else None,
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
        decision = await _apply_login_failure(
            session,
            throttling,
            candidate_user=candidate_user,
            candidate_identifier=candidate_identifier,
            ip_address=ip_address,
            request_id=request_id,
        )
        extra = _throttle_extra(decision)
        await _log_login_event(
            session,
            action=AuthAuditAction.LOGIN_FAILURE,
            user=candidate_user,
            ip_address=ip_address,
            request_id=request_id,
            extra=extra,
        )
        await session.commit()
        return neutral_auth_error_response(
            status_code=status.HTTP_401_UNAUTHORIZED,
            request_id=request_id,
        )

    if user is None:
        decision = await _apply_login_failure(
            session,
            throttling,
            candidate_user=candidate_user,
            candidate_identifier=candidate_identifier,
            ip_address=ip_address,
            request_id=request_id,
        )
        extra = _throttle_extra(decision)
        await _log_login_event(
            session,
            action=AuthAuditAction.LOGIN_FAILURE,
            user=candidate_user,
            ip_address=ip_address,
            request_id=request_id,
            extra=extra,
        )
        await session.commit()
        response = neutral_auth_error_response(
            status_code=status.HTTP_401_UNAUTHORIZED,
            request_id=request_id,
        )
        if decision and decision.retry_after_seconds:
            response.headers['Retry-After'] = str(decision.retry_after_seconds)
        return response

    user_roles = await fetch_role_names(session, user.id)
    role = choose_primary_role(user_roles)
    if role is None:
        logger.error(
            'auth_login.missing_role',
            extra={'user_id': user.id, 'request_id': request_id},
        )
        decision = await _apply_login_failure(
            session,
            throttling,
            candidate_user=user,
            candidate_identifier=str(user.id),
            ip_address=ip_address,
            request_id=request_id,
        )
        extra = _throttle_extra(decision)
        if extra is None:
            extra = {}
        extra['reason'] = 'role_not_assigned'
        await _log_login_event(
            session,
            action=AuthAuditAction.LOGIN_FAILURE,
            user=user,
            ip_address=ip_address,
            request_id=request_id,
            extra=extra,
        )
        await session.commit()
        return neutral_auth_error_response(
            status_code=status.HTTP_401_UNAUTHORIZED,
            request_id=request_id,
        )

    if role in ELEVATED_ROLES:
        await throttling.reset_login(str(user.id), ip_identifier=ip_identifier)
        challenge_token = create_pin_challenge(user.id, user.token_version)
        response_body = PinChallengeResponse(pin_challenge_id=challenge_token)
        response = JSONResponse(
            status_code=status.HTTP_202_ACCEPTED,
            content=response_body.model_dump(by_alias=True),
        )
        previous_persistent = request.cookies.get(REMEMBER_COOKIE_NAME)
        if previous_persistent:
            await session_store.revoke_persistent_token(previous_persistent)
        expire_persistent_cookie(response)
        apply_no_store_headers(response)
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

    await throttling.reset_login(str(user.id), ip_identifier=ip_identifier)

    redirect_path = redirect_path_for_role(role)
    session_issue = await session_store.issue_session(
        user_id=user.id,
        tenant_id=user.university_id,
        primary_role=role,
        role_names=user_roles,
        remember_me=remember_me,
        token_version=user.token_version,
    )

    response_body = LoginSuccessResponse(
        role=role,
        tenant_id=user.university_id,
        redirect_path=redirect_path,
    )
    response = JSONResponse(
        status_code=status.HTTP_200_OK,
        content=response_body.model_dump(by_alias=True),
    )
    if remember_me:
        set_auth_cookie(
            response,
            session_issue.session_token,
            max_age=settings.auth_access_session_ttl_seconds,
            expires_at=session_issue.access_expires_at,
        )
        if session_issue.persistent_token and session_issue.persistent_expires_at:
            set_persistent_cookie(
                response,
                session_issue.persistent_token,
                expires_at=session_issue.persistent_expires_at,
                max_age=settings.auth_persistent_session_ttl_seconds,
            )
        previous_persistent = request.cookies.get(REMEMBER_COOKIE_NAME)
        if previous_persistent and previous_persistent != session_issue.persistent_token:
            await session_store.revoke_persistent_token(previous_persistent)
    else:
        set_auth_cookie(
            response,
            session_issue.session_token,
            max_age=None,
        )
        previous_persistent = request.cookies.get(REMEMBER_COOKIE_NAME)
        if previous_persistent:
            await session_store.revoke_persistent_token(previous_persistent)
        expire_persistent_cookie(response)

    apply_no_store_headers(response)

    await user_manager.on_after_login(user, request, response)

    success_extra: dict[str, Any] = {
        'remember_me': remember_me,
        'redirect_path': redirect_path,
        'session_token_issued': True,
        'persistent_session': remember_me,
    }
    await _log_login_event(
        session,
        action=AuthAuditAction.LOGIN_SUCCESS,
        user=user,
        ip_address=ip_address,
        request_id=request_id,
        extra=success_extra,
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
    candidate_user: User | None,
    candidate_identifier: str | None,
    ip_address: str,
    request_id: str | None,
) -> ThrottleDecision | None:
    decision = await throttling.register_login_failure(
        user_identifier=candidate_identifier,
        ip_identifier=ip_address or None,
    )

    if decision.lock_until and candidate_user is not None:
        await _log_login_event(
            session,
            action=AuthAuditAction.ACCOUNT_LOCKED,
            user=candidate_user,
            ip_address=ip_address,
            request_id=request_id,
            reason='progressive_lock',
            extra={'locked_until': decision.lock_until.isoformat()},
        )

    return decision


def _throttle_extra(decision: ThrottleDecision | None) -> dict[str, Any] | None:
    if decision is None:
        return None

    extra: dict[str, Any] = {}
    if decision.sources:
        extra['throttle'] = decision.sources
    if decision.lock_until:
        extra['locked_until'] = decision.lock_until.isoformat()

    return extra or None


def _throttle_response(
    *,
    status_code: int,
    request_id: str | None,
    retry_after: int | None,
) -> JSONResponse:
    response = neutral_auth_error_response(
        status_code=status_code,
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
