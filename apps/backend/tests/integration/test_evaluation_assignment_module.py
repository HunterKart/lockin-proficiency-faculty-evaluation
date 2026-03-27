from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

import app.api.v1.endpoints.evaluations_periods as evaluation_periods_endpoint
import pytest
from app.core.config import get_settings
from app.core.timezone import now
from app.jobs.evaluations import run_activation_job, run_end_job
from app.models.academic import (
    Enrollment,
    Modality,
    ModalityName,
    SchoolTerm,
    SchoolYear,
    Subject,
    SubjectOffering,
    SubjectType,
    TermSemester,
)
from app.models.department import Department
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationTask,
    EvaluationTemplate,
    IntendedEvaluator,
    PeriodState,
    TemplateStatus,
)
from app.models.role import RoleName
from app.models.university import University
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from fastapi import status
from fastapi_users.password import PasswordHelper
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

pytestmark = pytest.mark.anyio('asyncio')

password_helper = PasswordHelper()
ADMIN_PIN = '123456'
ARCHIVE_ASSIGNMENT_CONFIRMATION_PHRASE = 'Archive Assignment'
ASSIGNMENT_BATCH_CONFIRMATION_PHRASE = 'SCHEDULE MULTIPLE'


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


@dataclass(slots=True)
class AssignmentLifecycleRoster:
    department_id: int
    department_head_id: int
    faculty_id: int
    faculty_without_role_id: int
    faculty_without_department_id: int
    matched_student_id: int
    matched_subject_ids: tuple[int, int]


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
    reference = now()
    first_start = reference.replace(
        month=6,
        day=18,
        hour=9,
        minute=15,
        second=0,
        microsecond=0,
    )
    first_end = first_start + timedelta(days=settings.evaluation_min_window_days + 2)
    second_start = reference.replace(
        year=reference.year + 1,
        month=3,
        day=12,
        hour=8,
        minute=0,
        second=0,
        microsecond=0,
    )
    second_end = second_start + timedelta(days=settings.evaluation_min_window_days + 3)
    payload: dict[str, Any] = {
        'start_school_year_id': workflow.default_school_year_id,
        'academic_year_count': 3,
        'modality_id': workflow.default_modality_id,
        'shared_template_id': workflow.template_ids.shared,
        'notification_enabled': settings.evaluation_default_notification_enabled,
        'slots': [
            {
                'semester': '1st Semester',
                'assessment_period': 'midterm',
                'start_at': first_start.isoformat(),
                'end_at': first_end.isoformat(),
            },
            {
                'semester': '2nd Semester',
                'assessment_period': 'final',
                'start_at': second_start.isoformat(),
                'end_at': second_end.isoformat(),
            },
        ],
        'confirmation_phrase': ASSIGNMENT_BATCH_CONFIRMATION_PHRASE,
    }
    payload.update(overrides)
    return payload


async def lookup_term_id(
    db_session: AsyncSession,
    *,
    school_year_id: int,
    semester: TermSemester,
) -> int:
    term_id = await db_session.scalar(
        select(SchoolTerm.id).where(
            SchoolTerm.school_year_id == school_year_id,
            SchoolTerm.semester == semester,
        )
    )
    assert term_id is not None
    return int(term_id)


async def _assign_roles(
    db_session: AsyncSession,
    *,
    user_id: int,
    roles: dict[RoleName, object],
    role_names: tuple[RoleName, ...],
) -> None:
    for role_name in role_names:
        db_session.add(UserRole(user_id=user_id, role_id=roles[role_name].id))
    await db_session.flush()


