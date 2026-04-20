from __future__ import annotations

from datetime import datetime
from typing import Any

from app.schemas.common import CamelCaseModel


class NotificationItem(CamelCaseModel):
    id: int
    action_type: str
    content: str
    status: str
    created_at: datetime | None
    title: str
    badge_label: str
    badge_tone: str
    action_label: str | None = None
    action_path: str | None = None
    action_search: dict[str, str] | None = None
    metadata: dict[str, Any] | None = None


class NotificationListResponse(CamelCaseModel):
    unread_count: int
    items: list[NotificationItem]


__all__ = ['NotificationItem', 'NotificationListResponse']
