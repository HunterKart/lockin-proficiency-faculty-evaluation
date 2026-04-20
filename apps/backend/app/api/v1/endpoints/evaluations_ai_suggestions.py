import io
from typing import Annotated

from fastapi import APIRouter, Body, Depends, Query, Request, Response, status
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.core.config import get_settings, settings
from app.core.rate_limiter import limiter
from app.db.session import get_session
from app.models.role import RoleName
from app.models.user import User
from app.schemas.evaluations.ai_suggestions import (
    AISuggestionSavedRunDetail,
    AISuggestionSavedRunListResponse,
    AISuggestionSavedRunStatusFilter,
    DepartmentHeadAISuggestionFacultyOptionsResponse,
    DepartmentHeadAISuggestionsGenerateRequest,
    DepartmentHeadAISuggestionsGenerateResponse,
    DepartmentHeadAISuggestionsListScope,
    DepartmentHeadAISuggestionsReadinessRequest,
    DepartmentHeadAISuggestionsReadinessResponse,
    FacultyAISuggestionsGenerateRequest,
    FacultyAISuggestionsGenerateResponse,
    FacultyAISuggestionsReadinessRequest,
    FacultyAISuggestionsReadinessResponse,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.evaluations.ai_suggestions import (
    AISuggestionsError,
    AISuggestionsExportError,
    AISuggestionsRequestError,
    DepartmentHeadAISuggestionsAccessError,
    DepartmentHeadAISuggestionsService,
    FacultyAISuggestionsAccessError,
    FacultyAISuggestionsService,
)

router = APIRouter(prefix='/ai-suggestions', tags=['Evaluation AI Suggestions'])

SessionUser = Annotated[User, Depends(require_session_user)]


def get_ai_suggestions_service(
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> DepartmentHeadAISuggestionsService:
    return DepartmentHeadAISuggestionsService(session=session, settings=get_settings())


def get_faculty_ai_suggestions_service(
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> FacultyAISuggestionsService:
    return FacultyAISuggestionsService(session=session, settings=get_settings())


def _request_id(request: Request) -> str | None:
    return getattr(request.state, 'request_id', None)


def _error_response(
    request: Request,
    *,
    status_code: int,
    code: str,
    message: str,
    meta: dict[str, object] | None = None,
) -> Response:
    return error_response(
        status_code=status_code,
        code=code,
        message=message,
        request_id=_request_id(request),
        meta=meta,
    )


def _access_error_response(
    request: Request,
    *,
    exc: DepartmentHeadAISuggestionsAccessError | FacultyAISuggestionsAccessError,
) -> Response:
    return _error_response(
        request,
        status_code=exc.status_code,
        code=exc.code,
        message=exc.message,
    )


def _request_error_response(request: Request, *, exc: AISuggestionsRequestError) -> Response:
    return _error_response(
        request,
        status_code=exc.status_code,
        code=exc.code,
        message=exc.message,
        meta=exc.meta,
    )


async def _ensure_department_head(
    *,
    request: Request,
    session: AsyncSession,
    user: User,
) -> Response | None:
    if not get_settings().analysis_pipeline_enabled:
        return _error_response(
            request,
            status_code=status.HTTP_404_NOT_FOUND,
            code='ANALYSIS_PIPELINE_DISABLED',
            message=(
                'Evaluation analysis APIs are unavailable while the analysis pipeline flag is off.'
            ),
        )

    roles = await fetch_role_names(session, user.id)
    if RoleName.DEPARTMENT_HEAD not in roles:
        return _error_response(
            request,
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to access department head AI suggestions.',
        )
    return None


async def _ensure_faculty(
    *,
    request: Request,
    session: AsyncSession,
    user: User,
) -> Response | None:
    if not get_settings().analysis_pipeline_enabled:
        return _error_response(
            request,
            status_code=status.HTTP_404_NOT_FOUND,
            code='ANALYSIS_PIPELINE_DISABLED',
            message=(
                'Evaluation analysis APIs are unavailable while the analysis pipeline flag is off.'
            ),
        )

    roles = await fetch_role_names(session, user.id)
    if RoleName.FACULTY not in roles:
        return _error_response(
            request,
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to access faculty AI suggestions.',
        )
    return None


@router.get(
    '/department-head/faculty-options',
    response_model=DepartmentHeadAISuggestionFacultyOptionsResponse,
)
async def list_department_head_faculty_options(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: DepartmentHeadAISuggestionsService = Depends(get_ai_suggestions_service),  # noqa: B008
) -> DepartmentHeadAISuggestionFacultyOptionsResponse | Response:
    access_denied = await _ensure_department_head(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    try:
        return await service.list_faculty_options(user=user)
    except DepartmentHeadAISuggestionsAccessError as exc:
        return _access_error_response(request, exc=exc)


@router.get(
    '/department-head/readiness',
    response_model=DepartmentHeadAISuggestionsReadinessResponse,
)
async def get_department_head_ai_suggestions_readiness(
    request: Request,
    payload: Annotated[DepartmentHeadAISuggestionsReadinessRequest, Depends()],
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: DepartmentHeadAISuggestionsService = Depends(get_ai_suggestions_service),  # noqa: B008
) -> DepartmentHeadAISuggestionsReadinessResponse | Response:
    access_denied = await _ensure_department_head(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    try:
        return await service.get_department_head_readiness(user=user, payload=payload)
    except DepartmentHeadAISuggestionsAccessError as exc:
        return _access_error_response(request, exc=exc)
    except AISuggestionsRequestError as exc:
        return _request_error_response(request, exc=exc)


@router.get('/department-head/runs', response_model=AISuggestionSavedRunListResponse)
async def list_department_head_saved_runs(
    request: Request,
    user: SessionUser,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=5, ge=1, le=100),
    status_filter: AISuggestionSavedRunStatusFilter = Query(  # noqa: B008
        default=AISuggestionSavedRunStatusFilter.ALL,
        alias='status',
    ),
    scope: DepartmentHeadAISuggestionsListScope = Query(  # noqa: B008
        default=DepartmentHeadAISuggestionsListScope.ALL
    ),
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: DepartmentHeadAISuggestionsService = Depends(get_ai_suggestions_service),  # noqa: B008
) -> AISuggestionSavedRunListResponse | Response:
    access_denied = await _ensure_department_head(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    try:
        return await service.list_saved_runs(
            user=user,
            page=page,
            page_size=page_size,
            status=status_filter,
            scope=scope,
        )
    except DepartmentHeadAISuggestionsAccessError as exc:
        return _access_error_response(request, exc=exc)
    except AISuggestionsRequestError as exc:
        return _request_error_response(request, exc=exc)


@router.get('/department-head/runs/{run_id}', response_model=AISuggestionSavedRunDetail)
async def get_department_head_saved_run_detail(
    request: Request,
    run_id: int,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: DepartmentHeadAISuggestionsService = Depends(get_ai_suggestions_service),  # noqa: B008
) -> AISuggestionSavedRunDetail | Response:
    access_denied = await _ensure_department_head(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    try:
        return await service.get_saved_run_detail(user=user, run_id=run_id)
    except DepartmentHeadAISuggestionsAccessError as exc:
        return _access_error_response(request, exc=exc)
    except AISuggestionsRequestError as exc:
        return _request_error_response(request, exc=exc)


@router.post('/department-head/runs/{run_id}/archive', response_model=AISuggestionSavedRunDetail)
async def archive_department_head_saved_run(
    request: Request,
    run_id: int,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: DepartmentHeadAISuggestionsService = Depends(get_ai_suggestions_service),  # noqa: B008
) -> AISuggestionSavedRunDetail | Response:
    access_denied = await _ensure_department_head(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    try:
        return await service.archive_saved_run(user=user, run_id=run_id)
    except DepartmentHeadAISuggestionsAccessError as exc:
        return _access_error_response(request, exc=exc)
    except AISuggestionsRequestError as exc:
        return _request_error_response(request, exc=exc)


@router.delete('/department-head/runs/{run_id}', status_code=status.HTTP_204_NO_CONTENT)
async def delete_department_head_saved_run(
    request: Request,
    run_id: int,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: DepartmentHeadAISuggestionsService = Depends(get_ai_suggestions_service),  # noqa: B008
) -> Response:
    access_denied = await _ensure_department_head(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    try:
        await service.delete_saved_run(user=user, run_id=run_id)
    except DepartmentHeadAISuggestionsAccessError as exc:
        return _access_error_response(request, exc=exc)
    except AISuggestionsRequestError as exc:
        return _request_error_response(request, exc=exc)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get('/department-head/runs/{run_id}/export/pdf')
async def export_department_head_saved_run_pdf(
    request: Request,
    run_id: int,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: DepartmentHeadAISuggestionsService = Depends(get_ai_suggestions_service),  # noqa: B008
) -> Response:
    access_denied = await _ensure_department_head(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    try:
        export_result = await service.export_saved_run_pdf(user=user, run_id=run_id)
    except DepartmentHeadAISuggestionsAccessError as exc:
        return _access_error_response(request, exc=exc)
    except AISuggestionsRequestError as exc:
        return _request_error_response(request, exc=exc)
    except AISuggestionsExportError as exc:
        return _error_response(
            request,
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code='AI_SUGGESTIONS_EXPORT_UNAVAILABLE',
            message=str(exc),
        )

    response = StreamingResponse(
        io.BytesIO(export_result.payload),
        media_type=export_result.content_type,
    )
    response.headers['Content-Disposition'] = f'attachment; filename="{export_result.filename}"'
    return response


@router.post(
    '/department-head/generate',
    response_model=DepartmentHeadAISuggestionsGenerateResponse,
)
@limiter.limit(settings.ai_suggestions_generate_rate_limit)
async def generate_department_head_ai_suggestions(
    request: Request,
    payload: Annotated[DepartmentHeadAISuggestionsGenerateRequest, Body(...)],
    user: User = Depends(require_session_user),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: DepartmentHeadAISuggestionsService = Depends(get_ai_suggestions_service),  # noqa: B008
) -> DepartmentHeadAISuggestionsGenerateResponse | Response:
    access_denied = await _ensure_department_head(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    try:
        return await service.generate_department_head_suggestions(user=user, payload=payload)
    except DepartmentHeadAISuggestionsAccessError as exc:
        return _access_error_response(request, exc=exc)
    except AISuggestionsRequestError as exc:
        return _request_error_response(request, exc=exc)
    except AISuggestionsError:
        return _error_response(
            request,
            status_code=status.HTTP_502_BAD_GATEWAY,
            code='AI_SUGGESTIONS_GENERATION_FAILED',
            message='AI Suggestions could not be generated right now. Please try again later.',
        )


@router.get('/faculty/readiness', response_model=FacultyAISuggestionsReadinessResponse)
async def get_faculty_ai_suggestions_readiness(
    request: Request,
    payload: Annotated[FacultyAISuggestionsReadinessRequest, Depends()],
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: FacultyAISuggestionsService = Depends(get_faculty_ai_suggestions_service),  # noqa: B008
) -> FacultyAISuggestionsReadinessResponse | Response:
    access_denied = await _ensure_faculty(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    try:
        return await service.get_faculty_readiness(user=user, payload=payload)
    except FacultyAISuggestionsAccessError as exc:
        return _access_error_response(request, exc=exc)
    except AISuggestionsRequestError as exc:
        return _request_error_response(request, exc=exc)


@router.get('/faculty/runs', response_model=AISuggestionSavedRunListResponse)
async def list_faculty_saved_runs(
    request: Request,
    user: SessionUser,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=5, ge=1, le=100),
    status_filter: AISuggestionSavedRunStatusFilter = Query(  # noqa: B008
        default=AISuggestionSavedRunStatusFilter.ALL,
        alias='status',
    ),
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: FacultyAISuggestionsService = Depends(get_faculty_ai_suggestions_service),  # noqa: B008
) -> AISuggestionSavedRunListResponse | Response:
    access_denied = await _ensure_faculty(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    try:
        return await service.list_saved_runs(
            user=user,
            page=page,
            page_size=page_size,
            status=status_filter,
        )
    except FacultyAISuggestionsAccessError as exc:
        return _access_error_response(request, exc=exc)
    except AISuggestionsRequestError as exc:
        return _request_error_response(request, exc=exc)


@router.get('/faculty/runs/{run_id}', response_model=AISuggestionSavedRunDetail)
async def get_faculty_saved_run_detail(
    request: Request,
    run_id: int,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: FacultyAISuggestionsService = Depends(get_faculty_ai_suggestions_service),  # noqa: B008
) -> AISuggestionSavedRunDetail | Response:
    access_denied = await _ensure_faculty(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    try:
        return await service.get_saved_run_detail(user=user, run_id=run_id)
    except FacultyAISuggestionsAccessError as exc:
        return _access_error_response(request, exc=exc)
    except AISuggestionsRequestError as exc:
        return _request_error_response(request, exc=exc)


@router.post('/faculty/runs/{run_id}/archive', response_model=AISuggestionSavedRunDetail)
async def archive_faculty_saved_run(
    request: Request,
    run_id: int,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: FacultyAISuggestionsService = Depends(get_faculty_ai_suggestions_service),  # noqa: B008
) -> AISuggestionSavedRunDetail | Response:
    access_denied = await _ensure_faculty(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    try:
        return await service.archive_saved_run(user=user, run_id=run_id)
    except FacultyAISuggestionsAccessError as exc:
        return _access_error_response(request, exc=exc)
    except AISuggestionsRequestError as exc:
        return _request_error_response(request, exc=exc)


@router.delete('/faculty/runs/{run_id}', status_code=status.HTTP_204_NO_CONTENT)
async def delete_faculty_saved_run(
    request: Request,
    run_id: int,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: FacultyAISuggestionsService = Depends(get_faculty_ai_suggestions_service),  # noqa: B008
) -> Response:
    access_denied = await _ensure_faculty(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    try:
        await service.delete_saved_run(user=user, run_id=run_id)
    except FacultyAISuggestionsAccessError as exc:
        return _access_error_response(request, exc=exc)
    except AISuggestionsRequestError as exc:
        return _request_error_response(request, exc=exc)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get('/faculty/runs/{run_id}/export/pdf')
async def export_faculty_saved_run_pdf(
    request: Request,
    run_id: int,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: FacultyAISuggestionsService = Depends(get_faculty_ai_suggestions_service),  # noqa: B008
) -> Response:
    access_denied = await _ensure_faculty(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    try:
        export_result = await service.export_saved_run_pdf(user=user, run_id=run_id)
    except FacultyAISuggestionsAccessError as exc:
        return _access_error_response(request, exc=exc)
    except AISuggestionsRequestError as exc:
        return _request_error_response(request, exc=exc)
    except AISuggestionsExportError as exc:
        return _error_response(
            request,
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code='AI_SUGGESTIONS_EXPORT_UNAVAILABLE',
            message=str(exc),
        )

    response = StreamingResponse(
        io.BytesIO(export_result.payload),
        media_type=export_result.content_type,
    )
    response.headers['Content-Disposition'] = f'attachment; filename="{export_result.filename}"'
    return response


@router.post(
    '/faculty/generate',
    response_model=FacultyAISuggestionsGenerateResponse,
)
@limiter.limit(settings.ai_suggestions_generate_rate_limit)
async def generate_faculty_ai_suggestions(
    request: Request,
    payload: Annotated[FacultyAISuggestionsGenerateRequest, Body(...)],
    user: User = Depends(require_session_user),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: FacultyAISuggestionsService = Depends(get_faculty_ai_suggestions_service),  # noqa: B008
) -> FacultyAISuggestionsGenerateResponse | Response:
    access_denied = await _ensure_faculty(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied
    try:
        return await service.generate_faculty_suggestions(user=user, payload=payload)
    except FacultyAISuggestionsAccessError as exc:
        return _access_error_response(request, exc=exc)
    except AISuggestionsRequestError as exc:
        return _request_error_response(request, exc=exc)
    except AISuggestionsError:
        return _error_response(
            request,
            status_code=status.HTTP_502_BAD_GATEWAY,
            code='AI_SUGGESTIONS_GENERATION_FAILED',
            message='AI Suggestions could not be generated right now. Please try again later.',
        )
