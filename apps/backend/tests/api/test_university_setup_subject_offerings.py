from __future__ import annotations

from datetime import time

import pytest
from app.models.academic import (
    Enrollment,
    Modality,
    ModalityName,
    SchoolTerm,
    SchoolYear,
    Subject,
    SubjectOffering,
    SubjectType,
)
from app.models.role import RoleName
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.services.university_setup import UniversitySetupService
from fastapi import status
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .conftest import AdminContext, _seed_tenant_school_years, login_admin


async def _run_subject_offerings_import_analysis(
    db_session: AsyncSession,
    *,
    session_id: int,
) -> None:
    await UniversitySetupService(db_session).run_subject_offerings_import_analysis_session(
        session_id=session_id
    )
    db_session.expire_all()


async def _run_subject_offerings_import_apply(
    db_session: AsyncSession,
    *,
    session_id: int,
) -> None:
    await UniversitySetupService(db_session).run_subject_offerings_import_apply_session(
        session_id=session_id
    )
    db_session.expire_all()


async def _first_school_term_id(db_session: AsyncSession, *, university_id: int) -> int:
    term_id = await db_session.scalar(
        select(SchoolTerm.id)
        .where(SchoolTerm.university_id == university_id)
        .order_by(SchoolTerm.id.asc())
        .limit(1)
    )
    assert term_id is not None
    return int(term_id)


async def _latest_school_term_id(db_session: AsyncSession, *, university_id: int) -> int:
    term_id = await db_session.scalar(
        select(SchoolTerm.id)
        .join(SchoolYear, SchoolYear.id == SchoolTerm.school_year_id)
        .where(SchoolTerm.university_id == university_id)
        .order_by(SchoolYear.year_end.desc(), SchoolTerm.id.desc())
        .limit(1)
    )
    assert term_id is not None
    return int(term_id)


async def _seed_subject(
    db_session: AsyncSession,
    *,
    university_id: int,
    course_code: str,
    descriptive_title: str,
) -> Subject:
    subject = Subject(
        university_id=university_id,
        subject_name_abbreviated=course_code,
        subject_full_name=descriptive_title,
    )
    db_session.add(subject)
    await db_session.flush()
    return subject


