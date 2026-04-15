from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime
from enum import Enum

from sqlalchemy import Integer, String, and_, case, cast, func, literal, or_, select
from sqlalchemy.exc import (
    DataError,
    DisconnectionError,
    InvalidRequestError,
    OperationalError,
    ProgrammingError,
)
from sqlalchemy.orm import selectinload

from app.core.timezone import PREFERRED_TIMEZONE, ensure_timezone, now
from app.models.academic import SchoolTerm, SchoolYear
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationSubmission,
    PeriodState,
    TemplateMode,
)
from app.models.evaluations_analysis import (
    AnalysisBatchStatus,
    AnalysisRunStatus,
    AnalysisScoreComposition,
    AnalysisSource,
    AnalysisTimeframeSourceKind,
    EvaluationAnalysisBatch,
    EvaluationAnalysisKeyphrase,
    EvaluationAnalysisQualitativeResponse,
    EvaluationAnalysisRun,
    EvaluationAnalysisTimeframe,
)
from app.models.historical_evaluations import (
    HistoricalEvaluationArchive,
    HistoricalEvaluationRecord,
)
from app.services.evaluations.analysis_preflight import (
    AnalysisPreflightError,
    AnalysisPreflightResult,
)
from app.services.evaluations.analysis_timeframes import (
    EvaluationAnalysisTimeframeService,
    timeframe_labels_from_record,
)
from app.services.evaluations.base import BaseEvaluationService

logger = logging.getLogger(__name__)


class AnalysisFailureTier(str, Enum):
    TRANSIENT = 'transient'
    PERMANENT = 'permanent'


class AnalysisFailureSeverity(str, Enum):
    MEDIUM = 'medium'
    HIGH = 'high'


@dataclass(frozen=True, slots=True)
class AnalysisRunTriggerResult:
    action: str
    run_id: int | None
    status: AnalysisRunStatus | None


@dataclass(frozen=True, slots=True)
class AnalysisRunCreationResult:
    run: EvaluationAnalysisRun
    created: bool


@dataclass(frozen=True, slots=True)
class AnalysisStartupReconciliationCandidate:
    period_id: int | None
    period_end_at: datetime | None
    run_id: int
    run_status: AnalysisRunStatus | None
    source_kind: AnalysisTimeframeSourceKind

    @property
    def is_missing_run(self) -> bool:
        return self.period_id is not None and self.run_id <= 0

    @property
    def should_queue_by_run_id(self) -> bool:
        return self.period_id is None


@dataclass(frozen=True, slots=True)
class AnalysisRunDetail:
    run_id: int
    timeframe_id: int
    period_id: int | None
    source_kind: AnalysisTimeframeSourceKind
    archive_id: int | None
    status: AnalysisRunStatus
    triggered_at: datetime
    completed_at: datetime | None
    assessment_period: str | None
    form_config_type: TemplateMode | None
    score_composition: AnalysisScoreComposition | None
    no_responses: bool
    has_incomplete_results_warning: bool
    batch_counts: AnalysisRunBatchCounts
    fallback_counts: AnalysisRunFallbackCounts
    error_count: int
    error_summary: tuple[dict[str, object], ...]
    issues: tuple[AnalysisAdminIssue, ...]
    period_label: str
    school_year_label: str
    semester: str
    submission_count: int
    qualitative_response_count: int

    def to_dict(self) -> dict[str, object]:
        return {
            'run_id': self.run_id,
            'timeframe_id': self.timeframe_id,
            'period_id': self.period_id,
            'source_kind': self.source_kind.value,
            'archive_id': self.archive_id,
            'status': self.status.value,
            'triggered_at': self.triggered_at.isoformat(),
            'completed_at': None if self.completed_at is None else self.completed_at.isoformat(),
            'assessment_period': self.assessment_period,
            'form_config_type': None
            if self.form_config_type is None
            else getattr(self.form_config_type, 'value', self.form_config_type),
            'score_composition': None
            if self.score_composition is None
            else getattr(self.score_composition, 'value', self.score_composition),
            'no_responses': self.no_responses,
            'has_incomplete_results_warning': self.has_incomplete_results_warning,
            'batch_counts': {
                'total': self.batch_counts.total,
                'pending': self.batch_counts.pending,
                'in_progress': self.batch_counts.in_progress,
                'completed': self.batch_counts.completed,
                'skipped': self.batch_counts.skipped,
                'failed': self.batch_counts.failed,
            },
            'fallback_counts': {
                'response_gemini_count': self.fallback_counts.response_gemini_count,
                'response_primary_fallback_count': (
                    self.fallback_counts.response_primary_fallback_count
                ),
                'keyphrase_gemini_count': self.fallback_counts.keyphrase_gemini_count,
                'keyphrase_primary_fallback_count': (
                    self.fallback_counts.keyphrase_primary_fallback_count
                ),
                'total_fallback_count': self.fallback_counts.total_fallback_count,
            },
            'error_count': self.error_count,
            'error_summary': list(self.error_summary),
            'issues': [issue.to_dict() for issue in self.issues],
            'period_label': self.period_label,
            'school_year_label': self.school_year_label,
            'semester': self.semester,
            'submission_count': self.submission_count,
            'qualitative_response_count': self.qualitative_response_count,
        }


@dataclass(frozen=True, slots=True)
class AnalysisBatchFailureClassification:
    tier: AnalysisFailureTier
    severity: AnalysisFailureSeverity


@dataclass(frozen=True, slots=True)
class AnalysisRunListItem:
    run: EvaluationAnalysisRun
    timeframe_id: int
    source_kind: AnalysisTimeframeSourceKind
    archive_id: int | None
    period_label: str
    school_year_label: str
    semester: str
    submission_count: int
    qualitative_response_count: int


@dataclass(frozen=True, slots=True)
class AnalysisRunFilterMetadata:
    school_year_labels: tuple[str, ...]
    semesters: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class AnalysisRunListResult:
    items: tuple[AnalysisRunListItem, ...]
    total: int
    filters: AnalysisRunFilterMetadata


@dataclass(frozen=True, slots=True)
class AnalysisRunBatchCounts:
    total: int
    pending: int
    in_progress: int
    completed: int
    skipped: int
    failed: int


@dataclass(frozen=True, slots=True)
class AnalysisRunFallbackCounts:
    response_gemini_count: int
    response_primary_fallback_count: int
    keyphrase_gemini_count: int
    keyphrase_primary_fallback_count: int

    @property
    def total_fallback_count(self) -> int:
        return (
            self.response_gemini_count
            + self.response_primary_fallback_count
            + self.keyphrase_gemini_count
            + self.keyphrase_primary_fallback_count
        )


@dataclass(frozen=True, slots=True)
class AnalysisAdminIssue:
    severity: str
    title: str
    summary: str
    recommended_action: str
    affected_batch: int | None = None
    technical_code: str | None = None
    technical_details: dict[str, object] | None = None

    def to_dict(self) -> dict[str, object]:
        payload: dict[str, object] = {
            'severity': self.severity,
            'title': self.title,
            'summary': self.summary,
            'recommended_action': self.recommended_action,
        }
        if self.affected_batch is not None:
            payload['affected_batch'] = self.affected_batch
        if self.technical_code:
            payload['technical_code'] = self.technical_code
        if self.technical_details:
            payload['technical_details'] = self.technical_details
        return payload


class AnalysisBatchProcessingError(RuntimeError):
    """Base error for typed batch failures raised by analysis services."""


class AnalysisRunStateError(RuntimeError):
    """Raised when a run transition violates the lifecycle contract."""


