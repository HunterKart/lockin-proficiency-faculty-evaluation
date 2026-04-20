from __future__ import annotations

import asyncio
import csv
import io
import time
from collections import Counter
from pathlib import Path

import pytest
from app.core.config import settings
from app.models.evaluations import IntendedEvaluator, LikertScale, QuestionType
from app.schemas.evaluations.templates import (
    TemplateCriterionInput,
    TemplateImportPreviewData,
    TemplateQuestionInput,
)
from app.services.evaluations.exceptions import TemplateExportError
from app.services.evaluations.template_examples import (
    ExampleQuestion,
    TemplateExampleFactory,
)
from app.services.evaluations.template_exporter import TemplateExporter
from app.services.evaluations.template_formats import EXPORT_FORMAT_VERSION
from app.services.evaluations.template_importer import TemplateImporter
from fastapi import UploadFile

UCLM_FIXTURE_DIR = (
    Path(__file__).resolve().parents[1] / 'fixtures' / 'evaluations' / 'templates' / 'uclm'
)


async def import_preview_from_csv(rows: list[dict[str, str]]):
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(['metadata_key', 'metadata_value'])
    writer.writerow(['template_name', 'Sample Legacy Template'])
    writer.writerow(['intended_evaluator', 'Student'])
    writer.writerow(['likert_scale', '5-Point'])
    writer.writerow(['export_format_version', 'v2'])
    writer.writerow([])
    writer.writerow(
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
    for index, row in enumerate(rows):
        writer.writerow(
            [
                row.get('criterion_code', ''),
                row.get('criterion_label', ''),
                row.get('weight_pct', ''),
                row['question_text'],
                row.get('type', 'likert'),
                row.get('is_required', 'TRUE'),
                row.get('placeholder', ''),
                row.get('order_index', str(index)),
            ]
        )
    upload = UploadFile(filename='general-policy.csv', file=io.BytesIO(buffer.getvalue().encode()))
    importer = TemplateImporter(settings=settings)
    return await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )


def _has_numeric_prefix(value: str) -> bool:
    stripped = value.strip()
    if not stripped:
        return False
    first = stripped.split()[0]
    return first.rstrip('.)').isdigit()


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
async def test_importer_offloads_blocking_preview_parsing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='sample.csv', file=io.BytesIO(b'header\nvalue\n'))

    def fake_build_preview_from_raw(**_: object) -> TemplateImportPreviewData:
        time.sleep(0.15)
        return TemplateImportPreviewData(
            criteria=[
                TemplateCriterionInput(title='Teaching', weight_pct=100, order_index=0),
            ],
            questions=[
                TemplateQuestionInput(
                    criterion_id=None,
                    type=QuestionType.LIKERT,
                    prompt='Question',
                    is_required=True,
                    order_index=0,
                ),
            ],
            suggested_name='sample',
        )

    monkeypatch.setattr(importer, '_build_preview_from_raw', fake_build_preview_from_raw)

    task = asyncio.create_task(
        importer.build_preview(
            file=upload,
            intended_evaluator=IntendedEvaluator.STUDENT,
            likert_scale=LikertScale.FIVE_POINT,
        )
    )

    await asyncio.sleep(0)
    await asyncio.wait_for(asyncio.sleep(0.01), timeout=0.05)
    preview = await asyncio.wait_for(task, timeout=1)

    assert preview.suggested_name == 'sample'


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
    questions_sheet = workbook['Questions']
    criteria_sheet = workbook['Criteria']
    workbook._sheets = [metadata_sheet, questions_sheet, criteria_sheet]  # type: ignore[attr-defined]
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
async def test_importer_handles_xlsx_with_missing_metadata_and_extra_tabs() -> None:
    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    importer = TemplateImporter(settings=settings)
    example = factory.build_student_example()
    export_result = exporter.export_template(example, fmt='xlsx', example_layout=False)
    from openpyxl import load_workbook

    workbook = load_workbook(io.BytesIO(export_result.payload))
    metadata_sheet = workbook['Metadata']
    workbook.remove(metadata_sheet)
    extra_sheet = workbook.create_sheet('Notes')
    extra_sheet['A1'] = 'Manual edits here.'
    questions_sheet = workbook['Questions']
    criteria_sheet = workbook['Criteria']
    workbook._sheets = [extra_sheet, questions_sheet, criteria_sheet]  # type: ignore[attr-defined]
    workbook.active = 0
    buffer = io.BytesIO()
    workbook.save(buffer)

    upload = UploadFile(filename='shuffled.xlsx', file=io.BytesIO(buffer.getvalue()))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert len(preview.criteria) == len(example.criteria)
    assert len(preview.questions) == len(example.questions)
    assert preview.structural_warnings == []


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
async def test_xlsx_export_round_trip_preserves_types_and_sections() -> None:
    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    importer = TemplateImporter(settings=settings)
    example = factory.build_student_example()
    export_result = exporter.export_template(example, fmt='xlsx', example_layout=False)
    upload = UploadFile(filename='roundtrip.xlsx', file=io.BytesIO(export_result.payload))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    titles = {c.title for c in preview.criteria}
    assert {'Instruction Clarity', 'Engagement', 'Student Support'} <= titles
    assert preview.structural_warnings == []
    types = {question.type for question in preview.questions}
    assert QuestionType.LIKERT in types
    assert QuestionType.OPEN_ENDED in types


