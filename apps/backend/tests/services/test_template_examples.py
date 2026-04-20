from __future__ import annotations

import csv
import io
import re
from html import unescape

import pytest
from app.core.config import settings
from app.models.evaluations import IntendedEvaluator, LikertScale, QuestionType
from app.services.evaluations.exceptions import TemplateExportError
from app.services.evaluations.template_examples import (
    ExampleQuestion,
    ExampleTemplate,
    TemplateExampleFactory,
)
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


def _extract_docx_structure(docx_bytes: bytes) -> dict[str, object]:
    try:
        from docx import Document  # type: ignore
    except ImportError:  # pragma: no cover - dependency missing
        pytest.skip('python-docx dependency is unavailable.')

    document = Document(io.BytesIO(docx_bytes))
    title = ''
    sections: list[dict[str, object]] = []
    current_index: int | None = None
    for paragraph in document.paragraphs:
        style = paragraph.style.name if paragraph.style is not None else ''
        text = paragraph.text.strip()
        if not text:
            continue
        style_lower = style.lower()
        if style_lower == 'title':
            title = text
        elif style_lower.startswith('heading'):
            sections.append({'title': text, 'count': 0})
            current_index = len(sections) - 1
        elif style_lower.startswith('list') and current_index is not None:
            sections[current_index]['count'] = int(sections[current_index]['count']) + 1

    return {
        'title': title,
        'sections': [(section['title'], int(section['count'])) for section in sections],
    }


def _extract_pdf_structure(html: str) -> dict[str, object]:
    title_match = re.search(r'<h1>(.*?)</h1>', html)
    assert title_match is not None, 'PDF HTML missing <h1>'
    title = unescape(title_match.group(1).strip())
    sections: list[tuple[str, int]] = []
    section_pattern = re.compile(r'<section class="(criterion|open-ended)">(.*?)</section>', re.S)
    for match in section_pattern.finditer(html):
        body = match.group(2)
        heading_match = re.search(r'<h2>(.*?)</h2>', body)
        assert heading_match is not None, 'Section missing <h2>'
        heading_text = unescape(heading_match.group(1).strip())
        question_count = len(re.findall(r'<li>.*?</li>', body, re.S))
        sections.append((heading_text, question_count))
    return {'title': title, 'sections': sections}


