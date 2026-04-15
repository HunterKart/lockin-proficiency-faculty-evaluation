from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.db.session import get_session
from app.models.evaluations import IntendedEvaluator
from app.models.role import RoleName
from app.models.user import User
from app.schemas.evaluations.execution import (
    EvaluationDraftDiscardResult,
    EvaluationDraftState,
    EvaluationDraftUpsertRequest,
    EvaluationExecutionOverviewResult,
    EvaluationHistoryDetail,
    EvaluationHistoryListResult,
    EvaluationPendingDetail,
    EvaluationPendingListResult,
    EvaluationSubmitRequest,
    EvaluationSubmitResult,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.evaluations.execution import (
    EvaluationAccessDeniedError,
    EvaluationConflictError,
    EvaluationExecutionService,
    EvaluationNotFoundError,
    EvaluationValidationError,
)

router = APIRouter(prefix='/me/evaluations', tags=['My Evaluations'])

SessionUser = Annotated[User, Depends(require_session_user)]
ExecutionRoleQuery = Literal['student', 'department_head']
ExecutionRoleParam = Annotated[ExecutionRoleQuery, Query()]
ROLE_NAME_BY_EVALUATOR = {
    IntendedEvaluator.STUDENT: RoleName.STUDENT,
    IntendedEvaluator.DEPARTMENT_HEAD: RoleName.DEPARTMENT_HEAD,
}


def get_execution_service(
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EvaluationExecutionService:
    from app.core.config import get_settings

    return EvaluationExecutionService(session=session, settings=get_settings())


async def _require_requested_role(
    *,
    request: Request,
    session: AsyncSession,
    user: User,
    evaluator_role: IntendedEvaluator,
) -> Response | None:
    role_names = await fetch_role_names(session, user.id)
    if ROLE_NAME_BY_EVALUATOR[evaluator_role] in role_names:
        return None
    return error_response(
        status_code=status.HTTP_403_FORBIDDEN,
        code='FORBIDDEN',
        message='You are not allowed to use this evaluator role.',
        request_id=getattr(request.state, 'request_id', None),
    )


async def _allowed_execution_roles(
    session: AsyncSession,
    user: User,
) -> tuple[IntendedEvaluator, ...]:
    role_names = await fetch_role_names(session, user.id)
    allowed_roles: list[IntendedEvaluator] = []
    if RoleName.STUDENT in role_names:
        allowed_roles.append(IntendedEvaluator.STUDENT)
    if RoleName.DEPARTMENT_HEAD in role_names:
        allowed_roles.append(IntendedEvaluator.DEPARTMENT_HEAD)
    return tuple(allowed_roles)


def _execution_error_response(request: Request, exc: Exception) -> Response:
    request_id = getattr(request.state, 'request_id', None)
    if isinstance(exc, EvaluationNotFoundError):
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='EVALUATION_NOT_FOUND',
            message=str(exc),
            request_id=request_id,
        )
    if isinstance(exc, EvaluationConflictError):
        return error_response(
            status_code=status.HTTP_409_CONFLICT,
            code='EVALUATION_CONFLICT',
            message=str(exc),
            request_id=request_id,
        )
    if isinstance(exc, EvaluationValidationError):
        return error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code='EVALUATION_VALIDATION',
            message=str(exc),
            request_id=request_id,
        )
    if isinstance(exc, EvaluationAccessDeniedError):
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message=str(exc),
            request_id=request_id,
        )
    raise exc


async def _resolve_pending_detail(
    *,
    service: EvaluationExecutionService,
    university_id: int,
    evaluator_id: int,
    allowed_roles: tuple[IntendedEvaluator, ...],
    evaluation_id: int,
) -> EvaluationPendingDetail:
    not_found_error: EvaluationNotFoundError | None = None
    for evaluator_role in allowed_roles:
        try:
            return await service.get_pending_detail(
                university_id=university_id,
                evaluator_id=evaluator_id,
                evaluator_role=evaluator_role,
                evaluation_id=evaluation_id,
            )
        except EvaluationNotFoundError as exc:
            not_found_error = exc
    raise not_found_error or EvaluationNotFoundError('Evaluation task not found.')


