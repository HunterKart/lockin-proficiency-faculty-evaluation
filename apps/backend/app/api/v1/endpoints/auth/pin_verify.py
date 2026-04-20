from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import JSONResponse
from fastapi_users.password import PasswordHelper
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import neutral_auth_error_response
from app.core.config import settings
from app.core.rate_limiter import limiter
from app.db.session import get_session
from app.models.user import User, UserStatus
from app.schemas.auth import LoginSuccessResponse, PinVerifyRequest
from app.services.auth.audit import AuditEvent, AuthAuditAction, log_auth_event
from app.services.auth.cookie import (
    apply_no_store_headers,
    expire_refresh_cookie,
    set_auth_cookie,
    set_refresh_cookie,
)
from app.services.auth.pin import InvalidPinChallenge, decode_pin_challenge
from app.services.auth.rbac import (
    choose_primary_role,
    fetch_role_names,
    redirect_path_for_role,
)
from app.services.auth.session_store import AuthSessionStore, get_session_store
from app.services.auth.throttling import (
    AuthThrottlingService,
    get_auth_throttling_service,
)
from app.services.auth.user_manager import (
    REFRESH_COOKIE_NAME,
    UserManager,
    get_user_manager,
)

logger = logging.getLogger(__name__)

router = APIRouter(tags=['auth'])

password_helper = PasswordHelper()


