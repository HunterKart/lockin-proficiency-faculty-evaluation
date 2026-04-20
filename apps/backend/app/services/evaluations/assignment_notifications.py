from __future__ import annotations

import logging
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import select

from app.core.telemetry import stable_hash
from app.core.timezone import ensure_timezone
from app.jobs.email_dispatch import send_evaluation_assignment_notification_email_job
from app.models.evaluations import EvaluationPeriod, IntendedEvaluator
from app.models.notification import Notification
from app.models.role import Role, RoleName
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.services.evaluations.assignments import normalize_assignment_record_datetime
from app.services.evaluations.base import BaseEvaluationService
from app.services.evaluations.eligibility import (
    AssignmentEligibilityResolution,
    AssignmentEligibilityResolver,
    EligibleRecipient,
)
from app.services.queue.core import EmailEnqueueError, enqueue_email_job

logger = logging.getLogger(__name__)

ASSIGNMENT_NOTIFICATION_SCHEDULED = 'EVALUATION_ASSIGNMENT_SCHEDULED'
ASSIGNMENT_NOTIFICATION_UPDATED = 'EVALUATION_ASSIGNMENT_UPDATED'
ASSIGNMENT_NOTIFICATION_REMINDER = 'EVALUATION_ASSIGNMENT_REMINDER'
ASSIGNMENT_NOTIFICATION_STARTED = 'EVALUATION_ASSIGNMENT_STARTED'
ASSIGNMENT_NOTIFICATION_STARTING_SOON = 'EVALUATION_ASSIGNMENT_STARTING_SOON'
ASSIGNMENT_NOTIFICATION_ENDING_SOON = 'EVALUATION_ASSIGNMENT_ENDING_SOON'

AssignmentNotificationAction = str

_ROLE_PRIORITY = {
    IntendedEvaluator.STUDENT: 1,
    IntendedEvaluator.DEPARTMENT_HEAD: 2,
}


@dataclass(frozen=True, slots=True)
class AssignmentNotificationEmailPayload:
    recipient_email: str
    subject: str
    content: str
    action_type: str
    event_key: str | None = None


@dataclass(frozen=True, slots=True)
class AssignmentNotificationDispatchResult:
    action_type: str
    content: str
    created_notification_count: int
    email_payloads: tuple[AssignmentNotificationEmailPayload, ...]


def build_assignment_notification_subject(*, action_type: str) -> str:
    if action_type == ASSIGNMENT_NOTIFICATION_SCHEDULED:
        return 'Evaluation assignment scheduled'
    if action_type == ASSIGNMENT_NOTIFICATION_UPDATED:
        return 'Evaluation assignment updated'
    if action_type == ASSIGNMENT_NOTIFICATION_REMINDER:
        return 'Evaluation assignment reminder'
    if action_type == ASSIGNMENT_NOTIFICATION_STARTED:
        return 'Evaluation assignment started'
    if action_type == ASSIGNMENT_NOTIFICATION_STARTING_SOON:
        return 'Evaluation assignment starts soon'
    if action_type == ASSIGNMENT_NOTIFICATION_ENDING_SOON:
        return 'Evaluation assignment ends soon'
    return 'Evaluation assignment notification'


def build_assignment_notification_snapshot(period: EvaluationPeriod) -> dict[str, Any]:
    summary_snapshot = (
        period.summary_snapshot if isinstance(period.summary_snapshot, dict) else None
    )
    if summary_snapshot is not None:
        snapshot = dict(summary_snapshot)
        snapshot['start_at'] = normalize_assignment_record_datetime(period.start_at).isoformat()
        snapshot['end_at'] = normalize_assignment_record_datetime(period.end_at).isoformat()
        return snapshot

    return {
        'assessment_period': period.assessment_period,
        'start_at': normalize_assignment_record_datetime(period.start_at).isoformat(),
        'end_at': normalize_assignment_record_datetime(period.end_at).isoformat(),
    }


