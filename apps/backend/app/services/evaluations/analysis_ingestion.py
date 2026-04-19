from __future__ import annotations

import re
from collections import defaultdict
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from html import unescape
from html.parser import HTMLParser
from typing import TYPE_CHECKING

from sqlalchemy import delete, select
from sqlalchemy.orm import selectinload

from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationSubmission,
    EvaluationTemplate,
    IntendedEvaluator,
    QuestionType,
    TemplateMode,
)
from app.models.evaluations_analysis import (
    AnalysisEvaluatorRole,
    AnalysisKeyphraseSentimentSource,
    AnalysisSentimentLabel,
    AnalysisSkipReason,
    AnalysisSource,
    EvaluationAnalysisBatch,
    EvaluationAnalysisKeyphrase,
    EvaluationAnalysisQualitativeResponse,
    EvaluationAnalysisQuantitativeAccumulator,
    EvaluationAnalysisQuantitativeCriterionAccumulator,
    EvaluationAnalysisRun,
    EvaluationAnalysisSubjectQuantitativeAccumulator,
)
from app.models.historical_evaluations import (
    HistoricalEvaluationArchive,
    HistoricalEvaluationRecord,
)
from app.services.evaluations.analysis_runs import AnalysisPermanentBatchError
from app.services.evaluations.base import BaseEvaluationService
from app.services.evaluations.execution import (
    LIKERT_SCALE_LIMITS,
    OPEN_ENDED_MIN_LENGTH,
)
from app.services.evaluations.historical_analysis_support import (
    criterion_weight_map,
    historical_archive_evaluator_role,
    load_historical_template_structure,
    section_question_map,
)

if TYPE_CHECKING:
    from app.services.evaluations.analysis_keyphrases import AnalysisKeyphraseService
    from app.services.evaluations.analysis_sentiment import (
        AuthoritativeSentimentResult,
        AuthoritativeSentimentService,
    )

_FOUR_DECIMAL_PLACES = Decimal('0.0001')
_MULTISPACE_RE = re.compile(r'[^\S\n]+')
_HTML_TAG_RE = re.compile(r'<[^>]+>')


class _HtmlTextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self._parts: list[str] = []

    def handle_data(self, data: str) -> None:
        self._parts.append(data)

    def get_text(self) -> str:
        return ''.join(self._parts)


@dataclass(frozen=True, slots=True)
class _CriterionWeightContext:
    original_weight: Decimal
    normalized_weight: Decimal


@dataclass(frozen=True, slots=True)
class _RoleTemplateContext:
    role: AnalysisEvaluatorRole
    template_mode: TemplateMode
    question_to_criterion: dict[int, int]
    criterion_weights: dict[int, _CriterionWeightContext]
    likert_bounds: tuple[int, int]


