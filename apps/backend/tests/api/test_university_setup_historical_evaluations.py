from __future__ import annotations

from decimal import Decimal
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
from app.models.evaluations import (
    EvaluationTemplate,
    EvaluationTemplateVersion,
    IntendedEvaluator,
    LikertScale,
    QuestionType,
    TemplateCriterion,
    TemplateQuestion,
    TemplateStatus,
)
from app.models.historical_evaluations import (
    HistoricalEvaluationAnalysisStatus,
    HistoricalEvaluationArchive,
    HistoricalEvaluationLinkageStatus,
    HistoricalEvaluationOpenResponse,
    HistoricalEvaluationRecord,
    HistoricalEvaluationSection,
)
from app.models.role import RoleName
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.services.evaluations.assignments import _build_template_version_payload
from fastapi import status
from httpx import AsyncClient
from openpyxl import Workbook
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .conftest import AdminContext, login_admin

PARTNER_SECTION_COUNTS = (8, 16, 7, 11, 11)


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
    section_question_counts: tuple[int, ...] = PARTNER_SECTION_COUNTS,
    open_question_prompts: tuple[str, ...] = ('General feedback',),
) -> tuple[EvaluationTemplate, EvaluationTemplateVersion]:
    template = EvaluationTemplate(
        university_id=admin_context.university.id,
        code='HIST-TPL',
        name='Historical Faculty Evaluation',
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
        status=TemplateStatus.ACTIVE,
        version=3,
        created_by=admin_context.user.id,
        updated_by=admin_context.user.id,
    )

    criterion_count = len(section_question_counts)
    base_weight = (Decimal('100.00') / Decimal(criterion_count)).quantize(Decimal('0.01'))
    weights = [base_weight for _ in section_question_counts]
    weights[-1] += Decimal('100.00') - sum(weights)

    question_order = 1
    for index, question_count in enumerate(section_question_counts, start=1):
        criterion = TemplateCriterion(
            order_index=index,
            title=f'Criterion {index}',
            description='',
            weight_pct=weights[index - 1],
        )
        template.criteria.append(criterion)
        for question_index in range(question_count):
            template.questions.append(
                TemplateQuestion(
                    type=QuestionType.LIKERT,
                    prompt=f'Criterion {index} question {question_index + 1}',
                    is_required=True,
                    order_index=question_order,
                    criterion=criterion,
                )
            )
            question_order += 1

    for prompt in open_question_prompts:
        template.questions.append(
            TemplateQuestion(
                type=QuestionType.OPEN_ENDED,
                prompt=prompt,
                is_required=False,
                order_index=question_order,
            )
        )
        question_order += 1

    db_session.add(template)
    await db_session.flush()

    version = EvaluationTemplateVersion(
        template_id=template.id,
        version_number=template.version,
        payload=_build_template_version_payload(template),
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


def _section_values(count: int, *, value: int = 3) -> str:
    return ','.join(str(value) for _ in range(count))


def _canonical_csv_payload(
    *,
    registered_on: str = '8/12/2024 16:40',
    open_responses: tuple[str, ...] = ('Respectful teacher',),
    section_counts: tuple[int, ...] = PARTNER_SECTION_COUNTS,
) -> str:
    headers = [
        'student_school_id',
        'student_last_name',
        'student_first_name',
        'major_department',
        'department',
        'program',
        'class_section',
        'subject_offering_edp_code',
        'subject_title',
        'subject_sub_type',
        'faculty_school_id',
        'faculty_last_name',
        'faculty_first_name',
        'active_term',
        'registered_on',
        *[
            header
            for index in range(1, len(section_counts) + 1)
            for header in (f'section_{index}_values', f'section_{index}_score')
        ],
        *[f'open_response_{index}' for index in range(1, len(open_responses) + 1)],
    ]
    row = [
        '8399206',
        'OCAÑA',
        'MARY JOYCE',
        'College',
        'College of Nursing',
        'BSN',
        'BSN-1A',
        '39016',
        'BRN CHEM 101',
        '',
        '200324',
        'ARANZADO',
        'MARIA LEE',
        '2024-2025 1st sem',
        registered_on,
        *[value for count in section_counts for value in (_section_values(count), '4.0')],
        *open_responses,
    ]
    quoted = [f'"{value}"' if ',' in value or '"' in value else value for value in row]
    return ','.join(headers) + '\n' + ','.join(quoted) + '\n'


def _partner_workbook_payload(
    *,
    registered_on: str = '2024-06-23 23:56:42.000',
    include_second_open_response: bool = False,
    section_counts: tuple[int, ...] = PARTNER_SECTION_COUNTS,
) -> bytes:
    workbook = Workbook()
    sheet = workbook.active
    headers = [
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
        *[
            header
            for index in range(1, len(section_counts) + 1)
            for header in (f'section_{index}', f'sec_{index}_score')
        ],
        'eval_comments',
    ]
    if include_second_open_response:
        headers.append('open_response_2')
    sheet.append(headers)
    row = [
        '15719776',
        'DOE',
        'JANE',
        '10-EMERALD',
        'Basic Ed',
        'Junior High School',
        'Basic Education',
        'EDP-404',
        'Algorithms',
        '',
        '0019463',
        'CODERA',
        'RHANY',
        '2024-2025 1st sem',
        registered_on,
        *[value for count in section_counts for value in (_section_values(count), '4.0')],
        'Helpful explanations',
    ]
    if include_second_open_response:
        row.append('Clear follow-up notes')
    sheet.append(row)
    buffer = BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


@pytest.mark.asyncio
async def test_download_historical_import_template_uses_selected_template_structure(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    template, _ = await _seed_student_template(
        db_session,
        admin_context=admin_context,
        open_question_prompts=('General feedback', 'Additional notes'),
    )

    response = await api_client.get(
        '/api/v1/university-admin/university-setup/historical-evaluations/import-template',
        params={
            'template_id': template.id,
            'template_version_number': template.version,
        },
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    header_line = response.text.strip()
    assert 'student_school_id' in header_line
    assert 'class_section' in header_line
    assert 'section_5_values' in header_line
    assert 'open_response_1' in header_line
    assert 'open_response_2' in header_line
    assert 'academic_year' not in header_line
    assert 'semester' not in header_line


@pytest.mark.asyncio
async def test_analyze_historical_import_csv_matches_current_records(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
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
    template, _ = await _seed_student_template(db_session, admin_context=admin_context)
    await db_session.commit()

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(template=template),
        files={'file': ('historical.csv', _canonical_csv_payload(), 'text/csv')},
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
    assert body['rows'][0]['classSectionLabel'] == 'BSN-1A'
    assert body['rows'][0]['sections'][0]['ratingValuesCsv'] == _section_values(
        PARTNER_SECTION_COUNTS[0]
    )
    assert body['rows'][0]['openResponses'][0]['responseText'] == 'Respectful teacher'


@pytest.mark.asyncio
async def test_analyze_historical_import_xlsx_accepts_partner_aliases_and_real_timestamp_format(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    template, _ = await _seed_student_template(db_session, admin_context=admin_context)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(template=template),
        files={
            'file': (
                'historical.xlsx',
                _partner_workbook_payload(),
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
    assert body['rows'][0]['facultySchoolId'] == '0019463'
    assert body['rows'][0]['classSectionLabel'] == '10-EMERALD'
    assert body['rows'][0]['registeredOn'] == '2024-06-23 23:56:42.000'
    assert any(
        'source snapshot will still be kept' in message.lower()
        for message in body['rows'][0]['messages']
    )


@pytest.mark.asyncio
async def test_analyze_historical_import_rejects_template_section_count_mismatch(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    template, _ = await _seed_student_template(db_session, admin_context=admin_context)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(template=template),
        files={
            'file': (
                'historical.csv',
                _canonical_csv_payload(section_counts=PARTNER_SECTION_COUNTS[:4]),
                'text/csv',
            )
        },
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert body['errorCount'] == 1
    assert any(
        'expects 5 scored sections' in message.lower() for message in body['rows'][0]['messages']
    )


@pytest.mark.asyncio
async def test_analyze_historical_import_rejects_section_rating_count_mismatch(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    template, _ = await _seed_student_template(db_session, admin_context=admin_context)

    wrong_counts = (8, 15, 7, 11, 11)
    response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(template=template),
        files={
            'file': (
                'historical.csv',
                _canonical_csv_payload(section_counts=wrong_counts),
                'text/csv',
            )
        },
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert body['errorCount'] == 1
    assert any(
        'expects 16 rating values' in message.lower() for message in body['rows'][0]['messages']
    )


@pytest.mark.asyncio
async def test_analyze_historical_import_rejects_open_response_slot_mismatch(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    template, _ = await _seed_student_template(
        db_session,
        admin_context=admin_context,
        open_question_prompts=('General feedback', 'Additional notes'),
    )

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(template=template),
        files={
            'file': (
                'historical.xlsx',
                _partner_workbook_payload(include_second_open_response=False),
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            )
        },
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert body['errorCount'] == 1
    assert any(
        'expects 2 open-ended response column' in message.lower()
        for message in body['rows'][0]['messages']
    )


@pytest.mark.asyncio
async def test_apply_list_and_download_historical_archive(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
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
    template, version = await _seed_student_template(db_session, admin_context=admin_context)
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
                    'classSectionLabel': 'BSN-1A',
                    'activeTermLabel': '2024-2025 1st sem',
                    'registeredOn': '8/12/2024 16:40',
                    'sections': [
                        {
                            'sectionNumber': index,
                            'ratingValuesCsv': _section_values(count),
                            'sectionScore': 4.0,
                        }
                        for index, count in enumerate(PARTNER_SECTION_COUNTS, start=1)
                    ],
                    'openResponses': [
                        {'responseOrder': 1, 'responseText': 'Respectful teacher'},
                    ],
                }
            ],
        },
    )

    assert apply_response.status_code == status.HTTP_200_OK, apply_response.text
    apply_body = apply_response.json()
    assert apply_body['analysisStatus'] == 'analyzing'
    assert apply_body['recordsCreated'] == 1
    assert apply_body['sectionsCreated'] == 5

    archive = await db_session.get(HistoricalEvaluationArchive, apply_body['archiveId'])
    assert archive is not None
    assert archive.scope_level.value == 'semester'
    assert archive.analysis_status is HistoricalEvaluationAnalysisStatus.ANALYZING
    assert archive.linkage_status is HistoricalEvaluationLinkageStatus.FULLY_LINKED
    assert archive.unmatched_student_count == 0
    assert archive.unmatched_faculty_count == 0
    assert archive.unmatched_subject_offering_count == 0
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
    assert record.class_section_label == 'BSN-1A'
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
    assert [section.section_number for section in sections] == [1, 2, 3, 4, 5]
    assert sections[0].rating_values_csv == _section_values(PARTNER_SECTION_COUNTS[0])
    open_responses = (
        (
            await db_session.execute(
                select(HistoricalEvaluationOpenResponse)
                .where(HistoricalEvaluationOpenResponse.record_id == record.id)
                .order_by(HistoricalEvaluationOpenResponse.response_order.asc())
            )
        )
        .scalars()
        .all()
    )
    assert [response.response_order for response in open_responses] == [1]
    assert open_responses[0].response_text == 'Respectful teacher'
    assert open_responses[0].question_prompt_snapshot == 'General feedback'

    list_response = await api_client.get(
        '/api/v1/university-admin/university-setup/historical-evaluations/archives'
    )
    assert list_response.status_code == status.HTTP_200_OK, list_response.text
    list_body = list_response.json()
    assert list_body['archives'][0]['id'] == archive.id
    assert list_body['archives'][0]['sourceKind'] == 'imported_file'
    assert list_body['archives'][0]['sourceLabel'] == 'College.xlsx'
    assert list_body['archives'][0]['scopeLevel'] == 'semester'
    assert list_body['archives'][0]['semesterLabel'] == '1st Semester'
    assert list_body['archives'][0]['assessmentPeriodLabel'] is None
    assert list_body['archives'][0]['analysisStatus'] == 'analyzing'
    assert list_body['archives'][0]['linkageStatus'] == 'fully_linked'
    assert list_body['archives'][0]['unmatchedStudentCount'] == 0
    assert list_body['archives'][0]['availableResultScopes'] == []

    download_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/archives/{archive.id}/download'
    )
    assert download_response.status_code == status.HTTP_200_OK, download_response.text
    text = download_response.text
    assert 'evaluation_form_template_name' in text
    assert 'class_section' in text
    assert 'assessment_period' in text
    assert 'open_response_1' in text
    assert template.name in text
    assert _section_values(PARTNER_SECTION_COUNTS[0]) in text
    assert 'Respectful teacher' in text
    assert 'College of Nursing' in text


@pytest.mark.asyncio
async def test_apply_historical_import_blocks_exact_scope_overlap(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    await _seed_user(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        school_id='8399206',
        first_name='MARY JOYCE',
        last_name='OCAÑA',
        username='overlap.student',
    )
    faculty = await _seed_user(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        school_id='200324',
        first_name='MARIA LEE',
        last_name='ARANZADO',
        username='overlap.faculty',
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
    template, _ = await _seed_student_template(db_session, admin_context=admin_context)
    await db_session.commit()

    payload = {
        'sourceLabel': 'College.xlsx',
        'educationLevel': 'college',
        'scopeLevel': 'semester',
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
                'classSectionLabel': 'BSN-1A',
                'activeTermLabel': '2024-2025 1st sem',
                'registeredOn': '8/12/2024 16:40',
                'sections': [
                    {
                        'sectionNumber': index,
                        'ratingValuesCsv': _section_values(count),
                        'sectionScore': 4.0,
                    }
                    for index, count in enumerate(PARTNER_SECTION_COUNTS, start=1)
                ],
                'openResponses': [
                    {'responseOrder': 1, 'responseText': 'Respectful teacher'},
                ],
            }
        ],
    }

    first_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/apply',
        json=payload,
    )
    assert first_response.status_code == status.HTTP_200_OK, first_response.text

    second_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/apply',
        json=payload,
    )
    assert second_response.status_code == status.HTTP_409_CONFLICT, second_response.text
    assert second_response.json()['error']['code'] == 'HISTORICAL_EVALUATION_SCOPE_OVERLAP'


@pytest.mark.asyncio
async def test_apply_historical_import_accepts_academic_year_scope_without_semester(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    await _seed_user(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        school_id='8399206',
        first_name='JANE',
        last_name='DOE',
        username='year.student',
    )
    faculty = await _seed_user(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        school_id='200324',
        first_name='MARIA LEE',
        last_name='ARANZADO',
        username='year.faculty',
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
    template, version = await _seed_student_template(db_session, admin_context=admin_context)
    await db_session.commit()

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/apply',
        json={
            'sourceLabel': 'Annual History.xlsx',
            'educationLevel': 'college',
            'scopeLevel': 'academic_year',
            'academicYearLabel': '2023-2024',
            'templateId': template.id,
            'templateVersionNumber': template.version,
            'rows': [
                {
                    'rowNumber': 2,
                    'studentSchoolId': '8399206',
                    'studentLastName': 'DOE',
                    'studentFirstName': 'JANE',
                    'subjectOfferingEdpCode': '39016',
                    'subjectTitle': 'BRN CHEM 101',
                    'subjectSubType': None,
                    'facultySchoolId': '200324',
                    'facultyLastName': 'ARANZADO',
                    'facultyFirstName': 'MARIA LEE',
                    'majorDepartmentLabel': 'College',
                    'departmentLabel': 'College of Nursing',
                    'programLabel': 'BSN',
                    'classSectionLabel': 'BSN-1A',
                    'activeTermLabel': '2023-2024 annual',
                    'registeredOn': '8/12/2024 16:40',
                    'sections': [
                        {
                            'sectionNumber': index,
                            'ratingValuesCsv': _section_values(count),
                            'sectionScore': 4.0,
                        }
                        for index, count in enumerate(PARTNER_SECTION_COUNTS, start=1)
                    ],
                    'openResponses': [
                        {'responseOrder': 1, 'responseText': 'Respectful teacher'},
                    ],
                }
            ],
        },
    )

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    archive = await db_session.get(HistoricalEvaluationArchive, body['archiveId'])
    assert archive is not None
    assert archive.template_version_id == version.id
    assert archive.scope_level.value == 'academic_year'
    assert archive.semester_label == ''
    assert archive.assessment_period_label == ''


@pytest.mark.asyncio
async def test_apply_historical_import_revalidates_template_mismatch(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    template, _ = await _seed_student_template(db_session, admin_context=admin_context)

    response = await api_client.post(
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
                    'classSectionLabel': 'BSN-1A',
                    'activeTermLabel': '2024-2025 1st sem',
                    'registeredOn': '8/12/2024 16:40',
                    'sections': [
                        {
                            'sectionNumber': 1,
                            'ratingValuesCsv': _section_values(PARTNER_SECTION_COUNTS[0]),
                            'sectionScore': 4.0,
                        },
                        {
                            'sectionNumber': 2,
                            'ratingValuesCsv': _section_values(PARTNER_SECTION_COUNTS[1] - 1),
                            'sectionScore': 4.0,
                        },
                        *[
                            {
                                'sectionNumber': index,
                                'ratingValuesCsv': _section_values(count),
                                'sectionScore': 4.0,
                            }
                            for index, count in enumerate(PARTNER_SECTION_COUNTS[2:], start=3)
                        ],
                    ],
                    'openResponses': [
                        {'responseOrder': 1, 'responseText': 'Respectful teacher'},
                    ],
                }
            ],
        },
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST, response.text
    assert 'Resolve all import errors before applying the file.' in response.text