class AnalysisRunAdminError(RuntimeError):
    """Raised when an admin run-management action is invalid."""

    def __init__(
        self,
        message: str,
        *,
        code: str,
        status_code: int,
        meta: dict[str, object] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.status_code = status_code
        self.meta = meta


class AnalysisTransientBatchError(AnalysisBatchProcessingError):
    """Retryable batch error."""


class AnalysisPermanentBatchError(AnalysisBatchProcessingError):
    """Non-retryable batch error."""


AnalysisTransientBatchFailure = AnalysisTransientBatchError
AnalysisPermanentBatchFailure = AnalysisPermanentBatchError


_ALLOWED_STATUS_TRANSITIONS: dict[AnalysisRunStatus, frozenset[AnalysisRunStatus]] = {
    AnalysisRunStatus.PENDING: frozenset({AnalysisRunStatus.IN_PROGRESS, AnalysisRunStatus.FAILED}),
    AnalysisRunStatus.IN_PROGRESS: frozenset(
        {
            AnalysisRunStatus.COMPLETED,
            AnalysisRunStatus.COMPLETED_PARTIAL,
            AnalysisRunStatus.FAILED,
        }
    ),
    AnalysisRunStatus.FAILED: frozenset({AnalysisRunStatus.PENDING}),
    AnalysisRunStatus.COMPLETED: frozenset(),
    AnalysisRunStatus.COMPLETED_PARTIAL: frozenset(),
}


_TRANSIENT_EXCEPTION_TYPES = (
    AnalysisTransientBatchError,
    TimeoutError,
    ConnectionError,
    DisconnectionError,
    OperationalError,
)
_PERMANENT_EXCEPTION_TYPES = (
    AnalysisPermanentBatchError,
    AnalysisPreflightError,
    DataError,
    InvalidRequestError,
    ProgrammingError,
    TypeError,
    ValueError,
    FileNotFoundError,
)


def ensure_run_status_transition(
    current_status: AnalysisRunStatus,
    target_status: AnalysisRunStatus,
) -> None:
    if target_status not in _ALLOWED_STATUS_TRANSITIONS[current_status]:
        raise AnalysisRunStateError(
            f'Invalid analysis run transition: {current_status.value} -> {target_status.value}'
        )


def build_analysis_retry_intervals(retry_limit: int) -> tuple[int, ...]:
    if retry_limit <= 0:
        return ()
    retry_steps = (2, 4, 8)
    if retry_limit <= len(retry_steps):
        return retry_steps[:retry_limit]
    return retry_steps + (retry_steps[-1],) * (retry_limit - len(retry_steps))


def derive_terminal_run_status(
    *,
    successful_batch_count: int,
    skipped_batch_count: int,
) -> AnalysisRunStatus:
    if successful_batch_count <= 0:
        return AnalysisRunStatus.FAILED
    if skipped_batch_count > 0:
        return AnalysisRunStatus.COMPLETED_PARTIAL
    return AnalysisRunStatus.COMPLETED


def build_skipped_batch_summary(
    *,
    batch: EvaluationAnalysisBatch,
    retry_count: int,
    error: Exception,
) -> dict[str, object]:
    classification = EvaluationAnalysisRunService.classify_batch_exception(error)
    if isinstance(error, AnalysisPermanentBatchError):
        code = 'ANALYSIS_BATCH_PERMANENT_FAILURE'
    elif isinstance(error, AnalysisTransientBatchError):
        code = 'ANALYSIS_BATCH_TRANSIENT_FAILURE'
    else:
        code = type(error).__name__.upper()
    return {
        'batch_index': batch.batch_index,
        'batch_scope': build_batch_scope_summary(batch=batch),
        'error_tier': classification.tier.value,
        'severity': classification.severity.value,
        'code': code,
        'exception_type': type(error).__name__,
        'message': str(error),
        'retry_count': retry_count,
    }


def build_batch_scope_summary(*, batch: EvaluationAnalysisBatch) -> dict[str, object]:
    if batch.has_historical_scope:
        return {
            'kind': 'historical_records',
            'historical_record_id_range': {
                'start': int(batch.historical_record_id_start),
                'end': int(batch.historical_record_id_end),
            },
        }
    if batch.has_live_scope:
        return {
            'kind': 'live_submissions',
            'response_id_range': {
                'start': int(batch.response_id_start),
                'end': int(batch.response_id_end),
            },
        }
    return {'kind': 'unknown'}


def _build_issue_title(*, code: str, stage: str | None) -> str:
    if code == 'analysis_enqueue_failed':
        return 'Run could not enter the worker queue'
    if code == 'analysis_orchestration_failed':
        return 'Run stopped before completion'
    if code == 'ANALYSIS_BATCH_TRANSIENT_FAILURE':
        return 'Part of the run timed out and was skipped'
    if code == 'ANALYSIS_BATCH_PERMANENT_FAILURE':
        return 'Part of the run could not be analyzed'
    if code == 'analysis_run_escalated_to_failed':
        return 'Run was marked for a controlled rerun'
    if stage == 'preflight':
        return 'Run configuration needs attention'
    return 'Analysis run needs attention'


def _build_issue_summary(*, code: str, message: str, stage: str | None) -> str:
    normalized_message = message.strip()
    if code == 'analysis_enqueue_failed':
        return (
            'The system could not send this analysis run to the background workers. '
            'No processing started.'
        )
    if code == 'analysis_orchestration_failed':
        return 'The run stopped before all batches could finish.'
    if code == 'ANALYSIS_BATCH_TRANSIENT_FAILURE':
        return (
            'One batch exceeded its processing window or hit a temporary worker problem. '
            'The rest of the run may still be usable.'
        )
    if code == 'ANALYSIS_BATCH_PERMANENT_FAILURE':
        return 'One batch contains records that the system could not process safely.'
    if code == 'analysis_run_escalated_to_failed':
        return 'A university admin intentionally moved this partial run back to failed status.'
    if stage == 'preflight':
        return (
            normalized_message
            or 'The run could not start because required assets or inputs are unavailable.'
        )
    return normalized_message or 'The run recorded an issue that needs review.'


def _build_issue_recommended_action(*, code: str, stage: str | None) -> str:
    if code == 'analysis_enqueue_failed':
        return (
            'Retry the run. If this keeps happening, ask technical support to check '
            'the queue workers.'
        )
    if code == 'analysis_orchestration_failed':
        return 'Retry the run. If it fails again, review worker logs for the same timestamp.'
    if code == 'ANALYSIS_BATCH_TRANSIENT_FAILURE':
        return (
            'Retry the run. If the same batch keeps failing, contact technical '
            'support with the run details.'
        )
    if code == 'ANALYSIS_BATCH_PERMANENT_FAILURE':
        return 'Review the affected data and correct invalid records before rerunning.'
    if code == 'analysis_run_escalated_to_failed':
        return 'Rerun the analysis when you are ready.'
    if stage == 'preflight':
        return 'Resolve the listed setup issue, then rerun the analysis.'
    return 'Review the run details and retry if needed.'


def _build_issue_severity(*, code: str, stage: str | None, entry: dict[str, object]) -> str:
    raw = str(entry.get('severity') or '').strip().lower()
    if raw in {'low', 'medium', 'high'}:
        return raw
    if code in {'analysis_enqueue_failed', 'analysis_orchestration_failed'}:
        return 'high'
    if code == 'analysis_run_escalated_to_failed':
        return 'medium'
    if stage == 'preflight':
        return 'high'
    return 'medium'


def build_admin_issue(entry: dict[str, object]) -> AnalysisAdminIssue:
    code = str(entry.get('code') or 'analysis_run_issue').strip()
    stage = str(entry.get('stage') or '').strip() or None
    message = str(entry.get('message') or '').strip()
    technical_details = dict(entry)
    affected_batch = technical_details.get('batch_index')
    if not isinstance(affected_batch, int):
        affected_batch = None
    return AnalysisAdminIssue(
        severity=_build_issue_severity(code=code, stage=stage, entry=entry),
        title=_build_issue_title(code=code, stage=stage),
        summary=_build_issue_summary(code=code, message=message, stage=stage),
        recommended_action=_build_issue_recommended_action(code=code, stage=stage),
        affected_batch=affected_batch,
        technical_code=code,
        technical_details=technical_details,
    )


def is_terminal_run_status(status: AnalysisRunStatus) -> bool:
    return status in {
        AnalysisRunStatus.COMPLETED,
        AnalysisRunStatus.COMPLETED_PARTIAL,
        AnalysisRunStatus.FAILED,
    }


def can_retrigger_run(status: AnalysisRunStatus) -> bool:
    return status is AnalysisRunStatus.FAILED


def run_has_incomplete_results_warning(status: AnalysisRunStatus) -> bool:
    return status is AnalysisRunStatus.COMPLETED_PARTIAL


def normalize_analysis_run_record_datetime(value: datetime) -> datetime:
    """Normalize persisted analysis-run timestamps into Manila time.

    MySQL returns `DATETIME` wall-clock values without `tzinfo` even though the app writes them
    in Manila time. Treating those naive values as UTC would shift stale-run detection forward by
    eight hours and suppress valid restart recovery.
    """

    if value.tzinfo is None or value.tzinfo.utcoffset(value) is None:
        return value.replace(tzinfo=PREFERRED_TIMEZONE)
    return ensure_timezone(value, target=PREFERRED_TIMEZONE)


def _period_load_options():
    return (
        selectinload(EvaluationAnalysisRun.batches),
        selectinload(EvaluationAnalysisRun.period)
        .selectinload(EvaluationPeriod.term)
        .selectinload(SchoolTerm.school_year),
        selectinload(EvaluationAnalysisRun.timeframe)
        .selectinload(EvaluationAnalysisTimeframe.source_archive)
        .selectinload(HistoricalEvaluationArchive.template),
        selectinload(EvaluationAnalysisRun.timeframe)
        .selectinload(EvaluationAnalysisTimeframe.source_archive)
        .selectinload(HistoricalEvaluationArchive.template_version),
        selectinload(EvaluationAnalysisRun.timeframe)
        .selectinload(EvaluationAnalysisTimeframe.source_period)
        .selectinload(EvaluationPeriod.term)
        .selectinload(SchoolTerm.school_year),
    )


def _list_run_load_options():
    return (
        selectinload(EvaluationAnalysisRun.period)
        .selectinload(EvaluationPeriod.term)
        .selectinload(SchoolTerm.school_year),
        selectinload(EvaluationAnalysisRun.timeframe)
        .selectinload(EvaluationAnalysisTimeframe.source_archive)
        .selectinload(HistoricalEvaluationArchive.template),
        selectinload(EvaluationAnalysisRun.timeframe)
        .selectinload(EvaluationAnalysisTimeframe.source_archive)
        .selectinload(HistoricalEvaluationArchive.template_version),
        selectinload(EvaluationAnalysisRun.timeframe)
        .selectinload(EvaluationAnalysisTimeframe.source_period)
        .selectinload(EvaluationPeriod.term)
        .selectinload(SchoolTerm.school_year),
    )


def _term_school_year_label(term: SchoolTerm | None) -> str:
    if term is None:
        return ''
    if term.school_year is None:
        return f'School Year {term.school_year_id}'
    return f'AY {term.school_year.year_start} - {term.school_year.year_end}'


def _term_semester_label(term: SchoolTerm | None) -> str:
    if term is None:
        return ''
    return term.semester.value if hasattr(term.semester, 'value') else str(term.semester)


def _assessment_period_label(value: str | None) -> str:
    normalized = str(value or '').strip().lower()
    if normalized == 'midterm':
        return 'Midterm'
    if normalized == 'final':
        return 'Finals'
    return str(value or 'evaluation').replace('_', ' ').title()


def _period_labels(period: EvaluationPeriod | None) -> tuple[str, str, str]:
    if period is None:
        return ('Evaluation', '', '')

    summary_snapshot = period.summary_snapshot if isinstance(period.summary_snapshot, dict) else {}
    school_year_label = str(summary_snapshot.get('school_year_label') or '').strip()
    semester = str(summary_snapshot.get('semester') or '').strip()
    if not school_year_label:
        school_year_label = _term_school_year_label(period.term)
    if not semester:
        semester = _term_semester_label(period.term)
    assessment_label = str(summary_snapshot.get('assessment_period_label') or '').strip()
    if not assessment_label:
        assessment_label = _assessment_period_label(period.assessment_period)
    fragments = [fragment for fragment in (school_year_label, semester) if fragment]
    period_label = assessment_label
    if fragments:
        period_label = f'{assessment_label} evaluation for {" · ".join(fragments)}'
    else:
        period_label = f'{assessment_label} evaluation'
    return period_label, school_year_label, semester


def _run_labels(run: EvaluationAnalysisRun) -> tuple[str, str, str]:
    if run.timeframe.source_kind is AnalysisTimeframeSourceKind.HISTORICAL_ARCHIVE:
        labels = timeframe_labels_from_record(run.timeframe)
        return (
            labels.period_label,
            labels.school_year_display_label,
            labels.term_label or '',
        )
    return _period_labels(run.period)


def _run_assessment_period_value(run: EvaluationAnalysisRun) -> str | None:
    if run.timeframe.source_kind is AnalysisTimeframeSourceKind.HISTORICAL_ARCHIVE:
        return run.timeframe.assessment_period
    return run.period.assessment_period if run.period is not None else None


def _distinct_non_empty(values: list[str]) -> tuple[str, ...]:
    ordered = dict.fromkeys(value for value in values if value)
    return tuple(ordered.keys())


def _normalize_run_filter(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = value.strip()
    return normalized or None


def _trimmed_non_empty_sql(value):
    return func.nullif(func.trim(value), '')


def _school_year_display_label_sql(value):
    trimmed_value = func.trim(value)
    return case(
        (value.is_(None), None),
        (trimmed_value == '', None),
        (trimmed_value.like('AY %'), trimmed_value),
        (trimmed_value.like('____-____'), literal('AY ') + func.replace(trimmed_value, '-', ' - ')),
        else_=trimmed_value,
    )


def _run_list_label_expressions():
    snapshot_school_year_label = _trimmed_non_empty_sql(
        EvaluationPeriod.summary_snapshot['school_year_label'].as_string()
    )
    snapshot_semester_label = _trimmed_non_empty_sql(
        EvaluationPeriod.summary_snapshot['semester'].as_string()
    )
    snapshot_assessment_label = _trimmed_non_empty_sql(
        EvaluationPeriod.summary_snapshot['assessment_period_label'].as_string()
    )
    timeframe_school_year_display = _school_year_display_label_sql(
        EvaluationAnalysisTimeframe.academic_year_label
    )
    live_school_year_display = func.coalesce(
        snapshot_school_year_label,
        case(
            (
                SchoolYear.id.is_not(None),
                literal('AY ')
                + cast(SchoolYear.year_start, String)
                + literal(' - ')
                + cast(SchoolYear.year_end, String),
            ),
            else_=None,
        ),
        timeframe_school_year_display,
    )
    school_year_display = case(
        (
            EvaluationAnalysisTimeframe.source_kind == AnalysisTimeframeSourceKind.LIVE_PERIOD,
            live_school_year_display,
        ),
        else_=timeframe_school_year_display,
    )
    semester_display = case(
        (
            EvaluationAnalysisTimeframe.source_kind == AnalysisTimeframeSourceKind.LIVE_PERIOD,
            func.coalesce(
                snapshot_semester_label,
                cast(SchoolTerm.semester, String),
                _trimmed_non_empty_sql(EvaluationAnalysisTimeframe.term_label),
            ),
        ),
        else_=_trimmed_non_empty_sql(EvaluationAnalysisTimeframe.term_label),
    )
    assessment_period_value = case(
        (
            EvaluationAnalysisTimeframe.source_kind == AnalysisTimeframeSourceKind.LIVE_PERIOD,
            EvaluationPeriod.assessment_period,
        ),
        else_=EvaluationAnalysisTimeframe.assessment_period,
    )
    derived_assessment_label = case(
        (func.lower(assessment_period_value) == 'midterm', 'Midterm'),
        (func.lower(assessment_period_value) == 'final', 'Finals'),
        else_=assessment_period_value,
    )
    assessment_period_label = case(
        (
            EvaluationAnalysisTimeframe.source_kind == AnalysisTimeframeSourceKind.LIVE_PERIOD,
            func.coalesce(snapshot_assessment_label, derived_assessment_label),
        ),
        else_=derived_assessment_label,
    )
    return (
        school_year_display,
        semester_display,
        assessment_period_value,
        assessment_period_label,
    )


def _build_run_list_search_filter(
    search: str | None,
    *,
    school_year_label,
    semester,
    assessment_period,
    assessment_period_label,
):
    normalized_search = _normalize_run_filter(search)
    if normalized_search is None:
        return None
    tokens = [token for token in normalized_search.split() if token]
    if not tokens:
        return None

    return and_(
        *[
            or_(
                school_year_label.ilike(f'%{token}%'),
                semester.ilike(f'%{token}%'),
                assessment_period.ilike(f'%{token}%'),
                assessment_period_label.ilike(f'%{token}%'),
            )
            for token in tokens
        ]
    )


def _run_matches_list_filters(
    *,
    run: EvaluationAnalysisRun,
    period_label: str,
    school_year_label: str,
    semester: str,
    search: str | None,
    school_year_filter: str | None,
    semester_filter: str | None,
    assessment_period_filter: str | None,
    status_filter: AnalysisRunStatus | None,
) -> bool:
    if school_year_filter and school_year_label != school_year_filter:
        return False
    if semester_filter and semester != semester_filter:
        return False
    assessment_period_value = _run_assessment_period_value(run)
    if assessment_period_filter and assessment_period_value != assessment_period_filter:
        return False
    if status_filter is not None and run.status is not status_filter:
        return False
    if not search:
        return True
    haystack = ' '.join(
        fragment.lower()
        for fragment in (
            period_label,
            school_year_label,
            semester,
            assessment_period_value or '',
            _assessment_period_label(assessment_period_value),
        )
        if fragment
    )
    return search.lower() in haystack


class EvaluationAnalysisRunService(BaseEvaluationService):
    async def list_watchdog_run_ids(self) -> tuple[int, ...]:
        run_ids = (
            (
                await self.session.execute(
                    select(EvaluationAnalysisRun.id)
                    .where(
                        EvaluationAnalysisRun.status.in_(
                            (AnalysisRunStatus.PENDING, AnalysisRunStatus.IN_PROGRESS)
                        )
                    )
                    .order_by(
                        EvaluationAnalysisRun.triggered_at.asc(), EvaluationAnalysisRun.id.asc()
                    )
                )
            )
            .scalars()
            .all()
        )
        return tuple(int(run_id) for run_id in run_ids)

    async def list_startup_reconciliation_candidates(
        self,
        *,
        cutover_at: datetime,
        stale_in_progress_before: datetime,
        stale_batch_in_progress_before: datetime,
    ) -> tuple[AnalysisStartupReconciliationCandidate, ...]:
        live_stmt = (
            select(
                EvaluationPeriod.id,
                EvaluationPeriod.end_at,
                EvaluationAnalysisRun.id,
                EvaluationAnalysisRun.status,
                EvaluationAnalysisRun.started_at,
            )
            .outerjoin(
                EvaluationAnalysisRun,
                EvaluationAnalysisRun.period_id == EvaluationPeriod.id,
            )
            .where(
                EvaluationPeriod.state == PeriodState.ENDED,
                EvaluationPeriod.end_at >= cutover_at,
                or_(
                    EvaluationAnalysisRun.id.is_(None),
                    EvaluationAnalysisRun.status == AnalysisRunStatus.PENDING,
                    EvaluationAnalysisRun.status == AnalysisRunStatus.IN_PROGRESS,
                ),
            )
            .order_by(EvaluationPeriod.end_at.asc(), EvaluationPeriod.id.asc())
        )
        rows = (await self.session.execute(live_stmt)).all()
        candidates: list[AnalysisStartupReconciliationCandidate] = []
        for period_id, period_end_at, run_id, run_status, started_at in rows:
            if run_id is None or run_status is AnalysisRunStatus.PENDING:
                candidates.append(
                    AnalysisStartupReconciliationCandidate(
                        period_id=period_id,
                        period_end_at=period_end_at,
                        run_id=int(run_id or 0),
                        run_status=run_status,
                        source_kind=AnalysisTimeframeSourceKind.LIVE_PERIOD,
                    )
                )
                continue
            if run_status is not AnalysisRunStatus.IN_PROGRESS:
                continue

            run = await self.get_run_for_period(period_id=period_id)
            if run is None:
                continue
            if not run.batches:
                if (
                    started_at is not None
                    and normalize_analysis_run_record_datetime(started_at)
                    > stale_in_progress_before
                ):
                    continue
            else:
                has_pending_batches = any(
                    batch.status is AnalysisBatchStatus.PENDING for batch in run.batches
                )
                has_stale_in_progress_batches = any(
                    batch.status is AnalysisBatchStatus.IN_PROGRESS
                    and (
                        batch.started_at is None
                        or normalize_analysis_run_record_datetime(batch.started_at)
                        <= stale_batch_in_progress_before
                    )
                    for batch in run.batches
                )
                has_fresh_in_progress_batches = any(
                    batch.status is AnalysisBatchStatus.IN_PROGRESS
                    and batch.started_at is not None
                    and normalize_analysis_run_record_datetime(batch.started_at)
                    > stale_batch_in_progress_before
                    for batch in run.batches
                )
                if has_fresh_in_progress_batches and not (
                    has_pending_batches or has_stale_in_progress_batches
                ):
                    continue
            candidates.append(
                AnalysisStartupReconciliationCandidate(
                    period_id=period_id,
                    period_end_at=period_end_at,
                    run_id=int(run_id),
                    run_status=run_status,
                    source_kind=AnalysisTimeframeSourceKind.LIVE_PERIOD,
                )
            )

        historical_stmt = (
            select(
                EvaluationAnalysisRun.id,
                EvaluationAnalysisRun.status,
                EvaluationAnalysisRun.started_at,
            )
            .join(
                EvaluationAnalysisTimeframe,
                EvaluationAnalysisTimeframe.id == EvaluationAnalysisRun.timeframe_id,
            )
            .where(
                EvaluationAnalysisTimeframe.source_kind
                == AnalysisTimeframeSourceKind.HISTORICAL_ARCHIVE,
                EvaluationAnalysisRun.triggered_at >= cutover_at,
                EvaluationAnalysisRun.status.in_(
                    (AnalysisRunStatus.PENDING, AnalysisRunStatus.IN_PROGRESS)
                ),
            )
            .order_by(EvaluationAnalysisRun.triggered_at.asc(), EvaluationAnalysisRun.id.asc())
        )
        historical_rows = (await self.session.execute(historical_stmt)).all()
        for run_id, run_status, started_at in historical_rows:
            if run_status is AnalysisRunStatus.IN_PROGRESS and (
                started_at is not None
                and normalize_analysis_run_record_datetime(started_at) > stale_in_progress_before
            ):
                continue
            candidates.append(
                AnalysisStartupReconciliationCandidate(
                    period_id=None,
                    period_end_at=None,
                    run_id=int(run_id),
                    run_status=run_status,
                    source_kind=AnalysisTimeframeSourceKind.HISTORICAL_ARCHIVE,
                )
            )
        return tuple(candidates)

    async def get_run_for_period(
        self,
        *,
        period_id: int,
        for_update: bool = False,
    ) -> EvaluationAnalysisRun | None:
        stmt = (
            select(EvaluationAnalysisRun)
            .options(*_period_load_options())
            .execution_options(populate_existing=True)
            .where(EvaluationAnalysisRun.period_id == period_id)
        )
        if for_update:
            stmt = stmt.with_for_update()
        return await self.session.scalar(stmt)

    async def get_run_for_archive(
        self,
        *,
        archive_id: int,
        for_update: bool = False,
    ) -> EvaluationAnalysisRun | None:
        stmt = (
            select(EvaluationAnalysisRun)
            .join(
                EvaluationAnalysisTimeframe,
                EvaluationAnalysisTimeframe.id == EvaluationAnalysisRun.timeframe_id,
            )
            .options(*_period_load_options())
            .execution_options(populate_existing=True)
            .where(EvaluationAnalysisTimeframe.source_archive_id == archive_id)
        )
        if for_update:
            stmt = stmt.with_for_update()
        return await self.session.scalar(stmt)

    async def ensure_pending_run(
        self,
        *,
        period: EvaluationPeriod,
    ) -> AnalysisRunCreationResult:
        existing_run = await self.get_run_for_period(period_id=period.id, for_update=True)
        if existing_run is not None:
            return AnalysisRunCreationResult(run=existing_run, created=False)

        timeframe = await EvaluationAnalysisTimeframeService(
            session=self.session,
            settings=self.settings,
        ).get_or_create_for_period(period=period)
        run = EvaluationAnalysisRun(
            period_id=period.id,
            timeframe_id=timeframe.id,
            status=AnalysisRunStatus.PENDING,
            batch_size=self.settings.analysis_pipeline_batch_size,
            source_record_count=0,
            triggered_at=now(),
        )
        self.session.add(run)
        await self.session.flush()
        return AnalysisRunCreationResult(run=run, created=True)

    async def ensure_pending_run_for_archive(
        self,
        *,
        archive: HistoricalEvaluationArchive,
    ) -> AnalysisRunCreationResult:
        existing_run = await self.get_run_for_archive(archive_id=archive.id, for_update=True)
        if existing_run is not None:
            return AnalysisRunCreationResult(run=existing_run, created=False)

        timeframe = await EvaluationAnalysisTimeframeService(
            session=self.session,
            settings=self.settings,
        ).get_or_create_for_archive(archive=archive)
        run = EvaluationAnalysisRun(
            period_id=None,
            timeframe_id=timeframe.id,
            status=AnalysisRunStatus.PENDING,
            batch_size=self.settings.analysis_pipeline_batch_size,
            source_record_count=0,
            triggered_at=now(),
        )
        self.session.add(run)
        await self.session.flush()
        return AnalysisRunCreationResult(run=run, created=True)

    async def ensure_run_for_period(self, *, period_id: int) -> AnalysisRunTriggerResult:
        period = await self._load_period_for_trigger(period_id=period_id)
        if period is None:
            return AnalysisRunTriggerResult(action='missing', run_id=None, status=None)
        if period.state is not PeriodState.ENDED:
            return AnalysisRunTriggerResult(
                action='ineligible_period_state',
                run_id=None,
                status=None,
            )

        existing_run = await self._load_run_by_period_for_update(period_id=period_id)
        if existing_run is not None:
            return AnalysisRunTriggerResult(
                action='duplicate',
                run_id=existing_run.id,
                status=existing_run.status,
            )

        timeframe = await EvaluationAnalysisTimeframeService(
            session=self.session,
            settings=self.settings,
        ).get_or_create_for_period(period=period)
        run = EvaluationAnalysisRun(
            period_id=period.id,
            timeframe_id=timeframe.id,
            status=AnalysisRunStatus.PENDING,
            batch_size=self.settings.analysis_pipeline_batch_size,
            source_record_count=0,
            triggered_at=now(),
        )
        self.session.add(run)
        await self.session.commit()
        await self.session.refresh(run)
        return AnalysisRunTriggerResult(
            action='created',
            run_id=run.id,
            status=run.status,
        )

    async def load_run_for_processing(self, *, run_id: int) -> EvaluationAnalysisRun | None:
        stmt = (
            select(EvaluationAnalysisRun)
            .options(*_period_load_options())
            .execution_options(populate_existing=True)
            .where(EvaluationAnalysisRun.id == run_id)
            .with_for_update()
        )
        return await self.session.scalar(stmt)

    async def get_run_by_id(
        self,
        *,
        run_id: int,
        for_update: bool = False,
    ) -> EvaluationAnalysisRun | None:
        stmt = (
            select(EvaluationAnalysisRun)
            .options(*_period_load_options())
            .execution_options(populate_existing=True)
            .where(EvaluationAnalysisRun.id == run_id)
        )
        if for_update:
            stmt = stmt.with_for_update()
        return await self.session.scalar(stmt)

    async def list_runs_for_university(
        self,
        *,
        university_id: int,
        page: int,
        page_size: int,
        search: str | None = None,
        school_year_label: str | None = None,
        semester: str | None = None,
        assessment_period: str | None = None,
        status: AnalysisRunStatus | None = None,
    ) -> AnalysisRunListResult:
        (
            resolved_school_year_label,
            resolved_semester_label,
            resolved_assessment_period,
            resolved_assessment_period_label,
        ) = _run_list_label_expressions()
        filter_metadata = AnalysisRunFilterMetadata(
            school_year_labels=_distinct_non_empty(
                [
                    str(label or '').strip()
                    for label in (
                        await self.session.execute(
                            select(resolved_school_year_label)
                            .select_from(EvaluationAnalysisRun)
                            .join(
                                EvaluationAnalysisTimeframe,
                                EvaluationAnalysisTimeframe.id
                                == EvaluationAnalysisRun.timeframe_id,
                            )
                            .outerjoin(
                                EvaluationPeriod,
                                EvaluationPeriod.id == EvaluationAnalysisRun.period_id,
                            )
                            .outerjoin(SchoolTerm, SchoolTerm.id == EvaluationPeriod.term_id)
                            .outerjoin(
                                SchoolYear,
                                SchoolYear.id == SchoolTerm.school_year_id,
                            )
                            .where(EvaluationAnalysisTimeframe.university_id == university_id)
                            .distinct()
                            .order_by(resolved_school_year_label.asc())
                        )
                    )
                    .scalars()
                    .all()
                ]
            ),
            semesters=_distinct_non_empty(
                [
                    str(label or '').strip()
                    for label in (
                        await self.session.execute(
                            select(resolved_semester_label)
                            .select_from(EvaluationAnalysisRun)
                            .join(
                                EvaluationAnalysisTimeframe,
                                EvaluationAnalysisTimeframe.id
                                == EvaluationAnalysisRun.timeframe_id,
                            )
                            .outerjoin(
                                EvaluationPeriod,
                                EvaluationPeriod.id == EvaluationAnalysisRun.period_id,
                            )
                            .outerjoin(SchoolTerm, SchoolTerm.id == EvaluationPeriod.term_id)
                            .outerjoin(
                                SchoolYear,
                                SchoolYear.id == SchoolTerm.school_year_id,
                            )
                            .where(EvaluationAnalysisTimeframe.university_id == university_id)
                            .distinct()
                            .order_by(resolved_semester_label.asc())
                        )
                    )
                    .scalars()
                    .all()
                ]
            ),
        )

        filters = [EvaluationAnalysisTimeframe.university_id == university_id]
        normalized_school_year = _normalize_run_filter(school_year_label)
        if normalized_school_year is not None:
            filters.append(resolved_school_year_label == normalized_school_year)
        normalized_semester = _normalize_run_filter(semester)
        if normalized_semester is not None:
            filters.append(resolved_semester_label == normalized_semester)
        normalized_assessment_period = _normalize_run_filter(assessment_period)
        if normalized_assessment_period is not None:
            filters.append(resolved_assessment_period == normalized_assessment_period)
        if status is not None:
            filters.append(EvaluationAnalysisRun.status == status)
        search_filter = _build_run_list_search_filter(
            search,
            school_year_label=resolved_school_year_label,
            semester=resolved_semester_label,
            assessment_period=resolved_assessment_period,
            assessment_period_label=resolved_assessment_period_label,
        )
        if search_filter is not None:
            filters.append(search_filter)

        total = int(
            await self.session.scalar(
                select(func.count(EvaluationAnalysisRun.id))
                .select_from(EvaluationAnalysisRun)
                .join(
                    EvaluationAnalysisTimeframe,
                    EvaluationAnalysisTimeframe.id == EvaluationAnalysisRun.timeframe_id,
                )
                .outerjoin(EvaluationPeriod, EvaluationPeriod.id == EvaluationAnalysisRun.period_id)
                .outerjoin(SchoolTerm, SchoolTerm.id == EvaluationPeriod.term_id)
                .outerjoin(SchoolYear, SchoolYear.id == SchoolTerm.school_year_id)
                .where(*filters)
            )
            or 0
        )
        page_run_ids = [
            int(run_id)
            for run_id in (
                (
                    await self.session.execute(
                        select(EvaluationAnalysisRun.id)
                        .select_from(EvaluationAnalysisRun)
                        .join(
                            EvaluationAnalysisTimeframe,
                            EvaluationAnalysisTimeframe.id == EvaluationAnalysisRun.timeframe_id,
                        )
                        .outerjoin(
                            EvaluationPeriod,
                            EvaluationPeriod.id == EvaluationAnalysisRun.period_id,
                        )
                        .outerjoin(SchoolTerm, SchoolTerm.id == EvaluationPeriod.term_id)
                        .outerjoin(SchoolYear, SchoolYear.id == SchoolTerm.school_year_id)
                        .where(*filters)
                        .order_by(
                            EvaluationAnalysisRun.triggered_at.desc(),
                            EvaluationAnalysisRun.id.desc(),
                        )
                        .offset(max(page - 1, 0) * page_size)
                        .limit(page_size)
                    )
                )
                .scalars()
                .all()
            )
        ]
        if not page_run_ids:
            return AnalysisRunListResult(
                items=tuple(),
                total=total,
                filters=filter_metadata,
            )

        page_runs = (
            (
                await self.session.execute(
                    select(EvaluationAnalysisRun)
                    .options(*_list_run_load_options())
                    .where(EvaluationAnalysisRun.id.in_(page_run_ids))
                )
            )
            .scalars()
            .all()
        )
        runs_by_id = {int(run.id): run for run in page_runs}
        ordered_runs = [runs_by_id[run_id] for run_id in page_run_ids if run_id in runs_by_id]
        counts = await self._load_run_volume_counts(run_ids=page_run_ids, runs=ordered_runs)
        items: list[AnalysisRunListItem] = []
        for run in ordered_runs:
            period_label, resolved_school_year, resolved_semester = _run_labels(run)
            submission_count, qualitative_response_count = counts.get(run.id, (0, 0))
            items.append(
                AnalysisRunListItem(
                    run=run,
                    timeframe_id=int(run.timeframe_id),
                    source_kind=run.timeframe.source_kind,
                    archive_id=(
                        int(run.timeframe.source_archive_id)
                        if run.timeframe.source_archive_id is not None
                        else None
                    ),
                    period_label=period_label,
                    school_year_label=resolved_school_year,
                    semester=resolved_semester,
                    submission_count=submission_count,
                    qualitative_response_count=qualitative_response_count,
                )
            )
        return AnalysisRunListResult(
            items=tuple(items),
            total=total,
            filters=filter_metadata,
        )

    async def get_run_detail_for_university(
        self,
        *,
        run_id: int,
        university_id: int,
        for_update: bool = False,
    ) -> AnalysisRunDetail | None:
        run = await self.get_run_by_id(run_id=run_id, for_update=for_update)
        if run is None or int(run.timeframe.university_id) != int(university_id):
            return None

        response_fallback_rows = (
            await self.session.execute(
                select(
                    EvaluationAnalysisQualitativeResponse.analysis_source,
                    func.count(EvaluationAnalysisQualitativeResponse.id),
                )
                .where(
                    EvaluationAnalysisQualitativeResponse.run_id == run.id,
                    EvaluationAnalysisQualitativeResponse.analysis_source.in_(
                        (AnalysisSource.GEMINI, AnalysisSource.PRIMARY_FALLBACK)
                    ),
                )
                .group_by(EvaluationAnalysisQualitativeResponse.analysis_source)
            )
        ).all()
        keyphrase_fallback_rows = (
            await self.session.execute(
                select(
                    EvaluationAnalysisKeyphrase.analysis_source,
                    func.count(EvaluationAnalysisKeyphrase.id),
                )
                .join(
                    EvaluationAnalysisQualitativeResponse,
                    EvaluationAnalysisQualitativeResponse.id
                    == EvaluationAnalysisKeyphrase.qualitative_response_id,
                )
                .where(
                    EvaluationAnalysisQualitativeResponse.run_id == run.id,
                    EvaluationAnalysisKeyphrase.analysis_source.in_(
                        (AnalysisSource.GEMINI, AnalysisSource.PRIMARY_FALLBACK)
                    ),
                )
                .group_by(EvaluationAnalysisKeyphrase.analysis_source)
            )
        ).all()

        response_counts = {
            AnalysisSource(source): int(count)
            for source, count in response_fallback_rows
            if source is not None
        }
        keyphrase_counts = {
            AnalysisSource(source): int(count)
            for source, count in keyphrase_fallback_rows
            if source is not None
        }
        run_volume_counts = await self._load_run_volume_counts(run_ids=[run.id], runs=[run])
        submission_count, qualitative_response_count = run_volume_counts.get(run.id, (0, 0))
        return self.build_run_detail(
            run=run,
            fallback_counts=AnalysisRunFallbackCounts(
                response_gemini_count=response_counts.get(AnalysisSource.GEMINI, 0),
                response_primary_fallback_count=response_counts.get(
                    AnalysisSource.PRIMARY_FALLBACK, 0
                ),
                keyphrase_gemini_count=keyphrase_counts.get(AnalysisSource.GEMINI, 0),
                keyphrase_primary_fallback_count=keyphrase_counts.get(
                    AnalysisSource.PRIMARY_FALLBACK, 0
                ),
            ),
            submission_count=submission_count,
            qualitative_response_count=qualitative_response_count,
        )

    async def _load_run_volume_counts(
        self,
        *,
        run_ids: list[int],
        runs: list[EvaluationAnalysisRun] | None = None,
    ) -> dict[int, tuple[int, int]]:
        if not run_ids:
            return {}

        qualitative_rows = (
            await self.session.execute(
                select(
                    EvaluationAnalysisQualitativeResponse.run_id,
                    func.count(EvaluationAnalysisQualitativeResponse.id),
                )
                .where(EvaluationAnalysisQualitativeResponse.run_id.in_(run_ids))
                .group_by(EvaluationAnalysisQualitativeResponse.run_id)
            )
        ).all()

        submission_counts: dict[int, int] = {}
        if runs is not None:
            submission_counts = {
                int(run.id): int(run.source_record_count or 0)
                for run in runs
                if int(run.id) in run_ids
            }
        else:
            submission_rows = (
                await self.session.execute(
                    select(
                        EvaluationAnalysisRun.id,
                        EvaluationAnalysisRun.source_record_count,
                    ).where(EvaluationAnalysisRun.id.in_(run_ids))
                )
            ).all()
            submission_counts = {int(run_id): int(count or 0) for run_id, count in submission_rows}
        qualitative_counts = {int(run_id): int(count) for run_id, count in qualitative_rows}
        return {
            run_id: (
                submission_counts.get(run_id, 0),
                qualitative_counts.get(run_id, 0),
            )
            for run_id in run_ids
        }

    def reset_run_for_rerun(self, *, run: EvaluationAnalysisRun) -> None:
        if run.status is not AnalysisRunStatus.FAILED:
            raise AnalysisRunAdminError(
                'Only failed analysis runs can be re-triggered.',
                code='ANALYSIS_RUN_RERUN_NOT_ALLOWED',
                status_code=409,
                meta={'status': run.status.value},
            )
        ensure_run_status_transition(run.status, AnalysisRunStatus.PENDING)
        run.status = AnalysisRunStatus.PENDING
        run.form_config_type = None
        run.score_composition = None
        run.batch_size = self.settings.analysis_pipeline_batch_size
        run.batch_count = 0
        run.source_record_count = 0
        run.batches_completed = 0
        run.batches_skipped = 0
        run.no_responses = False
        run.weight_normalization_applied = False
        run.original_weights = None
        run.normalized_weights = None
        run.faculty_with_no_results = None
        run.error_summary = None
        run.triggered_at = now()
        run.started_at = None
        run.completed_at = None

    def escalate_partial_run_to_failed(
        self,
        *,
        run: EvaluationAnalysisRun,
        actor_user_id: int,
    ) -> None:
        if run.status is not AnalysisRunStatus.COMPLETED_PARTIAL:
            raise AnalysisRunAdminError(
                'Only completed-partial analysis runs can be escalated to failed.',
                code='ANALYSIS_RUN_ESCALATION_NOT_ALLOWED',
                status_code=409,
                meta={'status': run.status.value},
            )
        escalation_event = {
            'stage': 'admin_escalation',
            'code': 'analysis_run_escalated_to_failed',
            'message': 'University admin escalated the run to failed for a controlled rerun.',
            'actor_user_id': actor_user_id,
            'escalated_at': now().isoformat(),
            'previous_status': AnalysisRunStatus.COMPLETED_PARTIAL.value,
        }
        run.error_summary = [*(run.error_summary or []), escalation_event]
        run.status = AnalysisRunStatus.FAILED
        run.completed_at = now()

    def mark_in_progress(self, run: EvaluationAnalysisRun) -> None:
        if run.status in {AnalysisRunStatus.PENDING, AnalysisRunStatus.FAILED}:
            run.status = AnalysisRunStatus.IN_PROGRESS
        if run.started_at is None:
            run.started_at = now()

    async def begin_run(self, *, run: EvaluationAnalysisRun) -> None:
        self.mark_in_progress(run)
        await self.session.commit()

    def apply_preflight_result(
        self,
        *,
        run: EvaluationAnalysisRun,
        preflight: AnalysisPreflightResult,
    ) -> None:
        run.form_config_type = preflight.form_config_type
        run.score_composition = preflight.score_composition
        run.batch_size = self.settings.analysis_pipeline_batch_size
        run.batch_count = preflight.batch_count
        run.source_record_count = len(preflight.submission_ids)
        run.no_responses = preflight.no_responses
        run.weight_normalization_applied = preflight.weight_normalization_applied
        run.original_weights = preflight.original_weights
        run.normalized_weights = preflight.normalized_weights

    async def mark_preflight_failed(
        self,
        *,
        run: EvaluationAnalysisRun,
        error: AnalysisPreflightError,
    ) -> None:
        run.status = AnalysisRunStatus.FAILED
        run.completed_at = now()
        run.error_summary = [error.to_error_summary()]
        await self.session.commit()

    def mark_no_response_success(self, run: EvaluationAnalysisRun) -> None:
        run.status = AnalysisRunStatus.COMPLETED
        run.completed_at = now()
        run.batch_count = 0
        run.source_record_count = 0
        run.batches_completed = 0
        run.batches_skipped = 0
        run.no_responses = True

    async def persist_no_response_success(self, *, run: EvaluationAnalysisRun) -> None:
        self.mark_no_response_success(run)
        await self.session.commit()

    def prepare_run_for_processing(self, *, run: EvaluationAnalysisRun) -> None:
        run.status = AnalysisRunStatus.IN_PROGRESS
        run.started_at = now()
        run.completed_at = None
        run.error_summary = None

    async def clear_batches(self, *, run: EvaluationAnalysisRun) -> None:
        for batch in list(run.batches):
            await self.session.delete(batch)
        run.batches.clear()
        await self.session.flush()
        run.batch_count = 0
        run.batches_completed = 0
        run.batches_skipped = 0

    async def ensure_stub_batches(
        self,
        *,
        run: EvaluationAnalysisRun,
        submission_ids: tuple[int, ...],
    ) -> list[EvaluationAnalysisBatch]:
        expected_submission_ranges = [
            submission_ids[start : start + self.settings.analysis_pipeline_batch_size]
            for start in range(0, len(submission_ids), self.settings.analysis_pipeline_batch_size)
        ]
        if run.batches:
            existing_batches = sorted(run.batches, key=lambda batch: batch.batch_index)
            existing_by_index = {int(batch.batch_index): batch for batch in existing_batches}
            batches: list[EvaluationAnalysisBatch] = []
            for batch_index, batch_ids in enumerate(expected_submission_ranges):
                batch = existing_by_index.get(batch_index)
                if batch is None:
                    batch = EvaluationAnalysisBatch(
                        run_id=run.id,
                        batch_index=batch_index,
                        status=AnalysisBatchStatus.PENDING,
                        response_id_start=batch_ids[0],
                        response_id_end=batch_ids[-1],
                    )
                    self.session.add(batch)
                else:
                    batch.status = AnalysisBatchStatus.PENDING
                    batch.response_id_start = batch_ids[0]
                    batch.response_id_end = batch_ids[-1]
                    batch.retry_count = 0
                    batch.error_tier = None
                    batch.error_summary = None
                    batch.started_at = None
                    batch.completed_at = None
                batches.append(batch)
            for batch in existing_batches[len(expected_submission_ranges) :]:
                await self.session.delete(batch)
            run.batch_count = len(expected_submission_ranges)
            run.batches_completed = 0
            run.batches_skipped = 0
            return batches

        batches: list[EvaluationAnalysisBatch] = []
        for batch_index, batch_ids in enumerate(expected_submission_ranges):
            batches.append(
                EvaluationAnalysisBatch(
                    run_id=run.id,
                    batch_index=batch_index,
                    status=AnalysisBatchStatus.PENDING,
                    response_id_start=batch_ids[0],
                    response_id_end=batch_ids[-1],
                )
            )
        self.session.add_all(batches)
        run.batch_count = len(batches)
        run.batches_completed = 0
        run.batches_skipped = 0
        return batches

    async def ensure_historical_stub_batches(
        self,
        *,
        run: EvaluationAnalysisRun,
        record_ranges: tuple[tuple[int, int], ...],
    ) -> list[EvaluationAnalysisBatch]:
        if run.batches:
            existing_batches = sorted(run.batches, key=lambda batch: batch.batch_index)
            existing_by_index = {int(batch.batch_index): batch for batch in existing_batches}
            batches: list[EvaluationAnalysisBatch] = []
            for batch_index, (record_id_start, record_id_end) in enumerate(record_ranges):
                batch = existing_by_index.get(batch_index)
                if batch is None:
                    batch = EvaluationAnalysisBatch(
                        run_id=run.id,
                        batch_index=batch_index,
                        status=AnalysisBatchStatus.PENDING,
                        response_id_start=None,
                        response_id_end=None,
                        historical_record_id_start=record_id_start,
                        historical_record_id_end=record_id_end,
                    )
                    self.session.add(batch)
                else:
                    batch.status = AnalysisBatchStatus.PENDING
                    batch.response_id_start = None
                    batch.response_id_end = None
                    batch.historical_record_id_start = record_id_start
                    batch.historical_record_id_end = record_id_end
                    batch.retry_count = 0
                    batch.error_tier = None
                    batch.error_summary = None
                    batch.started_at = None
                    batch.completed_at = None
                batches.append(batch)
            for batch in existing_batches[len(record_ranges) :]:
                await self.session.delete(batch)
            run.batch_count = len(record_ranges)
            run.batches_completed = 0
            run.batches_skipped = 0
            return batches

        batches: list[EvaluationAnalysisBatch] = []
        for batch_index, (record_id_start, record_id_end) in enumerate(record_ranges):
            batches.append(
                EvaluationAnalysisBatch(
                    run_id=run.id,
                    batch_index=batch_index,
                    status=AnalysisBatchStatus.PENDING,
                    response_id_start=None,
                    response_id_end=None,
                    historical_record_id_start=record_id_start,
                    historical_record_id_end=record_id_end,
                )
            )
        self.session.add_all(batches)
        run.batch_count = len(batches)
        run.batches_completed = 0
        run.batches_skipped = 0
        return batches

    async def list_historical_record_ranges(
        self,
        *,
        archive_id: int,
    ) -> tuple[tuple[int, int], ...]:
        row_number = (
            func.row_number().over(order_by=HistoricalEvaluationRecord.id.asc()).label('row_number')
        )
        numbered_records = (
            select(
                HistoricalEvaluationRecord.id.label('record_id'),
                row_number,
            )
            .where(
                HistoricalEvaluationRecord.archive_id == archive_id,
                HistoricalEvaluationRecord.faculty_user_id.is_not(None),
            )
            .subquery()
        )
        bucket = cast(
            (numbered_records.c.row_number - 1) / self.settings.analysis_pipeline_batch_size,
            Integer,
        )
        rows = (
            await self.session.execute(
                select(
                    func.min(numbered_records.c.record_id),
                    func.max(numbered_records.c.record_id),
                )
                .group_by(bucket)
                .order_by(bucket.asc())
            )
        ).all()
        return tuple(
            (int(start), int(end)) for start, end in rows if start is not None and end is not None
        )

    async def count_historical_records(
        self,
        *,
        archive_id: int,
    ) -> int:
        return int(
            await self.session.scalar(
                select(func.count(HistoricalEvaluationRecord.id)).where(
                    HistoricalEvaluationRecord.archive_id == archive_id,
                    HistoricalEvaluationRecord.faculty_user_id.is_not(None),
                )
            )
            or 0
        )

    async def mark_batch_in_progress(self, *, batch: EvaluationAnalysisBatch) -> None:
        batch.status = AnalysisBatchStatus.IN_PROGRESS
        batch.started_at = now()
        batch.completed_at = None
        batch.error_tier = None
        batch.error_summary = None
        await self.session.commit()

    def mark_batch_completed(
        self,
        *,
        run: EvaluationAnalysisRun,
        batch: EvaluationAnalysisBatch,
    ) -> None:
        if batch.status is not AnalysisBatchStatus.COMPLETED:
            batch.status = AnalysisBatchStatus.COMPLETED
            batch.completed_at = now()
            run.batches_completed += 1

    async def increment_retry_count(self, *, batch: EvaluationAnalysisBatch) -> None:
        batch.retry_count += 1
        batch.status = AnalysisBatchStatus.PENDING
        batch.started_at = None
        batch.completed_at = None
        await self.session.commit()

    def reset_batch_for_recovery(self, *, batch: EvaluationAnalysisBatch) -> None:
        batch.status = AnalysisBatchStatus.PENDING
        batch.started_at = None
        batch.completed_at = None
        batch.error_tier = None
        batch.error_summary = None

    async def skip_batch(
        self,
        *,
        run: EvaluationAnalysisRun,
        batch: EvaluationAnalysisBatch,
        classification: AnalysisBatchFailureClassification,
        exc: Exception,
    ) -> dict[str, object]:
        if batch.status is AnalysisBatchStatus.SKIPPED:
            existing_summary = batch.error_summary
            if isinstance(existing_summary, dict):
                return existing_summary

        summary = build_skipped_batch_summary(
            batch=batch,
            retry_count=batch.retry_count,
            error=exc,
        )
        batch.status = AnalysisBatchStatus.SKIPPED
        batch.error_tier = classification.tier.value
        batch.error_summary = summary
        batch.completed_at = now()
        run.batches_skipped += 1
        error_summary = list(run.error_summary or [])
        error_summary.append(summary)
        run.error_summary = error_summary
        await self.session.commit()
        logger.warning('evaluation_analysis.batch_skipped', extra={'run_id': run.id, **summary})
        return summary

    def sync_batch_progress(self, *, run: EvaluationAnalysisRun) -> None:
        run.batches_completed = sum(
            1 for batch in run.batches if batch.status is AnalysisBatchStatus.COMPLETED
        )
        run.batches_skipped = sum(
            1 for batch in run.batches if batch.status is AnalysisBatchStatus.SKIPPED
        )

    def finalize_run(self, *, run: EvaluationAnalysisRun) -> AnalysisRunStatus:
        self.sync_batch_progress(run=run)
        status = self.derive_terminal_status(
            batch_count=run.batch_count,
            batches_completed=run.batches_completed,
            batches_skipped=run.batches_skipped,
            no_responses=run.no_responses,
        )
        run.status = status
        run.completed_at = now()
        return status

    async def mark_run_failed(self, *, run: EvaluationAnalysisRun, exc: Exception) -> None:
        error_summary = list(run.error_summary or [])
        error_summary.append(
            {
                'stage': 'orchestration',
                'exception_type': type(exc).__name__,
                'message': str(exc),
            }
        )
        run.status = AnalysisRunStatus.FAILED
        run.completed_at = now()
        run.error_summary = error_summary
        await self.session.commit()

    def mark_failed(
        self,
        run: EvaluationAnalysisRun,
        *,
        errors: list[dict[str, object]],
    ) -> None:
        run.status = AnalysisRunStatus.FAILED
        run.completed_at = now()
        run.error_summary = errors

    @staticmethod
    def derive_terminal_status(
        *,
        batch_count: int,
        batches_completed: int,
        batches_skipped: int,
        no_responses: bool,
    ) -> AnalysisRunStatus:
        if no_responses:
            return AnalysisRunStatus.COMPLETED
        if batch_count <= 0 or batches_completed <= 0:
            return AnalysisRunStatus.FAILED
        if batches_skipped > 0:
            return AnalysisRunStatus.COMPLETED_PARTIAL
        if batches_completed == batch_count:
            return AnalysisRunStatus.COMPLETED
        return AnalysisRunStatus.FAILED

    @staticmethod
    def classify_batch_exception(exc: Exception) -> AnalysisBatchFailureClassification:
        if isinstance(exc, _TRANSIENT_EXCEPTION_TYPES):
            return AnalysisBatchFailureClassification(
                tier=AnalysisFailureTier.TRANSIENT,
                severity=AnalysisFailureSeverity.MEDIUM,
            )
        if isinstance(exc, _PERMANENT_EXCEPTION_TYPES):
            return AnalysisBatchFailureClassification(
                tier=AnalysisFailureTier.PERMANENT,
                severity=AnalysisFailureSeverity.HIGH,
            )
        raise exc

    @staticmethod
    def build_run_detail(
        *,
        run: EvaluationAnalysisRun,
        fallback_counts: AnalysisRunFallbackCounts | None = None,
        submission_count: int = 0,
        qualitative_response_count: int = 0,
    ) -> AnalysisRunDetail:
        period_label, school_year_label, semester = _run_labels(run)
        assessment_period = _run_assessment_period_value(run)
        batch_counts = AnalysisRunBatchCounts(
            total=len(run.batches),
            pending=sum(1 for batch in run.batches if batch.status is AnalysisBatchStatus.PENDING),
            in_progress=sum(
                1 for batch in run.batches if batch.status is AnalysisBatchStatus.IN_PROGRESS
            ),
            completed=sum(
                1 for batch in run.batches if batch.status is AnalysisBatchStatus.COMPLETED
            ),
            skipped=sum(1 for batch in run.batches if batch.status is AnalysisBatchStatus.SKIPPED),
            failed=sum(1 for batch in run.batches if batch.status is AnalysisBatchStatus.FAILED),
        )
        return AnalysisRunDetail(
            run_id=run.id,
            timeframe_id=int(run.timeframe_id),
            period_id=run.period_id,
            source_kind=run.timeframe.source_kind,
            archive_id=(
                int(run.timeframe.source_archive_id)
                if run.timeframe.source_archive_id is not None
                else None
            ),
            status=run.status,
            triggered_at=run.triggered_at,
            completed_at=run.completed_at,
            assessment_period=assessment_period,
            form_config_type=run.form_config_type,
            score_composition=run.score_composition,
            no_responses=bool(run.no_responses),
            has_incomplete_results_warning=run.status is AnalysisRunStatus.COMPLETED_PARTIAL,
            batch_counts=batch_counts,
            fallback_counts=fallback_counts
            or AnalysisRunFallbackCounts(
                response_gemini_count=0,
                response_primary_fallback_count=0,
                keyphrase_gemini_count=0,
                keyphrase_primary_fallback_count=0,
            ),
            error_count=len(run.error_summary or []),
            error_summary=tuple(run.error_summary or ()),
            issues=tuple(
                build_admin_issue(entry)
                for entry in (run.error_summary or ())
                if isinstance(entry, dict)
            ),
            period_label=period_label,
            school_year_label=school_year_label,
            semester=semester,
            submission_count=submission_count,
            qualitative_response_count=qualitative_response_count,
        )

    @staticmethod
    def find_batch(
        *,
        run: EvaluationAnalysisRun,
        batch_id: int,
    ) -> EvaluationAnalysisBatch | None:
        return next((batch for batch in run.batches if batch.id == batch_id), None)

    async def load_submission_ids_for_batch(
        self,
        *,
        run: EvaluationAnalysisRun,
        batch: EvaluationAnalysisBatch,
    ) -> tuple[int, ...]:
        submission_ids = (
            (
                await self.session.execute(
                    select(EvaluationSubmission.id)
                    .where(
                        EvaluationSubmission.period_id == run.period_id,
                        EvaluationSubmission.id >= batch.response_id_start,
                        EvaluationSubmission.id <= batch.response_id_end,
                    )
                    .order_by(EvaluationSubmission.id)
                )
            )
            .scalars()
            .all()
        )
        return tuple(int(submission_id) for submission_id in submission_ids)

    async def load_historical_record_ids_for_batch(
        self,
        *,
        run: EvaluationAnalysisRun,
        batch: EvaluationAnalysisBatch,
    ) -> tuple[int, ...]:
        archive_id = run.timeframe.source_archive_id
        if archive_id is None:
            return ()
        if not batch.has_historical_scope:
            return ()
        record_ids = (
            (
                await self.session.execute(
                    select(HistoricalEvaluationRecord.id)
                    .where(
                        HistoricalEvaluationRecord.archive_id == archive_id,
                        HistoricalEvaluationRecord.faculty_user_id.is_not(None),
                        HistoricalEvaluationRecord.id >= batch.historical_record_id_start,
                        HistoricalEvaluationRecord.id <= batch.historical_record_id_end,
                    )
                    .order_by(HistoricalEvaluationRecord.id)
                )
            )
            .scalars()
            .all()
        )
        return tuple(int(record_id) for record_id in record_ids)

    async def load_scope_ids_for_batch(
        self,
        *,
        run: EvaluationAnalysisRun,
        batch: EvaluationAnalysisBatch,
    ) -> tuple[int, ...]:
        if batch.has_historical_scope:
            return await self.load_historical_record_ids_for_batch(run=run, batch=batch)
        return await self.load_submission_ids_for_batch(run=run, batch=batch)

    async def split_batch(
        self,
        *,
        run: EvaluationAnalysisRun,
        batch: EvaluationAnalysisBatch,
        scope_ids: tuple[int, ...],
    ) -> list[EvaluationAnalysisBatch]:
        if len(scope_ids) < 2:
            return [batch]

        midpoint = max(1, len(scope_ids) // 2)
        scope_slices = [scope_ids[:midpoint], scope_ids[midpoint:]]
        while scope_slices and not scope_slices[-1]:
            scope_slices.pop()
        if len(scope_slices) <= 1:
            return [batch]

        ordered_batches = sorted(run.batches, key=lambda row: row.batch_index)
        replacement_index = next(
            (index for index, row in enumerate(ordered_batches) if row.id == batch.id),
            None,
        )
        if replacement_index is None:
            return [batch]

        await self.session.delete(batch)
        await self.session.flush()

        replacement_batches: list[EvaluationAnalysisBatch] = []
        for batch_ids in scope_slices:
            if run.timeframe.source_kind is AnalysisTimeframeSourceKind.HISTORICAL_ARCHIVE:
                replacement = EvaluationAnalysisBatch(
                    run_id=run.id,
                    batch_index=0,
                    status=AnalysisBatchStatus.PENDING,
                    response_id_start=None,
                    response_id_end=None,
                    historical_record_id_start=batch_ids[0],
                    historical_record_id_end=batch_ids[-1],
                )
            else:
                replacement = EvaluationAnalysisBatch(
                    run_id=run.id,
                    batch_index=0,
                    status=AnalysisBatchStatus.PENDING,
                    response_id_start=batch_ids[0],
                    response_id_end=batch_ids[-1],
                    historical_record_id_start=None,
                    historical_record_id_end=None,
                )
            self.session.add(replacement)
            replacement_batches.append(replacement)

        retained_batches = [row for row in ordered_batches if row.id != batch.id]
        final_batches = (
            retained_batches[:replacement_index]
            + replacement_batches
            + retained_batches[replacement_index:]
        )

        for index, row in enumerate(final_batches):
            row.batch_index = 1_000_000 + index
        await self.session.flush()
        for index, row in enumerate(final_batches):
            row.batch_index = index
        await self.session.flush()

        run.batch_count = len(final_batches)
        self.sync_batch_progress(run=run)
        return replacement_batches

    async def _load_period_for_trigger(self, *, period_id: int) -> EvaluationPeriod | None:
        stmt = (
            select(EvaluationPeriod)
            .options(selectinload(EvaluationPeriod.term).selectinload(SchoolTerm.school_year))
            .where(EvaluationPeriod.id == period_id)
            .with_for_update()
        )
        return await self.session.scalar(stmt)

    async def _load_run_by_period_for_update(
        self,
        *,
        period_id: int,
    ) -> EvaluationAnalysisRun | None:
        stmt = (
            select(EvaluationAnalysisRun)
            .where(EvaluationAnalysisRun.period_id == period_id)
            .with_for_update()
        )
        return await self.session.scalar(stmt)


class AnalysisRunService(EvaluationAnalysisRunService):
    def mark_in_progress(self, run: EvaluationAnalysisRun) -> None:
        ensure_run_status_transition(run.status, AnalysisRunStatus.IN_PROGRESS)
        run.status = AnalysisRunStatus.IN_PROGRESS
        if run.started_at is None:
            run.started_at = now()

    def mark_completed(
        self,
        run: EvaluationAnalysisRun,
        *,
        score_composition,
        form_config_type,
        no_responses: bool,
        weight_normalization_applied: bool,
        original_weights,
        normalized_weights,
    ) -> None:
        ensure_run_status_transition(run.status, AnalysisRunStatus.COMPLETED)
        run.status = AnalysisRunStatus.COMPLETED
        run.form_config_type = form_config_type
        run.score_composition = score_composition
        run.batch_size = self.settings.analysis_pipeline_batch_size
        run.batch_count = 0
        run.source_record_count = 0
        run.batches_completed = 0
        run.batches_skipped = 0
        run.no_responses = no_responses
        run.weight_normalization_applied = weight_normalization_applied
        run.original_weights = original_weights
        run.normalized_weights = normalized_weights
        run.error_summary = None
        run.completed_at = now()

    def mark_failed(self, run: EvaluationAnalysisRun, *, errors: list[dict[str, object]]) -> None:
        ensure_run_status_transition(run.status, AnalysisRunStatus.FAILED)
        run.status = AnalysisRunStatus.FAILED
        run.error_summary = errors
        run.completed_at = now()


__all__ = [
    'AnalysisRunAdminError',
    'AnalysisAdminIssue',
    'AnalysisRunBatchCounts',
    'AnalysisBatchFailureClassification',
    'AnalysisBatchProcessingError',
    'AnalysisFailureSeverity',
    'AnalysisFailureTier',
    'AnalysisRunFallbackCounts',
    'AnalysisPermanentBatchError',
    'AnalysisPermanentBatchFailure',
    'AnalysisRunListItem',
    'AnalysisRunService',
    'AnalysisRunStateError',
    'AnalysisRunCreationResult',
    'AnalysisRunDetail',
    'AnalysisStartupReconciliationCandidate',
    'AnalysisRunTriggerResult',
    'AnalysisTransientBatchError',
    'AnalysisTransientBatchFailure',
    'build_analysis_retry_intervals',
    'build_admin_issue',
    'build_batch_scope_summary',
    'build_skipped_batch_summary',
    'can_retrigger_run',
    'derive_terminal_run_status',
    'ensure_run_status_transition',
    'is_terminal_run_status',
    'normalize_analysis_run_record_datetime',
    'run_has_incomplete_results_warning',
    'EvaluationAnalysisRunService',
]
