from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

import pytest
from app.core.config import get_settings
from app.core.timezone import now
from app.models.evaluations import EvaluationTemplate, IntendedEvaluator
from app.models.role import RoleName
from app.models.university import University
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from fastapi import status
from fastapi_users.password import PasswordHelper
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

pytestmark = pytest.mark.anyio('asyncio')

password_helper = PasswordHelper()
ADMIN_PIN = '123456'


@dataclass(slots=True)
class AssignmentWorkflowTemplateIds:
    shared: int
    student: int
    department_head: int


@dataclass(slots=True)
class AssignmentWorkflowContext:
    university: University
    admin_user: User
    password: str
    pin: str
    template_ids: AssignmentWorkflowTemplateIds
    default_school_year_id: int
    default_term_id: int
    default_modality_id: int


async def login_assignment_admin(
    client: AsyncClient,
    *,
    identifier: str,
    password: str,
    pin: str,
) -> None:
    response = await client.post(
        '/api/v1/auth/login',
        json={'identifier': identifier, 'password': password},
    )
    assert response.status_code in {status.HTTP_200_OK, status.HTTP_202_ACCEPTED}

    if response.status_code == status.HTTP_202_ACCEPTED:
        challenge_id = response.json()['pin_challenge_id']
        verify = await client.post(
            '/api/v1/auth/pin/verify',
            json={'pin_challenge_id': challenge_id, 'pin': pin},
        )
        assert verify.status_code == status.HTTP_200_OK


def build_assignment_create_payload(
    workflow: AssignmentWorkflowContext,
    **overrides: Any,
) -> dict[str, Any]:
    settings = get_settings()
    start_at = overrides.pop('start_at', now() + timedelta(days=14))
    end_at = overrides.pop(
        'end_at',
        start_at + timedelta(days=settings.evaluation_min_window_days + 2),
    )
    payload: dict[str, Any] = {
        'school_year_id': workflow.default_school_year_id,
        'term_id': workflow.default_term_id,
        'modality_id': workflow.default_modality_id,
        'assessment_period': 'midterm',
        'start_at': start_at.isoformat(),
        'end_at': end_at.isoformat(),
        'template_setup': {
            'mode': 'separate',
            'student_template_id': workflow.template_ids.student,
            'department_head_template_id': workflow.template_ids.department_head,
        },
        'notification_enabled': settings.evaluation_default_notification_enabled,
        'confirmation_phrase': settings.evaluation_assignment_confirmation_phrase,
    }
    payload.update(overrides)
    return payload


def build_assignment_batch_payload(
    workflow: AssignmentWorkflowContext,
    **overrides: Any,
) -> dict[str, Any]:
    settings = get_settings()
    first_start = now() + timedelta(days=21)
    first_end = first_start + timedelta(days=settings.evaluation_min_window_days + 2)
    second_start = first_end
    second_end = second_start + timedelta(days=settings.evaluation_min_window_days + 3)
    payload: dict[str, Any] = {
        'school_year_id': workflow.default_school_year_id,
        'term_id': workflow.default_term_id,
        'modality_id': workflow.default_modality_id,
        'template_setup': {
            'mode': 'shared',
            'shared_template_id': workflow.template_ids.shared,
        },
        'notification_enabled': settings.evaluation_default_notification_enabled,
        'windows': [
            {
                'assessment_period': 'midterm',
                'start_at': first_start.isoformat(),
                'end_at': first_end.isoformat(),
            },
            {
                'assessment_period': 'final',
                'start_at': second_start.isoformat(),
                'end_at': second_end.isoformat(),
            },
        ],
        'confirmation_phrase': settings.evaluation_assignment_confirmation_phrase,
    }
    payload.update(overrides)
    return payload