def build_assignment_notification_metadata(
    *,
    period: EvaluationPeriod,
    action_type: str,
    snapshot: dict[str, Any] | None = None,
) -> dict[str, Any]:
    notification_snapshot = snapshot or build_assignment_notification_snapshot(period)
    start_at = str(
        notification_snapshot.get('start_at')
        or normalize_assignment_record_datetime(period.start_at).isoformat()
    )
    end_at = str(
        notification_snapshot.get('end_at')
        or normalize_assignment_record_datetime(period.end_at).isoformat()
    )
    event_key_map = {
        ASSIGNMENT_NOTIFICATION_SCHEDULED: f'scheduled:{period.id}:v{period.version}',
        ASSIGNMENT_NOTIFICATION_UPDATED: f'updated:{period.id}:v{period.version}',
        ASSIGNMENT_NOTIFICATION_REMINDER: f'reminder:{period.id}:{start_at}',
        ASSIGNMENT_NOTIFICATION_STARTED: f'started:{period.id}:{start_at}',
        ASSIGNMENT_NOTIFICATION_STARTING_SOON: f'starting_soon:{period.id}:{start_at}',
        ASSIGNMENT_NOTIFICATION_ENDING_SOON: f'ending_soon:{period.id}:{end_at}',
    }
    return {
        'periodId': str(period.id),
        'eventKey': event_key_map.get(action_type),
        'startAt': start_at,
        'endAt': end_at,
        'targetKind': 'assignment',
    }


def _format_dt(value: str | None) -> str:
    if not value:
        return 'the scheduled window'
    try:
        parsed = ensure_timezone(datetime.fromisoformat(value))
    except ValueError:
        return value
    return parsed.strftime('%b %d, %Y %I:%M %p')


def _assessment_label(snapshot: dict[str, Any]) -> str:
    assessment_period = str(snapshot.get('assessment_period') or 'evaluation').strip()
    return assessment_period.replace('_', ' ').title()


def _period_context(snapshot: dict[str, Any]) -> str:
    assessment_label = _assessment_label(snapshot)
    school_year_label = str(snapshot.get('school_year_label') or '').strip()
    semester = str(snapshot.get('semester') or '').strip()
    modality_label = str(snapshot.get('modality_label') or '').strip()

    fragments = [fragment for fragment in (school_year_label, semester) if fragment]
    academic_context = ' · '.join(fragments)
    if modality_label:
        academic_context = (
            f'{academic_context} ({modality_label})' if academic_context else modality_label
        )

    if academic_context:
        return f'{assessment_label} evaluation for {academic_context}'
    return f'{assessment_label} evaluation assignment'


def build_assignment_notification_content(
    *,
    action_type: str,
    snapshot: dict[str, Any],
    reminder_lead_days: int,
) -> str:
    context = _period_context(snapshot)
    start_label = _format_dt(snapshot.get('start_at'))
    end_label = _format_dt(snapshot.get('end_at'))

    if action_type == ASSIGNMENT_NOTIFICATION_SCHEDULED:
        return f'{context} has been scheduled from {start_label} to {end_label}.'
    if action_type == ASSIGNMENT_NOTIFICATION_UPDATED:
        return f'{context} was updated. The current window is {start_label} to {end_label}.'
    if action_type in {
        ASSIGNMENT_NOTIFICATION_REMINDER,
        ASSIGNMENT_NOTIFICATION_STARTING_SOON,
    }:
        day_label = 'day' if reminder_lead_days == 1 else 'days'
        return f'{context} starts in {reminder_lead_days} {day_label} on {start_label}.'
    if action_type == ASSIGNMENT_NOTIFICATION_STARTED:
        return f'{context} is now active until {end_label}.'
    if action_type == ASSIGNMENT_NOTIFICATION_ENDING_SOON:
        day_label = 'day' if reminder_lead_days == 1 else 'days'
        return f'{context} ends in {reminder_lead_days} {day_label} on {end_label}.'
    return f'{context} has a new update.'


def _recipient_type(recipient: EligibleRecipient) -> str:
    if recipient.evaluator_role is IntendedEvaluator.STUDENT:
        return 'Student'
    if recipient.evaluator_role is IntendedEvaluator.DEPARTMENT_HEAD:
        return 'DepartmentHead'
    return 'User'


def _actor_type(actor_user_id: int | None) -> str:
    return 'UniversityAdmin' if actor_user_id is not None else 'System'


