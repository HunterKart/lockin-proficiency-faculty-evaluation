from __future__ import annotations

import logging
from time import perf_counter
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.core.config import get_settings
from app.db.session import get_session
from app.models.role import RoleName
from app.models.user import User
from app.schemas.evaluations.analysis_results import (
    AnalysisOpenEndedResponsesPage,
    AnalysisResultDepartmentScope,
    AnalysisResultEvaluatorSource,
    AnalysisResultUniversityScope,
    DepartmentDashboardResponse,
    DepartmentDetailResponse,
    DepartmentOverviewResponse,
    DepartmentRecordsResponse,
    DepartmentSummaryResponse,
    DepartmentTemplateDetailResponse,
    FacultyDashboardResponse,
    FacultyDetailResponse,
    FacultyOverviewResponse,
    FacultyRecordsResponse,
    FacultySummaryResponse,
    FacultyTemplateDetailResponse,
    UniversityDashboardResponse,
    UniversityDetailResponse,
    UniversityOverviewResponse,
    UniversityRecordsResponse,
    UniversitySummaryResponse,
    UniversityTemplateDetailResponse,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.evaluations.analysis_results import EvaluationAnalysisResultsService

router = APIRouter(prefix='/evaluations/analysis/results', tags=['Evaluation Analysis Results'])
logger = logging.getLogger(__name__)

SessionUser = Annotated[User, Depends(require_session_user)]


def get_analysis_results_service(
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EvaluationAnalysisResultsService:
    return EvaluationAnalysisResultsService(session=session, settings=get_settings())


def _request_id(request: Request) -> str | None:
    return getattr(request.state, 'request_id', None)


def _analysis_disabled_response(request: Request) -> Response:
    return error_response(
        status_code=status.HTTP_404_NOT_FOUND,
        code='ANALYSIS_PIPELINE_DISABLED',
        message='Evaluation analysis APIs are unavailable while the analysis pipeline flag is off.',
        request_id=_request_id(request),
    )


def _validation_error_response(request: Request, *, message: str) -> Response:
    return error_response(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        code='INVALID_ANALYSIS_RESULTS_QUERY',
        message=message,
        request_id=_request_id(request),
    )


def _not_found_response(request: Request, *, message: str) -> Response:
    return error_response(
        status_code=status.HTTP_404_NOT_FOUND,
        code='ANALYSIS_SCOPE_UNAVAILABLE',
        message=message,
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


async def _ensure_scope_access(
    *,
    request: Request,
    session: AsyncSession,
    user: User,
    allowed_roles: set[RoleName],
    message: str,
) -> Response | None:
    if not get_settings().analysis_pipeline_enabled:
        return _analysis_disabled_response(request)

    roles = await fetch_role_names(session, user.id)
    if roles.isdisjoint(allowed_roles):
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message=message,
            request_id=_request_id(request),
        )
    return None


@router.get('/faculty/summary', response_model=FacultySummaryResponse)
async def get_faculty_result_summary(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    timeframe_id: int | None = Query(default=None, ge=1),
    source_kind: Literal['live_period', 'historical_archive'] | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
    evaluator_source: AnalysisResultEvaluatorSource = Query(  # noqa: B008
        default=AnalysisResultEvaluatorSource.COMBINED
    ),
) -> FacultySummaryResponse | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.FACULTY, RoleName.DEPARTMENT_HEAD},
        message='You are not allowed to view faculty evaluation analysis results.',
    )
    if access_denied is not None:
        return access_denied

    return await service.get_faculty_summary(
        user=user,
        timeframe_id=timeframe_id,
        source_kind=source_kind,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
        evaluator_source=evaluator_source,
    )


@router.get('/faculty/detail', response_model=FacultyDetailResponse)
async def get_faculty_result_detail(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    timeframe_id: int | None = Query(default=None, ge=1),
    source_kind: Literal['live_period', 'historical_archive'] | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
    evaluator_source: AnalysisResultEvaluatorSource = Query(  # noqa: B008
        default=AnalysisResultEvaluatorSource.COMBINED
    ),
) -> FacultyDetailResponse | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.FACULTY, RoleName.DEPARTMENT_HEAD},
        message='You are not allowed to view faculty evaluation analysis details.',
    )
    if access_denied is not None:
        return access_denied

    return await service.get_faculty_detail(
        user=user,
        timeframe_id=timeframe_id,
        source_kind=source_kind,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
        evaluator_source=evaluator_source,
    )


