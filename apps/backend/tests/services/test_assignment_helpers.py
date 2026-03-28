from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from app.core.config import get_settings
from app.models.academic import Modality, SchoolTerm, SchoolYear, TermSemester
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationTemplateVersion,
    IntendedEvaluator,
    PeriodState,
    TemplateMode,
)
from app.services.evaluations.assignments import (
    AssignmentsService,
    AssignmentValidationError,
    NormalizedAssignmentWindow,
    PinnedAssignmentTemplate,
    PinnedTemplateSetup,
    normalize_assessment_period,
)
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload


@pytest.mark.parametrize(
    ('raw_value', 'expected'),
    [
        ('midterm', 'midterm'),
        (' MIDTERM ', 'midterm'),
        ('Final', 'final'),
    ],
)
def test_normalize_assessment_period_accepts_supported_values(
    raw_value: str,
    expected: str,
) -> None:
    settings = get_settings()

    assert (
        normalize_assessment_period(
            raw_value,
            allowed_values=settings.evaluation_allowed_assessment_periods,
        )
        == expected
    )


def test_normalize_assessment_period_rejects_unsupported_values() -> None:
    settings = get_settings()

    with pytest.raises(AssignmentValidationError) as exc_info:
        normalize_assessment_period(
            'prelim',
            allowed_values=settings.evaluation_allowed_assessment_periods,
        )

    assert exc_info.value.code == 'ASSIGNMENT_ASSESSMENT_PERIOD_INVALID'
    assert exc_info.value.meta == {'allowed_assessment_periods': ['midterm', 'final']}


@pytest.mark.asyncio
async def test_build_summary_snapshot_emits_canonical_assessment_values(
    db_session: AsyncSession,
    evaluation_template_factory,
) -> None:
    settings = get_settings()
    service = AssignmentsService(session=db_session, settings=settings)

    term = await db_session.scalar(
        select(SchoolTerm).options(selectinload(SchoolTerm.school_year)).where(SchoolTerm.id == 1)
    )
    modality = await db_session.get(Modality, 1)
    assert term is not None
    assert modality is not None

    shared_template = await evaluation_template_factory(intended=IntendedEvaluator.SHARED)
    shared_version = EvaluationTemplateVersion(
        id=9001,
        template_id=shared_template.id,
        version_number=shared_template.version,
        payload={'snapshot': 'v1'},
    )
    template_setup = PinnedTemplateSetup(
        mode=TemplateMode.SHARED,
        bindings=(
            PinnedAssignmentTemplate(
                evaluator_role=IntendedEvaluator.STUDENT,
                template=shared_template,
                template_version=shared_version,
            ),
            PinnedAssignmentTemplate(
                evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
                template=shared_template,
                template_version=shared_version,
            ),
        ),
    )
    window = NormalizedAssignmentWindow(
        start_at=datetime(2026, 4, 1, 8, 0, tzinfo=UTC),
        end_at=datetime(2026, 4, 4, 8, 0, tzinfo=UTC),
    )

    snapshot = service.build_summary_snapshot(
        term=term,
        modality=modality,
        assessment_period=' FINAL ',
        window=window,
        notification_enabled=True,
        template_setup=template_setup,
    )

    assert snapshot['assessment_period'] == 'final'
    assert snapshot['assessment_period_label'] == 'Final'
    assert snapshot['template_mode'] == 'shared'
    assert snapshot['template_setup']['shared_template']['template_version_id'] == 9001


@pytest.mark.asyncio
async def test_find_window_conflict_blocks_overlaps_across_school_years(
    db_session: AsyncSession,
    university_factory,
    user_factory,
) -> None:
    settings = get_settings()
    service = AssignmentsService(session=db_session, settings=settings)

    university = await university_factory(name='Helper Validation University')
    user = await user_factory(university=university, username='assignment.helper')
    school_year = SchoolYear(
        university_id=university.id,
        year_start=2025,
        year_end=2026,
        is_active=True,
    )
    db_session.add(school_year)
    await db_session.flush()
    second_term = SchoolTerm(
        school_year_id=school_year.id,
        university_id=university.id,
        semester=TermSemester.SECOND,
    )
    summer_term = SchoolTerm(
        school_year_id=school_year.id,
        university_id=university.id,
        semester=TermSemester.SUMMER,
    )
    db_session.add_all([second_term, summer_term])
    await db_session.flush()
    next_school_year = SchoolYear(
        university_id=university.id,
        year_start=2026,
        year_end=2027,
        is_active=True,
    )
    db_session.add(next_school_year)
    await db_session.flush()
    db_session.add(
        SchoolTerm(
            school_year_id=next_school_year.id,
            university_id=university.id,
            semester=TermSemester.FIRST,
        )
    )
    await db_session.flush()
    start_at = datetime.now(tz=UTC) + timedelta(days=14)
    end_at = start_at + timedelta(days=7)
    overlapping_period = EvaluationPeriod(
        university_id=university.id,
        term_id=second_term.id,
        modality_id=1,
        assessment_period='midterm',
        state=PeriodState.SCHEDULED,
        start_at=start_at,
        end_at=end_at,
        created_by=user.id,
        updated_by=user.id,
    )
    db_session.add(overlapping_period)
    await db_session.commit()

    found = await service.find_window_conflict(
        university_id=university.id,
        start_at=start_at + timedelta(days=1),
        end_at=end_at + timedelta(days=1),
    )

    assert found is not None
    assert found.id == overlapping_period.id
