from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import time, timedelta
from decimal import Decimal
from typing import Final

from fastapi_users.password import PasswordHelper
from sqlalchemy import delete, func, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

import app.jobs.evaluation_analysis as analysis_jobs
import app.jobs.evaluations as lifecycle_jobs
from app.core.config import Settings, settings
from app.core.timezone import now
from app.db.seeds.evaluator_execution_qa import (
    _build_template_payload,
    _ensure_modality,
)
from app.db.seeds.uclm import seed_uclm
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
    AssignmentState,
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationTask,
    EvaluationTemplate,
    EvaluationTemplateVersion,
    IntendedEvaluator,
    LikertScale,
    PeriodState,
    QuestionType,
    TaskStatus,
    TemplateCriterion,
    TemplateMode,
    TemplateQuestion,
    TemplateStatus,
)
from app.models.evaluations_analysis import (
    AnalysisRunStatus,
    EvaluationAnalysisQualitativeResponse,
    EvaluationAnalysisRun,
)
from app.models.major_department import MajorDepartment
from app.models.role import Role, RoleName
from app.models.university import University, UniversityRegistrationRequest
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.schemas.evaluations.analysis_results import (
    AnalysisResultDepartmentScope,
    AnalysisResultEvaluatorSource,
    AnalysisResultUniversityScope,
)
from app.schemas.evaluations.execution import EvaluationSubmitRequest
from app.services.evaluations.analysis_manual_qa import get_alembic_head_revision
from app.services.evaluations.analysis_preflight import (
    EvaluationAnalysisPreflightService,
)
from app.services.evaluations.analysis_results import EvaluationAnalysisResultsService
from app.services.evaluations.analysis_runs import AnalysisRunService
from app.services.evaluations.execution import EvaluationExecutionService
from app.services.evaluations.tasks import AssignmentTaskService

MANUAL_QA_SEED_KEY: Final = 'dev_manual_qa_dashboard_e2e_v1'
TENANT_ACRONYM: Final = 'DMQ'
TENANT_NAME: Final = 'Dashboard Manual QA University'
TENANT_WEBSITE: Final = 'https://dashboard-manual-qa.example.edu'
ADMIN_PASSWORD: Final = 'AdminQA7!'
ADMIN_PIN: Final = '246810'
FACULTY_PASSWORD: Final = 'FacultyQA7!'
DEPARTMENT_HEAD_PASSWORD: Final = 'DeptHeadQA7!'
STUDENT_PASSWORD: Final = 'StudentQA7!'
_PASSWORD_HELPER: Final = PasswordHelper()
_FACULTY_FIRST_NAMES: Final = (
    'Ariana',
    'Benicio',
    'Camille',
    'Dario',
    'Elena',
    'Francis',
    'Giselle',
    'Harold',
    'Ivy',
    'Jonas',
    'Katrina',
    'Lorenzo',
)
_STUDENT_FIRST_NAMES: Final = (
    'Alyssa',
    'Bryan',
    'Chloe',
    'Diego',
    'Erika',
    'Felix',
    'Grace',
    'Hannah',
    'Ian',
    'Janelle',
    'Kurt',
    'Lara',
    'Mika',
    'Noah',
    'Olivia',
    'Paolo',
    'Quinn',
    'Rhea',
    'Seth',
    'Talia',
    'Uriel',
    'Vina',
    'Warren',
    'Yssa',
)
_LAST_NAMES: Final = (
    'Navarro',
    'Mendoza',
    'Castro',
    'Soriano',
    'Lopez',
    'Reyes',
    'Torres',
    'Garcia',
    'Morales',
    'Aquino',
    'Santos',
    'Rivera',
    'Bautista',
    'Campos',
    'Valdez',
    'Salazar',
)
_DEPARTMENT_BASES: Final = (
    ('Computing and Data Studies', 'CDS'),
    ('Business and Applied Analytics', 'BAA'),
    ('Education and Communication', 'EDC'),
    ('Health and Human Sciences', 'HHS'),
)
_PERIOD_PLANS: Final = (
    (
        '2025-2026-1-midterm',
        'AY 2025-2026 1st Semester Midterm',
        TermSemester.FIRST,
        'midterm',
        170,
        False,
    ),
    (
        '2025-2026-1-final',
        'AY 2025-2026 1st Semester Finals',
        TermSemester.FIRST,
        'final',
        120,
        False,
    ),
    (
        '2025-2026-2-midterm',
        'AY 2025-2026 2nd Semester Midterm',
        TermSemester.SECOND,
        'midterm',
        3,
        True,
    ),
)
_STUDENT_COMMENT_TRAITS: Final = (
    'keeps examples practical',
    'explains difficult topics clearly',
    'returns feedback on time',
    'organizes activities well',
    'connects lessons to real cases',
)
_DEPARTMENT_COMMENT_TRAITS: Final = (
    'coordinates well with the department',
    'submits teaching requirements on time',
    'keeps course delivery aligned with standards',
    'supports students consistently',
    'stays dependable during assessment periods',
)


@dataclass(frozen=True, slots=True)
class DashboardManualQaConfig:
    department_count: int = 3
    faculty_per_department: int = 3
    students_per_department: int = 18
    subjects_per_faculty: int = 2
    offerings_per_student: int = 3


@dataclass(frozen=True, slots=True)
class DashboardManualQaAccountSummary:
    role: str
    username: str
    password: str
    display_name: str
    department_name: str | None = None
    pin: str | None = None


@dataclass(frozen=True, slots=True)
class DashboardManualQaSentimentSummary:
    positive: int
    neutral: int
    negative: int


@dataclass(frozen=True, slots=True)
class DashboardManualQaPeriodSummary:
    slug: str
    label: str
    school_year_label: str
    semester: str
    assessment_period: str
    assessment_period_label: str
    period_id: int
    run_id: int
    run_status: str
    submissions_created: int
    pending_tasks_after_end: int
    has_incomplete_results_warning: bool
    response_sentiments: DashboardManualQaSentimentSummary
    response_gemini_count: int
    response_primary_fallback_count: int
    keyphrase_gemini_count: int
    keyphrase_primary_fallback_count: int
    total_fallback_count: int


@dataclass(frozen=True, slots=True)
class DashboardManualQaEvaluateeCoverageSummary:
    faculty_evaluatee_count: int
    department_head_evaluatee_count: int


@dataclass(frozen=True, slots=True)
class DashboardManualQaScopeVerificationSummary:
    faculty_self: bool
    department_head_self: bool
    department_head_department: bool
    university_admin_university: bool
    university_admin_department: bool


@dataclass(frozen=True, slots=True)
class DashboardManualQaSurfaceVerificationSummary:
    dashboard: bool
    evaluation_results: bool


@dataclass(frozen=True, slots=True)
class _DashboardManualQaExpectedRecordCounts:
    total: int
    period: int
    semester: int
    academic_year: int


@dataclass(frozen=True, slots=True)
class DashboardManualQaSummary:
    alembic_head_revision: str
    university_id: int
    university_name: str
    university_acronym: str
    department_count: int
    faculty_count: int
    department_head_count: int
    student_count: int
    offering_count: int
    admin_account: DashboardManualQaAccountSummary
    department_head_accounts: tuple[DashboardManualQaAccountSummary, ...]
    faculty_accounts: tuple[DashboardManualQaAccountSummary, ...]
    evaluatee_coverage: DashboardManualQaEvaluateeCoverageSummary
    scope_verification: DashboardManualQaScopeVerificationSummary
    surface_verification: DashboardManualQaSurfaceVerificationSummary
    periods: tuple[DashboardManualQaPeriodSummary, ...]


@dataclass(slots=True)
class _DepartmentSeed:
    order_index: int
    department: Department
    head: User
    faculty: list[User]
    students: list[User]


def _evaluatees_for_department(department_seed: _DepartmentSeed) -> list[User]:
    return [*department_seed.faculty, department_seed.head]


@dataclass(frozen=True, slots=True)
class _PeriodPlan:
    order_index: int
    slug: str
    label: str
    semester: TermSemester
    assessment_period: str
    end_days_ago: int
    leaves_incomplete_results: bool


def _school_year_label(term: SchoolTerm) -> str:
    if term.school_year is None:
        return f'School Year {term.school_year_id}'
    return f'AY {term.school_year.year_start} - {term.school_year.year_end}'


