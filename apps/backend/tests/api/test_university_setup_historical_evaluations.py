from __future__ import annotations

from copy import deepcopy
from decimal import Decimal
from io import BytesIO

import app.jobs.evaluation_analysis as analysis_jobs
import pytest
from app.models.academic import (
    Modality,
    ModalityName,
    SchoolTerm,
    SchoolYear,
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
from app.models.evaluations_analysis import (
    AnalysisRunStatus,
    EvaluationAnalysisRun,
    EvaluationAnalysisTimeframe,
)
from app.models.historical_evaluations import (
    HistoricalEvaluationArchive,
    HistoricalEvaluationOpenResponse,
    HistoricalEvaluationRecord,
    HistoricalEvaluationSection,
)
from app.models.role import RoleName
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.services.evaluations.assignments import _build_template_version_payload
from app.services.university_setup import UniversitySetupService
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
    active_term: str = '2024-2025 1st sem',
    major_department: str = 'College',
    subject_title: str = 'BRN CHEM 101',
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
        major_department,
        'College of Nursing',
        'BSN',
        'BSN-1A',
        '39016',
        subject_title,
        '',
        '200324',
        'ARANZADO',
        'MARIA LEE',
        active_term,
        registered_on,
        *[value for count in section_counts for value in (_section_values(count), '4.0')],
        *open_responses,
    ]
    quoted = [f'"{value}"' if ',' in value or '"' in value else value for value in row]
    return ','.join(headers) + '\n' + ','.join(quoted) + '\n'


async def _run_historical_analysis_run(
    db_session: AsyncSession,
    *,
    run_id: int,
):
    result = await analysis_jobs.run_evaluation_analysis_coordinator_job(
        session=db_session,
        run_id=run_id,
        queue_follow_up=False,
    )
    if result.action != 'queued' or result.run_id is None:
        return result

    iteration_limit = max(8, (analysis_jobs.settings.analysis_pipeline_retry_limit + 2) * 8)
    for _ in range(iteration_limit):
        if result.queued_batch_id is None:
            return result

        await analysis_jobs.run_evaluation_analysis_batch_job(
            session=db_session,
            run_id=result.run_id,
            batch_id=result.queued_batch_id,
            queue_follow_up=False,
        )
        result = await analysis_jobs.run_evaluation_analysis_coordinator_job(
            session=db_session,
            run_id=run_id,
            queue_follow_up=False,
        )
        if result.action != 'queued':
            return result

    raise RuntimeError(
        f'Historical analysis driver exceeded iteration limit while processing run {run_id}.'
    )


def _oversized_payload(size_bytes: int) -> bytes:
    return b'a' * size_bytes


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


async def _run_historical_import_analysis(
    db_session: AsyncSession,
    *,
    session_id: int,
) -> None:
    await UniversitySetupService(db_session).run_historical_import_analysis_session(
        session_id=session_id
    )
    db_session.expire_all()


async def _run_historical_import_apply(
    db_session: AsyncSession,
    *,
    session_id: int,
) -> None:
    await UniversitySetupService(db_session).run_historical_import_apply_session(
        session_id=session_id
    )
    db_session.expire_all()


