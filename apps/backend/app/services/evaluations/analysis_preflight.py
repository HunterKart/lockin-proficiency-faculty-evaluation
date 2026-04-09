from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from math import ceil
from pathlib import Path

import yaml
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationPeriodTemplate,
    EvaluationSubmission,
    EvaluationTemplate,
    IntendedEvaluator,
    LikertScale,
    PeriodState,
    QuestionType,
    TemplateMode,
)
from app.models.evaluations_analysis import AnalysisScoreComposition
from app.services.evaluations.analysis_keyphrases import (
    AnalysisKeyphraseAssetError,
    AnalysisKeyphraseService,
)
from app.services.evaluations.base import BaseEvaluationService

logger = logging.getLogger(__name__)

_LIKERT_SCALES = {
    LikertScale.FOUR_POINT,
    LikertScale.FIVE_POINT,
    LikertScale.SEVEN_POINT,
}
_WEIGHT_EPSILON = Decimal('1.0')
_REQUIRED_MODEL_FILES = (
    'artifact-manifest.json',
    'config.json',
    'label_map.json',
    'metrics.json',
    'model.safetensors',
    'special_tokens_map.json',
    'tokenizer.json',
    'tokenizer_config.json',
    'training_config.yaml',
)
_GIT_LFS_POINTER_PREFIX = b'version https://git-lfs.github.com/spec/v1'
_JSON_RELEASE_METADATA_FILES = (
    'artifact-manifest.json',
    'config.json',
    'label_map.json',
    'metrics.json',
    'special_tokens_map.json',
    'tokenizer_config.json',
)
_YAML_RELEASE_METADATA_FILES = ('training_config.yaml',)