def _semester_label(term: SchoolTerm) -> str:
    return term.semester.value if hasattr(term.semester, 'value') else str(term.semester)


def _assessment_period_label(value: str) -> str:
    normalized = str(value).strip().lower()
    if normalized == 'midterm':
        return 'Midterm'
    if normalized == 'final':
        return 'Finals'
    return str(value).replace('_', ' ').title()


async def run_dashboard_manual_qa(
    session: AsyncSession,
    *,
    config: DashboardManualQaConfig | None = None,
    qa_settings: Settings = settings,
) -> DashboardManualQaSummary:
    active_config = config or DashboardManualQaConfig()
    if active_config.department_count < 1:
        raise RuntimeError('Dashboard manual QA config must seed at least one department.')
    if active_config.faculty_per_department < 1:
        raise RuntimeError('Dashboard manual QA config must seed at least one faculty member.')
    if active_config.students_per_department < 1:
        raise RuntimeError('Dashboard manual QA config must seed at least one student.')
    if active_config.subjects_per_faculty < 1:
        raise RuntimeError('Dashboard manual QA config must seed at least one subject per faculty.')
    if active_config.offerings_per_student < 1:
        raise RuntimeError('Dashboard manual QA config must seed at least one enrollment.')

    head_revision = get_alembic_head_revision()
    await _ensure_database_at_head(session, head_revision=head_revision)
    if not qa_settings.analysis_pipeline_enabled:
        raise RuntimeError('analysis_pipeline_enabled is off.')

    preflight_service = EvaluationAnalysisPreflightService(session=session, settings=qa_settings)
    preflight_service._ensure_model_release_is_staged()

    await seed_uclm(session)
    role_map = await _load_role_map(session)
    university = await _ensure_seed_university(session)
    modality = await _ensure_modality(session, name=ModalityName.FACE_TO_FACE)
    term_map = await _ensure_terms(session, university_id=university.id)

    admin = await _ensure_seed_user(
        session,
        university_id=university.id,
        role_map=role_map,
        username='dmq.admin',
        school_id='DMQ-ADM-001',
        first_name='Helena',
        last_name='Marquez',
        email='dmq.admin@example.edu',
        role_names=(RoleName.UNIVERSITY_ADMIN,),
        password=ADMIN_PASSWORD,
        pin=ADMIN_PIN,
        department_id=None,
    )
    departments = await _ensure_departments_and_users(
        session,
        university_id=university.id,
        role_map=role_map,
        config=active_config,
    )
    await session.flush()

    offering_count = await _ensure_offerings_and_enrollments(
        session,
        university_id=university.id,
        modality=modality,
        terms=term_map,
        departments=departments,
        config=active_config,
    )

    student_template, department_head_template = await _ensure_templates(
        session,
        university_id=university.id,
        created_by=admin.id,
    )

    period_plans = tuple(
        _PeriodPlan(
            order_index=index,
            slug=slug,
            label=label,
            semester=semester,
            assessment_period=assessment_period,
            end_days_ago=end_days_ago,
            leaves_incomplete_results=leaves_incomplete_results,
        )
        for index, (
            slug,
            label,
            semester,
            assessment_period,
            end_days_ago,
            leaves_incomplete_results,
        ) in enumerate(_PERIOD_PLANS)
    )

    await session.commit()

    period_summaries: list[DashboardManualQaPeriodSummary] = []
    for plan in period_plans:
        period = await _ensure_period(
            session,
            university_id=university.id,
            term_id=term_map[plan.semester].id,
            modality_id=modality.id,
            created_by=admin.id,
            plan=plan,
        )
        await _reset_period_state(session, period_id=period.id)
        await _bind_period_templates(
            session,
            period=period,
            student_template=student_template,
            department_head_template=department_head_template,
            assigned_by=admin.id,
        )
        period = await _load_period(session, period_id=period.id)

        task_service = AssignmentTaskService(session=session, settings=qa_settings)
        await task_service.materialize_period_tasks(period=period)
        await session.flush()

        tasks = await _load_tasks_for_period(session, period_id=period.id)
        execution_service = EvaluationExecutionService(session=session, settings=qa_settings)
        submissions_created = await _submit_period_tasks(
            session,
            service=execution_service,
            university_id=university.id,
            tasks=tasks,
            plan=plan,
            config=active_config,
            departments=departments,
        )

        lifecycle_result = await lifecycle_jobs.run_end_job(
            session=session,
            period_id=period.id,
            reference_time=period.end_at + timedelta(minutes=30),
            enqueue_analysis=False,
        )
        if lifecycle_result.action not in {'ended', 'noop'}:
            raise RuntimeError(
                f'Unexpected lifecycle action for dashboard QA period {period.id}: '
                f'{lifecycle_result.action}'
            )

        analysis_result = await analysis_jobs.run_evaluation_analysis_job(
            session=session,
            period_id=period.id,
            reference_time=period.end_at + timedelta(minutes=35),
        )
        if analysis_result.action not in {'completed', 'noop'}:
            raise RuntimeError(
                f'Unexpected analysis action for dashboard QA period {period.id}: '
                f'{analysis_result.action}'
            )
        if analysis_result.run_id is None:
            raise RuntimeError(f'Dashboard QA period {period.id} did not produce an analysis run.')

        run = await session.get(EvaluationAnalysisRun, analysis_result.run_id)
        if run is None:
            raise RuntimeError(f'Dashboard QA analysis run {analysis_result.run_id} is missing.')
        if run.status not in {
            AnalysisRunStatus.COMPLETED,
            AnalysisRunStatus.COMPLETED_PARTIAL,
        }:
            raise RuntimeError(
                f'Dashboard QA analysis run {run.id} finished with unexpected status '
                f'{run.status.value}.'
            )
        analysis_run_service = AnalysisRunService(session=session, settings=qa_settings)
        run_detail = await analysis_run_service.get_run_detail_for_university(
            run_id=run.id,
            university_id=university.id,
        )
        if run_detail is None:
            raise RuntimeError(
                f'Dashboard QA analysis run {run.id} detail could not be loaded for university '
                f'{university.id}.'
            )
        response_sentiments = await _load_response_sentiments_for_run(session, run_id=run.id)

        pending_after_end_count = await session.scalar(
            select(func.count(EvaluationTask.id)).where(
                EvaluationTask.period_id == period.id,
                EvaluationTask.status == TaskStatus.PENDING,
            )
        )
        period_summaries.append(
            DashboardManualQaPeriodSummary(
                slug=plan.slug,
                label=plan.label,
                school_year_label=run_detail.school_year_label,
                semester=run_detail.semester,
                assessment_period=run_detail.assessment_period,
                assessment_period_label=_assessment_period_label(run_detail.assessment_period),
                period_id=period.id,
                run_id=run.id,
                run_status=run.status.value,
                submissions_created=submissions_created,
                pending_tasks_after_end=int(pending_after_end_count or 0),
                has_incomplete_results_warning=analysis_result.has_incomplete_results_warning,
                response_sentiments=response_sentiments,
                response_gemini_count=run_detail.fallback_counts.response_gemini_count,
                response_primary_fallback_count=(
                    run_detail.fallback_counts.response_primary_fallback_count
                ),
                keyphrase_gemini_count=run_detail.fallback_counts.keyphrase_gemini_count,
                keyphrase_primary_fallback_count=(
                    run_detail.fallback_counts.keyphrase_primary_fallback_count
                ),
                total_fallback_count=run_detail.fallback_counts.total_fallback_count,
            )
        )
        await session.commit()

    scope_verification, surface_verification = await _verify_results_visibility(
        session,
        qa_settings=qa_settings,
        admin=admin,
        departments=departments,
        expected_record_counts=_expected_record_counts(periods=period_summaries),
        expected_department_count=len(departments),
    )

    return DashboardManualQaSummary(
        alembic_head_revision=head_revision,
        university_id=university.id,
        university_name=university.name,
        university_acronym=university.acronym,
        department_count=len(departments),
        faculty_count=sum(len(item.faculty) for item in departments),
        department_head_count=len(departments),
        student_count=sum(len(item.students) for item in departments),
        offering_count=offering_count,
        admin_account=DashboardManualQaAccountSummary(
            role='university_admin',
            username=admin.username,
            password=ADMIN_PASSWORD,
            display_name=_display_name(admin),
            pin=ADMIN_PIN,
        ),
        department_head_accounts=tuple(
            DashboardManualQaAccountSummary(
                role='department_head',
                username=department_seed.head.username,
                password=DEPARTMENT_HEAD_PASSWORD,
                display_name=_display_name(department_seed.head),
                department_name=department_seed.department.name,
            )
            for department_seed in departments
        ),
        faculty_accounts=tuple(
            DashboardManualQaAccountSummary(
                role='faculty',
                username=faculty.username,
                password=FACULTY_PASSWORD,
                display_name=_display_name(faculty),
                department_name=department_seed.department.name,
            )
            for department_seed in departments
            for faculty in department_seed.faculty
        ),
        evaluatee_coverage=DashboardManualQaEvaluateeCoverageSummary(
            faculty_evaluatee_count=sum(len(item.faculty) for item in departments),
            department_head_evaluatee_count=len(departments),
        ),
        scope_verification=scope_verification,
        surface_verification=surface_verification,
        periods=tuple(period_summaries),
    )


