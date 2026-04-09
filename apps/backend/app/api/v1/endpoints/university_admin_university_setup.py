from __future__ import annotations

import io
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Request, Response, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.db.session import get_session
from app.models.role import RoleName
from app.models.user import User
from app.schemas.university_setup import (
    DepartmentCreateRequest,
    DepartmentRead,
    DepartmentsProgramsImportAnalyzeResponse,
    DepartmentsProgramsImportApplyRequest,
    DepartmentsProgramsImportApplyResponse,
    DepartmentsProgramsResponse,
    DepartmentUpdateRequest,
    EnrollmentImportAnalyzeResponse,
    EnrollmentImportApplyRequest,
    EnrollmentImportApplyResponse,
    EnrollmentImportBatchesResponse,
    HistoricalEvaluationArchivesResponse,
    HistoricalEvaluationsImportAnalyzeResponse,
    HistoricalEvaluationsImportApplyRequest,
    HistoricalEvaluationsImportApplyResponse,
    HistoricalEvaluationsImportMetadata,
    MajorDepartmentCreateRequest,
    MajorDepartmentOption,
    MajorDepartmentUpdateRequest,
    ProgramCreateRequest,
    ProgramRead,
    ProgramUpdateRequest,
    SubjectCreateRequest,
    SubjectOfferingCreateRequest,
    SubjectOfferingRead,
    SubjectOfferingsImportAnalyzeResponse,
    SubjectOfferingsImportApplyRequest,
    SubjectOfferingsImportApplyResponse,
    SubjectOfferingsResponse,
    SubjectOfferingUpdateRequest,
    SubjectRead,
    SubjectsImportAnalyzeResponse,
    SubjectsImportApplyRequest,
    SubjectsImportApplyResponse,
    SubjectsResponse,
    SubjectUpdateRequest,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.university_setup import UniversitySetupService, UniversitySetupServiceError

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
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> DepartmentsProgramsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.list_departments_programs(university_id=user.university_id)
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get('/enrollments/import-batches', response_model=EnrollmentImportBatchesResponse)
async def list_enrollment_import_batches(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EnrollmentImportBatchesResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.list_enrollment_import_batches(university_id=user.university_id)
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post('/enrollments/import/analyze', response_model=EnrollmentImportAnalyzeResponse)
async def analyze_enrollment_import(
    request: Request,
    user: SessionUser,
    file: UploadFile = File(...),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EnrollmentImportAnalyzeResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.analyze_enrollment_import(
            university_id=user.university_id,
            file=file,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post('/enrollments/import/apply', response_model=EnrollmentImportApplyResponse)
async def apply_enrollment_import(
    request: Request,
    user: SessionUser,
    payload: EnrollmentImportApplyRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EnrollmentImportApplyResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.apply_enrollment_import(
            university_id=user.university_id,
            payload=payload,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.get('/enrollments/import-batches/{batch_id}/download')
async def download_enrollment_import_batch(
    batch_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        payload, filename = await service.export_enrollment_import_batch_csv(
            university_id=user.university_id,
            batch_id=batch_id,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)

    response = StreamingResponse(
        io.BytesIO(payload),
        media_type='text/csv; charset=utf-8',
    )
    response.headers['Content-Disposition'] = f'attachment; filename="{filename}"'
    return response


@router.get('/historical-evaluations/archives', response_model=HistoricalEvaluationArchivesResponse)
async def list_historical_evaluation_archives(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> HistoricalEvaluationArchivesResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.list_historical_evaluation_archives(university_id=user.university_id)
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
        payload, filename = await service.download_historical_evaluations_import_template(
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
    response_model=HistoricalEvaluationsImportAnalyzeResponse,
)
async def analyze_historical_evaluations_import(
    request: Request,
    user: SessionUser,
    source_label: Annotated[str, Form()],
    education_level: Annotated[str, Form()],
    academic_year_label: Annotated[str, Form()],
    template_id: Annotated[int, Form()],
    template_version_number: Annotated[int, Form()],
    file: Annotated[UploadFile, File(...)],
    scope_level: Annotated[str, Form()] = 'semester',
    semester_label: Annotated[str | None, Form()] = None,
    assessment_period_label: Annotated[str | None, Form()] = None,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> HistoricalEvaluationsImportAnalyzeResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        metadata = HistoricalEvaluationsImportMetadata(
            source_label=source_label,
            education_level=education_level,
            scope_level=scope_level,
            academic_year_label=academic_year_label,
            semester_label=semester_label,
            assessment_period_label=assessment_period_label,
            template_id=template_id,
            template_version_number=template_version_number,
        )
        return await service.analyze_historical_evaluations_import(
            university_id=user.university_id,
            metadata=metadata,
            file=file,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post(
    '/historical-evaluations/import/apply',
    response_model=HistoricalEvaluationsImportApplyResponse,
)
async def apply_historical_evaluations_import(
    request: Request,
    user: SessionUser,
    payload: HistoricalEvaluationsImportApplyRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> HistoricalEvaluationsImportApplyResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.apply_historical_evaluations_import(
            university_id=user.university_id,
            created_by_user_id=user.id,
            payload=payload,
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


@router.post(
    '/departments-programs/import/analyze', response_model=DepartmentsProgramsImportAnalyzeResponse
)
async def analyze_departments_programs_import(
    request: Request,
    user: SessionUser,
    file: UploadFile = File(...),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> DepartmentsProgramsImportAnalyzeResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.analyze_departments_programs_import(
            university_id=user.university_id,
            file=file,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post(
    '/departments-programs/import/apply', response_model=DepartmentsProgramsImportApplyResponse
)
async def apply_departments_programs_import(
    request: Request,
    user: SessionUser,
    payload: DepartmentsProgramsImportApplyRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> DepartmentsProgramsImportApplyResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.apply_departments_programs_import(
            university_id=user.university_id,
            payload=payload,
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
            university_id=user.university_id, department_id=department_id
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
        await service.delete_program(university_id=user.university_id, program_id=program_id)
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get('/subjects', response_model=SubjectsResponse)
async def list_subjects(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.list_subjects(university_id=user.university_id)
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post('/subjects/import/analyze', response_model=SubjectsImportAnalyzeResponse)
async def analyze_subjects_import(
    request: Request,
    user: SessionUser,
    file: UploadFile = File(...),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectsImportAnalyzeResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.analyze_subjects_import(university_id=user.university_id, file=file)
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post('/subjects/import/apply', response_model=SubjectsImportApplyResponse)
async def apply_subjects_import(
    request: Request,
    user: SessionUser,
    payload: SubjectsImportApplyRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectsImportApplyResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.apply_subjects_import(
            university_id=user.university_id, payload=payload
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
        await service.delete_subject(university_id=user.university_id, subject_id=subject_id)
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get('/subject-offerings', response_model=SubjectOfferingsResponse)
async def list_subject_offerings(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectOfferingsResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.list_subject_offerings(university_id=user.university_id)
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post(
    '/subject-offerings/import/analyze', response_model=SubjectOfferingsImportAnalyzeResponse
)
async def analyze_subject_offerings_import(
    request: Request,
    user: SessionUser,
    file: UploadFile = File(...),  # noqa: B008
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectOfferingsImportAnalyzeResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.analyze_subject_offerings_import(
            university_id=user.university_id,
            file=file,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post('/subject-offerings/import/apply', response_model=SubjectOfferingsImportApplyResponse)
async def apply_subject_offerings_import(
    request: Request,
    user: SessionUser,
    payload: SubjectOfferingsImportApplyRequest,
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> SubjectOfferingsImportApplyResponse | Response:
    denied = await _ensure_university_admin(request=request, session=session, user=user)
    if denied is not None:
        return denied
    service = UniversitySetupService(session)
    try:
        return await service.apply_subject_offerings_import(
            university_id=user.university_id,
            payload=payload,
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)


@router.post(
    '/subject-offerings', response_model=SubjectOfferingRead, status_code=status.HTTP_201_CREATED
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
            university_id=user.university_id, offering_id=offering_id
        )
    except UniversitySetupServiceError as exc:
        return _service_error_response(request, exc)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