@pytest.fixture
async def evaluation_assignment_workflow(
    db_session: AsyncSession,
    roles: dict[RoleName, object],
    university_factory,
    evaluation_template_factory,
) -> AssignmentWorkflowContext:
    university = await university_factory(name='Assignment Workflow University')
    password = 'AssignmentPass!1'
    admin_user = User(
        university_id=university.id,
        school_id='EA-1001',
        first_name='Alex',
        last_name='Planner',
        username='assignment.admin',
        email='assignment.admin@example.edu',
        hashed_password=password_helper.hash(password),
        pin_hash=password_helper.hash(ADMIN_PIN),
        status=UserStatus.ACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    db_session.add(admin_user)
    await db_session.flush()
    db_session.add(UserRole(user_id=admin_user.id, role_id=roles[RoleName.UNIVERSITY_ADMIN].id))
    await db_session.flush()

    shared_template = await evaluation_template_factory(
        university=university,
        created_by=admin_user,
        intended=IntendedEvaluator.SHARED,
    )
    student_template = await evaluation_template_factory(
        university=university,
        created_by=admin_user,
        intended=IntendedEvaluator.STUDENT,
    )
    department_head_template = await evaluation_template_factory(
        university=university,
        created_by=admin_user,
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
    )
    await db_session.commit()
    await db_session.refresh(admin_user)

    return AssignmentWorkflowContext(
        university=university,
        admin_user=admin_user,
        password=password,
        pin=ADMIN_PIN,
        template_ids=AssignmentWorkflowTemplateIds(
            shared=shared_template.id,
            student=student_template.id,
            department_head=department_head_template.id,
        ),
        default_school_year_id=2,
        default_term_id=4,
        default_modality_id=2,
    )


@pytest.mark.asyncio
async def test_evaluation_assignment_workflow_scaffold_exposes_phase_one_defaults(
    api_client: AsyncClient,
    evaluation_assignment_workflow: AssignmentWorkflowContext,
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

    response = await api_client.get('/api/v1/evaluations/periods/meta')
    assert response.status_code == status.HTTP_200_OK
    body = response.json()
    assert body['min_window_days'] == 3
    assert body['max_window_days'] == 365
    assert body['allowed_assessment_periods'] == ['midterm', 'final']
    assert body['min_start_lead_hours'] == 2
    assert body['default_start_time'] == '06:00'
    assert body['default_end_time'] == '23:59'
    assert body['min_end_offset_days'] == 3
    assert body['default_notification_enabled'] is True
    assert body['server_now']
    assert body['template_availability'] == {
        'has_any_eligible_templates': True,
        'has_shared_templates': True,
        'has_separate_templates': True,
        'shared_count': 1,
        'student_count': 1,
        'department_head_count': 1,
    }

    create_payload = build_assignment_create_payload(evaluation_assignment_workflow)
    assert create_payload['school_year_id'] == evaluation_assignment_workflow.default_school_year_id
    assert create_payload['term_id'] == evaluation_assignment_workflow.default_term_id
    assert create_payload['modality_id'] == evaluation_assignment_workflow.default_modality_id
    assert (
        create_payload['confirmation_phrase']
        == get_settings().evaluation_assignment_confirmation_phrase
    )
    assert create_payload['notification_enabled'] is True
    assert create_payload['template_setup'] == {
        'mode': 'separate',
        'student_template_id': evaluation_assignment_workflow.template_ids.student,
        'department_head_template_id': evaluation_assignment_workflow.template_ids.department_head,
    }
    assert create_payload['start_at'].endswith('+08:00')
    assert create_payload['end_at'].endswith('+08:00')
    create_start_at = datetime.fromisoformat(create_payload['start_at'])
    create_end_at = datetime.fromisoformat(create_payload['end_at'])
    assert create_end_at - create_start_at == timedelta(
        days=get_settings().evaluation_min_window_days + 2
    )

    batch_payload = build_assignment_batch_payload(evaluation_assignment_workflow)
    assert (
        batch_payload['confirmation_phrase']
        == get_settings().evaluation_assignment_confirmation_phrase
    )
    assert batch_payload['template_setup'] == {
        'mode': 'shared',
        'shared_template_id': evaluation_assignment_workflow.template_ids.shared,
    }
    assert [window['assessment_period'] for window in batch_payload['windows']] == [
        'midterm',
        'final',
    ]
    first_window, second_window = batch_payload['windows']
    first_window_start = datetime.fromisoformat(first_window['start_at'])
    first_window_end = datetime.fromisoformat(first_window['end_at'])
    second_window_start = datetime.fromisoformat(second_window['start_at'])
    second_window_end = datetime.fromisoformat(second_window['end_at'])
    assert first_window_end - first_window_start == timedelta(
        days=get_settings().evaluation_min_window_days + 2
    )
    assert second_window_start == first_window_end
    assert second_window_end - second_window_start == timedelta(
        days=get_settings().evaluation_min_window_days + 3
    )


@pytest.mark.asyncio
async def test_evaluation_assignment_workflow_scaffold_seeds_role_complete_template_context(
    db_session: AsyncSession,
    evaluation_assignment_workflow: AssignmentWorkflowContext,
) -> None:
    template_ids = {
        evaluation_assignment_workflow.template_ids.shared,
        evaluation_assignment_workflow.template_ids.student,
        evaluation_assignment_workflow.template_ids.department_head,
    }
    assert len(template_ids) == 3

    templates = (
        (
            await db_session.execute(
                select(EvaluationTemplate).where(EvaluationTemplate.id.in_(template_ids))
            )
        )
        .scalars()
        .all()
    )

    assert {template.id for template in templates} == template_ids
    assert {template.university_id for template in templates} == {
        evaluation_assignment_workflow.university.id
    }
    assert {template.created_by for template in templates} == {
        evaluation_assignment_workflow.admin_user.id
    }
    assert {template.intended_evaluator for template in templates} == {
        IntendedEvaluator.SHARED,
        IntendedEvaluator.STUDENT,
        IntendedEvaluator.DEPARTMENT_HEAD,
    }
