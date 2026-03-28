from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import select

from app.core.telemetry import stable_hash
from app.core.timezone import ensure_timezone
from app.jobs.email_dispatch import send_evaluation_assignment_notification_email_job
from app.models.evaluations import EvaluationPeriod, IntendedEvaluator
from app.models.notification import Notification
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

AssignmentNotificationAction = str


@dataclass(frozen=True, slots=True)
class AssignmentNotificationEmailPayload:
    recipient_email: str
    subject: str
    content: str
    action_type: str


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
    return 'Evaluation assignment notification'


def build_assignment_notification_snapshot(period: EvaluationPeriod) -> dict[str, Any]:
    summary_snapshot = (
        period.summary_snapshot if isinstance(period.summary_snapshot, dict) else None
    )
    if summary_snapshot is not None:
        return dict(summary_snapshot)

    return {
        'assessment_period': period.assessment_period,
        'start_at': normalize_assignment_record_datetime(period.start_at).isoformat(),
        'end_at': normalize_assignment_record_datetime(period.end_at).isoformat(),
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
    if action_type == ASSIGNMENT_NOTIFICATION_REMINDER:
        day_label = 'day' if reminder_lead_days == 1 else 'days'
        return f'{context} starts in {reminder_lead_days} {day_label} on {start_label}.'
    if action_type == ASSIGNMENT_NOTIFICATION_STARTED:
        return f'{context} is now active until {end_label}.'
    return f'{context} has a new update.'


def _recipient_type(recipient: EligibleRecipient) -> str:
    if recipient.evaluator_role is IntendedEvaluator.STUDENT:
        return 'Student'
    if recipient.evaluator_role is IntendedEvaluator.DEPARTMENT_HEAD:
        return 'DepartmentHead'
    return 'User'


def _actor_type(actor_user_id: int | None) -> str:
    return 'UniversityAdmin' if actor_user_id is not None else 'System'


def _collapse_notification_recipients(
    resolution: AssignmentEligibilityResolution,
) -> tuple[EligibleRecipient, ...]:
    recipients: dict[int, EligibleRecipient] = {}
    for recipient in resolution.recipients:
        existing = recipients.get(recipient.user_id)
        if existing is None or (existing.email is None and recipient.email is not None):
            recipients[recipient.user_id] = recipient
    return tuple(recipients[user_id] for user_id in sorted(recipients))


class AssignmentNotificationService(BaseEvaluationService):
    """Create in-app notifications and queue email for assignment lifecycle events."""

    async def prepare_dispatch(
        self,
        *,
        period: EvaluationPeriod,
        action_type: str,
        actor_user_id: int | None = None,
        resolution: AssignmentEligibilityResolution | None = None,
        snapshot: dict[str, Any] | None = None,
    ) -> AssignmentNotificationDispatchResult:
        resolved = resolution
        if resolved is None:
            resolver = AssignmentEligibilityResolver(session=self.session, settings=self.settings)
            resolved = await resolver.resolve_for_period(period)

        recipients = _collapse_notification_recipients(resolved)
        if not recipients:
            return AssignmentNotificationDispatchResult(
                action_type=action_type,
                content=build_assignment_notification_content(
                    action_type=action_type,
                    snapshot=snapshot or build_assignment_notification_snapshot(period),
                    reminder_lead_days=self.settings.evaluation_assignment_reminder_lead_days,
                ),
                created_notification_count=0,
                email_payloads=(),
            )

        notification_snapshot = snapshot or build_assignment_notification_snapshot(period)
        content = build_assignment_notification_content(
            action_type=action_type,
            snapshot=notification_snapshot,
            reminder_lead_days=self.settings.evaluation_assignment_reminder_lead_days,
        )
        subject = build_assignment_notification_subject(action_type=action_type)
        recipient_ids = [recipient.user_id for recipient in recipients]
        existing_recipient_ids = set(
            (
                await self.session.execute(
                    select(Notification.recipient_id).where(
                        Notification.recipient_id.in_(recipient_ids),
                        Notification.action_type == action_type,
                        Notification.content == content,
                    )
                )
            ).scalars()
        )

        created_count = 0
        email_payloads: list[AssignmentNotificationEmailPayload] = []
        for recipient in recipients:
            if recipient.user_id in existing_recipient_ids:
                continue

            delivery_methods = ['IN_APP']
            if recipient.email:
                delivery_methods.append('EMAIL')

            notification = Notification(
                university_id=period.university_id,
                recipient_id=recipient.user_id,
                recipient_type=_recipient_type(recipient),
                actor_id=actor_user_id,
                actor_type=_actor_type(actor_user_id),
                action_type=action_type,
                content=content,
                delivery_methods=delivery_methods,
            )
            self.session.add(notification)
            created_count += 1

            if recipient.email:
                email_payloads.append(
                    AssignmentNotificationEmailPayload(
                        recipient_email=recipient.email,
                        subject=subject,
                        content=content,
                        action_type=action_type,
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
                        f'{payload.recipient_email}:{payload.action_type}:{payload.content}',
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
    'ASSIGNMENT_NOTIFICATION_REMINDER',
    'ASSIGNMENT_NOTIFICATION_SCHEDULED',
    'ASSIGNMENT_NOTIFICATION_STARTED',
    'ASSIGNMENT_NOTIFICATION_UPDATED',
    'AssignmentNotificationDispatchResult',
    'AssignmentNotificationEmailPayload',
    'AssignmentNotificationService',
    'build_assignment_notification_content',
    'build_assignment_notification_snapshot',
    'build_assignment_notification_subject',
]
