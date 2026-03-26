from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, time, timedelta
from typing import Any

from sqlalchemy import Select, and_, func, select
from sqlalchemy.orm import selectinload

from app.core.timezone import PREFERRED_TIMEZONE, ensure_timezone, now
from app.models.academic import Modality, SchoolTerm, TermSemester
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationTemplate,
    EvaluationTemplateVersion,
    IntendedEvaluator,
    PeriodState,
    TemplateMode,
    TemplateStatus,
)
from app.schemas.evaluations.assignments import (
    AssignmentBatchCreateRequest,
    AssignmentBatchWindow,
    AssignmentPlannerOccupiedSlot,
    AssignmentPlannerOccupiedWindow,
    AssignmentSeparateTemplateSetupRead,
    AssignmentSharedTemplateSetupRead,
    AssignmentTemplateRead,
    AssignmentTemplateSetupRead,
    AssignmentTemplateSetupWrite,
)
from app.services.evaluations.base import BaseEvaluationService

ALLOWED_TEMPLATE_STATUSES = {
    TemplateStatus.ACTIVE,
    TemplateStatus.ASSIGNED,
}
OVERLAP_STATES = {
    PeriodState.SCHEDULED,
    PeriodState.ACTIVE,
}
ASSESSMENT_LABELS = {
    'midterm': 'Midterm',
    'final': 'Final',
}
SEMESTER_TO_YEAR_ANCHOR = {
    TermSemester.FIRST: 'start',
    TermSemester.SECOND: 'end',
    TermSemester.SUMMER: 'end',
}


