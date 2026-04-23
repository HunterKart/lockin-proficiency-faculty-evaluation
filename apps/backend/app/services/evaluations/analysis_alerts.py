from __future__ import annotations

import logging
from dataclasses import dataclass

from sqlalchemy import select

from app.core.telemetry import stable_hash
from app.jobs.email_dispatch import send_evaluation_assignment_notification_email_job
from app.models.evaluations import EvaluationPeriod
from app.models.evaluations_analysis import (
    AnalysisBatchStatus,
    AnalysisRunStatus,
    EvaluationAnalysisRun,
    EvaluationDepartmentResult,
    EvaluationFacultyResult,
    EvaluationUniversityResult,
)
from app.models.notification import Notification
from app.models.role import Role, RoleName
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.services.evaluations.base import BaseEvaluationService
from app.services.queue.core import EmailEnqueueError, enqueue_email_job

logger = logging.getLogger(__name__)

ANALYSIS_RUN_QUEUED_NOTIFICATION = 'EVALUATION_ANALYSIS_RUN_QUEUED'
ANALYSIS_RUN_STARTED_NOTIFICATION = 'EVALUATION_ANALYSIS_RUN_STARTED'
ANALYSIS_RUN_COMPLETED_NOTIFICATION = 'EVALUATION_ANALYSIS_RUN_COMPLETED'
ANALYSIS_RUN_FAILED_NOTIFICATION = 'EVALUATION_ANALYSIS_RUN_FAILED'
ANALYSIS_RUN_COMPLETED_PARTIAL_NOTIFICATION = 'EVALUATION_ANALYSIS_RUN_COMPLETED_PARTIAL'
ANALYSIS_RESULTS_AVAILABLE_NOTIFICATION = 'EVALUATION_ANALYSIS_RESULTS_AVAILABLE'

_RUN_STATUS_NOTIFICATION_ACTIONS = {
    AnalysisRunStatus.PENDING: ANALYSIS_RUN_QUEUED_NOTIFICATION,
    AnalysisRunStatus.IN_PROGRESS: ANALYSIS_RUN_STARTED_NOTIFICATION,
    AnalysisRunStatus.COMPLETED: ANALYSIS_RUN_COMPLETED_NOTIFICATION,
    AnalysisRunStatus.COMPLETED_PARTIAL: ANALYSIS_RUN_COMPLETED_PARTIAL_NOTIFICATION,
    AnalysisRunStatus.FAILED: ANALYSIS_RUN_FAILED_NOTIFICATION,
}

_RUN_STATUS_LABELS = {
    AnalysisRunStatus.PENDING: 'queued',
    AnalysisRunStatus.IN_PROGRESS: 'started',
    AnalysisRunStatus.COMPLETED: 'completed',
    AnalysisRunStatus.COMPLETED_PARTIAL: 'completed with partial results',
    AnalysisRunStatus.FAILED: 'failed',
}

_RECIPIENT_PRIORITY = {
    'Faculty': 1,
    'DepartmentHead': 2,
    'UniversityAdmin': 3,
}


@dataclass(frozen=True, slots=True)
class AnalysisRunAlertEmailPayload:
    recipient_email: str
    subject: str
    content: str
    action_type: str
    event_key: str | None = None


@dataclass(frozen=True, slots=True)
class AnalysisRunAlertDispatchResult:
    action_type: str | None
    content: str | None
    created_notification_count: int
    email_payloads: tuple[AnalysisRunAlertEmailPayload, ...]


@dataclass(frozen=True, slots=True)
class _AnalysisNotificationRecipient:
    user: User
    recipient_type: str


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


def _assessment_period_label(period: EvaluationPeriod) -> str:
    snapshot = period.summary_snapshot if isinstance(period.summary_snapshot, dict) else {}
    return (
        str(snapshot.get('assessment_period_label') or period.assessment_period or 'evaluation')
        .replace('_', ' ')
        .title()
    )


def _build_subject(*, run: EvaluationAnalysisRun) -> str:
    if run.status is AnalysisRunStatus.PENDING:
        return 'Evaluation analysis run queued'
    if run.status is AnalysisRunStatus.IN_PROGRESS:
        return 'Evaluation analysis run started'
    if run.status is AnalysisRunStatus.COMPLETED:
        return 'Evaluation analysis run completed'
    if run.status is AnalysisRunStatus.FAILED:
        return 'Evaluation analysis run failed'
    return 'Evaluation analysis run completed with partial results'


def _run_university_id(*, run: EvaluationAnalysisRun) -> int:
    if run.period is not None:
        return int(run.period.university_id)
    return int(run.timeframe.university_id)


