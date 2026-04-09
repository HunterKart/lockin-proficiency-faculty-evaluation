from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.db.session import get_session
from app.models.user import User
from app.schemas.super_admin_university_directory import (
    UniversityAdminInvitationCreateRequest,
    UniversityDirectoryDetail,
    UniversityDirectoryListResponse,
    UniversityDirectoryStatusResponse,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.session_store import AuthSessionStore, get_session_store
from app.services.university_directory import (
    UniversityDirectoryError,
    bulk_deactivate_universities,
    ensure_super_admin_only,
    get_directory_university_detail,
    invite_university_admin,
    list_directory_universities,
    resend_university_admin_invitation,
    update_university_admin_status,
    update_university_status,
)

router = APIRouter(prefix='/super-admin/universities', tags=['super-admin-universities'])

SessionUser = Annotated[User, Depends(require_session_user)]


class DirectoryListParams(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra='forbid')

    search: str | None = None
    status: Literal['all', 'active', 'inactive'] = 'all'
    page: int = Field(1, ge=1)
    page_size: int = Field(25, alias='pageSize', ge=1, le=100)


class BulkDeactivateUniversitiesPayload(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra='forbid')

    university_ids: list[int] = Field(..., alias='universityIds', min_length=1, max_length=100)


class BulkDeactivateSkippedItem(BaseModel):
    id: int
    reason: str


class BulkDeactivateUniversitiesResponse(BaseModel):
    updated: list[int] = Field(default_factory=list)
    skipped: list[BulkDeactivateSkippedItem] = Field(default_factory=list)


def _error_response(exc: UniversityDirectoryError, request_id: str | None) -> JSONResponse:
    return error_response(
        status_code=exc.status_code,
        code=exc.code,
        message=exc.message,
        request_id=request_id,
    )


@router.get('', response_model=UniversityDirectoryListResponse, summary='List universities')
async def list_universities(
    request: Request,
    user: SessionUser,
    params: Annotated[DirectoryListParams, Depends()],
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversityDirectoryListResponse | JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    try:
        await ensure_super_admin_only(session, user_id=user.id)
        return await list_directory_universities(
            session,
            search=params.search,
            status_filter=None if params.status == 'all' else params.status,
            page=params.page,
            page_size=params.page_size,
        )
    except UniversityDirectoryError as exc:
        return _error_response(exc, request_id)


@router.get(
    '/{university_id}',
    response_model=UniversityDirectoryDetail,
    summary='Get university directory detail',
)
async def get_university_detail(
    university_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversityDirectoryDetail | JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    try:
        await ensure_super_admin_only(session, user_id=user.id)
        return await get_directory_university_detail(session, university_id=university_id)
    except UniversityDirectoryError as exc:
        return _error_response(exc, request_id)


@router.post(
    '/{university_id}/admin-accounts',
    response_model=UniversityDirectoryStatusResponse,
    status_code=status.HTTP_201_CREATED,
    summary='Invite a university admin',
)
async def create_university_admin(
    university_id: int,
    payload: UniversityAdminInvitationCreateRequest,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversityDirectoryStatusResponse | JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    try:
        await ensure_super_admin_only(session, user_id=user.id)
        result = await invite_university_admin(
            session,
            university_id=university_id,
            first_name=payload.first_name,
            last_name=payload.last_name,
            email=str(payload.email),
            actor_user_id=user.id,
            ip_address=request.client.host if request.client else '0.0.0.0',
            request_trace_id=request_id,
        )
        return UniversityDirectoryStatusResponse(**result)
    except UniversityDirectoryError as exc:
        return _error_response(exc, request_id)


@router.post(
    '/{university_id}/admin-accounts/{admin_user_id}/deactivate',
    response_model=UniversityDirectoryStatusResponse,
    summary='Deactivate a university admin',
)
async def deactivate_university_admin(
    university_id: int,
    admin_user_id: int,
    request: Request,
    user: SessionUser,
    session_store: AuthSessionStore = Depends(get_session_store),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversityDirectoryStatusResponse | JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    try:
        await ensure_super_admin_only(session, user_id=user.id)
        result = await update_university_admin_status(
            session,
            university_id=university_id,
            admin_user_id=admin_user_id,
            activate=False,
            actor_user_id=user.id,
            ip_address=request.client.host if request.client else '0.0.0.0',
            session_store=session_store,
        )
        return UniversityDirectoryStatusResponse(**result)
    except UniversityDirectoryError as exc:
        return _error_response(exc, request_id)


@router.post(
    '/{university_id}/admin-accounts/{admin_user_id}/reactivate',
    response_model=UniversityDirectoryStatusResponse,
    summary='Reactivate a university admin',
)
async def reactivate_university_admin(
    university_id: int,
    admin_user_id: int,
    request: Request,
    user: SessionUser,
    session_store: AuthSessionStore = Depends(get_session_store),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversityDirectoryStatusResponse | JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    try:
        await ensure_super_admin_only(session, user_id=user.id)
        result = await update_university_admin_status(
            session,
            university_id=university_id,
            admin_user_id=admin_user_id,
            activate=True,
            actor_user_id=user.id,
            ip_address=request.client.host if request.client else '0.0.0.0',
            session_store=session_store,
        )
        return UniversityDirectoryStatusResponse(**result)
    except UniversityDirectoryError as exc:
        return _error_response(exc, request_id)


@router.post(
    '/{university_id}/admin-accounts/{admin_user_id}/resend-verification',
    response_model=UniversityDirectoryStatusResponse,
    summary='Resend a university admin invitation',
)
async def resend_university_admin_verification(
    university_id: int,
    admin_user_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversityDirectoryStatusResponse | JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    try:
        await ensure_super_admin_only(session, user_id=user.id)
        result = await resend_university_admin_invitation(
            session,
            university_id=university_id,
            admin_user_id=admin_user_id,
            actor_user_id=user.id,
            ip_address=request.client.host if request.client else '0.0.0.0',
            request_trace_id=request_id,
        )
        return UniversityDirectoryStatusResponse(**result)
    except UniversityDirectoryError as exc:
        return _error_response(exc, request_id)


@router.post(
    '/{university_id}/deactivate',
    response_model=UniversityDirectoryStatusResponse,
    summary='Deactivate a university',
)
async def deactivate_university(
    university_id: int,
    request: Request,
    user: SessionUser,
    session_store: AuthSessionStore = Depends(get_session_store),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversityDirectoryStatusResponse | JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    try:
        await ensure_super_admin_only(session, user_id=user.id)
        result = await update_university_status(
            session,
            university_id=university_id,
            activate=False,
            actor_user_id=user.id,
            ip_address=request.client.host if request.client else '0.0.0.0',
            session_store=session_store,
        )
        return UniversityDirectoryStatusResponse(**result)
    except UniversityDirectoryError as exc:
        return _error_response(exc, request_id)


@router.post(
    '/deactivate/bulk',
    response_model=BulkDeactivateUniversitiesResponse,
    summary='Deactivate universities in bulk',
)
async def bulk_deactivate_university_list(
    payload: BulkDeactivateUniversitiesPayload,
    request: Request,
    user: SessionUser,
    session_store: AuthSessionStore = Depends(get_session_store),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> BulkDeactivateUniversitiesResponse | JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    try:
        await ensure_super_admin_only(session, user_id=user.id)
        result = await bulk_deactivate_universities(
            session,
            university_ids=payload.university_ids,
            actor_user_id=user.id,
            ip_address=request.client.host if request.client else '0.0.0.0',
            session_store=session_store,
        )
        return BulkDeactivateUniversitiesResponse(**result)
    except UniversityDirectoryError as exc:
        return _error_response(exc, request_id)


@router.post(
    '/{university_id}/reactivate',
    response_model=UniversityDirectoryStatusResponse,
    summary='Reactivate a university',
)
async def reactivate_university(
    university_id: int,
    request: Request,
    user: SessionUser,
    session_store: AuthSessionStore = Depends(get_session_store),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversityDirectoryStatusResponse | JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    try:
        await ensure_super_admin_only(session, user_id=user.id)
        result = await update_university_status(
            session,
            university_id=university_id,
            activate=True,
            actor_user_id=user.id,
            ip_address=request.client.host if request.client else '0.0.0.0',
            session_store=session_store,
        )
        return UniversityDirectoryStatusResponse(**result)
    except UniversityDirectoryError as exc:
        return _error_response(exc, request_id)
