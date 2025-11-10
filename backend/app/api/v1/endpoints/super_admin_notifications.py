from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request, status
from fastapi.responses import JSONResponse, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.db.session import get_session
from app.models.notification import Notification, NotificationStatus
from app.models.role import RoleName
from app.models.user import User
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.registration.notifications import mark_notifications_read

router = APIRouter(prefix='/super-admin/notifications', tags=['super-admin-notifications'])

SessionUser = Annotated[User, Depends(require_session_user)]


async def _is_super_admin(session: AsyncSession, user: User) -> bool:
    roles = await fetch_role_names(session, user.id)
    return RoleName.SUPER_ADMIN in roles


@router.get('', summary='List notifications for the current Super Admin')
async def list_notifications(
    request: Request,
    user: SessionUser,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', None)
    if not await _is_super_admin(session, user):
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to view notifications.',
            request_id=request_id,
        )

    unread_result = await session.execute(
        select(func.count())
        .select_from(Notification)
        .where(
            Notification.recipient_id == user.id,
            Notification.status == NotificationStatus.UNREAD.value,
        )
    )
    unread_count = unread_result.scalar_one()

    result = await session.execute(
        select(Notification)
        .where(Notification.recipient_id == user.id)
        .order_by(Notification.created_at.desc())
        .limit(limit)
    )
    notifications = result.scalars().all()

    items = [
        {
            'id': n.id,
            'actionType': n.action_type,
            'content': n.content,
            'status': n.status,
            'createdAt': n.created_at.isoformat() if n.created_at else None,
        }
        for n in notifications
    ]
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content={
            'unreadCount': unread_count,
            'items': items,
        },
    )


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

    updated = await mark_notifications_read(
        session,
        notification_ids=[notification_id],
        recipient_id=user.id,
    )
    if updated == 0:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='NOT_FOUND',
            message='Notification not found.',
            request_id=request_id,
        )
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
