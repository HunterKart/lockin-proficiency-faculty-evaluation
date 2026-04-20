from __future__ import annotations

import asyncio
import io
import json
import logging
from time import perf_counter
from typing import Annotated, Literal

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.core.config import get_settings
from app.db.session import get_session
from app.models.evaluations import IntendedEvaluator, LikertScale, TemplateStatus
from app.models.role import RoleName
from app.models.user import User
from app.schemas.evaluations.templates import (
    PaginationMeta,
    TemplateArchiveRequest,
    TemplateAssignedCounts,
    TemplateCreateRequest,
    TemplateImportConfirmRequest,
    TemplateImportMetadataResponse,
    TemplateImportPreviewResponse,
    TemplateListSummary,
    TemplateNameCheckResponse,
    TemplatePage,
    TemplateRead,
    TemplatesBatchArchivePhraseRequest,
    TemplatesBatchArchivePhraseResponse,
    TemplatesBatchArchiveRequest,
    TemplatesBatchArchiveResponse,
    TemplatesBatchExportRequest,
    TemplatesBatchUnarchiveRequest,
    TemplatesBatchUnarchiveResponse,
    TemplateSummary,
    TemplateUpdateRequest,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.evaluations.exceptions import TemplateExportError
from app.services.evaluations.template_examples import TemplateExampleFactory
from app.services.evaluations.template_exporter import TemplateExporter
from app.services.evaluations.template_importer import (
    TemplateImporter,
    TemplateImportParseError,
    TemplateImportProgress,
    TemplateImportSizeError,
    TemplateImportUnsupportedType,
    parse_column_mapping,
)
from app.services.evaluations.templates import (
    TemplateArchiveConfirmationError,
    TemplateListResult,
    TemplateLockedError,
    TemplateNameConflict,
    TemplateNotFoundError,
    TemplatesService,
    TemplateSummaryRow,
    TemplateValidationError,
    TemplateVersionConflict,
)

router = APIRouter(prefix='/templates', tags=['Evaluation Templates'])
logger = logging.getLogger(__name__)

SessionUser = Annotated[User, Depends(require_session_user)]


def get_templates_service(
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> TemplatesService:
    return TemplatesService(session=session, settings=get_settings())


def get_template_importer(
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> TemplateImporter:
    return TemplateImporter(settings=service.settings)


def get_template_exporter() -> TemplateExporter:
    return TemplateExporter()


def get_template_example_factory() -> TemplateExampleFactory:
    return TemplateExampleFactory()


def _to_summary(row: TemplateSummaryRow) -> TemplateSummary:
    counts = TemplateAssignedCounts(
        active=row.active_assignments,
        scheduled=row.scheduled_assignments,
    )
    return TemplateSummary.model_validate(
        {
            'id': row.template.id,
            'code': row.template.code,
            'name': row.template.name,
            'intended_evaluator': row.template.intended_evaluator,
            'status': row.template.status,
            'likert_scale': row.template.likert_scale,
            'version': row.template.version,
            'created_at': row.template.created_at,
            'updated_at': row.template.updated_at,
            'assigned_counts': counts,
            'can_edit': row.action_state.can_edit,
            'can_archive': row.action_state.can_archive,
            'edit_lock_message': row.action_state.edit_lock_message,
            'archive_lock_message': row.action_state.archive_lock_message,
        }
    )


async def _ensure_admin_access(
    *,
    request: Request,
    user: User,
    service: TemplatesService,
):
    roles = await fetch_role_names(service.session, user.id)
    if RoleName.UNIVERSITY_ADMIN not in roles:
        request_id = getattr(request.state, 'request_id', None)
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to manage evaluation templates.',
            request_id=request_id,
        )
    return None


@router.get('', response_model=TemplatePage)
async def list_templates(
    request: Request,
    user: SessionUser,
    status_filter: Annotated[str, Query(alias='status')] = 'all',
    intended_evaluator: Annotated[
        IntendedEvaluator | None, Query(alias='intended_evaluator')
    ] = None,
    q: Annotated[str | None, Query(max_length=120)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> TemplatePage | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied

    request_id = getattr(request.state, 'request_id', None)
    status_value: TemplateStatus | None = None
    if status_filter and status_filter != 'all':
        try:
            status_value = TemplateStatus(status_filter)
        except ValueError:
            return error_response(
                status_code=status.HTTP_400_BAD_REQUEST,
                code='TEMPLATE_FILTER_INVALID',
                message='Invalid template status filter.',
                request_id=request_id,
            )

    result: TemplateListResult = await service.list_templates(
        university_id=user.university_id,
        status_filter=status_value,
        intended=intended_evaluator,
        search=q,
        page=page,
        page_size=page_size,
    )
    pagination = PaginationMeta(
        page=result.pagination.page,
        page_size=result.pagination.page_size,
        total_items=result.pagination.total_items,
        total_pages=result.pagination.total_pages,
    )
    return TemplatePage(
        data=[_to_summary(row) for row in result.items],
        pagination=pagination,
        summary=TemplateListSummary(
            total=result.summary.total,
            draft=result.summary.draft,
            active=result.summary.active,
            assigned=result.summary.assigned,
            archived=result.summary.archived,
        ),
    )


@router.get('/name-check', response_model=TemplateNameCheckResponse)
async def check_template_name(
    request: Request,
    user: SessionUser,
    name: Annotated[str, Query(min_length=1, max_length=255)],
    exclude_id: Annotated[int | None, Query(alias='exclude_id')] = None,
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> TemplateNameCheckResponse | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    available = await service.is_name_available(
        university_id=user.university_id,
        name=name,
        exclude_template_id=exclude_id,
    )
    return TemplateNameCheckResponse(available=available)


@router.post('', response_model=TemplateRead, status_code=status.HTTP_201_CREATED)
async def create_template(
    request: Request,
    user: SessionUser,
    payload: TemplateCreateRequest,
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> TemplateRead | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    try:
        template = await service.create_template(
            university_id=user.university_id,
            user_id=user.id,
            payload=payload,
        )
    except TemplateNameConflict as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='TEMPLATE_NAME_CONFLICT',
            message=str(exc),
            request_id=request_id,
        )
    except TemplateValidationError as exc:
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code='TEMPLATE_VALIDATION_ERROR',
            message=str(exc),
            request_id=request_id,
        )

    return TemplateRead.model_validate(template)


@router.post('/import/preview', response_model=TemplateImportPreviewResponse)
async def import_template_preview(
    request: Request,
    user: SessionUser,
    intended_evaluator: Annotated[IntendedEvaluator, Form()],
    likert_scale: Annotated[LikertScale, Form()],
    file: Annotated[UploadFile, File(...)],
    column_mapping: Annotated[str | None, Form()] = None,
    template_name: Annotated[str | None, Form()] = None,
    importer: TemplateImporter = Depends(get_template_importer),  # noqa: B008
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> TemplateImportPreviewResponse | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    started_at = perf_counter()
    try:
        mapping = parse_column_mapping(column_mapping)
    except ValueError as exc:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='IMPORT_MAPPING_INVALID',
            message=str(exc),
            request_id=request_id,
        )
    try:
        preview = await importer.build_preview(
            file=file,
            intended_evaluator=intended_evaluator,
            likert_scale=likert_scale,
            column_mapping=mapping or {},
            suggested_name=template_name,
        )
    except TemplateImportUnsupportedType as exc:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='IMPORT_UNSUPPORTED_TYPE',
            message=str(exc),
            request_id=request_id,
        )
    except TemplateImportSizeError as exc:
        return error_response(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            code='IMPORT_SIZE_EXCEEDED',
            message=str(exc),
            request_id=request_id,
        )
    except TemplateImportParseError as exc:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='IMPORT_PARSE_ERROR',
            message=str(exc),
            request_id=request_id,
        )
    logger.info(
        'evaluation_templates.import_preview_completed',
        extra={
            'request_id': str(request_id) if request_id else None,
            'filename': file.filename,
            'duration_ms': round((perf_counter() - started_at) * 1000, 2),
        },
    )
    return TemplateImportPreviewResponse(data=preview)


@router.post('/import/analyze')
async def import_template_analyze(
    request: Request,
    user: SessionUser,
    intended_evaluator: Annotated[IntendedEvaluator, Form()],
    likert_scale: Annotated[LikertScale, Form()],
    file: Annotated[UploadFile, File(...)],
    column_mapping: Annotated[str | None, Form()] = None,
    template_name: Annotated[str | None, Form()] = None,
    importer: TemplateImporter = Depends(get_template_importer),  # noqa: B008
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    started_at = perf_counter()
    try:
        mapping = parse_column_mapping(column_mapping)
    except ValueError as exc:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='IMPORT_MAPPING_INVALID',
            message=str(exc),
            request_id=request_id,
        )

    queue: asyncio.Queue[dict[str, object] | None] = asyncio.Queue()
    loop = asyncio.get_running_loop()

    def emit_item(item: dict[str, object] | None) -> None:
        loop.call_soon_threadsafe(queue.put_nowait, item)

    def emit_progress(progress: TemplateImportProgress) -> None:
        emit_item(
            {
                'type': 'progress',
                'step': progress.step,
                'percent': progress.percent,
                'message': progress.message,
            }
        )

    async def run_preview() -> None:
        try:
            emit_progress(
                TemplateImportProgress(step='start', percent=1, message='Starting the analysis')
            )
            preview = await importer.build_preview(
                file=file,
                intended_evaluator=intended_evaluator,
                likert_scale=likert_scale,
                column_mapping=mapping or {},
                suggested_name=template_name,
                progress_cb=emit_progress,
            )
            emit_progress(
                TemplateImportProgress(step='complete', percent=100, message='Analysis complete')
            )
            emit_item({'type': 'result', 'data': preview.model_dump()})
            logger.info(
                'evaluation_templates.import_analyze_completed',
                extra={
                    'request_id': str(request_id) if request_id else None,
                    'filename': file.filename,
                    'duration_ms': round((perf_counter() - started_at) * 1000, 2),
                },
            )
        except TemplateImportUnsupportedType as exc:
            emit_item(
                {
                    'type': 'error',
                    'error': {
                        'code': 'IMPORT_UNSUPPORTED_TYPE',
                        'message': str(exc),
                        'requestId': request_id,
                    },
                }
            )
        except TemplateImportSizeError as exc:
            emit_item(
                {
                    'type': 'error',
                    'error': {
                        'code': 'IMPORT_SIZE_EXCEEDED',
                        'message': str(exc),
                        'requestId': request_id,
                    },
                }
            )
        except TemplateImportParseError as exc:
            emit_item(
                {
                    'type': 'error',
                    'error': {
                        'code': 'IMPORT_PARSE_ERROR',
                        'message': str(exc),
                        'requestId': request_id,
                    },
                }
            )
        finally:
            emit_item(None)

    async def event_stream():
        task = asyncio.create_task(run_preview())
        try:
            while True:
                if await request.is_disconnected():
                    task.cancel()
                    break
                item = await queue.get()
                if item is None:
                    break
                yield json.dumps(item).encode() + b'\n'
        finally:
            if not task.done():
                task.cancel()

    headers = {
        'Cache-Control': 'no-cache',
        'X-Accel-Buffering': 'no',
    }
    if request_id:
        headers['x-request-id'] = str(request_id)
    return StreamingResponse(
        event_stream(),
        media_type='application/x-ndjson',
        headers=headers,
    )


@router.post('/import/metadata', response_model=TemplateImportMetadataResponse)
async def import_template_metadata(
    request: Request,
    user: SessionUser,
    file: Annotated[UploadFile, File(...)],
    importer: TemplateImporter = Depends(get_template_importer),  # noqa: B008
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> TemplateImportMetadataResponse | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    started_at = perf_counter()
    try:
        metadata = await importer.extract_metadata(file=file)
    except TemplateImportUnsupportedType as exc:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='IMPORT_UNSUPPORTED_TYPE',
            message=str(exc),
            request_id=request_id,
        )
    except TemplateImportSizeError as exc:
        return error_response(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            code='IMPORT_SIZE_EXCEEDED',
            message=str(exc),
            request_id=request_id,
        )
    except TemplateImportParseError as exc:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='IMPORT_PARSE_ERROR',
            message=str(exc),
            request_id=request_id,
        )
    logger.info(
        'evaluation_templates.import_metadata_completed',
        extra={
            'request_id': str(request_id) if request_id else None,
            'filename': file.filename,
            'duration_ms': round((perf_counter() - started_at) * 1000, 2),
        },
    )
    return TemplateImportMetadataResponse(data=metadata)


@router.get('/import/example')
async def download_import_example(
    request: Request,
    user: SessionUser,
    fmt: Literal['csv', 'xlsx', 'docx', 'pdf'] = Query('xlsx'),
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
    exporter: TemplateExporter = Depends(get_template_exporter),  # noqa: B008
    examples: TemplateExampleFactory = Depends(get_template_example_factory),  # noqa: B008
) -> Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    example_template = examples.build_student_example()
    try:
        export_result = exporter.export_template(example_template, fmt=fmt, example_layout=True)
    except ValueError:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='TEMPLATE_EXPORT_FORMAT_INVALID',
            message='Unsupported export format. Use csv, xlsx, docx, or pdf.',
            request_id=request_id,
        )
    except TemplateExportError as exc:
        return error_response(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code='TEMPLATE_EXPORT_FORMAT_UNAVAILABLE',
            message=str(exc),
            request_id=request_id,
        )

    response = StreamingResponse(
        io.BytesIO(export_result.payload),
        media_type=export_result.content_type,
    )
    response.headers['Content-Disposition'] = f'attachment; filename="{export_result.filename}"'
    return response