async def _resolve_history_detail(
    *,
    service: EvaluationExecutionService,
    university_id: int,
    evaluator_id: int,
    allowed_roles: tuple[IntendedEvaluator, ...],
    submission_id: int,
) -> EvaluationHistoryDetail:
    not_found_error: EvaluationNotFoundError | None = None
    for evaluator_role in allowed_roles:
        try:
            return await service.get_history_detail(
                university_id=university_id,
                evaluator_id=evaluator_id,
                evaluator_role=evaluator_role,
                submission_id=submission_id,
            )
        except EvaluationNotFoundError as exc:
            not_found_error = exc
    raise not_found_error or EvaluationNotFoundError('Evaluation submission not found.')


@router.get('/pending', response_model=EvaluationPendingListResult)
async def list_pending_evaluations(
    request: Request,
    user: SessionUser,
    role: ExecutionRoleParam,
    service: EvaluationExecutionService = Depends(get_execution_service),  # noqa: B008
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    q: str | None = Query(default=None),
):
    evaluator_role = IntendedEvaluator(role)
    forbidden = await _require_requested_role(
        request=request,
        session=service.session,
        user=user,
        evaluator_role=evaluator_role,
    )
    if forbidden is not None:
        return forbidden
    return await service.list_pending(
        university_id=user.university_id,
        evaluator_id=user.id,
        evaluator_role=evaluator_role,
        page=page,
        page_size=page_size,
        search=q,
    )


@router.get('/overview', response_model=EvaluationExecutionOverviewResult)
async def get_evaluation_overview(
    request: Request,
    user: SessionUser,
    role: ExecutionRoleParam,
    service: EvaluationExecutionService = Depends(get_execution_service),  # noqa: B008
):
    evaluator_role = IntendedEvaluator(role)
    forbidden = await _require_requested_role(
        request=request,
        session=service.session,
        user=user,
        evaluator_role=evaluator_role,
    )
    if forbidden is not None:
        return forbidden
    return await service.get_overview(
        university_id=user.university_id,
        evaluator_role=evaluator_role,
    )


@router.get('/pending/{evaluation_id}', response_model=EvaluationPendingDetail)
async def get_pending_evaluation_detail(
    evaluation_id: int,
    request: Request,
    user: SessionUser,
    service: EvaluationExecutionService = Depends(get_execution_service),  # noqa: B008
):
    allowed_roles = await _allowed_execution_roles(service.session, user)
    if not allowed_roles:
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to access evaluator executions.',
            request_id=getattr(request.state, 'request_id', None),
        )
    try:
        return await _resolve_pending_detail(
            service=service,
            university_id=user.university_id,
            evaluator_id=user.id,
            allowed_roles=allowed_roles,
            evaluation_id=evaluation_id,
        )
    except Exception as exc:  # noqa: BLE001
        return _execution_error_response(request, exc)


@router.put('/pending/{evaluation_id}/draft', response_model=EvaluationDraftState)
async def save_pending_evaluation_draft(
    evaluation_id: int,
    payload: EvaluationDraftUpsertRequest,
    request: Request,
    user: SessionUser,
    service: EvaluationExecutionService = Depends(get_execution_service),  # noqa: B008
):
    allowed_roles = await _allowed_execution_roles(service.session, user)
    if not allowed_roles:
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to access evaluator executions.',
            request_id=getattr(request.state, 'request_id', None),
        )
    try:
        for evaluator_role in allowed_roles:
            try:
                result = await service.save_draft(
                    university_id=user.university_id,
                    evaluator_id=user.id,
                    evaluator_role=evaluator_role,
                    evaluation_id=evaluation_id,
                    payload=payload,
                )
                await service.session.commit()
                return result
            except EvaluationNotFoundError:
                continue
    except Exception as exc:  # noqa: BLE001
        await service.session.rollback()
        return _execution_error_response(request, exc)
    await service.session.rollback()
    return _execution_error_response(request, EvaluationNotFoundError('Evaluation task not found.'))


