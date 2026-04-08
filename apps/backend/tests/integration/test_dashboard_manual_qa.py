from __future__ import annotations

import app.jobs.evaluation_analysis as analysis_jobs
import app.jobs.evaluations as lifecycle_jobs
import pytest
from app.core.config import settings
from app.services.evaluations.analysis_manual_qa import get_alembic_head_revision
from app.services.evaluations.dashboard_manual_qa import (
    DashboardManualQaConfig,
    run_dashboard_manual_qa,
)
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from tests.integration.analysis_keyphrase_fakes import patch_generic_keyphrase_service

pytestmark = pytest.mark.anyio('asyncio')


def _analysis_test_settings(**updates: object):
    return settings.model_copy(
        update={
            'analysis_pipeline_enabled': True,
            'analysis_pipeline_batch_size': 8,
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
async def test_dashboard_manual_qa_runner_builds_displayable_results(
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    await _stamp_alembic_head(db_session)

    patched_settings = _analysis_test_settings()
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    patch_generic_keyphrase_service(monkeypatch)

    summary = await run_dashboard_manual_qa(
        db_session,
        config=DashboardManualQaConfig(
            department_count=2,
            faculty_per_department=2,
            students_per_department=6,
            subjects_per_faculty=2,
            offerings_per_student=2,
        ),
        qa_settings=patched_settings,
    )

    assert summary.university_acronym == 'DMQ'
    assert summary.department_count == 2
    assert summary.faculty_count == 4
    assert summary.department_head_count == 2
    assert summary.student_count == 12
    assert summary.offering_count == 24
    assert len(summary.faculty_accounts) == 4
    assert len(summary.department_head_accounts) == 2
    assert summary.evaluatee_coverage.faculty_evaluatee_count == 4
    assert summary.evaluatee_coverage.department_head_evaluatee_count == 2
    assert summary.scope_verification.faculty_self is True
    assert summary.scope_verification.department_head_self is True
    assert summary.scope_verification.department_head_department is True
    assert summary.scope_verification.university_admin_university is True
    assert summary.scope_verification.university_admin_department is True
    assert summary.surface_verification.dashboard is True
    assert summary.surface_verification.evaluation_results is True
    assert len(summary.periods) == 3
    assert all(period.submissions_created > 0 for period in summary.periods)
    assert all(period.school_year_label == 'AY 2025 - 2026' for period in summary.periods)
    assert all(period.semester in {'1st Semester', '2nd Semester'} for period in summary.periods)
    assert all(period.assessment_period in {'midterm', 'final'} for period in summary.periods)
    assert all(
        period.assessment_period_label in {'Midterm', 'Finals'} for period in summary.periods
    )
    assert all(
        period.response_sentiments.positive
        + period.response_sentiments.neutral
        + period.response_sentiments.negative
        > 0
        for period in summary.periods
    )
    assert all(
        period.run_status in {'completed', 'completed_partial'} for period in summary.periods
    )
    assert any(period.pending_tasks_after_end > 0 for period in summary.periods)
    assert all(
        period.total_fallback_count
        == (
            period.response_gemini_count
            + period.response_primary_fallback_count
            + period.keyphrase_gemini_count
            + period.keyphrase_primary_fallback_count
        )
        for period in summary.periods
    )