@pytest.mark.asyncio
async def test_csv_export_round_trip_preserves_metadata_and_types() -> None:
    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    importer = TemplateImporter(settings=settings)
    example = factory.build_student_example()
    export_result = exporter.export_template(example, fmt='csv', example_layout=False)
    upload = UploadFile(filename='roundtrip.csv', file=io.BytesIO(export_result.payload))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert preview.suggested_name == example.name
    assert preview.detected_intended_evaluator == IntendedEvaluator.STUDENT
    assert preview.detected_likert_scale == LikertScale.FIVE_POINT
    assert preview.structural_warnings == []
    assert {question.type for question in preview.questions} >= {
        QuestionType.LIKERT,
        QuestionType.OPEN_ENDED,
    }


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
    assert preview.structural_warnings == []


@pytest.mark.asyncio
async def test_docx_comments_heading_detects_open_ended_without_question_mark() -> None:
    try:
        from docx import Document  # type: ignore
    except ImportError:  # pragma: no cover - dependency missing
        pytest.skip('python-docx dependency is unavailable.')

    doc = Document()
    doc.add_paragraph('Evaluation Template Example', style='Title')
    doc.add_heading('Instruction Clarity (40%)', level=1)
    rating_para = doc.add_paragraph(style='List Bullet')
    rating_para.add_run('Explains objectives clearly.')
    doc.add_heading('Comments', level=1)
    comment_para = doc.add_paragraph(style='List Bullet')
    comment_para.add_run('Open-ended question sample 1')

    buffer = io.BytesIO()
    doc.save(buffer)

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='comments.docx', file=io.BytesIO(buffer.getvalue()))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    open_prompts = [q.prompt for q in preview.questions if q.type == QuestionType.OPEN_ENDED]
    assert 'Open-ended question sample 1' in open_prompts
    assert preview.structural_warnings == []


@pytest.mark.asyncio
async def test_docx_open_section_detects_single_word_prompt() -> None:
    try:
        from docx import Document  # type: ignore
    except ImportError:  # pragma: no cover - dependency missing
        pytest.skip('python-docx dependency is unavailable.')

    doc = Document()
    doc.add_paragraph('Evaluation Template Example', style='Title')
    doc.add_heading('Instruction Clarity (40%)', level=1)
    rating_para = doc.add_paragraph(style='List Bullet')
    rating_para.add_run('Explains objectives clearly.')
    doc.add_heading('Open-ended questions', level=1)
    open_para = doc.add_paragraph(style='List Bullet')
    open_para.add_run('What')

    buffer = io.BytesIO()
    doc.save(buffer)

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='open-single.docx', file=io.BytesIO(buffer.getvalue()))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    open_questions = [q for q in preview.questions if q.type == QuestionType.OPEN_ENDED]
    assert open_questions
    assert any(question.prompt == 'What' for question in open_questions)
    assert all(not question.is_required for question in open_questions)


@pytest.mark.asyncio
async def test_docx_style_light_heading_emits_medium_confidence_warning() -> None:
    try:
        from docx import Document  # type: ignore
    except ImportError:  # pragma: no cover - dependency missing
        pytest.skip('python-docx dependency is unavailable.')

    doc = Document()
    doc.add_paragraph('Evaluation Template Example', style='Title')
    doc.add_paragraph('INSTRUCTION CLARITY')
    rating_para = doc.add_paragraph(style='List Bullet')
    rating_para.add_run('Explains objectives clearly.')
    doc.add_paragraph('COMMENTS')
    comment_para = doc.add_paragraph(style='List Bullet')
    comment_para.add_run('Open-ended question sample 1')

    buffer = io.BytesIO()
    doc.save(buffer)

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='style-light.docx', file=io.BytesIO(buffer.getvalue()))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert any('Heading "INSTRUCTION CLARITY"' in warning for warning in preview.warnings)
    assert preview.structural_warnings == []
    assert any(criterion.title == 'INSTRUCTION CLARITY' for criterion in preview.criteria)


@pytest.mark.asyncio
async def test_docx_low_confidence_heading_routes_questions_to_general() -> None:
    try:
        from docx import Document  # type: ignore
    except ImportError:  # pragma: no cover - dependency missing
        pytest.skip('python-docx dependency is unavailable.')

    doc = Document()
    doc.add_paragraph('Evaluation Template Example', style='Title')
    doc.add_paragraph('notes on teaching')
    rating_para = doc.add_paragraph(style='List Bullet')
    rating_para.add_run('Explains objectives clearly.')

    buffer = io.BytesIO()
    doc.save(buffer)

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='low-confidence.docx', file=io.BytesIO(buffer.getvalue()))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert any(
        'Some questions were not under a section heading' in warning
        for warning in preview.structural_warnings
    )
    titles = {criterion.title for criterion in preview.criteria}
    assert 'General' in titles


