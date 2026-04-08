from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import func, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

import app.jobs.evaluation_analysis as analysis_jobs
import app.jobs.evaluations as lifecycle_jobs
from app.core.config import Settings, settings
from app.db.seeds import (
    ANALYSIS_QA_SEED_KEY,
    AnalysisQaPeriodExpectation,
    build_analysis_period_expectation,
    load_seeded_analysis_periods,
)
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationSubmission,
    EvaluationTask,
    EvaluationTemplate,
    IntendedEvaluator,
    LikertScale,
)
from app.models.evaluations_analysis import (
    AnalysisEvaluatorRole,
    AnalysisKeyphraseSentimentSource,
    AnalysisRunStatus,
    AnalysisScoreComposition,
    AnalysisSentimentLabel,
    AnalysisSkipReason,
    AnalysisSource,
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
from app.models.user import User
from app.services.evaluations.analysis_preflight import EvaluationAnalysisPreflightService

BACKEND_ROOT = Path(__file__).resolve().parents[3]
ALEMBIC_INI_PATH = BACKEND_ROOT / 'alembic.ini'
_FOUR_DECIMAL_PLACES = Decimal('0.0001')
_LIKERT_SCALE_MIN = Decimal('1')
_LIKERT_SCALE_MAX = {
    LikertScale.FOUR_POINT: Decimal('4'),
    LikertScale.FIVE_POINT: Decimal('5'),
    LikertScale.SEVEN_POINT: Decimal('7'),
}
_PERCENT_BASE = Decimal('100')
_LOW_CONFIDENCE_SOURCE_VALUES = {'primary_fallback'}


@dataclass(frozen=True, slots=True)
class AnalysisPipelineQaPeriodResult:
    period_id: int
    seed_variant: str
    lifecycle_action: str
    analysis_action: str
    run_id: int
    status_after: str


@dataclass(frozen=True, slots=True)
class AnalysisPipelineQaRunSummary:
    alembic_head_revision: str
    periods: tuple[AnalysisPipelineQaPeriodResult, ...]


@dataclass(frozen=True, slots=True)
class _QaRoleContext:
    evaluator_role: AnalysisEvaluatorRole
    scale_max: Decimal
    question_to_criterion: dict[int, int]
    criterion_weights: dict[int, Decimal]


def get_alembic_head_revision() -> str:
    config = Config(str(ALEMBIC_INI_PATH))
    script = ScriptDirectory.from_config(config)
    head = script.get_current_head()
    if head is None:
        raise RuntimeError('Unable to resolve the Alembic head revision.')
    return head


async def run_analysis_pipeline_qa(
    session: AsyncSession,
    *,
    qa_settings: Settings = settings,
) -> AnalysisPipelineQaRunSummary:
    head_revision = get_alembic_head_revision()
    await _ensure_database_at_head(session, head_revision=head_revision)
    if not qa_settings.analysis_pipeline_enabled:
        raise RuntimeError('analysis_pipeline_enabled is off.')

    periods = await load_seeded_analysis_periods(session)
    if not periods:
        raise RuntimeError(
            f'No seeded analysis QA periods were found for seed key {ANALYSIS_QA_SEED_KEY}.'
        )

    preflight_service = EvaluationAnalysisPreflightService(
        session=session,
        settings=qa_settings,
    )
    preflight_service._ensure_model_release_is_staged()

    period_inputs = [(period.id, period.end_at) for period in periods]

    period_results: list[AnalysisPipelineQaPeriodResult] = []
    for period_id, period_end_at in period_inputs:
        expectation = await build_analysis_period_expectation(session, period_id=period_id)
        lifecycle_result = await lifecycle_jobs.run_end_job(
            session=session,
            period_id=period_id,
            reference_time=period_end_at + timedelta(minutes=10),
            enqueue_analysis=False,
        )
        if lifecycle_result.action not in {'ended', 'noop'}:
            raise RuntimeError(
                f'Unexpected lifecycle action for analysis QA period {period_id}: '
                f'{lifecycle_result.action}'
            )

        analysis_result = await analysis_jobs.run_evaluation_analysis_job(
            session=session,
            period_id=period_id,
        )
        if analysis_result.action not in {'completed', 'noop'}:
            raise RuntimeError(
                f'Unexpected analysis action for analysis QA period {period_id}: '
                f'{analysis_result.action}'
            )
        if analysis_result.run_id is None:
            raise RuntimeError(f'Analysis QA period {period_id} did not resolve a run id.')

        run = await session.scalar(
            select(EvaluationAnalysisRun).where(EvaluationAnalysisRun.id == analysis_result.run_id)
        )
        if run is None:
            raise RuntimeError(f'Analysis QA run {analysis_result.run_id} is missing.')
        if run.status is not AnalysisRunStatus.COMPLETED:
            raise RuntimeError(
                f'Analysis QA period {period_id} ended with status {run.status.value}, '
                'expected completed.'
            )

        duplicate_count = await session.scalar(
            select(func.count(EvaluationAnalysisRun.id)).where(
                EvaluationAnalysisRun.period_id == period_id
            )
        )
        if int(duplicate_count or 0) != 1:
            raise RuntimeError(
                f'Analysis QA period {period_id} expected exactly one run, found '
                f'{int(duplicate_count or 0)}.'
            )

        await _verify_run_against_expectation(
            session,
            run_id=run.id,
            expectation=expectation,
            qa_settings=qa_settings,
        )
        period_results.append(
            AnalysisPipelineQaPeriodResult(
                period_id=period_id,
                seed_variant=expectation.seed_variant,
                lifecycle_action=lifecycle_result.action,
                analysis_action=analysis_result.action,
                run_id=run.id,
                status_after=run.status.value,
            )
        )

    return AnalysisPipelineQaRunSummary(
        alembic_head_revision=head_revision,
        periods=tuple(period_results),
    )


async def _ensure_database_at_head(
    session: AsyncSession,
    *,
    head_revision: str,
) -> None:
    try:
        version_rows = (
            (await session.execute(text('SELECT version_num FROM alembic_version'))).scalars().all()
        )
    except SQLAlchemyError as exc:
        raise RuntimeError('Missing Alembic version table. Apply migrations before QA.') from exc

    current_revisions = {str(row) for row in version_rows if row is not None}
    if current_revisions != {head_revision}:
        raise RuntimeError(
            'Database is not at Alembic head. '
            f'Current revisions: {sorted(current_revisions) or ["<none>"]}; '
            f'expected: {head_revision}.'
        )


async def _verify_run_against_expectation(
    session: AsyncSession,
    *,
    run_id: int,
    expectation: AnalysisQaPeriodExpectation,
    qa_settings: Settings,
) -> None:
    run = await session.scalar(
        select(EvaluationAnalysisRun).where(EvaluationAnalysisRun.id == run_id)
    )
    if run is None:
        raise RuntimeError(f'Analysis QA run {run_id} is missing during verification.')

    if run.weight_normalization_applied is not expectation.weight_normalization_applied:
        raise RuntimeError(
            f'Run {run_id} weight_normalization_applied mismatch: '
            f'{run.weight_normalization_applied} != {expectation.weight_normalization_applied}'
        )
    if run.original_weights != expectation.original_weights:
        raise RuntimeError(
            f'Run {run_id} original_weights mismatch: '
            f'{run.original_weights} != {expectation.original_weights}'
        )
    if run.normalized_weights != expectation.normalized_weights:
        raise RuntimeError(
            f'Run {run_id} normalized_weights mismatch: '
            f'{run.normalized_weights} != {expectation.normalized_weights}'
        )

    question_rows = (
        (
            await session.execute(
                select(EvaluationAnalysisQuantitativeAccumulator)
                .where(EvaluationAnalysisQuantitativeAccumulator.run_id == run_id)
                .order_by(
                    EvaluationAnalysisQuantitativeAccumulator.evaluator_role,
                    EvaluationAnalysisQuantitativeAccumulator.template_question_id,
                )
            )
        )
        .scalars()
        .all()
    )
    expected_question_rows = {
        (row.evaluator_role, row.template_question_id): row for row in expectation.question_rows
    }
    if len(question_rows) != len(expected_question_rows):
        raise RuntimeError(
            f'Run {run_id} question row count mismatch: '
            f'{len(question_rows)} != {len(expected_question_rows)}'
        )
    for row in question_rows:
        key = (row.evaluator_role, row.template_question_id)
        expected = expected_question_rows.get(key)
        if expected is None:
            raise RuntimeError(f'Run {run_id} has unexpected question accumulator row {key}.')
        _assert_decimal(
            f'run {run_id} question {row.template_question_id} quantitative_sum',
            row.quantitative_sum,
            expected.quantitative_sum,
        )
        if row.response_count != expected.response_count:
            raise RuntimeError(
                f'Run {run_id} question {row.template_question_id} response_count mismatch: '
                f'{row.response_count} != {expected.response_count}'
            )
        _assert_decimal(
            f'run {run_id} question {row.template_question_id} question_average',
            row.question_average,
            expected.question_average,
        )

    criterion_rows = (
        (
            await session.execute(
                select(EvaluationAnalysisQuantitativeCriterionAccumulator)
                .where(EvaluationAnalysisQuantitativeCriterionAccumulator.run_id == run_id)
                .order_by(
                    EvaluationAnalysisQuantitativeCriterionAccumulator.evaluator_role,
                    EvaluationAnalysisQuantitativeCriterionAccumulator.criterion_id,
                )
            )
        )
        .scalars()
        .all()
    )
    expected_criterion_rows = {
        (row.evaluator_role, row.criterion_id): row for row in expectation.criterion_rows
    }
    if len(criterion_rows) != len(expected_criterion_rows):
        raise RuntimeError(
            f'Run {run_id} criterion row count mismatch: '
            f'{len(criterion_rows)} != {len(expected_criterion_rows)}'
        )
    for row in criterion_rows:
        key = (row.evaluator_role, row.criterion_id)
        expected = expected_criterion_rows.get(key)
        if expected is None:
            raise RuntimeError(f'Run {run_id} has unexpected criterion accumulator row {key}.')
        if row.question_average_map != expected.question_average_map:
            raise RuntimeError(
                f'Run {run_id} criterion {row.criterion_id} question_average_map mismatch: '
                f'{row.question_average_map} != {expected.question_average_map}'
            )
        _assert_decimal(
            f'run {run_id} criterion {row.criterion_id} criterion_average',
            row.criterion_average,
            expected.criterion_average,
        )
        _assert_decimal(
            f'run {run_id} criterion {row.criterion_id} criterion_weight',
            row.criterion_weight,
            expected.criterion_weight,
        )
        _assert_decimal(
            f'run {run_id} criterion {row.criterion_id} criterion_weight_normalized',
            row.criterion_weight_normalized,
            expected.criterion_weight_normalized,
        )
        _assert_decimal(
            f'run {run_id} criterion {row.criterion_id} weighted_sum',
            row.weighted_sum,
            expected.weighted_sum,
        )
        if row.question_count != expected.question_count:
            raise RuntimeError(
                f'Run {run_id} criterion {row.criterion_id} question_count mismatch: '
                f'{row.question_count} != {expected.question_count}'
            )

    qualitative_count = await session.scalar(
        select(func.count(EvaluationAnalysisQualitativeResponse.id)).where(
            EvaluationAnalysisQualitativeResponse.run_id == run_id
        )
    )
    if int(qualitative_count or 0) != expectation.qualitative_response_count:
        raise RuntimeError(
            f'Run {run_id} qualitative row count mismatch: '
            f'{int(qualitative_count or 0)} != {expectation.qualitative_response_count}.'
        )

    qualitative_rows = (
        (
            await session.execute(
                select(EvaluationAnalysisQualitativeResponse)
                .where(EvaluationAnalysisQualitativeResponse.run_id == run_id)
                .order_by(EvaluationAnalysisQualitativeResponse.id)
            )
        )
        .scalars()
        .all()
    )
    skipped_count = 0
    truncated_count = 0
    below_threshold_count = 0
    for row in qualitative_rows:
        if row.skipped:
            if row.analysis_source is not AnalysisSource.PRIMARY:
                raise RuntimeError(
                    f'Run {run_id} skipped qualitative row {row.id} expected '
                    f'analysis_source=primary, found {row.analysis_source.value}.'
                )
            if row.low_confidence:
                raise RuntimeError(
                    f'Run {run_id} skipped qualitative row {row.id} unexpectedly set '
                    'low_confidence=true.'
                )
            skipped_count += 1
            if row.skip_reason not in {
                AnalysisSkipReason.EMPTY_RESPONSE,
                AnalysisSkipReason.BELOW_MINIMUM_LENGTH,
            }:
                raise RuntimeError(
                    f'Run {run_id} qualitative row {row.id} has unexpected skip_reason '
                    f'{row.skip_reason!r}.'
                )
            if any(
                value is not None
                for value in (
                    row.primary_sentiment_label,
                    row.primary_sentiment_distribution,
                    row.primary_confidence_score,
                    row.sentiment_label,
                    row.sentiment_distribution,
                    row.confidence_score,
                    row.qualitative_score,
                )
            ):
                raise RuntimeError(
                    f'Run {run_id} qualitative row {row.id} kept sentiment fields on a skipped row.'
                )
            continue

        if row.truncated:
            truncated_count += 1
        primary_confidence = Decimal(str(row.primary_confidence_score))
        is_below_threshold = primary_confidence < Decimal(
            str(qa_settings.analysis_pipeline_primary_confidence_threshold)
        )
        if is_below_threshold:
            below_threshold_count += 1
            if qa_settings.analysis_pipeline_gemini_enabled:
                if row.analysis_source not in {
                    AnalysisSource.GEMINI,
                    AnalysisSource.PRIMARY_FALLBACK,
                }:
                    raise RuntimeError(
                        f'Run {run_id} qualitative row {row.id} expected analysis_source=gemini '
                        'or primary_fallback after IP-6a, '
                        f'found {row.analysis_source.value}.'
                    )
                if row.analysis_source is AnalysisSource.PRIMARY_FALLBACK:
                    if not row.low_confidence:
                        raise RuntimeError(
                            f'Run {run_id} qualitative row {row.id} expected '
                            'low_confidence=true for primary_fallback.'
                        )
                    if row.primary_sentiment_label != row.sentiment_label:
                        raise RuntimeError(
                            f'Run {run_id} qualitative row {row.id} label drifted on '
                            'primary_fallback.'
                        )
                    if row.primary_sentiment_distribution != row.sentiment_distribution:
                        raise RuntimeError(
                            f'Run {run_id} qualitative row {row.id} distribution drifted on '
                            'primary_fallback.'
                        )
                    if primary_confidence != Decimal(str(row.confidence_score)):
                        raise RuntimeError(
                            f'Run {run_id} qualitative row {row.id} confidence drifted on '
                            'primary_fallback.'
                        )
                else:
                    if row.low_confidence:
                        raise RuntimeError(
                            f'Run {run_id} qualitative row {row.id} unexpectedly set '
                            'low_confidence=true for gemini.'
                        )
            else:
                if row.analysis_source is not AnalysisSource.PRIMARY:
                    raise RuntimeError(
                        f'Run {run_id} qualitative row {row.id} expected analysis_source=primary '
                        'when Gemini is disabled, '
                        f'found {row.analysis_source.value}.'
                    )
                if row.low_confidence:
                    raise RuntimeError(
                        f'Run {run_id} qualitative row {row.id} unexpectedly set '
                        'low_confidence=true while Gemini is disabled.'
                    )
                if row.primary_sentiment_label != row.sentiment_label:
                    raise RuntimeError(
                        f'Run {run_id} qualitative row {row.id} label drifted between primary '
                        'and authoritative fields.'
                    )
                if row.primary_sentiment_distribution != row.sentiment_distribution:
                    raise RuntimeError(
                        f'Run {run_id} qualitative row {row.id} distribution drifted between '
                        'primary and authoritative fields.'
                    )
                if primary_confidence != Decimal(str(row.confidence_score)):
                    raise RuntimeError(
                        f'Run {run_id} qualitative row {row.id} confidence drifted between '
                        'primary and authoritative fields.'
                    )
            continue

        if row.analysis_source is not AnalysisSource.PRIMARY:
            raise RuntimeError(
                f'Run {run_id} qualitative row {row.id} expected analysis_source=primary, '
                f'found {row.analysis_source.value}.'
            )
        if row.low_confidence:
            raise RuntimeError(
                f'Run {run_id} qualitative row {row.id} unexpectedly set low_confidence=true.'
            )
        if row.primary_sentiment_label != row.sentiment_label:
            raise RuntimeError(
                f'Run {run_id} qualitative row {row.id} label drifted between primary and '
                'authoritative fields.'
            )
        if row.primary_sentiment_distribution != row.sentiment_distribution:
            raise RuntimeError(
                f'Run {run_id} qualitative row {row.id} distribution drifted between primary and '
                'authoritative fields.'
            )
        if primary_confidence != Decimal(str(row.confidence_score)):
            raise RuntimeError(
                f'Run {run_id} qualitative row {row.id} confidence drifted between primary and '
                'authoritative fields.'
            )

    if skipped_count != expectation.skipped_response_count:
        raise RuntimeError(
            f'Run {run_id} skipped qualitative count mismatch: '
            f'{skipped_count} != {expectation.skipped_response_count}.'
        )
    if truncated_count != expectation.truncated_response_count:
        raise RuntimeError(
            f'Run {run_id} truncated qualitative count mismatch: '
            f'{truncated_count} != {expectation.truncated_response_count}.'
        )

    if expectation.seed_variant == 'shared' and below_threshold_count < 1:
        raise RuntimeError(
            f'Run {run_id} expected at least one below-threshold shared qualitative row.'
        )
    if expectation.expected_sanitized_response_text is not None and not any(
        row.raw_text == expectation.expected_sanitized_response_text for row in qualitative_rows
    ):
        raise RuntimeError(
            f'Run {run_id} expected one sanitized qualitative row in the separate-period seed.'
        )

    qualitative_rows_by_id = {row.id: row for row in qualitative_rows}
    non_skipped_response_ids = {row.id for row in qualitative_rows if not row.skipped}
    keyphrase_rows = (
        (
            await session.execute(
                select(EvaluationAnalysisKeyphrase)
                .join(
                    EvaluationAnalysisQualitativeResponse,
                    EvaluationAnalysisQualitativeResponse.id
                    == EvaluationAnalysisKeyphrase.qualitative_response_id,
                )
                .where(EvaluationAnalysisQualitativeResponse.run_id == run_id)
                .order_by(
                    EvaluationAnalysisKeyphrase.qualitative_response_id,
                    EvaluationAnalysisKeyphrase.keyphrase_index,
                )
            )
        )
        .scalars()
        .all()
    )
    keyphrases_by_response_id: dict[int, list[EvaluationAnalysisKeyphrase]] = {}
    for keyphrase_row in keyphrase_rows:
        keyphrases_by_response_id.setdefault(keyphrase_row.qualitative_response_id, []).append(
            keyphrase_row
        )

    if unexpected_response_ids := set(keyphrases_by_response_id) - non_skipped_response_ids:
        raise RuntimeError(
            f'Run {run_id} has keyphrases attached to skipped or missing qualitative rows: '
            f'{sorted(unexpected_response_ids)}.'
        )
    if missing_keyphrase_response_ids := non_skipped_response_ids - set(keyphrases_by_response_id):
        raise RuntimeError(
            f'Run {run_id} expected keyphrases for non-skipped qualitative rows: '
            f'{sorted(missing_keyphrase_response_ids)}.'
        )

    expected_gemini_keyphrase_found = False
    for response_id in sorted(non_skipped_response_ids):
        parent_row = qualitative_rows_by_id[response_id]
        response_keyphrases = keyphrases_by_response_id[response_id]
        expected_indexes = list(range(len(response_keyphrases)))
        actual_indexes = [row.keyphrase_index for row in response_keyphrases]
        if actual_indexes != expected_indexes:
            raise RuntimeError(
                f'Run {run_id} qualitative row {response_id} keyphrase indexes are not '
                f'contiguous: {actual_indexes}.'
            )

        for keyphrase_row in response_keyphrases:
            if not keyphrase_row.keyphrase_text.strip():
                raise RuntimeError(
                    f'Run {run_id} qualitative row {response_id} stored an empty keyphrase text.'
                )
            if not (keyphrase_row.normalized_keyphrase or '').strip():
                raise RuntimeError(
                    f'Run {run_id} qualitative row {response_id} stored an empty normalized '
                    'keyphrase.'
                )
            if keyphrase_row.sentiment_label is None:
                raise RuntimeError(
                    f'Run {run_id} qualitative row {response_id} keyphrase '
                    f'{keyphrase_row.id} is missing its sentiment label.'
                )

            if keyphrase_row.sentiment_source is AnalysisKeyphraseSentimentSource.INHERITED:
                if keyphrase_row.analysis_source is not None:
                    raise RuntimeError(
                        f'Run {run_id} qualitative row {response_id} inherited keyphrase '
                        f'{keyphrase_row.id} unexpectedly set analysis_source.'
                    )
                if keyphrase_row.confidence_score is not None:
                    raise RuntimeError(
                        f'Run {run_id} qualitative row {response_id} inherited keyphrase '
                        f'{keyphrase_row.id} unexpectedly set confidence_score.'
                    )
                if keyphrase_row.low_confidence:
                    raise RuntimeError(
                        f'Run {run_id} qualitative row {response_id} inherited keyphrase '
                        f'{keyphrase_row.id} unexpectedly set low_confidence=true.'
                    )
                if keyphrase_row.sentiment_label != parent_row.sentiment_label:
                    raise RuntimeError(
                        f'Run {run_id} qualitative row {response_id} inherited keyphrase '
                        f'{keyphrase_row.id} drifted from the parent authoritative label.'
                    )
                continue

            if keyphrase_row.analysis_source is None:
                raise RuntimeError(
                    f'Run {run_id} qualitative row {response_id} analyzed keyphrase '
                    f'{keyphrase_row.id} is missing analysis_source.'
                )
            if keyphrase_row.confidence_score is None:
                raise RuntimeError(
                    f'Run {run_id} qualitative row {response_id} analyzed keyphrase '
                    f'{keyphrase_row.id} is missing confidence_score.'
                )
            if keyphrase_row.analysis_source is AnalysisSource.PRIMARY_FALLBACK:
                if not keyphrase_row.low_confidence:
                    raise RuntimeError(
                        f'Run {run_id} qualitative row {response_id} primary_fallback keyphrase '
                        f'{keyphrase_row.id} expected low_confidence=true.'
                    )
                continue
            if (
                not qa_settings.analysis_pipeline_gemini_enabled
                and keyphrase_row.analysis_source is not AnalysisSource.PRIMARY
            ):
                raise RuntimeError(
                    f'Run {run_id} qualitative row {response_id} keyphrase '
                    f'{keyphrase_row.id} expected analysis_source=primary while Gemini is '
                    f'disabled, found {keyphrase_row.analysis_source.value}.'
                )
            if keyphrase_row.low_confidence:
                raise RuntimeError(
                    f'Run {run_id} qualitative row {response_id} keyphrase '
                    f'{keyphrase_row.id} unexpectedly set low_confidence=true.'
                )
            if (
                qa_settings.analysis_pipeline_gemini_enabled
                and expectation.expected_sanitized_response_text is not None
                and expectation.expected_gemini_keyphrase_text is not None
                and parent_row.raw_text == expectation.expected_sanitized_response_text
                and keyphrase_row.keyphrase_text == expectation.expected_gemini_keyphrase_text
                and keyphrase_row.analysis_source is AnalysisSource.GEMINI
            ):
                expected_gemini_keyphrase_found = True

    if (
        qa_settings.analysis_pipeline_gemini_enabled
        and expectation.expected_gemini_keyphrase_text is not None
        and not expected_gemini_keyphrase_found
    ):
        raise RuntimeError(
            f'Run {run_id} expected a persisted Gemini-routed keyphrase row for '
            f'{expectation.expected_gemini_keyphrase_text!r}.'
        )

    await _verify_subject_question_rows(
        session,
        run_id=run_id,
        expectation=expectation,
    )
    await _verify_materialized_results(
        session,
        run=run,
        qualitative_rows=qualitative_rows,
        qa_settings=qa_settings,
    )


async def _verify_subject_question_rows(
    session: AsyncSession,
    *,
    run_id: int,
    expectation: AnalysisQaPeriodExpectation,
) -> None:
    subject_rows = (
        (
            await session.execute(
                select(EvaluationAnalysisSubjectQuantitativeAccumulator)
                .where(EvaluationAnalysisSubjectQuantitativeAccumulator.run_id == run_id)
                .order_by(
                    EvaluationAnalysisSubjectQuantitativeAccumulator.subject_id,
                    EvaluationAnalysisSubjectQuantitativeAccumulator.template_question_id,
                )
            )
        )
        .scalars()
        .all()
    )
    expected_rows = {
        (row.subject_id, row.template_question_id): row for row in expectation.subject_question_rows
    }
    if len(subject_rows) != len(expected_rows):
        raise RuntimeError(
            f'Run {run_id} subject question row count mismatch: '
            f'{len(subject_rows)} != {len(expected_rows)}'
        )
    for row in subject_rows:
        key = (int(row.subject_id), int(row.template_question_id))
        expected = expected_rows.get(key)
        if expected is None:
            raise RuntimeError(
                f'Run {run_id} has unexpected subject quantitative accumulator row {key}.'
            )
        if row.evaluator_role is not AnalysisEvaluatorRole.STUDENT:
            raise RuntimeError(
                f'Run {run_id} subject quantitative accumulator {key} expected '
                'evaluator_role=student.'
            )
        _assert_decimal(
            f'run {run_id} subject {row.subject_id} question {row.template_question_id} '
            'quantitative_sum',
            row.quantitative_sum,
            expected.quantitative_sum,
        )
        if row.response_count != expected.response_count:
            raise RuntimeError(
                f'Run {run_id} subject {row.subject_id} question {row.template_question_id} '
                f'response_count mismatch: {row.response_count} != {expected.response_count}'
            )
        _assert_decimal(
            f'run {run_id} subject {row.subject_id} question {row.template_question_id} '
            'question_average',
            row.question_average,
            expected.question_average,
        )


async def _verify_materialized_results(
    session: AsyncSession,
    *,
    run: EvaluationAnalysisRun,
    qualitative_rows: list[EvaluationAnalysisQualitativeResponse],
    qa_settings: Settings,
) -> None:
    role_contexts = await _load_materialization_role_contexts(session, run=run)
    question_rows = (
        (
            await session.execute(
                select(EvaluationAnalysisQuantitativeAccumulator).where(
                    EvaluationAnalysisQuantitativeAccumulator.run_id == run.id
                )
            )
        )
        .scalars()
        .all()
    )
    criterion_rows = (
        (
            await session.execute(
                select(EvaluationAnalysisQuantitativeCriterionAccumulator).where(
                    EvaluationAnalysisQuantitativeCriterionAccumulator.run_id == run.id
                )
            )
        )
        .scalars()
        .all()
    )
    subject_question_rows = (
        (
            await session.execute(
                select(EvaluationAnalysisSubjectQuantitativeAccumulator).where(
                    EvaluationAnalysisSubjectQuantitativeAccumulator.run_id == run.id
                )
            )
        )
        .scalars()
        .all()
    )
    keyphrase_rows = (
        (
            await session.execute(
                select(EvaluationAnalysisKeyphrase)
                .join(
                    EvaluationAnalysisQualitativeResponse,
                    EvaluationAnalysisQualitativeResponse.id
                    == EvaluationAnalysisKeyphrase.qualitative_response_id,
                )
                .where(EvaluationAnalysisQualitativeResponse.run_id == run.id)
                .order_by(
                    EvaluationAnalysisKeyphrase.qualitative_response_id,
                    EvaluationAnalysisKeyphrase.keyphrase_index,
                )
            )
        )
        .scalars()
        .all()
    )
    faculty_scope = await _load_materialization_faculty_scope(session, period_id=run.period_id)

    question_rows_by_scope: dict[
        tuple[int, AnalysisEvaluatorRole], list[EvaluationAnalysisQuantitativeAccumulator]
    ] = defaultdict(list)
    for row in question_rows:
        question_rows_by_scope[(int(row.faculty_id), row.evaluator_role)].append(row)

    criterion_rows_by_scope: dict[
        tuple[int, AnalysisEvaluatorRole],
        list[EvaluationAnalysisQuantitativeCriterionAccumulator],
    ] = defaultdict(list)
    for row in criterion_rows:
        criterion_rows_by_scope[(int(row.faculty_id), row.evaluator_role)].append(row)

    qualitative_rows_by_faculty: dict[int, list[EvaluationAnalysisQualitativeResponse]] = (
        defaultdict(list)
    )
    for row in qualitative_rows:
        qualitative_rows_by_faculty[int(row.faculty_id)].append(row)

    keyphrases_by_response_id: dict[int, list[EvaluationAnalysisKeyphrase]] = defaultdict(list)
    for row in keyphrase_rows:
        keyphrases_by_response_id[int(row.qualitative_response_id)].append(row)

    subject_rows_by_scope: dict[
        tuple[int, int], list[EvaluationAnalysisSubjectQuantitativeAccumulator]
    ] = defaultdict(list)
    for row in subject_question_rows:
        subject_rows_by_scope[(int(row.faculty_id), int(row.subject_id))].append(row)

    faculty_ids = sorted(
        set(faculty_scope['expected_counts'])
        | set(faculty_scope['submitted_counts'])
        | {int(row.faculty_id) for row in question_rows}
        | {int(row.faculty_id) for row in qualitative_rows}
    )

    expected_quantitative: dict[int, dict[str, object]] = {}
    expected_qualitative: dict[int, dict[str, object]] = {}
    expected_composite: dict[int, dict[str, object]] = {}
    faculty_criterion_decimals: dict[int, dict[int, Decimal]] = {}
    faculty_with_no_results: list[int] = []

    for faculty_id in faculty_ids:
        quantitative, criterion_decimals = _build_expected_faculty_quantitative_result(
            faculty_id=faculty_id,
            run=run,
            role_contexts=role_contexts,
            question_rows_by_scope=question_rows_by_scope,
            criterion_rows_by_scope=criterion_rows_by_scope,
            expected_count=faculty_scope['expected_counts'].get(faculty_id, 0),
            submitted_count=faculty_scope['submitted_counts'].get(faculty_id, 0),
        )
        qualitative = _build_expected_faculty_qualitative_result(
            faculty_id=faculty_id,
            qualitative_rows=qualitative_rows_by_faculty.get(faculty_id, []),
            keyphrases_by_response_id=keyphrases_by_response_id,
            qa_settings=qa_settings,
        )
        if quantitative is None and qualitative is None:
            faculty_with_no_results.append(faculty_id)
            continue

        composite = _build_expected_faculty_composite_result(
            run=run,
            quantitative=quantitative,
            qualitative=qualitative,
        )
        if quantitative is None:
            quantitative = {
                'faculty_id': faculty_id,
                'question_averages': {},
                'criterion_averages': {},
                'quantitative_score': None,
                'quantitative_score_normalized': None,
                'completion_rate': _safe_ratio(
                    numerator=faculty_scope['submitted_counts'].get(faculty_id, 0),
                    denominator=faculty_scope['expected_counts'].get(faculty_id, 0),
                ),
                'submitted_count': faculty_scope['submitted_counts'].get(faculty_id, 0),
                'expected_count': faculty_scope['expected_counts'].get(faculty_id, 0),
                'score_composition': composite['score_composition'],
                'partial_fallback': composite['partial_fallback'],
            }
            criterion_decimals = {}
        else:
            quantitative = {
                **quantitative,
                'score_composition': composite['score_composition'],
                'partial_fallback': composite['partial_fallback'],
            }
        if qualitative is None:
            qualitative = {
                'faculty_id': faculty_id,
                'qualitative_score': None,
                'dominant_sentiment': None,
                'sentiment_distribution_summary': _empty_sentiment_distribution_summary(
                    total_skipped=0
                ),
                'top_keywords': [],
                'low_confidence_response_count': 0,
            }
        expected_quantitative[faculty_id] = quantitative
        expected_qualitative[faculty_id] = qualitative
        expected_composite[faculty_id] = composite
        faculty_criterion_decimals[faculty_id] = criterion_decimals

    expected_subject_results = _build_expected_subject_results(
        role_contexts=role_contexts,
        subject_rows_by_scope=subject_rows_by_scope,
        excluded_faculty_ids=set(faculty_with_no_results),
    )
    expected_department_results = _build_expected_department_results(
        expected_qualitative=expected_qualitative,
        expected_composite=expected_composite,
        faculty_criterion_decimals=faculty_criterion_decimals,
        faculty_scope=faculty_scope,
    )
    expected_university_result = _build_expected_university_result(
        department_results=expected_department_results
    )

    if tuple(sorted(run.faculty_with_no_results or [])) != tuple(sorted(faculty_with_no_results)):
        raise RuntimeError(
            f'Run {run.id} faculty_with_no_results mismatch: '
            f'{run.faculty_with_no_results} != {faculty_with_no_results}'
        )
    if tuple(sorted(run.faculty_with_no_results or [])) != tuple():
        raise RuntimeError(
            f'Run {run.id} expected no faculty_with_no_results rows for the seeded QA periods.'
        )

    faculty_quantitative_rows = (
        (
            await session.execute(
                select(EvaluationFacultyQuantitativeResult)
                .where(EvaluationFacultyQuantitativeResult.run_id == run.id)
                .order_by(EvaluationFacultyQuantitativeResult.faculty_id)
            )
        )
        .scalars()
        .all()
    )
    if len(faculty_quantitative_rows) != len(expected_quantitative):
        raise RuntimeError(
            f'Run {run.id} faculty quantitative result count mismatch: '
            f'{len(faculty_quantitative_rows)} != {len(expected_quantitative)}'
        )
    for row in faculty_quantitative_rows:
        expected = expected_quantitative.get(int(row.faculty_id))
        if expected is None:
            raise RuntimeError(
                f'Run {run.id} has unexpected faculty quantitative result row for faculty '
                f'{row.faculty_id}.'
            )
        if row.question_averages != expected['question_averages']:
            raise RuntimeError(
                f'Run {run.id} faculty {row.faculty_id} question_averages mismatch: '
                f'{row.question_averages} != {expected["question_averages"]}'
            )
        if row.criterion_averages != expected['criterion_averages']:
            raise RuntimeError(
                f'Run {run.id} faculty {row.faculty_id} criterion_averages mismatch: '
                f'{row.criterion_averages} != {expected["criterion_averages"]}'
            )
        _assert_optional_decimal(
            f'run {run.id} faculty {row.faculty_id} quantitative_score',
            row.quantitative_score,
            expected['quantitative_score'],
        )
        _assert_optional_decimal(
            f'run {run.id} faculty {row.faculty_id} quantitative_score_normalized',
            row.quantitative_score_normalized,
            expected['quantitative_score_normalized'],
        )
        _assert_optional_decimal(
            f'run {run.id} faculty {row.faculty_id} completion_rate',
            row.completion_rate,
            expected['completion_rate'],
        )
        if row.submitted_count != expected['submitted_count']:
            raise RuntimeError(
                f'Run {run.id} faculty {row.faculty_id} submitted_count mismatch: '
                f'{row.submitted_count} != {expected["submitted_count"]}'
            )
        if row.expected_count != expected['expected_count']:
            raise RuntimeError(
                f'Run {run.id} faculty {row.faculty_id} expected_count mismatch: '
                f'{row.expected_count} != {expected["expected_count"]}'
            )
        if row.score_composition is not expected['score_composition']:
            raise RuntimeError(
                f'Run {run.id} faculty {row.faculty_id} quantitative score_composition '
                f'mismatch: {row.score_composition} != {expected["score_composition"]}'
            )
        if bool(row.partial_fallback) is not bool(expected['partial_fallback']):
            raise RuntimeError(
                f'Run {run.id} faculty {row.faculty_id} quantitative partial_fallback mismatch: '
                f'{row.partial_fallback} != {expected["partial_fallback"]}'
            )

    faculty_qualitative_rows = (
        (
            await session.execute(
                select(EvaluationFacultyQualitativeResult)
                .where(EvaluationFacultyQualitativeResult.run_id == run.id)
                .order_by(EvaluationFacultyQualitativeResult.faculty_id)
            )
        )
        .scalars()
        .all()
    )
    if len(faculty_qualitative_rows) != len(expected_qualitative):
        raise RuntimeError(
            f'Run {run.id} faculty qualitative result count mismatch: '
            f'{len(faculty_qualitative_rows)} != {len(expected_qualitative)}'
        )
    for row in faculty_qualitative_rows:
        expected = expected_qualitative.get(int(row.faculty_id))
        if expected is None:
            raise RuntimeError(
                f'Run {run.id} has unexpected faculty qualitative result row for faculty '
                f'{row.faculty_id}.'
            )
        _assert_optional_decimal(
            f'run {run.id} faculty {row.faculty_id} qualitative_score',
            row.qualitative_score,
            expected['qualitative_score'],
        )
        if row.dominant_sentiment is not expected['dominant_sentiment']:
            raise RuntimeError(
                f'Run {run.id} faculty {row.faculty_id} dominant_sentiment mismatch: '
                f'{row.dominant_sentiment} != {expected["dominant_sentiment"]}'
            )
        if row.sentiment_distribution_summary != expected['sentiment_distribution_summary']:
            raise RuntimeError(
                f'Run {run.id} faculty {row.faculty_id} sentiment_distribution_summary '
                f'mismatch: {row.sentiment_distribution_summary} != '
                f'{expected["sentiment_distribution_summary"]}'
            )
        if row.top_keywords != expected['top_keywords']:
            raise RuntimeError(
                f'Run {run.id} faculty {row.faculty_id} top_keywords mismatch: '
                f'{row.top_keywords} != {expected["top_keywords"]}'
            )
        if row.low_confidence_response_count != expected['low_confidence_response_count']:
            raise RuntimeError(
                f'Run {run.id} faculty {row.faculty_id} low_confidence_response_count '
                f'mismatch: {row.low_confidence_response_count} != '
                f'{expected["low_confidence_response_count"]}'
            )

    faculty_composite_rows = (
        (
            await session.execute(
                select(EvaluationFacultyResult)
                .where(EvaluationFacultyResult.run_id == run.id)
                .order_by(EvaluationFacultyResult.faculty_id)
            )
        )
        .scalars()
        .all()
    )
    if len(faculty_composite_rows) != len(expected_composite):
        raise RuntimeError(
            f'Run {run.id} faculty composite result count mismatch: '
            f'{len(faculty_composite_rows)} != {len(expected_composite)}'
        )
    for row in faculty_composite_rows:
        expected = expected_composite.get(int(row.faculty_id))
        if expected is None:
            raise RuntimeError(
                f'Run {run.id} has unexpected faculty composite result row for faculty '
                f'{row.faculty_id}.'
            )
        _assert_optional_decimal(
            f'run {run.id} faculty {row.faculty_id} overall_score',
            row.overall_score,
            expected['overall_score'],
        )
        if row.score_composition is not expected['score_composition']:
            raise RuntimeError(
                f'Run {run.id} faculty {row.faculty_id} composite score_composition mismatch: '
                f'{row.score_composition} != {expected["score_composition"]}'
            )
        if bool(row.partial_fallback) is not bool(expected['partial_fallback']):
            raise RuntimeError(
                f'Run {run.id} faculty {row.faculty_id} composite partial_fallback mismatch: '
                f'{row.partial_fallback} != {expected["partial_fallback"]}'
            )

    subject_result_rows = (
        (
            await session.execute(
                select(EvaluationSubjectResult)
                .where(EvaluationSubjectResult.run_id == run.id)
                .order_by(
                    EvaluationSubjectResult.faculty_id,
                    EvaluationSubjectResult.subject_id,
                )
            )
        )
        .scalars()
        .all()
    )
    if len(subject_result_rows) != len(expected_subject_results):
        raise RuntimeError(
            f'Run {run.id} subject result count mismatch: '
            f'{len(subject_result_rows)} != {len(expected_subject_results)}'
        )
    for row in subject_result_rows:
        expected = expected_subject_results.get((int(row.faculty_id), int(row.subject_id)))
        if expected is None:
            raise RuntimeError(
                f'Run {run.id} has unexpected subject result row for faculty {row.faculty_id}, '
                f'subject {row.subject_id}.'
            )
        _assert_optional_decimal(
            f'run {run.id} faculty {row.faculty_id} subject {row.subject_id} '
            'quantitative_score_normalized',
            row.quantitative_score_normalized,
            expected['quantitative_score_normalized'],
        )
        _assert_optional_decimal(
            f'run {run.id} faculty {row.faculty_id} subject {row.subject_id} overall_score',
            row.overall_score,
            expected['overall_score'],
        )
        if row.score_composition is not AnalysisScoreComposition.QUANTITATIVE_ONLY:
            raise RuntimeError(
                f'Run {run.id} faculty {row.faculty_id} subject {row.subject_id} expected '
                'score_composition=quantitative_only.'
            )

    department_rows = (
        (
            await session.execute(
                select(EvaluationDepartmentResult)
                .where(EvaluationDepartmentResult.run_id == run.id)
                .order_by(EvaluationDepartmentResult.department_id)
            )
        )
        .scalars()
        .all()
    )
    if len(department_rows) != len(expected_department_results):
        raise RuntimeError(
            f'Run {run.id} department result count mismatch: '
            f'{len(department_rows)} != {len(expected_department_results)}'
        )
    for row in department_rows:
        expected = expected_department_results.get(int(row.department_id))
        if expected is None:
            raise RuntimeError(
                f'Run {run.id} has unexpected department result row for department '
                f'{row.department_id}.'
            )
        _assert_optional_decimal(
            f'run {run.id} department {row.department_id} dept_overall_score',
            row.dept_overall_score,
            expected['dept_overall_score'],
        )
        if row.criterion_averages != expected['criterion_averages']:
            raise RuntimeError(
                f'Run {run.id} department {row.department_id} criterion_averages mismatch: '
                f'{row.criterion_averages} != {expected["criterion_averages"]}'
            )
        if row.dominant_sentiment is not expected['dominant_sentiment']:
            raise RuntimeError(
                f'Run {run.id} department {row.department_id} dominant_sentiment mismatch: '
                f'{row.dominant_sentiment} != {expected["dominant_sentiment"]}'
            )
        if row.faculty_evaluated_count != expected['faculty_evaluated_count']:
            raise RuntimeError(
                f'Run {run.id} department {row.department_id} faculty_evaluated_count '
                f'mismatch: {row.faculty_evaluated_count} != '
                f'{expected["faculty_evaluated_count"]}'
            )
        if row.faculty_total_count != expected['faculty_total_count']:
            raise RuntimeError(
                f'Run {run.id} department {row.department_id} faculty_total_count mismatch: '
                f'{row.faculty_total_count} != {expected["faculty_total_count"]}'
            )
        if row.score_composition is not expected['score_composition']:
            raise RuntimeError(
                f'Run {run.id} department {row.department_id} score_composition mismatch: '
                f'{row.score_composition} != {expected["score_composition"]}'
            )

    university_row = await session.scalar(
        select(EvaluationUniversityResult).where(EvaluationUniversityResult.run_id == run.id)
    )
    if university_row is None:
        raise RuntimeError(f'Run {run.id} is missing its university result row.')
    _assert_optional_decimal(
        f'run {run.id} university_overall_score',
        university_row.university_overall_score,
        expected_university_result['university_overall_score'],
    )
    if (
        university_row.department_score_breakdown
        != expected_university_result['department_score_breakdown']
    ):
        raise RuntimeError(
            f'Run {run.id} university department_score_breakdown mismatch: '
            f'{university_row.department_score_breakdown} != '
            f'{expected_university_result["department_score_breakdown"]}'
        )
    if university_row.criterion_averages != expected_university_result['criterion_averages']:
        raise RuntimeError(
            f'Run {run.id} university criterion_averages mismatch: '
            f'{university_row.criterion_averages} != '
            f'{expected_university_result["criterion_averages"]}'
        )
    if university_row.dominant_sentiment is not expected_university_result['dominant_sentiment']:
        raise RuntimeError(
            f'Run {run.id} university dominant_sentiment mismatch: '
            f'{university_row.dominant_sentiment} != '
            f'{expected_university_result["dominant_sentiment"]}'
        )
    if (
        university_row.departments_evaluated_count
        != expected_university_result['departments_evaluated_count']
    ):
        raise RuntimeError(
            f'Run {run.id} university departments_evaluated_count mismatch: '
            f'{university_row.departments_evaluated_count} != '
            f'{expected_university_result["departments_evaluated_count"]}'
        )
    if (
        university_row.departments_total_count
        != expected_university_result['departments_total_count']
    ):
        raise RuntimeError(
            f'Run {run.id} university departments_total_count mismatch: '
            f'{university_row.departments_total_count} != '
            f'{expected_university_result["departments_total_count"]}'
        )
    if (
        university_row.total_faculty_evaluated
        != expected_university_result['total_faculty_evaluated']
    ):
        raise RuntimeError(
            f'Run {run.id} university total_faculty_evaluated mismatch: '
            f'{university_row.total_faculty_evaluated} != '
            f'{expected_university_result["total_faculty_evaluated"]}'
        )
    if university_row.score_composition is not expected_university_result['score_composition']:
        raise RuntimeError(
            f'Run {run.id} university score_composition mismatch: '
            f'{university_row.score_composition} != '
            f'{expected_university_result["score_composition"]}'
        )


async def _load_materialization_role_contexts(
    session: AsyncSession,
    *,
    run: EvaluationAnalysisRun,
) -> dict[AnalysisEvaluatorRole, _QaRoleContext]:
    period = await session.scalar(
        select(EvaluationPeriod)
        .options(
            selectinload(EvaluationPeriod.assignments)
            .selectinload(EvaluationPeriodTemplate.template)
            .selectinload(EvaluationTemplate.criteria),
            selectinload(EvaluationPeriod.assignments)
            .selectinload(EvaluationPeriodTemplate.template)
            .selectinload(EvaluationTemplate.questions),
        )
        .where(EvaluationPeriod.id == run.period_id)
    )
    if period is None:
        raise RuntimeError(f'Analysis QA period {run.period_id} is missing during verification.')

    bindings_by_role = {binding.evaluator_role: binding for binding in period.assignments}
    contexts: dict[AnalysisEvaluatorRole, _QaRoleContext] = {}
    for evaluator_role in (IntendedEvaluator.STUDENT, IntendedEvaluator.DEPARTMENT_HEAD):
        binding = bindings_by_role[evaluator_role]
        if binding.template is None:
            raise RuntimeError(
                f'Analysis QA period {run.period_id} is missing template data for '
                f'{evaluator_role.value}.'
            )
        role = AnalysisEvaluatorRole(evaluator_role.value)
        contexts[role] = _QaRoleContext(
            evaluator_role=role,
            scale_max=_LIKERT_SCALE_MAX[binding.template.likert_scale],
            question_to_criterion={
                int(question.id): int(question.criterion_id)
                for question in binding.template.questions
                if question.criterion_id is not None
            },
            criterion_weights={
                int(criterion.id): Decimal(
                    str(
                        _normalized_weight_for(
                            run,
                            role=role,
                            criterion_id=criterion.id,
                        )
                    )
                )
                for criterion in binding.template.criteria
            },
        )
    return contexts


async def _load_materialization_faculty_scope(
    session: AsyncSession,
    *,
    period_id: int,
) -> dict[str, dict[int, int] | dict[int, int | None]]:
    task_rows = (
        (
            await session.execute(
                select(EvaluationTask.faculty_id).where(EvaluationTask.period_id == period_id)
            )
        )
        .scalars()
        .all()
    )
    submission_rows = (
        (
            await session.execute(
                select(EvaluationSubmission.faculty_id).where(
                    EvaluationSubmission.period_id == period_id
                )
            )
        )
        .scalars()
        .all()
    )
    expected_counts = dict(Counter(int(faculty_id) for faculty_id in task_rows))
    submitted_counts = dict(Counter(int(faculty_id) for faculty_id in submission_rows))
    faculty_ids = sorted(set(expected_counts) | set(submitted_counts))
    department_by_faculty: dict[int, int | None] = {}
    if faculty_ids:
        user_results = (
            await session.execute(
                select(User.id, User.department_id).where(User.id.in_(faculty_ids))
            )
        ).all()
        department_by_faculty = {
            int(user_id): int(department_id) if department_id is not None else None
            for user_id, department_id in user_results
        }
    return {
        'expected_counts': expected_counts,
        'submitted_counts': submitted_counts,
        'department_by_faculty': department_by_faculty,
    }


def _build_expected_faculty_quantitative_result(
    *,
    faculty_id: int,
    run: EvaluationAnalysisRun,
    role_contexts: dict[AnalysisEvaluatorRole, _QaRoleContext],
    question_rows_by_scope: dict[
        tuple[int, AnalysisEvaluatorRole], list[EvaluationAnalysisQuantitativeAccumulator]
    ],
    criterion_rows_by_scope: dict[
        tuple[int, AnalysisEvaluatorRole],
        list[EvaluationAnalysisQuantitativeCriterionAccumulator],
    ],
    expected_count: int,
    submitted_count: int,
) -> tuple[dict[str, object] | None, dict[int, Decimal]]:
    student_question_rows = question_rows_by_scope.get(
        (faculty_id, AnalysisEvaluatorRole.STUDENT),
        [],
    )
    department_question_rows = question_rows_by_scope.get(
        (faculty_id, AnalysisEvaluatorRole.DEPARTMENT_HEAD), []
    )
    student_criterion_rows = criterion_rows_by_scope.get(
        (faculty_id, AnalysisEvaluatorRole.STUDENT), []
    )
    department_criterion_rows = criterion_rows_by_scope.get(
        (faculty_id, AnalysisEvaluatorRole.DEPARTMENT_HEAD), []
    )

    all_question_rows = student_question_rows + department_question_rows
    if (
        not all_question_rows
        and run.score_composition is not AnalysisScoreComposition.QUALITATIVE_ONLY
    ):
        return None, {}

    completion_rate = _safe_ratio(numerator=submitted_count, denominator=expected_count)
    if run.form_config_type.value == 'shared':
        question_averages, criterion_averages, quantitative_score, normalized_score = (
            _build_expected_shared_quantitative_values(
                question_rows=all_question_rows,
                context=role_contexts[AnalysisEvaluatorRole.STUDENT],
            )
        )
        criterion_decimals = {
            int(criterion_id): Decimal(str(value))
            for criterion_id, value in criterion_averages.items()
        }
        score_composition = run.score_composition
    else:
        (
            question_averages,
            criterion_averages,
            quantitative_score,
            normalized_score,
            score_composition,
        ) = _build_expected_separate_quantitative_values(
            student_question_rows=student_question_rows,
            department_question_rows=department_question_rows,
            student_criterion_rows=student_criterion_rows,
            department_criterion_rows=department_criterion_rows,
            student_context=role_contexts[AnalysisEvaluatorRole.STUDENT],
            department_context=role_contexts[AnalysisEvaluatorRole.DEPARTMENT_HEAD],
            base_score_composition=run.score_composition,
        )
        criterion_decimals = {
            int(criterion_id): Decimal(str(value))
            for criterion_id, value in criterion_averages.items()
        }

    return (
        {
            'faculty_id': faculty_id,
            'question_averages': question_averages,
            'criterion_averages': criterion_averages,
            'quantitative_score': quantitative_score,
            'quantitative_score_normalized': normalized_score,
            'completion_rate': completion_rate,
            'submitted_count': submitted_count,
            'expected_count': expected_count,
            'score_composition': score_composition,
            'partial_fallback': False,
        },
        criterion_decimals,
    )


def _build_expected_shared_quantitative_values(
    *,
    question_rows: list[EvaluationAnalysisQuantitativeAccumulator],
    context: _QaRoleContext,
) -> tuple[dict[str, float], dict[str, float], Decimal | None, Decimal | None]:
    pooled_by_question: dict[int, tuple[Decimal, int]] = {}
    for row in question_rows:
        current_sum, current_count = pooled_by_question.get(
            int(row.template_question_id),
            (Decimal('0'), 0),
        )
        pooled_by_question[int(row.template_question_id)] = (
            current_sum + Decimal(str(row.quantitative_sum)),
            current_count + int(row.response_count),
        )
    question_averages = {
        question_id: _quantize(total_sum / Decimal(total_count))
        for question_id, (total_sum, total_count) in pooled_by_question.items()
        if total_count > 0
    }
    criterion_averages = _build_criterion_average_map(
        question_averages=question_averages,
        question_to_criterion=context.question_to_criterion,
    )
    quantitative_score = _compute_weighted_quantitative_score(
        criterion_averages=criterion_averages,
        criterion_weights=context.criterion_weights,
    )
    return (
        _serialize_decimal_map(question_averages),
        _serialize_decimal_map(criterion_averages),
        quantitative_score,
        _normalize_quantitative_score(
            quantitative_score=quantitative_score,
            scale_max=context.scale_max,
        ),
    )


def _build_expected_separate_quantitative_values(
    *,
    student_question_rows: list[EvaluationAnalysisQuantitativeAccumulator],
    department_question_rows: list[EvaluationAnalysisQuantitativeAccumulator],
    student_criterion_rows: list[EvaluationAnalysisQuantitativeCriterionAccumulator],
    department_criterion_rows: list[EvaluationAnalysisQuantitativeCriterionAccumulator],
    student_context: _QaRoleContext,
    department_context: _QaRoleContext,
    base_score_composition: AnalysisScoreComposition | None,
) -> tuple[
    dict[str, float],
    dict[str, float],
    Decimal | None,
    Decimal | None,
    AnalysisScoreComposition | None,
]:
    question_averages: dict[int, Decimal] = {}
    criterion_averages: dict[int, Decimal] = {}
    for row in student_question_rows + department_question_rows:
        question_averages[int(row.template_question_id)] = Decimal(str(row.question_average))
    for row in student_criterion_rows + department_criterion_rows:
        criterion_averages[int(row.criterion_id)] = Decimal(str(row.criterion_average))

    student_quantitative = _quantize(
        sum((Decimal(str(row.weighted_sum)) for row in student_criterion_rows), Decimal('0'))
    )
    department_quantitative = _quantize(
        sum((Decimal(str(row.weighted_sum)) for row in department_criterion_rows), Decimal('0'))
    )
    student_normalized = _normalize_quantitative_score(
        quantitative_score=student_quantitative if student_criterion_rows else None,
        scale_max=student_context.scale_max,
    )
    department_normalized = _normalize_quantitative_score(
        quantitative_score=department_quantitative if department_criterion_rows else None,
        scale_max=department_context.scale_max,
    )

    if student_normalized is not None and department_normalized is not None:
        combined_normalized = _quantize(
            (student_normalized * Decimal('0.5')) + (department_normalized * Decimal('0.5'))
        )
        score_composition = base_score_composition
        quantitative_score = None
    elif student_normalized is not None:
        combined_normalized = student_normalized
        score_composition = AnalysisScoreComposition.SINGLE_SOURCE_STUDENT
        quantitative_score = student_quantitative
    elif department_normalized is not None:
        combined_normalized = department_normalized
        score_composition = AnalysisScoreComposition.SINGLE_SOURCE_DEPARTMENT_HEAD
        quantitative_score = department_quantitative
    else:
        combined_normalized = None
        score_composition = (
            AnalysisScoreComposition.QUALITATIVE_ONLY
            if base_score_composition is AnalysisScoreComposition.QUALITATIVE_ONLY
            else base_score_composition
        )
        quantitative_score = None

    return (
        _serialize_decimal_map(question_averages),
        _serialize_decimal_map(criterion_averages),
        quantitative_score,
        combined_normalized,
        score_composition,
    )


def _build_expected_faculty_qualitative_result(
    *,
    faculty_id: int,
    qualitative_rows: list[EvaluationAnalysisQualitativeResponse],
    keyphrases_by_response_id: dict[int, list[EvaluationAnalysisKeyphrase]],
    qa_settings: Settings,
) -> dict[str, object] | None:
    if not qualitative_rows:
        return None

    analyzed_rows = [row for row in qualitative_rows if not row.skipped]
    low_confidence_response_count = sum(
        1
        for row in analyzed_rows
        if bool(row.low_confidence)
        or (
            row.analysis_source is not None
            and row.analysis_source.value in _LOW_CONFIDENCE_SOURCE_VALUES
        )
    )
    if not analyzed_rows:
        qualitative_score = None
        dominant_sentiment = None
        sentiment_distribution_summary = _empty_sentiment_distribution_summary(
            total_skipped=len(qualitative_rows)
        )
        top_keywords: list[dict[str, object]] = []
    else:
        qualitative_score = _quantize(
            sum((Decimal(str(row.qualitative_score)) for row in analyzed_rows), Decimal('0'))
            / Decimal(len(analyzed_rows))
        )
        dominant_sentiment = _resolve_dominant_response_sentiment(analyzed_rows)
        sentiment_distribution_summary = _build_sentiment_distribution_summary(
            qualitative_rows=qualitative_rows,
            analyzed_rows=analyzed_rows,
        )
        top_keywords = _build_top_keywords(
            analyzed_rows=analyzed_rows,
            keyphrases_by_response_id=keyphrases_by_response_id,
            top_k=int(qa_settings.analysis_pipeline_keyphrase_top_k),
        )
    return {
        'faculty_id': faculty_id,
        'qualitative_score': qualitative_score,
        'dominant_sentiment': dominant_sentiment,
        'sentiment_distribution_summary': sentiment_distribution_summary,
        'top_keywords': top_keywords,
        'low_confidence_response_count': low_confidence_response_count,
    }


def _build_expected_faculty_composite_result(
    *,
    run: EvaluationAnalysisRun,
    quantitative: dict[str, object] | None,
    qualitative: dict[str, object] | None,
) -> dict[str, object]:
    faculty_id = int(
        (quantitative or qualitative or {}).get('faculty_id')  # type: ignore[arg-type]
    )
    quantitative_normalized = (
        None if quantitative is None else quantitative['quantitative_score_normalized']
    )
    qualitative_score = None if qualitative is None else qualitative['qualitative_score']

    if quantitative is not None and quantitative['score_composition'] in {
        AnalysisScoreComposition.SINGLE_SOURCE_STUDENT,
        AnalysisScoreComposition.SINGLE_SOURCE_DEPARTMENT_HEAD,
    }:
        score_composition = quantitative['score_composition']
        if (
            qualitative_score is not None
            and run.score_composition is not AnalysisScoreComposition.QUANTITATIVE_ONLY
        ):
            overall_score = _quantize(
                (Decimal(str(quantitative_normalized)) * Decimal('0.60'))
                + (Decimal(str(qualitative_score)) * Decimal('0.40'))
            )
            partial_fallback = False
        else:
            overall_score = quantitative_normalized
            partial_fallback = (
                run.score_composition is AnalysisScoreComposition.COMPOSITE
                and qualitative_score is None
            )
        return {
            'faculty_id': faculty_id,
            'overall_score': overall_score,
            'score_composition': score_composition,
            'partial_fallback': partial_fallback,
        }

    if run.score_composition is AnalysisScoreComposition.QUANTITATIVE_ONLY:
        return {
            'faculty_id': faculty_id,
            'overall_score': quantitative_normalized,
            'score_composition': AnalysisScoreComposition.QUANTITATIVE_ONLY,
            'partial_fallback': False,
        }
    if run.score_composition is AnalysisScoreComposition.QUALITATIVE_ONLY:
        return {
            'faculty_id': faculty_id,
            'overall_score': qualitative_score,
            'score_composition': AnalysisScoreComposition.QUALITATIVE_ONLY,
            'partial_fallback': False,
        }
    if quantitative_normalized is not None and qualitative_score is not None:
        return {
            'faculty_id': faculty_id,
            'overall_score': _quantize(
                (Decimal(str(quantitative_normalized)) * Decimal('0.60'))
                + (Decimal(str(qualitative_score)) * Decimal('0.40'))
            ),
            'score_composition': AnalysisScoreComposition.COMPOSITE,
            'partial_fallback': False,
        }
    if quantitative_normalized is not None:
        return {
            'faculty_id': faculty_id,
            'overall_score': quantitative_normalized,
            'score_composition': AnalysisScoreComposition.COMPOSITE,
            'partial_fallback': True,
        }
    return {
        'faculty_id': faculty_id,
        'overall_score': qualitative_score,
        'score_composition': AnalysisScoreComposition.QUALITATIVE_ONLY,
        'partial_fallback': False,
    }


def _build_expected_subject_results(
    *,
    role_contexts: dict[AnalysisEvaluatorRole, _QaRoleContext],
    subject_rows_by_scope: dict[
        tuple[int, int], list[EvaluationAnalysisSubjectQuantitativeAccumulator]
    ],
    excluded_faculty_ids: set[int],
) -> dict[tuple[int, int], dict[str, object]]:
    student_context = role_contexts[AnalysisEvaluatorRole.STUDENT]
    results: dict[tuple[int, int], dict[str, object]] = {}
    for (faculty_id, subject_id), rows in sorted(subject_rows_by_scope.items()):
        if faculty_id in excluded_faculty_ids:
            continue
        question_averages = {
            int(row.template_question_id): Decimal(str(row.question_average)) for row in rows
        }
        criterion_averages = _build_criterion_average_map(
            question_averages=question_averages,
            question_to_criterion=student_context.question_to_criterion,
        )
        quantitative_score = _compute_weighted_quantitative_score(
            criterion_averages=criterion_averages,
            criterion_weights=student_context.criterion_weights,
        )
        normalized_score = _normalize_quantitative_score(
            quantitative_score=quantitative_score,
            scale_max=student_context.scale_max,
        )
        results[(faculty_id, subject_id)] = {
            'quantitative_score_normalized': normalized_score,
            'overall_score': normalized_score,
        }
    return results


def _build_expected_department_results(
    *,
    expected_qualitative: dict[int, dict[str, object]],
    expected_composite: dict[int, dict[str, object]],
    faculty_criterion_decimals: dict[int, dict[int, Decimal]],
    faculty_scope: dict[str, dict[int, int] | dict[int, int | None]],
) -> dict[int, dict[str, object]]:
    department_by_faculty = faculty_scope['department_by_faculty']
    faculty_ids_by_department: dict[int, set[int]] = defaultdict(set)
    for faculty_id, department_id in department_by_faculty.items():
        if department_id is not None:
            faculty_ids_by_department[int(department_id)].add(int(faculty_id))

    aggregates_by_department: dict[int, list[int]] = defaultdict(list)
    for faculty_id, _composite in expected_composite.items():
        department_id = department_by_faculty.get(faculty_id)
        if department_id is not None:
            aggregates_by_department[int(department_id)].append(faculty_id)

    results: dict[int, dict[str, object]] = {}
    for department_id in sorted(faculty_ids_by_department):
        scoped_faculty_ids = faculty_ids_by_department[department_id]
        evaluated_faculty_ids = aggregates_by_department.get(department_id, [])
        criterion_values: dict[int, list[Decimal]] = defaultdict(list)
        sentiment_candidates: list[AnalysisSentimentLabel] = []
        compositions = {
            expected_composite[faculty_id]['score_composition']
            for faculty_id in evaluated_faculty_ids
            if expected_composite[faculty_id]['overall_score'] is not None
        }
        for faculty_id in evaluated_faculty_ids:
            for criterion_id, value in faculty_criterion_decimals.get(faculty_id, {}).items():
                criterion_values[criterion_id].append(value)
            dominant_sentiment = expected_qualitative[faculty_id]['dominant_sentiment']
            if dominant_sentiment is not None:
                sentiment_candidates.append(dominant_sentiment)
        results[department_id] = {
            'dept_overall_score': _mean_decimal(
                [
                    expected_composite[faculty_id]['overall_score']
                    for faculty_id in evaluated_faculty_ids
                ]
            ),
            'criterion_averages': _serialize_decimal_map(
                {
                    criterion_id: _mean_decimal(values)
                    for criterion_id, values in criterion_values.items()
                    if values
                }
            ),
            'dominant_sentiment': _resolve_mode(sentiment_candidates),
            'faculty_evaluated_count': len(evaluated_faculty_ids),
            'faculty_total_count': len(scoped_faculty_ids),
            'score_composition': next(iter(compositions)) if len(compositions) == 1 else None,
        }
    return results


def _build_expected_university_result(
    *,
    department_results: dict[int, dict[str, object]],
) -> dict[str, object]:
    evaluated_departments = [
        (department_id, values)
        for department_id, values in department_results.items()
        if values['dept_overall_score'] is not None and values['faculty_evaluated_count'] > 0
    ]
    criterion_values: dict[int, list[Decimal]] = defaultdict(list)
    for _, values in evaluated_departments:
        for criterion_id, value in values['criterion_averages'].items():
            criterion_values[int(criterion_id)].append(Decimal(str(value)))
    compositions = {
        values['score_composition']
        for _, values in evaluated_departments
        if values['score_composition'] is not None
    }
    return {
        'university_overall_score': _mean_decimal(
            [values['dept_overall_score'] for _, values in evaluated_departments]
        ),
        'department_score_breakdown': {
            str(department_id): float(Decimal(str(values['dept_overall_score'])))
            for department_id, values in evaluated_departments
        },
        'criterion_averages': _serialize_decimal_map(
            {
                criterion_id: _mean_decimal(values)
                for criterion_id, values in criterion_values.items()
                if values
            }
        ),
        'dominant_sentiment': _resolve_mode(
            [
                values['dominant_sentiment']
                for _, values in evaluated_departments
                if values['dominant_sentiment'] is not None
            ]
        ),
        'departments_evaluated_count': len(evaluated_departments),
        'departments_total_count': len(department_results),
        'total_faculty_evaluated': sum(
            int(values['faculty_evaluated_count']) for values in department_results.values()
        ),
        'score_composition': next(iter(compositions)) if len(compositions) == 1 else None,
    }


def _build_criterion_average_map(
    *,
    question_averages: dict[int, Decimal],
    question_to_criterion: dict[int, int],
) -> dict[int, Decimal]:
    values_by_criterion: dict[int, list[Decimal]] = defaultdict(list)
    for question_id, question_average in question_averages.items():
        criterion_id = question_to_criterion.get(question_id)
        if criterion_id is not None:
            values_by_criterion[int(criterion_id)].append(question_average)
    return {
        criterion_id: _quantize(sum(values, Decimal('0')) / Decimal(len(values)))
        for criterion_id, values in values_by_criterion.items()
        if values
    }


def _compute_weighted_quantitative_score(
    *,
    criterion_averages: dict[int, Decimal],
    criterion_weights: dict[int, Decimal],
) -> Decimal | None:
    if not criterion_averages:
        return None
    return _quantize(
        sum(
            (criterion_averages[criterion_id] * criterion_weights.get(criterion_id, Decimal('0')))
            / Decimal('100')
            for criterion_id in criterion_averages
        )
    )


def _normalize_quantitative_score(
    *,
    quantitative_score: Decimal | None,
    scale_max: Decimal,
) -> Decimal | None:
    if quantitative_score is None:
        return None
    return _quantize((quantitative_score - _LIKERT_SCALE_MIN) / (scale_max - _LIKERT_SCALE_MIN))


def _build_sentiment_distribution_summary(
    *,
    qualitative_rows: list[EvaluationAnalysisQualitativeResponse],
    analyzed_rows: list[EvaluationAnalysisQualitativeResponse],
) -> dict[str, object]:
    analyzed_count = len(analyzed_rows)
    counts = Counter(row.sentiment_label.value for row in analyzed_rows if row.sentiment_label)
    return {
        'positive': _count_percentage_payload(
            count=counts.get(AnalysisSentimentLabel.POSITIVE.value, 0),
            total=analyzed_count,
        ),
        'neutral': _count_percentage_payload(
            count=counts.get(AnalysisSentimentLabel.NEUTRAL.value, 0),
            total=analyzed_count,
        ),
        'negative': _count_percentage_payload(
            count=counts.get(AnalysisSentimentLabel.NEGATIVE.value, 0),
            total=analyzed_count,
        ),
        'total_analyzed': analyzed_count,
        'total_skipped': len(qualitative_rows) - analyzed_count,
    }


def _empty_sentiment_distribution_summary(*, total_skipped: int) -> dict[str, object]:
    return {
        'positive': {'count': 0, 'percentage': 0.0},
        'neutral': {'count': 0, 'percentage': 0.0},
        'negative': {'count': 0, 'percentage': 0.0},
        'total_analyzed': 0,
        'total_skipped': total_skipped,
    }


def _count_percentage_payload(*, count: int, total: int) -> dict[str, object]:
    if total <= 0:
        percentage = Decimal('0')
    else:
        percentage = _quantize((Decimal(count) / Decimal(total)) * _PERCENT_BASE)
    return {'count': count, 'percentage': float(percentage)}


def _build_top_keywords(
    *,
    analyzed_rows: list[EvaluationAnalysisQualitativeResponse],
    keyphrases_by_response_id: dict[int, list[EvaluationAnalysisKeyphrase]],
    top_k: int,
) -> list[dict[str, object]]:
    grouped: dict[str, list[EvaluationAnalysisKeyphrase]] = defaultdict(list)
    for row in analyzed_rows:
        for keyphrase in keyphrases_by_response_id.get(int(row.id), []):
            if keyphrase.normalized_keyphrase:
                grouped[str(keyphrase.normalized_keyphrase)].append(keyphrase)

    keywords: list[dict[str, object]] = []
    for normalized_keyphrase, rows in grouped.items():
        label_counts = Counter(
            row.sentiment_label.value for row in rows if row.sentiment_label is not None
        )
        label_confidence_totals: dict[str, Decimal] = defaultdict(lambda: Decimal('0'))
        for row in rows:
            if row.sentiment_label is None:
                continue
            label_confidence_totals[row.sentiment_label.value] += Decimal(
                str(row.confidence_score or 0)
            )
        dominant_label = max(
            label_counts,
            key=lambda label: (label_counts[label], label_confidence_totals[label], label),
        )
        keywords.append(
            {
                'normalized_keyphrase': normalized_keyphrase,
                'frequency': len(rows),
                'sentiment_label': dominant_label,
            }
        )
    keywords.sort(
        key=lambda keyword: (-int(keyword['frequency']), str(keyword['normalized_keyphrase']))
    )
    return keywords[:top_k]


def _resolve_dominant_response_sentiment(
    rows: list[EvaluationAnalysisQualitativeResponse],
) -> AnalysisSentimentLabel | None:
    counts = Counter(row.sentiment_label.value for row in rows if row.sentiment_label is not None)
    if not counts:
        return None
    probability_totals: dict[str, Decimal] = defaultdict(lambda: Decimal('0'))
    for row in rows:
        if row.sentiment_distribution is None:
            continue
        for label, value in row.sentiment_distribution.items():
            probability_totals[str(label)] += Decimal(str(value))
    resolved = max(counts, key=lambda label: (counts[label], probability_totals[label], label))
    return AnalysisSentimentLabel(resolved)


def _resolve_mode(values: list[AnalysisSentimentLabel]) -> AnalysisSentimentLabel | None:
    if not values:
        return None
    counts = Counter(value.value for value in values)
    return AnalysisSentimentLabel(max(counts, key=lambda label: (counts[label], label)))


def _serialize_decimal_map(values: dict[int, Decimal | None]) -> dict[str, float]:
    return {str(key): float(value) for key, value in sorted(values.items()) if value is not None}


def _mean_decimal(values: list[Decimal | None] | list[Decimal]) -> Decimal | None:
    resolved = [value for value in values if value is not None]
    if not resolved:
        return None
    return _quantize(sum(resolved, Decimal('0')) / Decimal(len(resolved)))


def _safe_ratio(*, numerator: int, denominator: int) -> Decimal | None:
    if denominator <= 0:
        return None
    return _quantize(Decimal(numerator) / Decimal(denominator))


def _normalized_weight_for(
    run: EvaluationAnalysisRun,
    *,
    role: AnalysisEvaluatorRole,
    criterion_id: int,
) -> float:
    return float((run.normalized_weights or {}).get(role.value, {}).get(str(criterion_id), 0))


def _quantize(value: Decimal) -> Decimal:
    return value.quantize(_FOUR_DECIMAL_PLACES, rounding=ROUND_HALF_UP)


def _assert_decimal(label: str, value: object, expected: str) -> None:
    if Decimal(str(value)) != Decimal(expected):
        raise RuntimeError(f'{label} mismatch: {value} != {expected}')


def _assert_optional_decimal(label: str, value: object, expected: Decimal | None) -> None:
    if expected is None:
        if value is not None:
            raise RuntimeError(f'{label} mismatch: {value} != None')
        return
    if Decimal(str(value)) != expected:
        raise RuntimeError(f'{label} mismatch: {value} != {expected}')


__all__ = [
    'AnalysisPipelineQaPeriodResult',
    'AnalysisPipelineQaRunSummary',
    'get_alembic_head_revision',
    'run_analysis_pipeline_qa',
]
