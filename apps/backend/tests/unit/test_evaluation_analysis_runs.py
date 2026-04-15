from __future__ import annotations

from datetime import UTC, datetime
from types import SimpleNamespace

import app.jobs.evaluation_analysis as analysis_jobs
from app.core.config import settings
from app.jobs.evaluation_analysis import analysis_retry_intervals
from app.models.academic import SchoolTerm, SchoolYear, TermSemester
from app.models.evaluations import EvaluationPeriod, TemplateMode
from app.models.evaluations_analysis import (
    AnalysisRunStatus,
    AnalysisScoreComposition,
    AnalysisTimeframeSourceKind,
    EvaluationAnalysisRun,
    EvaluationAnalysisTimeframe,
)
from app.services.evaluations.analysis_preflight import AnalysisPreflightResult
from app.services.evaluations.analysis_runs import (
    AnalysisFailureSeverity,
    AnalysisFailureTier,
    AnalysisPermanentBatchError,
    AnalysisTransientBatchError,
    EvaluationAnalysisRunService,
)


def _live_timeframe(
    *,
    timeframe_id: int,
    period_id: int,
    academic_year_label: str,
    term_label: str,
    assessment_period: str,
) -> EvaluationAnalysisTimeframe:
    return EvaluationAnalysisTimeframe(
        id=timeframe_id,
        university_id=1,
        source_kind=AnalysisTimeframeSourceKind.LIVE_PERIOD,
        source_period_id=period_id,
        source_archive_id=None,
        academic_year_label=academic_year_label,
        term_label=term_label,
        assessment_period=assessment_period,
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
    triggered_at = datetime(2026, 4, 6, 12, 0, tzinfo=UTC)
    period = EvaluationPeriod(
        assessment_period='midterm',
        summary_snapshot={
            'school_year_label': 'AY 2025 - 2026',
            'semester': '1st Semester',
        },
    )
    timeframe = _live_timeframe(
        timeframe_id=301,
        period_id=55,
        academic_year_label='2025-2026',
        term_label='1st Semester',
        assessment_period='midterm',
    )
    run = EvaluationAnalysisRun(
        id=99,
        period_id=55,
        timeframe_id=301,
        status=AnalysisRunStatus.COMPLETED_PARTIAL,
        batch_size=100,
        triggered_at=triggered_at,
        period=period,
        timeframe=timeframe,
    )
    detail = EvaluationAnalysisRunService.build_run_detail(run=run)

    assert detail.to_dict() == {
        'run_id': 99,
        'timeframe_id': 301,
        'period_id': 55,
        'source_kind': 'live_period',
        'archive_id': None,
        'status': 'completed_partial',
        'triggered_at': triggered_at.isoformat(),
        'completed_at': None,
        'assessment_period': 'midterm',
        'form_config_type': None,
        'score_composition': None,
        'no_responses': False,
        'has_incomplete_results_warning': True,
        'batch_counts': {
            'total': 0,
            'pending': 0,
            'in_progress': 0,
            'completed': 0,
            'skipped': 0,
            'failed': 0,
        },
        'fallback_counts': {
            'response_gemini_count': 0,
            'response_primary_fallback_count': 0,
            'keyphrase_gemini_count': 0,
            'keyphrase_primary_fallback_count': 0,
            'total_fallback_count': 0,
        },
        'error_count': 0,
        'error_summary': [],
        'issues': [],
        'period_label': 'Midterm evaluation for AY 2025 - 2026 · 1st Semester',
        'school_year_label': 'AY 2025 - 2026',
        'semester': '1st Semester',
        'submission_count': 0,
        'qualitative_response_count': 0,
    }


def test_run_detail_uses_term_metadata_when_summary_snapshot_labels_are_missing() -> None:
    triggered_at = datetime(2026, 4, 6, 12, 0, tzinfo=UTC)
    period = EvaluationPeriod(
        assessment_period='final',
        term=SchoolTerm(
            school_year_id=7,
            semester=TermSemester.SECOND,
            school_year=SchoolYear(year_start=2025, year_end=2026),
        ),
    )
    timeframe = _live_timeframe(
        timeframe_id=302,
        period_id=77,
        academic_year_label='2025-2026',
        term_label='2nd Semester',
        assessment_period='final',
    )
    run = EvaluationAnalysisRun(
        id=101,
        period_id=77,
        timeframe_id=302,
        status=AnalysisRunStatus.COMPLETED,
        batch_size=100,
        triggered_at=triggered_at,
        period=period,
        timeframe=timeframe,
    )

    detail = EvaluationAnalysisRunService.build_run_detail(run=run)

    assert detail.period_label == 'Finals evaluation for AY 2025 - 2026 · 2nd Semester'
    assert detail.school_year_label == 'AY 2025 - 2026'
    assert detail.semester == '2nd Semester'


def test_retry_intervals_follow_fixed_backoff() -> None:
    assert analysis_retry_intervals(retry_limit=0) == []
    assert analysis_retry_intervals(retry_limit=3) == [2, 4, 8]


def test_apply_preflight_result_persists_source_record_count() -> None:
    service = EvaluationAnalysisRunService(
        session=None,  # type: ignore[arg-type]
        settings=SimpleNamespace(analysis_pipeline_batch_size=100),
    )
    run = EvaluationAnalysisRun(
        id=77,
        period_id=10,
        timeframe_id=20,
        status=AnalysisRunStatus.PENDING,
        batch_size=100,
        source_record_count=0,
        triggered_at=datetime(2026, 4, 6, 12, 0, tzinfo=UTC),
        timeframe=_live_timeframe(
            timeframe_id=20,
            period_id=10,
            academic_year_label='2025-2026',
            term_label='1st Semester',
            assessment_period='midterm',
        ),
    )

    service.apply_preflight_result(
        run=run,
        preflight=AnalysisPreflightResult(
            form_config_type=TemplateMode.SHARED,
            score_composition=AnalysisScoreComposition.COMPOSITE,
            submission_ids=(11, 12, 13),
            batch_count=2,
            no_responses=False,
            weight_normalization_applied=False,
            original_weights=None,
            normalized_weights=None,
        ),
    )

    assert run.source_record_count == 3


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


def test_queue_period_analysis_job_targets_analysis_queue(monkeypatch) -> None:
    patched_settings = settings.model_copy(
        update={
            'redis_url': 'memory://',
            'analysis_pipeline_queue_name': 'analysis',
            'analysis_pipeline_job_timeout_seconds': 1800,
        }
    )
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    analysis_jobs._MEMORY_ANALYSIS_ENQUEUE_MARKERS.clear()

    captured: dict[str, object] = {}

    def _capture_enqueue(job_func, **kwargs):
        captured['job_func'] = job_func
        captured.update(kwargs)
        return str(kwargs['job_id'])

    monkeypatch.setattr(analysis_jobs, 'enqueue_delayed_job', _capture_enqueue)

    job_id = analysis_jobs.queue_period_analysis_job(period_id=41, request_id='req-1')

    assert job_id == 'evaluation-period-41-analysis'
    assert captured['job_func'] is analysis_jobs.evaluation_analysis_job
    assert captured['queue_name'] == 'analysis'
    assert captured['kwargs'] == {'period_id': 41}
    assert captured['flow'] == 'evaluation.analysis.run'
    assert captured['job_timeout_seconds'] == 1800
    analysis_jobs._MEMORY_ANALYSIS_ENQUEUE_MARKERS.clear()


def test_queue_analysis_run_job_uses_configured_analysis_timeout(monkeypatch) -> None:
    patched_settings = settings.model_copy(
        update={
            'redis_url': 'memory://',
            'analysis_pipeline_queue_name': 'analysis',
            'analysis_pipeline_job_timeout_seconds': 2400,
        }
    )
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)

    captured: dict[str, object] = {}

    def _capture_enqueue(job_func, **kwargs):
        captured['job_func'] = job_func
        captured.update(kwargs)
        return str(kwargs['job_id'])

    monkeypatch.setattr(analysis_jobs, 'enqueue_delayed_job', _capture_enqueue)

    job_id = analysis_jobs.queue_analysis_run_job(run_id=77, request_id='req-2')

    assert job_id == 'evaluation-analysis-run-77'
    assert captured['job_func'] is analysis_jobs.evaluation_analysis_job
    assert captured['kwargs'] == {'run_id': 77}
    assert captured['job_timeout_seconds'] == 2400


