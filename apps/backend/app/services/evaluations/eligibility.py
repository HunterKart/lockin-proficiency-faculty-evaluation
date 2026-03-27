from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import exists, select
from sqlalchemy.orm import aliased

from app.models.academic import Enrollment, SubjectOffering
from app.models.evaluations import EvaluationPeriod, IntendedEvaluator
from app.models.role import Role, RoleName
from app.models.user import User
from app.models.user_role import UserRole
from app.services.evaluations.base import BaseEvaluationService


def _role_exists_clause(*, user_id_column, role_name: RoleName):
    return exists(
        select(1)
        .select_from(UserRole)
        .join(Role, UserRole.role_id == Role.id)
        .where(
            UserRole.user_id == user_id_column,
            Role.name == role_name.value,
        )
    )


@dataclass(frozen=True, slots=True)
class EligibleRecipient:
    user_id: int
    evaluator_role: IntendedEvaluator
    email: str | None


@dataclass(frozen=True, slots=True)
class StudentEligibilityMatch:
    evaluator_id: int
    evaluator_email: str | None
    faculty_id: int
    subject_id: int
    subject_offering_id: int
    evaluator_role: IntendedEvaluator = IntendedEvaluator.STUDENT

    def recipient(self) -> EligibleRecipient:
        return EligibleRecipient(
            user_id=self.evaluator_id,
            evaluator_role=self.evaluator_role,
            email=self.evaluator_email,
        )


@dataclass(frozen=True, slots=True)
class DepartmentHeadEligibilityMatch:
    evaluator_id: int
    evaluator_email: str | None
    faculty_id: int
    department_id: int
    evaluator_role: IntendedEvaluator = IntendedEvaluator.DEPARTMENT_HEAD

    def recipient(self) -> EligibleRecipient:
        return EligibleRecipient(
            user_id=self.evaluator_id,
            evaluator_role=self.evaluator_role,
            email=self.evaluator_email,
        )


@dataclass(frozen=True, slots=True)
class AssignmentEligibilityResolution:
    student_matches: tuple[StudentEligibilityMatch, ...]
    department_head_matches: tuple[DepartmentHeadEligibilityMatch, ...]

    @property
    def recipients(self) -> tuple[EligibleRecipient, ...]:
        recipients: dict[tuple[int, IntendedEvaluator], EligibleRecipient] = {}
        for match in self.student_matches:
            recipient = match.recipient()
            recipients[(recipient.user_id, recipient.evaluator_role)] = recipient
        for match in self.department_head_matches:
            recipient = match.recipient()
            recipients[(recipient.user_id, recipient.evaluator_role)] = recipient
        return tuple(
            recipients[key]
            for key in sorted(
                recipients,
                key=lambda item: (item[1].value, item[0]),
            )
        )


class AssignmentEligibilityResolver(BaseEvaluationService):
    """Shared roster-backed eligibility resolver for notifications and task creation."""

    async def resolve_for_period(
        self,
        period: EvaluationPeriod,
    ) -> AssignmentEligibilityResolution:
        student_matches = await self.resolve_student_matches(
            university_id=period.university_id,
            term_id=period.term_id,
            modality_id=period.modality_id,
        )
        department_head_matches = await self.resolve_department_head_matches(
            university_id=period.university_id,
        )
        return AssignmentEligibilityResolution(
            student_matches=student_matches,
            department_head_matches=department_head_matches,
        )

    async def resolve_student_matches(
        self,
        *,
        university_id: int,
        term_id: int,
        modality_id: int,
    ) -> tuple[StudentEligibilityMatch, ...]:
        student_user = aliased(User)
        faculty_user = aliased(User)

        stmt = (
            select(
                Enrollment.student_id,
                student_user.email,
                SubjectOffering.faculty_id,
                SubjectOffering.subject_id,
                SubjectOffering.id,
            )
            .join(
                SubjectOffering,
                Enrollment.subject_offering_id == SubjectOffering.id,
            )
            .join(student_user, student_user.id == Enrollment.student_id)
            .join(faculty_user, faculty_user.id == SubjectOffering.faculty_id)
            .where(
                Enrollment.university_id == university_id,
                SubjectOffering.university_id == university_id,
                student_user.university_id == university_id,
                faculty_user.university_id == university_id,
                SubjectOffering.school_term_id == term_id,
                SubjectOffering.modality_id == modality_id,
                faculty_user.department_id.is_not(None),
                _role_exists_clause(
                    user_id_column=Enrollment.student_id,
                    role_name=RoleName.STUDENT,
                ),
                _role_exists_clause(
                    user_id_column=SubjectOffering.faculty_id,
                    role_name=RoleName.FACULTY,
                ),
            )
            .distinct()
            .order_by(
                Enrollment.student_id,
                SubjectOffering.faculty_id,
                SubjectOffering.subject_id,
                SubjectOffering.id,
            )
        )
        rows = (await self.session.execute(stmt)).all()
        return tuple(
            StudentEligibilityMatch(
                evaluator_id=int(student_id),
                evaluator_email=email,
                faculty_id=int(faculty_id),
                subject_id=int(subject_id),
                subject_offering_id=int(subject_offering_id),
            )
            for student_id, email, faculty_id, subject_id, subject_offering_id in rows
        )

    async def resolve_department_head_matches(
        self,
        *,
        university_id: int,
    ) -> tuple[DepartmentHeadEligibilityMatch, ...]:
        evaluator_user = aliased(User)
        faculty_user = aliased(User)

        stmt = (
            select(
                evaluator_user.id,
                evaluator_user.email,
                faculty_user.id,
                evaluator_user.department_id,
            )
            .select_from(evaluator_user)
            .join(
                faculty_user,
                faculty_user.department_id == evaluator_user.department_id,
            )
            .where(
                evaluator_user.university_id == university_id,
                faculty_user.university_id == university_id,
                evaluator_user.department_id.is_not(None),
                faculty_user.department_id.is_not(None),
                evaluator_user.id != faculty_user.id,
                _role_exists_clause(
                    user_id_column=evaluator_user.id,
                    role_name=RoleName.DEPARTMENT_HEAD,
                ),
                _role_exists_clause(
                    user_id_column=faculty_user.id,
                    role_name=RoleName.FACULTY,
                ),
            )
            .distinct()
            .order_by(
                evaluator_user.id,
                faculty_user.id,
            )
        )
        rows = (await self.session.execute(stmt)).all()
        return tuple(
            DepartmentHeadEligibilityMatch(
                evaluator_id=int(evaluator_id),
                evaluator_email=email,
                faculty_id=int(faculty_id),
                department_id=int(department_id),
            )
            for evaluator_id, email, faculty_id, department_id in rows
        )


__all__ = [
    'AssignmentEligibilityResolution',
    'AssignmentEligibilityResolver',
    'DepartmentHeadEligibilityMatch',
    'EligibleRecipient',
    'StudentEligibilityMatch',
]