@pytest.mark.asyncio
async def test_importer_accepts_bulleted_lists_even_with_numbered_exports() -> None:
    try:
        from docx import Document  # type: ignore
    except ImportError:  # pragma: no cover - dependency missing
        pytest.skip('python-docx dependency is unavailable.')

    doc = Document()
    doc.add_heading('Instruction Clarity (40%)', level=1)
    clarity_prompts = [
        'Explains course objectives clearly.',
        'Provides organized slides.',
        'Connects lessons to real examples.',
    ]
    for prompt in clarity_prompts:
        para = doc.add_paragraph(style='List Bullet')
        para.add_run(prompt)
        para.add_run(' (Required)').italic = True

    doc.add_heading('Engagement (35%)', level=1)
    engagement_prompts = [
        'Encourages class participation.',
        'Uses activities that keep me focused.',
        'Shares timely announcements.',
    ]
    for prompt in engagement_prompts:
        para = doc.add_paragraph(style='List Bullet')
        para.add_run(prompt)
        para.add_run(' (Required)').italic = True

    doc.add_heading('Open-ended questions', level=1)
    para = doc.add_paragraph(style='List Bullet')
    para.add_run('What helped you learn the most?')
    para.add_run(' (Optional)').italic = True

    buffer = io.BytesIO()
    doc.save(buffer)

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='bulleted-example.docx', file=io.BytesIO(buffer.getvalue()))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    titles = {c.title for c in preview.criteria}
    assert {'Instruction Clarity', 'Engagement'} <= titles
    likert_questions = [q for q in preview.questions if q.type == QuestionType.LIKERT]
    assert len(likert_questions) == len(clarity_prompts) + len(engagement_prompts)
    assert any(q.type == QuestionType.OPEN_ENDED for q in preview.questions)
    assert preview.structural_warnings == []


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


def test_extract_question_prompt_handles_status_markers() -> None:
    importer = TemplateImporter(settings=settings)

    prompt, required, status_found = importer._extract_question_prompt(  # type: ignore[attr-defined]
        'Share progress summary (Optional for pilot cohorts only).',
        default_required=True,
    )
    assert prompt == 'Share progress summary'
    assert required is False
    assert status_found is True

    prompt, required, status_found = importer._extract_question_prompt(  # type: ignore[attr-defined]
        'Submit consolidated report (Required by policy).',
        default_required=False,
    )
    assert prompt == 'Submit consolidated report'
    assert required is True
    assert status_found is True

    prompt, required, status_found = importer._extract_question_prompt(  # type: ignore[attr-defined]
        'Document optional activities (Refer to Appendix A).',
        default_required=True,
    )
    assert prompt == 'Document optional activities (Refer to Appendix A).'
    assert status_found is False


@pytest.mark.asyncio
async def test_weight_normalization_warning_is_non_structural() -> None:
    csv_payload = (
        b'criterion,weight,question,question_type,is_required,placeholder,order_index\n'
        b'Instruction Clarity,60,Explains clearly,likert,TRUE,,0\n'
        b'Engagement,60,Encourages participation,likert,TRUE,,1\n'
    )
    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='weights.csv', file=io.BytesIO(csv_payload))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert any('normalized to 100%' in warning for warning in preview.warnings)
    assert not any('normalized to 100%' in warning for warning in preview.structural_warnings)


@pytest.mark.asyncio
async def test_missing_weights_warning_is_non_structural() -> None:
    csv_payload = (
        b'criterion,question,question_type,is_required,placeholder,order_index\n'
        b'Instruction Clarity,Explains clearly,likert,TRUE,,0\n'
        b'Engagement,Encourages participation,likert,TRUE,,1\n'
    )
    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='missing-weights.csv', file=io.BytesIO(csv_payload))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert any('split 100% evenly' in warning for warning in preview.warnings)
    assert not any('split 100% evenly' in warning for warning in preview.structural_warnings)


@pytest.mark.asyncio
async def test_importer_parses_pdf_sections_and_types() -> None:
    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    example = factory.build_student_example()
    example.name = (
        'University of Cebu: Lapu-Lapu and Mandaue Standard Evaluation Form '
        'for Academic Year 2025-2026'
    )
    example.questions[0].prompt = (
        'Provides a calendar of activities at the start of the semester or on a monthly or weekly '
        'basis to guide on their course activities and requirements, ensuring clarity and pacing.'
    )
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
    assert preview.suggested_name == example.name
    open_questions = [q for q in preview.questions if q.type == QuestionType.OPEN_ENDED]
    assert open_questions, 'Open-ended questions were not detected in PDF import.'
    assert preview.structural_warnings == []
    first_prompt = next(
        q.prompt for q in preview.questions if q.criterion_id == preview.criteria[0].id
    )
    assert 'monthly or weekly basis to guide on their course activities' in first_prompt
    assert '(Required' not in first_prompt
    assert all('(Required' not in q.prompt for q in preview.questions)
    assert all('(Optional' not in q.prompt for q in preview.questions)
    assert preview.questions[0].is_required is True


@pytest.mark.asyncio
async def test_legacy_sample_xlsx_importable_with_best_effort_warning() -> None:
    importer = TemplateImporter(settings=settings)
    path = (
        UCLM_FIXTURE_DIR
        / 'University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.xlsx'
    )
    upload = UploadFile(filename=path.name, file=io.BytesIO(path.read_bytes()))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert preview.criteria
    assert preview.questions
    assert any('export_format_version' in warning for warning in preview.warnings)
    assert preview.structural_warnings == []


@pytest.mark.asyncio
async def test_legacy_sample_csv_importable_with_best_effort_warning() -> None:
    importer = TemplateImporter(settings=settings)
    path = (
        UCLM_FIXTURE_DIR
        / 'University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.csv'
    )
    upload = UploadFile(filename=path.name, file=io.BytesIO(path.read_bytes()))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert preview.criteria
    assert preview.questions
    assert any('export_format_version' in warning for warning in preview.warnings)
    assert preview.structural_warnings == []


