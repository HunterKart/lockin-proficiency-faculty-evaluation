from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path

import app.jobs.evaluation_analysis as analysis_jobs
import app.jobs.evaluations as lifecycle_jobs
import app.services.evaluations.analysis_preflight as analysis_preflight_service
import pytest
from app.core.config import settings
from app.models.academic import Subject, SubjectOffering, SubjectType
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationSubmission,
    EvaluationSubmissionItem,
    EvaluationTask,
    EvaluationTemplate,
    EvaluationTemplateVersion,
    IntendedEvaluator,
    PeriodState,
    QuestionType,
    TaskStatus,
    TemplateMode,
)
from app.models.evaluations_analysis import (
    AnalysisRunStatus,
    AnalysisScoreComposition,
    EvaluationAnalysisBatch,
    EvaluationAnalysisKeyphrase,
    EvaluationAnalysisQualitativeResponse,
    EvaluationAnalysisQuantitativeAccumulator,
    EvaluationAnalysisQuantitativeCriterionAccumulator,
    EvaluationAnalysisRun,
    EvaluationAnalysisSubjectQuantitativeAccumulator,
    EvaluationDepartmentResult,
    EvaluationFacultyQualitativeResult,
    EvaluationFacultyQuantitativeResult,
    EvaluationFacultyResult,
    EvaluationSubjectResult,
    EvaluationUniversityResult,
)
from app.models.university import University
from app.services.evaluations.analysis_keyphrases import AnalysisKeyphraseAssetError
from app.services.evaluations.analysis_runs import EvaluationAnalysisRunService
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from tests.integration.analysis_keyphrase_fakes import patch_noop_keyphrase_service

pytestmark = pytest.mark.asyncio

DEFAULT_TERM_ID = 1
DEFAULT_MODALITY_ID = 2


def _analysis_test_settings(**updates: object):
    return settings.model_copy(
        update={
            'analysis_pipeline_enabled': True,
            'analysis_pipeline_batch_size': 1,
            **updates,
        }
    )


async def _load_template_source(
    db_session: AsyncSession,
    *,
    template_id: int,
) -> EvaluationTemplate:
    result = await db_session.execute(
        select(EvaluationTemplate)
        .options(
            selectinload(EvaluationTemplate.criteria),
            selectinload(EvaluationTemplate.questions),
        )
        .where(EvaluationTemplate.id == template_id)
    )
    return result.scalar_one()


async def _create_template_version(
    db_session: AsyncSession,
    *,
    template: EvaluationTemplate,
) -> tuple[EvaluationTemplateVersion, list[int]]:
    template_source = await _load_template_source(db_session, template_id=template.id)
    ordered_questions = sorted(template_source.questions, key=lambda question: question.order_index)
    payload = {
        'name': template_source.name,
        'intended_evaluator': template_source.intended_evaluator.value,
        'likert_scale': template_source.likert_scale.value,
        'criteria': [
            {
                'id': criterion.id,
                'order_index': criterion.order_index,
                'title': criterion.title,
                'description': criterion.description,
                'weight_pct': float(criterion.weight_pct),
            }
            for criterion in template_source.criteria
        ],
        'questions': [
            {
                'id': question.id,
                'criterion_id': question.criterion_id,
                'type': question.type.value,
                'prompt': question.prompt,
                'placeholder': question.placeholder,
                'is_required': question.is_required,
                'order_index': question.order_index,
            }
            for question in ordered_questions
        ],
    }
    template_version = EvaluationTemplateVersion(
        template_id=template.id,
        version_number=template.version,
        payload=payload,
    )
    db_session.add(template_version)
    await db_session.flush()
    return template_version, [question.id for question in ordered_questions]


