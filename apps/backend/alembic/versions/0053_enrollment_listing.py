"""add enrollment listing read model

Revision ID: 0053_enrollment_listing
Revises: 0052_analysis_run_source_counts
Create Date: 2026-04-17 11:20:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "0053_enrollment_listing"
down_revision = "0052_analysis_run_source_counts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "enrollment_listing",
        sa.Column("enrollment_id", sa.BigInteger(), nullable=False),
        sa.Column("university_id", sa.Integer(), nullable=False),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("student_id", sa.Integer(), nullable=False),
        sa.Column("department_id", sa.Integer(), nullable=True),
        sa.Column("program_id", sa.Integer(), nullable=True),
        sa.Column("student_school_id", sa.String(length=100), nullable=False),
        sa.Column("student_first_name", sa.String(length=100), nullable=False),
        sa.Column("student_last_name", sa.String(length=100), nullable=False),
        sa.Column("student_name", sa.String(length=255), nullable=False),
        sa.Column("department_name", sa.String(length=255), nullable=True),
        sa.Column("program_name", sa.String(length=255), nullable=True),
        sa.Column("subject_offering_id", sa.BigInteger(), nullable=False),
        sa.Column("subject_id", sa.BigInteger(), nullable=False),
        sa.Column("faculty_id", sa.Integer(), nullable=False),
        sa.Column("school_term_id", sa.BigInteger(), nullable=False),
        sa.Column("school_year_id", sa.BigInteger(), nullable=False),
        sa.Column("school_year_start", sa.SmallInteger(), nullable=False),
        sa.Column("school_year_end", sa.SmallInteger(), nullable=False),
        sa.Column("school_year_is_active", sa.Boolean(), nullable=False),
        sa.Column("semester_label", sa.String(length=32), nullable=False),
        sa.Column("academic_term_label", sa.String(length=64), nullable=False),
        sa.Column("edp_code", sa.String(length=50), nullable=False),
        sa.Column("course_code", sa.String(length=50), nullable=False),
        sa.Column("descriptive_title", sa.String(length=255), nullable=True),
        sa.Column("instructor_first_name", sa.String(length=100), nullable=False),
        sa.Column("instructor_last_name", sa.String(length=100), nullable=False),
        sa.Column("instructor_name", sa.String(length=255), nullable=False),
        sa.Column("schedule_label", sa.String(length=255), nullable=True),
        sa.ForeignKeyConstraint(
            ["enrollment_id"], ["enrollments.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("enrollment_id"),
    )
    op.create_index(
        "ix_enrollment_listing_university_id",
        "enrollment_listing",
        ["university_id"],
        unique=False,
    )
    op.create_index(
        "ix_enrollment_listing_university_status_term",
        "enrollment_listing",
        ["university_id", "archived_at", "school_term_id"],
        unique=False,
    )
    op.create_index(
        "ix_enrollment_listing_university_current_scope",
        "enrollment_listing",
        ["university_id", "school_year_is_active", "school_year_end", "archived_at"],
        unique=False,
    )
    op.execute(
        """
        INSERT INTO enrollment_listing (
            enrollment_id,
            university_id,
            archived_at,
            student_id,
            department_id,
            program_id,
            student_school_id,
            student_first_name,
            student_last_name,
            student_name,
            department_name,
            program_name,
            subject_offering_id,
            subject_id,
            faculty_id,
            school_term_id,
            school_year_id,
            school_year_start,
            school_year_end,
            school_year_is_active,
            semester_label,
            academic_term_label,
            edp_code,
            course_code,
            descriptive_title,
            instructor_first_name,
            instructor_last_name,
            instructor_name,
            schedule_label
        )
        SELECT
            enrollments.id,
            enrollments.university_id,
            enrollments.archived_at,
            student.id,
            student.department_id,
            student.program_id,
            COALESCE(student.school_id, ''),
            student.first_name,
            student.last_name,
            TRIM(CONCAT_WS(' ', student.first_name, student.last_name)),
            departments.name,
            programs.name,
            offerings.id,
            offerings.subject_id,
            offerings.faculty_id,
            offerings.school_term_id,
            school_terms.school_year_id,
            school_years.year_start,
            school_years.year_end,
            school_years.is_active,
            school_terms.semester,
            CONCAT(school_years.year_start, '-', school_years.year_end, ' · ', school_terms.semester),
            offerings.edp_code,
            subjects.subject_name_abbreviated,
            subjects.subject_full_name,
            faculty.first_name,
            faculty.last_name,
            TRIM(CONCAT_WS(' ', faculty.first_name, faculty.last_name)),
            NULLIF(
                CONCAT_WS(
                    ' • ',
                    NULLIF(offerings.days, ''),
                    CASE
                        WHEN offerings.start_time IS NOT NULL AND offerings.end_time IS NOT NULL
                            THEN CONCAT(
                                DATE_FORMAT(offerings.start_time, '%H:%i'),
                                '-',
                                DATE_FORMAT(offerings.end_time, '%H:%i')
                            )
                        ELSE NULL
                    END,
                    NULLIF(offerings.room, '')
                ),
                ''
            )
        FROM enrollments
        JOIN users AS student
            ON student.id = enrollments.student_id
        JOIN subject_offerings AS offerings
            ON offerings.id = enrollments.subject_offering_id
        JOIN subjects
            ON subjects.id = offerings.subject_id
        JOIN users AS faculty
            ON faculty.id = offerings.faculty_id
        JOIN school_terms
            ON school_terms.id = offerings.school_term_id
        JOIN school_years
            ON school_years.id = school_terms.school_year_id
        LEFT JOIN departments
            ON departments.id = student.department_id
        LEFT JOIN programs
            ON programs.id = student.program_id
        """
    )


def downgrade() -> None:
    op.drop_index(
        "ix_enrollment_listing_university_current_scope",
        table_name="enrollment_listing",
    )
    op.drop_index(
        "ix_enrollment_listing_university_status_term", table_name="enrollment_listing"
    )
    op.drop_index(
        "ix_enrollment_listing_university_id", table_name="enrollment_listing"
    )
    op.drop_table("enrollment_listing")
