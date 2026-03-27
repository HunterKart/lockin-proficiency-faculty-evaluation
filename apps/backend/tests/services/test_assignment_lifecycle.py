from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from app.core.config import get_settings
from app.core.timezone import PREFERRED_TIMEZONE, ensure_timezone
from app.jobs.evaluations import (
    activation_job_id_for_period,
    end_job_id_for_period,
    reminder_job_id_for_period,
)
from app.models.evaluations import (
    AssignmentState,
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationSubmission,
    EvaluationTask,
    EvaluationTemplate,
    EvaluationTemplateVersion,
    IntendedEvaluator,
    PeriodState,
    TemplateMode,
    TemplateStatus,
)
from app.services.evaluations.assignment_lifecycle import (
    ASSIGNMENT_TARGET_ENTITY,
    AssignmentAuditAction,
    AssignmentLifecycleConflictError,
    AssignmentLifecycleService,
    AssignmentRestoreGuardError,
    build_assignment_audit_details,
    build_assignment_audit_log,
    derive_assignment_action_flags,
    derive_binding_state,
    derive_template_action_state,
    derive_template_cascade_eligibility,
    sync_assignment_binding_states,
    transition_period_state,
)
from sqlalchemy.ext.asyncio import AsyncSession

ACTION_LOCK_MINUTES = 30


def _build_period(
    *,
    period_id: int = 1,
    university_id: int = 1,
    state: PeriodState = PeriodState.SCHEDULED,
    start_at: datetime | None = None,
    end_at: datetime | None = None,
) -> EvaluationPeriod:
    resolved_start = start_at or datetime(2026, 5, 1, 8, 0, tzinfo=UTC)
    resolved_end = end_at or resolved_start + timedelta(days=7)
    return EvaluationPeriod(
        id=period_id,
        university_id=university_id,
        term_id=1,
        modality_id=1,
        assessment_period='midterm',
        state=state,
        template_mode=TemplateMode.SEPARATE,
        notification_enabled=True,
        version=1,
        start_at=resolved_start,
        end_at=resolved_end,
        created_by=1,
        updated_by=1,
    )


def _build_binding(
    *,
    template_id: int,
    evaluator_role: IntendedEvaluator = IntendedEvaluator.STUDENT,
    assigned_state: AssignmentState = AssignmentState.SCHEDULED,
    assigned_at: datetime | None = None,
    released_at: datetime | None = None,
) -> EvaluationPeriodTemplate:
    return EvaluationPeriodTemplate(
        period_id=1,
        template_id=template_id,
        template_version_id=template_id,
        evaluator_role=evaluator_role,
        assigned_state=assigned_state,
        assigned_at=assigned_at,
        released_at=released_at,
        assigned_by=1,
    )


def _build_template_version(template: EvaluationTemplate) -> EvaluationTemplateVersion:
    return EvaluationTemplateVersion(
        template_id=template.id,
        version_number=template.version,
        payload={'snapshot': template.id},
    )


def test_evaluation_job_ids_remain_rq_safe() -> None:
    job_ids = (
        activation_job_id_for_period(42),
        end_job_id_for_period(42),
        reminder_job_id_for_period(42),
    )

    assert job_ids == (
        'evaluation-period-42-activate',
        'evaluation-period-42-end',
        'evaluation-period-42-reminder',
    )
    assert all(':' not in job_id for job_id in job_ids)


def test_derive_binding_state_maps_period_states() -> None:
    assert derive_binding_state(PeriodState.SCHEDULED) is AssignmentState.SCHEDULED
    assert derive_binding_state(PeriodState.ACTIVE) is AssignmentState.ACTIVE
    assert derive_binding_state(PeriodState.ENDED) is AssignmentState.RELEASED
    assert derive_binding_state(PeriodState.ARCHIVED) is AssignmentState.RELEASED


