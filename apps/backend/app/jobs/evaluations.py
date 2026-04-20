from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.timezone import ensure_timezone, now
from app.db.session import async_session_factory
from app.jobs.evaluation_analysis import (
    mark_analysis_run_enqueue_failure,
    queue_period_analysis_job,
)
from app.models.academic import SchoolTerm
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    PeriodState,
)
from app.services.evaluations.analysis_runs import EvaluationAnalysisRunService
from app.services.evaluations.assignment_lifecycle import (
    AssignmentLifecycleService,
)
from app.services.evaluations.assignment_notifications import (
    ASSIGNMENT_NOTIFICATION_ENDING_SOON,
    ASSIGNMENT_NOTIFICATION_REMINDER,
    ASSIGNMENT_NOTIFICATION_STARTED,
    ASSIGNMENT_NOTIFICATION_STARTING_SOON,
    AssignmentNotificationDispatchResult,
    AssignmentNotificationService,
    build_assignment_notification_snapshot,
)
from app.services.evaluations.assignments import normalize_assignment_record_datetime
from app.services.evaluations.eligibility import AssignmentEligibilityResolver
from app.services.evaluations.tasks import (
    AssignmentTaskMaterializationResult,
    AssignmentTaskService,
)
from app.services.queue.core import cancel_queued_job, enqueue_delayed_job

LIFECYCLE_QUEUE_NAME = 'default'
LIFECYCLE_JOB_TIMEOUT_SECONDS = 120
LIFECYCLE_RESULT_TTL_SECONDS = 60 * 60
LIFECYCLE_FAILURE_TTL_SECONDS = 7 * 24 * 60 * 60

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class AssignmentLifecycleJobResult:
    period_id: int
    action: str
    state_before: str | None
    state_after: str | None
    created_student_task_count: int = 0
    created_department_head_task_count: int = 0

    @property
    def total_created_task_count(self) -> int:
        return self.created_student_task_count + self.created_department_head_task_count

    def to_dict(self) -> dict[str, int | str | None]:
        return {
            'period_id': self.period_id,
            'action': self.action,
            'state_before': self.state_before,
            'state_after': self.state_after,
            'created_student_task_count': self.created_student_task_count,
            'created_department_head_task_count': self.created_department_head_task_count,
            'total_created_task_count': self.total_created_task_count,
        }


@dataclass(frozen=True, slots=True)
class AssignmentLifecycleJobIds:
    activation_job_id: str | None
    end_job_id: str | None


@dataclass(frozen=True, slots=True)
class AssignmentNotificationJobIds:
    start_reminder_job_id: str | None
    end_reminder_job_id: str | None


@dataclass(frozen=True, slots=True)
class AssignmentNotificationJobResult:
    period_id: int
    action: str
    dispatched_notification_count: int
    queued_email_count: int

    def to_dict(self) -> dict[str, int | str]:
        return {
            'period_id': self.period_id,
            'action': self.action,
            'dispatched_notification_count': self.dispatched_notification_count,
            'queued_email_count': self.queued_email_count,
        }


def activation_job_id_for_period(period_id: int) -> str:
    return f'evaluation-period-{period_id}-activate'


def end_job_id_for_period(period_id: int) -> str:
    return f'evaluation-period-{period_id}-end'


def start_reminder_job_id_for_period(period_id: int) -> str:
    return f'evaluation-period-{period_id}-start-reminder'


def end_reminder_job_id_for_period(period_id: int) -> str:
    return f'evaluation-period-{period_id}-end-reminder'


def cancel_period_lifecycle_jobs(*, period_id: int) -> AssignmentLifecycleJobIds:
    activation_job_id = activation_job_id_for_period(period_id)
    end_job_id = end_job_id_for_period(period_id)
    cancel_queued_job(job_id=activation_job_id)
    cancel_queued_job(job_id=end_job_id)
    return AssignmentLifecycleJobIds(
        activation_job_id=activation_job_id,
        end_job_id=end_job_id,
    )