def _display_name(user: User) -> str:
    return ' '.join(part for part in (user.first_name, user.last_name) if part).strip()


async def _ensure_database_at_head(
    session: AsyncSession,
    *,
    head_revision: str,
) -> None:
    try:
        version_rows = (
            (await session.execute(text('SELECT version_num FROM alembic_version'))).scalars().all()
        )
    except SQLAlchemyError as exc:
        raise RuntimeError('Missing Alembic version table. Apply migrations before QA.') from exc

    current_revisions = {str(row) for row in version_rows if row is not None}
    if current_revisions != {head_revision}:
        raise RuntimeError(
            'Database is not at Alembic head. '
            f'Current revisions: {sorted(current_revisions) or ["<none>"]}; '
            f'expected: {head_revision}.'
        )


async def _load_role_map(session: AsyncSession) -> dict[RoleName, Role]:
    rows = (
        await session.execute(
            select(Role).where(
                Role.name.in_(
                    [
                        RoleName.STUDENT.value,
                        RoleName.FACULTY.value,
                        RoleName.DEPARTMENT_HEAD.value,
                        RoleName.UNIVERSITY_ADMIN.value,
                    ]
                )
            )
        )
    ).scalars()
    mapping = {RoleName(role.name): role for role in rows}
    missing = [
        role_name
        for role_name in (
            RoleName.STUDENT,
            RoleName.FACULTY,
            RoleName.DEPARTMENT_HEAD,
            RoleName.UNIVERSITY_ADMIN,
        )
        if role_name not in mapping
    ]
    if missing:
        raise RuntimeError(f'Missing roles required for dashboard QA seed: {missing!r}')
    return mapping


async def _ensure_seed_university(session: AsyncSession) -> University:
    request = await session.scalar(
        select(UniversityRegistrationRequest).where(
            UniversityRegistrationRequest.acronym == TENANT_ACRONYM
        )
    )
    if request is None:
        request = UniversityRegistrationRequest(
            university_name=TENANT_NAME,
            acronym=TENANT_ACRONYM,
            registrant_first_name='Manual',
            registrant_last_name='Operator',
            registrant_job_title='QA Lead',
            registrant_email='dmq.operator@example.edu',
            has_authority=True,
            accepted_terms=True,
            public_lookup_hash=hashlib.sha256(MANUAL_QA_SEED_KEY.encode('utf-8')).hexdigest(),
            street='1 Manual QA Avenue',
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
    else:
        request.university_name = TENANT_NAME
        request.official_website = TENANT_WEBSITE
        request.status = 'approved'
        request.accepted_terms = True
        request.has_authority = True

    university = await session.scalar(
        select(University).where(University.acronym == TENANT_ACRONYM)
    )
    if university is None:
        university = University(
            university_registration_requests_id=request.id,
            name=TENANT_NAME,
            acronym=TENANT_ACRONYM,
            street='1 Manual QA Avenue',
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
    else:
        university.university_registration_requests_id = request.id
        university.name = TENANT_NAME
        university.street = '1 Manual QA Avenue'
        university.city = 'Mandaue City'
        university.country = 'Philippines'
        university.province = 'Cebu'
        university.postal_code = '6014'
        university.official_website = TENANT_WEBSITE
        university.status = 'active'
        university.activated_at = now()

    return university


async def _ensure_terms(
    session: AsyncSession, *, university_id: int
) -> dict[TermSemester, SchoolTerm]:
    school_year = await session.scalar(
        select(SchoolYear).where(
            SchoolYear.university_id == university_id,
            SchoolYear.year_start == 2025,
            SchoolYear.year_end == 2026,
        )
    )
    if school_year is None:
        school_year = SchoolYear(
            university_id=university_id,
            year_start=2025,
            year_end=2026,
            is_active=True,
            version=1,
        )
        session.add(school_year)
        await session.flush()
    else:
        school_year.is_active = True

    terms: dict[TermSemester, SchoolTerm] = {}
    for semester in (TermSemester.FIRST, TermSemester.SECOND):
        term = await session.scalar(
            select(SchoolTerm).where(
                SchoolTerm.university_id == university_id,
                SchoolTerm.school_year_id == school_year.id,
                SchoolTerm.semester == semester,
            )
        )
        if term is None:
            term = SchoolTerm(
                university_id=university_id,
                school_year_id=school_year.id,
                semester=semester,
            )
            session.add(term)
            await session.flush()
        terms[semester] = term
    return terms


async def _ensure_departments_and_users(
    session: AsyncSession,
    *,
    university_id: int,
    role_map: dict[RoleName, Role],
    config: DashboardManualQaConfig,
) -> list[_DepartmentSeed]:
    major_department = await session.scalar(
        select(MajorDepartment).where(
            MajorDepartment.university_id == university_id,
            MajorDepartment.code == 'COL',
        )
    )
    if major_department is None:
        major_department = MajorDepartment(
            university_id=university_id,
            name='College',
            code='COL',
        )
        session.add(major_department)
        await session.flush()

    departments: list[_DepartmentSeed] = []
    for department_index in range(config.department_count):
        base_name, short_name = _department_identity(department_index)
        department = await session.scalar(
            select(Department).where(
                Department.university_id == university_id,
                Department.name == base_name,
            )
        )
        if department is None:
            department = Department(
                university_id=university_id,
                major_department_id=major_department.id,
                name=base_name,
                short_name=short_name,
            )
            session.add(department)
            await session.flush()
        else:
            department.major_department_id = major_department.id
            department.short_name = short_name

        head_first_name, head_last_name = _department_head_name(department_index)
        head = await _ensure_seed_user(
            session,
            university_id=university_id,
            role_map=role_map,
            username=f'dmq.head.{department_index + 1:02d}',
            school_id=f'DMQ-HEAD-{department_index + 1:02d}',
            first_name=head_first_name,
            last_name=head_last_name,
            email=f'dmq.head.{department_index + 1:02d}@example.edu',
            role_names=(RoleName.DEPARTMENT_HEAD, RoleName.FACULTY),
            password=DEPARTMENT_HEAD_PASSWORD,
            pin=None,
            department_id=department.id,
        )
        department.head_user_id = head.id

        faculty: list[User] = []
        for faculty_index in range(config.faculty_per_department):
            first_name, last_name = _faculty_name(department_index, faculty_index)
            faculty.append(
                await _ensure_seed_user(
                    session,
                    university_id=university_id,
                    role_map=role_map,
                    username=f'dmq.fac.{department_index + 1:02d}.{faculty_index + 1:02d}',
                    school_id=f'DMQ-FAC-{department_index + 1:02d}{faculty_index + 1:02d}',
                    first_name=first_name,
                    last_name=last_name,
                    email=(
                        f'dmq.fac.{department_index + 1:02d}.{faculty_index + 1:02d}@example.edu'
                    ),
                    role_names=(RoleName.FACULTY,),
                    password=FACULTY_PASSWORD,
                    pin=None,
                    department_id=department.id,
                )
            )

        students: list[User] = []
        for student_index in range(config.students_per_department):
            first_name, last_name = _student_name(department_index, student_index)
            students.append(
                await _ensure_seed_user(
                    session,
                    university_id=university_id,
                    role_map=role_map,
                    username=f'dmq.stu.{department_index + 1:02d}.{student_index + 1:03d}',
                    school_id=f'DMQ-STU-{department_index + 1:02d}{student_index + 1:03d}',
                    first_name=first_name,
                    last_name=last_name,
                    email=(
                        f'dmq.stu.{department_index + 1:02d}.{student_index + 1:03d}@example.edu'
                    ),
                    role_names=(RoleName.STUDENT,),
                    password=STUDENT_PASSWORD,
                    pin=None,
                    department_id=department.id,
                )
            )

        departments.append(
            _DepartmentSeed(
                order_index=department_index,
                department=department,
                head=head,
                faculty=faculty,
                students=students,
            )
        )
    return departments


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
) -> User:
    user = await session.scalar(
        select(User).where(
            User.university_id == university_id,
            User.username == username,
        )
    )
    if user is None:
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
            status=UserStatus.ACTIVE,
            is_active=True,
            is_verified=True,
            token_version=1,
        )
        session.add(user)
        await session.flush()
    else:
        user.school_id = school_id
        user.first_name = first_name
        user.last_name = last_name
        user.email = email
        user.hashed_password = _PASSWORD_HELPER.hash(password)
        user.pin_hash = _PASSWORD_HELPER.hash(pin) if pin else None
        user.department_id = department_id
        user.status = UserStatus.ACTIVE
        user.is_active = True
        user.is_verified = True
        user.token_version = 1

    for role_name in role_names:
        role = role_map[role_name]
        existing = await session.scalar(
            select(UserRole).where(
                UserRole.user_id == user.id,
                UserRole.role_id == role.id,
            )
        )
        if existing is None:
            session.add(UserRole(user_id=user.id, role_id=role.id))
    await session.flush()
    return user


