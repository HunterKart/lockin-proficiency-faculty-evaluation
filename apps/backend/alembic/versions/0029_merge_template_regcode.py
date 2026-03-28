"""merge registration code and template-name migration heads

Revision ID: 0029_merge_template_regcode
Revises: 0028_reg_codes_admin_fields, 0028_template_name_unique
Create Date: 2026-02-22 00:00:00.000000

"""

from __future__ import annotations

revision = '0029_merge_template_regcode'
down_revision = ('0028_reg_codes_admin_fields', '0028_template_name_unique')
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
