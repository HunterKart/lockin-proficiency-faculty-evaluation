from __future__ import annotations

from io import BytesIO

import pytest
from app.models.academic import (
    Modality,
    ModalityName,
    SchoolTerm,
    Subject,
    SubjectOffering,
    SubjectType,
)
from app.models.evaluations import EvaluationTemplate, EvaluationTemplateVersion, IntendedEvaluator
from app.models.historical_evaluations import (
    HistoricalEvaluationArchive,
    HistoricalEvaluationRecord,
    HistoricalEvaluationSection,
)
from app.models.role import RoleName
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from fastapi import status
from httpx import AsyncClient
from openpyxl import Workbook
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .conftest import AdminContext, login_admin


async def _first_school_term_id(db_session: AsyncSession, *, university_id: int) -> int:
    term_id = await db_session.scalar(
        select(SchoolTerm.id)
        .where(SchoolTerm.university_id == university_id)
        .order_by(SchoolTerm.id.asc())
        .limit(1)
    )
    assert term_id is not None
    return int(term_id)


async def _seed_user(
    db_session: AsyncSession,
    *,
    admin_context: AdminContext,
    roles,
    role_name: RoleName,
    school_id: str,
    first_name: str,
    last_name: str,
    username: str,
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


async def _seed_student_template(
    db_session: AsyncSession,
    *,
    admin_context: AdminContext,
    evaluation_template_factory,
) -> tuple[EvaluationTemplate, EvaluationTemplateVersion]:
    template = await evaluation_template_factory(
        university=admin_context.university,
        created_by=admin_context.user,
        intended=IntendedEvaluator.STUDENT,
    )
    version = EvaluationTemplateVersion(
        template_id=template.id,
        version_number=template.version,
        payload={'template_name': template.name, 'version_number': template.version},
    )
    db_session.add(version)
    await db_session.commit()
    await db_session.refresh(template)
    await db_session.refresh(version)
    return template, version


def _historical_import_metadata(*, template: EvaluationTemplate) -> dict[str, str]:
    return {
        'source_label': 'College.xlsx',
        'education_level': 'college',
        'academic_year_label': '2024-2025',
        'semester_label': '1st Semester',
        'template_id': str(template.id),
        'template_version_number': str(template.version),
    }


@pytest.mark.asyncio
async def test_analyze_historical_import_csv_matches_current_records(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
    evaluation_template_factory,
) -> None:
    await login_admin(api_client, admin_context)
    student = await _seed_user(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        school_id='8399206',
        first_name='MARY JOYCE',
        last_name='OCAÑA',
        username='hist.student',
    )
    faculty = await _seed_user(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        school_id='200324',
        first_name='MARIA LEE',
        last_name='ARANZADO',
        username='hist.faculty',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='BRN CHEM 101',
        descriptive_title='BRN CHEM 101',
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
            edp_code='39016',
            subject_type=SubjectType.STANDARD,
        )
    )
    template, _ = await _seed_student_template(
        db_session,
        admin_context=admin_context,
        evaluation_template_factory=evaluation_template_factory,
    )
    await db_session.commit()

    csv_payload = (
        'academic_year,semester,major_department,evaluation_form_template_name,'
        'evaluation_form_template_version,student_school_id,student_last_name,'
        'student_first_name,subject_offering_edp_code,subject_title,subject_sub_type,'
        'faculty_school_id,faculty_last_name,faculty_first_name,active_term,registered_on,'
        'section_1_answers,section_1_score,eval_comments\n'
        '2024-2025,1st Semester,College,College Faculty Evaluation,2,8399206,OCAÑA,'
        'MARY JOYCE,39016,BRN CHEM 101,,200324,ARANZADO,MARIA LEE,2024-2025 1st sem,'
        '8/12/2024 16:40,"2,2,2,3,2,2,2,2",2.125,Respectful teacher\n'
    )
    response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(template=template),
        files={'file': ('historical.csv', csv_payload, 'text/csv')},
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert body['rowsDetected'] == 1
    assert body['validRows'] == 1
    assert body['warningCount'] == 0
    assert body['errorCount'] == 0
    assert body['rows'][0]['matchedStudentId'] == student.id
    assert body['rows'][0]['matchedFacultyId'] == faculty.id
    assert body['rows'][0]['matchedSubjectOfferingId'] is not None