async def _seed_historical_matching_context(
    db_session: AsyncSession,
    *,
    admin_context: AdminContext,
    roles,
) -> tuple[EvaluationTemplate, SubjectOffering]:
    university_id = admin_context.university.id
    student = await _seed_user(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        school_id='8399206',
        first_name='MARY JOYCE',
        last_name='OCAÑA',
        username='historical.student',
    )
    faculty = await _seed_user(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        school_id='200324',
        first_name='MARIA LEE',
        last_name='ARANZADO',
        username='historical.faculty',
    )
    subject = await _seed_subject(
        db_session,
        university_id=university_id,
        course_code='BRN CHEM 101',
        descriptive_title='BRN CHEM 101',
    )
    term_id = await db_session.scalar(
        select(SchoolTerm.id)
        .join(SchoolYear, SchoolYear.id == SchoolTerm.school_year_id)
        .where(
            SchoolTerm.university_id == university_id,
            SchoolYear.year_start == 2024,
            SchoolYear.year_end == 2025,
            SchoolTerm.semester == '1st Semester',
        )
        .limit(1)
    )
    assert term_id is not None
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    offering = SubjectOffering(
        university_id=university_id,
        subject_id=subject.id,
        faculty_id=faculty.id,
        school_term_id=term_id,
        modality_id=modality_id,
        edp_code='39016-20242025-1S',
        historical_edp_code='39016',
        subject_type=SubjectType.STANDARD,
    )
    db_session.add(offering)
    template, _version = await _seed_student_template(db_session, admin_context=admin_context)
    await db_session.commit()
    await db_session.refresh(student)
    await db_session.refresh(faculty)
    await db_session.refresh(offering)
    return template, offering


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
    student_id = student.id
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
    faculty_id = faculty.id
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

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']

    await _run_historical_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    session_body = session_response.json()
    assert session_body['status'] == 'ready_for_apply'
    assert session_body['rowsDetected'] == 1
    assert session_body['validRows'] == 1
    assert session_body['warningCount'] == 0
    assert session_body['errorCount'] == 0

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}/rows',
        params={'status': 'all'},
    )
    assert rows_response.status_code == status.HTTP_200_OK, rows_response.text
    rows_body = rows_response.json()
    assert rows_body['rows'][0]['matchedStudentId'] == student_id
    assert rows_body['rows'][0]['matchedFacultyId'] == faculty_id
    assert rows_body['rows'][0]['matchedSubjectOfferingId'] is not None
    assert rows_body['rows'][0]['classSectionLabel'] == 'BSN-1A'
    assert rows_body['rows'][0]['sections'][0]['ratingValuesCsv'] == _section_values(
        PARTNER_SECTION_COUNTS[0]
    )
    assert rows_body['rows'][0]['openResponses'][0]['responseText'] == 'Respectful teacher'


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

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']

    await _run_historical_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    session_body = session_response.json()
    assert session_body['status'] == 'ready_for_apply'
    assert session_body['rowsDetected'] == 1
    assert session_body['validRows'] == 1
    assert session_body['warningCount'] >= 1
    assert session_body['errorCount'] == 0

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}/rows',
        params={'status': 'all'},
    )
    assert rows_response.status_code == status.HTTP_200_OK, rows_response.text
    rows_body = rows_response.json()
    assert rows_body['rows'][0]['facultySchoolId'] == '0019463'
    assert rows_body['rows'][0]['classSectionLabel'] == '10-EMERALD'
    assert rows_body['rows'][0]['registeredOn'] == '2024-06-23 23:56:42.000'
    assert any(
        'source snapshot will still be kept' in message.lower()
        for message in rows_body['rows'][0]['messages']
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

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']

    await _run_historical_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    session_body = session_response.json()
    assert session_body['status'] == 'analysis_failed'
    assert session_body['errorCount'] == 1

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}/rows',
        params={'status': 'all'},
    )
    rows_body = rows_response.json()
    assert any(
        'expects 5 scored sections' in message.lower()
        for message in rows_body['rows'][0]['messages']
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

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']

    await _run_historical_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    session_body = session_response.json()
    assert session_body['status'] == 'analysis_failed'
    assert session_body['errorCount'] == 1

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}/rows',
        params={'status': 'all'},
    )
    rows_body = rows_response.json()
    assert any(
        'expects 16 rating values' in message.lower()
        for message in rows_body['rows'][0]['messages']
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

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']

    await _run_historical_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    session_body = session_response.json()
    assert session_body['status'] == 'analysis_failed'
    assert session_body['errorCount'] == 1

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}/rows',
        params={'status': 'all'},
    )
    rows_body = rows_response.json()
    assert any(
        'expects 2 open-ended response column' in message.lower()
        for message in rows_body['rows'][0]['messages']
    )


