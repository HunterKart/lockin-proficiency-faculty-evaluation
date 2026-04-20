from __future__ import annotations

import asyncio
import os
import sys
import time
from collections.abc import AsyncGenerator, AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path

import pytest
import pytest_asyncio
from fastapi_users.authentication import JWTStrategy
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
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

import app.services.auth.session_store as session_store_module  # noqa: E402
from app.core.config import settings  # noqa: E402
from app.core.rate_limiter import limiter  # noqa: E402
from app.db.base import Base  # noqa: E402
from app.db.session import get_session  # noqa: E402
from app.main import app  # noqa: E402
from app.models.evaluations import (  # noqa: E402
    EvaluationTemplate,
    IntendedEvaluator,
    LikertScale,
    QuestionType,
    TemplateCriterion,
    TemplateQuestion,
    TemplateStatus,
)
from app.models.university import University  # noqa: E402
from app.models.user import User, UserStatus  # noqa: E402
from app.services.auth import user_manager as user_manager_module  # noqa: E402
from app.services.auth.forgot_policy import (  # noqa: E402
    ForgotPasswordPolicyService,
    get_forgot_password_policy_service,
)
from app.services.auth.pin_change_policy import (  # noqa: E402
    PinChangePolicyService,
    get_pin_change_policy_service,
)
from app.services.auth.session_store import AuthSessionStore, get_session_store  # noqa: E402
from app.services.auth.strategy import AuthSessionStrategy  # noqa: E402
from app.services.auth.throttling import (  # noqa: E402
    RESET_EMAIL_DAILY_LIMIT,
    RESET_EMAIL_HOURLY_LIMIT,
    ThrottleDecision,
    get_auth_throttling_service,
)
from app.services.auth.throttling_legacy import (  # noqa: E402
    THROTTLE_LADDER,
    THROTTLE_STORAGE_TTL_SECONDS,
    THROTTLE_WINDOW_SECONDS,
    LegacyThrottleState,
)
from app.services.security.models import VerificationOutcome  # noqa: E402
from app.services.security.verification_provider import (  # noqa: E402
    get_turnstile_verification_service,
)

from ._sqlite_utils import drop_all_tables  # noqa: E402

pytest_plugins = ('respx', 'tests.integration.shared_fixtures')

HARD_LOCK_AFTER = len(THROTTLE_LADDER) + 1
SQLITE_WAKEUP_INTERVAL_SECONDS = 0.0001


@pytest.fixture(scope='session')
def anyio_backend() -> str:
    return 'asyncio'


def _create_geo_reference_tables(connection) -> None:
    connection.execute(
        text(
            """
            CREATE TABLE IF NOT EXISTS countries (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name VARCHAR(191) NOT NULL,
                iso2 CHAR(2),
                iso3 CHAR(3),
                numeric_code CHAR(3),
                phonecode VARCHAR(32),
                created_at TIMESTAMP NULL,
                updated_at TIMESTAMP NULL
            )
            """
        )
    )
    connection.execute(
        text(
            """
            CREATE TABLE IF NOT EXISTS states (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name VARCHAR(255) NOT NULL,
                country_id INTEGER NOT NULL,
                country_code CHAR(2) NOT NULL,
                iso2 VARCHAR(255),
                created_at TIMESTAMP NULL,
                updated_at TIMESTAMP NULL,
                FOREIGN KEY(country_id) REFERENCES countries(id) ON DELETE CASCADE
            )
            """
        )
    )
    connection.execute(
        text(
            """
            CREATE TABLE IF NOT EXISTS cities (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name VARCHAR(255) NOT NULL,
                state_id INTEGER,
                state_code VARCHAR(255),
                country_id INTEGER NOT NULL,
                country_code CHAR(2) NOT NULL,
                latitude REAL,
                longitude REAL,
                created_at TIMESTAMP NULL,
                updated_at TIMESTAMP NULL,
                FOREIGN KEY(country_id) REFERENCES countries(id) ON DELETE CASCADE,
                FOREIGN KEY(state_id) REFERENCES states(id) ON DELETE SET NULL
            )
            """
        )
    )