@pytest.mark.asyncio
async def test_legacy_sample_pdf_importable_with_best_effort_warning() -> None:
    importer = TemplateImporter(settings=settings)
    path = (
        UCLM_FIXTURE_DIR
        / 'University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.pdf'
    )
    upload = UploadFile(filename=path.name, file=io.BytesIO(path.read_bytes()))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert preview.criteria
    assert preview.questions
    assert any('export_format_version' in warning for warning in preview.warnings)
    assert preview.structural_warnings == []


@pytest.mark.asyncio
async def test_external_pdf_with_structural_issues_adds_best_effort_structural_warning(
    monkeypatch,
) -> None:
    class _FakePage:
        def __init__(self, lines: list[str]) -> None:
            self._lines = lines

        def extract_text(self) -> str:
            return '\n'.join(self._lines)

    class _FakeReader:
        def __init__(self, _):
            lines = [
                'External Evaluation Form',
                'Intended evaluator: Student',
                'Likert Scale Range/Scale Used: 5-Point',
                '1. First question without a section heading.',
                '2. Second question also without a heading.',
            ]
            self.pages = [_FakePage(lines)]
            self.metadata = {}

    monkeypatch.setattr('app.services.evaluations.template_importer.PdfReader', _FakeReader)

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='external.pdf', file=io.BytesIO(b'%PDF-FAKE'))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert preview.structural_warnings
    assert any('grouped under "General"' in warning for warning in preview.structural_warnings)
    assert any(
        'does not match the current system-generated export format' in warning
        for warning in preview.structural_warnings
    )


@pytest.mark.asyncio
async def test_importer_adds_best_effort_warning_when_export_format_version_missing() -> None:
    csv_payload = (
        b'metadata_key,metadata_value\n'
        b'template_name,Legacy Template\n'
        b'intended_evaluator,Student\n'
        b'likert_scale,5-Point\n'
        b'\n'
        b'criterion,weight,question,question_type,is_required,placeholder,order_index\n'
        b'Instruction Clarity,40,Explains clearly,likert,TRUE,,0\n'
        b'Engagement,35,Encourages discussion,likert,TRUE,,1\n'
    )
    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='legacy-example.csv', file=io.BytesIO(csv_payload))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert any('export_format_version' in warning for warning in preview.warnings)
    assert preview.structural_warnings == []


@pytest.mark.asyncio
async def test_pdf_importer_joins_wrapped_title_and_strips_required(
    monkeypatch,
) -> None:
    class _FakePage:
        def __init__(self, lines: list[str]) -> None:
            self._lines = lines

        def extract_text(self) -> str:
            return '\n'.join(self._lines)

    class _FakeReader:
        def __init__(self, _):
            self.pages = [
                _FakePage(
                    [
                        'University of Cebu: Lapu-Lapu',
                        'and Mandaue Standard',
                        'Evaluation Form',
                        'Intended evaluator: Student',
                        'Likert Scale Range/Scale Used: 5-Point',
                        'export_format_version: v2',
                        'Preparation (15.00%)',
                        'Provides calendar of activities at the start of the semester or on a',
                        'monthly basis to guide students (Required)',
                    ]
                )
            ]
            self.metadata = {}

    monkeypatch.setattr('app.services.evaluations.template_importer.PdfReader', _FakeReader)

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='wrapped.pdf', file=io.BytesIO(b'%PDF-FAKE'))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert (
        preview.suggested_name
        == 'University of Cebu: Lapu-Lapu and Mandaue Standard Evaluation Form'
    )
    assert preview.questions
    assert preview.questions[0].prompt == (
        'Provides calendar of activities at the start of the semester or on a '
        'monthly basis to guide students'
    )
    assert preview.questions[0].is_required is True


@pytest.mark.asyncio
async def test_pdf_importer_detects_optional_markers_with_additional_text(
    monkeypatch,
) -> None:
    class _FakePage:
        def __init__(self, lines: list[str]) -> None:
            self._lines = lines

        def extract_text(self) -> str:
            return '\n'.join(self._lines)

    class _FakeReader:
        def __init__(self, _):
            lines = [
                'Demo Template Title',
                'Intended evaluator: Student',
                'Likert Scale Range/Scale Used: 5-Point',
                'export_format_version: v2',
                'Instruction Clarity (40.00%)',
                'Explains objectives clearly (Optional for pilot cohorts only).',
                'Uses multimedia enhancements to illustrate lessons better',
                '(Optional – department pilot sections only)',
                'Provides grading rubrics (Required by policy).',
            ]
            self.pages = [_FakePage(lines)]
            self.metadata = {'/Subject': 'export_format_version=v2'}

    monkeypatch.setattr('app.services.evaluations.template_importer.PdfReader', _FakeReader)

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='optional.pdf', file=io.BytesIO(b'%PDF-FAKE'))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    prompts = [q.prompt for q in preview.questions]
    assert len(prompts) == 3
    assert all('Optional' not in prompt for prompt in prompts)
    assert preview.questions[0].is_required is False
    assert preview.questions[1].is_required is False
    assert preview.questions[2].is_required is True
    assert preview.suggested_name == 'Demo Template Title'


