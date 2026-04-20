from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import inspect, select

from app.models.evaluations import EvaluationPeriod
from app.models.evaluations_analysis import (
    AnalysisTimeframeSourceKind,
    EvaluationAnalysisTimeframe,
)
from app.models.historical_evaluations import HistoricalEvaluationArchive
from app.services.evaluations.base import BaseEvaluationService


@dataclass(frozen=True, slots=True)
class AnalysisTimeframeLabels:
    academic_year_label: str
    school_year_display_label: str
    term_label: str | None
    assessment_period: str | None
    assessment_period_label: str | None
    period_label: str


def _period_summary_snapshot(period: EvaluationPeriod) -> dict[str, object]:
    return period.summary_snapshot if isinstance(period.summary_snapshot, dict) else {}


def _loaded_relationship(instance: object | None, attribute_name: str) -> object | None:
    if instance is None:
        return None
    state = inspect(instance)
    if attribute_name in state.unloaded:
        return None
    return getattr(instance, attribute_name, None)


def _normalized_academic_year_label(value: object | None) -> str | None:
    normalized = str(value or '').strip()
    if not normalized:
        return None
    if normalized.startswith('AY '):
        normalized = normalized[3:].strip()
    start, separator, end = normalized.partition('-')
    start = start.strip()
    end = end.strip()
    if separator and start.isdigit() and end.isdigit():
        return f'{start}-{end}'
    return normalized


def academic_year_label_for_period(period: EvaluationPeriod) -> str:
    snapshot = _period_summary_snapshot(period)
    snapshot_label = _normalized_academic_year_label(snapshot.get('school_year_label'))
    if snapshot_label:
        return snapshot_label

    term = _loaded_relationship(period, 'term')
    school_year = _loaded_relationship(term, 'school_year')
    if school_year is not None:
        return f'{school_year.year_start}-{school_year.year_end}'

    raise ValueError(
        'Evaluation period is missing loaded academic year metadata required for analysis '
        'timeframe creation.'
    )


def term_label_for_period(period: EvaluationPeriod) -> str | None:
    snapshot = _period_summary_snapshot(period)
    snapshot_label = str(snapshot.get('semester') or '').strip()
    if snapshot_label:
        return snapshot_label

    term = _loaded_relationship(period, 'term')
    if term is not None and getattr(term, 'semester', None) is not None:
        return term.semester.value
    return None


def school_year_display_label(value: str | None) -> str | None:
    normalized = str(value or '').strip()
    if not normalized:
        return None
    start, separator, end = normalized.partition('-')
    if separator and start.isdigit() and end.isdigit():
        return f'AY {start} - {end}'
    return normalized


def assessment_period_label(value: str | None) -> str | None:
    normalized = str(value or '').strip().lower()
    if not normalized:
        return None
    if normalized == 'midterm':
        return 'Midterm'
    if normalized == 'final':
        return 'Finals'
    return normalized.replace('_', ' ').title()


def timeframe_labels_from_record(
    timeframe: EvaluationAnalysisTimeframe,
) -> AnalysisTimeframeLabels:
    year_display = school_year_display_label(timeframe.academic_year_label) or ''
    assessment_label = assessment_period_label(timeframe.assessment_period)
    fragments = [
        fragment for fragment in (year_display, timeframe.term_label, assessment_label) if fragment
    ]
    return AnalysisTimeframeLabels(
        academic_year_label=timeframe.academic_year_label,
        school_year_display_label=year_display,
        term_label=timeframe.term_label,
        assessment_period=timeframe.assessment_period,
        assessment_period_label=assessment_label,
        period_label=' · '.join(fragments) if fragments else 'Evaluation',
    )


class EvaluationAnalysisTimeframeService(BaseEvaluationService):
    async def get_or_create_for_period(
        self,
        *,
        period: EvaluationPeriod,
    ) -> EvaluationAnalysisTimeframe:
        timeframe = await self.session.scalar(
            select(EvaluationAnalysisTimeframe).where(
                EvaluationAnalysisTimeframe.source_period_id == period.id
            )
        )
        if timeframe is not None:
            return timeframe

        timeframe = EvaluationAnalysisTimeframe(
            university_id=period.university_id,
            source_kind=AnalysisTimeframeSourceKind.LIVE_PERIOD,
            source_period_id=period.id,
            source_archive_id=None,
            academic_year_label=academic_year_label_for_period(period),
            term_label=term_label_for_period(period),
            assessment_period=period.assessment_period,
        )
        self.session.add(timeframe)
        await self.session.flush()
        return timeframe

    async def get_or_create_for_archive(
        self,
        *,
        archive: HistoricalEvaluationArchive,
    ) -> EvaluationAnalysisTimeframe:
        timeframe = await self.session.scalar(
            select(EvaluationAnalysisTimeframe).where(
                EvaluationAnalysisTimeframe.source_archive_id == archive.id
            )
        )
        if timeframe is not None:
            return timeframe

        timeframe = EvaluationAnalysisTimeframe(
            university_id=archive.university_id,
            source_kind=AnalysisTimeframeSourceKind.HISTORICAL_ARCHIVE,
            source_period_id=None,
            source_archive_id=archive.id,
            academic_year_label=archive.academic_year_label,
            term_label=archive.semester_label or None,
            assessment_period=None,
        )
        self.session.add(timeframe)
        await self.session.flush()
        return timeframe