def _seed_academic_reference_tables(connection) -> None:
    connection.execute(
        text(
            """
            INSERT INTO school_years (id, university_id, year_start, year_end, is_active)
            VALUES
                (1, NULL, 2024, 2025, 1),
                (2, NULL, 2025, 2026, 1)
            """
        )
    )
    connection.execute(
        text(
            """
            INSERT INTO school_terms (id, school_year_id, semester, university_id)
            VALUES
                (1, 1, '1st Semester', NULL),
                (2, 1, '2nd Semester', NULL),
                (3, 1, 'Summer', NULL),
                (4, 2, '1st Semester', NULL),
                (5, 2, '2nd Semester', NULL),
                (6, 2, 'Summer', NULL)
            """
        )
    )
    connection.execute(
        text(
            """
            INSERT INTO modalities (id, name)
            VALUES
                (1, 'Online'),
                (2, 'Face-to-Face'),
                (3, 'Hybrid')
            """
        )
    )


async def _keep_event_loop_awake_for_aiosqlite(stop_event: asyncio.Event) -> None:
    while not stop_event.is_set():
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=SQLITE_WAKEUP_INTERVAL_SECONDS)
        except TimeoutError:
            continue


@pytest.fixture(scope='session')
async def session_sqlite_event_loop_wakeup() -> AsyncGenerator[None, None]:
    stop_event = asyncio.Event()
    task = asyncio.create_task(_keep_event_loop_awake_for_aiosqlite(stop_event))
    try:
        yield
    finally:
        stop_event.set()
        await task


@pytest.fixture
async def sqlite_event_loop_wakeup() -> AsyncGenerator[None, None]:
    stop_event = asyncio.Event()
    task = asyncio.create_task(_keep_event_loop_awake_for_aiosqlite(stop_event))
    try:
        yield
    finally:
        stop_event.set()
        await task


@dataclass
class _LoginState:
    failure_count: int = 0
    next_allowed_at: datetime | None = None
    locked_until: datetime | None = None
    last_failure_at: datetime | None = None
    completed_lockouts: int = 0
    last_lockout_duration: int = 0


class FakeRedis:
    """Simple async Redis substitute for tests."""

    def __init__(self) -> None:
        self.hash_store: dict[str, dict[str, str]] = {}
        self.string_store: dict[str, str] = {}
        self.set_store: dict[str, set[str]] = {}
        self.zset_store: dict[str, list[tuple[str, float]]] = {}
        self.string_expiry: dict[str, float] = {}

    def _current_time(self) -> float:
        return time.monotonic()

    def _purge_if_expired(self, key: str) -> None:
        expiry = self.string_expiry.get(key)
        if expiry is not None and expiry <= self._current_time():
            self.string_store.pop(key, None)
            self.string_expiry.pop(key, None)

    async def hgetall(self, key: str) -> dict[str, str]:
        return self.hash_store.get(key, {}).copy()

    async def hget(self, key: str, field: str) -> str | None:
        bucket = self.hash_store.get(key, {})
        return bucket.get(field)

    async def hset(self, key: str, *args, mapping: dict[str, object] | None = None) -> None:
        bucket = self.hash_store.setdefault(key, {})
        if mapping:
            bucket.update({field: str(value) for field, value in mapping.items()})
        elif len(args) == 2:
            field, value = args
            bucket[str(field)] = str(value)
        else:  # pragma: no cover - defensive
            raise ValueError('FakeRedis.hset expects mapping or field/value pair')

    async def expire(self, key: str, ttl: int) -> None:  # pragma: no cover - noop
        if key in self.string_store:
            self.string_expiry[key] = self._current_time() + ttl
        bucket = self.hash_store.setdefault(key, {})
        bucket['_ttl'] = str(ttl)

    async def delete(self, key: str) -> None:
        self.hash_store.pop(key, None)
        self.string_store.pop(key, None)
        self.string_expiry.pop(key, None)
        self.set_store.pop(key, None)

    async def mget(self, *keys: str) -> list[str | None]:
        return [await self.get(key) for key in keys]

    async def set(self, key: str, value: object, ex: int | None = None) -> None:
        self.string_store[key] = str(value)
        self.string_expiry.pop(key, None)

    async def setex(self, key: str, ttl: int, value: object) -> None:
        await self.set(key, value)
        self.string_expiry[key] = self._current_time() + ttl

    async def incr(self, key: str) -> int:
        current = int(self.string_store.get(key, '0')) + 1
        self.string_store[key] = str(current)
        return current

    async def get(self, key: str) -> str | None:
        self._purge_if_expired(key)
        return self.string_store.get(key)

    async def sadd(self, key: str, *values: object) -> None:
        bucket = self.set_store.setdefault(key, set())
        for value in values:
            bucket.add(str(value))

    async def srem(self, key: str, value: object) -> None:
        bucket = self.set_store.get(key)
        if bucket:
            bucket.discard(str(value))

    async def smembers(self, key: str) -> set[str]:
        return self.set_store.get(key, set()).copy()

    async def zadd(self, key: str, mapping: dict[str, float]) -> None:
        bucket = self.zset_store.setdefault(key, [])
        existing = {member: score for member, score in bucket}
        for member, score in mapping.items():
            existing[str(member)] = float(score)
        bucket[:] = sorted(existing.items(), key=lambda item: (item[1], item[0]))
        self.zset_store[key] = [(member, score) for member, score in bucket]

    async def zremrangebyscore(self, key: str, minimum: float, maximum: float) -> int:
        bucket = self.zset_store.get(key)
        if not bucket:
            return 0
        original = len(bucket)
        self.zset_store[key] = [entry for entry in bucket if not (minimum <= entry[1] <= maximum)]
        return original - len(self.zset_store[key])

    async def zcard(self, key: str) -> int:
        return len(self.zset_store.get(key, []))

    async def zrange(
        self,
        key: str,
        start: int,
        end: int,
        *,
        withscores: bool = False,
    ) -> list[tuple[str, float]] | list[str]:
        bucket = self.zset_store.get(key, [])
        if end == -1:
            slice_end = None
        else:
            slice_end = end + 1
        selection = bucket[start:slice_end]
        if withscores:
            return selection.copy()
        return [member for member, _ in selection]

    def pipeline(self) -> FakeRedisPipeline:
        return FakeRedisPipeline(self)