@pytest.mark.asyncio
async def test_pdf_importer_merges_bulleted_wrap_with_optional_tail(
    monkeypatch,
) -> None:
    class _FakePage:
        def __init__(self, lines: list[str]) -> None:
            self._lines = lines

        def extract_text(self) -> str:
            return '\n'.join(self._lines)

    class _FakeReader:
        def __init__(self, _):
            lines = [
                'Wrapped Template Title',
                'Intended evaluator: Student',
                'Likert Scale Range/Scale Used: 5-Point',
                'export_format_version: v2',
                'Instruction Clarity (40.00%)',
                (
                    '• Designs activities that span multiple weeks and require '
                    'coordination across groups'
                ),
                '• (Optional)',
            ]
            self.pages = [_FakePage(lines)]
            self.metadata = {'/Subject': 'export_format_version=v2'}

    monkeypatch.setattr('app.services.evaluations.template_importer.PdfReader', _FakeReader)

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='wrapped-optional.pdf', file=io.BytesIO(b'%PDF-FAKE'))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert preview.questions
    assert preview.questions[0].is_required is False
    assert 'Optional' not in preview.questions[0].prompt
    assert preview.questions[0].prompt.startswith('Designs activities that span multiple weeks')


@pytest.mark.asyncio
async def test_pdf_importer_handles_hyphenated_optional_word(monkeypatch) -> None:
    class _FakePage:
        def __init__(self, lines: list[str]) -> None:
            self._lines = lines

        def extract_text(self) -> str:
            return '\n'.join(self._lines)

    class _FakeReader:
        def __init__(self, _):
            lines = [
                'Hyphen Template Title',
                'Intended evaluator: Student',
                'Likert Scale Range/Scale Used: 5-Point',
                'export_format_version: v2',
                'Instruction Clarity (40.00%)',
                'Creates multi-phase assessments with detailed rubrics (Option-',
                'al — only for pilot groups)',
            ]
            self.pages = [_FakePage(lines)]
            self.metadata = {'/Subject': 'export_format_version=v2'}

    monkeypatch.setattr('app.services.evaluations.template_importer.PdfReader', _FakeReader)

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='hyphen-optional.pdf', file=io.BytesIO(b'%PDF-FAKE'))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert preview.questions
    assert preview.questions[0].is_required is False
    assert 'Optional' not in preview.questions[0].prompt
    assert preview.suggested_name == 'Hyphen Template Title'


@pytest.mark.asyncio
async def test_pdf_importer_handles_wrapped_optional_lines(monkeypatch) -> None:
    class _FakePage:
        def __init__(self, lines: list[str]) -> None:
            self._lines = lines

        def extract_text(self) -> str:
            return '\n'.join(self._lines)

    class _FakeReader:
        def __init__(self, _):
            lines = [
                'Wrapped Title',
                'Intended evaluator: Student',
                'Likert Scale Range/Scale Used: 5-Point',
                'export_format_version: v2',
                'Preparation (15.00%)',
                '1. Provides a copy of the syllabus and relevant instructional',
                'materials beforehand for the students to prepare and study in advance (Optional)',
            ]
            self.pages = [_FakePage(lines)]
            self.metadata = {'/Subject': 'export_format_version=v2'}

    monkeypatch.setattr('app.services.evaluations.template_importer.PdfReader', _FakeReader)

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='wrapped-lines.pdf', file=io.BytesIO(b'%PDF-FAKE'))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert preview.questions
    assert preview.questions[0].is_required is False


@pytest.mark.asyncio
async def test_pdf_round_trip_preserves_optional_flags() -> None:
    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    importer = TemplateImporter(settings=settings)
    example = factory.build_student_example()
    example.questions[0].is_required = False
    example.questions[1].is_required = True
    try:
        export_result = exporter.export_template(example, fmt='pdf', example_layout=True)
    except TemplateExportError as exc:  # pragma: no cover - dependency missing
        pytest.skip(f'pdf export unavailable: {exc}')

    upload = UploadFile(filename='roundtrip.pdf', file=io.BytesIO(export_result.payload))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert preview.questions[0].is_required is False
    assert preview.questions[1].is_required is True


@pytest.mark.asyncio
async def test_pdf_comments_heading_detects_open_ended_without_question_mark(
    monkeypatch,
) -> None:
    class _FakePage:
        def __init__(self, lines: list[str]):
            self._lines = lines

        def extract_text(self) -> str:
            return '\n'.join(self._lines)

    class _FakeReader:
        def __init__(self, payload: bytes):  # pragma: no cover - stub
            self.metadata = {'/Subject': 'export_format_version=v2'}
            self.pages = [
                _FakePage(
                    [
                        'Evaluation Template Example',
                        'Intended evaluator: Student',
                        'Likert Scale Range/Scale Used: 5-Point',
                        'export_format_version: v2',
                        'Instruction Clarity (40.00%)',
                        '1. Shares learning goals. (Required)',
                        'Comments',
                        'Open-ended question sample 1',
                    ]
                )
            ]

    monkeypatch.setattr('app.services.evaluations.template_importer.PdfReader', _FakeReader)

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='comments.pdf', file=io.BytesIO(b'%PDF-FAKE'))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    open_prompts = [q.prompt for q in preview.questions if q.type == QuestionType.OPEN_ENDED]
    assert 'Open-ended question sample 1' in open_prompts


