from __future__ import annotations

from types import SimpleNamespace

import app.services.enrollment_listing as enrollment_listing_module
import app.services.university_setup as university_setup_module
import app.services.university_setup_imports as university_setup_imports_module
import pytest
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
)
from app.models.department import Department
from app.models.enrollment_listing import EnrollmentListing, EnrollmentTermSummaryProjection
from app.models.major_department import MajorDepartment
from app.models.program import Program
from app.models.role import RoleName
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.schemas.university_setup import (
    DepartmentUpdateRequest,
    EnrollmentCreateRequest,
    ProgramUpdateRequest,
    SubjectOfferingUpdateRequest,
    SubjectUpdateRequest,
)
from app.schemas.university_setup_users import UniversitySetupUserUpdateRequest
from app.services.enrollment_listing import EnrollmentListingSyncService
from app.services.university_setup import UniversitySetupService
from app.services.university_setup_users import UniversitySetupUsersService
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


async def _refresh_enrollment_listing(db_session: AsyncSession, *, university_id: int) -> None:
    await EnrollmentListingSyncService(db_session).refresh_university(university_id=university_id)
    await db_session.commit()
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


async def _load_term_summary_projection(
    db_session: AsyncSession,
    *,
    school_term_id: int,
) -> EnrollmentTermSummaryProjection | None:
    return await db_session.scalar(
        select(EnrollmentTermSummaryProjection).where(
            EnrollmentTermSummaryProjection.school_term_id == school_term_id
        )
    )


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
            'file': (
                'enrollments.csv',
                'student_school_id,edp_code\n23210814,452\n',
                'text/csv',
            )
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
async def test_enrollment_import_analysis_persists_preview_rows_across_batches(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        university_setup_imports_module,
        'settings',
        SimpleNamespace(
            university_setup_import_batch_size=1,
            university_setup_import_staging_ttl_seconds=24 * 60 * 60,
        ),
    )
    await login_admin(api_client, admin_context)
    await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.analysis.batch',
        school_id='24100001',
        first_name='Ava',
        last_name='Batch',
    )
    faculty = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        username='faculty.analysis.batch',
        school_id='24100002',
        first_name='Faye',
        last_name='Chunk',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='ANL101',
        descriptive_title='Analysis Batch Subject',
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
            edp_code='ANL-1',
            subject_type=SubjectType.STANDARD,
            days='MWF',
            room='RM-301',
        )
    )
    await db_session.commit()

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/enrollments/import/analyze',
        files={
            'file': (
                'enrollments.csv',
                'student_school_id,edp_code\n24100001,ANL-1\n24109999,BAD-EDP\n',
                'text/csv',
            )
        },
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_enrollment_import_analysis(db_session, session_id=session_id)

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/enrollments/import/sessions/{session_id}/rows',
        params={'page': 1, 'pageSize': 5, 'status': 'all'},
    )
    assert rows_response.status_code == status.HTTP_200_OK, rows_response.text
    body = rows_response.json()
    assert [row['rowNumber'] for row in body['rows']] == [2, 3]
    assert body['rows'][0]['studentName'] == 'Ava Batch'
    assert body['rows'][1]['status'] == 'error'


