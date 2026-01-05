from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from app.api.v1.endpoints import evaluations_periods as evaluations_periods_module
from app.core.config import settings
from app.core.timezone import now
from app.models.evaluations import IntendedEvaluator, TemplateStatus
from app.services import evaluations as evaluations_module
from fastapi import status
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from .conftest import AdminContext, login_admin

DEFAULT_TERM_ID = 1
ALT_TERM_ID = 4
THIRD_TERM_ID = 5
DEFAULT_MODALITY_ID = 2
ALT_MODALITY_ID = 1


def override_evaluation_settings(monkeypatch: pytest.MonkeyPatch, **updates):
    custom_settings = settings.model_copy(update=updates)
    original_builder = evaluations_module.build_evaluation_services

    def _build_override(session, settings_override=None):
        return original_builder(session=session, settings=custom_settings)

    monkeypatch.setattr(evaluations_module, 'build_evaluation_services', _build_override)
    monkeypatch.setattr(
        evaluations_periods_module,
        'build_evaluation_services',
        _build_override,
    )
    return custom_settings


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
async def test_create_period_requires_modality(
    api_client: AsyncClient,
    admin_context: AdminContext,
    evaluation_template_factory,
) -> None:
    await login_admin(api_client, admin_context)
    template = await evaluation_template_factory(university=admin_context.university)
    payload = {
        'term_id': DEFAULT_TERM_ID,
        'assessment_period': 'midterm',
        'start_at': (now() + timedelta(days=3)).isoformat(),
        'end_at': (now() + timedelta(days=8)).isoformat(),
        'template_assignments': [{'role': 'student', 'template_id': template.id}],
    }
    response = await api_client.post('/api/v1/evaluations/periods', json=payload)
    assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    body = response.json()
    errors = body['error']['meta']['errors']
    assert any(item['loc'][-1] == 'modality_id' for item in errors)


@pytest.mark.asyncio
async def test_create_period_rejects_unknown_modality(
    api_client: AsyncClient,
    admin_context: AdminContext,
    evaluation_template_factory,
) -> None:
    await login_admin(api_client, admin_context)
    template = await evaluation_template_factory(university=admin_context.university)
    payload = {
        'term_id': DEFAULT_TERM_ID,
        'modality_id': 9999,
        'assessment_period': 'midterm',
        'start_at': (now() + timedelta(days=3)).isoformat(),
        'end_at': (now() + timedelta(days=8)).isoformat(),
        'template_assignments': [{'role': 'student', 'template_id': template.id}],
    }
    response = await api_client.post('/api/v1/evaluations/periods', json=payload)
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    body = response.json()
    assert body['error']['code'] == 'PERIOD_CONFIGURATION_INVALID'
    assert 'modality' in body['error']['message'].lower()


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