@pytest.mark.asyncio
async def test_pdf_open_section_detects_single_word_prompt(monkeypatch) -> None:
    class _FakePage:
        def __init__(self, lines: list[str]):
            self._lines = lines

        def extract_text(self) -> str:
            return '\n'.join(self._lines)

    class _FakeReader:
        def __init__(self, payload: bytes):  # pragma: no cover - stub
            self.metadata = {'/Subject': 'export_format_version=v2'}
            self.pages = [
                _FakePage(
                    [
                        'Evaluation Template Example',
                        'Intended evaluator: Student',
                        'Likert Scale Range/Scale Used: 5-Point',
                        'export_format_version: v2',
                        'Instruction Clarity (40.00%)',
                        '1. Shares learning goals. (Required)',
                        'Open-ended questions',
                        'What',
                    ]
                )
            ]

    monkeypatch.setattr('app.services.evaluations.template_importer.PdfReader', _FakeReader)

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='open-single.pdf', file=io.BytesIO(b'%PDF-FAKE'))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    open_questions = [q for q in preview.questions if q.type == QuestionType.OPEN_ENDED]
    assert open_questions
    assert any(question.prompt == 'What' for question in open_questions)
    assert all(not question.is_required for question in open_questions)


@pytest.mark.asyncio
async def test_pdf_style_light_heading_emits_medium_confidence_warning(
    monkeypatch,
) -> None:
    class _FakePage:
        def __init__(self, lines: list[str]):
            self._lines = lines

        def extract_text(self) -> str:
            return '\n'.join(self._lines)

    class _FakeReader:
        def __init__(self, payload: bytes):  # pragma: no cover - stub
            self.metadata = {'/Subject': 'export_format_version=v2'}
            self.pages = [
                _FakePage(
                    [
                        'Evaluation Template Example',
                        'Intended evaluator: Student',
                        'Likert Scale Range/Scale Used: 5-Point',
                        'export_format_version: v2',
                        'INSTRUCTION CLARITY (40.00%)',
                        '1. Explains objectives clearly. (Required)',
                        'COMMENTS',
                        'Open-ended question sample 1',
                    ]
                )
            ]

    monkeypatch.setattr('app.services.evaluations.template_importer.PdfReader', _FakeReader)

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='style-light.pdf', file=io.BytesIO(b'%PDF-FAKE'))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert any(
        'PDF import: Heading "INSTRUCTION CLARITY' in warning for warning in preview.warnings
    )
    assert preview.structural_warnings == []


@pytest.mark.asyncio
async def test_canonical_pdf_strips_repeated_number_prefixes(monkeypatch) -> None:
    class _FakePage:
        def __init__(self, lines: list[str]):
            self._lines = lines

        def extract_text(self) -> str:
            return '\n'.join(self._lines)

    class _FakeReader:
        def __init__(self, payload: bytes):  # pragma: no cover - test stub
            self.metadata = {'/Subject': 'export_format_version=v2'}
            self.pages = [
                _FakePage(
                    [
                        'Evaluation Template Example',
                        'Intended evaluator: Student',
                        'Likert Scale Range/Scale Used: 5-Point',
                        'export_format_version: v2',
                        'Instruction Clarity (40.00%)',
                        (
                            '3. 4. 5. 1. 2. 3. 4. 5. 6. Ensures that learning activities '
                            'align with outcomes. (Required)'
                        ),
                    ]
                )
            ]

    monkeypatch.setattr(
        'app.services.evaluations.template_importer.PdfReader',
        _FakeReader,
    )

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='canonical.pdf', file=io.BytesIO(b'%PDF-FAKE'))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert preview.questions
    first_prompt = preview.questions[0].prompt
    assert first_prompt.startswith('Ensures that learning activities align with outcomes')
    assert not first_prompt.split()[0].rstrip('.)').isdigit()


@pytest.mark.asyncio
async def test_canonical_pdf_skips_scale_only_lines(monkeypatch) -> None:
    class _FakePage:
        def __init__(self, lines: list[str]):
            self._lines = lines

        def extract_text(self) -> str:
            return '\n'.join(self._lines)

    class _FakeReader:
        def __init__(self, payload: bytes):  # pragma: no cover - test stub
            self.metadata = {'/Subject': 'export_format_version=v2'}
            self.pages = [
                _FakePage(
                    [
                        'Evaluation Template Example',
                        'Intended evaluator: Student',
                        'Likert Scale Range/Scale Used: 5-Point',
                        'export_format_version: v2',
                        'Instruction Clarity (40.00%)',
                        '1. 2. 3. 4. 5. 6.',
                        '1. 2. 3. 4. 5. 6.',
                        'Ensures labs are ready before class. (Required)',
                        '1. 2. 3. 4. 5.',
                        'Engagement (35.00%)',
                        '1. 2. 3. 4. 5. 6.',
                        'Invites guest speakers for masterclasses. (Optional)',
                        '1. 2. 3. 4. 5.',
                    ]
                )
            ]

    monkeypatch.setattr(
        'app.services.evaluations.template_importer.PdfReader',
        _FakeReader,
    )

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='canonical-scale.pdf', file=io.BytesIO(b'%PDF-FAKE'))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    likert_prompts = [q.prompt for q in preview.questions if q.type == QuestionType.LIKERT]
    assert len(likert_prompts) == 2
    assert all(not _has_numeric_prefix(prompt) for prompt in likert_prompts)


