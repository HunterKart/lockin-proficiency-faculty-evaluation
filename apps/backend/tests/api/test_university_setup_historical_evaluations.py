from __future__ import annotations

import csv
from copy import deepcopy
from datetime import timedelta
from decimal import Decimal
from enum import StrEnum
from io import BytesIO, StringIO
from zipfile import ZipFile

import app.api.v1.endpoints.evaluations_analysis_results as analysis_results_endpoint_module
import app.jobs.evaluation_analysis as analysis_jobs
import pytest
from app.core.config import settings
from app.core.timezone import ensure_timezone, now
from app.models.academic import (
    Modality,
    ModalityName,
    SchoolTerm,
    SchoolYear,
    Subject,
    SubjectOffering,
    SubjectType,
)
from app.models.department import Department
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
    HistoricalTaxonomyResolutionStatus,
)
from app.models.major_department import MajorDepartment
from app.models.role import RoleName
from app.models.university_setup_import import (
    UniversitySetupImportStatus,
    UniversitySetupImportType,
)
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.services.evaluations.assignments import _build_template_version_payload
from app.services.university_setup import UniversitySetupService
from app.services.university_setup_imports import UniversitySetupImportSessionService
from fastapi import status
from httpx import AsyncClient
from openpyxl import Workbook
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .conftest import AdminContext, login_admin

PARTNER_SECTION_COUNTS = (8, 16, 7, 11, 11)
_LAST_MAJOR_DEPARTMENT_ID: int | None = None


class MajorDepartmentEducationLevel(StrEnum):
    BASIC_ED = 'basic_ed'
    SENIOR_HIGH = 'senior_high'
    COLLEGE = 'college'


@pytest.fixture(autouse=True)
def _reset_selected_major_department_id() -> None:
    global _LAST_MAJOR_DEPARTMENT_ID
    _LAST_MAJOR_DEPARTMENT_ID = None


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


def _remember_major_department_id(major_department_id: int) -> None:
    global _LAST_MAJOR_DEPARTMENT_ID
    _LAST_MAJOR_DEPARTMENT_ID = int(major_department_id)


async def _seed_selected_major_department(
    db_session: AsyncSession,
    *,
    admin_context: AdminContext,
    name: str = 'College',
    code: str = 'COL',
) -> MajorDepartment:
    major_department = MajorDepartment(
        university_id=admin_context.university.id,
        name=name,
        code=code,
    )
    db_session.add(major_department)
    await db_session.flush()
    _remember_major_department_id(int(major_department.id))
    return major_department