async def seed_assignment_lifecycle_roster(
    db_session: AsyncSession,
    *,
    workflow: AssignmentWorkflowContext,
    roles: dict[RoleName, object],
    user_factory,
) -> AssignmentLifecycleRoster:
    department = Department(
        university_id=workflow.university.id,
        name='Assignment Lifecycle Department',
        short_name='ALD',
    )
    db_session.add(department)
    await db_session.flush()

    faculty = await user_factory(university=workflow.university, username='phase7a.faculty')
    faculty.department_id = department.id
    await _assign_roles(
        db_session,
        user_id=faculty.id,
        roles=roles,
        role_names=(RoleName.FACULTY,),
    )

    department_head = await user_factory(
        university=workflow.university,
        username='phase7a.department_head',
    )
    department_head.department_id = department.id
    await _assign_roles(
        db_session,
        user_id=department_head.id,
        roles=roles,
        role_names=(RoleName.DEPARTMENT_HEAD, RoleName.FACULTY),
    )

    faculty_without_role = await user_factory(
        university=workflow.university,
        username='phase7a.nonfaculty',
    )
    faculty_without_role.department_id = department.id

    faculty_without_department = await user_factory(
        university=workflow.university,
        username='phase7a.null_department_faculty',
    )
    await _assign_roles(
        db_session,
        user_id=faculty_without_department.id,
        roles=roles,
        role_names=(RoleName.FACULTY,),
    )

    matched_student = await user_factory(
        university=workflow.university,
        username='phase7a.student',
    )
    await _assign_roles(
        db_session,
        user_id=matched_student.id,
        roles=roles,
        role_names=(RoleName.STUDENT,),
    )

    student_without_role = await user_factory(
        university=workflow.university,
        username='phase7a.nonstudent',
    )

    first_subject = Subject(
        university_id=workflow.university.id,
        department_id=department.id,
        edp_code='SUBJ-701',
        subject_name_abbreviated='ALC1',
        subject_full_name='Assignment Lifecycle Subject 1',
        subject_type=SubjectType.STANDARD,
    )
    second_subject = Subject(
        university_id=workflow.university.id,
        department_id=department.id,
        edp_code='SUBJ-702',
        subject_name_abbreviated='ALC2',
        subject_full_name='Assignment Lifecycle Subject 2',
        subject_type=SubjectType.LAB,
    )
    third_subject = Subject(
        university_id=workflow.university.id,
        department_id=department.id,
        edp_code='SUBJ-703',
        subject_name_abbreviated='ALC3',
        subject_full_name='Assignment Lifecycle Excluded Subject',
        subject_type=SubjectType.STANDARD,
    )
    db_session.add_all([first_subject, second_subject, third_subject])
    await db_session.flush()

    offerings = [
        SubjectOffering(
            university_id=workflow.university.id,
            subject_id=first_subject.id,
            faculty_id=faculty.id,
            school_term_id=workflow.default_term_id,
            modality_id=workflow.default_modality_id,
        ),
        SubjectOffering(
            university_id=workflow.university.id,
            subject_id=first_subject.id,
            faculty_id=faculty.id,
            school_term_id=workflow.default_term_id,
            modality_id=workflow.default_modality_id,
        ),
        SubjectOffering(
            university_id=workflow.university.id,
            subject_id=second_subject.id,
            faculty_id=faculty.id,
            school_term_id=workflow.default_term_id,
            modality_id=workflow.default_modality_id,
        ),
        SubjectOffering(
            university_id=workflow.university.id,
            subject_id=third_subject.id,
            faculty_id=faculty_without_role.id,
            school_term_id=workflow.default_term_id,
            modality_id=workflow.default_modality_id,
        ),
    ]
    db_session.add_all(offerings)
    await db_session.flush()

    db_session.add_all(
        [
            Enrollment(
                university_id=workflow.university.id,
                student_id=matched_student.id,
                subject_offering_id=offerings[0].id,
            ),
            Enrollment(
                university_id=workflow.university.id,
                student_id=matched_student.id,
                subject_offering_id=offerings[1].id,
            ),
            Enrollment(
                university_id=workflow.university.id,
                student_id=matched_student.id,
                subject_offering_id=offerings[2].id,
            ),
            Enrollment(
                university_id=workflow.university.id,
                student_id=matched_student.id,
                subject_offering_id=offerings[3].id,
            ),
            Enrollment(
                university_id=workflow.university.id,
                student_id=student_without_role.id,
                subject_offering_id=offerings[0].id,
            ),
        ]
    )
    await db_session.commit()

    return AssignmentLifecycleRoster(
        department_id=department.id,
        department_head_id=department_head.id,
        faculty_id=faculty.id,
        faculty_without_role_id=faculty_without_role.id,
        faculty_without_department_id=faculty_without_department.id,
        matched_student_id=matched_student.id,
        matched_subject_ids=(first_subject.id, second_subject.id),
    )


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

    tenant_slices: dict[tuple[int, TermSemester], tuple[int, int]] = {}
    for year_start, year_end in ((2024, 2025), (2025, 2026), (2026, 2027)):
        school_year = SchoolYear(
            university_id=university.id,
            year_start=year_start,
            year_end=year_end,
            is_active=True,
            version=1,
        )
        db_session.add(school_year)
        await db_session.flush()
        for semester in TermSemester:
            term = SchoolTerm(
                school_year_id=school_year.id,
                university_id=university.id,
                semester=semester,
            )
            db_session.add(term)
            await db_session.flush()
            tenant_slices[(year_start, semester)] = (school_year.id, term.id)

    default_school_year_id, default_term_id = tenant_slices[(2026, TermSemester.FIRST)]
    default_modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE)
    )
    assert default_modality_id is not None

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
        default_school_year_id=default_school_year_id,
        default_term_id=default_term_id,
        default_modality_id=int(default_modality_id),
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
    assert body['action_lock_minutes'] == 30
    assert body['default_start_time'] == '06:00'
    assert body['default_end_time'] == '23:59'
    assert body['min_end_offset_days'] == 3
    assert body['default_notification_enabled'] is True
    assert body['server_now']
    assert body['planner_occupancy'] == {
        'occupied_slots': [],
        'occupied_windows': [],
    }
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

    recurring_payload = build_assignment_batch_payload(evaluation_assignment_workflow)
    assert recurring_payload['confirmation_phrase'] == ASSIGNMENT_BATCH_CONFIRMATION_PHRASE
    assert (
        recurring_payload['shared_template_id']
        == evaluation_assignment_workflow.template_ids.shared
    )
    assert [slot['assessment_period'] for slot in recurring_payload['slots']] == [
        'midterm',
        'final',
    ]
    first_window, second_window = recurring_payload['slots']
    first_window_start = datetime.fromisoformat(first_window['start_at'])
    first_window_end = datetime.fromisoformat(first_window['end_at'])
    second_window_start = datetime.fromisoformat(second_window['start_at'])
    second_window_end = datetime.fromisoformat(second_window['end_at'])
    assert first_window_end - first_window_start == timedelta(
        days=get_settings().evaluation_min_window_days + 2
    )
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