@pytest.mark.asyncio
async def test_non_canonical_pdf_retains_leading_numbers(monkeypatch) -> None:
    class _FakePage:
        def __init__(self, lines: list[str]):
            self._lines = lines

        def extract_text(self) -> str:
            return '\n'.join(self._lines)

    class _FakeReader:
        metadata: dict[str, str] = {}

        def __init__(self, payload: bytes):  # pragma: no cover - test stub
            self.pages = [
                _FakePage(
                    [
                        'External Template',
                        'Instruction Clarity (40.00%)',
                        (
                            '3. 4. 5. 1. 2. 3. 4. 5. 6. Ensure documentation is complete '
                            'before submission.'
                        ),
                    ]
                )
            ]

    monkeypatch.setattr(
        'app.services.evaluations.template_importer.PdfReader',
        _FakeReader,
    )

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='external.pdf', file=io.BytesIO(b'%PDF-FAKE'))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    prompt = preview.questions[0].prompt
    assert prompt[0].isdigit(), (
        'Non-canonical PDFs should retain numeric prefixes when heuristics are not applied.'
    )


@pytest.mark.asyncio
async def test_canonical_pdf_round_trip_handles_extended_question_sets() -> None:
    factory = TemplateExampleFactory()
    example = factory.build_student_example()
    next_id = max(question.id for question in example.questions) + 1
    next_order = max(question.order_index for question in example.questions) + 1
    additional_prompts = 8
    for offset in range(additional_prompts):
        example.questions.append(
            ExampleQuestion(
                id=next_id + offset,
                criterion_id=example.criteria[offset % len(example.criteria)].id,
                type=QuestionType.LIKERT,
                prompt=(
                    f'Extended canonical Likert prompt {offset + 1}: '
                    'Describe how the instructor coordinates multi-week labs and assessments '
                    'even when sessions span multiple pages of the export.'
                ),
                placeholder=None,
                is_required=(offset % 2 == 0),
                order_index=next_order + offset,
            )
        )

    exporter = TemplateExporter()
    importer = TemplateImporter(settings=settings)
    try:
        export_result = exporter.export_template(example, fmt='pdf', example_layout=True)
    except TemplateExportError as exc:  # pragma: no cover - dependency missing
        pytest.skip(f'pdf export unavailable: {exc}')

    upload = UploadFile(filename='deep-canonical.pdf', file=io.BytesIO(export_result.payload))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    likert_prompts = [q.prompt for q in preview.questions if q.type == QuestionType.LIKERT]
    expected_likert = len([q for q in example.questions if q.type == QuestionType.LIKERT])
    assert len(likert_prompts) == expected_likert
    assert all(not _has_numeric_prefix(prompt) for prompt in likert_prompts)

    source_required_map = {
        question.prompt: question.is_required
        for question in example.questions
        if question.type == QuestionType.LIKERT
    }
    parsed_required_map = {
        question.prompt: question.is_required
        for question in preview.questions
        if question.type == QuestionType.LIKERT
    }
    assert parsed_required_map == source_required_map

    parsed_counts: Counter[str] = Counter()
    criterion_lookup = {criterion.id: criterion.title for criterion in preview.criteria}
    for question in preview.questions:
        if question.type != QuestionType.LIKERT:
            continue
        parsed_counts[criterion_lookup.get(question.criterion_id, 'General')] += 1

    source_counts: Counter[str] = Counter()
    example_lookup = {criterion.id: criterion.title for criterion in example.criteria}
    for question in example.questions:
        if question.type != QuestionType.LIKERT or question.criterion_id is None:
            continue
        source_counts[example_lookup[question.criterion_id]] += 1

    assert parsed_counts == source_counts


def test_importer_reads_export_format_version_from_pdf() -> None:
    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    example = factory.build_student_example()
    try:
        export_result = exporter.export_template(example, fmt='pdf', example_layout=True)
    except TemplateExportError as exc:  # pragma: no cover - dependency missing
        pytest.skip(f'pdf export unavailable: {exc}')

    importer = TemplateImporter(settings=settings)
    parsed = importer._parse_pdf(export_result.payload)  # type: ignore[attr-defined]

    assert parsed.metadata.get('export_format_version') == EXPORT_FORMAT_VERSION


@pytest.mark.asyncio
async def test_docx_optional_and_template_name_joined() -> None:
    try:
        from docx import Document  # type: ignore
    except ImportError:  # pragma: no cover - dependency missing
        pytest.skip('python-docx dependency is unavailable.')

    doc = Document()
    doc.add_paragraph('Long Template Name Part One')
    doc.add_paragraph('Part Two Continues')
    doc.add_paragraph('Instruction Clarity:')
    doc.add_paragraph('1. Explains objectives clearly. (Required)')
    doc.add_paragraph('2. Provides updated slides. (Optional)')

    buffer = io.BytesIO()
    doc.save(buffer)

    importer = TemplateImporter(settings=settings)
    upload = UploadFile(filename='custom.docx', file=io.BytesIO(buffer.getvalue()))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert preview.suggested_name == 'Long Template Name Part One Part Two Continues'
    likert_prompts = [q for q in preview.questions if q.type == QuestionType.LIKERT]
    assert any('Explains objectives clearly.' in q.prompt for q in likert_prompts)
    opt_question = next(q for q in likert_prompts if 'Provides updated slides.' in q.prompt)
    assert opt_question.is_required is False


@pytest.mark.asyncio
async def test_docx_round_trip_preserves_optional_flags() -> None:
    try:
        from docx import Document  # type: ignore  # noqa: F401
    except ImportError:  # pragma: no cover - dependency missing
        pytest.skip('python-docx dependency is unavailable.')

    factory = TemplateExampleFactory()
    exporter = TemplateExporter()
    importer = TemplateImporter(settings=settings)
    example = factory.build_student_example()
    example.questions[0].is_required = False
    example.questions[1].is_required = True
    try:
        export_result = exporter.export_template(example, fmt='docx', example_layout=True)
    except TemplateExportError as exc:  # pragma: no cover - dependency missing
        pytest.skip(f'docx export unavailable: {exc}')

    upload = UploadFile(filename='roundtrip.docx', file=io.BytesIO(export_result.payload))
    upload.file.seek(0)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert preview.questions[0].is_required is False
    assert preview.questions[1].is_required is True