@pytest.mark.asyncio
async def test_apply_enrollment_import_creates_listings_across_batches(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    patched_settings = SimpleNamespace(university_setup_import_batch_size=1)
    monkeypatch.setattr(university_setup_module, 'settings', patched_settings)
    monkeypatch.setattr(enrollment_listing_module, 'settings', patched_settings)

    await login_admin(api_client, admin_context)
    university_id = admin_context.university.id
    first_student = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.apply.batch.1',
        school_id='24110001',
        first_name='Lia',
        last_name='BatchOne',
    )
    second_student = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.apply.batch.2',
        school_id='24110002',
        first_name='Mia',
        last_name='BatchTwo',
    )
    faculty = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        username='faculty.apply.batch',
        school_id='24110003',
        first_name='Nina',
        last_name='Chunk',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='APL101',
        descriptive_title='Apply Batch Subject',
    )
    first_student_school_id = first_student.school_id
    second_student_school_id = second_student.school_id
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
        edp_code='APL-1',
        subject_type=SubjectType.LAB,
        days='TTH',
        room='LAB-2',
    )
    db_session.add(offering)
    await db_session.commit()

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/enrollments/import/analyze',
        files={
            'file': (
                'enrollments.csv',
                'student_school_id,edp_code\n24110001,APL-1\n24110002,APL-1\n',
                'text/csv',
            )
        },
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_enrollment_import_analysis(db_session, session_id=session_id)

    apply_response = await api_client.post(
        '/api/v1/university-admin/university-setup/enrollments/import/apply',
        json={'sessionId': session_id},
    )
    assert apply_response.status_code == status.HTTP_202_ACCEPTED, apply_response.text
    await _run_enrollment_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/enrollments/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    assert session_response.json()['result']['enrollmentsCreated'] == 2

    listings = (
        (
            await db_session.execute(
                select(EnrollmentListing).where(EnrollmentListing.university_id == university_id)
            )
        )
        .scalars()
        .all()
    )
    assert {listing.student_school_id for listing in listings} == {
        first_student_school_id,
        second_student_school_id,
    }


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
    await _refresh_enrollment_listing(db_session, university_id=admin_context.university.id)

    response = await api_client.get(
        '/api/v1/university-admin/university-setup/enrollments',
        params={'currentOnly': 'true', 'includeOptions': 'false'},
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert [item['edpCode'] for item in body['enrollments']] == ['CUR-ENR']
    assert body['students'] == []
    assert body['subjectOfferings'] == []
    assert body['scopeMeta']['hasAnyRecords'] is True
    assert body['scopeMeta']['currentScopeHasRecords'] is True
    assert body['scopeMeta']['recommendedDefaultTermFilter'] == 'current'
    assert body['scopeMeta']['latestTermWithData']['schoolTermId'] == current_term_id


@pytest.mark.asyncio
async def test_list_enrollments_scope_meta_falls_back_to_latest_term_with_data(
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
        username='student.enrollment.history.only',
        school_id='24000011',
        first_name='Harper',
        last_name='History',
    )
    faculty = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        username='faculty.enrollment.history.only',
        school_id='24000012',
        first_name='Fiona',
        last_name='Fallback',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='HIST201',
        descriptive_title='Historical Enrollment Subject',
    )
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    old_term_id = await _first_school_term_id(db_session, university_id=admin_context.university.id)
    old_offering = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=old_term_id,
        modality_id=modality_id,
        edp_code='OLD-HIST-ENR',
        subject_type=SubjectType.STANDARD,
    )
    db_session.add(old_offering)
    await db_session.flush()
    db_session.add(
        Enrollment(
            university_id=admin_context.university.id,
            student_id=student.id,
            subject_offering_id=old_offering.id,
        )
    )
    await db_session.commit()
    await _refresh_enrollment_listing(db_session, university_id=admin_context.university.id)

    response = await api_client.get('/api/v1/university-admin/university-setup/enrollments')

    assert response.status_code == status.HTTP_200_OK, response.text
    scope_meta = response.json()['scopeMeta']
    assert scope_meta['hasAnyRecords'] is True
    assert scope_meta['currentScopeHasRecords'] is False
    assert scope_meta['recommendedDefaultTermFilter'] == str(old_term_id)
    assert scope_meta['latestTermWithData']['schoolTermId'] == old_term_id


@pytest.mark.asyncio
async def test_list_enrollment_terms_groups_records_by_term(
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
        username='student.terms.current',
        school_id='24010001',
        first_name='Cara',
        last_name='Current',
    )
    old_student = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.terms.old',
        school_id='24010002',
        first_name='Hera',
        last_name='History',
    )
    faculty = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        username='faculty.terms',
        school_id='24010003',
        first_name='Felix',
        last_name='Faculty',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='TERM101',
        descriptive_title='Enrollment Term Summary Subject',
    )
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    assert modality_id is not None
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
        edp_code='TERM-OLD',
        subject_type=SubjectType.STANDARD,
    )
    current_offering = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=current_term_id,
        modality_id=modality_id,
        edp_code='TERM-CUR',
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
    await _refresh_enrollment_listing(db_session, university_id=admin_context.university.id)

    response = await api_client.get('/api/v1/university-admin/university-setup/enrollments/terms')

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert [item['schoolTermId'] for item in body['terms']] == [
        current_term_id,
        old_term_id,
    ]
    assert body['terms'][0]['termState'] == 'current'
    assert body['terms'][0]['recordCount'] == 1
    assert body['terms'][1]['termState'] == 'historical'
    assert body['terms'][1]['recordCount'] == 1