def _run_school_year_label(*, run: EvaluationAnalysisRun) -> str:
    if run.period is not None:
        return _format_school_year_label(run.period)
    label = (run.timeframe.academic_year_label or '').strip()
    if not label:
        return 'Unknown school year'
    if label.startswith('AY '):
        return label
    if len(label) == 9 and label[4] == '-':
        return f'AY {label[:4]} - {label[5:]}'
    return label


def _run_semester_label(*, run: EvaluationAnalysisRun) -> str:
    if run.period is not None:
        return _format_semester(run.period)
    return str(run.timeframe.term_label or 'Unknown semester')


def _run_assessment_period_label(*, run: EvaluationAnalysisRun) -> str:
    if run.period is not None:
        return _assessment_period_label(run.period)
    return 'Historical'


def _build_content(*, run: EvaluationAnalysisRun) -> str:
    school_year_label = _run_school_year_label(run=run)
    semester = _run_semester_label(run=run)
    assessment_period = _run_assessment_period_label(run=run)
    status_label = _RUN_STATUS_LABELS.get(run.status, run.status.value.replace('_', ' '))
    if run.status in {
        AnalysisRunStatus.PENDING,
        AnalysisRunStatus.IN_PROGRESS,
        AnalysisRunStatus.COMPLETED,
    }:
        return (
            f'{assessment_period} evaluation analysis for {school_year_label} · {semester} '
            f'{status_label} on run #{run.id}.'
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


def _build_results_available_subject() -> str:
    return 'Evaluation results are now available'


def _build_results_available_content(*, run: EvaluationAnalysisRun) -> str:
    return (
        f'{_run_assessment_period_label(run=run)} evaluation results for '
        f'{_run_school_year_label(run=run)} · {_run_semester_label(run=run)} are now available. '
        'Open Evaluation Results to review the completed summaries.'
    )


def _results_available_metadata(*, run: EvaluationAnalysisRun) -> dict[str, str]:
    completed_at = run.completed_at.isoformat() if run.completed_at is not None else f'run-{run.id}'
    target_id = str(run.period_id) if run.period_id is not None else f'timeframe-{run.timeframe_id}'
    return {
        'periodId': '' if run.period_id is None else str(run.period_id),
        'timeframeId': str(run.timeframe_id),
        'runId': str(run.id),
        'completedAt': completed_at,
        'eventKey': f'results_available:{target_id}:{completed_at}',
        'targetKind': 'analysis_results',
    }


def _run_alert_metadata(*, run: EvaluationAnalysisRun, action_type: str) -> dict[str, str]:
    status_at = run.completed_at or run.started_at or run.triggered_at
    status_at_key = status_at.isoformat() if status_at is not None else f'run-{run.id}'
    return {
        'periodId': '' if run.period_id is None else str(run.period_id),
        'timeframeId': str(run.timeframe_id),
        'runId': str(run.id),
        'status': run.status.value,
        'statusAt': status_at_key,
        'eventKey': f'analysis_run:{run.id}:{action_type}:{status_at_key}',
        'targetKind': 'analysis_run',
    }


def _role_recipient_type(role_name: str) -> str:
    if role_name == RoleName.UNIVERSITY_ADMIN.value:
        return 'UniversityAdmin'
    if role_name == RoleName.DEPARTMENT_HEAD.value:
        return 'DepartmentHead'
    return 'Faculty'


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

    async def _has_visible_results(self, *, run: EvaluationAnalysisRun) -> bool:
        faculty_count = int(
            (
                await self.session.scalar(
                    select(EvaluationFacultyResult.id)
                    .where(
                        EvaluationFacultyResult.run_id == run.id,
                        EvaluationFacultyResult.overall_score.is_not(None),
                    )
                    .limit(1)
                )
            )
            or 0
        )
        if faculty_count:
            return True
        department_count = int(
            (
                await self.session.scalar(
                    select(EvaluationDepartmentResult.id)
                    .where(
                        EvaluationDepartmentResult.run_id == run.id,
                        EvaluationDepartmentResult.dept_overall_score.is_not(None),
                    )
                    .limit(1)
                )
            )
            or 0
        )
        if department_count:
            return True
        university_count = int(
            (
                await self.session.scalar(
                    select(EvaluationUniversityResult.id)
                    .where(
                        EvaluationUniversityResult.run_id == run.id,
                        EvaluationUniversityResult.university_overall_score.is_not(None),
                    )
                    .limit(1)
                )
            )
            or 0
        )
        return university_count > 0

    async def _load_results_available_recipients(
        self,
        *,
        run: EvaluationAnalysisRun,
    ) -> tuple[_AnalysisNotificationRecipient, ...]:
        faculty_users = (
            (
                await self.session.execute(
                    select(User)
                    .join(
                        EvaluationFacultyResult,
                        EvaluationFacultyResult.faculty_id == User.id,
                    )
                    .join(UserRole, UserRole.user_id == User.id)
                    .join(Role, Role.id == UserRole.role_id)
                    .where(
                        EvaluationFacultyResult.run_id == run.id,
                        EvaluationFacultyResult.overall_score.is_not(None),
                        User.university_id == _run_university_id(run=run),
                        User.is_active.is_(True),
                        User.status != UserStatus.INACTIVE,
                        Role.name == RoleName.FACULTY.value,
                    )
                    .distinct()
                    .order_by(User.id.asc())
                )
            )
            .scalars()
            .all()
        )

        leadership_rows = (
            await self.session.execute(
                select(User, Role.name)
                .join(UserRole, UserRole.user_id == User.id)
                .join(Role, Role.id == UserRole.role_id)
                .where(
                    User.university_id == _run_university_id(run=run),
                    User.is_active.is_(True),
                    User.status != UserStatus.INACTIVE,
                    Role.name.in_(
                        [
                            RoleName.DEPARTMENT_HEAD.value,
                            RoleName.UNIVERSITY_ADMIN.value,
                        ]
                    ),
                )
                .order_by(User.id.asc())
            )
        ).all()

        recipients: dict[int, _AnalysisNotificationRecipient] = {}
        for user in faculty_users:
            recipients[user.id] = _AnalysisNotificationRecipient(
                user=user,
                recipient_type='Faculty',
            )

        for user, role_name in leadership_rows:
            recipient = _AnalysisNotificationRecipient(
                user=user,
                recipient_type=_role_recipient_type(role_name),
            )
            existing = recipients.get(user.id)
            if (
                existing is None
                or _RECIPIENT_PRIORITY[recipient.recipient_type]
                > _RECIPIENT_PRIORITY[existing.recipient_type]
            ):
                recipients[user.id] = recipient

        return tuple(recipients[user_id] for user_id in sorted(recipients))

    async def _existing_recipient_ids_for_event(
        self,
        *,
        recipient_ids: list[int],
        action_type: str,
        event_key: str,
    ) -> set[int]:
        rows = (
            await self.session.execute(
                select(Notification.recipient_id, Notification.metadata_).where(
                    Notification.recipient_id.in_(recipient_ids),
                    Notification.action_type == action_type,
                )
            )
        ).all()
        return {
            int(recipient_id)
            for recipient_id, metadata in rows
            if isinstance(metadata, dict) and metadata.get('eventKey') == event_key
        }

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
        action_type = _RUN_STATUS_NOTIFICATION_ACTIONS.get(run.status)
        if action_type is None:
            return AnalysisRunAlertDispatchResult(
                action_type=None,
                content=None,
                created_notification_count=0,
                email_payloads=(),
            )

        university_id = _run_university_id(run=run)
        recipients = await self._load_recipients(university_id=university_id)
        metadata = _run_alert_metadata(run=run, action_type=action_type)
        if not recipients:
            return AnalysisRunAlertDispatchResult(
                action_type=action_type,
                content=_build_content(run=run),
                created_notification_count=0,
                email_payloads=(),
            )

        subject = _build_subject(run=run)
        content = _build_content(run=run)
        recipient_ids = [recipient.id for recipient in recipients]
        existing_recipient_ids = await self._existing_recipient_ids_for_event(
            recipient_ids=recipient_ids,
            action_type=action_type,
            event_key=metadata['eventKey'],
        )
        created_count = 0
        email_payloads: list[AnalysisRunAlertEmailPayload] = []
        for recipient in recipients:
            if recipient.id in existing_recipient_ids:
                continue

            delivery_methods = ['IN_APP']
            if recipient.email and run.status in {
                AnalysisRunStatus.FAILED,
                AnalysisRunStatus.COMPLETED_PARTIAL,
            }:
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
                    university_id=university_id,
                    recipient_id=recipient.id,
                    recipient_type='UniversityAdmin',
                    actor_id=actor_user_id,
                    actor_type='UniversityAdmin' if actor_user_id is not None else 'System',
                    action_type=action_type,
                    content=content,
                    delivery_methods=delivery_methods,
                    metadata_=dict(metadata),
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

    async def prepare_results_available_dispatch(
        self,
        *,
        run: EvaluationAnalysisRun,
        actor_user_id: int | None = None,
    ) -> AnalysisRunAlertDispatchResult:
        if run.status is not AnalysisRunStatus.COMPLETED or run.no_responses:
            return AnalysisRunAlertDispatchResult(
                action_type=None,
                content=None,
                created_notification_count=0,
                email_payloads=(),
            )
        if not await self._has_visible_results(run=run):
            return AnalysisRunAlertDispatchResult(
                action_type=ANALYSIS_RESULTS_AVAILABLE_NOTIFICATION,
                content=_build_results_available_content(run=run),
                created_notification_count=0,
                email_payloads=(),
            )

        recipients = await self._load_results_available_recipients(run=run)
        content = _build_results_available_content(run=run)
        if not recipients:
            return AnalysisRunAlertDispatchResult(
                action_type=ANALYSIS_RESULTS_AVAILABLE_NOTIFICATION,
                content=content,
                created_notification_count=0,
                email_payloads=(),
            )

        subject = _build_results_available_subject()
        metadata = _results_available_metadata(run=run)
        event_key = metadata['eventKey']
        recipient_ids = [recipient.user.id for recipient in recipients]
        existing_recipient_ids = await self._existing_recipient_ids_for_event(
            recipient_ids=recipient_ids,
            action_type=ANALYSIS_RESULTS_AVAILABLE_NOTIFICATION,
            event_key=event_key,
        )

        created_count = 0
        email_payloads: list[AnalysisRunAlertEmailPayload] = []
        for recipient in recipients:
            if recipient.user.id in existing_recipient_ids:
                continue

            delivery_methods = ['IN_APP']
            if recipient.user.email:
                delivery_methods.append('EMAIL')
                email_payloads.append(
                    AnalysisRunAlertEmailPayload(
                        recipient_email=recipient.user.email,
                        subject=subject,
                        content=content,
                        action_type=ANALYSIS_RESULTS_AVAILABLE_NOTIFICATION,
                        event_key=event_key,
                    )
                )

            self.session.add(
                Notification(
                    university_id=_run_university_id(run=run),
                    recipient_id=recipient.user.id,
                    recipient_type=recipient.recipient_type,
                    actor_id=actor_user_id,
                    actor_type='UniversityAdmin' if actor_user_id is not None else 'System',
                    action_type=ANALYSIS_RESULTS_AVAILABLE_NOTIFICATION,
                    content=content,
                    delivery_methods=delivery_methods,
                    metadata_=dict(metadata),
                )
            )
            created_count += 1

        if created_count > 0:
            await self.session.flush()

        return AnalysisRunAlertDispatchResult(
            action_type=ANALYSIS_RESULTS_AVAILABLE_NOTIFICATION,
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
                    flow=f'evaluation.analysis.alert.{payload.action_type.lower()}',
                    request_id=request_id,
                    recipient=payload.recipient_email,
                    dedupe_key=stable_hash(
                        f'{payload.recipient_email}:{payload.action_type}:{dedupe_source}',
                        secret=self.settings.secret_key,
                        context='evaluation-analysis-email',
                    ),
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
        await self.session.commit()
        self.enqueue_email_deliveries(
            dispatch_result=dispatch_result,
            request_id=request_id,
        )
        return dispatch_result

    async def dispatch_results_available_alert(
        self,
        *,
        run: EvaluationAnalysisRun,
        actor_user_id: int | None = None,
        request_id: str | None,
    ) -> AnalysisRunAlertDispatchResult:
        dispatch_result = await self.prepare_results_available_dispatch(
            run=run,
            actor_user_id=actor_user_id,
        )
        await self.session.commit()
        self.enqueue_email_deliveries(
            dispatch_result=dispatch_result,
            request_id=request_id,
        )
        return dispatch_result


EvaluationAnalysisAlertService = AnalysisRunAlertService


__all__ = [
    'ANALYSIS_RUN_COMPLETED_NOTIFICATION',
    'ANALYSIS_RESULTS_AVAILABLE_NOTIFICATION',
    'ANALYSIS_RUN_COMPLETED_PARTIAL_NOTIFICATION',
    'ANALYSIS_RUN_FAILED_NOTIFICATION',
    'ANALYSIS_RUN_QUEUED_NOTIFICATION',
    'ANALYSIS_RUN_STARTED_NOTIFICATION',
    'EvaluationAnalysisAlertService',
    'AnalysisRunAlertDispatchResult',
    'AnalysisRunAlertService',
]