def test_importer_reads_export_format_version_from_docx() -> None:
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
    parsed = importer._parse_docx(export_result.payload)  # type: ignore[attr-defined]

    assert parsed.metadata.get('export_format_version') == EXPORT_FORMAT_VERSION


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


@pytest.mark.asyncio
async def test_legacy_pdf_long_questions_not_split() -> None:
    path = (
        UCLM_FIXTURE_DIR
        / 'University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.pdf'
    )
    upload = UploadFile(filename=path.name, file=io.BytesIO(path.read_bytes()))
    importer = TemplateImporter(settings=settings)

    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )

    assert len(preview.criteria) == 5
    assert all(criterion.title != 'General' for criterion in preview.criteria)
    assert len(preview.questions) == 50
    prompts = [question.prompt for question in preview.questions]
    merged_prompt = (
        'Provides a copy of the syllabus/course guide/lesson guide and relevant '
        'instructional materials beforehand for the students to prepare and study in advance'
    )
    assert merged_prompt in prompts
    assert 'Provides a copy of the syllabus/course guide/lesson guide and relevant' not in prompts


@pytest.mark.asyncio
async def test_general_weight_policy_fills_remaining_weight() -> None:
    preview = await import_preview_from_csv(
        [
            {
                'criterion_label': 'Instruction Clarity',
                'weight_pct': '40',
                'question_text': 'Q1',
            },
            {
                'criterion_label': 'Engagement',
                'weight_pct': '30',
                'question_text': 'Q2',
            },
            {'criterion_label': '', 'weight_pct': '', 'question_text': 'General item'},
        ]
    )

    weights = {criterion.title: criterion.weight_pct for criterion in preview.criteria}
    assert weights['Instruction Clarity'] == pytest.approx(40)
    assert weights['Engagement'] == pytest.approx(30)
    assert weights['General'] == pytest.approx(30)
    assert any(
        'General criterion auto-created to group orphaned questions' in warning
        for warning in preview.structural_warnings
    )


@pytest.mark.asyncio
async def test_general_weight_policy_sets_zero_when_sum_is_hundred() -> None:
    preview = await import_preview_from_csv(
        [
            {
                'criterion_label': 'Instruction Clarity',
                'weight_pct': '60',
                'question_text': 'Q1',
            },
            {
                'criterion_label': 'Engagement',
                'weight_pct': '40',
                'question_text': 'Q2',
            },
            {'criterion_label': '', 'weight_pct': '', 'question_text': 'General item'},
        ]
    )

    weights = {criterion.title: criterion.weight_pct for criterion in preview.criteria}
    assert weights['Instruction Clarity'] == pytest.approx(60)
    assert weights['Engagement'] == pytest.approx(40)
    assert weights['General'] == pytest.approx(0)
    assert any(
        'General criterion added for orphaned questions with 0% weight' in warning
        for warning in preview.structural_warnings
    )


@pytest.mark.asyncio
async def test_general_weight_policy_warns_when_sum_exceeds_hundred() -> None:
    preview = await import_preview_from_csv(
        [
            {
                'criterion_label': 'Instruction Clarity',
                'weight_pct': '80',
                'question_text': 'Q1',
            },
            {
                'criterion_label': 'Engagement',
                'weight_pct': '30',
                'question_text': 'Q2',
            },
            {'criterion_label': '', 'weight_pct': '', 'question_text': 'General item'},
        ]
    )

    weights = {criterion.title: criterion.weight_pct for criterion in preview.criteria}
    assert weights['Instruction Clarity'] == pytest.approx(80)
    assert weights['Engagement'] == pytest.approx(30)
    assert weights['General'] == pytest.approx(0)
    assert any('sum to more than 100%' in warning for warning in preview.structural_warnings)


@pytest.mark.asyncio
async def test_question_type_auto_heal_for_likert_keywords() -> None:
    preview = await import_preview_from_csv(
        [
            {
                'criterion_label': 'Instruction Clarity',
                'weight_pct': '100',
                'question_text': 'Primary question',
                'type': 'freeform-likert',
            },
        ]
    )

    assert preview.questions[0].type == QuestionType.LIKERT
    assert all(criterion.title != 'General' for criterion in preview.criteria)
    assert any('auto-healed to "likert"' in warning for warning in preview.warnings)


@pytest.mark.asyncio
async def test_question_type_auto_heal_for_open_ended_keywords() -> None:
    preview = await import_preview_from_csv(
        [
            {
                'criterion_label': 'Instruction Clarity',
                'weight_pct': '100',
                'question_text': 'Likert question',
                'type': 'likert',
            },
            {
                'criterion_label': '',
                'weight_pct': '',
                'question_text': 'Open feedback',
                'type': 'free-form-open_ended',
                'is_required': 'FALSE',
            },
        ]
    )

    open_questions = [
        question for question in preview.questions if question.type == QuestionType.OPEN_ENDED
    ]
    assert len(open_questions) == 1
    assert all(criterion.title != 'General' for criterion in preview.criteria)
    assert any('auto-healed to "open_ended"' in warning for warning in preview.warnings)