@pytest.mark.asyncio
async def test_assignment_detail_replace_archive_and_restore_flow(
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

    create_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json=build_assignment_create_payload(evaluation_assignment_workflow),
    )
    assert create_response.status_code == status.HTTP_201_CREATED
    created = create_response.json()
    assignment_id = created['id']

    detail_response = await api_client.get(f'/api/v1/evaluations/periods/{assignment_id}')
    assert detail_response.status_code == status.HTTP_200_OK
    detail = detail_response.json()
    assert detail['id'] == assignment_id
    assert detail['state'] == 'scheduled'
    assert detail['can_edit'] is True
    assert detail['can_archive'] is True
    assert detail['can_restore'] is False
    assert detail['audit_events'][0]['action'] == 'EVALUATION_ASSIGNMENT_CREATED'

    replacement_start = now() + timedelta(days=20)
    replacement_end = replacement_start + timedelta(days=6)
    replace_response = await api_client.put(
        f'/api/v1/evaluations/periods/{assignment_id}',
        json={
            'version': created['version'],
            'school_year_id': evaluation_assignment_workflow.default_school_year_id,
            'term_id': evaluation_assignment_workflow.default_term_id,
            'modality_id': evaluation_assignment_workflow.default_modality_id,
            'assessment_period': 'final',
            'start_at': replacement_start.isoformat(),
            'end_at': replacement_end.isoformat(),
            'template_setup': {
                'mode': 'shared',
                'shared_template_id': evaluation_assignment_workflow.template_ids.shared,
            },
            'notification_enabled': False,
        },
    )
    assert replace_response.status_code == status.HTTP_200_OK
    replaced = replace_response.json()
    assert replaced['state'] == 'scheduled'
    assert replaced['assessment_period'] == 'final'
    assert replaced['notification_enabled'] is False
    assert replaced['version'] == 2
    assert replaced['start_at'].endswith('+08:00')
    assert replaced['end_at'].endswith('+08:00')
    assert replaced['template_setup']['mode'] == 'shared'
    assert (
        replaced['template_setup']['shared_template']['template_id']
        == evaluation_assignment_workflow.template_ids.shared
    )
    assert replaced['audit_events'][0]['action'] == 'EVALUATION_ASSIGNMENT_UPDATED'

    invalid_archive_response = await api_client.post(
        f'/api/v1/evaluations/periods/{assignment_id}/archive',
        json={
            'version': replaced['version'],
            'confirmation_phrase': 'Archive evaluation assignment',
        },
    )
    assert invalid_archive_response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    assert (
        invalid_archive_response.json()['error']['code']
        == 'ASSIGNMENT_ARCHIVE_CONFIRMATION_INVALID'
    )

    archived_response = await api_client.post(
        f'/api/v1/evaluations/periods/{assignment_id}/archive',
        json={
            'version': replaced['version'],
            'confirmation_phrase': ARCHIVE_ASSIGNMENT_CONFIRMATION_PHRASE,
        },
    )
    assert archived_response.status_code == status.HTTP_200_OK
    archived = archived_response.json()
    assert archived['state'] == 'archived'
    assert archived['version'] == 3
    assert archived['can_edit'] is False
    assert archived['can_archive'] is False
    assert archived['can_restore'] is True
    assert archived['audit_events'][0]['action'] == 'EVALUATION_ASSIGNMENT_ARCHIVED'

    restored_response = await api_client.post(
        f'/api/v1/evaluations/periods/{assignment_id}/restore',
        json={'version': archived['version']},
    )
    assert restored_response.status_code == status.HTTP_200_OK
    restored = restored_response.json()
    assert restored['state'] == 'scheduled'
    assert restored['version'] == 4
    assert restored['can_edit'] is True
    assert restored['can_archive'] is True
    assert restored['can_restore'] is False
    assert restored['audit_events'][0]['action'] == 'EVALUATION_ASSIGNMENT_RESTORED'


