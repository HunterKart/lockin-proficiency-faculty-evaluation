from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from io import BytesIO
from typing import Final

from fastapi import UploadFile
from fastapi_users.password import PasswordHelper
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.timezone import ensure_timezone, now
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
from app.models.historical_evaluations import HistoricalEvaluationArchive
from app.models.major_department import MajorDepartment, MajorDepartmentEducationLevel
from app.models.notification import Notification
from app.models.program import Program
from app.models.role import Role, RoleName
from app.models.university import University, UniversityRegistrationRequest
from app.models.university_setup_import import (
    UniversitySetupImportSession,
    UniversitySetupImportStatus,
    UniversitySetupImportType,
)
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.schemas.university_setup import HistoricalEvaluationsImportMetadata
from app.services.enrollment_listing import EnrollmentListingSyncService
from app.services.evaluations.assignments import _build_template_version_payload
from app.services.university_setup import UniversitySetupService
from app.services.university_setup_imports import (
    UniversitySetupImportSessionService,
    stage_import_upload,
)

MANUAL_QA_SEED_KEY: Final = 'dev_manual_qa_university_setup_scale_closeout_v1'
TENANT_ACRONYM: Final = 'USCQ'
TENANT_NAME: Final = 'University Setup Scale Closeout QA'
TENANT_WEBSITE: Final = 'https://university-setup-closeout.example.edu'
ADMIN_USERNAME: Final = 'uscq.admin'
ADMIN_PASSWORD: Final = 'CloseoutQA7!'
ADMIN_PIN: Final = '135790'
FACULTY_USERNAME: Final = 'uscq.faculty'
FACULTY_PASSWORD: Final = 'CloseoutFaculty7!'
STUDENT_USERNAME_PREFIX: Final = 'uscq.student'
STUDENT_PASSWORD: Final = 'CloseoutStudent7!'
_PASSWORD_HELPER: Final = PasswordHelper()
_SECTION_COUNTS: Final = (8, 16, 7, 11, 11)


@dataclass(frozen=True, slots=True)
class UniversitySetupScaleCloseoutQaConfig:
    closed_enrollment_count: int = 48
    current_enrollment_count: int = 12
    archive_record_count: int = 120


@dataclass(frozen=True, slots=True)
class UniversitySetupScaleCloseoutQaAccountSummary:
    username: str
    password: str
    display_name: str
    pin: str | None = None


@dataclass(frozen=True, slots=True)
class _SeedUserSnapshot:
    id: int
    school_id: str
    first_name: str
    last_name: str


@dataclass(frozen=True, slots=True)
class UniversitySetupScaleCloseoutQaSummary:
    university_id: int
    university_name: str
    university_acronym: str
    admin_account: UniversitySetupScaleCloseoutQaAccountSummary
    closed_term_label: str
    current_term_label: str
    closed_enrollment_count: int
    current_enrollment_count: int
    completed_session_id: int
    failed_session_id: int
    archive_id: int
    archive_row_count: int


def config_for_profile(profile: str) -> UniversitySetupScaleCloseoutQaConfig:
    if profile == 'smoke':
        return UniversitySetupScaleCloseoutQaConfig(
            closed_enrollment_count=12,
            current_enrollment_count=4,
            archive_record_count=16,
        )
    return UniversitySetupScaleCloseoutQaConfig()


