from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal
from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import func, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

import app.jobs.evaluation_analysis as analysis_jobs
import app.jobs.evaluations as lifecycle_jobs
from app.core.config import Settings, settings
from app.db.seeds import (
    ANALYSIS_QA_SEED_KEY,
    AnalysisQaPeriodExpectation,
    build_analysis_period_expectation,
    load_seeded_analysis_periods,
)
from app.models.evaluations_analysis import (
    AnalysisKeyphraseSentimentSource,
    AnalysisRunStatus,
    AnalysisSkipReason,
    AnalysisSource,
    EvaluationAnalysisKeyphrase,
    EvaluationAnalysisQualitativeResponse,
    EvaluationAnalysisQuantitativeAccumulator,
    EvaluationAnalysisQuantitativeCriterionAccumulator,
    EvaluationAnalysisRun,
)
from app.services.evaluations.analysis_preflight import EvaluationAnalysisPreflightService

BACKEND_ROOT = Path(__file__).resolve().parents[3]
ALEMBIC_INI_PATH = BACKEND_ROOT / 'alembic.ini'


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


def _assert_decimal(label: str, value: object, expected: str) -> None:
    if Decimal(str(value)) != Decimal(expected):
        raise RuntimeError(f'{label} mismatch: {value} != {expected}')


__all__ = [
    'AnalysisPipelineQaPeriodResult',
    'AnalysisPipelineQaRunSummary',
    'get_alembic_head_revision',
    'run_analysis_pipeline_qa',
]
