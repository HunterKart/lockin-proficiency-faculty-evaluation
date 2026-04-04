from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import Select, distinct, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, selectinload

from app.models.department import Department
from app.models.program import Program
from app.models.role import Role, RoleName
from app.models.user import User
from app.models.user_role import UserRole
from app.schemas.university_setup import (
    DepartmentCreateRequest,
    DepartmentRead,
    DepartmentUpdateRequest,
    DepartmentsProgramsResponse,
    HeadUserOption,
    MajorDepartmentOption,
    ProgramCreateRequest,
    ProgramRead,
    ProgramUpdateRequest,
)

DEPARTMENT_DUPLICATE_MESSAGE = 'This department name already exists for your university.'
PROGRAM_DUPLICATE_MESSAGE = 'This program code already exists for your university.'


@dataclass(slots=True)
class UniversitySetupServiceError(Exception):
    status_code: int
    code: str
    message: str


class UniversitySetupService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_departments_programs(self, *, university_id: int | None) -> DepartmentsProgramsResponse:
        if university_id is None:
            return DepartmentsProgramsResponse(departments=[], major_departments=[], head_users=[])

        major_departments_result = await self._session.execute(
            select(Department)
            .where(
                Department.university_id == university_id,
                Department.parent_department_id.is_(None),
            )
            .order_by(Department.name.asc())
        )
        major_departments = major_departments_result.scalars().all()

        parent_department = aliased(Department)
        head_user = aliased(User)
        departments_result = await self._session.execute(
            select(Department, parent_department.name, head_user.first_name, head_user.last_name)
            .join(parent_department, Department.parent_department_id == parent_department.id)
            .outerjoin(head_user, Department.head_user_id == head_user.id)
            .options(selectinload(Department.programs))
            .where(
                Department.university_id == university_id,
                Department.parent_department_id.is_not(None),
            )
            .order_by(parent_department.name.asc(), Department.name.asc())
        )

        department_rows: list[DepartmentRead] = []
        for department, parent_name, head_first_name, head_last_name in departments_result.all():
            programs = sorted(department.programs, key=lambda item: (item.program_code.lower(), item.name.lower()))
            department_rows.append(
                DepartmentRead(
                    id=department.id,
                    name=department.name,
                    short_name=department.short_name,
                    major_department_id=int(department.parent_department_id or 0),
                    major_department_name=parent_name,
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
                MajorDepartmentOption(id=item.id, name=item.name, short_name=item.short_name)
                for item in major_departments
            ],
            head_users=sorted(grouped_users.values(), key=lambda item: item.full_name.lower()),
        )

    async def get_department(self, *, university_id: int, department_id: int) -> DepartmentRead:
        department = await self._load_child_department(university_id=university_id, department_id=department_id)
        return await self._serialize_department(university_id=university_id, department=department)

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
        await self._ensure_head_user(
            university_id=university_id,
            head_user_id=payload.head_user_id,
        )

        department = Department(
            university_id=university_id,
            name=payload.name,
            short_name=_normalize_optional(payload.short_name),
            parent_department_id=major_department.id,
            head_user_id=payload.head_user_id,
        )
        self._session.add(department)
        await self._commit_with_conflict_handling(entity='department')
        return await self.get_department(university_id=university_id, department_id=department.id)

    async def update_department(
        self,
        *,
        university_id: int,
        department_id: int,
        payload: DepartmentUpdateRequest,
    ) -> DepartmentRead:
        department = await self._load_child_department(university_id=university_id, department_id=department_id)
        major_department = await self._ensure_major_department(
            university_id=university_id,
            major_department_id=payload.major_department_id,
        )
        if major_department.id == department.id:
            raise UniversitySetupServiceError(
                status_code=400,
                code='DEPARTMENT_PARENT_INVALID',
                message='A department cannot be its own major department.',
            )

        await self._ensure_head_user(
            university_id=university_id,
            head_user_id=payload.head_user_id,
        )

        department.name = payload.name
        department.short_name = _normalize_optional(payload.short_name)
        department.parent_department_id = major_department.id
        department.head_user_id = payload.head_user_id
        await self._commit_with_conflict_handling(entity='department')
        return await self.get_department(university_id=university_id, department_id=department.id)

    async def delete_department(self, *, university_id: int, department_id: int) -> None:
        department = await self._load_child_department(university_id=university_id, department_id=department_id)
        await self._session.delete(department)
        await self._session.commit()

    async def create_program(
        self,
        *,
        university_id: int,
        department_id: int,
        payload: ProgramCreateRequest,
    ) -> ProgramRead:
        department = await self._load_child_department(university_id=university_id, department_id=department_id)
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

    async def _load_child_department(self, *, university_id: int, department_id: int) -> Department:
        result = await self._session.execute(
            select(Department)
            .options(selectinload(Department.programs))
            .where(
                Department.id == department_id,
                Department.university_id == university_id,
                Department.parent_department_id.is_not(None),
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
        await self._ensure_child_department_for_program(university_id=university_id, department_id=program.department_id)
        return program

    async def _ensure_child_department_for_program(self, *, university_id: int, department_id: int) -> Department:
        return await self._load_child_department(university_id=university_id, department_id=department_id)

    async def _ensure_major_department(self, *, university_id: int, major_department_id: int) -> Department:
        department = await self._session.get(Department, major_department_id)
        if (
            department is None
            or department.university_id != university_id
            or department.parent_department_id is not None
        ):
            raise UniversitySetupServiceError(
                status_code=400,
                code='MAJOR_DEPARTMENT_INVALID',
                message='Select a valid major department.',
            )
        return department

    async def _ensure_head_user(self, *, university_id: int, head_user_id: int | None) -> None:
        if head_user_id is None:
            return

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

    async def _serialize_department(self, *, university_id: int, department: Department) -> DepartmentRead:
        parent_department = await self._session.get(Department, department.parent_department_id)
        head_user = await self._session.get(User, department.head_user_id) if department.head_user_id else None
        if parent_department is None or parent_department.university_id != university_id:
            raise UniversitySetupServiceError(
                status_code=400,
                code='MAJOR_DEPARTMENT_INVALID',
                message='Department is linked to an invalid major department.',
            )
        programs = sorted(department.programs, key=lambda item: (item.program_code.lower(), item.name.lower()))
        return DepartmentRead(
            id=department.id,
            name=department.name,
            short_name=department.short_name,
            major_department_id=parent_department.id,
            major_department_name=parent_department.name,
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
            if entity == 'department' and 'uq_departments_university_name' in message:
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='DEPARTMENT_CONFLICT',
                    message=DEPARTMENT_DUPLICATE_MESSAGE,
                ) from exc
            if entity == 'program' and 'uq_programs_university_code' in message:
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='PROGRAM_CONFLICT',
                    message=PROGRAM_DUPLICATE_MESSAGE,
                ) from exc
            if entity == 'department' and 'departments.university_id, departments.name' in message:
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='DEPARTMENT_CONFLICT',
                    message=DEPARTMENT_DUPLICATE_MESSAGE,
                ) from exc
            if entity == 'program' and 'programs.university_id, programs.program_code' in message:
                raise UniversitySetupServiceError(
                    status_code=409,
                    code='PROGRAM_CONFLICT',
                    message=PROGRAM_DUPLICATE_MESSAGE,
                ) from exc
            raise


def _normalize_optional(value: str | None) -> str | None:
    if value is None:
        return None
    stripped = value.strip()
    return stripped or None


def _full_name(first_name: str | None, last_name: str | None) -> str | None:
    parts = [part.strip() for part in (first_name, last_name) if isinstance(part, str) and part.strip()]
    return ' '.join(parts) if parts else None