class FakeRedisPipeline:
    def __init__(self, redis: FakeRedis) -> None:
        self.redis = redis
        self.operations: list[tuple[str, tuple[object, ...]]] = []

    def incr(self, key: str) -> FakeRedisPipeline:
        self.operations.append(('incr', (key,)))
        return self

    def expire(self, key: str, ttl: int) -> FakeRedisPipeline:
        self.operations.append(('expire', (key, ttl)))
        return self

    def setex(self, key: str, ttl: int, value: object) -> FakeRedisPipeline:
        self.operations.append(('setex', (key, ttl, value)))
        return self

    def zadd(self, key: str, mapping: dict[str, float]) -> FakeRedisPipeline:
        self.operations.append(('zadd', (key, mapping)))
        return self

    def zremrangebyscore(self, key: str, minimum: float, maximum: float) -> FakeRedisPipeline:
        self.operations.append(('zremrangebyscore', (key, minimum, maximum)))
        return self

    def zcard(self, key: str) -> FakeRedisPipeline:
        self.operations.append(('zcard', (key,)))
        return self

    async def execute(self) -> list[object]:
        results: list[object] = []
        for op, args in self.operations:
            if op == 'incr':
                result = await self.redis.incr(args[0])
                results.append(result)
            elif op == 'expire':
                await self.redis.expire(args[0], int(args[1]))
                results.append(True)
            elif op == 'setex':
                await self.redis.setex(args[0], int(args[1]), args[2])
                results.append(True)
            elif op == 'zadd':
                await self.redis.zadd(args[0], args[1])
                results.append(True)
            elif op == 'zremrangebyscore':
                removed = await self.redis.zremrangebyscore(args[0], float(args[1]), float(args[2]))
                results.append(removed)
            elif op == 'zcard':
                count = await self.redis.zcard(args[0])
                results.append(count)
        self.operations.clear()
        return results


