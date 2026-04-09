from __future__ import annotations

import logging
from dataclasses import dataclass

from sqlalchemy import select

from app.jobs.email_dispatch import send_evaluation_assignment_notification_email_job
from app.models.evaluations import EvaluationPeriod
from app.models.evaluations_analysis import (
    AnalysisBatchStatus,
    AnalysisRunStatus,
    EvaluationAnalysisRun,
)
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
class AnalysisRunAlertEmailPayload:
    recipient_email: str
    subject: str
    content: str
    action_type: str


@dataclass(frozen=True, slots=True)
class AnalysisRunAlertDispatchResult:
    action_type: str | None
    content: str | None
    created_notification_count: int
    email_payloads: tuple[AnalysisRunAlertEmailPayload, ...]


def _format_school_year_label(period: EvaluationPeriod) -> str:
    snapshot = period.summary_snapshot if isinstance(period.summary_snapshot, dict) else {}
    if snapshot.get('school_year_label'):
        return str(snapshot['school_year_label'])
    school_year = period.term.school_year if period.term is not None else None
    if school_year is None:
        return 'Unknown school year'
    return f'AY {school_year.year_start} - {school_year.year_end}'


def _format_semester(period: EvaluationPeriod) -> str:
    snapshot = period.summary_snapshot if isinstance(period.summary_snapshot, dict) else {}
    if snapshot.get('semester'):
        return str(snapshot['semester'])
    if period.term is None:
        return 'Unknown semester'
    return (
        period.term.semester.value
        if hasattr(period.term.semester, 'value')
        else str(period.term.semester)
    )


def _build_subject(*, run: EvaluationAnalysisRun) -> str:
    if run.status is AnalysisRunStatus.FAILED:
        return 'Evaluation analysis run failed'
    return 'Evaluation analysis run completed with partial results'


def _build_content(*, run: EvaluationAnalysisRun) -> str:
    period = run.period
    school_year_label = _format_school_year_label(period)
    semester = _format_semester(period)
    snapshot = period.summary_snapshot if isinstance(period.summary_snapshot, dict) else {}
    assessment_period = (
        str(snapshot.get('assessment_period_label') or period.assessment_period or 'evaluation')
        .replace('_', ' ')
        .title()
    )
    batch_failed_count = sum(
        1
        for batch in run.batches
        if batch.status in {AnalysisBatchStatus.SKIPPED, AnalysisBatchStatus.FAILED}
    )
    error_count = len(run.error_summary or [])
    if run.status is AnalysisRunStatus.FAILED:
        return (
            f'{assessment_period} evaluation analysis for {school_year_label} · {semester} '
            f'failed on run #{run.id}. Failed batches: {batch_failed_count}. '
            f'Logged errors: {error_count}.'
        )
    return (
        f'{assessment_period} evaluation analysis for {school_year_label} · {semester} '
        f'completed with partial results on run #{run.id}. Failed batches: '
        f'{batch_failed_count}. Logged errors: {error_count}.'
    )


class AnalysisRunAlertService(BaseEvaluationService):
    async def _load_recipients(self, *, university_id: int) -> tuple[User, ...]:
        result = await self.session.execute(
            select(User)
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(
                User.university_id == university_id,
                User.is_active.is_(True),
                User.status != UserStatus.INACTIVE,
                Role.name == RoleName.UNIVERSITY_ADMIN.value,
            )
            .order_by(User.id.asc())
        )
        return tuple(result.scalars().all())

    async def prepare_dispatch(
        self,
        *,
        run: EvaluationAnalysisRun,
        previous_status: AnalysisRunStatus | None,
        actor_user_id: int | None = None,
    ) -> AnalysisRunAlertDispatchResult:
        if previous_status is run.status:
            return AnalysisRunAlertDispatchResult(
                action_type=None,
                content=None,
                created_notification_count=0,
                email_payloads=(),
            )
        if run.status not in {
            AnalysisRunStatus.FAILED,
            AnalysisRunStatus.COMPLETED_PARTIAL,
        }:
            return AnalysisRunAlertDispatchResult(
                action_type=None,
                content=None,
                created_notification_count=0,
                email_payloads=(),
            )

        action_type = (
            ANALYSIS_RUN_FAILED_NOTIFICATION
            if run.status is AnalysisRunStatus.FAILED
            else ANALYSIS_RUN_COMPLETED_PARTIAL_NOTIFICATION
        )
        recipients = await self._load_recipients(university_id=run.period.university_id)
        if not recipients:
            return AnalysisRunAlertDispatchResult(
                action_type=action_type,
                content=_build_content(run=run),
                created_notification_count=0,
                email_payloads=(),
            )

        subject = _build_subject(run=run)
        content = _build_content(run=run)
        created_count = 0
        email_payloads: list[AnalysisRunAlertEmailPayload] = []
        for recipient in recipients:
            delivery_methods = ['IN_APP']
            if recipient.email:
                delivery_methods.append('EMAIL')
                email_payloads.append(
                    AnalysisRunAlertEmailPayload(
                        recipient_email=recipient.email,
                        subject=subject,
                        content=content,
                        action_type=action_type,
                    )
                )

            self.session.add(
                Notification(
                    university_id=run.period.university_id,
                    recipient_id=recipient.id,
                    recipient_type='UniversityAdmin',
                    actor_id=actor_user_id,
                    actor_type='UniversityAdmin' if actor_user_id is not None else 'System',
                    action_type=action_type,
                    content=content,
                    delivery_methods=delivery_methods,
                )
            )
            created_count += 1

        await self.session.flush()
        return AnalysisRunAlertDispatchResult(
            action_type=action_type,
            content=content,
            created_notification_count=created_count,
            email_payloads=tuple(email_payloads),
        )

    def enqueue_email_deliveries(
        self,
        *,
        dispatch_result: AnalysisRunAlertDispatchResult,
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
                    flow=f'evaluation.analysis.alert.{payload.action_type.lower()}',
                    request_id=request_id,
                    recipient=payload.recipient_email,
                )
                queued_count += 1
            except EmailEnqueueError:
                logger.warning(
                    'evaluation_analysis.alert_email_enqueue_failed',
                    extra={
                        'action_type': payload.action_type,
                        'recipient': payload.recipient_email,
                        'request_id': request_id,
                    },
                )
        return queued_count

    async def dispatch_run_alert(
        self,
        *,
        run: EvaluationAnalysisRun,
        actor_user_id: int | None = None,
        request_id: str | None,
        previous_status: AnalysisRunStatus | None = None,
    ) -> AnalysisRunAlertDispatchResult:
        dispatch_result = await self.prepare_dispatch(
            run=run,
            previous_status=previous_status,
            actor_user_id=actor_user_id,
        )
        # Mirror the established assignment-notification pattern: persist the run state and inbox
        # rows before queueing email so delivery cannot escape a later rollback.
        await self.session.commit()
        self.enqueue_email_deliveries(
            dispatch_result=dispatch_result,
            request_id=request_id,
        )
        return dispatch_result


EvaluationAnalysisAlertService = AnalysisRunAlertService


__all__ = [
    'ANALYSIS_RUN_COMPLETED_PARTIAL_NOTIFICATION',
    'ANALYSIS_RUN_FAILED_NOTIFICATION',
    'EvaluationAnalysisAlertService',
    'AnalysisRunAlertDispatchResult',
    'AnalysisRunAlertService',
]
