from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from app.models.evaluations import (
    AssignmentState,
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationTemplateVersion,
    IntendedEvaluator,
    PeriodState,
)
from fastapi import status
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from .conftest import AdminContext, login_admin, login_context

DISABLED_CODE = 'EVALUATION_ASSIGNMENT_DISABLED'


async def _seed_periods(
    *,
    db_session: AsyncSession,
    admin_context: AdminContext,
    evaluation_template_factory,
) -> dict[str, int]:
    student_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.STUDENT,
    )
    department_template = await evaluation_template_factory(
        university=admin_context.university,
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
    )
    student_template_version = EvaluationTemplateVersion(
        template_id=student_template.id,
        version_number=student_template.version,
        payload={'template_id': student_template.id, 'version': student_template.version},
    )
    department_template_version = EvaluationTemplateVersion(
        template_id=department_template.id,
        version_number=department_template.version,
        payload={'template_id': department_template.id, 'version': department_template.version},
    )
    db_session.add_all([student_template_version, department_template_version])
    await db_session.flush()

    now = datetime.now(tz=UTC)
    periods = [
        EvaluationPeriod(
            university_id=admin_context.university.id,
            term_id=1,
            modality_id=1,
            assessment_period='midterm',
            state=PeriodState.SCHEDULED,
            start_at=now + timedelta(days=14),
            end_at=now + timedelta(days=24),
            created_by=admin_context.user.id,
            updated_by=admin_context.user.id,
            summary_snapshot={
                'assessment_period': 'midterm',
                'assessment_period_label': 'Midterm',
                'start_at': (now + timedelta(days=14)).isoformat(),
                'end_at': (now + timedelta(days=24)).isoformat(),
                'school_year_label': 'AY 2024 - 2025',
                'semester': '1st Semester',
                'notification_enabled': True,
                'template_mode': 'separate',
                'template_setup': {
                    'mode': 'separate',
                    'student_template': {
                        'template_id': student_template.id,
                        'template_name': student_template.name,
                        'intended_evaluator': 'student',
                        'template_version_id': student_template_version.id,
                        'template_version_number': student_template.version,
                        'legacy_backfill_used': True,
                    },
                    'department_head_template': {
                        'template_id': department_template.id,
                        'template_name': department_template.name,
                        'intended_evaluator': 'department_head',
                        'template_version_id': department_template_version.id,
                        'template_version_number': department_template.version,
                        'legacy_backfill_used': True,
                    },
                },
            },
        ),
        EvaluationPeriod(
            university_id=admin_context.university.id,
            term_id=4,
            modality_id=2,
            assessment_period='final',
            state=PeriodState.ACTIVE,
            start_at=now + timedelta(days=6),
            end_at=now + timedelta(days=16),
            created_by=admin_context.user.id,
            updated_by=admin_context.user.id,
        ),
        EvaluationPeriod(
            university_id=admin_context.university.id,
            term_id=2,
            modality_id=3,
            assessment_period='midterm',
            state=PeriodState.ENDED,
            start_at=now - timedelta(days=30),
            end_at=now - timedelta(days=10),
            created_by=admin_context.user.id,
            updated_by=admin_context.user.id,
        ),
    ]
    db_session.add_all(periods)
    await db_session.flush()

    db_session.add_all(
        [
            EvaluationPeriodTemplate(
                period_id=periods[0].id,
                template_id=student_template.id,
                template_version_id=student_template_version.id,
                evaluator_role=IntendedEvaluator.STUDENT,
                assigned_state=AssignmentState.SCHEDULED,
                assigned_by=admin_context.user.id,
                assigned_at=now,
            ),
            EvaluationPeriodTemplate(
                period_id=periods[1].id,
                template_id=department_template.id,
                template_version_id=department_template_version.id,
                evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
                assigned_state=AssignmentState.ACTIVE,
                assigned_by=admin_context.user.id,
                assigned_at=now,
            ),
            EvaluationPeriodTemplate(
                period_id=periods[2].id,
                template_id=student_template.id,
                template_version_id=student_template_version.id,
                evaluator_role=IntendedEvaluator.STUDENT,
                assigned_state=AssignmentState.RELEASED,
                assigned_by=admin_context.user.id,
                assigned_at=now,
                released_at=now - timedelta(days=10),
            ),
        ]
    )
    await db_session.commit()
    return {
        'student_template_id': student_template.id,
        'department_template_id': department_template.id,
    }


@pytest.mark.asyncio
async def test_assignment_meta_returns_configured_limits(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)

    response = await api_client.get('/api/v1/evaluations/periods/meta')
    assert response.status_code == status.HTTP_200_OK
    body = response.json()

    assert body == {
        'min_window_days': 3,
        'max_window_days': 45,
        'max_start_lead_days': 365,
        'allowed_assessment_periods': ['midterm', 'final'],
        'default_notification_enabled': True,
    }


