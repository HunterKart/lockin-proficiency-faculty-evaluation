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


def test_example_csv_uses_human_headers() -> None:
    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    example = factory.build_student_example()
    export_result = exporter.export_template(example, fmt='csv', example_layout=True)
    rows = list(csv.reader(io.StringIO(export_result.payload.decode())))
    assert rows[0] == HUMAN_TEMPLATE_HEADERS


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
    assert sheet['C2'].alignment.wrap_text is True

    # Column widths should be widened for readability on first open.
    assert sheet.column_dimensions['C'].width is not None
    assert sheet.column_dimensions['C'].width > 20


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
