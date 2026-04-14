from __future__ import annotations

import math
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.responses import error_response
from app.core.config import get_settings
from app.db.session import get_session
from app.jobs.evaluation_analysis import (
    mark_analysis_run_enqueue_failure,
    queue_analysis_run_job,
    queue_period_analysis_job,
)
from app.models.audit_log import AuditLog
from app.models.evaluations_analysis import AnalysisRunStatus
from app.models.role import RoleName
from app.models.user import User
from app.schemas.evaluations.analysis_admin import (
    AnalysisRunActionResponse,
    AnalysisRunBatchSummary,
    AnalysisRunDetail,
    AnalysisRunFallbackSummary,
    AnalysisRunFilterOptions,
    AnalysisRunIssue,
    AnalysisRunListItem,
    AnalysisRunPage,
    AnalysisRunPagination,
)
from app.services.auth.dependencies import require_session_user
from app.services.auth.rbac import fetch_role_names
from app.services.evaluations.analysis_alerts import EvaluationAnalysisAlertService
from app.services.evaluations.analysis_ingestion import EvaluationAnalysisIngestionService
from app.services.evaluations.analysis_results import EvaluationAnalysisResultsService
from app.services.evaluations.analysis_runs import (
    AnalysisRunAdminError,
    EvaluationAnalysisRunService,
    can_retrigger_run,
    run_has_incomplete_results_warning,
)

router = APIRouter(prefix='/evaluations/analysis', tags=['Evaluation Analysis'])

SessionUser = Annotated[User, Depends(require_session_user)]


