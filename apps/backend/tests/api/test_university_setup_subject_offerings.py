from __future__ import annotations

import pytest
from fastapi import status
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.academic import Enrollment, Modality, ModalityName, SchoolTerm, Subject, SubjectOffering, SubjectType
from app.models.role import RoleName
from app.models.user import User, UserStatus
from app.models.user_role import UserRole

from .conftest import AdminContext, _seed_tenant_school_years, login_admin


async def _first_school_term_id(db_session: AsyncSession, *, university_id: int) -> int:
    term_id = await db_session.scalar(
        select(SchoolTerm.id)
        .where(SchoolTerm.university_id == university_id)
        .order_by(SchoolTerm.id.asc())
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

    response = await api_client.get('/api/v1/university-admin/university-setup/subject-offerings')

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert [item['edpCode'] for item in body['offerings']] == ['49626']
    assert any(item['courseCode'] == 'CC-DASTRUC21' for item in body['subjects'])
    assert any(item['id'] == faculty.id for item in body['faculty'])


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
        f"/api/v1/university-admin/university-setup/subject-offerings/{created['id']}",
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
        f"/api/v1/university-admin/university-setup/subject-offerings/{created['id']}"
    )
    assert delete_response.status_code == status.HTTP_204_NO_CONTENT, delete_response.text
    assert await db_session.get(SubjectOffering, created['id']) is None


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
    assert cross_tenant_response.status_code == status.HTTP_404_NOT_FOUND, cross_tenant_response.text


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