async def cleanup_university_setup_scale_closeout_qa(session: AsyncSession) -> int:
    university = await session.scalar(
        select(University).where(University.acronym == TENANT_ACRONYM)
    )
    request = await session.scalar(
        select(UniversityRegistrationRequest).where(
            UniversityRegistrationRequest.acronym == TENANT_ACRONYM
        )
    )
    if university is None:
        if request is not None:
            await session.delete(request)
            await session.commit()
            return 1
        return 0

    sessions = (
        (
            await session.execute(
                select(UniversitySetupImportSession).where(
                    UniversitySetupImportSession.university_id == university.id
                )
            )
        )
        .scalars()
        .all()
    )
    import_service = UniversitySetupImportSessionService(session)
    for import_session in sessions:
        await import_service.delete_staged_file(session=import_session)

    await session.execute(delete(Notification).where(Notification.university_id == university.id))
    await session.execute(
        delete(HistoricalEvaluationArchive).where(
            HistoricalEvaluationArchive.university_id == university.id
        )
    )
    await session.execute(
        delete(UniversitySetupImportSession).where(
            UniversitySetupImportSession.university_id == university.id
        )
    )
    await session.execute(delete(Enrollment).where(Enrollment.university_id == university.id))
    await session.execute(
        delete(SubjectOffering).where(SubjectOffering.university_id == university.id)
    )
    await session.execute(delete(Subject).where(Subject.university_id == university.id))
    await session.execute(delete(SchoolTerm).where(SchoolTerm.university_id == university.id))
    await session.execute(delete(SchoolYear).where(SchoolYear.university_id == university.id))
    await session.execute(
        delete(EvaluationTemplate).where(EvaluationTemplate.university_id == university.id)
    )
    await session.execute(delete(User).where(User.university_id == university.id))
    await session.execute(delete(Department).where(Department.university_id == university.id))
    await session.execute(delete(Program).where(Program.university_id == university.id))
    await session.execute(
        delete(MajorDepartment).where(MajorDepartment.university_id == university.id)
    )
    await session.delete(university)
    if request is not None:
        await session.delete(request)
    await session.commit()
    return 1