@router.get('/faculty/records', response_model=FacultyRecordsResponse)
async def get_faculty_result_records(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=5, ge=1, le=100),
    search: str | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
) -> FacultyRecordsResponse | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.FACULTY, RoleName.DEPARTMENT_HEAD},
        message='You are not allowed to view faculty evaluation analysis records.',
    )
    if access_denied is not None:
        return access_denied

    return await service.get_faculty_records(
        user=user,
        page=page,
        page_size=page_size,
        search=search,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
    )


@router.get('/faculty/dashboard', response_model=FacultyDashboardResponse)
async def get_faculty_result_dashboard(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    period_id: int | None = Query(default=None, ge=1),
    source_kind: Literal['live_period', 'historical_archive'] | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
) -> FacultyDashboardResponse | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.FACULTY, RoleName.DEPARTMENT_HEAD},
        message='You are not allowed to view faculty dashboard analysis results.',
    )
    if access_denied is not None:
        return access_denied

    return await service.get_faculty_dashboard(
        user=user,
        period_id=period_id,
        source_kind=source_kind,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
    )


@router.get('/faculty/overview', response_model=FacultyOverviewResponse)
async def get_faculty_result_overview(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    timeframe_id: int | None = Query(default=None, ge=1),
    source_kind: Literal['live_period', 'historical_archive'] | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
) -> FacultyOverviewResponse | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.FACULTY, RoleName.DEPARTMENT_HEAD},
        message='You are not allowed to view faculty evaluation analysis overview.',
    )
    if access_denied is not None:
        return access_denied

    return await service.get_faculty_overview(
        user=user,
        timeframe_id=timeframe_id,
        source_kind=source_kind,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
    )


@router.get('/faculty/template-detail', response_model=FacultyTemplateDetailResponse)
async def get_faculty_template_detail(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    timeframe_id: int | None = Query(default=None, ge=1),
    source_kind: Literal['live_period', 'historical_archive'] | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
    evaluator_source: AnalysisResultEvaluatorSource = Query(  # noqa: B008
        default=AnalysisResultEvaluatorSource.COMBINED
    ),
    subject_id: int | None = Query(default=None, ge=1),
) -> FacultyTemplateDetailResponse | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.FACULTY, RoleName.DEPARTMENT_HEAD},
        message='You are not allowed to view faculty template-based analysis details.',
    )
    if access_denied is not None:
        return access_denied
    if subject_id is not None and evaluator_source is AnalysisResultEvaluatorSource.DEPARTMENT_HEAD:
        return _validation_error_response(
            request,
            message='Subject filtering is only available for combined or student template detail.',
        )

    return await service.get_faculty_template_detail(
        user=user,
        timeframe_id=timeframe_id,
        source_kind=source_kind,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
        evaluator_source=evaluator_source,
        subject_id=subject_id,
    )


@router.get('/faculty/open-ended-responses', response_model=AnalysisOpenEndedResponsesPage)
async def get_faculty_open_ended_responses(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    timeframe_id: int | None = Query(default=None, ge=1),
    source_kind: Literal['live_period', 'historical_archive'] | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
    evaluator_source: AnalysisResultEvaluatorSource = Query(  # noqa: B008
        default=AnalysisResultEvaluatorSource.COMBINED
    ),
    subject_id: int | None = Query(default=None, ge=1),
    template_question_id: int | None = Query(default=None, ge=1),
    sentiment: Literal['positive', 'neutral', 'negative'] | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=5, ge=1, le=100),
) -> AnalysisOpenEndedResponsesPage | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.FACULTY, RoleName.DEPARTMENT_HEAD},
        message='You are not allowed to view faculty open-ended evaluation responses.',
    )
    if access_denied is not None:
        return access_denied
    if subject_id is not None and evaluator_source is AnalysisResultEvaluatorSource.DEPARTMENT_HEAD:
        return _validation_error_response(
            request,
            message=(
                'Subject filtering is only available for combined or student open-ended responses.'
            ),
        )

    return await service.get_faculty_open_ended_responses(
        user=user,
        timeframe_id=timeframe_id,
        source_kind=source_kind,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
        evaluator_source=evaluator_source,
        subject_id=subject_id,
        template_question_id=template_question_id,
        sentiment=sentiment,
        page=page,
        page_size=page_size,
    )


