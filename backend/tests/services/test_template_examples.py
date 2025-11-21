from __future__ import annotations

import csv
import io

import pytest
from app.core.config import settings
from app.models.evaluations import IntendedEvaluator, LikertScale
from app.services.evaluations.exceptions import TemplateExportError
from app.services.evaluations.template_examples import TemplateExampleFactory
from app.services.evaluations.template_exporter import (
    HUMAN_TEMPLATE_HEADERS,
    TemplateExporter,
)
from app.services.evaluations.template_importer import TemplateImporter
from fastapi import UploadFile
from openpyxl import load_workbook
from pypdf import PdfReader


@pytest.mark.asyncio
@pytest.mark.parametrize('fmt', ['csv', 'xlsx', 'docx', 'pdf'])
async def test_example_template_round_trip(fmt: str) -> None:
    factory = TemplateExampleFactory()
    example = factory.build_student_example()
    exporter = TemplateExporter()
    try:
        export_result = exporter.export_template(example, fmt=fmt, example_layout=True)
    except TemplateExportError as exc:  # pragma: no cover - dependency missing
        pytest.skip(f'{fmt} export dependencies unavailable: {exc}')

    upload = UploadFile(
        filename=f'evaluation-template-example.{fmt}',
        file=io.BytesIO(export_result.payload),
    )
    upload.file.seek(0)

    importer = TemplateImporter(settings=settings)
    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )
    assert preview.criteria, f'No criteria parsed for {fmt}'
    assert preview.questions, f'No questions parsed for {fmt}'
    if fmt in {'csv', 'xlsx'}:
        titles = {criterion.title for criterion in preview.criteria}
        assert 'General' not in titles, f'Unexpected General criterion for {fmt} example import'
        assert preview.detected_intended_evaluator == IntendedEvaluator.STUDENT
        assert preview.detected_likert_scale == LikertScale.FIVE_POINT
    elif fmt in {'docx', 'pdf'}:
        assert preview.detected_intended_evaluator == IntendedEvaluator.STUDENT
        assert preview.detected_likert_scale == LikertScale.FIVE_POINT


def test_example_csv_includes_metadata_and_human_headers() -> None:
    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    example = factory.build_student_example()
    export_result = exporter.export_template(example, fmt='csv', example_layout=True)
    rows = list(csv.reader(io.StringIO(export_result.payload.decode())))
    assert rows[0] == ['metadata_key', 'metadata_value']
    metadata_rows = rows[1:4]
    metadata = {row[0]: row[1] for row in metadata_rows}
    assert metadata['template_name'] == example.name
    assert metadata['intended_evaluator'] == 'Student'
    assert metadata['likert_scale'] == '5-Point'
    header_index = next(i for i, row in enumerate(rows) if row == HUMAN_TEMPLATE_HEADERS)
    assert header_index > 0


def test_example_xlsx_applies_human_styles() -> None:
    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    example = factory.build_student_example()
    export_result = exporter.export_template(example, fmt='xlsx', example_layout=True)
    workbook = load_workbook(io.BytesIO(export_result.payload))
    sheet = workbook.active

    headers = next(sheet.iter_rows(values_only=True))
    assert list(headers) == HUMAN_TEMPLATE_HEADERS

    # Styles: Segoe UI 12pt, centered headers, and column auto-fit for questions.
    assert sheet['A1'].font.name == 'Segoe UI'
    assert sheet['A1'].font.size == 12
    assert sheet['A1'].alignment.horizontal == 'center'

    # Body rows inherit the base font and alignment rules.
    assert sheet['A2'].font.name == 'Segoe UI'
    assert sheet['A2'].font.size == 12
    assert sheet['B2'].alignment.horizontal == 'center'
    assert sheet['C2'].alignment.horizontal == 'left'
    assert sheet['C2'].alignment.wrap_text in (False, None)
    assert sheet['D2'].alignment.horizontal == 'center'

    # Column widths should be widened for readability on first open.
    question_width = sheet.column_dimensions['C'].width
    placeholder_width = sheet.column_dimensions['F'].width
    weight_width = sheet.column_dimensions['B'].width
    assert question_width is not None and 28 <= question_width <= 52
    assert placeholder_width is not None and 24 <= placeholder_width <= 48
    assert weight_width is not None and 12 <= weight_width <= 18
    assert sheet.column_dimensions['C'].bestFit is True

    metadata_sheet = workbook['Metadata']
    metadata_values = {
        row[0]: row[1]
        for row in metadata_sheet.iter_rows(min_row=2, max_col=2, values_only=True)
        if row[0]
    }
    assert metadata_values['template_name'] == example.name
    assert metadata_values['intended_evaluator'] == 'Student'
    assert metadata_values['likert_scale'] == '5-Point'
    assert metadata_sheet.column_dimensions['A'].bestFit is True
    assert metadata_sheet.column_dimensions['B'].bestFit is True


def test_example_docx_has_human_metadata_and_styles() -> None:
    try:
        from docx import Document  # type: ignore
        from docx.shared import Pt  # type: ignore
    except ImportError:  # pragma: no cover - dependency missing
        pytest.skip('python-docx dependency is unavailable.')

    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    example = factory.build_student_example()
    try:
        export_result = exporter.export_template(example, fmt='docx', example_layout=True)
    except TemplateExportError as exc:  # pragma: no cover - dependency missing
        pytest.skip(f'docx export unavailable: {exc}')

    document = Document(io.BytesIO(export_result.payload))
    texts = [para.text for para in document.paragraphs if para.text]
    assert any('Intended evaluator: Student' in text for text in texts)
    assert any('Likert Scale Range/Scale Used: 5-Point' in text for text in texts)

    normal = document.styles['Normal']
    assert normal.font.name == 'Times New Roman'
    assert normal.font.size == Pt(12)
    heading = document.styles['Heading 1']
    assert heading.font.name == 'Times New Roman'
    assert heading.font.size == Pt(14)


def test_example_pdf_contains_human_metadata() -> None:
    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    example = factory.build_student_example()
    try:
        export_result = exporter.export_template(example, fmt='pdf', example_layout=True)
    except TemplateExportError as exc:  # pragma: no cover - dependency missing
        pytest.skip(f'pdf export unavailable: {exc}')

    reader = PdfReader(io.BytesIO(export_result.payload))
    extracted = ''.join(page.extract_text() or '' for page in reader.pages)
    assert 'Intended evaluator: Student' in extracted
    assert 'Likert Scale Range/Scale Used: 5-Point' in extracted


def test_pdf_html_uses_docx_structure_and_spacing() -> None:
    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    example = factory.build_student_example()

    html = exporter._build_pdf_html(example)
    assert '@page { margin: 1in; }' in html
    assert 'ul { margin: 0 0 0.10in 0.25in; padding: 0; }' in html
    assert '#2F5597' in html
    assert '<h1>Evaluation Template Example</h1>' in html

    sequence_markers = [
        'Intended evaluator: Student',
        'Instruction Clarity (40.00%)',
        'Engagement (35.00%)',
        'Student Support (25.00%)',
        'Open-ended questions',
    ]
    last_index = -1
    for marker in sequence_markers:
        index = html.index(marker)
        assert index > last_index
        last_index = index