@pytest.mark.asyncio
async def test_analyze_historical_import_returns_row_error_for_blank_registered_on(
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
                _canonical_csv_payload(registered_on=''),
                'text/csv',
            )
        },
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']

    await _run_historical_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    session_body = session_response.json()
    assert session_body['status'] == 'analysis_failed'
    assert session_body['rowsDetected'] == 1
    assert session_body['validRows'] == 0
    assert session_body['warningCount'] == 0
    assert session_body['errorCount'] == 1

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}/rows',
        params={'status': 'all'},
    )
    rows_body = rows_response.json()
    assert rows_body['rows'][0]['registeredOn'] == ''
    assert 'registered on must be a valid date and time.' in [
        message.lower() for message in rows_body['rows'][0]['messages']
    ]


@pytest.mark.asyncio
async def test_analyze_historical_import_returns_row_error_for_blank_major_department(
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
                _canonical_csv_payload(major_department=''),
                'text/csv',
            )
        },
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']

    await _run_historical_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    session_body = session_response.json()
    assert session_body['status'] == 'analysis_failed'
    assert session_body['errorCount'] == 1

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}/rows',
        params={'status': 'all'},
    )
    rows_body = rows_response.json()
    assert rows_body['rows'][0]['majorDepartmentLabel'] == ''
    assert 'major department is required.' in [
        message.lower() for message in rows_body['rows'][0]['messages']
    ]


@pytest.mark.asyncio
async def test_analyze_historical_import_returns_row_error_for_blank_subject_title(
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
                _canonical_csv_payload(subject_title=''),
                'text/csv',
            )
        },
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']

    await _run_historical_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    session_body = session_response.json()
    assert session_body['status'] == 'analysis_failed'
    assert session_body['errorCount'] == 1

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}/rows',
        params={'status': 'all'},
    )
    rows_body = rows_response.json()
    assert rows_body['rows'][0]['subjectTitle'] == ''
    assert 'subject title is required.' in [
        message.lower() for message in rows_body['rows'][0]['messages']
    ]


@pytest.mark.asyncio
async def test_analyze_historical_import_reports_expected_and_actual_term_on_mismatch(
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
                _canonical_csv_payload(active_term='2025-2026 1st sem'),
                'text/csv',
            )
        },
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']

    await _run_historical_import_analysis(db_session, session_id=session_id)

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}/rows',
        params={'status': 'all'},
    )
    assert rows_response.status_code == status.HTTP_200_OK, rows_response.text
    rows_body = rows_response.json()
    assert (
        'Active term does not match selected academic year and semester for this import. '
        'Expected "2024-2025 1st Semester" but found "2025-2026 1st sem".'
        in rows_body['rows'][0]['messages']
    )


