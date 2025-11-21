from __future__ import annotations

import csv
import io
from dataclasses import dataclass
from html import escape

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font
from openpyxl.utils import get_column_letter
from pydantic import BaseModel

from app.models.evaluations import EvaluationTemplate, QuestionType
from app.services.evaluations.exceptions import TemplateExportError


@dataclass(slots=True)
class ExportResult:
    filename: str
    content_type: str
    payload: bytes


CANONICAL_HEADERS = [
    'criterion_code',
    'criterion_label',
    'weight_pct',
    'question_text',
    'type',
    'is_required',
    'placeholder',
    'order_index',
]

HUMAN_TEMPLATE_HEADERS = [
    'criterion',
    'weight',
    'question',
    'question_type',
    'is_required',
    'placeholder',
    'order_index',
]


class _HumanMetadata(BaseModel):
    evaluator: str
    likert_scale: str


class TemplateExporter:
    def __init__(self) -> None:
        pass

    def export_template(
        self, template: EvaluationTemplate, *, fmt: str, example_layout: bool = False
    ) -> ExportResult:
        """Exports a template in the requested format.

        Normal exports keep canonical headers for automation compatibility. Example downloads
        (used by the import wizard) set `example_layout=True` to emit human-friendly headers and
        XLSX styling without changing the schema of real template exports.
        """
        fmt_normalized = fmt.lower()
        if fmt_normalized == 'csv':
            return self._export_csv(template, example_layout=example_layout)
        if fmt_normalized == 'xlsx':
            return self._export_xlsx(template, example_layout=example_layout)
        if fmt_normalized == 'docx':
            return self._export_docx(template)
        if fmt_normalized == 'pdf':
            return self._export_pdf(template)
        raise ValueError('Unsupported export format.')

    def _build_rows(
        self, template: EvaluationTemplate
    ) -> list[dict[str, str | int | float | bool | None]]:
        criteria_map = {
            criterion.id: criterion
            for criterion in sorted(template.criteria, key=lambda c: c.order_index)
        }
        rows: list[dict[str, str | int | float | bool | None]] = []
        for question in sorted(template.questions, key=lambda q: q.order_index):
            criterion = criteria_map.get(question.criterion_id) if question.criterion_id else None
            rows.append(
                {
                    'criterion_code': criterion.title if criterion else None,
                    'criterion_label': criterion.title if criterion else None,
                    'weight_pct': criterion.weight_pct if criterion else None,
                    'question_text': question.prompt,
                    'type': question.type,
                    'is_required': question.is_required,
                    'placeholder': question.placeholder,
                    'order_index': question.order_index,
                }
            )
        return rows

    def _export_csv(
        self, template: EvaluationTemplate, *, example_layout: bool = False
    ) -> ExportResult:
        rows = self._build_rows(template)
        headers = HUMAN_TEMPLATE_HEADERS if example_layout else CANONICAL_HEADERS
        mapped_rows = [self._format_row(row, example_layout=example_layout) for row in rows]
        buffer = io.StringIO()
        writer = csv.writer(buffer)
        if example_layout:
            writer.writerow(['metadata_key', 'metadata_value'])
            for key, value in self._example_metadata_pairs(template):
                writer.writerow([key, value])
            writer.writerow([])
        writer.writerow(headers)
        for mapped in mapped_rows:
            writer.writerow([mapped.get(header, '') for header in headers])
        payload = buffer.getvalue().encode()
        return ExportResult(
            filename=f'{self._safe_name(template.name)}.csv',
            content_type='text/csv',
            payload=payload,
        )

    def _export_xlsx(
        self, template: EvaluationTemplate, *, example_layout: bool = False
    ) -> ExportResult:
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = 'Template'
        headers = HUMAN_TEMPLATE_HEADERS if example_layout else CANONICAL_HEADERS
        sheet.append(headers)
        rows = self._build_rows(template)
        for row in rows:
            mapped = self._format_row(row, example_layout=example_layout)
            sheet.append([mapped.get(header) for header in headers])
        if example_layout:
            self._apply_example_xlsx_styles(sheet, headers=headers)
            self._append_example_metadata_sheet(workbook, template)
        buffer = io.BytesIO()
        workbook.save(buffer)
        return ExportResult(
            filename=f'{self._safe_name(template.name)}.xlsx',
            content_type=('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
            payload=buffer.getvalue(),
        )

    def _export_docx(self, template: EvaluationTemplate) -> ExportResult:
        try:
            from docx import Document  # type: ignore
            from docx.shared import Pt  # type: ignore
        except ImportError as exc:  # pragma: no cover - dependency missing
            # DOCX export relies on optional system/extra Python dependencies. Raising a
            # TemplateExportError here ensures callers can surface a clear “DOCX unavailable”
            # message and fall back to other formats like CSV/XLSX.
            raise TemplateExportError('DOCX export is unavailable. Contact support.') from exc
        document = Document()
        self._apply_docx_styles(document)
        metadata = self._build_human_metadata(template)
        document.add_heading(template.name, 0)
        document.add_paragraph(f'Intended evaluator: {metadata.evaluator}')
        document.add_paragraph(f'Likert Scale Range/Scale Used: {metadata.likert_scale}')

        likert_sections = self._questions_by_criterion(template)
        for criterion, questions in likert_sections:
            document.add_heading(f'{criterion.title} ({criterion.weight_pct:.2f}%)', level=1)
            for question in questions:
                para = document.add_paragraph(style='List Bullet')
                para.add_run(question.prompt)
                if question.is_required:
                    para.add_run(' (Required)').italic = True
                if para.paragraph_format:
                    para.paragraph_format.line_spacing = 1.5
                    para.paragraph_format.space_before = Pt(0)
                    para.paragraph_format.space_after = Pt(0)

        open_ended = [q for q in template.questions if q.type == QuestionType.OPEN_ENDED]
        if open_ended:
            document.add_heading('Open-ended questions', level=1)
            for question in open_ended:
                para = document.add_paragraph(style='List Bullet')
                para.add_run(question.prompt)
                if question.is_required:
                    para.add_run(' (Required)').italic = True
                if para.paragraph_format:
                    para.paragraph_format.line_spacing = 1.5
                    para.paragraph_format.space_before = Pt(0)
                    para.paragraph_format.space_after = Pt(0)

        buffer = io.BytesIO()
        document.save(buffer)
        return ExportResult(
            filename=f'{self._safe_name(template.name)}.docx',
            content_type='application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            payload=buffer.getvalue(),
        )

    def _export_pdf(self, template: EvaluationTemplate) -> ExportResult:
        try:
            from weasyprint import HTML  # type: ignore
        except ImportError as exc:  # pragma: no cover - dependency missing
            # Similar to DOCX, PDF export depends on optional libraries (WeasyPrint + system
            # packages). Raising TemplateExportError keeps behaviour consistent for callers.
            raise TemplateExportError('PDF export is unavailable. Contact support.') from exc
        html = HTML(string=self._build_pdf_html(template))
        pdf_bytes = html.write_pdf()
        return ExportResult(
            filename=f'{self._safe_name(template.name)}.pdf',
            content_type='application/pdf',
            payload=pdf_bytes,
        )

    def _build_human_metadata(self, template: EvaluationTemplate) -> _HumanMetadata:
        evaluator_raw = getattr(template.intended_evaluator, 'value', template.intended_evaluator)
        evaluator = {
            'student': 'Student',
            'department_head': 'Department Head',
            'shared': 'Shared',
        }.get(str(evaluator_raw), str(evaluator_raw))
        likert_raw = getattr(template.likert_scale, 'value', template.likert_scale)
        likert = {
            '4_point': '4-Point',
            '5_point': '5-Point',
            '7_point': '7-Point',
        }.get(str(likert_raw), str(likert_raw))
        return _HumanMetadata(evaluator=evaluator, likert_scale=likert)

    def _example_metadata_pairs(self, template: EvaluationTemplate) -> list[tuple[str, str]]:
        metadata = self._build_human_metadata(template)
        return [
            ('template_name', template.name),
            ('intended_evaluator', metadata.evaluator),
            ('likert_scale', metadata.likert_scale),
        ]

    def _append_example_metadata_sheet(
        self, workbook: Workbook, template: EvaluationTemplate
    ) -> None:
        sheet = workbook.create_sheet('Metadata')
        sheet.append(['Key', 'Value'])
        for cell in sheet[1]:
            cell.font = Font(name='Segoe UI', size=12, bold=True)
            cell.alignment = Alignment(horizontal='center', vertical='center')
        for key, value in self._example_metadata_pairs(template):
            sheet.append([key, value])
        for row in sheet.iter_rows(min_row=2, max_row=sheet.max_row):
            for cell in row:
                cell.font = Font(name='Segoe UI', size=12)
                cell.alignment = Alignment(horizontal='left', vertical='center')
        for idx in range(1, 3):
            column_letter = get_column_letter(idx)
            column_iter = sheet.iter_cols(
                min_col=idx, max_col=idx, min_row=1, max_row=sheet.max_row, values_only=True
            )
            column_values = [str(value or '') for value in next(column_iter, [])]
            max_length = max((len(value) for value in column_values), default=1)
            width = (max_length * 1.1) + 2
            sheet.column_dimensions[column_letter].width = width
            sheet.column_dimensions[column_letter].bestFit = True
        workbook.active = 0

    def _apply_docx_styles(self, document) -> None:  # pragma: no cover - style only
        from docx.shared import Pt  # type: ignore

        normal = document.styles['Normal']
        normal.font.name = 'Times New Roman'
        normal.font.size = Pt(12)
        if normal.paragraph_format:
            normal.paragraph_format.line_spacing = 1.5
            normal.paragraph_format.space_before = Pt(0)
            normal.paragraph_format.space_after = Pt(0)

        for style_name, size in (('Title', 26), ('Heading 1', 14)):
            if style_name not in document.styles:
                continue
            style = document.styles[style_name]
            style.font.name = 'Times New Roman'
            style.font.size = Pt(size)
            if style.paragraph_format:
                style.paragraph_format.line_spacing = 1.5
                style.paragraph_format.space_before = Pt(0)
                style.paragraph_format.space_after = Pt(0)

    def _format_row(
        self, row: dict[str, str | int | float | bool | None], *, example_layout: bool
    ) -> dict[str, str | int | float | bool | None]:
        if not example_layout:
            return row
        type_value = row.get('type')
        if isinstance(type_value, QuestionType):
            type_value = type_value.value
        weight_value = row.get('weight_pct')
        if weight_value is not None:
            weight_value = float(weight_value)
        return {
            'criterion': row.get('criterion_label') or row.get('criterion_code'),
            'weight': weight_value,
            'question': row.get('question_text'),
            'question_type': type_value,
            'is_required': row.get('is_required'),
            'placeholder': row.get('placeholder'),
            'order_index': row.get('order_index'),
        }

    def _apply_example_xlsx_styles(self, sheet, *, headers: list[str]) -> None:
        header_font = Font(name='Segoe UI', size=12, bold=True)
        body_font = Font(name='Segoe UI', size=12)
        long_text_columns = {'question', 'placeholder'}
        center_columns = {'weight', 'question_type', 'is_required', 'order_index'}
        column_width_bounds = {
            'question': (28, 52),
            'placeholder': (24, 48),
            'criterion': (18, 36),
            'weight': (12, 18),
            'question_type': (18, 28),
            'is_required': (13, 20),
            'order_index': (14, 20),
        }

        for header_cell in sheet[1]:
            header_cell.font = header_font
            header_cell.alignment = Alignment(
                horizontal='center', vertical='center', wrap_text=True
            )

        for row in sheet.iter_rows(min_row=2, max_row=sheet.max_row):
            for idx, cell in enumerate(row):
                column = headers[idx]
                horizontal = 'center' if column in center_columns else 'left'
                cell.font = body_font
                cell.alignment = Alignment(
                    horizontal=horizontal, vertical='center', wrap_text=False
                )

        for idx, header in enumerate(headers, start=1):
            column_letter = get_column_letter(idx)
            column_cells = next(
                sheet.iter_cols(min_col=idx, max_col=idx, min_row=1, max_row=sheet.max_row)
            )
            max_length = max(len(str(header)), 1)
            for cell in column_cells:
                value = '' if cell.value is None else str(cell.value)
                max_length = max(max_length, len(value))
            approx_width = (max_length * 1.1) + 2
            min_width, max_width = column_width_bounds.get(header, (16, 34))
            width = min(max(approx_width, min_width), max_width)
            sheet.column_dimensions[column_letter].width = width
            if header in long_text_columns or header in center_columns or header == 'criterion':
                sheet.column_dimensions[column_letter].bestFit = True

    def _safe_name(self, name: str) -> str:
        sanitized = ''.join(char if char.isalnum() or char in ('-', '_') else '_' for char in name)
        return sanitized or 'template'

    def _questions_by_criterion(self, template: EvaluationTemplate):
        criteria_sorted = sorted(template.criteria, key=lambda c: c.order_index)
        questions_sorted = sorted(template.questions, key=lambda q: q.order_index)
        for criterion in criteria_sorted:
            crit_questions = [q for q in questions_sorted if q.criterion_id == criterion.id]
            yield criterion, crit_questions

    def _build_pdf_html(self, template: EvaluationTemplate) -> str:
        metadata = self._build_human_metadata(template)
        title_text = escape(template.name)
        metadata_evaluator = escape(metadata.evaluator)
        metadata_likert = escape(metadata.likert_scale)
        styles = ''.join(
            (
                '<style>',
                '@page { margin: 1in; }',
                'body { font-family: "Times New Roman", serif; font-size: 12pt; '
                'line-height: 1.5; margin: 0; color: #1f1f1f; }',
                'h1 { font-size: 26pt; margin: 0 0 0.25in 0; color: #2F5597; '
                'border-bottom: 1px solid #2F5597; padding-bottom: 0.05in; }',
                'h2 { font-size: 14pt; margin: 0.2in 0 0.1in 0; color: #2F5597; }',
                'section { margin: 0 0 0.2in 0; }',
                'p { margin: 0 0 0.10in 0; }',
                'ul { margin: 0 0 0.10in 0.25in; padding: 0; }',
                'li { margin: 0.03in 0; }',
                '</style>',
            )
        )
        html_parts = [
            styles,
            f'<h1>{title_text}</h1>',
            (
                '<section class="metadata">'
                '<p>'
                f'Intended evaluator: {metadata_evaluator}<br/>'
                f'Likert Scale Range/Scale Used: {metadata_likert}'
                '</p>'
                '</section>'
            ),
        ]

        for criterion, questions in self._questions_by_criterion(template):
            if not questions:
                continue
            html_parts.append('<section class="criterion">')
            title = escape(criterion.title)
            html_parts.append(f'<h2>{title} ({criterion.weight_pct:.2f}%)</h2>')
            html_parts.append('<ul>')
            for question in questions:
                required = ' <em>(Required)</em>' if question.is_required else ''
                html_parts.append(f'<li>{escape(question.prompt)}{required}</li>')
            html_parts.append('</ul></section>')

        open_ended = [
            question
            for question in sorted(template.questions, key=lambda q: q.order_index)
            if question.type == QuestionType.OPEN_ENDED
        ]
        if open_ended:
            html_parts.append('<section class="open-ended">')
            html_parts.append('<h2>Open-ended questions</h2>')
            html_parts.append('<ul>')
            for question in open_ended:
                required = ' <em>(Required)</em>' if question.is_required else ''
                html_parts.append(f'<li>{escape(question.prompt)}{required}</li>')
            html_parts.append('</ul></section>')

        return ''.join(html_parts)
