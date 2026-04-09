from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.core.timezone import now
from app.models.academic import SchoolTerm, Subject, SubjectOffering
from app.models.department import Department
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationSubmission,
    EvaluationSubmissionItem,
    EvaluationTask,
    EvaluationTaskDraft,
    IntendedEvaluator,
    PeriodState,
    QuestionType,
    TaskStatus,
)
from app.models.user import User
from app.schemas.evaluations.execution import (
    EvaluationDraftDiscardResult,
    EvaluationDraftResponseInput,
    EvaluationDraftState,
    EvaluationDraftUpsertRequest,
    EvaluationExecutionOverviewResult,
    EvaluationFacultyContext,
    EvaluationHistoryDetail,
    EvaluationHistoryListItem,
    EvaluationHistoryListResult,
    EvaluationOverviewPeriod,
    EvaluationPagination,
    EvaluationPendingDetail,
    EvaluationPendingListItem,
    EvaluationPendingListResult,
    EvaluationPeriodContext,
    EvaluationQuestionSnapshot,
    EvaluationSubjectContext,
    EvaluationSubjectOfferingContext,
    EvaluationSubmissionItemRead,
    EvaluationSubmitBlockResult,
    EvaluationSubmitRequest,
    EvaluationSubmitResult,
    EvaluationSubmittedResult,
    EvaluationSubmitWarnResult,
    EvaluationTemplateSnapshot,
    EvaluationValidationSummary,
)
from app.services.evaluations.assignments import normalize_assignment_record_datetime
from app.services.evaluations.base import BaseEvaluationService
from app.services.evaluations.integrity import (
    normalize_execution_datetime,
    normalize_optional_execution_datetime,
)
from app.services.evaluations.submission_validation import (
    SubmissionValidationService,
    acknowledged_warning_codes,
)

OPEN_ENDED_MIN_LENGTH = 30
OPEN_ENDED_MAX_LENGTH = 2000
LIKERT_SCALE_LIMITS = {
    '4_point': (1, 4),
    '5_point': (1, 5),
    '7_point': (1, 7),
}
RECENTLY_ENDED_WINDOW_DAYS = 5


class EvaluationExecutionError(RuntimeError):
    """Base error for evaluator execution flows."""


class EvaluationAccessDeniedError(EvaluationExecutionError):
    """Raised when the evaluator role is unsupported for the request."""


class EvaluationNotFoundError(EvaluationExecutionError):
    """Raised when the owned task or submission cannot be found."""


class EvaluationConflictError(EvaluationExecutionError):
    """Raised when the task window or state makes the action non-actionable."""


class EvaluationValidationError(EvaluationExecutionError):
    """Raised when evaluator answers are structurally invalid."""


@dataclass(slots=True)
class _QuestionDefinition:
    question_id: int
    criterion_title: str | None
    type: str
    prompt: str
    placeholder: str | None
    is_required: bool
    order_index: int


def _display_name(user: User) -> str:
    return ' '.join(part for part in [user.first_name, user.last_name] if part).strip()


def _normalize_role(role: IntendedEvaluator | str) -> IntendedEvaluator:
    try:
        normalized = IntendedEvaluator(role)
    except ValueError as exc:
        raise EvaluationAccessDeniedError('Unsupported evaluator role.') from exc
    if normalized not in {IntendedEvaluator.STUDENT, IntendedEvaluator.DEPARTMENT_HEAD}:
        raise EvaluationAccessDeniedError('Unsupported evaluator role.')
    return normalized


def _role_subject_offering_required(role: IntendedEvaluator) -> bool:
    return role is IntendedEvaluator.STUDENT


def _likert_bounds(likert_scale: str) -> tuple[int, int]:
    bounds = LIKERT_SCALE_LIMITS.get(likert_scale)
    if bounds is None:
        raise EvaluationValidationError(f'Unsupported likert scale: {likert_scale}.')
    return bounds


def _coerce_execution_started_at(
    current_value: datetime | None,
    *,
    incoming_value: datetime | None,
    fallback_value: datetime,
    allow_fallback: bool = True,
) -> datetime | None:
    normalized_current = normalize_optional_execution_datetime(current_value)
    if normalized_current is not None:
        return normalized_current
    if incoming_value is not None:
        return normalize_execution_datetime(incoming_value)
    if allow_fallback:
        return normalize_execution_datetime(fallback_value)
    return None