class AnalysisPreflightError(RuntimeError):
    """Raised when an analysis run cannot progress beyond preflight."""

    def __init__(
        self,
        message: str,
        *,
        code: str,
        meta: dict[str, object] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.meta = meta or {}

    def to_error_summary(self) -> dict[str, object]:
        summary: dict[str, object] = {
            'stage': 'preflight',
            'code': self.code,
            'message': str(self),
        }
        if self.meta:
            summary['meta'] = self.meta
        return summary


class AnalysisPreflightFailure(AnalysisPreflightError):
    """Compatibility wrapper for the IP-2 run lifecycle contract."""

    def __init__(self, message: str) -> None:
        super().__init__(message, code='ANALYSIS_PREFLIGHT_FAILED')


@dataclass(frozen=True, slots=True)
class AnalysisPreflightResult:
    form_config_type: TemplateMode
    score_composition: AnalysisScoreComposition
    submission_ids: tuple[int, ...]
    batch_count: int
    no_responses: bool
    weight_normalization_applied: bool
    original_weights: dict[str, object] | None
    normalized_weights: dict[str, object] | None


@dataclass(frozen=True, slots=True)
class _WeightNormalizationResult:
    weight_normalization_applied: bool
    original_weights: dict[str, object] | None
    normalized_weights: dict[str, object] | None


class EvaluationAnalysisPreflightService(BaseEvaluationService):
    async def run_for_period(self, *, period_id: int) -> AnalysisPreflightResult:
        period = await self._load_period(period_id=period_id)
        if period is None:
            raise AnalysisPreflightError(
                'The analysis period could not be found.',
                code='analysis_period_missing',
            )
        if period.state is not PeriodState.ENDED:
            raise AnalysisPreflightError(
                'Analysis can start only after the evaluation period has ended.',
                code='analysis_period_not_ended',
                meta={'period_state': period.state.value},
            )

        bindings = self._resolve_bindings(period)
        score_composition = self._derive_score_composition(bindings=bindings)
        normalization = self._normalize_weights(bindings=bindings)
        submission_ids = await self._load_submission_ids(period_id=period.id)

        if not submission_ids:
            return AnalysisPreflightResult(
                form_config_type=period.template_mode,
                score_composition=score_composition,
                submission_ids=(),
                batch_count=0,
                no_responses=True,
                weight_normalization_applied=normalization.weight_normalization_applied,
                original_weights=normalization.original_weights,
                normalized_weights=normalization.normalized_weights,
            )

        self._ensure_model_release_is_staged()
        if score_composition is not AnalysisScoreComposition.QUANTITATIVE_ONLY:
            self._ensure_keyphrase_runtime_assets_are_available()
        batch_count = ceil(len(submission_ids) / self.settings.analysis_pipeline_batch_size)
        return AnalysisPreflightResult(
            form_config_type=period.template_mode,
            score_composition=score_composition,
            submission_ids=submission_ids,
            batch_count=batch_count,
            no_responses=False,
            weight_normalization_applied=normalization.weight_normalization_applied,
            original_weights=normalization.original_weights,
            normalized_weights=normalization.normalized_weights,
        )

    async def _load_period(self, *, period_id: int) -> EvaluationPeriod | None:
        stmt = (
            select(EvaluationPeriod)
            .options(
                selectinload(EvaluationPeriod.assignments)
                .selectinload(EvaluationPeriodTemplate.template)
                .selectinload(EvaluationTemplate.criteria),
                selectinload(EvaluationPeriod.assignments)
                .selectinload(EvaluationPeriodTemplate.template)
                .selectinload(EvaluationTemplate.questions),
                selectinload(EvaluationPeriod.assignments).selectinload(
                    EvaluationPeriodTemplate.template_version
                ),
            )
            .where(EvaluationPeriod.id == period_id)
        )
        return await self.session.scalar(stmt)

    async def _load_submission_ids(self, *, period_id: int) -> tuple[int, ...]:
        submission_ids = (
            (
                await self.session.execute(
                    select(EvaluationSubmission.id)
                    .where(EvaluationSubmission.period_id == period_id)
                    .order_by(EvaluationSubmission.id)
                )
            )
            .scalars()
            .all()
        )
        return tuple(int(submission_id) for submission_id in submission_ids)

    def _resolve_bindings(
        self, period: EvaluationPeriod
    ) -> tuple[EvaluationPeriodTemplate, EvaluationPeriodTemplate]:
        bindings_by_role = {binding.evaluator_role: binding for binding in period.assignments}
        student_binding = bindings_by_role.get(IntendedEvaluator.STUDENT)
        department_head_binding = bindings_by_role.get(IntendedEvaluator.DEPARTMENT_HEAD)

        if student_binding is None or department_head_binding is None:
            raise AnalysisPreflightError(
                'The period is missing one or more required template bindings.',
                code='analysis_template_bindings_missing',
                meta={'template_mode': period.template_mode.value},
            )

        bindings = (student_binding, department_head_binding)
        if period.template_mode is TemplateMode.SHARED and (
            student_binding.template_id != department_head_binding.template_id
            or student_binding.template_version_id != department_head_binding.template_version_id
        ):
            raise AnalysisPreflightError(
                'Shared-form analysis requires one shared template binding chain.',
                code='analysis_shared_template_mismatch',
            )

        for binding in bindings:
            if binding.template is None or binding.template_version is None:
                raise AnalysisPreflightError(
                    'The period has an incomplete template binding chain.',
                    code='analysis_template_chain_invalid',
                    meta={'evaluator_role': binding.evaluator_role.value},
                )
            if binding.template.likert_scale not in _LIKERT_SCALES:
                raise AnalysisPreflightError(
                    'The template uses an unsupported Likert scale.',
                    code='analysis_likert_scale_invalid',
                    meta={
                        'evaluator_role': binding.evaluator_role.value,
                        'likert_scale': binding.template.likert_scale.value,
                    },
                )
        return bindings

    def _derive_score_composition(
        self, *, bindings: tuple[EvaluationPeriodTemplate, EvaluationPeriodTemplate]
    ) -> AnalysisScoreComposition:
        has_likert = False
        has_open_ended = False

        for binding in bindings:
            questions = binding.template.questions
            likert_questions = [q for q in questions if q.type is QuestionType.LIKERT]
            open_ended_questions = [q for q in questions if q.type is QuestionType.OPEN_ENDED]
            if not likert_questions:
                raise AnalysisPreflightError(
                    'The template must contain at least one Likert question.',
                    code='analysis_likert_questions_missing',
                    meta={'evaluator_role': binding.evaluator_role.value},
                )
            has_likert = True
            has_open_ended = has_open_ended or bool(open_ended_questions)

        if has_likert and has_open_ended:
            return AnalysisScoreComposition.COMPOSITE
        if has_likert:
            return AnalysisScoreComposition.QUANTITATIVE_ONLY
        return AnalysisScoreComposition.QUALITATIVE_ONLY

    def _normalize_weights(
        self, *, bindings: tuple[EvaluationPeriodTemplate, EvaluationPeriodTemplate]
    ) -> _WeightNormalizationResult:
        original_weights: dict[str, object] = {}
        normalized_weights: dict[str, object] = {}
        weight_normalization_applied = False

        for binding in bindings:
            criteria = sorted(
                binding.template.criteria, key=lambda criterion: criterion.order_index
            )
            if not criteria:
                raise AnalysisPreflightError(
                    'The template must contain at least one weighted criterion.',
                    code='analysis_criteria_missing',
                    meta={'evaluator_role': binding.evaluator_role.value},
                )

            role_key = binding.evaluator_role.value
            ordered_weights = {
                str(criterion.id): float(criterion.weight_pct) for criterion in criteria
            }
            original_weights[role_key] = ordered_weights

            total_weight = sum(
                (Decimal(str(criterion.weight_pct)) for criterion in criteria),
                Decimal('0'),
            )
            if abs(total_weight - Decimal('100')) <= _WEIGHT_EPSILON:
                normalized_weights[role_key] = ordered_weights
                continue

            weight_normalization_applied = True
            normalized_role_weights = {
                str(criterion.id): float(
                    (Decimal(str(criterion.weight_pct)) * Decimal('100') / total_weight).quantize(
                        Decimal('0.0001'), rounding=ROUND_HALF_UP
                    )
                )
                for criterion in criteria
            }
            normalized_weights[role_key] = normalized_role_weights
            logger.info(
                'evaluation_analysis.preflight.weight_normalized',
                extra={
                    'period_id': binding.period_id,
                    'evaluator_role': role_key,
                    'original_total': float(total_weight),
                },
            )

        return _WeightNormalizationResult(
            weight_normalization_applied=weight_normalization_applied,
            original_weights=original_weights or None,
            normalized_weights=normalized_weights or None,
        )

    def _ensure_model_release_is_staged(self) -> None:
        model_root = Path(self.settings.analysis_pipeline_model_root)
        if not model_root.is_absolute():
            model_root = Path(__file__).resolve().parents[3] / model_root
        release_path = model_root / self.settings.analysis_pipeline_model_release_name
        if not release_path.exists():
            raise AnalysisPreflightError(
                'The staged sentiment model release is missing.',
                code='analysis_model_release_missing',
                meta={'release_path': str(release_path)},
            )

        missing_files = [
            filename for filename in _REQUIRED_MODEL_FILES if not (release_path / filename).exists()
        ]
        if missing_files:
            raise AnalysisPreflightError(
                'The staged sentiment model release is incomplete.',
                code='analysis_model_release_incomplete',
                meta={
                    'release_path': str(release_path),
                    'missing_files': missing_files,
                },
            )

        invalid_files = self._collect_invalid_release_files(release_path=release_path)
        if invalid_files:
            raise AnalysisPreflightError(
                'The staged sentiment model release contains invalid or unhydrated files.',
                code='analysis_model_release_invalid',
                meta={
                    'release_path': str(release_path),
                    'invalid_files': invalid_files,
                },
            )

    def _collect_invalid_release_files(self, *, release_path: Path) -> list[dict[str, str]]:
        invalid_files: list[dict[str, str]] = []

        for filename in _REQUIRED_MODEL_FILES:
            file_path = release_path / filename
            if self._is_git_lfs_pointer(file_path):
                invalid_files.append(
                    {
                        'file': filename,
                        'reason': 'git_lfs_pointer',
                    }
                )

        for filename in _JSON_RELEASE_METADATA_FILES:
            file_path = release_path / filename
            if not file_path.exists() or self._is_git_lfs_pointer(file_path):
                continue
            try:
                payload = json.loads(file_path.read_text(encoding='utf-8'))
            except (OSError, UnicodeDecodeError, json.JSONDecodeError):
                invalid_files.append(
                    {
                        'file': filename,
                        'reason': 'invalid_json',
                    }
                )
                continue
            if not isinstance(payload, dict):
                invalid_files.append(
                    {
                        'file': filename,
                        'reason': 'invalid_json_object',
                    }
                )

        for filename in _YAML_RELEASE_METADATA_FILES:
            file_path = release_path / filename
            if not file_path.exists() or self._is_git_lfs_pointer(file_path):
                continue
            try:
                payload = yaml.safe_load(file_path.read_text(encoding='utf-8'))
            except (OSError, UnicodeDecodeError, yaml.YAMLError):
                invalid_files.append(
                    {
                        'file': filename,
                        'reason': 'invalid_yaml',
                    }
                )
                continue
            if not isinstance(payload, dict):
                invalid_files.append(
                    {
                        'file': filename,
                        'reason': 'invalid_yaml_object',
                    }
                )

        return invalid_files

    @staticmethod
    def _is_git_lfs_pointer(path: Path) -> bool:
        try:
            with path.open('rb') as file_handle:
                header = file_handle.read(len(_GIT_LFS_POINTER_PREFIX))
        except OSError:
            return False
        return header.startswith(_GIT_LFS_POINTER_PREFIX)

    def _ensure_keyphrase_runtime_assets_are_available(self) -> None:
        try:
            AnalysisKeyphraseService.validate_runtime_assets(settings=self.settings)
        except AnalysisKeyphraseAssetError as exc:
            raise AnalysisPreflightError(
                'The configured keyphrase runtime assets are not available locally.',
                code='analysis_keyphrase_assets_unavailable',
                meta={
                    'keybert_model_name': self.settings.analysis_pipeline_keybert_model_name,
                    'spacy_model_name': self.settings.analysis_pipeline_spacy_model_name,
                },
            ) from exc


class AnalysisPreflightService(EvaluationAnalysisPreflightService):
    async def load_period(self, *, period_id: int) -> EvaluationPeriod | None:
        return await self._load_period(period_id=period_id)

    async def run_for_period(
        self,
        *,
        period: EvaluationPeriod | None = None,
        period_id: int | None = None,
    ) -> AnalysisPreflightResult:
        resolved_period_id = period_id if period_id is not None else period.id if period else None
        if resolved_period_id is None:
            raise AnalysisPreflightFailure('The analysis period could not be found.')
        try:
            return await super().run_for_period(period_id=resolved_period_id)
        except AnalysisPreflightError as exc:
            raise AnalysisPreflightFailure(str(exc)) from exc


__all__ = [
    'AnalysisPreflightFailure',
    'AnalysisPreflightError',
    'AnalysisPreflightService',
    'AnalysisPreflightResult',
    'EvaluationAnalysisPreflightService',
]