class InMemoryThrottlingService:
    """In-memory throttling stub mirroring production behaviour for tests."""

    def __init__(self) -> None:
        self._user_states: dict[str, _LoginState] = {}
        self._ip_states: dict[str, _LoginState] = {}
        self._pin_states: dict[str, LegacyThrottleState] = {}
        self._pin_last_failure: dict[str, datetime] = {}
        self._reset_requests: dict[str, list[datetime]] = {}

        self._username_threshold = settings.auth_login_username_threshold
        self._username_window = settings.auth_login_username_window_seconds
        self._ip_threshold = settings.auth_login_ip_threshold
        self._ip_window = settings.auth_login_ip_window_seconds
        self._delay_base = settings.auth_login_delay_base_seconds
        self._delay_cap = settings.auth_login_delay_cap_seconds
        self._lock_duration = settings.auth_login_lock_duration_seconds
        self._lockout_schedule = settings.auth_login_lockout_schedule_seconds
        self._max_lockouts = max(len(self._lockout_schedule), 1)

    async def evaluate_login(
        self,
        *,
        user_identifier: str | None,
        ip_identifier: str | None,
    ) -> ThrottleDecision:
        return self._build_decision(user_identifier, ip_identifier)

    async def register_login_failure(
        self,
        *,
        user_identifier: str | None,
        ip_identifier: str | None,
    ) -> ThrottleDecision:
        now = datetime.now(tz=UTC)

        if user_identifier:
            user_state = self._user_states.setdefault(user_identifier, _LoginState())
            if user_state.last_failure_at and (now - user_state.last_failure_at) > timedelta(
                seconds=self._username_window
            ):
                user_state.failure_count = 0
                user_state.next_allowed_at = None
                user_state.locked_until = None
                user_state.completed_lockouts = 0
                user_state.last_lockout_duration = 0
            if user_state.locked_until and now >= user_state.locked_until:
                user_state.locked_until = None
                user_state.completed_lockouts = 0
                user_state.failure_count = 0
            user_state.failure_count += 1
            user_state.last_failure_at = now

            if user_state.locked_until and now < user_state.locked_until:
                # Already locked; no further changes.
                pass
            elif user_state.failure_count % self._username_threshold == 0:
                user_state.completed_lockouts = min(
                    user_state.completed_lockouts + 1,
                    self._max_lockouts,
                )
                stage_index = min(user_state.completed_lockouts, len(self._lockout_schedule)) - 1
                duration = self._lockout_schedule[max(stage_index, 0)]
                user_state.last_lockout_duration = duration
                if user_state.completed_lockouts >= self._max_lockouts:
                    user_state.locked_until = now + timedelta(seconds=duration)
                    user_state.next_allowed_at = user_state.locked_until
                else:
                    user_state.next_allowed_at = now + timedelta(seconds=duration)
            elif user_state.next_allowed_at and now >= user_state.next_allowed_at:
                user_state.next_allowed_at = None

        if ip_identifier:
            ip_state = self._ip_states.setdefault(ip_identifier, _LoginState())
            if ip_state.last_failure_at and (now - ip_state.last_failure_at) > timedelta(
                seconds=self._ip_window
            ):
                ip_state.failure_count = 0
                ip_state.next_allowed_at = None
            ip_state.failure_count += 1
            ip_state.last_failure_at = now

            over_ip_threshold = max(ip_state.failure_count - self._ip_threshold, 0)
            if over_ip_threshold > 0:
                delay = min(self._delay_base * (over_ip_threshold**2), self._delay_cap)
                ip_state.next_allowed_at = now + timedelta(seconds=delay)
            else:
                ip_state.next_allowed_at = None

        return self._build_decision(user_identifier, ip_identifier)

    async def reset_login(self, user_identifier: str, ip_identifier: str | None = None) -> None:
        self._user_states.pop(user_identifier, None)
        if ip_identifier:
            self._ip_states.pop(ip_identifier, None)

    async def register_pin_failure(self, identifier: str) -> ThrottleDecision:
        state = await self._legacy_register_failure(identifier)
        return ThrottleDecision(
            allowed=state.is_allowed(),
            retry_after_seconds=state.retry_after_seconds,
            lock_until=state.locked_until,
        )

    async def get_pin_state(self, identifier: str) -> ThrottleDecision:
        state = await self._legacy_get_state(identifier)
        return ThrottleDecision(
            allowed=state.is_allowed(),
            retry_after_seconds=state.retry_after_seconds,
            lock_until=state.locked_until,
        )

    async def reset_pin(self, identifier: str) -> None:
        self._pin_states.pop(identifier, None)
        self._pin_last_failure.pop(identifier, None)

    async def register_reset_email_request(self, user_id: int) -> bool:
        now = datetime.now(tz=UTC)
        key = str(user_id)
        window_records = self._reset_requests.setdefault(key, [])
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

    def _build_decision(
        self,
        user_identifier: str | None,
        ip_identifier: str | None,
    ) -> ThrottleDecision:
        now = datetime.now(tz=UTC)
        retry_after = 0
        lock_until: datetime | None = None
        sources: dict[str, dict[str, object]] = {}
        failed_attempts: int | None = None
        lockout_stage: int | None = None
        lockout_stage_limit = self._max_lockouts
        lockout_duration_seconds: int | None = None
        account_locked = False

        if user_identifier:
            state = self._user_states.get(user_identifier)
            if state:
                entry = sources.setdefault('username', {})
                if state.failure_count:
                    entry['count'] = state.failure_count
                    failed_attempts = state.failure_count
                if state.locked_until and now < state.locked_until:
                    wait = int((state.locked_until - now).total_seconds())
                    retry_after = max(retry_after, wait)
                    lock_until = state.locked_until
                    entry['retry_after'] = wait
                    entry['lock_until'] = state.locked_until.isoformat()
                    entry['lockout_stage'] = self._max_lockouts
                    entry['lockout_stage_limit'] = self._max_lockouts
                    entry['lockout_duration_seconds'] = state.last_lockout_duration
                    entry['account_locked'] = True
                    lockout_stage = self._max_lockouts
                    lockout_duration_seconds = (
                        state.last_lockout_duration or lockout_duration_seconds
                    )
                    account_locked = True
                elif state.next_allowed_at and now < state.next_allowed_at:
                    wait = int((state.next_allowed_at - now).total_seconds())
                    retry_after = max(retry_after, wait)
                    entry['retry_after'] = wait
                    if state.completed_lockouts:
                        entry['lockout_stage'] = state.completed_lockouts
                        lockout_stage = state.completed_lockouts
                    entry['lockout_stage_limit'] = self._max_lockouts
                    if state.last_lockout_duration:
                        entry['lockout_duration_seconds'] = state.last_lockout_duration
                        lockout_duration_seconds = state.last_lockout_duration

        if ip_identifier:
            state = self._ip_states.get(ip_identifier)
            if state and state.next_allowed_at and now < state.next_allowed_at:
                wait = int((state.next_allowed_at - now).total_seconds())
                retry_after = max(retry_after, wait)
                sources['ip'] = {'retry_after': wait, 'count': state.failure_count}

        return ThrottleDecision(
            allowed=lock_until is None and retry_after <= 0,
            retry_after_seconds=retry_after or None,
            lock_until=lock_until,
            sources=sources or None,
            failed_attempts=failed_attempts,
            lockout_stage=lockout_stage,
            lockout_stage_limit=lockout_stage_limit,
            lockout_duration_seconds=lockout_duration_seconds,
            account_locked=account_locked,
        )

    async def _legacy_get_state(self, identifier: str) -> LegacyThrottleState:
        state = self._pin_states.get(identifier)
        if state is None:
            return LegacyThrottleState()

        now = datetime.now(tz=UTC)
        if state.locked_until and now >= state.locked_until:
            await self.reset_pin(identifier)
            return LegacyThrottleState()

        if state.next_allowed_at and now >= state.next_allowed_at:
            state.next_allowed_at = None

        return LegacyThrottleState(
            failure_count=state.failure_count,
            next_allowed_at=state.next_allowed_at,
            locked_until=state.locked_until,
        )

    async def _legacy_register_failure(self, identifier: str) -> LegacyThrottleState:
        now = datetime.now(tz=UTC)
        state = self._pin_states.get(identifier)
        last_failure = self._pin_last_failure.get(identifier)

        if state is None or (
            last_failure and (now - last_failure) > timedelta(seconds=THROTTLE_WINDOW_SECONDS)
        ):
            state = LegacyThrottleState()

        state.failure_count += 1

        if state.failure_count >= HARD_LOCK_AFTER:
            locked_until = now + timedelta(seconds=THROTTLE_STORAGE_TTL_SECONDS)
            state.locked_until = locked_until
            state.next_allowed_at = locked_until
        else:
            delay = THROTTLE_LADDER[min(state.failure_count, len(THROTTLE_LADDER)) - 1]
            state.next_allowed_at = now + timedelta(seconds=delay)
            state.locked_until = None

        self._pin_states[identifier] = state
        self._pin_last_failure[identifier] = now

        return LegacyThrottleState(
            failure_count=state.failure_count,
            next_allowed_at=state.next_allowed_at,
            locked_until=state.locked_until,
        )


