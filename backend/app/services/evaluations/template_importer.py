from __future__ import annotations

import csv
import io
import json
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path

from fastapi import UploadFile
from openpyxl import load_workbook
from pypdf import PdfReader

from app.core.config import Settings
from app.models.evaluations import IntendedEvaluator, LikertScale, QuestionType
from app.schemas.evaluations.templates import (
    TemplateCriterionInput,
    TemplateImportPreviewData,
    TemplateQuestionInput,
)


class TemplateImportError(Exception):
    """Base error for template imports."""


class TemplateImportSizeError(TemplateImportError):
    """Raised when uploaded files exceed configured limits."""


class TemplateImportParseError(TemplateImportError):
    """Raised when parsing fails or produces no usable data."""


class TemplateImportUnsupportedType(TemplateImportError):
    """Raised when the uploaded file type is not supported."""


CANONICAL_COLUMNS = [
    'criterion_code',
    'criterion_label',
    'weight_pct',
    'question_text',
    'type',
    'is_required',
    'placeholder',
    'order_index',
]

HEADER_SYNONYMS = {
    'criterion': 'criterion_label',
    'criteria': 'criterion_label',
    'criterion_name': 'criterion_label',
    'weight': 'weight_pct',
    'weights': 'weight_pct',
    'question': 'question_text',
    'questions': 'question_text',
    'question_type': 'type',
    'required': 'is_required',
    'order': 'order_index',
}


@dataclass(slots=True)
class _ParsedRow:
    criterion_label: str
    weight_pct: float | None
    question_text: str
    type: str | None
    is_required: bool | None
    placeholder: str | None


@dataclass(slots=True)
class _CriterionAccumulator:
    label: str
    weight_pct: float | None = None
    provided_weight: bool = False


