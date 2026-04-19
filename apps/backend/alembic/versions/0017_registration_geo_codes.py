"""registration geo codes

Revision ID: 0017_registration_geo_codes
Revises: 0016_registration_address_update
Create Date: 2025-11-10 00:00:00.000000

"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import mysql


revision = "0017_registration_geo_codes"
down_revision = "0016_registration_address_update"
branch_labels = None
depends_on = None


TABLE_NAME = "university_registration_requests"


COUNTRY_ISO_COLUMN = sa.Column("country_iso2", sa.String(length=2), nullable=True)
STATE_ISO_COLUMN = sa.Column("state_iso2", sa.String(length=255), nullable=True)
STATE_ID_COLUMN = sa.Column(
    "state_id",
    sa.Integer().with_variant(mysql.MEDIUMINT(unsigned=True), "mysql"),
    nullable=True,
)
CITY_ID_COLUMN = sa.Column(
    "city_id",
    sa.Integer().with_variant(mysql.MEDIUMINT(unsigned=True), "mysql"),
    nullable=True,
)


def upgrade() -> None:
    op.add_column(TABLE_NAME, COUNTRY_ISO_COLUMN.copy())
    op.add_column(TABLE_NAME, STATE_ISO_COLUMN.copy())
    op.add_column(TABLE_NAME, STATE_ID_COLUMN.copy())
    op.add_column(TABLE_NAME, CITY_ID_COLUMN.copy())

    op.create_index("idx_reg_country_iso2", TABLE_NAME, ["country_iso2"])
    op.create_index("idx_reg_state_id", TABLE_NAME, ["state_id"])
    op.create_index("idx_reg_city_id", TABLE_NAME, ["city_id"])


def downgrade() -> None:
    op.drop_index("idx_reg_city_id", table_name=TABLE_NAME)
    op.drop_index("idx_reg_state_id", table_name=TABLE_NAME)
    op.drop_index("idx_reg_country_iso2", table_name=TABLE_NAME)

    op.drop_column(TABLE_NAME, "city_id")
    op.drop_column(TABLE_NAME, "state_id")
    op.drop_column(TABLE_NAME, "state_iso2")
    op.drop_column(TABLE_NAME, "country_iso2")