def cancel_period_notification_jobs(*, period_id: int) -> AssignmentNotificationJobIds:
    start_reminder_job_id = start_reminder_job_id_for_period(period_id)
    end_reminder_job_id = end_reminder_job_id_for_period(period_id)
    cancel_queued_job(job_id=start_reminder_job_id)
    cancel_queued_job(job_id=end_reminder_job_id)
    return AssignmentNotificationJobIds(
        start_reminder_job_id=start_reminder_job_id,
        end_reminder_job_id=end_reminder_job_id,
    )


def ensure_period_lifecycle_jobs(
    *,
    period: EvaluationPeriod,
    request_id: str | None = None,
    reference_time: datetime | None = None,
) -> AssignmentLifecycleJobIds:
    activation_job_id = activation_job_id_for_period(period.id)
    end_job_id = end_job_id_for_period(period.id)
    cancel_period_lifecycle_jobs(period_id=period.id)

    current_time = ensure_timezone(reference_time or now())
    start_at = normalize_assignment_record_datetime(period.start_at)
    end_at = normalize_assignment_record_datetime(period.end_at)

    scheduled_activation_job_id: str | None = None
    scheduled_end_job_id: str | None = None

    if period.state is PeriodState.SCHEDULED:
        scheduled_activation_job_id = enqueue_delayed_job(
            activate_assignment_period_job,
            queue_name=LIFECYCLE_QUEUE_NAME,
            when=max(start_at, current_time),
            kwargs={'period_id': period.id},
            flow='evaluation.assignment.activate',
            request_id=request_id,
            job_id=activation_job_id,
            description=f'evaluation.assignment.activate:{period.id}',
            job_timeout_seconds=LIFECYCLE_JOB_TIMEOUT_SECONDS,
            result_ttl_seconds=LIFECYCLE_RESULT_TTL_SECONDS,
            failure_ttl_seconds=LIFECYCLE_FAILURE_TTL_SECONDS,
        )
        scheduled_end_job_id = enqueue_delayed_job(
            end_assignment_period_job,
            queue_name=LIFECYCLE_QUEUE_NAME,
            when=max(end_at, current_time),
            kwargs={'period_id': period.id},
            flow='evaluation.assignment.end',
            request_id=request_id,
            job_id=end_job_id,
            description=f'evaluation.assignment.end:{period.id}',
            job_timeout_seconds=LIFECYCLE_JOB_TIMEOUT_SECONDS,
            result_ttl_seconds=LIFECYCLE_RESULT_TTL_SECONDS,
            failure_ttl_seconds=LIFECYCLE_FAILURE_TTL_SECONDS,
        )
    elif period.state is PeriodState.ACTIVE:
        scheduled_end_job_id = enqueue_delayed_job(
            end_assignment_period_job,
            queue_name=LIFECYCLE_QUEUE_NAME,
            when=max(end_at, current_time),
            kwargs={'period_id': period.id},
            flow='evaluation.assignment.end',
            request_id=request_id,
            job_id=end_job_id,
            description=f'evaluation.assignment.end:{period.id}',
            job_timeout_seconds=LIFECYCLE_JOB_TIMEOUT_SECONDS,
            result_ttl_seconds=LIFECYCLE_RESULT_TTL_SECONDS,
            failure_ttl_seconds=LIFECYCLE_FAILURE_TTL_SECONDS,
        )

    return AssignmentLifecycleJobIds(
        activation_job_id=scheduled_activation_job_id,
        end_job_id=scheduled_end_job_id,
    )


