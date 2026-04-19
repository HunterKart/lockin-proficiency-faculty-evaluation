from __future__ import annotations

import io
from typing import Annotated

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
from app.db.session import get_session
from app.models.role import RoleName
from app.models.user import User
from app.schemas.university_setup import (
    DepartmentCreateRequest,
    DepartmentRead,
    DepartmentsProgramsImportApplyRequest,
    DepartmentsProgramsImportSessionLookupResponse,
    DepartmentsProgramsImportSessionResponse,
    DepartmentsProgramsImportSessionRowsResponse,
    DepartmentsProgramsResponse,
    DepartmentUpdateRequest,
    EnrollmentClosedTermArchivePreviewResponse,
    EnrollmentClosedTermArchiveRequest,
    EnrollmentClosedTermArchiveResponse,
    EnrollmentCreateRequest,
    EnrollmentImportApplyRequest,
    EnrollmentImportSessionLookupResponse,
    EnrollmentImportSessionResponse,
    EnrollmentImportSessionRowsResponse,
    EnrollmentRead,
    EnrollmentsResponse,
    EnrollmentStudentOptionsResponse,
    EnrollmentSubjectOfferingOptionsResponse,
    EnrollmentTermDetailResponse,
    EnrollmentTermRecordsResponse,
    EnrollmentTermsResponse,
    EnrollmentUpdateRequest,
    HistoricalEvaluationArchiveGroupsResponse,
    HistoricalEvaluationsImportApplyRequest,
    HistoricalEvaluationsImportMetadata,
    HistoricalEvaluationsImportRevalidateRequest,
    HistoricalEvaluationsImportSessionLookupResponse,
    HistoricalEvaluationsImportSessionResponse,
    HistoricalEvaluationsImportSessionRowsResponse,
    MajorDepartmentCreateRequest,
    MajorDepartmentOption,
    MajorDepartmentUpdateRequest,
    ProgramCreateRequest,
    ProgramRead,
    ProgramUpdateRequest,
    SubjectCreateRequest,
    SubjectOfferingCreateRequest,
    SubjectOfferingFacultyOptionsResponse,
    SubjectOfferingRead,
    SubjectOfferingsImportApplyRequest,
    SubjectOfferingsImportSessionLookupResponse,
    SubjectOfferingsImportSessionResponse,
    SubjectOfferingsImportSessionRowsResponse,
    SubjectOfferingsResponse,
    SubjectOfferingSubjectOptionsResponse,
    SubjectOfferingUpdateRequest,
    SubjectRead,
    SubjectsImportApplyRequest,
    SubjectsImportSessionLookupResponse,
    SubjectsImportSessionResponse,
    SubjectsImportSessionRowsResponse,
    SubjectsResponse,
    SubjectUpdateRequest,
)
from app.schemas.university_setup_imports import (
    UniversitySetupImportDiscardResponse,
    UniversitySetupImportOverviewResponse,
    UniversitySetupReadinessResponse,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.university_setup import (
    UniversitySetupService,
    UniversitySetupServiceError,
)

router = APIRouter(
    prefix='/university-admin/university-setup',
    tags=['university-admin-university-setup'],
)

SessionUser = Annotated[User, Depends(require_session_user)]


async def _ensure_university_admin(
    *,
    request: Request,
    session: AsyncSession,
    user: User,
) -> Response | None:
    roles = await fetch_role_names(session, user.id)
    if RoleName.UNIVERSITY_ADMIN in roles:
        return None
    return error_response(
        status_code=status.HTTP_403_FORBIDDEN,
        code='FORBIDDEN',
        message='You are not allowed to manage university setup.',
        request_id=getattr(request.state, 'request_id', None),
    )


def _service_error_response(request: Request, exc: UniversitySetupServiceError) -> Response:
    return error_response(
        status_code=exc.status_code,
        code=exc.code,
        message=exc.message,
        request_id=getattr(request.state, 'request_id', None),
    )


@router.get('/departments-programs', response_model=DepartmentsProgramsResponse)
async def list_departments_programs(
    request: Request,
    user: SessionUser,
    q: str = Query(default=''),
    major_department_id: int | None = Query(default=None, alias='majorDepartmentId', ge=1),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, alias='pageSize', ge=1, le=100),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> DepartmentsProgramsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.list_departments_programs(
            university_id=user.university_id,
            search_query=q,
            major_department_id=major_department_id,
            page=page,
            page_size=page_size,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get('/enrollments', response_model=EnrollmentsResponse, deprecated=True)
async def list_enrollments(
    request: Request,
    user: SessionUser,
    q: str = Query(default=''),
    status_filter: str = Query(default='active', alias='status'),
    school_term_id: int | None = Query(default=None, alias='schoolTermId', ge=1),
    current_only: bool = Query(default=False, alias='currentOnly'),
    include_options: bool = Query(default=False, alias='includeOptions'),
    include_records: bool = Query(default=True, alias='includeRecords'),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, alias='pageSize', ge=1, le=100),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EnrollmentsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.list_enrollments(
            university_id=user.university_id,
            search_query=q,
            status_filter=status_filter,  # type: ignore[arg-type]
            school_term_id=school_term_id,
            current_only=current_only,
            include_options=include_options,
            include_records=include_records,
            page=page,
            page_size=page_size,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get('/enrollments/terms', response_model=EnrollmentTermsResponse)
async def list_enrollment_terms(
    request: Request,
    user: SessionUser,
    q: str = Query(default=''),
    term_state: str = Query(default='all', alias='termState'),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, alias='pageSize', ge=1, le=100),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EnrollmentTermsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.list_enrollment_terms(
            university_id=user.university_id,
            search_query=q,
            term_state=term_state,  # type: ignore[arg-type]
            page=page,
            page_size=page_size,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get('/enrollments/terms/{school_term_id}', response_model=EnrollmentTermDetailResponse)
async def get_enrollment_term_detail(
    school_term_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EnrollmentTermDetailResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.get_enrollment_term_detail(
            university_id=user.university_id,
            school_term_id=school_term_id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get(
    '/enrollments/terms/{school_term_id}/records',
    response_model=EnrollmentTermRecordsResponse,
)
async def list_enrollment_term_records(
    school_term_id: int,
    request: Request,
    user: SessionUser,
    q: str = Query(default=''),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, alias='pageSize', ge=1, le=100),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EnrollmentTermRecordsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.list_enrollment_term_records(
            university_id=user.university_id,
            school_term_id=school_term_id,
            search_query=q,
            page=page,
            page_size=page_size,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get(
    '/enrollments/student-options',
    response_model=EnrollmentStudentOptionsResponse,
    deprecated=True,
)
async def list_enrollment_student_options(
    request: Request,
    user: SessionUser,
    q: str = Query(default=''),
    limit: int = Query(default=25, ge=1, le=50),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EnrollmentStudentOptionsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return EnrollmentStudentOptionsResponse(
            students=await service.list_enrollment_student_options(
                university_id=user.university_id,
                search_query=q,
                limit=limit,
            )
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get(
    '/enrollments/subject-offering-options',
    response_model=EnrollmentSubjectOfferingOptionsResponse,
    deprecated=True,
)
async def list_enrollment_subject_offering_options(
    request: Request,
    user: SessionUser,
    q: str = Query(default=''),
    school_term_id: int | None = Query(default=None, alias='schoolTermId', ge=1),
    current_only: bool = Query(default=False, alias='currentOnly'),
    limit: int = Query(default=25, ge=1, le=50),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EnrollmentSubjectOfferingOptionsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return EnrollmentSubjectOfferingOptionsResponse(
            subject_offerings=await service.list_enrollment_subject_offering_options(
                university_id=user.university_id,
                search_query=q,
                school_term_id=school_term_id,
                current_only=current_only,
                limit=limit,
            )
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post(
    '/enrollments',
    response_model=EnrollmentRead,
    status_code=status.HTTP_201_CREATED,
    deprecated=True,
)
async def create_enrollment(
    request: Request,
    user: SessionUser,
    payload: EnrollmentCreateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EnrollmentRead | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.create_enrollment(university_id=user.university_id, payload=payload)
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get(
    '/enrollments/closed-term-archive-preview',
    response_model=EnrollmentClosedTermArchivePreviewResponse,
    deprecated=True,
)
async def preview_closed_term_enrollment_archive(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EnrollmentClosedTermArchivePreviewResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.preview_closed_term_enrollment_archive(
            university_id=user.university_id
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post(
    '/enrollments/closed-term-archive',
    response_model=EnrollmentClosedTermArchiveResponse,
    deprecated=True,
)
async def archive_closed_term_enrollments(
    request: Request,
    user: SessionUser,
    payload: EnrollmentClosedTermArchiveRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EnrollmentClosedTermArchiveResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.archive_closed_term_enrollments(
            university_id=user.university_id,
            school_term_id=payload.school_term_id,
            actor_user_id=user.id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.patch('/enrollments/{enrollment_id}', response_model=EnrollmentRead, deprecated=True)
async def update_enrollment(
    enrollment_id: int,
    request: Request,
    user: SessionUser,
    payload: EnrollmentUpdateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EnrollmentRead | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.update_enrollment(
            university_id=user.university_id,
            enrollment_id=enrollment_id,
            payload=payload,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.delete(
    '/enrollments/{enrollment_id}',
    status_code=status.HTTP_204_NO_CONTENT,
    deprecated=True,
)
async def archive_enrollment(
    enrollment_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        await service.archive_enrollment(
            university_id=user.university_id,
            enrollment_id=enrollment_id,
            actor_user_id=user.id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    '/enrollments/{enrollment_id}/restore',
    response_model=EnrollmentRead,
    deprecated=True,
)
async def restore_enrollment(
    enrollment_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EnrollmentRead | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.restore_enrollment(
            university_id=user.university_id,
            enrollment_id=enrollment_id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get('/import-sessions', response_model=UniversitySetupImportOverviewResponse)
async def list_university_setup_import_sessions(
    request: Request,
    user: SessionUser,
    import_type: str = Query(default='all', alias='type'),
    status_filter: str = Query(default='all', alias='status'),
    q: str = Query(default=''),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=5, alias='pageSize', ge=1, le=100),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversitySetupImportOverviewResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.list_import_sessions_overview(
            university_id=user.university_id,
            import_type=import_type,
            status=status_filter,
            search_query=q,
            page=page,
            page_size=page_size,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post(
    '/enrollments/import/analyze',
    response_model=EnrollmentImportSessionResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def analyze_enrollment_import(
    request: Request,
    user: SessionUser,
    file: UploadFile = File(...),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EnrollmentImportSessionResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.analyze_enrollment_import_async(
            university_id=user.university_id,
            created_by_user_id=user.id,
            file=file,
            request_id=getattr(request.state, 'request_id', None),
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get(
    '/enrollments/import/sessions/active',
    response_model=EnrollmentImportSessionLookupResponse,
)
async def get_active_enrollment_import_session(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EnrollmentImportSessionLookupResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    return await service.get_active_enrollment_import_session(university_id=user.university_id)


@router.get(
    '/enrollments/import/sessions/{session_id}',
    response_model=EnrollmentImportSessionResponse,
)
async def get_enrollment_import_session(
    session_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EnrollmentImportSessionResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.get_enrollment_import_session(
            university_id=user.university_id,
            session_id=session_id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.delete(
    '/enrollments/import/sessions/{session_id}',
    response_model=UniversitySetupImportDiscardResponse,
)
async def discard_enrollment_import_session(
    session_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversitySetupImportDiscardResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        discarded_session_id = await service.discard_enrollment_import_session(
            university_id=user.university_id,
            session_id=session_id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)
    return UniversitySetupImportDiscardResponse(session_id=discarded_session_id, discarded=True)


@router.get(
    '/enrollments/import/sessions/{session_id}/rows',
    response_model=EnrollmentImportSessionRowsResponse,
)
async def list_enrollment_import_session_rows(
    session_id: int,
    request: Request,
    user: SessionUser,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=5, alias='pageSize', ge=1, le=100),
    row_status: str = Query(default='all', alias='status'),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EnrollmentImportSessionRowsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.list_enrollment_import_session_rows(
            university_id=user.university_id,
            session_id=session_id,
            page=page,
            page_size=page_size,
            status_filter=row_status,  # type: ignore[arg-type]
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post(
    '/enrollments/import/apply',
    response_model=EnrollmentImportSessionResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def apply_enrollment_import(
    request: Request,
    user: SessionUser,
    payload: EnrollmentImportApplyRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EnrollmentImportSessionResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.apply_enrollment_import_async(
            university_id=user.university_id,
            payload=payload,
            request_id=getattr(request.state, 'request_id', None),
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get(
    '/historical-evaluations/archives',
    response_model=HistoricalEvaluationArchiveGroupsResponse,
)
async def list_historical_evaluation_archives(
    request: Request,
    user: SessionUser,
    q: str = Query(default=''),
    academic_year: str = Query(default='all', alias='academicYear'),
    semester: str = Query(default='all'),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, alias='pageSize', ge=1, le=100),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> HistoricalEvaluationArchiveGroupsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.list_historical_evaluation_archives(
            university_id=user.university_id,
            search_query=q,
            academic_year_filter=academic_year,
            semester_filter=semester,
            page=page,
            page_size=page_size,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get('/historical-evaluations/import-template')
async def download_historical_evaluations_import_template(
    request: Request,
    user: SessionUser,
    template_id: int,
    template_version_number: int,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        (
            payload,
            filename,
        ) = await service.download_historical_evaluations_import_template(
            university_id=user.university_id,
            template_id=template_id,
            template_version_number=template_version_number,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)

    response = StreamingResponse(
        io.BytesIO(payload),
        media_type='text/csv; charset=utf-8',
    )
    response.headers['Content-Disposition'] = f'attachment; filename="{filename}"'
    return response


@router.post(
    '/historical-evaluations/import/analyze',
    response_model=HistoricalEvaluationsImportSessionResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def analyze_historical_evaluations_import(
    request: Request,
    user: SessionUser,
    source_label: Annotated[str, Form()],
    academic_year_label: Annotated[str, Form()],
    semester_label: Annotated[str, Form()],
    major_department_id: Annotated[int, Form()],
    template_id: Annotated[int, Form()],
    template_version_number: Annotated[int, Form()],
    file: Annotated[UploadFile, File(...)],
    group_id: Annotated[str | None, Form()] = None,
    import_mode: Annotated[str, Form()] = 'students_only',
    evaluator_source: Annotated[str, Form()] = 'student',
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> HistoricalEvaluationsImportSessionResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        metadata = HistoricalEvaluationsImportMetadata(
            source_label=source_label,
            academic_year_label=academic_year_label,
            semester_label=semester_label,
            major_department_id=major_department_id,
            group_id=group_id,
            import_mode=import_mode,
            evaluator_source=evaluator_source,
            template_id=template_id,
            template_version_number=template_version_number,
        )
        return await service.analyze_historical_evaluations_import(
            university_id=user.university_id,
            created_by_user_id=user.id,
            metadata=metadata,
            file=file,
            request_id=getattr(request.state, 'request_id', None),
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get(
    '/historical-evaluations/import/sessions/active',
    response_model=HistoricalEvaluationsImportSessionLookupResponse,
)
async def get_active_historical_evaluations_import_session(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> HistoricalEvaluationsImportSessionLookupResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    return await service.get_active_historical_import_session(university_id=user.university_id)


@router.get(
    '/historical-evaluations/import/sessions/{session_id}',
    response_model=HistoricalEvaluationsImportSessionResponse,
)
async def get_historical_evaluations_import_session(
    session_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> HistoricalEvaluationsImportSessionResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.get_historical_import_session(
            university_id=user.university_id,
            session_id=session_id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.delete(
    '/historical-evaluations/import/sessions/{session_id}',
    response_model=UniversitySetupImportDiscardResponse,
)
async def discard_historical_evaluations_import_session(
    session_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversitySetupImportDiscardResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        discarded_session_id = await service.discard_historical_import_session(
            university_id=user.university_id,
            session_id=session_id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)
    return UniversitySetupImportDiscardResponse(session_id=discarded_session_id, discarded=True)


@router.get(
    '/historical-evaluations/import/sessions/{session_id}/rows',
    response_model=HistoricalEvaluationsImportSessionRowsResponse,
)
async def list_historical_evaluations_import_session_rows(
    session_id: int,
    request: Request,
    user: SessionUser,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=5, alias='pageSize', ge=1, le=100),
    row_status: str = Query(default='all', alias='status'),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> HistoricalEvaluationsImportSessionRowsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.list_historical_import_session_rows(
            university_id=user.university_id,
            session_id=session_id,
            page=page,
            page_size=page_size,
            status_filter=row_status,  # type: ignore[arg-type]
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post(
    '/historical-evaluations/import/revalidate',
    response_model=HistoricalEvaluationsImportSessionResponse,
)
async def revalidate_historical_evaluations_import(
    request: Request,
    user: SessionUser,
    payload: HistoricalEvaluationsImportRevalidateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> HistoricalEvaluationsImportSessionResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.revalidate_historical_evaluations_import(
            university_id=user.university_id,
            payload=payload,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post(
    '/historical-evaluations/import/apply',
    response_model=HistoricalEvaluationsImportSessionResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def apply_historical_evaluations_import(
    request: Request,
    user: SessionUser,
    payload: HistoricalEvaluationsImportApplyRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> HistoricalEvaluationsImportSessionResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.apply_historical_evaluations_import(
            university_id=user.university_id,
            payload=payload,
            request_id=getattr(request.state, 'request_id', None),
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get('/historical-evaluations/archives/{archive_id}/download')
async def download_historical_evaluation_archive(
    archive_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        payload, filename = await service.export_historical_evaluation_archive_csv(
            university_id=user.university_id,
            archive_id=archive_id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)

    response = StreamingResponse(
        io.BytesIO(payload),
        media_type='text/csv; charset=utf-8',
    )
    response.headers['Content-Disposition'] = f'attachment; filename="{filename}"'
    return response


@router.get('/historical-evaluations/archive-groups/download')
async def download_historical_evaluation_archive_group(
    request: Request,
    user: SessionUser,
    academic_year: str = Query(..., alias='academicYear'),
    semester: str = Query(...),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        payload, filename = await service.export_historical_evaluation_archive_group_zip(
            university_id=user.university_id,
            academic_year_label=academic_year,
            semester_label=semester,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)

    response = StreamingResponse(
        io.BytesIO(payload),
        media_type='application/zip',
    )
    response.headers['Content-Disposition'] = f'attachment; filename="{filename}"'
    return response


@router.post(
    '/departments-programs/import/analyze',
    response_model=DepartmentsProgramsImportSessionResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def analyze_departments_programs_import(
    request: Request,
    user: SessionUser,
    file: UploadFile = File(...),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> DepartmentsProgramsImportSessionResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.analyze_departments_programs_import_async(
            university_id=user.university_id,
            created_by_user_id=user.id,
            file=file,
            request_id=getattr(request.state, 'request_id', None),
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post(
    '/departments-programs/import/apply',
    response_model=DepartmentsProgramsImportSessionResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def apply_departments_programs_import(
    request: Request,
    user: SessionUser,
    payload: DepartmentsProgramsImportApplyRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> DepartmentsProgramsImportSessionResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.apply_departments_programs_import_async(
            university_id=user.university_id,
            payload=payload,
            request_id=getattr(request.state, 'request_id', None),
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get(
    '/departments-programs/import/sessions/active',
    response_model=DepartmentsProgramsImportSessionLookupResponse,
)
async def get_active_departments_programs_import_session(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> DepartmentsProgramsImportSessionLookupResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    return await service.get_active_departments_programs_import_session(
        university_id=user.university_id
    )


@router.get(
    '/departments-programs/import/sessions/{session_id}',
    response_model=DepartmentsProgramsImportSessionResponse,
)
async def get_departments_programs_import_session(
    session_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> DepartmentsProgramsImportSessionResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.get_departments_programs_import_session(
            university_id=user.university_id,
            session_id=session_id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.delete(
    '/departments-programs/import/sessions/{session_id}',
    response_model=UniversitySetupImportDiscardResponse,
)
async def discard_departments_programs_import_session(
    session_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversitySetupImportDiscardResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        discarded_session_id = await service.discard_departments_programs_import_session(
            university_id=user.university_id,
            session_id=session_id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)
    return UniversitySetupImportDiscardResponse(session_id=discarded_session_id, discarded=True)


@router.get(
    '/departments-programs/import/sessions/{session_id}/rows',
    response_model=DepartmentsProgramsImportSessionRowsResponse,
)
async def list_departments_programs_import_session_rows(
    session_id: int,
    request: Request,
    user: SessionUser,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=5, alias='pageSize', ge=1, le=100),
    row_status: str = Query(default='all', alias='status'),
    row_type: str = Query(default='all', alias='rowType'),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> DepartmentsProgramsImportSessionRowsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.list_departments_programs_import_session_rows(
            university_id=user.university_id,
            session_id=session_id,
            page=page,
            page_size=page_size,
            status_filter=row_status,  # type: ignore[arg-type]
            row_type_filter=row_type,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post(
    '/major-departments',
    response_model=MajorDepartmentOption,
    status_code=status.HTTP_201_CREATED,
)
async def create_major_department(
    request: Request,
    user: SessionUser,
    payload: MajorDepartmentCreateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> MajorDepartmentOption | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.create_major_department(
            university_id=user.university_id, payload=payload
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.patch('/major-departments/{major_department_id}', response_model=MajorDepartmentOption)
async def update_major_department(
    major_department_id: int,
    request: Request,
    user: SessionUser,
    payload: MajorDepartmentUpdateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> MajorDepartmentOption | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.update_major_department(
            university_id=user.university_id,
            major_department_id=major_department_id,
            payload=payload,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.delete('/major-departments/{major_department_id}', status_code=status.HTTP_204_NO_CONTENT)
async def delete_major_department(
    major_department_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        await service.delete_major_department(
            university_id=user.university_id,
            major_department_id=major_department_id,
            actor_user_id=user.id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get('/departments/{department_id}', response_model=DepartmentRead)
async def get_department(
    department_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> DepartmentRead | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.get_department(
            university_id=user.university_id, department_id=department_id
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post('/departments', response_model=DepartmentRead, status_code=status.HTTP_201_CREATED)
async def create_department(
    request: Request,
    user: SessionUser,
    payload: DepartmentCreateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> DepartmentRead | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.create_department(university_id=user.university_id, payload=payload)
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.patch('/departments/{department_id}', response_model=DepartmentRead)
async def update_department(
    department_id: int,
    request: Request,
    user: SessionUser,
    payload: DepartmentUpdateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> DepartmentRead | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.update_department(
            university_id=user.university_id,
            department_id=department_id,
            payload=payload,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.delete('/departments/{department_id}', status_code=status.HTTP_204_NO_CONTENT)
async def delete_department(
    department_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        await service.delete_department(
            university_id=user.university_id,
            department_id=department_id,
            actor_user_id=user.id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    '/departments/{department_id}/programs',
    response_model=ProgramRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_program(
    department_id: int,
    request: Request,
    user: SessionUser,
    payload: ProgramCreateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> ProgramRead | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.create_program(
            university_id=user.university_id,
            department_id=department_id,
            payload=payload,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.patch('/programs/{program_id}', response_model=ProgramRead)
async def update_program(
    program_id: int,
    request: Request,
    user: SessionUser,
    payload: ProgramUpdateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> ProgramRead | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.update_program(
            university_id=user.university_id,
            program_id=program_id,
            payload=payload,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.delete('/programs/{program_id}', status_code=status.HTTP_204_NO_CONTENT)
async def delete_program(
    program_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        await service.delete_program(
            university_id=user.university_id,
            program_id=program_id,
            actor_user_id=user.id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get('/subjects', response_model=SubjectsResponse)
async def list_subjects(
    request: Request,
    user: SessionUser,
    q: str = Query(default=''),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, alias='pageSize', ge=1, le=100),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.list_subjects(
            university_id=user.university_id,
            search_query=q,
            page=page,
            page_size=page_size,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post(
    '/subjects/import/analyze',
    response_model=SubjectsImportSessionResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def analyze_subjects_import(
    request: Request,
    user: SessionUser,
    file: UploadFile = File(...),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectsImportSessionResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.analyze_subjects_import_async(
            university_id=user.university_id,
            created_by_user_id=user.id,
            file=file,
            request_id=getattr(request.state, 'request_id', None),
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get(
    '/subjects/import/sessions/active',
    response_model=SubjectsImportSessionLookupResponse,
)
async def get_active_subjects_import_session(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectsImportSessionLookupResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    return await service.get_active_subjects_import_session(university_id=user.university_id)


@router.get(
    '/subjects/import/sessions/{session_id}',
    response_model=SubjectsImportSessionResponse,
)
async def get_subjects_import_session(
    session_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectsImportSessionResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.get_subjects_import_session(
            university_id=user.university_id,
            session_id=session_id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.delete(
    '/subjects/import/sessions/{session_id}',
    response_model=UniversitySetupImportDiscardResponse,
)
async def discard_subjects_import_session(
    session_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversitySetupImportDiscardResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        discarded_session_id = await service.discard_subjects_import_session(
            university_id=user.university_id,
            session_id=session_id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)
    return UniversitySetupImportDiscardResponse(session_id=discarded_session_id, discarded=True)


@router.get(
    '/subjects/import/sessions/{session_id}/rows',
    response_model=SubjectsImportSessionRowsResponse,
)
async def list_subjects_import_session_rows(
    session_id: int,
    request: Request,
    user: SessionUser,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=5, alias='pageSize', ge=1, le=100),
    row_status: str = Query(default='all', alias='status'),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectsImportSessionRowsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.list_subjects_import_session_rows(
            university_id=user.university_id,
            session_id=session_id,
            page=page,
            page_size=page_size,
            status_filter=row_status,  # type: ignore[arg-type]
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post(
    '/subjects/import/apply',
    response_model=SubjectsImportSessionResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def apply_subjects_import(
    request: Request,
    user: SessionUser,
    payload: SubjectsImportApplyRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectsImportSessionResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.apply_subjects_import_async(
            university_id=user.university_id,
            payload=payload,
            request_id=getattr(request.state, 'request_id', None),
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post('/subjects', response_model=SubjectRead, status_code=status.HTTP_201_CREATED)
async def create_subject(
    request: Request,
    user: SessionUser,
    payload: SubjectCreateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectRead | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.create_subject(university_id=user.university_id, payload=payload)
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.patch('/subjects/{subject_id}', response_model=SubjectRead)
async def update_subject(
    subject_id: int,
    request: Request,
    user: SessionUser,
    payload: SubjectUpdateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectRead | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.update_subject(
            university_id=user.university_id,
            subject_id=subject_id,
            payload=payload,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.delete('/subjects/{subject_id}', status_code=status.HTTP_204_NO_CONTENT)
async def delete_subject(
    subject_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        await service.delete_subject(
            university_id=user.university_id,
            subject_id=subject_id,
            actor_user_id=user.id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get('/subject-offerings', response_model=SubjectOfferingsResponse)
async def list_subject_offerings(
    request: Request,
    user: SessionUser,
    q: str = Query(default=''),
    subject_id: int | None = Query(default=None, alias='subjectId', ge=1),
    faculty_id: int | None = Query(default=None, alias='facultyId', ge=1),
    school_term_id: int | None = Query(default=None, alias='schoolTermId', ge=1),
    current_only: bool = Query(default=False, alias='currentOnly'),
    include_options: bool = Query(default=False, alias='includeOptions'),
    include_records: bool = Query(default=True, alias='includeRecords'),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, alias='pageSize', ge=1, le=100),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectOfferingsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.list_subject_offerings(
            university_id=user.university_id,
            search_query=q,
            subject_id=subject_id,
            faculty_id=faculty_id,
            school_term_id=school_term_id,
            current_only=current_only,
            include_options=include_options,
            include_records=include_records,
            page=page,
            page_size=page_size,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get(
    '/subject-offerings/subject-options',
    response_model=SubjectOfferingSubjectOptionsResponse,
)
async def list_subject_offering_subject_options(
    request: Request,
    user: SessionUser,
    q: str = Query(default=''),
    limit: int = Query(default=25, ge=1, le=50),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectOfferingSubjectOptionsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return SubjectOfferingSubjectOptionsResponse(
            subjects=await service.list_subject_offering_subject_options(
                university_id=user.university_id,
                search_query=q,
                limit=limit,
            )
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get(
    '/subject-offerings/faculty-options',
    response_model=SubjectOfferingFacultyOptionsResponse,
)
async def list_subject_offering_faculty_options(
    request: Request,
    user: SessionUser,
    q: str = Query(default=''),
    limit: int = Query(default=25, ge=1, le=50),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectOfferingFacultyOptionsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return SubjectOfferingFacultyOptionsResponse(
            faculty=await service.list_subject_offering_faculty_options(
                university_id=user.university_id,
                search_query=q,
                limit=limit,
            )
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post(
    '/subject-offerings/import/analyze',
    response_model=SubjectOfferingsImportSessionResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def analyze_subject_offerings_import(
    request: Request,
    user: SessionUser,
    file: UploadFile = File(...),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectOfferingsImportSessionResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.analyze_subject_offerings_import_async(
            university_id=user.university_id,
            created_by_user_id=user.id,
            file=file,
            request_id=getattr(request.state, 'request_id', None),
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get(
    '/subject-offerings/import/sessions/active',
    response_model=SubjectOfferingsImportSessionLookupResponse,
)
async def get_active_subject_offerings_import_session(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectOfferingsImportSessionLookupResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    return await service.get_active_subject_offerings_import_session(
        university_id=user.university_id
    )


@router.get(
    '/subject-offerings/import/sessions/{session_id}',
    response_model=SubjectOfferingsImportSessionResponse,
)
async def get_subject_offerings_import_session(
    session_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectOfferingsImportSessionResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.get_subject_offerings_import_session(
            university_id=user.university_id,
            session_id=session_id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.delete(
    '/subject-offerings/import/sessions/{session_id}',
    response_model=UniversitySetupImportDiscardResponse,
)
async def discard_subject_offerings_import_session(
    session_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversitySetupImportDiscardResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        discarded_session_id = await service.discard_subject_offerings_import_session(
            university_id=user.university_id,
            session_id=session_id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)
    return UniversitySetupImportDiscardResponse(session_id=discarded_session_id, discarded=True)


@router.get(
    '/subject-offerings/import/sessions/{session_id}/rows',
    response_model=SubjectOfferingsImportSessionRowsResponse,
)
async def list_subject_offerings_import_session_rows(
    session_id: int,
    request: Request,
    user: SessionUser,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, alias='pageSize', ge=1, le=100),
    row_status: str = Query(default='all', alias='status'),
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectOfferingsImportSessionRowsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.list_subject_offerings_import_session_rows(
            university_id=user.university_id,
            session_id=session_id,
            page=page,
            page_size=page_size,
            status_filter=row_status,  # type: ignore[arg-type]
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post(
    '/subject-offerings/import/apply',
    response_model=SubjectOfferingsImportSessionResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def apply_subject_offerings_import(
    request: Request,
    user: SessionUser,
    payload: SubjectOfferingsImportApplyRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectOfferingsImportSessionResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.apply_subject_offerings_import_async(
            university_id=user.university_id,
            payload=payload,
            request_id=getattr(request.state, 'request_id', None),
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post(
    '/subject-offerings',
    response_model=SubjectOfferingRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_subject_offering(
    request: Request,
    user: SessionUser,
    payload: SubjectOfferingCreateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectOfferingRead | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.create_subject_offering(
            university_id=user.university_id, payload=payload
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.patch('/subject-offerings/{offering_id}', response_model=SubjectOfferingRead)
async def update_subject_offering(
    offering_id: int,
    request: Request,
    user: SessionUser,
    payload: SubjectOfferingUpdateRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectOfferingRead | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.update_subject_offering(
            university_id=user.university_id,
            offering_id=offering_id,
            payload=payload,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.delete('/subject-offerings/{offering_id}', status_code=status.HTTP_204_NO_CONTENT)
async def delete_subject_offering(
    offering_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        await service.delete_subject_offering(
            university_id=user.university_id,
            offering_id=offering_id,
            actor_user_id=user.id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get('/readiness', response_model=UniversitySetupReadinessResponse)
async def get_university_setup_readiness(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> UniversitySetupReadinessResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.get_setup_readiness(university_id=user.university_id)
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)
