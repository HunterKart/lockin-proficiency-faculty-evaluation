from __future__ import annotations

from datetime import timedelta

import pytest
from app.core.timezone import now
from app.models.notification import Notification, NotificationStatus
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from .conftest import AdminContext, login_context


async def _create_notification(
    db_session: AsyncSession,
    *,
    ctx: AdminContext,
    action_type: str,
    content: str,
    status: str = NotificationStatus.UNREAD.value,
    created_at_offset_minutes: int = 0,
) -> Notification:
    notification = Notification(
        university_id=ctx.university.id,
        recipient_id=ctx.user.id,
        recipient_type='User',
        actor_id=None,
        actor_type='System',
        action_type=action_type,
        content=content,
        delivery_methods=['IN_APP'],
        status=status,
        created_at=now() + timedelta(minutes=created_at_offset_minutes),
    )
    db_session.add(notification)
    await db_session.flush()
    return notification


@pytest.mark.asyncio
async def test_list_notifications_returns_current_user_inbox(
    api_client: AsyncClient,
    db_session: AsyncSession,
    faculty_context: AdminContext,
    admin_context: AdminContext,
) -> None:
    await _create_notification(
        db_session,
        ctx=faculty_context,
        action_type='EVALUATION_ASSIGNMENT_SCHEDULED',
        content='Older unread notification.',
        created_at_offset_minutes=-15,
    )
    await _create_notification(
        db_session,
        ctx=faculty_context,
        action_type='EVALUATION_ASSIGNMENT_UPDATED',
        content='Newest unread notification.',
        created_at_offset_minutes=-5,
    )
    await _create_notification(
        db_session,
        ctx=faculty_context,
        action_type='EVALUATION_ASSIGNMENT_REMINDER',
        content='Already read notification.',
        status=NotificationStatus.READ.value,
        created_at_offset_minutes=-10,
    )
    await _create_notification(
        db_session,
        ctx=admin_context,
        action_type='EVALUATION_ASSIGNMENT_STARTED',
        content='Other user notification.',
        created_at_offset_minutes=-1,
    )
    await db_session.commit()

    await login_context(api_client, faculty_context)
    response = await api_client.get('/api/v1/notifications', params={'limit': 2})

    assert response.status_code == 200
    body = response.json()
    assert body['unreadCount'] == 2
    assert [item['content'] for item in body['items']] == [
        'Newest unread notification.',
        'Already read notification.',
    ]
    assert all(item['content'] != 'Other user notification.' for item in body['items'])


@pytest.mark.asyncio
async def test_acknowledge_notification_marks_owned_row_as_read(
    api_client: AsyncClient,
    db_session: AsyncSession,
    faculty_context: AdminContext,
) -> None:
    notification = await _create_notification(
        db_session,
        ctx=faculty_context,
        action_type='EVALUATION_ASSIGNMENT_SCHEDULED',
        content='Please read me.',
    )
    await db_session.commit()

    await login_context(api_client, faculty_context)
    response = await api_client.post(f'/api/v1/notifications/{notification.id}/acknowledge')

    assert response.status_code == 204
    await db_session.refresh(notification)
    assert notification.status == NotificationStatus.READ.value
    assert notification.read_at is not None


@pytest.mark.asyncio
async def test_acknowledge_notification_returns_404_for_another_users_row(
    api_client: AsyncClient,
    db_session: AsyncSession,
    faculty_context: AdminContext,
    admin_context: AdminContext,
) -> None:
    notification = await _create_notification(
        db_session,
        ctx=admin_context,
        action_type='EVALUATION_ASSIGNMENT_SCHEDULED',
        content='Not yours.',
    )
    await db_session.commit()

    await login_context(api_client, faculty_context)
    response = await api_client.post(f'/api/v1/notifications/{notification.id}/acknowledge')

    assert response.status_code == 404
    body = response.json()
    assert body['error']['code'] == 'NOT_FOUND'