@pytest.mark.asyncio
async def test_assignment_list_supports_pagination_filters_and_search(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    evaluation_template_factory,
) -> None:
    await login_admin(api_client, admin_context)
    seeded = await _seed_periods(
        db_session=db_session,
        admin_context=admin_context,
        evaluation_template_factory=evaluation_template_factory,
    )

    first_page = await api_client.get(
        '/api/v1/evaluations/periods',
        params={'page': 1, 'page_size': 2},
    )
    assert first_page.status_code == status.HTTP_200_OK
    first_page_body = first_page.json()
    assert first_page_body['pagination'] == {
        'page': 1,
        'page_size': 2,
        'total_items': 3,
        'total_pages': 2,
    }
    assert len(first_page_body['data']) == 2
    assert first_page_body['data'][0]['term_label'] == 'AY 2024 - 2025 · 1st Semester'
    assert first_page_body['data'][0]['template_assignments'][0]['role'] == 'student'
    assert first_page_body['data'][0]['summary_snapshot']['assessment_period_label'] == 'Midterm'
    assert first_page_body['data'][0]['summary_snapshot']['template_mode'] == 'separate'
    assert (
        first_page_body['data'][0]['summary_snapshot']['template_setup']['student_template'][
            'legacy_backfill_used'
        ]
        is True
    )

    second_page = await api_client.get(
        '/api/v1/evaluations/periods',
        params={'page': 2, 'page_size': 2},
    )
    assert second_page.status_code == status.HTTP_200_OK
    second_page_body = second_page.json()
    assert second_page_body['pagination']['total_items'] == 3
    assert len(second_page_body['data']) == 1

    by_state = await api_client.get('/api/v1/evaluations/periods', params={'state': 'active'})
    assert by_state.status_code == status.HTTP_200_OK
    by_state_body = by_state.json()
    assert by_state_body['pagination']['total_items'] == 1
    assert by_state_body['data'][0]['state'] == 'active'

    by_term = await api_client.get('/api/v1/evaluations/periods', params={'term_id': 2})
    assert by_term.status_code == status.HTTP_200_OK
    by_term_body = by_term.json()
    assert by_term_body['pagination']['total_items'] == 1
    assert by_term_body['data'][0]['term_id'] == 2

    by_search = await api_client.get('/api/v1/evaluations/periods', params={'q': 'closed'})
    assert by_search.status_code == status.HTTP_200_OK
    by_search_body = by_search.json()
    assert by_search_body['pagination']['total_items'] == 1
    assert by_search_body['data'][0]['state'] == 'ended'

    by_modality = await api_client.get(
        '/api/v1/evaluations/periods',
        params={'modality_id': 2},
    )
    assert by_modality.status_code == status.HTTP_200_OK
    by_modality_body = by_modality.json()
    assert by_modality_body['pagination']['total_items'] == 1
    assert by_modality_body['data'][0]['modality_id'] == 2

    by_assessment = await api_client.get(
        '/api/v1/evaluations/periods',
        params={'assessment_period': 'final'},
    )
    assert by_assessment.status_code == status.HTTP_200_OK
    by_assessment_body = by_assessment.json()
    assert by_assessment_body['pagination']['total_items'] == 1
    assert by_assessment_body['data'][0]['assessment_period'] == 'final'

    by_template = await api_client.get(
        '/api/v1/evaluations/periods',
        params={'template_id': seeded['student_template_id']},
    )
    assert by_template.status_code == status.HTTP_200_OK
    by_template_body = by_template.json()
    assert by_template_body['pagination']['total_items'] == 2
    assert {row['state'] for row in by_template_body['data']} == {'scheduled', 'ended'}

    by_school_year = await api_client.get(
        '/api/v1/evaluations/periods',
        params={'school_year_id': 1},
    )
    assert by_school_year.status_code == status.HTTP_200_OK
    by_school_year_body = by_school_year.json()
    assert by_school_year_body['pagination']['total_items'] == 2
    assert {row['term_id'] for row in by_school_year_body['data']} == {1, 2}


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ('method', 'path', 'payload'),
    [
        ('post', '/api/v1/evaluations/periods', {'term_id': 1}),
        ('get', '/api/v1/evaluations/periods/1', None),
        ('patch', '/api/v1/evaluations/periods/1', {'term_id': 2}),
        ('delete', '/api/v1/evaluations/periods/1', None),
        ('get', '/api/v1/evaluations/templates/1/usage', None),
    ],
)
async def test_assignment_mutation_endpoints_remain_disabled_for_admin(
    api_client: AsyncClient,
    admin_context: AdminContext,
    method: str,
    path: str,
    payload: dict[str, int] | None,
) -> None:
    await login_admin(api_client, admin_context)

    if payload is None:
        response = await api_client.request(method, path)
    else:
        response = await api_client.request(method, path, json=payload)

    assert response.status_code == status.HTTP_501_NOT_IMPLEMENTED
    body = response.json()
    assert body['error']['code'] == DISABLED_CODE
    assert 'disabled' in body['error']['message'].lower()
    assert body['requestId']


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ('method', 'path'),
    [
        ('get', '/api/v1/evaluations/periods/meta'),
        ('get', '/api/v1/evaluations/periods'),
        ('get', '/api/v1/evaluations/templates/1/usage'),
    ],
)
async def test_assignment_endpoints_require_university_admin_role(
    api_client: AsyncClient,
    super_admin_context: AdminContext,
    method: str,
    path: str,
) -> None:
    await login_context(api_client, super_admin_context)

    response = await api_client.request(method, path)

    assert response.status_code == status.HTTP_403_FORBIDDEN
    body = response.json()
    assert body['error']['code'] == 'FORBIDDEN'
    assert body['requestId']


@pytest.mark.asyncio
async def test_assignment_endpoints_require_authentication(api_client: AsyncClient) -> None:
    list_response = await api_client.get('/api/v1/evaluations/periods')
    assert list_response.status_code == status.HTTP_401_UNAUTHORIZED

    meta_response = await api_client.get('/api/v1/evaluations/periods/meta')
    assert meta_response.status_code == status.HTTP_401_UNAUTHORIZED
