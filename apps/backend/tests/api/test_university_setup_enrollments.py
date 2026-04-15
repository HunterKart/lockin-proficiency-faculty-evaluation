from __future__ import annotations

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

from .conftest import AdminContext, login_admin


async def _run_enrollment_import_analysis(
    db_session: AsyncSession,
    *,
    session_id: int,
) -> None:
    await UniversitySetupService(db_session).run_enrollment_import_analysis_session(
        session_id=session_id
    )
    db_session.expire_all()


async def _run_enrollment_import_apply(
    db_session: AsyncSession,
    *,
    session_id: int,
) -> None:
    await UniversitySetupService(db_session).run_enrollment_import_apply_session(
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


async def _seed_user_with_role(
    db_session: AsyncSession,
    *,
    admin_context: AdminContext,
    roles,
    role_name: RoleName,
    username: str,
    school_id: str,
    first_name: str,
    last_name: str,
) -> User:
    user = User(
        university_id=admin_context.university.id,
        school_id=school_id,
        first_name=first_name,
        last_name=last_name,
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
    db_session.add(UserRole(user_id=user.id, role_id=roles[role_name].id))
    await db_session.commit()
    await db_session.refresh(user)
    return user


@pytest.mark.asyncio
async def test_analyze_enrollment_import_returns_preview_and_duplicates(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    student = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.enrollment',
        school_id='23210792',
        first_name='Maria',
        last_name='Delos Santos',
    )
    faculty = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        username='faculty.enrollment',
        school_id='20240021',
        first_name='Faye',
        last_name='Faculty',
    )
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
    offering = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=term_id,
        modality_id=modality_id,
        edp_code='16',
        subject_type=SubjectType.STANDARD,
        days='MWF',
        room='RM-201',
    )
    db_session.add(offering)
    await db_session.flush()
    db_session.add(
        Enrollment(
            university_id=admin_context.university.id,
            student_id=student.id,
            subject_offering_id=offering.id,
        )
    )
    await db_session.commit()

    csv_payload = 'student_school_id,edp_code\n23210792,16\n23210793,999\n'
    response = await api_client.post(
        '/api/v1/university-admin/university-setup/enrollments/import/analyze',
        files={'file': ('enrollments.csv', csv_payload, 'text/csv')},
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']
    await _run_enrollment_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/enrollments/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    body = session_response.json()
    assert body['rowsDetected'] == 2
    assert body['warningCount'] == 1
    assert body['errorCount'] == 1
    assert body['duplicateMatches'][0]['studentSchoolId'] == '23210792'


@pytest.mark.asyncio
async def test_apply_enrollment_import_creates_enrollments(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    student = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.apply',
        school_id='23210814',
        first_name='Lia',
        last_name='Ramos',
    )
    faculty = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        username='faculty.apply',
        school_id='20240031',
        first_name='Nina',
        last_name='Garcia',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='HRM35',
        descriptive_title='Hospitality Management Operations',
    )
    term_id = await _first_school_term_id(db_session, university_id=admin_context.university.id)
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.HYBRID).limit(1)
    )
    offering = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=term_id,
        modality_id=modality_id,
        edp_code='452',
        subject_type=SubjectType.LAB,
        days='TTH',
        room='LAB-1',
    )
    db_session.add(offering)
    await db_session.commit()
    university_id = admin_context.university.id
    student_id = student.id
    offering_id = offering.id

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/enrollments/import/analyze',
        files={
            'file': ('enrollments.csv', 'student_school_id,edp_code\n23210814,452\n', 'text/csv')
        },
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_enrollment_import_analysis(db_session, session_id=session_id)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/enrollments/import/apply',
        json={'sessionId': session_id},
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    await _run_enrollment_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/enrollments/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    body = session_response.json()['result']
    assert body['enrollmentsCreated'] == 1

    enrollment = await db_session.scalar(
        select(Enrollment).where(
            Enrollment.university_id == university_id,
            Enrollment.student_id == student_id,
            Enrollment.subject_offering_id == offering_id,
        )
    )
    assert enrollment is not None