def ensure_period_notification_jobs(
    *,
    period: EvaluationPeriod,
    request_id: str | None = None,
    reference_time: datetime | None = None,
) -> AssignmentNotificationJobIds:
    cancel_period_notification_jobs(period_id=period.id)

    if (
        period.state not in {PeriodState.SCHEDULED, PeriodState.ACTIVE}
        or not period.notification_enabled
    ):
        return AssignmentNotificationJobIds(
            start_reminder_job_id=None,
            end_reminder_job_id=None,
        )

    current_time = ensure_timezone(reference_time or now())
    start_at = normalize_assignment_record_datetime(period.start_at)
    end_at = normalize_assignment_record_datetime(period.end_at)
    lead_days = settings.evaluation_assignment_reminder_lead_days
    start_reminder_at = start_at - timedelta(days=lead_days)
    end_reminder_at = end_at - timedelta(days=lead_days)
    snapshot = build_assignment_notification_snapshot(period)

    scheduled_start_reminder_job_id: str | None = None
    if period.state is PeriodState.SCHEDULED:
        scheduled_start_reminder_job_id = enqueue_delayed_job(
            dispatch_assignment_notification_job,
            queue_name=LIFECYCLE_QUEUE_NAME,
            when=max(start_reminder_at, current_time),
            kwargs={
                'period_id': period.id,
                'action_type': ASSIGNMENT_NOTIFICATION_STARTING_SOON,
                'summary_snapshot': snapshot,
                'require_notifications_enabled': True,
                'required_state': PeriodState.SCHEDULED.value,
                'expected_start_at_iso': start_at.isoformat(),
                'request_id': request_id,
            },
            flow='evaluation.assignment.starting_soon',
            request_id=request_id,
            job_id=start_reminder_job_id_for_period(period.id),
            description=f'evaluation.assignment.starting_soon:{period.id}',
            job_timeout_seconds=LIFECYCLE_JOB_TIMEOUT_SECONDS,
            result_ttl_seconds=LIFECYCLE_RESULT_TTL_SECONDS,
            failure_ttl_seconds=LIFECYCLE_FAILURE_TTL_SECONDS,
        )

    scheduled_end_reminder_job_id = enqueue_delayed_job(
        dispatch_assignment_notification_job,
        queue_name=LIFECYCLE_QUEUE_NAME,
        when=max(end_reminder_at, current_time),
        kwargs={
            'period_id': period.id,
            'action_type': ASSIGNMENT_NOTIFICATION_ENDING_SOON,
            'summary_snapshot': snapshot,
            'require_notifications_enabled': True,
            'expected_end_at_iso': end_at.isoformat(),
            'request_id': request_id,
        },
        flow='evaluation.assignment.ending_soon',
        request_id=request_id,
        job_id=end_reminder_job_id_for_period(period.id),
        description=f'evaluation.assignment.ending_soon:{period.id}',
        job_timeout_seconds=LIFECYCLE_JOB_TIMEOUT_SECONDS,
        result_ttl_seconds=LIFECYCLE_RESULT_TTL_SECONDS,
        failure_ttl_seconds=LIFECYCLE_FAILURE_TTL_SECONDS,
    )

    return AssignmentNotificationJobIds(
        start_reminder_job_id=scheduled_start_reminder_job_id,
        end_reminder_job_id=scheduled_end_reminder_job_id,
    )


def queue_assignment_notification_job(
    *,
    period: EvaluationPeriod,
    action_type: str,
    actor_user_id: int | None = None,
    request_id: str | None = None,
) -> str:
    action_slug = _notification_action_slug(action_type)
    job_id = f'evaluation-period-{period.id}-notify-{action_slug}-v{period.version}'
    return enqueue_delayed_job(
        dispatch_assignment_notification_job,
        queue_name=LIFECYCLE_QUEUE_NAME,
        when=ensure_timezone(now()),
        kwargs={
            'period_id': period.id,
            'action_type': action_type,
            'summary_snapshot': build_assignment_notification_snapshot(period),
            'actor_user_id': actor_user_id,
            'request_id': request_id,
        },
        flow=f'evaluation.assignment.notify.{action_slug}',
        request_id=request_id,
        job_id=job_id,
        description=f'evaluation.assignment.notify:{period.id}:{action_slug}',
        job_timeout_seconds=LIFECYCLE_JOB_TIMEOUT_SECONDS,
        result_ttl_seconds=LIFECYCLE_RESULT_TTL_SECONDS,
        failure_ttl_seconds=LIFECYCLE_FAILURE_TTL_SECONDS,
    )


