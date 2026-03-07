from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.db.session import get_session
from app.models.role import RoleName
from app.models.user import User
from app.schemas.access_codes import (
    AccessCodeArchiveRequest,
    AccessCodeAuditLogResponse,
    AccessCodeConfirmRequest,
    AccessCodeCreateRequest,
    AccessCodeDetail,
    AccessCodeListResponse,
    AccessCodePreviewRequest,
    AccessCodePreviewResponse,
    AccessCodeReactivateRequest,
    AccessCodeRestoreRequest,
    AccessCodeRevokeRequest,
    AccessCodeTab,
    AccessCodeUpdateRequest,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.registration.access_codes import (
    ARCHIVE_CONFIRMATION_PHRASE,
    REVOKE_CONFIRMATION_PHRASE,
    AccessCodeListFilters,
    AccessCodeServiceError,
    AccessCodesService,
)

router = APIRouter(
    prefix='/university-admin/registration/access-codes',
    tags=['university-admin-access-codes'],
)

SessionUser = Annotated[User, Depends(require_session_user)]
_TAB_ALIASES: dict[str, AccessCodeTab] = {
    'all': 'operational',
    'operational': 'operational',
    'active': 'active',
    'closed': 'closed',
    'archived': 'archived',
    'terminal': 'closed',
}


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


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
        message='You are not allowed to manage access codes.',
        request_id=getattr(request.state, 'request_id', None),
    )


def _service_error_response(request: Request, exc: AccessCodeServiceError) -> Response:
    return error_response(
        status_code=exc.status_code,
        code=exc.code,
        message=exc.message,
        request_id=getattr(request.state, 'request_id', None),
        meta=exc.meta,
    )


def _normalize_tab(tab: str) -> AccessCodeTab | None:
    return _TAB_ALIASES.get(tab.strip().lower())


@router.get('', response_model=AccessCodeListResponse)
async def list_access_codes(
    request: Request,
    user: SessionUser,
    tab: Annotated[str, Query()] = 'operational',
    role: Annotated[str, Query()] = 'all',
    status_filter: Annotated[str, Query(alias='status')] = 'all',
    include_archived: Annotated[bool, Query(alias='includeArchived')] = False,
    q: Annotated[str | None, Query(max_length=120)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(alias='pageSize', ge=5, le=100)] = 25,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AccessCodeListResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied

    normalized_tab = _normalize_tab(tab)
    if normalized_tab is None:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='ACCESS_CODE_FILTER_INVALID',
            message='Invalid tab filter.',
            request_id=getattr(request.state, 'request_id', None),
        )

    normalized_role = role.strip().lower()
    if normalized_role not in {'all', 'student', 'faculty', 'department_head'}:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='ACCESS_CODE_FILTER_INVALID',
            message='Invalid role filter.',
            request_id=getattr(request.state, 'request_id', None),
        )

    service = AccessCodesService(session)
    try:
        return await service.list_access_codes(
            university_id=user.university_id,
            filters=AccessCodeListFilters(
                tab=normalized_tab,
                role=normalized_role,
                status=status_filter,
                include_archived=include_archived,
                q=q,
                page=page,
                page_size=page_size,
            ),
        )
    except AccessCodeServiceError as exc:
        return _service_error_response(request, exc)


