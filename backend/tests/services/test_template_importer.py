from __future__ import annotations

import io

import pytest
from app.core.config import settings
from app.models.evaluations import IntendedEvaluator, LikertScale, QuestionType
from app.services.evaluations.exceptions import TemplateExportError
from app.services.evaluations.template_examples import TemplateExampleFactory
from app.services.evaluations.template_exporter import TemplateExporter
from app.services.evaluations.template_importer import TemplateImporter
from fastapi import UploadFile


@pytest.mark.asyncio
async def test_importer_accepts_human_headers_without_mapping() -> None:
    csv_payload = (
        b'criterion,weights,question,question_type,is_required,placeholder,order_index\n'
        b'Instruction Clarity,40,Explains clearly,likert,TRUE,,0\n'
        b'Engagement,35,Encourages discussion,rating,TRUE,,1\n'
        b',,Share feedback,free text,FALSE,Write your thoughts,2\n'
    )
    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='sample.csv', file=io.BytesIO(csv_payload))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert {c.title for c in preview.criteria} == {'Instruction Clarity', 'Engagement'}
    assert len(preview.questions) == 3
    assert preview.questions[1].type == QuestionType.LIKERT
    assert preview.questions[2].type == QuestionType.OPEN_ENDED


@pytest.mark.asyncio
async def test_importer_accepts_additional_header_synonyms() -> None:
    csv_payload = (
        b'section,score,questionnaire_item\n'
        b'Instruction Clarity,40,Explains clearly\n'
        b'Engagement,60,Encourages participation\n'
    )
    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='synonyms.csv', file=io.BytesIO(csv_payload))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    titles = {c.title for c in preview.criteria}
    assert titles == {'Instruction Clarity', 'Engagement'}
    prompts = {q.prompt for q in preview.questions}
    assert 'Explains clearly' in prompts
    assert 'Encourages participation' in prompts
    assert preview.structural_warnings == []


@pytest.mark.asyncio
async def test_importer_reads_csv_metadata_block() -> None:
    csv_payload = (
        b'metadata_key,metadata_value\n'
        b'template_name,Sample Template\n'
        b'intended_evaluator,Student\n'
        b'likert_scale,5-Point\n'
        b'\n'
        b'criterion,weight,question,question_type,is_required,placeholder,order_index\n'
        b'Instruction Clarity,40,Explains clearly,likert,TRUE,,0\n'
        b'Engagement,35,Encourages discussion,likert,TRUE,,1\n'
    )
    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='example.csv', file=io.BytesIO(csv_payload))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    titles = {c.title for c in preview.criteria}
    assert 'Instruction Clarity' in titles
    assert 'Engagement' in titles
    assert preview.detected_intended_evaluator == IntendedEvaluator.STUDENT
    assert preview.detected_likert_scale == LikertScale.FIVE_POINT


@pytest.mark.asyncio
async def test_importer_skips_docx_metadata_lines(tmp_path) -> None:
    try:
        from docx import Document  # type: ignore
    except ImportError:  # pragma: no cover - dependency missing
        pytest.skip('python-docx dependency is unavailable.')

    doc = Document()
    doc.add_paragraph('Intended evaluator: Student')
    doc.add_paragraph('Likert Scale Range/Scale Used: 5-Point')
    doc.add_paragraph('First real question?')
    doc.add_paragraph('Second question here.')

    buffer = io.BytesIO()
    doc.save(buffer)

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='metadata.docx', file=io.BytesIO(buffer.getvalue()))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    prompts = [q.prompt for q in preview.questions]
    assert 'First real question?' in prompts
    assert 'Second question here.' in prompts
    assert not any('intended evaluator' in prompt.lower() for prompt in prompts)
    assert not any('likert scale' in prompt.lower() for prompt in prompts)
    assert preview.detected_intended_evaluator == IntendedEvaluator.STUDENT
    assert preview.detected_likert_scale == LikertScale.FIVE_POINT


@pytest.mark.asyncio
async def test_importer_parses_xlsx_when_metadata_sheet_is_first() -> None:
    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    example = factory.build_student_example()
    export_result = exporter.export_template(example, fmt='xlsx', example_layout=True)
    from openpyxl import load_workbook

    workbook = load_workbook(io.BytesIO(export_result.payload))
    metadata_sheet = workbook['Metadata']
    template_sheet = workbook['Template']
    workbook._sheets = [metadata_sheet, template_sheet]  # type: ignore[attr-defined]
    workbook.active = 0
    buffer = io.BytesIO()
    workbook.save(buffer)

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='metadata-first.xlsx', file=io.BytesIO(buffer.getvalue()))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert preview.criteria
    assert preview.detected_intended_evaluator == IntendedEvaluator.STUDENT
    assert preview.detected_likert_scale == LikertScale.FIVE_POINT