def test_derive_assignment_action_flags_follow_action_lock_and_restore_rules() -> None:
    reference_time = datetime(2026, 4, 20, 8, 0, tzinfo=UTC)
    scheduled_period = _build_period(
        state=PeriodState.SCHEDULED,
        start_at=reference_time + timedelta(days=2),
    )
    locked_scheduled_period = _build_period(
        state=PeriodState.SCHEDULED,
        start_at=reference_time + timedelta(minutes=20),
    )
    archived_period = _build_period(
        state=PeriodState.ARCHIVED,
        start_at=reference_time + timedelta(days=2),
    )
    active_period = _build_period(
        state=PeriodState.ACTIVE,
        start_at=reference_time - timedelta(days=1),
        end_at=reference_time + timedelta(days=1),
    )

    scheduled_flags = derive_assignment_action_flags(
        scheduled_period,
        action_lock_minutes=ACTION_LOCK_MINUTES,
        reference_time=reference_time,
    )
    locked_scheduled_flags = derive_assignment_action_flags(
        locked_scheduled_period,
        action_lock_minutes=ACTION_LOCK_MINUTES,
        reference_time=reference_time,
    )
    archived_flags = derive_assignment_action_flags(
        archived_period,
        action_lock_minutes=ACTION_LOCK_MINUTES,
        reference_time=reference_time,
    )
    active_flags = derive_assignment_action_flags(
        active_period,
        action_lock_minutes=ACTION_LOCK_MINUTES,
        reference_time=reference_time,
    )

    assert scheduled_flags.can_edit is True
    assert scheduled_flags.can_archive is True
    assert scheduled_flags.can_restore is False
    assert locked_scheduled_flags.can_edit is False
    assert locked_scheduled_flags.can_archive is False
    assert locked_scheduled_flags.can_restore is False
    assert archived_flags.can_edit is False
    assert archived_flags.can_archive is False
    assert archived_flags.can_restore is True
    assert active_flags.can_edit is False
    assert active_flags.can_archive is False
    assert active_flags.can_restore is False


def test_derive_assignment_action_flags_treat_naive_period_datetimes_as_manila_time() -> None:
    reference_time = datetime(2026, 4, 20, 7, 45, tzinfo=PREFERRED_TIMEZONE)
    locked_scheduled_period = _build_period(
        state=PeriodState.SCHEDULED,
        start_at=datetime(2026, 4, 20, 8, 0),
    )

    flags = derive_assignment_action_flags(
        locked_scheduled_period,
        action_lock_minutes=ACTION_LOCK_MINUTES,
        reference_time=reference_time,
    )

    assert flags.can_edit is False
    assert flags.can_archive is False
    assert flags.can_restore is False


def test_derive_template_action_state_follows_live_assignment_rules() -> None:
    reference_time = datetime(2026, 4, 20, 8, 0, tzinfo=UTC)
    editable_period = _build_period(
        state=PeriodState.SCHEDULED,
        start_at=reference_time + timedelta(days=2),
    )
    locked_period = _build_period(
        state=PeriodState.SCHEDULED,
        start_at=reference_time + timedelta(minutes=20),
    )
    active_period = _build_period(
        state=PeriodState.ACTIVE,
        start_at=reference_time - timedelta(days=1),
        end_at=reference_time + timedelta(days=1),
    )

    editable_state = derive_template_action_state(
        template_status=TemplateStatus.ASSIGNED,
        live_periods=[editable_period],
        action_lock_minutes=ACTION_LOCK_MINUTES,
        reference_time=reference_time,
    )
    locked_state = derive_template_action_state(
        template_status=TemplateStatus.ASSIGNED,
        live_periods=[locked_period],
        action_lock_minutes=ACTION_LOCK_MINUTES,
        reference_time=reference_time,
    )
    active_state = derive_template_action_state(
        template_status=TemplateStatus.ASSIGNED,
        live_periods=[active_period],
        action_lock_minutes=ACTION_LOCK_MINUTES,
        reference_time=reference_time,
    )

    assert editable_state.can_edit is True
    assert editable_state.can_archive is False
    assert editable_state.edit_lock_message is None
    assert (
        editable_state.archive_lock_message == 'Archive unavailable while this template is in use.'
    )

    assert locked_state.can_edit is False
    assert locked_state.can_archive is False
    assert locked_state.edit_lock_message == (
        'Edit unavailable within 30 minutes of a linked assignment start.'
    )

    assert active_state.can_edit is False
    assert active_state.can_archive is False
    assert active_state.edit_lock_message == 'Edit unavailable while a linked assignment is active.'


