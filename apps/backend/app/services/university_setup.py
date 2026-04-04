from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import Select, distinct, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, selectinload

from app.models.academic import Subject, SubjectOffering
from app.models.department import Department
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
