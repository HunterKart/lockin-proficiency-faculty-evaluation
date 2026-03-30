from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.timezone import now
from app.models.notification import Notification, NotificationStatus
from app.schemas.notifications import NotificationItem, NotificationListResponse


class NotificationInboxService:
    """List and acknowledge notifications for the authenticated recipient."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_notifications(
        self,
        *,
        recipient_id: int,
        limit: int = 20,
    ) -> NotificationListResponse:
        unread_count = (
            await self.session.scalar(
                select(func.count())
                .select_from(Notification)
                .where(
                    Notification.recipient_id == recipient_id,
                    Notification.status == NotificationStatus.UNREAD.value,
                )
            )
        ) or 0

        rows = (
            await self.session.execute(
                select(Notification)
                .where(Notification.recipient_id == recipient_id)
                .order_by(Notification.created_at.desc(), Notification.id.desc())
                .limit(limit)
            )
        ).scalars()

        return NotificationListResponse(
            unread_count=int(unread_count),
            items=[
                NotificationItem(
                    id=notification.id,
                    action_type=notification.action_type,
                    content=notification.content,
                    status=notification.status,
                    created_at=notification.created_at,
                )
                for notification in rows
            ],
        )

    async def acknowledge_notification(
        self,
        *,
        recipient_id: int,
        notification_id: int,
    ) -> bool:
        notification = await self.session.scalar(
            select(Notification).where(
                Notification.id == notification_id,
                Notification.recipient_id == recipient_id,
            )
        )
        if notification is None:
            return False

        if notification.status != NotificationStatus.READ.value:
            notification.status = NotificationStatus.READ.value
            notification.read_at = now()
            await self.session.flush()

        return True


__all__ = ['NotificationInboxService']
