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
if url_info.get_backend_name().startswith('mysql'):
    connect_args['init_command'] = f"SET time_zone = '{MYSQL_TIMEZONE_OFFSET}'"

engine = create_async_engine(
    database_url,
    future=True,
    echo=False,
    connect_args=connect_args,
)

async_session_factory = async_sessionmaker(
    bind=engine,
    expire_on_commit=False,
)


async def get_session() -> AsyncIterator[AsyncSession]:
    async with async_session_factory() as session:
        yield session
