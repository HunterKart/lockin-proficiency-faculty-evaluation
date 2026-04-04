from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, time

from sqlalchemy import Select, distinct, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, selectinload

from app.models.academic import Enrollment, Modality, SchoolTerm, SchoolYear, Subject, SubjectOffering, SubjectType
from app.models.department import Department
from app.models.evaluations import EvaluationSubmission, EvaluationTask, EvaluationTaskDraft
from app.models.major_department import MajorDepartment
from app.models.program import Program
from app.models.role import Role, RoleName
from app.models.user import User
from app.models.user_role import UserRole
from app.schemas.university_setup import (
    DepartmentCreateRequest,
    DepartmentRead,
    DepartmentsProgramsResponse,
    DepartmentUpdateRequest,
    HeadUserOption,
    MajorDepartmentCreateRequest,
    MajorDepartmentOption,
    MajorDepartmentUpdateRequest,
    ProgramCreateRequest,
    ProgramRead,
    ProgramUpdateRequest,
    SubjectOfferingCreateRequest,
    SubjectOfferingFacultyOption,
    SubjectOfferingRead,
    SubjectOfferingSubjectOption,
    SubjectOfferingsResponse,
    SubjectOfferingUpdateRequest,
    SubjectCreateRequest,
    SubjectRead,
    SubjectsResponse,
    SubjectUpdateRequest,
)

PROGRAM_DUPLICATE_MESSAGE = 'This program code already exists for your university.'
MAJOR_DEPARTMENT_NAME_DUPLICATE_MESSAGE = (
    'This major department name already exists for your university.'
)
MAJOR_DEPARTMENT_CODE_DUPLICATE_MESSAGE = (
    'This major department code already exists for your university.'
)
SUBJECT_DUPLICATE_MESSAGE = 'This course code already exists for your university.'
SUBJECT_OFFERING_DUPLICATE_MESSAGE = 'This EDP code already exists for your university.'


@dataclass(slots=True)
class UniversitySetupServiceError(Exception):
    status_code: int
    code: str
    message: str