@pytest_asyncio.fixture(scope='session')
async def engine(
    session_sqlite_event_loop_wakeup: None,
) -> AsyncGenerator[AsyncEngine, None]:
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
async def clean_database(
    engine: AsyncEngine,
    sqlite_event_loop_wakeup: None,
) -> AsyncGenerator[None, None]:
    async with engine.begin() as conn:
        await conn.exec_driver_sql('PRAGMA foreign_keys = OFF')
        await conn.run_sync(drop_all_tables)
        await conn.exec_driver_sql('PRAGMA foreign_keys = ON')
        await conn.run_sync(Base.metadata.create_all)
        await conn.run_sync(_create_geo_reference_tables)
        await conn.run_sync(_seed_academic_reference_tables)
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
def override_throttling(
    throttle_service: InMemoryThrottlingService,
) -> AsyncIterator[None]:
    app.dependency_overrides[get_auth_throttling_service] = lambda: throttle_service
    yield
    app.dependency_overrides.pop(get_auth_throttling_service, None)


@pytest.fixture
def forgot_policy_service() -> ForgotPasswordPolicyService:
    return ForgotPasswordPolicyService(client=FakeRedis())


@pytest.fixture(autouse=True)
def override_forgot_policy(
    forgot_policy_service: ForgotPasswordPolicyService,
) -> AsyncIterator[None]:
    app.dependency_overrides[get_forgot_password_policy_service] = lambda: forgot_policy_service
    yield
    app.dependency_overrides.pop(get_forgot_password_policy_service, None)


