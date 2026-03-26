from __future__ import annotations

from calendar import monthrange
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.core.timezone import now
from app.models.academic import Modality, SchoolTerm, SchoolYear, TermSemester
from app.models.evaluations import (
    AssignmentState,
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    PeriodState,
    TemplateMode,
)
from app.schemas.evaluations.assignments import (
    AssignmentBatchCreateRequest,
    AssignmentBatchSchoolYearSnapshot,
    AssignmentBatchSlotWrite,
    AssignmentBatchValidateRequest,
    AssignmentSharedTemplateSetupWrite,
)
from app.services.evaluations.assignments import (
    AssignmentConflictError,
    AssignmentsService,
    AssignmentValidationError,
    NormalizedAssignmentWindow,
    PinnedTemplateSetup,
    half_open_intervals_overlap,
)

VALID_BATCH_SLOT_ORDER: tuple[tuple[TermSemester, str], ...] = (
    (TermSemester.FIRST, 'midterm'),
    (TermSemester.FIRST, 'final'),
    (TermSemester.SECOND, 'midterm'),
    (TermSemester.SECOND, 'final'),
    (TermSemester.SUMMER, 'midterm'),
    (TermSemester.SUMMER, 'final'),
)
VALID_BATCH_SLOTS = frozenset(VALID_BATCH_SLOT_ORDER)


@dataclass(slots=True, frozen=True)
class ResolvedAssignmentBatchYear:
    year_start: int
    year_end: int
    label: str
    auto_created: bool
    school_year: SchoolYear | None
    terms_by_semester: dict[TermSemester, SchoolTerm]

    def to_snapshot(self) -> AssignmentBatchSchoolYearSnapshot:
        return AssignmentBatchSchoolYearSnapshot(
            school_year_id=self.school_year.id if self.school_year is not None else None,
            year_start=self.year_start,
            year_end=self.year_end,
            label=self.label,
            auto_created=self.auto_created,
        )


@dataclass(slots=True, frozen=True)
class ValidatedAssignmentBatchSlot:
    semester: TermSemester
    assessment_period: str
    window: NormalizedAssignmentWindow

    @property
    def assessment_label(self) -> str:
        return 'Midterm' if self.assessment_period == 'midterm' else 'Final'

    @property
    def slot_key(self) -> tuple[TermSemester, str]:
        return (self.semester, self.assessment_period)


@dataclass(slots=True, frozen=True)
class GeneratedAssignmentBatchPeriod:
    school_year: ResolvedAssignmentBatchYear
    term: SchoolTerm
    slot: ValidatedAssignmentBatchSlot
    start_at: datetime
    end_at: datetime
    summary_snapshot: dict[str, Any]


@dataclass(slots=True, frozen=True)
class AssignmentBatchPreviewBundle:
    start_school_year: SchoolYear
    modality: Modality
    template_setup: PinnedTemplateSetup
    notification_enabled: bool
    academic_year_count: int
    covered_school_years: tuple[ResolvedAssignmentBatchYear, ...]
    slots: tuple[ValidatedAssignmentBatchSlot, ...]
    generated_assignments: tuple[GeneratedAssignmentBatchPeriod, ...]
    covered_span_label: str


@dataclass(slots=True)
class CreatedAssignmentBatchBundle:
    preview: AssignmentBatchPreviewBundle
    created_periods: tuple[EvaluationPeriod, ...]
    touched_template_ids: tuple[int, ...]


def _school_year_label(year_start: int, year_end: int) -> str:
    return f'AY {year_start} - {year_end}'


def _add_calendar_years(value: datetime, years: int) -> datetime:
    if years == 0:
        return value
    try:
        return value.replace(year=value.year + years)
    except ValueError:
        next_year = value.year + years
        last_day = monthrange(next_year, value.month)[1]
        return value.replace(year=next_year, day=min(value.day, last_day))


