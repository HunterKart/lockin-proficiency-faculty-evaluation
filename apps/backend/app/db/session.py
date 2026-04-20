from collections.abc import AsyncIterator

from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings
from app.core.timezone import MYSQL_TIMEZONE_OFFSET
from app.db.base import import_all_models

import_all_models()

database_url = settings.database_url
url_info = make_url(database_url)

connect_args: dict[str, str] = {}
engine_kwargs: dict[str, object] = {
    'future': True,
    'echo': False,
    'connect_args': connect_args,
}
if url_info.get_backend_name().startswith('mysql'):
    connect_args['init_command'] = f"SET time_zone = '{MYSQL_TIMEZONE_OFFSET}'"
    engine_kwargs.update(
        pool_pre_ping=settings.db_pool_pre_ping,
        pool_recycle=settings.db_pool_recycle_seconds,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_pool_max_overflow,
        pool_timeout=settings.db_pool_timeout_seconds,
    )

engine = create_async_engine(
    database_url,
    **engine_kwargs,
)

async_session_factory = async_sessionmaker(
    bind=engine,
    expire_on_commit=False,
)


async def get_session() -> AsyncIterator[AsyncSession]:
    async with async_session_factory() as session:
        yield session