@router.post('/import/confirm', response_model=TemplateRead, status_code=status.HTTP_201_CREATED)
async def import_template_confirm(
    request: Request,
    user: SessionUser,
    payload: TemplateImportConfirmRequest,
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> TemplateRead | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    create_payload = TemplateCreateRequest.model_validate(payload.model_dump(exclude={'source'}))
    try:
        template = await service.create_template(
            university_id=user.university_id,
            user_id=user.id,
            payload=create_payload,
        )
    except TemplateNameConflict as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='TEMPLATE_NAME_CONFLICT',
            message=str(exc),
            request_id=request_id,
        )
    except TemplateValidationError as exc:
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code='TEMPLATE_VALIDATION_ERROR',
            message=str(exc),
            request_id=request_id,
        )
    return TemplateRead.model_validate(template)


@router.get('/{template_id}', response_model=TemplateRead)
async def get_template(
    request: Request,
    user: SessionUser,
    template_id: int,
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> TemplateRead | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    try:
        template = await service.get_template(
            university_id=user.university_id, template_id=template_id
        )
    except TemplateNotFoundError:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='TEMPLATE_NOT_FOUND',
            message='Template not found.',
            request_id=request_id,
        )
    return TemplateRead.model_validate(template)


@router.get('/{template_id}/export')
async def export_template(
    request: Request,
    user: SessionUser,
    template_id: int,
    fmt: Literal['csv', 'xlsx', 'docx', 'pdf'] = Query('xlsx'),
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
    exporter: TemplateExporter = Depends(get_template_exporter),  # noqa: B008
) -> Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    try:
        template = await service.get_template(
            university_id=user.university_id, template_id=template_id
        )
    except TemplateNotFoundError:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='TEMPLATE_NOT_FOUND',
            message='Template not found.',
            request_id=request_id,
        )
    try:
        export_result = exporter.export_template(template, fmt=fmt)
    except ValueError:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='TEMPLATE_EXPORT_FORMAT_INVALID',
            message='Unsupported export format. Use csv, xlsx, docx, or pdf.',
            request_id=request_id,
        )
    except TemplateExportError as exc:
        return error_response(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code='TEMPLATE_EXPORT_FORMAT_UNAVAILABLE',
            message=str(exc),
            request_id=request_id,
        )

    response = StreamingResponse(
        io.BytesIO(export_result.payload),
        media_type=export_result.content_type,
    )
    response.headers['Content-Disposition'] = f'attachment; filename="{export_result.filename}"'
    return response


