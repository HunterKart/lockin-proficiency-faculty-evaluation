from __future__ import annotations

import logging
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.db.session import get_session
from app.models.user import User
from app.schemas.auth import AuthSessionResponse
from app.services.auth.rbac import choose_primary_role, fetch_role_names
from app.services.auth.user_manager import (
    auth_backend,
    current_active_user,
    fastapi_users,
    get_jwt_strategy,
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
    user: Annotated[User, Depends(current_active_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> AuthSessionResponse:
    """Return the authenticated user session payload."""

    role_names = await fetch_role_names(session, user.id)
    primary_role = choose_primary_role(role_names)
    if primary_role is None:
        request_id = getattr(request.state, 'request_id', None)
        logger.error(
            'auth_session.missing_role',
            extra={'user_id': user.id, 'request_id': request_id},
        )
        return error_response(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            code='SESSION_ROLE_MISSING',
            message='We could not determine your account role. Please try again shortly.',
            request_id=request_id,
        )

    return AuthSessionResponse(
        user_id=user.id,
        role=primary_role,
        tenant_id=user.university_id,
    )


@router.post(
    '/logout',
    status_code=status.HTTP_204_NO_CONTENT,
    summary='Logout current session',
    response_class=Response,
)
async def logout(
    user_token: tuple[User, str] = Depends(_get_current_user_token),  # noqa: B008 - dependency wiring
) -> Response:
    """Clear the authentication cookie for the current user."""

    user, token = user_token
    strategy = get_jwt_strategy()
    response = await auth_backend.logout(strategy, user, token)
    response.status_code = status.HTTP_204_NO_CONTENT
    return response