async def _ensure_offerings_and_enrollments(
    session: AsyncSession,
    *,
    university_id: int,
    modality: Modality,
    terms: dict[TermSemester, SchoolTerm],
    departments: list[_DepartmentSeed],
    config: DashboardManualQaConfig,
) -> int:
    total_offerings = 0
    for semester, term in terms.items():
        for department_seed in departments:
            department_offerings: list[SubjectOffering] = []
            for faculty_index, faculty in enumerate(_evaluatees_for_department(department_seed)):
                for subject_index in range(config.subjects_per_faculty):
                    subject_code = (
                        f'DMQ-{department_seed.order_index + 1:02d}'
                        f'{faculty_index + 1:02d}{subject_index + 1:02d}'
                    )
                    subject = await _ensure_subject(
                        session,
                        university_id=university_id,
                        code=subject_code,
                        full_name=(
                            f'{department_seed.department.short_name} Manual QA Subject '
                            f'{faculty_index + 1}.{subject_index + 1}'
                        ),
                    )
                    offering = await _ensure_subject_offering(
                        session,
                        university_id=university_id,
                        subject_id=subject.id,
                        faculty_id=faculty.id,
                        term_id=term.id,
                        modality_id=modality.id,
                        edp_code=(
                            f'{TENANT_ACRONYM}-{semester.value[:3].upper()}-'
                            f'{department_seed.order_index + 1:02d}{faculty_index + 1:02d}'
                            f'{subject_index + 1:02d}'
                        ),
                        subject_type=(
                            SubjectType.LAB if subject_index % 2 == 1 else SubjectType.STANDARD
                        ),
                        start_time=time(hour=8 + ((faculty_index + subject_index) % 5) * 2),
                        end_time=time(hour=10 + ((faculty_index + subject_index) % 5) * 2),
                        days=('Mon,Wed' if subject_index % 2 == 0 else 'Tue,Thu'),
                        room=(
                            f'{department_seed.department.short_name}-{faculty_index + 1:02d}'
                            f'{subject_index + 1:02d}'
                        ),
                    )
                    department_offerings.append(offering)
                    total_offerings += 1

            for student_index, student in enumerate(department_seed.students):
                selected_offerings = _student_offering_window(
                    offerings=department_offerings,
                    student_index=student_index,
                    max_count=config.offerings_per_student,
                )
                for offering in selected_offerings:
                    await _ensure_enrollment(
                        session,
                        university_id=university_id,
                        student_id=student.id,
                        subject_offering_id=offering.id,
                    )
    return total_offerings


async def _ensure_subject(
    session: AsyncSession,
    *,
    university_id: int,
    code: str,
    full_name: str,
) -> Subject:
    subject = await session.scalar(
        select(Subject).where(
            Subject.university_id == university_id,
            Subject.subject_name_abbreviated == code,
        )
    )
    if subject is None:
        subject = Subject(
            university_id=university_id,
            subject_name_abbreviated=code,
            subject_full_name=full_name,
        )
        session.add(subject)
        await session.flush()
    else:
        subject.subject_full_name = full_name
    return subject


async def _ensure_subject_offering(
    session: AsyncSession,
    *,
    university_id: int,
    subject_id: int,
    faculty_id: int,
    term_id: int,
    modality_id: int,
    edp_code: str,
    subject_type: SubjectType,
    start_time: time,
    end_time: time,
    days: str,
    room: str,
) -> SubjectOffering:
    offering = await session.scalar(
        select(SubjectOffering).where(
            SubjectOffering.university_id == university_id,
            SubjectOffering.edp_code == edp_code,
        )
    )
    if offering is None:
        offering = SubjectOffering(
            university_id=university_id,
            subject_id=subject_id,
            faculty_id=faculty_id,
            school_term_id=term_id,
            modality_id=modality_id,
            edp_code=edp_code,
            subject_type=subject_type,
            start_time=start_time,
            end_time=end_time,
            days=days,
            room=room,
        )
        session.add(offering)
        await session.flush()
    else:
        offering.subject_id = subject_id
        offering.faculty_id = faculty_id
        offering.school_term_id = term_id
        offering.modality_id = modality_id
        offering.subject_type = subject_type
        offering.start_time = start_time
        offering.end_time = end_time
        offering.days = days
        offering.room = room
    return offering


async def _ensure_enrollment(
    session: AsyncSession,
    *,
    university_id: int,
    student_id: int,
    subject_offering_id: int,
) -> None:
    existing = await session.scalar(
        select(Enrollment).where(
            Enrollment.university_id == university_id,
            Enrollment.student_id == student_id,
            Enrollment.subject_offering_id == subject_offering_id,
        )
    )
    if existing is None:
        session.add(
            Enrollment(
                university_id=university_id,
                student_id=student_id,
                subject_offering_id=subject_offering_id,
            )
        )
        await session.flush()


async def _ensure_templates(
    session: AsyncSession,
    *,
    university_id: int,
    created_by: int,
) -> tuple[
    tuple[EvaluationTemplate, EvaluationTemplateVersion],
    tuple[EvaluationTemplate, EvaluationTemplateVersion],
]:
    student_template = await _ensure_template(
        session,
        university_id=university_id,
        created_by=created_by,
        code='DMQ-STUDENT-DASHBOARD',
        name='Dashboard Manual QA Student Template',
        intended=IntendedEvaluator.STUDENT,
        criteria=(
            ('Instructional Delivery', Decimal('35.00')),
            ('Learning Support', Decimal('35.00')),
            ('Classroom Environment', Decimal('30.00')),
        ),
        likert_prompts=(
            (0, 'Explains lessons clearly and keeps examples easy to follow.'),
            (0, 'Uses class time well and keeps activities organized.'),
            (1, 'Responds to questions with useful guidance and timely feedback.'),
            (2, 'Maintains a respectful and productive learning environment.'),
        ),
        open_prompt='What feedback would help this faculty member improve even further?',
    )
    department_head_template = await _ensure_template(
        session,
        university_id=university_id,
        created_by=created_by,
        code='DMQ-DEPARTMENT-DASHBOARD',
        name='Dashboard Manual QA Department Head Template',
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
        criteria=(
            ('Instructional Standards', Decimal('40.00')),
            ('Department Coordination', Decimal('30.00')),
            ('Professional Reliability', Decimal('30.00')),
        ),
        likert_prompts=(
            (0, 'Aligns teaching delivery with program expectations.'),
            (1, 'Coordinates well with departmental requirements and timelines.'),
            (2, 'Maintains professional reliability across the evaluation period.'),
            (0, 'Keeps instructional materials and assessment pacing consistent.'),
        ),
        open_prompt='What department-level feedback should be recorded for this faculty member?',
    )
    return student_template, department_head_template