class UniversitySetupService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_departments_programs(
        self, *, university_id: int | None
    ) -> DepartmentsProgramsResponse:
        if university_id is None:
            return DepartmentsProgramsResponse(departments=[], major_departments=[], head_users=[])

        major_departments_result = await self._session.execute(
            select(MajorDepartment)
            .where(MajorDepartment.university_id == university_id)
            .order_by(MajorDepartment.name.asc())
        )
        major_departments = major_departments_result.scalars().all()

        major_department = aliased(MajorDepartment)
        head_user = aliased(User)
        departments_result = await self._session.execute(
            select(Department, major_department.name, head_user.first_name, head_user.last_name)
            .join(major_department, Department.major_department_id == major_department.id)
            .outerjoin(head_user, Department.head_user_id == head_user.id)
            .options(selectinload(Department.programs))
            .where(Department.university_id == university_id)
            .order_by(major_department.name.asc(), Department.name.asc())
        )

        department_rows: list[DepartmentRead] = []
        for department, major_name, head_first_name, head_last_name in departments_result.all():
            programs = sorted(
                department.programs, key=lambda item: (item.program_code.lower(), item.name.lower())
            )
            department_rows.append(
                DepartmentRead(
                    id=department.id,
                    name=department.name,
                    short_name=department.short_name,
                    major_department_id=department.major_department_id,
                    major_department_name=major_name,
                    head_user_id=department.head_user_id,
                    head_display_name=_full_name(head_first_name, head_last_name),
                    programs=[
                        ProgramRead(
                            id=program.id,
                            department_id=program.department_id,
                            name=program.name,
                            program_code=program.program_code,
                        )
                        for program in programs
                    ],
                )
            )

        head_users_result = await self._session.execute(
            select(User.id, User.first_name, User.last_name, Role.name)
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(
                User.university_id == university_id,
                User.is_active.is_(True),
                Role.name == RoleName.DEPARTMENT_HEAD.value,
            )
            .order_by(User.last_name.asc(), User.first_name.asc(), Role.name.asc())
        )
        grouped_users: dict[int, HeadUserOption] = {}
        for user_id, first_name, last_name, role_name in head_users_result.all():
            existing = grouped_users.get(user_id)
            if existing is None:
                existing = HeadUserOption(
                    id=user_id,
                    full_name=_full_name(first_name, last_name) or f'User {user_id}',
                    role_names=[],
                )
                grouped_users[user_id] = existing
            if role_name not in existing.role_names:
                existing.role_names.append(role_name)

        return DepartmentsProgramsResponse(
            departments=department_rows,
            major_departments=[
                MajorDepartmentOption(id=item.id, name=item.name, short_name=item.code)
                for item in major_departments
            ],
            head_users=sorted(grouped_users.values(), key=lambda item: item.full_name.lower()),
        )

    async def list_subjects(self, *, university_id: int | None) -> SubjectsResponse:
        if university_id is None:
            return SubjectsResponse(subjects=[])
        result = await self._session.execute(
            select(Subject)
            .where(Subject.university_id == university_id)
            .order_by(
                Subject.subject_name_abbreviated.asc(),
                Subject.subject_full_name.asc(),
                Subject.id.asc(),
            )
        )
        return SubjectsResponse(
            subjects=[
                SubjectRead(
                    id=int(subject.id),
                    course_code=subject.subject_name_abbreviated,
                    descriptive_title=subject.subject_full_name,
                )
                for subject in result.scalars().all()
            ]
        )

    async def list_subject_offerings(
        self,
        *,
        university_id: int | None,
    ) -> SubjectOfferingsResponse:
        if university_id is None:
            return SubjectOfferingsResponse(offerings=[], subjects=[], faculty=[])

        subject_alias = aliased(Subject)
        faculty_alias = aliased(User)
        school_term_alias = aliased(SchoolTerm)
        school_year_alias = aliased(SchoolYear)
        modality_alias = aliased(Modality)

        offerings_result = await self._session.execute(
            select(
                SubjectOffering,
                subject_alias.subject_name_abbreviated,
                subject_alias.subject_full_name,
                faculty_alias.first_name,
                faculty_alias.last_name,
                school_term_alias.id,
                school_term_alias.semester,
                school_year_alias.year_start,
                school_year_alias.year_end,
                modality_alias.id,
                modality_alias.name,
            )
            .join(subject_alias, SubjectOffering.subject_id == subject_alias.id)
            .join(faculty_alias, SubjectOffering.faculty_id == faculty_alias.id)
            .join(school_term_alias, SubjectOffering.school_term_id == school_term_alias.id)
            .join(school_year_alias, school_term_alias.school_year_id == school_year_alias.id)
            .outerjoin(modality_alias, SubjectOffering.modality_id == modality_alias.id)
            .where(SubjectOffering.university_id == university_id)
            .order_by(
                school_year_alias.year_start.desc(),
                school_year_alias.year_end.desc(),
                school_term_alias.id.desc(),
                SubjectOffering.edp_code.asc(),
            )
        )

        offerings = [
            SubjectOfferingRead(
                id=int(offering.id),
                edp_code=offering.edp_code,
                subject_id=int(offering.subject_id),
                course_code=course_code,
                descriptive_title=descriptive_title,
                days=offering.days,
                start_time=_format_time_value(offering.start_time),
                end_time=_format_time_value(offering.end_time),
                room=offering.room,
                subject_type=offering.subject_type.value
                if hasattr(offering.subject_type, 'value')
                else str(offering.subject_type),
                faculty_id=int(offering.faculty_id),
                instructor_name=_full_name(first_name, last_name) or f'User {offering.faculty_id}',
                school_term_id=int(term_id),
                academic_term_label=f'{year_start}-{year_end} · {semester.value if hasattr(semester, "value") else semester}',
                modality_id=int(modality_id) if modality_id is not None else None,
                modality_label=modality_name.value if hasattr(modality_name, 'value') else modality_name,
            )
            for (
                offering,
                course_code,
                descriptive_title,
                first_name,
                last_name,
                term_id,
                semester,
                year_start,
                year_end,
                modality_id,
                modality_name,
            ) in offerings_result.all()
        ]

        subjects_result = await self._session.execute(
            select(Subject)
            .where(Subject.university_id == university_id)
            .order_by(Subject.subject_name_abbreviated.asc(), Subject.subject_full_name.asc())
        )
        faculty_result = await self._session.execute(
            select(User.id, User.first_name, User.last_name)
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(
                User.university_id == university_id,
                User.is_active.is_(True),
                Role.name == RoleName.FACULTY.value,
            )
            .order_by(User.last_name.asc(), User.first_name.asc())
        )

        return SubjectOfferingsResponse(
            offerings=offerings,
            subjects=[
                SubjectOfferingSubjectOption(
                    id=int(subject.id),
                    course_code=subject.subject_name_abbreviated,
                    descriptive_title=subject.subject_full_name,
                )
                for subject in subjects_result.scalars().all()
            ],
            faculty=[
                SubjectOfferingFacultyOption(
                    id=int(user_id),
                    full_name=_full_name(first_name, last_name) or f'User {user_id}',
                )
                for user_id, first_name, last_name in faculty_result.all()
            ],
        )

    async def create_subject_offering(
        self,
        *,
        university_id: int,
        payload: SubjectOfferingCreateRequest,
    ) -> SubjectOfferingRead:
        subject = await self._load_subject(university_id=university_id, subject_id=payload.subject_id)
        faculty = await self._ensure_faculty_user(
            university_id=university_id,
            faculty_user_id=payload.faculty_id,
        )
        school_term = await self._ensure_school_term(
            university_id=university_id,
            school_term_id=payload.school_term_id,
        )
        modality = await self._ensure_modality(modality_id=payload.modality_id)
        subject_type = _parse_subject_type(payload.subject_type)
        start_time, end_time = _validate_time_range(payload.start_time, payload.end_time)

        offering = SubjectOffering(
            university_id=university_id,
            subject_id=subject.id,
            faculty_id=faculty.id,
            school_term_id=school_term.id,
            modality_id=modality.id,
            edp_code=payload.edp_code,
            subject_type=subject_type,
            days=payload.days,
            start_time=start_time,
            end_time=end_time,
            room=_normalize_optional(payload.room),
        )
        self._session.add(offering)
        await self._commit_with_conflict_handling(entity='subject_offering')
        return await self._serialize_subject_offering(offering=offering, school_term=school_term)

    async def update_subject_offering(
        self,
        *,
        university_id: int,
        offering_id: int,
        payload: SubjectOfferingUpdateRequest,
    ) -> SubjectOfferingRead:
        offering = await self._load_subject_offering(
            university_id=university_id,
            offering_id=offering_id,
        )
        await self._load_subject(university_id=university_id, subject_id=payload.subject_id)
        faculty = await self._ensure_faculty_user(
            university_id=university_id,
            faculty_user_id=payload.faculty_id,
        )
        school_term = await self._ensure_school_term(
            university_id=university_id,
            school_term_id=payload.school_term_id,
        )
        modality = await self._ensure_modality(modality_id=payload.modality_id)
        subject_type = _parse_subject_type(payload.subject_type)
        start_time, end_time = _validate_time_range(payload.start_time, payload.end_time)

        offering.edp_code = payload.edp_code
        offering.subject_id = payload.subject_id
        offering.faculty_id = faculty.id
        offering.school_term_id = school_term.id
        offering.modality_id = modality.id
        offering.subject_type = subject_type
        offering.days = payload.days
        offering.start_time = start_time
        offering.end_time = end_time
        offering.room = _normalize_optional(payload.room)
        await self._commit_with_conflict_handling(entity='subject_offering')
        return await self._serialize_subject_offering(offering=offering, school_term=school_term)

    async def delete_subject_offering(
        self,
        *,
        university_id: int,
        offering_id: int,
    ) -> None:
        offering = await self._load_subject_offering(
            university_id=university_id,
            offering_id=offering_id,
        )
        linked_enrollment = await self._session.scalar(
            select(Enrollment.id)
            .where(Enrollment.subject_offering_id == offering.id)
            .limit(1)
        )
        if linked_enrollment is not None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='SUBJECT_OFFERING_IN_USE',
                message='This subject offering is already linked to active records.',
            )
        linked_eval_task = await self._session.scalar(
            select(EvaluationTask.id)
            .where(EvaluationTask.subject_offering_id == offering.id)
            .limit(1)
        )
        linked_eval_submission = await self._session.scalar(
            select(EvaluationSubmission.id)
            .where(EvaluationSubmission.subject_offering_id == offering.id)
            .limit(1)
        )
        linked_eval_draft = await self._session.scalar(
            select(EvaluationTaskDraft.id)
            .where(EvaluationTaskDraft.subject_offering_id == offering.id)
            .limit(1)
        )
        if any(
            linked_id is not None
            for linked_id in (linked_eval_task, linked_eval_submission, linked_eval_draft)
        ):
            raise UniversitySetupServiceError(
                status_code=400,
                code='SUBJECT_OFFERING_IN_USE',
                message='This subject offering is already linked to active records.',
            )
        await self._session.delete(offering)
        await self._session.commit()

    async def create_subject(
        self,
        *,
        university_id: int,
        payload: SubjectCreateRequest,
    ) -> SubjectRead:
        subject = Subject(
            university_id=university_id,
            subject_name_abbreviated=payload.course_code,
            subject_full_name=_normalize_optional(payload.descriptive_title),
        )
        self._session.add(subject)
        await self._commit_with_conflict_handling(entity='subject')
        return SubjectRead(
            id=int(subject.id),
            course_code=subject.subject_name_abbreviated,
            descriptive_title=subject.subject_full_name,
        )

    async def update_subject(
        self,
        *,
        university_id: int,
        subject_id: int,
        payload: SubjectUpdateRequest,
    ) -> SubjectRead:
        subject = await self._load_subject(university_id=university_id, subject_id=subject_id)
        subject.subject_name_abbreviated = payload.course_code
        subject.subject_full_name = _normalize_optional(payload.descriptive_title)
        await self._commit_with_conflict_handling(entity='subject')
        return SubjectRead(
            id=int(subject.id),
            course_code=subject.subject_name_abbreviated,
            descriptive_title=subject.subject_full_name,
        )

    async def delete_subject(self, *, university_id: int, subject_id: int) -> None:
        subject = await self._load_subject(university_id=university_id, subject_id=subject_id)
        linked_offering_id = await self._session.scalar(
            select(SubjectOffering.id)
            .where(
                SubjectOffering.university_id == university_id,
                SubjectOffering.subject_id == subject.id,
            )
            .limit(1)
        )
        if linked_offering_id is not None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='SUBJECT_IN_USE',
                message='This subject is still referenced by one or more subject offerings.',
            )
        await self._session.delete(subject)
        await self._session.commit()

    async def get_department(self, *, university_id: int, department_id: int) -> DepartmentRead:
        department = await self._load_department(
            university_id=university_id,
            department_id=department_id,
        )
        return await self._serialize_department(university_id=university_id, department=department)

    async def create_major_department(
        self,
        *,
        university_id: int,
        payload: MajorDepartmentCreateRequest,
    ) -> MajorDepartmentOption:
        major_department = MajorDepartment(
            university_id=university_id,
            name=payload.name,
            code=payload.short_name,
        )
        self._session.add(major_department)
        await self._commit_with_conflict_handling(entity='major_department')
        return MajorDepartmentOption(
            id=major_department.id,
            name=major_department.name,
            short_name=major_department.code,
        )

    async def update_major_department(
        self,
        *,
        university_id: int,
        major_department_id: int,
        payload: MajorDepartmentUpdateRequest,
    ) -> MajorDepartmentOption:
        major_department = await self._ensure_major_department(
            university_id=university_id,
            major_department_id=major_department_id,
        )
        major_department.name = payload.name
        major_department.code = payload.short_name
        await self._commit_with_conflict_handling(entity='major_department')
        return MajorDepartmentOption(
            id=major_department.id,
            name=major_department.name,
            short_name=major_department.code,
        )

    async def delete_major_department(self, *, university_id: int, major_department_id: int) -> None:
        major_department = await self._ensure_major_department(
            university_id=university_id,
            major_department_id=major_department_id,
        )
        linked_department = await self._session.scalar(
            select(Department.id)
            .where(
                Department.university_id == university_id,
                Department.major_department_id == major_department.id,
            )
            .limit(1)
        )
        if linked_department is not None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='MAJOR_DEPARTMENT_IN_USE',
                message='This major department is still linked to one or more departments.',
            )
        await self._session.delete(major_department)
        await self._session.commit()

    async def create_department(
        self,
        *,
        university_id: int,
        payload: DepartmentCreateRequest,
    ) -> DepartmentRead:
        major_department = await self._ensure_major_department(
            university_id=university_id,
            major_department_id=payload.major_department_id,
        )
        head_user = await self._ensure_head_user(
            university_id=university_id,
            head_user_id=payload.head_user_id,
        )

        department = Department(
            university_id=university_id,
            major_department_id=major_department.id,
            name=payload.name,
            short_name=_normalize_optional(payload.short_name),
            head_user_id=payload.head_user_id,
        )
        self._session.add(department)
        await self._session.flush()
        self._sync_head_user_assignment(department=department, head_user=head_user)
        await self._commit_with_conflict_handling(entity='department')
        return await self.get_department(university_id=university_id, department_id=department.id)

    async def update_department(
        self,
        *,
        university_id: int,
        department_id: int,
        payload: DepartmentUpdateRequest,
    ) -> DepartmentRead:
        department = await self._load_department(
            university_id=university_id,
            department_id=department_id,
        )
        major_department = await self._ensure_major_department(
            university_id=university_id,
            major_department_id=payload.major_department_id,
        )
        previous_head_user = (
            await self._session.get(User, department.head_user_id)
            if department.head_user_id is not None
            else None
        )
        head_user = await self._ensure_head_user(
            university_id=university_id,
            head_user_id=payload.head_user_id,
        )

        department.name = payload.name
        department.short_name = _normalize_optional(payload.short_name)
        department.major_department_id = major_department.id
        department.head_user_id = payload.head_user_id
        self._clear_previous_head_user_assignment(
            department=department,
            previous_head_user=previous_head_user,
            next_head_user=head_user,
        )
        self._sync_head_user_assignment(department=department, head_user=head_user)
        await self._commit_with_conflict_handling(entity='department')
        return await self.get_department(university_id=university_id, department_id=department.id)

    async def delete_department(self, *, university_id: int, department_id: int) -> None:
        department = await self._load_department(
            university_id=university_id,
            department_id=department_id,
        )
        await self._session.delete(department)
        await self._session.commit()

    async def create_program(
        self,
        *,
        university_id: int,
        department_id: int,
        payload: ProgramCreateRequest,
    ) -> ProgramRead:
        department = await self._load_department(
            university_id=university_id,
            department_id=department_id,
        )
        program = Program(
            university_id=university_id,
            department_id=department.id,
            name=payload.name,
            program_code=payload.program_code,
        )
        self._session.add(program)
        await self._commit_with_conflict_handling(entity='program')
        return ProgramRead(
            id=program.id,
            department_id=program.department_id,
            name=program.name,
            program_code=program.program_code,
        )

    async def update_program(
        self,
        *,
        university_id: int,
        program_id: int,
        payload: ProgramUpdateRequest,
    ) -> ProgramRead:
        program = await self._load_program(university_id=university_id, program_id=program_id)
        program.name = payload.name
        program.program_code = payload.program_code
        await self._commit_with_conflict_handling(entity='program')
        return ProgramRead(
            id=program.id,
            department_id=program.department_id,
            name=program.name,
            program_code=program.program_code,
        )

    async def delete_program(self, *, university_id: int, program_id: int) -> None:
        program = await self._load_program(university_id=university_id, program_id=program_id)
        await self._session.delete(program)
        await self._session.commit()

    async def _load_department(self, *, university_id: int, department_id: int) -> Department:
        result = await self._session.execute(
            select(Department)
            .options(
                selectinload(Department.programs),
                selectinload(Department.major_department),
            )
            .where(
                Department.id == department_id,
                Department.university_id == university_id,
            )
        )
        department = result.scalars().unique().one_or_none()
        if department is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='DEPARTMENT_NOT_FOUND',
                message='Department not found.',
            )
        return department

    async def _load_program(self, *, university_id: int, program_id: int) -> Program:
        result = await self._session.execute(
            select(Program).where(
                Program.id == program_id,
                Program.university_id == university_id,
            )
        )
        program = result.scalars().one_or_none()
        if program is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='PROGRAM_NOT_FOUND',
                message='Program not found.',
            )
        await self._load_department(
            university_id=university_id,
            department_id=program.department_id,
        )
        return program

    async def _load_subject(self, *, university_id: int, subject_id: int) -> Subject:
        result = await self._session.execute(
            select(Subject).where(
                Subject.id == subject_id,
                Subject.university_id == university_id,
            )
        )
        subject = result.scalars().one_or_none()
        if subject is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='SUBJECT_NOT_FOUND',
                message='Subject not found.',
            )
        return subject

    async def _load_subject_offering(
        self,
        *,
        university_id: int,
        offering_id: int,
    ) -> SubjectOffering:
        result = await self._session.execute(
            select(SubjectOffering).where(
                SubjectOffering.id == offering_id,
                SubjectOffering.university_id == university_id,
            )
        )
        offering = result.scalars().one_or_none()
        if offering is None:
            raise UniversitySetupServiceError(
                status_code=404,
                code='SUBJECT_OFFERING_NOT_FOUND',
                message='Subject offering not found.',
            )
        return offering

    async def _ensure_major_department(
        self, *, university_id: int, major_department_id: int
    ) -> MajorDepartment:
        major_department = await self._session.get(MajorDepartment, major_department_id)
        if major_department is None or major_department.university_id != university_id:
            raise UniversitySetupServiceError(
                status_code=400,
                code='MAJOR_DEPARTMENT_INVALID',
                message='Select a valid major department.',
            )
        return major_department

    async def _ensure_head_user(self, *, university_id: int, head_user_id: int | None) -> User | None:
        if head_user_id is None:
            return None

        eligible_stmt: Select[tuple[int]] = (
            select(distinct(User.id))
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(
                User.id == head_user_id,
                User.university_id == university_id,
                User.is_active.is_(True),
                Role.name == RoleName.DEPARTMENT_HEAD.value,
            )
        )
        eligible_user_id = await self._session.scalar(eligible_stmt)
        if eligible_user_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='HEAD_USER_INVALID',
                message='Select a valid department head.',
            )
        return await self._session.get(User, eligible_user_id)

    async def _ensure_faculty_user(self, *, university_id: int, faculty_user_id: int) -> User:
        eligible_user_id = await self._session.scalar(
            select(distinct(User.id))
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(
                User.id == faculty_user_id,
                User.university_id == university_id,
                User.is_active.is_(True),
                Role.name == RoleName.FACULTY.value,
            )
        )
        if eligible_user_id is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='FACULTY_USER_INVALID',
                message='Select a valid faculty member.',
            )
        faculty_user = await self._session.get(User, eligible_user_id)
        assert faculty_user is not None
        return faculty_user

    async def _ensure_school_term(self, *, university_id: int, school_term_id: int) -> SchoolTerm:
        school_term = await self._session.get(SchoolTerm, school_term_id)
        if school_term is None or school_term.university_id != university_id:
            raise UniversitySetupServiceError(
                status_code=400,
                code='SCHOOL_TERM_INVALID',
                message='Select a valid academic term.',
            )
        return school_term

    async def _ensure_modality(self, *, modality_id: int) -> Modality:
        modality = await self._session.get(Modality, modality_id)
        if modality is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='MODALITY_INVALID',
                message='Select a valid modality.',
            )
        return modality

    def _sync_head_user_assignment(self, *, department: Department, head_user: User | None) -> None:
        if head_user is None:
            return
        head_user.department_id = department.id
        head_user.program_id = None

    def _clear_previous_head_user_assignment(
        self,
        *,
        department: Department,
        previous_head_user: User | None,
        next_head_user: User | None,
    ) -> None:
        if previous_head_user is None:
            return
        if next_head_user is not None and previous_head_user.id == next_head_user.id:
            return
        if previous_head_user.department_id != department.id:
            return
        previous_head_user.department_id = None
        previous_head_user.program_id = None

    async def _serialize_department(
        self, *, university_id: int, department: Department
    ) -> DepartmentRead:
        major_department = department.major_department
        if major_department is None:
            major_department = await self._session.get(
                MajorDepartment,
                department.major_department_id,
            )
        head_user = (
            await self._session.get(User, department.head_user_id)
            if department.head_user_id
            else None
        )
        if major_department is None or major_department.university_id != university_id:
            raise UniversitySetupServiceError(
                status_code=400,
                code='MAJOR_DEPARTMENT_INVALID',
                message='Department is linked to an invalid major department.',
            )
        programs = sorted(
            department.programs, key=lambda item: (item.program_code.lower(), item.name.lower())
        )
        return DepartmentRead(
            id=department.id,
            name=department.name,
            short_name=department.short_name,
            major_department_id=major_department.id,
            major_department_name=major_department.name,
            head_user_id=head_user.id if head_user is not None else None,
            head_display_name=_full_name(
                head_user.first_name if head_user is not None else None,
                head_user.last_name if head_user is not None else None,
            ),
            programs=[
                ProgramRead(
                    id=program.id,
                    department_id=program.department_id,
                    name=program.name,
                    program_code=program.program_code,
                )
                for program in programs
            ],
        )

    async def _serialize_subject_offering(
        self,
        *,
        offering: SubjectOffering,
        school_term: SchoolTerm | None = None,
    ) -> SubjectOfferingRead:
        subject = await self._session.get(Subject, offering.subject_id)
        faculty = await self._session.get(User, offering.faculty_id)
        resolved_school_term = school_term or await self._session.get(SchoolTerm, offering.school_term_id)
        modality = (
            await self._session.get(Modality, offering.modality_id)
            if offering.modality_id is not None
            else None
        )
        if subject is None or faculty is None or resolved_school_term is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='SUBJECT_OFFERING_INVALID',
                message='Subject offering is linked to invalid references.',
            )
        school_year = await self._session.get(SchoolYear, resolved_school_term.school_year_id)
        if school_year is None:
            raise UniversitySetupServiceError(
                status_code=400,
                code='SUBJECT_OFFERING_INVALID',
                message='Subject offering is linked to an invalid academic term.',
            )
        return SubjectOfferingRead(
            id=int(offering.id),
            edp_code=offering.edp_code,
            subject_id=int(subject.id),
            course_code=subject.subject_name_abbreviated,
            descriptive_title=subject.subject_full_name,
            days=offering.days,
            start_time=_format_time_value(offering.start_time),
            end_time=_format_time_value(offering.end_time),
            room=offering.room,
            subject_type=offering.subject_type.value
            if hasattr(offering.subject_type, 'value')
            else str(offering.subject_type),
            faculty_id=int(faculty.id),
            instructor_name=_full_name(faculty.first_name, faculty.last_name) or f'User {faculty.id}',
            school_term_id=int(resolved_school_term.id),
            academic_term_label=(
                f'{school_year.year_start}-{school_year.year_end} · '
                f'{resolved_school_term.semester.value if hasattr(resolved_school_term.semester, "value") else resolved_school_term.semester}'
            ),
            modality_id=int(modality.id) if modality is not None else None,
            modality_label=modality.name.value if modality is not None and hasattr(modality.name, 'value') else str(modality.name) if modality is not None else None,
        )

    async def _commit_with_conflict_handling(self, *, entity: str) -> None:
        try:
            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            message = str(getattr(exc, 'orig', exc)).lower()
            if entity == 'program' and 'uq_programs_university_code' in message:
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='PROGRAM_CONFLICT',
                    message=PROGRAM_DUPLICATE_MESSAGE,
                ) from exc
            if entity == 'program' and 'programs.university_id, programs.program_code' in message:
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='PROGRAM_CONFLICT',
                    message=PROGRAM_DUPLICATE_MESSAGE,
                ) from exc
            if entity == 'major_department' and 'uq_major_departments_university_name' in message:
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='MAJOR_DEPARTMENT_CONFLICT',
                    message=MAJOR_DEPARTMENT_NAME_DUPLICATE_MESSAGE,
                ) from exc
            if entity == 'major_department' and 'uq_major_departments_university_code' in message:
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='MAJOR_DEPARTMENT_CODE_CONFLICT',
                    message=MAJOR_DEPARTMENT_CODE_DUPLICATE_MESSAGE,
                ) from exc
            if (
                entity == 'major_department'
                and 'major_departments.university_id, major_departments.name' in message
            ):
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='MAJOR_DEPARTMENT_CONFLICT',
                    message=MAJOR_DEPARTMENT_NAME_DUPLICATE_MESSAGE,
                ) from exc
            if (
                entity == 'major_department'
                and 'major_departments.university_id, major_departments.code' in message
            ):
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='MAJOR_DEPARTMENT_CODE_CONFLICT',
                    message=MAJOR_DEPARTMENT_CODE_DUPLICATE_MESSAGE,
                ) from exc
            if entity == 'subject' and 'uq_subjects_university_edp_code' in message:
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='SUBJECT_CONFLICT',
                    message=SUBJECT_DUPLICATE_MESSAGE,
                ) from exc
            if (
                entity == 'subject'
                and 'subjects.university_id, subjects.subject_name_abbreviated' in message
            ):
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='SUBJECT_CONFLICT',
                    message=SUBJECT_DUPLICATE_MESSAGE,
                ) from exc
            if entity == 'subject_offering' and 'uq_subject_offerings_university_edp_code' in message:
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='SUBJECT_OFFERING_CONFLICT',
                    message=SUBJECT_OFFERING_DUPLICATE_MESSAGE,
                ) from exc
            if (
                entity == 'subject_offering'
                and 'subject_offerings.university_id, subject_offerings.edp_code' in message
            ):
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='SUBJECT_OFFERING_CONFLICT',
                    message=SUBJECT_OFFERING_DUPLICATE_MESSAGE,
                ) from exc
            raise


