from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from app.models.evaluations import QuestionType, TemplateMode
from app.models.evaluations_analysis import AnalysisEvaluatorRole, AnalysisScoreComposition
from app.models.historical_evaluations import (
    HistoricalEvaluationArchive,
    HistoricalEvaluationEvaluatorSource,
    HistoricalEvaluationImportMode,
)

_WEIGHT_EPSILON = Decimal('0.001')


@dataclass(frozen=True, slots=True)
class HistoricalTemplateCriterionDefinition:
    criterion_id: int
    order_index: int
    title: str
    description: str | None
    weight_pct: float


@dataclass(frozen=True, slots=True)
class HistoricalTemplateQuestionDefinition:
    template_question_id: int
    order_index: int
    question_type: str
    prompt: str
    criterion_id: int | None
    is_required: bool


@dataclass(frozen=True, slots=True)
class HistoricalTemplateStructure:
    likert_scale: str
    criteria: tuple[HistoricalTemplateCriterionDefinition, ...]
    questions: tuple[HistoricalTemplateQuestionDefinition, ...]

    @property
    def likert_questions(self) -> tuple[HistoricalTemplateQuestionDefinition, ...]:
        return tuple(
            question
            for question in self.questions
            if question.question_type == QuestionType.LIKERT.value
        )

    @property
    def open_questions(self) -> tuple[HistoricalTemplateQuestionDefinition, ...]:
        return tuple(
            question
            for question in self.questions
            if question.question_type == QuestionType.OPEN_ENDED.value
        )


@dataclass(frozen=True, slots=True)
class HistoricalRunConfiguration:
    form_config_type: TemplateMode
    score_composition: AnalysisScoreComposition
    weight_normalization_applied: bool
    original_weights: dict[str, object] | None
    normalized_weights: dict[str, object] | None


def historical_archive_evaluator_role(
    archive: HistoricalEvaluationArchive,
) -> AnalysisEvaluatorRole:
    if archive.evaluator_source is HistoricalEvaluationEvaluatorSource.DEPARTMENT_HEAD:
        return AnalysisEvaluatorRole.DEPARTMENT_HEAD
    return AnalysisEvaluatorRole.STUDENT


def historical_archive_template_mode(
    archive: HistoricalEvaluationArchive,
) -> TemplateMode:
    if archive.import_mode is HistoricalEvaluationImportMode.SEPARATE:
        return TemplateMode.SEPARATE
    return TemplateMode.SHARED


def load_historical_template_structure(
    archive: HistoricalEvaluationArchive,
) -> HistoricalTemplateStructure:
    payload = getattr(getattr(archive, 'template_version', None), 'payload', None)
    if isinstance(payload, dict):
        structure = _structure_from_payload(payload)
        if structure is not None:
            return structure

    template = getattr(archive, 'template', None)
    if template is not None:
        return _structure_from_template(template)

    raise RuntimeError(
        f'Historical archive {archive.id} does not have a template structure available.'
    )


def derive_historical_run_configuration(
    archive: HistoricalEvaluationArchive,
    structure: HistoricalTemplateStructure,
) -> HistoricalRunConfiguration:
    has_likert = bool(structure.likert_questions)
    has_open_ended = bool(structure.open_questions)

    evaluator_source = archive.evaluator_source or HistoricalEvaluationEvaluatorSource.STUDENT
    import_mode = archive.import_mode or HistoricalEvaluationImportMode.STUDENTS_ONLY

    if has_likert and has_open_ended:
        if evaluator_source is HistoricalEvaluationEvaluatorSource.DEPARTMENT_HEAD:
            score_composition = AnalysisScoreComposition.SINGLE_SOURCE_DEPARTMENT_HEAD
        elif import_mode is HistoricalEvaluationImportMode.SEPARATE:
            score_composition = AnalysisScoreComposition.SINGLE_SOURCE_STUDENT
        else:
            score_composition = AnalysisScoreComposition.COMPOSITE
    elif has_likert:
        if evaluator_source is HistoricalEvaluationEvaluatorSource.DEPARTMENT_HEAD:
            score_composition = AnalysisScoreComposition.SINGLE_SOURCE_DEPARTMENT_HEAD
        elif import_mode is HistoricalEvaluationImportMode.SEPARATE:
            score_composition = AnalysisScoreComposition.SINGLE_SOURCE_STUDENT
        else:
            score_composition = AnalysisScoreComposition.QUANTITATIVE_ONLY
    else:
        score_composition = AnalysisScoreComposition.QUALITATIVE_ONLY

    role_key = historical_archive_evaluator_role(archive).value
    original_role_weights = {
        str(criterion.criterion_id): float(criterion.weight_pct) for criterion in structure.criteria
    }
    total_weight = sum(
        (Decimal(str(criterion.weight_pct)) for criterion in structure.criteria),
        Decimal('0'),
    )

    if abs(total_weight - Decimal('100')) <= _WEIGHT_EPSILON:
        normalized_role_weights = dict(original_role_weights)
        weight_normalization_applied = False
    else:
        weight_normalization_applied = True
        normalized_role_weights = {
            str(criterion.criterion_id): float(
                (Decimal(str(criterion.weight_pct)) * Decimal('100') / total_weight).quantize(
                    Decimal('0.0001'),
                    rounding=ROUND_HALF_UP,
                )
            )
            for criterion in structure.criteria
        }

    return HistoricalRunConfiguration(
        form_config_type=historical_archive_template_mode(archive),
        score_composition=score_composition,
        weight_normalization_applied=weight_normalization_applied,
        original_weights={role_key: original_role_weights} if original_role_weights else None,
        normalized_weights=(
            {role_key: normalized_role_weights} if normalized_role_weights else None
        ),
    )