@router.post('/export/batch')
async def export_templates_batch(
    request: Request,
    user: SessionUser,
    payload: TemplatesBatchExportRequest,
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
    exporter: TemplateExporter = Depends(get_template_exporter),  # noqa: B008
) -> Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    try:
        export_result = await service.export_templates_batch(
            university_id=user.university_id,
            payload=payload,
            exporter=exporter,
        )
    except TemplateNotFoundError:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='TEMPLATE_NOT_FOUND',
            message='Template not found.',
            request_id=request_id,
        )
    except TemplateValidationError as exc:
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code='TEMPLATE_VALIDATION_ERROR',
            message=str(exc),
            request_id=request_id,
        )
    except (ValueError, TemplateExportError) as exc:
        return error_response(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code='TEMPLATE_EXPORT_FORMAT_UNAVAILABLE',
            message=str(exc),
            request_id=request_id,
        )

    response = StreamingResponse(
        io.BytesIO(export_result.payload),
        media_type=export_result.content_type,
    )
    response.headers['Content-Disposition'] = f'attachment; filename="{export_result.filename}"'
    return response


@router.put('/{template_id}', response_model=TemplateRead)
async def update_template(
    request: Request,
    user: SessionUser,
    template_id: int,
    payload: TemplateUpdateRequest,
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> TemplateRead | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    try:
        template = await service.update_template(
            university_id=user.university_id,
            template_id=template_id,
            user_id=user.id,
            payload=payload,
        )
    except TemplateNotFoundError:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='TEMPLATE_NOT_FOUND',
            message='Template not found.',
            request_id=request_id,
        )
    except TemplateVersionConflict:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='TEMPLATE_VERSION_CONFLICT',
            message='Another admin updated this template. Please refresh.',
            request_id=request_id,
        )
    except TemplateLockedError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='TEMPLATE_LOCKED',
            message=str(exc),
            request_id=request_id,
        )
    except TemplateNameConflict as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='TEMPLATE_NAME_CONFLICT',
            message=str(exc),
            request_id=request_id,
        )
    except TemplateValidationError as exc:
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code='TEMPLATE_VALIDATION_ERROR',
            message=str(exc),
            request_id=request_id,
        )
    return TemplateRead.model_validate(template)


