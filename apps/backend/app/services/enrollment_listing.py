from __future__ import annotations

from collections.abc import Iterable
from datetime import time

from sqlalchemy import case, delete, distinct, func, insert, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.core.config import settings
from app.models.academic import (
    Enrollment,
    SchoolTerm,
    SchoolYear,
    Subject,
    SubjectOffering,
)
from app.models.department import Department
from app.models.enrollment_listing import EnrollmentListing, EnrollmentTermSummaryProjection
from app.models.program import Program
from app.models.user import User


def _full_name(first_name: str | None, last_name: str | None) -> str | None:
    parts = [
        part.strip() for part in (first_name, last_name) if isinstance(part, str) and part.strip()
    ]
    return ' '.join(parts) if parts else None


def _format_time_value(value: time | None) -> str | None:
    if value is None:
        return None
    return value.strftime('%H:%M')


def _format_schedule_label(
    *,
    days: str | None,
    start_time: time | None,
    end_time: time | None,
    room: str | None,
) -> str | None:
    time_range = (
        f'{_format_time_value(start_time)}-{_format_time_value(end_time)}'
        if start_time is not None and end_time is not None
        else None
    )
    base_parts = [part for part in [days, time_range, room] if part]
    return ' • '.join(base_parts) if base_parts else None


def _chunk_values(values: list[int], *, chunk_size: int) -> Iterable[list[int]]:
    for start in range(0, len(values), chunk_size):
        yield values[start : start + chunk_size]