@pytest.mark.asyncio
async def test_list_enrollments_supports_current_scope_and_option_omission(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    current_student = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.current.scope',
        school_id='24000001',
        first_name='Cora',
        last_name='Current',
    )
    old_student = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.old.scope',
        school_id='24000002',
        first_name='Owen',
        last_name='Old',
    )
    faculty = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        username='faculty.scope',
        school_id='24000003',
        first_name='Faye',
        last_name='Faculty',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='SCOPE101',
        descriptive_title='Scoped Enrollment Subject',
    )
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    old_term_id = await _first_school_term_id(db_session, university_id=admin_context.university.id)
    current_term_id = await _latest_school_term_id(
        db_session,
        university_id=admin_context.university.id,
    )
    old_offering = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=old_term_id,
        modality_id=modality_id,
        edp_code='OLD-ENR',
        subject_type=SubjectType.STANDARD,
    )
    current_offering = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=current_term_id,
        modality_id=modality_id,
        edp_code='CUR-ENR',
        subject_type=SubjectType.STANDARD,
    )
    db_session.add_all([old_offering, current_offering])
    await db_session.flush()
    db_session.add_all(
        [
            Enrollment(
                university_id=admin_context.university.id,
                student_id=old_student.id,
                subject_offering_id=old_offering.id,
            ),
            Enrollment(
                university_id=admin_context.university.id,
                student_id=current_student.id,
                subject_offering_id=current_offering.id,
            ),
        ]
    )
    await db_session.commit()

    response = await api_client.get(
        '/api/v1/university-admin/university-setup/enrollments',
        params={'currentOnly': 'true', 'includeOptions': 'false'},
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert [item['edpCode'] for item in body['enrollments']] == ['CUR-ENR']
    assert body['students'] == []
    assert body['subjectOfferings'] == []


@pytest.mark.asyncio
async def test_list_enrollments_supports_multi_token_search_across_names_and_subjects(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    student = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.search',
        school_id='23210888',
        first_name='Maria',
        last_name='Delos Santos',
    )
    faculty = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        username='faculty.search',
        school_id='20240888',
        first_name='Nina',
        last_name='Garcia',
    )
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
    offering = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=term_id,
        modality_id=modality_id,
        edp_code='616',
        subject_type=SubjectType.STANDARD,
        days='MWF',
        room='RM-616',
    )
    db_session.add(offering)
    await db_session.flush()
    db_session.add(
        Enrollment(
            university_id=admin_context.university.id,
            student_id=student.id,
            subject_offering_id=offering.id,
        )
    )
    await db_session.commit()

    name_response = await api_client.get(
        '/api/v1/university-admin/university-setup/enrollments',
        params={'q': 'Maria Santos'},
    )
    assert name_response.status_code == status.HTTP_200_OK, name_response.text
    assert [item['studentSchoolId'] for item in name_response.json()['enrollments']] == ['23210888']

    mixed_response = await api_client.get(
        '/api/v1/university-admin/university-setup/enrollments',
        params={'q': 'Chem Garcia'},
    )
    assert mixed_response.status_code == status.HTTP_200_OK, mixed_response.text
    assert [item['edpCode'] for item in mixed_response.json()['enrollments']] == ['616']