class AssignmentBatchPlanningService(AssignmentsService):
    async def preview_batch(
        self,
        *,
        university_id: int,
        payload: AssignmentBatchValidateRequest | AssignmentBatchCreateRequest,
    ) -> AssignmentBatchPreviewBundle:
        return await self._prepare_batch(
            university_id=university_id,
            payload=payload,
            create_missing_years=False,
            actor_user_id=None,
        )

    async def create_batch(
        self,
        *,
        university_id: int,
        actor_user_id: int,
        payload: AssignmentBatchCreateRequest,
    ) -> CreatedAssignmentBatchBundle:
        preview = await self._prepare_batch(
            university_id=university_id,
            payload=payload,
            create_missing_years=True,
            actor_user_id=actor_user_id,
        )

        created_periods: list[EvaluationPeriod] = []
        touched_template_ids = {binding.template.id for binding in preview.template_setup.bindings}
        for generated in preview.generated_assignments:
            period = EvaluationPeriod(
                university_id=university_id,
                term_id=generated.term.id,
                modality_id=preview.modality.id,
                assessment_period=generated.slot.assessment_period,
                state=PeriodState.SCHEDULED,
                start_at=generated.start_at,
                end_at=generated.end_at,
                template_mode=TemplateMode.SHARED,
                notification_enabled=preview.notification_enabled,
                version=1,
                summary_snapshot=generated.summary_snapshot,
                created_by=actor_user_id,
                updated_by=actor_user_id,
            )
            self.session.add(period)
            await self.session.flush()
            created_periods.append(period)

            for binding in preview.template_setup.bindings:
                self.session.add(
                    EvaluationPeriodTemplate(
                        period_id=period.id,
                        template_id=binding.template.id,
                        template_version_id=binding.template_version.id,
                        evaluator_role=binding.evaluator_role,
                        assigned_state=AssignmentState.SCHEDULED,
                        assigned_by=actor_user_id,
                    )
                )

        return CreatedAssignmentBatchBundle(
            preview=preview,
            created_periods=tuple(created_periods),
            touched_template_ids=tuple(sorted(touched_template_ids)),
        )

    async def _prepare_batch(
        self,
        *,
        university_id: int,
        payload: AssignmentBatchValidateRequest | AssignmentBatchCreateRequest,
        create_missing_years: bool,
        actor_user_id: int | None,
    ) -> AssignmentBatchPreviewBundle:
        start_school_year = await self._validate_start_school_year(
            university_id=university_id,
            school_year_id=payload.start_school_year_id,
        )
        modality = await self.validate_modality(modality_id=payload.modality_id)
        template_setup = await self.pin_template_setup(
            university_id=university_id,
            template_setup=AssignmentSharedTemplateSetupWrite(
                mode='shared',
                shared_template_id=payload.shared_template_id,
            ),
        )
        covered_school_years = await self._resolve_covered_school_years(
            university_id=university_id,
            start_school_year=start_school_year,
            academic_year_count=payload.academic_year_count,
            required_semesters={TermSemester(slot.semester) for slot in payload.slots},
            create_missing_years=create_missing_years,
            actor_user_id=actor_user_id,
        )
        slots = await self._validate_slots(
            payload=payload,
            start_school_year=start_school_year,
            covered_school_years=covered_school_years,
        )
        existing_slot_coverage = await self._load_existing_slot_coverage(
            university_id=university_id,
            covered_school_years=covered_school_years,
        )
        self._validate_batch_core_coverage(
            covered_school_years=covered_school_years,
            existing_slot_coverage=existing_slot_coverage,
            slots=slots,
        )
        generated_assignments = await self._build_generated_assignments(
            university_id=university_id,
            slots=slots,
            covered_school_years=covered_school_years,
            modality=modality,
            template_setup=template_setup,
            notification_enabled=payload.notification_enabled,
        )
        return AssignmentBatchPreviewBundle(
            start_school_year=start_school_year,
            modality=modality,
            template_setup=template_setup,
            notification_enabled=payload.notification_enabled,
            academic_year_count=payload.academic_year_count,
            covered_school_years=covered_school_years,
            slots=slots,
            generated_assignments=generated_assignments,
            covered_span_label=(
                f'{covered_school_years[0].label} to {covered_school_years[-1].label}'
            ),
        )

    async def _validate_start_school_year(
        self,
        *,
        university_id: int,
        school_year_id: int,
    ) -> SchoolYear:
        stmt = (
            select(SchoolYear)
            .options(selectinload(SchoolYear.terms))
            .where(
                SchoolYear.id == school_year_id,
                SchoolYear.university_id == university_id,
            )
        )
        school_year = await self.session.scalar(stmt)
        if school_year is None:
            raise AssignmentValidationError(
                'The starting academic year could not be found.',
                code='ASSIGNMENT_BATCH_START_YEAR_INVALID',
            )
        if not school_year.is_active or school_year.year_end < now().year:
            raise AssignmentValidationError(
                'The starting academic year is no longer available for scheduling.',
                code='ASSIGNMENT_BATCH_START_YEAR_INACTIVE',
            )
        return school_year

    async def _resolve_covered_school_years(
        self,
        *,
        university_id: int,
        start_school_year: SchoolYear,
        academic_year_count: int,
        required_semesters: set[TermSemester],
        create_missing_years: bool,
        actor_user_id: int | None,
    ) -> tuple[ResolvedAssignmentBatchYear, ...]:
        final_year_start = start_school_year.year_start + academic_year_count
        stmt = (
            select(SchoolYear)
            .options(selectinload(SchoolYear.terms))
            .where(
                SchoolYear.university_id == university_id,
                SchoolYear.year_start >= start_school_year.year_start,
                SchoolYear.year_start <= final_year_start,
            )
        )
        existing_years = {
            year.year_start: year
            for year in (await self.session.execute(stmt)).scalars().unique().all()
        }
        resolved: list[ResolvedAssignmentBatchYear] = []
        for offset in range(academic_year_count + 1):
            year_start = start_school_year.year_start + offset
            year_end = year_start + 1
            year = existing_years.get(year_start)
            auto_created = False
            if year is None:
                if not create_missing_years:
                    preview_year = SchoolYear(
                        university_id=university_id,
                        year_start=year_start,
                        year_end=year_end,
                        is_active=year_end >= now().year,
                        version=1,
                    )
                    preview_terms: dict[TermSemester, SchoolTerm] = {}
                    for semester in sorted(required_semesters, key=self._term_order_key):
                        preview_term = SchoolTerm(
                            school_year_id=0,
                            university_id=university_id,
                            semester=semester,
                        )
                        preview_term.school_year = preview_year
                        preview_terms[semester] = preview_term
                    resolved.append(
                        ResolvedAssignmentBatchYear(
                            year_start=year_start,
                            year_end=year_end,
                            label=_school_year_label(year_start, year_end),
                            auto_created=True,
                            school_year=None,
                            terms_by_semester=preview_terms,
                        )
                    )
                    continue

                if actor_user_id is None:
                    raise RuntimeError('actor_user_id is required when creating school years.')
                year = SchoolYear(
                    university_id=university_id,
                    year_start=year_start,
                    year_end=year_end,
                    is_active=year_end >= now().year,
                    version=1,
                )
                self.session.add(year)
                await self.session.flush()
                for semester in sorted(required_semesters, key=self._term_order_key):
                    self.session.add(
                        SchoolTerm(
                            school_year_id=year.id,
                            university_id=university_id,
                            semester=semester,
                        )
                    )
                await self.session.flush()
                await self.session.refresh(year, attribute_names=['terms'])
                auto_created = True

            terms_by_semester = {TermSemester(term.semester): term for term in year.terms}
            missing_terms = sorted(
                semester.value
                for semester in required_semesters
                if semester not in terms_by_semester
            )
            if missing_terms:
                code = (
                    'ASSIGNMENT_BATCH_START_YEAR_TERM_MISSING'
                    if offset == 0
                    else 'ASSIGNMENT_BATCH_FUTURE_YEAR_TERM_MISSING'
                )
                year_label = _school_year_label(year.year_start, year.year_end)
                raise AssignmentValidationError(
                    f'{year_label} is missing required semesters for this batch schedule: '
                    f'{", ".join(missing_terms)}.',
                    code=code,
                    meta={
                        'school_year_id': year.id,
                        'school_year_label': year_label,
                        'missing_terms': missing_terms,
                    },
                )

            resolved.append(
                ResolvedAssignmentBatchYear(
                    year_start=year_start,
                    year_end=year_end,
                    label=_school_year_label(year_start, year_end),
                    auto_created=auto_created,
                    school_year=year,
                    terms_by_semester=terms_by_semester,
                )
            )
        return tuple(resolved)

    async def _validate_slots(
        self,
        *,
        payload: AssignmentBatchValidateRequest | AssignmentBatchCreateRequest,
        start_school_year: SchoolYear,
        covered_school_years: tuple[ResolvedAssignmentBatchYear, ...],
    ) -> tuple[ValidatedAssignmentBatchSlot, ...]:
        seen: set[tuple[TermSemester, str]] = set()
        validated: list[ValidatedAssignmentBatchSlot] = []
        required_semesters = set()
        for slot in payload.slots:
            semester = TermSemester(slot.semester)
            slot_key = (semester, slot.assessment_period)
            if slot_key not in VALID_BATCH_SLOTS:
                raise AssignmentValidationError(
                    'Multi-year scheduling only supports the fixed semester and assessment slots.',
                    code='ASSIGNMENT_BATCH_SLOT_INVALID',
                )
            if slot_key in seen:
                raise AssignmentValidationError(
                    'Each batch slot can only be configured once.',
                    code='ASSIGNMENT_BATCH_SLOT_DUPLICATE',
                    meta={
                        'semester': semester.value,
                        'assessment_period': slot.assessment_period,
                    },
                )
            seen.add(slot_key)
            required_semesters.add(semester)

            window = self.normalize_window(
                start_at=slot.start_at,
                end_at=slot.end_at,
                enforce_live_start_rules=True,
            )
            self._validate_slot_anchor_year(
                slot=slot,
                semester=semester,
                start_school_year=start_school_year,
            )
            validated.append(
                ValidatedAssignmentBatchSlot(
                    semester=semester,
                    assessment_period=slot.assessment_period,
                    window=window,
                )
            )

        ordered = sorted(validated, key=lambda slot: VALID_BATCH_SLOT_ORDER.index(slot.slot_key))
        self._validate_start_year_semesters_present(
            required_semesters=required_semesters,
            covered_school_years=covered_school_years,
        )
        return tuple(ordered)

    async def _load_existing_slot_coverage(
        self,
        *,
        university_id: int,
        covered_school_years: tuple[ResolvedAssignmentBatchYear, ...],
    ) -> dict[int, set[tuple[TermSemester, str]]]:
        school_year_ids = [
            year.school_year.id
            for year in covered_school_years
            if year.school_year is not None and year.school_year.id is not None
        ]
        if not school_year_ids:
            return {}

        stmt = (
            select(EvaluationPeriod, SchoolTerm, SchoolYear)
            .join(SchoolTerm, EvaluationPeriod.term_id == SchoolTerm.id)
            .join(SchoolYear, SchoolTerm.school_year_id == SchoolYear.id)
            .where(
                EvaluationPeriod.university_id == university_id,
                SchoolYear.id.in_(school_year_ids),
                EvaluationPeriod.state != PeriodState.ARCHIVED,
            )
        )
        rows = (await self.session.execute(stmt)).all()
        coverage: dict[int, set[tuple[TermSemester, str]]] = {}
        for period, term, school_year in rows:
            coverage.setdefault(school_year.year_start, set()).add(
                (TermSemester(term.semester), period.assessment_period)
            )
        return coverage

    def _validate_batch_core_coverage(
        self,
        *,
        covered_school_years: tuple[ResolvedAssignmentBatchYear, ...],
        existing_slot_coverage: dict[int, set[tuple[TermSemester, str]]],
        slots: tuple[ValidatedAssignmentBatchSlot, ...],
    ) -> None:
        draft_slot_keys = {slot.slot_key for slot in slots}
        missing_by_year: list[dict[str, Any]] = []

        for school_year in covered_school_years:
            existing_keys = existing_slot_coverage.get(school_year.year_start, set())
            combined_keys = existing_keys | draft_slot_keys
            has_first_semester = any(
                semester is TermSemester.FIRST for semester, _assessment in combined_keys
            )
            has_second_semester = any(
                semester is TermSemester.SECOND for semester, _assessment in combined_keys
            )
            if has_first_semester and has_second_semester:
                continue
            missing_semesters: list[str] = []
            if not has_first_semester:
                missing_semesters.append(TermSemester.FIRST.value)
            if not has_second_semester:
                missing_semesters.append(TermSemester.SECOND.value)
            missing_by_year.append(
                {
                    'school_year_label': school_year.label,
                    'missing_semesters': missing_semesters,
                }
            )

        if missing_by_year:
            raise AssignmentValidationError(
                (
                    'Multi-year scheduling must cover 1st Semester and '
                    '2nd Semester for every academic year in the selected span.'
                ),
                code='ASSIGNMENT_BATCH_CORE_COVERAGE_INCOMPLETE',
                meta={'missing_coverage': missing_by_year},
            )

        if len(slots) >= 2:
            return

        raise AssignmentValidationError(
            'Enable at least 2 fixed slots unless this run is only filling an uncovered gap.',
            code='ASSIGNMENT_BATCH_MINIMUM_SLOTS',
            meta={'enabled_slot_count': len(slots)},
        )

    def _validate_slot_anchor_year(
        self,
        *,
        slot: AssignmentBatchSlotWrite,
        semester: TermSemester,
        start_school_year: SchoolYear,
    ) -> None:
        self.validate_window_anchor_year(
            semester=semester,
            year_start=start_school_year.year_start,
            year_end=start_school_year.year_end,
            school_year_label=_school_year_label(
                start_school_year.year_start,
                start_school_year.year_end,
            ),
            window=NormalizedAssignmentWindow(
                start_at=slot.start_at,
                end_at=slot.end_at,
            ),
            code='ASSIGNMENT_BATCH_SLOT_YEAR_MISMATCH',
            meta={'assessment_period': slot.assessment_period},
        )

    def _validate_start_year_semesters_present(
        self,
        *,
        required_semesters: set[TermSemester],
        covered_school_years: tuple[ResolvedAssignmentBatchYear, ...],
    ) -> None:
        start_year = covered_school_years[0]
        missing = sorted(
            semester.value
            for semester in required_semesters
            if semester not in start_year.terms_by_semester
        )
        if missing:
            raise AssignmentValidationError(
                (
                    f'{start_year.label} is missing required semesters for this batch schedule: '
                    f'{", ".join(missing)}.'
                ),
                code='ASSIGNMENT_BATCH_START_YEAR_TERM_MISSING',
                meta={'school_year_label': start_year.label, 'missing_terms': missing},
            )

    async def _build_generated_assignments(
        self,
        *,
        university_id: int,
        slots: tuple[ValidatedAssignmentBatchSlot, ...],
        covered_school_years: tuple[ResolvedAssignmentBatchYear, ...],
        modality: Modality,
        template_setup: PinnedTemplateSetup,
        notification_enabled: bool,
    ) -> tuple[GeneratedAssignmentBatchPeriod, ...]:
        generated: list[GeneratedAssignmentBatchPeriod] = []
        generated_by_term_id: dict[int, list[GeneratedAssignmentBatchPeriod]] = {}
        for offset, school_year in enumerate(covered_school_years):
            for slot in slots:
                term = school_year.terms_by_semester.get(slot.semester)
                if term is None:
                    raise AssignmentValidationError(
                        (
                            f'{school_year.label} does not include {slot.semester.value}, so '
                            'the batch slot cannot be generated.'
                        ),
                        code='ASSIGNMENT_BATCH_TERM_UNAVAILABLE',
                        meta={
                            'school_year_label': school_year.label,
                            'semester': slot.semester.value,
                        },
                    )
                start_at = _add_calendar_years(slot.window.start_at, offset)
                end_at = _add_calendar_years(slot.window.end_at, offset)
                if term.id is not None:
                    slot_occupied_period = await self.find_slot_occupied_period(
                        university_id=university_id,
                        term_id=term.id,
                        assessment_period=slot.assessment_period,
                        lock=True,
                    )
                    if slot_occupied_period is not None:
                        raise AssignmentConflictError(
                            (
                                f'{school_year.label} {slot.semester.value} '
                                f'{slot.assessment_label} already exists.'
                            ),
                            code='ASSIGNMENT_SLOT_OCCUPIED',
                            meta={
                                'conflicting_period_id': slot_occupied_period.id,
                                'school_year_label': school_year.label,
                                'semester': slot.semester.value,
                                'assessment_period': slot.assessment_period,
                            },
                        )
                    overlapping_generated = next(
                        (
                            existing_generated
                            for existing_generated in generated_by_term_id.get(term.id, [])
                            if half_open_intervals_overlap(
                                existing_generated.start_at,
                                existing_generated.end_at,
                                start_at,
                                end_at,
                            )
                        ),
                        None,
                    )
                    if overlapping_generated is not None:
                        raise AssignmentConflictError(
                            (
                                f'{school_year.label} {slot.semester.value} '
                                f'{slot.assessment_label} overlaps another selected slot.'
                            ),
                            code='ASSIGNMENT_WINDOW_OVERLAP',
                            meta={
                                'school_year_label': school_year.label,
                                'semester': slot.semester.value,
                                'assessment_period': slot.assessment_period,
                                'conflicting_slot': {
                                    'semester': overlapping_generated.slot.semester.value,
                                    'assessment_period': (
                                        overlapping_generated.slot.assessment_period
                                    ),
                                },
                            },
                        )
                    overlapping_period = await self.find_same_term_window_conflict(
                        university_id=university_id,
                        term_id=term.id,
                        start_at=start_at,
                        end_at=end_at,
                        lock=True,
                    )
                    if overlapping_period is not None:
                        raise AssignmentConflictError(
                            (
                                f'{school_year.label} {slot.semester.value} '
                                f'{slot.assessment_label} overlaps an existing scheduled '
                                'assignment.'
                            ),
                            code='ASSIGNMENT_WINDOW_OVERLAP',
                            meta={
                                'conflicting_period_id': overlapping_period.id,
                                'school_year_label': school_year.label,
                                'semester': slot.semester.value,
                                'assessment_period': slot.assessment_period,
                            },
                        )
                generated_period = GeneratedAssignmentBatchPeriod(
                    school_year=school_year,
                    term=term,
                    slot=slot,
                    start_at=start_at,
                    end_at=end_at,
                    summary_snapshot=self.build_summary_snapshot(
                        term=term,
                        modality=modality,
                        assessment_period=slot.assessment_period,
                        window=NormalizedAssignmentWindow(
                            start_at=start_at,
                            end_at=end_at,
                        ),
                        notification_enabled=notification_enabled,
                        template_setup=template_setup,
                    ),
                )
                generated.append(generated_period)
                if term.id is not None:
                    generated_by_term_id.setdefault(term.id, []).append(generated_period)
        return tuple(generated)

    @staticmethod
    def _term_order_key(semester: TermSemester) -> int:
        return {TermSemester.FIRST: 0, TermSemester.SECOND: 1, TermSemester.SUMMER: 2}[semester]


__all__ = [
    'AssignmentBatchPlanningService',
    'AssignmentBatchPreviewBundle',
    'CreatedAssignmentBatchBundle',
]