async def run_activation_job(
    *,
    session: AsyncSession,
    period_id: int,
    reference_time: datetime | None = None,
) -> AssignmentLifecycleJobResult:
    return await _run_lifecycle_job(
        session=session,
        period_id=period_id,
        reference_time=reference_time,
        target='activate',
    )


async def run_end_job(
    *,
    session: AsyncSession,
    period_id: int,
    reference_time: datetime | None = None,
    enqueue_analysis: bool = True,
) -> AssignmentLifecycleJobResult:
    return await _run_lifecycle_job(
        session=session,
        period_id=period_id,
        reference_time=reference_time,
        target='end',
        enqueue_analysis=enqueue_analysis,
    )


async def run_assignment_notification_job(
    *,
    session: AsyncSession,
    period_id: int,
    action_type: str,
    summary_snapshot: dict[str, Any] | None = None,
    actor_user_id: int | None = None,
    require_notifications_enabled: bool = False,
    required_state: str | None = None,
    expected_start_at_iso: str | None = None,
    expected_end_at_iso: str | None = None,
    reference_time: datetime | None = None,
    request_id: str | None = None,
) -> AssignmentNotificationJobResult:
    return await _run_assignment_notification_job(
        session=session,
        period_id=period_id,
        action_type=action_type,
        summary_snapshot=summary_snapshot,
        actor_user_id=actor_user_id,
        require_notifications_enabled=require_notifications_enabled,
        required_state=required_state,
        expected_start_at_iso=expected_start_at_iso,
        expected_end_at_iso=expected_end_at_iso,
        reference_time=reference_time,
        request_id=request_id,
    )


def activate_assignment_period_job(
    *,
    period_id: int,
    reference_time_iso: str | None = None,
) -> dict[str, int | str | None]:
    result = asyncio.run(
        _run_lifecycle_job_in_new_session(
            period_id=period_id,
            reference_time_iso=reference_time_iso,
            target='activate',
            enqueue_analysis=True,
            session_factory=async_session_factory,
        )
    )
    return result.to_dict()


def end_assignment_period_job(
    *,
    period_id: int,
    reference_time_iso: str | None = None,
) -> dict[str, int | str | None]:
    result = asyncio.run(
        _run_lifecycle_job_in_new_session(
            period_id=period_id,
            reference_time_iso=reference_time_iso,
            target='end',
            enqueue_analysis=True,
            session_factory=async_session_factory,
        )
    )
    return result.to_dict()


def dispatch_assignment_notification_job(
    *,
    period_id: int,
    action_type: str,
    summary_snapshot: dict[str, Any] | None = None,
    actor_user_id: int | None = None,
    require_notifications_enabled: bool = False,
    required_state: str | None = None,
    expected_start_at_iso: str | None = None,
    expected_end_at_iso: str | None = None,
    reference_time_iso: str | None = None,
    request_id: str | None = None,
) -> dict[str, int | str]:
    result = asyncio.run(
        _run_assignment_notification_job_in_new_session(
            period_id=period_id,
            action_type=action_type,
            summary_snapshot=summary_snapshot,
            actor_user_id=actor_user_id,
            require_notifications_enabled=require_notifications_enabled,
            required_state=required_state,
            expected_start_at_iso=expected_start_at_iso,
            expected_end_at_iso=expected_end_at_iso,
            reference_time_iso=reference_time_iso,
            request_id=request_id,
            session_factory=async_session_factory,
        )
    )
    return result.to_dict()


async def _run_lifecycle_job_in_new_session(
    *,
    period_id: int,
    reference_time_iso: str | None,
    target: str,
    enqueue_analysis: bool,
    session_factory: async_sessionmaker[AsyncSession],
) -> AssignmentLifecycleJobResult:
    reference_time = (
        ensure_timezone(datetime.fromisoformat(reference_time_iso)) if reference_time_iso else None
    )
    async with session_factory() as session:
        if target == 'activate':
            return await run_activation_job(
                session=session,
                period_id=period_id,
                reference_time=reference_time,
            )
        return await run_end_job(
            session=session,
            period_id=period_id,
            reference_time=reference_time,
            enqueue_analysis=enqueue_analysis,
        )