def _pick_recipient(
    existing: EligibleRecipient | None, candidate: EligibleRecipient
) -> EligibleRecipient:
    if existing is None:
        return candidate
    existing_priority = _ROLE_PRIORITY.get(existing.evaluator_role, 0)
    candidate_priority = _ROLE_PRIORITY.get(candidate.evaluator_role, 0)
    if candidate_priority > existing_priority:
        return candidate
    if candidate_priority == existing_priority and existing.email is None and candidate.email:
        return candidate
    return existing


def _collapse_notification_recipients(
    recipients: Iterable[EligibleRecipient],
) -> tuple[EligibleRecipient, ...]:
    deduped: dict[int, EligibleRecipient] = {}
    for recipient in recipients:
        deduped[recipient.user_id] = _pick_recipient(deduped.get(recipient.user_id), recipient)
    return tuple(deduped[user_id] for user_id in sorted(deduped))


class AssignmentNotificationService(BaseEvaluationService):
    """Create in-app notifications and queue email for assignment lifecycle events."""

    async def _resolve_reminder_recipients(
        self,
        *,
        university_id: int,
    ) -> tuple[EligibleRecipient, ...]:
        rows = (
            await self.session.execute(
                select(User.id, User.email, Role.name)
                .join(UserRole, UserRole.user_id == User.id)
                .join(Role, Role.id == UserRole.role_id)
                .where(
                    User.university_id == university_id,
                    User.is_active.is_(True),
                    User.status != UserStatus.INACTIVE,
                    Role.name.in_(
                        [
                            RoleName.STUDENT.value,
                            RoleName.DEPARTMENT_HEAD.value,
                        ]
                    ),
                )
                .order_by(User.id.asc())
            )
        ).all()
        recipients = []
        for user_id, email, role_name in rows:
            evaluator_role = (
                IntendedEvaluator.DEPARTMENT_HEAD
                if role_name == RoleName.DEPARTMENT_HEAD.value
                else IntendedEvaluator.STUDENT
            )
            recipients.append(
                EligibleRecipient(
                    user_id=int(user_id),
                    evaluator_role=evaluator_role,
                    email=email,
                )
            )
        return _collapse_notification_recipients(recipients)

    async def _resolve_recipients(
        self,
        *,
        period: EvaluationPeriod,
        action_type: str,
        resolution: AssignmentEligibilityResolution | None,
    ) -> tuple[EligibleRecipient, ...]:
        if action_type in {
            ASSIGNMENT_NOTIFICATION_STARTING_SOON,
            ASSIGNMENT_NOTIFICATION_ENDING_SOON,
        }:
            return await self._resolve_reminder_recipients(university_id=period.university_id)

        resolved = resolution
        if resolved is None:
            resolver = AssignmentEligibilityResolver(session=self.session, settings=self.settings)
            resolved = await resolver.resolve_for_period(period)
        return _collapse_notification_recipients(resolved.recipients)

    async def _existing_recipient_ids(
        self,
        *,
        recipient_ids: list[int],
        action_type: str,
        content: str,
        event_key: str | None,
    ) -> set[int]:
        rows = (
            await self.session.execute(
                select(
                    Notification.recipient_id,
                    Notification.content,
                    Notification.metadata_,
                ).where(
                    Notification.recipient_id.in_(recipient_ids),
                    Notification.action_type == action_type,
                )
            )
        ).all()
        existing: set[int] = set()
        for recipient_id, existing_content, metadata in rows:
            if event_key and isinstance(metadata, dict) and metadata.get('eventKey') == event_key:
                existing.add(int(recipient_id))
                continue
            if event_key is None and existing_content == content:
                existing.add(int(recipient_id))
        return existing

    async def prepare_dispatch(
        self,
        *,
        period: EvaluationPeriod,
        action_type: str,
        actor_user_id: int | None = None,
        resolution: AssignmentEligibilityResolution | None = None,
        snapshot: dict[str, Any] | None = None,
    ) -> AssignmentNotificationDispatchResult:
        recipients = await self._resolve_recipients(
            period=period,
            action_type=action_type,
            resolution=resolution,
        )
        notification_snapshot = snapshot or build_assignment_notification_snapshot(period)
        content = build_assignment_notification_content(
            action_type=action_type,
            snapshot=notification_snapshot,
            reminder_lead_days=self.settings.evaluation_assignment_reminder_lead_days,
        )
        if not recipients:
            return AssignmentNotificationDispatchResult(
                action_type=action_type,
                content=content,
                created_notification_count=0,
                email_payloads=(),
            )

        subject = build_assignment_notification_subject(action_type=action_type)
        metadata = build_assignment_notification_metadata(
            period=period,
            action_type=action_type,
            snapshot=notification_snapshot,
        )
        event_key = metadata.get('eventKey') if isinstance(metadata.get('eventKey'), str) else None
        recipient_ids = [recipient.user_id for recipient in recipients]
        existing_recipient_ids = await self._existing_recipient_ids(
            recipient_ids=recipient_ids,
            action_type=action_type,
            content=content,
            event_key=event_key,
        )

        created_count = 0
        email_payloads: list[AssignmentNotificationEmailPayload] = []
        for recipient in recipients:
            if recipient.user_id in existing_recipient_ids:
                continue

            delivery_methods = ['IN_APP']
            if recipient.email:
                delivery_methods.append('EMAIL')

            self.session.add(
                Notification(
                    university_id=period.university_id,
                    recipient_id=recipient.user_id,
                    recipient_type=_recipient_type(recipient),
                    actor_id=actor_user_id,
                    actor_type=_actor_type(actor_user_id),
                    action_type=action_type,
                    content=content,
                    delivery_methods=delivery_methods,
                    metadata_=dict(metadata),
                )
            )
            created_count += 1

            if recipient.email:
                email_payloads.append(
                    AssignmentNotificationEmailPayload(
                        recipient_email=recipient.email,
                        subject=subject,
                        content=content,
                        action_type=action_type,
                        event_key=event_key,
                    )
                )

        if created_count > 0:
            await self.session.flush()

        return AssignmentNotificationDispatchResult(
            action_type=action_type,
            content=content,
            created_notification_count=created_count,
            email_payloads=tuple(email_payloads),
        )

    def enqueue_email_deliveries(
        self,
        *,
        dispatch_result: AssignmentNotificationDispatchResult,
        request_id: str | None,
    ) -> int:
        queued_count = 0
        for payload in dispatch_result.email_payloads:
            dedupe_source = payload.event_key or payload.content
            try:
                enqueue_email_job(
                    send_evaluation_assignment_notification_email_job,
                    queue_name=self.settings.email_queue_name,
                    kwargs={
                        'recipient_email': payload.recipient_email,
                        'subject': payload.subject,
                        'content': payload.content,
                        'request_id': request_id,
                    },
                    flow=f'evaluation.assignment.email.{payload.action_type.lower()}',
                    request_id=request_id,
                    recipient=payload.recipient_email,
                    dedupe_key=stable_hash(
                        f'{payload.recipient_email}:{payload.action_type}:{dedupe_source}',
                        secret=self.settings.secret_key,
                        context='evaluation-assignment-email',
                    ),
                )
                queued_count += 1
            except EmailEnqueueError as exc:  # pragma: no cover - defensive logging path
                logger.warning(
                    'evaluation_assignment.email_enqueue_failed',
                    extra={
                        'action_type': payload.action_type,
                        'request_id': request_id,
                        'reason': str(exc),
                    },
                )

        return queued_count


__all__ = [
    'ASSIGNMENT_NOTIFICATION_ENDING_SOON',
    'ASSIGNMENT_NOTIFICATION_REMINDER',
    'ASSIGNMENT_NOTIFICATION_SCHEDULED',
    'ASSIGNMENT_NOTIFICATION_STARTED',
    'ASSIGNMENT_NOTIFICATION_STARTING_SOON',
    'ASSIGNMENT_NOTIFICATION_UPDATED',
    'AssignmentNotificationDispatchResult',
    'AssignmentNotificationEmailPayload',
    'AssignmentNotificationService',
    'build_assignment_notification_content',
    'build_assignment_notification_metadata',
    'build_assignment_notification_snapshot',
    'build_assignment_notification_subject',
]