async def seed_university_setup_scale_closeout_qa(
    session: AsyncSession,
    *,
    config: UniversitySetupScaleCloseoutQaConfig,
) -> UniversitySetupScaleCloseoutQaSummary:
    await cleanup_university_setup_scale_closeout_qa(session)

    role_map = await _ensure_roles(session)
    university = await _ensure_seed_university(session)
    university_id = int(university.id)
    university_name = university.name
    university_acronym = university.acronym
    modality = await _ensure_modality(session)
    terms = await _ensure_terms(session, university_id=university_id)
    major_department, department, program = await _ensure_taxonomy(
        session,
        university_id=university_id,
    )
    department_id = int(department.id)
    program_id = int(program.id)
    admin = await _ensure_seed_user(
        session,
        university_id=university_id,
        role_map=role_map,
        username=ADMIN_USERNAME,
        school_id='USCQ-ADM-001',
        first_name='Celia',
        last_name='Ramos',
        email='uscq.admin@example.edu',
        role_names=(RoleName.UNIVERSITY_ADMIN,),
        password=ADMIN_PASSWORD,
        pin=ADMIN_PIN,
        department_id=department_id,
        program_id=None,
    )
    faculty = await _ensure_seed_user(
        session,
        university_id=university_id,
        role_map=role_map,
        username=FACULTY_USERNAME,
        school_id='USCQ-FAC-001',
        first_name='Marco',
        last_name='Luna',
        email='uscq.faculty@example.edu',
        role_names=(RoleName.FACULTY,),
        password=FACULTY_PASSWORD,
        pin=None,
        department_id=department_id,
        program_id=None,
    )
    students = await _ensure_students(
        session,
        university_id=university_id,
        role_map=role_map,
        department_id=department_id,
        program_id=program_id,
        total=max(
            config.closed_enrollment_count,
            config.current_enrollment_count,
            config.archive_record_count,
        ),
    )
    admin_id = int(admin.id)
    admin_display_name = f'{admin.first_name} {admin.last_name}'
    faculty_id = int(faculty.id)
    faculty_snapshot = _SeedUserSnapshot(
        id=faculty_id,
        school_id=faculty.school_id,
        first_name=faculty.first_name,
        last_name=faculty.last_name,
    )
    student_snapshots = [
        _SeedUserSnapshot(
            id=int(student.id),
            school_id=student.school_id,
            first_name=student.first_name,
            last_name=student.last_name,
        )
        for student in students
    ]
    template, template_version = await _ensure_historical_template(
        session,
        university_id=university_id,
        created_by_user_id=admin_id,
    )
    template_id = int(template.id)
    template_version_number = int(template_version.version_number)
    closed_subject = await _ensure_subject(
        session,
        university_id=university_id,
        course_code='USCQ-HIST-101',
        descriptive_title='Historical Teaching Review',
    )
    current_subject = await _ensure_subject(
        session,
        university_id=university_id,
        course_code='USCQ-CURR-201',
        descriptive_title='Current Enrollment Review',
    )
    closed_offering = await _ensure_subject_offering(
        session,
        university_id=university_id,
        subject_id=int(closed_subject.id),
        faculty_id=faculty_id,
        school_term_id=int(terms[TermSemester.FIRST].id),
        modality_id=int(modality.id),
        edp_code='39016',
        historical_edp_code='39016',
        room='QA-101',
    )
    current_offering = await _ensure_subject_offering(
        session,
        university_id=university_id,
        subject_id=int(current_subject.id),
        faculty_id=faculty_id,
        school_term_id=int(terms[TermSemester.SECOND].id),
        modality_id=int(modality.id),
        edp_code='49017',
        historical_edp_code='49017',
        room='QA-201',
    )
    closed_offering_id = int(closed_offering.id)
    current_offering_id = int(current_offering.id)
    await _ensure_enrollments(
        session,
        university_id=university_id,
        closed_offering_id=closed_offering_id,
        current_offering_id=current_offering_id,
        students=students,
        closed_count=config.closed_enrollment_count,
        current_count=config.current_enrollment_count,
    )
    await EnrollmentListingSyncService(session).refresh_university(university_id=university_id)
    await session.commit()

    metadata = HistoricalEvaluationsImportMetadata(
        source_label='uscq-historical.xlsx',
        academic_year_label='2024-2025',
        semester_label='1st Semester',
        import_mode='students_only',
        evaluator_source='student',
        template_id=template_id,
        template_version_number=template_version_number,
    )
    service = UniversitySetupService(session)
    completed_session = await _create_historical_import_session(
        session,
        university_id=university_id,
        created_by_user_id=admin_id,
        metadata=metadata,
        payload=_historical_csv_payload(
            students=student_snapshots[: config.archive_record_count],
            faculty=faculty_snapshot,
            record_count=config.archive_record_count,
        ),
        filename='uscq-historical-completed.csv',
    )
    completed_session_id = int(completed_session.id)
    await service.run_historical_import_analysis_session(session_id=completed_session_id)
    await service.run_historical_import_apply_session(session_id=completed_session_id)
    session.expire_all()
    completed_session = await _load_import_session(session, session_id=completed_session_id)
    if completed_session.status != UniversitySetupImportStatus.COMPLETED:
        raise RuntimeError(
            f'Expected completed historical import session, got {completed_session.status.value}.'
        )
    completed_result = completed_session.result_summary_json or {}
    archive_id = int(completed_result.get('archive_id') or 0)
    if archive_id <= 0:
        raise RuntimeError('Completed historical import did not produce archive id.')

    failed_session = await _create_historical_import_session(
        session,
        university_id=university_id,
        created_by_user_id=admin_id,
        metadata=metadata,
        payload=_historical_csv_payload(
            students=student_snapshots[:2],
            faculty=faculty_snapshot,
            record_count=2,
            duplicate_rows=True,
        ),
        filename='uscq-historical-duplicates.csv',
    )
    failed_session_id = int(failed_session.id)
    await service.run_historical_import_analysis_session(session_id=failed_session_id)
    await service.run_historical_import_apply_session(session_id=failed_session_id)
    session.expire_all()
    failed_session = await _load_import_session(session, session_id=failed_session_id)
    if failed_session.status != UniversitySetupImportStatus.APPLY_FAILED:
        raise RuntimeError(
            f'Expected failed historical import session, got {failed_session.status.value}.'
        )

    completed_session.expires_at = ensure_timezone(now())
    failed_session.expires_at = ensure_timezone(now())
    await session.commit()
    await UniversitySetupImportSessionService(session).cleanup_expired_sessions()
    await session.commit()

    closed_term_label = '2024-2025 · 1st Semester'
    current_term_label = '2026-2027 · 1st Semester'
    return UniversitySetupScaleCloseoutQaSummary(
        university_id=university_id,
        university_name=university_name,
        university_acronym=university_acronym,
        admin_account=UniversitySetupScaleCloseoutQaAccountSummary(
            username=ADMIN_USERNAME,
            password=ADMIN_PASSWORD,
            display_name=admin_display_name,
            pin=ADMIN_PIN,
        ),
        closed_term_label=closed_term_label,
        current_term_label=current_term_label,
        closed_enrollment_count=config.closed_enrollment_count,
        current_enrollment_count=config.current_enrollment_count,
        completed_session_id=completed_session_id,
        failed_session_id=failed_session_id,
        archive_id=archive_id,
        archive_row_count=config.archive_record_count,
    )


