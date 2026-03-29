from __future__ import annotations

from datetime import datetime

from app.schemas.common import CamelCaseModel


class NotificationItem(CamelCaseModel):
    id: int
    action_type: str
    content: str
    status: str
    created_at: datetime | None


class NotificationListResponse(CamelCaseModel):
    unread_count: int
    items: list[NotificationItem]


__all__ = ['NotificationItem', 'NotificationListResponse']
