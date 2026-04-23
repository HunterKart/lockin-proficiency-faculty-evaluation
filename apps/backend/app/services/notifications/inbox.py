from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.timezone import now
from app.models.notification import Notification, NotificationStatus
from app.schemas.notifications import NotificationItem, NotificationListResponse
from app.services.university_setup_import_notifications import (
    UNIVERSITY_SETUP_IMPORT_COMPLETED_NOTIFICATION,
)


@dataclass(frozen=True, slots=True)
class _NotificationPresentation:
    title: str
    content: str
    badge_label: str
    badge_tone: str
    action_label: str | None = None
    action_path: str | None = None
    action_search: dict[str, str] | None = None


def _metadata(notification: Notification) -> dict[str, Any]:
    return notification.metadata_ if isinstance(notification.metadata_, dict) else {}


def _detail_from_content(content: str) -> str:
    if ':' not in content:
        return content.strip()
    return content.split(':', 1)[1].strip()


def _assignment_target(
    notification: Notification,
) -> tuple[str | None, dict[str, str] | None]:
    if notification.recipient_type == 'Student':
        return '/student/dashboard', {'view': 'home'}
    if notification.recipient_type == 'DepartmentHead':
        return '/department-head/dashboard', {'view': 'evaluate_faculty'}
    if notification.recipient_type == 'UniversityAdmin':
        return '/university-admin/dashboard', {'view': 'evaluation_assignment'}
    return None, None


def _analysis_target(
    notification: Notification,
) -> tuple[str | None, dict[str, str] | None]:
    if notification.recipient_type == 'Faculty':
        return '/faculty/dashboard', {'view': 'evaluation_insights'}
    if notification.recipient_type == 'DepartmentHead':
        return '/department-head/dashboard', {'view': 'evaluation_insights'}
    if notification.recipient_type == 'UniversityAdmin':
        return '/university-admin/dashboard', {'view': 'evaluation_insights'}
    return None, None


def _analysis_run_target(
    notification: Notification,
) -> tuple[str | None, dict[str, str] | None]:
    if notification.recipient_type == 'UniversityAdmin':
        return '/university-admin/dashboard', {'view': 'analysis_runs'}
    return None, None


def _present_registration_notification(
    notification: Notification,
) -> _NotificationPresentation:
    detail = _detail_from_content(notification.content)
    title_map = {
        'UNIVERSITY_REQUEST_APPROVED': f'{detail} approved',
        'UNIVERSITY_REQUEST_REJECTED': f'{detail} rejected',
        'UNIVERSITY_REQUEST_CLAIMED': f'{detail} claimed for review',
        'UNIVERSITY_REQUEST_UNCLAIMED': f'{detail} returned to queue',
        'UNIVERSITY_CLAIM_EXPIRED': f'{detail} claim expired',
        'UNIVERSITY_REQUEST_SUBMITTED': f'New university registration: {detail}',
    }
    content_map = {
        'UNIVERSITY_REQUEST_APPROVED': (
            'The registration request has been approved and the university can move into '
            'onboarding.'
        ),
        'UNIVERSITY_REQUEST_REJECTED': (
            'The registration request was rejected and the review outcome has been recorded.'
        ),
        'UNIVERSITY_REQUEST_CLAIMED': (
            'A platform administrator has started reviewing this registration request.'
        ),
        'UNIVERSITY_REQUEST_UNCLAIMED': (
            'This request was returned to the shared queue and is ready for reassignment.'
        ),
        'UNIVERSITY_CLAIM_EXPIRED': (
            'The active review claim expired, so the request is available in the queue again.'
        ),
        'UNIVERSITY_REQUEST_SUBMITTED': (
            'A new university application has been submitted and is waiting in the review queue.'
        ),
    }
    badge_map = {
        'UNIVERSITY_REQUEST_APPROVED': ('Approved', 'success'),
        'UNIVERSITY_REQUEST_REJECTED': ('Rejected', 'danger'),
        'UNIVERSITY_REQUEST_CLAIMED': ('In Review', 'info'),
        'UNIVERSITY_REQUEST_UNCLAIMED': ('Returned', 'neutral'),
        'UNIVERSITY_CLAIM_EXPIRED': ('Expired', 'warning'),
        'UNIVERSITY_REQUEST_SUBMITTED': ('Submitted', 'warning'),
    }
    badge_label, badge_tone = badge_map.get(notification.action_type, ('Update', 'neutral'))
    return _NotificationPresentation(
        title=title_map.get(notification.action_type, notification.content),
        content=content_map.get(
            notification.action_type,
            'This notification is available for review in the registration activity feed.',
        ),
        badge_label=badge_label,
        badge_tone=badge_tone,
        action_label='Open',
        action_path='/super-admin/dashboard',
        action_search={'view': 'university_registration_requests'},
    )