def test_derive_template_cascade_eligibility_matches_assignment_lock_window() -> None:
    reference_time = datetime(2026, 4, 20, 8, 0, tzinfo=UTC)
    editable_period = _build_period(
        state=PeriodState.SCHEDULED,
        start_at=reference_time + timedelta(days=2),
    )
    locked_period = _build_period(
        state=PeriodState.SCHEDULED,
        start_at=reference_time + timedelta(minutes=20),
    )
    active_period = _build_period(
        state=PeriodState.ACTIVE,
        start_at=reference_time - timedelta(days=1),
        end_at=reference_time + timedelta(days=1),
    )

    editable = derive_template_cascade_eligibility(
        editable_period,
        action_lock_minutes=ACTION_LOCK_MINUTES,
        reference_time=reference_time,
    )
    locked = derive_template_cascade_eligibility(
        locked_period,
        action_lock_minutes=ACTION_LOCK_MINUTES,
        reference_time=reference_time,
    )
    active = derive_template_cascade_eligibility(
        active_period,
        action_lock_minutes=ACTION_LOCK_MINUTES,
        reference_time=reference_time,
    )

    assert editable.eligible is True
    assert editable.lock_message is None

    assert locked.eligible is False
    assert locked.lock_message == (
        'Assignments starting within 30 minutes keep using the current version.'
    )

    assert active.eligible is False
    assert active.lock_message == 'Active assignments keep using the current version.'


def test_transition_period_state_accepts_valid_archive_and_restore() -> None:
    reference_time = datetime(2026, 4, 20, 8, 0, tzinfo=UTC)
    scheduled_period = _build_period(
        state=PeriodState.SCHEDULED,
        start_at=reference_time + timedelta(days=1),
    )

    archived_state = transition_period_state(
        scheduled_period,
        to_state=PeriodState.ARCHIVED,
        action_lock_minutes=ACTION_LOCK_MINUTES,
        reference_time=reference_time,
    )
    restored_state = transition_period_state(
        scheduled_period,
        to_state=PeriodState.SCHEDULED,
        action_lock_minutes=ACTION_LOCK_MINUTES,
        reference_time=reference_time,
    )

    assert archived_state is PeriodState.ARCHIVED
    assert restored_state is PeriodState.SCHEDULED


@pytest.mark.parametrize(
    ('period_state', 'to_state', 'reference_time', 'expected_code'),
    [
        (
            PeriodState.SCHEDULED,
            PeriodState.ACTIVE,
            datetime(2026, 4, 20, 8, 0, tzinfo=UTC),
            'ASSIGNMENT_ACTIVATION_BLOCKED',
        ),
        (
            PeriodState.SCHEDULED,
            PeriodState.ARCHIVED,
            datetime(2026, 5, 10, 8, 0, tzinfo=UTC),
            'ASSIGNMENT_ARCHIVE_BLOCKED',
        ),
        (
            PeriodState.ACTIVE,
            PeriodState.ENDED,
            datetime(2026, 5, 5, 8, 0, tzinfo=UTC),
            'ASSIGNMENT_END_BLOCKED',
        ),
    ],
)
def test_transition_period_state_blocks_invalid_transitions(
    period_state: PeriodState,
    to_state: PeriodState,
    reference_time: datetime,
    expected_code: str,
) -> None:
    period = _build_period(
        state=period_state,
        start_at=datetime(2026, 5, 1, 8, 0, tzinfo=UTC),
        end_at=datetime(2026, 5, 8, 8, 0, tzinfo=UTC),
    )

    with pytest.raises(AssignmentLifecycleConflictError) as exc_info:
        transition_period_state(
            period,
            to_state=to_state,
            action_lock_minutes=ACTION_LOCK_MINUTES,
            reference_time=reference_time,
        )

    assert exc_info.value.code == expected_code