async def _seed_analysis_period(
    db_session: AsyncSession,
    *,
    evaluation_template_factory,
    user_factory,
    with_submission: bool,
) -> EvaluationPeriod:
    template = await evaluation_template_factory(intended=IntendedEvaluator.SHARED)
    template_version, question_ids = await _create_template_version(db_session, template=template)
    university = await db_session.get(University, template.university_id)
    assert university is not None

    reference_time = datetime.now(tz=UTC)
    period = EvaluationPeriod(
        university_id=university.id,
        term_id=DEFAULT_TERM_ID,
        modality_id=DEFAULT_MODALITY_ID,
        assessment_period='midterm',
        state=PeriodState.ACTIVE,
        start_at=reference_time - timedelta(days=7),
        end_at=reference_time - timedelta(minutes=5),
        template_mode=TemplateMode.SHARED,
        notification_enabled=False,
        created_by=template.created_by,
        updated_by=template.created_by,
    )
    db_session.add(period)
    await db_session.flush()

    db_session.add_all(
        [
            EvaluationPeriodTemplate(
                period_id=period.id,
                template_id=template.id,
                template_version_id=template_version.id,
                evaluator_role=IntendedEvaluator.STUDENT,
                assigned_by=template.created_by,
            ),
            EvaluationPeriodTemplate(
                period_id=period.id,
                template_id=template.id,
                template_version_id=template_version.id,
                evaluator_role=IntendedEvaluator.DEPARTMENT_HEAD,
                assigned_by=template.created_by,
            ),
        ]
    )
    await db_session.flush()

    if with_submission:
        faculty = await user_factory(university=university, username='analysis.faculty')
        student = await user_factory(university=university, username='analysis.student')
        subject = Subject(
            university_id=university.id,
            subject_name_abbreviated='ANA101',
            subject_full_name='Analysis Subject',
        )
        db_session.add(subject)
        await db_session.flush()

        offering = SubjectOffering(
            university_id=university.id,
            subject_id=subject.id,
            faculty_id=faculty.id,
            school_term_id=DEFAULT_TERM_ID,
            modality_id=DEFAULT_MODALITY_ID,
            edp_code='ANA-OFR-001',
            subject_type=SubjectType.STANDARD,
        )
        db_session.add(offering)
        await db_session.flush()

        task = EvaluationTask(
            period_id=period.id,
            template_id=template.id,
            template_version_id=template_version.id,
            evaluator_id=student.id,
            evaluator_role=IntendedEvaluator.STUDENT,
            faculty_id=faculty.id,
            identity_key=f'subject_offering:{offering.id}',
            subject_id=subject.id,
            subject_offering_id=offering.id,
            status=TaskStatus.SUBMITTED,
            due_at=reference_time,
            submitted_at=reference_time,
        )
        db_session.add(task)
        await db_session.flush()

        submission = EvaluationSubmission(
            task_id=task.id,
            template_version_id=template_version.id,
            period_id=period.id,
            evaluator_id=student.id,
            evaluator_role=IntendedEvaluator.STUDENT,
            faculty_id=faculty.id,
            subject_id=subject.id,
            subject_offering_id=offering.id,
            submitted_at=reference_time,
        )
        db_session.add(submission)
        await db_session.flush()

        db_session.add_all(
            [
                EvaluationSubmissionItem(
                    submission_id=submission.id,
                    template_question_id=question_ids[0],
                    question_prompt='Question 1',
                    criterion_title='Criterion 1',
                    response_type=QuestionType.LIKERT,
                    likert_value=5,
                ),
                EvaluationSubmissionItem(
                    submission_id=submission.id,
                    template_question_id=question_ids[1],
                    question_prompt='Question 2',
                    criterion_title='Criterion 2',
                    response_type=QuestionType.LIKERT,
                    likert_value=4,
                ),
                EvaluationSubmissionItem(
                    submission_id=submission.id,
                    template_question_id=question_ids[2],
                    question_prompt='Question 3',
                    criterion_title='Criterion 3',
                    response_type=QuestionType.LIKERT,
                    likert_value=5,
                ),
                EvaluationSubmissionItem(
                    submission_id=submission.id,
                    template_question_id=question_ids[3],
                    question_prompt='General feedback',
                    criterion_title=None,
                    response_type=QuestionType.OPEN_ENDED,
                    text_value=(
                        'This is a detailed qualitative response that clears the minimum length '
                        'guard for analysis preflight.'
                    ),
                ),
            ]
        )

    await db_session.commit()
    await db_session.refresh(period)
    return period


def _patch_task_materialization(monkeypatch) -> None:
    async def _noop_materialize(*args, **kwargs):
        _ = (args, kwargs)
        return lifecycle_jobs.AssignmentTaskMaterializationResult(
            created_student_task_count=0,
            created_department_head_task_count=0,
            created_task_ids=(),
        )

    monkeypatch.setattr(
        lifecycle_jobs.AssignmentTaskService,
        'materialize_period_tasks',
        _noop_materialize,
    )


