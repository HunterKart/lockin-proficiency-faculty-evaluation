from __future__ import annotations

from types import SimpleNamespace

from app.models.evaluations import IntendedEvaluator, QuestionType
from app.services.evaluations.dashboard_manual_qa import (
    _displayable_period_records,
    _likert_values_for_task,
    _open_ended_text_for_task,
)


def _task(*, faculty_id: int, evaluator_id: int, evaluator_role: IntendedEvaluator):
    return SimpleNamespace(
        faculty_id=faculty_id,
        evaluator_id=evaluator_id,
        evaluator_role=evaluator_role,
        template_version=SimpleNamespace(
            payload={
                'questions': [
                    {'id': 1, 'type': QuestionType.LIKERT.value},
                    {'id': 2, 'type': QuestionType.LIKERT.value},
                    {'id': 3, 'type': QuestionType.LIKERT.value},
                ]
            }
        ),
    )


def test_likert_values_create_stronger_spread_between_high_and_low_performing_faculty() -> None:
    faculty_rank = {
        1: (0, 0),  # strong profile
        2: (0, 2),  # struggling profile
    }
    student_rank = {10: (0, 0)}

    strong_values = _likert_values_for_task(
        task=_task(
            faculty_id=1,
            evaluator_id=10,
            evaluator_role=IntendedEvaluator.STUDENT,
        ),
        period_index=0,
        faculty_rank=faculty_rank,
        student_rank=student_rank,
    )
    struggling_values = _likert_values_for_task(
        task=_task(
            faculty_id=2,
            evaluator_id=10,
            evaluator_role=IntendedEvaluator.STUDENT,
        ),
        period_index=0,
        faculty_rank=faculty_rank,
        student_rank=student_rank,
    )

    assert sum(strong_values) / len(strong_values) > 3.25
    assert sum(struggling_values) / len(struggling_values) < 3.25


def test_open_ended_text_negative_branches_use_explicitly_negative_language() -> None:
    faculty_rank = {1: (0, 2)}
    student_rank = {10: (0, 0)}

    student_text = _open_ended_text_for_task(
        task=_task(
            faculty_id=1,
            evaluator_id=10,
            evaluator_role=IntendedEvaluator.STUDENT,
        ),
        likert_values=(2, 2, 1),
        period_index=0,
        faculty_rank=faculty_rank,
        student_rank=student_rank,
    )
    department_head_text = _open_ended_text_for_task(
        task=_task(
            faculty_id=1,
            evaluator_id=10,
            evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
        ),
        likert_values=(2, 1, 2),
        period_index=0,
        faculty_rank=faculty_rank,
        student_rank=student_rank,
    )

    assert 'Feedback arrives late' in student_text
    assert 'difficulty keeping up' in student_text
    assert 'recurring problems' in department_head_text
    assert 'corrective support' in department_head_text


def test_open_ended_text_department_head_mid_branch_uses_mixed_language() -> None:
    faculty_rank = {1: (0, 1)}
    student_rank = {10: (0, 0)}

    department_head_text = _open_ended_text_for_task(
        task=_task(
            faculty_id=1,
            evaluator_id=10,
            evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
        ),
        likert_values=(3, 3, 4),
        period_index=0,
        faculty_rank=faculty_rank,
        student_rank=student_rank,
    )

    assert 'workable for the department' in department_head_text
    assert 'more consistent during busier weeks' in department_head_text


def test_displayable_period_records_ignores_periodless_and_incomplete_rows() -> None:
    records = [
        SimpleNamespace(period=None),
        SimpleNamespace(
            period=SimpleNamespace(
                period_id=7,
                school_year_label='AY 2025 - 2026',
                semester='1st Semester',
                assessment_period_label=None,
            )
        ),
        SimpleNamespace(
            period=SimpleNamespace(
                period_id=8,
                school_year_label='AY 2025 - 2026',
                semester='1st Semester',
                assessment_period_label='Midterm',
            )
        ),
    ]

    displayable = _displayable_period_records(records=records)

    assert len(displayable) == 1
    assert displayable[0].period.period_id == 8
