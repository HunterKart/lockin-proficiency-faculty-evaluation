from __future__ import annotations

from datetime import timedelta

import pytest
from app.core.timezone import now
from app.models.evaluations import IntendedEvaluator, TemplateStatus
from fastapi import status
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from .conftest import AdminContext, login_admin

DEFAULT_TERM_ID = 1
ALT_TERM_ID = 4
THIRD_TERM_ID = 5
DEFAULT_MODALITY_ID = 2
ALT_MODALITY_ID = 1


@pytest.mark.asyncio
async def test_create_period_assigns_templates(
    api_client: AsyncClient,
    admin_context: AdminContext,
    evaluation_template_factory,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    student_template = await evaluation_template_factory(university=admin_context.university)
    dept_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
    )
    payload = {
        'term_id': DEFAULT_TERM_ID,
        'modality_id': DEFAULT_MODALITY_ID,
        'assessment_period': 'midterm',
        'start_at': (now() + timedelta(days=3)).isoformat(),
        'end_at': (now() + timedelta(days=10)).isoformat(),
        'template_assignments': [
            {'role': 'student', 'template_id': student_template.id},
            {'role': 'department_head', 'template_id': dept_template.id, 'force_mismatch': True},
        ],
        'allow_cross_role_templates': True,
    }

    response = await api_client.post('/api/v1/evaluations/periods', json=payload)
    assert response.status_code == status.HTTP_201_CREATED, response.text
    body = response.json()
    assert body['assessment_period'] == 'midterm'
    assert body['modality_id'] == DEFAULT_MODALITY_ID
    assert len(body['template_assignments']) == 2
    assert {assignment['role'] for assignment in body['template_assignments']} == {
        'student',
        'department_head',
    }

    await db_session.refresh(student_template)
    await db_session.refresh(dept_template)
    assert student_template.status == TemplateStatus.ASSIGNED
    assert dept_template.status == TemplateStatus.ASSIGNED


@pytest.mark.asyncio
async def test_create_period_rejects_past_start(
    api_client: AsyncClient,
    admin_context: AdminContext,
    evaluation_template_factory,
) -> None:
    await login_admin(api_client, admin_context)
    template = await evaluation_template_factory(university=admin_context.university)
    payload = {
        'term_id': DEFAULT_TERM_ID,
        'modality_id': DEFAULT_MODALITY_ID,
        'assessment_period': 'midterm',
        'start_at': (now() - timedelta(days=1)).isoformat(),
        'end_at': (now() + timedelta(days=3)).isoformat(),
        'template_assignments': [{'role': 'student', 'template_id': template.id}],
    }
    response = await api_client.post('/api/v1/evaluations/periods', json=payload)
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert response.json()['error']['code'] == 'PERIOD_WINDOW_INVALID'


@pytest.mark.asyncio
async def test_update_period_unassigns_templates(
    api_client: AsyncClient,
    admin_context: AdminContext,
    evaluation_template_factory,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    student_template = await evaluation_template_factory(university=admin_context.university)
    payload = {
        'term_id': ALT_TERM_ID,
        'modality_id': ALT_MODALITY_ID,
        'assessment_period': 'final',
        'start_at': (now() + timedelta(days=2)).isoformat(),
        'end_at': (now() + timedelta(days=6)).isoformat(),
        'template_assignments': [{'role': 'student', 'template_id': student_template.id}],
    }
    created = await api_client.post('/api/v1/evaluations/periods', json=payload)
    assert created.status_code == status.HTTP_201_CREATED, created.text
    period_id = created.json()['id']

    patch = await api_client.patch(
        f'/api/v1/evaluations/periods/{period_id}',
        json={'unassign_templates': ['student']},
    )
    assert patch.status_code == status.HTTP_200_OK
    detail = patch.json()
    assert detail['template_assignments'] == []

    cancel = await api_client.delete(f'/api/v1/evaluations/periods/{period_id}')
    assert cancel.status_code == status.HTTP_204_NO_CONTENT


@pytest.mark.asyncio
async def test_template_usage_endpoint(
    api_client: AsyncClient,
    admin_context: AdminContext,
    evaluation_template_factory,
) -> None:
    await login_admin(api_client, admin_context)
    template = await evaluation_template_factory(university=admin_context.university)
    payload = {
        'term_id': THIRD_TERM_ID,
        'modality_id': DEFAULT_MODALITY_ID,
        'assessment_period': 'midterm',
        'start_at': (now() + timedelta(days=5)).isoformat(),
        'end_at': (now() + timedelta(days=8)).isoformat(),
        'template_assignments': [{'role': 'student', 'template_id': template.id}],
    }
    await api_client.post('/api/v1/evaluations/periods', json=payload)

    response = await api_client.get(f'/api/v1/evaluations/templates/{template.id}/usage')
    assert response.status_code == status.HTTP_200_OK
    body = response.json()
    assert body['template_id'] == template.id
    assert body['scheduled_count'] == 1
    assert body['periods'][0]['term_label']
    assert body['periods'][0]['modality_label']


@pytest.mark.asyncio
async def test_create_period_rejects_short_duration(
    api_client: AsyncClient,
    admin_context: AdminContext,
    evaluation_template_factory,
) -> None:
    await login_admin(api_client, admin_context)
    template = await evaluation_template_factory(university=admin_context.university)
    start_at = now() + timedelta(days=2)
    end_at = start_at + timedelta(days=1)
    payload = {
        'term_id': DEFAULT_TERM_ID,
        'modality_id': DEFAULT_MODALITY_ID,
        'assessment_period': 'midterm',
        'start_at': start_at.isoformat(),
        'end_at': end_at.isoformat(),
        'template_assignments': [{'role': 'student', 'template_id': template.id}],
    }
    response = await api_client.post('/api/v1/evaluations/periods', json=payload)
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert response.json()['error']['code'] == 'PERIOD_WINDOW_INVALID'


@pytest.mark.asyncio
async def test_create_period_rejects_long_duration(
    api_client: AsyncClient,
    admin_context: AdminContext,
    evaluation_template_factory,
) -> None:
    await login_admin(api_client, admin_context)
    template = await evaluation_template_factory(university=admin_context.university)
    start_at = now() + timedelta(days=3)
    end_at = start_at + timedelta(days=60)
    payload = {
        'term_id': DEFAULT_TERM_ID,
        'modality_id': DEFAULT_MODALITY_ID,
        'assessment_period': 'final',
        'start_at': start_at.isoformat(),
        'end_at': end_at.isoformat(),
        'template_assignments': [{'role': 'student', 'template_id': template.id}],
    }
    response = await api_client.post('/api/v1/evaluations/periods', json=payload)
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert response.json()['error']['code'] == 'PERIOD_WINDOW_INVALID'


@pytest.mark.asyncio
async def test_create_period_rejects_far_future_start(
    api_client: AsyncClient,
    admin_context: AdminContext,
    evaluation_template_factory,
) -> None:
    await login_admin(api_client, admin_context)
    template = await evaluation_template_factory(university=admin_context.university)
    start_at = now() + timedelta(days=380)
    end_at = start_at + timedelta(days=5)
    payload = {
        'term_id': DEFAULT_TERM_ID,
        'modality_id': DEFAULT_MODALITY_ID,
        'assessment_period': 'midterm',
        'start_at': start_at.isoformat(),
        'end_at': end_at.isoformat(),
        'template_assignments': [{'role': 'student', 'template_id': template.id}],
    }
    response = await api_client.post('/api/v1/evaluations/periods', json=payload)
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert response.json()['error']['code'] == 'PERIOD_WINDOW_INVALID'