async def _count_analysis_result_rows(db_session: AsyncSession) -> dict[str, int]:
    models = {
        'batches': EvaluationAnalysisBatch,
        'quantitative_accumulators': EvaluationAnalysisQuantitativeAccumulator,
        'subject_quantitative_accumulators': EvaluationAnalysisSubjectQuantitativeAccumulator,
        'quantitative_criterion_accumulators': EvaluationAnalysisQuantitativeCriterionAccumulator,
        'qualitative_responses': EvaluationAnalysisQualitativeResponse,
        'keyphrases': EvaluationAnalysisKeyphrase,
        'faculty_quantitative_results': EvaluationFacultyQuantitativeResult,
        'faculty_qualitative_results': EvaluationFacultyQualitativeResult,
        'faculty_composite_results': EvaluationFacultyResult,
        'subject_results': EvaluationSubjectResult,
        'department_results': EvaluationDepartmentResult,
        'university_results': EvaluationUniversityResult,
    }
    counts: dict[str, int] = {}
    for label, model in models.items():
        counts[label] = int(await db_session.scalar(select(func.count(model.id))) or 0)
    return counts


@pytest.mark.asyncio
async def test_eligible_ended_period_creates_one_run_and_duplicate_trigger_is_replay_safe(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    patched_settings = _analysis_test_settings()
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    _patch_task_materialization(monkeypatch)
    patch_noop_keyphrase_service(monkeypatch)

    period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=True,
    )

    end_result = await lifecycle_jobs.run_end_job(
        session=db_session,
        period_id=period.id,
        reference_time=period.end_at + timedelta(minutes=10),
    )
    assert end_result.action == 'ended'

    run = await db_session.scalar(
        select(EvaluationAnalysisRun).where(EvaluationAnalysisRun.period_id == period.id)
    )
    assert run is not None
    assert run.status is AnalysisRunStatus.PENDING

    duplicate = await EvaluationAnalysisRunService(
        session=db_session,
        settings=patched_settings,
    ).ensure_pending_run(period=period)
    assert duplicate.created is False
    assert duplicate.run.id == run.id
    assert await db_session.scalar(select(func.count(EvaluationAnalysisRun.id))) == 1

    analysis_result = await analysis_jobs.run_evaluation_analysis_job(
        session=db_session,
        period_id=period.id,
    )
    assert analysis_result.action == 'completed'
    assert analysis_result.run_id == run.id
    assert analysis_result.status_after == 'completed'
    assert analysis_result.no_responses is False
    assert analysis_result.has_incomplete_results_warning is False

    await db_session.refresh(run)
    assert run.status is AnalysisRunStatus.COMPLETED
    assert run.batch_count == 1
    assert await _count_analysis_result_rows(db_session) == {
        'batches': 1,
        'quantitative_accumulators': 3,
        'subject_quantitative_accumulators': 3,
        'quantitative_criterion_accumulators': 3,
        'qualitative_responses': 1,
        'keyphrases': 0,
        'faculty_quantitative_results': 1,
        'faculty_qualitative_results': 1,
        'faculty_composite_results': 1,
        'subject_results': 1,
        'department_results': 0,
        'university_results': 1,
    }


@pytest.mark.asyncio
async def test_end_job_can_skip_auto_enqueue_for_inline_qa_paths(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    patched_settings = _analysis_test_settings()
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    _patch_task_materialization(monkeypatch)

    queued_period_ids: list[int] = []
    monkeypatch.setattr(
        lifecycle_jobs,
        'queue_period_analysis_job',
        lambda *, period_id, request_id=None: queued_period_ids.append(period_id) or 'job-id',
    )

    period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=True,
    )

    end_result = await lifecycle_jobs.run_end_job(
        session=db_session,
        period_id=period.id,
        reference_time=period.end_at + timedelta(minutes=10),
        enqueue_analysis=False,
    )

    assert end_result.action == 'ended'
    run = await db_session.scalar(
        select(EvaluationAnalysisRun).where(EvaluationAnalysisRun.period_id == period.id)
    )
    assert run is not None
    assert run.status is AnalysisRunStatus.PENDING
    assert queued_period_ids == []


