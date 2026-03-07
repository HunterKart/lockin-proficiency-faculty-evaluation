from slowapi import Limiter
from slowapi.util import get_remote_address

from app.core.config import settings

default_limits = [settings.rate_limit] if settings.rate_limit else []

limiter = Limiter(
    key_func=get_remote_address,
    default_limits=default_limits,
    storage_uri=settings.redis_dsn,
)

__all__ = ['limiter']