class AssignmentError(Exception):
    """Base error for assignment-domain operations."""

    def __init__(
        self,
        message: str,
        *,
        code: str = 'ASSIGNMENT_ERROR',
        meta: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.meta = meta


class AssignmentValidationError(AssignmentError):
    """Raised when assignment input fails domain validation."""


class AssignmentConflictError(AssignmentError):
    """Raised when an overlapping assignment or stale state blocks the action."""


class AssignmentTemplateEligibilityError(AssignmentValidationError):
    """Raised when the selected template specification is not eligible."""


class AssignmentBatchValidationFailure(AssignmentError):
    """Raised when one or more batch windows fail row-scoped validation."""

    def __init__(
        self,
        *,
        window_errors: list[dict[str, Any]],
        message: str = 'One or more assignment windows failed validation.',
    ) -> None:
        super().__init__(
            message,
            code='ASSIGNMENT_BATCH_VALIDATION_FAILED',
            meta={'window_errors': window_errors},
        )
        self.window_errors = window_errors


@dataclass(slots=True, frozen=True)
class NormalizedAssignmentWindow:
    start_at: datetime
    end_at: datetime

    @property
    def duration(self) -> timedelta:
        return self.end_at - self.start_at


@dataclass(slots=True)
class PinnedAssignmentTemplate:
    evaluator_role: IntendedEvaluator
    template: EvaluationTemplate
    template_version: EvaluationTemplateVersion
    legacy_backfill_used: bool = False

    @property
    def version_number(self) -> int:
        return int(self.template_version.version_number)

    def to_read_model(self) -> AssignmentTemplateRead:
        return AssignmentTemplateRead(
            template_id=self.template.id,
            template_name=self.template.name,
            intended_evaluator=self.template.intended_evaluator,
            template_version_id=self.template_version.id,
            template_version_number=self.version_number,
        )

    def to_snapshot_dict(self) -> dict[str, Any]:
        return {
            'template_id': self.template.id,
            'template_name': self.template.name,
            'intended_evaluator': self.template.intended_evaluator.value,
            'template_version_id': self.template_version.id,
            'template_version_number': self.version_number,
            'legacy_backfill_used': self.legacy_backfill_used,
        }


@dataclass(slots=True)
class PinnedTemplateSetup:
    mode: TemplateMode
    bindings: tuple[PinnedAssignmentTemplate, PinnedAssignmentTemplate]

    def to_read_model(self) -> AssignmentTemplateSetupRead:
        by_role = {binding.evaluator_role: binding for binding in self.bindings}
        if self.mode is TemplateMode.SHARED:
            shared_binding = by_role[IntendedEvaluator.STUDENT]
            return AssignmentSharedTemplateSetupRead(
                mode='shared',
                shared_template=shared_binding.to_read_model(),
            )

        return AssignmentSeparateTemplateSetupRead(
            mode='separate',
            student_template=by_role[IntendedEvaluator.STUDENT].to_read_model(),
            department_head_template=by_role[IntendedEvaluator.DEPARTMENT_HEAD].to_read_model(),
        )

    def to_snapshot_dict(self) -> dict[str, Any]:
        by_role = {binding.evaluator_role: binding for binding in self.bindings}
        if self.mode is TemplateMode.SHARED:
            shared_binding = by_role[IntendedEvaluator.STUDENT]
            return {
                'mode': 'shared',
                'shared_template': shared_binding.to_snapshot_dict(),
            }
        return {
            'mode': 'separate',
            'student_template': by_role[IntendedEvaluator.STUDENT].to_snapshot_dict(),
            'department_head_template': by_role[
                IntendedEvaluator.DEPARTMENT_HEAD
            ].to_snapshot_dict(),
        }


@dataclass(slots=True, frozen=True)
class AssignmentSchedulingTemplateAvailability:
    shared_count: int = 0
    student_count: int = 0
    department_head_count: int = 0

    @property
    def has_any_eligible_templates(self) -> bool:
        return self.shared_count > 0 or self.student_count > 0 or self.department_head_count > 0

    @property
    def has_shared_templates(self) -> bool:
        return self.shared_count > 0

    @property
    def has_separate_templates(self) -> bool:
        return self.student_count > 0 and self.department_head_count > 0

    def to_meta_dict(self) -> dict[str, int | bool]:
        return {
            'has_any_eligible_templates': self.has_any_eligible_templates,
            'has_shared_templates': self.has_shared_templates,
            'has_separate_templates': self.has_separate_templates,
            'shared_count': self.shared_count,
            'student_count': self.student_count,
            'department_head_count': self.department_head_count,
        }


@dataclass(slots=True, frozen=True)
class ValidatedAssignmentBatchWindow:
    window_index: int
    assessment_period: str
    window: NormalizedAssignmentWindow
    summary_snapshot: dict[str, Any]


@dataclass(slots=True, frozen=True)
class AssignmentBatchCreatePlan:
    term: SchoolTerm
    modality: Modality
    template_setup: PinnedTemplateSetup
    validated_windows: tuple[ValidatedAssignmentBatchWindow, ...]


@dataclass(slots=True, frozen=True)
class AssignmentPlannerOccupancy:
    occupied_slots: tuple[AssignmentPlannerOccupiedSlot, ...]
    occupied_windows: tuple[AssignmentPlannerOccupiedWindow, ...]


def _round_to_minute(value: datetime) -> datetime:
    return normalize_assignment_datetime(value).replace(second=0, microsecond=0)


def parse_assignment_clock_time(value: str) -> time:
    try:
        parsed = time.fromisoformat(value)
    except ValueError as exc:
        raise ValueError(f'Invalid assignment clock time: {value!r}') from exc
    if parsed.second != 0 or parsed.microsecond != 0:
        raise ValueError(f'Assignment clock time must not include seconds: {value!r}')
    return parsed


def build_minimum_start_time(
    *,
    reference_time: datetime,
    min_start_lead_hours: int,
) -> datetime:
    return _round_to_minute(reference_time) + timedelta(hours=min_start_lead_hours)


def build_minimum_end_time(
    *,
    start_at: datetime,
    min_end_offset_days: int,
    default_end_time: str,
) -> datetime:
    normalized_start = normalize_assignment_datetime(start_at)
    default_end_clock = parse_assignment_clock_time(default_end_time)
    minimum_end_date = normalized_start.date() + timedelta(days=min_end_offset_days)
    return datetime(
        minimum_end_date.year,
        minimum_end_date.month,
        minimum_end_date.day,
        default_end_clock.hour,
        default_end_clock.minute,
        tzinfo=PREFERRED_TIMEZONE,
    )


def normalize_assignment_datetime(value: datetime) -> datetime:
    """Convert a client-supplied timestamp into the repo-standard PST timezone."""

    return ensure_timezone(value, target=PREFERRED_TIMEZONE)


def normalize_assignment_record_datetime(value: datetime) -> datetime:
    """Normalize a persisted assignment timestamp into Manila time.

    MySQL stores assignment windows in `DATETIME`; when drivers hand those values back without
    tzinfo, they represent Manila wall-clock time because the app writes them in that timezone.
    Treating those naive values as UTC would shift lifecycle checks and API responses by 8 hours.
    """

    if value.tzinfo is None or value.tzinfo.utcoffset(value) is None:
        return value.replace(tzinfo=PREFERRED_TIMEZONE)
    return ensure_timezone(value, target=PREFERRED_TIMEZONE)


def normalize_assessment_period(
    value: str,
    *,
    allowed_values: tuple[str, ...],
) -> str:
    """Normalize and validate an assessment period against configured values."""

    normalized_allowed = tuple(item.strip().lower() for item in allowed_values)
    normalized_value = value.strip().lower() if isinstance(value, str) else ''
    if normalized_value not in normalized_allowed:
        raise AssignmentValidationError(
            'The selected assessment period is not supported.',
            code='ASSIGNMENT_ASSESSMENT_PERIOD_INVALID',
            meta={'allowed_assessment_periods': list(normalized_allowed)},
        )
    return normalized_value


def half_open_intervals_overlap(
    left_start: datetime,
    left_end: datetime,
    right_start: datetime,
    right_end: datetime,
) -> bool:
    """Return True when two half-open intervals overlap.

    Intervals that only touch at the boundary are valid and therefore do not overlap.
    """

    return left_start < right_end and left_end > right_start


def build_overlap_predicate(
    *,
    model: type[EvaluationPeriod],
    start_at: datetime,
    end_at: datetime,
):
    """Build the SQL predicate for half-open interval overlap detection."""

    return and_(model.start_at < end_at, model.end_at > start_at)


def _assessment_label(value: str) -> str:
    return ASSESSMENT_LABELS.get(value, value.replace('_', ' ').title())


def _semester_label(term: SchoolTerm) -> str:
    return term.semester.value if hasattr(term.semester, 'value') else str(term.semester)


def _school_year_label(term: SchoolTerm) -> str:
    if term.school_year is None:
        return f'School Year {term.school_year_id}'
    return f'AY {term.school_year.year_start} - {term.school_year.year_end}'


def _modality_label(modality: Modality) -> str:
    return modality.name.value if hasattr(modality.name, 'value') else str(modality.name)


def _anchor_calendar_year(
    *,
    semester: TermSemester,
    year_start: int,
    year_end: int,
) -> int:
    return year_start if SEMESTER_TO_YEAR_ANCHOR[semester] == 'start' else year_end


def _anchor_year_message(
    *,
    semester_label: str,
    school_year_label: str,
    expected_year: int,
) -> str:
    return f'{semester_label} dates for {school_year_label} must use calendar year {expected_year}.'


def _batch_window_error_field(code: str) -> str | None:
    if code in {'ASSIGNMENT_ASSESSMENT_PERIOD_INVALID'}:
        return 'assessment_period'
    if code in {'ASSIGNMENT_START_IN_PAST', 'ASSIGNMENT_START_TOO_SOON'}:
        return 'start_at'
    if code in {
        'ASSIGNMENT_END_TOO_SOON',
        'ASSIGNMENT_WINDOW_INVALID',
        'ASSIGNMENT_WINDOW_TOO_LONG',
    }:
        return 'end_at'
    if code in {'ASSIGNMENT_WINDOW_OVERLAP', 'ASSIGNMENT_BATCH_WINDOW_DUPLICATE'}:
        return 'start_at'
    return None


def _build_template_version_payload(template: EvaluationTemplate) -> dict[str, Any]:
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
            for criterion in template.criteria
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
            for question in template.questions
        ],
    }