@pytest.mark.asyncio
async def test_zero_response_period_finishes_with_terminal_success_and_no_batches(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    patched_settings = _analysis_test_settings(
        analysis_pipeline_model_release_name='missing-release-for-zero-response',
    )
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    _patch_task_materialization(monkeypatch)
    patch_noop_keyphrase_service(monkeypatch)

    period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=False,
    )

    await lifecycle_jobs.run_end_job(
        session=db_session,
        period_id=period.id,
        reference_time=period.end_at + timedelta(minutes=10),
    )
    run = await db_session.scalar(
        select(EvaluationAnalysisRun).where(EvaluationAnalysisRun.period_id == period.id)
    )
    assert run is not None

    analysis_result = await analysis_jobs.run_evaluation_analysis_job(
        session=db_session,
        period_id=period.id,
    )
    assert analysis_result.action == 'completed'
    assert analysis_result.run_id == run.id
    assert analysis_result.status_after == 'completed'
    assert analysis_result.no_responses is True
    assert analysis_result.has_incomplete_results_warning is False

    await db_session.refresh(run)
    assert run.status is AnalysisRunStatus.COMPLETED
    assert run.no_responses is True
    assert run.faculty_with_no_results == []
    assert run.batch_count == 0
    assert await _count_analysis_result_rows(db_session) == {
        'batches': 0,
        'quantitative_accumulators': 0,
        'subject_quantitative_accumulators': 0,
        'quantitative_criterion_accumulators': 0,
        'qualitative_responses': 0,
        'keyphrases': 0,
        'faculty_quantitative_results': 0,
        'faculty_qualitative_results': 0,
        'faculty_composite_results': 0,
        'subject_results': 0,
        'department_results': 0,
        'university_results': 0,
    }


@pytest.mark.asyncio
async def test_coordinator_queues_first_batch_with_persisted_batch_id(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    patched_settings = _analysis_test_settings()
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    _patch_task_materialization(monkeypatch)
    patch_noop_keyphrase_service(monkeypatch)

    queued_batches: list[tuple[int, int | None, int]] = []

    def _capture_queue_batch(
        *,
        run_id: int,
        batch_id: int,
        batch_index: int,
        request_id: str | None = None,
        delay_seconds: int | None = None,
    ) -> str:
        _ = (request_id, delay_seconds)
        queued_batches.append((run_id, batch_id, batch_index))
        return f'batch-job-{run_id}-{batch_id}'

    monkeypatch.setattr(analysis_jobs, 'queue_analysis_batch_job', _capture_queue_batch)

    period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=True,
    )

    await lifecycle_jobs.run_end_job(
        session=db_session,
        period_id=period.id,
        reference_time=period.end_at + timedelta(minutes=10),
    )

    result = await analysis_jobs.run_evaluation_analysis_coordinator_job(
        session=db_session,
        period_id=period.id,
        queue_follow_up=True,
    )

    assert result.action == 'queued'
    assert result.run_id is not None
    assert result.queued_batch_id is not None
    assert queued_batches == [(result.run_id, result.queued_batch_id, 0)]


@pytest.mark.asyncio
async def test_preflight_failure_stores_actionable_error_summary_before_batch_creation(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    patched_settings = _analysis_test_settings(
        analysis_pipeline_model_release_name='missing-release-for-preflight',
    )
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    _patch_task_materialization(monkeypatch)
    patch_noop_keyphrase_service(monkeypatch)

    period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=True,
    )

    await lifecycle_jobs.run_end_job(
        session=db_session,
        period_id=period.id,
        reference_time=period.end_at + timedelta(minutes=10),
    )
    run = await db_session.scalar(
        select(EvaluationAnalysisRun).where(EvaluationAnalysisRun.period_id == period.id)
    )
    assert run is not None

    analysis_result = await analysis_jobs.run_evaluation_analysis_job(
        session=db_session,
        period_id=period.id,
    )
    assert analysis_result.action == 'failed'
    assert analysis_result.run_id == run.id
    assert analysis_result.status_after == 'failed'
    assert analysis_result.no_responses is False
    assert analysis_result.has_incomplete_results_warning is False

    await db_session.refresh(run)
    assert run.status is AnalysisRunStatus.FAILED
    assert run.batch_count == 0
    assert await db_session.scalar(select(func.count(EvaluationAnalysisBatch.id))) == 0
    expected_model_root = Path(patched_settings.analysis_pipeline_model_root)
    if not expected_model_root.is_absolute():
        expected_model_root = Path(analysis_preflight_service.__file__).resolve().parents[3] / (
            expected_model_root
        )
    expected_release_path = (
        expected_model_root / patched_settings.analysis_pipeline_model_release_name
    )
    assert run.error_summary == [
        {
            'stage': 'preflight',
            'code': 'analysis_model_release_missing',
            'message': 'The staged sentiment model release is missing.',
            'meta': {'release_path': str(expected_release_path)},
        }
    ]


