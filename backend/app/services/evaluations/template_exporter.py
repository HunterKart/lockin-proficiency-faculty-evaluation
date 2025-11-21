from __future__ import annotations

import csv
import io
from dataclasses import dataclass

from openpyxl import Workbook

from app.models.evaluations import EvaluationTemplate, QuestionType
from app.services.evaluations.exceptions import TemplateExportError


@dataclass(slots=True)
class ExportResult:
    filename: str
    content_type: str
    payload: bytes


class TemplateExporter:
    def __init__(self) -> None:
        pass

    def export_template(self, template: EvaluationTemplate, *, fmt: str) -> ExportResult:
        fmt_normalized = fmt.lower()
        if fmt_normalized == 'csv':
            return self._export_csv(template)
        if fmt_normalized == 'xlsx':
            return self._export_xlsx(template)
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

    def _export_csv(self, template: EvaluationTemplate) -> ExportResult:
        rows = self._build_rows(template)
        headers = [
            'criterion_code',
            'criterion_label',
            'weight_pct',
            'question_text',
            'type',
            'is_required',
            'placeholder',
            'order_index',
        ]
        buffer = io.StringIO()
        writer = csv.DictWriter(buffer, fieldnames=headers)
        writer.writeheader()
        writer.writerows(rows)
        payload = buffer.getvalue().encode()
        return ExportResult(
            filename=f'{self._safe_name(template.name)}.csv',
            content_type='text/csv',
            payload=payload,
        )

    def _export_xlsx(self, template: EvaluationTemplate) -> ExportResult:
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = 'Template'
        sheet.append(
            [
                'criterion_code',
                'criterion_label',
                'weight_pct',
                'question_text',
                'type',
                'is_required',
                'placeholder',
                'order_index',
            ]
        )
        for row in self._build_rows(template):
            sheet.append(
                [
                    row.get('criterion_code'),
                    row.get('criterion_label'),
                    row.get('weight_pct'),
                    row.get('question_text'),
                    row.get('type'),
                    row.get('is_required'),
                    row.get('placeholder'),
                    row.get('order_index'),
                ]
            )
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
        except ImportError as exc:  # pragma: no cover - dependency missing
            # DOCX export relies on optional system/extra Python dependencies. Raising a
            # TemplateExportError here ensures callers can surface a clear “DOCX unavailable”
            # message and fall back to other formats like CSV/XLSX.
            raise TemplateExportError('DOCX export is unavailable. Contact support.') from exc
        document = Document()
        document.add_heading(template.name, 0)
        document.add_paragraph(
            'Intended evaluator: '
            f'{template.intended_evaluator} • '
            f'Likert scale: {template.likert_scale}'
        )

        likert_sections = self._questions_by_criterion(template)
        for criterion, questions in likert_sections:
            document.add_heading(f'{criterion.title} ({criterion.weight_pct:.2f}%)', level=1)
            for question in questions:
                para = document.add_paragraph(style='List Bullet')
                para.add_run(question.prompt)
                if question.is_required:
                    para.add_run(' (Required)').italic = True

        open_ended = [q for q in template.questions if q.type == QuestionType.OPEN_ENDED]
        if open_ended:
            document.add_heading('Open-ended questions', level=1)
            for question in open_ended:
                para = document.add_paragraph(style='List Bullet')
                para.add_run(question.prompt)
                if question.is_required:
                    para.add_run(' (Required)').italic = True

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
        rows = self._build_rows(template)
        html_parts = [
            f'<h1>{self._safe_name(template.name)}</h1>',
            (
                '<p>'
                f'Intended evaluator: {template.intended_evaluator} • '
                f'Likert scale: {template.likert_scale}'
                '</p>'
            ),
        ]
        current_criterion = None
        for row in rows:
            if row['type'] == QuestionType.LIKERT:
                label = row['criterion_label'] or 'General'
                if label != current_criterion:
                    if current_criterion is not None:
                        html_parts.append('</ul>')
                    html_parts.append(f'<h2>{label} ({row.get("weight_pct") or 0:.2f}%)</h2>')
                    html_parts.append('<ul>')
                    current_criterion = label
                html_parts.append(
                    '<li>{text}{required}</li>'.format(
                        text=row['question_text'],
                        required=' <em>(Required)</em>' if row.get('is_required') else '',
                    )
                )
        if current_criterion is not None:
            html_parts.append('</ul>')

        open_ended = [row for row in rows if row['type'] == QuestionType.OPEN_ENDED]
        if open_ended:
            html_parts.append('<h2>Open-ended questions</h2><ul>')
            for row in open_ended:
                html_parts.append(
                    '<li>{text}{required}</li>'.format(
                        text=row['question_text'],
                        required=' <em>(Required)</em>' if row.get('is_required') else '',
                    )
                )
            html_parts.append('</ul>')

        html = HTML(string=''.join(html_parts))
        pdf_bytes = html.write_pdf()
        return ExportResult(
            filename=f'{self._safe_name(template.name)}.pdf',
            content_type='application/pdf',
            payload=pdf_bytes,
        )

    def _safe_name(self, name: str) -> str:
        sanitized = ''.join(char if char.isalnum() or char in ('-', '_') else '_' for char in name)
        return sanitized or 'template'

    def _questions_by_criterion(self, template: EvaluationTemplate):
        criteria_sorted = sorted(template.criteria, key=lambda c: c.order_index)
        questions_sorted = sorted(template.questions, key=lambda q: q.order_index)
        for criterion in criteria_sorted:
            crit_questions = [q for q in questions_sorted if q.criterion_id == criterion.id]
            yield criterion, crit_questions