@router.get('/department/summary', response_model=DepartmentSummaryResponse)
async def get_department_result_summary(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    timeframe_id: int | None = Query(default=None, ge=1),
    source_kind: Literal['live_period', 'historical_archive'] | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
    evaluator_source: AnalysisResultEvaluatorSource = Query(  # noqa: B008
        default=AnalysisResultEvaluatorSource.COMBINED
    ),
) -> DepartmentSummaryResponse | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.DEPARTMENT_HEAD},
        message='You are not allowed to view department evaluation analysis results.',
    )
    if access_denied is not None:
        return access_denied
    if user.department_id is None:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='ANALYSIS_SCOPE_UNAVAILABLE',
            message='Your account is not assigned to a department analysis scope.',
            request_id=_request_id(request),
        )

    return await service.get_department_summary(
        user=user,
        timeframe_id=timeframe_id,
        source_kind=source_kind,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
        evaluator_source=evaluator_source,
    )


@router.get('/department/detail', response_model=DepartmentDetailResponse)
async def get_department_result_detail(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    timeframe_id: int | None = Query(default=None, ge=1),
    source_kind: Literal['live_period', 'historical_archive'] | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
    evaluator_source: AnalysisResultEvaluatorSource = Query(  # noqa: B008
        default=AnalysisResultEvaluatorSource.COMBINED
    ),
) -> DepartmentDetailResponse | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.DEPARTMENT_HEAD},
        message='You are not allowed to view department evaluation analysis details.',
    )
    if access_denied is not None:
        return access_denied
    if user.department_id is None:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='ANALYSIS_SCOPE_UNAVAILABLE',
            message='Your account is not assigned to a department analysis scope.',
            request_id=_request_id(request),
        )

    return await service.get_department_detail(
        user=user,
        timeframe_id=timeframe_id,
        source_kind=source_kind,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
        evaluator_source=evaluator_source,
    )


@router.get('/department/records', response_model=DepartmentRecordsResponse)
async def get_department_result_records(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=5, ge=1, le=100),
    search: str | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
) -> DepartmentRecordsResponse | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.DEPARTMENT_HEAD},
        message='You are not allowed to view department evaluation analysis records.',
    )
    if access_denied is not None:
        return access_denied
    if user.department_id is None:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='ANALYSIS_SCOPE_UNAVAILABLE',
            message='Your account is not assigned to a department analysis scope.',
            request_id=_request_id(request),
        )

    return await service.get_department_records(
        user=user,
        page=page,
        page_size=page_size,
        search=search,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
    )


@router.get('/department/dashboard', response_model=DepartmentDashboardResponse)
async def get_department_result_dashboard(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    period_id: int | None = Query(default=None, ge=1),
    source_kind: Literal['live_period', 'historical_archive'] | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
    scope: AnalysisResultDepartmentScope = Query(  # noqa: B008
        default=AnalysisResultDepartmentScope.DEPARTMENT
    ),
) -> DepartmentDashboardResponse | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.DEPARTMENT_HEAD},
        message='You are not allowed to view department dashboard analysis results.',
    )
    if access_denied is not None:
        return access_denied
    if user.department_id is None:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='ANALYSIS_SCOPE_UNAVAILABLE',
            message='Your account is not assigned to a department analysis scope.',
            request_id=_request_id(request),
        )

    return await service.get_department_dashboard(
        user=user,
        period_id=period_id,
        source_kind=source_kind,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
        scope=scope,
    )


@router.get('/department/overview', response_model=DepartmentOverviewResponse)
async def get_department_result_overview(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    timeframe_id: int | None = Query(default=None, ge=1),
    source_kind: Literal['live_period', 'historical_archive'] | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
    scope: AnalysisResultDepartmentScope = Query(  # noqa: B008
        default=AnalysisResultDepartmentScope.DEPARTMENT
    ),
) -> DepartmentOverviewResponse | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.DEPARTMENT_HEAD},
        message='You are not allowed to view department evaluation analysis overview.',
    )
    if access_denied is not None:
        return access_denied
    if user.department_id is None:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='ANALYSIS_SCOPE_UNAVAILABLE',
            message='Your account is not assigned to a department analysis scope.',
            request_id=_request_id(request),
        )

    return await service.get_department_overview(
        user=user,
        timeframe_id=timeframe_id,
        source_kind=source_kind,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
        scope=scope,
    )


