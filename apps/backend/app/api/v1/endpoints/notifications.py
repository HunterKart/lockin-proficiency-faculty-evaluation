from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request, status
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.db.session import get_session
from app.models.user import User
from app.schemas.notifications import NotificationListResponse
from app.services.auth.dependencies import require_session_user
from app.services.notifications.inbox import NotificationInboxService

router = APIRouter(prefix='/notifications', tags=['notifications'])

SessionUser = Annotated[User, Depends(require_session_user)]


@router.get('', response_model=NotificationListResponse)
async def list_notifications(
    request: Request,
    user: SessionUser,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> NotificationListResponse:
    service = NotificationInboxService(session=session)
    return await service.list_notifications(recipient_id=user.id, limit=limit)


@router.post(
    '/{notification_id}/acknowledge',
    response_class=Response,
    responses={status.HTTP_204_NO_CONTENT: {'description': 'Notification acknowledged'}},
)
async def acknowledge_notification(
    request: Request,
    user: SessionUser,
    notification_id: Annotated[int, Path(..., ge=1)],
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    request_id = getattr(request.state, 'request_id', None)
    service = NotificationInboxService(session=session)
    found = await service.acknowledge_notification(
        recipient_id=user.id,
        notification_id=notification_id,
    )
    if not found:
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
    response_class=Response,
    responses={
        status.HTTP_204_NO_CONTENT: {'description': 'All notifications acknowledged'},
    },
)
async def acknowledge_all_notifications(
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    service = NotificationInboxService(session=session)
    await service.acknowledge_all_notifications(recipient_id=user.id)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