@pytest.mark.asyncio
async def test_assignment_batch_create_generates_future_school_years_and_assignments(
    api_client: AsyncClient,
    db_session: AsyncSession,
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

    payload = build_assignment_batch_payload(evaluation_assignment_workflow)

    create_response = await api_client.post('/api/v1/evaluations/periods/batch', json=payload)
    assert create_response.status_code == status.HTTP_201_CREATED
    body = create_response.json()
    assert len(body['data']) == 8
    assert body['data'][0]['semester'] == '2nd Semester'
    assert body['data'][0]['assessment_period'] == 'final'
    assert body['data'][-1]['semester'] == '1st Semester'
    assert body['data'][-1]['assessment_period'] == 'midterm'
    school_year_starts = [
        int(item['school_year_label'].removeprefix('AY ').split(' - ')[0]) for item in body['data']
    ]
    assert school_year_starts == sorted(school_year_starts, reverse=True)
    assert body['data'][0]['school_year_label'] != body['data'][-1]['school_year_label']
    assert all(
        item['template_setup']['shared_template']['template_id']
        == evaluation_assignment_workflow.template_ids.shared
        for item in body['data']
    )

    created_period_count = await db_session.scalar(
        select(func.count(EvaluationPeriod.id)).where(
            EvaluationPeriod.university_id == evaluation_assignment_workflow.university.id
        )
    )
    assert created_period_count == 8

    school_year_count = await db_session.scalar(
        select(func.count(SchoolYear.id)).where(
            SchoolYear.university_id == evaluation_assignment_workflow.university.id
        )
    )
    assert school_year_count == 6


@pytest.mark.asyncio
async def test_assignment_batch_create_blocks_overlaps_without_partial_writes(
    api_client: AsyncClient,
    db_session: AsyncSession,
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

    existing_start = now() + timedelta(days=30)
    existing_end = existing_start + timedelta(days=6)
    create_existing = await api_client.post(
        '/api/v1/evaluations/periods',
        json=build_assignment_create_payload(
            evaluation_assignment_workflow,
            assessment_period='midterm',
            start_at=existing_start,
            end_at=existing_end,
        ),
    )
    assert create_existing.status_code == status.HTTP_201_CREATED

    payload = build_assignment_batch_payload(
        evaluation_assignment_workflow,
        slots=[
            {
                'semester': '1st Semester',
                'assessment_period': 'final',
                'start_at': (existing_end - timedelta(hours=1)).isoformat(),
                'end_at': (existing_end + timedelta(days=5)).isoformat(),
            },
            {
                'semester': '2nd Semester',
                'assessment_period': 'final',
                'start_at': now()
                .replace(year=now().year + 1, month=3, day=12, hour=8, minute=0, second=0)
                .isoformat(),
                'end_at': now()
                .replace(year=now().year + 1, month=3, day=17, hour=17, minute=0, second=0)
                .isoformat(),
            },
        ],
    )

    create_response = await api_client.post('/api/v1/evaluations/periods/batch', json=payload)
    assert create_response.status_code == status.HTTP_409_CONFLICT
    body = create_response.json()
    assert body['error']['code'] == 'ASSIGNMENT_WINDOW_OVERLAP'
    assert body['requestId']
    assert body['error']['meta']['conflicting_period_id']

    created_period_count = await db_session.scalar(
        select(func.count(EvaluationPeriod.id)).where(
            EvaluationPeriod.university_id == evaluation_assignment_workflow.university.id
        )
    )
    assert created_period_count == 1


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ('semester', 'term_semester', 'invalid_year_attr', 'expected_year_attr', 'month', 'day'),
    [
        ('1st Semester', TermSemester.FIRST, 'year_end', 'year_start', 1, 10),
        ('2nd Semester', TermSemester.SECOND, 'year_start', 'year_end', 12, 10),
        ('Summer', TermSemester.SUMMER, 'year_start', 'year_end', 12, 18),
    ],
)
async def test_assignment_create_rejects_term_dates_outside_anchor_year(
    api_client: AsyncClient,
    db_session: AsyncSession,
    evaluation_assignment_workflow: AssignmentWorkflowContext,
    semester: str,
    term_semester: TermSemester,
    invalid_year_attr: str,
    expected_year_attr: str,
    month: int,
    day: int,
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

    school_year = await db_session.get(
        SchoolYear, evaluation_assignment_workflow.default_school_year_id
    )
    assert school_year is not None
    term_id = await lookup_term_id(
        db_session,
        school_year_id=school_year.id,
        semester=term_semester,
    )
    invalid_year = getattr(school_year, invalid_year_attr)
    expected_year = getattr(school_year, expected_year_attr)
    start_at = now().replace(
        year=invalid_year,
        month=month,
        day=day,
        hour=9,
        minute=0,
        second=0,
        microsecond=0,
    )
    end_at = start_at + timedelta(days=get_settings().evaluation_min_window_days + 1)

    create_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json=build_assignment_create_payload(
            evaluation_assignment_workflow,
            school_year_id=school_year.id,
            term_id=term_id,
            start_at=start_at,
            end_at=end_at,
        ),
    )
    assert create_response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    body = create_response.json()
    assert body['error']['code'] == 'ASSIGNMENT_TERM_YEAR_MISMATCH'
    assert str(expected_year) in body['error']['message']
    assert semester in body['error']['message']

    created_period_count = await db_session.scalar(
        select(func.count(EvaluationPeriod.id)).where(
            EvaluationPeriod.university_id == evaluation_assignment_workflow.university.id
        )
    )
    assert created_period_count == 0


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ('semester', 'assessment_period', 'invalid_year_attr', 'expected_year_attr', 'month', 'day'),
    [
        ('1st Semester', 'midterm', 'year_end', 'year_start', 1, 10),
        ('2nd Semester', 'final', 'year_start', 'year_end', 12, 10),
        ('Summer', 'midterm', 'year_start', 'year_end', 12, 18),
    ],
)
async def test_assignment_batch_create_rejects_slot_dates_outside_anchor_year(
    api_client: AsyncClient,
    db_session: AsyncSession,
    evaluation_assignment_workflow: AssignmentWorkflowContext,
    semester: str,
    assessment_period: str,
    invalid_year_attr: str,
    expected_year_attr: str,
    month: int,
    day: int,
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

    school_year = await db_session.get(
        SchoolYear, evaluation_assignment_workflow.default_school_year_id
    )
    assert school_year is not None
    invalid_year = getattr(school_year, invalid_year_attr)
    expected_year = getattr(school_year, expected_year_attr)
    invalid_start_at = now().replace(
        year=invalid_year,
        month=month,
        day=day,
        hour=9,
        minute=0,
        second=0,
        microsecond=0,
    )
    invalid_end_at = invalid_start_at + timedelta(
        days=get_settings().evaluation_min_window_days + 1
    )

    payload = build_assignment_batch_payload(
        evaluation_assignment_workflow,
        slots=[
            {
                'semester': semester,
                'assessment_period': assessment_period,
                'start_at': invalid_start_at.isoformat(),
                'end_at': invalid_end_at.isoformat(),
            },
            {
                'semester': '2nd Semester',
                'assessment_period': 'final',
                'start_at': now()
                .replace(year=school_year.year_end, month=3, day=12, hour=8, minute=0, second=0)
                .isoformat(),
                'end_at': now()
                .replace(year=school_year.year_end, month=3, day=17, hour=17, minute=0, second=0)
                .isoformat(),
            }
            if semester != '2nd Semester'
            else {
                'semester': '1st Semester',
                'assessment_period': 'midterm',
                'start_at': now()
                .replace(
                    year=school_year.year_start,
                    month=6,
                    day=18,
                    hour=9,
                    minute=15,
                    second=0,
                )
                .isoformat(),
                'end_at': now()
                .replace(
                    year=school_year.year_start,
                    month=6,
                    day=23,
                    hour=18,
                    minute=45,
                    second=0,
                )
                .isoformat(),
            },
        ],
    )

    create_response = await api_client.post('/api/v1/evaluations/periods/batch', json=payload)
    assert create_response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    body = create_response.json()
    assert body['error']['code'] == 'ASSIGNMENT_BATCH_SLOT_YEAR_MISMATCH'
    assert str(expected_year) in body['error']['message']
    assert semester in body['error']['message']

    created_period_count = await db_session.scalar(
        select(func.count(EvaluationPeriod.id)).where(
            EvaluationPeriod.university_id == evaluation_assignment_workflow.university.id
        )
    )
    assert created_period_count == 0


@pytest.mark.asyncio
async def test_assignment_replace_detects_stale_writes_and_restore_blocks_downstream_activity(
    api_client: AsyncClient,
    db_session: AsyncSession,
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

    create_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json=build_assignment_create_payload(evaluation_assignment_workflow),
    )
    assert create_response.status_code == status.HTTP_201_CREATED
    created = create_response.json()
    assignment_id = created['id']

    first_replace = await api_client.put(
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
                'mode': 'separate',
                'student_template_id': evaluation_assignment_workflow.template_ids.student,
                'department_head_template_id': (
                    evaluation_assignment_workflow.template_ids.department_head
                ),
            },
            'notification_enabled': False,
        },
    )
    assert first_replace.status_code == status.HTTP_200_OK
    replaced = first_replace.json()

    stale_replace = await api_client.put(
        f'/api/v1/evaluations/periods/{assignment_id}',
        json={
            'version': created['version'],
            'school_year_id': evaluation_assignment_workflow.default_school_year_id,
            'term_id': evaluation_assignment_workflow.default_term_id,
            'modality_id': evaluation_assignment_workflow.default_modality_id,
            'assessment_period': 'final',
            'start_at': created['start_at'],
            'end_at': created['end_at'],
            'template_setup': {
                'mode': 'shared',
                'shared_template_id': evaluation_assignment_workflow.template_ids.shared,
            },
            'notification_enabled': True,
        },
    )
    assert stale_replace.status_code == status.HTTP_409_CONFLICT
    stale_replace_body = stale_replace.json()
    assert stale_replace_body['error']['code'] == 'ASSIGNMENT_VERSION_CONFLICT'
    assert stale_replace_body['error']['meta']['current_version'] == replaced['version']
    assert stale_replace_body['requestId']

    archive_response = await api_client.post(
        f'/api/v1/evaluations/periods/{assignment_id}/archive',
        json={
            'version': replaced['version'],
            'confirmation_phrase': ARCHIVE_ASSIGNMENT_CONFIRMATION_PHRASE,
        },
    )
    assert archive_response.status_code == status.HTTP_200_OK
    archived = archive_response.json()

    binding = await db_session.scalar(
        select(EvaluationPeriodTemplate).where(
            EvaluationPeriodTemplate.period_id == assignment_id,
            EvaluationPeriodTemplate.evaluator_role == IntendedEvaluator.STUDENT,
        )
    )
    assert binding is not None
    db_session.add(
        EvaluationTask(
            period_id=assignment_id,
            template_id=binding.template_id,
            template_version_id=binding.template_version_id,
            evaluator_id=evaluation_assignment_workflow.admin_user.id,
            evaluator_role=IntendedEvaluator.STUDENT,
            faculty_id=evaluation_assignment_workflow.admin_user.id,
            subject_id=None,
            due_at=now() + timedelta(days=30),
        )
    )
    await db_session.commit()

    archived_detail_response = await api_client.get(f'/api/v1/evaluations/periods/{assignment_id}')
    assert archived_detail_response.status_code == status.HTTP_200_OK
    archived_detail = archived_detail_response.json()
    assert archived_detail['state'] == 'archived'
    assert archived_detail['can_restore'] is False

    restore_response = await api_client.post(
        f'/api/v1/evaluations/periods/{assignment_id}/restore',
        json={'version': archived['version']},
    )
    assert restore_response.status_code == status.HTTP_409_CONFLICT
    restore_body = restore_response.json()
    assert restore_body['error']['code'] == 'ASSIGNMENT_RESTORE_BLOCKED'
    assert restore_body['error']['meta'] == {'has_tasks': True, 'has_submissions': False}
    assert restore_body['requestId']


