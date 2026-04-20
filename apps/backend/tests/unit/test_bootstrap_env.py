from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

MODULE_PATH = Path(__file__).resolve().parents[4] / 'scripts' / 'bootstrap_env.py'
MODULE_SPEC = importlib.util.spec_from_file_location('bootstrap_env', MODULE_PATH)
assert MODULE_SPEC is not None
assert MODULE_SPEC.loader is not None
bootstrap_env = importlib.util.module_from_spec(MODULE_SPEC)
MODULE_SPEC.loader.exec_module(bootstrap_env)


def test_sync_missing_keys_inserts_within_section_not_end() -> None:
    example = '# Section A\nA=1\nB=2\n\n# Section C\nC=3\nD=4\n'
    target = '# Section A\nA=custom\n\n# Section C\nC=3\nD=4\nEXTRA=keep\n'

    updated, inserted = bootstrap_env.sync_missing_keys_in_example_order(
        target,
        example,
        bootstrap_env.env_map(example),
    )

    assert inserted == ['B']
    assert updated == ('# Section A\nA=custom\nB=2\n\n# Section C\nC=3\nD=4\nEXTRA=keep\n')


def test_sync_missing_keys_preserves_example_order_in_same_gap() -> None:
    example = 'A=1\nB=2\nC=3\nD=4\n'
    target = 'A=custom\nD=4\n'

    updated, inserted = bootstrap_env.sync_missing_keys_in_example_order(
        target,
        example,
        bootstrap_env.env_map(example),
    )

    assert inserted == ['B', 'C']
    assert updated == 'A=custom\nB=2\nC=3\nD=4\n'


def test_sync_missing_keys_uses_following_anchor_when_predecessor_missing() -> None:
    example = '# Group\nA=1\nB=2\nC=3\n'
    target = '# Group\nB=9\nC=3\n'

    updated, inserted = bootstrap_env.sync_missing_keys_in_example_order(
        target,
        example,
        bootstrap_env.env_map(example),
    )

    assert inserted == ['A']
    assert updated == '# Group\nA=1\nB=9\nC=3\n'


def test_sync_missing_keys_is_idempotent() -> None:
    example = 'A=1\nB=2\nC=3\n'
    target = 'A=1\nC=3\n'

    first_updated, first_inserted = bootstrap_env.sync_missing_keys_in_example_order(
        target,
        example,
        bootstrap_env.env_map(example),
    )
    second_updated, second_inserted = bootstrap_env.sync_missing_keys_in_example_order(
        first_updated,
        example,
        bootstrap_env.env_map(example),
    )

    assert first_inserted == ['B']
    assert second_inserted == []
    assert second_updated == first_updated


@pytest.mark.parametrize(
    ('db_host', 'redis_host'),
    [('127.0.0.1', '127.0.0.1'), ('db', 'redis')],
)
def test_backend_overrides_fill_missing_keys_with_environment_specific_values(
    db_host: str,
    redis_host: str,
) -> None:
    stack_credentials = {
        'MYSQL_ROOT_PASSWORD': 'root-secret',
        'MYSQL_DATABASE': 'proficiency_database',
        'MYSQL_USER': 'proficiency',
        'MYSQL_PASSWORD': 'db-secret',
        'REDIS_PASSWORD': 'redis-secret',
        'REDIS_DB': '0',
    }
    example = (
        'DATABASE_URL=mysql+aiomysql://proficiency:proficiency@db:3306/app?charset=utf8mb4\n'
        'ALEMBIC_DATABASE_URL=mysql+pymysql://proficiency:proficiency@db:3306/app?charset=utf8mb4\n'
        'REDIS_HOST=redis\n'
        'REDIS_PASSWORD=change-me\n'
        'REDIS_URL=redis://:change-me@redis:6379/0\n'
        'SECRET_KEY=change-me-locally\n'
        'LOG_LEVEL=INFO\n'
    )
    target = 'LOG_LEVEL=DEBUG\n'
    secret = 'fixed-secret'

    overrides = bootstrap_env.backend_updates_from_content(
        example,
        db_host=db_host,
        redis_host=redis_host,
        secret_key=secret,
        stack_credentials=stack_credentials,
    )
    updated, inserted = bootstrap_env.sync_missing_keys_in_example_order(
        target,
        example,
        bootstrap_env.env_map(example) | overrides,
    )

    assert inserted == [
        'DATABASE_URL',
        'ALEMBIC_DATABASE_URL',
        'REDIS_HOST',
        'REDIS_PASSWORD',
        'REDIS_URL',
        'SECRET_KEY',
    ]
    assert f'@{db_host}:3306' in updated
    assert f'REDIS_HOST={redis_host}\n' in updated
    expected_redis_url = (
        f'REDIS_URL=redis://:{stack_credentials["REDIS_PASSWORD"]}@{redis_host}:6379/0\n'
    )
    assert expected_redis_url in updated
    assert f'REDIS_PASSWORD={stack_credentials["REDIS_PASSWORD"]}\n' in updated
    assert f'SECRET_KEY={secret}\n' in updated
    assert updated.endswith('LOG_LEVEL=DEBUG\n')