async def _run_assignment_notification_job_in_new_session(
    *,
    period_id: int,
    action_type: str,
    summary_snapshot: dict[str, Any] | None,
    actor_user_id: int | None,
    require_notifications_enabled: bool,
    required_state: str | None,
    expected_start_at_iso: str | None,
    expected_end_at_iso: str | None,
    reference_time_iso: str | None,
    request_id: str | None,
    session_factory: async_sessionmaker[AsyncSession],
) -> AssignmentNotificationJobResult:
    reference_time = (
        ensure_timezone(datetime.fromisoformat(reference_time_iso)) if reference_time_iso else None
    )
    async with session_factory() as session:
        return await run_assignment_notification_job(
            session=session,
            period_id=period_id,
            action_type=action_type,
            summary_snapshot=summary_snapshot,
            actor_user_id=actor_user_id,
            require_notifications_enabled=require_notifications_enabled,
            required_state=required_state,
            expected_start_at_iso=expected_start_at_iso,
            expected_end_at_iso=expected_end_at_iso,
            reference_time=reference_time,
            request_id=request_id,
        )


async def _run_lifecycle_job(
    *,
    session: AsyncSession,
    period_id: int,
    reference_time: datetime | None,
    target: str,
    enqueue_analysis: bool = True,
) -> AssignmentLifecycleJobResult:
    period = await _load_period_for_job(session=session, period_id=period_id)
    if period is None:
        await session.rollback()
        return AssignmentLifecycleJobResult(
            period_id=period_id,
            action='missing',
            state_before=None,
            state_after=None,
        )

    current_time = ensure_timezone(reference_time or now())
    start_at = normalize_assignment_record_datetime(period.start_at)
    end_at = normalize_assignment_record_datetime(period.end_at)
    lifecycle = AssignmentLifecycleService(session=session, settings=settings)
    task_service = AssignmentTaskService(session=session, settings=lifecycle.settings)
    notification_service = AssignmentNotificationService(
        session=session,
        settings=lifecycle.settings,
    )

    resolved_period_id = period.id
    state_before = _state_value(period.state)
    transitions: list[str] = []
    task_result = AssignmentTaskMaterializationResult(
        created_student_task_count=0,
        created_department_head_task_count=0,
        created_task_ids=(),
    )
    started_dispatch: AssignmentNotificationDispatchResult | None = None
    analysis_run_period_id: int | None = None
    skip_task_materialization = target == 'end' and current_time >= end_at
    if period.state is PeriodState.SCHEDULED:
        required_boundary = start_at if target == 'activate' else end_at
        if current_time < required_boundary:
            await session.rollback()
            return AssignmentLifecycleJobResult(
                period_id=resolved_period_id,
                action='noop',
                state_before=state_before,
                state_after=state_before,
            )

    elif period.state is PeriodState.ARCHIVED or period.state is PeriodState.ENDED:
        await session.rollback()
        return AssignmentLifecycleJobResult(
            period_id=resolved_period_id,
            action='noop',
            state_before=state_before,
            state_after=state_before,
        )

    if period.state is PeriodState.SCHEDULED and current_time >= start_at:
        resolution = None
        if not skip_task_materialization:
            resolver = AssignmentEligibilityResolver(session=session, settings=lifecycle.settings)
            resolution = await resolver.resolve_for_period(period)
        await lifecycle.apply_period_transition(
            period=period,
            to_state=PeriodState.ACTIVE,
            reference_time=current_time,
        )
        transitions.append('activated')
        if not skip_task_materialization:
            task_result = await task_service.materialize_period_tasks(
                period=period,
                resolution=resolution,
            )
            if period.notification_enabled:
                started_dispatch = await notification_service.prepare_dispatch(
                    period=period,
                    action_type=ASSIGNMENT_NOTIFICATION_STARTED,
                    resolution=resolution,
                    snapshot=build_assignment_notification_snapshot(period),
                )
    elif period.state is PeriodState.ACTIVE and not skip_task_materialization:
        task_result = await task_service.materialize_period_tasks(period=period)

    if period.state is PeriodState.ACTIVE and current_time >= end_at:
        await lifecycle.apply_period_transition(
            period=period,
            to_state=PeriodState.ENDED,
            reference_time=current_time,
        )
        transitions.append('ended')
        if settings.analysis_pipeline_enabled:
            analysis_run_service = EvaluationAnalysisRunService(session=session, settings=settings)
            analysis_run_creation = await analysis_run_service.ensure_pending_run(period=period)
            if analysis_run_creation.created:
                analysis_run_period_id = resolved_period_id

    await session.commit()
    try:
        if 'ended' in transitions:
            cancel_period_notification_jobs(period_id=resolved_period_id)
        elif 'activated' in transitions and period.notification_enabled:
            ensure_period_notification_jobs(
                period=period,
                request_id=None,
                reference_time=current_time,
            )
    except Exception as exc:  # pragma: no cover - defensive logging path
        logger.warning(
            'evaluation_assignment.notification_reconcile_failed',
            extra={
                'period_id': resolved_period_id,
                'transitions': transitions,
                'error': str(exc),
            },
        )
    if analysis_run_period_id is not None and enqueue_analysis:
        try:
            queue_period_analysis_job(period_id=analysis_run_period_id, request_id=None)
        except Exception as exc:
            await mark_analysis_run_enqueue_failure(
                period_id=analysis_run_period_id,
                error=exc,
                session=session,
            )
    if started_dispatch is not None:
        notification_service.enqueue_email_deliveries(
            dispatch_result=started_dispatch,
            request_id=None,
        )

    action = _derive_job_action(
        transitions=tuple(transitions),
        task_result=task_result,
    )
    return AssignmentLifecycleJobResult(
        period_id=resolved_period_id,
        action=action,
        state_before=state_before,
        state_after=_state_value(period.state),
        created_student_task_count=task_result.created_student_task_count,
        created_department_head_task_count=task_result.created_department_head_task_count,
    )