@pytest.mark.asyncio
async def test_enrollment_lookup_endpoints_return_capped_filtered_options(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.lookup',
        school_id='24009991',
        first_name='Lookup',
        last_name='Student',
    )
    faculty = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        username='faculty.lookup',
        school_id='24009992',
        first_name='Nora',
        last_name='Lookup',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='LOOK101',
        descriptive_title='Lookup Subject',
    )
    term_id = await _latest_school_term_id(
        db_session,
        university_id=admin_context.university.id,
    )
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    offering = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=term_id,
        modality_id=modality_id,
        edp_code='LOOK-EDP',
        subject_type=SubjectType.STANDARD,
        room='Lookup Room',
    )
    db_session.add(offering)
    await db_session.commit()

    student_response = await api_client.get(
        '/api/v1/university-admin/university-setup/enrollments/student-options',
        params={'q': 'Lookup Student', 'limit': 5},
    )
    assert student_response.status_code == status.HTTP_200_OK, student_response.text
    assert [item['schoolId'] for item in student_response.json()['students']] == ['24009991']

    offering_response = await api_client.get(
        '/api/v1/university-admin/university-setup/enrollments/subject-offering-options',
        params={'q': 'LOOK Nora', 'currentOnly': 'true', 'limit': 5},
    )
    assert offering_response.status_code == status.HTTP_200_OK, offering_response.text
    assert [item['edpCode'] for item in offering_response.json()['subjectOfferings']] == [
        'LOOK-EDP'
    ]


@pytest.mark.asyncio
async def test_enrollment_crud_archives_and_restores(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    student = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.crud',
        school_id='23210999',
        first_name='Ana',
        last_name='Santos',
    )
    faculty = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        username='faculty.crud',
        school_id='20240111',
        first_name='Paolo',
        last_name='Reyes',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='ENG201',
        descriptive_title='Technical Communication',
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
        edp_code='701',
        subject_type=SubjectType.STANDARD,
        days='MWF',
        room='RM-301',
    )
    db_session.add(offering)
    await db_session.commit()

    create_response = await api_client.post(
        '/api/v1/university-admin/university-setup/enrollments',
        json={'studentId': student.id, 'subjectOfferingId': offering.id},
    )
    assert create_response.status_code == status.HTTP_201_CREATED, create_response.text
    enrollment_id = create_response.json()['id']
    assert create_response.json()['academicTermLabel']

    list_response = await api_client.get('/api/v1/university-admin/university-setup/enrollments')
    assert list_response.status_code == status.HTTP_200_OK, list_response.text
    assert any(item['id'] == enrollment_id for item in list_response.json()['enrollments'])

    archive_response = await api_client.delete(
        f'/api/v1/university-admin/university-setup/enrollments/{enrollment_id}'
    )
    assert archive_response.status_code == status.HTTP_204_NO_CONTENT, archive_response.text

    archived_list_response = await api_client.get(
        '/api/v1/university-admin/university-setup/enrollments',
        params={'status': 'archived'},
    )
    assert archived_list_response.status_code == status.HTTP_200_OK, archived_list_response.text
    assert any(item['id'] == enrollment_id for item in archived_list_response.json()['enrollments'])

    restore_response = await api_client.post(
        f'/api/v1/university-admin/university-setup/enrollments/{enrollment_id}/restore'
    )
    assert restore_response.status_code == status.HTTP_200_OK, restore_response.text
    assert restore_response.json()['archivedAt'] is None


@pytest.mark.asyncio
async def test_enrollment_import_history_lists_only_real_import_sessions(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.session',
        school_id='2025101',
        first_name='Import',
        last_name='Student',
    )
    faculty = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        username='faculty.session',
        school_id='20240055',
        first_name='Import',
        last_name='Faculty',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='CC-DASTRUC21',
        descriptive_title='Data Structures',
    )
    term = await db_session.scalar(
        select(SchoolTerm)
        .where(SchoolTerm.university_id == admin_context.university.id)
        .order_by(SchoolTerm.id.asc())
        .limit(1)
    )
    assert term is not None
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    offering = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=term.id,
        modality_id=modality_id,
        edp_code='49626',
        subject_type=SubjectType.STANDARD,
        days='MWF',
        room='RM-201',
    )
    db_session.add(offering)
    await db_session.commit()

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/enrollments/import/analyze',
        files={
            'file': ('enrollments.csv', 'student_school_id,edp_code\n2025101,49626\n', 'text/csv')
        },
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_enrollment_import_analysis(db_session, session_id=session_id)

    response = await api_client.get(
        '/api/v1/university-admin/university-setup/import-sessions',
        params={'type': 'enrollments', 'page': 1, 'pageSize': 5},
    )
    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert [item['sessionId'] for item in body['items']] == [session_id]
    assert body['items'][0]['sourceFilename'] == 'enrollments.csv'
    assert body['items'][0]['rowsDetected'] == 1
    assert body['items'][0]['createdByDisplayName']
    assert body['summary']['totalCount'] == 1
    assert body['summary']['readyForReviewCount'] == 1