class TemplateImporter:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.max_bytes = settings.template_import_max_file_mb * 1024 * 1024
        self.max_rows = settings.template_import_max_rows

    async def build_preview(
        self,
        *,
        file: UploadFile,
        intended_evaluator: IntendedEvaluator,
        likert_scale: LikertScale,
        column_mapping: dict[str, str] | None = None,
        suggested_name: str | None = None,
    ) -> TemplateImportPreviewData:
        _ = (intended_evaluator, likert_scale)  # Reserved for future metadata enrichment
        raw = await file.read()
        if not raw:
            raise TemplateImportParseError('Uploaded file is empty.')
        if len(raw) > self.max_bytes:
            max_size_mb = self.settings.template_import_max_file_mb
            raise TemplateImportSizeError(
                f'File too large. Maximum allowed size is {max_size_mb} MB.'
            )

        ext = Path(file.filename or '').suffix.lower().lstrip('.')
        normalized_mapping = self._normalize_mapping(column_mapping or {})
        rows, parse_warnings = self._parse_by_type(raw, ext, normalized_mapping)
        if not rows:
            raise TemplateImportParseError('No recognizable rows were found in the uploaded file.')
        if len(rows) > self.max_rows:
            raise TemplateImportSizeError(
                f'File has too many rows ({len(rows)}). Maximum allowed is {self.max_rows}.'
            )

        normalized = self._normalize_rows(rows)
        warnings = parse_warnings + normalized.warnings
        criteria_inputs, question_inputs, normalization_warnings = self._to_payload_inputs(
            normalized.rows
        )
        warnings.extend(normalization_warnings)

        name = suggested_name or (Path(file.filename or '').stem or None)

        return TemplateImportPreviewData(
            criteria=criteria_inputs,
            questions=question_inputs,
            warnings=warnings,
            suggested_name=name,
        )

    def _normalize_mapping(self, mapping: dict[str, str]) -> dict[str, str]:
        return {key.lower(): value.lower() for key, value in mapping.items()}

    def _parse_by_type(
        self, raw: bytes, ext: str, column_mapping: dict[str, str]
    ) -> tuple[list[_ParsedRow], list[str]]:
        if ext in {'csv'}:
            return self._parse_csv(raw, column_mapping)
        if ext in {'xlsx', 'xls'}:
            return self._parse_xlsx(raw, column_mapping)
        if ext == 'docx':
            return self._parse_docx(raw)
        if ext == 'pdf':
            return self._parse_pdf(raw)
        raise TemplateImportUnsupportedType(
            'Unsupported file type. Please upload XLSX, CSV, DOCX, or PDF files.'
        )

    def _parse_csv(
        self, raw: bytes, column_mapping: dict[str, str]
    ) -> tuple[list[_ParsedRow], list[str]]:
        stream = io.StringIO(raw.decode(errors='ignore'))
        reader = csv.DictReader(stream)
        return self._rows_from_dicts(reader, column_mapping)

    def _parse_xlsx(
        self, raw: bytes, column_mapping: dict[str, str]
    ) -> tuple[list[_ParsedRow], list[str]]:
        workbook = load_workbook(io.BytesIO(raw), data_only=True, read_only=True)
        sheet = workbook.active
        rows_iter = sheet.iter_rows(values_only=True)
        try:
            headers = next(rows_iter)
        except StopIteration:
            return [], ['XLSX file has no rows.']
        header_map = self._build_header_map(headers, column_mapping)
        dict_rows: list[dict[str, str | None]] = []
        for row in rows_iter:
            row_dict: dict[str, str | None] = {}
            for idx, value in enumerate(row):
                canon_key = header_map.get(idx)
                if not canon_key:
                    continue
                row_dict[canon_key] = '' if value is None else str(value)
            dict_rows.append(row_dict)
        return self._rows_from_dicts(dict_rows, {})

    def _parse_docx(self, raw: bytes) -> tuple[list[_ParsedRow], list[str]]:
        try:
            from docx import Document  # type: ignore
        except ImportError as exc:  # pragma: no cover - dependency missing
            raise TemplateImportParseError(
                'DOCX import is unavailable right now. Contact support.'
            ) from exc

        document = Document(io.BytesIO(raw))
        warnings: list[str] = []
        questions: list[_ParsedRow] = []
        for para in document.paragraphs:
            text = (para.text or '').strip()
            if not text:
                continue
            if self._should_skip_metadata_line(text):
                continue
            questions.append(
                _ParsedRow(
                    criterion_label='General',
                    weight_pct=100.0,
                    question_text=text,
                    type='likert',
                    is_required=True,
                    placeholder=None,
                )
            )
        if not questions:
            warnings.append('No paragraphs with content were found in the DOCX file.')
        return questions, warnings

    def _parse_pdf(self, raw: bytes) -> tuple[list[_ParsedRow], list[str]]:
        reader = PdfReader(io.BytesIO(raw))
        warnings: list[str] = []
        questions: list[_ParsedRow] = []
        for page in reader.pages:
            text = page.extract_text() or ''
            for line in text.splitlines():
                cleaned = line.strip()
                if not cleaned:
                    continue
                if self._should_skip_metadata_line(cleaned):
                    continue
                questions.append(
                    _ParsedRow(
                        criterion_label='General',
                        weight_pct=100.0,
                        question_text=cleaned,
                        type='likert',
                        is_required=True,
                        placeholder=None,
                    )
                )
        if not questions:
            warnings.append('No readable text was found in the PDF file.')
        return questions, warnings

    def _build_header_map(
        self, headers: Iterable[str | None], column_mapping: dict[str, str]
    ) -> dict[int, str]:
        header_map: dict[int, str] = {}
        for idx, header in enumerate(headers):
            if not header:
                continue
            resolved = self._resolve_header_key(header, column_mapping)
            if resolved:
                header_map[idx] = resolved
        return header_map

    def _rows_from_dicts(
        self, rows: Iterable[dict[str, str | None]], column_mapping: dict[str, str]
    ) -> tuple[list[_ParsedRow], list[str]]:
        warnings: list[str] = []
        parsed_rows: list[_ParsedRow] = []
        for row in rows:
            if not row:
                continue
            mapped: dict[str, str] = {}
            for key, value in row.items():
                resolved = self._resolve_header_key(key, column_mapping)
                if not resolved:
                    continue
                mapped[resolved] = '' if value is None else value

            criterion_label = mapped.get('criterion_label') or mapped.get('criterion_code') or ''
            question_text = (mapped.get('question_text') or '').strip()
            placeholder = mapped.get('placeholder') or None
            weight = self._parse_float(mapped.get('weight_pct'))
            is_required = self._parse_bool(mapped.get('is_required'), default=True)
            q_type = mapped.get('type')

            if not criterion_label and not question_text:
                continue
            if not question_text:
                warnings.append('Skipped a row without question text.')
                continue
            parsed_rows.append(
                _ParsedRow(
                    criterion_label=criterion_label or 'General',
                    weight_pct=weight,
                    question_text=question_text,
                    type=q_type,
                    is_required=is_required,
                    placeholder=placeholder,
                )
            )
        return parsed_rows, warnings

    @dataclass(slots=True)
    class _Normalized:
        rows: list[_ParsedRow]
        warnings: list[str]

    def _normalize_rows(self, rows: list[_ParsedRow]) -> _Normalized:
        warnings: list[str] = []
        normalized: list[_ParsedRow] = []
        for row in rows:
            normalized.append(row)
        if not normalized:
            raise TemplateImportParseError('No recognizable rows were found in the uploaded file.')
        return self._Normalized(rows=normalized, warnings=warnings)

    def _to_payload_inputs(
        self, rows: list[_ParsedRow]
    ) -> tuple[list[TemplateCriterionInput], list[TemplateQuestionInput], list[str]]:
        warnings: list[str] = []
        criteria_map: dict[str, _CriterionAccumulator] = {}
        for row in rows:
            key = row.criterion_label.strip() or 'General'
            if key not in criteria_map:
                criteria_map[key] = _CriterionAccumulator(label=key)
            if row.weight_pct is not None:
                acc = criteria_map[key]
                if acc.weight_pct is None:
                    acc.weight_pct = row.weight_pct
                    acc.provided_weight = True
                elif abs(acc.weight_pct - row.weight_pct) > 0.01:
                    warnings.append(
                        f'Multiple weights provided for "{key}". '
                        f'Using the first value {acc.weight_pct:.2f}.'
                    )

        criteria_list = list(criteria_map.values())
        if not criteria_list:
            raise TemplateImportParseError('No criteria could be inferred from the uploaded file.')

        # Weight normalization
        provided_weights = [c.weight_pct for c in criteria_list if c.weight_pct is not None]
        if not provided_weights or sum(provided_weights) <= 0:
            default_weight = round(100 / len(criteria_list), 2)
            for crit in criteria_list:
                crit.weight_pct = default_weight
            warnings.append('No valid weights found. Distributed weights evenly across criteria.')
        else:
            total = sum(provided_weights)
            if abs(total - 100.0) > 0.01:
                warnings.append(f'Criterion weights normalized from total {total:.2f} to 100%.')
                for crit in criteria_list:
                    if crit.weight_pct is None:
                        crit.weight_pct = round(100 / len(criteria_list), 2)
                    else:
                        crit.weight_pct = round((crit.weight_pct / total) * 100, 2)

        criteria_inputs: list[TemplateCriterionInput] = []
        criterion_ids: dict[str, int] = {}
        for idx, crit in enumerate(criteria_list):
            crit_id = -(idx + 1)
            criterion_ids[crit.label] = crit_id
            criteria_inputs.append(
                TemplateCriterionInput(
                    id=crit_id,
                    title=crit.label,
                    description=None,
                    weight_pct=crit.weight_pct or 0,
                    order_index=idx,
                )
            )

        questions: list[TemplateQuestionInput] = []
        for idx, row in enumerate(rows):
            q_type = self._normalize_question_type(row.type, warnings)
            is_required = True if row.is_required is None else row.is_required
            criterion_id = None
            if q_type == QuestionType.LIKERT:
                criterion_id = criterion_ids.get(row.criterion_label) or criterion_ids.get(
                    'General'
                )
            questions.append(
                TemplateQuestionInput(
                    criterion_id=criterion_id,
                    type=q_type,
                    prompt=row.question_text,
                    placeholder=row.placeholder,
                    is_required=is_required,
                    order_index=idx,
                )
            )

        return criteria_inputs, questions, warnings

    def _normalize_question_type(self, raw: str | None, warnings: list[str]) -> QuestionType:
        if not raw:
            return QuestionType.LIKERT
        value = raw.strip().lower()
        likert_aliases = {'likert', 'scale', 'rating', 'score'}
        open_aliases = {
            'open',
            'open_ended',
            'open-ended',
            'text',
            'text response',
            'free text',
            'free-text',
            'essay',
            'comment',
            'comments',
        }
        if value in likert_aliases:
            return QuestionType.LIKERT
        if value in open_aliases:
            return QuestionType.OPEN_ENDED
        warnings.append(f'Unknown question type "{raw}". Defaulted to likert.')
        return QuestionType.LIKERT

    def _parse_float(self, value: str | None) -> float | None:
        if value is None:
            return None
        try:
            return float(str(value).strip())
        except (TypeError, ValueError):
            return None

    def _parse_bool(self, value: str | None, *, default: bool) -> bool:
        if value is None:
            return default
        normalized = str(value).strip().lower()
        if normalized in {'true', '1', 'yes', 'y'}:
            return True
        if normalized in {'false', '0', 'no', 'n'}:
            return False
        return default

    def _resolve_header_key(self, header: str, column_mapping: dict[str, str]) -> str | None:
        normalized = str(header).strip().lower()
        mapped = column_mapping.get(normalized, normalized)
        if mapped in CANONICAL_COLUMNS:
            return mapped
        synonym = HEADER_SYNONYMS.get(mapped)
        if synonym in CANONICAL_COLUMNS:
            return synonym
        return None

    def _should_skip_metadata_line(self, text: str) -> bool:
        normalized = text.strip().lower()
        prefixes = (
            'intended evaluator:',
            'likert scale range',
            'likert scale range/scale used',
            'likert scale:',
            'likert scale',
        )
        return any(normalized.startswith(prefix) for prefix in prefixes)


def parse_column_mapping(raw_mapping: str | None) -> dict[str, str] | None:
    if not raw_mapping:
        return None
    try:
        loaded = json.loads(raw_mapping)
    except json.JSONDecodeError as exc:  # pragma: no cover - handled at endpoint
        raise ValueError(f'Invalid column_mapping JSON: {exc}') from exc
    if not isinstance(loaded, dict):
        raise ValueError('column_mapping must be a JSON object.')
    return {str(key): str(value) for key, value in loaded.items()}