def _normalize_optional(value: str | None) -> str | None:
    if value is None:
        return None
    stripped = value.strip()
    return stripped or None


def _full_name(first_name: str | None, last_name: str | None) -> str | None:
    parts = [
        part.strip() for part in (first_name, last_name) if isinstance(part, str) and part.strip()
    ]
    return ' '.join(parts) if parts else None


def _format_time_value(value: time | None) -> str | None:
    if value is None:
        return None
    return value.strftime('%H:%M')


def _parse_time_value(value: str, *, field_name: str) -> time:
    try:
        return datetime.strptime(value.strip(), '%H:%M').time()
    except ValueError as exc:
        raise UniversitySetupServiceError(
            status_code=400,
            code='SUBJECT_OFFERING_TIME_INVALID',
            message=f'Enter a valid {field_name}.',
        ) from exc


def _validate_time_range(start_value: str, end_value: str) -> tuple[time, time]:
    start_time = _parse_time_value(start_value, field_name='start time')
    end_time = _parse_time_value(end_value, field_name='end time')
    if start_time >= end_time:
        raise UniversitySetupServiceError(
            status_code=400,
            code='SUBJECT_OFFERING_TIME_RANGE_INVALID',
            message='Start time must be earlier than end time.',
        )
    return start_time, end_time


def _parse_subject_type(value: str) -> SubjectType:
    normalized = value.strip().lower()
    for member in SubjectType:
        if member.value.lower() == normalized:
            return member
    raise UniversitySetupServiceError(
        status_code=400,
        code='SUBJECT_TYPE_INVALID',
        message='Select a valid subject type.',
    )
