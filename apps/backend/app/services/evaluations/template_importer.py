from __future__ import annotations

import asyncio
import csv
import io
import json
import re
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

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
from app.services.evaluations.template_formats import (
    EXPORT_FORMAT_VERSION,
    XLSX_SHEET_CRITERIA,
    XLSX_SHEET_METADATA,
    XLSX_SHEET_QUESTIONS,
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
    'section': 'criterion_label',
    'section name': 'criterion_label',
    'section_name': 'criterion_label',
    'section title': 'criterion_label',
    'section_title': 'criterion_label',
    'weight': 'weight_pct',
    'weights': 'weight_pct',
    'score': 'weight_pct',
    'scores': 'weight_pct',
    'question': 'question_text',
    'questions': 'question_text',
    'questionnaire item': 'question_text',
    'questionnaire_item': 'question_text',
    'questionnaire items': 'question_text',
    'item': 'question_text',
    'question_type': 'type',
    'criterion_title': 'criterion_label',
    'criterion name': 'criterion_label',
    'required': 'is_required',
    'order': 'order_index',
}

OPEN_HEADING_LABELS = {
    'open-ended questions',
    'open ended questions',
    'open-ended question',
    'open ended question',
    'comments',
    'general comments',
    'open comments',
    'remarks',
    'suggestions',
    'additional feedback',
    'other feedback',
}

OPEN_HEADING_CONNECTOR_PATTERN = re.compile(r'(?:\s*(?:/|&|\+)\s*|\band\b|\s+-\s+)')

OPEN_PROMPT_KEYWORDS = {
    'open-ended question',
    'open ended question',
    'open-ended questions',
    'open ended questions',
    'open comments',
    'general comments',
    'comments',
    'comment',
    'remarks',
    'suggestions',
    'additional comments',
    'other comments',
    'additional feedback',
    'other feedback',
}

SHORT_OPEN_PROMPT_WORDS = {'what', 'when', 'where', 'why', 'how', 'who'}


HeadingConfidence = Literal['high', 'medium', 'low']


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
    structural_warnings: list[str]
    metadata: dict[str, str]


@dataclass(slots=True)
class TemplateImportProgress:
    step: str
    percent: int
    message: str | None = None


ProgressCallback = Callable[[TemplateImportProgress], None]


@dataclass(slots=True)
class _ProgressTracker:
    callback: ProgressCallback | None
    last_percent: int = -1

    def update(self, percent: float, *, step: str, message: str | None = None) -> None:
        if not self.callback:
            return
        clamped = max(0, min(100, int(round(percent))))
        if clamped <= self.last_percent:
            return
        self.last_percent = clamped
        self.callback(TemplateImportProgress(step=step, percent=clamped, message=message))


@dataclass(slots=True)
class _ProgressStage:
    tracker: _ProgressTracker
    start: float
    end: float
    step: str
    message: str | None = None

    def update_ratio(self, ratio: float, message: str | None = None) -> None:
        bounded = max(0.0, min(1.0, ratio))
        percent = self.start + (self.end - self.start) * bounded
        self.tracker.update(percent, step=self.step, message=message or self.message)


@dataclass(slots=True)
class _MetadataHints:
    template_name: str | None = None
    intended_evaluator: IntendedEvaluator | None = None
    likert_scale: LikertScale | None = None


