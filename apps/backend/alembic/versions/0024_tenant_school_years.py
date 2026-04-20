"""0024_tenant_school_years"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0024_tenant_school_years"
down_revision = "0023_academic_terms_modalities"
branch_labels = None
depends_on = None


school_years_table = sa.table(
    "school_years",
    sa.column("id", sa.BigInteger()),
    sa.column("university_id", sa.Integer()),
)

school_terms_table = sa.table(
    "school_terms",
    sa.column("id", sa.BigInteger()),
    sa.column("school_year_id", sa.BigInteger()),
    sa.column("university_id", sa.Integer()),
)


def upgrade() -> None:
    op.add_column(
        "school_years", sa.Column("university_id", sa.Integer(), nullable=True)
    )
    op.add_column(
        "school_years",
        sa.Column(
            "is_active", sa.Boolean(), nullable=False, server_default=sa.text("1")
        ),
    )
    op.create_index("ix_school_years_university_id", "school_years", ["university_id"])
    op.create_foreign_key(
        "fk_school_years_university_id",
        "school_years",
        "universities",
        ["university_id"],
        ["id"],
        ondelete="CASCADE",
    )

    op.add_column(
        "school_terms", sa.Column("university_id", sa.Integer(), nullable=True)
    )
    op.create_index("ix_school_terms_university_id", "school_terms", ["university_id"])
    op.create_foreign_key(
        "fk_school_terms_university_id",
        "school_terms",
        "universities",
        ["university_id"],
        ["id"],
        ondelete="CASCADE",
    )

    op.drop_constraint("uq_school_year", "school_years", type_="unique")
    op.create_unique_constraint(
        "uq_school_year_university",
        "school_years",
        ["university_id", "year_start", "year_end"],
    )

    bind = op.get_bind()
    join_stmt = sa.select(
        school_terms_table.c.id,
        school_years_table.c.university_id,
    ).select_from(
        school_terms_table.join(
            school_years_table,
            school_terms_table.c.school_year_id == school_years_table.c.id,
        )
    )
    rows = bind.execute(join_stmt).all()
    for term_id, university_id in rows:
        bind.execute(
            school_terms_table.update()
            .where(school_terms_table.c.id == term_id)
            .values(university_id=university_id)
        )

    op.alter_column("school_years", "is_active", server_default=None)


def downgrade() -> None:
    op.drop_constraint(
        "fk_school_terms_university_id", "school_terms", type_="foreignkey"
    )
    op.drop_index("ix_school_terms_university_id", table_name="school_terms")
    op.drop_column("school_terms", "university_id")

    op.drop_constraint(
        "fk_school_years_university_id", "school_years", type_="foreignkey"
    )
    op.drop_index("ix_school_years_university_id", table_name="school_years")
    op.drop_constraint("uq_school_year_university", "school_years", type_="unique")
    op.create_unique_constraint(
        "uq_school_year", "school_years", ["year_start", "year_end"]
    )
    op.drop_column("school_years", "is_active")
    op.drop_column("school_years", "university_id")