@pytest.mark.asyncio
async def test_active_and_ended_assignments_stay_viewable_but_read_only(
    api_client: AsyncClient,
    db_session: AsyncSession,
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

    create_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json=build_assignment_create_payload(evaluation_assignment_workflow),
    )
    assert create_response.status_code == status.HTTP_201_CREATED
    created = create_response.json()
    assignment_id = created['id']

    active_period = await db_session.get(EvaluationPeriod, assignment_id)
    assert active_period is not None
    active_period.state = PeriodState.ACTIVE
    active_period.start_at = now() - timedelta(days=1)
    active_period.end_at = now() + timedelta(days=1)
    await db_session.commit()

    active_detail_response = await api_client.get(f'/api/v1/evaluations/periods/{assignment_id}')
    assert active_detail_response.status_code == status.HTTP_200_OK
    active_detail = active_detail_response.json()
    assert active_detail['state'] == 'active'
    assert active_detail['can_edit'] is False
    assert active_detail['can_archive'] is False
    assert active_detail['can_restore'] is False

    active_replace = await api_client.put(
        f'/api/v1/evaluations/periods/{assignment_id}',
        json={
            'version': active_detail['version'],
            'school_year_id': evaluation_assignment_workflow.default_school_year_id,
            'term_id': evaluation_assignment_workflow.default_term_id,
            'modality_id': evaluation_assignment_workflow.default_modality_id,
            'assessment_period': active_detail['assessment_period'],
            'start_at': active_detail['start_at'],
            'end_at': active_detail['end_at'],
            'template_setup': {
                'mode': 'separate',
                'student_template_id': evaluation_assignment_workflow.template_ids.student,
                'department_head_template_id': (
                    evaluation_assignment_workflow.template_ids.department_head
                ),
            },
            'notification_enabled': active_detail['notification_enabled'],
        },
    )
    assert active_replace.status_code == status.HTTP_409_CONFLICT
    assert active_replace.json()['error']['code'] == 'ASSIGNMENT_UPDATE_BLOCKED'

    active_archive = await api_client.post(
        f'/api/v1/evaluations/periods/{assignment_id}/archive',
        json={
            'version': active_detail['version'],
            'confirmation_phrase': ARCHIVE_ASSIGNMENT_CONFIRMATION_PHRASE,
        },
    )
    assert active_archive.status_code == status.HTTP_409_CONFLICT
    assert active_archive.json()['error']['code'] == 'ASSIGNMENT_ARCHIVE_BLOCKED'

    active_period = await db_session.get(EvaluationPeriod, assignment_id)
    assert active_period is not None
    active_period.state = PeriodState.ENDED
    active_period.start_at = now() - timedelta(days=10)
    active_period.end_at = now() - timedelta(days=1)
    await db_session.commit()

    ended_detail_response = await api_client.get(f'/api/v1/evaluations/periods/{assignment_id}')
    assert ended_detail_response.status_code == status.HTTP_200_OK
    ended_detail = ended_detail_response.json()
    assert ended_detail['state'] == 'ended'
    assert ended_detail['can_edit'] is False
    assert ended_detail['can_archive'] is False
    assert ended_detail['can_restore'] is False


