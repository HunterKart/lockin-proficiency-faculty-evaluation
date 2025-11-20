from __future__ import annotations

import io

import pytest
from app.core.config import settings
from app.models.evaluations import IntendedEvaluator, LikertScale
from app.services.evaluations.exceptions import TemplateExportError
from app.services.evaluations.template_examples import TemplateExampleFactory
from app.services.evaluations.template_exporter import TemplateExporter
from app.services.evaluations.template_importer import TemplateImporter
from fastapi import UploadFile


@pytest.mark.asyncio
@pytest.mark.parametrize('fmt', ['csv', 'xlsx', 'docx', 'pdf'])
async def test_example_template_round_trip(fmt: str) -> None:
    factory = TemplateExampleFactory()
    example = factory.build_student_example()
    exporter = TemplateExporter()
    try:
        export_result = exporter.export_template(example, fmt=fmt)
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
