from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from app.core.config import get_settings
from app.models.academic import Enrollment, Subject, SubjectOffering, SubjectType
from app.models.department import Department
from app.models.evaluations import EvaluationPeriod, PeriodState, TemplateMode
from app.models.major_department import MajorDepartment
from app.models.role import Role, RoleName
from app.models.university import University
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.services.evaluations.eligibility import (
    AssignmentEligibilityResolution,
    AssignmentEligibilityResolver,
    DepartmentHeadEligibilityMatch,
    StudentEligibilityMatch,
)
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession


async def _seed_roles(db_session: AsyncSession) -> dict[RoleName, Role]:
    roles: dict[RoleName, Role] = {}
    for role_name in RoleName:
        role = Role(name=role_name.value)
        db_session.add(role)
        await db_session.flush()
        roles[role_name] = role
    return roles


async def _create_department(
    db_session: AsyncSession,
    *,
    university: University,
    name: str,
) -> Department:
    major_department = await db_session.scalar(
        select(MajorDepartment).where(
            MajorDepartment.university_id == university.id,
            MajorDepartment.code == 'COL',
        )
    )
    if major_department is None:
        major_department = MajorDepartment(
            university_id=university.id,
            name='College',
            code='COL',
        )
        db_session.add(major_department)
        await db_session.flush()

    department = Department(
        university_id=university.id,
        major_department_id=major_department.id,
        name=name,
        short_name=name[:8],
    )
    db_session.add(department)
    await db_session.flush()
    return department


