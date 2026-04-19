from __future__ import annotations

from typing import Annotated

from fastapi import (
    APIRouter,
    Depends,
    File,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.db.session import get_session
from app.models.role import RoleName
from app.models.user import User
from app.schemas.university_setup_imports import UniversitySetupImportDiscardResponse
from app.schemas.university_setup_users import (
    UniversitySetupUserCreateRequest,
    UniversitySetupUserRead,
    UniversitySetupUsersImportApplyRequest,
    UniversitySetupUsersImportSessionLookupResponse,
    UniversitySetupUsersImportSessionResponse,
    UniversitySetupUsersImportSessionRowsResponse,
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
    q: str = Query(default=''),
    role: str = Query(default='all'),
    department_id: int | None = Query(default=None, alias='departmentId', ge=1),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, alias='pageSize', ge=1, le=100),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversitySetupUsersResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupUsersService(session)
    return await service.list_users(
        university_id=user.university_id,
        search_query=q,
        role_filter=role,
        department_filter=department_id,
        page=page,
        page_size=page_size,
    )


@router.post(
    '/import/analyze',
    response_model=UniversitySetupUsersImportSessionResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def analyze_users_import(
    request: Request,
    user: SessionUser,
    file: UploadFile = File(...),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversitySetupUsersImportSessionResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupUsersService(session)
    try:
        return await service.analyze_users_import(
            university_id=user.university_id,
            created_by_user_id=user.id,
            file=file,
            request_id=getattr(request.state, 'request_id', None),
        )
    except UniversitySetupUsersServiceError as exc:
        return _service_error_response(request, exc)


@router.get(
    '/import/sessions/active',
    response_model=UniversitySetupUsersImportSessionLookupResponse,
)
async def get_active_users_import_session(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversitySetupUsersImportSessionLookupResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupUsersService(session)
    return await service.get_active_import_session(university_id=user.university_id)


@router.get(
    '/import/sessions/{session_id}',
    response_model=UniversitySetupUsersImportSessionResponse,
)
async def get_users_import_session(
    session_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversitySetupUsersImportSessionResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupUsersService(session)
    try:
        return await service.get_import_session(
            university_id=user.university_id,
            session_id=session_id,
        )
    except UniversitySetupUsersServiceError as exc:
        return _service_error_response(request, exc)


@router.delete(
    '/import/sessions/{session_id}',
    response_model=UniversitySetupImportDiscardResponse,
)
async def discard_users_import_session(
    session_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversitySetupImportDiscardResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupUsersService(session)
    try:
        discarded_session_id = await service.discard_import_session(
            university_id=user.university_id,
            session_id=session_id,
        )
    except UniversitySetupUsersServiceError as exc:
        return _service_error_response(request, exc)
    return UniversitySetupImportDiscardResponse(session_id=discarded_session_id, discarded=True)


@router.get(
    '/import/sessions/{session_id}/rows',
    response_model=UniversitySetupUsersImportSessionRowsResponse,
)
async def list_users_import_session_rows(
    session_id: int,
    request: Request,
    user: SessionUser,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=5, alias='pageSize', ge=1, le=100),
    row_status: str = Query(default='all', alias='status'),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversitySetupUsersImportSessionRowsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupUsersService(session)
    try:
        return await service.list_import_session_rows(
            university_id=user.university_id,
            session_id=session_id,
            page=page,
            page_size=page_size,
            status_filter=row_status,  # type: ignore[arg-type]
        )
    except UniversitySetupUsersServiceError as exc:
        return _service_error_response(request, exc)


@router.post(
    '/import/apply',
    response_model=UniversitySetupUsersImportSessionResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def apply_users_import(
    request: Request,
    user: SessionUser,
    payload: UniversitySetupUsersImportApplyRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversitySetupUsersImportSessionResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupUsersService(session)
    try:
        return await service.apply_users_import(
            university_id=user.university_id,
            payload=payload,
            request_id=getattr(request.state, 'request_id', None),
        )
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
