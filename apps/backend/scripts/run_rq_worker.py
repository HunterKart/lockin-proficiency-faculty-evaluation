from __future__ import annotations

import argparse
import logging
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import TYPE_CHECKING

from redis import Redis
from rq import Queue, Worker
from rq.defaults import DEFAULT_WORKER_TTL

SCRIPT_DIR = Path(__file__).resolve().parent
BACKEND_ROOT = SCRIPT_DIR.parent
for search_path in (SCRIPT_DIR, BACKEND_ROOT):
    if str(search_path) not in sys.path:
        sys.path.insert(0, str(search_path))

if TYPE_CHECKING:
    from app.core.config import Settings

logger = logging.getLogger(__name__)


def load_settings() -> Settings:
    from app.core.config import Settings

    env_path = BACKEND_ROOT / '.env'
    if env_path.is_file():
        return Settings(_env_file=env_path)
    return Settings(_env_file=None)


def required_rq_socket_timeout_seconds(*, worker_ttl: int = DEFAULT_WORKER_TTL) -> int:
    dequeue_timeout = max(1, worker_ttl - 15)
    return dequeue_timeout + 10


def ensure_worker_socket_timeout(
    *,
    configured_timeout: int,
    worker_ttl: int = DEFAULT_WORKER_TTL,
) -> int:
    required_timeout = required_rq_socket_timeout_seconds(worker_ttl=worker_ttl)
    if configured_timeout < required_timeout:
        raise RuntimeError(
            'RQ worker socket timeout is too small for the installed runtime: '
            f'configured={configured_timeout}s required>={required_timeout}s'
        )
    return required_timeout


def build_worker_connection(settings: Settings) -> Redis:
    return Redis.from_url(
        settings.rq_worker_redis_dsn,
        socket_timeout=settings.rq_worker_socket_timeout_seconds,
        health_check_interval=settings.rq_worker_health_check_interval_seconds,
        socket_keepalive=settings.rq_worker_socket_keepalive,
    )


def run_analysis_ml_asset_verification(settings: Settings) -> None:
    from verify_analysis_ml_worker_assets import verify_analysis_ml_worker_assets

    verify_analysis_ml_worker_assets(settings)


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description='Start an RQ worker with repo-managed Redis settings.'
    )
    parser.add_argument(
        '--with-scheduler',
        action='store_true',
        help='Run the RQ scheduler alongside the worker.',
    )
    parser.add_argument(
        '--verify-analysis-ml-assets',
        action='store_true',
        help='Verify analysis-ml runtime assets before worker startup.',
    )
    parser.add_argument('queues', nargs='+', help='RQ queue names to consume in priority order.')
    return parser.parse_args(argv)


def run_worker(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    settings = load_settings()
    required_timeout = ensure_worker_socket_timeout(
        configured_timeout=settings.rq_worker_socket_timeout_seconds
    )

    if args.verify_analysis_ml_assets:
        run_analysis_ml_asset_verification(settings)

    connection = build_worker_connection(settings)
    connection_kwargs = connection.connection_pool.connection_kwargs
    logger.info(
        'rq worker bootstrap '
        '(queues=%s host=%s db=%s socket_timeout=%ss required_socket_timeout>=%ss '
        'health_check_interval=%ss socket_keepalive=%s with_scheduler=%s)',
        ','.join(args.queues),
        connection_kwargs.get('host', 'unknown'),
        connection_kwargs.get('db', 'unknown'),
        settings.rq_worker_socket_timeout_seconds,
        required_timeout,
        settings.rq_worker_health_check_interval_seconds,
        settings.rq_worker_socket_keepalive,
        args.with_scheduler,
    )

    queues = [Queue(name, connection=connection) for name in args.queues]
    worker = Worker(queues, connection=connection)
    worker.work(with_scheduler=args.with_scheduler)
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format='%(message)s')
    try:
        return run_worker(argv)
    except Exception as exc:
        print(f'RQ worker bootstrap failed: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
