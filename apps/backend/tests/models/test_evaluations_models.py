from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationSubmission,
    EvaluationSubmissionFlag,
    EvaluationSubmissionItem,
    EvaluationTask,
    EvaluationTemplate,
    EvaluationTemplateVersion,
    IntendedEvaluator,
    QuestionType,
    SubmissionFlagDetector,
    SubmissionFlagType,
    TaskStatus,
    TemplateQuestion,
    TemplateStatus,
)
from app.models.university import University
from app.models.user import User
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

DEFAULT_TERM_ID = 1
DEFAULT_MODALITY_ID = 2


@pytest.mark.asyncio
async def test_template_persists_with_criteria_and_questions(
    db_session: AsyncSession,
    evaluation_template_factory,
) -> None:
    template: EvaluationTemplate = await evaluation_template_factory(status=TemplateStatus.ACTIVE)

    result = await db_session.execute(
        select(EvaluationTemplate)
        .options(
            selectinload(EvaluationTemplate.criteria),
            selectinload(EvaluationTemplate.questions),
        )
        .where(EvaluationTemplate.id == template.id)
    )
    stored = result.scalar_one()

    assert stored.name == template.name
    assert len(stored.criteria) == 3
    assert any(question.type is QuestionType.OPEN_ENDED for question in stored.questions)
    assert stored.created_by_user is not None


@pytest.mark.asyncio
async def test_submission_captures_items_and_flags(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
) -> None:
    template: EvaluationTemplate = await evaluation_template_factory()
    template_university: University | None = await db_session.get(
        University, template.university_id
    )
    assert template_university is not None
    evaluator: User = await user_factory(university=template_university, username='evaluator.user')

    template_version = EvaluationTemplateVersion(
        template_id=template.id,
        version_number=template.version,
        payload={'snapshot': 'v1'},
    )
    db_session.add(template_version)
    await db_session.flush()

    period = EvaluationPeriod(
        university_id=template.university_id,
        term_id=DEFAULT_TERM_ID,
        modality_id=DEFAULT_MODALITY_ID,
        assessment_period='midterm',
        start_at=datetime.now(tz=UTC),
        end_at=datetime.now(tz=UTC) + timedelta(days=7),
        created_by=template.created_by,
        updated_by=template.created_by,
    )
    db_session.add(period)
    await db_session.flush()

    task = EvaluationTask(
        period_id=period.id,
        template_id=template.id,
        template_version_id=template_version.id,
        evaluator_id=evaluator.id,
        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
        faculty_id=501,
        identity_key='faculty:501',
        subject_id=None,
        subject_offering_id=None,
        status=TaskStatus.PENDING,
        due_at=datetime.now(tz=UTC) + timedelta(days=7),
    )
    db_session.add(task)
    await db_session.flush()

    submission = EvaluationSubmission(
        task_id=task.id,
        template_version_id=template_version.id,
        period_id=period.id,
        evaluator_id=evaluator.id,
        evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
        faculty_id=501,
        subject_id=None,
        subject_offering_id=None,
        overall_score=4.25,
        nudges_triggered={
            'version': 1,
            'codes': ['identical_ratings'],
            'details': {
                'identical_ratings': {
                    'answered_likert_count': 6,
                    'distinct_rating_count': 1,
                    'dominant_share': 1.0,
                    'trigger_reason': 'global_dominance',
                    'uniform_section_keys': [],
                }
            },
        },
        validation_summary={
            'version': 2,
            'outcome': 'warn',
            'total_score': 2,
            'submission_flags': ['STRAIGHT_LINING_DETECTED'],
            'triggered_rules': [],
            'question_issues': {},
            'validated_at': datetime.now(tz=UTC).isoformat(),
        },
    )
    template_question_id = await db_session.scalar(
        select(TemplateQuestion.id).where(TemplateQuestion.template_id == template.id).limit(1)
    )
    submission.items.append(
        EvaluationSubmissionItem(
            template_question_id=template_question_id,
            question_prompt='Question 1',
            criterion_title='Criterion 1',
            response_type=QuestionType.LIKERT,
            likert_value=5,
            validation_metadata={
                'outcome': 'allow',
                'score': 0,
                'response_flags': [],
                'triggered_rules': [],
                'fingerprints': {},
                'validated_at': datetime.now(tz=UTC).isoformat(),
            },
        )
    )
    submission.flags.append(
        EvaluationSubmissionFlag(
            flag_type=SubmissionFlagType.LOW_VARIANCE,
            confidence=0.91,
            context={'details': 'All responses identical'},
            detected_by=SubmissionFlagDetector.SERVER,
        )
    )
    db_session.add(submission)
    await db_session.commit()

    stored = await db_session.scalar(
        select(EvaluationSubmission)
        .options(
            selectinload(EvaluationSubmission.items),
            selectinload(EvaluationSubmission.flags),
        )
        .where(EvaluationSubmission.id == submission.id)
    )
    assert stored is not None
    assert stored.items[0].likert_value == 5
    assert stored.items[0].validation_metadata is not None
    assert stored.flags[0].flag_type is SubmissionFlagType.LOW_VARIANCE
    assert stored.validation_summary is not None
