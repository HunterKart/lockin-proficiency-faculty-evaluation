from __future__ import annotations

import logging
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response, neutral_auth_error_response
from app.core.config import settings
from app.db.session import get_session
from app.models.user import User, UserStatus
from app.schemas.auth import AuthSessionResponse
from app.services.auth.audit import AuditEvent, AuthAuditAction, log_auth_event
from app.services.auth.cookie import (
    apply_no_store_headers,
    expire_auth_cookie,
    expire_persistent_cookie,
    set_auth_cookie,
    set_persistent_cookie,
)
from app.services.auth.rbac import choose_primary_role, fetch_role_names, redirect_path_for_role
from app.services.auth.session_store import AuthSessionStore, get_session_store
from app.services.auth.strategy import (
    SessionContext,
    require_session_context,
    set_session_context,
)
from app.services.auth.user_manager import (
    REMEMBER_COOKIE_NAME,
    auth_backend,
    fastapi_users,
    get_session_strategy,
    optional_active_user,
)

router = APIRouter(tags=['auth'])

logger = logging.getLogger(__name__)

_get_current_user_token = fastapi_users.authenticator.current_user_token(active=True)


@router.get(
    '/session',
    response_model=AuthSessionResponse,
    summary='Get current session context',
)
async def read_session_context(
    request: Request,
    user: Annotated[User | None, Depends(optional_active_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
    session_store: AuthSessionStore = Depends(get_session_store),  # noqa: B008
    session_ctx: SessionContext = Depends(require_session_context),  # noqa: B008
) -> JSONResponse:
    """Return the authenticated user session payload and refresh tokens when needed."""

    request_id = getattr(request.state, 'request_id', None)
    persistent_cookie = request.cookies.get(REMEMBER_COOKIE_NAME)
    persistent_refresh_payload: dict[str, str] | None = None

    if user is None:
        if not persistent_cookie:
            return _neutral_session_response(request_id)
        payload = await session_store.consume_persistent_token(persistent_cookie)
        if payload is None:
            return _neutral_session_response(request_id)
        try:
            payload_user_id = int(payload.get('user_id', 0) or 0)
        except (TypeError, ValueError):  # pragma: no cover - defensive
            payload_user_id = 0
        if payload_user_id <= 0:
            return _neutral_session_response(request_id)
        db_user = await session.get(User, payload_user_id)
        if (
            db_user is None
            or not db_user.is_active
            or db_user.status in {UserStatus.INACTIVE, UserStatus.LOCKED}
        ):
            return _neutral_session_response(request_id)
        payload_version = int(payload.get('token_version', db_user.token_version))
        if payload_version != db_user.token_version:
            return _neutral_session_response(request_id)
        user = db_user
        persistent_refresh_payload = payload
        persistent_cookie = None

    if user is None:  # pragma: no cover - defensive guard
        return _neutral_session_response(request_id)

    role_names = await fetch_role_names(session, user.id)
    primary_role = choose_primary_role(role_names)
    if primary_role is None:
        logger.error(
            'auth_session.missing_role',
            extra={'user_id': user.id, 'request_id': request_id},
        )
        response = error_response(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            code='SESSION_ROLE_MISSING',
            message='We could not determine your account role. Please try again shortly.',
            request_id=request_id,
        )
        apply_no_store_headers(response)
        return response
    redirect_path = redirect_path_for_role(primary_role)
    session_record = session_ctx.record
    minted_issue = None
    refresh_reason: str | None = None

    if session_record is None:
        if session_ctx.token_type == 'legacy':
            minted_issue = await session_store.issue_session(
                user_id=user.id,
                tenant_id=user.university_id,
                primary_role=primary_role,
                role_names=role_names,
                remember_me=False,
                token_version=user.token_version,
            )
            refresh_reason = 'legacy_upgrade'
        elif persistent_refresh_payload is not None:
            minted_issue = await session_store.issue_session(
                user_id=user.id,
                tenant_id=user.university_id,
                primary_role=primary_role,
                role_names=role_names,
                remember_me=True,
                token_version=user.token_version,
            )
            refresh_reason = 'persistent_refresh'
        else:
            minted_issue = await session_store.issue_session(
                user_id=user.id,
                tenant_id=user.university_id,
                primary_role=primary_role,
                role_names=role_names,
                remember_me=False,
                token_version=user.token_version,
            )
            refresh_reason = 'session_reissue'
            if persistent_cookie:
                await session_store.revoke_persistent_token(persistent_cookie)

        if minted_issue is not None:
            session_record = await session_store.fetch_session(minted_issue.session_token)
            if session_record is None:
                response = error_response(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    code='SESSION_BOOTSTRAP_FAILED',
                    message='We could not refresh your session. Please sign in again.',
                    request_id=request_id,
                )
                apply_no_store_headers(response)
                return response
            set_session_context(
                SessionContext(
                    token_type='session',
                    token=session_record.session_token,
                    record=session_record,
                )
            )
    else:
        session_record = await session_store.rotate_session_roles(
            session_record,
            primary_role=primary_role,
            role_names=role_names,
        )
        set_session_context(
            SessionContext(
                token_type='session',
                token=session_ctx.token,
                record=session_record,
            )
        )

    response_payload = AuthSessionResponse(
        user_id=user.id,
        role=primary_role,
        tenant_id=user.university_id,
        redirect_path=redirect_path,
    )
    response = JSONResponse(
        status_code=status.HTTP_200_OK,
        content=response_payload.model_dump(by_alias=True),
    )
    apply_no_store_headers(response)

    if minted_issue is not None:
        if minted_issue.remember_me:
            set_auth_cookie(
                response,
                minted_issue.session_token,
                max_age=settings.auth_access_session_ttl_seconds,
                expires_at=minted_issue.access_expires_at,
            )
            if minted_issue.persistent_token and minted_issue.persistent_expires_at:
                set_persistent_cookie(
                    response,
                    minted_issue.persistent_token,
                    expires_at=minted_issue.persistent_expires_at,
                    max_age=settings.auth_persistent_session_ttl_seconds,
                )
        else:
            set_auth_cookie(response, minted_issue.session_token, max_age=None)
            expire_persistent_cookie(response)

        await _log_session_event(
            session,
            user=user,
            ip_address=_client_ip(request),
            request_id=request_id,
            reason=refresh_reason,
        )
        await session.commit()

    return response


@router.post(
    '/logout',
    status_code=status.HTTP_204_NO_CONTENT,
    summary='Logout current session',
    response_class=Response,
)
async def logout(
    request: Request,
    user_token: tuple[User, str] = Depends(_get_current_user_token),  # noqa: B008 - dependency wiring
) -> Response:
    """Clear the authentication cookie for the current user."""

    user, token = user_token
    strategy = get_session_strategy()
    response = await auth_backend.logout(strategy, user, token)
    response.status_code = status.HTTP_204_NO_CONTENT
    apply_no_store_headers(response)
    expire_persistent_cookie(response)
    return response


async def _log_session_event(
    db_session: AsyncSession,
    *,
    user: User,
    ip_address: str,
    request_id: str | None,
    reason: str | None,
) -> None:
    details = {}
    if reason:
        details['session_refresh'] = reason
    if request_id:
        details['request_id'] = request_id

    event = AuditEvent(
        action=AuthAuditAction.LOGIN_SUCCESS,
        ip_address=ip_address,
        university_id=user.university_id,
        actor_user_id=user.id,
        details=details or None,
    )
    await log_auth_event(db_session, event)


def _client_ip(request: Request) -> str:
    if request.client:
        return request.client.host or ''
    return ''


def _neutral_session_response(request_id: str | None) -> JSONResponse:
    response = neutral_auth_error_response(
        status_code=status.HTTP_401_UNAUTHORIZED,
        request_id=request_id,
    )
    expire_auth_cookie(response)
    expire_persistent_cookie(response)
    apply_no_store_headers(response)
    return response