async def _ensure_template(
    session: AsyncSession,
    *,
    university_id: int,
    created_by: int,
    code: str,
    name: str,
    intended: IntendedEvaluator,
    criteria: tuple[tuple[str, Decimal], ...],
    likert_prompts: tuple[tuple[int, str], ...],
    open_prompt: str,
) -> tuple[EvaluationTemplate, EvaluationTemplateVersion]:
    template = await session.scalar(
        select(EvaluationTemplate)
        .options(
            selectinload(EvaluationTemplate.criteria),
            selectinload(EvaluationTemplate.questions),
            selectinload(EvaluationTemplate.versions),
        )
        .where(
            EvaluationTemplate.university_id == university_id,
            EvaluationTemplate.code == code,
        )
    )
    if template is None:
        template = EvaluationTemplate(
            university_id=university_id,
            code=code,
            name=name,
            intended_evaluator=intended,
            likert_scale=LikertScale.FIVE_POINT,
            status=TemplateStatus.ACTIVE,
            version=1,
            created_by=created_by,
            updated_by=created_by,
        )
        session.add(template)
        await session.flush()

        criterion_rows: list[TemplateCriterion] = []
        for index, (title, weight) in enumerate(criteria):
            criterion = TemplateCriterion(
                template_id=template.id,
                order_index=index,
                title=title,
                description='Dashboard manual QA seeded criterion',
                weight_pct=weight,
            )
            session.add(criterion)
            criterion_rows.append(criterion)
        await session.flush()

        for index, (criterion_index, prompt) in enumerate(likert_prompts):
            session.add(
                TemplateQuestion(
                    template_id=template.id,
                    criterion_id=criterion_rows[criterion_index].id,
                    type=QuestionType.LIKERT,
                    prompt=prompt,
                    is_required=True,
                    order_index=index,
                )
            )
        session.add(
            TemplateQuestion(
                template_id=template.id,
                criterion_id=None,
                type=QuestionType.OPEN_ENDED,
                prompt=open_prompt,
                placeholder='Write at least 30 characters.',
                is_required=True,
                order_index=99,
            )
        )
        await session.flush()
        template = await session.scalar(
            select(EvaluationTemplate)
            .options(
                selectinload(EvaluationTemplate.criteria),
                selectinload(EvaluationTemplate.questions),
                selectinload(EvaluationTemplate.versions),
            )
            .where(EvaluationTemplate.id == template.id)
        )
        if template is None:
            raise RuntimeError('Dashboard QA template reload failed.')
    else:
        template.name = name
        template.status = TemplateStatus.ACTIVE
        template.updated_by = created_by

    version = next(
        (item for item in template.versions if item.version_number == template.version),
        None,
    )
    if version is None:
        version = EvaluationTemplateVersion(
            template_id=template.id,
            version_number=template.version,
            payload=_build_template_payload(template),
        )
        session.add(version)
        await session.flush()
    return template, version


async def _ensure_period(
    session: AsyncSession,
    *,
    university_id: int,
    term_id: int,
    modality_id: int,
    created_by: int,
    plan: _PeriodPlan,
) -> EvaluationPeriod:
    term = await session.scalar(
        select(SchoolTerm)
        .options(selectinload(SchoolTerm.school_year))
        .where(SchoolTerm.id == term_id)
    )
    if term is None:
        raise RuntimeError(f'Dashboard QA term {term_id} is missing.')

    period = await _find_seed_period(
        session,
        university_id=university_id,
        period_slug=plan.slug,
    )
    current_time = now()
    start_at = current_time - timedelta(days=2)
    end_at = current_time + timedelta(hours=2 + plan.order_index)
    summary_snapshot = {
        'seed_key': MANUAL_QA_SEED_KEY,
        'period_slug': plan.slug,
        'period_label': plan.label,
        'purpose': 'End-to-end dashboard manual QA seed',
        'generated_for_dashboard': True,
        'school_year_label': _school_year_label(term),
        'semester': _semester_label(term),
        'assessment_period': plan.assessment_period,
        'assessment_period_label': _assessment_period_label(plan.assessment_period),
    }
    if period is None:
        period = EvaluationPeriod(
            university_id=university_id,
            term_id=term_id,
            modality_id=modality_id,
            assessment_period=plan.assessment_period,
            state=PeriodState.ACTIVE,
            start_at=start_at,
            end_at=end_at,
            template_mode=TemplateMode.SEPARATE,
            notification_enabled=False,
            summary_snapshot=summary_snapshot,
            created_by=created_by,
            updated_by=created_by,
        )
        session.add(period)
        await session.flush()
    else:
        period.term_id = term_id
        period.modality_id = modality_id
        period.assessment_period = plan.assessment_period
        period.state = PeriodState.ACTIVE
        period.start_at = start_at
        period.end_at = end_at
        period.template_mode = TemplateMode.SEPARATE
        period.notification_enabled = False
        period.summary_snapshot = summary_snapshot
        period.updated_by = created_by
        await session.flush()
    return period


async def _find_seed_period(
    session: AsyncSession,
    *,
    university_id: int,
    period_slug: str,
) -> EvaluationPeriod | None:
    periods = (
        await session.execute(
            select(EvaluationPeriod).where(EvaluationPeriod.university_id == university_id)
        )
    ).scalars()
    for period in periods:
        snapshot = period.summary_snapshot or {}
        if (
            snapshot.get('seed_key') == MANUAL_QA_SEED_KEY
            and snapshot.get('period_slug') == period_slug
        ):
            return period
    return None


async def _reset_period_state(session: AsyncSession, *, period_id: int) -> None:
    runs = (
        await session.execute(
            select(EvaluationAnalysisRun).where(EvaluationAnalysisRun.period_id == period_id)
        )
    ).scalars()
    for run in runs:
        await session.delete(run)
    await session.flush()

    tasks = (
        (
            await session.execute(
                select(EvaluationTask)
                .options(
                    selectinload(EvaluationTask.draft),
                    selectinload(EvaluationTask.submission),
                )
                .where(EvaluationTask.period_id == period_id)
            )
        )
        .scalars()
        .all()
    )
    for task in tasks:
        if task.submission is not None:
            await session.delete(task.submission)
        if task.draft is not None:
            await session.delete(task.draft)
        await session.flush()
        await session.delete(task)
    await session.flush()

    await session.execute(
        delete(EvaluationPeriodTemplate).where(EvaluationPeriodTemplate.period_id == period_id)
    )
    await session.flush()


async def _bind_period_templates(
    session: AsyncSession,
    *,
    period: EvaluationPeriod,
    student_template: tuple[EvaluationTemplate, EvaluationTemplateVersion],
    department_head_template: tuple[EvaluationTemplate, EvaluationTemplateVersion],
    assigned_by: int,
) -> None:
    for evaluator_role, payload in (
        (IntendedEvaluator.STUDENT, student_template),
        (IntendedEvaluator.DEPARTMENT_HEAD, department_head_template),
    ):
        template, version = payload
        session.add(
            EvaluationPeriodTemplate(
                period_id=period.id,
                template_id=template.id,
                template_version_id=version.id,
                evaluator_role=evaluator_role,
                assigned_state=AssignmentState.ACTIVE,
                assigned_at=now(),
                assigned_by=assigned_by,
            )
        )
    await session.flush()


async def _load_period(session: AsyncSession, *, period_id: int) -> EvaluationPeriod:
    period = await session.scalar(
        select(EvaluationPeriod)
        .options(selectinload(EvaluationPeriod.assignments))
        .where(EvaluationPeriod.id == period_id)
    )
    if period is None:
        raise RuntimeError(f'Dashboard QA period {period_id} is missing.')
    return period


async def _load_tasks_for_period(session: AsyncSession, *, period_id: int) -> list[EvaluationTask]:
    return list(
        (
            await session.execute(
                select(EvaluationTask)
                .options(selectinload(EvaluationTask.template_version))
                .where(EvaluationTask.period_id == period_id)
            )
        ).scalars()
    )


