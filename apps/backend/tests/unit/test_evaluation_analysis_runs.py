from __future__ import annotations

from types import SimpleNamespace

from app.jobs.evaluation_analysis import analysis_retry_intervals
from app.models.evaluations_analysis import AnalysisRunStatus, EvaluationAnalysisRun
from app.services.evaluations.analysis_runs import (
    AnalysisFailureSeverity,
    AnalysisFailureTier,
    AnalysisPermanentBatchError,
    AnalysisTransientBatchError,
    EvaluationAnalysisRunService,
)


def test_terminal_status_derivation_keeps_completed_and_partial_distinct() -> None:
    service = EvaluationAnalysisRunService(
        session=None,  # type: ignore[arg-type]
        settings=SimpleNamespace(analysis_pipeline_batch_size=100),
    )

    assert (
        service.derive_terminal_status(
            batch_count=2,
            batches_completed=2,
            batches_skipped=0,
            no_responses=False,
        )
        is AnalysisRunStatus.COMPLETED
    )
    assert (
        service.derive_terminal_status(
            batch_count=2,
            batches_completed=1,
            batches_skipped=1,
            no_responses=False,
        )
        is AnalysisRunStatus.COMPLETED_PARTIAL
    )
    assert (
        service.derive_terminal_status(
            batch_count=2,
            batches_completed=0,
            batches_skipped=2,
            no_responses=False,
        )
        is AnalysisRunStatus.FAILED
    )
    assert (
        service.derive_terminal_status(
            batch_count=0,
            batches_completed=0,
            batches_skipped=0,
            no_responses=True,
        )
        is AnalysisRunStatus.COMPLETED
    )


def test_run_detail_exposes_incomplete_result_warning_for_partial_runs() -> None:
    run = EvaluationAnalysisRun(
        id=99,
        period_id=55,
        status=AnalysisRunStatus.COMPLETED_PARTIAL,
        batch_size=100,
    )
    detail = EvaluationAnalysisRunService.build_run_detail(run=run)

    assert detail.to_dict() == {
        'run_id': 99,
        'period_id': 55,
        'status': 'completed_partial',
        'no_responses': False,
        'has_incomplete_results_warning': True,
    }


def test_retry_intervals_follow_fixed_backoff() -> None:
    assert analysis_retry_intervals(retry_limit=0) == []
    assert analysis_retry_intervals(retry_limit=3) == [2, 4, 8]


def test_batch_error_classification_uses_explicit_failure_taxonomy() -> None:
    transient = EvaluationAnalysisRunService.classify_batch_exception(
        AnalysisTransientBatchError('retry me')
    )
    permanent = EvaluationAnalysisRunService.classify_batch_exception(
        AnalysisPermanentBatchError('skip me')
    )

    assert transient.tier is AnalysisFailureTier.TRANSIENT
    assert transient.severity is AnalysisFailureSeverity.MEDIUM
    assert permanent.tier is AnalysisFailureTier.PERMANENT
    assert permanent.severity is AnalysisFailureSeverity.HIGH
