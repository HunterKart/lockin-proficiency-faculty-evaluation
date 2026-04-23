import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from uuid import uuid4

from fastapi import FastAPI, Request, status
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware

from app.api.responses import error_response
from app.api.v1.router import api_router
from app.core.config import settings
from app.core.rate_limiter import limiter
from app.db.session import async_session_factory
from app.jobs.academic_rollover import (
    ensure_next_school_year_rollover_job_scheduled,
    is_missing_academic_rollover_schema_error,
    reconcile_current_school_years_on_startup,
)
from app.jobs.evaluation_analysis import (
    ensure_analysis_watchdog_job_scheduled,
    reconcile_analysis_runs_on_startup,
)
from app.middleware.request_id import RequestIDMiddleware

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    _ = app
    await reconcile_analysis_runs_on_startup(session_factory=async_session_factory)
    try:
        ensure_analysis_watchdog_job_scheduled()
    except Exception as exc:  # pragma: no cover - startup fallback logging
        logger.warning('evaluation_analysis.watchdog_schedule_failed', extra={'reason': str(exc)})
    try:
        await reconcile_current_school_years_on_startup(session_factory=async_session_factory)
    except Exception as exc:  # pragma: no cover - startup fallback logging
        if is_missing_academic_rollover_schema_error(exc):
            logger.warning(
                'academic_rollover.bootstrap_skipped_missing_schema',
                extra={'reason': str(exc)},
            )
        else:
            raise
    try:
        ensure_next_school_year_rollover_job_scheduled()
    except Exception as exc:  # pragma: no cover - startup fallback logging
        logger.warning('academic_rollover.schedule_failed', extra={'reason': str(exc)})
    yield


app = FastAPI(title=settings.app_name, version='0.1.0', lifespan=lifespan)

app.add_middleware(RequestIDMiddleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins or ['http://localhost:5173'],
    allow_credentials=True,
    allow_methods=['*'],
    allow_headers=['*'],
)

app.state.limiter = limiter
app.add_middleware(SlowAPIMiddleware)

_STATIC_ROOT = Path(__file__).resolve().parent / 'static'
_PROFILE_IMAGE_DIR = _STATIC_ROOT / 'uploads' / 'profile_images'
_PROFILE_IMAGE_DIR.mkdir(parents=True, exist_ok=True)

app.mount('/static', StaticFiles(directory=str(_STATIC_ROOT)), name='static')


@app.get('/', tags=['Root'], summary='API metadata')
async def read_root() -> dict[str, str]:
    return {'message': settings.app_name}


# Exempt healthcheck from rate limiting to avoid Redis dependency during startup
@limiter.exempt
@app.get('/healthz', tags=['Health'], include_in_schema=False)
async def service_health() -> dict[str, str]:
    return {'status': 'ok'}


app.include_router(api_router, prefix=settings.api_v1_prefix)


def _sanitize_validation_errors(
    errors: list[dict[str, object]],
) -> list[dict[str, object]]:
    """Convert non-JSON-serializable values in validation errors to safe primitives."""

    def _sanitize(value: object) -> object:
        if isinstance(value, BaseException):
            return str(value)
        if isinstance(value, dict):
            return {key: _sanitize(inner) for key, inner in value.items()}
        if isinstance(value, list):
            return [_sanitize(item) for item in value]
        return value

    return [_sanitize(entry) for entry in errors]  # type: ignore[return-value]


@app.exception_handler(RateLimitExceeded)
async def rate_limit_exception_handler(request: Request, exc: RateLimitExceeded) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', str(uuid4()))
    logger.warning(
        'rate_limit_exceeded',
        extra={'request_id': request_id, 'path': str(request.url.path)},
    )
    return error_response(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        code='RATE_LIMIT_EXCEEDED',
        message='Please wait a moment before trying again.',
        request_id=request_id,
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    """Return structured errors for FastAPI request validation failures."""
    request_id = getattr(request.state, 'request_id', str(uuid4()))
    logger.debug(
        'request_validation_error',
        extra={'request_id': request_id, 'path': str(request.url.path)},
    )
    sanitized_errors = _sanitize_validation_errors(exc.errors())
    return error_response(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        code='REQUEST_VALIDATION_ERROR',
        message='The submitted data is invalid. Check the highlighted fields and try again.',
        request_id=request_id,
        meta={'errors': jsonable_encoder(sanitized_errors)},
    )


@app.exception_handler(Exception)
async def unexpected_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', str(uuid4()))
    logger.exception(
        'unexpected_exception',
        extra={'request_id': request_id, 'path': str(request.url.path)},
    )
    return error_response(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        code='INTERNAL_SERVER_ERROR',
        message='An unexpected server error occurred. Please try again later.',
        request_id=request_id,
    )
