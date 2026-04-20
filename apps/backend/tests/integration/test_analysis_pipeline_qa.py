from __future__ import annotations

from collections import Counter

import app.jobs.evaluation_analysis as analysis_jobs
import app.jobs.evaluations as lifecycle_jobs
import pytest
from app.core.config import settings
from app.db.seeds import (
    ANALYSIS_QA_SEED_KEY,
    QA_SEED_KEY,
    seed_analysis_pipeline_qa,
    seed_evaluator_execution_qa,
)
from app.models.evaluations import EvaluationPeriod, IntendedEvaluator
from app.models.evaluations_analysis import (
    AnalysisRunStatus,
    AnalysisSource,
    EvaluationAnalysisKeyphrase,
    EvaluationAnalysisQualitativeResponse,
    EvaluationAnalysisRun,
    EvaluationFacultyResult,
)
from app.services.evaluations.analysis_manual_qa import (
    get_alembic_head_revision,
    run_analysis_pipeline_qa,
)
from app.services.evaluations.execution import EvaluationExecutionService
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from tests.integration.analysis_keyphrase_fakes import patch_generic_keyphrase_service

pytestmark = pytest.mark.asyncio


def _analysis_test_settings(**updates: object):
    return settings.model_copy(
        update={
            'analysis_pipeline_enabled': True,
            'analysis_pipeline_batch_size': 1,
            **updates,
        }
    )


async def _stamp_alembic_head(db_session: AsyncSession) -> None:
    head_revision = get_alembic_head_revision()
    await db_session.execute(
        text(
            """
            CREATE TABLE IF NOT EXISTS alembic_version (
                version_num VARCHAR(32) NOT NULL
            )
            """
        )
    )
    await db_session.execute(text('DELETE FROM alembic_version'))
    await db_session.execute(
        text('INSERT INTO alembic_version (version_num) VALUES (:version_num)'),
        {'version_num': head_revision},
    )
    await db_session.commit()


@pytest.mark.asyncio
async def test_analysis_pipeline_qa_seed_is_rerunnable_and_keeps_evaluator_seed_intact(
    db_session: AsyncSession,
) -> None:
    evaluator_summary = await seed_evaluator_execution_qa(db_session)
    first_summary = await seed_analysis_pipeline_qa(db_session)
    second_summary = await seed_analysis_pipeline_qa(db_session)

    assert [period.period_id for period in first_summary.periods] == [
        period.period_id for period in second_summary.periods
    ]

    periods = (await db_session.execute(select(EvaluationPeriod))).scalars().all()
    seed_keys = Counter((period.summary_snapshot or {}).get('seed_key') for period in periods)
    assert seed_keys[QA_SEED_KEY] == 1
    assert seed_keys[ANALYSIS_QA_SEED_KEY] == 2

    student_account = next(
        account for account in evaluator_summary.accounts if account.role == 'student'
    )
    department_head_account = next(
        account for account in evaluator_summary.accounts if account.role == 'department_head'
    )
    execution_service = EvaluationExecutionService(session=db_session, settings=settings)

    student_pending = await execution_service.list_pending(
        university_id=evaluator_summary.university_id,
        evaluator_id=student_account.user_id,
        evaluator_role=IntendedEvaluator.STUDENT,
    )
    student_history = await execution_service.list_history(
        university_id=evaluator_summary.university_id,
        evaluator_id=student_account.user_id,
        evaluator_role=IntendedEvaluator.STUDENT,
    )
    assert len(student_pending.items) == 1
    assert len(student_history.items) >= 1

    department_head_pending = await execution_service.list_pending(
        university_id=evaluator_summary.university_id,
        evaluator_id=department_head_account.user_id,
        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
    )
    department_head_history = await execution_service.list_history(
        university_id=evaluator_summary.university_id,
        evaluator_id=department_head_account.user_id,
        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
    )
    assert len(department_head_pending.items) == 1
    assert len(department_head_history.items) >= 1