def _historical_import_metadata(
    *,
    template: EvaluationTemplate,
    major_department_id: int | None = None,
) -> dict[str, str]:
    selected_major_department_id = major_department_id or _LAST_MAJOR_DEPARTMENT_ID
    assert selected_major_department_id is not None
    return {
        'source_label': 'College.xlsx',
        'academic_year_label': '2024-2025',
        'semester_label': '1st Semester',
        'major_department_id': str(selected_major_department_id),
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
    department: str = 'College of Nursing',
    program: str = 'BSN',
    class_section: str = 'BSN-1A',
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
        department,
        program,
        class_section,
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


def _canonical_csv_multirow_payload(
    *,
    row_overrides: list[dict[str, str]],
    registered_on: str = '8/12/2024 16:40',
    active_term: str = '2024-2025 1st sem',
    major_department: str = 'College',
    department: str = 'College of Nursing',
    program: str = 'BSN',
    class_section: str = 'BSN-1A',
    subject_title: str = 'BRN CHEM 101',
    open_responses: tuple[str, ...] = ('Respectful teacher',),
    section_counts: tuple[int, ...] = PARTNER_SECTION_COUNTS,
) -> str:
    base_payload = _canonical_csv_payload(
        registered_on=registered_on,
        active_term=active_term,
        major_department=major_department,
        department=department,
        program=program,
        class_section=class_section,
        subject_title=subject_title,
        open_responses=open_responses,
        section_counts=section_counts,
    )
    reader = csv.DictReader(StringIO(base_payload))
    fieldnames = list(reader.fieldnames or [])
    base_row = next(reader)

    output = StringIO()
    writer = csv.DictWriter(output, fieldnames=fieldnames, lineterminator='\n')
    writer.writeheader()
    for overrides in row_overrides:
        next_row = dict(base_row)
        next_row.update(overrides)
        writer.writerow(next_row)
    return output.getvalue()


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
    major_department: str = 'Basic Education',
    department: str = 'Junior High School',
    program: str = 'Basic Ed',
    class_section: str = '10-EMERALD',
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
        class_section,
        program,
        department,
        major_department,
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


async def _seed_historical_taxonomy(
    db_session: AsyncSession,
    *,
    university_id: int,
    major_name: str,
    major_code: str,
    education_level: MajorDepartmentEducationLevel,
    department_name: str,
    department_code: str,
) -> tuple[MajorDepartment, Department]:
    major_department = MajorDepartment(
        university_id=university_id,
        name=major_name,
        code=major_code,
    )
    db_session.add(major_department)
    await db_session.flush()
    _remember_major_department_id(int(major_department.id))
    department = Department(
        university_id=university_id,
        major_department_id=major_department.id,
        name=department_name,
        short_name=department_code,
    )
    db_session.add(department)
    await db_session.flush()
    return major_department, department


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
    major_department = MajorDepartment(
        university_id=admin_context.university.id,
        name='College',
        code='COL',
    )
    db_session.add(major_department)
    await db_session.flush()
    _remember_major_department_id(int(major_department.id))
    db_session.add(
        Department(
            university_id=admin_context.university.id,
            major_department_id=major_department.id,
            name='College of Nursing',
            short_name='CON',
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
async def test_analyze_historical_import_allows_exact_faculty_match_across_basic_ed_departments(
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
    basic_ed_major = MajorDepartment(
        university_id=admin_context.university.id,
        name='Basic Education',
        code='BE',
    )
    db_session.add(basic_ed_major)
    await db_session.flush()
    db_session.add_all(
        [
            Department(
                university_id=admin_context.university.id,
                major_department_id=basic_ed_major.id,
                name='Basic Education Department',
                short_name='BED',
            ),
            Department(
                university_id=admin_context.university.id,
                major_department_id=basic_ed_major.id,
                name='Junior High School',
                short_name='JHS',
            ),
        ]
    )
    await db_session.commit()

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(
            template=template,
            major_department_id=int(basic_ed_major.id),
        ),
        files={
            'file': (
                'historical-basic-ed.csv',
                _canonical_csv_multirow_payload(
                    major_department='Basic Education',
                    department='BED',
                    program='Basic Ed',
                    class_section='10-EMERALD',
                    row_overrides=[
                        {},
                        {
                            'department': 'JHS',
                            'program': 'Junior High',
                            'class_section': '9-SAPPHIRE',
                            'registered_on': '8/13/2024 16:40',
                        },
                    ],
                ),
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
    assert session_body['status'] == 'ready_for_apply'
    assert session_body['rowsDetected'] == 2
    assert session_body['validRows'] == 2
    assert session_body['warningCount'] == 0
    assert session_body['errorCount'] == 0

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}/rows',
        params={'status': 'all'},
    )
    assert rows_response.status_code == status.HTTP_200_OK, rows_response.text
    rows = rows_response.json()['rows']
    assert {row['matchedFacultyId'] for row in rows} == {rows[0]['matchedFacultyId']}
    assert {row['resolvedDepartmentLabel'] for row in rows} == {'BED', 'JHS'}
    assert all(row['status'] == 'valid' for row in rows)
    assert all(
        'multiple historical departments' not in ' '.join(row['messages']).lower() for row in rows
    )


@pytest.mark.asyncio
async def test_analyze_historical_import_allows_exact_faculty_match_across_college_departments(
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
    college_major = MajorDepartment(
        university_id=admin_context.university.id,
        name='College',
        code='CL',
    )
    db_session.add(college_major)
    await db_session.flush()
    db_session.add_all(
        [
            Department(
                university_id=admin_context.university.id,
                major_department_id=college_major.id,
                name='College of Business Administration',
                short_name='CBA',
            ),
            Department(
                university_id=admin_context.university.id,
                major_department_id=college_major.id,
                name='College of Computer Studies',
                short_name='CCS',
            ),
        ]
    )
    await db_session.commit()

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(
            template=template,
            major_department_id=int(college_major.id),
        ),
        files={
            'file': (
                'historical-college.csv',
                _canonical_csv_multirow_payload(
                    major_department='College',
                    department='CBA',
                    program='BSBA',
                    class_section='BSBA-1A',
                    row_overrides=[
                        {},
                        {
                            'department': 'CCS',
                            'program': 'BSCS',
                            'class_section': 'BSCS-1A',
                            'registered_on': '8/13/2024 16:40',
                        },
                    ],
                ),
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
    assert session_body['status'] == 'ready_for_apply'
    assert session_body['rowsDetected'] == 2
    assert session_body['validRows'] == 2
    assert session_body['warningCount'] == 0
    assert session_body['errorCount'] == 0

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}/rows',
        params={'status': 'all'},
    )
    assert rows_response.status_code == status.HTTP_200_OK, rows_response.text
    rows = rows_response.json()['rows']
    assert {row['matchedFacultyId'] for row in rows} == {rows[0]['matchedFacultyId']}
    assert {row['resolvedDepartmentLabel'] for row in rows} == {'CBA', 'CCS'}
    assert all(row['status'] == 'valid' for row in rows)
    assert all(
        'multiple historical departments' not in ' '.join(row['messages']).lower() for row in rows
    )


@pytest.mark.asyncio
async def test_analyze_historical_import_xlsx_accepts_partner_aliases_and_real_timestamp_format(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    template, _ = await _seed_student_template(db_session, admin_context=admin_context)
    await _seed_historical_taxonomy(
        db_session,
        university_id=admin_context.university.id,
        major_name='Basic Education',
        major_code='BED',
        education_level=MajorDepartmentEducationLevel.BASIC_ED,
        department_name='Junior High School',
        department_code='JHS',
    )
    await db_session.commit()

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
async def test_analyze_historical_import_accepts_basic_education_family_major_labels(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    template, _ = await _seed_student_template(db_session, admin_context=admin_context)
    basic_ed_major, _ = await _seed_historical_taxonomy(
        db_session,
        university_id=admin_context.university.id,
        major_name='Basic Education',
        major_code='BE',
        education_level=MajorDepartmentEducationLevel.BASIC_ED,
        department_name='Basic Education Department',
        department_code='BED',
    )
    await _seed_historical_taxonomy(
        db_session,
        university_id=admin_context.university.id,
        major_name='Junior High School',
        major_code='JH',
        education_level=MajorDepartmentEducationLevel.BASIC_ED,
        department_name='Junior High School',
        department_code='JHS',
    )
    await db_session.commit()

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(
            template=template,
            major_department_id=int(basic_ed_major.id),
        ),
        files={
            'file': (
                'historical-jh.xlsx',
                _partner_workbook_payload(
                    major_department='JH',
                    department='JHS',
                    program='Junior High',
                    class_section='9-SAPPHIRE',
                ),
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
    assert session_body['errorCount'] == 0
    assert session_body['majorDepartmentLabel'] == 'Basic Education'

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}/rows',
        params={'status': 'all'},
    )
    assert rows_response.status_code == status.HTTP_200_OK, rows_response.text
    row = rows_response.json()['rows'][0]
    assert row['majorDepartmentLabel'] == 'JH'
    assert row['resolvedMajorDepartmentLabel'] == 'Basic Education'


@pytest.mark.asyncio
async def test_revalidate_historical_import_can_fix_major_department_mapping_error(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    template, _ = await _seed_student_template(db_session, admin_context=admin_context)
    basic_ed_major, _ = await _seed_historical_taxonomy(
        db_session,
        university_id=admin_context.university.id,
        major_name='Basic Education',
        major_code='BE',
        education_level=MajorDepartmentEducationLevel.BASIC_ED,
        department_name='Junior High School',
        department_code='JHS',
    )
    basic_ed_major_id = int(basic_ed_major.id)
    await db_session.commit()

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(
            template=template,
            major_department_id=basic_ed_major_id,
        ),
        files={
            'file': (
                'historical-college.xlsx',
                _partner_workbook_payload(
                    major_department='College',
                    department='JHS',
                    program='Junior High',
                ),
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            )
        },
    )

    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']

    await _run_historical_import_analysis(db_session, session_id=session_id)

    failed_session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert failed_session_response.status_code == status.HTTP_200_OK, failed_session_response.text
    failed_session = failed_session_response.json()
    assert failed_session['status'] == 'analysis_failed'
    assert failed_session['errorCount'] >= 1

    revalidate_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/revalidate',
        json={
            'sessionId': session_id,
            'taxonomyMappings': [
                {
                    'labelType': 'major_department',
                    'sourceLabel': 'College',
                    'targetId': basic_ed_major_id,
                }
            ],
            'rowResolutions': [],
        },
    )

    assert revalidate_response.status_code == status.HTTP_200_OK, revalidate_response.text
    revalidated_session = revalidate_response.json()
    assert revalidated_session['status'] == 'ready_for_apply'
    assert revalidated_session['errorCount'] == 0

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}/rows',
        params={'status': 'all'},
    )
    assert rows_response.status_code == status.HTTP_200_OK, rows_response.text
    assert rows_response.json()['rows'][0]['resolvedMajorDepartmentLabel'] == 'Basic Education'


@pytest.mark.asyncio
async def test_apply_historical_import_rejects_analysis_failed_session_until_revalidated(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    template, _ = await _seed_student_template(db_session, admin_context=admin_context)
    basic_ed_major, _ = await _seed_historical_taxonomy(
        db_session,
        university_id=admin_context.university.id,
        major_name='Basic Education',
        major_code='BE',
        education_level=MajorDepartmentEducationLevel.BASIC_ED,
        department_name='Junior High School',
        department_code='JHS',
    )
    await db_session.commit()

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(
            template=template,
            major_department_id=int(basic_ed_major.id),
        ),
        files={
            'file': (
                'historical-college.xlsx',
                _partner_workbook_payload(
                    major_department='College',
                    department='JHS',
                    program='Junior High',
                ),
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            )
        },
    )

    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']

    await _run_historical_import_analysis(db_session, session_id=session_id)

    apply_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/apply',
        json={
            'sessionId': session_id,
            'duplicateWarningsAcknowledged': False,
            'taxonomyMappings': [],
            'rowResolutions': [],
        },
    )

    assert apply_response.status_code == status.HTTP_409_CONFLICT, apply_response.text
    assert apply_response.json()['error']['code'] == 'IMPORT_SESSION_NOT_READY'


@pytest.mark.asyncio
async def test_analyze_historical_import_rejects_template_section_count_mismatch(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    template, _ = await _seed_student_template(db_session, admin_context=admin_context)
    await _seed_selected_major_department(db_session, admin_context=admin_context)
    await db_session.commit()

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
    assert session_body['globalErrors'] == []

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
    await _seed_selected_major_department(db_session, admin_context=admin_context)
    await db_session.commit()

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
    assert session_body['globalErrors'] == []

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
    await _seed_selected_major_department(db_session, admin_context=admin_context)
    await db_session.commit()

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
    assert session_body['globalErrors'] == []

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
    await _seed_selected_major_department(db_session, admin_context=admin_context)
    await db_session.commit()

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
async def test_analyze_historical_import_uses_selected_major_department_when_file_column_is_blank(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    template, _ = await _seed_student_template(db_session, admin_context=admin_context)
    major_department = MajorDepartment(
        university_id=admin_context.university.id,
        name='College',
        code='COL',
    )
    db_session.add(major_department)
    await db_session.flush()
    _remember_major_department_id(int(major_department.id))
    db_session.add(
        Department(
            university_id=admin_context.university.id,
            major_department_id=major_department.id,
            name='College of Nursing',
            short_name='CON',
        )
    )
    await db_session.commit()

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
    assert session_body['status'] == 'ready_for_apply'
    assert session_body['warningCount'] == 1
    assert session_body['errorCount'] == 0

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}/rows',
        params={'status': 'all'},
    )
    rows_body = rows_response.json()
    assert rows_body['rows'][0]['majorDepartmentLabel'] == ''
    assert rows_body['rows'][0]['status'] == 'warning'
    assert rows_body['rows'][0]['majorDepartmentResolutionStatus'] == 'confirmed'
    assert rows_body['rows'][0]['resolvedMajorDepartmentLabel'] == 'College'
    assert rows_body['rows'][0]['suggestedMajorDepartmentLabel'] is None


@pytest.mark.asyncio
async def test_analyze_historical_import_rejects_row_major_department_mismatch_with_selected_major(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    template, _ = await _seed_student_template(db_session, admin_context=admin_context)
    major_department = MajorDepartment(
        university_id=admin_context.university.id,
        name='College',
        code='COL',
    )
    db_session.add(major_department)
    await db_session.flush()
    _remember_major_department_id(int(major_department.id))
    db_session.add(
        Department(
            university_id=admin_context.university.id,
            major_department_id=major_department.id,
            name='College of Nursing',
            short_name='CON',
        )
    )
    await db_session.commit()

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(template=template),
        files={
            'file': (
                'historical.csv',
                _canonical_csv_payload(major_department='Allied Health'),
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
    assert rows_body['rows'][0]['status'] == 'error'
    assert any(
        message == 'Row major department must match the selected major department "College".'
        for message in rows_body['rows'][0]['messages']
    )


@pytest.mark.asyncio
async def test_apply_historical_import_persists_selected_major_department_on_archive(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    await _seed_historical_matching_context(
        db_session,
        admin_context=admin_context,
        roles=roles,
    )
    template = await db_session.get(EvaluationTemplate, 1)
    assert template is not None
    major_department = MajorDepartment(
        university_id=admin_context.university.id,
        name='College',
        code='COL',
    )
    db_session.add(major_department)
    await db_session.flush()
    _remember_major_department_id(int(major_department.id))
    major_department_id = int(major_department.id)
    db_session.add(
        Department(
            university_id=admin_context.university.id,
            major_department_id=major_department.id,
            name='Computing and Data Studies',
            short_name='CDS',
        )
    )
    await db_session.commit()

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(template=template),
        files={
            'file': (
                'historical.csv',
                _canonical_csv_payload(
                    major_department='',
                    department='Computing and Data Studies',
                    program='',
                    class_section='SEC-A',
                ),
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
    assert session_body['status'] == 'ready_for_apply'
    assert session_body['warningCount'] == 0
    assert session_body['errorCount'] == 0

    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}/rows',
        params={'status': 'all'},
    )
    rows_body = rows_response.json()
    assert rows_body['rows'][0]['majorDepartmentLabel'] == ''
    assert rows_body['rows'][0]['status'] == 'valid'
    assert rows_body['rows'][0]['resolvedMajorDepartmentLabel'] == 'College'

    apply_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/apply',
        json={'sessionId': session_id},
    )
    assert apply_response.status_code == status.HTTP_202_ACCEPTED, apply_response.text

    await _run_historical_import_apply(db_session, session_id=session_id)

    completed_session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert completed_session_response.status_code == status.HTTP_200_OK, (
        completed_session_response.text
    )
    completed_session_body = completed_session_response.json()
    archive = await db_session.get(
        HistoricalEvaluationArchive,
        completed_session_body['result']['archiveId'],
    )
    assert archive is not None
    assert archive.major_department_id == major_department_id
    assert archive.major_department_label == 'College'


@pytest.mark.asyncio
async def test_analyze_historical_import_returns_row_error_for_blank_subject_title(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    template, _ = await _seed_student_template(db_session, admin_context=admin_context)
    await _seed_selected_major_department(db_session, admin_context=admin_context)
    await db_session.commit()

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
    await _seed_selected_major_department(db_session, admin_context=admin_context)
    await db_session.commit()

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
    await _seed_selected_major_department(db_session, admin_context=admin_context)
    await db_session.commit()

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
    await _seed_historical_taxonomy(
        db_session,
        university_id=admin_context.university.id,
        major_name='College',
        major_code='COL',
        education_level=MajorDepartmentEducationLevel.COLLEGE,
        department_name='College of Nursing',
        department_code='CON',
    )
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
    assert list_body['groups'][0]['academicYearLabel'] == '2024-2025'
    assert list_body['groups'][0]['semesterLabel'] == '1st Semester'
    assert list_body['groups'][0]['archiveCount'] == 1
    assert list_body['groups'][0]['majorDepartmentLabels'] == ['College']
    assert list_body['groups'][0]['templateNames'] == [template_name]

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

    grouped_download_response = await api_client.get(
        '/api/v1/university-admin/university-setup/historical-evaluations/archive-groups/download',
        params={'academicYear': '2024-2025', 'semester': '1st Semester'},
    )
    assert grouped_download_response.status_code == status.HTTP_200_OK, (
        grouped_download_response.text
    )
    assert grouped_download_response.headers['content-type'] == 'application/zip'
    with ZipFile(BytesIO(grouped_download_response.content)) as archive_zip:
        names = archive_zip.namelist()
        assert names == ['historical-evaluations-2024-2025-1st-semester-college.csv']
        grouped_text = archive_zip.read(names[0]).decode('utf-8')
    assert template_name in grouped_text
    assert 'Respectful teacher' in grouped_text
    assert 'College of Nursing' in grouped_text


@pytest.mark.asyncio
async def test_historical_archive_overview_groups_same_term_archives_and_exports_zip_by_major_department(  # noqa: E501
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
    college_major, _ = await _seed_historical_taxonomy(
        db_session,
        university_id=admin_context.university.id,
        major_name='College',
        major_code='COL',
        education_level=MajorDepartmentEducationLevel.COLLEGE,
        department_name='College of Nursing',
        department_code='CON',
    )
    basic_ed_major, _ = await _seed_historical_taxonomy(
        db_session,
        university_id=admin_context.university.id,
        major_name='Basic Education',
        major_code='BED',
        education_level=MajorDepartmentEducationLevel.BASIC_ED,
        department_name='Junior High School',
        department_code='JHS',
    )
    college_major_id = int(college_major.id)
    basic_ed_major_id = int(basic_ed_major.id)
    template_id = int(template.id)
    template_version = int(template.version)
    await db_session.commit()

    first_analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data={
            'source_label': 'College.xlsx',
            'academic_year_label': '2024-2025',
            'semester_label': '1st Semester',
            'major_department_id': str(college_major_id),
            'template_id': str(template_id),
            'template_version_number': str(template_version),
        },
        files={'file': ('college.csv', _canonical_csv_payload(), 'text/csv')},
    )
    assert first_analyze_response.status_code == status.HTTP_202_ACCEPTED, (
        first_analyze_response.text
    )
    first_session_id = first_analyze_response.json()['sessionId']
    await _run_historical_import_analysis(db_session, session_id=first_session_id)
    await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/apply',
        json={'sessionId': first_session_id},
    )
    await _run_historical_import_apply(db_session, session_id=first_session_id)

    second_analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data={
            'source_label': 'College.xlsx',
            'academic_year_label': '2024-2025',
            'semester_label': '1st Semester',
            'major_department_id': str(basic_ed_major_id),
            'template_id': str(template_id),
            'template_version_number': str(template_version),
        },
        files={
            'file': (
                'basic-ed.csv',
                _canonical_csv_payload(
                    major_department='Basic Education',
                    department='Junior High School',
                    program='Basic Ed',
                ),
                'text/csv',
            )
        },
    )
    assert second_analyze_response.status_code == status.HTTP_202_ACCEPTED, (
        second_analyze_response.text
    )
    second_session_id = second_analyze_response.json()['sessionId']
    await _run_historical_import_analysis(db_session, session_id=second_session_id)
    await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/apply',
        json={'sessionId': second_session_id},
    )
    await _run_historical_import_apply(db_session, session_id=second_session_id)

    list_response = await api_client.get(
        '/api/v1/university-admin/university-setup/historical-evaluations/archives',
        params={'academicYear': '2024-2025', 'semester': '1st Semester'},
    )
    assert list_response.status_code == status.HTTP_200_OK, list_response.text
    list_body = list_response.json()
    assert len(list_body['groups']) == 1
    group = list_body['groups'][0]
    assert group['archiveCount'] == 2
    assert group['rowCount'] == 2
    assert group['majorDepartmentLabels'] == ['Basic Education', 'College']

    grouped_download_response = await api_client.get(
        '/api/v1/university-admin/university-setup/historical-evaluations/archive-groups/download',
        params={'academicYear': '2024-2025', 'semester': '1st Semester'},
    )
    assert grouped_download_response.status_code == status.HTTP_200_OK, (
        grouped_download_response.text
    )
    with ZipFile(BytesIO(grouped_download_response.content)) as archive_zip:
        names = sorted(archive_zip.namelist())
        assert names == [
            'historical-evaluations-2024-2025-1st-semester-basic-education.csv',
            'historical-evaluations-2024-2025-1st-semester-college.csv',
        ]
        basic_ed_text = archive_zip.read(names[0]).decode('utf-8')
        college_text = archive_zip.read(names[1]).decode('utf-8')
    assert 'Junior High School' in basic_ed_text
    assert 'College of Nursing' in college_text


@pytest.mark.asyncio
async def test_completed_historical_import_stays_in_overview_history_after_ttl_cleanup(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    university_id = admin_context.university.id
    await _seed_user(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        school_id='8399206',
        first_name='MARY JOYCE',
        last_name='OCAÑA',
        username='cleanup.student',
    )
    faculty = await _seed_user(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        school_id='200324',
        first_name='MARIA LEE',
        last_name='ARANZADO',
        username='cleanup.faculty',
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
    template, _ = await _seed_student_template(db_session, admin_context=admin_context)
    await _seed_historical_taxonomy(
        db_session,
        university_id=admin_context.university.id,
        major_name='College',
        major_code='COL',
        education_level=MajorDepartmentEducationLevel.COLLEGE,
        department_name='College of Nursing',
        department_code='CON',
    )
    await db_session.commit()

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(template=template),
        files={'file': ('historical.csv', _canonical_csv_payload(), 'text/csv')},
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_historical_import_analysis(db_session, session_id=session_id)
    await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/apply',
        json={'sessionId': session_id},
    )
    await _run_historical_import_apply(db_session, session_id=session_id)

    import_session = await UniversitySetupImportSessionService(db_session).get_session(
        university_id=university_id,
        import_type=UniversitySetupImportType.HISTORICAL_EVALUATIONS,
        session_id=session_id,
    )
    assert import_session is not None
    import_session.expires_at = ensure_timezone(now()) - timedelta(minutes=1)
    await db_session.commit()
    await UniversitySetupImportSessionService(db_session).cleanup_expired_sessions()
    await db_session.commit()

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    session_body = session_response.json()
    assert session_body['status'] == 'completed'
    assert session_body['hasStagedRows'] is False

    overview_response = await api_client.get(
        '/api/v1/university-admin/university-setup/import-sessions',
        params={'type': 'historical_evaluations', 'status': 'completed'},
    )
    assert overview_response.status_code == status.HTTP_200_OK, overview_response.text
    overview_body = overview_response.json()
    assert overview_body['summary']['completedCount'] >= 1
    assert any(item['sessionId'] == session_id for item in overview_body['items'])


@pytest.mark.asyncio
async def test_failed_historical_import_stays_in_overview_history_after_ttl_cleanup(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    university_id = admin_context.university.id
    await _seed_user(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.STUDENT,
        school_id='8399206',
        first_name='MARY JOYCE',
        last_name='OCAÑA',
        username='duplicates.student',
    )
    faculty = await _seed_user(
        db_session,
        admin_context=admin_context,
        roles=roles,
        role_name=RoleName.FACULTY,
        school_id='200324',
        first_name='MARIA LEE',
        last_name='ARANZADO',
        username='duplicates.faculty',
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
    template, _ = await _seed_student_template(db_session, admin_context=admin_context)
    await _seed_historical_taxonomy(
        db_session,
        university_id=admin_context.university.id,
        major_name='College',
        major_code='COL',
        education_level=MajorDepartmentEducationLevel.COLLEGE,
        department_name='College of Nursing',
        department_code='CON',
    )
    await db_session.commit()

    duplicate_payload = _canonical_csv_payload()
    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(template=template),
        files={
            'file': (
                'historical.csv',
                duplicate_payload + duplicate_payload.split('\n', 1)[1],
                'text/csv',
            )
        },
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_historical_import_analysis(db_session, session_id=session_id)
    await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/apply',
        json={'sessionId': session_id},
    )
    await _run_historical_import_apply(db_session, session_id=session_id)

    import_session = await UniversitySetupImportSessionService(db_session).get_session(
        university_id=university_id,
        import_type=UniversitySetupImportType.HISTORICAL_EVALUATIONS,
        session_id=session_id,
    )
    assert import_session is not None
    assert import_session.status == UniversitySetupImportStatus.APPLY_FAILED
    import_session.expires_at = ensure_timezone(now()) - timedelta(minutes=1)
    await db_session.commit()
    await UniversitySetupImportSessionService(db_session).cleanup_expired_sessions()
    await db_session.commit()

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    session_body = session_response.json()
    assert session_body['status'] == 'apply_failed'
    assert session_body['hasStagedRows'] is False

    overview_response = await api_client.get(
        '/api/v1/university-admin/university-setup/import-sessions',
        params={'type': 'historical_evaluations', 'status': 'failed'},
    )
    assert overview_response.status_code == status.HTTP_200_OK, overview_response.text
    overview_body = overview_response.json()
    assert overview_body['summary']['failedCount'] >= 1
    assert any(item['sessionId'] == session_id for item in overview_body['items'])


@pytest.mark.asyncio
async def test_apply_historical_import_preserves_raw_major_snapshot_on_resolution(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    template, offering = await _seed_historical_matching_context(
        db_session,
        admin_context=admin_context,
        roles=roles,
    )
    offering_id = int(offering.id)
    major_department = MajorDepartment(
        university_id=admin_context.university.id,
        name='College',
        code='COL',
    )
    db_session.add(major_department)
    await db_session.flush()
    _remember_major_department_id(int(major_department.id))
    department = Department(
        university_id=admin_context.university.id,
        major_department_id=major_department.id,
        name='College of Nursing',
        short_name='CON',
    )
    db_session.add(department)
    await db_session.flush()
    major_department_id = int(major_department.id)
    department_id = int(department.id)
    await db_session.commit()
    await db_session.refresh(offering)

    analyze_response = await api_client.post(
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
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_historical_import_analysis(db_session, session_id=session_id)

    apply_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/apply',
        json={
            'sessionId': session_id,
            'taxonomyMappings': [
                {
                    'labelType': 'department',
                    'sourceLabel': 'College of Nursing',
                    'targetId': department_id,
                }
            ],
            'rowResolutions': [
                {
                    'rowNumber': 2,
                    'majorDepartmentTargetId': major_department_id,
                }
            ],
        },
    )
    assert apply_response.status_code == status.HTTP_202_ACCEPTED, apply_response.text

    await _run_historical_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    session_body = session_response.json()
    archive = await db_session.get(HistoricalEvaluationArchive, session_body['result']['archiveId'])
    assert archive is not None
    assert archive.major_department_id == major_department_id
    assert archive.major_department_label == 'College'

    record = await db_session.scalar(
        select(HistoricalEvaluationRecord).where(
            HistoricalEvaluationRecord.archive_id == archive.id
        )
    )
    assert record is not None
    assert record.subject_offering_id == offering_id
    assert record.major_department_label == ''
    assert record.resolved_major_department_label == 'College'
    assert record.major_department_resolution_status is HistoricalTaxonomyResolutionStatus.CONFIRMED
    assert record.major_department_id == major_department_id
    assert record.department_label == 'College of Nursing'
    assert record.resolved_department_label == 'College of Nursing'
    assert record.department_resolution_status is HistoricalTaxonomyResolutionStatus.PROVIDED
    assert record.department_id == department_id


@pytest.mark.asyncio
async def test_historical_results_keep_snapshot_rollups_after_assignment_changes(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
    monkeypatch,
) -> None:
    monkeypatch.setattr(
        analysis_results_endpoint_module,
        'get_settings',
        lambda: settings.model_copy(update={'analysis_pipeline_enabled': True}),
    )
    await login_admin(api_client, admin_context)
    template, offering = await _seed_historical_matching_context(
        db_session,
        admin_context=admin_context,
        roles=roles,
    )
    faculty_id = int(offering.faculty_id)
    historical_major = MajorDepartment(
        university_id=admin_context.university.id,
        name='College',
        code='COL',
    )
    current_major = MajorDepartment(
        university_id=admin_context.university.id,
        name='Allied Health',
        code='AH',
    )
    db_session.add_all([historical_major, current_major])
    await db_session.flush()
    _remember_major_department_id(int(historical_major.id))
    historical_department = Department(
        university_id=admin_context.university.id,
        major_department_id=historical_major.id,
        name='College of Nursing',
        short_name='CON',
    )
    current_department = Department(
        university_id=admin_context.university.id,
        major_department_id=current_major.id,
        name='School of Allied Health',
        short_name='SAH',
    )
    db_session.add_all([historical_department, current_department])
    await db_session.flush()
    historical_major_id = int(historical_major.id)
    historical_department_id = int(historical_department.id)
    current_department_id = int(current_department.id)
    await db_session.commit()
    await db_session.refresh(offering)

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
        json={
            'sessionId': session_id,
            'taxonomyMappings': [
                {
                    'labelType': 'major_department',
                    'sourceLabel': 'College',
                    'targetId': historical_major_id,
                },
                {
                    'labelType': 'department',
                    'sourceLabel': 'College of Nursing',
                    'targetId': historical_department_id,
                },
            ],
        },
    )
    assert apply_response.status_code == status.HTTP_202_ACCEPTED, apply_response.text

    await _run_historical_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    archive_id = session_response.json()['result']['archiveId']
    archive = await db_session.get(HistoricalEvaluationArchive, archive_id)
    assert archive is not None

    faculty = await db_session.get(User, faculty_id)
    assert faculty is not None
    faculty.department_id = current_department_id
    db_session.add(faculty)
    await db_session.commit()

    run = await db_session.scalar(
        select(EvaluationAnalysisRun)
        .join(
            EvaluationAnalysisTimeframe,
            EvaluationAnalysisTimeframe.id == EvaluationAnalysisRun.timeframe_id,
        )
        .where(EvaluationAnalysisTimeframe.source_archive_id == archive.id)
    )
    assert run is not None
    result = await _run_historical_analysis_run(db_session, run_id=int(run.id))
    assert result.action == 'completed'

    department_response = await api_client.get(
        '/api/v1/evaluations/analysis/results/university/overview',
        params={
            'timeframe_id': run.timeframe_id,
            'scope': 'department',
            'department_id': historical_department_id,
        },
    )
    assert department_response.status_code == status.HTTP_200_OK, department_response.text
    department_body = department_response.json()
    assert department_body['empty_state'] == {'is_empty': False, 'reason': None}
    assert department_body['summary']['overall_score'] is not None

    moved_department_response = await api_client.get(
        '/api/v1/evaluations/analysis/results/university/overview',
        params={
            'timeframe_id': run.timeframe_id,
            'scope': 'department',
            'department_id': current_department_id,
        },
    )
    assert moved_department_response.status_code == status.HTTP_200_OK, (
        moved_department_response.text
    )
    moved_department_body = moved_department_response.json()
    assert moved_department_body['empty_state'] == {
        'is_empty': True,
        'reason': 'no_scope_results',
    }

    university_response = await api_client.get(
        '/api/v1/evaluations/analysis/results/university/overview',
        params={
            'timeframe_id': run.timeframe_id,
            'scope': 'university',
        },
    )
    assert university_response.status_code == status.HTTP_200_OK, university_response.text
    university_body = university_response.json()
    assert university_body['collections']['comparison_chart']['title'] == 'Major Department Scores'
    assert university_body['collections']['comparison_chart']['items'][0]['label'] == 'College'


@pytest.mark.asyncio
async def test_historical_university_open_ended_responses_load_template_without_async_lazy_io(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
    monkeypatch,
) -> None:
    monkeypatch.setattr(
        analysis_results_endpoint_module,
        'get_settings',
        lambda: settings.model_copy(update={'analysis_pipeline_enabled': True}),
    )
    await login_admin(api_client, admin_context)
    template, _offering = await _seed_historical_matching_context(
        db_session,
        admin_context=admin_context,
        roles=roles,
    )
    historical_major, historical_department = await _seed_historical_taxonomy(
        db_session,
        university_id=admin_context.university.id,
        education_level=MajorDepartmentEducationLevel.COLLEGE,
        major_name='College',
        major_code='COL',
        department_name='College of Nursing',
        department_code='CON',
    )
    historical_major_id = int(historical_major.id)
    historical_department_id = int(historical_department.id)
    await db_session.commit()

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=_historical_import_metadata(
            template=template,
            major_department_id=historical_major_id,
        ),
        files={
            'file': (
                'historical.csv',
                _canonical_csv_payload(open_responses=('Historical response',)),
                'text/csv',
            )
        },
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_historical_import_analysis(db_session, session_id=session_id)

    apply_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/apply',
        json={
            'sessionId': session_id,
            'taxonomyMappings': [
                {
                    'labelType': 'major_department',
                    'sourceLabel': 'College',
                    'targetId': historical_major_id,
                },
                {
                    'labelType': 'department',
                    'sourceLabel': 'College of Nursing',
                    'targetId': historical_department_id,
                },
            ],
        },
    )
    assert apply_response.status_code == status.HTTP_202_ACCEPTED, apply_response.text
    await _run_historical_import_apply(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    archive_id = session_response.json()['result']['archiveId']

    run = await db_session.scalar(
        select(EvaluationAnalysisRun)
        .join(
            EvaluationAnalysisTimeframe,
            EvaluationAnalysisTimeframe.id == EvaluationAnalysisRun.timeframe_id,
        )
        .where(EvaluationAnalysisTimeframe.source_archive_id == archive_id)
    )
    assert run is not None
    result = await _run_historical_analysis_run(db_session, run_id=int(run.id))
    assert result.action == 'completed'

    template_detail = await api_client.get(
        '/api/v1/evaluations/analysis/results/university/template-detail',
        params={
            'timeframe_id': run.timeframe_id,
            'scope': 'department',
            'department_id': historical_department_id,
        },
    )
    assert template_detail.status_code == status.HTTP_200_OK, template_detail.text
    question_id = template_detail.json()['collections']['sections'][0]['open_ended_questions'][0][
        'template_question_id'
    ]

    responses = await api_client.get(
        '/api/v1/evaluations/analysis/results/university/open-ended-responses',
        params={
            'timeframe_id': run.timeframe_id,
            'scope': 'department',
            'department_id': historical_department_id,
            'template_question_id': question_id,
            'page_size': 10,
        },
    )
    assert responses.status_code == status.HTTP_200_OK, responses.text
    body = responses.json()
    assert body['pagination']['total_items'] == 1
    assert body['items'][0]['text'] == 'Historical response'


@pytest.mark.asyncio
async def test_apply_historical_import_revalidates_template_mismatch(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    template, version = await _seed_student_template(db_session, admin_context=admin_context)
    await _seed_historical_taxonomy(
        db_session,
        university_id=admin_context.university.id,
        major_name='College',
        major_code='COL',
        education_level=MajorDepartmentEducationLevel.COLLEGE,
        department_name='College of Nursing',
        department_code='CON',
    )
    version_payload = deepcopy(version.payload)
    await db_session.commit()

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
    await _seed_historical_taxonomy(
        db_session,
        university_id=admin_context.university.id,
        major_name='College',
        major_code='COL',
        education_level=MajorDepartmentEducationLevel.COLLEGE,
        department_name='College of Nursing',
        department_code='CON',
    )
    await db_session.commit()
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
async def test_analyze_historical_import_blocks_already_imported_archive(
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
    await _seed_historical_taxonomy(
        db_session,
        university_id=admin_context.university.id,
        major_name='College',
        major_code='COL',
        education_level=MajorDepartmentEducationLevel.COLLEGE,
        department_name='College of Nursing',
        department_code='CON',
    )
    metadata = _historical_import_metadata(template=template)
    await db_session.commit()
    csv_payload = _canonical_csv_payload()

    first_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=metadata,
        files={'file': ('historical.csv', csv_payload, 'text/csv')},
    )
    assert first_response.status_code == status.HTTP_202_ACCEPTED, first_response.text
    first_session_id = first_response.json()['sessionId']
    await _run_historical_import_analysis(db_session, session_id=first_session_id)
    apply_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/apply',
        json={'sessionId': first_session_id},
    )
    assert apply_response.status_code == status.HTTP_202_ACCEPTED, apply_response.text
    await _run_historical_import_apply(db_session, session_id=first_session_id)

    second_response = await api_client.post(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/analyze',
        data=metadata,
        files={'file': ('historical.csv', csv_payload, 'text/csv')},
    )
    assert second_response.status_code == status.HTTP_202_ACCEPTED, second_response.text
    second_session_id = second_response.json()['sessionId']
    await _run_historical_import_analysis(db_session, session_id=second_session_id)

    session_response = await api_client.get(
        '/api/v1/university-admin/university-setup/historical-evaluations/import/sessions/'
        f'{second_session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    body = session_response.json()
    assert body['status'] == UniversitySetupImportStatus.ANALYSIS_FAILED.value
    assert body['lastErrorCode'] == 'HISTORICAL_ARCHIVE_DUPLICATE'
    assert body['lastErrorMessage'] == 'This historical evaluation file has already been imported.'
    assert 'This historical evaluation file has already been imported.' in body['globalErrors']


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
    await _seed_historical_taxonomy(
        db_session,
        university_id=admin_context.university.id,
        major_name='College',
        major_code='COL',
        education_level=MajorDepartmentEducationLevel.COLLEGE,
        department_name='College of Nursing',
        department_code='CON',
    )
    await db_session.commit()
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
    await _seed_historical_taxonomy(
        db_session,
        university_id=university_id,
        major_name='College',
        major_code='COL',
        education_level=MajorDepartmentEducationLevel.COLLEGE,
        department_name='College of Nursing',
        department_code='CON',
    )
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