@pytest.mark.asyncio
async def test_enrollment_term_detail_and_records_return_read_only_rows(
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
        username='student.term.detail',
        school_id='24010011',
        first_name='Mia',
        last_name='Rivera',
    )
    faculty = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        username='faculty.term.detail',
        school_id='24010012',
        first_name='Lina',
        last_name='Cruz',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='BIO105',
        descriptive_title='Cell Biology',
    )
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    assert modality_id is not None
    old_term_id = await _first_school_term_id(db_session, university_id=admin_context.university.id)
    offering = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=old_term_id,
        modality_id=modality_id,
        edp_code='BIO-777',
        subject_type=SubjectType.LAB,
        days='TTH',
        room='LAB-7',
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
    await _refresh_enrollment_listing(db_session, university_id=admin_context.university.id)

    detail_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/enrollments/terms/{old_term_id}'
    )
    assert detail_response.status_code == status.HTTP_200_OK, detail_response.text
    detail = detail_response.json()['term']
    assert detail['schoolTermId'] == old_term_id
    assert detail['termState'] == 'historical'
    assert detail['recordCount'] == 1

    records_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/enrollments/terms/{old_term_id}/records',
        params={'q': 'Rivera'},
    )
    assert records_response.status_code == status.HTTP_200_OK, records_response.text
    records = records_response.json()['records']
    assert len(records) == 1
    assert records[0]['studentSchoolId'] == '24010011'
    assert records[0]['courseCode'] == 'BIO105'


@pytest.mark.asyncio
async def test_enrollment_summary_projection_stays_in_sync_for_create_archive_and_restore(
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    university_id = int(admin_context.university.id)
    actor_user_id = int(admin_context.user.id)
    student = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.term.sync',
        school_id='24010021',
        first_name='Ana',
        last_name='Lopez',
    )
    faculty = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        username='faculty.term.sync',
        school_id='24010022',
        first_name='Liza',
        last_name='Tan',
    )
    subject = await _seed_subject(
        db_session,
        university_id=university_id,
        course_code='STAT101',
        descriptive_title='Statistics',
    )
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    assert modality_id is not None
    term_id = await _first_school_term_id(db_session, university_id=university_id)
    offering = SubjectOffering(
        university_id=university_id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=term_id,
        modality_id=modality_id,
        edp_code='STAT-101',
        subject_type=SubjectType.STANDARD,
        days='MWF',
        start_time=None,
        end_time=None,
        room='RM-301',
    )
    db_session.add(offering)
    await db_session.commit()

    setup_service = UniversitySetupService(db_session)
    created = await setup_service.create_enrollment(
        university_id=university_id,
        payload=EnrollmentCreateRequest(
            student_id=int(student.id),
            subject_offering_id=int(offering.id),
        ),
    )
    db_session.expire_all()

    summary = await _load_term_summary_projection(db_session, school_term_id=term_id)
    assert summary is not None
    assert summary.record_count == 1
    assert summary.active_record_count == 1
    assert summary.archived_record_count == 0

    await setup_service.archive_enrollment(
        university_id=university_id,
        enrollment_id=created.id,
        actor_user_id=actor_user_id,
    )
    db_session.expire_all()

    archived_summary = await _load_term_summary_projection(db_session, school_term_id=term_id)
    assert archived_summary is not None
    assert archived_summary.record_count == 1
    assert archived_summary.active_record_count == 0
    assert archived_summary.archived_record_count == 1

    await setup_service.restore_enrollment(
        university_id=university_id,
        enrollment_id=created.id,
    )
    db_session.expire_all()

    restored_summary = await _load_term_summary_projection(db_session, school_term_id=term_id)
    assert restored_summary is not None
    assert restored_summary.record_count == 1
    assert restored_summary.active_record_count == 1
    assert restored_summary.archived_record_count == 0