@pytest.mark.asyncio
async def test_preflight_failure_records_missing_keyphrase_assets_before_batch_creation(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    patched_settings = _analysis_test_settings()
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    _patch_task_materialization(monkeypatch)

    def _raise_keyphrase_asset_error(cls, *, settings) -> None:
        _ = settings
        raise AnalysisKeyphraseAssetError('Keyphrase assets are unavailable.')

    monkeypatch.setattr(
        analysis_preflight_service.AnalysisKeyphraseService,
        'validate_runtime_assets',
        classmethod(_raise_keyphrase_asset_error),
    )

    period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=True,
    )

    await lifecycle_jobs.run_end_job(
        session=db_session,
        period_id=period.id,
        reference_time=period.end_at + timedelta(minutes=10),
    )
    run = await db_session.scalar(
        select(EvaluationAnalysisRun).where(EvaluationAnalysisRun.period_id == period.id)
    )
    assert run is not None

    analysis_result = await analysis_jobs.run_evaluation_analysis_job(
        session=db_session,
        period_id=period.id,
    )
    assert analysis_result.action == 'failed'
    assert analysis_result.run_id == run.id
    assert analysis_result.status_after == 'failed'
    assert analysis_result.no_responses is False
    assert analysis_result.has_incomplete_results_warning is False

    await db_session.refresh(run)
    assert run.status is AnalysisRunStatus.FAILED
    assert run.batch_count == 0
    assert await db_session.scalar(select(func.count(EvaluationAnalysisBatch.id))) == 0
    assert run.error_summary == [
        {
            'stage': 'preflight',
            'code': 'analysis_keyphrase_assets_unavailable',
            'message': 'The configured keyphrase runtime assets are not available locally.',
            'meta': {
                'keybert_model_name': 'sentence-transformers/paraphrase-xlm-r-multilingual-v1',
                'spacy_model_name': 'en_core_web_sm',
            },
        }
    ]


@pytest.mark.asyncio
async def test_preflight_failure_rejects_invalid_or_unhydrated_release_files_before_batch_creation(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
    monkeypatch,
    tmp_path: Path,
) -> None:
    release_name = 'invalid-release-for-preflight'
    release_root = tmp_path / release_name
    release_root.mkdir()

    pointer_text = (
        'version https://git-lfs.github.com/spec/v1\n'
        'oid sha256:test\n'
        'size 147\n'
    )
    (release_root / 'artifact-manifest.json').write_text('{}', encoding='utf-8')
    (release_root / 'config.json').write_text('{}', encoding='utf-8')
    (release_root / 'label_map.json').write_text(pointer_text, encoding='utf-8')
    (release_root / 'metrics.json').write_text('{}', encoding='utf-8')
    (release_root / 'model.safetensors').write_bytes(b'not-a-real-model')
    (release_root / 'special_tokens_map.json').write_text('{}', encoding='utf-8')
    (release_root / 'tokenizer.json').write_text('{}', encoding='utf-8')
    (release_root / 'tokenizer_config.json').write_text('{}', encoding='utf-8')
    (release_root / 'training_config.yaml').write_text('max_length: 256\n', encoding='utf-8')

    patched_settings = _analysis_test_settings(
        analysis_pipeline_model_root=str(tmp_path),
        analysis_pipeline_model_release_name=release_name,
    )
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    _patch_task_materialization(monkeypatch)
    patch_noop_keyphrase_service(monkeypatch)

    period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=True,
    )

    await lifecycle_jobs.run_end_job(
        session=db_session,
        period_id=period.id,
        reference_time=period.end_at + timedelta(minutes=10),
    )
    run = await db_session.scalar(
        select(EvaluationAnalysisRun).where(EvaluationAnalysisRun.period_id == period.id)
    )
    assert run is not None

    analysis_result = await analysis_jobs.run_evaluation_analysis_job(
        session=db_session,
        period_id=period.id,
    )
    assert analysis_result.action == 'failed'
    assert analysis_result.run_id == run.id
    assert analysis_result.status_after == 'failed'
    assert analysis_result.no_responses is False
    assert analysis_result.has_incomplete_results_warning is False

    await db_session.refresh(run)
    assert run.status is AnalysisRunStatus.FAILED
    assert run.batch_count == 0
    assert await db_session.scalar(select(func.count(EvaluationAnalysisBatch.id))) == 0
    assert run.error_summary == [
        {
            'stage': 'preflight',
            'code': 'analysis_model_release_invalid',
            'message': 'The staged sentiment model release contains invalid or unhydrated files.',
            'meta': {
                'release_path': str(release_root),
                'invalid_files': [
                    {
                        'file': 'label_map.json',
                        'reason': 'git_lfs_pointer',
                    }
                ],
            },
        }
    ]