class EvaluationAnalysisIngestionService(BaseEvaluationService):
    async def reset_quantitative_intermediates(self, *, run_id: int) -> None:
        await self.session.execute(
            delete(EvaluationAnalysisKeyphrase).where(
                EvaluationAnalysisKeyphrase.qualitative_response_id.in_(
                    select(EvaluationAnalysisQualitativeResponse.id).where(
                        EvaluationAnalysisQualitativeResponse.run_id == run_id
                    )
                )
            )
        )
        await self.session.execute(
            delete(EvaluationAnalysisQualitativeResponse).where(
                EvaluationAnalysisQualitativeResponse.run_id == run_id
            )
        )
        await self.session.execute(
            delete(EvaluationAnalysisQuantitativeCriterionAccumulator).where(
                EvaluationAnalysisQuantitativeCriterionAccumulator.run_id == run_id
            )
        )
        await self.session.execute(
            delete(EvaluationAnalysisQuantitativeAccumulator).where(
                EvaluationAnalysisQuantitativeAccumulator.run_id == run_id
            )
        )
        await self.session.execute(
            delete(EvaluationAnalysisSubjectQuantitativeAccumulator).where(
                EvaluationAnalysisSubjectQuantitativeAccumulator.run_id == run_id
            )
        )

    async def ingest_quantitative_batch(
        self,
        *,
        run: EvaluationAnalysisRun,
        batch: EvaluationAnalysisBatch,
        submission_ids: tuple[int, ...],
    ) -> None:
        if not submission_ids:
            return

        role_contexts = await self._load_role_contexts(run=run)
        submissions = await self._load_submissions(submission_ids=submission_ids)

        question_keys: set[tuple[int, int, AnalysisEvaluatorRole]] = set()
        subject_question_keys: set[tuple[int, int, int]] = set()
        for submission in submissions:
            evaluator_role = self._normalize_evaluator_role(submission.evaluator_role)
            context = role_contexts[evaluator_role]

            for item in submission.items:
                if item.response_type is not QuestionType.LIKERT:
                    continue
                if item.template_question_id is None or item.likert_value is None:
                    raise AnalysisPermanentBatchError(
                        'Quantitative submission item '
                        f'{item.id} is missing its question mapping or score.'
                    )
                criterion_id = context.question_to_criterion.get(item.template_question_id)
                if criterion_id is None:
                    raise AnalysisPermanentBatchError(
                        'Likert question '
                        f'{item.template_question_id} is not mapped to a weighted criterion.'
                    )
                self._validate_likert_value(
                    likert_value=item.likert_value,
                    bounds=context.likert_bounds,
                    submission_id=submission.id,
                )
                question_keys.add(
                    (submission.faculty_id, item.template_question_id, evaluator_role)
                )
                if (
                    evaluator_role is AnalysisEvaluatorRole.STUDENT
                    and submission.subject_id is not None
                ):
                    subject_question_keys.add(
                        (
                            submission.faculty_id,
                            submission.subject_id,
                            item.template_question_id,
                        )
                    )

        await self._upsert_question_accumulators(
            run=run,
            submissions=submissions,
            role_contexts=role_contexts,
            question_keys=question_keys,
        )
        await self._upsert_subject_question_accumulators(
            run=run,
            submissions=submissions,
            role_contexts=role_contexts,
            subject_question_keys=subject_question_keys,
        )
        await self._refresh_criterion_accumulators(
            run=run,
            question_keys=question_keys,
            role_contexts=role_contexts,
        )
        await self._persist_qualitative_responses(run=run, submissions=submissions)

    async def ingest_historical_archive(
        self,
        *,
        run: EvaluationAnalysisRun,
    ) -> None:
        archive = await self._load_historical_archive(
            archive_id=run.timeframe.source_archive_id,
            include_records=False,
        )
        if archive is None:
            raise AnalysisPermanentBatchError(
                f'Historical archive {run.timeframe.source_archive_id} could not be loaded.'
            )

        record_ids = tuple(
            int(record_id)
            for record_id in (
                (
                    await self.session.execute(
                        select(HistoricalEvaluationRecord.id)
                        .where(HistoricalEvaluationRecord.archive_id == archive.id)
                        .order_by(HistoricalEvaluationRecord.id)
                    )
                )
                .scalars()
                .all()
            )
        )
        await self.ingest_historical_batch(
            run=run,
            archive=archive,
            historical_record_ids=record_ids,
        )

    async def ingest_historical_batch(
        self,
        *,
        run: EvaluationAnalysisRun,
        archive: HistoricalEvaluationArchive | None = None,
        historical_record_ids: tuple[int, ...],
    ) -> None:
        if not historical_record_ids:
            return
        if archive is None:
            archive = await self._load_historical_archive(
                archive_id=run.timeframe.source_archive_id,
                include_records=False,
            )
        if archive is None:
            raise AnalysisPermanentBatchError(
                f'Historical archive {run.timeframe.source_archive_id} could not be loaded.'
            )

        structure = load_historical_template_structure(archive)
        role_context = self._build_historical_role_context(run=run, archive=archive)
        evaluator_role = role_context.role
        section_questions = section_question_map(structure)
        records = await self._load_historical_records(record_ids=historical_record_ids)

        quantitative_totals: dict[tuple[int, int], dict[str, Decimal | int]] = {}
        subject_totals: dict[tuple[int, int, int], dict[str, Decimal | int]] = {}
        question_keys: set[tuple[int, int, AnalysisEvaluatorRole]] = set()

        for record in records:
            if record.faculty_user_id is None:
                continue
            faculty_id = int(record.faculty_user_id)
            for section in record.sections:
                questions = section_questions.get(int(section.section_number), ())
                values = self._parse_historical_rating_values(section.rating_values_csv)
                if len(values) != len(questions):
                    raise AnalysisPermanentBatchError(
                        'Historical section values do not match the selected template structure.'
                    )

                for question, likert_value in zip(questions, values, strict=False):
                    self._validate_likert_value(
                        likert_value=likert_value,
                        bounds=role_context.likert_bounds,
                        submission_id=int(record.id),
                    )
                    question_key = (faculty_id, question.template_question_id)
                    question_total = quantitative_totals.setdefault(
                        question_key,
                        {
                            'sum': Decimal('0.0000'),
                            'count': 0,
                            'criterion_id': role_context.question_to_criterion[
                                question.template_question_id
                            ],
                        },
                    )
                    question_total['sum'] = self._quantize(
                        Decimal(str(question_total['sum'])) + Decimal(likert_value)
                    )
                    question_total['count'] = int(question_total['count']) + 1
                    question_keys.add(
                        (
                            faculty_id,
                            question.template_question_id,
                            evaluator_role,
                        )
                    )

                    if record.subject_id is not None:
                        subject_key = (
                            faculty_id,
                            int(record.subject_id),
                            question.template_question_id,
                        )
                        subject_total = subject_totals.setdefault(
                            subject_key,
                            {
                                'sum': Decimal('0.0000'),
                                'count': 0,
                                'criterion_id': role_context.question_to_criterion[
                                    question.template_question_id
                                ],
                            },
                        )
                        subject_total['sum'] = self._quantize(
                            Decimal(str(subject_total['sum'])) + Decimal(likert_value)
                        )
                        subject_total['count'] = int(subject_total['count']) + 1
        await self._upsert_historical_question_accumulators(
            run=run,
            question_totals=quantitative_totals,
        )
        await self._upsert_historical_subject_question_accumulators(
            run=run,
            subject_totals=subject_totals,
        )
        await self._refresh_criterion_accumulators(
            run=run,
            question_keys=question_keys,
            role_contexts={evaluator_role: role_context},
        )
        await self._persist_historical_qualitative_responses(
            run=run,
            records=records,
            evaluator_role=evaluator_role,
        )
        await self.session.flush()

    async def _persist_qualitative_responses(
        self,
        *,
        run: EvaluationAnalysisRun,
        submissions: list[EvaluationSubmission],
    ) -> None:
        sentiment_service: AuthoritativeSentimentService | None = None
        keyphrase_service: AnalysisKeyphraseService | None = None

        for submission in submissions:
            evaluator_role = self._normalize_evaluator_role(submission.evaluator_role)
            for item in submission.items:
                if item.response_type is not QuestionType.OPEN_ENDED:
                    continue

                row = EvaluationAnalysisQualitativeResponse(
                    run_id=run.id,
                    period_id=run.period_id,
                    response_id=submission.id,
                    submission_item_id=item.id,
                    template_question_id=item.template_question_id,
                    faculty_id=submission.faculty_id,
                    subject_id=submission.subject_id,
                    subject_offering_id=submission.subject_offering_id,
                    evaluator_role=evaluator_role,
                    raw_text='',
                    skipped=False,
                    truncated=False,
                    analysis_source=AnalysisSource.PRIMARY,
                    low_confidence=False,
                )

                prepared_text = self._preprocess_open_ended_text(item.text_value)
                row.raw_text = prepared_text['raw_text']
                row.skipped = prepared_text['skipped']
                row.skip_reason = prepared_text['skip_reason']

                if row.skipped:
                    self.session.add(row)
                    continue

                if sentiment_service is None:
                    from app.services.evaluations.analysis_sentiment import (
                        AuthoritativeSentimentService,
                    )

                    sentiment_service = AuthoritativeSentimentService.from_settings(
                        settings=self.settings
                    )

                prepared_for_model = sentiment_service.prepare_text(row.raw_text)
                row.raw_text = prepared_for_model.text
                row.truncated = prepared_for_model.truncated

                sentiment_result = sentiment_service.analyze(
                    row.raw_text,
                    metadata={
                        'run_id': run.id,
                        'response_id': submission.id,
                        'submission_item_id': item.id,
                    },
                )
                self._apply_authoritative_sentiment(row=row, result=sentiment_result)

                if keyphrase_service is None:
                    from app.services.evaluations.analysis_keyphrases import (
                        AnalysisKeyphraseService,
                    )

                    keyphrase_service = AnalysisKeyphraseService.from_settings(
                        settings=self.settings,
                        sentiment_service=sentiment_service,
                    )
                for index, keyphrase_result in enumerate(
                    keyphrase_service.analyze_answer(
                        row.raw_text,
                        parent_sentiment_label=row.sentiment_label.value,
                        metadata={
                            'run_id': run.id,
                            'response_id': submission.id,
                            'submission_item_id': item.id,
                        },
                    )
                ):
                    row.keyphrases.append(
                        EvaluationAnalysisKeyphrase(
                            keyphrase_index=index,
                            keyphrase_text=keyphrase_result.keyphrase_text,
                            normalized_keyphrase=keyphrase_result.normalized_keyphrase,
                            sentiment_source=AnalysisKeyphraseSentimentSource(
                                keyphrase_result.sentiment_source
                            ),
                            sentiment_label=AnalysisSentimentLabel(
                                keyphrase_result.sentiment_label
                            ),
                            analysis_source=(
                                AnalysisSource(keyphrase_result.analysis_source)
                                if keyphrase_result.analysis_source is not None
                                else None
                            ),
                            confidence_score=(
                                self._quantize_probability(keyphrase_result.confidence_score)
                                if keyphrase_result.confidence_score is not None
                                else None
                            ),
                            low_confidence=keyphrase_result.low_confidence,
                        )
                    )
                self.session.add(row)

        await self.session.flush()

    async def _persist_historical_qualitative_responses(
        self,
        *,
        run: EvaluationAnalysisRun,
        records: list[HistoricalEvaluationRecord],
        evaluator_role: AnalysisEvaluatorRole,
    ) -> None:
        sentiment_service: AuthoritativeSentimentService | None = None
        keyphrase_service: AnalysisKeyphraseService | None = None

        for record in sorted(records, key=lambda item: int(item.id)):
            if record.faculty_user_id is None:
                continue
            for response in sorted(
                record.open_responses,
                key=lambda item: (int(item.response_order), int(item.id)),
            ):
                row = EvaluationAnalysisQualitativeResponse(
                    run_id=run.id,
                    period_id=None,
                    response_id=None,
                    submission_item_id=None,
                    historical_record_id=record.id,
                    template_question_id=response.template_question_id,
                    faculty_id=int(record.faculty_user_id),
                    subject_id=record.subject_id,
                    subject_offering_id=record.subject_offering_id,
                    evaluator_role=evaluator_role,
                    raw_text='',
                    question_prompt_snapshot=response.question_prompt_snapshot,
                    response_text_snapshot=response.response_text,
                    skipped=False,
                    truncated=False,
                    analysis_source=AnalysisSource.PRIMARY,
                    low_confidence=False,
                )

                prepared_text = self._preprocess_open_ended_text(response.response_text)
                row.raw_text = prepared_text['raw_text']
                row.skipped = prepared_text['skipped']
                row.skip_reason = prepared_text['skip_reason']

                if row.skipped:
                    self.session.add(row)
                    continue

                if sentiment_service is None:
                    from app.services.evaluations.analysis_sentiment import (
                        AuthoritativeSentimentService,
                    )

                    sentiment_service = AuthoritativeSentimentService.from_settings(
                        settings=self.settings
                    )

                prepared_for_model = sentiment_service.prepare_text(row.raw_text)
                row.raw_text = prepared_for_model.text
                row.truncated = prepared_for_model.truncated

                sentiment_result = sentiment_service.analyze(
                    row.raw_text,
                    metadata={
                        'run_id': run.id,
                        'historical_record_id': int(record.id),
                        'historical_response_id': int(response.id),
                    },
                )
                self._apply_authoritative_sentiment(row=row, result=sentiment_result)

                if keyphrase_service is None:
                    from app.services.evaluations.analysis_keyphrases import (
                        AnalysisKeyphraseService,
                    )

                    keyphrase_service = AnalysisKeyphraseService.from_settings(
                        settings=self.settings,
                        sentiment_service=sentiment_service,
                    )
                for index, keyphrase_result in enumerate(
                    keyphrase_service.analyze_answer(
                        row.raw_text,
                        parent_sentiment_label=row.sentiment_label.value,
                        metadata={
                            'run_id': run.id,
                            'historical_record_id': int(record.id),
                            'historical_response_id': int(response.id),
                        },
                    )
                ):
                    row.keyphrases.append(
                        EvaluationAnalysisKeyphrase(
                            keyphrase_index=index,
                            keyphrase_text=keyphrase_result.keyphrase_text,
                            normalized_keyphrase=keyphrase_result.normalized_keyphrase,
                            sentiment_source=AnalysisKeyphraseSentimentSource(
                                keyphrase_result.sentiment_source
                            ),
                            sentiment_label=AnalysisSentimentLabel(
                                keyphrase_result.sentiment_label
                            ),
                            analysis_source=(
                                AnalysisSource(keyphrase_result.analysis_source)
                                if keyphrase_result.analysis_source is not None
                                else None
                            ),
                            confidence_score=(
                                self._quantize_probability(keyphrase_result.confidence_score)
                                if keyphrase_result.confidence_score is not None
                                else None
                            ),
                            low_confidence=keyphrase_result.low_confidence,
                        )
                    )
                self.session.add(row)

        await self.session.flush()

    async def _load_historical_archive(
        self,
        *,
        archive_id: int | None,
        include_records: bool,
    ) -> HistoricalEvaluationArchive | None:
        if archive_id is None:
            return None
        stmt = (
            select(HistoricalEvaluationArchive)
            .options(
                selectinload(HistoricalEvaluationArchive.template),
                selectinload(HistoricalEvaluationArchive.template_version),
            )
            .where(HistoricalEvaluationArchive.id == archive_id)
        )
        if include_records:
            stmt = stmt.options(
                selectinload(HistoricalEvaluationArchive.records).selectinload(
                    HistoricalEvaluationRecord.sections
                ),
                selectinload(HistoricalEvaluationArchive.records).selectinload(
                    HistoricalEvaluationRecord.open_responses
                ),
            )
        return await self.session.scalar(stmt)

    async def _load_historical_records(
        self,
        *,
        record_ids: tuple[int, ...],
    ) -> list[HistoricalEvaluationRecord]:
        if not record_ids:
            return []
        records = (
            (
                await self.session.execute(
                    select(HistoricalEvaluationRecord)
                    .options(
                        selectinload(HistoricalEvaluationRecord.sections),
                        selectinload(HistoricalEvaluationRecord.open_responses),
                    )
                    .where(HistoricalEvaluationRecord.id.in_(record_ids))
                    .order_by(HistoricalEvaluationRecord.id)
                )
            )
            .scalars()
            .all()
        )
        return list(records)

    async def _load_role_contexts(
        self,
        *,
        run: EvaluationAnalysisRun,
    ) -> dict[AnalysisEvaluatorRole, _RoleTemplateContext]:
        period = await self.session.scalar(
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
            raise AnalysisPermanentBatchError(
                f'Analysis period {run.period_id} could not be loaded for ingestion.'
            )

        bindings_by_role = {binding.evaluator_role: binding for binding in period.assignments}
        contexts: dict[AnalysisEvaluatorRole, _RoleTemplateContext] = {}
        for evaluator in (IntendedEvaluator.STUDENT, IntendedEvaluator.DEPARTMENT_HEAD):
            binding = bindings_by_role.get(evaluator)
            if binding is None or binding.template is None:
                raise AnalysisPermanentBatchError(
                    f'Analysis binding for evaluator role {evaluator.value} is incomplete.'
                )
            role = self._normalize_evaluator_role(evaluator)
            contexts[role] = self._build_role_context(
                run=run,
                role=role,
                template_mode=period.template_mode,
                binding=binding,
            )
        return contexts

    def _build_role_context(
        self,
        *,
        run: EvaluationAnalysisRun,
        role: AnalysisEvaluatorRole,
        template_mode: TemplateMode,
        binding: EvaluationPeriodTemplate,
    ) -> _RoleTemplateContext:
        question_to_criterion: dict[int, int] = {}
        for question in binding.template.questions:
            if question.type is not QuestionType.LIKERT:
                continue
            if question.criterion_id is None:
                raise AnalysisPermanentBatchError(
                    f'Likert question {question.id} is missing a criterion mapping.'
                )
            question_to_criterion[question.id] = question.criterion_id

        criterion_weights: dict[int, _CriterionWeightContext] = {}
        role_key = role.value
        original_by_role = (run.original_weights or {}).get(role_key, {})
        normalized_by_role = (run.normalized_weights or {}).get(role_key, {})
        for criterion in binding.template.criteria:
            criterion_weights[criterion.id] = _CriterionWeightContext(
                original_weight=self._to_decimal(
                    original_by_role.get(str(criterion.id), criterion.weight_pct)
                ),
                normalized_weight=self._to_decimal(
                    normalized_by_role.get(str(criterion.id), criterion.weight_pct)
                ),
            )

        likert_scale = binding.template.likert_scale.value
        if likert_scale not in LIKERT_SCALE_LIMITS:
            raise AnalysisPermanentBatchError(
                f'Unsupported Likert scale {likert_scale} on template {binding.template_id}.'
            )

        return _RoleTemplateContext(
            role=role,
            template_mode=template_mode,
            question_to_criterion=question_to_criterion,
            criterion_weights=criterion_weights,
            likert_bounds=LIKERT_SCALE_LIMITS[likert_scale],
        )

    def _build_historical_role_context(
        self,
        *,
        run: EvaluationAnalysisRun,
        archive: HistoricalEvaluationArchive,
    ) -> _RoleTemplateContext:
        structure = load_historical_template_structure(archive)
        bounds = LIKERT_SCALE_LIMITS.get(structure.likert_scale)
        if bounds is None:
            raise AnalysisPermanentBatchError(
                f'Unsupported historical Likert scale {structure.likert_scale!r}.'
            )

        weights_by_criterion = criterion_weight_map(
            structure,
            normalized_weights=run.normalized_weights,
        )
        return _RoleTemplateContext(
            role=historical_archive_evaluator_role(archive),
            template_mode=run.form_config_type or TemplateMode.SHARED,
            question_to_criterion={
                question.template_question_id: int(question.criterion_id)
                for question in structure.likert_questions
                if question.criterion_id is not None
            },
            criterion_weights={
                criterion_id: _CriterionWeightContext(
                    original_weight=weights[0],
                    normalized_weight=weights[1],
                )
                for criterion_id, weights in weights_by_criterion.items()
            },
            likert_bounds=bounds,
        )

    async def _load_submissions(
        self,
        *,
        submission_ids: tuple[int, ...],
    ) -> list[EvaluationSubmission]:
        submissions = (
            (
                await self.session.execute(
                    select(EvaluationSubmission)
                    .options(selectinload(EvaluationSubmission.items))
                    .where(EvaluationSubmission.id.in_(submission_ids))
                    .order_by(EvaluationSubmission.id)
                )
            )
            .scalars()
            .all()
        )
        return list(submissions)

    async def _upsert_question_accumulators(
        self,
        *,
        run: EvaluationAnalysisRun,
        submissions: list[EvaluationSubmission],
        role_contexts: dict[AnalysisEvaluatorRole, _RoleTemplateContext],
        question_keys: set[tuple[int, int, AnalysisEvaluatorRole]],
    ) -> None:
        existing_rows = await self._load_existing_question_rows(
            run_id=run.id,
            keys=question_keys,
        )
        existing_by_key = {
            (
                row.faculty_id,
                row.template_question_id,
                row.evaluator_role,
            ): row
            for row in existing_rows
        }

        for submission in submissions:
            evaluator_role = self._normalize_evaluator_role(submission.evaluator_role)
            context = role_contexts[evaluator_role]
            for item in submission.items:
                if item.response_type is not QuestionType.LIKERT:
                    continue
                if item.template_question_id is None or item.likert_value is None:
                    continue
                key = (submission.faculty_id, item.template_question_id, evaluator_role)
                row = existing_by_key.get(key)
                if row is None:
                    row = EvaluationAnalysisQuantitativeAccumulator(
                        run_id=run.id,
                        period_id=run.period_id,
                        faculty_id=submission.faculty_id,
                        template_question_id=item.template_question_id,
                        criterion_id=context.question_to_criterion[item.template_question_id],
                        evaluator_role=evaluator_role,
                        quantitative_sum=Decimal('0.0000'),
                        response_count=0,
                        question_average=Decimal('0.0000'),
                    )
                    self.session.add(row)
                    existing_by_key[key] = row

                row.quantitative_sum = self._quantize(
                    self._to_decimal(row.quantitative_sum) + Decimal(item.likert_value)
                )
                row.response_count += 1
                row.question_average = self._divide(
                    numerator=self._to_decimal(row.quantitative_sum),
                    denominator=row.response_count,
                )

        await self.session.flush()

    async def _upsert_historical_question_accumulators(
        self,
        *,
        run: EvaluationAnalysisRun,
        question_totals: dict[tuple[int, int], dict[str, Decimal | int]],
    ) -> None:
        question_keys = {
            (faculty_id, template_question_id, AnalysisEvaluatorRole.STUDENT)
            for faculty_id, template_question_id in question_totals
        }
        existing_rows = await self._load_existing_question_rows(run_id=run.id, keys=question_keys)
        existing_by_key = {
            (row.faculty_id, row.template_question_id, row.evaluator_role): row
            for row in existing_rows
        }

        for (faculty_id, template_question_id), payload in question_totals.items():
            key = (faculty_id, template_question_id, AnalysisEvaluatorRole.STUDENT)
            row = existing_by_key.get(key)
            if row is None:
                row = EvaluationAnalysisQuantitativeAccumulator(
                    run_id=run.id,
                    period_id=None,
                    faculty_id=faculty_id,
                    template_question_id=template_question_id,
                    criterion_id=int(payload['criterion_id']),
                    evaluator_role=AnalysisEvaluatorRole.STUDENT,
                    quantitative_sum=Decimal('0.0000'),
                    response_count=0,
                    question_average=Decimal('0.0000'),
                )
                self.session.add(row)
                existing_by_key[key] = row

            row.quantitative_sum = self._quantize(
                self._to_decimal(row.quantitative_sum) + Decimal(str(payload['sum']))
            )
            row.response_count += int(payload['count'])
            row.question_average = self._divide(
                numerator=self._to_decimal(row.quantitative_sum),
                denominator=row.response_count,
            )

        await self.session.flush()

    async def _refresh_criterion_accumulators(
        self,
        *,
        run: EvaluationAnalysisRun,
        question_keys: set[tuple[int, int, AnalysisEvaluatorRole]],
        role_contexts: dict[AnalysisEvaluatorRole, _RoleTemplateContext],
    ) -> None:
        criterion_keys = {
            (
                faculty_id,
                role_contexts[evaluator_role].question_to_criterion[template_question_id],
                evaluator_role,
            )
            for faculty_id, template_question_id, evaluator_role in question_keys
        }
        if not criterion_keys:
            return

        faculty_ids = sorted({faculty_id for faculty_id, _, _ in criterion_keys})
        question_rows = (
            (
                await self.session.execute(
                    select(EvaluationAnalysisQuantitativeAccumulator).where(
                        EvaluationAnalysisQuantitativeAccumulator.run_id == run.id,
                        EvaluationAnalysisQuantitativeAccumulator.faculty_id.in_(faculty_ids),
                    )
                )
            )
            .scalars()
            .all()
        )

        grouped_rows: dict[
            tuple[int, int, AnalysisEvaluatorRole],
            list[EvaluationAnalysisQuantitativeAccumulator],
        ] = defaultdict(list)
        for row in question_rows:
            if row.criterion_id is None:
                continue
            grouped_rows[(row.faculty_id, row.criterion_id, row.evaluator_role)].append(row)

        existing_summary_rows = await self._load_existing_criterion_rows(
            run_id=run.id,
            keys=criterion_keys,
        )
        existing_summary_by_key = {
            (row.faculty_id, row.criterion_id, row.evaluator_role): row
            for row in existing_summary_rows
        }

        for faculty_id, criterion_id, evaluator_role in criterion_keys:
            rows_for_criterion = grouped_rows.get((faculty_id, criterion_id, evaluator_role), [])
            if not rows_for_criterion:
                continue
            rows_for_criterion.sort(key=lambda row: row.template_question_id)
            context = role_contexts[evaluator_role]
            weight_context = context.criterion_weights[criterion_id]
            question_average_map = {
                str(row.template_question_id): float(self._to_decimal(row.question_average))
                for row in rows_for_criterion
            }
            criterion_average = self._divide(
                numerator=sum(
                    (self._to_decimal(row.question_average) for row in rows_for_criterion),
                    Decimal('0'),
                ),
                denominator=len(rows_for_criterion),
            )
            weighted_sum = self._quantize(
                criterion_average * weight_context.normalized_weight / Decimal('100')
            )

            summary_row = existing_summary_by_key.get((faculty_id, criterion_id, evaluator_role))
            if summary_row is None:
                summary_row = EvaluationAnalysisQuantitativeCriterionAccumulator(
                    run_id=run.id,
                    period_id=run.period_id,
                    faculty_id=faculty_id,
                    criterion_id=criterion_id,
                    evaluator_role=evaluator_role,
                    question_average_map=question_average_map,
                    criterion_average=criterion_average,
                    criterion_weight=weight_context.original_weight,
                    criterion_weight_normalized=weight_context.normalized_weight,
                    weighted_sum=weighted_sum,
                    question_count=len(rows_for_criterion),
                )
                self.session.add(summary_row)
                continue

            summary_row.question_average_map = question_average_map
            summary_row.criterion_average = criterion_average
            summary_row.criterion_weight = weight_context.original_weight
            summary_row.criterion_weight_normalized = weight_context.normalized_weight
            summary_row.weighted_sum = weighted_sum
            summary_row.question_count = len(rows_for_criterion)

        await self.session.flush()

    async def _upsert_subject_question_accumulators(
        self,
        *,
        run: EvaluationAnalysisRun,
        submissions: list[EvaluationSubmission],
        role_contexts: dict[AnalysisEvaluatorRole, _RoleTemplateContext],
        subject_question_keys: set[tuple[int, int, int]],
    ) -> None:
        existing_rows = await self._load_existing_subject_question_rows(
            run_id=run.id,
            keys=subject_question_keys,
        )
        existing_by_key = {
            (
                row.faculty_id,
                row.subject_id,
                row.template_question_id,
            ): row
            for row in existing_rows
        }

        for submission in submissions:
            evaluator_role = self._normalize_evaluator_role(submission.evaluator_role)
            if evaluator_role is not AnalysisEvaluatorRole.STUDENT or submission.subject_id is None:
                continue
            context = role_contexts[evaluator_role]
            for item in submission.items:
                if item.response_type is not QuestionType.LIKERT:
                    continue
                if item.template_question_id is None or item.likert_value is None:
                    continue
                key = (
                    submission.faculty_id,
                    submission.subject_id,
                    item.template_question_id,
                )
                row = existing_by_key.get(key)
                if row is None:
                    row = EvaluationAnalysisSubjectQuantitativeAccumulator(
                        run_id=run.id,
                        period_id=run.period_id,
                        faculty_id=submission.faculty_id,
                        subject_id=submission.subject_id,
                        template_question_id=item.template_question_id,
                        criterion_id=context.question_to_criterion[item.template_question_id],
                        evaluator_role=evaluator_role,
                        quantitative_sum=Decimal('0.0000'),
                        response_count=0,
                        question_average=Decimal('0.0000'),
                    )
                    self.session.add(row)
                    existing_by_key[key] = row

                row.quantitative_sum = self._quantize(
                    self._to_decimal(row.quantitative_sum) + Decimal(item.likert_value)
                )
                row.response_count += 1
                row.question_average = self._divide(
                    numerator=self._to_decimal(row.quantitative_sum),
                    denominator=row.response_count,
                )

        await self.session.flush()

    async def _upsert_historical_subject_question_accumulators(
        self,
        *,
        run: EvaluationAnalysisRun,
        subject_totals: dict[tuple[int, int, int], dict[str, Decimal | int]],
    ) -> None:
        subject_question_keys = set(subject_totals)
        existing_rows = await self._load_existing_subject_question_rows(
            run_id=run.id,
            keys=subject_question_keys,
        )
        existing_by_key = {
            (row.faculty_id, row.subject_id, row.template_question_id): row for row in existing_rows
        }

        for (
            faculty_id,
            subject_id,
            template_question_id,
        ), payload in subject_totals.items():
            key = (faculty_id, subject_id, template_question_id)
            row = existing_by_key.get(key)
            if row is None:
                row = EvaluationAnalysisSubjectQuantitativeAccumulator(
                    run_id=run.id,
                    period_id=None,
                    faculty_id=faculty_id,
                    subject_id=subject_id,
                    template_question_id=template_question_id,
                    criterion_id=int(payload['criterion_id']),
                    evaluator_role=AnalysisEvaluatorRole.STUDENT,
                    quantitative_sum=Decimal('0.0000'),
                    response_count=0,
                    question_average=Decimal('0.0000'),
                )
                self.session.add(row)
                existing_by_key[key] = row

            row.quantitative_sum = self._quantize(
                self._to_decimal(row.quantitative_sum) + Decimal(str(payload['sum']))
            )
            row.response_count += int(payload['count'])
            row.question_average = self._divide(
                numerator=self._to_decimal(row.quantitative_sum),
                denominator=row.response_count,
            )

        await self.session.flush()

    async def _load_existing_question_rows(
        self,
        *,
        run_id: int,
        keys: set[tuple[int, int, AnalysisEvaluatorRole]],
    ) -> list[EvaluationAnalysisQuantitativeAccumulator]:
        if not keys:
            return []
        faculty_ids = sorted({faculty_id for faculty_id, _, _ in keys})
        question_ids = sorted({question_id for _, question_id, _ in keys})
        roles = sorted({role for _, _, role in keys}, key=lambda role: role.value)
        rows = (
            (
                await self.session.execute(
                    select(EvaluationAnalysisQuantitativeAccumulator).where(
                        EvaluationAnalysisQuantitativeAccumulator.run_id == run_id,
                        EvaluationAnalysisQuantitativeAccumulator.faculty_id.in_(faculty_ids),
                        EvaluationAnalysisQuantitativeAccumulator.template_question_id.in_(
                            question_ids
                        ),
                        EvaluationAnalysisQuantitativeAccumulator.evaluator_role.in_(roles),
                    )
                )
            )
            .scalars()
            .all()
        )
        return list(rows)

    async def _load_existing_subject_question_rows(
        self,
        *,
        run_id: int,
        keys: set[tuple[int, int, int]],
    ) -> list[EvaluationAnalysisSubjectQuantitativeAccumulator]:
        if not keys:
            return []
        faculty_ids = sorted({faculty_id for faculty_id, _, _ in keys})
        subject_ids = sorted({subject_id for _, subject_id, _ in keys})
        question_ids = sorted({question_id for _, _, question_id in keys})
        rows = (
            (
                await self.session.execute(
                    select(EvaluationAnalysisSubjectQuantitativeAccumulator).where(
                        EvaluationAnalysisSubjectQuantitativeAccumulator.run_id == run_id,
                        EvaluationAnalysisSubjectQuantitativeAccumulator.faculty_id.in_(
                            faculty_ids
                        ),
                        EvaluationAnalysisSubjectQuantitativeAccumulator.subject_id.in_(
                            subject_ids
                        ),
                        EvaluationAnalysisSubjectQuantitativeAccumulator.template_question_id.in_(
                            question_ids
                        ),
                        EvaluationAnalysisSubjectQuantitativeAccumulator.evaluator_role
                        == AnalysisEvaluatorRole.STUDENT,
                    )
                )
            )
            .scalars()
            .all()
        )
        return list(rows)

    async def _load_existing_criterion_rows(
        self,
        *,
        run_id: int,
        keys: set[tuple[int, int, AnalysisEvaluatorRole]],
    ) -> list[EvaluationAnalysisQuantitativeCriterionAccumulator]:
        if not keys:
            return []
        faculty_ids = sorted({faculty_id for faculty_id, _, _ in keys})
        criterion_ids = sorted({criterion_id for _, criterion_id, _ in keys})
        roles = sorted({role for _, _, role in keys}, key=lambda role: role.value)
        rows = (
            (
                await self.session.execute(
                    select(EvaluationAnalysisQuantitativeCriterionAccumulator).where(
                        EvaluationAnalysisQuantitativeCriterionAccumulator.run_id == run_id,
                        EvaluationAnalysisQuantitativeCriterionAccumulator.faculty_id.in_(
                            faculty_ids
                        ),
                        EvaluationAnalysisQuantitativeCriterionAccumulator.criterion_id.in_(
                            criterion_ids
                        ),
                        EvaluationAnalysisQuantitativeCriterionAccumulator.evaluator_role.in_(
                            roles
                        ),
                    )
                )
            )
            .scalars()
            .all()
        )
        return list(rows)

    def _preprocess_open_ended_text(
        self,
        value: str | None,
    ) -> dict[str, str | bool | AnalysisSkipReason | None]:
        original_text = value or ''
        trimmed_text = original_text.strip()
        if not trimmed_text:
            return {
                'raw_text': original_text,
                'skipped': True,
                'skip_reason': AnalysisSkipReason.EMPTY_RESPONSE,
            }

        if len(trimmed_text) < OPEN_ENDED_MIN_LENGTH:
            return {
                'raw_text': original_text,
                'skipped': True,
                'skip_reason': AnalysisSkipReason.BELOW_MINIMUM_LENGTH,
            }

        sanitized_text = self._sanitize_open_ended_text(trimmed_text)
        if not sanitized_text:
            return {
                'raw_text': '',
                'skipped': True,
                'skip_reason': AnalysisSkipReason.EMPTY_RESPONSE,
            }

        return {
            'raw_text': sanitized_text,
            'skipped': False,
            'skip_reason': None,
        }

    def _sanitize_open_ended_text(self, value: str) -> str:
        normalized = value.replace('\r\n', '\n').replace('\r', '\n').replace('\t', ' ')
        normalized = ''.join(
            character
            for character in normalized
            if character == '\n' or (character.isprintable() and character not in '\x0b\x0c')
        )
        if '<' in normalized or '&' in normalized:
            normalized = self._strip_html_and_decode_entities(normalized)

        lines = [_MULTISPACE_RE.sub(' ', line).strip() for line in normalized.split('\n')]
        return '\n'.join(lines).strip()

    def _parse_historical_rating_values(self, value: str) -> list[int]:
        tokens = [token.strip() for token in str(value or '').split(',') if token.strip()]
        try:
            return [int(token) for token in tokens]
        except ValueError as exc:  # pragma: no cover - guarded by import validation
            raise AnalysisPermanentBatchError(
                'Historical section ratings contain a non-numeric value.'
            ) from exc

    def _strip_html_and_decode_entities(self, value: str) -> str:
        extractor = _HtmlTextExtractor()
        extractor.feed(value)
        extractor.close()
        stripped_text = extractor.get_text()
        if stripped_text:
            return unescape(stripped_text)
        return unescape(_HTML_TAG_RE.sub('', value))

    def _apply_authoritative_sentiment(
        self,
        *,
        row: EvaluationAnalysisQualitativeResponse,
        result: AuthoritativeSentimentResult,
    ) -> None:
        primary_label = AnalysisSentimentLabel(result.primary_sentiment_label)
        authoritative_label = AnalysisSentimentLabel(result.sentiment_label)
        row.primary_sentiment_label = primary_label
        row.primary_sentiment_distribution = result.primary_sentiment_distribution
        row.primary_confidence_score = self._quantize_probability(result.primary_confidence_score)
        row.sentiment_label = authoritative_label
        row.sentiment_distribution = result.sentiment_distribution
        row.confidence_score = self._quantize_probability(result.confidence_score)
        row.analysis_source = AnalysisSource(result.analysis_source)
        row.low_confidence = result.low_confidence
        row.qualitative_score = self._compute_qualitative_score(result.sentiment_distribution)

    def _normalize_evaluator_role(
        self,
        evaluator_role: IntendedEvaluator | str,
    ) -> AnalysisEvaluatorRole:
        if isinstance(evaluator_role, IntendedEvaluator):
            role_value = evaluator_role.value
        else:
            role_value = str(evaluator_role)
        try:
            return AnalysisEvaluatorRole(role_value)
        except ValueError as exc:  # pragma: no cover - defensive
            raise AnalysisPermanentBatchError(
                f'Unsupported evaluator role {role_value!r} for quantitative ingestion.'
            ) from exc

    def _validate_likert_value(
        self,
        *,
        likert_value: int,
        bounds: tuple[int, int],
        submission_id: int,
    ) -> None:
        lower_bound, upper_bound = bounds
        if lower_bound <= likert_value <= upper_bound:
            return
        raise AnalysisPermanentBatchError(
            f'Submission {submission_id} contains Likert value {likert_value} outside '
            f'the supported range {lower_bound}-{upper_bound}.'
        )

    def _divide(self, *, numerator: Decimal, denominator: int) -> Decimal:
        return self._quantize(numerator / Decimal(denominator))

    def _quantize(self, value: Decimal) -> Decimal:
        return value.quantize(_FOUR_DECIMAL_PLACES, rounding=ROUND_HALF_UP)

    def _quantize_probability(self, value: float) -> Decimal:
        return self._quantize(self._to_decimal(value))

    def _compute_qualitative_score(self, distribution: dict[str, float]) -> Decimal:
        return self._quantize(
            self._to_decimal(distribution['positive'])
            + (self._to_decimal(distribution['neutral']) * Decimal('0.5'))
        )

    def _to_decimal(self, value: Decimal | float | int | str) -> Decimal:
        return Decimal(str(value))


__all__ = ['EvaluationAnalysisIngestionService']
