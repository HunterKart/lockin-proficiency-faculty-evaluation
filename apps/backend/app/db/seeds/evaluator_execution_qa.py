"""Dev/manual-QA seed helper for evaluator execution flows."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import time, timedelta
from decimal import Decimal
from typing import Final

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import get_settings
from app.core.timezone import now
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
    EvaluationSubmission,
    EvaluationSubmissionFlag,
    EvaluationTask,
    EvaluationTaskDraft,
    EvaluationTemplate,
    EvaluationTemplateVersion,
    IntendedEvaluator,
    LikertScale,
    PeriodState,
    QuestionType,
    SubmissionFlagDetector,
    SubmissionFlagType,
    TemplateCriterion,
    TemplateMode,
    TemplateQuestion,
    TemplateStatus,
)
from app.models.major_department import MajorDepartment
from app.models.university import University
from app.models.user import User
from app.schemas.evaluations.execution import EvaluationSubmitRequest
from app.services.evaluations.execution import EvaluationExecutionService
from app.services.evaluations.submission_validation import acknowledged_warning_codes
from app.services.evaluations.tasks import AssignmentTaskService

UCLM_ACRONYM: Final = 'UCLM'
QA_SEED_KEY: Final = 'dev_manual_qa_evaluator_execution_v1'
QA_DEPARTMENT_NAME: Final = 'Evaluator Execution QA Department'
QA_DEPARTMENT_SHORT_NAME: Final = 'EEQA'
QA_ASSESSMENT_PERIOD: Final = 'midterm'
QA_YEAR_START: Final = 2025
QA_YEAR_END: Final = 2026
QA_TERM_SEMESTER: Final = TermSemester.SECOND
QA_TEMPLATE_CODES: Final = {
    IntendedEvaluator.STUDENT: 'UCLM-QA-EVAL-STUDENT',
    IntendedEvaluator.DEPARTMENT_HEAD: 'UCLM-QA-EVAL-DEPARTMENT-HEAD',
}
QA_USERNAMES: Final = {
    'student': 'uclm-23210792',
    'student_secondary': 'uclm-23232457',
    'department_head': 'uclm-0201242',
    'faculty_primary': 'uclm-0202118',
    'faculty_secondary': 'uclm-02018105',
    'admin': 'uclm.helen.bautista',
}
QA_OFFERINGS: Final = (
    {
        'subject_code': 'QA-CS101',
        'subject_name': 'Manual QA Teaching Effectiveness',
        'faculty_key': 'faculty_primary',
        'edp_code': 'QA-EVAL-1001',
        'subject_type': SubjectType.STANDARD,
        'start_time': time(hour=8, minute=0),
        'end_time': time(hour=9, minute=30),
        'days': 'Mon,Wed',
        'room': 'B-303',
    },
    {
        'subject_code': 'QA-CS102',
        'subject_name': 'Manual QA Laboratory Instruction',
        'faculty_key': 'faculty_secondary',
        'edp_code': 'QA-EVAL-1002',
        'subject_type': SubjectType.LAB,
        'start_time': time(hour=13, minute=0),
        'end_time': time(hour=15, minute=0),
        'days': 'Tue,Thu',
        'room': 'CL-201',
    },
)


@dataclass(frozen=True, slots=True)
class SeededAccountSummary:
    role: str
    user_id: int
    username: str
    password: str
    display_name: str
    pin: str | None = None


@dataclass(frozen=True, slots=True)
class SeededEvaluatorExecutionSummary:
    university_id: int
    university_acronym: str
    department_id: int
    period_id: int
    student_pending_evaluation_id: int
    department_head_pending_evaluation_id: int
    student_history_submission_id: int
    department_head_history_submission_id: int
    student_pending_edp_code: str
    student_history_edp_code: str
    department_head_pending_faculty: str
    department_head_history_faculty: str
    accounts: tuple[SeededAccountSummary, ...]


async def seed_evaluator_execution_qa(
    session: AsyncSession,
) -> SeededEvaluatorExecutionSummary:
    """Seed a deterministic evaluator-execution QA slice for local/dev use."""

    await seed_uclm(session)

    university = await _load_uclm_university(session)
    users = await _load_seed_users(session, university_id=university.id)
    department = await _ensure_department(session, university_id=university.id, users=users)
    modality = await _ensure_modality(session, name=ModalityName.FACE_TO_FACE)
    term = await _ensure_term(session, university_id=university.id)
    offerings = await _ensure_subject_offerings(
        session,
        university_id=university.id,
        term_id=term.id,
        modality_id=modality.id,
        users=users,
    )
    await _ensure_student_enrollments(
        session,
        university_id=university.id,
        student_id=users['student'].id,
        offerings=offerings,
    )

    student_template, student_version = await _ensure_template(
        session,
        university_id=university.id,
        created_by=users['admin'],
        intended=IntendedEvaluator.STUDENT,
    )
    department_head_template, department_head_version = await _ensure_template(
        session,
        university_id=university.id,
        created_by=users['admin'],
        intended=IntendedEvaluator.DEPARTMENT_HEAD,
    )

    period = await _ensure_period(
        session,
        university_id=university.id,
        term_id=term.id,
        modality_id=modality.id,
        created_by=users['admin'].id,
    )
    await _ensure_period_binding(
        session,
        period=period,
        template=student_template,
        template_version=student_version,
        evaluator_role=IntendedEvaluator.STUDENT,
        assigned_by=users['admin'].id,
    )
    await _ensure_period_binding(
        session,
        period=period,
        template=department_head_template,
        template_version=department_head_version,
        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
        assigned_by=users['admin'].id,
    )
    await session.flush()

    await _reset_seeded_execution_state(session, period_id=period.id)
    period = await _load_period(session, period_id=period.id)

    settings = get_settings()
    task_service = AssignmentTaskService(session=session, settings=settings)
    await task_service.materialize_period_tasks(period=period)
    await session.flush()

    tasks = await _load_tasks_for_period(session, period_id=period.id)
    student_tasks = sorted(
        (task for task in tasks if task.evaluator_role is IntendedEvaluator.STUDENT),
        key=lambda task: (task.subject_offering_id or 0, task.id),
    )
    department_head_tasks = sorted(
        (task for task in tasks if task.evaluator_role is IntendedEvaluator.DEPARTMENT_HEAD),
        key=lambda task: (task.faculty_id, task.id),
    )
    if len(student_tasks) < 2 or len(department_head_tasks) < 2:
        raise RuntimeError(
            'Evaluator execution QA seed expected at least two student tasks and '
            'two department-head tasks.'
        )

    execution_service = EvaluationExecutionService(session=session, settings=settings)

    student_pending_task = student_tasks[0]
    student_history_task = student_tasks[1]
    department_head_pending_task = department_head_tasks[0]
    department_head_history_task = department_head_tasks[1]

    student_history_submission = await _submit_seed_history(
        session,
        service=execution_service,
        university_id=university.id,
        evaluator=users['student'],
        task=student_history_task,
        open_ended_text=(
            'The instructor explained the lessons clearly, paced discussions well, '
            'and made the classroom feel organized for steady manual QA checks.'
        ),
        add_flags=True,
    )
    department_head_history_submission = await _submit_seed_history(
        session,
        service=execution_service,
        university_id=university.id,
        evaluator=users['department_head'],
        task=department_head_history_task,
        open_ended_text=(
            'The faculty member coordinated with the department consistently, '
            'followed instructional standards, and stayed dependable in delivery.'
        ),
        add_flags=False,
    )
    await session.commit()

    accounts = (
        SeededAccountSummary(
            role='student',
            user_id=users['student'].id,
            username=users['student'].username,
            password='uclm-23210792',
            display_name=_display_name(users['student']),
        ),
        SeededAccountSummary(
            role='department_head',
            user_id=users['department_head'].id,
            username=users['department_head'].username,
            password='uclm-0201242',
            display_name=_display_name(users['department_head']),
        ),
        SeededAccountSummary(
            role='university_admin',
            user_id=users['admin'].id,
            username=users['admin'].username,
            password='AdminWork7!',
            pin='482915',
            display_name=_display_name(users['admin']),
        ),
    )
    return SeededEvaluatorExecutionSummary(
        university_id=university.id,
        university_acronym=university.acronym,
        department_id=department.id,
        period_id=period.id,
        student_pending_evaluation_id=student_pending_task.id,
        department_head_pending_evaluation_id=department_head_pending_task.id,
        student_history_submission_id=student_history_submission.id,
        department_head_history_submission_id=department_head_history_submission.id,
        student_pending_edp_code=(
            student_pending_task.subject_offering.edp_code
            if student_pending_task.subject_offering is not None
            else ''
        ),
        student_history_edp_code=(
            student_history_task.subject_offering.edp_code
            if student_history_task.subject_offering is not None
            else ''
        ),
        department_head_pending_faculty=_display_name(
            users[
                'faculty_primary'
                if department_head_pending_task.faculty_id == users['faculty_primary'].id
                else 'faculty_secondary'
            ]
        ),
        department_head_history_faculty=_display_name(
            users[
                'faculty_primary'
                if department_head_history_task.faculty_id == users['faculty_primary'].id
                else 'faculty_secondary'
            ]
        ),
        accounts=accounts,
    )


def _display_name(user: User) -> str:
    return ' '.join(part for part in (user.first_name, user.last_name) if part).strip()


async def _load_uclm_university(session: AsyncSession) -> University:
    university = (
        await session.execute(select(University).where(University.acronym == UCLM_ACRONYM))
    ).scalar_one()
    return university


async def _load_seed_users(
    session: AsyncSession,
    *,
    university_id: int,
) -> dict[str, User]:
    stmt = select(User).where(
        User.university_id == university_id,
        User.username.in_(tuple(QA_USERNAMES.values())),
    )
    users = {
        key: user
        for user in (await session.execute(stmt)).scalars().all()
        for key, username in QA_USERNAMES.items()
        if user.username == username
    }
    missing = sorted(key for key in QA_USERNAMES if key not in users)
    if missing:
        raise RuntimeError(f'Missing expected UCLM seed users: {", ".join(missing)}')
    return users


async def _ensure_department(
    session: AsyncSession,
    *,
    university_id: int,
    users: dict[str, User],
) -> Department:
    major_department = (
        await session.execute(
            select(MajorDepartment).where(
                MajorDepartment.university_id == university_id,
                MajorDepartment.code == 'CL',
            )
        )
    ).scalar_one_or_none()
    if major_department is None:
        major_department = MajorDepartment(
            university_id=university_id,
            name='College',
            code='CL',
        )
        session.add(major_department)
        await session.flush()

    department = (
        await session.execute(
            select(Department).where(
                Department.university_id == university_id,
                Department.name == QA_DEPARTMENT_NAME,
            )
        )
    ).scalar_one_or_none()
    if department is None:
        department = Department(
            university_id=university_id,
            major_department_id=major_department.id,
            name=QA_DEPARTMENT_NAME,
            short_name=QA_DEPARTMENT_SHORT_NAME,
            head_user_id=users['department_head'].id,
        )
        session.add(department)
        await session.flush()
    else:
        department.major_department_id = major_department.id
        department.short_name = QA_DEPARTMENT_SHORT_NAME
        department.head_user_id = users['department_head'].id

    for key in ('student', 'department_head', 'faculty_primary', 'faculty_secondary'):
        users[key].department_id = department.id
    await session.flush()
    return department


async def _ensure_modality(session: AsyncSession, *, name: ModalityName) -> Modality:
    modality = (
        await session.execute(select(Modality).where(Modality.name == name))
    ).scalar_one_or_none()
    if modality is None:
        modality = Modality(name=name)
        session.add(modality)
        await session.flush()
    return modality


async def _ensure_term(session: AsyncSession, *, university_id: int) -> SchoolTerm:
    school_year = (
        await session.execute(
            select(SchoolYear).where(
                SchoolYear.university_id == university_id,
                SchoolYear.year_start == QA_YEAR_START,
                SchoolYear.year_end == QA_YEAR_END,
            )
        )
    ).scalar_one_or_none()
    if school_year is None:
        school_year = SchoolYear(
            university_id=university_id,
            year_start=QA_YEAR_START,
            year_end=QA_YEAR_END,
            is_active=True,
            version=1,
        )
        session.add(school_year)
        await session.flush()
    else:
        school_year.is_active = True

    term = (
        await session.execute(
            select(SchoolTerm).where(
                SchoolTerm.university_id == university_id,
                SchoolTerm.school_year_id == school_year.id,
                SchoolTerm.semester == QA_TERM_SEMESTER,
            )
        )
    ).scalar_one_or_none()
    if term is None:
        term = SchoolTerm(
            university_id=university_id,
            school_year_id=school_year.id,
            semester=QA_TERM_SEMESTER,
        )
        session.add(term)
        await session.flush()
    return term


async def _ensure_subject_offerings(
    session: AsyncSession,
    *,
    university_id: int,
    term_id: int,
    modality_id: int,
    users: dict[str, User],
) -> list[SubjectOffering]:
    offerings: list[SubjectOffering] = []
    for record in QA_OFFERINGS:
        subject = (
            await session.execute(
                select(Subject).where(
                    Subject.university_id == university_id,
                    Subject.subject_name_abbreviated == record['subject_code'],
                )
            )
        ).scalar_one_or_none()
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

        offering = (
            await session.execute(
                select(SubjectOffering)
                .options(selectinload(SubjectOffering.subject))
                .where(
                    SubjectOffering.university_id == university_id,
                    SubjectOffering.edp_code == record['edp_code'],
                )
            )
        ).scalar_one_or_none()
        if offering is None:
            offering = SubjectOffering(
                university_id=university_id,
                subject_id=subject.id,
                faculty_id=users[record['faculty_key']].id,
                school_term_id=term_id,
                modality_id=modality_id,
                edp_code=record['edp_code'],
                subject_type=record['subject_type'],
                start_time=record['start_time'],
                end_time=record['end_time'],
                days=record['days'],
                room=record['room'],
            )
            session.add(offering)
            await session.flush()
        else:
            offering.subject_id = subject.id
            offering.faculty_id = users[record['faculty_key']].id
            offering.school_term_id = term_id
            offering.modality_id = modality_id
            offering.subject_type = record['subject_type']
            offering.start_time = record['start_time']
            offering.end_time = record['end_time']
            offering.days = record['days']
            offering.room = record['room']
        offerings.append(offering)
    await session.flush()
    return offerings


async def _ensure_student_enrollments(
    session: AsyncSession,
    *,
    university_id: int,
    student_id: int,
    offerings: list[SubjectOffering],
) -> None:
    existing = {
        enrollment.subject_offering_id
        for enrollment in (
            await session.execute(
                select(Enrollment).where(
                    Enrollment.university_id == university_id,
                    Enrollment.student_id == student_id,
                    Enrollment.subject_offering_id.in_([offering.id for offering in offerings]),
                )
            )
        ).scalars()
    }
    for offering in offerings:
        if offering.id in existing:
            continue
        session.add(
            Enrollment(
                university_id=university_id,
                student_id=student_id,
                subject_offering_id=offering.id,
            )
        )
    await session.flush()


async def _ensure_template(
    session: AsyncSession,
    *,
    university_id: int,
    created_by: User,
    intended: IntendedEvaluator,
) -> tuple[EvaluationTemplate, EvaluationTemplateVersion]:
    version: EvaluationTemplateVersion | None = None
    template = (
        await session.execute(
            select(EvaluationTemplate)
            .options(
                selectinload(EvaluationTemplate.criteria),
                selectinload(EvaluationTemplate.questions),
                selectinload(EvaluationTemplate.versions),
            )
            .where(
                EvaluationTemplate.university_id == university_id,
                EvaluationTemplate.code == QA_TEMPLATE_CODES[intended],
            )
        )
    ).scalar_one_or_none()
    if template is None:
        title = 'Student' if intended is IntendedEvaluator.STUDENT else 'Department Head'
        template = EvaluationTemplate(
            university_id=university_id,
            code=QA_TEMPLATE_CODES[intended],
            name=f'{title} Evaluator Manual QA Template',
            intended_evaluator=intended,
            likert_scale=LikertScale.FIVE_POINT,
            status=TemplateStatus.ACTIVE,
            version=1,
            created_by=created_by.id,
            updated_by=created_by.id,
        )
        for index, weight in enumerate((Decimal('50.00'), Decimal('50.00'))):
            template.criteria.append(
                TemplateCriterion(
                    order_index=index,
                    title=f'Criterion {index + 1}',
                    description='Manual QA seeded criterion',
                    weight_pct=weight,
                )
            )
        likert_prompts = (
            'Explains lessons clearly and keeps examples easy to follow.',
            'Uses class time effectively and keeps the session organized.',
            'Responds to questions with helpful and respectful guidance.',
            'Maintains professionalism and creates a productive learning environment.',
        )
        for index, prompt in enumerate(likert_prompts):
            criterion = template.criteria[0] if index < 2 else template.criteria[1]
            template.questions.append(
                TemplateQuestion(
                    criterion=criterion,
                    type=QuestionType.LIKERT,
                    prompt=prompt,
                    is_required=True,
                    order_index=index,
                )
            )
        template.questions.append(
            TemplateQuestion(
                type=QuestionType.OPEN_ENDED,
                prompt='What specific feedback would you like to share about this faculty member?',
                placeholder='Write at least 30 characters.',
                is_required=True,
                order_index=99,
            )
        )
        session.add(template)
        await session.flush()
    else:
        version = next(
            (item for item in template.versions if item.version_number == template.version),
            None,
        )

    template.status = TemplateStatus.ACTIVE
    template.updated_by = created_by.id
    if version is None:
        version = EvaluationTemplateVersion(
            template_id=template.id,
            version_number=template.version,
            payload=_build_template_payload(template),
        )
        session.add(version)
        await session.flush()
    return template, version


def _build_template_payload(template: EvaluationTemplate) -> dict:
    ordered_criteria = sorted(template.criteria, key=lambda criterion: criterion.order_index)
    ordered_questions = sorted(template.questions, key=lambda question: question.order_index)
    return {
        'name': template.name,
        'intended_evaluator': template.intended_evaluator.value,
        'likert_scale': template.likert_scale.value,
        'criteria': [
            {
                'id': criterion.id,
                'order_index': criterion.order_index,
                'title': criterion.title,
                'description': criterion.description,
                'weight_pct': float(criterion.weight_pct),
            }
            for criterion in ordered_criteria
        ],
        'questions': [
            {
                'id': question.id,
                'criterion_id': question.criterion_id,
                'type': question.type.value,
                'prompt': question.prompt,
                'placeholder': question.placeholder,
                'is_required': question.is_required,
                'order_index': question.order_index,
            }
            for question in ordered_questions
        ],
    }


async def _ensure_period(
    session: AsyncSession,
    *,
    university_id: int,
    term_id: int,
    modality_id: int,
    created_by: int,
) -> EvaluationPeriod:
    current_time = now()
    period = await _find_seed_period(session, university_id=university_id)
    if period is None:
        period = EvaluationPeriod(
            university_id=university_id,
            term_id=term_id,
            modality_id=modality_id,
            assessment_period=QA_ASSESSMENT_PERIOD,
            state=PeriodState.ACTIVE,
            start_at=current_time - timedelta(days=2),
            end_at=current_time + timedelta(days=14),
            template_mode=TemplateMode.SEPARATE,
            notification_enabled=False,
            summary_snapshot={
                'seed_key': QA_SEED_KEY,
                'purpose': 'Manual QA evaluator execution seed',
            },
            created_by=created_by,
            updated_by=created_by,
        )
        session.add(period)
        await session.flush()
    else:
        period.term_id = term_id
        period.modality_id = modality_id
        period.assessment_period = QA_ASSESSMENT_PERIOD
        period.state = PeriodState.ACTIVE
        period.template_mode = TemplateMode.SEPARATE
        period.notification_enabled = False
        period.start_at = current_time - timedelta(days=2)
        period.end_at = current_time + timedelta(days=14)
        period.updated_by = created_by
        period.summary_snapshot = {
            'seed_key': QA_SEED_KEY,
            'purpose': 'Manual QA evaluator execution seed',
        }
    await session.flush()
    return period


async def _find_seed_period(
    session: AsyncSession,
    *,
    university_id: int,
) -> EvaluationPeriod | None:
    periods = (
        await session.execute(
            select(EvaluationPeriod)
            .options(selectinload(EvaluationPeriod.assignments))
            .where(EvaluationPeriod.university_id == university_id)
        )
    ).scalars()
    for period in periods:
        snapshot = period.summary_snapshot or {}
        if snapshot.get('seed_key') == QA_SEED_KEY:
            return period
    return None


async def _ensure_period_binding(
    session: AsyncSession,
    *,
    period: EvaluationPeriod,
    template: EvaluationTemplate,
    template_version: EvaluationTemplateVersion,
    evaluator_role: IntendedEvaluator,
    assigned_by: int,
) -> None:
    binding = (
        await session.execute(
            select(EvaluationPeriodTemplate).where(
                EvaluationPeriodTemplate.period_id == period.id,
                EvaluationPeriodTemplate.evaluator_role == evaluator_role,
            )
        )
    ).scalar_one_or_none()
    if binding is None:
        binding = EvaluationPeriodTemplate(
            period_id=period.id,
            template_id=template.id,
            template_version_id=template_version.id,
            evaluator_role=evaluator_role,
            assigned_state=AssignmentState.ACTIVE,
            assigned_at=now(),
            assigned_by=assigned_by,
        )
        session.add(binding)
    else:
        binding.template_id = template.id
        binding.template_version_id = template_version.id
        binding.assigned_state = AssignmentState.ACTIVE
        binding.assigned_at = now()
        binding.assigned_by = assigned_by
    await session.flush()


async def _reset_seeded_execution_state(session: AsyncSession, *, period_id: int) -> None:
    task_ids = tuple(
        (
            await session.execute(
                select(EvaluationTask.id).where(EvaluationTask.period_id == period_id)
            )
        )
        .scalars()
        .all()
    )
    if not task_ids:
        return

    # Task-side foreign keys are RESTRICT, so tear down child execution records
    # explicitly before removing the seeded tasks themselves.
    submissions = (
        (
            await session.execute(
                select(EvaluationSubmission)
                .options(
                    selectinload(EvaluationSubmission.items),
                    selectinload(EvaluationSubmission.flags),
                )
                .where(EvaluationSubmission.task_id.in_(task_ids))
            )
        )
        .scalars()
        .all()
    )
    for submission in submissions:
        await session.delete(submission)

    drafts = (
        (
            await session.execute(
                select(EvaluationTaskDraft).where(EvaluationTaskDraft.task_id.in_(task_ids))
            )
        )
        .scalars()
        .all()
    )
    for draft in drafts:
        await session.delete(draft)
    await session.flush()

    tasks = (
        (await session.execute(select(EvaluationTask).where(EvaluationTask.id.in_(task_ids))))
        .scalars()
        .all()
    )
    for task in tasks:
        await session.delete(task)
    await session.flush()


async def _load_period(session: AsyncSession, *, period_id: int) -> EvaluationPeriod:
    period = (
        await session.execute(
            select(EvaluationPeriod)
            .options(selectinload(EvaluationPeriod.assignments))
            .where(EvaluationPeriod.id == period_id)
        )
    ).scalar_one()
    return period


async def _load_tasks_for_period(session: AsyncSession, *, period_id: int) -> list[EvaluationTask]:
    return list(
        (
            await session.execute(
                select(EvaluationTask)
                .options(
                    selectinload(EvaluationTask.subject_offering).selectinload(
                        SubjectOffering.subject
                    ),
                    selectinload(EvaluationTask.template_version),
                    selectinload(EvaluationTask.submission),
                )
                .where(EvaluationTask.period_id == period_id)
            )
        ).scalars()
    )


async def _submit_seed_history(
    session: AsyncSession,
    *,
    service: EvaluationExecutionService,
    university_id: int,
    evaluator: User,
    task: EvaluationTask,
    open_ended_text: str,
    add_flags: bool,
) -> EvaluationSubmission:
    submit_payload = EvaluationSubmitRequest(
        responses=_build_submission_payload(task=task, open_ended_text=open_ended_text),
    )
    result = await service.submit(
        university_id=university_id,
        evaluator_id=evaluator.id,
        evaluator_role=task.evaluator_role,
        evaluation_id=task.id,
        payload=submit_payload,
    )
    if result.outcome == 'warn':
        result = await service.submit(
            university_id=university_id,
            evaluator_id=evaluator.id,
            evaluator_role=task.evaluator_role,
            evaluation_id=task.id,
            payload=EvaluationSubmitRequest(
                responses=submit_payload.responses,
                acknowledged_warning_codes=acknowledged_warning_codes(result.validation),
            ),
        )
    if result.outcome != 'submitted':
        raise RuntimeError(
            'QA seed submission did not complete. '
            f'Outcome: {result.outcome}. Triggered rules: '
            f'{[rule.code for rule in result.validation.triggered_rules]}'
        )
    submission = await session.get(EvaluationSubmission, result.submission_id)
    if submission is None:
        raise RuntimeError('Expected QA seed submission to exist after submit.')
    if add_flags:
        submission.low_confidence = True
        submission.flag_summary = {
            'codes': ['low_variance', 'manual_review'],
            'seed_key': QA_SEED_KEY,
        }
        submission.nudges_triggered = {
            'version': 1,
            'codes': ['fast_completion', 'identical_ratings'],
            'details': {
                'fast_completion': {
                    'elapsed_seconds': 12,
                    'threshold_seconds': 17,
                },
                'identical_ratings': {
                    'answered_likert_count': 6,
                    'distinct_rating_count': 1,
                    'dominant_share': 1.0,
                    'trigger_reason': 'uniform_sections',
                    'uniform_section_keys': ['criterion-1', 'criterion-2'],
                },
            },
        }
        session.add(
            EvaluationSubmissionFlag(
                submission_id=submission.id,
                flag_type=SubmissionFlagType.LOW_VARIANCE,
                confidence=0.98,
                detected_by=SubmissionFlagDetector.SERVER,
                context={'reason': 'Seeded QA low-variance example'},
            )
        )
        session.add(
            EvaluationSubmissionFlag(
                submission_id=submission.id,
                flag_type=SubmissionFlagType.MANUAL_REVIEW,
                confidence=0.88,
                detected_by=SubmissionFlagDetector.SERVER,
                context={'reason': 'Seeded QA manual review example'},
            )
        )
        await session.flush()
    return submission


def _build_submission_payload(
    *,
    task: EvaluationTask,
    open_ended_text: str,
) -> list[dict[str, int | str]]:
    responses: list[dict[str, int | str]] = []
    questions = task.template_version.payload.get('questions', []) if task.template_version else []
    for question in questions:
        if question['type'] == QuestionType.LIKERT.value:
            responses.append({'question_id': int(question['id']), 'likert_value': 5})
            continue
        responses.append({'question_id': int(question['id']), 'text_value': open_ended_text})
    return responses


__all__ = [
    'QA_SEED_KEY',
    'SeededAccountSummary',
    'SeededEvaluatorExecutionSummary',
    'seed_evaluator_execution_qa',
]