@router.get('/department/template-detail', response_model=DepartmentTemplateDetailResponse)
async def get_department_template_detail(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    timeframe_id: int | None = Query(default=None, ge=1),
    source_kind: Literal['live_period', 'historical_archive'] | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
    scope: AnalysisResultDepartmentScope = Query(  # noqa: B008
        default=AnalysisResultDepartmentScope.DEPARTMENT
    ),
    evaluator_source: AnalysisResultEvaluatorSource = Query(  # noqa: B008
        default=AnalysisResultEvaluatorSource.COMBINED
    ),
    subject_id: int | None = Query(default=None, ge=1),
) -> DepartmentTemplateDetailResponse | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.DEPARTMENT_HEAD},
        message='You are not allowed to view department template-based analysis details.',
    )
    if access_denied is not None:
        return access_denied
    if user.department_id is None:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='ANALYSIS_SCOPE_UNAVAILABLE',
            message='Your account is not assigned to a department analysis scope.',
            request_id=_request_id(request),
        )
    if scope is AnalysisResultDepartmentScope.DEPARTMENT and subject_id is not None:
        return _validation_error_response(
            request,
            message='Subject filtering is only available for self scope template detail.',
        )
    if (
        scope is AnalysisResultDepartmentScope.SELF
        and subject_id is not None
        and evaluator_source is AnalysisResultEvaluatorSource.DEPARTMENT_HEAD
    ):
        return _validation_error_response(
            request,
            message='Subject filtering is only available for combined or student template detail.',
        )

    return await service.get_department_template_detail(
        user=user,
        timeframe_id=timeframe_id,
        source_kind=source_kind,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
        scope=scope,
        evaluator_source=evaluator_source,
        subject_id=subject_id,
    )


@router.get('/department/open-ended-responses', response_model=AnalysisOpenEndedResponsesPage)
async def get_department_open_ended_responses(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    timeframe_id: int | None = Query(default=None, ge=1),
    source_kind: Literal['live_period', 'historical_archive'] | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
    scope: AnalysisResultDepartmentScope = Query(  # noqa: B008
        default=AnalysisResultDepartmentScope.DEPARTMENT
    ),
    evaluator_source: AnalysisResultEvaluatorSource = Query(  # noqa: B008
        default=AnalysisResultEvaluatorSource.COMBINED
    ),
    subject_id: int | None = Query(default=None, ge=1),
    template_question_id: int | None = Query(default=None, ge=1),
    sentiment: Literal['positive', 'neutral', 'negative'] | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=5, ge=1, le=100),
) -> AnalysisOpenEndedResponsesPage | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.DEPARTMENT_HEAD},
        message='You are not allowed to view department open-ended evaluation responses.',
    )
    if access_denied is not None:
        return access_denied
    if user.department_id is None:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='ANALYSIS_SCOPE_UNAVAILABLE',
            message='Your account is not assigned to a department analysis scope.',
            request_id=_request_id(request),
        )
    if scope is AnalysisResultDepartmentScope.DEPARTMENT and subject_id is not None:
        return _validation_error_response(
            request,
            message='Subject filtering is only available for self scope open-ended responses.',
        )
    if (
        scope is AnalysisResultDepartmentScope.SELF
        and subject_id is not None
        and evaluator_source is AnalysisResultEvaluatorSource.DEPARTMENT_HEAD
    ):
        return _validation_error_response(
            request,
            message=(
                'Subject filtering is only available for combined or student open-ended responses.'
            ),
        )

    return await service.get_department_open_ended_responses(
        user=user,
        timeframe_id=timeframe_id,
        source_kind=source_kind,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
        scope=scope,
        evaluator_source=evaluator_source,
        subject_id=subject_id,
        template_question_id=template_question_id,
        sentiment=sentiment,
        page=page,
        page_size=page_size,
    )


