from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select

from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationTask,
    IntendedEvaluator,
)
from app.services.evaluations.assignments import normalize_assignment_record_datetime
from app.services.evaluations.base import BaseEvaluationService
from app.services.evaluations.eligibility import (
    AssignmentEligibilityResolution,
    AssignmentEligibilityResolver,
)


class AssignmentTaskMaterializationError(RuntimeError):
    """Raised when an assignment cannot materialize evaluator tasks safely."""


@dataclass(frozen=True, slots=True)
class AssignmentTaskMaterializationResult:
    created_student_task_count: int
    created_department_head_task_count: int
    created_task_ids: tuple[int, ...]

    @property
    def total_created_task_count(self) -> int:
        return self.created_student_task_count + self.created_department_head_task_count


class AssignmentTaskService(BaseEvaluationService):
    """Creates evaluator tasks when an assignment becomes active."""

    async def materialize_period_tasks(
        self,
        *,
        period: EvaluationPeriod,
        resolution: AssignmentEligibilityResolution | None = None,
    ) -> AssignmentTaskMaterializationResult:
        student_binding = None
        department_head_binding = None
        for binding in period.assignments:
            if binding.evaluator_role is IntendedEvaluator.STUDENT:
                student_binding = binding
            elif binding.evaluator_role is IntendedEvaluator.DEPARTMENT_HEAD:
                department_head_binding = binding

        if student_binding is None or department_head_binding is None:
            raise AssignmentTaskMaterializationError(
                'Active assignments must keep student and department-head template bindings.'
            )

        resolved = resolution
        if resolved is None:
            resolver = AssignmentEligibilityResolver(
                session=self.session,
                settings=self.settings,
            )
            resolved = await resolver.resolve_for_period(period)

        existing_rows = (
            await self.session.execute(
                select(
                    EvaluationTask.evaluator_role,
                    EvaluationTask.evaluator_id,
                    EvaluationTask.faculty_id,
                    EvaluationTask.identity_key,
                ).where(EvaluationTask.period_id == period.id)
            )
        ).all()

        existing_student_keys: set[tuple[int, int, str]] = set()
        existing_department_head_keys: set[tuple[int, int]] = set()
        for evaluator_role, evaluator_id, faculty_id, identity_key in existing_rows:
            if evaluator_role is IntendedEvaluator.DEPARTMENT_HEAD:
                existing_department_head_keys.add((int(evaluator_id), int(faculty_id)))
                continue
            if identity_key is None:
                continue
            existing_student_keys.add((int(evaluator_id), int(faculty_id), str(identity_key)))

        due_at = normalize_assignment_record_datetime(period.end_at)
        created_tasks: list[EvaluationTask] = []
        created_student_task_count = 0
        created_department_head_task_count = 0

        for match in resolved.student_matches:
            identity_key = f'subject_offering:{match.subject_offering_id}'
            student_key = (match.evaluator_id, match.faculty_id, identity_key)
            if student_key in existing_student_keys:
                continue
            task = EvaluationTask(
                period_id=period.id,
                template_id=student_binding.template_id,
                template_version_id=student_binding.template_version_id,
                evaluator_id=match.evaluator_id,
                evaluator_role=IntendedEvaluator.STUDENT,
                faculty_id=match.faculty_id,
                subject_id=match.subject_id,
                subject_offering_id=match.subject_offering_id,
                identity_key=identity_key,
                due_at=due_at,
            )
            self.session.add(task)
            created_tasks.append(task)
            existing_student_keys.add(student_key)
            created_student_task_count += 1

        for match in resolved.department_head_matches:
            department_head_key = (match.evaluator_id, match.faculty_id)
            if department_head_key in existing_department_head_keys:
                continue
            task = EvaluationTask(
                period_id=period.id,
                template_id=department_head_binding.template_id,
                template_version_id=department_head_binding.template_version_id,
                evaluator_id=match.evaluator_id,
                evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
                faculty_id=match.faculty_id,
                identity_key=f'faculty:{match.faculty_id}',
                subject_id=None,
                subject_offering_id=None,
                due_at=due_at,
            )
            self.session.add(task)
            created_tasks.append(task)
            existing_department_head_keys.add(department_head_key)
            created_department_head_task_count += 1

        if created_tasks:
            await self.session.flush()

        return AssignmentTaskMaterializationResult(
            created_student_task_count=created_student_task_count,
            created_department_head_task_count=created_department_head_task_count,
            created_task_ids=tuple(task.id for task in created_tasks if task.id is not None),
        )


__all__ = [
    'AssignmentTaskMaterializationError',
    'AssignmentTaskMaterializationResult',
    'AssignmentTaskService',
]