@pytest.mark.asyncio
async def test_failed_run_rerun_reuses_run_id_and_rematerializes_results_cleanly(
    db_session: AsyncSession,
    evaluation_template_factory,
    user_factory,
    monkeypatch,
) -> None:
    patched_settings = _analysis_test_settings()
    monkeypatch.setattr(lifecycle_jobs, 'settings', patched_settings)
    monkeypatch.setattr(analysis_jobs, 'settings', patched_settings)
    _patch_task_materialization(monkeypatch)
    patch_noop_keyphrase_service(monkeypatch)

    period = await _seed_analysis_period(
        db_session,
        evaluation_template_factory=evaluation_template_factory,
        user_factory=user_factory,
        with_submission=True,
    )

    await lifecycle_jobs.run_end_job(
        session=db_session,
        period_id=period.id,
        reference_time=period.end_at + timedelta(minutes=10),
    )
    first_result = await analysis_jobs.run_evaluation_analysis_job(
        session=db_session,
        period_id=period.id,
    )
    assert first_result.action == 'completed'
    assert first_result.run_id is not None

    run = await db_session.scalar(
        select(EvaluationAnalysisRun).where(EvaluationAnalysisRun.id == first_result.run_id)
    )
    assert run is not None
    original_run_id = run.id

    faculty_row = await db_session.scalar(
        select(EvaluationFacultyResult).where(EvaluationFacultyResult.run_id == run.id)
    )
    assert faculty_row is not None
    faculty_row.overall_score = Decimal('0.1111')
    run.faculty_with_no_results = [999]
    run.status = AnalysisRunStatus.FAILED
    db_session.add(
        EvaluationFacultyResult(
            run_id=run.id,
            period_id=run.period_id,
            faculty_id=999,
            overall_score=Decimal('0.2222'),
            score_composition=AnalysisScoreComposition.QUALITATIVE_ONLY,
            partial_fallback=False,
        )
    )
    db_session.add(
        EvaluationSubjectResult(
            run_id=run.id,
            period_id=run.period_id,
            faculty_id=999,
            subject_id=999,
            quantitative_score_normalized=Decimal('0.3333'),
            overall_score=Decimal('0.3333'),
            score_composition=AnalysisScoreComposition.QUANTITATIVE_ONLY,
        )
    )
    await db_session.commit()

    rerun_result = await analysis_jobs.run_evaluation_analysis_job(
        session=db_session,
        period_id=period.id,
    )
    assert rerun_result.action == 'completed'
    assert rerun_result.run_id == original_run_id
    assert rerun_result.status_after == AnalysisRunStatus.COMPLETED.value

    await db_session.refresh(run)
    assert run.status is AnalysisRunStatus.COMPLETED
    assert run.faculty_with_no_results == []

    faculty_rows = (
        (
            await db_session.execute(
                select(EvaluationFacultyResult)
                .where(EvaluationFacultyResult.run_id == run.id)
                .order_by(EvaluationFacultyResult.faculty_id)
            )
        )
        .scalars()
        .all()
    )
    assert len(faculty_rows) == 1
    assert faculty_rows[0].faculty_id != 999
    assert Decimal(str(faculty_rows[0].overall_score)) != Decimal('0.1111')

    subject_rows = (
        (
            await db_session.execute(
                select(EvaluationSubjectResult)
                .where(EvaluationSubjectResult.run_id == run.id)
                .order_by(EvaluationSubjectResult.faculty_id, EvaluationSubjectResult.subject_id)
            )
        )
        .scalars()
        .all()
    )
    assert len(subject_rows) == 1
    assert subject_rows[0].faculty_id != 999