@router.post(
    '/pin/verify',
    status_code=status.HTTP_200_OK,
    summary='Verify six-digit PIN for elevated roles',
)
@limiter.limit(settings.auth_pin_verify_rate_limit)
async def verify_pin(
    request: Request,
    session: AsyncSession = Depends(get_session),  # noqa: B008 - FastAPI dependency pattern
    user_manager: UserManager = Depends(get_user_manager),  # noqa: B008
    throttling: AuthThrottlingService = Depends(get_auth_throttling_service),  # noqa: B008
    session_store: AuthSessionStore = Depends(get_session_store),  # noqa: B008
) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    ip_address = _client_ip(request)

    payload = PinVerifyRequest.model_validate(await request.json())

    try:
        challenge = decode_pin_challenge(payload.pin_challenge_id)
    except InvalidPinChallenge:
        logger.warning(
            'pin_verify.invalid_challenge',
            extra={'request_id': request_id},
        )
        return await _pin_failure_response(
            session,
            throttling=throttling,
            request_id=request_id,
            ip_address=ip_address,
            reason='challenge_invalid',
        )

    user = await session.get(User, challenge.user_id)
    if user is None:
        logger.warning(
            'pin_verify.user_missing',
            extra={'user_id': challenge.user_id, 'request_id': request_id},
        )
        return await _pin_failure_response(
            session,
            throttling=throttling,
            request_id=request_id,
            ip_address=ip_address,
            reason='user_missing',
            increment_throttle=False,
        )

    if user.token_version != challenge.token_version:
        logger.info(
            'pin_verify.token_version_mismatch',
            extra={'user_id': user.id, 'request_id': request_id},
        )
        return await _pin_failure_response(
            session,
            throttling=throttling,
            request_id=request_id,
            ip_address=ip_address,
            user=user,
            reason='challenge_stale',
            increment_throttle=False,
        )

    throttle_state = await throttling.get_pin_state(str(user.id))
    if not throttle_state.allowed:
        if throttle_state.lock_until:
            await _lock_user_account(
                session,
                user_id=user.id,
                ip_address=ip_address,
                request_id=request_id,
            )
        response = _throttle_response(
            request_id=request_id,
            retry_after=throttle_state.retry_after_seconds,
        )
        await _log_pin_event(
            session,
            action=AuthAuditAction.PIN_FAILURE,
            user=user,
            ip_address=ip_address,
            request_id=request_id,
            reason='throttled',
        )
        await session.commit()
        return response

    if not user.pin_hash:
        return await _pin_failure_response(
            session,
            throttling=throttling,
            user=user,
            request_id=request_id,
            ip_address=ip_address,
            reason='pin_not_configured',
            increment_throttle=False,
        )

    verified, updated_hash = password_helper.verify_and_update(payload.pin, user.pin_hash)
    if not verified:
        state = await throttling.register_pin_failure(str(user.id))
        response = neutral_auth_error_response(
            status_code=status.HTTP_401_UNAUTHORIZED,
            request_id=request_id,
        )
        retry_after = state.retry_after_seconds
        if retry_after:
            response.headers['Retry-After'] = str(retry_after)
        await _log_pin_event(
            session,
            action=AuthAuditAction.PIN_FAILURE,
            user=user,
            ip_address=ip_address,
            request_id=request_id,
            reason='invalid_pin',
        )
        await session.commit()
        return response

    await throttling.reset_pin(str(user.id))
    if updated_hash:
        user.pin_hash = updated_hash
        session.add(user)

    user_roles = await fetch_role_names(session, user.id)
    role = choose_primary_role(user_roles)
    if role is None:
        logger.error(
            'pin_verify.missing_role',
            extra={'user_id': user.id, 'request_id': request_id},
        )
        return _pin_failure_response(
            session,
            throttling=throttling,
            user=user,
            request_id=request_id,
            ip_address=ip_address,
            reason='role_not_assigned',
            increment_throttle=False,
        )

    redirect_path = redirect_path_for_role(role)
    session_issue = await session_store.issue_session(
        user_id=user.id,
        tenant_id=user.university_id,
        primary_role=role,
        role_names=user_roles,
        remember_me=challenge.remember_me,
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
    if session_issue.remember_me:
        set_auth_cookie(
            response,
            session_issue.session_token,
            max_age=settings.auth_access_session_ttl_seconds,
            expires_at=session_issue.access_expires_at,
        )
    else:
        set_auth_cookie(response, session_issue.session_token, max_age=None)
    if session_issue.refresh_token:
        if session_issue.remember_me:
            set_refresh_cookie(
                response,
                session_issue.refresh_token,
                expires_at=session_issue.refresh_expires_at,
                max_age=settings.auth_persistent_session_ttl_seconds,
            )
        else:
            set_refresh_cookie(
                response,
                session_issue.refresh_token,
                expires_at=None,
                max_age=None,
            )
    else:
        expire_refresh_cookie(response)

    previous_refresh = request.cookies.get(REFRESH_COOKIE_NAME)
    if previous_refresh and previous_refresh != session_issue.refresh_token:
        await session_store.revoke_refresh_token(previous_refresh)
    apply_no_store_headers(response)

    await user_manager.on_after_login(user, request, response)

    await _log_pin_event(
        session,
        action=AuthAuditAction.PIN_SUCCESS,
        user=user,
        ip_address=ip_address,
        request_id=request_id,
        extra={
            'challenge_id': challenge.challenge_id,
            'redirect_path': redirect_path,
            'remember_me': session_issue.remember_me,
        },
    )
    await session.commit()

    return response


async def _pin_failure_response(
    session: AsyncSession,
    *,
    throttling: AuthThrottlingService,
    request_id: str | None,
    ip_address: str,
    reason: str,
    user: User | None = None,
    increment_throttle: bool = True,
) -> JSONResponse:
    retry_after: int | None = None
    if user is not None and increment_throttle:
        state = await throttling.register_pin_failure(str(user.id))
        retry_after = state.retry_after_seconds
        if state.lock_until:
            await _lock_user_account(
                session,
                user_id=user.id,
                ip_address=ip_address,
                request_id=request_id,
            )

    response = neutral_auth_error_response(
        status_code=status.HTTP_401_UNAUTHORIZED,
        request_id=request_id,
    )
    if retry_after:
        response.headers['Retry-After'] = str(retry_after)

    await _log_pin_event(
        session,
        action=AuthAuditAction.PIN_FAILURE,
        user=user,
        ip_address=ip_address,
        request_id=request_id,
        reason=reason,
    )
    await session.commit()
    return response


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
    await _log_pin_event(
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


async def _log_pin_event(
    session: AsyncSession,
    *,
    action: AuthAuditAction,
    user: User | None,
    ip_address: str,
    request_id: str | None,
    reason: str | None = None,
    extra: dict[str, object] | None = None,
) -> None:
    details: dict[str, object] = {}
    if reason:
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
        university_id=getattr(user, 'university_id', None) if user else None,
        actor_user_id=getattr(user, 'id', None) if user else None,
        details=details,
    )
    await log_auth_event(session, event)


def _client_ip(request: Request) -> str:
    if request.client:
        return request.client.host or ''
    return ''
