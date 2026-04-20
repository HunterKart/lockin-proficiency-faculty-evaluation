from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request, status
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.db.session import get_session
from app.models.role import RoleName
from app.models.user import User
from app.schemas.notifications import NotificationListResponse
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.notifications.inbox import NotificationInboxService

router = APIRouter(prefix='/super-admin/notifications', tags=['super-admin-notifications'])

SessionUser = Annotated[User, Depends(require_session_user)]


async def _is_super_admin(session: AsyncSession, user: User) -> bool:
    roles = await fetch_role_names(session, user.id)
    return RoleName.PLATFORM_ADMIN in roles


@router.get(
    '',
    response_model=NotificationListResponse,
    summary='List notifications for the current Platform Admin',
)
async def list_notifications(
    request: Request,
    user: SessionUser,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> NotificationListResponse | Response:
    request_id = getattr(request.state, 'request_id', None)
    if not await _is_super_admin(session, user):
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to view notifications.',
            request_id=request_id,
        )

    service = NotificationInboxService(session=session)
    return await service.list_notifications(recipient_id=user.id, limit=limit)


@router.post(
    '/{notification_id}/acknowledge',
    summary='Mark a notification as read',
    response_class=Response,
    responses={status.HTTP_204_NO_CONTENT: {'description': 'Notification acknowledged'}},
)
async def acknowledge_notification(
    notification_id: Annotated[int, Path(..., ge=1)],
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    request_id = getattr(request.state, 'request_id', None)
    if not await _is_super_admin(session, user):
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to acknowledge notifications.',
            request_id=request_id,
        )

    service = NotificationInboxService(session=session)
    updated = await service.acknowledge_notification(
        recipient_id=user.id,
        notification_id=notification_id,
    )
    if not updated:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='NOT_FOUND',
            message='Notification not found.',
            request_id=request_id,
        )
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    '/acknowledge-all',
    summary='Mark all notifications as read',
    response_class=Response,
    responses={status.HTTP_204_NO_CONTENT: {'description': 'All notifications acknowledged'}},
)
async def acknowledge_all_notifications(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    request_id = getattr(request.state, 'request_id', None)
    if not await _is_super_admin(session, user):
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to acknowledge notifications.',
            request_id=request_id,
        )

    service = NotificationInboxService(session=session)
    await service.acknowledge_all_notifications(recipient_id=user.id)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
