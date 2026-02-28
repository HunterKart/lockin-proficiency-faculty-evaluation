from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.db.session import get_session
from app.models.role import RoleName
from app.models.user import User
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names

router = APIRouter()
periods_router = APIRouter(prefix='/periods', tags=['Evaluation Periods'])
templates_router = APIRouter(prefix='/templates', tags=['Evaluation Templates'])

SessionUser = Annotated[User, Depends(require_session_user)]

DISABLED_CODE = 'EVALUATION_ASSIGNMENT_DISABLED'
DISABLED_MESSAGE = (
    'Evaluation Assignment backend logic is temporarily disabled on this branch and '
    'reserved for a backend rewrite.'
)


async def _ensure_admin_access(
    *,
    request: Request,
    session: AsyncSession,
    user: User,
) -> Response | None:
    roles = await fetch_role_names(session, user.id)
    if RoleName.UNIVERSITY_ADMIN not in roles and RoleName.SUPER_ADMIN not in roles:
        request_id = getattr(request.state, 'request_id', None)
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to manage evaluation periods.',
            request_id=request_id,
        )
    return None


def _disabled_response(request: Request) -> Response:
    return error_response(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        code=DISABLED_CODE,
        message=DISABLED_MESSAGE,
        request_id=getattr(request.state, 'request_id', None),
    )


@periods_router.get('/meta')
async def get_period_meta(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    access_denied = await _ensure_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    return _disabled_response(request)


@periods_router.get('')
async def list_periods(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    access_denied = await _ensure_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    return _disabled_response(request)


@periods_router.post('')
async def create_period(
    request: Request,
    user: SessionUser,
    payload: dict[str, Any],
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    _ = payload
    access_denied = await _ensure_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    return _disabled_response(request)


@periods_router.get('/{period_id}')
async def get_period(
    request: Request,
    user: SessionUser,
    period_id: int,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    _ = period_id
    access_denied = await _ensure_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    return _disabled_response(request)


@periods_router.patch('/{period_id}')
async def update_period(
    request: Request,
    user: SessionUser,
    period_id: int,
    payload: dict[str, Any],
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    _ = period_id
    _ = payload
    access_denied = await _ensure_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    return _disabled_response(request)


@periods_router.delete('/{period_id}')
async def cancel_period(
    request: Request,
    user: SessionUser,
    period_id: int,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    _ = period_id
    access_denied = await _ensure_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    return _disabled_response(request)


@templates_router.get('/{template_id}/usage')
async def template_usage(
    request: Request,
    user: SessionUser,
    template_id: int,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    _ = template_id
    access_denied = await _ensure_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    return _disabled_response(request)


router.include_router(periods_router)
router.include_router(templates_router)

__all__ = ['router']
