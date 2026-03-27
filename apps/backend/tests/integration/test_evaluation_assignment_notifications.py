from __future__ import annotations

from datetime import timedelta

import app.api.v1.endpoints.evaluations_periods as evaluation_periods_endpoint
import app.services.evaluations.assignment_notifications as assignment_notifications_service
import pytest
from app.core.timezone import now
from app.jobs.evaluations import (
    ensure_period_notification_jobs,
    run_activation_job,
    run_assignment_notification_job,
)
from app.models.evaluations import EvaluationPeriod
from app.models.notification import Notification
from app.models.role import RoleName
from app.models.user import User
from app.services.evaluations.assignment_notifications import (
    ASSIGNMENT_NOTIFICATION_REMINDER,
    ASSIGNMENT_NOTIFICATION_SCHEDULED,
    ASSIGNMENT_NOTIFICATION_STARTED,
    ASSIGNMENT_NOTIFICATION_UPDATED,
    build_assignment_notification_snapshot,
)
from app.services.evaluations.assignments import normalize_assignment_record_datetime
from fastapi import status
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from tests.evaluation_assignment_workflow_support import (
    ARCHIVE_ASSIGNMENT_CONFIRMATION_PHRASE,
    AssignmentWorkflowContext,
    build_assignment_batch_payload,
    build_assignment_create_payload,
    login_assignment_admin,
    seed_assignment_lifecycle_roster,
)

pytestmark = pytest.mark.anyio('asyncio')


async def _load_period(db_session: AsyncSession, *, period_id: int) -> EvaluationPeriod:
    period = await db_session.scalar(
        select(EvaluationPeriod).where(EvaluationPeriod.id == period_id)
    )
    assert period is not None
    return period


async def _create_period_via_api(
    api_client: AsyncClient,
    workflow: AssignmentWorkflowContext,
    *,
    start_days: int = 6,
    end_days: int = 12,
    notification_enabled: bool = True,
) -> dict[str, object]:
    payload = build_assignment_create_payload(
        workflow,
        start_at=now() + timedelta(days=start_days),
        end_at=now() + timedelta(days=end_days),
        notification_enabled=notification_enabled,
    )
    response = await api_client.post('/api/v1/evaluations/periods', json=payload)
    assert response.status_code == status.HTTP_201_CREATED
    return response.json()


@pytest.mark.asyncio
async def test_assignment_write_flows_reconcile_notification_jobs(
    api_client: AsyncClient,
    evaluation_assignment_workflow: AssignmentWorkflowContext,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await login_assignment_admin(
        api_client,
        identifier=(
            evaluation_assignment_workflow.admin_user.email
            or evaluation_assignment_workflow.admin_user.username
        ),
        password=evaluation_assignment_workflow.password,
        pin=evaluation_assignment_workflow.pin,
    )

    scheduled_calls: list[tuple[int, bool]] = []
    immediate_calls: list[tuple[int, str]] = []
    canceled_calls: list[int] = []

    def _fake_schedule_notifications(*, period, request_id: str | None = None):
        scheduled_calls.append((period.id, period.notification_enabled))
        return None

    def _fake_queue_immediate(
        *,
        period,
        action_type: str,
        actor_user_id: int | None = None,
        request_id: str | None = None,
    ):
        immediate_calls.append((period.id, action_type))
        return 'queued'

    def _fake_cancel_notifications(*, period_id: int):
        canceled_calls.append(period_id)
        return None

    monkeypatch.setattr(
        evaluation_periods_endpoint,
        'ensure_period_notification_jobs',
        _fake_schedule_notifications,
    )
    monkeypatch.setattr(
        evaluation_periods_endpoint,
        'queue_assignment_notification_job',
        _fake_queue_immediate,
    )
    monkeypatch.setattr(
        evaluation_periods_endpoint,
        'cancel_period_notification_jobs',
        _fake_cancel_notifications,
    )

    create_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json=build_assignment_create_payload(
            evaluation_assignment_workflow,
            assessment_period='final',
        ),
    )
    assert create_response.status_code == status.HTTP_201_CREATED
    created = create_response.json()
    assignment_id = created['id']
    assert scheduled_calls == [(assignment_id, True)]
    assert immediate_calls == [(assignment_id, ASSIGNMENT_NOTIFICATION_SCHEDULED)]

    update_response = await api_client.put(
        f'/api/v1/evaluations/periods/{assignment_id}',
        json={
            'version': created['version'],
            'school_year_id': evaluation_assignment_workflow.default_school_year_id,
            'term_id': evaluation_assignment_workflow.default_term_id,
            'modality_id': evaluation_assignment_workflow.default_modality_id,
            'assessment_period': created['assessment_period'],
            'start_at': created['start_at'],
            'end_at': created['end_at'],
            'template_setup': {
                'mode': 'shared',
                'shared_template_id': evaluation_assignment_workflow.template_ids.shared,
            },
            'notification_enabled': False,
        },
    )
    assert update_response.status_code == status.HTTP_200_OK
    assert scheduled_calls[-1] == (assignment_id, False)
    assert immediate_calls == [(assignment_id, ASSIGNMENT_NOTIFICATION_SCHEDULED)]

    archived = update_response.json()
    archive_response = await api_client.post(
        f'/api/v1/evaluations/periods/{assignment_id}/archive',
        json={
            'version': archived['version'],
            'confirmation_phrase': ARCHIVE_ASSIGNMENT_CONFIRMATION_PHRASE,
        },
    )
    assert archive_response.status_code == status.HTTP_200_OK
    assert canceled_calls == [assignment_id]

    restore_response = await api_client.post(
        f'/api/v1/evaluations/periods/{assignment_id}/restore',
        json={'version': archive_response.json()['version']},
    )
    assert restore_response.status_code == status.HTTP_200_OK
    assert scheduled_calls[-1] == (assignment_id, False)
    assert immediate_calls == [(assignment_id, ASSIGNMENT_NOTIFICATION_SCHEDULED)]

    enabled_update = await api_client.put(
        f'/api/v1/evaluations/periods/{assignment_id}',
        json={
            'version': restore_response.json()['version'],
            'school_year_id': evaluation_assignment_workflow.default_school_year_id,
            'term_id': evaluation_assignment_workflow.default_term_id,
            'modality_id': evaluation_assignment_workflow.default_modality_id,
            'assessment_period': created['assessment_period'],
            'start_at': created['start_at'],
            'end_at': created['end_at'],
            'template_setup': {
                'mode': 'shared',
                'shared_template_id': evaluation_assignment_workflow.template_ids.shared,
            },
            'notification_enabled': True,
        },
    )
    assert enabled_update.status_code == status.HTTP_200_OK
    assert immediate_calls[-1] == (assignment_id, ASSIGNMENT_NOTIFICATION_UPDATED)

    batch_response = await api_client.post(
        '/api/v1/evaluations/periods/batch',
        json=build_assignment_batch_payload(
            evaluation_assignment_workflow,
            start_school_year_id=evaluation_assignment_workflow.default_school_year_id,
        ),
    )
    assert batch_response.status_code == status.HTTP_201_CREATED
    batch_ids = {item['id'] for item in batch_response.json()['data']}
    assert batch_ids
    assert all(
        call[1] != ASSIGNMENT_NOTIFICATION_SCHEDULED or call[0] == assignment_id
        for call in immediate_calls
    )
    assert batch_ids.issubset({period_id for period_id, _enabled in scheduled_calls})