@router.get('/university/summary', response_model=UniversitySummaryResponse)
async def get_university_result_summary(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    timeframe_id: int | None = Query(default=None, ge=1),
    source_kind: Literal['live_period', 'historical_archive'] | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
    evaluator_source: AnalysisResultEvaluatorSource = Query(  # noqa: B008
        default=AnalysisResultEvaluatorSource.COMBINED
    ),
) -> UniversitySummaryResponse | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.UNIVERSITY_ADMIN},
        message='You are not allowed to view university evaluation analysis results.',
    )
    if access_denied is not None:
        return access_denied

    return await service.get_university_summary(
        user=user,
        timeframe_id=timeframe_id,
        source_kind=source_kind,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
        evaluator_source=evaluator_source,
    )


@router.get('/university/detail', response_model=UniversityDetailResponse)
async def get_university_result_detail(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    timeframe_id: int | None = Query(default=None, ge=1),
    source_kind: Literal['live_period', 'historical_archive'] | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
    evaluator_source: AnalysisResultEvaluatorSource = Query(  # noqa: B008
        default=AnalysisResultEvaluatorSource.COMBINED
    ),
) -> UniversityDetailResponse | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.UNIVERSITY_ADMIN},
        message='You are not allowed to view university evaluation analysis details.',
    )
    if access_denied is not None:
        return access_denied

    return await service.get_university_detail(
        user=user,
        timeframe_id=timeframe_id,
        source_kind=source_kind,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
        evaluator_source=evaluator_source,
    )


@router.get('/university/records', response_model=UniversityRecordsResponse)
async def get_university_result_records(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=5, ge=1, le=100),
    search: str | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
) -> UniversityRecordsResponse | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.UNIVERSITY_ADMIN},
        message='You are not allowed to view university evaluation analysis records.',
    )
    if access_denied is not None:
        return access_denied

    return await service.get_university_records(
        user=user,
        page=page,
        page_size=page_size,
        search=search,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
    )


@router.get('/university/dashboard', response_model=UniversityDashboardResponse)
async def get_university_result_dashboard(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    period_id: int | None = Query(default=None, ge=1),
    source_kind: Literal['live_period', 'historical_archive'] | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
    scope: AnalysisResultUniversityScope = Query(  # noqa: B008
        default=AnalysisResultUniversityScope.UNIVERSITY
    ),
    department_id: int | None = Query(default=None, ge=1),
) -> UniversityDashboardResponse | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.UNIVERSITY_ADMIN},
        message='You are not allowed to view university dashboard analysis results.',
    )
    if access_denied is not None:
        return access_denied
    if scope is AnalysisResultUniversityScope.DEPARTMENT and department_id is None:
        return _validation_error_response(
            request,
            message='Department scope requires a department_id query parameter.',
        )

    started_at = perf_counter()
    response = None
    try:
        response = await service.get_university_dashboard(
            user=user,
            period_id=period_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
            scope=scope,
            department_id=department_id,
        )
    finally:
        _log_latency(
            request,
            event='analysis_results.university_dashboard.completed',
            started_at=started_at,
            scope=scope.value,
            department_id=department_id,
        )
    if response is None:
        return _not_found_response(
            request,
            message='The selected department is not available in your university analysis scope.',
        )
    return response


@router.get('/university/open-ended-responses', response_model=AnalysisOpenEndedResponsesPage)
async def get_university_open_ended_responses(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    timeframe_id: int | None = Query(default=None, ge=1),
    source_kind: Literal['live_period', 'historical_archive'] | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
    scope: AnalysisResultUniversityScope = Query(  # noqa: B008
        default=AnalysisResultUniversityScope.UNIVERSITY
    ),
    department_id: int | None = Query(default=None, ge=1),
    evaluator_source: AnalysisResultEvaluatorSource = Query(  # noqa: B008
        default=AnalysisResultEvaluatorSource.COMBINED
    ),
    template_question_id: int | None = Query(default=None, ge=1),
    sentiment: Literal['positive', 'neutral', 'negative'] | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=5, ge=1, le=100),
) -> AnalysisOpenEndedResponsesPage | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.UNIVERSITY_ADMIN},
        message='You are not allowed to view university open-ended evaluation responses.',
    )
    if access_denied is not None:
        return access_denied
    if scope is AnalysisResultUniversityScope.DEPARTMENT and department_id is None:
        return _validation_error_response(
            request,
            message='Department scope requires a department_id query parameter.',
        )
    if scope is AnalysisResultUniversityScope.UNIVERSITY and (
        evaluator_source is not AnalysisResultEvaluatorSource.COMBINED
    ):
        return _validation_error_response(
            request,
            message='University open-ended responses only support the combined evaluator source.',
        )

    response = await service.get_university_open_ended_responses(
        user=user,
        timeframe_id=timeframe_id,
        source_kind=source_kind,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
        scope=scope,
        department_id=department_id,
        evaluator_source=evaluator_source,
        template_question_id=template_question_id,
        sentiment=sentiment,
        page=page,
        page_size=page_size,
    )
    if response is None:
        return _not_found_response(
            request,
            message='The selected department is not available in your university analysis scope.',
        )
    return response