@pytest.mark.asyncio
async def test_analysis_pipeline_qa_runner_ends_and_verifies_seeded_periods(
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    await seed_analysis_pipeline_qa(db_session)
    await _stamp_alembic_head(db_session)

    patched_settings = _analysis_test_settings()
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    patch_generic_keyphrase_service(monkeypatch)

    summary = await run_analysis_pipeline_qa(db_session, qa_settings=patched_settings)

    assert len(summary.periods) == 2
    assert {period.seed_variant for period in summary.periods} == {'shared', 'separate'}
    assert all(period.lifecycle_action == 'ended' for period in summary.periods)
    assert all(period.analysis_action == 'completed' for period in summary.periods)
    assert all(
        period.status_after == AnalysisRunStatus.COMPLETED.value for period in summary.periods
    )
    assert await db_session.scalar(select(func.count(EvaluationAnalysisRun.id))) == 2
    assert int(await db_session.scalar(select(func.count(EvaluationAnalysisKeyphrase.id))) or 0) > 0


@pytest.mark.asyncio
async def test_analysis_pipeline_qa_runner_is_replay_safe_on_rerun(
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    await seed_analysis_pipeline_qa(db_session)
    await _stamp_alembic_head(db_session)

    patched_settings = _analysis_test_settings()
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    patch_generic_keyphrase_service(monkeypatch)

    await run_analysis_pipeline_qa(db_session, qa_settings=patched_settings)
    first_keyphrase_count = int(
        await db_session.scalar(select(func.count(EvaluationAnalysisKeyphrase.id))) or 0
    )
    rerun_summary = await run_analysis_pipeline_qa(db_session, qa_settings=patched_settings)

    assert all(period.lifecycle_action == 'noop' for period in rerun_summary.periods)
    assert all(period.analysis_action == 'noop' for period in rerun_summary.periods)
    assert all(
        period.status_after == AnalysisRunStatus.COMPLETED.value for period in rerun_summary.periods
    )
    assert await db_session.scalar(select(func.count(EvaluationAnalysisRun.id))) == 2
    assert int(
        await db_session.scalar(select(func.count(EvaluationAnalysisKeyphrase.id))) or 0
    ) == (first_keyphrase_count)


@pytest.mark.asyncio
async def test_analysis_pipeline_qa_runner_keeps_evaluator_pending_queues_clean(
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    evaluator_summary = await seed_evaluator_execution_qa(db_session)
    await seed_analysis_pipeline_qa(db_session)
    await _stamp_alembic_head(db_session)

    patched_settings = _analysis_test_settings()
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    patch_generic_keyphrase_service(monkeypatch)

    accounts_by_role = {account.role: account for account in evaluator_summary.accounts}
    execution_service = EvaluationExecutionService(session=db_session, settings=patched_settings)

    student_pending_before = await execution_service.list_pending(
        university_id=evaluator_summary.university_id,
        evaluator_id=accounts_by_role['student'].user_id,
        evaluator_role=IntendedEvaluator.STUDENT,
    )
    department_head_pending_before = await execution_service.list_pending(
        university_id=evaluator_summary.university_id,
        evaluator_id=accounts_by_role['department_head'].user_id,
        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
    )
    assert len(student_pending_before.items) == 1
    assert len(department_head_pending_before.items) == 1

    await run_analysis_pipeline_qa(db_session, qa_settings=patched_settings)

    student_pending_after = await execution_service.list_pending(
        university_id=evaluator_summary.university_id,
        evaluator_id=accounts_by_role['student'].user_id,
        evaluator_role=IntendedEvaluator.STUDENT,
    )
    department_head_pending_after = await execution_service.list_pending(
        university_id=evaluator_summary.university_id,
        evaluator_id=accounts_by_role['department_head'].user_id,
        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
    )
    assert len(student_pending_after.items) == 1
    assert len(department_head_pending_after.items) == 1


@pytest.mark.asyncio
async def test_analysis_pipeline_qa_runner_keeps_primary_low_confidence_rows(
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    await seed_analysis_pipeline_qa(db_session)
    await _stamp_alembic_head(db_session)

    patched_settings = _analysis_test_settings()
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    patch_generic_keyphrase_service(monkeypatch)

    summary = await run_analysis_pipeline_qa(db_session, qa_settings=patched_settings)

    assert len(summary.periods) == 2
    low_confidence_primary_count = await db_session.scalar(
        select(func.count(EvaluationAnalysisQualitativeResponse.id)).where(
            EvaluationAnalysisQualitativeResponse.analysis_source == AnalysisSource.PRIMARY,
            EvaluationAnalysisQualitativeResponse.low_confidence.is_(True),
        )
    )
    assert int(low_confidence_primary_count or 0) >= 1


@pytest.mark.asyncio
async def test_analysis_pipeline_qa_runner_fails_when_ip7_materialized_results_are_corrupted(
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    await seed_analysis_pipeline_qa(db_session)
    await _stamp_alembic_head(db_session)

    patched_settings = _analysis_test_settings()
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    patch_generic_keyphrase_service(monkeypatch)

    await run_analysis_pipeline_qa(db_session, qa_settings=patched_settings)

    faculty_result = await db_session.scalar(select(EvaluationFacultyResult))
    assert faculty_result is not None
    faculty_result.overall_score = 0
    await db_session.commit()

    with pytest.raises(RuntimeError, match='overall_score mismatch'):
        await run_analysis_pipeline_qa(db_session, qa_settings=patched_settings)
