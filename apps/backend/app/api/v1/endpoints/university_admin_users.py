from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, File, Request, Response, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.db.session import get_session
from app.models.role import RoleName
from app.models.user import User
from app.schemas.university_setup_users import (
    UniversitySetupUserCreateRequest,
    UniversitySetupUserRead,
    UniversitySetupUsersImportAnalyzeResponse,
    UniversitySetupUsersImportApplyRequest,
    UniversitySetupUsersImportApplyResponse,
    UniversitySetupUsersResponse,
    UniversitySetupUserUpdateRequest,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.university_setup_users import (
    UniversitySetupUsersService,
    UniversitySetupUsersServiceError,
)

router = APIRouter(
    prefix='/university-admin/university-setup/users',
    tags=['university-admin-users'],
)

SessionUser = Annotated[User, Depends(require_session_user)]


async def _ensure_university_admin(
    *,
    request: Request,
    session: AsyncSession,
    user: User,
) -> Response | None:
    roles = await fetch_role_names(session, user.id)
    if RoleName.UNIVERSITY_ADMIN in roles:
        return None
    return error_response(
        status_code=status.HTTP_403_FORBIDDEN,
        code='FORBIDDEN',
        message='You are not allowed to manage users.',
        request_id=getattr(request.state, 'request_id', None),
    )


def _service_error_response(request: Request, exc: UniversitySetupUsersServiceError) -> Response:
    return error_response(
        status_code=exc.status_code,
        code=exc.code,
        message=exc.message,
        request_id=getattr(request.state, 'request_id', None),
    )


@router.get('', response_model=UniversitySetupUsersResponse)
async def list_users(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversitySetupUsersResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupUsersService(session)
    return await service.list_users(university_id=user.university_id)


@router.post('/import/analyze', response_model=UniversitySetupUsersImportAnalyzeResponse)
async def analyze_users_import(
    request: Request,
    user: SessionUser,
    file: UploadFile = File(...),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversitySetupUsersImportAnalyzeResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupUsersService(session)
    try:
        return await service.analyze_users_import(university_id=user.university_id, file=file)
    except UniversitySetupUsersServiceError as exc:
        return _service_error_response(request, exc)


@router.post('/import/apply', response_model=UniversitySetupUsersImportApplyResponse)
async def apply_users_import(
    request: Request,
    user: SessionUser,
    payload: UniversitySetupUsersImportApplyRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversitySetupUsersImportApplyResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupUsersService(session)
    try:
        return await service.apply_users_import(university_id=user.university_id, payload=payload)
    except UniversitySetupUsersServiceError as exc:
        return _service_error_response(request, exc)


@router.post('', response_model=UniversitySetupUserRead, status_code=status.HTTP_201_CREATED)
async def create_user(
    request: Request,
    user: SessionUser,
    payload: UniversitySetupUserCreateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversitySetupUserRead | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupUsersService(session)
    try:
        return await service.create_user(university_id=user.university_id, payload=payload)
    except UniversitySetupUsersServiceError as exc:
        return _service_error_response(request, exc)


@router.patch('/{user_id}', response_model=UniversitySetupUserRead)
async def update_user(
    user_id: int,
    request: Request,
    user: SessionUser,
    payload: UniversitySetupUserUpdateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversitySetupUserRead | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupUsersService(session)
    try:
        return await service.update_user(
            university_id=user.university_id,
            user_id=user_id,
            payload=payload,
        )
    except UniversitySetupUsersServiceError as exc:
        return _service_error_response(request, exc)


@router.delete('/{user_id}', status_code=status.HTTP_204_NO_CONTENT)
async def soft_delete_user(
    user_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupUsersService(session)
    try:
        await service.soft_delete_user(university_id=user.university_id, user_id=user_id)
    except UniversitySetupUsersServiceError as exc:
        return _service_error_response(request, exc)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