async def _submit_period_tasks(
    session: AsyncSession,
    *,
    service: EvaluationExecutionService,
    university_id: int,
    tasks: list[EvaluationTask],
    plan: _PeriodPlan,
    config: DashboardManualQaConfig,
    departments: list[_DepartmentSeed],
) -> int:
    faculty_rank: dict[int, tuple[int, int]] = {}
    student_rank: dict[int, tuple[int, int]] = {}
    for department_seed in departments:
        for faculty_index, faculty in enumerate(_evaluatees_for_department(department_seed)):
            faculty_rank[faculty.id] = (department_seed.order_index, faculty_index)
        for student_index, student in enumerate(department_seed.students):
            student_rank[student.id] = (department_seed.order_index, student_index)

    created = 0
    for task in tasks:
        if (
            plan.leaves_incomplete_results
            and task.evaluator_role is IntendedEvaluator.STUDENT
            and _should_leave_task_unsubmitted(task=task, config=config)
        ):
            continue

        likert_values = _likert_values_for_task(
            task=task,
            period_index=plan.order_index,
            faculty_rank=faculty_rank,
            student_rank=student_rank,
        )
        open_ended_text = _open_ended_text_for_task(
            task=task,
            likert_values=likert_values,
            period_index=plan.order_index,
            faculty_rank=faculty_rank,
            student_rank=student_rank,
        )
        await service.submit(
            university_id=university_id,
            evaluator_id=task.evaluator_id,
            evaluator_role=task.evaluator_role,
            evaluation_id=task.id,
            payload=EvaluationSubmitRequest(
                responses=_submission_payload(
                    task=task,
                    likert_values=likert_values,
                    open_ended_text=open_ended_text,
                )
            ),
        )
        created += 1
    await session.flush()
    return created


def _submission_payload(
    *,
    task: EvaluationTask,
    likert_values: tuple[int, ...],
    open_ended_text: str,
) -> list[dict[str, int | str]]:
    if task.template_version is None:
        raise RuntimeError(f'Dashboard QA task {task.id} is missing a template version.')
    questions = task.template_version.payload.get('questions', [])
    likert_index = 0
    responses: list[dict[str, int | str]] = []
    for question in questions:
        if question['type'] == QuestionType.LIKERT.value:
            responses.append(
                {'question_id': int(question['id']), 'likert_value': likert_values[likert_index]}
            )
            likert_index += 1
            continue
        responses.append({'question_id': int(question['id']), 'text_value': open_ended_text})
    return responses


def _likert_values_for_task(
    *,
    task: EvaluationTask,
    period_index: int,
    faculty_rank: dict[int, tuple[int, int]],
    student_rank: dict[int, tuple[int, int]],
) -> tuple[int, ...]:
    department_index, faculty_index = faculty_rank.get(task.faculty_id, (0, 0))
    student_index = student_rank.get(task.evaluator_id, (department_index, 0))[1]
    performance_band = (department_index + faculty_index) % 3
    if performance_band == 0:
        base_score = 4 + (1 if period_index == 2 else 0)
    elif performance_band == 1:
        base_score = 3 + (1 if period_index == 2 else 0)
    else:
        base_score = 2 + (1 if period_index == 2 else 0)

    values: list[int] = []
    question_count = _likert_question_count(task)
    for question_index in range(question_count):
        variation_seed = (
            department_index
            + faculty_index
            + question_index
            + (student_index if task.evaluator_role is IntendedEvaluator.STUDENT else 0)
        )
        variation = (-1, 0, 1)[variation_seed % 3]
        adjusted = base_score + variation
        if (
            task.evaluator_role is IntendedEvaluator.DEPARTMENT_HEAD
            and performance_band == 2
            and question_index % 2 == 1
        ):
            adjusted -= 1
        values.append(max(1, min(5, adjusted)))
    return tuple(values)


def _likert_question_count(task: EvaluationTask) -> int:
    if task.template_version is None:
        raise RuntimeError(f'Dashboard QA task {task.id} is missing a template version.')
    return len(
        [
            question
            for question in task.template_version.payload.get('questions', [])
            if question['type'] == QuestionType.LIKERT.value
        ]
    )


def _open_ended_text_for_task(
    *,
    task: EvaluationTask,
    likert_values: tuple[int, ...],
    period_index: int,
    faculty_rank: dict[int, tuple[int, int]],
    student_rank: dict[int, tuple[int, int]],
) -> str:
    average_score = sum(likert_values) / len(likert_values)
    department_index, faculty_index = faculty_rank.get(task.faculty_id, (0, 0))
    student_index = student_rank.get(task.evaluator_id, (department_index, 0))[1]
    trait_seed = department_index + faculty_index + period_index + student_index
    if task.evaluator_role is IntendedEvaluator.STUDENT:
        trait = _STUDENT_COMMENT_TRAITS[trait_seed % len(_STUDENT_COMMENT_TRAITS)]
        if average_score >= 4.25:
            return (
                f'The instructor {trait}, keeps the subject organized, and gives students '
                'clear steps during activities. The pacing felt strong enough for a realistic '
                'manual dashboard check.'
            )
        if average_score >= 3.25:
            return (
                f'The instructor {trait} and maintains a respectful class flow, but a few '
                'lessons would benefit from more examples and steadier pacing. Overall the '
                'experience still felt reliable.'
            )
        return (
            'The instructor often feels rushed and unclear during difficult lessons. '
            'Feedback arrives late, guidance is inconsistent, and several students have '
            'difficulty keeping up with the class pace.'
        )

    trait = _DEPARTMENT_COMMENT_TRAITS[trait_seed % len(_DEPARTMENT_COMMENT_TRAITS)]
    if average_score >= 4.25:
        return (
            f'This faculty member {trait} and keeps instructional delivery stable across the '
            'period. The department can rely on this faculty member during evaluation-heavy '
            'weeks.'
        )
    if average_score >= 3.25:
        return (
            f'This faculty member {trait}, though documentation and pacing can still be more '
            'consistent during busier weeks. The overall performance remains workable for the '
            'department.'
        )
    return (
        'This faculty member has recurring problems with course pacing, reporting, and '
        'instructional follow-through. The department had to provide corrective support '
        'because classroom delivery and deadlines were not dependable.'
    )


def _should_leave_task_unsubmitted(
    *,
    task: EvaluationTask,
    config: DashboardManualQaConfig,
) -> bool:
    divisor = max(4, min(9, config.offerings_per_student + 4))
    return (
        task.evaluator_id + task.faculty_id + (task.subject_id or 0) + task.period_id
    ) % divisor == 0


async def _load_response_sentiments_for_run(
    session: AsyncSession,
    *,
    run_id: int,
) -> DashboardManualQaSentimentSummary:
    rows = (
        await session.execute(
            select(
                EvaluationAnalysisQualitativeResponse.sentiment_label,
                func.count(EvaluationAnalysisQualitativeResponse.id),
            )
            .where(
                EvaluationAnalysisQualitativeResponse.run_id == run_id,
                EvaluationAnalysisQualitativeResponse.skipped.is_(False),
            )
            .group_by(EvaluationAnalysisQualitativeResponse.sentiment_label)
        )
    ).all()

    counts = {'positive': 0, 'neutral': 0, 'negative': 0}
    for label, count in rows:
        if label is None:
            continue
        normalized = label.value if hasattr(label, 'value') else str(label)
        if normalized in counts:
            counts[normalized] = int(count)

    return DashboardManualQaSentimentSummary(
        positive=counts['positive'],
        neutral=counts['neutral'],
        negative=counts['negative'],
    )


def _assert_record_metadata_complete(*, records: list[object], owner_label: str) -> None:
    for index, record in enumerate(records):
        period = getattr(record, 'period', None)
        if period is None:
            raise RuntimeError(f'{owner_label} record {index + 1} is missing period metadata.')
        scope_level = getattr(period, 'scope_level', None)
        if not getattr(period, 'school_year_label', None):
            raise RuntimeError(
                f'{owner_label} record {index + 1} is missing school_year_label metadata.'
            )
        if scope_level in {'period', 'semester', None} and not getattr(period, 'semester', None):
            raise RuntimeError(f'{owner_label} record {index + 1} is missing semester metadata.')
        if scope_level == 'period' and not getattr(period, 'assessment_period_label', None):
            raise RuntimeError(
                f'{owner_label} record {index + 1} is missing assessment_period_label metadata.'
            )
        if scope_level in {'semester', 'academic_year'}:
            if getattr(period, 'scope_id', None) is None:
                raise RuntimeError(f'{owner_label} record {index + 1} is missing scope_id.')
            if not getattr(period, 'scope_label', None):
                raise RuntimeError(f'{owner_label} record {index + 1} is missing scope_label.')


