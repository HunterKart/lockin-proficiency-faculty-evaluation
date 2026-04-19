"""0023_academic_terms_modalities"""

from __future__ import annotations

from typing import Sequence

import sqlalchemy as sa
from alembic import op

revision = "0023_academic_terms_modalities"
down_revision = "1583140889df"
branch_labels = None
depends_on = None

SEMESTER_VALUES: Sequence[str] = ("1st Semester", "2nd Semester", "Summer")
MODALITY_VALUES: Sequence[str] = ("Online", "Face-to-Face", "Hybrid")
FACE_TO_FACE_ID = 2
FALLBACK_YEAR_ID_BASE = 1000
FALLBACK_YEAR_START_BASE = 1900


def _table(name: str, *columns: sa.Column) -> sa.Table:
    metadata = sa.MetaData()
    return sa.Table(name, metadata, *columns)


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    term_semester_enum = sa.Enum(*SEMESTER_VALUES, name="school_term_semester")
    modality_name_enum = sa.Enum(*MODALITY_VALUES, name="modality_name")

    if dialect != "mysql":
        term_semester_enum.create(bind, checkfirst=True)
        modality_name_enum.create(bind, checkfirst=True)

    op.create_table(
        "school_years",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("year_start", sa.SmallInteger(), nullable=False),
        sa.Column("year_end", sa.SmallInteger(), nullable=False),
        sa.UniqueConstraint("year_start", "year_end", name="uq_school_year"),
    )

    op.create_table(
        "school_terms",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("school_year_id", sa.BigInteger(), nullable=False),
        sa.Column("semester", term_semester_enum, nullable=False),
        sa.ForeignKeyConstraint(
            ["school_year_id"],
            ["school_years.id"],
            name="fk_school_terms_year_id",
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint("school_year_id", "semester", name="uq_school_term"),
    )
    op.create_index(
        "ix_school_terms_school_year_id",
        "school_terms",
        ["school_year_id"],
    )

    op.create_table(
        "modalities",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("name", modality_name_enum, nullable=False, unique=True),
    )

    school_years_table = _table(
        "school_years",
        sa.Column("id", sa.BigInteger()),
        sa.Column("year_start", sa.SmallInteger()),
        sa.Column("year_end", sa.SmallInteger()),
    )
    school_terms_table = _table(
        "school_terms",
        sa.Column("id", sa.BigInteger()),
        sa.Column("school_year_id", sa.BigInteger()),
        sa.Column("semester", term_semester_enum),
    )
    modalities_table = _table(
        "modalities",
        sa.Column("id", sa.BigInteger()),
        sa.Column("name", modality_name_enum),
    )
    evaluation_periods_table = _table(
        "evaluation_periods",
        sa.Column("id", sa.BigInteger()),
        sa.Column("term_id", sa.BigInteger()),
        sa.Column("modality_id", sa.BigInteger()),
    )

    op.bulk_insert(
        school_years_table,
        [
            {"id": 1, "year_start": 2024, "year_end": 2025},
            {"id": 2, "year_start": 2025, "year_end": 2026},
        ],
    )
    op.bulk_insert(
        school_terms_table,
        [
            {"id": 1, "school_year_id": 1, "semester": "1st Semester"},
            {"id": 2, "school_year_id": 1, "semester": "2nd Semester"},
            {"id": 3, "school_year_id": 1, "semester": "Summer"},
            {"id": 4, "school_year_id": 2, "semester": "1st Semester"},
            {"id": 5, "school_year_id": 2, "semester": "2nd Semester"},
            {"id": 6, "school_year_id": 2, "semester": "Summer"},
        ],
    )
    op.bulk_insert(
        modalities_table,
        [
            {"id": 1, "name": "Online"},
            {"id": 2, "name": "Face-to-Face"},
            {"id": 3, "name": "Hybrid"},
        ],
    )

    op.add_column(
        "evaluation_periods",
        sa.Column(
            "modality_id",
            sa.BigInteger(),
            nullable=True,
            server_default=sa.text(str(FACE_TO_FACE_ID)),
        ),
    )

    bind.execute(
        evaluation_periods_table.update()
        .where(evaluation_periods_table.c.modality_id.is_(None))
        .values(modality_id=FACE_TO_FACE_ID)
    )

    op.alter_column(
        "evaluation_periods",
        "modality_id",
        existing_type=sa.BigInteger(),
        nullable=False,
        server_default=sa.text(str(FACE_TO_FACE_ID)),
    )

    op.create_foreign_key(
        "fk_evaluation_periods_modality_id",
        "evaluation_periods",
        "modalities",
        ["modality_id"],
        ["id"],
        ondelete="RESTRICT",
    )

    existing_term_ids = bind.execute(sa.select(school_terms_table.c.id)).scalars().all()
    known_term_ids = {term_id for term_id in existing_term_ids if term_id is not None}

    period_term_ids = [
        row.term_id
        for row in bind.execute(
            sa.select(sa.distinct(evaluation_periods_table.c.term_id))
        ).fetchall()
        if row.term_id is not None
    ]

    fallback_terms: list[int] = [
        term_id for term_id in period_term_ids if term_id not in known_term_ids
    ]

    if fallback_terms:
        for index, term_id in enumerate(sorted(fallback_terms), start=1):
            fallback_year_id = FALLBACK_YEAR_ID_BASE + index
            bind.execute(
                sa.insert(school_years_table).values(
                    id=fallback_year_id,
                    year_start=FALLBACK_YEAR_START_BASE + index,
                    year_end=FALLBACK_YEAR_START_BASE + index + 1,
                )
            )
            bind.execute(
                sa.insert(school_terms_table).values(
                    id=term_id,
                    school_year_id=fallback_year_id,
                    semester="1st Semester",
                )
            )

    op.create_foreign_key(
        "fk_evaluation_periods_term_id",
        "evaluation_periods",
        "school_terms",
        ["term_id"],
        ["id"],
        ondelete="RESTRICT",
    )


def downgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    op.drop_constraint(
        "fk_evaluation_periods_term_id", "evaluation_periods", type_="foreignkey"
    )
    op.drop_constraint(
        "fk_evaluation_periods_modality_id",
        "evaluation_periods",
        type_="foreignkey",
    )
    op.drop_column("evaluation_periods", "modality_id")

    op.drop_index("ix_school_terms_school_year_id", table_name="school_terms")
    op.drop_table("modalities")
    op.drop_table("school_terms")
    op.drop_table("school_years")

    if dialect != "mysql":
        sa.Enum(name="modality_name").drop(bind, checkfirst=True)
        sa.Enum(name="school_term_semester").drop(bind, checkfirst=True)