@pytest.mark.asyncio
async def test_enrollment_summary_projection_moves_when_subject_offering_term_changes(
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    university_id = int(admin_context.university.id)
    student = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.term.move',
        school_id='24010031',
        first_name='Ria',
        last_name='Santos',
    )
    faculty = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        username='faculty.term.move',
        school_id='24010032',
        first_name='Nora',
        last_name='Diaz',
    )
    subject = await _seed_subject(
        db_session,
        university_id=university_id,
        course_code='PHY101',
        descriptive_title='Physics',
    )
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    assert modality_id is not None
    old_term_id = await _first_school_term_id(db_session, university_id=university_id)
    new_term_id = await _latest_school_term_id(db_session, university_id=university_id)
    offering = SubjectOffering(
        university_id=university_id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=old_term_id,
        modality_id=modality_id,
        edp_code='PHY-101',
        subject_type=SubjectType.STANDARD,
        days='TTH',
        start_time=None,
        end_time=None,
        room='LAB-1',
    )
    db_session.add(offering)
    await db_session.commit()
    offering_id = int(offering.id)
    subject_id = int(subject.id)
    faculty_id = int(faculty.id)

    setup_service = UniversitySetupService(db_session)
    await setup_service.create_enrollment(
        university_id=university_id,
        payload=EnrollmentCreateRequest(
            student_id=int(student.id),
            subject_offering_id=offering_id,
        ),
    )
    db_session.expire_all()

    old_summary = await _load_term_summary_projection(db_session, school_term_id=old_term_id)
    assert old_summary is not None
    assert old_summary.record_count == 1
    assert await _load_term_summary_projection(db_session, school_term_id=new_term_id) is None

    await setup_service.update_subject_offering(
        university_id=university_id,
        offering_id=offering_id,
        payload=SubjectOfferingUpdateRequest(
            edp_code='PHY-101',
            subject_id=subject_id,
            faculty_id=faculty_id,
            school_term_id=new_term_id,
            modality_id=int(modality_id),
            subject_type=SubjectType.STANDARD.value,
            days='TTH',
            start_time='08:00',
            end_time='09:30',
            room='LAB-1',
        ),
    )
    db_session.expire_all()

    assert await _load_term_summary_projection(db_session, school_term_id=old_term_id) is None
    moved_summary = await _load_term_summary_projection(db_session, school_term_id=new_term_id)
    assert moved_summary is not None
    assert moved_summary.record_count == 1
    assert moved_summary.active_record_count == 1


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
    await _refresh_enrollment_listing(db_session, university_id=admin_context.university.id)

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
async def test_closed_term_enrollment_archive_preview_lists_only_closed_terms(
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
        username='student.archive.preview.current',
        school_id='24001001',
        first_name='Current',
        last_name='Student',
    )
    closed_student = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.archive.preview.closed',
        school_id='24001002',
        first_name='Closed',
        last_name='Student',
    )
    faculty = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        username='faculty.archive.preview',
        school_id='24001003',
        first_name='Faye',
        last_name='Faculty',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='ARCH101',
        descriptive_title='Archive Preview Subject',
    )
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    assert modality_id is not None
    closed_term = await db_session.scalar(
        select(SchoolTerm)
        .join(SchoolYear, SchoolYear.id == SchoolTerm.school_year_id)
        .where(
            SchoolTerm.university_id == admin_context.university.id,
            SchoolYear.year_end < now().year,
        )
        .order_by(SchoolYear.year_end.desc(), SchoolTerm.id.desc())
        .limit(1)
    )
    current_term = await db_session.scalar(
        select(SchoolTerm)
        .join(SchoolYear, SchoolYear.id == SchoolTerm.school_year_id)
        .where(
            SchoolTerm.university_id == admin_context.university.id,
            SchoolYear.year_end >= now().year,
        )
        .order_by(SchoolYear.year_end.desc(), SchoolTerm.id.desc())
        .limit(1)
    )
    assert closed_term is not None
    assert current_term is not None
    closed_year = await db_session.get(SchoolYear, closed_term.school_year_id)
    assert closed_year is not None
    closed_term_id = int(closed_term.id)
    closed_term_label = (
        f'{closed_year.year_start}-{closed_year.year_end} · {closed_term.semester.value}'
    )
    closed_offering = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=closed_term_id,
        modality_id=modality_id,
        edp_code='ARCH-CLOSED',
        subject_type=SubjectType.STANDARD,
    )
    current_offering = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=current_term.id,
        modality_id=modality_id,
        edp_code='ARCH-CURRENT',
        subject_type=SubjectType.STANDARD,
    )
    db_session.add_all([closed_offering, current_offering])
    await db_session.flush()
    db_session.add_all(
        [
            Enrollment(
                university_id=admin_context.university.id,
                student_id=closed_student.id,
                subject_offering_id=closed_offering.id,
            ),
            Enrollment(
                university_id=admin_context.university.id,
                student_id=current_student.id,
                subject_offering_id=current_offering.id,
            ),
        ]
    )
    await db_session.commit()
    await _refresh_enrollment_listing(db_session, university_id=admin_context.university.id)

    response = await api_client.get(
        '/api/v1/university-admin/university-setup/enrollments/closed-term-archive-preview'
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert body['totalEligibleEnrollments'] == 1
    assert body['terms'] == [
        {
            'schoolTermId': closed_term_id,
            'academicTermLabel': closed_term_label,
            'activeEnrollmentCount': 1,
        }
    ]


@pytest.mark.asyncio
async def test_closed_term_enrollment_archive_moves_only_selected_term_to_cold_path(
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
        username='student.archive.batch.current',
        school_id='24002001',
        first_name='Current',
        last_name='Student',
    )
    closed_student_a = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.archive.batch.closed.a',
        school_id='24002002',
        first_name='Closed',
        last_name='Alpha',
    )
    closed_student_b = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.archive.batch.closed.b',
        school_id='24002003',
        first_name='Closed',
        last_name='Beta',
    )
    faculty = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        username='faculty.archive.batch',
        school_id='24002004',
        first_name='Faye',
        last_name='Faculty',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='ARCH201',
        descriptive_title='Archive Batch Subject',
    )
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    assert modality_id is not None
    closed_term = await db_session.scalar(
        select(SchoolTerm)
        .join(SchoolYear, SchoolYear.id == SchoolTerm.school_year_id)
        .where(
            SchoolTerm.university_id == admin_context.university.id,
            SchoolYear.year_end < now().year,
        )
        .order_by(SchoolYear.year_end.desc(), SchoolTerm.id.desc())
        .limit(1)
    )
    current_term = await db_session.scalar(
        select(SchoolTerm)
        .join(SchoolYear, SchoolYear.id == SchoolTerm.school_year_id)
        .where(
            SchoolTerm.university_id == admin_context.university.id,
            SchoolYear.year_end >= now().year,
        )
        .order_by(SchoolYear.year_end.desc(), SchoolTerm.id.desc())
        .limit(1)
    )
    assert closed_term is not None
    assert current_term is not None
    closed_year = await db_session.get(SchoolYear, closed_term.school_year_id)
    assert closed_year is not None
    closed_term_id = int(closed_term.id)
    closed_term_label = (
        f'{closed_year.year_start}-{closed_year.year_end} · {closed_term.semester.value}'
    )
    closed_offering = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=closed_term_id,
        modality_id=modality_id,
        edp_code='ARCH-BATCH-CLOSED',
        subject_type=SubjectType.STANDARD,
    )
    current_offering = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=current_term.id,
        modality_id=modality_id,
        edp_code='ARCH-BATCH-CURRENT',
        subject_type=SubjectType.STANDARD,
    )
    db_session.add_all([closed_offering, current_offering])
    await db_session.flush()
    db_session.add_all(
        [
            Enrollment(
                university_id=admin_context.university.id,
                student_id=closed_student_a.id,
                subject_offering_id=closed_offering.id,
            ),
            Enrollment(
                university_id=admin_context.university.id,
                student_id=closed_student_b.id,
                subject_offering_id=closed_offering.id,
            ),
            Enrollment(
                university_id=admin_context.university.id,
                student_id=current_student.id,
                subject_offering_id=current_offering.id,
            ),
        ]
    )
    await db_session.commit()
    await _refresh_enrollment_listing(db_session, university_id=admin_context.university.id)

    active_before = await api_client.get(
        '/api/v1/university-admin/university-setup/enrollments',
        params={'status': 'active'},
    )
    assert active_before.status_code == status.HTTP_200_OK, active_before.text
    assert active_before.json()['pagination']['totalItems'] == 3

    archive_response = await api_client.post(
        '/api/v1/university-admin/university-setup/enrollments/closed-term-archive',
        json={'schoolTermId': closed_term_id},
    )

    assert archive_response.status_code == status.HTTP_200_OK, archive_response.text
    assert archive_response.json() == {
        'schoolTermId': closed_term_id,
        'academicTermLabel': closed_term_label,
        'archivedEnrollmentCount': 2,
    }

    active_after = await api_client.get(
        '/api/v1/university-admin/university-setup/enrollments',
        params={'status': 'active'},
    )
    assert active_after.status_code == status.HTTP_200_OK, active_after.text
    assert active_after.json()['pagination']['totalItems'] == 1
    assert [item['edpCode'] for item in active_after.json()['enrollments']] == [
        'ARCH-BATCH-CURRENT'
    ]

    archived_after = await api_client.get(
        '/api/v1/university-admin/university-setup/enrollments',
        params={'status': 'archived', 'schoolTermId': closed_term_id},
    )
    assert archived_after.status_code == status.HTTP_200_OK, archived_after.text
    assert archived_after.json()['pagination']['totalItems'] == 2
    assert {item['studentSchoolId'] for item in archived_after.json()['enrollments']} == {
        '24002002',
        '24002003',
    }

    preview_after = await api_client.get(
        '/api/v1/university-admin/university-setup/enrollments/closed-term-archive-preview'
    )
    assert preview_after.status_code == status.HTTP_200_OK, preview_after.text
    assert preview_after.json()['terms'] == []
    assert preview_after.json()['totalEligibleEnrollments'] == 0


