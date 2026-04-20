from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.db.session import get_session
from app.models.role import RoleName
from app.models.user import User
from app.schemas.super_admin_dashboard import (
    SuperAdminDashboardSummary,
    UniversityGrowthResponse,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.registration.dashboard import (
    get_super_admin_dashboard_summary,
    get_super_admin_university_growth,
)

router = APIRouter(prefix='/super-admin/dashboard', tags=['super-admin-dashboard'])

SessionUser = Annotated[User, Depends(require_session_user)]


async def _is_super_admin(session: AsyncSession, user: User) -> bool:
    roles = await fetch_role_names(session, user.id)
    return RoleName.PLATFORM_ADMIN in roles


@router.get(
    '/summary',
    response_model=SuperAdminDashboardSummary,
    summary='Get platform admin dashboard summary',
)
async def get_dashboard_summary(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SuperAdminDashboardSummary | JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    if not await _is_super_admin(session, user):
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to view the dashboard summary.',
            request_id=request_id,
        )

    return await get_super_admin_dashboard_summary(session)


@router.get(
    '/university-growth',
    response_model=UniversityGrowthResponse,
    summary='Get university growth analytics',
)
async def get_dashboard_university_growth(
    request: Request,
    user: SessionUser,
    window_months: Annotated[str, Query(alias='windowMonths', pattern=r'^(6|12)$')] = '6',
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversityGrowthResponse | JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    if not await _is_super_admin(session, user):
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to view university growth analytics.',
            request_id=request_id,
        )

    return await get_super_admin_university_growth(session, window_months=int(window_months))
