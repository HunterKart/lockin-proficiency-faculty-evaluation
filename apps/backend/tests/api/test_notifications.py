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
    recipient_type: str = 'User',
    metadata: dict[str, str] | None = None,
    status: str = NotificationStatus.UNREAD.value,
    created_at_offset_minutes: int = 0,
) -> Notification:
    notification = Notification(
        university_id=ctx.university.id,
        recipient_id=ctx.user.id,
        recipient_type=recipient_type,
        actor_id=None,
        actor_type='System',
        action_type=action_type,
        content=content,
        delivery_methods=['IN_APP'],
        metadata_=metadata,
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
    response = await api_client.get('/api/v1/notifications', params={'limit': 3})

    assert response.status_code == 200
    body = response.json()
    assert body['unreadCount'] == 2
    assert [item['content'] for item in body['items']] == [
        'Newest unread notification.',
        'Older unread notification.',
        'Already read notification.',
    ]
    assert body['items'][0] == {
        'id': body['items'][0]['id'],
        'actionType': 'EVALUATION_ASSIGNMENT_UPDATED',
        'content': 'Newest unread notification.',
        'status': 'unread',
        'createdAt': body['items'][0]['createdAt'],
        'title': 'Evaluation assignment updated',
        'badgeLabel': 'Updated',
        'badgeTone': 'neutral',
        'actionLabel': None,
        'actionPath': None,
        'actionSearch': None,
        'metadata': None,
    }
    assert all(item['content'] != 'Other user notification.' for item in body['items'])


@pytest.mark.asyncio
async def test_list_notifications_includes_import_metadata(
    api_client: AsyncClient,
    db_session: AsyncSession,
    admin_context: AdminContext,
) -> None:
    await _create_notification(
        db_session,
        ctx=admin_context,
        action_type='UNIVERSITY_SETUP_IMPORT_COMPLETED',
        content='Users import completed for users.csv. 10 row(s) processed.',
        recipient_type='UniversityAdmin',
        metadata={
            'eventKey': 'university_setup_import:91:completed',
            'sessionId': '91',
            'importType': 'users',
            'outcome': 'completed',
        },
    )
    await db_session.commit()

    await login_context(api_client, admin_context)
    response = await api_client.get('/api/v1/notifications', params={'limit': 5})

    assert response.status_code == 200
    body = response.json()
    assert body['items'][0]['metadata'] == {
        'eventKey': 'university_setup_import:91:completed',
        'sessionId': '91',
        'importType': 'users',
        'outcome': 'completed',
    }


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


@pytest.mark.asyncio
async def test_acknowledge_all_notifications_marks_only_current_users_unread_rows(
    api_client: AsyncClient,
    db_session: AsyncSession,
    faculty_context: AdminContext,
    admin_context: AdminContext,
) -> None:
    own_unread = await _create_notification(
        db_session,
        ctx=faculty_context,
        action_type='EVALUATION_ASSIGNMENT_STARTING_SOON',
        content='Starts soon.',
        recipient_type='Student',
        metadata={
            'eventKey': 'starting_soon:1:2026-04-10T00:00:00+08:00',
            'targetKind': 'assignment',
        },
    )
    own_read = await _create_notification(
        db_session,
        ctx=faculty_context,
        action_type='EVALUATION_ANALYSIS_RESULTS_AVAILABLE',
        content='Results ready.',
        recipient_type='Faculty',
        metadata={
            'eventKey': 'results_available:1:2026-04-10T00:00:00+08:00',
            'targetKind': 'analysis_results',
        },
        status=NotificationStatus.READ.value,
    )
    other_unread = await _create_notification(
        db_session,
        ctx=admin_context,
        action_type='EVALUATION_ASSIGNMENT_ENDING_SOON',
        content='Ends soon.',
        recipient_type='DepartmentHead',
    )
    await db_session.commit()

    await login_context(api_client, faculty_context)
    response = await api_client.post('/api/v1/notifications/acknowledge-all')

    assert response.status_code == 204

    await db_session.refresh(own_unread)
    await db_session.refresh(own_read)
    await db_session.refresh(other_unread)

    assert own_unread.status == NotificationStatus.READ.value
    assert own_unread.read_at is not None
    assert own_read.status == NotificationStatus.READ.value
    assert other_unread.status == NotificationStatus.UNREAD.value
