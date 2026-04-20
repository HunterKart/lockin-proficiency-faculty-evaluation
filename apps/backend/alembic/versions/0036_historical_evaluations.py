"""add historical evaluations storage

Revision ID: 0036_historical_evaluations
Revises: 0035_major_department_refactor
Create Date: 2026-04-05 00:00:00.000000

"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0036_historical_evaluations"
down_revision = "0035_major_department_refactor"
branch_labels = None
depends_on = None

source_kind_enum = sa.Enum(
    "imported_file",
    "auto_archived_submission",
    name="historical_evaluation_source_kind",
)
education_level_enum = sa.Enum(
    "basic_ed",
    "senior_high",
    "college",
    name="historical_evaluation_education_level",
)


def upgrade() -> None:
    bind = op.get_bind()
    source_kind_enum.create(bind, checkfirst=True)
    education_level_enum.create(bind, checkfirst=True)

    # This head revision is repaired in place because it fails on clean MySQL
    # upgrades before any follow-up migration could run.
    op.create_table(
        "historical_evaluation_archives",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("university_id", sa.Integer(), nullable=False),
        sa.Column("source_kind", source_kind_enum, nullable=False),
        sa.Column("source_label", sa.String(length=255), nullable=False),
        sa.Column("education_level", education_level_enum, nullable=False),
        sa.Column("academic_year_label", sa.String(length=32), nullable=False),
        sa.Column("semester_label", sa.String(length=32), nullable=False),
        sa.Column("template_id", sa.BigInteger(), nullable=False),
        sa.Column("template_version_id", sa.BigInteger(), nullable=True),
        sa.Column("template_version_number", sa.Integer(), nullable=False),
        sa.Column("template_name_snapshot", sa.String(length=255), nullable=False),
        sa.Column("source_period_id", sa.BigInteger(), nullable=True),
        sa.Column("created_by_user_id", sa.Integer(), nullable=True),
        sa.Column("row_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("warning_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("error_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"], ["users.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["source_period_id"], ["evaluation_periods.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["template_id"], ["evaluation_templates.id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["template_version_id"],
            ["evaluation_template_versions.id"],
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["university_id"], ["universities.id"], ondelete="CASCADE"
        ),
    )
    op.create_index(
        "ix_historical_evaluation_archives_university_id",
        "historical_evaluation_archives",
        ["university_id"],
    )
    op.create_index(
        "ix_historical_evaluation_archives_template_version_id",
        "historical_evaluation_archives",
        ["template_version_id"],
    )
    op.create_index(
        "ix_hist_eval_archives_university_created",
        "historical_evaluation_archives",
        ["university_id", "created_at"],
    )
    op.create_index(
        "ix_hist_eval_archives_university_term",
        "historical_evaluation_archives",
        ["university_id", "academic_year_label", "semester_label"],
    )
    op.create_index(
        "ix_hist_eval_archives_source_period_id",
        "historical_evaluation_archives",
        ["source_period_id"],
    )

    op.create_table(
        "historical_evaluation_records",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("archive_id", sa.BigInteger(), nullable=False),
        sa.Column("source_row_number", sa.Integer(), nullable=True),
        sa.Column("student_school_id", sa.String(length=100), nullable=True),
        sa.Column("student_first_name", sa.String(length=255), nullable=True),
        sa.Column("student_last_name", sa.String(length=255), nullable=True),
        sa.Column("faculty_school_id", sa.String(length=100), nullable=True),
        sa.Column("faculty_first_name", sa.String(length=255), nullable=True),
        sa.Column("faculty_last_name", sa.String(length=255), nullable=True),
        sa.Column("subject_offering_edp_code", sa.String(length=50), nullable=True),
        sa.Column("subject_title", sa.String(length=255), nullable=True),
        sa.Column("subject_sub_type", sa.String(length=64), nullable=True),
        sa.Column("major_department_label", sa.String(length=255), nullable=True),
        sa.Column("department_label", sa.String(length=255), nullable=True),
        sa.Column("program_label", sa.String(length=255), nullable=True),
        sa.Column("section_label", sa.String(length=120), nullable=True),
        sa.Column("active_term_label", sa.String(length=64), nullable=True),
        sa.Column("registered_on", sa.DateTime(timezone=True), nullable=False),
        sa.Column("eval_comments", sa.Text(), nullable=True),
        sa.Column("raw_row_json", sa.JSON(), nullable=False),
        sa.Column("student_user_id", sa.Integer(), nullable=True),
        sa.Column("faculty_user_id", sa.Integer(), nullable=True),
        sa.Column("subject_id", sa.BigInteger(), nullable=True),
        sa.Column("subject_offering_id", sa.BigInteger(), nullable=True),
        sa.Column("source_submission_id", sa.BigInteger(), nullable=True),
        sa.ForeignKeyConstraint(
            ["archive_id"],
            ["historical_evaluation_archives.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(["faculty_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(
            ["source_submission_id"],
            ["evaluation_submissions.id"],
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(["student_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["subject_id"], ["subjects.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(
            ["subject_offering_id"],
            ["subject_offerings.id"],
            ondelete="SET NULL",
        ),
    )
    op.create_index(
        "ix_hist_eval_records_archive_id",
        "historical_evaluation_records",
        ["archive_id"],
    )
    op.create_index(
        "ix_hist_eval_records_student_user_id",
        "historical_evaluation_records",
        ["student_user_id"],
    )
    op.create_index(
        "ix_hist_eval_records_faculty_user_id",
        "historical_evaluation_records",
        ["faculty_user_id"],
    )
    op.create_index(
        "ix_hist_eval_records_subject_offering_id",
        "historical_evaluation_records",
        ["subject_offering_id"],
    )
    op.create_index(
        "ix_hist_eval_records_source_submission_id",
        "historical_evaluation_records",
        ["source_submission_id"],
    )

    op.create_table(
        "historical_evaluation_sections",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("record_id", sa.BigInteger(), nullable=False),
        sa.Column("section_number", sa.Integer(), nullable=False),
        sa.Column("answers_text", sa.Text(), nullable=False),
        sa.Column("section_score", sa.Numeric(12, 9), nullable=True),
        sa.ForeignKeyConstraint(
            ["record_id"],
            ["historical_evaluation_records.id"],
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint(
            "record_id",
            "section_number",
            name="uq_hist_eval_sections_record_num",
        ),
    )
    op.create_index(
        "ix_hist_eval_sections_record_id",
        "historical_evaluation_sections",
        ["record_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_hist_eval_sections_record_id", table_name="historical_evaluation_sections"
    )
    op.drop_table("historical_evaluation_sections")

    op.drop_index(
        "ix_hist_eval_records_source_submission_id",
        table_name="historical_evaluation_records",
    )
    op.drop_index(
        "ix_hist_eval_records_subject_offering_id",
        table_name="historical_evaluation_records",
    )
    op.drop_index(
        "ix_hist_eval_records_faculty_user_id",
        table_name="historical_evaluation_records",
    )
    op.drop_index(
        "ix_hist_eval_records_student_user_id",
        table_name="historical_evaluation_records",
    )
    op.drop_index(
        "ix_hist_eval_records_archive_id", table_name="historical_evaluation_records"
    )
    op.drop_table("historical_evaluation_records")

    op.drop_index(
        "ix_hist_eval_archives_source_period_id",
        table_name="historical_evaluation_archives",
    )
    op.drop_index(
        "ix_hist_eval_archives_university_term",
        table_name="historical_evaluation_archives",
    )
    op.drop_index(
        "ix_hist_eval_archives_university_created",
        table_name="historical_evaluation_archives",
    )
    op.drop_index(
        "ix_historical_evaluation_archives_template_version_id",
        table_name="historical_evaluation_archives",
    )
    op.drop_index(
        "ix_historical_evaluation_archives_university_id",
        table_name="historical_evaluation_archives",
    )
    op.drop_table("historical_evaluation_archives")

    bind = op.get_bind()
    education_level_enum.drop(bind, checkfirst=True)
    source_kind_enum.drop(bind, checkfirst=True)