def test_queue_analysis_batch_job_targets_analysis_ml_queue(monkeypatch) -> None:
    patched_settings = settings.model_copy(
        update={
            'redis_url': 'memory://',
            'analysis_pipeline_ml_queue_name': 'analysis-ml',
            'analysis_pipeline_ml_job_timeout_seconds': 900,
        }
    )
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    analysis_jobs._MEMORY_ANALYSIS_BATCH_ENQUEUE_MARKERS.clear()

    captured: dict[str, object] = {}

    def _capture_enqueue(job_func, **kwargs):
        captured['job_func'] = job_func
        captured.update(kwargs)
        return str(kwargs['job_id'])

    monkeypatch.setattr(analysis_jobs, 'enqueue_delayed_job', _capture_enqueue)

    job_id = analysis_jobs.queue_analysis_batch_job(
        run_id=7,
        batch_id=11,
        batch_index=0,
        request_id='req-2',
    )

    assert job_id == 'evaluation-analysis-run-7-batch-11'
    assert captured['job_func'] is analysis_jobs.evaluation_analysis_batch_job
    assert captured['queue_name'] == 'analysis-ml'
    assert captured['kwargs'] == {'run_id': 7, 'batch_id': 11}
    assert captured['flow'] == 'evaluation.analysis.batch'
    assert captured['job_timeout_seconds'] == 900
    analysis_jobs._MEMORY_ANALYSIS_BATCH_ENQUEUE_MARKERS.clear()