@router.delete('/{template_id}', status_code=status.HTTP_204_NO_CONTENT)
async def archive_template(
    request: Request,
    user: SessionUser,
    template_id: int,
    payload: TemplateArchiveRequest,
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    try:
        await service.archive_template(
            university_id=user.university_id,
            template_id=template_id,
            user_id=user.id,
            payload=payload,
        )
    except TemplateNotFoundError:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='TEMPLATE_NOT_FOUND',
            message='Template not found.',
            request_id=request_id,
        )
    except TemplateArchiveConfirmationError as exc:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='TEMPLATE_ARCHIVE_CONFIRMATION_INVALID',
            message=f"Type '{exc.expected_phrase}' to archive this template.",
            request_id=request_id,
        )
    except TemplateLockedError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='TEMPLATE_LOCKED',
            message=str(exc),
            request_id=request_id,
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    '/archive/batch/phrase',
    response_model=TemplatesBatchArchivePhraseResponse,
    status_code=status.HTTP_200_OK,
)
async def get_batch_archive_phrase(
    request: Request,
    user: SessionUser,
    payload: TemplatesBatchArchivePhraseRequest,
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> TemplatesBatchArchivePhraseResponse | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    try:
        phrase = service.build_batch_archive_phrase(payload.template_ids)
    except TemplateValidationError as exc:
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code='TEMPLATE_VALIDATION_ERROR',
            message=str(exc),
            request_id=request_id,
        )
    return TemplatesBatchArchivePhraseResponse(phrase=phrase)


