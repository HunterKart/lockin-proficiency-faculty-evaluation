from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.core.config import get_settings
from app.db.session import get_session
from app.models.role import RoleName
from app.models.user import User
from app.schemas.evaluations.ai_suggestions import (
    DepartmentHeadAISuggestionFacultyOptionsResponse,
    DepartmentHeadAISuggestionsGenerateRequest,
    DepartmentHeadAISuggestionsGenerateResponse,
    FacultyAISuggestionsGenerateRequest,
    FacultyAISuggestionsGenerateResponse,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.evaluations.ai_suggestions import (
    AISuggestionsError,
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
) -> Response:
    return error_response(
        status_code=status_code,
        code=code,
        message=message,
        request_id=_request_id(request),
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
                'Evaluation analysis APIs are unavailable while the analysis pipeline '
                'flag is off.'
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
                'Evaluation analysis APIs are unavailable while the analysis pipeline '
                'flag is off.'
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


@router.post(
    '/department-head/generate',
    response_model=DepartmentHeadAISuggestionsGenerateResponse,
)
async def generate_department_head_ai_suggestions(
    request: Request,
    payload: DepartmentHeadAISuggestionsGenerateRequest,
    user: SessionUser,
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
    except AISuggestionsError:
        return _error_response(
            request,
            status_code=status.HTTP_502_BAD_GATEWAY,
            code='AI_SUGGESTIONS_GENERATION_FAILED',
            message='AI Suggestions could not be generated right now. Please try again later.',
        )


@router.post(
    '/faculty/generate',
    response_model=FacultyAISuggestionsGenerateResponse,
)
async def generate_faculty_ai_suggestions(
    request: Request,
    payload: FacultyAISuggestionsGenerateRequest,
    user: SessionUser,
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
    except AISuggestionsError:
        return _error_response(
            request,
            status_code=status.HTTP_502_BAD_GATEWAY,
            code='AI_SUGGESTIONS_GENERATION_FAILED',
            message='AI Suggestions could not be generated right now. Please try again later.',
        )