def _present_assignment_notification(
    notification: Notification,
) -> _NotificationPresentation:
    title_map = {
        'EVALUATION_ASSIGNMENT_SCHEDULED': 'Evaluation assignment scheduled',
        'EVALUATION_ASSIGNMENT_UPDATED': 'Evaluation assignment updated',
        'EVALUATION_ASSIGNMENT_REMINDER': 'Evaluation assignment reminder',
        'EVALUATION_ASSIGNMENT_STARTED': 'Evaluation assignment started',
        'EVALUATION_ASSIGNMENT_STARTING_SOON': 'Evaluation assignment starts soon',
        'EVALUATION_ASSIGNMENT_ENDING_SOON': 'Evaluation assignment ends soon',
    }
    badge_map = {
        'EVALUATION_ASSIGNMENT_SCHEDULED': ('Scheduled', 'info'),
        'EVALUATION_ASSIGNMENT_UPDATED': ('Updated', 'neutral'),
        'EVALUATION_ASSIGNMENT_REMINDER': ('Reminder', 'warning'),
        'EVALUATION_ASSIGNMENT_STARTED': ('Started', 'info'),
        'EVALUATION_ASSIGNMENT_STARTING_SOON': ('Starts Soon', 'warning'),
        'EVALUATION_ASSIGNMENT_ENDING_SOON': ('Ends Soon', 'warning'),
    }
    badge_label, badge_tone = badge_map.get(notification.action_type, ('Assignment', 'neutral'))
    action_path, action_search = _assignment_target(notification)
    return _NotificationPresentation(
        title=title_map.get(notification.action_type, 'Evaluation assignment update'),
        content=notification.content,
        badge_label=badge_label,
        badge_tone=badge_tone,
        action_label='Open' if action_path else None,
        action_path=action_path,
        action_search=action_search,
    )


def _present_analysis_notification(
    notification: Notification,
) -> _NotificationPresentation:
    title_map = {
        'EVALUATION_ANALYSIS_RUN_QUEUED': 'Evaluation analysis run queued',
        'EVALUATION_ANALYSIS_RUN_STARTED': 'Evaluation analysis run started',
        'EVALUATION_ANALYSIS_RUN_COMPLETED': 'Evaluation analysis run completed',
        'EVALUATION_ANALYSIS_RUN_FAILED': 'Evaluation analysis run failed',
        'EVALUATION_ANALYSIS_RUN_COMPLETED_PARTIAL': 'Evaluation analysis completed with warnings',
        'EVALUATION_ANALYSIS_RESULTS_AVAILABLE': 'Evaluation results are now available',
    }
    badge_map = {
        'EVALUATION_ANALYSIS_RUN_QUEUED': ('Queued', 'info'),
        'EVALUATION_ANALYSIS_RUN_STARTED': ('Started', 'info'),
        'EVALUATION_ANALYSIS_RUN_COMPLETED': ('Completed', 'success'),
        'EVALUATION_ANALYSIS_RUN_FAILED': ('Failed', 'danger'),
        'EVALUATION_ANALYSIS_RUN_COMPLETED_PARTIAL': ('Partial', 'warning'),
        'EVALUATION_ANALYSIS_RESULTS_AVAILABLE': ('Results', 'success'),
    }
    if notification.action_type == 'EVALUATION_ANALYSIS_RESULTS_AVAILABLE':
        action_path, action_search = _analysis_target(notification)
    else:
        action_path, action_search = _analysis_run_target(notification)
    badge_label, badge_tone = badge_map.get(notification.action_type, ('Analysis', 'neutral'))
    return _NotificationPresentation(
        title=title_map.get(notification.action_type, 'Evaluation analysis update'),
        content=notification.content,
        badge_label=badge_label,
        badge_tone=badge_tone,
        action_label='Open' if action_path else None,
        action_path=action_path,
        action_search=action_search,
    )


