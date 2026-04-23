from __future__ import annotations

import logging
from time import perf_counter
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.core.config import get_settings
from app.db.session import get_session
from app.models.role import RoleName
from app.models.user import User
from app.schemas.evaluations.analysis_results import AnalysisResultEvaluatorSource
from app.schemas.evaluations.faculty_directory import (
    FacultyDirectoryDetailResponse,
    FacultyDirectoryGenerateReportContextRequest,
    FacultyDirectoryGenerateReportContextResponse,
    FacultyDirectoryListResponse,
    FacultyDirectoryResolvedReportContext,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.evaluations.faculty_directory import (
    FacultyDirectoryAccessError,
    FacultyDirectoryService,
)

router = APIRouter(prefix='/faculty-directory', tags=['Faculty Directory'])
logger = logging.getLogger(__name__)

SessionUser = Annotated[User, Depends(require_session_user)]


def get_faculty_directory_service(
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> FacultyDirectoryService:
    return FacultyDirectoryService(session=session, settings=get_settings())


def _request_id(request: Request) -> str | None:
    return getattr(request.state, 'request_id', None)


def _error_response(request: Request, *, exc: FacultyDirectoryAccessError) -> Response:
    return error_response(
        status_code=exc.status_code,
        code=exc.code,
        message=exc.message,
        request_id=_request_id(request),
    )


def _log_latency(
    request: Request,
    *,
    event: str,
    started_at: float,
    **extra: object,
) -> None:
    logger.info(
        event,
        extra={
            'request_id': _request_id(request),
            'path': str(request.url.path),
            'duration_ms': round((perf_counter() - started_at) * 1000, 2),
            **extra,
        },
    )


async def _ensure_faculty_directory_role(
    *,
    request: Request,
    session: AsyncSession,
    user: User,
) -> RoleName | Response:
    roles = await fetch_role_names(session, user.id)
    if RoleName.UNIVERSITY_ADMIN in roles:
        return RoleName.UNIVERSITY_ADMIN
    if RoleName.DEPARTMENT_HEAD in roles:
        return RoleName.DEPARTMENT_HEAD
    return error_response(
        status_code=status.HTTP_403_FORBIDDEN,
        code='FORBIDDEN',
        message='You are not allowed to access the faculty directory.',
        request_id=_request_id(request),
    )


@router.get('', response_model=FacultyDirectoryListResponse)
async def list_faculty_directory(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: FacultyDirectoryService = Depends(get_faculty_directory_service),  # noqa: B008
    search: str | None = Query(default=None, min_length=1),
    department_id: int | None = Query(default=None, ge=1),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=5, ge=1, le=100),
) -> FacultyDirectoryListResponse | Response:
    role_name = await _ensure_faculty_directory_role(request=request, session=session, user=user)
    if isinstance(role_name, Response):
        return role_name
    try:
        return await service.list_faculty_directory(
            user=user,
            role_name=role_name,
            search=search,
            department_id=department_id,
            page=page,
            page_size=page_size,
        )
    except FacultyDirectoryAccessError as exc:
        return _error_response(request, exc=exc)


@router.get('/report-context', response_model=FacultyDirectoryResolvedReportContext)
async def resolve_report_context(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: FacultyDirectoryService = Depends(get_faculty_directory_service),  # noqa: B008
    token: str = Query(..., min_length=1),
) -> FacultyDirectoryResolvedReportContext | Response:
    role_name = await _ensure_faculty_directory_role(request=request, session=session, user=user)
    if isinstance(role_name, Response):
        return role_name
    try:
        return await service.resolve_report_context(user=user, token=token)
    except FacultyDirectoryAccessError as exc:
        return _error_response(request, exc=exc)


@router.get('/{faculty_id}', response_model=FacultyDirectoryDetailResponse)
async def get_faculty_directory_detail(
    request: Request,
    faculty_id: int,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: FacultyDirectoryService = Depends(get_faculty_directory_service),  # noqa: B008
    timeframe_id: int | None = Query(default=None, ge=1),
    academic_year_id: int | None = Query(default=None),
    semester_id: int | None = Query(default=None),
    period_id: int | None = Query(default=None, ge=1),
    evaluation_source: AnalysisResultEvaluatorSource = Query(  # noqa: B008
        default=AnalysisResultEvaluatorSource.COMBINED
    ),
    subject_id: int | None = Query(default=None, ge=1),
) -> FacultyDirectoryDetailResponse | Response:
    role_name = await _ensure_faculty_directory_role(request=request, session=session, user=user)
    if isinstance(role_name, Response):
        return role_name
    started_at = perf_counter()
    try:
        return await service.get_faculty_directory_detail(
            user=user,
            role_name=role_name,
            faculty_user_id=faculty_id,
            timeframe_id=timeframe_id,
            academic_year_id=academic_year_id,
            semester_id=semester_id,
            period_id=period_id,
            evaluation_source=evaluation_source,
            subject_id=subject_id,
        )
    except FacultyDirectoryAccessError as exc:
        return _error_response(request, exc=exc)
    finally:
        _log_latency(
            request,
            event='faculty_directory.detail.completed',
            started_at=started_at,
            faculty_user_id=faculty_id,
            timeframe_id=timeframe_id,
        )


@router.post(
    '/{faculty_id}/generate-report-context',
    response_model=FacultyDirectoryGenerateReportContextResponse,
)
async def generate_report_context(
    request: Request,
    faculty_id: int,
    payload: FacultyDirectoryGenerateReportContextRequest,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: FacultyDirectoryService = Depends(get_faculty_directory_service),  # noqa: B008
) -> FacultyDirectoryGenerateReportContextResponse | Response:
    role_name = await _ensure_faculty_directory_role(request=request, session=session, user=user)
    if isinstance(role_name, Response):
        return role_name
    try:
        return await service.create_generate_report_context(
            user=user,
            role_name=role_name,
            faculty_user_id=faculty_id,
            payload=payload,
        )
    except FacultyDirectoryAccessError as exc:
        return _error_response(request, exc=exc)