async def _ensure_roles(session: AsyncSession) -> dict[RoleName, Role]:
    rows = (
        (
            await session.execute(
                select(Role).where(
                    Role.name.in_(
                        [
                            RoleName.STUDENT.value,
                            RoleName.FACULTY.value,
                            RoleName.UNIVERSITY_ADMIN.value,
                        ]
                    )
                )
            )
        )
        .scalars()
        .all()
    )
    mapping = {RoleName(role.name): role for role in rows}
    missing = [
        role_name
        for role_name in (RoleName.STUDENT, RoleName.FACULTY, RoleName.UNIVERSITY_ADMIN)
        if role_name not in mapping
    ]
    if missing:
        raise RuntimeError(f'Missing roles required for closeout QA seed: {missing!r}')
    return mapping


async def _ensure_seed_university(session: AsyncSession) -> University:
    request = UniversityRegistrationRequest(
        university_name=TENANT_NAME,
        acronym=TENANT_ACRONYM,
        registrant_first_name='Scale',
        registrant_last_name='Operator',
        registrant_job_title='QA Lead',
        registrant_email='uscq.operator@example.edu',
        has_authority=True,
        accepted_terms=True,
        public_lookup_hash='uscq-closeout-seed',
        street='1 Scale Closeout Way',
        city='Mandaue City',
        country='Philippines',
        province='Cebu',
        postal_code='6014',
        official_website=TENANT_WEBSITE,
        status='approved',
        claim_status='unclaimed',
        resubmission_sequence=1,
    )
    session.add(request)
    await session.flush()

    university = University(
        university_registration_requests_id=request.id,
        name=TENANT_NAME,
        acronym=TENANT_ACRONYM,
        street='1 Scale Closeout Way',
        city='Mandaue City',
        country='Philippines',
        province='Cebu',
        postal_code='6014',
        official_website=TENANT_WEBSITE,
        status='active',
        activated_at=now(),
    )
    session.add(university)
    await session.flush()
    return university


async def _ensure_modality(session: AsyncSession) -> Modality:
    modality = await session.scalar(
        select(Modality).where(Modality.name == ModalityName.FACE_TO_FACE)
    )
    if modality is None:
        modality = Modality(name=ModalityName.FACE_TO_FACE)
        session.add(modality)
        await session.flush()
    return modality


async def _ensure_terms(
    session: AsyncSession, *, university_id: int
) -> dict[TermSemester, SchoolTerm]:
    closed_year = SchoolYear(
        university_id=university_id,
        year_start=2024,
        year_end=2025,
        is_active=False,
        version=1,
    )
    current_year = SchoolYear(
        university_id=university_id,
        year_start=2026,
        year_end=2027,
        is_active=True,
        version=1,
    )
    session.add_all([closed_year, current_year])
    await session.flush()

    closed_term = SchoolTerm(
        university_id=university_id,
        school_year_id=closed_year.id,
        semester=TermSemester.FIRST,
    )
    current_term = SchoolTerm(
        university_id=university_id,
        school_year_id=current_year.id,
        semester=TermSemester.FIRST,
    )
    session.add_all([closed_term, current_term])
    await session.flush()
    return {
        TermSemester.FIRST: closed_term,
        TermSemester.SECOND: current_term,
    }


