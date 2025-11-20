"""0025_drop_modality_default

Remove the server default on evaluation_periods.modality_id to avoid silent
backfilling when clients omit the field. Existing data remains intact.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = '0025_drop_modality_default'
down_revision = '0024_tenant_school_years'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column(
        'evaluation_periods',
        'modality_id',
        existing_type=sa.BigInteger(),
        server_default=None,
    )


def downgrade() -> None:
    op.alter_column(
        'evaluation_periods',
        'modality_id',
        existing_type=sa.BigInteger(),
        server_default=sa.text('2'),
    )