class EnrollmentListingSyncService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def refresh_university(self, *, university_id: int) -> None:
        await self._session.execute(
            delete(EnrollmentTermSummaryProjection).where(
                EnrollmentTermSummaryProjection.university_id == university_id
            )
        )
        await self._session.execute(
            delete(EnrollmentListing).where(EnrollmentListing.university_id == university_id)
        )
        enrollment_ids = await self._load_enrollment_ids(
            select(Enrollment.id).where(Enrollment.university_id == university_id)
        )
        await self.refresh_enrollment_ids(enrollment_ids=enrollment_ids)

    async def refresh_enrollment_ids(self, *, enrollment_ids: Iterable[int]) -> None:
        normalized_ids = sorted({int(value) for value in enrollment_ids if value is not None})
        if not normalized_ids:
            return

        chunk_size = settings.university_setup_import_batch_size
        affected_term_ids: set[int] = set()
        for chunk in _chunk_values(normalized_ids, chunk_size=chunk_size):
            affected_term_ids.update(await self._load_existing_term_ids(enrollment_ids=chunk))
            await self._session.execute(
                delete(EnrollmentListing).where(EnrollmentListing.enrollment_id.in_(chunk))
            )

            rows = await self._load_source_rows(enrollment_ids=chunk)
            if not rows:
                continue

            affected_term_ids.update(
                int(row['school_term_id']) for row in rows if row.get('school_term_id') is not None
            )
            await self._session.execute(insert(EnrollmentListing), rows)

        await self._refresh_term_summaries(school_term_ids=affected_term_ids)

    async def refresh_for_user_ids(
        self,
        *,
        university_id: int,
        user_ids: Iterable[int],
    ) -> None:
        normalized_ids = sorted({int(value) for value in user_ids if value is not None})
        if not normalized_ids:
            return
        enrollment_ids = await self._load_enrollment_ids(
            select(Enrollment.id)
            .join(SubjectOffering, SubjectOffering.id == Enrollment.subject_offering_id)
            .where(
                Enrollment.university_id == university_id,
                or_(
                    Enrollment.student_id.in_(normalized_ids),
                    SubjectOffering.faculty_id.in_(normalized_ids),
                ),
            )
        )
        await self.refresh_enrollment_ids(enrollment_ids=enrollment_ids)

    async def refresh_for_subject_ids(
        self,
        *,
        university_id: int,
        subject_ids: Iterable[int],
    ) -> None:
        normalized_ids = sorted({int(value) for value in subject_ids if value is not None})
        if not normalized_ids:
            return
        enrollment_ids = await self._load_enrollment_ids(
            select(Enrollment.id)
            .join(SubjectOffering, SubjectOffering.id == Enrollment.subject_offering_id)
            .where(
                Enrollment.university_id == university_id,
                SubjectOffering.subject_id.in_(normalized_ids),
            )
        )
        await self.refresh_enrollment_ids(enrollment_ids=enrollment_ids)

    async def refresh_for_subject_offering_ids(
        self,
        *,
        university_id: int,
        subject_offering_ids: Iterable[int],
    ) -> None:
        normalized_ids = sorted({int(value) for value in subject_offering_ids if value is not None})
        if not normalized_ids:
            return
        enrollment_ids = await self._load_enrollment_ids(
            select(Enrollment.id).where(
                Enrollment.university_id == university_id,
                Enrollment.subject_offering_id.in_(normalized_ids),
            )
        )
        await self.refresh_enrollment_ids(enrollment_ids=enrollment_ids)

    async def refresh_for_department_ids(
        self,
        *,
        university_id: int,
        department_ids: Iterable[int],
    ) -> None:
        normalized_ids = sorted({int(value) for value in department_ids if value is not None})
        if not normalized_ids:
            return
        student_alias = aliased(User)
        enrollment_ids = await self._load_enrollment_ids(
            select(Enrollment.id)
            .join(student_alias, student_alias.id == Enrollment.student_id)
            .where(
                Enrollment.university_id == university_id,
                student_alias.department_id.in_(normalized_ids),
            )
        )
        await self.refresh_enrollment_ids(enrollment_ids=enrollment_ids)

    async def refresh_for_program_ids(
        self,
        *,
        university_id: int,
        program_ids: Iterable[int],
    ) -> None:
        normalized_ids = sorted({int(value) for value in program_ids if value is not None})
        if not normalized_ids:
            return
        student_alias = aliased(User)
        enrollment_ids = await self._load_enrollment_ids(
            select(Enrollment.id)
            .join(student_alias, student_alias.id == Enrollment.student_id)
            .where(
                Enrollment.university_id == university_id,
                student_alias.program_id.in_(normalized_ids),
            )
        )
        await self.refresh_enrollment_ids(enrollment_ids=enrollment_ids)

    async def refresh_for_school_year_ids(
        self,
        *,
        university_id: int,
        school_year_ids: Iterable[int],
    ) -> None:
        normalized_ids = sorted({int(value) for value in school_year_ids if value is not None})
        if not normalized_ids:
            return
        enrollment_ids = await self._load_enrollment_ids(
            select(Enrollment.id)
            .join(SubjectOffering, SubjectOffering.id == Enrollment.subject_offering_id)
            .join(SchoolTerm, SchoolTerm.id == SubjectOffering.school_term_id)
            .where(
                Enrollment.university_id == university_id,
                SchoolTerm.school_year_id.in_(normalized_ids),
            )
        )
        await self.refresh_enrollment_ids(enrollment_ids=enrollment_ids)

    async def _load_enrollment_ids(self, statement) -> list[int]:
        result = await self._session.scalars(statement)
        return [int(value) for value in result.all() if value is not None]

    async def _load_existing_term_ids(self, *, enrollment_ids: list[int]) -> list[int]:
        result = await self._session.scalars(
            select(EnrollmentListing.school_term_id)
            .where(EnrollmentListing.enrollment_id.in_(enrollment_ids))
            .distinct()
        )
        return [int(value) for value in result.all() if value is not None]

    async def _load_source_rows(self, *, enrollment_ids: list[int]) -> list[dict[str, object]]:
        student_alias = aliased(User)
        faculty_alias = aliased(User)
        subject_alias = aliased(Subject)
        school_term_alias = aliased(SchoolTerm)
        school_year_alias = aliased(SchoolYear)
        department_alias = aliased(Department)
        program_alias = aliased(Program)

        result = await self._session.execute(
            select(
                Enrollment.id,
                Enrollment.university_id,
                Enrollment.archived_at,
                student_alias.id,
                student_alias.department_id,
                student_alias.program_id,
                student_alias.school_id,
                student_alias.first_name,
                student_alias.last_name,
                SubjectOffering.id,
                SubjectOffering.subject_id,
                SubjectOffering.faculty_id,
                SubjectOffering.school_term_id,
                SubjectOffering.edp_code,
                SubjectOffering.days,
                SubjectOffering.start_time,
                SubjectOffering.end_time,
                SubjectOffering.room,
                subject_alias.subject_name_abbreviated,
                subject_alias.subject_full_name,
                faculty_alias.first_name,
                faculty_alias.last_name,
                school_term_alias.school_year_id,
                school_term_alias.semester,
                school_year_alias.is_active,
                school_year_alias.year_start,
                school_year_alias.year_end,
                department_alias.name,
                program_alias.name,
            )
            .select_from(Enrollment)
            .join(student_alias, student_alias.id == Enrollment.student_id)
            .join(SubjectOffering, SubjectOffering.id == Enrollment.subject_offering_id)
            .join(subject_alias, subject_alias.id == SubjectOffering.subject_id)
            .join(faculty_alias, faculty_alias.id == SubjectOffering.faculty_id)
            .join(
                school_term_alias,
                school_term_alias.id == SubjectOffering.school_term_id,
            )
            .join(
                school_year_alias,
                school_year_alias.id == school_term_alias.school_year_id,
            )
            .outerjoin(department_alias, department_alias.id == student_alias.department_id)
            .outerjoin(program_alias, program_alias.id == student_alias.program_id)
            .where(Enrollment.id.in_(enrollment_ids))
            .order_by(Enrollment.id.asc())
        )

        payloads: list[dict[str, object]] = []
        for row in result.all():
            semester = row[23]
            semester_label = semester.value if hasattr(semester, 'value') else str(semester)
            student_name = _full_name(row[7], row[8]) or f'User {row[3]}'
            instructor_name = _full_name(row[20], row[21]) or f'User {row[11]}'
            payloads.append(
                {
                    'enrollment_id': int(row[0]),
                    'university_id': int(row[1]),
                    'archived_at': row[2],
                    'student_id': int(row[3]),
                    'department_id': int(row[4]) if row[4] is not None else None,
                    'program_id': int(row[5]) if row[5] is not None else None,
                    'student_school_id': row[6] or '',
                    'student_first_name': row[7],
                    'student_last_name': row[8],
                    'student_name': student_name,
                    'department_name': row[27],
                    'program_name': row[28],
                    'subject_offering_id': int(row[9]),
                    'subject_id': int(row[10]),
                    'faculty_id': int(row[11]),
                    'school_term_id': int(row[12]),
                    'school_year_id': int(row[22]),
                    'school_year_start': int(row[25]),
                    'school_year_end': int(row[26]),
                    'school_year_is_active': bool(row[24]),
                    'semester_label': semester_label,
                    'academic_term_label': f'{row[25]}-{row[26]} · {semester_label}',
                    'edp_code': row[13],
                    'course_code': row[18],
                    'descriptive_title': row[19],
                    'instructor_first_name': row[20],
                    'instructor_last_name': row[21],
                    'instructor_name': instructor_name,
                    'schedule_label': _format_schedule_label(
                        days=row[14],
                        start_time=row[15],
                        end_time=row[16],
                        room=row[17],
                    ),
                }
            )
        return payloads

    async def _refresh_term_summaries(self, *, school_term_ids: Iterable[int]) -> None:
        normalized_ids = sorted({int(value) for value in school_term_ids if value is not None})
        if not normalized_ids:
            return

        chunk_size = settings.university_setup_import_batch_size
        for chunk in _chunk_values(normalized_ids, chunk_size=chunk_size):
            await self._session.execute(
                delete(EnrollmentTermSummaryProjection).where(
                    EnrollmentTermSummaryProjection.school_term_id.in_(chunk)
                )
            )
            rows = await self._load_term_summary_rows(school_term_ids=chunk)
            if rows:
                await self._session.execute(insert(EnrollmentTermSummaryProjection), rows)

    async def _load_term_summary_rows(
        self,
        *,
        school_term_ids: list[int],
    ) -> list[dict[str, object]]:
        result = await self._session.execute(
            select(
                EnrollmentListing.school_term_id,
                EnrollmentListing.university_id,
                EnrollmentListing.academic_term_label,
                EnrollmentListing.school_year_is_active,
                EnrollmentListing.school_year_start,
                EnrollmentListing.school_year_end,
                EnrollmentListing.semester_label,
                func.count(EnrollmentListing.enrollment_id).label('record_count'),
                func.count(distinct(EnrollmentListing.student_id)).label('student_count'),
                func.count(distinct(EnrollmentListing.subject_offering_id)).label(
                    'subject_offering_count'
                ),
                func.sum(case((EnrollmentListing.archived_at.is_(None), 1), else_=0)).label(
                    'active_record_count'
                ),
                func.sum(case((EnrollmentListing.archived_at.is_not(None), 1), else_=0)).label(
                    'archived_record_count'
                ),
                func.max(Enrollment.created_at).label('last_record_added_at'),
                func.max(Enrollment.updated_at).label('last_record_updated_at'),
            )
            .select_from(EnrollmentListing)
            .join(Enrollment, Enrollment.id == EnrollmentListing.enrollment_id)
            .where(EnrollmentListing.school_term_id.in_(school_term_ids))
            .group_by(
                EnrollmentListing.school_term_id,
                EnrollmentListing.university_id,
                EnrollmentListing.academic_term_label,
                EnrollmentListing.school_year_is_active,
                EnrollmentListing.school_year_start,
                EnrollmentListing.school_year_end,
                EnrollmentListing.semester_label,
            )
            .order_by(EnrollmentListing.school_term_id.asc())
        )

        payloads: list[dict[str, object]] = []
        for row in result.all():
            payloads.append(
                {
                    'school_term_id': int(row.school_term_id),
                    'university_id': int(row.university_id),
                    'academic_term_label': row.academic_term_label,
                    'school_year_is_active': bool(row.school_year_is_active),
                    'school_year_start': int(row.school_year_start),
                    'school_year_end': int(row.school_year_end),
                    'semester_label': row.semester_label,
                    'record_count': int(row.record_count or 0),
                    'student_count': int(row.student_count or 0),
                    'subject_offering_count': int(row.subject_offering_count or 0),
                    'active_record_count': int(row.active_record_count or 0),
                    'archived_record_count': int(row.archived_record_count or 0),
                    'last_record_added_at': row.last_record_added_at,
                    'last_record_updated_at': row.last_record_updated_at,
                }
            )
        return payloads


__all__ = ['EnrollmentListingSyncService']
