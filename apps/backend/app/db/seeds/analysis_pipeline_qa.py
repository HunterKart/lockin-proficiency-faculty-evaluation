"""Dev/manual-QA seed helper for the analysis pipeline."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal
from typing import Final

from fastapi_users.password import PasswordHelper
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.timezone import now
from app.db.seeds.evaluator_execution_qa import (
    _build_template_payload,
    _display_name,
    _ensure_department,
    _ensure_modality,
    _ensure_term,
    _load_seed_users,
    _load_uclm_university,
)
from app.db.seeds.uclm import seed_uclm
from app.models.academic import ModalityName, Subject, SubjectOffering, SubjectType
from app.models.evaluations import (
    AssignmentState,
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationSubmission,
    EvaluationSubmissionItem,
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
    AnalysisEvaluatorRole,
    EvaluationAnalysisRun,
)
from app.models.role import Role, RoleName
from app.models.user import User, UserStatus
from app.models.user_role import UserRole

ANALYSIS_QA_SEED_KEY: Final = 'dev_manual_qa_analysis_pipeline_v1'
_PASSWORD_HELPER: Final = PasswordHelper()
_ANALYSIS_EXTRA_STUDENT: Final = {
    'username': 'uclm.rafael.navarro',
    'school_id': 'UCLM-STU-QA-ANL-001',
    'first_name': 'Rafael',
    'last_name': 'Navarro',
    'email': 'rafael.navarro@uclm.edu.ph',
    'password': 'Analyz3This!',
}
_ANALYSIS_OFFERINGS: Final = (
    {
        'subject_code': 'QA-ANL-101',
        'subject_name': 'Manual QA Analysis Shared Survey',
        'faculty_key': 'faculty_primary',
        'edp_code': 'QA-ANL-2001',
        'subject_type': SubjectType.STANDARD,
    },
    {
        'subject_code': 'QA-ANL-201',
        'subject_name': 'Manual QA Analysis Separate Survey A',
        'faculty_key': 'faculty_secondary',
        'edp_code': 'QA-ANL-2002',
        'subject_type': SubjectType.STANDARD,
    },
    {
        'subject_code': 'QA-ANL-202',
        'subject_name': 'Manual QA Analysis Separate Survey B',
        'faculty_key': 'faculty_secondary',
        'edp_code': 'QA-ANL-2003',
        'subject_type': SubjectType.STANDARD,
    },
)
_ANALYSIS_TEMPLATE_CODES: Final = {
    'shared': 'UCLM-QA-ANL-SHARED',
    'student': 'UCLM-QA-ANL-STUDENT',
    'department_head': 'UCLM-QA-ANL-HEAD',
}
_ANALYSIS_VARIANTS: Final[tuple[str, ...]] = ('shared', 'separate')
_SHARED_HIGH_CONFIDENCE_TEXT: Final = (
    'This faculty member explains concepts clearly and keeps the class engaging.'
)
_SHARED_BELOW_THRESHOLD_TEXT: Final = 'Some lessons helped, some did not.'
_SEPARATE_TRUNCATED_TEXT: Final = ' '.join(f'token{index}' for index in range(300))
_SEPARATE_BELOW_MINIMUM_TEXT: Final = 'Needs more examples soon.'
_SEPARATE_SANITIZED_TEXT: Final = (
    '  <p>The class had uneven support and confusing lessons.</p>\nSecond\tline  '
)
_SEPARATE_SANITIZED_EXPECTED_TEXT: Final = (
    'The class had uneven support and confusing lessons.\nSecond line'
)
_SEPARATE_SANITIZED_EXPECTED_GEMINI_KEYPHRASE: Final = 'had uneven'


@dataclass(frozen=True, slots=True)
class AnalysisQaQuestionExpectation:
    evaluator_role: AnalysisEvaluatorRole
    template_question_id: int
    quantitative_sum: str
    response_count: int
    question_average: str


@dataclass(frozen=True, slots=True)
class AnalysisQaCriterionExpectation:
    evaluator_role: AnalysisEvaluatorRole
    criterion_id: int
    question_average_map: dict[str, float]
    criterion_average: str
    criterion_weight: str
    criterion_weight_normalized: str
    weighted_sum: str
    question_count: int


@dataclass(frozen=True, slots=True)
class AnalysisQaSubjectQuestionExpectation:
    subject_id: int
    template_question_id: int
    quantitative_sum: str
    response_count: int
    question_average: str


@dataclass(frozen=True, slots=True)
class AnalysisQaPeriodExpectation:
    period_id: int
    seed_variant: str
    template_mode: TemplateMode
    faculty_id: int
    department_id: int | None
    subject_ids: tuple[int, ...]
    faculty_display_name: str
    original_weights: dict[str, object]
    normalized_weights: dict[str, object]
    weight_normalization_applied: bool
    question_rows: tuple[AnalysisQaQuestionExpectation, ...]
    criterion_rows: tuple[AnalysisQaCriterionExpectation, ...]
    subject_question_rows: tuple[AnalysisQaSubjectQuestionExpectation, ...]
    qualitative_response_count: int
    skipped_response_count: int
    truncated_response_count: int
    expected_sanitized_response_text: str | None = None
    expected_gemini_keyphrase_text: str | None = None


@dataclass(frozen=True, slots=True)
class SeededAnalysisPipelineSummary:
    university_id: int
    university_acronym: str
    department_id: int
    periods: tuple[AnalysisQaPeriodExpectation, ...]
    analysis_student_username: str
    analysis_student_password: str


@dataclass(frozen=True, slots=True)
class _SeededTemplate:
    template: EvaluationTemplate
    template_version: EvaluationTemplateVersion


async def seed_analysis_pipeline_qa(
    session: AsyncSession,
) -> SeededAnalysisPipelineSummary:
    """Seed a deterministic analysis-pipeline QA slice for local/dev use."""

    await seed_uclm(session)

    university = await _load_uclm_university(session)
    users = await _load_seed_users(session, university_id=university.id)
    analysis_student = await _ensure_analysis_student(
        session,
        university_id=university.id,
    )
    users['analysis_student'] = analysis_student
    department = await _ensure_department(session, university_id=university.id, users=users)
    analysis_student.department_id = department.id
    modality = await _ensure_modality(session, name=ModalityName.FACE_TO_FACE)
    term = await _ensure_term(session, university_id=university.id)
    offerings = await _ensure_analysis_offerings(
        session,
        university_id=university.id,
        term_id=term.id,
        modality_id=modality.id,
        users=users,
    )

    shared_template = await _ensure_analysis_template(
        session,
        university_id=university.id,
        created_by=users['admin'],
        code=_ANALYSIS_TEMPLATE_CODES['shared'],
        name='Analysis Pipeline Shared Manual QA Template',
        intended=IntendedEvaluator.SHARED,
        likert_scale=LikertScale.FIVE_POINT,
        criterion_weights=(Decimal('30.00'), Decimal('60.00')),
        question_criterion_indexes=(0, 0, 1),
    )
    student_template = await _ensure_analysis_template(
        session,
        university_id=university.id,
        created_by=users['admin'],
        code=_ANALYSIS_TEMPLATE_CODES['student'],
        name='Analysis Pipeline Student Manual QA Template',
        intended=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.SEVEN_POINT,
        criterion_weights=(Decimal('60.00'), Decimal('40.00')),
        question_criterion_indexes=(0, 0, 1),
    )
    department_head_template = await _ensure_analysis_template(
        session,
        university_id=university.id,
        created_by=users['admin'],
        code=_ANALYSIS_TEMPLATE_CODES['department_head'],
        name='Analysis Pipeline Department Head Manual QA Template',
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
        likert_scale=LikertScale.SEVEN_POINT,
        criterion_weights=(Decimal('20.00'), Decimal('20.00')),
        question_criterion_indexes=(0, 1),
    )

    shared_period = await _ensure_analysis_period(
        session,
        university_id=university.id,
        term_id=term.id,
        modality_id=modality.id,
        created_by=users['admin'].id,
        seed_variant='shared',
        template_mode=TemplateMode.SHARED,
    )
    separate_period = await _ensure_analysis_period(
        session,
        university_id=university.id,
        term_id=term.id,
        modality_id=modality.id,
        created_by=users['admin'].id,
        seed_variant='separate',
        template_mode=TemplateMode.SEPARATE,
    )

    for period in (shared_period, separate_period):
        await _reset_seeded_analysis_state(session, period_id=period.id)

    await _ensure_period_binding(
        session,
        period=shared_period,
        template=shared_template.template,
        template_version=shared_template.template_version,
        evaluator_role=IntendedEvaluator.STUDENT,
        assigned_by=users['admin'].id,
    )
    await _ensure_period_binding(
        session,
        period=shared_period,
        template=shared_template.template,
        template_version=shared_template.template_version,
        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
        assigned_by=users['admin'].id,
    )

    await _ensure_period_binding(
        session,
        period=separate_period,
        template=student_template.template,
        template_version=student_template.template_version,
        evaluator_role=IntendedEvaluator.STUDENT,
        assigned_by=users['admin'].id,
    )
    await _ensure_period_binding(
        session,
        period=separate_period,
        template=department_head_template.template,
        template_version=department_head_template.template_version,
        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
        assigned_by=users['admin'].id,
    )

    await _seed_shared_period_tasks(
        session,
        period=shared_period,
        shared_template=shared_template,
        offering=offerings['QA-ANL-2001'],
        student=users['student'],
        department_head=users['department_head'],
    )
    await _seed_separate_period_tasks(
        session,
        period=separate_period,
        student_template=student_template,
        department_head_template=department_head_template,
        first_offering=offerings['QA-ANL-2002'],
        second_offering=offerings['QA-ANL-2003'],
        student=users['student'],
        analysis_student=users['analysis_student'],
        department_head=users['department_head'],
    )

    await session.commit()

    periods = (
        await build_analysis_period_expectation(session, period_id=shared_period.id),
        await build_analysis_period_expectation(session, period_id=separate_period.id),
    )
    return SeededAnalysisPipelineSummary(
        university_id=university.id,
        university_acronym=university.acronym,
        department_id=department.id,
        periods=periods,
        analysis_student_username=_ANALYSIS_EXTRA_STUDENT['username'],
        analysis_student_password=_ANALYSIS_EXTRA_STUDENT['password'],
    )


async def build_analysis_period_expectation(
    session: AsyncSession,
    *,
    period_id: int,
) -> AnalysisQaPeriodExpectation:
    period = await _load_analysis_period(session, period_id=period_id)
    faculty_id, department_id, subject_ids = await _load_period_scope(session, period_id=period_id)
    faculty_display_name = await _load_period_faculty_display_name(session, period_id=period_id)
    snapshot = period.summary_snapshot or {}
    seed_variant = str(snapshot.get('seed_variant', ''))
    if seed_variant not in _ANALYSIS_VARIANTS:
        raise RuntimeError(f'Unexpected analysis QA seed variant for period {period_id}.')

    if seed_variant == 'shared':
        return _build_shared_expectation(
            period=period,
            faculty_id=faculty_id,
            department_id=department_id,
            subject_ids=subject_ids,
            faculty_display_name=faculty_display_name,
        )
    return _build_separate_expectation(
        period=period,
        faculty_id=faculty_id,
        department_id=department_id,
        subject_ids=subject_ids,
        faculty_display_name=faculty_display_name,
    )


async def load_seeded_analysis_periods(session: AsyncSession) -> list[EvaluationPeriod]:
    periods = (
        await session.execute(
            select(EvaluationPeriod)
            .options(
                selectinload(EvaluationPeriod.assignments)
                .selectinload(EvaluationPeriodTemplate.template)
                .selectinload(EvaluationTemplate.criteria),
                selectinload(EvaluationPeriod.assignments)
                .selectinload(EvaluationPeriodTemplate.template)
                .selectinload(EvaluationTemplate.questions),
            )
            .order_by(EvaluationPeriod.id)
        )
    ).scalars()
    return [
        period
        for period in periods
        if (period.summary_snapshot or {}).get('seed_key') == ANALYSIS_QA_SEED_KEY
    ]


async def _ensure_analysis_student(
    session: AsyncSession,
    *,
    university_id: int,
) -> User:
    user = await session.scalar(
        select(User).where(
            User.university_id == university_id,
            User.username == _ANALYSIS_EXTRA_STUDENT['username'],
        )
    )
    if user is None:
        user = User(
            university_id=university_id,
            school_id=_ANALYSIS_EXTRA_STUDENT['school_id'],
            first_name=_ANALYSIS_EXTRA_STUDENT['first_name'],
            last_name=_ANALYSIS_EXTRA_STUDENT['last_name'],
            username=_ANALYSIS_EXTRA_STUDENT['username'],
            email=_ANALYSIS_EXTRA_STUDENT['email'],
            hashed_password=_PASSWORD_HELPER.hash(_ANALYSIS_EXTRA_STUDENT['password']),
            status=UserStatus.ACTIVE,
            is_active=True,
            is_verified=True,
            token_version=1,
        )
        session.add(user)
        await session.flush()
    else:
        user.school_id = _ANALYSIS_EXTRA_STUDENT['school_id']
        user.first_name = _ANALYSIS_EXTRA_STUDENT['first_name']
        user.last_name = _ANALYSIS_EXTRA_STUDENT['last_name']
        user.email = _ANALYSIS_EXTRA_STUDENT['email']
        user.hashed_password = _PASSWORD_HELPER.hash(_ANALYSIS_EXTRA_STUDENT['password'])
        user.status = UserStatus.ACTIVE
        user.is_active = True
        user.is_verified = True

    student_role = await session.scalar(select(Role).where(Role.name == RoleName.STUDENT.value))
    if student_role is None:
        raise RuntimeError('Student role missing while seeding analysis pipeline QA data.')
    existing_role = await session.scalar(
        select(UserRole).where(
            UserRole.user_id == user.id,
            UserRole.role_id == student_role.id,
        )
    )
    if existing_role is None:
        session.add(UserRole(user_id=user.id, role_id=student_role.id))
        await session.flush()
    return user


async def _ensure_analysis_offerings(
    session: AsyncSession,
    *,
    university_id: int,
    term_id: int,
    modality_id: int,
    users: dict[str, User],
) -> dict[str, SubjectOffering]:
    offerings: dict[str, SubjectOffering] = {}
    for record in _ANALYSIS_OFFERINGS:
        subject = await session.scalar(
            select(Subject).where(
                Subject.university_id == university_id,
                Subject.subject_name_abbreviated == record['subject_code'],
            )
        )
        if subject is None:
            subject = Subject(
                university_id=university_id,
                subject_name_abbreviated=record['subject_code'],
                subject_full_name=record['subject_name'],
            )
            session.add(subject)
            await session.flush()
        else:
            subject.subject_full_name = record['subject_name']

        offering = await session.scalar(
            select(SubjectOffering).where(
                SubjectOffering.university_id == university_id,
                SubjectOffering.edp_code == record['edp_code'],
            )
        )
        if offering is None:
            offering = SubjectOffering(
                university_id=university_id,
                subject_id=subject.id,
                faculty_id=users[record['faculty_key']].id,
                school_term_id=term_id,
                modality_id=modality_id,
                edp_code=record['edp_code'],
                subject_type=record['subject_type'],
            )
            session.add(offering)
            await session.flush()
        else:
            offering.subject_id = subject.id
            offering.faculty_id = users[record['faculty_key']].id
            offering.school_term_id = term_id
            offering.modality_id = modality_id
            offering.subject_type = record['subject_type']
        offerings[record['edp_code']] = offering
    return offerings


async def _ensure_analysis_template(
    session: AsyncSession,
    *,
    university_id: int,
    created_by: User,
    code: str,
    name: str,
    intended: IntendedEvaluator,
    likert_scale: LikertScale,
    criterion_weights: tuple[Decimal, ...],
    question_criterion_indexes: tuple[int, ...],
) -> _SeededTemplate:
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
            likert_scale=likert_scale,
            status=TemplateStatus.ACTIVE,
            version=1,
            created_by=created_by.id,
            updated_by=created_by.id,
        )
        session.add(template)
        await session.flush()

        criteria: list[TemplateCriterion] = []
        for index, weight in enumerate(criterion_weights):
            criterion = TemplateCriterion(
                template_id=template.id,
                order_index=index,
                title=f'{name} Criterion {index + 1}',
                description='Manual QA analysis seeded criterion',
                weight_pct=weight,
            )
            session.add(criterion)
            criteria.append(criterion)
        await session.flush()

        for index, criterion_index in enumerate(question_criterion_indexes):
            session.add(
                TemplateQuestion(
                    template_id=template.id,
                    criterion_id=criteria[criterion_index].id,
                    type=QuestionType.LIKERT,
                    prompt=f'{name} Question {index + 1}',
                    is_required=True,
                    order_index=index,
                )
            )
        session.add(
            TemplateQuestion(
                template_id=template.id,
                criterion_id=None,
                type=QuestionType.OPEN_ENDED,
                prompt=f'{name} Feedback',
                placeholder='Write at least 30 characters.',
                is_required=False,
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
            raise RuntimeError('Analysis QA template reload failed.')

    template.name = name
    template.status = TemplateStatus.ACTIVE
    template.updated_by = created_by.id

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

    return _SeededTemplate(template=template, template_version=version)


async def _ensure_analysis_period(
    session: AsyncSession,
    *,
    university_id: int,
    term_id: int,
    modality_id: int,
    created_by: int,
    seed_variant: str,
    template_mode: TemplateMode,
) -> EvaluationPeriod:
    period = await _find_analysis_period(
        session,
        university_id=university_id,
        seed_variant=seed_variant,
    )
    current_time = now()
    snapshot = {
        'seed_key': ANALYSIS_QA_SEED_KEY,
        'seed_variant': seed_variant,
        'purpose': 'Manual QA analysis pipeline seed',
        'template_mode': template_mode.value,
    }
    if period is None:
        period = EvaluationPeriod(
            university_id=university_id,
            term_id=term_id,
            modality_id=modality_id,
            assessment_period='midterm',
            state=PeriodState.ACTIVE,
            start_at=current_time - timedelta(days=7),
            end_at=current_time - timedelta(minutes=5),
            template_mode=template_mode,
            notification_enabled=False,
            summary_snapshot=snapshot,
            created_by=created_by,
            updated_by=created_by,
        )
        session.add(period)
        await session.flush()
        return period

    period.term_id = term_id
    period.modality_id = modality_id
    period.assessment_period = 'midterm'
    period.state = PeriodState.ACTIVE
    period.start_at = current_time - timedelta(days=7)
    period.end_at = current_time - timedelta(minutes=5)
    period.template_mode = template_mode
    period.notification_enabled = False
    period.summary_snapshot = snapshot
    period.updated_by = created_by
    await session.flush()
    return period


async def _reset_seeded_analysis_state(session: AsyncSession, *, period_id: int) -> None:
    runs = (
        await session.execute(
            select(EvaluationAnalysisRun).where(EvaluationAnalysisRun.period_id == period_id)
        )
    ).scalars()
    for run in runs:
        await session.delete(run)
    await session.flush()

    tasks = (
        await session.execute(
            select(EvaluationTask)
            .options(
                selectinload(EvaluationTask.submission).selectinload(EvaluationSubmission.items),
            )
            .where(EvaluationTask.period_id == period_id)
        )
    ).scalars()
    for task in tasks:
        if task.submission is not None:
            await session.delete(task.submission)
        await session.flush()
        await session.delete(task)
    await session.flush()

    await session.execute(
        delete(EvaluationPeriodTemplate).where(EvaluationPeriodTemplate.period_id == period_id)
    )
    await session.flush()


async def _ensure_period_binding(
    session: AsyncSession,
    *,
    period: EvaluationPeriod,
    template: EvaluationTemplate,
    template_version: EvaluationTemplateVersion,
    evaluator_role: IntendedEvaluator,
    assigned_by: int,
) -> None:
    session.add(
        EvaluationPeriodTemplate(
            period_id=period.id,
            template_id=template.id,
            template_version_id=template_version.id,
            evaluator_role=evaluator_role,
            assigned_state=AssignmentState.ACTIVE,
            assigned_at=now(),
            assigned_by=assigned_by,
        )
    )
    await session.flush()


async def _seed_shared_period_tasks(
    session: AsyncSession,
    *,
    period: EvaluationPeriod,
    shared_template: _SeededTemplate,
    offering: SubjectOffering,
    student: User,
    department_head: User,
) -> None:
    student_task = await _create_task(
        session,
        period=period,
        template=shared_template,
        evaluator=student,
        evaluator_role=IntendedEvaluator.STUDENT,
        faculty_id=offering.faculty_id,
        identity_key=f'subject_offering:{offering.id}',
        subject_id=offering.subject_id,
        subject_offering_id=offering.id,
    )
    await _create_submission(
        session,
        task=student_task,
        likert_values=(5, 3, 4),
        open_ended_text=_SHARED_HIGH_CONFIDENCE_TEXT,
    )

    department_head_task = await _create_task(
        session,
        period=period,
        template=shared_template,
        evaluator=department_head,
        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
        faculty_id=offering.faculty_id,
        identity_key=f'faculty:{offering.faculty_id}',
        subject_id=None,
        subject_offering_id=None,
    )
    await _create_submission(
        session,
        task=department_head_task,
        likert_values=(3, 1, 2),
        open_ended_text=_SHARED_BELOW_THRESHOLD_TEXT,
    )


async def _seed_separate_period_tasks(
    session: AsyncSession,
    *,
    period: EvaluationPeriod,
    student_template: _SeededTemplate,
    department_head_template: _SeededTemplate,
    first_offering: SubjectOffering,
    second_offering: SubjectOffering,
    student: User,
    analysis_student: User,
    department_head: User,
) -> None:
    first_student_task = await _create_task(
        session,
        period=period,
        template=student_template,
        evaluator=student,
        evaluator_role=IntendedEvaluator.STUDENT,
        faculty_id=first_offering.faculty_id,
        identity_key=f'subject_offering:{first_offering.id}',
        subject_id=first_offering.subject_id,
        subject_offering_id=first_offering.id,
    )
    await _create_submission(
        session,
        task=first_student_task,
        likert_values=(4, 2, 3),
        open_ended_text=_SEPARATE_TRUNCATED_TEXT,
    )

    second_student_task = await _create_task(
        session,
        period=period,
        template=student_template,
        evaluator=analysis_student,
        evaluator_role=IntendedEvaluator.STUDENT,
        faculty_id=second_offering.faculty_id,
        identity_key=f'subject_offering:{second_offering.id}',
        subject_id=second_offering.subject_id,
        subject_offering_id=second_offering.id,
    )
    await _create_submission(
        session,
        task=second_student_task,
        likert_values=(6, 4, 5),
        open_ended_text=_SEPARATE_BELOW_MINIMUM_TEXT,
    )

    department_head_task = await _create_task(
        session,
        period=period,
        template=department_head_template,
        evaluator=department_head,
        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
        faculty_id=first_offering.faculty_id,
        identity_key=f'faculty:{first_offering.faculty_id}',
        subject_id=None,
        subject_offering_id=None,
    )
    await _create_submission(
        session,
        task=department_head_task,
        likert_values=(7, 5),
        open_ended_text=_SEPARATE_SANITIZED_TEXT,
    )


async def _create_task(
    session: AsyncSession,
    *,
    period: EvaluationPeriod,
    template: _SeededTemplate,
    evaluator: User,
    evaluator_role: IntendedEvaluator,
    faculty_id: int,
    identity_key: str,
    subject_id: int | None,
    subject_offering_id: int | None,
) -> EvaluationTask:
    task = EvaluationTask(
        period_id=period.id,
        template_id=template.template.id,
        template_version_id=template.template_version.id,
        evaluator_id=evaluator.id,
        evaluator_role=evaluator_role,
        faculty_id=faculty_id,
        identity_key=identity_key,
        subject_id=subject_id,
        subject_offering_id=subject_offering_id,
        status=TaskStatus.SUBMITTED,
        due_at=period.end_at,
        submitted_at=period.end_at - timedelta(minutes=1),
    )
    session.add(task)
    await session.flush()
    return task


async def _create_submission(
    session: AsyncSession,
    *,
    task: EvaluationTask,
    likert_values: tuple[int, ...],
    open_ended_text: str,
) -> None:
    submission = EvaluationSubmission(
        task_id=task.id,
        template_version_id=task.template_version_id,
        period_id=task.period_id,
        evaluator_id=task.evaluator_id,
        evaluator_role=task.evaluator_role,
        faculty_id=task.faculty_id,
        subject_id=task.subject_id,
        subject_offering_id=task.subject_offering_id,
        submitted_at=task.submitted_at or task.due_at,
    )
    session.add(submission)
    await session.flush()

    version = await session.get(EvaluationTemplateVersion, task.template_version_id)
    if version is None:
        raise RuntimeError('Analysis QA submission requires a template version payload.')
    likert_questions = [
        question
        for question in version.payload.get('questions', [])
        if question['type'] == QuestionType.LIKERT.value
    ]
    if len(likert_questions) != len(likert_values):
        raise RuntimeError('Analysis QA likert fixture count does not match template questions.')

    for question, value in zip(likert_questions, likert_values, strict=True):
        session.add(
            EvaluationSubmissionItem(
                submission_id=submission.id,
                template_question_id=int(question['id']),
                question_prompt=str(question['prompt']),
                criterion_title=_criterion_title_from_payload(
                    version.payload,
                    criterion_id=question['criterion_id'],
                ),
                response_type=QuestionType.LIKERT,
                likert_value=value,
            )
        )

    open_ended_question = next(
        question
        for question in version.payload.get('questions', [])
        if question['type'] == QuestionType.OPEN_ENDED.value
    )
    session.add(
        EvaluationSubmissionItem(
            submission_id=submission.id,
            template_question_id=int(open_ended_question['id']),
            question_prompt=str(open_ended_question['prompt']),
            criterion_title=None,
            response_type=QuestionType.OPEN_ENDED,
            text_value=open_ended_text,
        )
    )
    await session.flush()


def _criterion_title_from_payload(payload: dict, *, criterion_id: int | None) -> str | None:
    if criterion_id is None:
        return None
    for criterion in payload.get('criteria', []):
        if int(criterion['id']) == int(criterion_id):
            return str(criterion['title'])
    return None


async def _load_analysis_period(session: AsyncSession, *, period_id: int) -> EvaluationPeriod:
    period = await session.scalar(
        select(EvaluationPeriod)
        .options(
            selectinload(EvaluationPeriod.assignments)
            .selectinload(EvaluationPeriodTemplate.template)
            .selectinload(EvaluationTemplate.criteria),
            selectinload(EvaluationPeriod.assignments)
            .selectinload(EvaluationPeriodTemplate.template)
            .selectinload(EvaluationTemplate.questions),
        )
        .where(EvaluationPeriod.id == period_id)
    )
    if period is None:
        raise RuntimeError(f'Analysis QA seed period {period_id} is missing.')
    return period


async def _find_analysis_period(
    session: AsyncSession,
    *,
    university_id: int,
    seed_variant: str,
) -> EvaluationPeriod | None:
    periods = (
        await session.execute(
            select(EvaluationPeriod)
            .where(EvaluationPeriod.university_id == university_id)
            .order_by(EvaluationPeriod.id)
        )
    ).scalars()
    for period in periods:
        snapshot = period.summary_snapshot or {}
        if (
            snapshot.get('seed_key') == ANALYSIS_QA_SEED_KEY
            and snapshot.get('seed_variant') == seed_variant
        ):
            return period
    return None


async def _load_period_faculty_display_name(session: AsyncSession, *, period_id: int) -> str:
    task = await session.scalar(
        select(EvaluationTask)
        .where(EvaluationTask.period_id == period_id)
        .order_by(EvaluationTask.id)
    )
    if task is None:
        return ''
    faculty = await session.get(User, task.faculty_id)
    if faculty is None:
        return f'faculty_id={task.faculty_id}'
    return _display_name(faculty)


async def _load_period_scope(
    session: AsyncSession,
    *,
    period_id: int,
) -> tuple[int, int | None, tuple[int, ...]]:
    tasks = list(
        (
            await session.execute(
                select(EvaluationTask)
                .where(EvaluationTask.period_id == period_id)
                .order_by(EvaluationTask.id)
            )
        )
        .scalars()
        .all()
    )
    first_task = tasks[0] if tasks else None
    if first_task is None:
        raise RuntimeError(f'Analysis QA seed period {period_id} is missing evaluation tasks.')
    faculty = await session.get(User, first_task.faculty_id)
    subject_ids = tuple(
        sorted({int(task.subject_id) for task in tasks if task.subject_id is not None})
    )
    return (
        int(first_task.faculty_id),
        (
            int(faculty.department_id)
            if faculty is not None and faculty.department_id is not None
            else None
        ),
        subject_ids,
    )


def _build_shared_expectation(
    *,
    period: EvaluationPeriod,
    faculty_id: int,
    department_id: int | None,
    subject_ids: tuple[int, ...],
    faculty_display_name: str,
) -> AnalysisQaPeriodExpectation:
    bindings = {binding.evaluator_role: binding for binding in period.assignments}
    student_binding = bindings[IntendedEvaluator.STUDENT]
    department_binding = bindings[IntendedEvaluator.DEPARTMENT_HEAD]
    shared_template = student_binding.template
    if shared_template is None or department_binding.template is None:
        raise RuntimeError('Analysis QA shared period bindings are incomplete.')

    criterion_ids = [
        criterion.id
        for criterion in sorted(shared_template.criteria, key=lambda row: row.order_index)
    ]
    question_ids = [
        question.id
        for question in sorted(shared_template.questions, key=lambda row: row.order_index)
        if question.type is QuestionType.LIKERT
    ]
    return AnalysisQaPeriodExpectation(
        period_id=period.id,
        seed_variant='shared',
        template_mode=TemplateMode.SHARED,
        faculty_id=faculty_id,
        department_id=department_id,
        subject_ids=subject_ids,
        faculty_display_name=faculty_display_name,
        original_weights={
            'student': {str(criterion_ids[0]): 30.0, str(criterion_ids[1]): 60.0},
            'department_head': {str(criterion_ids[0]): 30.0, str(criterion_ids[1]): 60.0},
        },
        normalized_weights={
            'student': {str(criterion_ids[0]): 33.3333, str(criterion_ids[1]): 66.6667},
            'department_head': {str(criterion_ids[0]): 33.3333, str(criterion_ids[1]): 66.6667},
        },
        weight_normalization_applied=True,
        question_rows=(
            AnalysisQaQuestionExpectation(
                AnalysisEvaluatorRole.STUDENT, question_ids[0], '5.0000', 1, '5.0000'
            ),
            AnalysisQaQuestionExpectation(
                AnalysisEvaluatorRole.STUDENT, question_ids[1], '3.0000', 1, '3.0000'
            ),
            AnalysisQaQuestionExpectation(
                AnalysisEvaluatorRole.STUDENT, question_ids[2], '4.0000', 1, '4.0000'
            ),
            AnalysisQaQuestionExpectation(
                AnalysisEvaluatorRole.DEPARTMENT_HEAD, question_ids[0], '3.0000', 1, '3.0000'
            ),
            AnalysisQaQuestionExpectation(
                AnalysisEvaluatorRole.DEPARTMENT_HEAD, question_ids[1], '1.0000', 1, '1.0000'
            ),
            AnalysisQaQuestionExpectation(
                AnalysisEvaluatorRole.DEPARTMENT_HEAD, question_ids[2], '2.0000', 1, '2.0000'
            ),
        ),
        criterion_rows=(
            AnalysisQaCriterionExpectation(
                AnalysisEvaluatorRole.STUDENT,
                criterion_ids[0],
                {str(question_ids[0]): 5.0, str(question_ids[1]): 3.0},
                '4.0000',
                '30.0000',
                '33.3333',
                '1.3333',
                2,
            ),
            AnalysisQaCriterionExpectation(
                AnalysisEvaluatorRole.STUDENT,
                criterion_ids[1],
                {str(question_ids[2]): 4.0},
                '4.0000',
                '60.0000',
                '66.6667',
                '2.6667',
                1,
            ),
            AnalysisQaCriterionExpectation(
                AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                criterion_ids[0],
                {str(question_ids[0]): 3.0, str(question_ids[1]): 1.0},
                '2.0000',
                '30.0000',
                '33.3333',
                '0.6667',
                2,
            ),
            AnalysisQaCriterionExpectation(
                AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                criterion_ids[1],
                {str(question_ids[2]): 2.0},
                '2.0000',
                '60.0000',
                '66.6667',
                '1.3333',
                1,
            ),
        ),
        subject_question_rows=(
            AnalysisQaSubjectQuestionExpectation(
                subject_ids[0], question_ids[0], '5.0000', 1, '5.0000'
            ),
            AnalysisQaSubjectQuestionExpectation(
                subject_ids[0], question_ids[1], '3.0000', 1, '3.0000'
            ),
            AnalysisQaSubjectQuestionExpectation(
                subject_ids[0], question_ids[2], '4.0000', 1, '4.0000'
            ),
        ),
        qualitative_response_count=2,
        skipped_response_count=0,
        truncated_response_count=0,
    )


def _build_separate_expectation(
    *,
    period: EvaluationPeriod,
    faculty_id: int,
    department_id: int | None,
    subject_ids: tuple[int, ...],
    faculty_display_name: str,
) -> AnalysisQaPeriodExpectation:
    bindings = {binding.evaluator_role: binding for binding in period.assignments}
    student_template = bindings[IntendedEvaluator.STUDENT].template
    department_template = bindings[IntendedEvaluator.DEPARTMENT_HEAD].template
    if student_template is None or department_template is None:
        raise RuntimeError('Analysis QA separate period bindings are incomplete.')

    student_criterion_ids = [
        criterion.id
        for criterion in sorted(student_template.criteria, key=lambda row: row.order_index)
    ]
    student_question_ids = [
        question.id
        for question in sorted(student_template.questions, key=lambda row: row.order_index)
        if question.type is QuestionType.LIKERT
    ]
    department_criterion_ids = [
        criterion.id
        for criterion in sorted(department_template.criteria, key=lambda row: row.order_index)
    ]
    department_question_ids = [
        question.id
        for question in sorted(department_template.questions, key=lambda row: row.order_index)
        if question.type is QuestionType.LIKERT
    ]
    return AnalysisQaPeriodExpectation(
        period_id=period.id,
        seed_variant='separate',
        template_mode=TemplateMode.SEPARATE,
        faculty_id=faculty_id,
        department_id=department_id,
        subject_ids=subject_ids,
        faculty_display_name=faculty_display_name,
        original_weights={
            'student': {
                str(student_criterion_ids[0]): 60.0,
                str(student_criterion_ids[1]): 40.0,
            },
            'department_head': {
                str(department_criterion_ids[0]): 20.0,
                str(department_criterion_ids[1]): 20.0,
            },
        },
        normalized_weights={
            'student': {
                str(student_criterion_ids[0]): 60.0,
                str(student_criterion_ids[1]): 40.0,
            },
            'department_head': {
                str(department_criterion_ids[0]): 50.0,
                str(department_criterion_ids[1]): 50.0,
            },
        },
        weight_normalization_applied=True,
        question_rows=(
            AnalysisQaQuestionExpectation(
                AnalysisEvaluatorRole.STUDENT, student_question_ids[0], '10.0000', 2, '5.0000'
            ),
            AnalysisQaQuestionExpectation(
                AnalysisEvaluatorRole.STUDENT, student_question_ids[1], '6.0000', 2, '3.0000'
            ),
            AnalysisQaQuestionExpectation(
                AnalysisEvaluatorRole.STUDENT, student_question_ids[2], '8.0000', 2, '4.0000'
            ),
            AnalysisQaQuestionExpectation(
                AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                department_question_ids[0],
                '7.0000',
                1,
                '7.0000',
            ),
            AnalysisQaQuestionExpectation(
                AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                department_question_ids[1],
                '5.0000',
                1,
                '5.0000',
            ),
        ),
        criterion_rows=(
            AnalysisQaCriterionExpectation(
                AnalysisEvaluatorRole.STUDENT,
                student_criterion_ids[0],
                {str(student_question_ids[0]): 5.0, str(student_question_ids[1]): 3.0},
                '4.0000',
                '60.0000',
                '60.0000',
                '2.4000',
                2,
            ),
            AnalysisQaCriterionExpectation(
                AnalysisEvaluatorRole.STUDENT,
                student_criterion_ids[1],
                {str(student_question_ids[2]): 4.0},
                '4.0000',
                '40.0000',
                '40.0000',
                '1.6000',
                1,
            ),
            AnalysisQaCriterionExpectation(
                AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                department_criterion_ids[0],
                {str(department_question_ids[0]): 7.0},
                '7.0000',
                '20.0000',
                '50.0000',
                '3.5000',
                1,
            ),
            AnalysisQaCriterionExpectation(
                AnalysisEvaluatorRole.DEPARTMENT_HEAD,
                department_criterion_ids[1],
                {str(department_question_ids[1]): 5.0},
                '5.0000',
                '20.0000',
                '50.0000',
                '2.5000',
                1,
            ),
        ),
        subject_question_rows=(
            AnalysisQaSubjectQuestionExpectation(
                subject_ids[0], student_question_ids[0], '4.0000', 1, '4.0000'
            ),
            AnalysisQaSubjectQuestionExpectation(
                subject_ids[0], student_question_ids[1], '2.0000', 1, '2.0000'
            ),
            AnalysisQaSubjectQuestionExpectation(
                subject_ids[0], student_question_ids[2], '3.0000', 1, '3.0000'
            ),
            AnalysisQaSubjectQuestionExpectation(
                subject_ids[1], student_question_ids[0], '6.0000', 1, '6.0000'
            ),
            AnalysisQaSubjectQuestionExpectation(
                subject_ids[1], student_question_ids[1], '4.0000', 1, '4.0000'
            ),
            AnalysisQaSubjectQuestionExpectation(
                subject_ids[1], student_question_ids[2], '5.0000', 1, '5.0000'
            ),
        ),
        qualitative_response_count=3,
        skipped_response_count=1,
        truncated_response_count=1,
        expected_sanitized_response_text=_SEPARATE_SANITIZED_EXPECTED_TEXT,
        expected_gemini_keyphrase_text=_SEPARATE_SANITIZED_EXPECTED_GEMINI_KEYPHRASE,
    )


__all__ = [
    'ANALYSIS_QA_SEED_KEY',
    'AnalysisQaCriterionExpectation',
    'AnalysisQaPeriodExpectation',
    'AnalysisQaQuestionExpectation',
    'AnalysisQaSubjectQuestionExpectation',
    'SeededAnalysisPipelineSummary',
    'build_analysis_period_expectation',
    'load_seeded_analysis_periods',
    'seed_analysis_pipeline_qa',
]
