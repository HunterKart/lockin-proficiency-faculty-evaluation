from __future__ import annotations

import csv
import io
import json
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
import re

from fastapi import UploadFile
from openpyxl import load_workbook
from pypdf import PdfReader

from app.core.config import Settings
from app.models.evaluations import IntendedEvaluator, LikertScale, QuestionType
from app.schemas.evaluations.templates import (
    TemplateCriterionInput,
    TemplateImportMetadata,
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
    criterion_label: str | None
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


@dataclass(slots=True)
class _ParsedContent:
    rows: list[_ParsedRow]
    warnings: list[str]
    metadata: dict[str, str]


@dataclass(slots=True)
class _MetadataHints:
    template_name: str | None = None
    intended_evaluator: IntendedEvaluator | None = None
    likert_scale: LikertScale | None = None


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
        parsed = self._parse_by_type(raw, ext, normalized_mapping)
        rows = parsed.rows
        warnings = list(parsed.warnings)
        metadata_hints, metadata_warnings = self._normalize_metadata(parsed.metadata)
        warnings.extend(metadata_warnings)
        if not rows:
            raise TemplateImportParseError('No recognizable rows were found in the uploaded file.')
        if len(rows) > self.max_rows:
            raise TemplateImportSizeError(
                f'File has too many rows ({len(rows)}). Maximum allowed is {self.max_rows}.'
            )

        normalized = self._normalize_rows(rows)
        warnings.extend(normalized.warnings)
        criteria_inputs, question_inputs, normalization_warnings = self._to_payload_inputs(
            normalized.rows
        )
        warnings.extend(normalization_warnings)

        name = (
            suggested_name
            or metadata_hints.template_name
            or (Path(file.filename or '').stem or None)
        )

        return TemplateImportPreviewData(
            criteria=criteria_inputs,
            questions=question_inputs,
            warnings=warnings,
            suggested_name=name,
            detected_intended_evaluator=metadata_hints.intended_evaluator,
            detected_likert_scale=metadata_hints.likert_scale,
        )

    async def extract_metadata(self, *, file: UploadFile) -> TemplateImportMetadata:
        raw = await file.read()
        if not raw:
            raise TemplateImportParseError('Uploaded file is empty.')
        ext = Path(file.filename or '').suffix.lower().lstrip('.')
        parsed = self._parse_by_type(raw, ext, {})
        hints, metadata_warnings = self._normalize_metadata(parsed.metadata)
        name = hints.template_name or (Path(file.filename or '').stem or None)
        warnings = metadata_warnings + parsed.warnings
        return TemplateImportMetadata(
            suggested_name=name,
            detected_intended_evaluator=hints.intended_evaluator,
            detected_likert_scale=hints.likert_scale,
            warnings=warnings,
        )

    def _normalize_mapping(self, mapping: dict[str, str]) -> dict[str, str]:
        return {key.lower(): value.lower() for key, value in mapping.items()}

    def _parse_by_type(
        self, raw: bytes, ext: str, column_mapping: dict[str, str]
    ) -> _ParsedContent:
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

    def _parse_csv(self, raw: bytes, column_mapping: dict[str, str]) -> _ParsedContent:
        stream = io.StringIO(raw.decode(errors='ignore'))
        reader = csv.reader(stream)
        metadata: dict[str, str] = {}
        header_row: list[str] | None = None
        data_rows: list[dict[str, str]] = []
        warnings: list[str] = []
        for row in reader:
            if not row or not any(str(cell).strip() for cell in row):
                continue
            normalized_row = [str(cell or '').strip() for cell in row]
            if (
                header_row is None
                and len(normalized_row) >= 2
                and self._looks_like_metadata_header(normalized_row[:2])
            ):
                metadata.update(self._consume_csv_metadata(reader))
                continue
            if header_row is None:
                header_map = self._build_header_map(normalized_row, column_mapping)
                if header_map:
                    header_row = normalized_row
                continue
            row_dict: dict[str, str] = {}
            for idx, header in enumerate(header_row):
                value = normalized_row[idx] if idx < len(normalized_row) else ''
                row_dict[header] = value
            data_rows.append(row_dict)
        if header_row is None:
            warnings.append('CSV file has no recognizable header row.')
            return _ParsedContent(rows=[], warnings=warnings, metadata=metadata)
        rows, row_warnings = self._rows_from_dicts(data_rows, column_mapping)
        warnings.extend(row_warnings)
        return _ParsedContent(rows=rows, warnings=warnings, metadata=metadata)

    def _parse_xlsx(self, raw: bytes, column_mapping: dict[str, str]) -> _ParsedContent:
        workbook = load_workbook(io.BytesIO(raw), data_only=True, read_only=True)
        metadata: dict[str, str] = {}
        warnings: list[str] = []
        parsed_rows: list[_ParsedRow] = []
        data_parsed = False
        for sheet in workbook.worksheets:
            rows_iter = sheet.iter_rows(values_only=True)
            try:
                headers = next(rows_iter)
            except StopIteration:
                continue
            header_values = [str(value or '').strip() for value in headers]
            if len(header_values) >= 2 and self._looks_like_metadata_header(header_values[:2]):
                metadata.update(self._extract_metadata_sheet(sheet))
                continue
            if data_parsed:
                continue
            header_map = self._build_header_map(header_values, column_mapping)
            if not header_map:
                continue
            dict_rows: list[dict[str, str | None]] = []
            for row in rows_iter:
                row_dict: dict[str, str | None] = {}
                for idx, value in enumerate(row):
                    canon_key = header_map.get(idx)
                    if not canon_key:
                        continue
                    row_dict[canon_key] = '' if value is None else str(value)
                dict_rows.append(row_dict)
            rows, row_warnings = self._rows_from_dicts(dict_rows, {})
            if rows:
                parsed_rows.extend(rows)
                warnings.extend(row_warnings)
                data_parsed = True
        if not parsed_rows:
            warnings.append('No recognizable rows were found in the XLSX file.')
        return _ParsedContent(rows=parsed_rows, warnings=warnings, metadata=metadata)

    def _parse_docx(self, raw: bytes) -> _ParsedContent:
        try:
            from docx import Document  # type: ignore
        except ImportError as exc:  # pragma: no cover - dependency missing
            raise TemplateImportParseError(
                'DOCX import is unavailable right now. Contact support.'
            ) from exc

        document = Document(io.BytesIO(raw))
        warnings: list[str] = []
        rows: list[_ParsedRow] = []
        metadata: dict[str, str] = {}
        current_section: str | None = None
        current_label: str | None = None
        current_weight: float | None = None
        orphan_question_detected = False

        for para in document.paragraphs:
            text = (para.text or '').strip()
            if not text:
                continue
            style_name = (para.style.name if para.style else '').lower()
            metadata_pair = self._parse_metadata_line(text)
            if metadata_pair:
                metadata[metadata_pair[0]] = metadata_pair[1]
                continue
            if style_name == 'title' and 'template_name' not in metadata:
                metadata['template_name'] = text
                continue

            heading = self._interpret_heading(text, style_name)
            if heading is not None:
                label, weight, is_open = heading
                if is_open:
                    current_section = 'open'
                    current_label = None
                    current_weight = None
                else:
                    current_section = 'likert'
                    current_label = label or text
                    current_weight = weight
                continue

            if not self._looks_like_question_paragraph(style_name):
                continue

            default_required = current_section != 'open'
            prompt, is_required = self._extract_question_prompt(
                text, default_required=default_required
            )
            if not prompt:
                continue

            if current_section is None:
                orphan_question_detected = True

            section_type = current_section or 'likert'
            rows.append(
                _ParsedRow(
                    criterion_label=current_label if section_type == 'likert' else None,
                    weight_pct=current_weight if section_type == 'likert' else None,
                    question_text=prompt,
                    type='open_ended' if section_type == 'open' else 'likert',
                    is_required=is_required,
                    placeholder=None,
                )
            )

        if not rows:
            warnings.append('No paragraphs with content were found in the DOCX file.')
        if orphan_question_detected:
            warnings.append(
                'Some DOCX questions were not associated with a heading and were grouped under "General".'
            )
        return _ParsedContent(rows=rows, warnings=warnings, metadata=metadata)

    def _parse_pdf(self, raw: bytes) -> _ParsedContent:
        reader = PdfReader(io.BytesIO(raw))
        warnings: list[str] = []
        rows: list[_ParsedRow] = []
        metadata: dict[str, str] = {}
        template_name_recorded = False
        current_section: str | None = None
        current_label: str | None = None
        current_weight: float | None = None
        orphan_question_detected = False
        for page in reader.pages:
            text = page.extract_text() or ''
            for line in text.splitlines():
                cleaned = line.strip()
                if not cleaned:
                    continue
                if cleaned in {'•', '•.'}:
                    continue
                metadata_pair = self._parse_metadata_line(cleaned)
                if metadata_pair:
                    metadata[metadata_pair[0]] = metadata_pair[1]
                    continue
                if not template_name_recorded:
                    metadata['template_name'] = cleaned
                    template_name_recorded = True
                    continue
                heading = self._interpret_heading(cleaned, '')
                if heading is not None:
                    label, weight, is_open = heading
                    if is_open:
                        current_section = 'open'
                        current_label = None
                        current_weight = None
                    else:
                        current_section = 'likert'
                        current_label = label or cleaned
                        current_weight = weight
                    continue
                section_type = current_section or 'likert'
                prompt, is_required = self._extract_question_prompt(
                    cleaned, default_required=section_type != 'open'
                )
                if not prompt:
                    continue
                rows.append(
                    _ParsedRow(
                        criterion_label=current_label if section_type == 'likert' else None,
                        weight_pct=current_weight if section_type == 'likert' else None,
                        question_text=prompt,
                        type='open_ended' if section_type == 'open' else 'likert',
                        is_required=is_required,
                        placeholder=None,
                    )
                )
                if current_section is None:
                    orphan_question_detected = True
        if not rows:
            warnings.append('No readable text was found in the PDF file.')
        if orphan_question_detected:
            warnings.append(
                'Some PDF questions were not associated with a heading and were grouped under "General".'
            )
        return _ParsedContent(rows=rows, warnings=warnings, metadata=metadata)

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

            raw_label = (
                mapped.get('criterion_label') or mapped.get('criterion_code') or ''
            ).strip()
            criterion_label = raw_label or None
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
                    criterion_label=criterion_label,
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
        typed_rows: list[tuple[_ParsedRow, QuestionType]] = []
        for row in rows:
            q_type = self._normalize_question_type(row.type, warnings)
            typed_rows.append((row, q_type))

        criteria_map: dict[str, _CriterionAccumulator] = {}
        likert_without_label = False
        fallback_weight: float | None = None
        for row, q_type in typed_rows:
            label = (row.criterion_label or '').strip()
            if label:
                if label not in criteria_map:
                    criteria_map[label] = _CriterionAccumulator(label=label)
                acc = criteria_map[label]
                if row.weight_pct is not None:
                    if acc.weight_pct is None:
                        acc.weight_pct = row.weight_pct
                        acc.provided_weight = True
                    elif abs(acc.weight_pct - row.weight_pct) > 0.01:
                        warnings.append(
                            f'Multiple weights provided for "{label}". '
                            f'Using the first value {acc.weight_pct:.2f}.'
                        )
                continue
            if q_type == QuestionType.LIKERT:
                likert_without_label = True
                if row.weight_pct is not None and fallback_weight is None:
                    fallback_weight = row.weight_pct

        criteria_list = list(criteria_map.values())
        if not criteria_list:
            general_acc = _CriterionAccumulator(label='General', weight_pct=fallback_weight)
            criteria_map['General'] = general_acc
            criteria_list = [general_acc]
            warnings.append(
                'No criteria names were provided. Created a "General" criterion for ungrouped questions.'
            )
        elif likert_without_label:
            general_acc = criteria_map.get('General')
            if general_acc is None:
                general_acc = _CriterionAccumulator(label='General', weight_pct=fallback_weight)
                criteria_map['General'] = general_acc
                criteria_list.append(general_acc)
            warnings.append(
                'Some questions lacked a criterion name. They were grouped under "General".'
            )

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
        for idx, (row, q_type) in enumerate(typed_rows):
            is_required = True if row.is_required is None else row.is_required
            criterion_id = None
            if q_type == QuestionType.LIKERT:
                label = (row.criterion_label or '').strip()
                criterion_id = criterion_ids.get(label) or criterion_ids.get('General')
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

    def _looks_like_metadata_header(self, header: list[str]) -> bool:
        if len(header) < 2:
            return False
        left = header[0].strip().lower()
        right = header[1].strip().lower()
        return left in {'metadata_key', 'key'} and right in {'metadata_value', 'value'}

    def _consume_csv_metadata(self, reader: csv.reader) -> dict[str, str]:
        metadata: dict[str, str] = {}
        for row in reader:
            if not row or not any(str(cell).strip() for cell in row):
                break
            key = (row[0] or '').strip().lower()
            value = (row[1] or '').strip() if len(row) > 1 else ''
            if key:
                metadata[key] = value
        return metadata

    def _extract_metadata_sheet(self, sheet) -> dict[str, str]:
        metadata: dict[str, str] = {}
        for row in sheet.iter_rows(min_row=2, values_only=True):
            key = str(row[0] or '').strip().lower()
            value = str(row[1] or '').strip() if len(row) > 1 else ''
            if key:
                metadata[key] = value
        return metadata

    def _interpret_heading(
        self, text: str, style_name: str | None
    ) -> tuple[str | None, float | None, bool] | None:
        normalized_text = text.strip()
        if not normalized_text:
            return None
        lower_text = normalized_text.lower()
        if 'open-ended' in lower_text:
            return None, None, True
        style_hint = False
        if style_name:
            lowered_style = style_name.lower()
            style_hint = 'heading' in lowered_style
        weight_hint = bool(re.search(r'\(\s*-?\d+(?:\.\d+)?\s*%?\s*\)\s*$', normalized_text))
        if style_hint or weight_hint:
            label, weight = self._split_heading_parts(normalized_text)
            return label or normalized_text, weight, False
        return None

    def _split_heading_parts(self, text: str) -> tuple[str | None, float | None]:
        match = re.match(r'(?P<label>.+?)\s*\((?P<weight>-?\d+(?:\.\d+)?)\s*%?\)\s*$', text)
        if match:
            label = match.group('label').strip()
            try:
                weight = float(match.group('weight'))
            except ValueError:
                weight = None
            return label, weight
        return text.strip(), None

    def _looks_like_question_paragraph(self, style_name: str | None) -> bool:
        if not style_name:
            return True
        lowered = style_name.lower()
        if lowered in {'normal', 'body text'}:
            return True
        return any(token in lowered for token in {'bullet', 'list', 'number'})

    def _extract_question_prompt(self, text: str, *, default_required: bool) -> tuple[str, bool]:
        cleaned = text.strip()
        if not cleaned:
            return '', default_required
        normalized = cleaned.lower()
        required = default_required
        if '(optional' in normalized:
            cleaned = re.sub(r'\s*\(optional\)', '', cleaned, flags=re.IGNORECASE).strip()
            required = False
        if '(required' in normalized:
            cleaned = re.sub(r'\s*\(required\)', '', cleaned, flags=re.IGNORECASE).strip()
            required = True
        cleaned = ' '.join(cleaned.split())
        return cleaned, required

    def _parse_metadata_line(self, text: str) -> tuple[str, str] | None:
        normalized = text.strip()
        lower = normalized.lower()
        if lower.startswith('intended evaluator'):
            value = normalized.split(':', 1)[1].strip() if ':' in normalized else ''
            return 'intended_evaluator', value
        if lower.startswith('likert scale'):
            value = normalized.split(':', 1)[1].strip() if ':' in normalized else ''
            return 'likert_scale', value
        return None

    def _normalize_metadata(self, metadata: dict[str, str]) -> tuple[_MetadataHints, list[str]]:
        hints = _MetadataHints()
        warnings: list[str] = []
        name = metadata.get('template_name') or metadata.get('name')
        if name:
            hints.template_name = name.strip()
        evaluator_raw = metadata.get('intended_evaluator')
        if evaluator_raw:
            evaluator = self._match_intended_evaluator(evaluator_raw)
            if evaluator:
                hints.intended_evaluator = evaluator
            else:
                warnings.append(
                    f'Unable to interpret intended evaluator "{evaluator_raw}". Please review the details step.'
                )
        likert_raw = metadata.get('likert_scale')
        if likert_raw:
            likert = self._match_likert_scale(likert_raw)
            if likert:
                hints.likert_scale = likert
            else:
                warnings.append(
                    f'Unable to interpret likert scale "{likert_raw}". Please review the details step.'
                )
        return hints, warnings

    def _match_intended_evaluator(self, value: str) -> IntendedEvaluator | None:
        normalized = ' '.join(value.strip().lower().replace('_', ' ').split())
        mapping = {
            'student': IntendedEvaluator.STUDENT,
            'students': IntendedEvaluator.STUDENT,
            'learner': IntendedEvaluator.STUDENT,
            'department head': IntendedEvaluator.DEPARTMENT_HEAD,
            'dept head': IntendedEvaluator.DEPARTMENT_HEAD,
            'chair': IntendedEvaluator.DEPARTMENT_HEAD,
            'shared': IntendedEvaluator.SHARED,
        }
        return mapping.get(normalized)

    def _match_likert_scale(self, value: str) -> LikertScale | None:
        normalized = value.strip().lower().replace('_', ' ')
        digits = ''.join(char for char in normalized if char.isdigit())
        if digits == '4' or 'four' in normalized:
            return LikertScale.FOUR_POINT
        if digits == '5' or 'five' in normalized:
            return LikertScale.FIVE_POINT
        if digits == '7' or 'seven' in normalized:
            return LikertScale.SEVEN_POINT
        return None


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