@pytest.mark.asyncio
async def test_enrollment_listing_projection_stays_in_sync_with_related_updates(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    university_id = admin_context.university.id
    major_department_id = await db_session.scalar(
        select(MajorDepartment.id).where(MajorDepartment.university_id == university_id).limit(1)
    )
    if major_department_id is None:
        major_department = MajorDepartment(
            university_id=university_id,
            name='Science and Technology',
            code='SCI-TECH',
        )
        db_session.add(major_department)
        await db_session.flush()
        major_department_id = major_department.id

    department = Department(
        university_id=university_id,
        major_department_id=int(major_department_id),
        name='College of Science',
        short_name='SCI',
        head_user_id=None,
    )
    target_department = Department(
        university_id=university_id,
        major_department_id=int(major_department_id),
        name='College of Natural Sciences',
        short_name='CNS',
        head_user_id=None,
    )
    db_session.add_all([department, target_department])
    await db_session.flush()

    program = Program(
        university_id=university_id,
        department_id=department.id,
        name='BS Chemistry',
        program_code='BSCHEM',
    )
    target_program = Program(
        university_id=university_id,
        department_id=target_department.id,
        name='BS Biological Science',
        program_code='BSBIO',
    )
    db_session.add_all([program, target_program])
    await db_session.flush()
    department_id = int(department.id)
    target_department_id = int(target_department.id)
    program_id = int(program.id)
    target_program_id = int(target_program.id)

    student = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        username='student.projection',
        school_id='23211001',
        first_name='Maria',
        last_name='Santos',
    )
    faculty = await _seed_user_with_role(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        username='faculty.projection',
        school_id='20241001',
        first_name='Nina',
        last_name='Garcia',
    )
    student_id = int(student.id)
    faculty_id = int(faculty.id)
    student.department_id = department_id
    student.program_id = program_id
    faculty.department_id = department_id

    subject = await _seed_subject(
        db_session,
        university_id=university_id,
        course_code='CHEM101',
        descriptive_title='General Chemistry',
    )
    subject_id = int(subject.id)
    term_id = await _first_school_term_id(db_session, university_id=university_id)
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    assert modality_id is not None
    offering = SubjectOffering(
        university_id=university_id,
        subject_id=subject_id,
        faculty_id=faculty_id,
        school_term_id=term_id,
        modality_id=modality_id,
        edp_code='CHEM-16',
        subject_type=SubjectType.STANDARD,
        days='MWF',
        start_time=None,
        end_time=None,
        room='RM-101',
    )
    db_session.add(offering)
    await db_session.flush()
    offering_id = int(offering.id)
    db_session.add(
        Enrollment(
            university_id=university_id,
            student_id=student_id,
            subject_offering_id=offering_id,
        )
    )
    await db_session.commit()
    await _refresh_enrollment_listing(db_session, university_id=university_id)

    users_service = UniversitySetupUsersService(db_session)
    setup_service = UniversitySetupService(db_session)

    await users_service.update_user(
        university_id=university_id,
        user_id=student_id,
        payload=UniversitySetupUserUpdateRequest(
            school_id='23211999',
            role=RoleName.STUDENT.value,
            department_id=target_department_id,
            program_id=target_program_id,
            first_name='Mia',
            last_name='Rivera',
            middle_name=None,
        ),
    )
    await users_service.update_user(
        university_id=university_id,
        user_id=faculty_id,
        payload=UniversitySetupUserUpdateRequest(
            school_id='20241999',
            role=RoleName.FACULTY.value,
            department_id=target_department_id,
            program_id=None,
            first_name='Lina',
            last_name='Cruz',
            middle_name=None,
        ),
    )
    await setup_service.update_subject(
        university_id=university_id,
        subject_id=subject_id,
        payload=SubjectUpdateRequest(
            course_code='BIO105',
            descriptive_title='Cell Biology',
        ),
    )
    await setup_service.update_subject_offering(
        university_id=university_id,
        offering_id=offering_id,
        payload=SubjectOfferingUpdateRequest(
            edp_code='BIO-777',
            subject_id=subject_id,
            faculty_id=faculty_id,
            school_term_id=term_id,
            modality_id=int(modality_id),
            subject_type=SubjectType.STANDARD.value,
            days='TTH',
            start_time='13:00',
            end_time='14:30',
            room='LAB-7',
        ),
    )
    await setup_service.update_department(
        university_id=university_id,
        department_id=target_department_id,
        payload=DepartmentUpdateRequest(
            name='College of Life Sciences',
            short_name='CNS',
            major_department_id=int(major_department_id),
            head_user_id=None,
        ),
    )
    await setup_service.update_program(
        university_id=university_id,
        program_id=target_program_id,
        payload=ProgramUpdateRequest(
            name='BS Biology',
            program_code='BSBIO',
        ),
    )

    updated = await setup_service.list_enrollments(
        university_id=university_id,
        search_query='Mia Biology Cruz',
        status_filter='active',
        page=1,
        page_size=5,
    )

    assert updated.pagination.total_items == 1
    assert len(updated.enrollments) == 1
    assert updated.enrollments[0].student_school_id == '23211999'
    assert updated.enrollments[0].student_name == 'Mia Rivera'
    assert updated.enrollments[0].department_name == 'College of Life Sciences'
    assert updated.enrollments[0].program_name == 'BS Biology'
    assert updated.enrollments[0].edp_code == 'BIO-777'
    assert updated.enrollments[0].course_code == 'BIO105'
    assert updated.enrollments[0].descriptive_title == 'Cell Biology'
    assert updated.enrollments[0].instructor_name == 'Lina Cruz'
    assert updated.enrollments[0].schedule_label == 'TTH • 13:00-14:30 • LAB-7'

    stale = await setup_service.list_enrollments(
        university_id=university_id,
        search_query='Maria Chemistry Garcia',
        status_filter='active',
        page=1,
        page_size=5,
    )
    assert stale.pagination.total_items == 0
    assert stale.enrollments == []

    listing = await db_session.scalar(
        select(EnrollmentListing).where(EnrollmentListing.student_id == student_id).limit(1)
    )
    assert listing is not None
    assert listing.student_name == 'Mia Rivera'
    assert listing.department_name == 'College of Life Sciences'
    assert listing.program_name == 'BS Biology'
    assert listing.edp_code == 'BIO-777'
    assert listing.course_code == 'BIO105'
    assert listing.instructor_name == 'Lina Cruz'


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
            'file': (
                'enrollments.csv',
                'student_school_id,edp_code\n2025101,49626\n',
                'text/csv',
            )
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
            'file': (
                'enrollments.csv',
                'student_school_id,edp_code\n2025301,301\n',
                'text/csv',
            )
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
        params={
            'type': 'enrollments',
            'q': f'enrollment {session_id}',
            'page': 1,
            'pageSize': 5,
        },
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