@pytest.mark.asyncio
async def test_assignment_notification_job_preserves_in_app_delivery_when_email_is_missing(
    api_client: AsyncClient,
    db_session: AsyncSession,
    evaluation_assignment_workflow: AssignmentWorkflowContext,
    roles: dict[RoleName, object],
    user_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await login_assignment_admin(
        api_client,
        identifier=(
            evaluation_assignment_workflow.admin_user.email
            or evaluation_assignment_workflow.admin_user.username
        ),
        password=evaluation_assignment_workflow.password,
        pin=evaluation_assignment_workflow.pin,
    )
    roster = await seed_assignment_lifecycle_roster(
        db_session,
        workflow=evaluation_assignment_workflow,
        roles=roles,
        user_factory=user_factory,
    )
    matched_student = await db_session.get(User, roster.matched_student_id)
    assert matched_student is not None
    matched_student.email = None
    await db_session.commit()

    created = await _create_period_via_api(api_client, evaluation_assignment_workflow)
    period = await _load_period(db_session, period_id=int(created['id']))

    email_recipients: list[str | None] = []

    def _fake_enqueue_email_job(*args, **kwargs):
        email_recipients.append(kwargs.get('recipient'))
        return 'email-job'

    monkeypatch.setattr(
        assignment_notifications_service,
        'enqueue_email_job',
        _fake_enqueue_email_job,
    )

    result = await run_assignment_notification_job(
        session=db_session,
        period_id=period.id,
        action_type=ASSIGNMENT_NOTIFICATION_SCHEDULED,
        summary_snapshot=build_assignment_notification_snapshot(period),
    )

    notifications = (
        (
            await db_session.execute(
                select(Notification)
                .where(
                    Notification.action_type == ASSIGNMENT_NOTIFICATION_SCHEDULED,
                    Notification.university_id == evaluation_assignment_workflow.university.id,
                )
                .order_by(Notification.recipient_id.asc())
            )
        )
        .scalars()
        .all()
    )

    assert result.dispatched_notification_count == 2
    assert len(notifications) == 2
    assert {notification.recipient_id for notification in notifications} == {
        roster.department_head_id,
        roster.matched_student_id,
    }
    assert matched_student.email not in email_recipients
    assert email_recipients == ['phase7a.department_head@example.edu']


@pytest.mark.asyncio
async def test_assignment_reminder_job_backfills_immediately_and_is_replay_safe(
    api_client: AsyncClient,
    db_session: AsyncSession,
    evaluation_assignment_workflow: AssignmentWorkflowContext,
    roles: dict[RoleName, object],
    user_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await login_assignment_admin(
        api_client,
        identifier=(
            evaluation_assignment_workflow.admin_user.email
            or evaluation_assignment_workflow.admin_user.username
        ),
        password=evaluation_assignment_workflow.password,
        pin=evaluation_assignment_workflow.pin,
    )
    roster = await seed_assignment_lifecycle_roster(
        db_session,
        workflow=evaluation_assignment_workflow,
        roles=roles,
        user_factory=user_factory,
    )
    created = await _create_period_via_api(
        api_client,
        evaluation_assignment_workflow,
        start_days=2,
        end_days=8,
    )
    period = await _load_period(db_session, period_id=int(created['id']))
    period_id = period.id
    period_start_at_iso = normalize_assignment_record_datetime(period.start_at).isoformat()
    period_snapshot = build_assignment_notification_snapshot(period)

    captured_when: list[object] = []

    def _fake_enqueue_delayed_job(*args, **kwargs):
        captured_when.append(kwargs['when'])
        return kwargs['job_id']

    fixed_now = now()
    monkeypatch.setattr('app.jobs.evaluations.enqueue_delayed_job', _fake_enqueue_delayed_job)
    ensure_period_notification_jobs(
        period=period,
        request_id='phase7b-reminder',
        reference_time=fixed_now,
    )
    assert captured_when == [fixed_now]

    email_recipients: list[str | None] = []

    def _fake_enqueue_email_job(*args, **kwargs):
        email_recipients.append(kwargs.get('recipient'))
        return 'email-job'

    monkeypatch.setattr(
        assignment_notifications_service,
        'enqueue_email_job',
        _fake_enqueue_email_job,
    )

    first_run = await run_assignment_notification_job(
        session=db_session,
        period_id=period_id,
        action_type=ASSIGNMENT_NOTIFICATION_REMINDER,
        summary_snapshot=period_snapshot,
        require_notifications_enabled=True,
        required_state='scheduled',
        expected_start_at_iso=period_start_at_iso,
        reference_time=fixed_now,
    )
    second_run = await run_assignment_notification_job(
        session=db_session,
        period_id=period_id,
        action_type=ASSIGNMENT_NOTIFICATION_REMINDER,
        summary_snapshot=period_snapshot,
        require_notifications_enabled=True,
        required_state='scheduled',
        expected_start_at_iso=period_start_at_iso,
        reference_time=fixed_now,
    )

    notifications = (
        (
            await db_session.execute(
                select(Notification).where(
                    Notification.action_type == ASSIGNMENT_NOTIFICATION_REMINDER
                )
            )
        )
        .scalars()
        .all()
    )

    assert first_run.dispatched_notification_count == 2
    assert second_run.dispatched_notification_count == 0
    assert len(notifications) == 2
    assert {notification.recipient_id for notification in notifications} == {
        roster.department_head_id,
        roster.matched_student_id,
    }
    assert sorted(email_recipients) == sorted(
        [
            'phase7a.department_head@example.edu',
            'phase7a.student@example.edu',
        ]
    )


@pytest.mark.asyncio
async def test_activation_job_emits_started_notification_once(
    api_client: AsyncClient,
    db_session: AsyncSession,
    evaluation_assignment_workflow: AssignmentWorkflowContext,
    roles: dict[RoleName, object],
    user_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await login_assignment_admin(
        api_client,
        identifier=(
            evaluation_assignment_workflow.admin_user.email
            or evaluation_assignment_workflow.admin_user.username
        ),
        password=evaluation_assignment_workflow.password,
        pin=evaluation_assignment_workflow.pin,
    )
    roster = await seed_assignment_lifecycle_roster(
        db_session,
        workflow=evaluation_assignment_workflow,
        roles=roles,
        user_factory=user_factory,
    )
    created = await _create_period_via_api(
        api_client,
        evaluation_assignment_workflow,
        start_days=2,
        end_days=8,
    )
    period = await _load_period(db_session, period_id=int(created['id']))

    email_recipients: list[str | None] = []

    def _fake_enqueue_email_job(*args, **kwargs):
        email_recipients.append(kwargs.get('recipient'))
        return 'email-job'

    monkeypatch.setattr(
        assignment_notifications_service,
        'enqueue_email_job',
        _fake_enqueue_email_job,
    )

    first_run = await run_activation_job(
        session=db_session,
        period_id=int(created['id']),
        reference_time=period.start_at + timedelta(minutes=1),
    )
    second_run = await run_activation_job(
        session=db_session,
        period_id=int(created['id']),
        reference_time=period.start_at + timedelta(minutes=1),
    )

    notifications = (
        (
            await db_session.execute(
                select(Notification).where(
                    Notification.action_type == ASSIGNMENT_NOTIFICATION_STARTED
                )
            )
        )
        .scalars()
        .all()
    )

    assert first_run.action == 'activated'
    assert second_run.action == 'noop'
    assert len(notifications) == 2
    assert {notification.recipient_id for notification in notifications} == {
        roster.department_head_id,
        roster.matched_student_id,
    }
    assert sorted(email_recipients) == sorted(
        [
            'phase7a.department_head@example.edu',
            'phase7a.student@example.edu',
        ]
    )