def _expected_record_counts(
    *,
    periods: list[DashboardManualQaPeriodSummary],
) -> _DashboardManualQaExpectedRecordCounts:
    period_count = len({int(period.period_id) for period in periods})
    semester_count = len(
        {
            (period.school_year_label.strip(), period.semester.strip())
            for period in periods
            if period.school_year_label and period.semester
        }
    )
    academic_year_count = len(
        {period.school_year_label.strip() for period in periods if period.school_year_label}
    )
    return _DashboardManualQaExpectedRecordCounts(
        total=period_count + semester_count + academic_year_count,
        period=period_count,
        semester=semester_count,
        academic_year=academic_year_count,
    )


def _assert_expected_record_mix(
    *,
    records: list[object],
    expected: _DashboardManualQaExpectedRecordCounts,
    owner_label: str,
) -> None:
    scope_counts = {'period': 0, 'semester': 0, 'academic_year': 0}
    for index, record in enumerate(records):
        period = getattr(record, 'period', None)
        scope_level = getattr(period, 'scope_level', None) if period is not None else None
        if scope_level not in scope_counts:
            raise RuntimeError(
                f'{owner_label} record {index + 1} has unexpected scope_level {scope_level!r}.'
            )
        scope_counts[scope_level] += 1

    if len(records) != expected.total:
        raise RuntimeError(
            f'{owner_label} records expected {expected.total} total entries but found '
            f'{len(records)}.'
        )
    if scope_counts['period'] != expected.period:
        raise RuntimeError(
            f'{owner_label} records expected {expected.period} period entries but found '
            f'{scope_counts["period"]}.'
        )
    if scope_counts['semester'] != expected.semester:
        raise RuntimeError(
            f'{owner_label} records expected {expected.semester} semester entries but found '
            f'{scope_counts["semester"]}.'
        )
    if scope_counts['academic_year'] != expected.academic_year:
        raise RuntimeError(
            f'{owner_label} records expected {expected.academic_year} academic-year entries '
            f'but found {scope_counts["academic_year"]}.'
        )


async def _verify_results_visibility(
    session: AsyncSession,
    *,
    qa_settings: Settings,
    admin: User,
    departments: list[_DepartmentSeed],
    expected_record_counts: _DashboardManualQaExpectedRecordCounts,
    expected_department_count: int,
) -> tuple[
    DashboardManualQaScopeVerificationSummary,
    DashboardManualQaSurfaceVerificationSummary,
]:
    results_service = EvaluationAnalysisResultsService(session=session, settings=qa_settings)

    university_records = await results_service.get_university_records(user=admin)
    if university_records.empty_state.is_empty:
        raise RuntimeError('Dashboard QA university records are not fully available.')
    _assert_expected_record_mix(
        records=university_records.records,
        expected=expected_record_counts,
        owner_label='Dashboard QA university',
    )
    _assert_record_metadata_complete(
        records=university_records.records,
        owner_label='Dashboard QA university',
    )

    university_dashboard = await results_service.get_university_dashboard(
        user=admin,
        period_id=None,
        scope_id=None,
        scope=AnalysisResultUniversityScope.UNIVERSITY,
        department_id=None,
    )
    if university_dashboard is None or university_dashboard.empty_state.is_empty:
        raise RuntimeError('Dashboard QA university dashboard is empty.')
    if university_dashboard.period.period_id != university_records.records[0].period.period_id:
        raise RuntimeError(
            'Dashboard QA university current-period dashboard does not match the latest record.'
        )
    if len(university_dashboard.available_departments) != expected_department_count:
        raise RuntimeError('Dashboard QA university dashboard is missing department options.')

    department_head_self_verified = False
    department_head_department_verified = False
    faculty_self_verified = False
    university_admin_department_verified = False
    evaluation_results_verified = False

    for department_seed in departments:
        department_records = await results_service.get_department_records(user=department_seed.head)
        if department_records.empty_state.is_empty:
            raise RuntimeError(
                f'Dashboard QA department records are unavailable for '
                f'{department_seed.department.name}.'
            )
        _assert_expected_record_mix(
            records=department_records.records,
            expected=expected_record_counts,
            owner_label=f'Dashboard QA department {department_seed.department.name}',
        )
        _assert_record_metadata_complete(
            records=department_records.records,
            owner_label=f'Dashboard QA department {department_seed.department.name}',
        )
        department_dashboard = await results_service.get_department_dashboard(
            user=department_seed.head,
            period_id=None,
            scope_id=None,
            scope=AnalysisResultDepartmentScope.DEPARTMENT,
        )
        if department_dashboard.empty_state.is_empty:
            raise RuntimeError(
                f'Dashboard QA department dashboard is empty for {department_seed.department.name}.'
            )
        if department_dashboard.period.period_id != department_records.records[0].period.period_id:
            raise RuntimeError(
                'Dashboard QA department current-period dashboard does not match the latest '
                f'record for {department_seed.department.name}.'
            )
        department_head_department_verified = True

        department_self_dashboard = await results_service.get_department_dashboard(
            user=department_seed.head,
            period_id=None,
            scope_id=None,
            scope=AnalysisResultDepartmentScope.SELF,
        )
        if department_self_dashboard.empty_state.is_empty:
            raise RuntimeError(
                'Dashboard QA department-head self dashboard is empty for '
                f'{department_seed.department.name}.'
            )
        if (
            department_self_dashboard.period.period_id
            != department_records.records[0].period.period_id
        ):
            raise RuntimeError(
                'Dashboard QA department-head self dashboard does not match the latest record '
                f'for {department_seed.department.name}.'
            )
        if department_self_dashboard.self_available is not True:
            raise RuntimeError(
                'Dashboard QA department-head self dashboard did not mark self_available for '
                f'{department_seed.department.name}.'
            )
        if department_self_dashboard.summary.response_count < 1:
            raise RuntimeError(
                'Dashboard QA department-head self dashboard is missing response data for '
                f'{department_seed.department.name}.'
            )
        department_head_self_verified = True

        admin_department_dashboard = await results_service.get_university_dashboard(
            user=admin,
            period_id=None,
            scope_id=None,
            scope=AnalysisResultUniversityScope.DEPARTMENT,
            department_id=department_seed.department.id,
        )
        if admin_department_dashboard is None or admin_department_dashboard.empty_state.is_empty:
            raise RuntimeError(
                'Dashboard QA admin department view is empty for '
                f'{department_seed.department.name}.'
            )
        university_admin_department_verified = True

        department_overview = await results_service.get_department_overview(
            user=department_seed.head,
            period_id=department_records.records[0].period.period_id,
            scope_id=None,
            scope=AnalysisResultDepartmentScope.DEPARTMENT,
        )
        if department_overview.empty_state.is_empty:
            raise RuntimeError(
                f'Dashboard QA department overview is empty for {department_seed.department.name}.'
            )
        if _feedback_bucket_count(department_overview.collections.student_feedback) < 1:
            raise RuntimeError(
                'Dashboard QA department overview is missing student feedback for '
                f'{department_seed.department.name}.'
            )

        department_template_detail = await results_service.get_department_template_detail(
            user=department_seed.head,
            period_id=department_records.records[0].period.period_id,
            scope_id=None,
            scope=AnalysisResultDepartmentScope.DEPARTMENT,
            evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            subject_id=None,
        )
        if department_template_detail.empty_state.is_empty:
            raise RuntimeError(
                'Dashboard QA department template detail is empty for '
                f'{department_seed.department.name}.'
            )
        if not _template_detail_has_content(department_template_detail):
            raise RuntimeError(
                'Dashboard QA department template detail is missing sections for '
                f'{department_seed.department.name}.'
            )

        department_self_overview = await results_service.get_department_overview(
            user=department_seed.head,
            period_id=department_records.records[0].period.period_id,
            scope_id=None,
            scope=AnalysisResultDepartmentScope.SELF,
        )
        if department_self_overview.empty_state.is_empty:
            raise RuntimeError(
                'Dashboard QA department-head self overview is empty for '
                f'{department_seed.department.name}.'
            )
        if _feedback_bucket_count(department_self_overview.collections.student_feedback) < 1:
            raise RuntimeError(
                'Dashboard QA department-head self overview is missing student feedback for '
                f'{department_seed.department.name}.'
            )

        department_self_template_detail = await results_service.get_department_template_detail(
            user=department_seed.head,
            period_id=department_records.records[0].period.period_id,
            scope_id=None,
            scope=AnalysisResultDepartmentScope.SELF,
            evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
            subject_id=None,
        )
        if department_self_template_detail.empty_state.is_empty:
            raise RuntimeError(
                'Dashboard QA department-head self template detail is empty for '
                f'{department_seed.department.name}.'
            )
        if len(department_self_template_detail.subject_options) < 1:
            raise RuntimeError(
                'Dashboard QA department-head self template detail is missing subject options for '
                f'{department_seed.department.name}.'
            )
        if not _template_detail_has_content(department_self_template_detail):
            raise RuntimeError(
                'Dashboard QA department-head self template detail is missing sections for '
                f'{department_seed.department.name}.'
            )

        admin_department_overview = await results_service.get_university_overview(
            user=admin,
            period_id=department_records.records[0].period.period_id,
            scope_id=None,
            scope=AnalysisResultUniversityScope.DEPARTMENT,
            department_id=department_seed.department.id,
        )
        if admin_department_overview is None or admin_department_overview.empty_state.is_empty:
            raise RuntimeError(
                'Dashboard QA admin department overview is empty for '
                f'{department_seed.department.name}.'
            )
        if _feedback_bucket_count(admin_department_overview.collections.student_feedback) < 1:
            raise RuntimeError(
                'Dashboard QA admin department overview is missing student feedback for '
                f'{department_seed.department.name}.'
            )

        admin_department_template_detail = await results_service.get_university_template_detail(
            user=admin,
            period_id=department_records.records[0].period.period_id,
            scope_id=None,
            scope=AnalysisResultUniversityScope.DEPARTMENT,
            department_id=department_seed.department.id,
            evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
        )
        if (
            admin_department_template_detail is None
            or admin_department_template_detail.empty_state.is_empty
        ):
            raise RuntimeError(
                'Dashboard QA admin department template detail is empty for '
                f'{department_seed.department.name}.'
            )
        if not _template_detail_has_content(admin_department_template_detail):
            raise RuntimeError(
                'Dashboard QA admin department template detail is missing sections for '
                f'{department_seed.department.name}.'
            )

        for faculty in department_seed.faculty:
            faculty_records = await results_service.get_faculty_records(user=faculty)
            if faculty_records.empty_state.is_empty:
                raise RuntimeError(
                    f'Dashboard QA faculty records are unavailable for {_display_name(faculty)}.'
                )
            _assert_expected_record_mix(
                records=faculty_records.records,
                expected=expected_record_counts,
                owner_label=f'Dashboard QA faculty {_display_name(faculty)}',
            )
            _assert_record_metadata_complete(
                records=faculty_records.records,
                owner_label=f'Dashboard QA faculty {_display_name(faculty)}',
            )
            faculty_dashboard = await results_service.get_faculty_dashboard(
                user=faculty,
                period_id=None,
                scope_id=None,
            )
            if faculty_dashboard.empty_state.is_empty:
                raise RuntimeError(
                    f'Dashboard QA faculty dashboard is empty for {_display_name(faculty)}.'
                )
            if faculty_dashboard.period.period_id != faculty_records.records[0].period.period_id:
                raise RuntimeError(
                    'Dashboard QA faculty current-period dashboard does not match the latest '
                    f'record for {_display_name(faculty)}.'
                )
            faculty_self_verified = True

            faculty_overview = await results_service.get_faculty_overview(
                user=faculty,
                period_id=faculty_records.records[0].period.period_id,
                scope_id=None,
            )
            if faculty_overview.empty_state.is_empty:
                raise RuntimeError(
                    f'Dashboard QA faculty overview is empty for {_display_name(faculty)}.'
                )
            if _feedback_bucket_count(faculty_overview.collections.student_feedback) < 1:
                raise RuntimeError(
                    'Dashboard QA faculty overview is missing student feedback for '
                    f'{_display_name(faculty)}.'
                )
            if len(faculty_overview.collections.department_head_remarks) < 1:
                raise RuntimeError(
                    'Dashboard QA faculty overview is missing department remarks for '
                    f'{_display_name(faculty)}.'
                )

            faculty_template_detail = await results_service.get_faculty_template_detail(
                user=faculty,
                period_id=faculty_records.records[0].period.period_id,
                scope_id=None,
                evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
                subject_id=None,
            )
            if faculty_template_detail.empty_state.is_empty:
                raise RuntimeError(
                    f'Dashboard QA faculty template detail is empty for {_display_name(faculty)}.'
                )
            if len(faculty_template_detail.subject_options) < 1:
                raise RuntimeError(
                    'Dashboard QA faculty template detail is missing subject options for '
                    f'{_display_name(faculty)}.'
                )
            if not _template_detail_has_content(faculty_template_detail):
                raise RuntimeError(
                    'Dashboard QA faculty template detail is missing sections for '
                    f'{_display_name(faculty)}.'
                )

        evaluation_results_verified = True

    university_latest_period_id = university_records.records[0].period.period_id
    university_overview = await results_service.get_university_overview(
        user=admin,
        period_id=university_latest_period_id,
        scope_id=None,
        scope=AnalysisResultUniversityScope.UNIVERSITY,
        department_id=None,
    )
    if university_overview is None or university_overview.empty_state.is_empty:
        raise RuntimeError('Dashboard QA university overview is empty.')
    if _feedback_bucket_count(university_overview.collections.feedback) < 1:
        raise RuntimeError('Dashboard QA university overview is missing combined feedback.')

    university_template_detail = await results_service.get_university_template_detail(
        user=admin,
        period_id=university_latest_period_id,
        scope_id=None,
        scope=AnalysisResultUniversityScope.UNIVERSITY,
        department_id=None,
        evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
    )
    if university_template_detail is None or university_template_detail.empty_state.is_empty:
        raise RuntimeError('Dashboard QA university template detail is empty.')
    if not _template_detail_has_content(university_template_detail):
        raise RuntimeError('Dashboard QA university template detail is missing sections.')

    return (
        DashboardManualQaScopeVerificationSummary(
            faculty_self=faculty_self_verified,
            department_head_self=department_head_self_verified,
            department_head_department=department_head_department_verified,
            university_admin_university=True,
            university_admin_department=university_admin_department_verified,
        ),
        DashboardManualQaSurfaceVerificationSummary(
            dashboard=True,
            evaluation_results=evaluation_results_verified,
        ),
    )