def _present_import_notification(
    notification: Notification,
) -> _NotificationPresentation:
    metadata = _metadata(notification)
    import_type = str(metadata.get('importType') or 'import').replace('_', ' ')
    import_label = import_type.title()
    session_id = str(metadata.get('sessionId') or '').strip()
    if notification.action_type == UNIVERSITY_SETUP_IMPORT_COMPLETED_NOTIFICATION:
        title = f'{import_label} completed'
        badge_label = 'Completed'
        badge_tone = 'success'
    else:
        title = f'{import_label} failed'
        badge_label = 'Failed'
        badge_tone = 'danger'
    action_search = {'view': 'university_setup_overview'}
    if session_id:
        action_search['importSessionId'] = session_id
    return _NotificationPresentation(
        title=title,
        content=notification.content,
        badge_label=badge_label,
        badge_tone=badge_tone,
        action_label='Open',
        action_path='/university-admin/dashboard',
        action_search=action_search,
    )


def _present_notification(notification: Notification) -> _NotificationPresentation:
    _ = _metadata(notification)
    if notification.action_type.startswith('UNIVERSITY_SETUP_IMPORT_'):
        return _present_import_notification(notification)
    if notification.action_type.startswith('UNIVERSITY_'):
        return _present_registration_notification(notification)
    if notification.action_type.startswith('EVALUATION_ASSIGNMENT_'):
        return _present_assignment_notification(notification)
    if notification.action_type.startswith('EVALUATION_ANALYSIS_'):
        return _present_analysis_notification(notification)
    return _NotificationPresentation(
        title=notification.content,
        content=notification.content,
        badge_label='Update',
        badge_tone='neutral',
    )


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
                .order_by(
                    case(
                        (Notification.status == NotificationStatus.UNREAD.value, 0),
                        else_=1,
                    ),
                    Notification.created_at.desc(),
                    Notification.id.desc(),
                )
                .limit(limit)
            )
        ).scalars()

        items: list[NotificationItem] = []
        for notification in rows:
            presentation = _present_notification(notification)
            items.append(
                NotificationItem(
                    id=notification.id,
                    action_type=notification.action_type,
                    content=presentation.content,
                    status=notification.status,
                    created_at=notification.created_at,
                    title=presentation.title,
                    badge_label=presentation.badge_label,
                    badge_tone=presentation.badge_tone,
                    action_label=presentation.action_label,
                    action_path=presentation.action_path,
                    action_search=presentation.action_search,
                    metadata=_metadata(notification) or None,
                )
            )

        return NotificationListResponse(
            unread_count=int(unread_count),
            items=items,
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

    async def acknowledge_all_notifications(
        self,
        *,
        recipient_id: int,
    ) -> int:
        notifications = (
            await self.session.execute(
                select(Notification).where(
                    Notification.recipient_id == recipient_id,
                    Notification.status == NotificationStatus.UNREAD.value,
                )
            )
        ).scalars()

        updated = 0
        for notification in notifications:
            notification.status = NotificationStatus.READ.value
            notification.read_at = now()
            updated += 1

        if updated > 0:
            await self.session.flush()
        return updated


__all__ = ['NotificationInboxService']
