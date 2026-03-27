from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from app.models.academic import Modality, ModalityName, SchoolTerm, SchoolYear, TermSemester
from app.models.audit_log import AuditLog
from app.models.evaluations import (
    AssignmentState,
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationTemplate,
    EvaluationTemplateVersion,
    IntendedEvaluator,
    PeriodState,
    TemplateMode,
    TemplateStatus,
)
from app.models.role import RoleName
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from fastapi import status
from fastapi_users.password import PasswordHelper
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from .conftest import AdminContext, login_admin


def build_template_payload(
    name: str = 'Faculty Evaluation',
    *,
    intended_evaluator: str = 'student',
    criteria_weights: list[float] | None = None,
    likert_counts: list[int] | None = None,
    open_ended_questions: int = 1,
) -> dict[str, Any]:
    criteria: list[dict[str, Any]] = []
    weights = criteria_weights or [45.0, 35.0, 20.0]
    for idx, weight in enumerate(weights):
        criteria.append(
            {
                'id': -(idx + 1),
                'title': f'Criterion {idx + 1}',
                'description': f'Focus area {idx + 1}',
                'weight_pct': weight,
                'order_index': idx,
            }
        )

    question_targets = likert_counts or [3] * len(criteria)
    if len(question_targets) != len(criteria):
        raise ValueError('likert_counts must match the number of criteria when provided.')

    questions: list[dict[str, Any]] = []
    order_index = 0
    for criterion, question_total in zip(criteria, question_targets, strict=True):
        for question_index in range(question_total):
            questions.append(
                {
                    'id': -(order_index + 1) - 100,
                    'criterion_id': criterion['id'],
                    'type': 'likert',
                    'prompt': f'{criterion["title"]} Q{question_index + 1}',
                    'placeholder': None,
                    'is_required': True,
                    'order_index': order_index,
                }
            )
            order_index += 1

    for open_index in range(open_ended_questions):
        questions.append(
            {
                'id': -999 - open_index,
                'criterion_id': None,
                'type': 'open_ended',
                'prompt': 'Additional feedback',
                'placeholder': 'Share specifics to help faculty improve.',
                'is_required': False,
                'order_index': order_index,
            }
        )
        order_index += 1

    return {
        'name': name,
        'intended_evaluator': intended_evaluator,
        'likert_scale': '5_point',
        'criteria': criteria,
        'questions': questions,
    }


async def _ensure_template_version(
    *,
    db_session: AsyncSession,
    template: EvaluationTemplate,
) -> EvaluationTemplateVersion:
    version = await db_session.scalar(
        select(EvaluationTemplateVersion).where(
            EvaluationTemplateVersion.template_id == template.id,
            EvaluationTemplateVersion.version_number == template.version,
        )
    )
    if version is not None:
        return version

    version = EvaluationTemplateVersion(
        template_id=template.id,
        version_number=template.version,
        payload={'template_id': template.id, 'version': template.version},
    )
    db_session.add(version)
    await db_session.flush()
    return version


async def _seed_shared_template_assignment(
    *,
    db_session: AsyncSession,
    admin_context: AdminContext,
    template_id: int,
    state: PeriodState = PeriodState.SCHEDULED,
    start_offset: timedelta = timedelta(days=14),
    period_version: int = 1,
) -> tuple[EvaluationTemplate, EvaluationPeriod, EvaluationTemplateVersion]:
    template = await db_session.get(EvaluationTemplate, template_id)
    assert template is not None

    template_version = await _ensure_template_version(db_session=db_session, template=template)
    term_row = (
        await db_session.execute(
            select(
                SchoolYear.year_start,
                SchoolYear.year_end,
                SchoolTerm.id,
                SchoolTerm.semester,
            )
            .join(SchoolTerm, SchoolTerm.school_year_id == SchoolYear.id)
            .where(
                SchoolYear.university_id == admin_context.university.id,
                SchoolTerm.university_id == admin_context.university.id,
                SchoolTerm.semester == TermSemester.FIRST,
                SchoolYear.year_start == 2025,
            )
        )
    ).first()
    assert term_row is not None
    year_start, year_end, term_id, semester = term_row

    modality = await db_session.scalar(
        select(Modality).where(Modality.name == ModalityName.FACE_TO_FACE)
    )
    assert modality is not None

    start_at = datetime.now(tz=UTC) + start_offset
    end_at = start_at + timedelta(days=7)
    period = EvaluationPeriod(
        university_id=admin_context.university.id,
        term_id=int(term_id),
        modality_id=modality.id,
        assessment_period='midterm',
        state=state,
        template_mode=TemplateMode.SHARED,
        notification_enabled=True,
        version=period_version,
        start_at=start_at,
        end_at=end_at,
        summary_snapshot={
            'school_year_label': f'AY {year_start} - {year_end}',
            'semester': semester.value if hasattr(semester, 'value') else str(semester),
            'modality_label': (
                modality.name.value if hasattr(modality.name, 'value') else str(modality.name)
            ),
            'assessment_period': 'midterm',
            'assessment_period_label': 'Midterm',
            'start_at': start_at.isoformat(),
            'end_at': end_at.isoformat(),
            'template_mode': 'shared',
            'notification_enabled': True,
            'template_setup': {
                'mode': 'shared',
                'shared_template': {
                    'template_id': template.id,
                    'template_name': template.name,
                    'intended_evaluator': template.intended_evaluator.value,
                    'template_version_id': template_version.id,
                    'template_version_number': int(template_version.version_number),
                    'legacy_backfill_used': False,
                },
            },
        },
        created_by=admin_context.user.id,
        updated_by=admin_context.user.id,
    )
    db_session.add(period)
    await db_session.flush()

    assigned_state = (
        AssignmentState.ACTIVE if state is PeriodState.ACTIVE else AssignmentState.SCHEDULED
    )
    db_session.add_all(
        [
            EvaluationPeriodTemplate(
                period_id=period.id,
                template_id=template.id,
                template_version_id=template_version.id,
                evaluator_role=IntendedEvaluator.STUDENT,
                assigned_state=assigned_state,
                assigned_by=admin_context.user.id,
                assigned_at=start_at - timedelta(days=1),
            ),
            EvaluationPeriodTemplate(
                period_id=period.id,
                template_id=template.id,
                template_version_id=template_version.id,
                evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
                assigned_state=assigned_state,
                assigned_by=admin_context.user.id,
                assigned_at=start_at - timedelta(days=1),
            ),
        ]
    )
    template.status = TemplateStatus.ASSIGNED
    db_session.add(template)
    await db_session.commit()
    return template, period, template_version


