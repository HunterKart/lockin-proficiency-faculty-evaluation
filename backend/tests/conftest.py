import os
import sys
from collections.abc import AsyncGenerator, AsyncIterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import StaticPool

os.environ.setdefault('DATABASE_URL', 'sqlite+aiosqlite:///:memory:')
os.environ.setdefault('ALEMBIC_DATABASE_URL', 'sqlite+aiosqlite:///:memory:')
os.environ.setdefault('REDIS_URL', 'memory://')
os.environ.setdefault('SECRET_KEY', 'test-secret')

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.core.rate_limiter import limiter  # noqa: E402
from app.db.base import Base  # noqa: E402
from app.db.session import get_session  # noqa: E402
from app.main import app  # noqa: E402
from app.services.auth.throttling import (  # noqa: E402
    HARD_LOCK_AFTER,
    RESET_EMAIL_DAILY_LIMIT,
    RESET_EMAIL_HOURLY_LIMIT,
    THROTTLE_LADDER,
    THROTTLE_STORAGE_TTL_SECONDS,
    THROTTLE_WINDOW_SECONDS,
    ThrottleState,
    get_auth_throttling_service,
)


class InMemoryThrottlingService:
    """Minimal in-memory throttling stub for tests."""

    def __init__(self) -> None:
        self._states: dict[tuple[str, str], ThrottleState] = {}
        self._last_failure: dict[tuple[str, str], datetime] = {}
        self._reset_requests: dict[str, list[datetime]] = {}

    async def get_state(self, namespace: str, identifier: str) -> ThrottleState:
        key = (namespace, identifier)
        state = self._states.get(key)
        if state is None:
            return ThrottleState()

        now = datetime.now(tz=UTC)
        if state.locked_until and now >= state.locked_until:
            await self.reset(namespace, identifier)
            return ThrottleState()

        if state.next_allowed_at and now >= state.next_allowed_at:
            state.next_allowed_at = None

        return ThrottleState(
            failure_count=state.failure_count,
            next_allowed_at=state.next_allowed_at,
            locked_until=state.locked_until,
        )

    async def register_failure(self, namespace: str, identifier: str) -> ThrottleState:
        key = (namespace, identifier)
        now = datetime.now(tz=UTC)
        state = self._states.get(key)
        last_failure = self._last_failure.get(key)

        if state is None or (
            last_failure and (now - last_failure) > timedelta(seconds=THROTTLE_WINDOW_SECONDS)
        ):
            state = ThrottleState()

        state.failure_count += 1

        if state.failure_count >= HARD_LOCK_AFTER:
            locked_until = now + timedelta(seconds=THROTTLE_STORAGE_TTL_SECONDS)
            state.locked_until = locked_until
            state.next_allowed_at = locked_until
        else:
            delay = THROTTLE_LADDER[min(state.failure_count, len(THROTTLE_LADDER)) - 1]
            state.next_allowed_at = now + timedelta(seconds=delay)
            state.locked_until = None

        self._states[key] = state
        self._last_failure[key] = now

        return ThrottleState(
            failure_count=state.failure_count,
            next_allowed_at=state.next_allowed_at,
            locked_until=state.locked_until,
        )

    async def reset(self, namespace: str, identifier: str) -> None:
        self._states.pop((namespace, identifier), None)
        self._last_failure.pop((namespace, identifier), None)
        if namespace.startswith('reset-email'):
            self._reset_requests.pop(identifier, None)

    async def register_reset_email_request(self, user_id: int) -> bool:
        now = datetime.now(tz=UTC)
        key = str(user_id)
        window_records = self._reset_requests.setdefault(key, [])
        # Retain only entries in the last 24 hours.
        window_records[:] = [
            timestamp
            for timestamp in window_records
            if now - timestamp <= timedelta(seconds=THROTTLE_STORAGE_TTL_SECONDS)
        ]

        hourly_count = sum(
            1
            for timestamp in window_records
            if now - timestamp <= timedelta(seconds=THROTTLE_WINDOW_SECONDS)
        )

        if (
            hourly_count >= RESET_EMAIL_HOURLY_LIMIT
            or len(window_records) >= RESET_EMAIL_DAILY_LIMIT
        ):
            return False

        window_records.append(now)
        return True


@pytest_asyncio.fixture(scope='session')
async def engine() -> AsyncGenerator[AsyncEngine, None]:
    engine = create_async_engine(
        'sqlite+aiosqlite:///:memory:',
        connect_args={'check_same_thread': False},
        poolclass=StaticPool,
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield engine
    await engine.dispose()


@pytest.fixture(scope='session')
def session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(bind=engine, expire_on_commit=False)


@pytest_asyncio.fixture
async def db_session(
    session_factory: async_sessionmaker[AsyncSession],
) -> AsyncGenerator[AsyncSession, None]:
    async with session_factory() as session:
        yield session


@pytest_asyncio.fixture(autouse=True)
async def clean_database(engine: AsyncEngine) -> AsyncGenerator[None, None]:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    yield


@pytest.fixture(autouse=True)
def override_get_session(
    session_factory: async_sessionmaker[AsyncSession],
) -> AsyncIterator[None]:
    async def _get_session_override() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_session] = _get_session_override
    yield
    app.dependency_overrides.pop(get_session, None)


@pytest.fixture
def throttle_service() -> InMemoryThrottlingService:
    return InMemoryThrottlingService()


@pytest.fixture(autouse=True)
def override_throttling(throttle_service: InMemoryThrottlingService) -> AsyncIterator[None]:
    app.dependency_overrides[get_auth_throttling_service] = lambda: throttle_service
    yield
    app.dependency_overrides.pop(get_auth_throttling_service, None)


@pytest.fixture(autouse=True)
def _reset_rate_limiter() -> AsyncIterator[None]:
    limiter.reset()
    yield
    limiter.reset()


@pytest.fixture
async def api_client() -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url='https://testserver') as client:
        yield client
