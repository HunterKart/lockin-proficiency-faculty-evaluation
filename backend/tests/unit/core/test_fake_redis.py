import asyncio

import pytest
from tests.conftest import FakeRedis


@pytest.mark.asyncio
async def test_fake_redis_setex_expires_after_ttl() -> None:
    redis = FakeRedis()
    await redis.setex('temp-key', 1, 'value')

    assert await redis.get('temp-key') == 'value'
    await asyncio.sleep(1.1)
    assert await redis.get('temp-key') is None


@pytest.mark.asyncio
async def test_fake_redis_expire_updates_ttl() -> None:
    redis = FakeRedis()
    await redis.set('persistent', 'value')
    await redis.expire('persistent', 1)

    assert await redis.get('persistent') == 'value'
    await asyncio.sleep(1.1)
    assert await redis.get('persistent') is None