@pytest.mark.asyncio
async def test_create_period_respects_configured_window_limits(
    api_client: AsyncClient,
    admin_context: AdminContext,
    evaluation_template_factory,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    custom_settings = override_evaluation_settings(
        monkeypatch,
        evaluation_min_window_days=6,
        evaluation_max_window_days=10,
    )
    await login_admin(api_client, admin_context)
    template = await evaluation_template_factory(university=admin_context.university)
    start_at = now() + timedelta(days=8)
    end_at = start_at + timedelta(days=4)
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
    body = response.json()
    assert body['error']['code'] == 'PERIOD_WINDOW_INVALID'
    assert str(custom_settings.evaluation_min_window_days) in body['error']['message']


@pytest.mark.asyncio
async def test_create_period_rejects_overlapping_windows(
    api_client: AsyncClient,
    admin_context: AdminContext,
    evaluation_template_factory,
) -> None:
    await login_admin(api_client, admin_context)
    template_one = await evaluation_template_factory(university=admin_context.university)
    template_two = await evaluation_template_factory(university=admin_context.university)
    base_start = now() + timedelta(days=6)
    payload_one = {
        'term_id': DEFAULT_TERM_ID,
        'modality_id': DEFAULT_MODALITY_ID,
        'assessment_period': 'midterm',
        'start_at': base_start.isoformat(),
        'end_at': (base_start + timedelta(days=7)).isoformat(),
        'template_assignments': [{'role': 'student', 'template_id': template_one.id}],
    }
    first_response = await api_client.post('/api/v1/evaluations/periods', json=payload_one)
    assert first_response.status_code == status.HTTP_201_CREATED, first_response.text

    payload_two = {
        'term_id': DEFAULT_TERM_ID,
        'modality_id': DEFAULT_MODALITY_ID,
        'assessment_period': 'midterm',
        'start_at': (base_start + timedelta(days=1)).isoformat(),
        'end_at': (base_start + timedelta(days=8)).isoformat(),
        'template_assignments': [{'role': 'student', 'template_id': template_two.id}],
    }
    second_response = await api_client.post('/api/v1/evaluations/periods', json=payload_two)
    assert second_response.status_code == status.HTTP_409_CONFLICT
    assert second_response.json()['error']['code'] == 'PERIOD_WINDOW_OVERLAP'


@pytest.mark.asyncio
async def test_create_period_rejects_prelim_assessment(
    api_client: AsyncClient,
    admin_context: AdminContext,
    evaluation_template_factory,
) -> None:
    await login_admin(api_client, admin_context)
    template = await evaluation_template_factory(university=admin_context.university)
    base_start = now() + timedelta(days=5)
    payload = {
        'term_id': DEFAULT_TERM_ID,
        'modality_id': DEFAULT_MODALITY_ID,
        'assessment_period': 'prelim',
        'start_at': base_start.isoformat(),
        'end_at': (base_start + timedelta(days=3)).isoformat(),
        'template_assignments': [{'role': 'student', 'template_id': template.id}],
    }
    response = await api_client.post('/api/v1/evaluations/periods', json=payload)
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    body = response.json()
    assert body['error']['code'] == 'PERIOD_CONFIGURATION_INVALID'
    assert 'midterm and final' in body['error']['message'].lower()


@pytest.mark.asyncio
async def test_period_meta_requires_authentication(api_client: AsyncClient) -> None:
    response = await api_client.get('/api/v1/evaluations/periods/meta')
    assert response.status_code == status.HTTP_401_UNAUTHORIZED


@pytest.mark.asyncio
async def test_period_meta_returns_limits(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    response = await api_client.get('/api/v1/evaluations/periods/meta')
    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert body == {
        'min_window_days': 3,
        'max_window_days': 45,
        'max_start_lead_days': 365,
    }


@pytest.mark.asyncio
async def test_period_meta_reflects_config_override(
    api_client: AsyncClient,
    admin_context: AdminContext,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    custom_settings = override_evaluation_settings(
        monkeypatch,
        evaluation_min_window_days=5,
        evaluation_max_window_days=30,
        evaluation_max_start_lead_days=180,
    )
    await login_admin(api_client, admin_context)
    response = await api_client.get('/api/v1/evaluations/periods/meta')
    assert response.status_code == status.HTTP_200_OK
    body = response.json()
    assert body == {
        'min_window_days': custom_settings.evaluation_min_window_days,
        'max_window_days': custom_settings.evaluation_max_window_days,
        'max_start_lead_days': custom_settings.evaluation_max_start_lead_days,
    }


@pytest.mark.asyncio
async def test_create_period_normalizes_timezone(
    api_client: AsyncClient,
    admin_context: AdminContext,
    evaluation_template_factory,
) -> None:
    await login_admin(api_client, admin_context)
    template = await evaluation_template_factory(university=admin_context.university)
    start_pst = now() + timedelta(days=6)
    start_pst = start_pst.replace(hour=6, minute=30, second=0, microsecond=0)
    end_pst = start_pst + timedelta(days=7, hours=3)
    payload = {
        'term_id': DEFAULT_TERM_ID,
        'modality_id': DEFAULT_MODALITY_ID,
        'assessment_period': 'midterm',
        'start_at': start_pst.astimezone(UTC).isoformat(),
        'end_at': end_pst.astimezone(UTC).isoformat(),
        'template_assignments': [{'role': 'student', 'template_id': template.id}],
    }
    response = await api_client.post('/api/v1/evaluations/periods', json=payload)
    assert response.status_code == status.HTTP_201_CREATED, response.text
    body = response.json()
    returned_start = datetime.fromisoformat(body['start_at'])
    returned_end = datetime.fromisoformat(body['end_at'])
    expected_start = start_pst if returned_start.tzinfo else start_pst.replace(tzinfo=None)
    expected_end = end_pst if returned_end.tzinfo else end_pst.replace(tzinfo=None)
    assert returned_start == expected_start
    assert returned_end == expected_end