@pytest.mark.asyncio
async def test_assignment_write_flows_reconcile_lifecycle_jobs(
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

    scheduled_calls: list[tuple[int, str]] = []
    canceled_calls: list[int] = []

    def _fake_schedule(*, period: EvaluationPeriod, request_id: str | None = None):
        scheduled_calls.append((period.id, period.state.value))
        return None

    def _fake_cancel(*, period_id: int):
        canceled_calls.append(period_id)
        return None

    monkeypatch.setattr(
        evaluation_periods_endpoint,
        'ensure_period_lifecycle_jobs',
        _fake_schedule,
    )
    monkeypatch.setattr(
        evaluation_periods_endpoint,
        'cancel_period_lifecycle_jobs',
        _fake_cancel,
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
    assert scheduled_calls == [(assignment_id, 'scheduled')]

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
    updated = update_response.json()
    assert scheduled_calls[-1] == (assignment_id, 'scheduled')
    assert len(scheduled_calls) == 2

    archive_response = await api_client.post(
        f'/api/v1/evaluations/periods/{assignment_id}/archive',
        json={
            'version': updated['version'],
            'confirmation_phrase': ARCHIVE_ASSIGNMENT_CONFIRMATION_PHRASE,
        },
    )
    assert archive_response.status_code == status.HTTP_200_OK
    assert canceled_calls == [assignment_id]

    archived = archive_response.json()
    restore_response = await api_client.post(
        f'/api/v1/evaluations/periods/{assignment_id}/restore',
        json={'version': archived['version']},
    )
    assert restore_response.status_code == status.HTTP_200_OK
    assert scheduled_calls[-1] == (assignment_id, 'scheduled')
    assert len(scheduled_calls) == 3

    batch_response = await api_client.post(
        '/api/v1/evaluations/periods/batch',
        json=build_assignment_batch_payload(
            evaluation_assignment_workflow,
            start_school_year_id=evaluation_assignment_workflow.default_school_year_id,
        ),
    )
    assert batch_response.status_code == status.HTTP_201_CREATED
    batch_body = batch_response.json()
    assert len(batch_body['data']) == 8
    assert len(scheduled_calls) == 11
    assert all(state == 'scheduled' for _, state in scheduled_calls)


@pytest.mark.asyncio
async def test_assignment_activation_materializes_tasks_and_end_job_is_replay_safe(
    api_client: AsyncClient,
    db_session: AsyncSession,
    evaluation_assignment_workflow: AssignmentWorkflowContext,
    roles: dict[RoleName, object],
    user_factory,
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
    start_at = now() + timedelta(days=2)
    end_at = start_at + timedelta(days=6)

    create_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json=build_assignment_create_payload(
            evaluation_assignment_workflow,
            start_at=start_at,
            end_at=end_at,
        ),
    )
    assert create_response.status_code == status.HTTP_201_CREATED
    created = create_response.json()
    assignment_id = created['id']

    pre_activation_task_count = await db_session.scalar(
        select(func.count(EvaluationTask.id)).where(EvaluationTask.period_id == assignment_id)
    )
    assert pre_activation_task_count == 0

    student_template = await db_session.get(
        EvaluationTemplate,
        evaluation_assignment_workflow.template_ids.student,
    )
    department_head_template = await db_session.get(
        EvaluationTemplate,
        evaluation_assignment_workflow.template_ids.department_head,
    )
    assert student_template is not None
    assert department_head_template is not None
    assert student_template.status is TemplateStatus.ASSIGNED
    assert department_head_template.status is TemplateStatus.ASSIGNED

    activation_result = await run_activation_job(
        session=db_session,
        period_id=assignment_id,
        reference_time=start_at + timedelta(minutes=5),
    )
    assert activation_result.action == 'activated'
    assert activation_result.created_student_task_count == 2
    assert activation_result.created_department_head_task_count == 1

    activated_period = await db_session.get(EvaluationPeriod, assignment_id)
    assert activated_period is not None
    assert activated_period.state is PeriodState.ACTIVE

    tasks = (
        (
            await db_session.execute(
                select(EvaluationTask)
                .where(EvaluationTask.period_id == assignment_id)
                .order_by(
                    EvaluationTask.evaluator_role,
                    EvaluationTask.evaluator_id,
                    EvaluationTask.faculty_id,
                    EvaluationTask.subject_id,
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(tasks) == 3

    student_tasks = [task for task in tasks if task.evaluator_role is IntendedEvaluator.STUDENT]
    department_head_tasks = [
        task for task in tasks if task.evaluator_role is IntendedEvaluator.DEPARTMENT_HEAD
    ]
    assert {task.evaluator_id for task in student_tasks} == {roster.matched_student_id}
    assert {task.faculty_id for task in student_tasks} == {roster.faculty_id}
    assert {task.subject_id for task in student_tasks} == set(roster.matched_subject_ids)
    assert all(task.subject_id is not None for task in student_tasks)
    assert {task.evaluator_id for task in department_head_tasks} == {roster.department_head_id}
    assert {task.faculty_id for task in department_head_tasks} == {roster.faculty_id}
    assert all(task.subject_id is None for task in department_head_tasks)
    assert all(task.faculty_id != roster.faculty_without_role_id for task in tasks)
    assert all(task.faculty_id != roster.faculty_without_department_id for task in tasks)
    assert all(task.evaluator_id != task.faculty_id for task in department_head_tasks)

    replay_activation_result = await run_activation_job(
        session=db_session,
        period_id=assignment_id,
        reference_time=start_at + timedelta(minutes=10),
    )
    assert replay_activation_result.action == 'noop'
    replay_task_count = await db_session.scalar(
        select(func.count(EvaluationTask.id)).where(EvaluationTask.period_id == assignment_id)
    )
    assert replay_task_count == 3

    end_result = await run_end_job(
        session=db_session,
        period_id=assignment_id,
        reference_time=end_at + timedelta(minutes=10),
    )
    assert end_result.action == 'ended'

    ended_period = await db_session.get(EvaluationPeriod, assignment_id)
    assert ended_period is not None
    assert ended_period.state is PeriodState.ENDED

    await db_session.refresh(student_template)
    await db_session.refresh(department_head_template)
    assert student_template.status is TemplateStatus.ACTIVE
    assert department_head_template.status is TemplateStatus.ACTIVE

    replay_end_result = await run_end_job(
        session=db_session,
        period_id=assignment_id,
        reference_time=end_at + timedelta(minutes=20),
    )
    assert replay_end_result.action == 'noop'


@pytest.mark.asyncio
async def test_assignment_restore_stays_blocked_after_activation_created_tasks_exist(
    api_client: AsyncClient,
    db_session: AsyncSession,
    evaluation_assignment_workflow: AssignmentWorkflowContext,
    roles: dict[RoleName, object],
    user_factory,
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

    await seed_assignment_lifecycle_roster(
        db_session,
        workflow=evaluation_assignment_workflow,
        roles=roles,
        user_factory=user_factory,
    )
    start_at = now() + timedelta(days=2)
    end_at = start_at + timedelta(days=6)
    create_response = await api_client.post(
        '/api/v1/evaluations/periods',
        json=build_assignment_create_payload(
            evaluation_assignment_workflow,
            start_at=start_at,
            end_at=end_at,
        ),
    )
    assert create_response.status_code == status.HTTP_201_CREATED
    created = create_response.json()
    assignment_id = created['id']

    activation_result = await run_activation_job(
        session=db_session,
        period_id=assignment_id,
        reference_time=start_at + timedelta(minutes=5),
    )
    assert activation_result.total_created_task_count == 3

    archived_period = await db_session.get(EvaluationPeriod, assignment_id)
    assert archived_period is not None
    archived_period.state = PeriodState.ARCHIVED
    archived_period.version += 1
    await db_session.commit()

    restore_response = await api_client.post(
        f'/api/v1/evaluations/periods/{assignment_id}/restore',
        json={'version': archived_period.version},
    )
    assert restore_response.status_code == status.HTTP_409_CONFLICT
    restore_body = restore_response.json()
    assert restore_body['error']['code'] == 'ASSIGNMENT_RESTORE_BLOCKED'
    assert restore_body['error']['meta'] == {'has_tasks': True, 'has_submissions': False}


@pytest.mark.asyncio
async def test_assignment_end_and_template_swap_release_locks_only_after_final_reference_is_gone(
    api_client: AsyncClient,
    db_session: AsyncSession,
    evaluation_assignment_workflow: AssignmentWorkflowContext,
    evaluation_template_factory,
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

    first_start = now() + timedelta(days=2)
    first_end = first_start + timedelta(days=6)
    first_create = await api_client.post(
        '/api/v1/evaluations/periods',
        json=build_assignment_create_payload(
            evaluation_assignment_workflow,
            assessment_period='midterm',
            start_at=first_start,
            end_at=first_end,
        ),
    )
    assert first_create.status_code == status.HTTP_201_CREATED
    first_assignment = first_create.json()

    second_start = first_end + timedelta(hours=1)
    second_end = second_start + timedelta(days=6)
    second_create = await api_client.post(
        '/api/v1/evaluations/periods',
        json=build_assignment_create_payload(
            evaluation_assignment_workflow,
            assessment_period='final',
            start_at=second_start,
            end_at=second_end,
        ),
    )
    assert second_create.status_code == status.HTTP_201_CREATED
    second_assignment = second_create.json()

    original_student_template = await db_session.get(
        EvaluationTemplate,
        evaluation_assignment_workflow.template_ids.student,
    )
    original_department_head_template = await db_session.get(
        EvaluationTemplate,
        evaluation_assignment_workflow.template_ids.department_head,
    )
    assert original_student_template is not None
    assert original_department_head_template is not None
    assert original_student_template.status is TemplateStatus.ASSIGNED
    assert original_department_head_template.status is TemplateStatus.ASSIGNED

    first_end_result = await run_end_job(
        session=db_session,
        period_id=first_assignment['id'],
        reference_time=first_end + timedelta(minutes=5),
    )
    assert first_end_result.action == 'activated_and_ended'

    await db_session.refresh(original_student_template)
    await db_session.refresh(original_department_head_template)
    assert original_student_template.status is TemplateStatus.ASSIGNED
    assert original_department_head_template.status is TemplateStatus.ASSIGNED

    alternate_student_template = await evaluation_template_factory(
        university=evaluation_assignment_workflow.university,
        created_by=evaluation_assignment_workflow.admin_user,
        intended=IntendedEvaluator.STUDENT,
    )
    alternate_department_head_template = await evaluation_template_factory(
        university=evaluation_assignment_workflow.university,
        created_by=evaluation_assignment_workflow.admin_user,
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
    )

    replace_response = await api_client.put(
        f'/api/v1/evaluations/periods/{second_assignment["id"]}',
        json={
            'version': second_assignment['version'],
            'school_year_id': evaluation_assignment_workflow.default_school_year_id,
            'term_id': evaluation_assignment_workflow.default_term_id,
            'modality_id': evaluation_assignment_workflow.default_modality_id,
            'assessment_period': second_assignment['assessment_period'],
            'start_at': second_assignment['start_at'],
            'end_at': second_assignment['end_at'],
            'template_setup': {
                'mode': 'separate',
                'student_template_id': alternate_student_template.id,
                'department_head_template_id': alternate_department_head_template.id,
            },
            'notification_enabled': second_assignment['notification_enabled'],
        },
    )
    assert replace_response.status_code == status.HTTP_200_OK

    await db_session.refresh(original_student_template)
    await db_session.refresh(original_department_head_template)
    await db_session.refresh(alternate_student_template)
    await db_session.refresh(alternate_department_head_template)
    assert original_student_template.status is TemplateStatus.ACTIVE
    assert original_department_head_template.status is TemplateStatus.ACTIVE
    assert alternate_student_template.status is TemplateStatus.ASSIGNED
    assert alternate_department_head_template.status is TemplateStatus.ASSIGNED