@router.post('/archive/batch', response_model=TemplatesBatchArchiveResponse)
async def archive_templates_batch(
    request: Request,
    user: SessionUser,
    payload: TemplatesBatchArchiveRequest,
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> TemplatesBatchArchiveResponse | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    try:
        result = await service.archive_templates_batch(
            university_id=user.university_id,
            user_id=user.id,
            payload=payload,
        )
    except TemplateNotFoundError:
        # Treat as validation error with missing ids surfaced in payload.
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='TEMPLATE_NOT_FOUND',
            message='Template not found.',
            request_id=request_id,
        )
    except TemplateArchiveConfirmationError as exc:
        return error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code='TEMPLATE_ARCHIVE_CONFIRMATION_INVALID',
            message=f"Type '{exc.expected_phrase}' to archive these templates.",
            request_id=request_id,
        )
    except TemplateValidationError as exc:
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code='TEMPLATE_VALIDATION_ERROR',
            message=str(exc),
            request_id=request_id,
        )
    except TemplateLockedError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='TEMPLATE_LOCKED',
            message=str(exc),
            request_id=request_id,
        )
    return result


@router.post('/{template_id}/unarchive', status_code=status.HTTP_204_NO_CONTENT)
async def unarchive_template(
    request: Request,
    user: SessionUser,
    template_id: int,
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    try:
        await service.unarchive_template(
            university_id=user.university_id,
            template_id=template_id,
            user_id=user.id,
        )
    except TemplateNotFoundError:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='TEMPLATE_NOT_FOUND',
            message='Template not found.',
            request_id=request_id,
        )
    except TemplateLockedError as exc:
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='TEMPLATE_LOCKED',
            message=str(exc),
            request_id=request_id,
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post('/unarchive/batch', response_model=TemplatesBatchUnarchiveResponse)
async def unarchive_templates_batch(
    request: Request,
    user: SessionUser,
    payload: TemplatesBatchUnarchiveRequest,
    service: TemplatesService = Depends(get_templates_service),  # noqa: B008
) -> TemplatesBatchUnarchiveResponse | Response:
    access_denied = await _ensure_admin_access(request=request, user=user, service=service)
    if access_denied is not None:
        return access_denied
    request_id = getattr(request.state, 'request_id', None)
    try:
        result = await service.unarchive_templates_batch(
            university_id=user.university_id,
            user_id=user.id,
            payload=payload,
        )
    except TemplateNotFoundError:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='TEMPLATE_NOT_FOUND',
            message='Template not found.',
            request_id=request_id,
        )
    except TemplateValidationError as exc:
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code='TEMPLATE_VALIDATION_ERROR',
            message=str(exc),
            request_id=request_id,
        )
    return result