@pytest.mark.asyncio
async def test_analyze_historical_import_rejects_files_above_50_mb(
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
                'oversized.xlsx',
                _oversized_payload(50 * 1024 * 1024 + 1),
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            )
        },
    )

    assert response.status_code == status.HTTP_413_CONTENT_TOO_LARGE, response.text
    body = response.json()
    assert body['error']['code'] == 'IMPORT_FILE_TOO_LARGE'
    assert body['error']['message'] == 'Historical evaluation imports must be 50 MB or smaller.'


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
    student_id = student.id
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
    faculty_id = faculty.id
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
    offering_id = offering.id
    version_id = version.id
    template_name = template.name
    await db_session.commit()

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(template=template),
        files={'file': ('historical.csv', _canonical_csv_payload(), 'text/csv')},
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_historical_import_analysis(db_session, session_id=session_id)

    apply_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/apply',
        json={'sessionId': session_id},
    )

    assert apply_response.status_code == status.HTTP_202_ACCEPTED, apply_response.text
    assert apply_response.json()['status'] == 'apply_queued'

    await _run_historical_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    session_body = session_response.json()
    assert session_body['status'] == 'completed'
    assert session_body['result']['recordsCreated'] == 1
    assert session_body['result']['sectionsCreated'] == 5

    archive = await db_session.get(HistoricalEvaluationArchive, session_body['result']['archiveId'])
    assert archive is not None
    assert archive.template_version_id == version_id
    record = await db_session.scalar(
        select(HistoricalEvaluationRecord).where(
            HistoricalEvaluationRecord.archive_id == archive.id
        )
    )
    assert record is not None
    assert record.student_user_id == student_id
    assert record.faculty_user_id == faculty_id
    assert record.subject_offering_id == offering_id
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

    download_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/archives/{archive.id}/download'
    )
    assert download_response.status_code == status.HTTP_200_OK, download_response.text
    text = download_response.text
    assert 'evaluation_form_template_name' in text
    assert 'class_section' in text
    assert 'open_response_1' in text
    assert template_name in text
    assert _section_values(PARTNER_SECTION_COUNTS[0]) in text
    assert 'Respectful teacher' in text
    assert 'College of Nursing' in text


