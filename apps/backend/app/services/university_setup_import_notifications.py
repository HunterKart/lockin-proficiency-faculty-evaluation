from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.notification import Notification
from app.models.university_setup_import import (
    UniversitySetupImportSession,
    UniversitySetupImportStatus,
    UniversitySetupImportType,
)

UNIVERSITY_SETUP_IMPORT_COMPLETED_NOTIFICATION = 'UNIVERSITY_SETUP_IMPORT_COMPLETED'
UNIVERSITY_SETUP_IMPORT_FAILED_NOTIFICATION = 'UNIVERSITY_SETUP_IMPORT_FAILED'


def _import_label(import_type: UniversitySetupImportType) -> str:
    if import_type is UniversitySetupImportType.USERS:
        return 'Users import'
    if import_type is UniversitySetupImportType.DEPARTMENTS_PROGRAMS:
        return 'Departments & Programs import'
    if import_type is UniversitySetupImportType.SUBJECTS:
        return 'Subjects import'
    if import_type is UniversitySetupImportType.SUBJECT_OFFERINGS:
        return 'Subject offerings import'
    if import_type is UniversitySetupImportType.ENROLLMENTS:
        return 'Enrollments import'
    if import_type is UniversitySetupImportType.HISTORICAL_EVALUATIONS:
        return 'Historical evaluations import'
    return 'University setup import'


def build_import_notification_content(
    *,
    import_session: UniversitySetupImportSession,
    action_type: str,
) -> str:
    label = _import_label(import_session.import_type)
    if action_type == UNIVERSITY_SETUP_IMPORT_COMPLETED_NOTIFICATION:
        return (
            f'{label} completed for {import_session.source_filename}. '
            f'{import_session.rows_detected} row(s) processed.'
        )
    detail = import_session.last_error_message or 'Review the import summary for details.'
    return f'{label} failed for {import_session.source_filename}. {detail}'


async def create_import_outcome_notification(
    session: AsyncSession,
    *,
    import_session: UniversitySetupImportSession,
) -> None:
    if import_session.created_by_user_id is None:
        return

    if import_session.status is UniversitySetupImportStatus.COMPLETED:
        action_type = UNIVERSITY_SETUP_IMPORT_COMPLETED_NOTIFICATION
        outcome = 'completed'
    elif import_session.status in {
        UniversitySetupImportStatus.ANALYSIS_FAILED,
        UniversitySetupImportStatus.APPLY_FAILED,
    }:
        action_type = UNIVERSITY_SETUP_IMPORT_FAILED_NOTIFICATION
        outcome = import_session.status.value
    else:
        return

    event_key = f'university_setup_import:{import_session.id}:{outcome}'
    existing_rows = (
        await session.execute(
            select(Notification).where(
                Notification.recipient_id == import_session.created_by_user_id,
                Notification.action_type == action_type,
            )
        )
    ).scalars()
    for notification in existing_rows:
        metadata = notification.metadata_ if isinstance(notification.metadata_, dict) else {}
        if metadata.get('eventKey') == event_key:
            return

    session.add(
        Notification(
            university_id=import_session.university_id,
            recipient_id=import_session.created_by_user_id,
            recipient_type='UniversityAdmin',
            actor_id=None,
            actor_type='System',
            action_type=action_type,
            content=build_import_notification_content(
                import_session=import_session,
                action_type=action_type,
            ),
            delivery_methods=['IN_APP'],
            metadata_={
                'eventKey': event_key,
                'sessionId': str(import_session.id),
                'importType': import_session.import_type.value,
                'outcome': outcome,
            },
        )
    )


__all__ = [
    'UNIVERSITY_SETUP_IMPORT_COMPLETED_NOTIFICATION',
    'UNIVERSITY_SETUP_IMPORT_FAILED_NOTIFICATION',
    'build_import_notification_content',
    'create_import_outcome_notification',
]
