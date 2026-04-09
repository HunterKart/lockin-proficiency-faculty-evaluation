from __future__ import annotations

import importlib.util
from pathlib import Path
from types import SimpleNamespace

import pytest
from app.core.config import Settings

MODULE_PATH = Path(__file__).resolve().parents[2] / 'scripts' / 'run_rq_worker.py'
MODULE_SPEC = importlib.util.spec_from_file_location('run_rq_worker', MODULE_PATH)
assert MODULE_SPEC is not None
assert MODULE_SPEC.loader is not None
run_rq_worker = importlib.util.module_from_spec(MODULE_SPEC)
MODULE_SPEC.loader.exec_module(run_rq_worker)


def test_required_rq_socket_timeout_seconds_matches_rq_runtime_formula() -> None:
    assert run_rq_worker.required_rq_socket_timeout_seconds(worker_ttl=420) == 415
    assert run_rq_worker.required_rq_socket_timeout_seconds(worker_ttl=20) == 15


def test_ensure_worker_socket_timeout_rejects_values_below_runtime_floor() -> None:
    with pytest.raises(RuntimeError, match='configured=414s required>=415s'):
        run_rq_worker.ensure_worker_socket_timeout(configured_timeout=414, worker_ttl=420)


def test_build_worker_connection_uses_worker_specific_redis_kwargs(monkeypatch) -> None:
    captured: dict[str, object] = {}

    def _fake_from_url(url: str, **kwargs):
        captured['url'] = url
        captured['kwargs'] = kwargs
        return object()

    monkeypatch.setattr(run_rq_worker.Redis, 'from_url', _fake_from_url)

    connection = run_rq_worker.build_worker_connection(
        Settings(
            _env_file=None,
            rq_worker_redis_url='redis://:worker-pass@worker-host:6379/1',
            rq_worker_socket_timeout_seconds=900,
            rq_worker_health_check_interval_seconds=60,
            rq_worker_socket_keepalive=True,
        )
    )

    assert connection is not None
    assert captured == {
        'url': 'redis://:worker-pass@worker-host:6379/1',
        'kwargs': {
            'socket_timeout': 900,
            'health_check_interval': 60,
            'socket_keepalive': True,
        },
    }


def test_run_worker_falls_back_to_default_redis_url(monkeypatch) -> None:
    settings = Settings(_env_file=None, redis_url='redis://:shared-pass@redis:6379/0')
    monkeypatch.setattr(run_rq_worker, 'load_settings', lambda: settings)

    captured: dict[str, object] = {}

    class _FakeConnection:
        def __init__(self) -> None:
            self.connection_pool = SimpleNamespace(
                connection_kwargs={'host': 'redis', 'db': 0, 'socket_timeout': 900}
            )

    def _fake_from_url(url: str, **kwargs):
        captured['url'] = url
        captured['kwargs'] = kwargs
        return _FakeConnection()

    class _FakeQueue:
        def __init__(self, name: str, *, connection) -> None:
            self.name = name
            self.connection = connection

    class _FakeWorker:
        def __init__(self, queues, *, connection) -> None:
            captured['queues'] = [queue.name for queue in queues]
            captured['connection'] = connection

        def work(self, *, with_scheduler: bool) -> None:
            captured['with_scheduler'] = with_scheduler

    monkeypatch.setattr(run_rq_worker.Redis, 'from_url', _fake_from_url)
    monkeypatch.setattr(run_rq_worker, 'Queue', _FakeQueue)
    monkeypatch.setattr(run_rq_worker, 'Worker', _FakeWorker)

    exit_code = run_rq_worker.run_worker(['analysis'])

    assert exit_code == 0
    assert captured['url'] == 'redis://:shared-pass@redis:6379/0'
    assert captured['kwargs'] == {
        'socket_timeout': 900,
        'health_check_interval': 60,
        'socket_keepalive': True,
    }
    assert captured['queues'] == ['analysis']
    assert captured['with_scheduler'] is False


def test_run_worker_invokes_asset_verification_when_requested(monkeypatch) -> None:
    settings = Settings(_env_file=None, redis_url='redis://:shared-pass@redis:6379/0')
    monkeypatch.setattr(run_rq_worker, 'load_settings', lambda: settings)

    calls: list[str] = []

    class _FakeConnection:
        def __init__(self) -> None:
            self.connection_pool = SimpleNamespace(connection_kwargs={'host': 'redis', 'db': 0})

    class _FakeQueue:
        def __init__(self, name: str, *, connection) -> None:
            self.name = name
            self.connection = connection

    class _FakeWorker:
        def __init__(self, queues, *, connection) -> None:
            self.queues = queues
            self.connection = connection

        def work(self, *, with_scheduler: bool) -> None:
            calls.append(f'work:{with_scheduler}')

    monkeypatch.setattr(
        run_rq_worker,
        'run_analysis_ml_asset_verification',
        lambda settings: calls.append(settings.analysis_pipeline_model_release_name),
    )
    monkeypatch.setattr(run_rq_worker.Redis, 'from_url', lambda url, **kwargs: _FakeConnection())
    monkeypatch.setattr(run_rq_worker, 'Queue', _FakeQueue)
    monkeypatch.setattr(run_rq_worker, 'Worker', _FakeWorker)

    exit_code = run_rq_worker.run_worker(['--verify-analysis-ml-assets', 'analysis-ml'])

    assert exit_code == 0
    assert calls == [
        'hunterkart-proficiency-xlm-roberta-sentiment-analysis',
        'work:False',
    ]


def test_run_worker_passes_with_scheduler_to_worker(monkeypatch) -> None:
    settings = Settings(_env_file=None, redis_url='redis://:shared-pass@redis:6379/0')
    monkeypatch.setattr(run_rq_worker, 'load_settings', lambda: settings)

    captured: dict[str, object] = {}

    class _FakeConnection:
        def __init__(self) -> None:
            self.connection_pool = SimpleNamespace(connection_kwargs={'host': 'redis', 'db': 0})

    class _FakeQueue:
        def __init__(self, name: str, *, connection) -> None:
            self.name = name
            self.connection = connection

    class _FakeWorker:
        def __init__(self, queues, *, connection) -> None:
            self.queues = queues
            self.connection = connection

        def work(self, *, with_scheduler: bool) -> None:
            captured['with_scheduler'] = with_scheduler

    monkeypatch.setattr(run_rq_worker.Redis, 'from_url', lambda url, **kwargs: _FakeConnection())
    monkeypatch.setattr(run_rq_worker, 'Queue', _FakeQueue)
    monkeypatch.setattr(run_rq_worker, 'Worker', _FakeWorker)

    exit_code = run_rq_worker.run_worker(['--with-scheduler', 'email', 'default'])

    assert exit_code == 0
    assert captured['with_scheduler'] is True


def test_parse_args_requires_at_least_one_queue() -> None:
    with pytest.raises(SystemExit):
        run_rq_worker.parse_args([])