async def _run_assignment_notification_job(
    *,
    session: AsyncSession,
    period_id: int,
    action_type: str,
    summary_snapshot: dict[str, Any] | None,
    actor_user_id: int | None,
    require_notifications_enabled: bool,
    required_state: str | None,
    expected_start_at_iso: str | None,
    expected_end_at_iso: str | None,
    reference_time: datetime | None,
    request_id: str | None,
) -> AssignmentNotificationJobResult:
    period = await _load_period_for_notification_job(session=session, period_id=period_id)
    if period is None:
        await session.rollback()
        return AssignmentNotificationJobResult(
            period_id=period_id,
            action='missing',
            dispatched_notification_count=0,
            queued_email_count=0,
        )

    resolved_period_id = period.id
    current_time = ensure_timezone(reference_time or now())
    start_at = normalize_assignment_record_datetime(period.start_at)
    end_at = normalize_assignment_record_datetime(period.end_at)
    reminder_lead_delta = timedelta(days=settings.evaluation_assignment_reminder_lead_days)
    start_reminder_at = start_at - reminder_lead_delta
    end_reminder_at = end_at - reminder_lead_delta

    if required_state is not None and _state_value(period.state) != required_state:
        await session.rollback()
        return AssignmentNotificationJobResult(
            period_id=resolved_period_id,
            action='noop',
            dispatched_notification_count=0,
            queued_email_count=0,
        )

    if require_notifications_enabled and not period.notification_enabled:
        await session.rollback()
        return AssignmentNotificationJobResult(
            period_id=resolved_period_id,
            action='noop',
            dispatched_notification_count=0,
            queued_email_count=0,
        )

    if expected_start_at_iso is not None and start_at.isoformat() != expected_start_at_iso:
        await session.rollback()
        return AssignmentNotificationJobResult(
            period_id=resolved_period_id,
            action='noop',
            dispatched_notification_count=0,
            queued_email_count=0,
        )

    if expected_end_at_iso is not None and end_at.isoformat() != expected_end_at_iso:
        await session.rollback()
        return AssignmentNotificationJobResult(
            period_id=resolved_period_id,
            action='noop',
            dispatched_notification_count=0,
            queued_email_count=0,
        )

    if action_type in {
        ASSIGNMENT_NOTIFICATION_REMINDER,
        ASSIGNMENT_NOTIFICATION_STARTING_SOON,
    } and (current_time < start_reminder_at or current_time >= start_at):
        await session.rollback()
        return AssignmentNotificationJobResult(
            period_id=resolved_period_id,
            action='noop',
            dispatched_notification_count=0,
            queued_email_count=0,
        )

    if action_type == ASSIGNMENT_NOTIFICATION_ENDING_SOON:
        if period.state in {PeriodState.ARCHIVED, PeriodState.ENDED} or current_time >= end_at:
            await session.rollback()
            return AssignmentNotificationJobResult(
                period_id=resolved_period_id,
                action='noop',
                dispatched_notification_count=0,
                queued_email_count=0,
            )
        if current_time < end_reminder_at:
            await session.rollback()
            return AssignmentNotificationJobResult(
                period_id=resolved_period_id,
                action='noop',
                dispatched_notification_count=0,
                queued_email_count=0,
            )

    notification_service = AssignmentNotificationService(session=session, settings=settings)
    dispatch_result = await notification_service.prepare_dispatch(
        period=period,
        action_type=action_type,
        actor_user_id=actor_user_id,
        snapshot=summary_snapshot or build_assignment_notification_snapshot(period),
    )
    await session.commit()
    queued_email_count = notification_service.enqueue_email_deliveries(
        dispatch_result=dispatch_result,
        request_id=request_id,
    )
    return AssignmentNotificationJobResult(
        period_id=resolved_period_id,
        action=_notification_action_slug(action_type),
        dispatched_notification_count=dispatch_result.created_notification_count,
        queued_email_count=queued_email_count,
    )