@pytest.fixture
def pin_change_policy_service() -> PinChangePolicyService:
    return PinChangePolicyService(client=FakeRedis())


@pytest.fixture(autouse=True)
def override_pin_change_policy(
    pin_change_policy_service: PinChangePolicyService,
) -> AsyncIterator[None]:
    app.dependency_overrides[get_pin_change_policy_service] = lambda: pin_change_policy_service
    yield
    app.dependency_overrides.pop(get_pin_change_policy_service, None)


class StubTurnstileVerificationService:
    async def verify(self, token: str | None, ip_address: str | None) -> VerificationOutcome:  # noqa: ARG002
        if token:
            return VerificationOutcome(passed=True)
        return VerificationOutcome(passed=False, error='missing-token')


@pytest.fixture(autouse=True)
def override_turnstile_verifier() -> AsyncIterator[None]:
    app.dependency_overrides[get_turnstile_verification_service] = (
        lambda: StubTurnstileVerificationService()
    )
    yield
    app.dependency_overrides.pop(get_turnstile_verification_service, None)


@pytest.fixture
def session_store_client() -> FakeRedis:
    return FakeRedis()


@pytest.fixture
def session_store_instance(session_store_client: FakeRedis) -> AuthSessionStore:
    return AuthSessionStore(client=session_store_client)


@pytest.fixture(autouse=True)
def override_session_store(
    session_store_instance: AuthSessionStore,
) -> AsyncIterator[None]:
    original = session_store_module.get_session_store
    original_strategy = user_manager_module.get_session_strategy

    def _strategy() -> AuthSessionStrategy:
        legacy = JWTStrategy(secret=settings.secret_key, lifetime_seconds=None)
        return AuthSessionStrategy(
            session_store=session_store_instance,
            legacy_strategy=legacy,
            legacy_grace_seconds=settings.auth_legacy_cookie_grace_seconds,
        )

    user_manager_module.get_session_strategy = _strategy
    session_store_module.get_session_store = lambda: session_store_instance
    app.dependency_overrides[get_session_store] = lambda: session_store_instance
    yield
    app.dependency_overrides.pop(get_session_store, None)
    session_store_module.get_session_store = original
    user_manager_module.get_session_strategy = original_strategy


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


