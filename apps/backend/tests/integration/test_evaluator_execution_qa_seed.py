from __future__ import annotations

import pytest
from app.core.config import get_settings
from app.db.seeds import QA_SEED_KEY, seed_evaluator_execution_qa
from app.models.evaluations import EvaluationPeriod, IntendedEvaluator
from app.services.evaluations.execution import EvaluationExecutionService
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession


@pytest.mark.asyncio
async def test_evaluator_execution_qa_seed_creates_pending_and_history_for_both_roles(
    db_session: AsyncSession,
) -> None:
    first_summary = await seed_evaluator_execution_qa(db_session)
    second_summary = await seed_evaluator_execution_qa(db_session)

    assert first_summary.period_id == second_summary.period_id

    periods = (await db_session.execute(select(EvaluationPeriod))).scalars().all()
    period = next(
        row for row in periods if (row.summary_snapshot or {}).get('seed_key') == QA_SEED_KEY
    )
    assert period.assessment_period == 'midterm'

    accounts_by_role = {account.role: account for account in second_summary.accounts}
    settings = get_settings()

    student_service = EvaluationExecutionService(session=db_session, settings=settings)
    student_pending = await student_service.list_pending(
        university_id=second_summary.university_id,
        evaluator_id=accounts_by_role['student'].user_id,
        evaluator_role=IntendedEvaluator.STUDENT,
    )
    student_history = await student_service.list_history(
        university_id=second_summary.university_id,
        evaluator_id=accounts_by_role['student'].user_id,
        evaluator_role=IntendedEvaluator.STUDENT,
    )
    assert len(student_pending.items) == 1
    assert len(student_history.items) == 1
    assert student_pending.items[0].subject_offering is not None
    assert (
        student_pending.items[0].subject_offering.edp_code
        == second_summary.student_pending_edp_code
    )

    department_head_service = EvaluationExecutionService(session=db_session, settings=settings)
    department_head_pending = await department_head_service.list_pending(
        university_id=second_summary.university_id,
        evaluator_id=accounts_by_role['department_head'].user_id,
        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
    )
    department_head_history = await department_head_service.list_history(
        university_id=second_summary.university_id,
        evaluator_id=accounts_by_role['department_head'].user_id,
        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
    )
    assert len(department_head_pending.items) == 1
    assert len(department_head_history.items) == 1
    assert department_head_pending.items[0].subject_offering is None