@pytest.mark.asyncio
async def test_list_templates_filters_by_status(
    api_client: AsyncClient,
    admin_context: AdminContext,
    evaluation_template_factory,
) -> None:
    await login_admin(api_client, admin_context)

    active = await evaluation_template_factory(
        university=admin_context.university,
        status=TemplateStatus.ACTIVE,
    )
    draft = await evaluation_template_factory(
        university=admin_context.university,
        status=TemplateStatus.DRAFT,
    )
    await evaluation_template_factory(status=TemplateStatus.ACTIVE)

    response = await api_client.get(
        '/api/v1/evaluations/templates',
        params={'status': 'active'},
    )
    assert response.status_code == status.HTTP_200_OK
    body = response.json()
    assert body['pagination']['total_items'] == 1
    assert body['data'][0]['id'] == active.id
    assert body['summary'] == {
        'total': 2,
        'draft': 1,
        'active': 1,
        'assigned': 0,
        'archived': 0,
    }

    search = await api_client.get(
        '/api/v1/evaluations/templates',
        params={'q': draft.name},
    )
    assert search.status_code == status.HTTP_200_OK
    search_body = search.json()
    assert search_body['pagination']['total_items'] == 1
    assert search_body['data'][0]['id'] == draft.id
    assert search_body['summary'] == {
        'total': 2,
        'draft': 1,
        'active': 1,
        'assigned': 0,
        'archived': 0,
    }


@pytest.mark.asyncio
async def test_imported_active_templates_appear_in_list_and_role_filters(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)

    imported_student = build_template_payload(
        name='Imported Student Template',
        intended_evaluator='student',
    )
    imported_student['intent'] = 'activate'
    imported_student['source'] = 'import'

    imported_department_head = build_template_payload(
        name='Imported Department Head Template',
        intended_evaluator='department_head',
    )
    imported_department_head['intent'] = 'activate'
    imported_department_head['source'] = 'import'

    student_response = await api_client.post(
        '/api/v1/evaluations/templates/import/confirm',
        json=imported_student,
    )
    department_head_response = await api_client.post(
        '/api/v1/evaluations/templates/import/confirm',
        json=imported_department_head,
    )

    assert student_response.status_code == status.HTTP_201_CREATED
    assert department_head_response.status_code == status.HTTP_201_CREATED

    listed = await api_client.get(
        '/api/v1/evaluations/templates',
        params={'status': 'active', 'page_size': 100},
    )
    assert listed.status_code == status.HTTP_200_OK
    listed_body = listed.json()

    listed_templates = {row['name']: row for row in listed_body['data']}
    assert listed_templates['Imported Student Template']['intended_evaluator'] == 'student'
    assert listed_templates['Imported Department Head Template']['intended_evaluator'] == (
        'department_head'
    )
    assert listed_templates['Imported Student Template']['status'] == 'active'
    assert listed_templates['Imported Department Head Template']['status'] == 'active'

    student_only = await api_client.get(
        '/api/v1/evaluations/templates',
        params={'intended_evaluator': 'student', 'status': 'active', 'page_size': 100},
    )
    department_head_only = await api_client.get(
        '/api/v1/evaluations/templates',
        params={
            'intended_evaluator': 'department_head',
            'status': 'active',
            'page_size': 100,
        },
    )

    assert student_only.status_code == status.HTTP_200_OK
    assert department_head_only.status_code == status.HTTP_200_OK
    assert [row['name'] for row in student_only.json()['data']] == ['Imported Student Template']
    assert [row['name'] for row in department_head_only.json()['data']] == [
        'Imported Department Head Template'
    ]


