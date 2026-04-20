"""add historical taxonomy resolution fields

Revision ID: 0054_hist_taxonomy_resolution
Revises: 0053_enrollment_listing
Create Date: 2026-04-17 00:00:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op


# revision identifiers, used by Alembic.
revision = "0054_hist_taxonomy_resolution"
down_revision = "0053_enrollment_listing"
branch_labels = None
depends_on = None


def _has_column(bind, table_name: str, column_name: str) -> bool:
    inspector = sa.inspect(bind)
    return any(
        column["name"] == column_name for column in inspector.get_columns(table_name)
    )


def _enum(name: str, values: tuple[str, ...]) -> sa.Enum:
    return sa.Enum(*values, name=name)


def upgrade() -> None:
    bind = op.get_bind()
    resolution_status = _enum(
        "historical_taxonomy_resolution_status",
        ("provided", "confirmed", "unresolved"),
    )
    resolution_status.create(bind, checkfirst=True)

    if not _has_column(
        bind, "historical_evaluation_records", "resolved_major_department_label"
    ):
        op.add_column(
            "historical_evaluation_records",
            sa.Column(
                "resolved_major_department_label", sa.String(length=255), nullable=True
            ),
        )
    if not _has_column(
        bind, "historical_evaluation_records", "resolved_department_label"
    ):
        op.add_column(
            "historical_evaluation_records",
            sa.Column(
                "resolved_department_label", sa.String(length=255), nullable=True
            ),
        )
    if not _has_column(
        bind, "historical_evaluation_records", "major_department_resolution_status"
    ):
        op.add_column(
            "historical_evaluation_records",
            sa.Column(
                "major_department_resolution_status",
                resolution_status,
                nullable=False,
                server_default="unresolved",
            ),
        )
    if not _has_column(
        bind, "historical_evaluation_records", "department_resolution_status"
    ):
        op.add_column(
            "historical_evaluation_records",
            sa.Column(
                "department_resolution_status",
                resolution_status,
                nullable=False,
                server_default="unresolved",
            ),
        )

    op.execute(
        sa.text(
            """
            UPDATE historical_evaluation_records
            SET
                resolved_major_department_label = major_department_label,
                major_department_resolution_status = CASE
                    WHEN major_department_label IS NOT NULL AND TRIM(major_department_label) <> ''
                        THEN 'provided'
                    ELSE 'unresolved'
                END,
                resolved_department_label = department_label,
                department_resolution_status = CASE
                    WHEN department_label IS NOT NULL AND TRIM(department_label) <> ''
                        THEN 'provided'
                    ELSE 'unresolved'
                END
            """
        )
    )


def downgrade() -> None:
    bind = op.get_bind()
    resolution_status = _enum(
        "historical_taxonomy_resolution_status",
        ("provided", "confirmed", "unresolved"),
    )

    with op.batch_alter_table("historical_evaluation_records") as batch_op:
        if _has_column(
            bind, "historical_evaluation_records", "department_resolution_status"
        ):
            batch_op.drop_column("department_resolution_status")
        if _has_column(
            bind, "historical_evaluation_records", "major_department_resolution_status"
        ):
            batch_op.drop_column("major_department_resolution_status")
        if _has_column(
            bind, "historical_evaluation_records", "resolved_department_label"
        ):
            batch_op.drop_column("resolved_department_label")
        if _has_column(
            bind, "historical_evaluation_records", "resolved_major_department_label"
        ):
            batch_op.drop_column("resolved_major_department_label")

    resolution_status.drop(bind, checkfirst=True)
