from __future__ import annotations

import logging
from collections.abc import Iterable
from typing import Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.timezone import now
from app.models.notification import Notification, NotificationStatus
from app.models.role import Role, RoleName
from app.models.university import UniversityRegistrationRequest
from app.models.user import User, UserStatus
from app.models.user_role import UserRole

logger = logging.getLogger(__name__)

NotificationAction = Literal[
    'UNIVERSITY_REQUEST_SUBMITTED',
    'UNIVERSITY_REQUEST_CLAIMED',
    'UNIVERSITY_REQUEST_UNCLAIMED',
    'UNIVERSITY_CLAIM_EXPIRED',
    'UNIVERSITY_REQUEST_APPROVED',
    'UNIVERSITY_REQUEST_REJECTED',
]

_ACTION_TITLES: dict[NotificationAction, str] = {
    'UNIVERSITY_REQUEST_SUBMITTED': 'New university registration submitted',
    'UNIVERSITY_REQUEST_CLAIMED': 'Registration request claimed',
    'UNIVERSITY_REQUEST_UNCLAIMED': 'Registration request returned to queue',
    'UNIVERSITY_CLAIM_EXPIRED': 'Registration claim expired',
    'UNIVERSITY_REQUEST_APPROVED': 'Registration request approved',
    'UNIVERSITY_REQUEST_REJECTED': 'Registration request rejected',
}


async def _platform_admin_ids(session: AsyncSession) -> list[int]:
    result = await session.execute(
        select(User.id)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .where(Role.name == RoleName.PLATFORM_ADMIN.value)
        .where(User.is_active.is_(True))
        .where(User.status != UserStatus.INACTIVE),
    )
    return [row[0] for row in result.all()]


def _compose_content(action: NotificationAction, request: UniversityRegistrationRequest) -> str:
    base_title = _ACTION_TITLES.get(action, action.replace('_', ' ').title())
    university = request.university_name
    return f'{base_title}: {university} (Request #{request.id})'


async def create_notifications_for_super_admins(
    session: AsyncSession,
    *,
    request: UniversityRegistrationRequest,
    action: NotificationAction,
    actor_user_id: int | None = None,
    university_id: int | None = None,
) -> list[Notification]:
    """Create unread notifications for all active platform admin users."""

    super_admin_ids = await _platform_admin_ids(session)
    if not super_admin_ids:
        logger.info('registration_notifications.no_platform_admins')
        return []

    content = _compose_content(action, request)
    notifications: list[Notification] = []

    for recipient_id in super_admin_ids:
        notification = Notification(
            university_id=university_id,
            recipient_id=recipient_id,
            recipient_type='SuperAdmin',
            actor_id=actor_user_id,
            actor_type='SuperAdmin' if actor_user_id else 'System',
            action_type=action,
            content=content,
            delivery_methods=['IN_APP'],
            status=NotificationStatus.UNREAD.value,
        )
        session.add(notification)
        notifications.append(notification)

    await session.flush()
    return notifications


async def mark_notifications_read(
    session: AsyncSession,
    *,
    notification_ids: Iterable[int],
    recipient_id: int,
) -> int:
    """Mark the provided notifications as read for the recipient."""

    if not notification_ids:
        return 0

    result = await session.execute(
        select(Notification).where(
            Notification.id.in_(list(notification_ids)),
            Notification.recipient_id == recipient_id,
        )
    )
    notifications = result.scalars().all()
    updated = 0
    for notification in notifications:
        if notification.status != NotificationStatus.READ.value:
            notification.status = NotificationStatus.READ.value
            notification.read_at = now()
            updated += 1
    await session.flush()
    return updated


__all__ = [
    'NotificationAction',
    'NotificationStatus',
    'create_notifications_for_super_admins',
    'mark_notifications_read',
]
