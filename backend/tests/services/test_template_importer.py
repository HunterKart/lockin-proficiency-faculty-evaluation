from __future__ import annotations

import io

import pytest
from app.core.config import settings
from app.models.evaluations import IntendedEvaluator, LikertScale, QuestionType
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

    assert {c.title for c in preview.criteria} == {
        'Instruction Clarity',
        'Engagement',
        'General',
    }
    assert len(preview.questions) == 3
    assert preview.questions[1].type == QuestionType.LIKERT
    assert preview.questions[2].type == QuestionType.OPEN_ENDED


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