class AssignmentsService(BaseEvaluationService):
    """Shared assignment validation and template-pinning helpers."""

    async def get_scheduling_template_availability(
        self,
        *,
        university_id: int,
    ) -> AssignmentSchedulingTemplateAvailability:
        stmt = (
            select(
                EvaluationTemplate.intended_evaluator,
                func.count(EvaluationTemplate.id),
            )
            .where(
                EvaluationTemplate.university_id == university_id,
                EvaluationTemplate.status.in_(ALLOWED_TEMPLATE_STATUSES),
            )
            .group_by(EvaluationTemplate.intended_evaluator)
        )
        rows = (await self.session.execute(stmt)).all()

        counts = {
            IntendedEvaluator.SHARED: 0,
            IntendedEvaluator.STUDENT: 0,
            IntendedEvaluator.DEPARTMENT_HEAD: 0,
        }
        for intended_evaluator, count in rows:
            counts[IntendedEvaluator(intended_evaluator)] = int(count)

        return AssignmentSchedulingTemplateAvailability(
            shared_count=counts[IntendedEvaluator.SHARED],
            student_count=counts[IntendedEvaluator.STUDENT],
            department_head_count=counts[IntendedEvaluator.DEPARTMENT_HEAD],
        )

    async def ensure_template_mode_available(
        self,
        *,
        university_id: int,
        template_setup: AssignmentTemplateSetupWrite,
    ) -> AssignmentSchedulingTemplateAvailability:
        availability = await self.get_scheduling_template_availability(
            university_id=university_id,
        )

        if template_setup.mode == 'shared':
            if availability.has_shared_templates:
                return availability
            raise AssignmentTemplateEligibilityError(
                'No shared Evaluation Form template is ready for scheduling yet.',
                code='ASSIGNMENT_SHARED_TEMPLATE_UNAVAILABLE',
            )

        missing_roles: list[str] = []
        if availability.student_count == 0:
            missing_roles.append('student')
        if availability.department_head_count == 0:
            missing_roles.append('department_head')
        if not missing_roles:
            return availability

        if len(missing_roles) == 2:
            message = (
                'Student and department-head Evaluation Form templates are not ready for '
                'scheduling yet.'
            )
        elif missing_roles[0] == 'student':
            message = 'A student Evaluation Form template is not ready for scheduling yet.'
        else:
            message = 'A department-head Evaluation Form template is not ready for scheduling yet.'

        raise AssignmentTemplateEligibilityError(
            message,
            code='ASSIGNMENT_SEPARATE_TEMPLATES_UNAVAILABLE',
            meta={'missing_roles': missing_roles},
        )

    async def validate_school_year_term(
        self,
        *,
        university_id: int,
        school_year_id: int,
        term_id: int,
    ) -> SchoolTerm:
        stmt = (
            select(SchoolTerm)
            .options(selectinload(SchoolTerm.school_year))
            .where(SchoolTerm.id == term_id)
        )
        term = await self.session.scalar(stmt)
        if term is None or term.school_year is None:
            raise AssignmentValidationError(
                'The selected school year or term could not be found.',
                code='ASSIGNMENT_ACADEMIC_SLICE_INVALID',
            )
        if term.school_year_id != school_year_id:
            raise AssignmentValidationError(
                'The selected term does not belong to the chosen school year.',
                code='ASSIGNMENT_TERM_SCHOOL_YEAR_MISMATCH',
            )
        if term.university_id != university_id or term.school_year.university_id != university_id:
            raise AssignmentValidationError(
                'The selected school year and term are not available for this university.',
                code='ASSIGNMENT_ACADEMIC_SLICE_FORBIDDEN',
            )
        return term

    async def validate_modality(
        self,
        *,
        modality_id: int,
    ) -> Modality:
        modality = await self.session.get(Modality, modality_id)
        if modality is None:
            raise AssignmentValidationError(
                'The selected modality could not be found.',
                code='ASSIGNMENT_MODALITY_INVALID',
            )
        return modality

    def validate_term_anchor_year(
        self,
        *,
        term: SchoolTerm,
        window: NormalizedAssignmentWindow,
    ) -> None:
        school_year = term.school_year
        if school_year is None:
            raise AssignmentValidationError(
                'The selected school year or term could not be found.',
                code='ASSIGNMENT_ACADEMIC_SLICE_INVALID',
            )
        self.validate_window_anchor_year(
            semester=term.semester,
            year_start=school_year.year_start,
            year_end=school_year.year_end,
            school_year_label=_school_year_label(term),
            window=window,
            code='ASSIGNMENT_TERM_YEAR_MISMATCH',
        )

    def validate_window_anchor_year(
        self,
        *,
        semester: TermSemester,
        year_start: int,
        year_end: int,
        school_year_label: str,
        window: NormalizedAssignmentWindow,
        code: str,
        meta: dict[str, Any] | None = None,
    ) -> None:
        expected_year = _anchor_calendar_year(
            semester=semester,
            year_start=year_start,
            year_end=year_end,
        )
        if window.start_at.year == expected_year and window.end_at.year == expected_year:
            return
        semester_label = semester.value if hasattr(semester, 'value') else str(semester)
        raise AssignmentValidationError(
            _anchor_year_message(
                semester_label=semester_label,
                school_year_label=school_year_label,
                expected_year=expected_year,
            ),
            code=code,
            meta={
                'semester': semester_label,
                'school_year_label': school_year_label,
                'expected_year': expected_year,
                **(meta or {}),
            },
        )

    def normalize_window(
        self,
        *,
        start_at: datetime,
        end_at: datetime,
        enforce_live_start_rules: bool = True,
        reference_time: datetime | None = None,
    ) -> NormalizedAssignmentWindow:
        normalized_start = normalize_assignment_datetime(start_at)
        normalized_end = normalize_assignment_datetime(end_at)

        if normalized_start >= normalized_end:
            raise AssignmentValidationError(
                'The assignment end time must be later than the start time.',
                code='ASSIGNMENT_WINDOW_INVALID',
            )

        window = NormalizedAssignmentWindow(start_at=normalized_start, end_at=normalized_end)
        max_duration = timedelta(days=self.settings.evaluation_max_window_days)
        if window.duration > max_duration:
            raise AssignmentValidationError(
                'Assignments cannot stay open for more than '
                f'{self.settings.evaluation_max_window_days} days.',
                code='ASSIGNMENT_WINDOW_TOO_LONG',
            )

        current_time = _round_to_minute(reference_time or now())
        if enforce_live_start_rules and normalized_start < current_time:
            raise AssignmentValidationError(
                'Assignments cannot start in the past.',
                code='ASSIGNMENT_START_IN_PAST',
            )
        minimum_start_time = build_minimum_start_time(
            reference_time=current_time,
            min_start_lead_hours=self.settings.evaluation_min_start_lead_hours,
        )
        if enforce_live_start_rules and normalized_start < minimum_start_time:
            raise AssignmentValidationError(
                'Assignments must start at least '
                f'{self.settings.evaluation_min_start_lead_hours} hours from now.',
                code='ASSIGNMENT_START_TOO_SOON',
            )
        minimum_end_time = build_minimum_end_time(
            start_at=normalized_start,
            min_end_offset_days=self.settings.evaluation_min_end_offset_days,
            default_end_time=self.settings.evaluation_default_end_time,
        )
        if normalized_end < minimum_end_time:
            raise AssignmentValidationError(
                'Assignments must end no earlier than '
                f'{self.settings.evaluation_min_end_offset_days} days after the start date at '
                f'{self.settings.evaluation_default_end_time} PST.',
                code='ASSIGNMENT_END_TOO_SOON',
                meta={'minimum_end_at': minimum_end_time.isoformat()},
            )

        return window

    async def find_overlapping_period(
        self,
        *,
        university_id: int,
        term_id: int,
        modality_id: int,
        assessment_period: str,
        start_at: datetime,
        end_at: datetime,
        exclude_period_id: int | None = None,
        lock: bool = False,
    ) -> EvaluationPeriod | None:
        normalized_assessment_period = normalize_assessment_period(
            assessment_period,
            allowed_values=self.settings.evaluation_allowed_assessment_periods,
        )
        stmt: Select[tuple[EvaluationPeriod]] = (
            select(EvaluationPeriod)
            .where(
                EvaluationPeriod.university_id == university_id,
                EvaluationPeriod.term_id == term_id,
                EvaluationPeriod.modality_id == modality_id,
                EvaluationPeriod.assessment_period == normalized_assessment_period,
                EvaluationPeriod.state.in_(OVERLAP_STATES),
                build_overlap_predicate(
                    model=EvaluationPeriod,
                    start_at=start_at,
                    end_at=end_at,
                ),
            )
            .order_by(EvaluationPeriod.start_at.asc(), EvaluationPeriod.id.asc())
        )
        if exclude_period_id is not None:
            stmt = stmt.where(EvaluationPeriod.id != exclude_period_id)
        if lock:
            stmt = stmt.with_for_update()
        return await self.session.scalar(stmt.limit(1))

    async def find_slot_occupied_period(
        self,
        *,
        university_id: int,
        term_id: int,
        assessment_period: str,
        exclude_period_id: int | None = None,
        lock: bool = False,
    ) -> EvaluationPeriod | None:
        normalized_assessment_period = normalize_assessment_period(
            assessment_period,
            allowed_values=self.settings.evaluation_allowed_assessment_periods,
        )
        stmt: Select[tuple[EvaluationPeriod]] = (
            select(EvaluationPeriod)
            .where(
                EvaluationPeriod.university_id == university_id,
                EvaluationPeriod.term_id == term_id,
                EvaluationPeriod.assessment_period == normalized_assessment_period,
                EvaluationPeriod.state != PeriodState.ARCHIVED,
            )
            .order_by(EvaluationPeriod.start_at.asc(), EvaluationPeriod.id.asc())
        )
        if exclude_period_id is not None:
            stmt = stmt.where(EvaluationPeriod.id != exclude_period_id)
        if lock:
            stmt = stmt.with_for_update()
        return await self.session.scalar(stmt.limit(1))

    async def find_same_term_window_conflict(
        self,
        *,
        university_id: int,
        term_id: int,
        start_at: datetime,
        end_at: datetime,
        exclude_period_id: int | None = None,
        lock: bool = False,
    ) -> EvaluationPeriod | None:
        stmt: Select[tuple[EvaluationPeriod]] = (
            select(EvaluationPeriod)
            .where(
                EvaluationPeriod.university_id == university_id,
                EvaluationPeriod.term_id == term_id,
                EvaluationPeriod.state != PeriodState.ARCHIVED,
                build_overlap_predicate(
                    model=EvaluationPeriod,
                    start_at=start_at,
                    end_at=end_at,
                ),
            )
            .order_by(EvaluationPeriod.start_at.asc(), EvaluationPeriod.id.asc())
        )
        if exclude_period_id is not None:
            stmt = stmt.where(EvaluationPeriod.id != exclude_period_id)
        if lock:
            stmt = stmt.with_for_update()
        return await self.session.scalar(stmt.limit(1))

    async def get_planner_occupancy(
        self,
        *,
        university_id: int,
    ) -> AssignmentPlannerOccupancy:
        stmt = (
            select(EvaluationPeriod)
            .options(
                selectinload(EvaluationPeriod.term).selectinload(SchoolTerm.school_year),
            )
            .where(
                EvaluationPeriod.university_id == university_id,
                EvaluationPeriod.state != PeriodState.ARCHIVED,
            )
        )
        periods = (await self.session.execute(stmt)).scalars().unique().all()

        def _sort_key(period: EvaluationPeriod) -> tuple[int, int, int, datetime, int]:
            school_year = period.term.school_year if period.term is not None else None
            semester = period.term.semester if period.term is not None else None
            semester_rank = {TermSemester.FIRST: 0, TermSemester.SECOND: 1, TermSemester.SUMMER: 2}
            assessment_rank = {'midterm': 0, 'final': 1}
            return (
                school_year.year_start if school_year is not None else 0,
                semester_rank.get(TermSemester(semester), 99) if semester is not None else 99,
                assessment_rank.get(period.assessment_period, 99),
                normalize_assignment_record_datetime(period.start_at),
                period.id,
            )

        occupied_slots: list[AssignmentPlannerOccupiedSlot] = []
        occupied_windows: list[AssignmentPlannerOccupiedWindow] = []
        for period in sorted(periods, key=_sort_key):
            term = period.term
            school_year = term.school_year if term is not None else None
            if term is None or school_year is None:
                continue
            school_year_label = _school_year_label(term)
            semester = (
                term.semester.value if hasattr(term.semester, 'value') else str(term.semester)
            )
            occupied_slots.append(
                AssignmentPlannerOccupiedSlot(
                    school_year_id=school_year.id,
                    school_year_label=school_year_label,
                    year_start=school_year.year_start,
                    year_end=school_year.year_end,
                    term_id=term.id,
                    semester=semester,
                    assessment_period=period.assessment_period,
                    period_id=period.id,
                )
            )
            occupied_windows.append(
                AssignmentPlannerOccupiedWindow(
                    school_year_id=school_year.id,
                    school_year_label=school_year_label,
                    year_start=school_year.year_start,
                    year_end=school_year.year_end,
                    term_id=term.id,
                    semester=semester,
                    assessment_period=period.assessment_period,
                    period_id=period.id,
                    start_at=normalize_assignment_record_datetime(period.start_at),
                    end_at=normalize_assignment_record_datetime(period.end_at),
                )
            )

        return AssignmentPlannerOccupancy(
            occupied_slots=tuple(occupied_slots),
            occupied_windows=tuple(occupied_windows),
        )

    async def pin_template_setup(
        self,
        *,
        university_id: int,
        template_setup: AssignmentTemplateSetupWrite,
    ) -> PinnedTemplateSetup:
        await self.ensure_template_mode_available(
            university_id=university_id,
            template_setup=template_setup,
        )
        if template_setup.mode == 'shared':
            requested_template_ids = [template_setup.shared_template_id]
        else:
            requested_template_ids = [
                template_setup.student_template_id,
                template_setup.department_head_template_id,
            ]

        templates = (
            (
                await self.session.execute(
                    select(EvaluationTemplate)
                    .options(
                        selectinload(EvaluationTemplate.criteria),
                        selectinload(EvaluationTemplate.questions),
                        selectinload(EvaluationTemplate.versions),
                    )
                    .where(EvaluationTemplate.id.in_(requested_template_ids))
                )
            )
            .scalars()
            .all()
        )
        template_by_id = {template.id: template for template in templates}

        if template_setup.mode == 'shared':
            template = template_by_id.get(template_setup.shared_template_id)
            pinned_template = await self._pin_template(
                template=template,
                expected_evaluator=IntendedEvaluator.SHARED,
                university_id=university_id,
            )
            return PinnedTemplateSetup(
                mode=TemplateMode.SHARED,
                bindings=(
                    PinnedAssignmentTemplate(
                        evaluator_role=IntendedEvaluator.STUDENT,
                        template=pinned_template.template,
                        template_version=pinned_template.template_version,
                    ),
                    PinnedAssignmentTemplate(
                        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
                        template=pinned_template.template,
                        template_version=pinned_template.template_version,
                    ),
                ),
            )

        student_template = await self._pin_template(
            template=template_by_id.get(template_setup.student_template_id),
            expected_evaluator=IntendedEvaluator.STUDENT,
            university_id=university_id,
        )
        department_head_template = await self._pin_template(
            template=template_by_id.get(template_setup.department_head_template_id),
            expected_evaluator=IntendedEvaluator.DEPARTMENT_HEAD,
            university_id=university_id,
        )
        return PinnedTemplateSetup(
            mode=TemplateMode.SEPARATE,
            bindings=(student_template, department_head_template),
        )

    async def build_batch_create_plan(
        self,
        *,
        university_id: int,
        payload: AssignmentBatchCreateRequest,
    ) -> AssignmentBatchCreatePlan:
        term = await self.validate_school_year_term(
            university_id=university_id,
            school_year_id=payload.school_year_id,
            term_id=payload.term_id,
        )
        modality = await self.validate_modality(modality_id=payload.modality_id)
        pinned_template_setup = await self.pin_template_setup(
            university_id=university_id,
            template_setup=payload.template_setup,
        )

        window_errors: list[dict[str, Any]] = []
        validated_windows: list[ValidatedAssignmentBatchWindow] = []
        accepted_windows_by_period: dict[str, list[ValidatedAssignmentBatchWindow]] = {}

        for window_index, window_payload in enumerate(payload.windows):
            row_error = await self._validate_batch_window(
                university_id=university_id,
                term=term,
                modality=modality,
                window_payload=window_payload,
                window_index=window_index,
                accepted_windows_by_period=accepted_windows_by_period,
                template_setup=pinned_template_setup,
                notification_enabled=payload.notification_enabled,
                term_id=payload.term_id,
                modality_id=payload.modality_id,
            )
            if row_error is not None:
                window_errors.append(row_error)
                continue

            validated_window = accepted_windows_by_period[
                normalize_assessment_period(
                    window_payload.assessment_period,
                    allowed_values=self.settings.evaluation_allowed_assessment_periods,
                )
            ][-1]
            validated_windows.append(validated_window)

        if window_errors:
            raise AssignmentBatchValidationFailure(window_errors=window_errors)

        return AssignmentBatchCreatePlan(
            term=term,
            modality=modality,
            template_setup=pinned_template_setup,
            validated_windows=tuple(validated_windows),
        )

    def build_summary_snapshot(
        self,
        *,
        term: SchoolTerm,
        modality: Modality,
        assessment_period: str,
        window: NormalizedAssignmentWindow,
        notification_enabled: bool,
        template_setup: PinnedTemplateSetup,
    ) -> dict[str, Any]:
        normalized_assessment_period = normalize_assessment_period(
            assessment_period,
            allowed_values=self.settings.evaluation_allowed_assessment_periods,
        )
        return {
            'school_year_label': _school_year_label(term),
            'semester': _semester_label(term),
            'modality_label': _modality_label(modality),
            'assessment_period': normalized_assessment_period,
            'assessment_period_label': _assessment_label(normalized_assessment_period),
            'start_at': window.start_at.isoformat(),
            'end_at': window.end_at.isoformat(),
            'template_mode': template_setup.mode.value,
            'notification_enabled': notification_enabled,
            'template_setup': template_setup.to_snapshot_dict(),
        }

    async def _pin_template(
        self,
        *,
        template: EvaluationTemplate | None,
        expected_evaluator: IntendedEvaluator,
        university_id: int,
    ) -> PinnedAssignmentTemplate:
        if template is None:
            raise AssignmentTemplateEligibilityError(
                'One or more selected templates could not be found.',
                code='ASSIGNMENT_TEMPLATE_NOT_FOUND',
            )
        if template.university_id != university_id:
            raise AssignmentTemplateEligibilityError(
                'Selected templates must belong to the current university.',
                code='ASSIGNMENT_TEMPLATE_FORBIDDEN',
            )
        if template.intended_evaluator is not expected_evaluator:
            raise AssignmentTemplateEligibilityError(
                'The selected template does not match the required evaluator type.',
                code='ASSIGNMENT_TEMPLATE_INTENDED_EVALUATOR_MISMATCH',
                meta={
                    'expected': expected_evaluator.value,
                    'actual': template.intended_evaluator.value,
                },
            )
        if template.status not in ALLOWED_TEMPLATE_STATUSES:
            raise AssignmentTemplateEligibilityError(
                'Only active or already-assigned templates can be used for assignments.',
                code='ASSIGNMENT_TEMPLATE_NOT_ELIGIBLE',
            )

        version = await self._ensure_current_template_version(template)
        return PinnedAssignmentTemplate(
            evaluator_role=expected_evaluator,
            template=template,
            template_version=version,
        )

    async def _ensure_current_template_version(
        self,
        template: EvaluationTemplate,
    ) -> EvaluationTemplateVersion:
        existing = next(
            (
                version
                for version in template.versions
                if version.version_number == template.version
            ),
            None,
        )
        if existing is not None:
            return existing

        snapshot = EvaluationTemplateVersion(
            template_id=template.id,
            version_number=template.version,
            payload=_build_template_version_payload(template),
        )
        self.session.add(snapshot)
        await self.session.flush()
        template.versions.append(snapshot)
        return snapshot

    async def _validate_batch_window(
        self,
        *,
        university_id: int,
        term: SchoolTerm,
        modality: Modality,
        window_payload: AssignmentBatchWindow,
        window_index: int,
        accepted_windows_by_period: dict[str, list[ValidatedAssignmentBatchWindow]],
        template_setup: PinnedTemplateSetup,
        notification_enabled: bool,
        term_id: int,
        modality_id: int,
    ) -> dict[str, Any] | None:
        try:
            assessment_period = normalize_assessment_period(
                window_payload.assessment_period,
                allowed_values=self.settings.evaluation_allowed_assessment_periods,
            )
            normalized_window = self.normalize_window(
                start_at=window_payload.start_at,
                end_at=window_payload.end_at,
                enforce_live_start_rules=True,
            )
        except AssignmentValidationError as exc:
            return {
                'window_index': window_index,
                'field': _batch_window_error_field(exc.code),
                'code': exc.code,
                'message': str(exc),
            }

        prior_windows = accepted_windows_by_period.setdefault(assessment_period, [])
        if any(
            prior.window.start_at == normalized_window.start_at
            and prior.window.end_at == normalized_window.end_at
            for prior in prior_windows
        ):
            return {
                'window_index': window_index,
                'field': 'start_at',
                'code': 'ASSIGNMENT_BATCH_WINDOW_DUPLICATE',
                'message': 'This window duplicates an earlier row in the batch.',
            }

        if any(
            half_open_intervals_overlap(
                prior.window.start_at,
                prior.window.end_at,
                normalized_window.start_at,
                normalized_window.end_at,
            )
            for prior in prior_windows
        ):
            return {
                'window_index': window_index,
                'field': 'start_at',
                'code': 'ASSIGNMENT_WINDOW_OVERLAP',
                'message': 'This window overlaps another row in the batch.',
            }

        overlapping_period = await self.find_overlapping_period(
            university_id=university_id,
            term_id=term_id,
            modality_id=modality_id,
            assessment_period=assessment_period,
            start_at=normalized_window.start_at,
            end_at=normalized_window.end_at,
            lock=True,
        )
        if overlapping_period is not None:
            return {
                'window_index': window_index,
                'field': 'start_at',
                'code': 'ASSIGNMENT_WINDOW_OVERLAP',
                'message': 'This window overlaps an existing scheduled assignment.',
            }

        validated_window = ValidatedAssignmentBatchWindow(
            window_index=window_index,
            assessment_period=assessment_period,
            window=normalized_window,
            summary_snapshot=self.build_summary_snapshot(
                term=term,
                modality=modality,
                assessment_period=assessment_period,
                window=normalized_window,
                notification_enabled=notification_enabled,
                template_setup=template_setup,
            ),
        )
        prior_windows.append(validated_window)
        return None


__all__ = [
    'AssignmentBatchCreatePlan',
    'AssignmentBatchValidationFailure',
    'AssignmentConflictError',
    'AssignmentError',
    'AssignmentsService',
    'AssignmentTemplateEligibilityError',
    'AssignmentValidationError',
    'AssignmentSchedulingTemplateAvailability',
    'NormalizedAssignmentWindow',
    'PinnedAssignmentTemplate',
    'PinnedTemplateSetup',
    'ValidatedAssignmentBatchWindow',
    'build_minimum_end_time',
    'build_minimum_start_time',
    'build_overlap_predicate',
    'half_open_intervals_overlap',
    'parse_assignment_clock_time',
    'normalize_assessment_period',
    'normalize_assignment_datetime',
]
