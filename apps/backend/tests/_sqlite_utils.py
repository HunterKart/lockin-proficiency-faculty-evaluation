from __future__ import annotations

import sqlalchemy as sa


def drop_all_tables(connection: sa.Connection) -> None:
    inspector = sa.inspect(connection)
    for table_name in inspector.get_table_names():
        connection.execute(sa.text(f'DROP TABLE IF EXISTS "{table_name}"'))
