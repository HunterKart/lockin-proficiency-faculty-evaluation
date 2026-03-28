from __future__ import annotations

import asyncio
import io
import json
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import UploadFile

from app.core.config import settings
from app.models.evaluations import IntendedEvaluator, LikertScale
from app.services.evaluations.template_importer import TemplateImporter

try:
    from docx import Document  # type: ignore
except ImportError:  # pragma: no cover - optional dependency
    Document = None

REPO_ROOT = Path(__file__).resolve().parents[2]
BASE_DIR = REPO_ROOT / 'docs' / 'manual-qa' / 'assets' / 'evaluation-templates'
UCLM_DIR = (
    REPO_ROOT / 'apps' / 'backend' / 'tests' / 'fixtures' / 'evaluations' / 'templates' / 'uclm'
)


@dataclass
class QaCaseResult:
    label: str
    filename: str
    criteria: int
    questions: int
    structural_warnings: list[str]
    warnings: list[str]


async def build_preview(importer: TemplateImporter, upload: UploadFile) -> QaCaseResult:
    preview = await importer.build_preview(
        file=upload,
        intended_evaluator=IntendedEvaluator.STUDENT,
        likert_scale=LikertScale.FIVE_POINT,
    )
    return QaCaseResult(
        label=upload.filename,
        filename=upload.filename,
        criteria=len(preview.criteria),
        questions=len(preview.questions),
        structural_warnings=preview.structural_warnings,
        warnings=preview.warnings,
    )


async def run_file_case(importer: TemplateImporter, path: Path, label: str) -> QaCaseResult:
    data = path.read_bytes()
    upload = UploadFile(filename=path.name, file=io.BytesIO(data))
    upload.file.seek(0)
    result = await build_preview(importer, upload)
    result.label = label
    result.filename = path.name
    return result


async def run_style_light_case(importer: TemplateImporter) -> list[QaCaseResult]:
    if Document is None:
        return []

    doc = Document()
    doc.add_paragraph('Evaluation Template Example', style='Title')
    doc.add_paragraph('INSTRUCTION CLARITY')
    likert_para = doc.add_paragraph(style='List Bullet')
    likert_para.add_run('Explains objectives clearly.')
    doc.add_paragraph('COMMENTS')
    comment_para = doc.add_paragraph(style='List Bullet')
    comment_para.add_run('Open-ended question sample 1')
    buffer = io.BytesIO()
    doc.save(buffer)
    upload = UploadFile(filename='style-light.docx', file=io.BytesIO(buffer.getvalue()))
    upload.file.seek(0)
    style_light_result = await build_preview(importer, upload)
    style_light_result.label = 'style-light-docx'
    style_light_result.filename = 'generated:style-light.docx'

    doc2 = Document()
    doc2.add_paragraph('Evaluation Template Example', style='Title')
    doc2.add_paragraph('notes on teaching')
    ambiguous_para = doc2.add_paragraph(style='List Bullet')
    ambiguous_para.add_run('Explains objectives clearly.')
    buffer2 = io.BytesIO()
    doc2.save(buffer2)
    upload2 = UploadFile(filename='ambiguous.docx', file=io.BytesIO(buffer2.getvalue()))
    upload2.file.seek(0)
    ambiguous_result = await build_preview(importer, upload2)
    ambiguous_result.label = 'ambiguous-docx'
    ambiguous_result.filename = 'generated:ambiguous.docx'

    return [style_light_result, ambiguous_result]


async def main() -> None:
    importer = TemplateImporter(settings=settings)
    cases: list[QaCaseResult] = []
    cases.append(
        await run_file_case(importer, BASE_DIR / 'canonical-template-v2.docx', 'canonical-docx')
    )
    cases.append(
        await run_file_case(importer, BASE_DIR / 'canonical-template-v2.pdf', 'canonical-pdf')
    )
    cases.append(
        await run_file_case(
            importer,
            UCLM_DIR / 'University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.docx',
            'legacy-docx',
        )
    )
    cases.append(
        await run_file_case(
            importer,
            UCLM_DIR / 'University-of-Cebu-Lapu-Lapu-and-Mandaue-Standard-Evaluation-TPL-61EE87.pdf',
            'legacy-pdf',
        )
    )
    cases.extend(await run_style_light_case(importer))

    payload: dict[str, Any] = {
        'timestamp': datetime.now(tz=timezone.utc).isoformat(),
        'cases': [asdict(case) for case in cases],
    }
    print(json.dumps(payload, indent=2))


if __name__ == '__main__':
    asyncio.run(main())