def get_analysis_run_service(
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EvaluationAnalysisRunService:
    return EvaluationAnalysisRunService(session=session, settings=get_settings())


def get_analysis_results_service(
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EvaluationAnalysisResultsService:
    return EvaluationAnalysisResultsService(session=session, settings=get_settings())


def get_analysis_ingestion_service(
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EvaluationAnalysisIngestionService:
    return EvaluationAnalysisIngestionService(session=session, settings=get_settings())


def get_analysis_alert_service(
    session: AsyncSession = Depends(get_session),  # noqa: B008
) -> EvaluationAnalysisAlertService:
    return EvaluationAnalysisAlertService(session=session, settings=get_settings())


def _request_id(request: Request) -> str | None:
    return getattr(request.state, 'request_id', None)


def _client_ip(request: Request) -> str:
    client = request.client
    if client is None or not client.host:
        return 'system'
    return client.host


def _analysis_disabled_response(request: Request) -> Response:
    return error_response(
        status_code=status.HTTP_404_NOT_FOUND,
        code='ANALYSIS_PIPELINE_DISABLED',
        message='Evaluation analysis APIs are unavailable while the analysis pipeline flag is off.',
        request_id=_request_id(request),
    )


async def _ensure_analysis_admin_access(
    *,
    request: Request,
    session: AsyncSession,
    user: User,
) -> Response | None:
    if not get_settings().analysis_pipeline_enabled:
        return _analysis_disabled_response(request)

    roles = await fetch_role_names(session, user.id)
    if RoleName.UNIVERSITY_ADMIN not in roles:
        return error_response(
            status_code=status.HTTP_403_FORBIDDEN,
            code='FORBIDDEN',
            message='You are not allowed to manage evaluation analysis runs.',
            request_id=_request_id(request),
        )
    return None


def _service_error_response(request: Request, exc: AnalysisRunAdminError) -> Response:
    return error_response(
        status_code=exc.status_code,
        code=exc.code,
        message=str(exc),
        request_id=_request_id(request),
        meta=exc.meta,
    )


def _run_assessment_period(run) -> str | None:
    if getattr(run.timeframe, 'assessment_period', None) is not None:
        return run.timeframe.assessment_period
    return run.period.assessment_period if run.period is not None else None


def _serialize_list_item(item) -> AnalysisRunListItem:
    run = item.run
    return AnalysisRunListItem(
        id=run.id,
        timeframe_id=item.timeframe_id,
        period_id=run.period_id,
        source_kind=item.source_kind,
        archive_id=item.archive_id,
        period_label=item.period_label,
        school_year_label=item.school_year_label,
        semester=item.semester,
        assessment_period=_run_assessment_period(run),
        status=run.status,
        triggered_at=run.triggered_at,
        completed_at=run.completed_at,
        form_config_type=run.form_config_type,
        score_composition=run.score_composition,
        submission_count=item.submission_count,
        qualitative_response_count=item.qualitative_response_count,
        can_rerun=can_retrigger_run(run.status),
        requires_explicit_escalation=run_has_incomplete_results_warning(run.status),
    )


def _serialize_detail(detail) -> AnalysisRunDetail:
    return AnalysisRunDetail(
        id=detail.run_id,
        timeframe_id=detail.timeframe_id,
        period_id=detail.period_id,
        source_kind=detail.source_kind,
        archive_id=detail.archive_id,
        period_label=detail.period_label,
        school_year_label=detail.school_year_label,
        semester=detail.semester,
        assessment_period=detail.assessment_period,
        status=detail.status,
        triggered_at=detail.triggered_at,
        completed_at=detail.completed_at,
        form_config_type=detail.form_config_type,
        score_composition=detail.score_composition,
        submission_count=detail.submission_count,
        qualitative_response_count=detail.qualitative_response_count,
        can_rerun=can_retrigger_run(detail.status),
        requires_explicit_escalation=run_has_incomplete_results_warning(detail.status),
        no_responses=detail.no_responses,
        has_incomplete_results_warning=detail.has_incomplete_results_warning,
        batch_summary=AnalysisRunBatchSummary(
            total=detail.batch_counts.total,
            pending=detail.batch_counts.pending,
            in_progress=detail.batch_counts.in_progress,
            completed=detail.batch_counts.completed,
            skipped=detail.batch_counts.skipped,
            failed=detail.batch_counts.failed,
        ),
        fallback_summary=AnalysisRunFallbackSummary(
            response_gemini_count=detail.fallback_counts.response_gemini_count,
            response_primary_fallback_count=detail.fallback_counts.response_primary_fallback_count,
            keyphrase_gemini_count=detail.fallback_counts.keyphrase_gemini_count,
            keyphrase_primary_fallback_count=detail.fallback_counts.keyphrase_primary_fallback_count,
            total_fallback_count=detail.fallback_counts.total_fallback_count,
        ),
        error_count=detail.error_count,
        error_summary=list(detail.error_summary),
        issues=[
            AnalysisRunIssue(
                severity=issue.severity,
                title=issue.title,
                summary=issue.summary,
                recommended_action=issue.recommended_action,
                affected_batch=issue.affected_batch,
                technical_code=issue.technical_code,
                technical_details=issue.technical_details,
            )
            for issue in detail.issues
        ],
    )


@router.get('/runs', response_model=AnalysisRunPage)
async def list_analysis_runs(
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisRunService = Depends(get_analysis_run_service),  # noqa: B008
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
    search: str | None = Query(default=None),
    school_year_label: str | None = Query(default=None),
    semester: str | None = Query(default=None),
    assessment_period: str | None = Query(default=None),
    status_filter: Annotated[AnalysisRunStatus | None, Query(alias='status')] = None,
) -> AnalysisRunPage | Response:
    access_denied = await _ensure_analysis_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied

    result = await service.list_runs_for_university(
        university_id=user.university_id,
        page=page,
        page_size=page_size,
        search=search,
        school_year_label=school_year_label,
        semester=semester,
        assessment_period=assessment_period,
        status=status_filter,
    )
    return AnalysisRunPage(
        data=[_serialize_list_item(item) for item in result.items],
        pagination=AnalysisRunPagination(
            page=page,
            page_size=page_size,
            total_items=result.total,
            total_pages=max(1, math.ceil(result.total / page_size)) if result.total else 1,
        ),
        filters=AnalysisRunFilterOptions(
            school_year_labels=list(result.filters.school_year_labels),
            semesters=list(result.filters.semesters),
        ),
    )


@router.get('/runs/{run_id}', response_model=AnalysisRunDetail)
async def get_analysis_run_detail(
    run_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    service: EvaluationAnalysisRunService = Depends(get_analysis_run_service),  # noqa: B008
) -> AnalysisRunDetail | Response:
    access_denied = await _ensure_analysis_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied

    detail = await service.get_run_detail_for_university(
        run_id=run_id,
        university_id=user.university_id,
    )
    if detail is None:
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='ANALYSIS_RUN_NOT_FOUND',
            message='Evaluation analysis run not found.',
            request_id=_request_id(request),
        )

    return _serialize_detail(detail)


@router.post(
    '/runs/{run_id}/rerun',
    response_model=AnalysisRunActionResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def rerun_analysis_run(
    run_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    run_service: EvaluationAnalysisRunService = Depends(get_analysis_run_service),  # noqa: B008
    result_service: EvaluationAnalysisResultsService = Depends(get_analysis_results_service),  # noqa: B008
    ingestion_service: EvaluationAnalysisIngestionService = Depends(get_analysis_ingestion_service),  # noqa: B008
) -> AnalysisRunActionResponse | Response:
    access_denied = await _ensure_analysis_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied

    run = await run_service.get_run_by_id(run_id=run_id, for_update=True)
    if run is None or int(run.timeframe.university_id) != int(user.university_id):
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='ANALYSIS_RUN_NOT_FOUND',
            message='Evaluation analysis run not found.',
            request_id=_request_id(request),
        )

    try:
        await result_service.reset_materialized_results(run_id=run.id)
        await ingestion_service.reset_quantitative_intermediates(run_id=run.id)
        await run_service.clear_batches(run=run)
        run_service.reset_run_for_rerun(run=run)
    except AnalysisRunAdminError as exc:
        await session.rollback()
        return _service_error_response(request, exc)

    session.add(
        AuditLog(
            university_id=run.timeframe.university_id,
            actor_user_id=user.id,
            action='EVALUATION_ANALYSIS_RUN_RERUN_REQUESTED',
            target_entity='EvaluationAnalysisRun',
            target_id=run.id,
            details={
                'previous_status': AnalysisRunStatus.FAILED.value,
                'next_status': AnalysisRunStatus.PENDING.value,
            },
            ip_address=_client_ip(request),
        )
    )
    await session.commit()

    try:
        if run.period_id is not None:
            queue_period_analysis_job(period_id=run.period_id, request_id=_request_id(request))
        else:
            queue_analysis_run_job(run_id=run.id, request_id=_request_id(request))
    except Exception as exc:
        await mark_analysis_run_enqueue_failure(
            period_id=run.period_id,
            run_id=run.id,
            error=exc,
            session=session,
        )
        return error_response(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code='ANALYSIS_RUN_QUEUE_FAILED',
            message='The analysis run was reset but could not be queued for rerun.',
            request_id=_request_id(request),
        )

    detail = await run_service.get_run_detail_for_university(
        run_id=run.id,
        university_id=user.university_id,
    )
    assert detail is not None
    return AnalysisRunActionResponse(run=_serialize_detail(detail))


@router.post('/runs/{run_id}/escalate-to-failed', response_model=AnalysisRunActionResponse)
async def escalate_analysis_run_to_failed(
    run_id: int,
    request: Request,
    user: SessionUser,
    session: AsyncSession = Depends(get_session),  # noqa: B008
    run_service: EvaluationAnalysisRunService = Depends(get_analysis_run_service),  # noqa: B008
    alert_service: EvaluationAnalysisAlertService = Depends(get_analysis_alert_service),  # noqa: B008
) -> AnalysisRunActionResponse | Response:
    access_denied = await _ensure_analysis_admin_access(request=request, session=session, user=user)
    if access_denied is not None:
        return access_denied

    run = await run_service.get_run_by_id(run_id=run_id, for_update=True)
    if run is None or int(run.period.university_id) != int(user.university_id):
        return error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code='ANALYSIS_RUN_NOT_FOUND',
            message='Evaluation analysis run not found.',
            request_id=_request_id(request),
        )

    previous_status = run.status
    try:
        run_service.escalate_partial_run_to_failed(run=run, actor_user_id=user.id)
    except AnalysisRunAdminError as exc:
        await session.rollback()
        return _service_error_response(request, exc)

    session.add(
        AuditLog(
            university_id=run.period.university_id,
            actor_user_id=user.id,
            action='EVALUATION_ANALYSIS_RUN_ESCALATED_TO_FAILED',
            target_entity='EvaluationAnalysisRun',
            target_id=run.id,
            details={
                'previous_status': previous_status.value,
                'next_status': AnalysisRunStatus.FAILED.value,
            },
            ip_address=_client_ip(request),
        )
    )
    await alert_service.dispatch_run_alert(
        run=run,
        actor_user_id=user.id,
        request_id=_request_id(request),
    )
    await session.commit()

    detail = await run_service.get_run_detail_for_university(
        run_id=run.id,
        university_id=user.university_id,
    )
    assert detail is not None
    return AnalysisRunActionResponse(run=_serialize_detail(detail))