async def _create_user(
    db_session: AsyncSession,
    *,
    university: University,
    username: str,
    roles: dict[RoleName, Role],
    role_names: tuple[RoleName, ...],
    department: Department | None = None,
    email: str | None = None,
) -> User:
    user = User(
        university_id=university.id,
        department_id=department.id if department else None,
        school_id=f'S-{username}',
        first_name='Eval',
        last_name='User',
        username=username,
        email=email if email is not None else f'{username}@example.edu',
        hashed_password='hashed-password',
        status=UserStatus.ACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    db_session.add(user)
    await db_session.flush()
    for role_name in role_names:
        db_session.add(UserRole(user_id=user.id, role_id=roles[role_name].id))
    await db_session.flush()
    return user


async def _create_subject(
    db_session: AsyncSession,
    *,
    university: University,
    edp_code: str,
) -> Subject:
    subject = Subject(
        university_id=university.id,
        subject_name_abbreviated=edp_code,
        subject_full_name=f'Subject {edp_code}',
    )
    db_session.add(subject)
    await db_session.flush()
    return subject


async def _create_subject_offering(
    db_session: AsyncSession,
    *,
    university: University,
    subject: Subject,
    faculty: User,
    term_id: int,
    modality_id: int,
    edp_code: str,
    subject_type: SubjectType = SubjectType.STANDARD,
) -> SubjectOffering:
    offering = SubjectOffering(
        university_id=university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=term_id,
        modality_id=modality_id,
        edp_code=edp_code,
        subject_type=subject_type,
    )
    db_session.add(offering)
    await db_session.flush()
    return offering


async def _create_enrollment(
    db_session: AsyncSession,
    *,
    university: University,
    student: User,
    offering: SubjectOffering,
) -> Enrollment:
    enrollment = Enrollment(
        university_id=university.id,
        student_id=student.id,
        subject_offering_id=offering.id,
    )
    db_session.add(enrollment)
    await db_session.flush()
    return enrollment


@pytest.mark.asyncio
async def test_resolve_student_matches_excludes_cross_university_and_wrong_role_rows(
    db_session: AsyncSession,
    university_factory,
) -> None:
    settings = get_settings()
    resolver = AssignmentEligibilityResolver(session=db_session, settings=settings)
    roles = await _seed_roles(db_session)
    university = await university_factory(name='Eligibility Student University')
    other_university = await university_factory(name='Eligibility Student Other University')
    department = await _create_department(
        db_session,
        university=university,
        name='College of Engineering',
    )
    other_department = await _create_department(
        db_session,
        university=other_university,
        name='College of Science',
    )
    valid_faculty = await _create_user(
        db_session,
        university=university,
        username='valid.faculty',
        roles=roles,
        role_names=(RoleName.FACULTY,),
        department=department,
    )
    valid_student = await _create_user(
        db_session,
        university=university,
        username='valid.student',
        roles=roles,
        role_names=(RoleName.STUDENT,),
        department=department,
    )
    wrong_role_student = await _create_user(
        db_session,
        university=university,
        username='wrong.student',
        roles=roles,
        role_names=(RoleName.FACULTY,),
        department=department,
    )
    wrong_role_faculty = await _create_user(
        db_session,
        university=university,
        username='wrong.faculty',
        roles=roles,
        role_names=(RoleName.DEPARTMENT_HEAD,),
        department=department,
    )
    null_department_faculty = await _create_user(
        db_session,
        university=university,
        username='null-department.faculty',
        roles=roles,
        role_names=(RoleName.FACULTY,),
    )
    other_student = await _create_user(
        db_session,
        university=other_university,
        username='other.student',
        roles=roles,
        role_names=(RoleName.STUDENT,),
        department=other_department,
    )
    other_faculty = await _create_user(
        db_session,
        university=other_university,
        username='other.faculty',
        roles=roles,
        role_names=(RoleName.FACULTY,),
        department=other_department,
    )

    valid_subject = await _create_subject(
        db_session,
        university=university,
        edp_code='STU-001',
    )
    wrong_role_student_subject = await _create_subject(
        db_session,
        university=university,
        edp_code='STU-002',
    )
    wrong_role_faculty_subject = await _create_subject(
        db_session,
        university=university,
        edp_code='STU-003',
    )
    null_department_subject = await _create_subject(
        db_session,
        university=university,
        edp_code='STU-004',
    )
    other_subject = await _create_subject(
        db_session,
        university=other_university,
        edp_code='OTH-001',
    )

    valid_offering = await _create_subject_offering(
        db_session,
        university=university,
        subject=valid_subject,
        faculty=valid_faculty,
        term_id=1,
        modality_id=1,
        edp_code='STU-001',
    )
    wrong_role_student_offering = await _create_subject_offering(
        db_session,
        university=university,
        subject=wrong_role_student_subject,
        faculty=valid_faculty,
        term_id=1,
        modality_id=1,
        edp_code='STU-002',
    )
    wrong_role_faculty_offering = await _create_subject_offering(
        db_session,
        university=university,
        subject=wrong_role_faculty_subject,
        faculty=wrong_role_faculty,
        term_id=1,
        modality_id=1,
        edp_code='STU-003',
    )
    null_department_offering = await _create_subject_offering(
        db_session,
        university=university,
        subject=null_department_subject,
        faculty=null_department_faculty,
        term_id=1,
        modality_id=1,
        edp_code='STU-004',
    )
    other_offering = await _create_subject_offering(
        db_session,
        university=other_university,
        subject=other_subject,
        faculty=other_faculty,
        term_id=1,
        modality_id=1,
        edp_code='OTH-001',
    )

    await _create_enrollment(
        db_session,
        university=university,
        student=valid_student,
        offering=valid_offering,
    )
    await _create_enrollment(
        db_session,
        university=university,
        student=wrong_role_student,
        offering=wrong_role_student_offering,
    )
    await _create_enrollment(
        db_session,
        university=university,
        student=valid_student,
        offering=wrong_role_faculty_offering,
    )
    await _create_enrollment(
        db_session,
        university=university,
        student=valid_student,
        offering=null_department_offering,
    )
    await _create_enrollment(
        db_session,
        university=other_university,
        student=other_student,
        offering=other_offering,
    )
    await db_session.commit()

    matches = await resolver.resolve_student_matches(
        university_id=university.id,
        term_id=1,
        modality_id=1,
    )

    assert matches == (
        StudentEligibilityMatch(
            evaluator_id=valid_student.id,
            evaluator_email=valid_student.email,
            faculty_id=valid_faculty.id,
            subject_id=valid_subject.id,
            subject_offering_id=valid_offering.id,
        ),
    )


@pytest.mark.asyncio
async def test_resolve_department_head_matches_excludes_null_department_and_invalid_pairs(
    db_session: AsyncSession,
    university_factory,
) -> None:
    settings = get_settings()
    resolver = AssignmentEligibilityResolver(session=db_session, settings=settings)
    roles = await _seed_roles(db_session)
    university = await university_factory(name='Eligibility Department Head University')
    other_university = await university_factory(name='Eligibility Department Head Other University')
    department = await _create_department(
        db_session,
        university=university,
        name='College of Business',
    )
    other_department = await _create_department(
        db_session,
        university=other_university,
        name='College of Arts',
    )
    valid_head = await _create_user(
        db_session,
        university=university,
        username='valid.head',
        roles=roles,
        role_names=(RoleName.DEPARTMENT_HEAD,),
        department=department,
    )
    valid_faculty = await _create_user(
        db_session,
        university=university,
        username='valid.faculty',
        roles=roles,
        role_names=(RoleName.FACULTY,),
        department=department,
    )
    null_head = await _create_user(
        db_session,
        university=university,
        username='null.head',
        roles=roles,
        role_names=(RoleName.DEPARTMENT_HEAD,),
    )
    null_faculty = await _create_user(
        db_session,
        university=university,
        username='null.faculty',
        roles=roles,
        role_names=(RoleName.FACULTY,),
    )
    wrong_head = await _create_user(
        db_session,
        university=university,
        username='wrong.head',
        roles=roles,
        role_names=(RoleName.STUDENT,),
        department=department,
    )
    wrong_faculty = await _create_user(
        db_session,
        university=university,
        username='wrong.faculty',
        roles=roles,
        role_names=(RoleName.STUDENT,),
        department=department,
    )
    self_target = await _create_user(
        db_session,
        university=university,
        username='self.target',
        roles=roles,
        role_names=(RoleName.DEPARTMENT_HEAD, RoleName.FACULTY),
        department=department,
    )
    other_head = await _create_user(
        db_session,
        university=other_university,
        username='other.head',
        roles=roles,
        role_names=(RoleName.DEPARTMENT_HEAD,),
        department=other_department,
    )
    other_faculty = await _create_user(
        db_session,
        university=other_university,
        username='other.faculty',
        roles=roles,
        role_names=(RoleName.FACULTY,),
        department=other_department,
    )
    await db_session.commit()

    matches = await resolver.resolve_department_head_matches(university_id=university.id)

    evaluator_ids = {match.evaluator_id for match in matches}
    faculty_ids = {match.faculty_id for match in matches}
    match_pairs = {(match.evaluator_id, match.faculty_id) for match in matches}

    assert (
        DepartmentHeadEligibilityMatch(
            evaluator_id=valid_head.id,
            evaluator_email=valid_head.email,
            faculty_id=valid_faculty.id,
            department_id=department.id,
        )
        in matches
    )
    assert all(match.evaluator_id != match.faculty_id for match in matches)
    assert null_head.id not in evaluator_ids
    assert wrong_head.id not in evaluator_ids
    assert other_head.id not in evaluator_ids
    assert null_faculty.id not in faculty_ids
    assert wrong_faculty.id not in faculty_ids
    assert other_faculty.id not in faculty_ids
    assert (self_target.id, self_target.id) not in match_pairs


@pytest.mark.asyncio
async def test_resolve_for_period_returns_student_and_department_head_matches(
    db_session: AsyncSession,
    university_factory,
) -> None:
    settings = get_settings()
    resolver = AssignmentEligibilityResolver(session=db_session, settings=settings)
    roles = await _seed_roles(db_session)
    university = await university_factory(name='Eligibility Resolve For Period University')
    department = await _create_department(
        db_session,
        university=university,
        name='College of Computing',
    )
    faculty = await _create_user(
        db_session,
        university=university,
        username='period.faculty',
        roles=roles,
        role_names=(RoleName.FACULTY,),
        department=department,
    )
    student = await _create_user(
        db_session,
        university=university,
        username='period.student',
        roles=roles,
        role_names=(RoleName.STUDENT,),
        department=department,
    )
    department_head = await _create_user(
        db_session,
        university=university,
        username='period.head',
        roles=roles,
        role_names=(RoleName.DEPARTMENT_HEAD,),
        department=department,
    )
    subject = await _create_subject(
        db_session,
        university=university,
        edp_code='PER-001',
    )
    offering = await _create_subject_offering(
        db_session,
        university=university,
        subject=subject,
        faculty=faculty,
        term_id=1,
        modality_id=1,
        edp_code='PER-001',
    )
    await _create_enrollment(
        db_session,
        university=university,
        student=student,
        offering=offering,
    )
    await db_session.commit()

    period = EvaluationPeriod(
        university_id=university.id,
        term_id=1,
        modality_id=1,
        assessment_period='midterm',
        state=PeriodState.SCHEDULED,
        template_mode=TemplateMode.SEPARATE,
        notification_enabled=True,
        version=1,
        start_at=datetime.now(tz=UTC) + timedelta(days=7),
        end_at=datetime.now(tz=UTC) + timedelta(days=14),
        created_by=faculty.id,
        updated_by=faculty.id,
    )

    resolution = await resolver.resolve_for_period(period)

    assert resolution.student_matches == (
        StudentEligibilityMatch(
            evaluator_id=student.id,
            evaluator_email=student.email,
            faculty_id=faculty.id,
            subject_id=subject.id,
            subject_offering_id=offering.id,
        ),
    )
    assert resolution.department_head_matches == (
        DepartmentHeadEligibilityMatch(
            evaluator_id=department_head.id,
            evaluator_email=department_head.email,
            faculty_id=faculty.id,
            department_id=department.id,
        ),
    )


@pytest.mark.asyncio
async def test_resolve_for_period_preserves_eligible_recipients_with_null_email(
    db_session: AsyncSession,
    university_factory,
) -> None:
    settings = get_settings()
    resolver = AssignmentEligibilityResolver(session=db_session, settings=settings)
    roles = await _seed_roles(db_session)
    university = await university_factory(name='Eligibility Null Email University')
    department = await _create_department(
        db_session,
        university=university,
        name='College of Information Technology',
    )
    faculty = await _create_user(
        db_session,
        university=university,
        username='null-email.faculty',
        roles=roles,
        role_names=(RoleName.FACULTY,),
        department=department,
    )
    student = await _create_user(
        db_session,
        university=university,
        username='null-email.student',
        roles=roles,
        role_names=(RoleName.STUDENT,),
        department=department,
    )
    student.email = None
    department_head = await _create_user(
        db_session,
        university=university,
        username='null-email.head',
        roles=roles,
        role_names=(RoleName.DEPARTMENT_HEAD,),
        department=department,
    )
    department_head.email = None
    subject = await _create_subject(
        db_session,
        university=university,
        edp_code='NULL-001',
    )
    offering = await _create_subject_offering(
        db_session,
        university=university,
        subject=subject,
        faculty=faculty,
        term_id=1,
        modality_id=1,
        edp_code='NULL-001',
    )
    await _create_enrollment(
        db_session,
        university=university,
        student=student,
        offering=offering,
    )
    await db_session.commit()

    period = EvaluationPeriod(
        university_id=university.id,
        term_id=1,
        modality_id=1,
        assessment_period='final',
        state=PeriodState.SCHEDULED,
        template_mode=TemplateMode.SEPARATE,
        notification_enabled=True,
        version=1,
        start_at=datetime.now(tz=UTC) + timedelta(days=5),
        end_at=datetime.now(tz=UTC) + timedelta(days=10),
        created_by=faculty.id,
        updated_by=faculty.id,
    )

    resolution = await resolver.resolve_for_period(period)

    assert resolution.recipients == (
        resolution.department_head_matches[0].recipient(),
        resolution.student_matches[0].recipient(),
    )
    assert resolution.student_matches[0].evaluator_email is None
    assert resolution.department_head_matches[0].evaluator_email is None


def test_assignment_eligibility_resolution_dedupes_recipients_by_role_and_user() -> None:
    resolution = AssignmentEligibilityResolution(
        student_matches=(
            StudentEligibilityMatch(
                evaluator_id=10,
                evaluator_email='student@example.edu',
                faculty_id=100,
                subject_id=1000,
                subject_offering_id=10000,
            ),
            StudentEligibilityMatch(
                evaluator_id=10,
                evaluator_email='student@example.edu',
                faculty_id=101,
                subject_id=1001,
                subject_offering_id=10001,
            ),
        ),
        department_head_matches=(
            DepartmentHeadEligibilityMatch(
                evaluator_id=20,
                evaluator_email='head@example.edu',
                faculty_id=200,
                department_id=300,
            ),
            DepartmentHeadEligibilityMatch(
                evaluator_id=20,
                evaluator_email='head@example.edu',
                faculty_id=201,
                department_id=300,
            ),
        ),
    )

    assert resolution.recipients == (
        DepartmentHeadEligibilityMatch(
            evaluator_id=20,
            evaluator_email='head@example.edu',
            faculty_id=200,
            department_id=300,
        ).recipient(),
        StudentEligibilityMatch(
            evaluator_id=10,
            evaluator_email='student@example.edu',
            faculty_id=100,
            subject_id=1000,
            subject_offering_id=10000,
        ).recipient(),
    )