METADATA_KEYS = {
    'template_name',
    'name',
    'intended_evaluator',
    'likert_scale',
    'export_format_version',
    'exported_at',
    'export_timestamp',
}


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
        progress_cb: ProgressCallback | None = None,
    ) -> TemplateImportPreviewData:
        raw = await self._read_upload_raw(file)
        return await asyncio.to_thread(
            self._build_preview_from_raw,
            raw=raw,
            filename=file.filename,
            intended_evaluator=intended_evaluator,
            likert_scale=likert_scale,
            column_mapping=column_mapping or {},
            suggested_name=suggested_name,
            progress_cb=progress_cb,
        )

    def _build_preview_from_raw(
        self,
        *,
        raw: bytes,
        filename: str | None,
        intended_evaluator: IntendedEvaluator,
        likert_scale: LikertScale,
        column_mapping: dict[str, str] | None = None,
        suggested_name: str | None = None,
        progress_cb: ProgressCallback | None = None,
    ) -> TemplateImportPreviewData:
        _ = (
            intended_evaluator,
            likert_scale,
        )  # Reserved for future metadata enrichment
        tracker = _ProgressTracker(callback=progress_cb)
        tracker.update(2, step='validate', message='Validating the upload')
        tracker.update(6, step='read', message='Reading the file contents')
        ext = Path(filename or '').suffix.lower().lstrip('.')
        normalized_mapping = self._normalize_mapping(column_mapping or {})
        tracker.update(12, step='detect', message='Detecting the file structure')
        parse_stage = _ProgressStage(
            tracker=tracker,
            start=15,
            end=60,
            step='parse',
            message='Parsing the file contents',
        )
        parsed = self._parse_by_type(raw, ext, normalized_mapping, progress=parse_stage)
        rows = parsed.rows
        warnings = list(parsed.warnings)
        structural_warnings = list(parsed.structural_warnings)
        metadata_hints, metadata_warnings = self._normalize_metadata(parsed.metadata)
        warnings.extend(metadata_warnings)
        if not rows:
            raise TemplateImportParseError('No recognizable rows were found in the uploaded file.')
        if len(rows) > self.max_rows:
            raise TemplateImportSizeError(
                f'File has too many rows ({len(rows)}). Maximum allowed is {self.max_rows}.'
            )

        tracker.update(70, step='normalize', message='Normalizing detected rows')
        normalized = self._normalize_rows(rows)
        warnings.extend(normalized.warnings)
        structural_warnings.extend(normalized.structural_warnings)
        tracker.update(82, step='structure', message='Building the template preview')
        (
            criteria_inputs,
            question_inputs,
            normalization_warnings,
            normalization_structural,
        ) = self._to_payload_inputs(normalized.rows)
        warnings.extend(normalization_warnings)
        structural_warnings.extend(normalization_structural)

        if ext == 'pdf' and not parsed.metadata.get('export_format_version'):
            self._add_warning(
                warnings,
                structural_warnings,
                (
                    'This PDF does not match the current system-generated export format. '
                    'Parsing used best-effort heuristics; review sections and questions carefully.'
                ),
                structural=bool(structural_warnings),
            )

        name = suggested_name or metadata_hints.template_name or (Path(filename or '').stem or None)

        tracker.update(95, step='finalize', message='Finalizing the preview')
        unique_warnings = list(dict.fromkeys(warnings))
        unique_structural_warnings = list(dict.fromkeys(structural_warnings))

        return TemplateImportPreviewData(
            criteria=criteria_inputs,
            questions=question_inputs,
            warnings=unique_warnings,
            structural_warnings=unique_structural_warnings,
            suggested_name=name,
            detected_intended_evaluator=metadata_hints.intended_evaluator,
            detected_likert_scale=metadata_hints.likert_scale,
        )

    async def extract_metadata(self, *, file: UploadFile) -> TemplateImportMetadata:
        raw = await self._read_upload_raw(file)
        return await asyncio.to_thread(
            self._extract_metadata_from_raw,
            raw=raw,
            filename=file.filename,
        )

    def _extract_metadata_from_raw(
        self,
        *,
        raw: bytes,
        filename: str | None,
    ) -> TemplateImportMetadata:
        ext = Path(filename or '').suffix.lower().lstrip('.')
        parsed = self._parse_by_type(raw, ext, {})
        hints, metadata_warnings = self._normalize_metadata(parsed.metadata)
        name = hints.template_name or (Path(filename or '').stem or None)
        warnings = metadata_warnings + parsed.warnings
        return TemplateImportMetadata(
            suggested_name=name,
            detected_intended_evaluator=hints.intended_evaluator,
            detected_likert_scale=hints.likert_scale,
            warnings=warnings,
        )

    async def _read_upload_raw(self, file: UploadFile) -> bytes:
        if hasattr(file, 'file') and isinstance(getattr(file, 'file', None), io.BytesIO):
            raw = file.file.getvalue()
        else:
            raw = await file.read()
        if not raw:
            raise TemplateImportParseError('Uploaded file is empty.')
        if len(raw) > self.max_bytes:
            max_size_mb = self.settings.template_import_max_file_mb
            raise TemplateImportSizeError(
                f'File too large. Maximum allowed size is {max_size_mb} MB.'
            )
        return raw

    def _normalize_mapping(self, mapping: dict[str, str]) -> dict[str, str]:
        return {key.lower(): value.lower() for key, value in mapping.items()}

    def _parse_by_type(
        self,
        raw: bytes,
        ext: str,
        column_mapping: dict[str, str],
        *,
        progress: _ProgressStage | None = None,
    ) -> _ParsedContent:
        if ext in {'csv'}:
            return self._parse_csv(raw, column_mapping, progress=progress)
        if ext in {'xlsx', 'xls'}:
            return self._parse_xlsx(raw, column_mapping, progress=progress)
        if ext == 'docx':
            return self._parse_docx(raw, progress=progress)
        if ext == 'pdf':
            return self._parse_pdf(raw, progress=progress)
        raise TemplateImportUnsupportedType(
            'Unsupported file type. Please upload XLSX, CSV, DOCX, or PDF files.'
        )

    def _parse_csv(
        self,
        raw: bytes,
        column_mapping: dict[str, str],
        *,
        progress: _ProgressStage | None = None,
    ) -> _ParsedContent:
        stream = io.StringIO(raw.decode(errors='ignore'))
        reader = csv.reader(stream)
        total_rows = max(1, raw.count(b'\n'))
        processed = 0
        metadata: dict[str, str] = {}
        header_row: list[str] | None = None
        data_rows: list[dict[str, str]] = []
        warnings: list[str] = []
        structural_warnings: list[str] = []
        for row in reader:
            processed += 1
            if progress:
                progress.update_ratio(processed / total_rows)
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
            if header_row is None and len(normalized_row) >= 2:
                if self._looks_like_metadata_pair(normalized_row):
                    key = normalized_row[0].strip().lower()
                    value = normalized_row[1].strip()
                    if key:
                        metadata[key] = value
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
            self._add_warning(
                warnings,
                structural_warnings,
                'No CSV header row was detected. Add column labels before the data rows.',
                structural=True,
            )
            return _ParsedContent(
                rows=[],
                warnings=warnings,
                structural_warnings=structural_warnings,
                metadata=metadata,
            )
        rows, row_warnings, row_structural_warnings = self._rows_from_dicts(
            data_rows, column_mapping
        )
        warnings.extend(row_warnings)
        structural_warnings.extend(row_structural_warnings)
        return _ParsedContent(
            rows=rows,
            warnings=warnings,
            structural_warnings=structural_warnings,
            metadata=metadata,
        )

    def _parse_xlsx(
        self,
        raw: bytes,
        column_mapping: dict[str, str],
        *,
        progress: _ProgressStage | None = None,
    ) -> _ParsedContent:
        workbook = load_workbook(io.BytesIO(raw), data_only=True, read_only=True)
        if self._looks_like_canonical_workbook(workbook):
            return self._parse_canonical_workbook(workbook, column_mapping)
        metadata: dict[str, str] = {}
        warnings: list[str] = []
        structural_warnings: list[str] = []
        parsed_rows: list[_ParsedRow] = []
        data_parsed = False
        for sheet in workbook.worksheets:
            total_rows = max(1, sheet.max_row or 1)
            processed_rows = 0
            rows_iter = sheet.iter_rows(values_only=True)
            try:
                headers = next(rows_iter)
            except StopIteration:
                continue
            processed_rows += 1
            if progress:
                progress.update_ratio(processed_rows / total_rows)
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
                processed_rows += 1
                if progress:
                    progress.update_ratio(processed_rows / total_rows)
                row_dict: dict[str, str | None] = {}
                for idx, value in enumerate(row):
                    canon_key = header_map.get(idx)
                    if not canon_key:
                        continue
                    row_dict[canon_key] = '' if value is None else str(value)
                dict_rows.append(row_dict)
            rows, row_warnings, row_structural_warnings = self._rows_from_dicts(dict_rows, {})
            if rows:
                parsed_rows.extend(rows)
                warnings.extend(row_warnings)
                structural_warnings.extend(row_structural_warnings)
                data_parsed = True
        if not parsed_rows:
            self._add_warning(
                warnings,
                structural_warnings,
                'No data rows were found in the spreadsheet after the header row.',
                structural=True,
            )
        return _ParsedContent(
            rows=parsed_rows,
            warnings=warnings,
            structural_warnings=structural_warnings,
            metadata=metadata,
        )

    def _parse_docx(
        self,
        raw: bytes,
        *,
        progress: _ProgressStage | None = None,
    ) -> _ParsedContent:
        try:
            from docx import Document  # type: ignore
        except ImportError as exc:  # pragma: no cover - dependency missing
            raise TemplateImportParseError(
                'DOCX import is unavailable right now. Contact support.'
            ) from exc

        document = Document(io.BytesIO(raw))
        total_paragraphs = max(1, len(document.paragraphs))
        processed = 0
        version_subject = (document.core_properties.subject or '').strip()
        warnings: list[str] = []
        structural_warnings: list[str] = []
        rows: list[_ParsedRow] = []
        metadata: dict[str, str] = {}
        name_buffer: list[str] = []
        template_name_candidate: str | None = None
        if version_subject:
            parsed_version = self._extract_version_token(version_subject)
            if parsed_version:
                metadata['export_format_version'] = parsed_version
        current_section: str | None = None
        current_label: str | None = None
        current_weight: float | None = None
        orphan_question_detected = False
        medium_confidence_headings: set[str] = set()
        low_confidence_headings: set[str] = set()

        for para in document.paragraphs:
            processed += 1
            if progress:
                progress.update_ratio(processed / total_paragraphs)
            text = (para.text or '').strip()
            if not text:
                continue
            style_name = (para.style.name if para.style else '').lower()
            if template_name_candidate is None and not metadata.get('template_name'):
                template_name_candidate = text
            metadata_pair = self._parse_metadata_line(text)
            if metadata_pair:
                metadata[metadata_pair[0]] = metadata_pair[1]
                if not metadata.get('template_name'):
                    if name_buffer:
                        metadata['template_name'] = ' '.join(name_buffer)
                        name_buffer.clear()
                    elif template_name_candidate:
                        metadata['template_name'] = template_name_candidate
                continue
            if style_name == 'title' and 'template_name' not in metadata:
                metadata['template_name'] = text
                continue
            allow_plain_heading = bool(metadata.get('template_name')) and current_section != 'open'
            if style_name and any(token in style_name for token in {'list', 'bullet'}):
                allow_plain_heading = False
            heading = self._interpret_heading(
                text,
                style_name,
                allow_plain=allow_plain_heading,
                suppress_open_marker=current_section == 'open',
            )
            if heading is not None:
                if not metadata.get('template_name'):
                    if name_buffer and name_buffer[-1] == text:
                        name_buffer.pop()
                    if name_buffer:
                        metadata['template_name'] = ' '.join(name_buffer)
                        name_buffer.clear()
                    elif template_name_candidate:
                        metadata['template_name'] = template_name_candidate
                label, weight, is_open, confidence = heading
                heading_key = (label or text).strip().lower()
                if confidence == 'low':
                    if heading_key not in low_confidence_headings:
                        self._add_warning(
                            warnings,
                            structural_warnings,
                            (
                                f'DOCX import: Could not confidently detect the heading '
                                f'"{label or text}". Questions under it were grouped under '
                                '"General".'
                            ),
                            structural=True,
                        )
                        low_confidence_headings.add(heading_key)
                    current_section = None
                    current_label = None
                    current_weight = None
                    continue
                if confidence == 'medium' and heading_key not in medium_confidence_headings:
                    self._add_warning(
                        warnings,
                        structural_warnings,
                        (
                            f'DOCX import: Heading "{label or text}" was inferred from formatting. '
                            'Review the questions under this section before continuing.'
                        ),
                    )
                    medium_confidence_headings.add(heading_key)
                if is_open:
                    current_section = 'open'
                    current_label = None
                    current_weight = None
                else:
                    current_section = 'likert'
                    current_label = label or text
                    current_weight = weight
                continue

            if not metadata.get('template_name'):
                name_buffer.append(text)
                if len(name_buffer) >= 2:
                    metadata['template_name'] = ' '.join(name_buffer)
                continue

            if not self._looks_like_question_paragraph(style_name):
                continue

            default_required = current_section != 'open'
            prompt, is_required, status_found = self._extract_question_prompt(
                text, default_required=default_required
            )
            if not prompt:
                continue

            if current_section is None:
                orphan_question_detected = True

            section_type = current_section or 'likert'
            open_prompt_reason = self._classify_open_prompt(
                prompt,
                allow_short=section_type == 'open',
            )
            forced_open = open_prompt_reason == 'keyword' and section_type != 'open'
            if forced_open:
                current_section = 'open'
                current_label = None
                current_weight = None
                section_type = 'open'
            if forced_open and not status_found:
                is_required = False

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
            fallback_rows: list[_ParsedRow] = []
            for para in document.paragraphs:
                text = (para.text or '').strip()
                if not text:
                    continue
                prompt, is_required, status_found = self._extract_question_prompt(
                    text, default_required=True
                )
                if not prompt:
                    continue
                fallback_classification = self._classify_open_prompt(prompt, allow_short=False)
                inferred_type = 'open_ended' if fallback_classification == 'keyword' else 'likert'
                if fallback_classification == 'keyword' and not status_found:
                    is_required = False
                fallback_rows.append(
                    _ParsedRow(
                        criterion_label=None,
                        weight_pct=None,
                        question_text=prompt,
                        type=inferred_type,
                        is_required=is_required,
                        placeholder=None,
                    )
                )
            if fallback_rows:
                rows.extend(fallback_rows)
                self._add_warning(
                    warnings,
                    structural_warnings,
                    (
                        'No headings were detected, so questions were grouped under "General". '
                        'Add headings to retain section structure.'
                    ),
                    structural=True,
                )
            else:
                self._add_warning(
                    warnings,
                    structural_warnings,
                    'No headings or questions were detected in the DOCX document.',
                    structural=True,
                )
        if orphan_question_detected:
            self._add_warning(
                warnings,
                structural_warnings,
                (
                    'Some questions were not under a section heading, so they were grouped '
                    'under "General". Add headings to keep sections organized.'
                ),
                structural=True,
            )
        if not metadata.get('template_name'):
            if name_buffer:
                metadata['template_name'] = ' '.join(name_buffer)
            elif template_name_candidate:
                metadata['template_name'] = template_name_candidate
        merged_rows = self._merge_wrapped_rows(rows)
        return _ParsedContent(
            rows=merged_rows,
            warnings=warnings,
            structural_warnings=structural_warnings,
            metadata=metadata,
        )

    def _looks_like_canonical_workbook(self, workbook) -> bool:
        sheet_names = {sheet.title.strip().lower() for sheet in workbook.worksheets}
        return (
            XLSX_SHEET_CRITERIA.lower() in sheet_names
            and XLSX_SHEET_QUESTIONS.lower() in sheet_names
        )

    def _parse_canonical_workbook(self, workbook, column_mapping: dict[str, str]) -> _ParsedContent:
        metadata: dict[str, str] = {}
        warnings: list[str] = []
        structural_warnings: list[str] = []
        rows: list[_ParsedRow] = []

        criteria_sheet = self._find_sheet(workbook, XLSX_SHEET_CRITERIA)
        criteria_by_code: dict[str, tuple[str, float | None]] = {}
        criteria_by_label: dict[str, tuple[str, float | None]] = {}
        if criteria_sheet is not None:
            criteria_iter = criteria_sheet.iter_rows(values_only=True)
            try:
                criteria_headers = next(criteria_iter)
            except StopIteration:
                criteria_headers = ()
            header_values = [str(value or '').strip() for value in criteria_headers]
            header_map = self._build_header_map(header_values, column_mapping)
            if header_map:
                for row_values in criteria_iter:
                    row_dict: dict[str, str | None] = {}
                    for idx, value in enumerate(row_values):
                        canon_key = header_map.get(idx)
                        if not canon_key:
                            continue
                        row_dict[canon_key] = '' if value is None else str(value)
                    code_raw = (row_dict.get('criterion_code') or '').strip()
                    label_raw = (row_dict.get('criterion_label') or '').strip()
                    weight = self._parse_float(row_dict.get('weight_pct'))
                    label = label_raw or code_raw
                    code = code_raw or None
                    if not label and not code:
                        continue
                    normalized_label = (label or '').strip()
                    if normalized_label:
                        criteria_by_label.setdefault(
                            normalized_label.lower(), (normalized_label, weight)
                        )
                    if code:
                        criteria_by_code.setdefault(
                            code.lower(), (normalized_label or code, weight)
                        )
            else:
                self._add_warning(
                    warnings,
                    structural_warnings,
                    'The Criteria sheet is missing canonical headers.',
                    structural=True,
                )
        else:
            self._add_warning(
                warnings,
                structural_warnings,
                'The workbook is missing the Criteria sheet.',
                structural=True,
            )

        questions_sheet = self._find_sheet(workbook, XLSX_SHEET_QUESTIONS)
        if questions_sheet is not None:
            question_iter = questions_sheet.iter_rows(values_only=True)
            try:
                question_headers = next(question_iter)
            except StopIteration:
                question_headers = ()
            header_values = [str(value or '').strip() for value in question_headers]
            header_map = self._build_header_map(header_values, column_mapping)
            if not header_map:
                self._add_warning(
                    warnings,
                    structural_warnings,
                    'The Questions sheet is missing canonical headers.',
                    structural=True,
                )
            else:
                unknown_criterion_warning_added = False
                skipped_row_warning_added = False
                for row_values in question_iter:
                    row_dict: dict[str, str | None] = {}
                    for idx, value in enumerate(row_values):
                        canon_key = header_map.get(idx)
                        if not canon_key:
                            continue
                        row_dict[canon_key] = '' if value is None else str(value)
                    raw_prompt = (row_dict.get('question_text') or '').strip()
                    if not raw_prompt:
                        if not skipped_row_warning_added:
                            self._add_warning(
                                warnings,
                                structural_warnings,
                                'Skipped one or more rows without a question prompt.',
                            )
                            skipped_row_warning_added = True
                        continue
                    criterion_code = (row_dict.get('criterion_code') or '').strip()
                    criterion_label_raw = (row_dict.get('criterion_label') or '').strip()
                    label: str | None = None
                    weight: float | None = None
                    if criterion_code:
                        match = criteria_by_code.get(criterion_code.lower())
                        if match:
                            label, weight = match
                        elif not unknown_criterion_warning_added:
                            self._add_warning(
                                warnings,
                                structural_warnings,
                                (
                                    'One or more questions referenced an unknown criterion_code. '
                                    'They were grouped under "General".'
                                ),
                                structural=True,
                            )
                            unknown_criterion_warning_added = True
                    if label is None and criterion_label_raw:
                        label = criterion_label_raw
                        match = criteria_by_label.get(criterion_label_raw.lower())
                        if match:
                            label, weight_from_map = match
                            weight = weight or weight_from_map
                    if weight is None:
                        weight = self._parse_float(row_dict.get('weight_pct'))
                    is_required = self._parse_bool(row_dict.get('is_required'), default=True)
                    rows.append(
                        _ParsedRow(
                            criterion_label=label or None,
                            weight_pct=weight,
                            question_text=raw_prompt,
                            type=row_dict.get('type'),
                            is_required=is_required,
                            placeholder=row_dict.get('placeholder') or None,
                        )
                    )
        else:
            self._add_warning(
                warnings,
                structural_warnings,
                'The workbook is missing the Questions sheet.',
                structural=True,
            )

        metadata_sheet = self._find_sheet(workbook, XLSX_SHEET_METADATA)
        if metadata_sheet is not None:
            metadata.update(self._extract_metadata_sheet(metadata_sheet))

        return _ParsedContent(
            rows=rows,
            warnings=warnings,
            structural_warnings=structural_warnings,
            metadata=metadata,
        )

    def _parse_pdf(
        self,
        raw: bytes,
        *,
        progress: _ProgressStage | None = None,
    ) -> _ParsedContent:
        reader = PdfReader(io.BytesIO(raw))
        warnings: list[str] = []
        structural_warnings: list[str] = []
        rows: list[_ParsedRow] = []
        metadata: dict[str, str] = {}
        version_subject = ''
        if reader.metadata:
            subject_value = reader.metadata.get('/Subject') or reader.metadata.get('Subject')
            if subject_value:
                version_subject = str(subject_value)
        if version_subject:
            parsed_version = self._extract_version_token(version_subject)
            if parsed_version:
                metadata['export_format_version'] = parsed_version
        template_name_recorded = False
        template_name_buffer: list[str] = []
        template_name_candidate: str | None = None
        current_section: str | None = None
        current_label: str | None = None
        current_weight: float | None = None
        orphan_question_detected = False
        current_question_parts: list[str] = []
        current_question_required: bool | None = None
        versioned = metadata.get('export_format_version') is not None
        canonical_pdf_layout = False
        header_parsed = False
        medium_confidence_headings: set[str] = set()
        low_confidence_headings: set[str] = set()

        def _mark_canonical_if_current(version_value: str | None) -> None:
            nonlocal canonical_pdf_layout
            if version_value and version_value.strip().lower() == EXPORT_FORMAT_VERSION.lower():
                canonical_pdf_layout = True

        def finalize_template_name() -> None:
            nonlocal template_name_recorded, header_parsed
            if template_name_recorded:
                return
            combined = ' '.join(template_name_buffer).strip()
            if combined:
                metadata['template_name'] = combined
                template_name_buffer.clear()
            elif template_name_candidate:
                metadata['template_name'] = template_name_candidate
            template_name_recorded = bool(metadata.get('template_name'))
            if template_name_recorded:
                header_parsed = True

        def flush_question():
            nonlocal current_question_parts, current_question_required
            nonlocal current_section, current_label, current_weight
            if not current_question_parts:
                return
            prompt_text = ' '.join(current_question_parts).strip()
            if not prompt_text:
                current_question_parts = []
                return
            section_type = current_section or 'likert'
            default_required = (
                current_question_required
                if current_question_required is not None
                else section_type != 'open'
            )
            prompt, inferred_required, status_found = self._extract_question_prompt(
                prompt_text,
                default_required=default_required,
            )
            open_prompt_reason = self._classify_open_prompt(
                prompt,
                allow_short=section_type == 'open',
            )
            forced_open = open_prompt_reason == 'keyword' and section_type != 'open'
            if forced_open:
                current_section = 'open'
                current_label = None
                current_weight = None
                section_type = 'open'
            if forced_open and not status_found:
                inferred_required = False
            rows.append(
                _ParsedRow(
                    criterion_label=current_label if section_type == 'likert' else None,
                    weight_pct=current_weight if section_type == 'likert' else None,
                    question_text=prompt,
                    type='open_ended' if section_type == 'open' else 'likert',
                    is_required=inferred_required,
                    placeholder=None,
                )
            )
            current_question_parts = []
            current_question_required = None

        total_pages = max(1, len(reader.pages))
        processed_pages = 0
        for page in reader.pages:
            processed_pages += 1
            if progress:
                progress.update_ratio(processed_pages / total_pages)
            text = page.extract_text() or ''
            for line in text.splitlines():
                cleaned = line.strip()
                if not cleaned:
                    continue
                if not template_name_recorded and template_name_candidate is None:
                    template_name_candidate = cleaned
                if cleaned in {'•', '•.'}:
                    continue
                metadata_pair = self._parse_metadata_line(cleaned)
                if metadata_pair:
                    metadata[metadata_pair[0]] = metadata_pair[1]
                    if metadata_pair[0] == 'export_format_version':
                        versioned = True
                        _mark_canonical_if_current(metadata_pair[1])
                    finalize_template_name()
                    header_parsed = True
                    continue
                version_token = self._extract_version_token(cleaned)
                if version_token:
                    metadata['export_format_version'] = version_token
                    versioned = True
                    _mark_canonical_if_current(version_token)
                    finalize_template_name()
                    header_parsed = True
                    continue
                allow_plain_heading = (
                    header_parsed or template_name_recorded
                ) and current_section != 'open'
                heading = self._interpret_heading(
                    cleaned,
                    '',
                    allow_plain=allow_plain_heading,
                    suppress_open_marker=current_section == 'open',
                )
                if heading is not None:
                    if not template_name_recorded:
                        finalize_template_name()
                    header_parsed = True
                    label, weight, is_open, confidence = heading
                    heading_key = (label or cleaned).strip().lower()
                    if confidence == 'low':
                        if heading_key not in low_confidence_headings:
                            self._add_warning(
                                warnings,
                                structural_warnings,
                                (
                                    f'PDF import: Could not confidently detect the heading '
                                    f'"{label or cleaned}". Questions under it were grouped '
                                    'under "General".'
                                ),
                                structural=True,
                            )
                            low_confidence_headings.add(heading_key)
                        current_section = None
                        current_label = None
                        current_weight = None
                        continue
                    if confidence == 'medium' and heading_key not in medium_confidence_headings:
                        self._add_warning(
                            warnings,
                            structural_warnings,
                            (
                                f'PDF import: Heading "{label or cleaned}" was inferred from '
                                'formatting. Review the questions under this section before '
                                'continuing.'
                            ),
                        )
                        medium_confidence_headings.add(heading_key)
                    flush_question()
                    if is_open:
                        current_section = 'open'
                        current_label = None
                        current_weight = None
                    else:
                        current_section = 'likert'
                        current_label = label or cleaned
                        current_weight = weight
                    continue
                if not header_parsed:
                    template_name_buffer.append(cleaned)
                    continue
                section_type = current_section or 'likert'
                is_bullet = bool(
                    re.match(
                        r'^(\d+[\.\)]\s+|[A-Za-z][\.\)]\s+|[\u2022\u2023\u25E6\u2043\-\*]\s+)',
                        cleaned,
                    )
                )
                if is_bullet:
                    stripped = self._strip_question_prefix(cleaned)
                    if canonical_pdf_layout:
                        stripped = self._strip_canonical_pdf_number_prefix(stripped)
                    prompt, is_required, status_found = self._extract_question_prompt(
                        stripped, default_required=section_type != 'open'
                    )
                    if not prompt and current_question_parts:
                        if status_found:
                            current_question_required = is_required
                        continue
                    flush_question()
                    if prompt:
                        current_question_parts = [prompt]
                        current_question_required = is_required
                        if status_found:
                            current_question_required = is_required
                    elif current_question_parts and status_found:
                        # A bullet line containing only a status marker (e.g., "(Optional)")
                        # should update the current question's required flag instead of
                        # starting a new question.
                        current_question_required = is_required
                    continue
                if versioned:
                    normalized_line = (
                        self._strip_canonical_pdf_number_prefix(cleaned)
                        if canonical_pdf_layout
                        else cleaned
                    )
                    prompt, is_required, status_found = self._extract_question_prompt(
                        normalized_line,
                        default_required=section_type != 'open',
                    )
                    if prompt:
                        if section_type == 'open':
                            current_question_parts = [prompt]
                            if status_found or current_question_required is None:
                                current_question_required = is_required
                            flush_question()
                            continue
                        current_question_parts.append(prompt)
                        if status_found or current_question_required is None:
                            current_question_required = is_required
                    if self._line_marks_question_end(cleaned) and current_question_parts:
                        if not prompt and status_found:
                            current_question_required = is_required
                        flush_question()
                    continue
                prompt, is_required, status_found = self._extract_question_prompt(
                    cleaned, default_required=section_type != 'open'
                )
                if not prompt:
                    if current_question_parts and status_found:
                        current_question_required = is_required
                    continue
                if current_question_parts:
                    current_question_parts.append(prompt)
                    if status_found or current_question_required is None:
                        current_question_required = is_required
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
        flush_question()
        finalize_template_name()
        effective_versioned = versioned or ('export_format_version' in metadata)
        if effective_versioned and not canonical_pdf_layout:
            _mark_canonical_if_current(metadata.get('export_format_version'))
        merged_rows = self._merge_wrapped_rows(rows)
        if not rows:
            self._add_warning(
                warnings,
                structural_warnings,
                'No readable text was found in the PDF file.',
                structural=True,
            )
        if orphan_question_detected:
            self._add_warning(
                warnings,
                structural_warnings,
                (
                    'Some questions were not under a section heading, so they were grouped '
                    'under "General". Add headings to keep sections organized.'
                ),
                structural=True,
            )
        if not effective_versioned and structural_warnings:
            self._add_warning(
                warnings,
                structural_warnings,
                (
                    'This PDF does not match the current system-generated export format. '
                    'Parsing used best-effort heuristics; review sections and questions carefully.'
                ),
                structural=True,
            )
        return _ParsedContent(
            rows=merged_rows,
            warnings=warnings,
            structural_warnings=structural_warnings,
            metadata=metadata,
        )

    def _find_sheet(self, workbook, title: str):
        target = title.strip().lower()
        for sheet in workbook.worksheets:
            if sheet.title.strip().lower() == target:
                return sheet
        return None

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
    ) -> tuple[list[_ParsedRow], list[str], list[str]]:
        warnings: list[str] = []
        structural_warnings: list[str] = []
        parsed_rows: list[_ParsedRow] = []
        skipped_row_warning_added = False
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
                if not skipped_row_warning_added:
                    self._add_warning(
                        warnings,
                        structural_warnings,
                        'Skipped one or more rows without a question prompt.',
                    )
                    skipped_row_warning_added = True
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
        return parsed_rows, warnings, structural_warnings

    @dataclass(slots=True)
    class _Normalized:
        rows: list[_ParsedRow]
        warnings: list[str]
        structural_warnings: list[str]

    def _normalize_rows(self, rows: list[_ParsedRow]) -> _Normalized:
        warnings: list[str] = []
        structural_warnings: list[str] = []
        normalized: list[_ParsedRow] = []
        for row in rows:
            normalized.append(row)
        if not normalized:
            raise TemplateImportParseError('No recognizable rows were found in the uploaded file.')
        return self._Normalized(
            rows=normalized,
            warnings=warnings,
            structural_warnings=structural_warnings,
        )

    def _to_payload_inputs(
        self, rows: list[_ParsedRow]
    ) -> tuple[list[TemplateCriterionInput], list[TemplateQuestionInput], list[str], list[str]]:
        warnings: list[str] = []
        structural_warnings: list[str] = []
        typed_rows: list[tuple[_ParsedRow, QuestionType]] = []
        for row in rows:
            q_type = self._normalize_question_type(row.type, warnings, structural_warnings)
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
                        self._add_warning(
                            warnings,
                            structural_warnings,
                            (
                                f'Multiple weights were provided for "{label}". '
                                f'Using {acc.weight_pct:.2f}% from the first row.'
                            ),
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
            self._add_warning(
                warnings,
                structural_warnings,
                (
                    'No section titles were found, so all questions were grouped under "General". '
                    'Add headings to keep sections separate.'
                ),
                structural=True,
            )
        elif likert_without_label:
            general_acc = criteria_map.get('General')
            if general_acc is None:
                general_acc = _CriterionAccumulator(label='General', weight_pct=fallback_weight)
                criteria_map['General'] = general_acc
                criteria_list.append(general_acc)
            self._add_warning(
                warnings,
                structural_warnings,
                (
                    'Some questions did not have a section title, so they were grouped under '
                    '"General". Update them if needed.'
                ),
                structural=True,
            )

        general_policy_applied = False
        general_acc = criteria_map.get('General')
        recognized_criteria = [crit for crit in criteria_list if crit is not general_acc]
        recognized_have_weights = (
            general_acc is not None
            and recognized_criteria
            and all(crit.weight_pct is not None for crit in recognized_criteria)
        )
        if general_acc is not None:
            if recognized_have_weights:
                general_policy_applied = True
                recognized_total = sum(float(crit.weight_pct or 0) for crit in recognized_criteria)
                if recognized_total < 100 - 0.01:
                    remainder = round(max(0.0, 100 - recognized_total), 2)
                    general_acc.weight_pct = remainder
                    self._add_warning(
                        warnings,
                        structural_warnings,
                        (
                            'General criterion auto-created to group orphaned questions; assigned '
                            f'weight {remainder:.2f}% based on the remaining budget. Please review.'
                        ),
                        structural=True,
                    )
                elif abs(recognized_total - 100) <= 0.01:
                    general_acc.weight_pct = 0.0
                    self._add_warning(
                        warnings,
                        structural_warnings,
                        (
                            'General criterion added for orphaned questions with 0% weight because '
                            'existing weights already sum to 100%. Please review and adjust if '
                            'needed.'
                        ),
                        structural=True,
                    )
                else:
                    general_acc.weight_pct = 0.0
                    self._add_warning(
                        warnings,
                        structural_warnings,
                        (
                            'Criterion weights from the source sum to more than 100% '
                            f'({recognized_total:.2f}%). A General criterion was added for '
                            'orphaned questions with 0% weight. Please adjust weights manually.'
                        ),
                        structural=True,
                    )
            elif general_acc.weight_pct is None:
                general_acc.weight_pct = fallback_weight

        if not general_policy_applied:
            provided_weights = [c.weight_pct for c in criteria_list if c.weight_pct is not None]
            if not provided_weights or sum(provided_weights) <= 0:
                default_weight = round(100 / len(criteria_list), 2)
                for crit in criteria_list:
                    crit.weight_pct = default_weight
                self._add_warning(
                    warnings,
                    structural_warnings,
                    'Criterion weights were missing, so the importer split 100% evenly.',
                )
            else:
                total = sum(provided_weights)
                if abs(total - 100.0) > 0.01:
                    self._add_warning(
                        warnings,
                        structural_warnings,
                        f'Criterion weights totaled {total:.2f}%, so they were normalized to 100%.',
                    )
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

        return criteria_inputs, questions, warnings, structural_warnings

    def _normalize_question_type(
        self, raw: str | None, warnings: list[str], structural_warnings: list[str]
    ) -> QuestionType:
        if not raw:
            return QuestionType.LIKERT
        value = raw.strip().lower()
        likert_aliases = {
            'likert',
            'scale',
            'rating',
            'score',
            'questiontype.likert',
        }
        open_aliases = {
            'open',
            'open_ended',
            'open-ended',
            'open ended',
            'text',
            'text response',
            'free text',
            'free-text',
            'essay',
            'comment',
            'comments',
            'questiontype.open_ended',
            'questiontype.open-ended',
            'questiontype.open ended',
        }
        if value in likert_aliases:
            return QuestionType.LIKERT
        if value in open_aliases:
            return QuestionType.OPEN_ENDED
        normalized = re.sub(r'[\s\-]+', '_', value)
        if 'likert' in normalized:
            self._add_warning(
                warnings,
                structural_warnings,
                f'question_type "{raw}" auto-healed to "likert".',
            )
            return QuestionType.LIKERT
        if 'open_ended' in normalized or 'openended' in normalized.replace('_', ''):
            self._add_warning(
                warnings,
                structural_warnings,
                f'question_type "{raw}" auto-healed to "open_ended".',
            )
            return QuestionType.OPEN_ENDED
        self._add_warning(
            warnings,
            structural_warnings,
            f'Unknown question type "{raw}". Defaulted to rating scale questions.',
        )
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

    def _looks_like_metadata_pair(self, row: list[str]) -> bool:
        if len(row) < 2:
            return False
        key = row[0].strip().lower()
        return key in METADATA_KEYS

    def _normalize_heading_label(self, text: str) -> str:
        normalized = text.strip().lower().rstrip(':')
        return re.sub(r'\s+', ' ', normalized)

    def _is_open_heading_label(self, text: str) -> bool:
        normalized = self._normalize_heading_label(text)
        if not normalized:
            return False
        normalized = re.sub(r'\([^)]*\)\s*$', '', normalized).strip()
        if not normalized:
            return False
        if normalized in OPEN_HEADING_LABELS:
            return True
        normalized = re.sub(r'[\-–—]+\s*$', '', normalized).strip()
        if normalized in OPEN_HEADING_LABELS:
            return True
        parts = [
            segment.strip()
            for segment in OPEN_HEADING_CONNECTOR_PATTERN.split(normalized)
            if segment.strip()
        ]
        if len(parts) > 1 and all(part in OPEN_HEADING_LABELS for part in parts):
            return True
        return False

    def _classify_open_prompt(
        self, text: str, *, allow_short: bool
    ) -> Literal['keyword', 'short'] | None:
        normalized = text.strip().lower()
        if not normalized:
            return None
        cleaned = re.sub(r'[^a-z0-9\s]', ' ', normalized)
        cleaned = re.sub(r'\s+', ' ', cleaned).strip()
        if not cleaned:
            return None
        for keyword in OPEN_PROMPT_KEYWORDS:
            if cleaned.startswith(keyword):
                return 'keyword'
        if allow_short:
            candidate = cleaned.rstrip('?').strip()
            if candidate in SHORT_OPEN_PROMPT_WORDS:
                return 'short'
        return None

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
        self,
        text: str,
        style_name: str | None,
        *,
        allow_plain: bool = True,
        suppress_open_marker: bool = False,
    ) -> tuple[str | None, float | None, bool, HeadingConfidence] | None:
        normalized_text = text.strip()
        if not normalized_text:
            return None
        lower_text = normalized_text.lower()
        style_hint = False
        list_style = False
        if style_name:
            lowered_style = style_name.lower()
            style_hint = 'heading' in lowered_style
            list_style = any(token in lowered_style for token in {'list', 'bullet'})
        weight_hint = bool(re.search(r'\(\s*-?\d+(?:\.\d+)?\s*%?\s*\)\s*$', normalized_text))
        colon_trimmed = normalized_text.rstrip(':').strip()
        colon_hint = normalized_text.endswith(':') and self._looks_like_plain_heading(colon_trimmed)
        plain_hint = False
        if allow_plain and not list_style:
            plain_hint = self._looks_like_plain_heading(
                colon_trimmed if colon_hint else normalized_text
            )
        open_marker = 'open-ended' in lower_text or 'open ended' in lower_text
        open_heading = False
        label_candidate = colon_trimmed if colon_hint else normalized_text
        if not list_style:
            if self._is_open_heading_label(label_candidate):
                open_heading = True
            elif not suppress_open_marker and (
                open_marker and ('question' in lower_text or style_hint or colon_hint or plain_hint)
            ):
                open_heading = True

        score = 0
        if style_hint:
            score += 2
        if weight_hint:
            score += 1
        if colon_hint:
            score += 1
        if plain_hint:
            score += 2
        if open_heading:
            score += 2
        confidence: HeadingConfidence
        if score >= 4:
            confidence = 'high'
        elif score >= 1:
            confidence = 'medium'
        else:
            confidence = 'low'

        if style_hint or weight_hint or colon_hint or plain_hint or open_heading:
            label_source = colon_trimmed if colon_hint else normalized_text
            label, weight = self._split_heading_parts(label_source)
            return label or label_source, weight, open_heading, confidence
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

    def _extract_question_prompt(
        self, text: str, *, default_required: bool
    ) -> tuple[str, bool, bool]:
        cleaned = text.strip()
        if not cleaned:
            return '', default_required, False
        cleaned = self._strip_question_prefix(cleaned)
        required = default_required
        punctuation_tail = ' .,!?:;-–—…'
        status_found = False

        def _strip_status(keyword: str, *, mark_required: bool) -> bool:
            nonlocal cleaned, required, status_found
            pattern = re.compile(r'\([^)]*\)')
            removed = False
            matches = list(pattern.finditer(cleaned))
            for match in reversed(matches):
                trailing = cleaned[match.end() :]
                if trailing.strip(punctuation_tail):
                    continue
                contents = match.group(0)[1:-1]
                normalized_contents = re.sub(r'[^a-z]', '', contents.lower())
                if keyword not in normalized_contents:
                    continue
                cleaned = cleaned[: match.start()].rstrip()
                required = mark_required
                status_found = True
                removed = True
            return removed

        _strip_status('optional', mark_required=False)
        _strip_status('required', mark_required=True)
        cleaned = ' '.join(cleaned.split())
        return cleaned, required, status_found

    def _line_marks_question_end(self, text: str) -> bool:
        lowered = text.lower()
        if '(required' in lowered or '(optional' in lowered:
            return True
        return False

    def _add_warning(
        self,
        warnings: list[str],
        structural_warnings: list[str],
        message: str,
        *,
        structural: bool = False,
    ) -> None:
        if message not in warnings:
            warnings.append(message)
        if structural and message not in structural_warnings:
            structural_warnings.append(message)

    def _looks_like_plain_heading(self, text: str) -> bool:
        normalized = text.strip()
        if not normalized:
            return False
        lower = normalized.lower()
        if any(token in lower for token in {'?', '.', 'question ', 'likert ', 'rating '}):
            return False
        words = normalized.replace('-', ' ').split()
        if len(words) == 0 or len(words) > 6:
            return False
        capitalized = sum(1 for word in words if word and word[0].isalpha() and word[0].isupper())
        return capitalized >= max(1, len(words) - 1)

    def _strip_question_prefix(self, text: str) -> str:
        cleaned = text
        cleaned = re.sub(r'^[\u2022\u2023\u25E6\u2043\-\*\u2219]+', '', cleaned).strip()
        cleaned = re.sub(r'^(?:\d+|[A-Za-z])[.)]\s+', '', cleaned)
        cleaned = re.sub(r'^\d+\s*[-–]\s+', '', cleaned)
        return cleaned

    def _strip_canonical_pdf_number_prefix(self, text: str) -> str:
        cleaned = text.strip()
        if not cleaned:
            return ''
        tokens = cleaned.split()
        if not tokens:
            return ''
        idx = 0
        removed = False

        def _token_has_letters(token: str) -> bool:
            return any(char.isalpha() for char in token)

        while idx < len(tokens):
            token = tokens[idx]
            if _token_has_letters(token):
                break
            digits_only = re.sub(r'[^0-9]', '', token)
            if not digits_only:
                removed = True
                idx += 1
                continue
            if len(digits_only) <= 2:
                removed = True
                idx += 1
                continue
            break
        if not removed:
            return cleaned
        remainder_tokens = tokens[idx:]
        if not remainder_tokens:
            return ''
        remainder = ' '.join(remainder_tokens).lstrip('.) ')
        if not remainder:
            return ''
        if not any(char.isalpha() for char in remainder):
            return ''
        return remainder

    def _merge_wrapped_rows(self, rows: list[_ParsedRow]) -> list[_ParsedRow]:
        if not rows:
            return rows
        merged: list[_ParsedRow] = []
        idx = 0
        while idx < len(rows):
            current = rows[idx]
            parts = [current.question_text]
            j = idx + 1
            while (
                j < len(rows)
                and rows[j].criterion_label == current.criterion_label
                and rows[j].type == current.type
                and rows[j].question_text
                and (
                    rows[j].question_text[0].islower()
                    or rows[j].question_text[0] in {'(', '[', '{', '"', "'"}
                    or '(optional' in rows[j].question_text.lower()
                    or '(required' in rows[j].question_text.lower()
                )
            ):
                parts.append(rows[j].question_text)
                j += 1
            joined_text = ' '.join(parts)
            prompt, required, _ = self._extract_question_prompt(
                joined_text,
                default_required=current.is_required if current.is_required is not None else True,
            )
            merged.append(
                _ParsedRow(
                    criterion_label=current.criterion_label,
                    weight_pct=current.weight_pct,
                    question_text=prompt,
                    type=current.type,
                    is_required=required,
                    placeholder=current.placeholder,
                )
            )
            idx = j
        return merged

    def _parse_metadata_line(self, text: str) -> tuple[str, str] | None:
        normalized = text.strip()
        normalized_key = normalized.lower().replace('-', ' ').replace('–', ' ')
        if normalized_key.startswith('intended evaluator'):
            value = normalized.split(':', 1)[1].strip() if ':' in normalized else ''
            return 'intended_evaluator', value
        if normalized_key.startswith('likert scale'):
            value = normalized.split(':', 1)[1].strip() if ':' in normalized else ''
            return 'likert_scale', value
        if normalized_key.startswith('export_format_version'):
            value = normalized.split(':', 1)[1].strip() if ':' in normalized else ''
            return 'export_format_version', value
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
                    'Unable to interpret intended evaluator '
                    f'"{evaluator_raw}". Please review the details step.'
                )
        likert_raw = metadata.get('likert_scale')
        if likert_raw:
            likert = self._match_likert_scale(likert_raw)
            if likert:
                hints.likert_scale = likert
            else:
                warnings.append(
                    f'Unable to interpret likert scale "{likert_raw}". '
                    'Please review the details step.'
                )
        version_raw = metadata.get('export_format_version')
        if not (version_raw and str(version_raw).strip()):
            warnings.append(
                'This file does not include an export_format_version marker. '
                'It may come from an older export or external source, so parsing used '
                'best-effort heuristics.',
            )
        return hints, warnings

    def _extract_version_token(self, text: str) -> str | None:
        normalized = text.strip()
        if not normalized:
            return None
        if '=' in normalized:
            left, right = normalized.split('=', 1)
            if left.strip().lower() in {'export_format_version', 'version'}:
                return right.strip()
        # fallback: accept raw version string when subject is only the value
        if normalized.lower().startswith('v'):
            return normalized
        return None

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