class EvaluationExecutionService(BaseEvaluationService):
    """Evaluator-owned pending, draft, submit, and history workflow service."""

    async def list_pending(
        self,
        *,
        university_id: int,
        evaluator_id: int,
        evaluator_role: IntendedEvaluator | str,
        page: int = 1,
        page_size: int = 20,
    ) -> EvaluationPendingListResult:
        role = _normalize_role(evaluator_role)
        tasks = await self._list_owned_tasks(
            university_id=university_id,
            evaluator_id=evaluator_id,
            evaluator_role=role,
        )
        faculty_map = await self._load_faculty_contexts({task.faculty_id for task in tasks})
        subject_map = await self._load_subject_contexts(
            {task.subject_id for task in tasks if task.subject_id is not None}
        )
        offering_map = self._build_subject_offering_contexts(tasks)
        items = [
            self._build_pending_list_item(
                task=task,
                faculty_map=faculty_map,
                subject_map=subject_map,
                offering_map=offering_map,
            )
            for task in tasks
        ]
        return EvaluationPendingListResult(
            items=self._paginate_items(items, page=page, page_size=page_size),
            pagination=self._build_pagination(
                total_items=len(items),
                page=page,
                page_size=page_size,
            ),
        )

    async def get_overview(
        self,
        *,
        university_id: int,
        evaluator_role: IntendedEvaluator | str,
    ) -> EvaluationExecutionOverviewResult:
        role = _normalize_role(evaluator_role)
        current_time = now()
        periods = await self._list_role_periods(
            university_id=university_id,
            evaluator_role=role,
        )

        active_periods = sorted(
            (
                self._build_overview_period(period)
                for period in periods
                if self._is_period_active_now(period, current_time=current_time)
            ),
            key=lambda item: (item.end_at, item.period_id),
        )

        recently_ended_candidates = [
            self._build_overview_period(period)
            for period in periods
            if self._is_period_recently_ended(period, current_time=current_time)
        ]
        recently_ended_candidates.sort(
            key=lambda item: (item.end_at, item.period_id),
            reverse=True,
        )

        upcoming_periods = sorted(
            (
                self._build_overview_period(period)
                for period in periods
                if self._is_period_upcoming(period, current_time=current_time)
            ),
            key=lambda item: (item.start_at, item.period_id),
        )[:3]

        return EvaluationExecutionOverviewResult(
            role=role,
            active_periods=active_periods,
            recently_ended_period=(
                recently_ended_candidates[0] if recently_ended_candidates else None
            ),
            upcoming_periods=upcoming_periods,
        )

    async def get_pending_detail(
        self,
        *,
        university_id: int,
        evaluator_id: int,
        evaluator_role: IntendedEvaluator | str,
        evaluation_id: int,
    ) -> EvaluationPendingDetail:
        role = _normalize_role(evaluator_role)
        task = await self._get_owned_task(
            university_id=university_id,
            evaluator_id=evaluator_id,
            evaluator_role=role,
            evaluation_id=evaluation_id,
        )
        faculty_map = await self._load_faculty_contexts({task.faculty_id})
        subject_map = await self._load_subject_contexts(
            {task.subject_id} if task.subject_id is not None else set()
        )
        offering_map = self._build_subject_offering_contexts([task])
        return EvaluationPendingDetail(
            **self._build_pending_list_item(
                task=task,
                faculty_map=faculty_map,
                subject_map=subject_map,
                offering_map=offering_map,
            ).model_dump(),
            template=self._build_template_snapshot(task=task),
            draft=self._build_draft_state(task.draft),
            can_submit=self._can_submit(task),
        )

    async def save_draft(
        self,
        *,
        university_id: int,
        evaluator_id: int,
        evaluator_role: IntendedEvaluator | str,
        evaluation_id: int,
        payload: EvaluationDraftUpsertRequest,
    ) -> EvaluationDraftState:
        role = _normalize_role(evaluator_role)
        task = await self._get_owned_task(
            university_id=university_id,
            evaluator_id=evaluator_id,
            evaluator_role=role,
            evaluation_id=evaluation_id,
            for_update=True,
        )
        self._ensure_task_integrity(task, role)
        self._ensure_actionable(task)

        normalized_responses = self._normalize_responses(
            task=task,
            responses=payload.responses,
            require_complete=False,
            validate_text_bounds=False,
        )
        saved_at = normalize_execution_datetime(now())
        progress_pct = self._derive_progress_pct(task=task, responses=normalized_responses)

        if task.status is TaskStatus.PENDING:
            task.status = TaskStatus.STARTED
        task.started_at = _coerce_execution_started_at(
            task.started_at,
            incoming_value=payload.started_at,
            fallback_value=saved_at,
            allow_fallback=True,
        )

        draft = task.draft
        if draft is None:
            draft = EvaluationTaskDraft(
                task_id=task.id,
                evaluator_id=task.evaluator_id,
                evaluator_role=task.evaluator_role,
                faculty_id=task.faculty_id,
                subject_id=task.subject_id,
                subject_offering_id=task.subject_offering_id,
                draft_payload={},
                progress_pct=progress_pct,
                started_at=normalize_optional_execution_datetime(task.started_at),
                last_saved_at=saved_at,
            )
            self.session.add(draft)
            task.draft = draft

        draft.draft_payload = self._build_draft_payload(responses=normalized_responses)
        draft.progress_pct = progress_pct
        draft.started_at = normalize_optional_execution_datetime(task.started_at)
        draft.last_saved_at = saved_at
        await self.session.flush()

        return self._build_draft_state(draft)

    async def discard_draft(
        self,
        *,
        university_id: int,
        evaluator_id: int,
        evaluator_role: IntendedEvaluator | str,
        evaluation_id: int,
    ) -> EvaluationDraftDiscardResult:
        role = _normalize_role(evaluator_role)
        task = await self._get_owned_task(
            university_id=university_id,
            evaluator_id=evaluator_id,
            evaluator_role=role,
            evaluation_id=evaluation_id,
            for_update=True,
        )
        self._ensure_task_integrity(task, role)

        discarded = task.draft is not None
        if task.draft is not None:
            await self.session.delete(task.draft)
            task.draft = None
            await self.session.flush()

        return EvaluationDraftDiscardResult(task_id=task.id, discarded=discarded)

    async def submit(
        self,
        *,
        university_id: int,
        evaluator_id: int,
        evaluator_role: IntendedEvaluator | str,
        evaluation_id: int,
        payload: EvaluationSubmitRequest,
    ) -> EvaluationSubmitResult:
        role = _normalize_role(evaluator_role)
        task = await self._get_owned_task(
            university_id=university_id,
            evaluator_id=evaluator_id,
            evaluator_role=role,
            evaluation_id=evaluation_id,
            for_update=True,
        )
        self._ensure_task_integrity(task, role)
        self._ensure_actionable(task)
        if task.submission is not None or task.status is TaskStatus.SUBMITTED:
            raise EvaluationConflictError('This evaluation has already been submitted.')

        normalized_responses = self._normalize_responses(
            task=task,
            responses=payload.responses,
            require_complete=True,
            validate_text_bounds=True,
        )
        submitted_at = normalize_execution_datetime(now())
        task.started_at = _coerce_execution_started_at(
            task.started_at,
            incoming_value=payload.started_at,
            fallback_value=submitted_at,
            allow_fallback=False,
        )
        template_snapshot = self._build_template_snapshot(task=task)
        validation_service = SubmissionValidationService(
            session=self.session,
            settings=self.settings,
        )
        validation_artifacts = await validation_service.evaluate_submission(
            task=task,
            template=template_snapshot,
            responses=normalized_responses,
            started_at=task.started_at,
            submitted_at=submitted_at,
        )

        if validation_artifacts.summary.outcome == 'block':
            await self._persist_validation_state_on_draft(
                task=task,
                responses=normalized_responses,
                validation=validation_artifacts.summary,
            )
            return EvaluationSubmitBlockResult(
                outcome='block',
                evaluation_id=task.id,
                confirmation_required=False,
                validation=validation_artifacts.summary,
            )

        if validation_artifacts.summary.outcome == 'warn' and not self._warning_codes_match(
            payload.acknowledged_warning_codes,
            validation_artifacts.summary,
        ):
            await self._persist_validation_state_on_draft(
                task=task,
                responses=normalized_responses,
                validation=validation_artifacts.summary,
            )
            return EvaluationSubmitWarnResult(
                outcome='warn',
                evaluation_id=task.id,
                confirmation_required=True,
                validation=validation_artifacts.summary,
            )

        submission = EvaluationSubmission(
            task_id=task.id,
            template_version_id=task.template_version_id,
            period_id=task.period_id,
            evaluator_id=task.evaluator_id,
            evaluator_role=task.evaluator_role,
            faculty_id=task.faculty_id,
            subject_id=task.subject_id,
            subject_offering_id=task.subject_offering_id,
            overall_score=self._calculate_overall_score(normalized_responses),
            nudges_triggered=validation_artifacts.legacy_nudges,
            validation_summary=validation_artifacts.summary.model_dump(mode='json'),
            submitted_at=submitted_at,
        )
        question_definitions = self._question_definitions_from_snapshot(template_snapshot)
        for response in normalized_responses:
            question = question_definitions[response.question_id]
            submission.items.append(
                EvaluationSubmissionItem(
                    template_question_id=response.question_id,
                    question_prompt=question.prompt,
                    criterion_title=question.criterion_title,
                    response_type=QuestionType(question.type),
                    likert_value=response.likert_value,
                    text_value=response.text_value,
                    validation_metadata=validation_artifacts.question_metadata.get(
                        response.question_id
                    ),
                )
            )

        self.session.add(submission)
        task.status = TaskStatus.SUBMITTED
        task.submitted_at = submitted_at
        if task.draft is not None:
            await self.session.delete(task.draft)
            task.draft = None

        await self.session.flush()
        return EvaluationSubmittedResult(
            outcome='submitted',
            submission_id=submission.id,
            evaluation_id=task.id,
            submitted_at=submitted_at,
            status='submitted',
            validation=validation_artifacts.summary,
        )

    async def list_history(
        self,
        *,
        university_id: int,
        evaluator_id: int,
        evaluator_role: IntendedEvaluator | str,
        page: int = 1,
        page_size: int = 20,
    ) -> EvaluationHistoryListResult:
        role = _normalize_role(evaluator_role)
        submissions = await self._list_owned_submissions(
            university_id=university_id,
            evaluator_id=evaluator_id,
            evaluator_role=role,
        )
        tasks = [self._submission_task(submission) for submission in submissions]
        faculty_map = await self._load_faculty_contexts({task.faculty_id for task in tasks})
        subject_map = await self._load_subject_contexts(
            {task.subject_id for task in tasks if task.subject_id is not None}
        )
        offering_map = self._build_subject_offering_contexts(tasks)
        items = [
            self._build_history_list_item(
                submission=row,
                faculty_map=faculty_map,
                subject_map=subject_map,
                offering_map=offering_map,
            )
            for row in submissions
        ]
        return EvaluationHistoryListResult(
            items=self._paginate_items(items, page=page, page_size=page_size),
            pagination=self._build_pagination(
                total_items=len(items),
                page=page,
                page_size=page_size,
            ),
        )

    async def get_history_detail(
        self,
        *,
        university_id: int,
        evaluator_id: int,
        evaluator_role: IntendedEvaluator | str,
        submission_id: int,
    ) -> EvaluationHistoryDetail:
        role = _normalize_role(evaluator_role)
        submission = await self._get_owned_submission(
            university_id=university_id,
            evaluator_id=evaluator_id,
            evaluator_role=role,
            submission_id=submission_id,
        )
        task = self._submission_task(submission)
        faculty_map = await self._load_faculty_contexts({task.faculty_id})
        subject_map = await self._load_subject_contexts(
            {task.subject_id} if task.subject_id is not None else set()
        )
        offering_map = self._build_subject_offering_contexts([task])
        return EvaluationHistoryDetail(
            **self._build_history_list_item(
                submission=submission,
                faculty_map=faculty_map,
                subject_map=subject_map,
                offering_map=offering_map,
            ).model_dump(),
            template=self._build_template_snapshot(
                task=submission.task,
                template_version_id=submission.template_version_id,
            ),
            items_detail=[
                EvaluationSubmissionItemRead(
                    question_id=item.template_question_id,
                    question_prompt=item.question_prompt,
                    criterion_title=item.criterion_title,
                    response_type=item.response_type.value,
                    likert_value=item.likert_value,
                    text_value=item.text_value,
                )
                for item in submission.items
            ],
        )

    async def _list_owned_tasks(
        self,
        *,
        university_id: int,
        evaluator_id: int,
        evaluator_role: IntendedEvaluator,
    ) -> list[EvaluationTask]:
        current_time = now()
        stmt = (
            select(EvaluationTask)
            .join(EvaluationPeriod, EvaluationPeriod.id == EvaluationTask.period_id)
            .where(
                EvaluationPeriod.university_id == university_id,
                EvaluationPeriod.state == PeriodState.ACTIVE,
                EvaluationTask.evaluator_id == evaluator_id,
                EvaluationTask.evaluator_role == evaluator_role,
                EvaluationTask.status.in_((TaskStatus.PENDING, TaskStatus.STARTED)),
            )
            .order_by(EvaluationTask.due_at, EvaluationTask.id)
            .options(*self._task_load_options())
        )
        tasks = list((await self.session.execute(stmt)).scalars().all())
        return [
            task for task in tasks if self._is_task_actionable_now(task, current_time=current_time)
        ]

    async def _list_role_periods(
        self,
        *,
        university_id: int,
        evaluator_role: IntendedEvaluator,
    ) -> list[EvaluationPeriod]:
        stmt = (
            select(EvaluationPeriod)
            .join(
                EvaluationPeriodTemplate,
                EvaluationPeriodTemplate.period_id == EvaluationPeriod.id,
            )
            .where(
                EvaluationPeriod.university_id == university_id,
                EvaluationPeriodTemplate.evaluator_role == evaluator_role,
                EvaluationPeriod.state != PeriodState.ARCHIVED,
            )
            .order_by(EvaluationPeriod.start_at, EvaluationPeriod.id)
            .options(*self._period_load_options())
        )
        return list((await self.session.execute(stmt)).unique().scalars().all())

    async def _get_owned_task(
        self,
        *,
        university_id: int,
        evaluator_id: int,
        evaluator_role: IntendedEvaluator,
        evaluation_id: int,
        for_update: bool = False,
    ) -> EvaluationTask:
        stmt = (
            select(EvaluationTask)
            .join(EvaluationPeriod, EvaluationPeriod.id == EvaluationTask.period_id)
            .where(
                EvaluationPeriod.university_id == university_id,
                EvaluationTask.id == evaluation_id,
                EvaluationTask.evaluator_id == evaluator_id,
                EvaluationTask.evaluator_role == evaluator_role,
            )
            .options(*self._task_load_options())
        )
        if for_update:
            stmt = stmt.with_for_update()
        task = (await self.session.execute(stmt)).scalar_one_or_none()
        if task is None:
            raise EvaluationNotFoundError('Evaluation task not found.')
        return task

    async def _list_owned_submissions(
        self,
        *,
        university_id: int,
        evaluator_id: int,
        evaluator_role: IntendedEvaluator,
    ) -> list[EvaluationSubmission]:
        stmt = (
            select(EvaluationSubmission)
            .join(EvaluationTask, EvaluationTask.id == EvaluationSubmission.task_id)
            .join(EvaluationPeriod, EvaluationPeriod.id == EvaluationTask.period_id)
            .where(
                EvaluationPeriod.university_id == university_id,
                EvaluationTask.evaluator_id == evaluator_id,
                EvaluationTask.evaluator_role == evaluator_role,
            )
            .order_by(EvaluationSubmission.submitted_at.desc(), EvaluationSubmission.id.desc())
            .options(*self._submission_load_options())
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def _get_owned_submission(
        self,
        *,
        university_id: int,
        evaluator_id: int,
        evaluator_role: IntendedEvaluator,
        submission_id: int,
    ) -> EvaluationSubmission:
        stmt = (
            select(EvaluationSubmission)
            .join(EvaluationTask, EvaluationTask.id == EvaluationSubmission.task_id)
            .join(EvaluationPeriod, EvaluationPeriod.id == EvaluationTask.period_id)
            .where(
                EvaluationPeriod.university_id == university_id,
                EvaluationSubmission.id == submission_id,
                EvaluationTask.evaluator_id == evaluator_id,
                EvaluationTask.evaluator_role == evaluator_role,
            )
            .options(*self._submission_load_options())
        )
        submission = (await self.session.execute(stmt)).scalar_one_or_none()
        if submission is None:
            raise EvaluationNotFoundError('Evaluation submission not found.')
        return submission

    def _task_load_options(self) -> tuple[Any, ...]:
        return (
            selectinload(EvaluationTask.period)
            .selectinload(EvaluationPeriod.term)
            .selectinload(SchoolTerm.school_year),
            selectinload(EvaluationTask.period).selectinload(EvaluationPeriod.modality),
            selectinload(EvaluationTask.template_version),
            selectinload(EvaluationTask.subject_offering).selectinload(SubjectOffering.subject),
            selectinload(EvaluationTask.draft),
            selectinload(EvaluationTask.submission),
        )

    def _period_load_options(self) -> tuple[Any, ...]:
        return (
            selectinload(EvaluationPeriod.term).selectinload(SchoolTerm.school_year),
            selectinload(EvaluationPeriod.modality),
        )

    def _submission_load_options(self) -> tuple[Any, ...]:
        return (
            selectinload(EvaluationSubmission.period)
            .selectinload(EvaluationPeriod.term)
            .selectinload(SchoolTerm.school_year),
            selectinload(EvaluationSubmission.period).selectinload(EvaluationPeriod.modality),
            selectinload(EvaluationSubmission.task)
            .selectinload(EvaluationTask.subject_offering)
            .selectinload(SubjectOffering.subject),
            selectinload(EvaluationSubmission.items),
            selectinload(EvaluationSubmission.task).selectinload(EvaluationTask.template_version),
            selectinload(EvaluationSubmission.subject_offering).selectinload(
                SubjectOffering.subject
            ),
        )

    async def _load_faculty_contexts(
        self,
        faculty_ids: set[int],
    ) -> dict[int, EvaluationFacultyContext]:
        if not faculty_ids:
            return {}
        stmt = (
            select(User, Department)
            .outerjoin(Department, Department.id == User.department_id)
            .where(User.id.in_(faculty_ids))
            .order_by(User.id)
        )
        rows = (await self.session.execute(stmt)).all()
        return {
            int(user.id): EvaluationFacultyContext(
                id=int(user.id),
                display_name=_display_name(user),
                department_id=int(department.id) if department is not None else None,
                department_name=department.name if department is not None else None,
            )
            for user, department in rows
        }

    async def _load_subject_contexts(
        self,
        subject_ids: set[int],
    ) -> dict[int, EvaluationSubjectContext]:
        if not subject_ids:
            return {}
        stmt = select(Subject).where(Subject.id.in_(subject_ids)).order_by(Subject.id)
        rows = (await self.session.execute(stmt)).scalars().all()
        return {
            int(subject.id): EvaluationSubjectContext(
                id=int(subject.id),
                subject_name_abbreviated=subject.subject_name_abbreviated,
                subject_full_name=subject.subject_full_name,
            )
            for subject in rows
        }

    def _build_subject_offering_contexts(
        self,
        rows: list[EvaluationTask] | list[EvaluationSubmission],
    ) -> dict[int, EvaluationSubjectOfferingContext]:
        offering_map: dict[int, EvaluationSubjectOfferingContext] = {}
        for row in rows:
            offering = row.subject_offering
            if offering is None or offering.id is None:
                continue
            offering_map[int(offering.id)] = EvaluationSubjectOfferingContext(
                id=int(offering.id),
                edp_code=offering.edp_code,
                subject_type=offering.subject_type.value if offering.subject_type else None,
                start_time=offering.start_time,
                end_time=offering.end_time,
                days=offering.days,
                room=offering.room,
            )
        return offering_map

    def _build_pending_list_item(
        self,
        *,
        task: EvaluationTask,
        faculty_map: dict[int, EvaluationFacultyContext],
        subject_map: dict[int, EvaluationSubjectContext],
        offering_map: dict[int, EvaluationSubjectOfferingContext],
    ) -> EvaluationPendingListItem:
        draft_saved_at = (
            normalize_optional_execution_datetime(task.draft.last_saved_at)
            if task.draft is not None
            else None
        )
        progress_pct = task.draft.progress_pct if task.draft is not None else 0
        return EvaluationPendingListItem(
            evaluation_id=task.id,
            role=task.evaluator_role,
            status=task.status,
            faculty=faculty_map[task.faculty_id],
            period=self._build_period_context(task.period, task.due_at),
            subject=subject_map.get(task.subject_id) if task.subject_id is not None else None,
            subject_offering=(
                offering_map.get(task.subject_offering_id)
                if task.subject_offering_id is not None
                else None
            ),
            progress_pct=progress_pct,
            draft_saved_at=draft_saved_at,
        )

    def _build_history_list_item(
        self,
        *,
        submission: EvaluationSubmission,
        faculty_map: dict[int, EvaluationFacultyContext],
        subject_map: dict[int, EvaluationSubjectContext],
        offering_map: dict[int, EvaluationSubjectOfferingContext],
    ) -> EvaluationHistoryListItem:
        task = self._submission_task(submission)
        return EvaluationHistoryListItem(
            submission_id=submission.id,
            evaluation_id=task.id,
            role=submission.evaluator_role,
            faculty=faculty_map[task.faculty_id],
            period=self._build_period_context(
                submission.period,
                task.due_at,
            ),
            subject=(subject_map.get(task.subject_id) if task.subject_id is not None else None),
            subject_offering=(
                offering_map.get(task.subject_offering_id)
                if task.subject_offering_id is not None
                else None
            ),
            submitted_at=normalize_execution_datetime(submission.submitted_at),
        )

    def _build_period_context(
        self,
        period: EvaluationPeriod,
        due_at,
    ) -> EvaluationPeriodContext:
        school_year = period.term.school_year if period.term is not None else None
        school_year_label = None
        if school_year is not None:
            school_year_label = f'AY {school_year.year_start} - {school_year.year_end}'
        modality_label = None
        if period.modality is not None:
            modality_label = (
                period.modality.name.value
                if hasattr(period.modality.name, 'value')
                else str(period.modality.name)
            )
        return EvaluationPeriodContext(
            id=period.id,
            term_id=period.term_id,
            semester=period.term.semester.value if period.term is not None else 'Unknown',
            school_year_label=school_year_label,
            modality_id=period.modality_id,
            modality_label=modality_label,
            assessment_period=period.assessment_period,
            start_at=normalize_assignment_record_datetime(period.start_at),
            end_at=normalize_assignment_record_datetime(period.end_at),
            due_at=normalize_assignment_record_datetime(due_at),
        )

    def _build_overview_period(self, period: EvaluationPeriod) -> EvaluationOverviewPeriod:
        school_year = period.term.school_year if period.term is not None else None
        school_year_label = None
        if school_year is not None:
            school_year_label = f'AY {school_year.year_start} - {school_year.year_end}'

        modality_label = None
        if period.modality is not None:
            modality_label = (
                period.modality.name.value
                if hasattr(period.modality.name, 'value')
                else str(period.modality.name)
            )

        template_mode = (
            period.template_mode.value
            if hasattr(period.template_mode, 'value')
            else str(period.template_mode)
        )
        state = period.state.value if hasattr(period.state, 'value') else str(period.state)

        return EvaluationOverviewPeriod(
            period_id=period.id,
            school_year_label=school_year_label,
            semester=period.term.semester.value if period.term is not None else 'Unknown',
            assessment_period=period.assessment_period,
            modality_label=modality_label,
            template_mode=template_mode,
            start_at=normalize_assignment_record_datetime(period.start_at),
            end_at=normalize_assignment_record_datetime(period.end_at),
            state=state,
        )

    def _build_template_snapshot(
        self,
        *,
        task: EvaluationTask,
        template_version_id: int | None = None,
    ) -> EvaluationTemplateSnapshot:
        payload = task.template_version.payload if task.template_version is not None else {}
        criteria_by_id = {
            int(item['id']): item.get('title')
            for item in payload.get('criteria', [])
            if item.get('id') is not None
        }
        questions = [
            EvaluationQuestionSnapshot(
                id=int(question['id']),
                criterion_id=(
                    int(question['criterion_id'])
                    if question.get('criterion_id') is not None
                    else None
                ),
                criterion_title=(
                    criteria_by_id.get(int(question['criterion_id']))
                    if question.get('criterion_id') is not None
                    else None
                ),
                type=question['type'],
                prompt=question['prompt'],
                placeholder=question.get('placeholder'),
                is_required=bool(question.get('is_required', True)),
                order_index=int(question['order_index']),
            )
            for question in payload.get('questions', [])
        ]
        return EvaluationTemplateSnapshot(
            template_id=task.template_id,
            template_version_id=template_version_id or task.template_version_id,
            template_name=str(payload.get('name') or ''),
            intended_evaluator=str(payload.get('intended_evaluator') or task.evaluator_role.value),
            likert_scale=str(payload.get('likert_scale') or '5_point'),
            questions=questions,
        )

    def _build_draft_state(self, draft: EvaluationTaskDraft | None) -> EvaluationDraftState | None:
        if draft is None:
            return None
        raw_responses = draft.draft_payload.get('responses', []) if draft.draft_payload else []
        responses = [EvaluationDraftResponseInput(**response) for response in raw_responses]
        return EvaluationDraftState(
            task_id=draft.task_id,
            responses=responses,
            progress_pct=draft.progress_pct,
            started_at=normalize_optional_execution_datetime(draft.started_at),
            draft_saved_at=normalize_execution_datetime(draft.last_saved_at),
        )

    def _can_submit(self, task: EvaluationTask) -> bool:
        try:
            self._ensure_task_integrity(task, task.evaluator_role)
            self._ensure_actionable(task)
        except EvaluationExecutionError:
            return False
        return True

    def _submission_task(self, submission: EvaluationSubmission) -> EvaluationTask:
        if submission.task is None:
            raise EvaluationConflictError('Evaluation submission is missing its parent task.')
        return submission.task

    def _ensure_task_integrity(
        self,
        task: EvaluationTask,
        evaluator_role: IntendedEvaluator,
    ) -> None:
        requires_offering = _role_subject_offering_required(evaluator_role)
        if requires_offering and task.subject_offering_id is None:
            raise EvaluationConflictError(
                'Student evaluation tasks must be tied to a subject offering.'
            )
        if not requires_offering and task.subject_offering_id is not None:
            raise EvaluationConflictError(
                'Department-head evaluation tasks must remain faculty scoped.'
            )
        expected_identity_key = (
            f'subject_offering:{task.subject_offering_id}'
            if requires_offering
            else f'faculty:{task.faculty_id}'
        )
        if task.identity_key != expected_identity_key:
            raise EvaluationConflictError('Evaluation task identity is inconsistent.')

    def _ensure_actionable(self, task: EvaluationTask) -> None:
        current_time = now()
        period_start = normalize_assignment_record_datetime(task.period.start_at)
        period_end = normalize_assignment_record_datetime(task.period.end_at)
        due_at = normalize_assignment_record_datetime(task.due_at)
        if task.status is TaskStatus.SUBMITTED:
            raise EvaluationConflictError('This evaluation has already been submitted.')
        if task.status is TaskStatus.EXPIRED:
            raise EvaluationConflictError('This evaluation is no longer actionable.')
        if task.period.state.value != 'active':
            raise EvaluationConflictError('This evaluation period is not active.')
        if current_time < period_start or current_time > period_end:
            raise EvaluationConflictError('This evaluation window is closed.')
        if current_time > due_at:
            raise EvaluationConflictError('This evaluation is past due.')

    def _is_task_actionable_now(
        self,
        task: EvaluationTask,
        *,
        current_time,
    ) -> bool:
        period_start = normalize_assignment_record_datetime(task.period.start_at)
        period_end = normalize_assignment_record_datetime(task.period.end_at)
        due_at = normalize_assignment_record_datetime(task.due_at)
        return (
            task.status in {TaskStatus.PENDING, TaskStatus.STARTED}
            and task.period.state is PeriodState.ACTIVE
            and period_start <= current_time <= period_end
            and current_time <= due_at
        )

    def _is_period_active_now(
        self,
        period: EvaluationPeriod,
        *,
        current_time,
    ) -> bool:
        period_start = normalize_assignment_record_datetime(period.start_at)
        period_end = normalize_assignment_record_datetime(period.end_at)
        return period.state is PeriodState.ACTIVE and period_start <= current_time <= period_end

    def _is_period_recently_ended(
        self,
        period: EvaluationPeriod,
        *,
        current_time,
    ) -> bool:
        period_end = normalize_assignment_record_datetime(period.end_at)
        return (
            period.state is not PeriodState.ARCHIVED
            and period_end < current_time
            and current_time - period_end <= timedelta(days=RECENTLY_ENDED_WINDOW_DAYS)
        )

    def _is_period_upcoming(
        self,
        period: EvaluationPeriod,
        *,
        current_time,
    ) -> bool:
        period_start = normalize_assignment_record_datetime(period.start_at)
        return period.state is PeriodState.SCHEDULED and period_start > current_time

    def _question_definitions(self, task: EvaluationTask) -> dict[int, _QuestionDefinition]:
        snapshot = self._build_template_snapshot(task=task)
        return self._question_definitions_from_snapshot(snapshot)

    def _question_definitions_from_snapshot(
        self,
        snapshot: EvaluationTemplateSnapshot,
    ) -> dict[int, _QuestionDefinition]:
        return {
            question.id: _QuestionDefinition(
                question_id=question.id,
                criterion_title=question.criterion_title,
                type=question.type,
                prompt=question.prompt,
                placeholder=question.placeholder,
                is_required=question.is_required,
                order_index=question.order_index,
            )
            for question in snapshot.questions
        }

    def _normalize_responses(
        self,
        *,
        task: EvaluationTask,
        responses: list[EvaluationDraftResponseInput],
        require_complete: bool,
        validate_text_bounds: bool,
    ) -> list[EvaluationDraftResponseInput]:
        definitions = self._question_definitions(task)
        if not definitions:
            raise EvaluationValidationError('Evaluation template has no questions.')

        normalized_by_question: dict[int, EvaluationDraftResponseInput] = {}
        for response in responses:
            if response.question_id in normalized_by_question:
                raise EvaluationValidationError(
                    f'Duplicate response for question {response.question_id}.'
                )
            definition = definitions.get(response.question_id)
            if definition is None:
                raise EvaluationValidationError(
                    f'Question {response.question_id} is not part of this evaluation.'
                )
            normalized_by_question[response.question_id] = self._normalize_single_response(
                response=response,
                definition=definition,
                task=task,
                require_value=require_complete and definition.is_required,
                validate_text_bounds=validate_text_bounds,
            )

        if require_complete:
            missing_required = [
                question.question_id
                for question in definitions.values()
                if question.is_required and question.question_id not in normalized_by_question
            ]
            if missing_required:
                raise EvaluationValidationError(
                    f'Missing required responses for questions: {missing_required}.'
                )

        return [
            normalized_by_question[question_id]
            for question_id in sorted(
                normalized_by_question,
                key=lambda question_id: definitions[question_id].order_index,
            )
        ]

    def _normalize_single_response(
        self,
        *,
        response: EvaluationDraftResponseInput,
        definition: _QuestionDefinition,
        task: EvaluationTask,
        require_value: bool,
        validate_text_bounds: bool,
    ) -> EvaluationDraftResponseInput:
        if definition.type == QuestionType.LIKERT.value:
            if response.text_value not in (None, ''):
                raise EvaluationValidationError(
                    f'Likert question {response.question_id} cannot store text content.'
                )
            if response.likert_value is None:
                if require_value:
                    raise EvaluationValidationError(
                        f'Question {response.question_id} requires a likert value.'
                    )
                return EvaluationDraftResponseInput(
                    question_id=response.question_id, likert_value=None
                )
            min_value, max_value = _likert_bounds(
                self._build_template_snapshot(task=task).likert_scale
            )
            if response.likert_value < min_value or response.likert_value > max_value:
                raise EvaluationValidationError(
                    f'Likert response for question {response.question_id} must be between '
                    f'{min_value} and {max_value}.'
                )
            return EvaluationDraftResponseInput(
                question_id=response.question_id,
                likert_value=int(response.likert_value),
            )

        if response.likert_value is not None:
            raise EvaluationValidationError(
                f'Open-ended question {response.question_id} cannot store a likert value.'
            )
        text_value = (response.text_value or '').strip()
        if not text_value:
            if require_value:
                raise EvaluationValidationError(
                    f'Question {response.question_id} requires a text response.'
                )
            return EvaluationDraftResponseInput(question_id=response.question_id, text_value=None)
        if validate_text_bounds and (
            len(text_value) < OPEN_ENDED_MIN_LENGTH or len(text_value) > OPEN_ENDED_MAX_LENGTH
        ):
            raise EvaluationValidationError(
                f'Open-ended response for question {response.question_id} must be between '
                f'{OPEN_ENDED_MIN_LENGTH} and {OPEN_ENDED_MAX_LENGTH} characters.'
            )
        return EvaluationDraftResponseInput(
            question_id=response.question_id,
            text_value=text_value,
        )

    def _build_draft_payload(
        self,
        *,
        responses: list[EvaluationDraftResponseInput],
        validation: EvaluationValidationSummary | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            'responses': [response.model_dump() for response in responses],
        }
        if validation is not None:
            payload['validation_state'] = validation.model_dump(mode='json')
            payload['last_validated_at'] = validation.validated_at.isoformat()
        return payload

    async def _persist_validation_state_on_draft(
        self,
        *,
        task: EvaluationTask,
        responses: list[EvaluationDraftResponseInput],
        validation: EvaluationValidationSummary,
    ) -> None:
        progress_pct = self._derive_progress_pct(task=task, responses=responses)
        if task.status is TaskStatus.PENDING:
            task.status = TaskStatus.STARTED

        draft = task.draft
        if draft is None:
            draft = EvaluationTaskDraft(
                task_id=task.id,
                evaluator_id=task.evaluator_id,
                evaluator_role=task.evaluator_role,
                faculty_id=task.faculty_id,
                subject_id=task.subject_id,
                subject_offering_id=task.subject_offering_id,
                draft_payload={},
                progress_pct=progress_pct,
                started_at=normalize_optional_execution_datetime(task.started_at),
                last_saved_at=validation.validated_at,
            )
            self.session.add(draft)
            task.draft = draft

        draft.draft_payload = self._build_draft_payload(
            responses=responses,
            validation=validation,
        )
        draft.progress_pct = progress_pct
        draft.started_at = normalize_optional_execution_datetime(task.started_at)
        draft.last_saved_at = validation.validated_at
        await self.session.flush()

    def _warning_codes_match(
        self,
        provided_codes: list[str] | None,
        validation: EvaluationValidationSummary,
    ) -> bool:
        if validation.outcome != 'warn':
            return True
        expected_codes = acknowledged_warning_codes(validation)
        received_codes = sorted(set(provided_codes or []))
        return expected_codes == received_codes

    def _derive_progress_pct(
        self,
        *,
        task: EvaluationTask,
        responses: list[EvaluationDraftResponseInput],
    ) -> int:
        total_questions = len(self._question_definitions(task))
        if total_questions <= 0:
            return 0
        answered_count = 0
        for response in responses:
            if response.likert_value is not None:
                answered_count += 1
            elif response.text_value:
                answered_count += 1
        return round((answered_count / total_questions) * 100)

    def _calculate_overall_score(
        self,
        responses: list[EvaluationDraftResponseInput],
    ) -> float | None:
        likert_values = [response.likert_value for response in responses if response.likert_value]
        if not likert_values:
            return None
        return round(sum(likert_values) / len(likert_values), 2)

    def _build_pagination(
        self,
        *,
        total_items: int,
        page: int,
        page_size: int,
    ) -> EvaluationPagination:
        total_pages = math.ceil(total_items / page_size) if total_items > 0 else 0
        return EvaluationPagination(
            page=page,
            page_size=page_size,
            total_items=total_items,
            total_pages=total_pages,
        )

    def _paginate_items(
        self,
        items: list[EvaluationPendingListItem] | list[EvaluationHistoryListItem],
        *,
        page: int,
        page_size: int,
    ) -> list[EvaluationPendingListItem] | list[EvaluationHistoryListItem]:
        start = (page - 1) * page_size
        end = start + page_size
        return items[start:end]


__all__ = [
    'EvaluationAccessDeniedError',
    'EvaluationConflictError',
    'EvaluationExecutionError',
    'EvaluationExecutionService',
    'EvaluationNotFoundError',
    'EvaluationValidationError',
    'OPEN_ENDED_MAX_LENGTH',
    'OPEN_ENDED_MIN_LENGTH',
]