def test_sync_assignment_binding_states_updates_assignment_and_release_timestamps() -> None:
    period = _build_period(state=PeriodState.ACTIVE)
    first_binding = _build_binding(template_id=11)
    second_binding = _build_binding(
        template_id=12,
        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
    )
    period.assignments = [first_binding, second_binding]

    active_time = datetime(2026, 5, 2, 9, 0, tzinfo=UTC)
    template_ids = sync_assignment_binding_states(period, effective_at=active_time)

    assert template_ids == (11, 12)
    assert first_binding.assigned_state is AssignmentState.ACTIVE
    assert second_binding.assigned_state is AssignmentState.ACTIVE
    assert first_binding.assigned_at == active_time
    assert second_binding.assigned_at == active_time
    assert first_binding.released_at is None
    assert second_binding.released_at is None

    period.state = PeriodState.ENDED
    release_time = active_time + timedelta(days=8)
    sync_assignment_binding_states(period, effective_at=release_time)

    assert first_binding.assigned_state is AssignmentState.RELEASED
    assert second_binding.assigned_state is AssignmentState.RELEASED
    assert first_binding.released_at == release_time
    assert second_binding.released_at == release_time


def test_build_assignment_audit_helpers_emit_expected_metadata() -> None:
    period = _build_period(period_id=44, university_id=9)

    details = build_assignment_audit_details(
        action=AssignmentAuditAction.UPDATED,
        before_summary={'state': 'scheduled'},
        after_summary={'state': 'archived'},
        changed_fields=['state', 'state', 'template_mode'],
        extra_details={'reason': 'manual_fix'},
    )
    audit_log = build_assignment_audit_log(
        action=AssignmentAuditAction.UPDATED,
        period=period,
        actor_user_id=7,
        ip_address='',
        before_summary={'state': 'scheduled'},
        after_summary={'state': 'archived'},
        changed_fields=['state', 'state', 'template_mode'],
    )

    assert details == {
        'title': 'Assignment updated',
        'description': 'An evaluation assignment was updated before start.',
        'before': {'state': 'scheduled'},
        'after': {'state': 'archived'},
        'changed_fields': ['state', 'template_mode'],
        'reason': 'manual_fix',
    }
    assert audit_log.university_id == period.university_id
    assert audit_log.actor_user_id == 7
    assert audit_log.action == AssignmentAuditAction.UPDATED.value
    assert audit_log.target_entity == ASSIGNMENT_TARGET_ENTITY
    assert audit_log.target_id == period.id
    assert audit_log.ip_address == '0.0.0.0'
    assert audit_log.details == {
        'title': 'Assignment updated',
        'description': 'An evaluation assignment was updated before start.',
        'before': {'state': 'scheduled'},
        'after': {'state': 'archived'},
        'changed_fields': ['state', 'template_mode'],
    }


@pytest.mark.asyncio
async def test_ensure_restore_allowed_returns_guard_without_downstream_activity(
    db_session: AsyncSession,
    university_factory,
    user_factory,
) -> None:
    settings = get_settings()
    university = await university_factory(name='Lifecycle Restore University')
    actor = await user_factory(university=university, username='restore.guard')
    period = _build_period(
        period_id=301,
        university_id=university.id,
        state=PeriodState.ARCHIVED,
        start_at=datetime(2026, 5, 5, 8, 0, tzinfo=UTC),
        end_at=datetime(2026, 5, 8, 8, 0, tzinfo=UTC),
    )
    period.created_by = actor.id
    period.updated_by = actor.id
    db_session.add(period)
    await db_session.commit()

    service = AssignmentLifecycleService(session=db_session, settings=settings)
    guard = await service.ensure_restore_allowed(
        period=period,
        reference_time=datetime(2026, 5, 1, 8, 0, tzinfo=UTC),
    )

    assert guard.has_tasks is False
    assert guard.has_submissions is False
    assert guard.can_restore is True


