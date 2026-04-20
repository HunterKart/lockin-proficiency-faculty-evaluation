"""add enrollment term summary projection

Revision ID: 0060_enrollment_term_summary
Revises: 0059_remove_analysis_fallback
Create Date: 2026-04-20 14:20:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = '0060_enrollment_term_summary'
down_revision = '0059_remove_analysis_fallback'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'enrollment_term_summary',
        sa.Column('school_term_id', sa.BigInteger(), nullable=False),
        sa.Column('university_id', sa.Integer(), nullable=False),
        sa.Column('academic_term_label', sa.String(length=64), nullable=False),
        sa.Column('school_year_is_active', sa.Boolean(), nullable=False),
        sa.Column('school_year_start', sa.SmallInteger(), nullable=False),
        sa.Column('school_year_end', sa.SmallInteger(), nullable=False),
        sa.Column('semester_label', sa.String(length=32), nullable=False),
        sa.Column('record_count', sa.Integer(), nullable=False),
        sa.Column('student_count', sa.Integer(), nullable=False),
        sa.Column('subject_offering_count', sa.Integer(), nullable=False),
        sa.Column('active_record_count', sa.Integer(), nullable=False),
        sa.Column('archived_record_count', sa.Integer(), nullable=False),
        sa.Column('last_record_added_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('last_record_updated_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['school_term_id'], ['school_terms.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('school_term_id'),
    )
    op.create_index(
        'ix_enrollment_term_summary_university_id',
        'enrollment_term_summary',
        ['university_id'],
        unique=False,
    )
    op.create_index(
        'ix_enrollment_term_summary_university_scope',
        'enrollment_term_summary',
        ['university_id', 'school_year_is_active', 'school_year_end', 'school_year_start'],
        unique=False,
    )
    op.create_index(
        'ix_enrollment_listing_university_term_sort',
        'enrollment_listing',
        [
            'university_id',
            'school_term_id',
            'archived_at',
            'edp_code',
            'student_last_name',
            'student_first_name',
            'enrollment_id',
        ],
        unique=False,
    )
    op.execute(
        """
        INSERT INTO enrollment_term_summary (
            school_term_id,
            university_id,
            academic_term_label,
            school_year_is_active,
            school_year_start,
            school_year_end,
            semester_label,
            record_count,
            student_count,
            subject_offering_count,
            active_record_count,
            archived_record_count,
            last_record_added_at,
            last_record_updated_at
        )
        SELECT
            listing.school_term_id,
            listing.university_id,
            listing.academic_term_label,
            listing.school_year_is_active,
            listing.school_year_start,
            listing.school_year_end,
            listing.semester_label,
            COUNT(listing.enrollment_id),
            COUNT(DISTINCT listing.student_id),
            COUNT(DISTINCT listing.subject_offering_id),
            SUM(CASE WHEN listing.archived_at IS NULL THEN 1 ELSE 0 END),
            SUM(CASE WHEN listing.archived_at IS NOT NULL THEN 1 ELSE 0 END),
            MAX(enrollments.created_at),
            MAX(enrollments.updated_at)
        FROM enrollment_listing AS listing
        JOIN enrollments
            ON enrollments.id = listing.enrollment_id
        GROUP BY
            listing.school_term_id,
            listing.university_id,
            listing.academic_term_label,
            listing.school_year_is_active,
            listing.school_year_start,
            listing.school_year_end,
            listing.semester_label
        """
    )


def downgrade() -> None:
    op.drop_index(
        'ix_enrollment_listing_university_term_sort',
        table_name='enrollment_listing',
    )
    op.drop_index(
        'ix_enrollment_term_summary_university_scope',
        table_name='enrollment_term_summary',
    )
    op.drop_index(
        'ix_enrollment_term_summary_university_id',
        table_name='enrollment_term_summary',
    )
    op.drop_table('enrollment_term_summary')
