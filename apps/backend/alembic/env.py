from __future__ import annotations

import sys
from logging.config import fileConfig
from pathlib import Path

from alembic import context
from sqlalchemy import engine_from_config, pool, text

backend_path = Path(__file__).resolve().parents[1]
if str(backend_path) not in sys.path:
    sys.path.insert(0, str(backend_path))

from app.core.config import settings  # noqa: E402
from app.core.timezone import MYSQL_TIMEZONE_OFFSET  # noqa: E402
from app.db.base import Base, import_all_models  # noqa: E402

# this is the Alembic Config object, which provides
# access to the values within the .ini file in use.
config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

config.set_main_option("sqlalchemy.url", settings.alembic_database_url)

import_all_models()
target_metadata = Base.metadata


def _configure_online_context(connection) -> None:
    dialect_name = connection.dialect.name
    is_mysql = dialect_name.startswith("mysql")

    kwargs: dict[str, object] = {
        "connection": connection,
        "target_metadata": target_metadata,
    }
    if is_mysql:
        kwargs["transaction_per_migration"] = False

    context.configure(**kwargs)

    if is_mysql:
        revision = context.get_context().get_current_revision()
        connection.execute(text("SET time_zone = :tz"), {"tz": MYSQL_TIMEZONE_OFFSET})
        if revision == "0011_user_prefs_profile_image":
            email_nullable = connection.execute(
                text(
                    "SELECT IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS "
                    "WHERE TABLE_SCHEMA = DATABASE() "
                    "AND TABLE_NAME = 'users' "
                    "AND COLUMN_NAME = 'email'"
                )
            ).scalar_one_or_none()
            if email_nullable == "YES":
                context.log.warn(
                    "Detected schema drift: users.email is nullable but alembic_version is still "
                    "at 0011_user_prefs_profile_image. "
                    "Run `alembic stamp 0012_make_users_email_nullable` "
                    "to realign before upgrading."
                )
    elif dialect_name != "sqlite":
        connection.execute(text("SET time_zone = :tz"), {"tz": MYSQL_TIMEZONE_OFFSET})


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode."""
    context.configure(
        url=settings.alembic_database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode."""

    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    with connectable.connect() as connection:
        if connection.dialect.name.startswith("mysql"):
            connection = connection.execution_options(isolation_level="AUTOCOMMIT")

        _configure_online_context(connection)

        if connection.dialect.name.startswith("mysql"):
            context.run_migrations()
        else:
            with context.begin_transaction():
                context.run_migrations()

    connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