def _build_extended_example(additional_questions: int = 24) -> ExampleTemplate:
    factory = TemplateExampleFactory()
    example = factory.build_student_example()
    next_id = max(question.id for question in example.questions) + 1
    next_order = max(question.order_index for question in example.questions) + 1
    criteria = example.criteria
    for offset in range(additional_questions):
        criterion = criteria[offset % len(criteria)]
        prompt = (
            f'Extended parity prompt {offset + 1}: Describe how the instructor coordinates '
            'multi-week lab sequences, manages overlapping assessments, and keeps stakeholders '
            'aligned when schedules shift unexpectedly across the term.'
        )
        example.questions.append(
            ExampleQuestion(
                id=next_id + offset,
                criterion_id=criterion.id,
                type=QuestionType.LIKERT,
                prompt=prompt,
                placeholder=None,
                is_required=(offset % 2 == 0),
                order_index=next_order + offset,
            )
        )

    extra_id = next_id + additional_questions
    extra_order = next_order + additional_questions
    for idx in range(2):
        example.questions.append(
            ExampleQuestion(
                id=extra_id + idx,
                criterion_id=None,
                type=QuestionType.OPEN_ENDED,
                prompt=(
                    'Share additional context about how this faculty member adapts key activities '
                    f'during peak evaluation periods (extended note {idx + 1}).'
                ),
                placeholder='Provide detailed feedback.',
                is_required=False,
                order_index=extra_order + idx,
            )
        )

    return example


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
        from docx.oxml.ns import qn  # type: ignore
        from docx.shared import Pt, RGBColor  # type: ignore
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

    expected_heading_rgb = RGBColor(0x2F, 0x55, 0x97)

    def _assert_no_theme_fonts(style):
        rfonts = style.font._element.rPr.rFonts  # type: ignore[attr-defined]
        attrs = rfonts.attrib
        for attr in ('w:asciiTheme', 'w:hAnsiTheme', 'w:eastAsiaTheme', 'w:cstheme'):
            assert qn(attr) not in attrs

    normal = document.styles['Normal']
    assert normal.font.name == 'Times New Roman'
    assert normal.font.size == Pt(12)
    assert normal.font.color.rgb == RGBColor(0x1F, 0x1F, 0x1F)
    _assert_no_theme_fonts(normal)

    heading = document.styles['Heading 1']
    assert heading.font.name == 'Times New Roman'
    assert heading.font.size == Pt(14)
    assert heading.font.color.rgb == expected_heading_rgb
    _assert_no_theme_fonts(heading)

    title_style = document.styles['Title']
    assert title_style.font.name == 'Times New Roman'
    assert title_style.font.size == Pt(26)
    assert title_style.font.color.rgb == expected_heading_rgb
    _assert_no_theme_fonts(title_style)

    list_style = document.styles['List Number']
    assert list_style.font.name == 'Times New Roman'
    assert list_style.font.size == Pt(12)
    _assert_no_theme_fonts(list_style)

    heading_format = heading.paragraph_format
    assert heading_format is not None
    assert heading_format.keep_with_next is True
    assert heading_format.space_before.pt == pytest.approx(12)
    assert heading_format.space_after.pt == pytest.approx(4)
    title_format = title_style.paragraph_format
    assert title_format is not None and title_format.keep_with_next is True
    assert title_format.space_after.pt == pytest.approx(6)
    list_format = list_style.paragraph_format
    assert list_format is not None and list_format.keep_together is True

    # All question paragraphs (Likert + open-ended) should use numbered lists so
    # the order is explicit when editing the export.
    prompts = {question.prompt for question in example.questions}
    for prompt in prompts:
        paragraph = next((para for para in document.paragraphs if prompt in para.text), None)
        assert paragraph is not None, f'Missing paragraph for prompt: {prompt}'
        style_name = paragraph.style.name if paragraph.style is not None else ''
        assert style_name.startswith('List Number'), f'{prompt} not numbered (style={style_name})'
        paragraph_format = paragraph.paragraph_format
        assert paragraph_format is not None
        assert paragraph_format.keep_together is True
        assert paragraph_format.line_spacing == pytest.approx(1.5)
        space_before = paragraph_format.space_before.pt if paragraph_format.space_before else 0
        space_after = paragraph_format.space_after.pt if paragraph_format.space_after else 0
        assert space_before == pytest.approx(0)
        assert space_after == pytest.approx(0)

    title_paragraph = next(
        (para for para in document.paragraphs if para.style and para.style.name == 'Title'),
        None,
    )
    assert title_paragraph is not None
    pPr = title_paragraph._p.get_or_add_pPr()  # type: ignore[attr-defined]
    paragraph_border = pPr.find(qn('w:pBdr'))
    assert paragraph_border is not None
    bottom_border = paragraph_border.find(qn('w:bottom'))
    assert bottom_border is not None
    assert bottom_border.get(qn('w:color')) == '2F5597'

    section = document.sections[0]
    assert section.top_margin.inches == pytest.approx(1.0)
    assert section.bottom_margin.inches == pytest.approx(1.0)
    assert section.left_margin.inches == pytest.approx(1.0)
    assert section.right_margin.inches == pytest.approx(1.0)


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
    profile = exporter._style_profile
    assert f'@page {{ margin: {profile.margin_inches}in; }}' in html
    assert 'ol { margin: 0 0 0.10in 0.3in; padding: 0; list-style-type: decimal; }' in html
    heading_hex = f'#{profile.heading_color_hex.upper()}'
    assert heading_hex in html
    assert f'font-family: "{profile.font_family}", serif' in html
    assert f'font-size: {profile.title_size_pt}pt' in html
    assert f'line-height: {profile.line_spacing}' in html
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


def test_docx_pdf_exports_share_section_structure() -> None:
    try:
        exporter = TemplateExporter()
        example = TemplateExampleFactory().build_student_example()
        docx_result = exporter.export_template(example, fmt='docx', example_layout=True)
    except TemplateExportError as exc:  # pragma: no cover - dependency missing
        pytest.skip(f'docx export unavailable: {exc}')
    pdf_html = exporter._build_pdf_html(example)

    docx_structure = _extract_docx_structure(docx_result.payload)
    pdf_structure = _extract_pdf_structure(pdf_html)
    assert docx_structure == pdf_structure


def test_multi_page_docx_pdf_exports_remain_in_sync() -> None:
    try:
        exporter = TemplateExporter()
        example = _build_extended_example()
        docx_result = exporter.export_template(example, fmt='docx', example_layout=True)
    except TemplateExportError as exc:  # pragma: no cover - dependency missing
        pytest.skip(f'docx export unavailable: {exc}')
    pdf_html = exporter._build_pdf_html(example)

    docx_structure = _extract_docx_structure(docx_result.payload)
    pdf_structure = _extract_pdf_structure(pdf_html)
    assert docx_structure == pdf_structure
    total_questions = sum(count for _, count in docx_structure['sections'])
    assert total_questions == len(example.questions)
    assert total_questions >= 25, 'Extended template should represent a multi-page export'