@router.post('/preview', response_model=AccessCodePreviewResponse)
async def preview_access_code(
    request: Request,
    user: SessionUser,
    payload: AccessCodePreviewRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AccessCodePreviewResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied

    service = AccessCodesService(session)
    try:
        return await service.create_access_code_preview(
            university_id=user.university_id,
            actor_user=user,
            payload=payload,
        )
    except AccessCodeServiceError as exc:
        return _service_error_response(request, exc)


@router.post('/confirm', response_model=AccessCodeDetail, status_code=status.HTTP_201_CREATED)
async def confirm_access_code_preview(
    request: Request,
    user: SessionUser,
    payload: AccessCodeConfirmRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AccessCodeDetail | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied

    service = AccessCodesService(session)
    try:
        return await service.confirm_access_code_preview(
            university_id=user.university_id,
            actor_user=user,
            payload=payload,
            client_ip=_client_ip(request),
        )
    except AccessCodeServiceError as exc:
        return _service_error_response(request, exc)


@router.delete('/preview/{reservation_id}', status_code=status.HTTP_204_NO_CONTENT)
async def discard_access_code_preview(
    reservation_id: str,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied

    service = AccessCodesService(session)
    try:
        await service.discard_access_code_preview(
            university_id=user.university_id,
            actor_user=user,
            reservation_id=reservation_id,
        )
    except AccessCodeServiceError as exc:
        return _service_error_response(request, exc)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post('', response_model=AccessCodeDetail, status_code=status.HTTP_201_CREATED)
async def create_access_code(
    request: Request,
    user: SessionUser,
    payload: AccessCodeCreateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AccessCodeDetail | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied

    service = AccessCodesService(session)
    try:
        return await service.create_access_code(
            university_id=user.university_id,
            actor_user=user,
            payload=payload,
            client_ip=_client_ip(request),
        )
    except AccessCodeServiceError as exc:
        return _service_error_response(request, exc)


@router.get('/{access_code_id}', response_model=AccessCodeDetail)
async def get_access_code_detail(
    access_code_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AccessCodeDetail | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied

    service = AccessCodesService(session)
    try:
        return await service.get_access_code_detail(
            university_id=user.university_id,
            access_code_id=access_code_id,
        )
    except AccessCodeServiceError as exc:
        return _service_error_response(request, exc)


@router.patch('/{access_code_id}', response_model=AccessCodeDetail)
async def update_access_code(
    access_code_id: int,
    request: Request,
    user: SessionUser,
    payload: AccessCodeUpdateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AccessCodeDetail | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied

    service = AccessCodesService(session)
    try:
        return await service.update_access_code(
            university_id=user.university_id,
            access_code_id=access_code_id,
            actor_user=user,
            payload=payload,
            client_ip=_client_ip(request),
        )
    except AccessCodeServiceError as exc:
        return _service_error_response(request, exc)


@router.post('/{access_code_id}/revoke', response_model=AccessCodeDetail)
async def revoke_access_code(
    access_code_id: int,
    request: Request,
    user: SessionUser,
    payload: AccessCodeRevokeRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AccessCodeDetail | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied

    if payload.confirmation_phrase.strip() != REVOKE_CONFIRMATION_PHRASE:
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code='ACCESS_CODE_REVOKE_CONFIRMATION_INVALID',
            message='Confirmation phrase is invalid.',
            request_id=getattr(request.state, 'request_id', None),
        )

    service = AccessCodesService(session)
    try:
        return await service.revoke_access_code(
            university_id=user.university_id,
            access_code_id=access_code_id,
            actor_user=user,
            version=payload.version,
            client_ip=_client_ip(request),
        )
    except AccessCodeServiceError as exc:
        return _service_error_response(request, exc)


@router.post(
    '/{access_code_id}/archive',
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
async def archive_access_code(
    access_code_id: int,
    request: Request,
    user: SessionUser,
    payload: AccessCodeArchiveRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied

    if payload.confirmation_phrase.strip() != ARCHIVE_CONFIRMATION_PHRASE:
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code='ACCESS_CODE_ARCHIVE_CONFIRMATION_INVALID',
            message='Confirmation phrase is invalid.',
            request_id=getattr(request.state, 'request_id', None),
        )

    service = AccessCodesService(session)
    try:
        await service.archive_access_code(
            university_id=user.university_id,
            access_code_id=access_code_id,
            actor_user=user,
            version=payload.version,
            client_ip=_client_ip(request),
        )
    except AccessCodeServiceError as exc:
        return _service_error_response(request, exc)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post('/{access_code_id}/restore', response_model=AccessCodeDetail)
async def restore_access_code(
    access_code_id: int,
    request: Request,
    user: SessionUser,
    payload: AccessCodeRestoreRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AccessCodeDetail | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied

    service = AccessCodesService(session)
    try:
        return await service.restore_access_code(
            university_id=user.university_id,
            access_code_id=access_code_id,
            actor_user=user,
            version=payload.version,
            client_ip=_client_ip(request),
        )
    except AccessCodeServiceError as exc:
        return _service_error_response(request, exc)


@router.post('/{access_code_id}/reactivate', response_model=AccessCodeDetail)
async def reactivate_access_code(
    access_code_id: int,
    request: Request,
    user: SessionUser,
    payload: AccessCodeReactivateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AccessCodeDetail | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied

    service = AccessCodesService(session)
    try:
        return await service.reactivate_access_code(
            university_id=user.university_id,
            access_code_id=access_code_id,
            actor_user=user,
            version=payload.version,
            client_ip=_client_ip(request),
        )
    except AccessCodeServiceError as exc:
        return _service_error_response(request, exc)


@router.get('/{access_code_id}/audit-log', response_model=AccessCodeAuditLogResponse)
async def list_access_code_audit_log(
    access_code_id: int,
    request: Request,
    user: SessionUser,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(alias='pageSize', ge=5, le=100)] = 50,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> AccessCodeAuditLogResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied

    service = AccessCodesService(session)
    try:
        return await service.list_audit_log(
            university_id=user.university_id,
            access_code_id=access_code_id,
            page=page,
            page_size=page_size,
        )
    except AccessCodeServiceError as exc:
        return _service_error_response(request, exc)
