from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from app.core.config import get_settings
from app.core.timezone import now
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
from app.models.evaluations import IntendedEvaluator
from app.models.role import RoleName
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from fastapi import status
from fastapi_users.password import PasswordHelper
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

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
    university: Any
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
    matched_student.department_id = department.id
    await _assign_roles(
        db_session,
        user_id=matched_student.id,
        roles=roles,
        role_names=(RoleName.STUDENT,),
    )

    student_without_role = await user_factory(
        university=workflow.university,
        username='phase7a.wrong_role_student',
    )
    student_without_role.department_id = department.id

    first_subject = Subject(
        university_id=workflow.university.id,
        department_id=department.id,
        edp_code='PH7A-001',
        subject_name_abbreviated='PH7A-001',
        subject_full_name='Phase 7A Subject 1',
        subject_type=SubjectType.STANDARD,
    )
    second_subject = Subject(
        university_id=workflow.university.id,
        department_id=department.id,
        edp_code='PH7A-002',
        subject_name_abbreviated='PH7A-002',
        subject_full_name='Phase 7A Subject 2',
        subject_type=SubjectType.STANDARD,
    )
    wrong_role_subject = Subject(
        university_id=workflow.university.id,
        department_id=department.id,
        edp_code='PH7A-003',
        subject_name_abbreviated='PH7A-003',
        subject_full_name='Phase 7A Subject 3',
        subject_type=SubjectType.STANDARD,
    )
    null_department_subject = Subject(
        university_id=workflow.university.id,
        department_id=department.id,
        edp_code='PH7A-004',
        subject_name_abbreviated='PH7A-004',
        subject_full_name='Phase 7A Subject 4',
        subject_type=SubjectType.STANDARD,
    )
    db_session.add_all([first_subject, second_subject, wrong_role_subject, null_department_subject])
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
            subject_id=second_subject.id,
            faculty_id=faculty.id,
            school_term_id=workflow.default_term_id,
            modality_id=workflow.default_modality_id,
        ),
        SubjectOffering(
            university_id=workflow.university.id,
            subject_id=wrong_role_subject.id,
            faculty_id=faculty_without_role.id,
            school_term_id=workflow.default_term_id,
            modality_id=workflow.default_modality_id,
        ),
        SubjectOffering(
            university_id=workflow.university.id,
            subject_id=null_department_subject.id,
            faculty_id=faculty_without_department.id,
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


async def build_evaluation_assignment_workflow(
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


__all__ = [
    'ADMIN_PIN',
    'ARCHIVE_ASSIGNMENT_CONFIRMATION_PHRASE',
    'ASSIGNMENT_BATCH_CONFIRMATION_PHRASE',
    'AssignmentLifecycleRoster',
    'AssignmentWorkflowContext',
    'AssignmentWorkflowTemplateIds',
    'build_assignment_batch_payload',
    'build_assignment_create_payload',
    'build_evaluation_assignment_workflow',
    'login_assignment_admin',
    'seed_assignment_lifecycle_roster',
]