@router.delete('/pending/{evaluation_id}/draft', response_model=EvaluationDraftDiscardResult)
async def discard_pending_evaluation_draft(
    evaluation_id: int,
    request: Request,
    user: SessionUser,
    service: EvaluationExecutionService = Depends(get_execution_service),  # noqa: B008
):
    allowed_roles = await _allowed_execution_roles(service.session, user)
    if not allowed_roles:
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to access evaluator executions.',
            request_id=getattr(request.state, 'request_id', None),
        )
    try:
        for evaluator_role in allowed_roles:
            try:
                result = await service.discard_draft(
                    university_id=user.university_id,
                    evaluator_id=user.id,
                    evaluator_role=evaluator_role,
                    evaluation_id=evaluation_id,
                )
                await service.session.commit()
                return result
            except EvaluationNotFoundError:
                continue
    except Exception as exc:  # noqa: BLE001
        await service.session.rollback()
        return _execution_error_response(request, exc)
    await service.session.rollback()
    return _execution_error_response(request, EvaluationNotFoundError('Evaluation task not found.'))


@router.post(
    '/pending/{evaluation_id}/submission',
    response_model=EvaluationSubmitResult,
)
async def submit_pending_evaluation(
    evaluation_id: int,
    payload: EvaluationSubmitRequest,
    request: Request,
    response: Response,
    user: SessionUser,
    service: EvaluationExecutionService = Depends(get_execution_service),  # noqa: B008
):
    allowed_roles = await _allowed_execution_roles(service.session, user)
    if not allowed_roles:
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to access evaluator executions.',
            request_id=getattr(request.state, 'request_id', None),
        )
    try:
        for evaluator_role in allowed_roles:
            try:
                result = await service.submit(
                    university_id=user.university_id,
                    evaluator_id=user.id,
                    evaluator_role=evaluator_role,
                    evaluation_id=evaluation_id,
                    payload=payload,
                )
                await service.session.commit()
                if getattr(result, 'outcome', None) == 'submitted':
                    response.status_code = status.HTTP_201_CREATED
                return result
            except EvaluationNotFoundError:
                continue
    except Exception as exc:  # noqa: BLE001
        await service.session.rollback()
        return _execution_error_response(request, exc)
    await service.session.rollback()
    return _execution_error_response(request, EvaluationNotFoundError('Evaluation task not found.'))


@router.get('/history', response_model=EvaluationHistoryListResult)
async def list_evaluation_history(
    request: Request,
    user: SessionUser,
    role: ExecutionRoleParam,
    service: EvaluationExecutionService = Depends(get_execution_service),  # noqa: B008
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    q: str | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: Literal['midterm', 'final'] | None = Query(default=None),
):
    evaluator_role = IntendedEvaluator(role)
    forbidden = await _require_requested_role(
        request=request,
        session=service.session,
        user=user,
        evaluator_role=evaluator_role,
    )
    if forbidden is not None:
        return forbidden
    return await service.list_history(
        university_id=user.university_id,
        evaluator_id=user.id,
        evaluator_role=evaluator_role,
        page=page,
        page_size=page_size,
        search=q,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
    )


@router.get('/history/{submission_id}', response_model=EvaluationHistoryDetail)
async def get_evaluation_history_detail(
    submission_id: int,
    request: Request,
    user: SessionUser,
    service: EvaluationExecutionService = Depends(get_execution_service),  # noqa: B008
):
    allowed_roles = await _allowed_execution_roles(service.session, user)
    if not allowed_roles:
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to access evaluator executions.',
            request_id=getattr(request.state, 'request_id', None),
        )
    try:
        return await _resolve_history_detail(
            service=service,
            university_id=user.university_id,
            evaluator_id=user.id,
            allowed_roles=allowed_roles,
            submission_id=submission_id,
        )
    except Exception as exc:  # noqa: BLE001
        return _execution_error_response(request, exc)