async def _load_period_for_job(
    *,
    session: AsyncSession,
    period_id: int,
) -> EvaluationPeriod | None:
    stmt = (
        select(EvaluationPeriod)
        .options(
            selectinload(EvaluationPeriod.term).selectinload(SchoolTerm.school_year),
            selectinload(EvaluationPeriod.assignments).selectinload(
                EvaluationPeriodTemplate.template_version
            ),
        )
        .where(EvaluationPeriod.id == period_id)
        .with_for_update()
    )
    return await session.scalar(stmt)


async def _load_period_for_notification_job(
    *,
    session: AsyncSession,
    period_id: int,
) -> EvaluationPeriod | None:
    stmt = select(EvaluationPeriod).where(EvaluationPeriod.id == period_id).with_for_update()
    return await session.scalar(stmt)


def _derive_job_action(
    *,
    transitions: tuple[str, ...],
    task_result: AssignmentTaskMaterializationResult,
) -> str:
    if transitions == ('activated', 'ended'):
        return 'activated_and_ended'
    if transitions == ('activated',):
        return 'activated'
    if transitions == ('ended',):
        return 'ended'
    if task_result.total_created_task_count > 0:
        return 'materialized_tasks'
    return 'noop'


def _state_value(value: PeriodState | None) -> str | None:
    if value is None:
        return None
    return value.value if hasattr(value, 'value') else str(value)


def _notification_action_slug(action_type: str) -> str:
    return action_type.removeprefix('EVALUATION_ASSIGNMENT_').lower()


__all__ = [
    'AssignmentNotificationJobIds',
    'AssignmentNotificationJobResult',
    'AssignmentLifecycleJobIds',
    'AssignmentLifecycleJobResult',
    'activate_assignment_period_job',
    'activation_job_id_for_period',
    'cancel_period_lifecycle_jobs',
    'cancel_period_notification_jobs',
    'dispatch_assignment_notification_job',
    'end_reminder_job_id_for_period',
    'end_assignment_period_job',
    'end_job_id_for_period',
    'ensure_period_lifecycle_jobs',
    'ensure_period_notification_jobs',
    'queue_assignment_notification_job',
    'run_activation_job',
    'run_assignment_notification_job',
    'run_end_job',
    'start_reminder_job_id_for_period',
]