async def _ensure_taxonomy(
    session: AsyncSession,
    *,
    university_id: int,
) -> tuple[MajorDepartment, Department, Program]:
    major_department = MajorDepartment(
        university_id=university_id,
        name='College',
        code='COL',
        education_level=MajorDepartmentEducationLevel.COLLEGE,
    )
    session.add(major_department)
    await session.flush()
    department = Department(
        university_id=university_id,
        major_department_id=major_department.id,
        name='College of Computing',
        short_name='CCS',
    )
    session.add(department)
    await session.flush()
    program = Program(
        university_id=university_id,
        department_id=department.id,
        name='Bachelor of Science in Information Technology',
        program_code='BSIT',
    )
    session.add(program)
    await session.flush()
    return major_department, department, program


async def _ensure_seed_user(
    session: AsyncSession,
    *,
    university_id: int,
    role_map: dict[RoleName, Role],
    username: str,
    school_id: str,
    first_name: str,
    last_name: str,
    email: str,
    role_names: tuple[RoleName, ...],
    password: str,
    pin: str | None,
    department_id: int | None,
    program_id: int | None,
) -> User:
    user = User(
        university_id=university_id,
        school_id=school_id,
        first_name=first_name,
        last_name=last_name,
        username=username,
        email=email,
        hashed_password=_PASSWORD_HELPER.hash(password),
        pin_hash=_PASSWORD_HELPER.hash(pin) if pin else None,
        department_id=department_id,
        program_id=program_id,
        status=UserStatus.ACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    session.add(user)
    await session.flush()
    session.add_all(
        [UserRole(user_id=user.id, role_id=role_map[role_name].id) for role_name in role_names]
    )
    return user


async def _ensure_students(
    session: AsyncSession,
    *,
    university_id: int,
    role_map: dict[RoleName, Role],
    department_id: int,
    program_id: int,
    total: int,
) -> list[User]:
    students: list[User] = []
    for index in range(total):
        student = await _ensure_seed_user(
            session,
            university_id=university_id,
            role_map=role_map,
            username=f'{STUDENT_USERNAME_PREFIX}.{index + 1:03d}',
            school_id=f'USCQ-STU-{index + 1:03d}',
            first_name=f'Student{index + 1:03d}',
            last_name='Closeout',
            email=f'uscq.student.{index + 1:03d}@example.edu',
            role_names=(RoleName.STUDENT,),
            password=STUDENT_PASSWORD,
            pin=None,
            department_id=department_id,
            program_id=program_id,
        )
        students.append(student)
    return students


async def _ensure_historical_template(
    session: AsyncSession,
    *,
    university_id: int,
    created_by_user_id: int,
) -> tuple[EvaluationTemplate, EvaluationTemplateVersion]:
    template = EvaluationTemplate(
        university_id=university_id,
        code='USCQ-HIST',
        name='USCQ Historical Faculty Evaluation',
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
        status=TemplateStatus.ACTIVE,
        version=1,
        created_by=created_by_user_id,
        updated_by=created_by_user_id,
    )

    criterion_count = len(_SECTION_COUNTS)
    base_weight = (Decimal('100.00') / Decimal(criterion_count)).quantize(Decimal('0.01'))
    weights = [base_weight for _ in _SECTION_COUNTS]
    weights[-1] += Decimal('100.00') - sum(weights)

    question_order = 1
    for index, question_count in enumerate(_SECTION_COUNTS, start=1):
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
    template.questions.append(
        TemplateQuestion(
            type=QuestionType.OPEN_ENDED,
            prompt='General feedback',
            is_required=False,
            order_index=question_order,
        )
    )
    session.add(template)
    await session.flush()

    template_version = EvaluationTemplateVersion(
        template_id=template.id,
        version_number=template.version,
        payload=_build_template_version_payload(template),
    )
    session.add(template_version)
    await session.flush()
    return template, template_version


async def _ensure_subject(
    session: AsyncSession,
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
    session.add(subject)
    await session.flush()
    return subject


async def _ensure_subject_offering(
    session: AsyncSession,
    *,
    university_id: int,
    subject_id: int,
    faculty_id: int,
    school_term_id: int,
    modality_id: int,
    edp_code: str,
    historical_edp_code: str,
    room: str,
) -> SubjectOffering:
    offering = SubjectOffering(
        university_id=university_id,
        subject_id=subject_id,
        faculty_id=faculty_id,
        school_term_id=school_term_id,
        modality_id=modality_id,
        edp_code=edp_code,
        historical_edp_code=historical_edp_code,
        subject_type=SubjectType.STANDARD,
        days='MWF',
        room=room,
    )
    session.add(offering)
    await session.flush()
    return offering


async def _ensure_enrollments(
    session: AsyncSession,
    *,
    university_id: int,
    closed_offering_id: int,
    current_offering_id: int,
    students: list[User],
    closed_count: int,
    current_count: int,
) -> None:
    session.add_all(
        [
            Enrollment(
                university_id=university_id,
                student_id=student.id,
                subject_offering_id=closed_offering_id,
            )
            for student in students[:closed_count]
        ]
    )
    session.add_all(
        [
            Enrollment(
                university_id=university_id,
                student_id=student.id,
                subject_offering_id=current_offering_id,
            )
            for student in students[:current_count]
        ]
    )
    await session.flush()


async def _create_historical_import_session(
    session: AsyncSession,
    *,
    university_id: int,
    created_by_user_id: int,
    metadata: HistoricalEvaluationsImportMetadata,
    payload: str,
    filename: str,
) -> UniversitySetupImportSession:
    upload = UploadFile(file=BytesIO(payload.encode('utf-8')), filename=filename)
    staged_upload = await stage_import_upload(file=upload, import_kind='historical-evaluations')
    import_session = await UniversitySetupImportSessionService(session).create_session(
        university_id=university_id,
        created_by_user_id=created_by_user_id,
        import_type=UniversitySetupImportType.HISTORICAL_EVALUATIONS,
        staged_upload=staged_upload,
        metadata=metadata.model_dump(mode='json'),
    )
    await session.commit()
    return import_session


async def _load_import_session(
    session: AsyncSession,
    *,
    session_id: int,
) -> UniversitySetupImportSession:
    import_session = await session.scalar(
        select(UniversitySetupImportSession).where(UniversitySetupImportSession.id == session_id)
    )
    if import_session is None:
        raise RuntimeError(f'Import session {session_id} not found.')
    return import_session


def _historical_csv_payload(
    *,
    students: list[_SeedUserSnapshot],
    faculty: _SeedUserSnapshot,
    record_count: int,
    duplicate_rows: bool = False,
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
            for index in range(1, len(_SECTION_COUNTS) + 1)
            for header in (f'section_{index}_values', f'section_{index}_score')
        ],
        'open_response_1',
    ]
    rows = [','.join(headers)]

    for index in range(record_count):
        student = students[0] if duplicate_rows else students[index]
        registered_on = '8/12/2024 16:40' if duplicate_rows else _registered_on_value(index)
        row = [
            student.school_id,
            student.last_name,
            student.first_name,
            'College',
            'College of Computing',
            'Bachelor of Science in Information Technology',
            f'BSIT-1{index % 3 + 1}A',
            '39016',
            'Historical Teaching Review',
            '',
            faculty.school_id,
            faculty.last_name,
            faculty.first_name,
            '2024-2025 1st sem',
            registered_on,
            *[value for count in _SECTION_COUNTS for value in (_section_values(count), '4.0')],
            f'Stable historical response {index + 1}',
        ]
        rows.append(','.join(_quote_csv_value(value) for value in row))
    return '\n'.join(rows) + '\n'


def _registered_on_value(index: int) -> str:
    month = (index % 9) + 1
    day = (index % 20) + 1
    minute = index % 60
    return f'{month}/{day}/2024 16:{minute:02d}'


def _section_values(count: int) -> str:
    return ','.join('3' for _ in range(count))


def _quote_csv_value(value: str) -> str:
    if ',' in value or '"' in value:
        escaped = value.replace('"', '""')
        return f'"{escaped}"'
    return value


__all__ = [
    'MANUAL_QA_SEED_KEY',
    'UniversitySetupScaleCloseoutQaConfig',
    'UniversitySetupScaleCloseoutQaSummary',
    'cleanup_university_setup_scale_closeout_qa',
    'config_for_profile',
    'seed_university_setup_scale_closeout_qa',
]