@pytest.fixture
async def university_factory(
    db_session: AsyncSession,
) -> Callable[..., Awaitable[University]]:
    async def _factory(**overrides: object) -> University:
        record = University(
            name=str(overrides.get('name', 'Evaluation University')),
            acronym=str(overrides.get('acronym', 'EU')),
            street='123 Evaluation St',
            city='Test City',
            province='Test Province',
            country='Philippines',
            postal_code='6000',
            official_website='https://eval.example.edu',
            status=str(overrides.get('status', 'active')),
        )
        db_session.add(record)
        await db_session.flush()
        await db_session.refresh(record)
        return record

    return _factory


@pytest.fixture
async def user_factory(
    db_session: AsyncSession,
    university_factory: Callable[..., Awaitable[University]],
) -> Callable[..., Awaitable[User]]:
    async def _factory(
        *,
        university: University | None = None,
        username: str = 'test.user',
        role: str = 'student',
    ) -> User:
        uni = university or await university_factory()
        user = User(
            university_id=uni.id,
            school_id=f'SCH-{username}',
            first_name='Eval',
            last_name='User',
            username=username,
            email=f'{username}@example.edu',
            hashed_password='hashed-password',
            status=UserStatus.ACTIVE,
            is_active=True,
            is_verified=True,
            token_version=1,
        )
        db_session.add(user)
        await db_session.flush()
        await db_session.refresh(user)
        return user

    return _factory


@pytest.fixture
async def evaluation_template_factory(
    db_session: AsyncSession,
    university_factory: Callable[..., Awaitable[University]],
    user_factory: Callable[..., Awaitable[User]],
) -> Callable[..., Awaitable[EvaluationTemplate]]:
    counter = {'value': 0}

    async def _factory(
        *,
        university: University | None = None,
        created_by: User | None = None,
        status: TemplateStatus = TemplateStatus.ACTIVE,
        intended: IntendedEvaluator = IntendedEvaluator.STUDENT,
    ) -> EvaluationTemplate:
        counter['value'] += 1
        uni = university or await university_factory()
        creator = created_by or await user_factory(
            university=uni,
            username=f'creator{counter["value"]}',
        )
        template = EvaluationTemplate(
            university_id=uni.id,
            code=f'TPL-{counter["value"]:03d}',
            name=f'Evaluation Template {counter["value"]}',
            intended_evaluator=intended,
            likert_scale=LikertScale.FIVE_POINT,
            status=status,
            version=1,
            created_by=creator.id,
            updated_by=creator.id,
        )
        weights = (Decimal('33.34'), Decimal('33.33'), Decimal('33.33'))
        criteria: list[TemplateCriterion] = []
        for idx, weight in enumerate(weights):
            criterion = TemplateCriterion(
                order_index=idx,
                title=f'Criterion {idx + 1}',
                description='',
                weight_pct=weight,
            )
            template.criteria.append(criterion)
            criteria.append(criterion)
        for idx in range(3):
            template.questions.append(
                TemplateQuestion(
                    criterion=criteria[idx],
                    type=QuestionType.LIKERT,
                    prompt=f'Question {idx + 1}',
                    is_required=True,
                    order_index=idx,
                )
            )
        template.questions.append(
            TemplateQuestion(
                type=QuestionType.OPEN_ENDED,
                prompt='General feedback',
                is_required=False,
                order_index=99,
            )
        )
        db_session.add(template)
        await db_session.commit()
        await db_session.refresh(template)
        await db_session.refresh(template, attribute_names=['created_by_user'])
        return template

    return _factory


@pytest.fixture
def evaluation_respx(respx_mock):
    """Fixture configuring respx for evaluation-related outbound HTTP stubs."""

    respx_mock.assert_all_called = False
    respx_mock.assert_all_mocked = False
    return respx_mock