@router.get('/university/overview', response_model=UniversityOverviewResponse)
async def get_university_result_overview(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    timeframe_id: int | None = Query(default=None, ge=1),
    source_kind: Literal['live_period', 'historical_archive'] | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
    scope: AnalysisResultUniversityScope = Query(  # noqa: B008
        default=AnalysisResultUniversityScope.UNIVERSITY
    ),
    department_id: int | None = Query(default=None, ge=1),
) -> UniversityOverviewResponse | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.UNIVERSITY_ADMIN},
        message='You are not allowed to view university evaluation analysis overview.',
    )
    if access_denied is not None:
        return access_denied
    if scope is AnalysisResultUniversityScope.DEPARTMENT and department_id is None:
        return _validation_error_response(
            request,
            message='Department scope requires a department_id query parameter.',
        )

    started_at = perf_counter()
    response = None
    try:
        response = await service.get_university_overview(
            user=user,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
            scope=scope,
            department_id=department_id,
        )
    finally:
        _log_latency(
            request,
            event='analysis_results.university_overview.completed',
            started_at=started_at,
            scope=scope.value,
            department_id=department_id,
        )
    if response is None:
        return _not_found_response(
            request,
            message='The selected department is not available in your university analysis scope.',
        )
    return response


@router.get('/university/template-detail', response_model=UniversityTemplateDetailResponse)
async def get_university_template_detail(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    timeframe_id: int | None = Query(default=None, ge=1),
    source_kind: Literal['live_period', 'historical_archive'] | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
    scope: AnalysisResultUniversityScope = Query(  # noqa: B008
        default=AnalysisResultUniversityScope.UNIVERSITY
    ),
    department_id: int | None = Query(default=None, ge=1),
    evaluator_source: AnalysisResultEvaluatorSource = Query(  # noqa: B008
        default=AnalysisResultEvaluatorSource.COMBINED
    ),
) -> UniversityTemplateDetailResponse | Response:
    access_denied = await _ensure_scope_access(
        request=request,
        session=session,
        user=user,
        allowed_roles={RoleName.UNIVERSITY_ADMIN},
        message='You are not allowed to view university template-based analysis details.',
    )
    if access_denied is not None:
        return access_denied
    if scope is AnalysisResultUniversityScope.DEPARTMENT and department_id is None:
        return _validation_error_response(
            request,
            message='Department scope requires a department_id query parameter.',
        )
    if scope is AnalysisResultUniversityScope.UNIVERSITY and (
        evaluator_source is not AnalysisResultEvaluatorSource.COMBINED
    ):
        return _validation_error_response(
            request,
            message='University template detail only supports the combined evaluator source.',
        )

    started_at = perf_counter()
    response = None
    try:
        response = await service.get_university_template_detail(
            user=user,
            timeframe_id=timeframe_id,
            source_kind=source_kind,
            school_year_label=school_year_label,
            semester=semester,
            assessment_period=assessment_period,
            scope=scope,
            department_id=department_id,
            evaluator_source=evaluator_source,
        )
    finally:
        _log_latency(
            request,
            event='analysis_results.university_template_detail.completed',
            started_at=started_at,
            scope=scope.value,
            department_id=department_id,
            evaluator_source=evaluator_source.value,
        )
    if response is None:
        return _not_found_response(
            request,
            message='The selected department is not available in your university analysis scope.',
        )
    return response