def _feedback_bucket_count(buckets: object) -> int:
    return sum(len(getattr(buckets, label, [])) for label in ('positive', 'neutral', 'negative'))


def _template_detail_has_content(response: object) -> bool:
    sections = getattr(getattr(response, 'collections', None), 'sections', [])
    return any(
        len(getattr(section, 'criteria', [])) > 0
        or len(getattr(section, 'open_ended_questions', [])) > 0
        for section in sections
    )


def _department_identity(index: int) -> tuple[str, str]:
    if index < len(_DEPARTMENT_BASES):
        return _DEPARTMENT_BASES[index]
    return (f'Dashboard QA Department {index + 1}', f'DQ{index + 1:02d}')


def _department_head_name(department_index: int) -> tuple[str, str]:
    return (
        _FACULTY_FIRST_NAMES[(department_index * 2) % len(_FACULTY_FIRST_NAMES)],
        _LAST_NAMES[(department_index * 3) % len(_LAST_NAMES)],
    )


def _faculty_name(department_index: int, faculty_index: int) -> tuple[str, str]:
    seed = department_index * 5 + faculty_index + 1
    return (
        _FACULTY_FIRST_NAMES[seed % len(_FACULTY_FIRST_NAMES)],
        _LAST_NAMES[(seed * 2) % len(_LAST_NAMES)],
    )


def _student_name(department_index: int, student_index: int) -> tuple[str, str]:
    seed = department_index * 17 + student_index + 3
    return (
        _STUDENT_FIRST_NAMES[seed % len(_STUDENT_FIRST_NAMES)],
        _LAST_NAMES[(seed * 3) % len(_LAST_NAMES)],
    )


def _student_offering_window(
    *,
    offerings: list[SubjectOffering],
    student_index: int,
    max_count: int,
) -> list[SubjectOffering]:
    if not offerings:
        return []
    count = min(max_count, len(offerings))
    start = (student_index * count) % len(offerings)
    return [offerings[(start + offset) % len(offerings)] for offset in range(count)]


__all__ = [
    'DashboardManualQaAccountSummary',
    'DashboardManualQaConfig',
    'DashboardManualQaPeriodSummary',
    'DashboardManualQaSummary',
    'MANUAL_QA_SEED_KEY',
    'run_dashboard_manual_qa',
]
