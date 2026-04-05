from __future__ import annotations

import logging
from dataclasses import dataclass
from enum import Enum

from sqlalchemy import select
from sqlalchemy.exc import (
    DataError,
    DisconnectionError,
    InvalidRequestError,
    OperationalError,
    ProgrammingError,
)
from sqlalchemy.orm import selectinload

from app.core.timezone import now
from app.models.evaluations import EvaluationPeriod, PeriodState
from app.models.evaluations_analysis import (
    AnalysisBatchStatus,
    AnalysisRunStatus,
    EvaluationAnalysisBatch,
    EvaluationAnalysisRun,
)
from app.services.evaluations.analysis_preflight import (
    AnalysisPreflightError,
    AnalysisPreflightResult,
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
class AnalysisRunDetail:
    run_id: int
    period_id: int
    status: AnalysisRunStatus
    no_responses: bool
    has_incomplete_results_warning: bool

    def to_dict(self) -> dict[str, object]:
        return {
            'run_id': self.run_id,
            'period_id': self.period_id,
            'status': self.status.value,
            'no_responses': self.no_responses,
            'has_incomplete_results_warning': self.has_incomplete_results_warning,
        }


@dataclass(frozen=True, slots=True)
class AnalysisBatchFailureClassification:
    tier: AnalysisFailureTier
    severity: AnalysisFailureSeverity


class AnalysisBatchProcessingError(RuntimeError):
    """Base error for typed batch failures raised by analysis services."""


class AnalysisRunStateError(RuntimeError):
    """Raised when a run transition violates the lifecycle contract."""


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
    batch_index: int,
    response_id_start: int,
    response_id_end: int,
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
        'batch_index': batch_index,
        'response_id_range': {'start': response_id_start, 'end': response_id_end},
        'error_tier': classification.tier.value,
        'severity': classification.severity.value,
        'code': code,
        'exception_type': type(error).__name__,
        'message': str(error),
        'retry_count': retry_count,
    }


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


class EvaluationAnalysisRunService(BaseEvaluationService):
    async def get_run_for_period(
        self,
        *,
        period_id: int,
        for_update: bool = False,
    ) -> EvaluationAnalysisRun | None:
        stmt = (
            select(EvaluationAnalysisRun)
            .options(
                selectinload(EvaluationAnalysisRun.batches),
                selectinload(EvaluationAnalysisRun.period),
            )
            .where(EvaluationAnalysisRun.period_id == period_id)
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

        run = EvaluationAnalysisRun(
            period_id=period.id,
            status=AnalysisRunStatus.PENDING,
            batch_size=self.settings.analysis_pipeline_batch_size,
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

        run = EvaluationAnalysisRun(
            period_id=period.id,
            status=AnalysisRunStatus.PENDING,
            batch_size=self.settings.analysis_pipeline_batch_size,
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
            .options(
                selectinload(EvaluationAnalysisRun.batches),
                selectinload(EvaluationAnalysisRun.period),
            )
            .where(EvaluationAnalysisRun.id == run_id)
            .with_for_update()
        )
        return await self.session.scalar(stmt)

    def mark_in_progress(self, run: EvaluationAnalysisRun) -> None:
        if run.status is AnalysisRunStatus.PENDING:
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
        run.batches_completed = 0
        run.batches_skipped = 0
        run.no_responses = True

    async def persist_no_response_success(self, *, run: EvaluationAnalysisRun) -> None:
        self.mark_no_response_success(run)
        await self.session.commit()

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

    async def mark_batch_in_progress(self, *, batch: EvaluationAnalysisBatch) -> None:
        batch.status = AnalysisBatchStatus.IN_PROGRESS
        if batch.started_at is None:
            batch.started_at = now()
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
        await self.session.commit()

    async def skip_batch(
        self,
        *,
        run: EvaluationAnalysisRun,
        batch: EvaluationAnalysisBatch,
        classification: AnalysisBatchFailureClassification,
        exc: Exception,
    ) -> dict[str, object]:
        summary = {
            'batch_index': batch.batch_index,
            'response_id_range': [batch.response_id_start, batch.response_id_end],
            'error_tier': classification.tier.value,
            'severity': classification.severity.value,
            'exception_type': type(exc).__name__,
            'message': str(exc),
            'retry_count': batch.retry_count,
        }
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

    def finalize_run(self, *, run: EvaluationAnalysisRun) -> AnalysisRunStatus:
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
    def build_run_detail(*, run: EvaluationAnalysisRun) -> AnalysisRunDetail:
        return AnalysisRunDetail(
            run_id=run.id,
            period_id=run.period_id,
            status=run.status,
            no_responses=bool(run.no_responses),
            has_incomplete_results_warning=run.status is AnalysisRunStatus.COMPLETED_PARTIAL,
        )

    async def _load_period_for_trigger(self, *, period_id: int) -> EvaluationPeriod | None:
        stmt = select(EvaluationPeriod).where(EvaluationPeriod.id == period_id).with_for_update()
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
    async def get_run_by_id(
        self,
        *,
        run_id: int,
        for_update: bool = False,
    ) -> EvaluationAnalysisRun | None:
        stmt = select(EvaluationAnalysisRun).where(EvaluationAnalysisRun.id == run_id)
        if for_update:
            stmt = stmt.with_for_update()
        return await self.session.scalar(stmt)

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
    'AnalysisBatchFailureClassification',
    'AnalysisBatchProcessingError',
    'AnalysisFailureSeverity',
    'AnalysisFailureTier',
    'AnalysisPermanentBatchError',
    'AnalysisPermanentBatchFailure',
    'AnalysisRunService',
    'AnalysisRunStateError',
    'AnalysisRunCreationResult',
    'AnalysisRunDetail',
    'AnalysisRunTriggerResult',
    'AnalysisTransientBatchError',
    'AnalysisTransientBatchFailure',
    'build_analysis_retry_intervals',
    'build_skipped_batch_summary',
    'can_retrigger_run',
    'derive_terminal_run_status',
    'ensure_run_status_transition',
    'is_terminal_run_status',
    'run_has_incomplete_results_warning',
    'EvaluationAnalysisRunService',
]
