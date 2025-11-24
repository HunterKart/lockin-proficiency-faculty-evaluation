from __future__ import annotations

import io
from pathlib import Path

import pytest
from app.core.config import settings
from app.models.evaluations import IntendedEvaluator, LikertScale, QuestionType
from app.services.evaluations.exceptions import TemplateExportError
from app.services.evaluations.template_examples import TemplateExampleFactory
from app.services.evaluations.template_exporter import TemplateExporter
from app.services.evaluations.template_formats import EXPORT_FORMAT_VERSION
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
    path = Path('temp/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.xlsx')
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
    path = Path('temp/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.csv')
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
    path = Path('temp/University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.pdf')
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
async def test_pdf_importer_joins_wrapped_title_and_strips_required(monkeypatch) -> None:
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
async def test_pdf_importer_detects_optional_markers_with_additional_text(monkeypatch) -> None:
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
async def test_pdf_importer_merges_bulleted_wrap_with_optional_tail(monkeypatch) -> None:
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