def section_question_map(
    structure: HistoricalTemplateStructure,
) -> dict[int, tuple[HistoricalTemplateQuestionDefinition, ...]]:
    grouped: dict[int, list[HistoricalTemplateQuestionDefinition]] = {}
    ordered_criteria = sorted(structure.criteria, key=lambda item: item.order_index)
    for section_number, criterion in enumerate(ordered_criteria, start=1):
        grouped[section_number] = [
            question
            for question in structure.likert_questions
            if question.criterion_id == criterion.criterion_id
        ]
    return {
        section_number: tuple(sorted(items, key=lambda item: item.order_index))
        for section_number, items in grouped.items()
    }


def criterion_weight_map(
    structure: HistoricalTemplateStructure,
    *,
    normalized_weights: dict[str, object] | None,
) -> dict[int, tuple[Decimal, Decimal]]:
    normalized_by_role = (
        normalized_weights.get('student', {}) if isinstance(normalized_weights, dict) else {}
    )
    result: dict[int, tuple[Decimal, Decimal]] = {}
    for criterion in structure.criteria:
        original = Decimal(str(criterion.weight_pct))
        normalized = Decimal(
            str(normalized_by_role.get(str(criterion.criterion_id), criterion.weight_pct))
        )
        result[criterion.criterion_id] = (original, normalized)
    return result


def _structure_from_payload(
    payload: dict[str, object],
) -> HistoricalTemplateStructure | None:
    likert_scale = payload.get('likert_scale')
    criteria_payload = payload.get('criteria')
    questions_payload = payload.get('questions')
    if (
        not isinstance(likert_scale, str)
        or not isinstance(criteria_payload, list)
        or not isinstance(questions_payload, list)
    ):
        return None

    criteria: list[HistoricalTemplateCriterionDefinition] = []
    for item in criteria_payload:
        if not isinstance(item, dict):
            return None
        criterion_id = item.get('id')
        order_index = item.get('order_index')
        if not isinstance(criterion_id, int) or not isinstance(order_index, int):
            return None
        criteria.append(
            HistoricalTemplateCriterionDefinition(
                criterion_id=criterion_id,
                order_index=order_index,
                title=str(item.get('title') or '').strip(),
                description=(
                    str(item.get('description')).strip()
                    if item.get('description') is not None
                    else None
                ),
                weight_pct=float(item.get('weight_pct') or 0.0),
            )
        )

    questions: list[HistoricalTemplateQuestionDefinition] = []
    for item in questions_payload:
        if not isinstance(item, dict):
            return None
        question_id = item.get('id')
        order_index = item.get('order_index')
        question_type = item.get('type')
        if (
            not isinstance(question_id, int)
            or not isinstance(order_index, int)
            or not isinstance(question_type, str)
        ):
            return None
        criterion_id = item.get('criterion_id')
        questions.append(
            HistoricalTemplateQuestionDefinition(
                template_question_id=question_id,
                order_index=order_index,
                question_type=question_type,
                prompt=str(item.get('prompt') or ''),
                criterion_id=criterion_id if isinstance(criterion_id, int) else None,
                is_required=bool(item.get('is_required')),
            )
        )

    return HistoricalTemplateStructure(
        likert_scale=likert_scale,
        criteria=tuple(sorted(criteria, key=lambda item: item.order_index)),
        questions=tuple(sorted(questions, key=lambda item: item.order_index)),
    )


def _structure_from_template(template) -> HistoricalTemplateStructure:
    criteria = tuple(
        sorted(
            (
                HistoricalTemplateCriterionDefinition(
                    criterion_id=int(criterion.id),
                    order_index=int(criterion.order_index),
                    title=criterion.title,
                    description=criterion.description,
                    weight_pct=float(criterion.weight_pct),
                )
                for criterion in template.criteria
            ),
            key=lambda item: item.order_index,
        )
    )
    questions = tuple(
        sorted(
            (
                HistoricalTemplateQuestionDefinition(
                    template_question_id=int(question.id),
                    order_index=int(question.order_index),
                    question_type=question.type.value,
                    prompt=question.prompt,
                    criterion_id=(
                        int(question.criterion_id) if question.criterion_id is not None else None
                    ),
                    is_required=bool(question.is_required),
                )
                for question in template.questions
            ),
            key=lambda item: item.order_index,
        )
    )
    return HistoricalTemplateStructure(
        likert_scale=template.likert_scale.value,
        criteria=criteria,
        questions=questions,
    )