@pytest.mark.asyncio
async def test_extract_metadata_returns_hints_without_rows() -> None:
    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    example = factory.build_student_example()
    export_result = exporter.export_template(example, fmt='xlsx', example_layout=True)
    upload = UploadFile(
        filename='example.xlsx',
        file=io.BytesIO(export_result.payload),
    )
    upload.file.seek(0)

    importer = TemplateImporter(settings=settings)
    metadata = await importer.extract_metadata(file=upload)

    assert metadata.suggested_name == example.name
    assert metadata.detected_intended_evaluator == IntendedEvaluator.STUDENT
    assert metadata.detected_likert_scale == LikertScale.FIVE_POINT


@pytest.mark.asyncio
async def test_importer_groups_unlabeled_likert_into_general() -> None:
    csv_payload = (
        b'criterion,weight,question,question_type,is_required,placeholder,order_index\n'
        b'Instruction Clarity,40,Explains clearly,likert,TRUE,,0\n'
        b',,Ungrouped question,likert,TRUE,,1\n'
    )
    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='general.csv', file=io.BytesIO(csv_payload))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    titles = {c.title for c in preview.criteria}
    assert 'Instruction Clarity' in titles
    assert 'General' in titles
    assert any('grouped under "General"' in warning for warning in preview.structural_warnings)


@pytest.mark.asyncio
async def test_importer_parses_docx_sections_and_types() -> None:
    try:
        from docx import Document  # type: ignore  # noqa: F401
    except ImportError:  # pragma: no cover - dependency missing
        pytest.skip('python-docx dependency is unavailable.')

    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    example = factory.build_student_example()
    try:
        export_result = exporter.export_template(example, fmt='docx', example_layout=True)
    except TemplateExportError as exc:  # pragma: no cover - dependency missing
        pytest.skip(f'docx export unavailable: {exc}')

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='example.docx', file=io.BytesIO(export_result.payload))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    titles = {c.title for c in preview.criteria}
    assert {'Instruction Clarity', 'Engagement', 'Student Support'} <= titles
    assert 'General' not in titles
    likert_questions = [q for q in preview.questions if q.type == QuestionType.LIKERT]
    open_questions = [q for q in preview.questions if q.type == QuestionType.OPEN_ENDED]
    assert len(likert_questions) == 9
    assert len(open_questions) == 2
    assert all(not question.is_required for question in open_questions)


@pytest.mark.asyncio
async def test_importer_handles_colon_headings_and_numbered_lists() -> None:
    try:
        from docx import Document  # type: ignore
    except ImportError:  # pragma: no cover - dependency missing
        pytest.skip('python-docx dependency is unavailable.')

    doc = Document()
    doc.add_paragraph('Instruction Clarity:')
    doc.add_paragraph('1. Explains objectives clearly.')
    doc.add_paragraph('2) Provides updated slides.')
    doc.add_paragraph('Engagement (35%)')
    doc.add_paragraph('a) Encourages participation.')
    doc.add_paragraph('Open-ended questions:')
    doc.add_paragraph('1) Share detailed feedback.')
    buffer = io.BytesIO()
    doc.save(buffer)

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='colon-headings.docx', file=io.BytesIO(buffer.getvalue()))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    titles = {c.title for c in preview.criteria}
    assert {'Instruction Clarity', 'Engagement'} <= titles
    likert_prompts = [q.prompt for q in preview.questions if q.type == QuestionType.LIKERT]
    assert likert_prompts[0] == 'Explains objectives clearly.'
    assert any(q.type == QuestionType.OPEN_ENDED for q in preview.questions)
    assert preview.structural_warnings == []


@pytest.mark.asyncio
async def test_importer_parses_pdf_sections_and_types() -> None:
    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    example = factory.build_student_example()
    try:
        export_result = exporter.export_template(example, fmt='pdf', example_layout=True)
    except TemplateExportError as exc:  # pragma: no cover - dependency missing
        pytest.skip(f'pdf export unavailable: {exc}')

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='example.pdf', file=io.BytesIO(export_result.payload))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    titles = {c.title for c in preview.criteria}
    assert {'Instruction Clarity', 'Engagement', 'Student Support'} <= titles
    assert 'General' not in titles
    assert preview.detected_intended_evaluator == IntendedEvaluator.STUDENT
    assert preview.detected_likert_scale == LikertScale.FIVE_POINT
    open_questions = [q for q in preview.questions if q.type == QuestionType.OPEN_ENDED]
    assert open_questions, 'Open-ended questions were not detected in PDF import.'


@pytest.mark.asyncio
async def test_docx_without_headings_creates_general_warning() -> None:
    try:
        from docx import Document  # type: ignore
    except ImportError:  # pragma: no cover - dependency missing
        pytest.skip('python-docx dependency is unavailable.')

    doc = Document()
    doc.add_paragraph('First question without heading.')
    doc.add_paragraph('Second question without heading.')
    buffer = io.BytesIO()
    doc.save(buffer)

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='no-headings.docx', file=io.BytesIO(buffer.getvalue()))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    titles = {c.title for c in preview.criteria}
    assert titles == {'General'}
    assert any('grouped under "General"' in warning for warning in preview.structural_warnings)