@pytest.mark.asyncio
async def test_ensure_restore_allowed_blocks_when_tasks_exist(
    db_session: AsyncSession,
    university_factory,
    user_factory,
    evaluation_template_factory,
) -> None:
    settings = get_settings()
    university = await university_factory(name='Lifecycle Task Block University')
    actor = await user_factory(university=university, username='restore.task.actor')
    evaluator = await user_factory(university=university, username='restore.task.evaluator')
    template = await evaluation_template_factory(university=university)
    template_version = _build_template_version(template)
    period = _build_period(
        period_id=302,
        university_id=university.id,
        state=PeriodState.ARCHIVED,
        start_at=datetime(2026, 5, 5, 8, 0, tzinfo=UTC),
        end_at=datetime(2026, 5, 8, 8, 0, tzinfo=UTC),
    )
    period.created_by = actor.id
    period.updated_by = actor.id
    db_session.add_all([template_version, period])
    await db_session.flush()
    db_session.add(
        EvaluationTask(
            period_id=period.id,
            template_id=template.id,
            template_version_id=template_version.id,
            evaluator_id=evaluator.id,
            evaluator_role=IntendedEvaluator.STUDENT,
            faculty_id=actor.id,
            subject_id=11,
            due_at=period.end_at,
        )
    )
    await db_session.commit()

    service = AssignmentLifecycleService(session=db_session, settings=settings)

    with pytest.raises(AssignmentRestoreGuardError) as exc_info:
        await service.ensure_restore_allowed(
            period=period,
            reference_time=datetime(2026, 5, 1, 8, 0, tzinfo=UTC),
        )

    assert exc_info.value.code == 'ASSIGNMENT_RESTORE_BLOCKED'
    assert exc_info.value.meta == {'has_tasks': True, 'has_submissions': False}


@pytest.mark.asyncio
async def test_ensure_restore_allowed_blocks_when_submissions_exist(
    db_session: AsyncSession,
    university_factory,
    user_factory,
    evaluation_template_factory,
) -> None:
    settings = get_settings()
    university = await university_factory(name='Lifecycle Submission Block University')
    actor = await user_factory(university=university, username='restore.submission.actor')
    evaluator = await user_factory(university=university, username='restore.submission.evaluator')
    template = await evaluation_template_factory(university=university)
    template_version = _build_template_version(template)
    period = _build_period(
        period_id=303,
        university_id=university.id,
        state=PeriodState.ARCHIVED,
        start_at=datetime(2026, 5, 5, 8, 0, tzinfo=UTC),
        end_at=datetime(2026, 5, 8, 8, 0, tzinfo=UTC),
    )
    period.created_by = actor.id
    period.updated_by = actor.id
    db_session.add_all([template_version, period])
    await db_session.flush()
    task = EvaluationTask(
        period_id=period.id,
        template_id=template.id,
        template_version_id=template_version.id,
        evaluator_id=evaluator.id,
        evaluator_role=IntendedEvaluator.STUDENT,
        faculty_id=actor.id,
        subject_id=12,
        due_at=period.end_at,
    )
    db_session.add(task)
    await db_session.flush()
    db_session.add(
        EvaluationSubmission(
            task_id=task.id,
            template_version_id=template_version.id,
            period_id=period.id,
            evaluator_id=evaluator.id,
            evaluator_role=IntendedEvaluator.STUDENT,
            faculty_id=actor.id,
            subject_id=12,
        )
    )
    await db_session.commit()

    service = AssignmentLifecycleService(session=db_session, settings=settings)

    with pytest.raises(AssignmentRestoreGuardError) as exc_info:
        await service.ensure_restore_allowed(
            period=period,
            reference_time=datetime(2026, 5, 1, 8, 0, tzinfo=UTC),
        )

    assert exc_info.value.code == 'ASSIGNMENT_RESTORE_BLOCKED'
    assert exc_info.value.meta == {'has_tasks': True, 'has_submissions': True}


