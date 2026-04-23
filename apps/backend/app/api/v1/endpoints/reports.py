from __future__ import annotations

import io
import logging
from time import perf_counter
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.core.config import get_settings
from app.db.session import get_session
from app.models.role import RoleName
from app.models.user import User
from app.schemas.evaluations.reports import (
    ReportAssessmentPeriod,
    ReportAvailableDepartmentsResponse,
    ReportAvailableSourcesResponse,
    ReportAvailableSubjectsResponse,
    ReportEvaluationSource,
    ReportGenerateRequest,
    ReportScope,
    ReportSemester,
    ReportSummaryPreviewRequest,
    ReportSummaryPreviewResponse,
    ReportTimeframeMap,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.evaluations.reports import (
    EvaluationReportsService,
    ReportsAccessError,
)

router = APIRouter(prefix='/reports', tags=['Reports'])
logger = logging.getLogger(__name__)

SessionUser = Annotated[User, Depends(require_session_user)]


def get_reports_service(
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EvaluationReportsService:
    return EvaluationReportsService(session=session, settings=get_settings())


def _request_id(request: Request) -> str | None:
    return getattr(request.state, 'request_id', None)


def _analysis_disabled_response(request: Request) -> Response:
    return error_response(
        status_code=status.HTTP_404_NOT_FOUND,
        code='ANALYSIS_PIPELINE_DISABLED',
        message='Report APIs are unavailable while the analysis pipeline flag is off.',
        request_id=_request_id(request),
    )


def _error_response(request: Request, *, exc: ReportsAccessError) -> Response:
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


async def _ensure_reports_role(
    *,
    request: Request,
    session: AsyncSession,
    user: User,
) -> RoleName | Response:
    if not get_settings().analysis_pipeline_enabled:
        return _analysis_disabled_response(request)

    roles = await fetch_role_names(session, user.id)
    if RoleName.UNIVERSITY_ADMIN in roles:
        return RoleName.UNIVERSITY_ADMIN
    if RoleName.DEPARTMENT_HEAD in roles:
        return RoleName.DEPARTMENT_HEAD
    if RoleName.FACULTY in roles:
        return RoleName.FACULTY
    return error_response(
        status_code=status.HTTP_403_FORBIDDEN,
        code='FORBIDDEN',
        message='You are not allowed to access Reports Center.',
        request_id=_request_id(request),
    )


def _scope_access_error(request: Request, *, scope: ReportScope) -> Response:
    label = {
        ReportScope.SELF: 'self',
        ReportScope.DEPARTMENT: 'department',
        ReportScope.UNIVERSITY: 'university',
    }[scope]
    return error_response(
        status_code=status.HTTP_403_FORBIDDEN,
        code='FORBIDDEN',
        message=f'You are not allowed to access {label} report scope.',
        request_id=_request_id(request),
    )


def _ensure_scope_access(
    *,
    request: Request,
    role_name: RoleName,
    scope: ReportScope,
) -> Response | None:
    if role_name == RoleName.UNIVERSITY_ADMIN:
        return None
    if role_name == RoleName.DEPARTMENT_HEAD and scope in {
        ReportScope.SELF,
        ReportScope.DEPARTMENT,
    }:
        return None
    if role_name == RoleName.FACULTY and scope == ReportScope.SELF:
        return None
    return _scope_access_error(request, scope=scope)


@router.get('/available-timeframes', response_model=ReportTimeframeMap)
async def get_available_timeframes(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationReportsService = Depends(get_reports_service),  # noqa: B008
    scope: ReportScope = Query(...),  # noqa: B008
    faculty_user_id: int | None = Query(default=None, ge=1),
    department_id: int | None = Query(default=None, ge=1),
    all_departments: bool = Query(default=False),
) -> ReportTimeframeMap | Response:
    role_name = await _ensure_reports_role(request=request, session=session, user=user)
    if isinstance(role_name, Response):
        return role_name
    scope_error = _ensure_scope_access(request=request, role_name=role_name, scope=scope)
    if scope_error is not None:
        return scope_error
    try:
        return await service.get_available_timeframes(
            user=user,
            role_name=role_name,
            scope=scope,
            faculty_user_id=faculty_user_id,
            department_id=department_id,
            all_departments=all_departments,
        )
    except ReportsAccessError as exc:
        return _error_response(request, exc=exc)


@router.get('/available-sources', response_model=ReportAvailableSourcesResponse)
async def get_available_sources(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationReportsService = Depends(get_reports_service),  # noqa: B008
    scope: ReportScope = Query(...),  # noqa: B008
    academic_year: str = Query(..., min_length=1),
    semester: ReportSemester | None = Query(default=None),  # noqa: B008
    period: ReportAssessmentPeriod | None = Query(default=None),  # noqa: B008
    faculty_user_id: int | None = Query(default=None, ge=1),
    department_id: int | None = Query(default=None, ge=1),
    all_departments: bool = Query(default=False),
) -> ReportAvailableSourcesResponse | Response:
    role_name = await _ensure_reports_role(request=request, session=session, user=user)
    if isinstance(role_name, Response):
        return role_name
    scope_error = _ensure_scope_access(request=request, role_name=role_name, scope=scope)
    if scope_error is not None:
        return scope_error
    try:
        return await service.get_available_sources(
            user=user,
            role_name=role_name,
            scope=scope,
            academic_year=academic_year,
            semester=semester,
            period=period,
            faculty_user_id=faculty_user_id,
            department_id=department_id,
            all_departments=all_departments,
        )
    except ReportsAccessError as exc:
        return _error_response(request, exc=exc)


@router.get('/available-subjects', response_model=ReportAvailableSubjectsResponse)
async def get_available_subjects(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationReportsService = Depends(get_reports_service),  # noqa: B008
    academic_year: str = Query(..., min_length=1),
    source: ReportEvaluationSource = Query(...),  # noqa: B008
    semester: ReportSemester | None = Query(default=None),  # noqa: B008
    period: ReportAssessmentPeriod | None = Query(default=None),  # noqa: B008
    faculty_user_id: int | None = Query(default=None, ge=1),
) -> ReportAvailableSubjectsResponse | Response:
    role_name = await _ensure_reports_role(request=request, session=session, user=user)
    if isinstance(role_name, Response):
        return role_name
    started_at = perf_counter()
    try:
        return await service.get_available_subjects(
            user=user,
            role_name=role_name,
            academic_year=academic_year,
            semester=semester,
            period=period,
            source=source,
            faculty_user_id=faculty_user_id,
        )
    except ReportsAccessError as exc:
        return _error_response(request, exc=exc)
    finally:
        _log_latency(
            request,
            event='reports.available_subjects.completed',
            started_at=started_at,
            source=source.value,
            faculty_user_id=faculty_user_id,
        )


@router.get('/available-departments', response_model=ReportAvailableDepartmentsResponse)
async def get_available_departments(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationReportsService = Depends(get_reports_service),  # noqa: B008
    academic_year: str | None = Query(default=None, min_length=1),
    semester: ReportSemester | None = Query(default=None),  # noqa: B008
    period: ReportAssessmentPeriod | None = Query(default=None),  # noqa: B008
) -> ReportAvailableDepartmentsResponse | Response:
    role_name = await _ensure_reports_role(request=request, session=session, user=user)
    if isinstance(role_name, Response):
        return role_name
    try:
        return await service.get_available_departments(
            user=user,
            role_name=role_name,
            academic_year=academic_year,
            semester=semester,
            period=period,
        )
    except ReportsAccessError as exc:
        return _error_response(request, exc=exc)


@router.post('/generate')
async def generate_report(
    request: Request,
    payload: ReportGenerateRequest,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationReportsService = Depends(get_reports_service),  # noqa: B008
) -> Response:
    role_name = await _ensure_reports_role(request=request, session=session, user=user)
    if isinstance(role_name, Response):
        return role_name
    scope_error = _ensure_scope_access(request=request, role_name=role_name, scope=payload.scope)
    if scope_error is not None:
        return scope_error
    try:
        export_result = await service.generate_report(
            user=user,
            role_name=role_name,
            payload=payload,
        )
    except ReportsAccessError as exc:
        return _error_response(request, exc=exc)

    response = StreamingResponse(
        io.BytesIO(export_result.payload),
        media_type=export_result.content_type,
    )
    response.headers['Content-Disposition'] = f'attachment; filename="{export_result.filename}"'
    return response


@router.post('/summary-preview', response_model=ReportSummaryPreviewResponse)
async def get_summary_preview(
    request: Request,
    payload: ReportSummaryPreviewRequest,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationReportsService = Depends(get_reports_service),  # noqa: B008
) -> ReportSummaryPreviewResponse | Response:
    role_name = await _ensure_reports_role(request=request, session=session, user=user)
    if isinstance(role_name, Response):
        return role_name
    scope_error = _ensure_scope_access(request=request, role_name=role_name, scope=payload.scope)
    if scope_error is not None:
        return scope_error
    try:
        return await service.get_summary_preview(
            user=user,
            role_name=role_name,
            payload=payload,
        )
    except ReportsAccessError as exc:
        return _error_response(request, exc=exc)