@pytest.mark.asyncio
async def test_apply_historical_import_revalidates_template_mismatch(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    template, version = await _seed_student_template(db_session, admin_context=admin_context)
    version_payload = deepcopy(version.payload)

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(template=template),
        files={'file': ('historical.csv', _canonical_csv_payload(), 'text/csv')},
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_historical_import_analysis(db_session, session_id=session_id)

    criteria = list(version_payload['criteria'])
    questions = list(version_payload['questions'])
    second_criterion_id = criteria[1]['id']
    removed = False
    trimmed_questions = []
    for question in questions:
        if (
            not removed
            and question['criterion_id'] == second_criterion_id
            and question['type'] == 'likert'
        ):
            removed = True
            continue
        trimmed_questions.append(question)
    assert removed is True
    version_payload['questions'] = trimmed_questions
    version.payload = version_payload
    await db_session.commit()

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/apply',
        json={'sessionId': session_id},
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    await _run_historical_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    session_body = session_response.json()
    assert session_body['status'] == 'apply_failed'
    assert session_body['lastErrorCode'] == 'IMPORT_VALIDATION_FAILED'
    assert session_body['lastErrorMessage'] == 'Resolve all import errors before applying the file.'

    notifications_response = await api_client.get('/api/v1/notifications')
    assert notifications_response.status_code == status.HTTP_200_OK, notifications_response.text
    notifications_body = notifications_response.json()
    assert any(
        item['actionType'] == 'UNIVERSITY_SETUP_IMPORT_FAILED'
        and item['actionSearch']
        == {
            'view': 'university_setup_overview',
            'importSessionId': str(session_id),
        }
        for item in notifications_body['items']
    )


@pytest.mark.asyncio
async def test_apply_historical_import_keeps_potential_duplicates_when_requested(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    template, _offering = await _seed_historical_matching_context(
        db_session,
        admin_context=admin_context,
        roles=roles,
    )
    canonical_csv = _canonical_csv_payload()
    duplicate_csv = canonical_csv + canonical_csv.splitlines()[1] + '\n'

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(template=template),
        files={'file': ('historical.csv', duplicate_csv, 'text/csv')},
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_historical_import_analysis(db_session, session_id=session_id)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/apply',
        json={'sessionId': session_id, 'potentialDuplicateMode': 'keep'},
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    await _run_historical_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    assert session_response.json()['potentialDuplicateMode'] == 'keep'

    records = (
        (
            await db_session.execute(
                select(HistoricalEvaluationRecord).order_by(
                    HistoricalEvaluationRecord.source_row_number.asc()
                )
            )
        )
        .scalars()
        .all()
    )
    assert [record.source_row_number for record in records] == [2, 3]


@pytest.mark.asyncio
async def test_apply_historical_import_skips_later_potential_duplicates_when_requested(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    template, _offering = await _seed_historical_matching_context(
        db_session,
        admin_context=admin_context,
        roles=roles,
    )
    canonical_csv = _canonical_csv_payload()
    duplicate_csv = canonical_csv + canonical_csv.splitlines()[1] + '\n'

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(template=template),
        files={'file': ('historical.csv', duplicate_csv, 'text/csv')},
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_historical_import_analysis(db_session, session_id=session_id)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/apply',
        json={'sessionId': session_id, 'potentialDuplicateMode': 'skip_later'},
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    await _run_historical_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    assert session_response.json()['potentialDuplicateMode'] == 'skip_later'

    records = (
        (
            await db_session.execute(
                select(HistoricalEvaluationRecord).order_by(
                    HistoricalEvaluationRecord.source_row_number.asc()
                )
            )
        )
        .scalars()
        .all()
    )
    assert [record.source_row_number for record in records] == [2]


@pytest.mark.asyncio
async def test_historical_import_matches_term_aware_alias_and_analysis_run_completes(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    university_id = admin_context.university.id
    student = await _seed_user(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        school_id='8399206',
        first_name='MARY JOYCE',
        last_name='OCAÑA',
        username='alias.student',
    )
    student_id = student.id
    faculty = await _seed_user(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        school_id='200324',
        first_name='MARIA LEE',
        last_name='ARANZADO',
        username='alias.faculty',
    )
    faculty_id = faculty.id
    subject = await _seed_subject(
        db_session,
        university_id=university_id,
        course_code='BRN CHEM 101',
        descriptive_title='BRN CHEM 101',
    )
    term_id = await db_session.scalar(
        select(SchoolTerm.id)
        .join(SchoolYear, SchoolYear.id == SchoolTerm.school_year_id)
        .where(
            SchoolTerm.university_id == university_id,
            SchoolYear.year_start == 2024,
            SchoolYear.year_end == 2025,
            SchoolTerm.semester == '1st Semester',
        )
        .limit(1)
    )
    assert term_id is not None
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    offering = SubjectOffering(
        university_id=university_id,
        subject_id=subject.id,
        faculty_id=faculty_id,
        school_term_id=term_id,
        modality_id=modality_id,
        edp_code='39016-20242025-1S',
        historical_edp_code='39016',
        subject_type=SubjectType.STANDARD,
    )
    db_session.add(offering)
    template, _version = await _seed_student_template(db_session, admin_context=admin_context)
    offering_id = offering.id
    await db_session.commit()

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(template=template),
        files={'file': ('historical.csv', _canonical_csv_payload(), 'text/csv')},
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_historical_import_analysis(db_session, session_id=session_id)
    await _run_historical_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    session_body = session_response.json()
    assert session_body['status'] == 'completed'

    archive = await db_session.get(HistoricalEvaluationArchive, session_body['result']['archiveId'])
    assert archive is not None
    record = await db_session.scalar(
        select(HistoricalEvaluationRecord).where(
            HistoricalEvaluationRecord.archive_id == archive.id
        )
    )
    assert record is not None
    assert record.student_user_id == student_id
    assert record.faculty_user_id == faculty_id
    assert record.subject_offering_id == offering_id

    run = await db_session.scalar(
        select(EvaluationAnalysisRun)
        .join(
            EvaluationAnalysisTimeframe,
            EvaluationAnalysisTimeframe.id == EvaluationAnalysisRun.timeframe_id,
        )
        .where(EvaluationAnalysisTimeframe.source_archive_id == archive.id)
    )
    assert run is not None
    run_id = run.id

    result = await _run_historical_analysis_run(
        db_session,
        run_id=int(run_id),
    )
    db_session.expire_all()

    stored_run = await db_session.get(EvaluationAnalysisRun, run_id)
    assert stored_run is not None
    assert result.action == 'completed'
    assert stored_run.status == AnalysisRunStatus.COMPLETED