@pytest.mark.asyncio
async def test_enrollment_import_history_search_supports_creator_name_and_session_id(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    creator_name = f'{admin_context.user.first_name} {admin_context.user.last_name}'
    await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.history',
        school_id='2025301',
        first_name='Import',
        last_name='Student',
    )
    faculty = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        username='faculty.history',
        school_id='2024301',
        first_name='Import',
        last_name='Faculty',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='BIO101',
        descriptive_title='General Biology',
    )
    term = await db_session.scalar(
        select(SchoolTerm)
        .where(SchoolTerm.university_id == admin_context.university.id)
        .order_by(SchoolTerm.id.asc())
        .limit(1)
    )
    assert term is not None
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    offering = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=term.id,
        modality_id=modality_id,
        edp_code='301',
        subject_type=SubjectType.STANDARD,
        days='TTH',
        room='RM-301',
    )
    db_session.add(offering)
    await db_session.commit()

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/enrollments/import/analyze',
        files={
            'file': ('enrollments.csv', 'student_school_id,edp_code\n2025301,301\n', 'text/csv')
        },
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_enrollment_import_analysis(db_session, session_id=session_id)

    creator_response = await api_client.get(
        '/api/v1/university-admin/university-setup/import-sessions',
        params={
            'type': 'enrollments',
            'q': creator_name,
            'page': 1,
            'pageSize': 5,
        },
    )
    assert creator_response.status_code == status.HTTP_200_OK, creator_response.text
    assert [item['sessionId'] for item in creator_response.json()['items']] == [session_id]

    id_response = await api_client.get(
        '/api/v1/university-admin/university-setup/import-sessions',
        params={'type': 'enrollments', 'q': f'enrollment {session_id}', 'page': 1, 'pageSize': 5},
    )
    assert id_response.status_code == status.HTTP_200_OK, id_response.text
    assert [item['sessionId'] for item in id_response.json()['items']] == [session_id]


@pytest.mark.asyncio
async def test_enrollment_import_history_stays_empty_without_real_import_sessions(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    student = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.liveonly',
        school_id='23210999',
        first_name='Live',
        last_name='Student',
    )
    faculty = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        username='faculty.liveonly',
        school_id='20249999',
        first_name='Live',
        last_name='Faculty',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='ENG201',
        descriptive_title='Technical Writing',
    )
    term = await db_session.scalar(
        select(SchoolTerm)
        .where(SchoolTerm.university_id == admin_context.university.id)
        .order_by(SchoolTerm.id.asc())
        .limit(1)
    )
    assert term is not None
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    offering = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=term.id,
        modality_id=modality_id,
        edp_code='108',
        subject_type=SubjectType.STANDARD,
        days='MW',
        room='RM-108',
    )
    db_session.add(offering)
    await db_session.flush()
    db_session.add(
        Enrollment(
            university_id=admin_context.university.id,
            student_id=student.id,
            subject_offering_id=offering.id,
        )
    )
    await db_session.commit()

    response = await api_client.get(
        '/api/v1/university-admin/university-setup/import-sessions',
        params={'type': 'enrollments', 'page': 1, 'pageSize': 5},
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert body['items'] == []
    assert body['summary']['totalCount'] == 0