@pytest.mark.asyncio
async def test_analyze_historical_import_xlsx_allows_unmatched_snapshots(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    evaluation_template_factory,
) -> None:
    await login_admin(api_client, admin_context)
    template, _ = await _seed_student_template(
        db_session,
        admin_context=admin_context,
        evaluation_template_factory=evaluation_template_factory,
    )

    workbook = Workbook()
    sheet = workbook.active
    sheet.append(
        [
            'stud_id',
            'last_name',
            'first_name',
            'section',
            'program',
            'department',
            'major_department',
            'edp_code',
            'description',
            'sub_type',
            'instructor',
            'faculty_LName',
            'faculty_FName',
            'active_term',
            'registered_on',
            'section_1',
            'sec_1_score',
            'eval_comments',
        ]
    )
    sheet.append(
        [
            '20240001',
            'DOE',
            'JANE',
            'BSCS-1A',
            'BSCS',
            'College of Computer Studies',
            'College',
            'EDP-404',
            'Algorithms',
            '',
            'PROF SAMPLE',
            'SAMPLE',
            'PROF',
            '2024-2025 1st sem',
            '8/12/2024 16:40',
            '4,4,4,4',
            '4.0',
            'Good class',
        ]
    )
    buffer = BytesIO()
    workbook.save(buffer)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(template=template),
        files={
            'file': (
                'historical.xlsx',
                buffer.getvalue(),
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            )
        },
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert body['rowsDetected'] == 1
    assert body['validRows'] == 1
    assert body['warningCount'] >= 1
    assert body['errorCount'] == 0
    assert any(
        'source snapshot will still be kept' in message.lower()
        for message in body['rows'][0]['messages']
    )


@pytest.mark.asyncio
async def test_apply_list_and_download_historical_archive(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
    evaluation_template_factory,
) -> None:
    await login_admin(api_client, admin_context)
    student = await _seed_user(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        school_id='8399206',
        first_name='MARY JOYCE',
        last_name='OCAÑA',
        username='apply.student',
    )
    faculty = await _seed_user(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        school_id='200324',
        first_name='MARIA LEE',
        last_name='ARANZADO',
        username='apply.faculty',
    )
    subject = await _seed_subject(
        db_session,
        university_id=admin_context.university.id,
        course_code='BRN CHEM 101',
        descriptive_title='BRN CHEM 101',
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
        edp_code='39016',
        subject_type=SubjectType.STANDARD,
    )
    db_session.add(offering)
    template, version = await _seed_student_template(
        db_session,
        admin_context=admin_context,
        evaluation_template_factory=evaluation_template_factory,
    )
    await db_session.commit()

    apply_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/apply',
        json={
            'sourceLabel': 'College.xlsx',
            'educationLevel': 'college',
            'academicYearLabel': '2024-2025',
            'semesterLabel': '1st Semester',
            'templateId': template.id,
            'templateVersionNumber': template.version,
            'rows': [
                {
                    'rowNumber': 2,
                    'studentSchoolId': '8399206',
                    'studentLastName': 'OCAÑA',
                    'studentFirstName': 'MARY JOYCE',
                    'subjectOfferingEdpCode': '39016',
                    'subjectTitle': 'BRN CHEM 101',
                    'subjectSubType': None,
                    'facultySchoolId': '200324',
                    'facultyLastName': 'ARANZADO',
                    'facultyFirstName': 'MARIA LEE',
                    'majorDepartmentLabel': 'College',
                    'departmentLabel': 'College of Nursing',
                    'programLabel': 'BSN',
                    'sectionLabel': 'BSN-1A',
                    'activeTermLabel': '2024-2025 1st sem',
                    'registeredOn': '8/12/2024 16:40',
                    'evalComments': 'Respectful teacher',
                    'sections': [
                        {
                            'sectionNumber': 1,
                            'answersText': '2,2,2,3,2,2,2,2',
                            'sectionScore': 2.125,
                        },
                        {'sectionNumber': 2, 'answersText': '5,3,2,1', 'sectionScore': 2.75},
                    ],
                }
            ],
        },
    )

    assert apply_response.status_code == status.HTTP_200_OK, apply_response.text
    apply_body = apply_response.json()
    assert apply_body['recordsCreated'] == 1
    assert apply_body['sectionsCreated'] == 2

    archive = await db_session.get(HistoricalEvaluationArchive, apply_body['archiveId'])
    assert archive is not None
    assert archive.template_version_id == version.id
    record = await db_session.scalar(
        select(HistoricalEvaluationRecord).where(
            HistoricalEvaluationRecord.archive_id == archive.id
        )
    )
    assert record is not None
    assert record.student_user_id == student.id
    assert record.faculty_user_id == faculty.id
    assert record.subject_offering_id == offering.id
    sections = (
        (
            await db_session.execute(
                select(HistoricalEvaluationSection)
                .where(HistoricalEvaluationSection.record_id == record.id)
                .order_by(HistoricalEvaluationSection.section_number.asc())
            )
        )
        .scalars()
        .all()
    )
    assert [section.section_number for section in sections] == [1, 2]

    list_response = await api_client.get(
        '/api/v1/university-admin/university-setup/historical-evaluations/archives'
    )
    assert list_response.status_code == status.HTTP_200_OK, list_response.text
    list_body = list_response.json()
    assert list_body['archives'][0]['id'] == archive.id
    assert list_body['archives'][0]['sourceKind'] == 'imported_file'
    assert list_body['archives'][0]['sourceLabel'] == 'College.xlsx'

    download_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/archives/{archive.id}/download'
    )
    assert download_response.status_code == status.HTTP_200_OK, download_response.text
    text = download_response.text
    assert 'evaluation_form_template_name' in text
    assert template.name in text
    assert '2,2,2,3,2,2,2,2' in text
