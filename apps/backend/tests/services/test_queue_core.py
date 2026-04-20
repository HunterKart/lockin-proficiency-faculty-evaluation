from __future__ import annotations

from types import SimpleNamespace

import app.services.queue.core as queue_core


def test_get_rq_redis_connection_uses_rq_supported_defaults(
    monkeypatch,
) -> None:
    queue_core.get_rq_redis_connection.cache_clear()
    captured: dict[str, object] = {}

    def _fake_from_url(url: str, **kwargs):
        captured['url'] = url
        captured['kwargs'] = kwargs
        return object()

    monkeypatch.setattr(
        queue_core,
        'settings',
        SimpleNamespace(
            redis_url='redis://redis:6379/0',
            rq_worker_redis_url='redis://worker-redis:6379/1',
            rq_worker_redis_dsn='redis://worker-redis:6379/1',
            rq_worker_socket_timeout_seconds=900,
            rq_worker_health_check_interval_seconds=60,
            rq_worker_socket_keepalive=True,
        ),
    )
    monkeypatch.setattr(queue_core.redis, 'from_url', _fake_from_url)

    connection = queue_core.get_rq_redis_connection()

    assert connection is not None
    assert captured == {
        'url': 'redis://worker-redis:6379/1',
        'kwargs': {},
    }
    queue_core.get_rq_redis_connection.cache_clear()
