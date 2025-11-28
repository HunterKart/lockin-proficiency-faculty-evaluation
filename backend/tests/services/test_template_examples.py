from __future__ import annotations

import csv
import io

import pytest
from app.core.config import settings
from app.models.evaluations import IntendedEvaluator, LikertScale
from app.services.evaluations.exceptions import TemplateExportError
from app.services.evaluations.template_examples import TemplateExampleFactory
from app.services.evaluations.template_exporter import (
    CRITERIA_HEADERS,
    QUESTION_HEADERS,
    TemplateExporter,
)
from app.services.evaluations.template_formats import EXPORT_FORMAT_VERSION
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


def test_example_csv_includes_metadata_and_canonical_headers() -> None:
    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    example = factory.build_student_example()
    export_result = exporter.export_template(example, fmt='csv', example_layout=True)
    rows = list(csv.reader(io.StringIO(export_result.payload.decode())))
    assert rows[0] == ['metadata_key', 'metadata_value']
    metadata: dict[str, str] = {}
    data_start = 1
    for idx, row in enumerate(rows[1:], start=1):
        if not any(cell.strip() for cell in row):
            data_start = idx + 1
            break
        if len(row) >= 2 and row[0]:
            metadata[row[0]] = row[1]

    assert metadata['template_name'] == example.name
    assert metadata['intended_evaluator'] == 'Student'
    assert metadata['likert_scale'] == '5-Point'
    assert metadata['export_format_version']
    assert 'exported_at' in metadata
    assert metadata['exported_at'].endswith('+08:00')
    assert metadata['exported_at_human'].endswith('(Asia/Manila)')
    assert data_start < len(rows)
    assert rows[data_start] == QUESTION_HEADERS


def test_example_xlsx_applies_human_styles() -> None:
    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    example = factory.build_student_example()
    export_result = exporter.export_template(example, fmt='xlsx', example_layout=True)
    workbook = load_workbook(io.BytesIO(export_result.payload))
    questions_sheet = workbook['Questions']

    headers = next(questions_sheet.iter_rows(values_only=True))
    assert list(headers) == QUESTION_HEADERS

    # Styles: Segoe UI 12pt, centered headers, and column sizing for readability.
    assert questions_sheet['A1'].font.name == 'Segoe UI'
    assert questions_sheet['A1'].font.size == 12
    assert questions_sheet['A1'].alignment.horizontal == 'center'

    # Body rows inherit the base font and alignment rules.
    assert questions_sheet['A2'].font.name == 'Segoe UI'
    assert questions_sheet['A2'].font.size == 12
    assert questions_sheet['C2'].alignment.horizontal == 'center'  # weight_pct
    assert questions_sheet['D2'].alignment.horizontal == 'left'  # question_text
    assert questions_sheet['D2'].alignment.wrap_text is True
    assert questions_sheet['G2'].alignment.wrap_text is True
    assert questions_sheet['F2'].alignment.horizontal == 'center'  # is_required

    # Column widths should be widened for readability on first open.
    question_width = questions_sheet.column_dimensions['D'].width
    placeholder_width = questions_sheet.column_dimensions['G'].width
    weight_width = questions_sheet.column_dimensions['C'].width
    assert question_width is not None and 32 <= question_width <= 64
    assert placeholder_width is not None and 26 <= placeholder_width <= 54
    assert weight_width is not None and 12 <= weight_width <= 18
    assert questions_sheet.column_dimensions['D'].bestFit is True

    criteria_sheet = workbook['Criteria']
    criteria_headers = next(criteria_sheet.iter_rows(values_only=True))
    assert list(criteria_headers) == CRITERIA_HEADERS

    metadata_sheet = workbook['Metadata']
    metadata_values = {
        row[0]: row[1]
        for row in metadata_sheet.iter_rows(min_row=2, max_col=2, values_only=True)
        if row[0]
    }
    assert metadata_values['template_name'] == example.name
    assert metadata_values['intended_evaluator'] == 'Student'
    assert metadata_values['likert_scale'] == '5-Point'
    assert metadata_values['export_format_version']
    assert metadata_values['exported_at'].endswith('+08:00')
    assert metadata_values['exported_at_human'].endswith('(Asia/Manila)')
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
    assert document.core_properties.subject == f'export_format_version={EXPORT_FORMAT_VERSION}'

    normal = document.styles['Normal']
    assert normal.font.name == 'Times New Roman'
    assert normal.font.size == Pt(12)
    heading = document.styles['Heading 1']
    assert heading.font.name == 'Times New Roman'
    assert heading.font.size == Pt(14)

    # All question paragraphs (Likert + open-ended) should use numbered lists so
    # the order is explicit when editing the export.
    prompts = {question.prompt for question in example.questions}
    for prompt in prompts:
        paragraph = next((para for para in document.paragraphs if prompt in para.text), None)
        assert paragraph is not None, f'Missing paragraph for prompt: {prompt}'
        style_name = paragraph.style.name if paragraph.style is not None else ''
        assert style_name.startswith('List Number'), f'{prompt} not numbered (style={style_name})'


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
    assert f'export_format_version: {EXPORT_FORMAT_VERSION}' in extracted


def test_pdf_html_uses_docx_structure_and_spacing() -> None:
    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    example = factory.build_student_example()

    html = exporter._build_pdf_html(example)
    assert '@page { margin: 1in; }' in html
    assert 'ol { margin: 0 0 0.10in 0.3in; padding: 0; list-style-type: decimal; }' in html
    assert '#2F5597' in html
    assert '<h1>Evaluation Template Example</h1>' in html
    assert html.count('<ol>') >= 4  # three criteria + open-ended section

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