@pytest.mark.asyncio
async def test_create_template_returns_active_when_valid(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    payload = build_template_payload(name='Student Feedback Form')

    response = await api_client.post('/api/v1/evaluations/templates', json=payload)
    assert response.status_code == status.HTTP_201_CREATED
    body = response.json()
    assert body['status'] == 'active'
    assert body['version'] == 1
    assert len(body['criteria']) == 3
    assert any(question['type'] == 'open_ended' for question in body['questions'])
    assert body['activation_ready'] is True
    assert body['activation_blockers'] == []


@pytest.mark.asyncio
async def test_create_template_rejects_duplicate_name_case_insensitive(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    payload = build_template_payload(name='Faculty Evaluation')
    created = await api_client.post('/api/v1/evaluations/templates', json=payload)
    assert created.status_code == status.HTTP_201_CREATED

    duplicate_payload = build_template_payload(name='faculty evaluation')
    conflict = await api_client.post('/api/v1/evaluations/templates', json=duplicate_payload)
    assert conflict.status_code == status.HTTP_409_CONFLICT
    body = conflict.json()
    assert body['error']['code'] == 'TEMPLATE_NAME_CONFLICT'


@pytest.mark.asyncio
async def test_name_check_endpoint_flags_conflicts_and_honors_exclusions(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    payload = build_template_payload(name='Faculty Evaluation')
    created = await api_client.post('/api/v1/evaluations/templates', json=payload)
    assert created.status_code == status.HTTP_201_CREATED
    created_body = created.json()

    conflict = await api_client.get(
        '/api/v1/evaluations/templates/name-check',
        params={'name': 'Faculty Evaluation'},
    )
    assert conflict.status_code == status.HTTP_200_OK
    assert conflict.json()['available'] is False

    allowed = await api_client.get(
        '/api/v1/evaluations/templates/name-check',
        params={'name': 'Faculty Evaluation', 'exclude_id': created_body['id']},
    )
    assert allowed.status_code == status.HTTP_200_OK
    assert allowed.json()['available'] is True


@pytest.mark.asyncio
async def test_update_template_rejects_duplicate_name(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    first = await api_client.post(
        '/api/v1/evaluations/templates',
        json=build_template_payload(name='Template Alpha'),
    )
    second = await api_client.post(
        '/api/v1/evaluations/templates',
        json=build_template_payload(name='Template Beta'),
    )
    assert first.status_code == status.HTTP_201_CREATED
    assert second.status_code == status.HTTP_201_CREATED

    second_body = second.json()
    update_payload = build_template_payload(name='Template Alpha')
    update_payload['version'] = second_body['version']

    conflict = await api_client.put(
        f'/api/v1/evaluations/templates/{second_body["id"]}',
        json=update_payload,
    )
    assert conflict.status_code == status.HTTP_409_CONFLICT
    body = conflict.json()
    assert body['error']['code'] == 'TEMPLATE_NAME_CONFLICT'


@pytest.mark.asyncio
async def test_create_template_supports_variable_criteria_counts(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    payload = build_template_payload(
        name='Extended Feedback Form',
        criteria_weights=[20.0, 15.0, 15.0, 10.0, 10.0, 10.0, 10.0, 5.0, 3.0, 2.0],
        likert_counts=[3] * 10,
    )

    response = await api_client.post('/api/v1/evaluations/templates', json=payload)
    assert response.status_code == status.HTTP_201_CREATED
    body = response.json()
    assert body['status'] == 'active'
    assert body['activation_ready'] is True
    assert body['activation_blockers'] == []
    assert len(body['criteria']) == 10


@pytest.mark.asyncio
async def test_create_template_returns_draft_with_blockers_when_likert_counts_low(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    payload = build_template_payload(
        name='Needs More Questions',
        likert_counts=[1, 2, 2],
    )

    response = await api_client.post('/api/v1/evaluations/templates', json=payload)
    assert response.status_code == status.HTTP_201_CREATED
    body = response.json()
    assert body['status'] == 'draft'
    assert body['activation_ready'] is False
    assert len(body['activation_blockers']) == 1
    assert (
        'Criterion "Criterion 1" requires at least 2 Likert questions'
        in body['activation_blockers'][0]
    )


@pytest.mark.asyncio
async def test_create_template_requires_at_least_two_criteria(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    payload = build_template_payload(
        name='Single Criterion Form',
        criteria_weights=[100.0],
        likert_counts=[2],
    )

    response = await api_client.post('/api/v1/evaluations/templates', json=payload)
    assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    body = response.json()
    assert body['error']['code'] == 'TEMPLATE_VALIDATION_ERROR'
    assert body['error']['message'] == 'Criteria must be between 2 and 10 entries.'


@pytest.mark.asyncio
async def test_create_template_enforces_likert_question_ceiling(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    payload = build_template_payload(
        name='Too Many Questions',
        likert_counts=[26, 3, 3],
    )

    response = await api_client.post('/api/v1/evaluations/templates', json=payload)
    assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    error_payload = response.json()
    assert error_payload['error']['code'] == 'TEMPLATE_VALIDATION_ERROR'


@pytest.mark.asyncio
async def test_create_template_enforces_open_ended_question_ceiling(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    payload = build_template_payload(
        name='Too Many Open-Ended',
        open_ended_questions=6,
    )

    response = await api_client.post('/api/v1/evaluations/templates', json=payload)
    assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    error_payload = response.json()
    assert error_payload['error']['code'] == 'TEMPLATE_VALIDATION_ERROR'


@pytest.mark.asyncio
@pytest.mark.parametrize('fmt', ['csv', 'xlsx'])
async def test_download_import_example_returns_file(
    api_client: AsyncClient,
    admin_context: AdminContext,
    fmt: str,
) -> None:
    await login_admin(api_client, admin_context)
    response = await api_client.get(
        '/api/v1/evaluations/templates/import/example',
        params={'fmt': fmt},
    )
    assert response.status_code == status.HTTP_200_OK
    assert response.headers['content-disposition'].endswith(f'.{fmt}"')
    assert len(response.content) > 0


@pytest.mark.asyncio
@pytest.mark.parametrize('fmt', ['docx', 'pdf'])
async def test_download_import_example_handles_doc_and_pdf_formats(
    api_client: AsyncClient,
    admin_context: AdminContext,
    fmt: str,
) -> None:
    await login_admin(api_client, admin_context)
    response = await api_client.get(
        '/api/v1/evaluations/templates/import/example',
        params={'fmt': fmt},
    )
    if response.status_code == status.HTTP_200_OK:
        disposition = response.headers.get('content-disposition', '')
        assert disposition.endswith(f'.{fmt}"')
        assert len(response.content) > 0
    else:
        assert response.status_code == status.HTTP_503_SERVICE_UNAVAILABLE
        payload = response.json()
        assert payload['error']['code'] == 'TEMPLATE_EXPORT_FORMAT_UNAVAILABLE'


@pytest.mark.asyncio
async def test_import_analyze_streams_progress_and_result(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    csv_payload = (
        'criterion_label,weight_pct,question_text,type,is_required,order_index\n'
        'Teaching,100,How clear were the lectures?,likert,true,1\n'
    )
    data = {
        'intended_evaluator': 'student',
        'likert_scale': '5_point',
        'template_name': 'Streaming Import',
    }
    files = {'file': ('template.csv', csv_payload, 'text/csv')}

    async with api_client.stream(
        'POST',
        '/api/v1/evaluations/templates/import/analyze',
        data=data,
        files=files,
    ) as response:
        assert response.status_code == status.HTTP_200_OK
        content_type = response.headers.get('content-type', '')
        assert content_type.startswith('application/x-ndjson')

        events: list[dict[str, Any]] = []
        async for line in response.aiter_lines():
            if line.strip():
                events.append(json.loads(line))

    assert any(event.get('type') == 'progress' for event in events)
    results = [event for event in events if event.get('type') == 'result']
    assert results
    result_data = results[-1]['data']
    assert result_data['suggested_name']
    assert len(result_data['criteria']) >= 1
    assert len(result_data['questions']) >= 1


@pytest.mark.asyncio
async def test_create_template_invalid_weights_returns_error(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    payload = build_template_payload()
    payload['criteria'][0]['weight_pct'] = 60
    payload['criteria'][1]['weight_pct'] = 25
    payload['criteria'][2]['weight_pct'] = 10

    response = await api_client.post('/api/v1/evaluations/templates', json=payload)
    assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    error_payload = response.json()
    assert error_payload['error']['code'] == 'TEMPLATE_VALIDATION_ERROR'


@pytest.mark.asyncio
async def test_create_template_save_as_draft_allows_invalid_weights(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    payload = build_template_payload(name='Draft Template')
    payload['criteria'][0]['weight_pct'] = 60
    payload['criteria'][1]['weight_pct'] = 25
    payload['criteria'][2]['weight_pct'] = 5
    payload['intent'] = 'save_draft'

    response = await api_client.post('/api/v1/evaluations/templates', json=payload)
    assert response.status_code == status.HTTP_201_CREATED
    body = response.json()
    assert body['status'] == 'draft'
    assert body['name'] == 'Draft Template'


@pytest.mark.asyncio
async def test_update_template_detects_version_conflict(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    payload = build_template_payload(name='Faculty Pulse v1')
    created = await api_client.post('/api/v1/evaluations/templates', json=payload)
    assert created.status_code == status.HTTP_201_CREATED
    template_id = created.json()['id']

    update_payload = build_template_payload(name='Faculty Pulse v2')
    update_payload['version'] = 0

    conflict = await api_client.put(
        f'/api/v1/evaluations/templates/{template_id}',
        json=update_payload,
    )
    assert conflict.status_code == status.HTTP_409_CONFLICT
    assert conflict.json()['error']['code'] == 'TEMPLATE_VERSION_CONFLICT'


@pytest.mark.asyncio
async def test_update_template_save_as_draft_allows_missing_question_counts(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)
    created = await api_client.post('/api/v1/evaluations/templates', json=build_template_payload())
    assert created.status_code == status.HTTP_201_CREATED
    template_id = created.json()['id']

    detail = await api_client.get(f'/api/v1/evaluations/templates/{template_id}')
    assert detail.status_code == status.HTTP_200_OK
    detail_body = detail.json()
    first_criterion_id = detail_body['criteria'][0]['id']

    trimmed_questions: list[dict[str, Any]] = []
    removed = 0
    for question in detail_body['questions']:
        if (
            question['criterion_id'] == first_criterion_id
            and question['type'] == 'likert'
            and removed < 2
        ):
            removed += 1
            continue
        trimmed_questions.append(question)

    update_payload: dict[str, Any] = {
        'name': 'Updated Draft Template',
        'intended_evaluator': detail_body['intended_evaluator'],
        'likert_scale': detail_body['likert_scale'],
        'criteria': [
            {
                'id': criterion['id'],
                'title': criterion['title'],
                'description': criterion['description'],
                'weight_pct': criterion['weight_pct'],
                'order_index': criterion['order_index'],
            }
            for criterion in detail_body['criteria']
        ],
        'questions': trimmed_questions,
        'version': detail_body['version'],
        'intent': 'save_draft',
    }

    response = await api_client.put(
        f'/api/v1/evaluations/templates/{template_id}',
        json=update_payload,
    )
    assert response.status_code == status.HTTP_200_OK
    body = response.json()
    assert body['status'] == 'draft'
    assert any(q['criterion_id'] == first_criterion_id for q in body['questions'])


@pytest.mark.asyncio
async def test_assigned_template_list_and_detail_expose_action_state(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    created = await api_client.post(
        '/api/v1/evaluations/templates',
        json=build_template_payload(
            name='Shared Assigned Template',
            intended_evaluator='shared',
        ),
    )
    assert created.status_code == status.HTTP_201_CREATED
    created_body = created.json()

    await _seed_shared_template_assignment(
        db_session=db_session,
        admin_context=admin_context,
        template_id=created_body['id'],
    )

    listed = await api_client.get('/api/v1/evaluations/templates', params={'page_size': 100})
    assert listed.status_code == status.HTTP_200_OK
    row = next(item for item in listed.json()['data'] if item['id'] == created_body['id'])
    assert row['status'] == 'assigned'
    assert row['can_edit'] is True
    assert row['can_archive'] is False
    assert row['edit_lock_message'] is None
    assert row['archive_lock_message'] == 'Archive unavailable while this template is in use.'

    detail = await api_client.get(f'/api/v1/evaluations/templates/{created_body["id"]}')
    assert detail.status_code == status.HTTP_200_OK
    detail_body = detail.json()
    assert detail_body['can_edit'] is True
    assert detail_body['can_archive'] is False
    assert detail_body['edit_lock_message'] is None
    assert (
        detail_body['archive_lock_message'] == 'Archive unavailable while this template is in use.'
    )


@pytest.mark.asyncio
async def test_update_assigned_template_rejects_draft_save_and_audience_change(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    created = await api_client.post(
        '/api/v1/evaluations/templates',
        json=build_template_payload(
            name='Shared Edit Guardrails',
            intended_evaluator='shared',
        ),
    )
    assert created.status_code == status.HTTP_201_CREATED
    created_body = created.json()

    await _seed_shared_template_assignment(
        db_session=db_session,
        admin_context=admin_context,
        template_id=created_body['id'],
    )

    draft_payload = build_template_payload(
        name='Shared Edit Guardrails Draft',
        intended_evaluator='shared',
    )
    draft_payload['version'] = created_body['version']
    draft_payload['intent'] = 'save_draft'

    draft_response = await api_client.put(
        f'/api/v1/evaluations/templates/{created_body["id"]}',
        json=draft_payload,
    )
    assert draft_response.status_code == status.HTTP_409_CONFLICT
    assert draft_response.json()['error']['code'] == 'TEMPLATE_LOCKED'
    assert draft_response.json()['error']['message'] == (
        'Save as draft unavailable while this template is assigned.'
    )

    audience_payload = build_template_payload(
        name='Shared Edit Guardrails Updated',
        intended_evaluator='student',
    )
    audience_payload['version'] = created_body['version']

    audience_response = await api_client.put(
        f'/api/v1/evaluations/templates/{created_body["id"]}',
        json=audience_payload,
    )
    assert audience_response.status_code == status.HTTP_409_CONFLICT
    assert audience_response.json()['error']['code'] == 'TEMPLATE_LOCKED'
    assert audience_response.json()['error']['message'] == (
        "Audience can't be changed after this template is assigned."
    )


@pytest.mark.asyncio
async def test_update_assigned_template_keep_existing_leaves_assignments_pinned(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    created = await api_client.post(
        '/api/v1/evaluations/templates',
        json=build_template_payload(
            name='Shared Keep Existing',
            intended_evaluator='shared',
        ),
    )
    assert created.status_code == status.HTTP_201_CREATED
    created_body = created.json()

    _, period, original_version = await _seed_shared_template_assignment(
        db_session=db_session,
        admin_context=admin_context,
        template_id=created_body['id'],
        period_version=3,
    )

    update_payload = build_template_payload(
        name='Shared Keep Existing v2',
        intended_evaluator='shared',
    )
    update_payload['version'] = created_body['version']
    update_payload['assignment_cascade'] = {'mode': 'keep_existing'}

    response = await api_client.put(
        f'/api/v1/evaluations/templates/{created_body["id"]}',
        json=update_payload,
    )
    assert response.status_code == status.HTTP_200_OK
    body = response.json()
    assert body['status'] == 'assigned'
    assert body['version'] == 2

    refreshed_period = await db_session.scalar(
        select(EvaluationPeriod)
        .options(selectinload(EvaluationPeriod.assignments))
        .where(EvaluationPeriod.id == period.id)
    )
    assert refreshed_period is not None
    assert refreshed_period.version == 3
    assert all(
        binding.template_version_id == original_version.id
        for binding in refreshed_period.assignments
    )

    latest_version = await db_session.scalar(
        select(EvaluationTemplateVersion).where(
            EvaluationTemplateVersion.template_id == created_body['id'],
            EvaluationTemplateVersion.version_number == 2,
        )
    )
    assert latest_version is not None
    assert latest_version.id != original_version.id


@pytest.mark.asyncio
async def test_update_assigned_template_cascades_selected_period_and_writes_audit(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    created = await api_client.post(
        '/api/v1/evaluations/templates',
        json=build_template_payload(
            name='Shared Selective Cascade',
            intended_evaluator='shared',
        ),
    )
    assert created.status_code == status.HTTP_201_CREATED
    created_body = created.json()

    _, selected_period, original_version = await _seed_shared_template_assignment(
        db_session=db_session,
        admin_context=admin_context,
        template_id=created_body['id'],
        start_offset=timedelta(days=14),
        period_version=4,
    )
    _, untouched_period, _ = await _seed_shared_template_assignment(
        db_session=db_session,
        admin_context=admin_context,
        template_id=created_body['id'],
        start_offset=timedelta(days=21),
        period_version=7,
    )
    selected_period_id = selected_period.id
    untouched_period_id = untouched_period.id
    original_version_id = original_version.id

    update_payload = build_template_payload(
        name='Shared Selective Cascade v2',
        intended_evaluator='shared',
    )
    update_payload['version'] = created_body['version']
    update_payload['assignment_cascade'] = {
        'mode': 'cascade_selected',
        'period_targets': [
            {'period_id': selected_period.id, 'version': selected_period.version},
        ],
    }

    response = await api_client.put(
        f'/api/v1/evaluations/templates/{created_body["id"]}',
        json=update_payload,
    )
    assert response.status_code == status.HTTP_200_OK
    db_session.expire_all()

    latest_version = await db_session.scalar(
        select(EvaluationTemplateVersion).where(
            EvaluationTemplateVersion.template_id == created_body['id'],
            EvaluationTemplateVersion.version_number == 2,
        )
    )
    assert latest_version is not None

    refreshed_selected_period = await db_session.scalar(
        select(EvaluationPeriod)
        .options(selectinload(EvaluationPeriod.assignments))
        .where(EvaluationPeriod.id == selected_period_id)
    )
    refreshed_untouched_period = await db_session.scalar(
        select(EvaluationPeriod)
        .options(selectinload(EvaluationPeriod.assignments))
        .where(EvaluationPeriod.id == untouched_period_id)
    )
    assert refreshed_selected_period is not None
    assert refreshed_untouched_period is not None

    assert refreshed_selected_period.version == 5
    assert all(
        binding.template_version_id == latest_version.id
        for binding in refreshed_selected_period.assignments
    )
    assert (
        refreshed_selected_period.summary_snapshot['template_setup']['shared_template'][
            'template_version_number'
        ]
        == 2
    )

    assert refreshed_untouched_period.version == 7
    assert all(
        binding.template_version_id == original_version_id
        for binding in refreshed_untouched_period.assignments
    )

    audit_log = await db_session.scalar(
        select(AuditLog)
        .where(
            AuditLog.action == 'EVALUATION_ASSIGNMENT_UPDATED',
            AuditLog.target_id == selected_period_id,
        )
        .order_by(AuditLog.id.desc())
    )
    assert audit_log is not None
    assert audit_log.details['update_source'] == 'template_cascade'
    assert audit_log.details['template_version_id'] == latest_version.id
    assert audit_log.details['affected_roles'] == ['student', 'department_head']


@pytest.mark.asyncio
async def test_update_assigned_template_rejects_stale_cascade_selection_atomically(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    created = await api_client.post(
        '/api/v1/evaluations/templates',
        json=build_template_payload(
            name='Shared Stale Cascade',
            intended_evaluator='shared',
        ),
    )
    assert created.status_code == status.HTTP_201_CREATED
    created_body = created.json()

    _, selected_period, original_version = await _seed_shared_template_assignment(
        db_session=db_session,
        admin_context=admin_context,
        template_id=created_body['id'],
        period_version=2,
    )

    update_payload = build_template_payload(
        name='Shared Stale Cascade v2',
        intended_evaluator='shared',
    )
    update_payload['version'] = created_body['version']
    update_payload['assignment_cascade'] = {
        'mode': 'cascade_selected',
        'period_targets': [
            {'period_id': selected_period.id, 'version': selected_period.version + 1},
        ],
    }

    response = await api_client.put(
        f'/api/v1/evaluations/templates/{created_body["id"]}',
        json=update_payload,
    )
    assert response.status_code == status.HTTP_409_CONFLICT
    assert response.json()['error']['code'] == 'TEMPLATE_CASCADE_STALE_SELECTION'

    refreshed_template = await db_session.get(EvaluationTemplate, created_body['id'])
    assert refreshed_template is not None
    assert refreshed_template.version == 1

    versions = (
        (
            await db_session.execute(
                select(EvaluationTemplateVersion).where(
                    EvaluationTemplateVersion.template_id == created_body['id']
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(versions) == 1

    refreshed_period = await db_session.scalar(
        select(EvaluationPeriod)
        .options(selectinload(EvaluationPeriod.assignments))
        .where(EvaluationPeriod.id == selected_period.id)
    )
    assert refreshed_period is not None
    assert refreshed_period.version == 2
    assert all(
        binding.template_version_id == original_version.id
        for binding in refreshed_period.assignments
    )


@pytest.mark.asyncio
async def test_archive_template_requires_phrase(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    payload = build_template_payload(name='Retiring Template')
    created = await api_client.post('/api/v1/evaluations/templates', json=payload)
    created_body = created.json()
    template_id = created_body['id']

    wrong = await api_client.request(
        'DELETE',
        f'/api/v1/evaluations/templates/{template_id}',
        json={'confirmation_phrase': 'NOPE'},
    )
    assert wrong.status_code == status.HTTP_400_BAD_REQUEST
    assert wrong.json()['error']['code'] == 'TEMPLATE_ARCHIVE_CONFIRMATION_INVALID'

    expected_phrase = f'{created_body["code"]}-Archive-Confirm'

    ok = await api_client.request(
        'DELETE',
        f'/api/v1/evaluations/templates/{template_id}',
        json={'confirmation_phrase': expected_phrase},
    )
    assert ok.status_code == status.HTTP_204_NO_CONTENT

    record = await db_session.get(EvaluationTemplate, template_id)
    assert record is not None
    assert record.status == TemplateStatus.ARCHIVED
    assert record.soft_delete_expires_at is not None


@pytest.mark.asyncio
async def test_archive_template_blocks_live_assigned_template(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    created = await api_client.post(
        '/api/v1/evaluations/templates',
        json=build_template_payload(
            name='Shared Archive Lock',
            intended_evaluator='shared',
        ),
    )
    assert created.status_code == status.HTTP_201_CREATED
    created_body = created.json()

    await _seed_shared_template_assignment(
        db_session=db_session,
        admin_context=admin_context,
        template_id=created_body['id'],
    )

    response = await api_client.request(
        'DELETE',
        f'/api/v1/evaluations/templates/{created_body["id"]}',
        json={'confirmation_phrase': f'{created_body["code"]}-Archive-Confirm'},
    )
    assert response.status_code == status.HTTP_409_CONFLICT
    assert response.json()['error']['code'] == 'TEMPLATE_LOCKED'
    assert (
        response.json()['error']['message'] == 'Archive unavailable while this template is in use.'
    )


@pytest.mark.asyncio
async def test_unarchive_template_returns_to_draft(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    payload = build_template_payload(name='Retiring Template')
    created = await api_client.post('/api/v1/evaluations/templates', json=payload)
    created_body = created.json()
    template_id = created_body['id']
    phrase = f'{created_body["code"]}-Archive-Confirm'

    archive_response = await api_client.request(
        'DELETE',
        f'/api/v1/evaluations/templates/{template_id}',
        json={'confirmation_phrase': phrase},
    )
    assert archive_response.status_code == status.HTTP_204_NO_CONTENT

    response = await api_client.post(f'/api/v1/evaluations/templates/{template_id}/unarchive')
    assert response.status_code == status.HTTP_204_NO_CONTENT

    record = await db_session.get(EvaluationTemplate, template_id)
    assert record is not None
    assert record.status == TemplateStatus.DRAFT
    assert record.soft_delete_expires_at is None


@pytest.mark.asyncio
async def test_unarchive_template_respects_soft_delete_window(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    payload = build_template_payload(name='Expired Archive')
    created = await api_client.post('/api/v1/evaluations/templates', json=payload)
    created_body = created.json()
    template_id = created_body['id']
    phrase = f'{created_body["code"]}-Archive-Confirm'

    archive_response = await api_client.request(
        'DELETE',
        f'/api/v1/evaluations/templates/{template_id}',
        json={'confirmation_phrase': phrase},
    )
    assert archive_response.status_code == status.HTTP_204_NO_CONTENT

    record = await db_session.get(EvaluationTemplate, template_id)
    assert record is not None
    assert record.soft_delete_expires_at is not None
    record.soft_delete_expires_at = record.soft_delete_expires_at - timedelta(days=40)
    await db_session.commit()

    response = await api_client.post(f'/api/v1/evaluations/templates/{template_id}/unarchive')
    assert response.status_code == status.HTTP_409_CONFLICT
    body = response.json()
    assert body['error']['code'] == 'TEMPLATE_LOCKED'


@pytest.mark.asyncio
async def test_batch_export_returns_zip(
    api_client: AsyncClient, admin_context: AdminContext, db_session: AsyncSession
) -> None:
    await login_admin(api_client, admin_context)
    first = await api_client.post(
        '/api/v1/evaluations/templates', json=build_template_payload(name='Template One')
    )
    second = await api_client.post(
        '/api/v1/evaluations/templates', json=build_template_payload(name='Template Two')
    )
    assert first.status_code == status.HTTP_201_CREATED
    assert second.status_code == status.HTTP_201_CREATED

    templates = await db_session.execute(select(EvaluationTemplate.id))
    template_ids = [row[0] for row in templates.all()]

    response = await api_client.post(
        '/api/v1/evaluations/templates/export/batch',
        json={'template_ids': template_ids, 'format': 'csv'},
    )

    assert response.status_code == status.HTTP_200_OK
    assert response.headers['content-type'] == 'application/zip'
    assert response.headers['content-disposition'].endswith('.zip"')
    assert len(response.content) > 10


@pytest.mark.asyncio
async def test_batch_archive_phrase_endpoint(
    api_client: AsyncClient, admin_context: AdminContext
) -> None:
    await login_admin(api_client, admin_context)
    response = await api_client.post(
        '/api/v1/evaluations/templates/archive/batch/phrase',
        json={'template_ids': [1, 2, 3]},
    )
    assert response.status_code == status.HTTP_200_OK
    body = response.json()
    assert body['phrase'] == 'Archive-Confirm-Three-Templates'


@pytest.mark.asyncio
async def test_batch_archive_archives_multiple_templates(
    api_client: AsyncClient, admin_context: AdminContext
) -> None:
    await login_admin(api_client, admin_context)
    first = await api_client.post(
        '/api/v1/evaluations/templates', json=build_template_payload(name='Archive One')
    )
    second = await api_client.post(
        '/api/v1/evaluations/templates', json=build_template_payload(name='Archive Two')
    )
    assert first.status_code == status.HTTP_201_CREATED
    assert second.status_code == status.HTTP_201_CREATED

    phrase = 'Archive-Confirm-Two-Templates'
    response = await api_client.post(
        '/api/v1/evaluations/templates/archive/batch',
        json={'template_ids': [1, 2], 'confirmation_phrase': phrase},
    )
    assert response.status_code == status.HTTP_200_OK
    payload = response.json()
    assert set(payload['archived']) == {1, 2}
    assert payload['failed'] == []


@pytest.mark.asyncio
async def test_batch_archive_rejects_mixed_selection_when_one_template_is_live(
    api_client: AsyncClient, admin_context: AdminContext, db_session: AsyncSession
) -> None:
    await login_admin(api_client, admin_context)
    created = await api_client.post('/api/v1/evaluations/templates', json=build_template_payload())
    created_two = await api_client.post(
        '/api/v1/evaluations/templates',
        json=build_template_payload(name='Assigned One', intended_evaluator='shared'),
    )
    assert created.status_code == status.HTTP_201_CREATED
    assert created_two.status_code == status.HTTP_201_CREATED

    assigned_template_id = created_two.json()['id']
    await _seed_shared_template_assignment(
        db_session=db_session,
        admin_context=admin_context,
        template_id=assigned_template_id,
    )

    phrase = 'Archive-Confirm-Two-Templates'
    response = await api_client.post(
        '/api/v1/evaluations/templates/archive/batch',
        json={
            'template_ids': [created.json()['id'], assigned_template_id],
            'confirmation_phrase': phrase,
        },
    )
    assert response.status_code == status.HTTP_409_CONFLICT
    data = response.json()
    assert data['error']['code'] == 'TEMPLATE_LOCKED'
    assert data['error']['message'] == 'Archive unavailable while this template is in use.'

    first_record = await db_session.get(EvaluationTemplate, created.json()['id'])
    second_record = await db_session.get(EvaluationTemplate, assigned_template_id)
    assert first_record is not None
    assert second_record is not None
    assert first_record.status != TemplateStatus.ARCHIVED
    assert second_record.status == TemplateStatus.ASSIGNED


@pytest.mark.asyncio
async def test_batch_archive_forbidden_for_non_admin(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    user, password = await _create_non_admin_user(
        db_session=db_session,
        university=admin_context.university,
        roles=roles,
    )
    await _login_user(api_client, email=user.email, password=password)

    response = await api_client.post(
        '/api/v1/evaluations/templates/archive/batch',
        json={'template_ids': [1], 'confirmation_phrase': 'Archive-Confirm-One-Templates'},
    )
    assert response.status_code == status.HTTP_403_FORBIDDEN
    body = response.json()
    assert body['error']['code'] == 'FORBIDDEN'


@pytest.mark.asyncio
async def test_batch_archive_respects_tenant_scope(
    api_client: AsyncClient,
    admin_context: AdminContext,
    university_factory,
    evaluation_template_factory,
) -> None:
    await login_admin(api_client, admin_context)
    other_university = await university_factory(name='Other Evaluation University')
    other_template = await evaluation_template_factory(
        university=other_university,
        status=TemplateStatus.DRAFT,
    )

    phrase_response = await api_client.post(
        '/api/v1/evaluations/templates/archive/batch/phrase',
        json={'template_ids': [other_template.id]},
    )
    assert phrase_response.status_code == status.HTTP_200_OK
    phrase = phrase_response.json()['phrase']

    response = await api_client.post(
        '/api/v1/evaluations/templates/archive/batch',
        json={'template_ids': [other_template.id], 'confirmation_phrase': phrase},
    )
    assert response.status_code == status.HTTP_404_NOT_FOUND
    body = response.json()
    assert body['error']['code'] == 'TEMPLATE_NOT_FOUND'


@pytest.mark.asyncio
async def test_batch_unarchive_restores_archived_templates(
    api_client: AsyncClient, admin_context: AdminContext
) -> None:
    await login_admin(api_client, admin_context)
    first = await api_client.post(
        '/api/v1/evaluations/templates', json=build_template_payload(name='Archive One')
    )
    second = await api_client.post(
        '/api/v1/evaluations/templates', json=build_template_payload(name='Archive Two')
    )
    assert first.status_code == status.HTTP_201_CREATED
    assert second.status_code == status.HTTP_201_CREATED
    for payload in (first.json(), second.json()):
        phrase = f'{payload["code"]}-Archive-Confirm'
        archive_response = await api_client.request(
            'DELETE',
            f'/api/v1/evaluations/templates/{payload["id"]}',
            json={'confirmation_phrase': phrase},
        )
        assert archive_response.status_code == status.HTTP_204_NO_CONTENT

    response = await api_client.post(
        '/api/v1/evaluations/templates/unarchive/batch',
        json={'template_ids': [first.json()['id'], second.json()['id']]},
    )
    assert response.status_code == status.HTTP_200_OK
    payload = response.json()
    assert set(payload['unarchived']) == {first.json()['id'], second.json()['id']}
    assert payload['failed'] == []


@pytest.mark.asyncio
async def test_batch_unarchive_reports_non_archived_templates(
    api_client: AsyncClient, admin_context: AdminContext
) -> None:
    await login_admin(api_client, admin_context)
    created = await api_client.post('/api/v1/evaluations/templates', json=build_template_payload())
    assert created.status_code == status.HTTP_201_CREATED

    response = await api_client.post(
        '/api/v1/evaluations/templates/unarchive/batch',
        json={'template_ids': [created.json()['id']]},
    )
    assert response.status_code == status.HTTP_200_OK
    data = response.json()
    assert data['unarchived'] == []
    assert data['failed'][0]['reason'] == 'Template is not archived.'


@pytest.mark.asyncio
async def test_batch_unarchive_forbidden_for_non_admin(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    user, password = await _create_non_admin_user(
        db_session=db_session,
        university=admin_context.university,
        roles=roles,
    )
    await _login_user(api_client, email=user.email, password=password)

    response = await api_client.post(
        '/api/v1/evaluations/templates/unarchive/batch',
        json={'template_ids': [1]},
    )
    assert response.status_code == status.HTTP_403_FORBIDDEN
    body = response.json()
    assert body['error']['code'] == 'FORBIDDEN'


@pytest.mark.asyncio
async def test_batch_unarchive_respects_tenant_scope(
    api_client: AsyncClient,
    admin_context: AdminContext,
    university_factory,
    evaluation_template_factory,
) -> None:
    await login_admin(api_client, admin_context)
    other_university = await university_factory(name='Other Tenant University')
    other_template = await evaluation_template_factory(
        university=other_university,
        status=TemplateStatus.ARCHIVED,
    )

    response = await api_client.post(
        '/api/v1/evaluations/templates/unarchive/batch',
        json={'template_ids': [other_template.id]},
    )
    assert response.status_code == status.HTTP_200_OK
    body = response.json()
    assert body['unarchived'] == []
    assert any(
        item['id'] == other_template.id and item['reason'] == 'Template not found.'
        for item in body['failed']
    )


@pytest.mark.asyncio
async def test_batch_export_enforces_limit(
    api_client: AsyncClient, admin_context: AdminContext, monkeypatch
) -> None:
    await login_admin(api_client, admin_context)
    # Lower the limit to keep the test fast.
    from app.services.evaluations import templates as templates_module

    monkeypatch.setattr(templates_module, 'BATCH_LIMIT', 1)
    first = await api_client.post('/api/v1/evaluations/templates', json=build_template_payload())
    second = await api_client.post(
        '/api/v1/evaluations/templates', json=build_template_payload(name='Second')
    )
    assert first.status_code == status.HTTP_201_CREATED
    assert second.status_code == status.HTTP_201_CREATED

    response = await api_client.post(
        '/api/v1/evaluations/templates/export/batch',
        json={'template_ids': [1, 2], 'format': 'csv'},
    )
    assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT


password_helper = PasswordHelper()


async def _create_non_admin_user(
    *,
    db_session: AsyncSession,
    university,
    roles: dict[RoleName, Any],
) -> tuple[User, str]:
    password = 'NonAdminPass!2'
    user = User(
        university_id=university.id,
        school_id='S-NONADMIN',
        first_name='Nina',
        last_name='Evaluator',
        username='nina.evaluator',
        email='nina.evaluator@example.edu',
        hashed_password=password_helper.hash(password),
        status=UserStatus.ACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    db_session.add(user)
    await db_session.flush()
    await db_session.refresh(user)
    db_session.add(UserRole(user_id=user.id, role_id=roles[RoleName.FACULTY].id))
    await db_session.commit()
    await db_session.refresh(user)
    return user, password


async def _login_user(api_client: AsyncClient, *, email: str, password: str) -> None:
    response = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': email, 'password': password},
    )
    assert response.status_code == status.HTTP_200_OK