@pytest.mark.asyncio
async def test_recalculate_template_lock_state_assigns_and_releases_templates(
    db_session: AsyncSession,
    university_factory,
    user_factory,
    evaluation_template_factory,
) -> None:
    settings = get_settings()
    university = await university_factory(name='Lifecycle Lock Recalc University')
    actor = await user_factory(university=university, username='lifecycle.recalc.actor')
    assigned_template = await evaluation_template_factory(
        university=university,
        status=TemplateStatus.ACTIVE,
    )
    releasable_template = await evaluation_template_factory(
        university=university,
        status=TemplateStatus.ASSIGNED,
    )
    assigned_version = _build_template_version(assigned_template)
    releasable_version = _build_template_version(releasable_template)
    period = _build_period(
        period_id=304,
        university_id=university.id,
        state=PeriodState.SCHEDULED,
    )
    period.created_by = actor.id
    period.updated_by = actor.id
    period.assignments = [
        EvaluationPeriodTemplate(
            period_id=period.id,
            template_id=assigned_template.id,
            template_version_id=1,
            evaluator_role=IntendedEvaluator.STUDENT,
            assigned_state=AssignmentState.SCHEDULED,
            assigned_by=actor.id,
        )
    ]
    period.assignments[0].template_version = assigned_version
    db_session.add_all([assigned_version, releasable_version, period])
    await db_session.commit()

    service = AssignmentLifecycleService(session=db_session, settings=settings)
    reference_time = datetime(2026, 5, 3, 10, 0, tzinfo=UTC)
    result = await service.recalculate_template_lock_state(
        university_id=university.id,
        template_ids=[assigned_template.id, releasable_template.id],
        effective_at=reference_time,
    )

    await db_session.refresh(assigned_template)
    await db_session.refresh(releasable_template)

    assert result.template_ids == (assigned_template.id, releasable_template.id)
    assert result.assigned_template_ids == (assigned_template.id,)
    assert result.released_template_ids == (releasable_template.id,)
    assert assigned_template.status is TemplateStatus.ASSIGNED
    assert assigned_template.locked_at == ensure_timezone(reference_time).replace(tzinfo=None)
    assert releasable_template.status is TemplateStatus.ACTIVE
    assert releasable_template.locked_at is None


@pytest.mark.asyncio
async def test_apply_period_transition_releases_bindings_and_templates(
    db_session: AsyncSession,
    university_factory,
    user_factory,
    evaluation_template_factory,
) -> None:
    settings = get_settings()
    university = await university_factory(name='Lifecycle Apply Transition University')
    actor = await user_factory(university=university, username='lifecycle.transition.actor')
    template = await evaluation_template_factory(
        university=university,
        status=TemplateStatus.ASSIGNED,
    )
    template.locked_at = datetime(2026, 5, 1, 8, 0, tzinfo=UTC)
    template_version = _build_template_version(template)
    period = _build_period(
        period_id=305,
        university_id=university.id,
        state=PeriodState.ACTIVE,
        start_at=datetime(2026, 5, 1, 8, 0, tzinfo=UTC),
        end_at=datetime(2026, 5, 8, 8, 0, tzinfo=UTC),
    )
    period.created_by = actor.id
    period.updated_by = actor.id
    period.assignments = [
        EvaluationPeriodTemplate(
            period_id=period.id,
            template_id=template.id,
            template_version_id=1,
            evaluator_role=IntendedEvaluator.STUDENT,
            assigned_state=AssignmentState.ACTIVE,
            assigned_at=datetime(2026, 5, 1, 8, 0, tzinfo=UTC),
            assigned_by=actor.id,
        )
    ]
    period.assignments[0].template_version = template_version
    db_session.add_all([template_version, period])
    await db_session.commit()

    service = AssignmentLifecycleService(session=db_session, settings=settings)
    reference_time = datetime(2026, 5, 9, 8, 0, tzinfo=UTC)
    result = await service.apply_period_transition(
        period=period,
        to_state=PeriodState.ENDED,
        reference_time=reference_time,
    )

    await db_session.refresh(template)

    assert result.assigned_template_ids == ()
    assert result.released_template_ids == (template.id,)
    assert period.state is PeriodState.ENDED
    assert period.assignments[0].assigned_state is AssignmentState.RELEASED
    assert period.assignments[0].released_at == ensure_timezone(reference_time)
    assert template.status is TemplateStatus.ACTIVE
    assert template.locked_at is None
