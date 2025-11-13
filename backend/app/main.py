import logging
from pathlib import Path
from uuid import uuid4

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from slowapi.errors import RateLimitExceeded
from limits.errors import StorageError as LimitsStorageError, ConfigurationError as LimitsConfigurationError, ConcurrentUpdateError as LimitsConcurrentUpdateError
from redis.exceptions import (
    ResponseError as RedisResponseError,
    ConnectionError as RedisConnectionError,
    TimeoutError as RedisTimeoutError,
    AuthenticationError as RedisAuthenticationError,
)
from slowapi.middleware import SlowAPIMiddleware

from app.api.responses import error_response
from app.api.v1.router import api_router
from app.core.config import settings
from app.core.rate_limiter import limiter
from app.middleware.request_id import RequestIDMiddleware

logger = logging.getLogger(__name__)

app = FastAPI(title=settings.app_name, version='0.1.0')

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


@app.get('/healthz', tags=['Health'], include_in_schema=False)
async def service_health() -> dict[str, str]:
    return {'status': 'ok'}


app.include_router(api_router, prefix=settings.api_v1_prefix)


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


# Guard against backend/storage errors surfaced by SlowAPI/limits/redis while checking limits.
# These errors should not leak internals and should respond predictably with a request identifier.
@app.exception_handler(RedisResponseError)
async def rate_limit_backend_response_error(
    request: Request, exc: RedisResponseError
) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', str(uuid4()))
    logger.error(
        'rate_limit_backend_response_error',
        extra={'request_id': request_id, 'path': str(request.url.path)},
    )
    return error_response(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        code='RATE_LIMIT_ERROR',
        message='Please wait a moment before trying again.',
        request_id=request_id,
    )


@app.exception_handler(RedisConnectionError)
@app.exception_handler(RedisTimeoutError)
@app.exception_handler(RedisAuthenticationError)
@app.exception_handler(LimitsStorageError)
@app.exception_handler(LimitsConfigurationError)
@app.exception_handler(LimitsConcurrentUpdateError)
async def rate_limit_backend_infra_error(
    request: Request, exc: Exception
) -> JSONResponse:
    request_id = getattr(request.state, 'request_id', str(uuid4()))
    logger.error(
        'rate_limit_backend_infra_error',
        extra={'request_id': request_id, 'path': str(request.url.path)},
    )
    return error_response(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        code='RATE_LIMIT_INFRA_ERROR',
        message='Please wait a moment before trying again.',
        request_id=request_id,
    )
