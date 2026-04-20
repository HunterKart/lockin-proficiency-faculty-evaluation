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
    expire_refresh_cookie,
    set_auth_cookie,
    set_refresh_cookie,
)
from app.services.auth.rbac import (
    choose_primary_role,
    fetch_role_names,
    redirect_path_for_role,
)
from app.services.auth.session_store import (
    AuthSessionStore,
    SessionIssueResult,
    get_session_store,
)
from app.services.auth.strategy import (
    SessionContext,
    require_session_context,
    set_session_context,
)
from app.services.auth.user_manager import (
    AUTH_COOKIE_NAME,
    REFRESH_COOKIE_NAME,
    optional_active_user,
)

router = APIRouter(tags=['auth'])

logger = logging.getLogger(__name__)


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
    refresh_cookie = request.cookies.get(REFRESH_COOKIE_NAME)
    refresh_payload: dict[str, str] | None = None

    if user is None:
        if not refresh_cookie:
            return _neutral_session_response(request_id, clear_cookies=False)
        payload = await session_store.consume_refresh_token(refresh_cookie)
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
        refresh_payload = payload
        refresh_cookie = None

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
        elif refresh_payload is not None:
            minted_issue = await session_store.issue_session(
                user_id=user.id,
                tenant_id=user.university_id,
                primary_role=primary_role,
                role_names=role_names,
                remember_me=bool(refresh_payload.get('remember_me', False)),
                token_version=user.token_version,
            )
            refresh_reason = 'refresh_token'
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
            if refresh_cookie:
                await session_store.revoke_refresh_token(refresh_cookie)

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
        else:
            set_auth_cookie(response, minted_issue.session_token, max_age=None)

        if minted_issue.refresh_token:
            if minted_issue.remember_me:
                set_refresh_cookie(
                    response,
                    minted_issue.refresh_token,
                    expires_at=minted_issue.refresh_expires_at,
                    max_age=settings.auth_persistent_session_ttl_seconds,
                )
            else:
                set_refresh_cookie(
                    response,
                    minted_issue.refresh_token,
                    expires_at=None,
                    max_age=None,
                )
        else:
            expire_refresh_cookie(response)

        await _log_session_event(
            session,
            user=user,
            ip_address=_client_ip(request),
            request_id=request_id,
            reason=refresh_reason,
            session_issue=minted_issue,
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
    session_store: AuthSessionStore = Depends(get_session_store),  # noqa: B008
) -> Response:
    """Clear the authentication cookie for the current user."""

    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    session_token = request.cookies.get(AUTH_COOKIE_NAME)
    refresh_token = request.cookies.get(REFRESH_COOKIE_NAME)

    if session_token:
        await session_store.destroy_session(session_token)
    if refresh_token:
        await session_store.revoke_refresh_token(refresh_token)

    apply_no_store_headers(response)
    expire_auth_cookie(response)
    expire_refresh_cookie(response)
    return response


async def _log_session_event(
    db_session: AsyncSession,
    *,
    user: User,
    ip_address: str,
    request_id: str | None,
    reason: str | None,
    session_issue: SessionIssueResult | None = None,
) -> None:
    details = {}
    if reason:
        details['session_refresh'] = reason
    if request_id:
        details['request_id'] = request_id
    if session_issue is not None:
        details.update(
            {
                'remember_me': session_issue.remember_me,
                'access_expires_at': session_issue.access_expires_at.isoformat(),
                'refresh_expires_at': session_issue.refresh_expires_at.isoformat()
                if session_issue.refresh_expires_at
                else None,
            }
        )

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


def _neutral_session_response(
    request_id: str | None, *, clear_cookies: bool = True
) -> JSONResponse:
    response = neutral_auth_error_response(
        status_code=status.HTTP_401_UNAUTHORIZED,
        request_id=request_id,
    )
    if clear_cookies:
        expire_auth_cookie(response)
        expire_refresh_cookie(response)
    apply_no_store_headers(response)
    return response
