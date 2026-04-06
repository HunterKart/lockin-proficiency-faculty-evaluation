from __future__ import annotations

import logging
from dataclasses import dataclass

from sqlalchemy import and_, func, select
from sqlalchemy.orm import selectinload

from app.jobs.email_dispatch import send_evaluation_assignment_notification_email_job
from app.models.academic import SchoolTerm
from app.models.evaluations import EvaluationPeriod
from app.models.evaluations_analysis import AnalysisRunStatus, EvaluationAnalysisRun
from app.models.notification import Notification
from app.models.role import Role, RoleName
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.services.evaluations.base import BaseEvaluationService
from app.services.queue.core import EmailEnqueueError, enqueue_email_job

logger = logging.getLogger(__name__)

ANALYSIS_RUN_FAILED_NOTIFICATION = 'EVALUATION_ANALYSIS_RUN_FAILED'
ANALYSIS_RUN_COMPLETED_PARTIAL_NOTIFICATION = 'EVALUATION_ANALYSIS_RUN_COMPLETED_PARTIAL'


@dataclass(frozen=True, slots=True)
class AnalysisAlertDispatchResult:
    notification_count: int
    queued_email_count: int


def _format_school_year_label(period: EvaluationPeriod) -> str:
    snapshot = period.summary_snapshot if isinstance(period.summary_snapshot, dict) else {}
    if snapshot.get('school_year_label'):
        return str(snapshot['school_year_label'])
    term = period.term
    school_year = term.school_year if term is not None else None
    if school_year is None:
        return 'Unknown school year'
    return f'AY {school_year.year_start} - {school_year.year_end}'


def _format_semester(period: EvaluationPeriod) -> str:
    snapshot = period.summary_snapshot if isinstance(period.summary_snapshot, dict) else {}
    if snapshot.get('semester'):
        return str(snapshot['semester'])
    term = period.term
    if term is None:
        return 'Unknown semester'
    return term.semester.value if hasattr(term.semester, 'value') else str(term.semester)


def _format_assessment_period(period: EvaluationPeriod) -> str:
    snapshot = period.summary_snapshot if isinstance(period.summary_snapshot, dict) else {}
    if snapshot.get('assessment_period_label'):
        return str(snapshot['assessment_period_label'])
    if snapshot.get('assessment_period'):
        return str(snapshot['assessment_period']).replace('_', ' ').title()
    return period.assessment_period.replace('_', ' ').title()


def build_analysis_period_label(period: EvaluationPeriod) -> str:
    return (
        f'{_format_assessment_period(period)} Evaluation'
        f' · {_format_school_year_label(period)}'
        f' · {_format_semester(period)}'
    )


def build_analysis_alert_subject(*, run_status: AnalysisRunStatus) -> str:
    if run_status is AnalysisRunStatus.FAILED:
        return 'Evaluation analysis run failed'
    return 'Evaluation analysis run completed with partial results'


def build_analysis_alert_content(
    *,
    run: EvaluationAnalysisRun,
    action_type: str,
) -> str:
    period_label = build_analysis_period_label(run.period)
    if action_type == ANALYSIS_RUN_FAILED_NOTIFICATION:
        return (
            f'Analysis run #{run.id} for {period_label} is in failed state. '
            'Open run management to inspect the error summary and rerun when ready.'
        )
    return (
        f'Analysis run #{run.id} for {period_label} completed with partial results. '
        'Open run management to inspect skipped batches before deciding whether to escalate it to failed.'
    )


def _actor_type(actor_user_id: int | None) -> str:
    return 'UniversityAdmin' if actor_user_id is not None else 'System'


class AnalysisAlertService(BaseEvaluationService):
    async def dispatch_for_run(
        self,
        *,
        run_id: int,
        actor_user_id: int | None = None,
        request_id: str | None = None,
    ) -> AnalysisAlertDispatchResult:
        run = await self.session.scalar(
            select(EvaluationAnalysisRun)
            .options(
                selectinload(EvaluationAnalysisRun.period)
                .selectinload(EvaluationPeriod.term)
                .selectinload(SchoolTerm.school_year)
            )
            .where(EvaluationAnalysisRun.id == run_id)
        )
        if run is None or run.period is None:
            return AnalysisAlertDispatchResult(notification_count=0, queued_email_count=0)

        if run.status is AnalysisRunStatus.FAILED:
            action_type = ANALYSIS_RUN_FAILED_NOTIFICATION
        elif run.status is AnalysisRunStatus.COMPLETED_PARTIAL:
            action_type = ANALYSIS_RUN_COMPLETED_PARTIAL_NOTIFICATION
        else:
            return AnalysisAlertDispatchResult(notification_count=0, queued_email_count=0)

        recipients = (
            (
                await self.session.execute(
                    select(User)
                    .join(UserRole, UserRole.user_id == User.id)
                    .join(Role, Role.id == UserRole.role_id)
                    .where(
                        User.university_id == run.period.university_id,
                        User.is_active.is_(True),
                        User.status == UserStatus.ACTIVE,
                        Role.name == RoleName.UNIVERSITY_ADMIN.value,
                    )
                    .order_by(User.id.asc())
                )
            )
            .scalars()
            .all()
        )
        if not recipients:
            return AnalysisAlertDispatchResult(notification_count=0, queued_email_count=0)

        content = build_analysis_alert_content(run=run, action_type=action_type)
        subject = build_analysis_alert_subject(run_status=run.status)

        recipient_ids = [recipient.id for recipient in recipients]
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
        email_recipients: list[str] = []
        for recipient in recipients:
            if recipient.id in existing_recipient_ids:
                continue

            delivery_methods = ['IN_APP']
            if recipient.email:
                delivery_methods.append('EMAIL')

            self.session.add(
                Notification(
                    university_id=run.period.university_id,
                    recipient_id=recipient.id,
                    recipient_type='UniversityAdmin',
                    actor_id=actor_user_id,
                    actor_type=_actor_type(actor_user_id),
                    action_type=action_type,
                    content=content,
                    delivery_methods=delivery_methods,
                )
            )
            created_count += 1
            if recipient.email:
                email_recipients.append(recipient.email)

        if created_count <= 0:
            await self.session.rollback()
            return AnalysisAlertDispatchResult(notification_count=0, queued_email_count=0)

        await self.session.commit()

        queued_email_count = 0
        for recipient_email in email_recipients:
            try:
                enqueue_email_job(
                    send_evaluation_assignment_notification_email_job,
                    queue_name=self.settings.email_queue_name,
                    kwargs={
                        'recipient_email': recipient_email,
                        'subject': subject,
                        'content': content,
                        'request_id': request_id,
                    },
                    flow=f'evaluation.analysis.alert.{run.status.value}',
                    request_id=request_id,
                    recipient=recipient_email,
                )
                queued_email_count += 1
            except EmailEnqueueError as exc:  # pragma: no cover - defensive logging path
                logger.warning(
                    'evaluation_analysis.alert_email_enqueue_failed',
                    extra={
                        'run_id': run.id,
                        'status': run.status.value,
                        'recipient': recipient_email,
                        'error': str(exc),
                    },
                )

        return AnalysisAlertDispatchResult(
            notification_count=created_count,
            queued_email_count=queued_email_count,
        )


__all__ = [
    'ANALYSIS_RUN_COMPLETED_PARTIAL_NOTIFICATION',
    'ANALYSIS_RUN_FAILED_NOTIFICATION',
    'AnalysisAlertDispatchResult',
    'AnalysisAlertService',
    'build_analysis_alert_content',
    'build_analysis_alert_subject',
    'build_analysis_period_label',
]