async def _seed_faculty(
    db_session: AsyncSession,
    *,
    admin_context: AdminContext,
    roles,
    username: str,
) -> User:
    user = User(
        university_id=admin_context.university.id,
        school_id=f'F-{username}',
        first_name='Faye',
        last_name='Faculty',
        username=username,
        email=f'{username}@example.edu',
        hashed_password='hashed',
        status=UserStatus.ACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    db_session.add(user)
    await db_session.flush()
    db_session.add(UserRole(user_id=user.id, role_id=roles[RoleName.FACULTY].id))
    await db_session.commit()
    await db_session.refresh(user)
    return user


async def _seed_department_head(
    db_session: AsyncSession,
    *,
    admin_context: AdminContext,
    roles,
    username: str,
) -> User:
    user = User(
        university_id=admin_context.university.id,
        school_id=f'DH-{username}',
        first_name='Dana',
        last_name='Head',
        username=username,
        email=f'{username}@example.edu',
        hashed_password='hashed',
        status=UserStatus.ACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    db_session.add(user)
    await db_session.flush()
    db_session.add(UserRole(user_id=user.id, role_id=roles[RoleName.DEPARTMENT_HEAD].id))
    await db_session.commit()
    await db_session.refresh(user)
    return user


@pytest.mark.asyncio
async def test_list_subject_offerings_returns_only_current_university_offerings(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    university_factory,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    faculty = await _seed_faculty(
        db_session,
        admin_context=admin_context,
        roles=roles,
        username='subject-offering-faculty',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='CC-DASTRUC21',
        descriptive_title='Data Structures',
    )
    term_id = await _first_school_term_id(db_session, university_id=admin_context.university.id)
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    db_session.add(
        SubjectOffering(
            university_id=admin_context.university.id,
            subject_id=subject.id,
            faculty_id=faculty.id,
            school_term_id=term_id,
            modality_id=modality_id,
            edp_code='49626',
            subject_type=SubjectType.STANDARD,
            days='TTH',
            room='Room 204',
        )
    )

    other_university = await university_factory(name='Other Offering University')
    await _seed_tenant_school_years(db_session, university_id=other_university.id)
    other_subject = await _seed_subject(
        db_session,
        university_id=other_university.id,
        course_code='HIST 101',
        descriptive_title='World History',
    )
    other_term_id = await _first_school_term_id(db_session, university_id=other_university.id)
    db_session.add(
        SubjectOffering(
            university_id=other_university.id,
            subject_id=other_subject.id,
            faculty_id=faculty.id,
            school_term_id=other_term_id,
            modality_id=modality_id,
            edp_code='99999',
            subject_type=SubjectType.STANDARD,
            days='MW',
            room='Room 105',
        )
    )
    await db_session.commit()

    response = await api_client.get(
        '/api/v1/university-admin/university-setup/subject-offerings',
        params={'includeOptions': 'true'},
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert [item['edpCode'] for item in body['offerings']] == ['49626']
    assert any(item['courseCode'] == 'CC-DASTRUC21' for item in body['subjects'])
    assert any(item['id'] == faculty.id for item in body['faculty'])


@pytest.mark.asyncio
async def test_list_subject_offerings_includes_department_heads_in_instructor_options(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    department_head = await _seed_department_head(
        db_session,
        admin_context=admin_context,
        roles=roles,
        username='subject-offering-department-head',
    )

    response = await api_client.get(
        '/api/v1/university-admin/university-setup/subject-offerings',
        params={'includeOptions': 'true'},
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert any(item['id'] == department_head.id for item in body['faculty'])


@pytest.mark.asyncio
async def test_list_subject_offerings_supports_current_scope_and_option_omission(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    faculty = await _seed_faculty(
        db_session,
        admin_context=admin_context,
        roles=roles,
        username='subject-offering-current-scope',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='CS101',
        descriptive_title='Current Scope Subject',
    )
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    old_term_id = await _first_school_term_id(db_session, university_id=admin_context.university.id)
    current_term_id = await _latest_school_term_id(
        db_session,
        university_id=admin_context.university.id,
    )
    db_session.add_all(
        [
            SubjectOffering(
                university_id=admin_context.university.id,
                subject_id=subject.id,
                faculty_id=faculty.id,
                school_term_id=old_term_id,
                modality_id=modality_id,
                edp_code='OLD-101',
                subject_type=SubjectType.STANDARD,
            ),
            SubjectOffering(
                university_id=admin_context.university.id,
                subject_id=subject.id,
                faculty_id=faculty.id,
                school_term_id=current_term_id,
                modality_id=modality_id,
                edp_code='CUR-101',
                subject_type=SubjectType.STANDARD,
            ),
        ]
    )
    await db_session.commit()

    response = await api_client.get(
        '/api/v1/university-admin/university-setup/subject-offerings',
        params={'currentOnly': 'true', 'includeOptions': 'false'},
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert [item['edpCode'] for item in body['offerings']] == ['CUR-101']
    assert body['subjects'] == []
    assert body['faculty'] == []
    assert body['scopeMeta']['hasAnyRecords'] is True
    assert body['scopeMeta']['currentScopeHasRecords'] is True
    assert body['scopeMeta']['recommendedDefaultTermFilter'] == 'current'
    assert body['scopeMeta']['latestTermWithData']['schoolTermId'] == current_term_id


@pytest.mark.asyncio
async def test_list_subject_offerings_scope_meta_falls_back_to_latest_term_with_data(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    faculty = await _seed_faculty(
        db_session,
        admin_context=admin_context,
        roles=roles,
        username='subject-offering-historical-fallback',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='HIST101',
        descriptive_title='Historical Scope Subject',
    )
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    old_term_id = await _first_school_term_id(db_session, university_id=admin_context.university.id)
    db_session.add(
        SubjectOffering(
            university_id=admin_context.university.id,
            subject_id=subject.id,
            faculty_id=faculty.id,
            school_term_id=old_term_id,
            modality_id=modality_id,
            edp_code='OLD-HIST-1',
            subject_type=SubjectType.STANDARD,
        )
    )
    await db_session.commit()

    response = await api_client.get('/api/v1/university-admin/university-setup/subject-offerings')

    assert response.status_code == status.HTTP_200_OK, response.text
    scope_meta = response.json()['scopeMeta']
    assert scope_meta['hasAnyRecords'] is True
    assert scope_meta['currentScopeHasRecords'] is False
    assert scope_meta['recommendedDefaultTermFilter'] == str(old_term_id)
    assert scope_meta['latestTermWithData']['schoolTermId'] == old_term_id


@pytest.mark.asyncio
async def test_subject_offering_lookup_endpoints_return_capped_filtered_options(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    faculty = await _seed_faculty(
        db_session,
        admin_context=admin_context,
        roles=roles,
        username='subject-offering-lookup-faculty',
    )
    await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='LOOK-204',
        descriptive_title='Lookup Driven Development',
    )

    subject_response = await api_client.get(
        '/api/v1/university-admin/university-setup/subject-offerings/subject-options',
        params={'q': 'Lookup', 'limit': 5},
    )
    assert subject_response.status_code == status.HTTP_200_OK, subject_response.text
    assert [item['courseCode'] for item in subject_response.json()['subjects']] == ['LOOK-204']

    faculty_response = await api_client.get(
        '/api/v1/university-admin/university-setup/subject-offerings/faculty-options',
        params={'q': 'Faye Faculty', 'limit': 5},
    )
    assert faculty_response.status_code == status.HTTP_200_OK, faculty_response.text
    assert [item['id'] for item in faculty_response.json()['faculty']] == [faculty.id]


@pytest.mark.asyncio
async def test_create_update_and_delete_subject_offering(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    faculty = await _seed_faculty(
        db_session,
        admin_context=admin_context,
        roles=roles,
        username='subject-offering-editor',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='CC-ACCTG21',
        descriptive_title='Fundamentals of Accounting',
    )
    next_subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='IT-OOPROG21',
        descriptive_title='Object-Oriented Programming',
    )
    term_id = await _first_school_term_id(db_session, university_id=admin_context.university.id)
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    await db_session.commit()

    create_response = await api_client.post(
        '/api/v1/university-admin/university-setup/subject-offerings',
        json={
            'edpCode': '49626',
            'subjectId': subject.id,
            'facultyId': faculty.id,
            'schoolTermId': term_id,
            'modalityId': modality_id,
            'subjectType': 'Standard',
            'days': 'TTH',
            'startTime': '14:30',
            'endTime': '15:30',
            'room': 'Room 302',
        },
    )
    assert create_response.status_code == status.HTTP_201_CREATED, create_response.text
    created = create_response.json()
    assert created['courseCode'] == 'CC-ACCTG21'
    assert created['modalityId'] == modality_id

    update_response = await api_client.patch(
        f'/api/v1/university-admin/university-setup/subject-offerings/{created["id"]}',
        json={
            'edpCode': '49627',
            'subjectId': next_subject.id,
            'facultyId': faculty.id,
            'schoolTermId': term_id,
            'modalityId': modality_id,
            'subjectType': 'Lab',
            'days': 'MW',
            'startTime': '16:30',
            'endTime': '18:00',
            'room': 'Lab 310',
        },
    )
    assert update_response.status_code == status.HTTP_200_OK, update_response.text
    assert update_response.json()['courseCode'] == 'IT-OOPROG21'
    assert update_response.json()['edpCode'] == '49627'
    assert update_response.json()['subjectType'] == 'Lab'

    delete_response = await api_client.delete(
        f'/api/v1/university-admin/university-setup/subject-offerings/{created["id"]}'
    )
    assert delete_response.status_code == status.HTTP_204_NO_CONTENT, delete_response.text
    db_session.expire_all()
    archived = await db_session.get(SubjectOffering, created['id'])
    assert archived is not None
    assert archived.archived_at is not None


@pytest.mark.asyncio
async def test_create_subject_offering_accepts_department_head_as_instructor(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    department_head = await _seed_department_head(
        db_session,
        admin_context=admin_context,
        roles=roles,
        username='subject-offering-department-head-create',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='IT-SYSARCH32',
        descriptive_title='Systems Architecture',
    )
    term_id = await _first_school_term_id(db_session, university_id=admin_context.university.id)
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    await db_session.commit()

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/subject-offerings',
        json={
            'edpCode': 'DH-49626',
            'subjectId': subject.id,
            'facultyId': department_head.id,
            'schoolTermId': term_id,
            'modalityId': modality_id,
            'subjectType': 'Standard',
            'days': 'MWF',
            'startTime': '08:00',
            'endTime': '09:00',
            'room': 'Room DH-1',
        },
    )

    assert response.status_code == status.HTTP_201_CREATED, response.text
    assert response.json()['facultyId'] == department_head.id
    assert response.json()['instructorName'] == 'Dana Head'


@pytest.mark.asyncio
async def test_subject_offering_conflicts_and_cross_tenant_references_are_rejected(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    university_factory,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    faculty = await _seed_faculty(
        db_session,
        admin_context=admin_context,
        roles=roles,
        username='subject-offering-conflict',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='CC-TWRITE21',
        descriptive_title='Technical Writing',
    )
    term_id = await _first_school_term_id(db_session, university_id=admin_context.university.id)
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    db_session.add(
        SubjectOffering(
            university_id=admin_context.university.id,
            subject_id=subject.id,
            faculty_id=faculty.id,
            school_term_id=term_id,
            modality_id=modality_id,
            edp_code='49591',
            subject_type=SubjectType.STANDARD,
            days='TTH',
            room='Room 118',
        )
    )
    await db_session.commit()

    duplicate_response = await api_client.post(
        '/api/v1/university-admin/university-setup/subject-offerings',
        json={
            'edpCode': '49591',
            'subjectId': subject.id,
            'facultyId': faculty.id,
            'schoolTermId': term_id,
            'modalityId': modality_id,
            'subjectType': 'Standard',
            'days': 'TTH',
            'startTime': '07:30',
            'endTime': '09:00',
            'room': 'Room 118',
        },
    )
    assert duplicate_response.status_code == status.HTTP_409_CONFLICT, duplicate_response.text
    assert duplicate_response.json()['error']['code'] == 'SUBJECT_OFFERING_CONFLICT'

    other_university = await university_factory(name='Cross Tenant Offerings')
    await _seed_tenant_school_years(db_session, university_id=other_university.id)
    other_subject = await _seed_subject(
        db_session,
        university_id=other_university.id,
        course_code='HIST 201',
        descriptive_title='Modern History',
    )
    other_term_id = await _first_school_term_id(db_session, university_id=other_university.id)
    await db_session.commit()

    cross_tenant_response = await api_client.post(
        '/api/v1/university-admin/university-setup/subject-offerings',
        json={
            'edpCode': '60001',
            'subjectId': other_subject.id,
            'facultyId': faculty.id,
            'schoolTermId': other_term_id,
            'modalityId': modality_id,
            'subjectType': 'Standard',
            'days': 'MW',
            'startTime': '10:00',
            'endTime': '11:00',
            'room': 'Room 210',
        },
    )
    assert cross_tenant_response.status_code == status.HTTP_404_NOT_FOUND, (
        cross_tenant_response.text
    )


@pytest.mark.asyncio
async def test_subject_offering_rejects_duplicate_details_even_with_different_edp_code(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    faculty = await _seed_faculty(
        db_session,
        admin_context=admin_context,
        roles=roles,
        username='subject-offering-same-details',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='CC-NETWORK21',
        descriptive_title='Networking 1',
    )
    next_subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='CC-OS21',
        descriptive_title='Operating Systems',
    )
    term_id = await _first_school_term_id(db_session, university_id=admin_context.university.id)
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    existing = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=term_id,
        modality_id=modality_id,
        edp_code='61001',
        subject_type=SubjectType.STANDARD,
        days='MW',
        start_time=time(8, 0),
        end_time=time(9, 30),
        room='Room 210',
    )
    db_session.add(existing)
    await db_session.flush()
    other = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=next_subject.id,
        faculty_id=faculty.id,
        school_term_id=term_id,
        modality_id=modality_id,
        edp_code='61002',
        subject_type=SubjectType.LAB,
        days='TTH',
        start_time=time(10, 0),
        end_time=time(11, 30),
        room='Lab 2',
    )
    db_session.add(other)
    await db_session.commit()

    create_response = await api_client.post(
        '/api/v1/university-admin/university-setup/subject-offerings',
        json={
            'edpCode': '61003',
            'subjectId': subject.id,
            'facultyId': faculty.id,
            'schoolTermId': term_id,
            'modalityId': modality_id,
            'subjectType': 'Standard',
            'days': 'MW',
            'startTime': '08:00',
            'endTime': '09:30',
            'room': 'Room 210',
        },
    )
    assert create_response.status_code == status.HTTP_409_CONFLICT, create_response.text
    assert create_response.json()['error']['code'] == 'SUBJECT_OFFERING_DUPLICATE_DETAILS'

    update_response = await api_client.patch(
        f'/api/v1/university-admin/university-setup/subject-offerings/{other.id}',
        json={
            'edpCode': '61099',
            'subjectId': subject.id,
            'facultyId': faculty.id,
            'schoolTermId': term_id,
            'modalityId': modality_id,
            'subjectType': 'Standard',
            'days': 'MW',
            'startTime': '08:00',
            'endTime': '09:30',
            'room': 'Room 210',
        },
    )
    assert update_response.status_code == status.HTTP_409_CONFLICT, update_response.text
    assert update_response.json()['error']['code'] == 'SUBJECT_OFFERING_DUPLICATE_DETAILS'


@pytest.mark.asyncio
async def test_delete_subject_offering_fails_cleanly_when_enrollments_exist(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    faculty = await _seed_faculty(
        db_session,
        admin_context=admin_context,
        roles=roles,
        username='subject-offering-linked',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='CC-DIGILOG21',
        descriptive_title='Digital Logic Design',
    )
    term_id = await _first_school_term_id(db_session, university_id=admin_context.university.id)
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    offering = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=term_id,
        modality_id=modality_id,
        edp_code='49584',
        subject_type=SubjectType.STANDARD,
        days='MW',
        room='Room 214',
    )
    db_session.add(offering)
    await db_session.flush()
    student = User(
        university_id=admin_context.university.id,
        school_id='S-subject-offering-student',
        first_name='Stu',
        last_name='Dent',
        username='subject.offering.student',
        email='subject.offering.student@example.edu',
        hashed_password='hashed',
        status=UserStatus.ACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    db_session.add(student)
    await db_session.flush()
    db_session.add(UserRole(user_id=student.id, role_id=roles[RoleName.STUDENT].id))
    db_session.add(
        Enrollment(
            university_id=admin_context.university.id,
            student_id=student.id,
            subject_offering_id=offering.id,
        )
    )
    await db_session.commit()

    response = await api_client.delete(
        f'/api/v1/university-admin/university-setup/subject-offerings/{offering.id}'
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST, response.text
    assert response.json()['error']['code'] == 'SUBJECT_OFFERING_IN_USE'


@pytest.mark.asyncio
async def test_analyze_subject_offerings_import_returns_preview_and_duplicates(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    faculty = await _seed_faculty(
        db_session,
        admin_context=admin_context,
        roles=roles,
        username='import-faculty',
    )
    faculty.school_id = '20240021'
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='CHEM101',
        descriptive_title='General Chemistry',
    )
    term_id = await _first_school_term_id(db_session, university_id=admin_context.university.id)
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    db_session.add(
        SubjectOffering(
            university_id=admin_context.university.id,
            subject_id=subject.id,
            faculty_id=faculty.id,
            school_term_id=term_id,
            modality_id=modality_id,
            edp_code='00016',
            subject_type=SubjectType.STANDARD,
            days='MWF',
            room='RM-201',
        )
    )
    await db_session.commit()

    csv_payload = (
        'academic_year_label,semester,modality,edp_code,subject_code,faculty_school_id,'
        'subject_type,days,start_time,end_time,room\n'
        '2025-2026,1st Semester,Face-to-Face,00016,CHEM101,20240021,Standard,'
        'MWF,08:00,09:00,RM-201\n'
        '2025-2026,1st Semester,Hybrid,00452,CHEM101,20240021,Lab,TTh,13:00,15:00,LAB-1\n'
    )
    response = await api_client.post(
        '/api/v1/university-admin/university-setup/subject-offerings/import/analyze',
        files={'file': ('subject-offerings.csv', csv_payload, 'text/csv')},
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']
    await _run_subject_offerings_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/subject-offerings/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    body = session_response.json()
    assert body['rowsDetected'] == 2
    assert body['validRows'] == 2
    assert body['warningCount'] == 1
    assert body['duplicateMatches'][0]['edpCode'] == '00016'


@pytest.mark.asyncio
async def test_analyze_subject_offerings_import_accepts_department_head_school_id(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    department_head = await _seed_department_head(
        db_session,
        admin_context=admin_context,
        roles=roles,
        username='import-department-head',
    )
    department_head.school_id = '0201242'
    await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='IT-OOPROG21',
        descriptive_title='Object-Oriented Programming',
    )
    await db_session.commit()

    csv_payload = (
        'academic_year_label,semester,modality,edp_code,subject_code,faculty_school_id,'
        'subject_type,days,start_time,end_time,room\n'
        '2025-2026,1st Semester,Face-to-Face,00452,IT-OOPROG21,0201242,Standard,'
        'MWF,08:00,09:00,RM-201\n'
    )
    response = await api_client.post(
        '/api/v1/university-admin/university-setup/subject-offerings/import/analyze',
        files={'file': ('subject-offerings.csv', csv_payload, 'text/csv')},
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']
    await _run_subject_offerings_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/subject-offerings/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    body = session_response.json()
    assert body['errorCount'] == 0
    assert body['validRows'] == 1


@pytest.mark.asyncio
async def test_apply_subject_offerings_import_accepts_department_head_school_id(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    department_head = await _seed_department_head(
        db_session,
        admin_context=admin_context,
        roles=roles,
        username='apply-department-head',
    )
    department_head_id = department_head.id
    university_id = admin_context.university.id
    department_head.school_id = '0201242'
    subject = await _seed_subject(
        db_session,
        university_id=university_id,
        course_code='CC-COMPROG11',
        descriptive_title='Computer Programming 1',
    )
    subject_id = subject.id
    expected_term_id = await db_session.scalar(
        select(SchoolTerm.id)
        .join(SchoolYear, SchoolYear.id == SchoolTerm.school_year_id)
        .where(
            SchoolTerm.university_id == university_id,
            SchoolYear.year_start == 2025,
            SchoolYear.year_end == 2026,
            SchoolTerm.semester == '1st Semester',
        )
        .limit(1)
    )
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    await db_session.commit()
    assert expected_term_id is not None

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/subject-offerings/import/analyze',
        files={
            'file': (
                'subject-offerings.csv',
                'academic_year_label,semester,modality,edp_code,subject_code,faculty_school_id,'
                'subject_type,days,start_time,end_time,room\n'
                '2025-2026,1st Semester,Face-to-Face,00453,CC-COMPROG11,0201242,Standard,'
                'MWF,08:00,09:00,RM-202\n',
                'text/csv',
            )
        },
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']
    await _run_subject_offerings_import_analysis(db_session, session_id=session_id)
    await _run_subject_offerings_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/subject-offerings/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    body = session_response.json()
    assert body['result']['offeringsCreated'] == 1

    created_offering = await db_session.scalar(
        select(SubjectOffering).where(
            SubjectOffering.university_id == university_id,
            SubjectOffering.edp_code == '00453',
        )
    )
    assert created_offering is not None
    assert created_offering.subject_id == subject_id
    assert created_offering.school_term_id == expected_term_id
    assert created_offering.modality_id == modality_id
    assert created_offering.faculty_id == department_head_id


@pytest.mark.asyncio
async def test_apply_subject_offerings_import_persists_historical_edp_code(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    university_id = admin_context.university.id
    faculty = await _seed_faculty(
        db_session,
        admin_context=admin_context,
        roles=roles,
        username='historical-edp-faculty',
    )
    faculty.school_id = '20240021'
    await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='CHEM101',
        descriptive_title='General Chemistry',
    )
    await db_session.commit()

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/subject-offerings/import/analyze',
        files={
            'file': (
                'subject-offerings.csv',
                'academic_year_label,semester,modality,edp_code,historical_edp_code,'
                'subject_code,faculty_school_id,subject_type,days,start_time,end_time,room\n'
                '2025-2026,1st Semester,Face-to-Face,00452-20252026-1S,00452,CHEM101,'
                '20240021,Standard,MWF,08:00,09:00,RM-201\n',
                'text/csv',
            )
        },
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']
    await _run_subject_offerings_import_analysis(db_session, session_id=session_id)
    await _run_subject_offerings_import_apply(db_session, session_id=session_id)

    created_offering = await db_session.scalar(
        select(SubjectOffering).where(
            SubjectOffering.university_id == university_id,
            SubjectOffering.edp_code == '00452-20252026-1S',
        )
    )
    assert created_offering is not None
    assert created_offering.historical_edp_code == '00452'


@pytest.mark.asyncio
async def test_analyze_subject_offerings_import_warns_on_leading_zero_instructor_id_variant(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    faculty = await _seed_faculty(
        db_session,
        admin_context=admin_context,
        roles=roles,
        username='leading-zero-faculty',
    )
    faculty.school_id = '7777123'
    await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='IT-DSTRUC21',
        descriptive_title='Data Structures',
    )
    await db_session.commit()

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/subject-offerings/import/analyze',
        files={
            'file': (
                'subject-offerings.csv',
                'academic_year_label,semester,modality,edp_code,subject_code,faculty_school_id,'
                'subject_type,days,start_time,end_time,room\n'
                '2025-2026,1st Semester,Face-to-Face,00458,IT-DSTRUC21,07777123,Standard,'
                'MWF,08:00,09:00,RM-202\n',
                'text/csv',
            )
        },
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']
    await _run_subject_offerings_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/subject-offerings/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    body = session_response.json()
    assert body['warningCount'] == 1
    assert body['errorCount'] == 0
    assert body['instructorConflicts'][0]['facultySchoolId'] == '07777123'
    assert body['instructorConflicts'][0]['existingSchoolId'] == '7777123'


@pytest.mark.asyncio
async def test_apply_subject_offerings_import_uses_existing_leading_zero_instructor_match(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    faculty = await _seed_faculty(
        db_session,
        admin_context=admin_context,
        roles=roles,
        username='leading-zero-apply-faculty',
    )
    faculty_id = faculty.id
    faculty.school_id = '7777123'
    university_id = admin_context.university.id
    await _seed_subject(
        db_session,
        university_id=university_id,
        course_code='IT-DSTRUC21',
        descriptive_title='Data Structures',
    )
    await db_session.commit()

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/subject-offerings/import/analyze',
        files={
            'file': (
                'subject-offerings.csv',
                'academic_year_label,semester,modality,edp_code,subject_code,faculty_school_id,'
                'subject_type,days,start_time,end_time,room\n'
                '2025-2026,1st Semester,Face-to-Face,00458,IT-DSTRUC21,07777123,Standard,'
                'MWF,08:00,09:00,RM-202\n',
                'text/csv',
            )
        },
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_subject_offerings_import_analysis(db_session, session_id=session_id)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/subject-offerings/import/apply',
        json={
            'sessionId': session_id,
            'duplicateMode': 'replace',
            'instructorConflictMode': 'use_existing',
        },
    )
    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    await _run_subject_offerings_import_apply(db_session, session_id=session_id)

    created_offering = await db_session.scalar(
        select(SubjectOffering).where(
            SubjectOffering.university_id == university_id,
            SubjectOffering.edp_code == '00458',
        )
    )
    assert created_offering is not None
    assert created_offering.faculty_id == faculty_id


@pytest.mark.asyncio
async def test_apply_subject_offerings_import_skips_leading_zero_instructor_conflicts(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    faculty = await _seed_faculty(
        db_session,
        admin_context=admin_context,
        roles=roles,
        username='leading-zero-skip-faculty',
    )
    faculty.school_id = '7777123'
    university_id = admin_context.university.id
    await _seed_subject(
        db_session,
        university_id=university_id,
        course_code='IT-DSTRUC21',
        descriptive_title='Data Structures',
    )
    await db_session.commit()

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/subject-offerings/import/analyze',
        files={
            'file': (
                'subject-offerings.csv',
                'academic_year_label,semester,modality,edp_code,subject_code,faculty_school_id,'
                'subject_type,days,start_time,end_time,room\n'
                '2025-2026,1st Semester,Face-to-Face,00458,IT-DSTRUC21,07777123,Standard,'
                'MWF,08:00,09:00,RM-202\n',
                'text/csv',
            )
        },
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_subject_offerings_import_analysis(db_session, session_id=session_id)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/subject-offerings/import/apply',
        json={
            'sessionId': session_id,
            'duplicateMode': 'replace',
            'instructorConflictMode': 'skip_affected',
        },
    )
    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    await _run_subject_offerings_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/subject-offerings/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    assert session_response.json()['result']['offeringsSkipped'] == 1
    created_offering = await db_session.scalar(
        select(SubjectOffering).where(
            SubjectOffering.university_id == university_id,
            SubjectOffering.edp_code == '00458',
        )
    )
    assert created_offering is None


@pytest.mark.asyncio
async def test_analyze_subject_offerings_import_flags_invalid_values(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)

    csv_payload = (
        'academic_year_label,semester,modality,edp_code,subject_code,faculty_school_id,subject_type,days,start_time,end_time,room\n'
        '2025-2026,1st Semester,Unknown,00016,CHEM101,20240021,BadType,MWF,09:00,08:00,\n'
    )
    response = await api_client.post(
        '/api/v1/university-admin/university-setup/subject-offerings/import/analyze',
        files={'file': ('subject-offerings.csv', csv_payload, 'text/csv')},
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']
    await _run_subject_offerings_import_analysis(db_session, session_id=session_id)
    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/subject-offerings/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    assert session_response.json()['errorCount'] == 1


@pytest.mark.asyncio
async def test_apply_subject_offerings_import_replaces_duplicates(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    faculty = await _seed_faculty(
        db_session,
        admin_context=admin_context,
        roles=roles,
        username='replace-faculty',
    )
    faculty.school_id = '20240021'
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='CHEM101',
        descriptive_title='General Chemistry',
    )
    next_subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='HRM35',
        descriptive_title='Hospitality Management Operations',
    )
    next_subject_id = next_subject.id
    term_id = await _first_school_term_id(db_session, university_id=admin_context.university.id)
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    hybrid_modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.HYBRID).limit(1)
    )
    existing = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=term_id,
        modality_id=modality_id,
        edp_code='00016',
        subject_type=SubjectType.STANDARD,
        days='MWF',
        room='RM-201',
    )
    db_session.add(existing)
    await db_session.commit()
    existing_id = existing.id

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/subject-offerings/import/analyze',
        files={
            'file': (
                'subject-offerings.csv',
                'academic_year_label,semester,modality,edp_code,subject_code,faculty_school_id,subject_type,days,start_time,end_time,room\n'
                '2025-2026,1st Semester,Hybrid,00016,HRM35,20240021,Lab,TTh,13:00,15:00,HRM-LAB\n',
                'text/csv',
            )
        },
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_subject_offerings_import_analysis(db_session, session_id=session_id)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/subject-offerings/import/apply',
        json={'sessionId': session_id, 'duplicateMode': 'replace'},
    )
    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    await _run_subject_offerings_import_apply(db_session, session_id=session_id)
    db_session.expire_all()
    refreshed = await db_session.get(SubjectOffering, existing_id)
    assert refreshed is not None
    assert refreshed.subject_id == next_subject_id
    assert refreshed.modality_id == hybrid_modality_id
    assert refreshed.subject_type == SubjectType.LAB


@pytest.mark.asyncio
async def test_apply_subject_offerings_import_skips_duplicates(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    faculty = await _seed_faculty(
        db_session,
        admin_context=admin_context,
        roles=roles,
        username='skip-faculty',
    )
    faculty.school_id = '20240021'
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='CHEM101',
        descriptive_title='General Chemistry',
    )
    term_id = await _first_school_term_id(db_session, university_id=admin_context.university.id)
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    existing = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=term_id,
        modality_id=modality_id,
        edp_code='00016',
        subject_type=SubjectType.STANDARD,
        days='MWF',
        room='RM-201',
    )
    db_session.add(existing)
    await db_session.commit()
    existing_id = existing.id

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/subject-offerings/import/analyze',
        files={
            'file': (
                'subject-offerings.csv',
                'academic_year_label,semester,modality,edp_code,subject_code,faculty_school_id,'
                'subject_type,days,start_time,end_time,room\n'
                '2025-2026,1st Semester,Hybrid,00016,CHEM101,20240021,Lab,TTh,13:00,'
                '15:00,HRM-LAB\n',
                'text/csv',
            )
        },
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_subject_offerings_import_analysis(db_session, session_id=session_id)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/subject-offerings/import/apply',
        json={'sessionId': session_id, 'duplicateMode': 'skip'},
    )
    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    await _run_subject_offerings_import_apply(db_session, session_id=session_id)
    refreshed = await db_session.get(SubjectOffering, existing_id)
    assert refreshed is not None
    assert refreshed.room == 'RM-201'
