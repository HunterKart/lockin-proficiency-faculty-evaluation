from __future__ import annotations

from dataclasses import dataclass

from fastapi_users.password import PasswordHelper
from sqlalchemy import Select, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.identifiers import (
    derive_username_from_acronym_school_id,
    normalize_person_name,
    normalize_school_id,
)
from app.models.department import Department
from app.models.program import Program
from app.models.role import Role, RoleName
from app.models.university import University
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.schemas.university_setup_users import (
    UniversitySetupDepartmentOption,
    UniversitySetupProgramOption,
    UniversitySetupRoleOption,
    UniversitySetupUserCreateRequest,
    UniversitySetupUserMetaResponse,
    UniversitySetupUserRead,
    UniversitySetupUsersResponse,
    UniversitySetupUserUpdateRequest,
)

PASSWORD_HELPER = PasswordHelper()
MANAGED_ROLE_NAMES = (
    RoleName.STUDENT.value,
    RoleName.FACULTY.value,
    RoleName.DEPARTMENT_HEAD.value,
)
ROLE_LABELS = {
    RoleName.STUDENT.value: 'Student',
    RoleName.FACULTY.value: 'Faculty',
    RoleName.DEPARTMENT_HEAD.value: 'Dept Head',
}
USER_CONFLICT_MESSAGE = 'A user with the same University ID already exists for your university.'
USERNAME_CONFLICT_MESSAGE = 'A user with the same derived username already exists for your university.'


@dataclass(slots=True)
class UniversitySetupUsersServiceError(Exception):
    status_code: int
    code: str
    message: str


class UniversitySetupUsersService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_users(self, *, university_id: int | None) -> UniversitySetupUsersResponse:
        if university_id is None:
            return UniversitySetupUsersResponse(
                users=[],
                meta=UniversitySetupUserMetaResponse(roles=[], departments=[], programs=[]),
            )

        users_result = await self._session.execute(self._user_entities_query(university_id=university_id))
        users = [
            self._serialize_user(user)
            for user in users_result.scalars().unique().all()
            if self._resolve_managed_role_name(user) is not None
        ]
        meta = await self._build_meta(university_id=university_id)
        return UniversitySetupUsersResponse(users=users, meta=meta)

    async def create_user(
        self,
        *,
        university_id: int,
        payload: UniversitySetupUserCreateRequest,
    ) -> UniversitySetupUserRead:
        normalized_school_id = self._normalize_school_id(payload.school_id)
        first_name = self._normalize_name(payload.first_name, label='First name')
        last_name = self._normalize_name(payload.last_name, label='Last name')
        role = await self._load_managed_role(payload.role)
        department = await self._ensure_department(
            university_id=university_id,
            department_id=payload.department_id,
        )
        program = await self._ensure_program(
            university_id=university_id,
            department_id=department.id,
            program_id=payload.program_id,
            role_name=role.name,
        )
        username = await self._derive_username(
            university_id=university_id,
            school_id=normalized_school_id,
        )

        user = User(
            university_id=university_id,
            department_id=department.id,
            program_id=program.id if program is not None else None,
            school_id=normalized_school_id,
            first_name=first_name,
            last_name=last_name,
            username=username,
            email=None,
            hashed_password=PASSWORD_HELPER.hash(username),
            is_active=True,
            is_superuser=False,
            is_verified=True,
            status=UserStatus.ACTIVE,
            token_version=1,
        )
        self._session.add(user)
        await self._session.flush()
        self._session.add(UserRole(user_id=user.id, role_id=role.id))
        await self._commit_with_conflict_handling()
        return await self.get_user(university_id=university_id, user_id=user.id)

    async def update_user(
        self,
        *,
        university_id: int,
        user_id: int,
        payload: UniversitySetupUserUpdateRequest,
    ) -> UniversitySetupUserRead:
        user = await self._load_user(university_id=university_id, user_id=user_id)
        normalized_school_id = self._normalize_school_id(payload.school_id)
        first_name = self._normalize_name(payload.first_name, label='First name')
        last_name = self._normalize_name(payload.last_name, label='Last name')
        role = await self._load_managed_role(payload.role)
        department = await self._ensure_department(
            university_id=university_id,
            department_id=payload.department_id,
        )
        program = await self._ensure_program(
            university_id=university_id,
            department_id=department.id,
            program_id=payload.program_id,
            role_name=role.name,
        )
        username = await self._derive_username(
            university_id=university_id,
            school_id=normalized_school_id,
        )

        user.school_id = normalized_school_id
        user.username = username
        user.first_name = first_name
        user.last_name = last_name
        user.department_id = department.id
        user.program_id = program.id if program is not None else None
        self._replace_managed_roles(user=user, new_role_id=role.id)
        await self._commit_with_conflict_handling()
        return await self.get_user(university_id=university_id, user_id=user.id)

    async def soft_delete_user(self, *, university_id: int, user_id: int) -> None:
        user = await self._load_user(university_id=university_id, user_id=user_id)
        user.status = UserStatus.INACTIVE
        user.is_active = False
        await self._session.commit()

    async def get_user(self, *, university_id: int, user_id: int) -> UniversitySetupUserRead:
        query = self._user_entities_query(university_id=university_id).where(User.id == user_id)
        user = (await self._session.execute(query)).scalars().unique().one_or_none()
        if user is None or self._resolve_managed_role_name(user) is None:
            raise UniversitySetupUsersServiceError(
                status_code=404,
                code='USER_NOT_FOUND',
                message='User not found.',
            )
        return self._serialize_user(user)

    def _user_entities_query(self, *, university_id: int) -> Select[tuple[User]]:
        return (
            select(User)
            .options(
                selectinload(User.user_roles).selectinload(UserRole.role),
                selectinload(User.department),
                selectinload(User.program),
            )
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(
                User.university_id == university_id,
                User.status != UserStatus.INACTIVE,
                Role.name.in_(MANAGED_ROLE_NAMES),
            )
            .order_by(User.last_name.asc(), User.first_name.asc(), User.id.asc())
        )

    async def _build_meta(self, *, university_id: int) -> UniversitySetupUserMetaResponse:
        roles_result = await self._session.execute(
            select(Role).where(Role.name.in_(MANAGED_ROLE_NAMES)).order_by(Role.name.asc())
        )
        departments_result = await self._session.execute(
            select(Department)
            .where(
                Department.university_id == university_id,
                Department.parent_department_id.is_not(None),
            )
            .order_by(Department.name.asc())
        )
        programs_result = await self._session.execute(
            select(Program)
            .where(Program.university_id == university_id)
            .order_by(Program.name.asc(), Program.program_code.asc())
        )
        return UniversitySetupUserMetaResponse(
            roles=[
                UniversitySetupRoleOption(
                    id=role.id,
                    name=role.name,
                    label=ROLE_LABELS.get(role.name, role.name.replace('_', ' ').title()),
                )
                for role in roles_result.scalars().all()
            ],
            departments=[
                UniversitySetupDepartmentOption(
                    id=department.id,
                    name=department.name,
                    short_name=department.short_name,
                )
                for department in departments_result.scalars().all()
            ],
            programs=[
                UniversitySetupProgramOption(
                    id=program.id,
                    department_id=program.department_id,
                    name=program.name,
                    program_code=program.program_code,
                )
                for program in programs_result.scalars().all()
            ],
        )

    async def _load_user(self, *, university_id: int, user_id: int) -> User:
        result = await self._session.execute(
            select(User)
            .options(selectinload(User.user_roles).selectinload(UserRole.role))
            .where(
                User.id == user_id,
                User.university_id == university_id,
            )
        )
        user = result.scalars().unique().one_or_none()
        if user is None:
            raise UniversitySetupUsersServiceError(
                status_code=404,
                code='USER_NOT_FOUND',
                message='User not found.',
            )
        return user

    async def _load_managed_role(self, role_name: str) -> Role:
        normalized = (role_name or '').strip().lower()
        if normalized not in MANAGED_ROLE_NAMES:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='ROLE_INVALID',
                message='Select a valid user role.',
            )
        result = await self._session.execute(select(Role).where(Role.name == normalized).limit(1))
        role = result.scalar_one_or_none()
        if role is None:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='ROLE_INVALID',
                message='Select a valid user role.',
            )
        return role

    async def _ensure_department(self, *, university_id: int, department_id: int) -> Department:
        result = await self._session.execute(
            select(Department).where(
                Department.id == department_id,
                Department.university_id == university_id,
                Department.parent_department_id.is_not(None),
            )
        )
        department = result.scalar_one_or_none()
        if department is None:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='DEPARTMENT_INVALID',
                message='Select a valid department from your university.',
            )
        return department

    async def _ensure_program(
        self,
        *,
        university_id: int,
        department_id: int,
        program_id: int | None,
        role_name: str,
    ) -> Program | None:
        if role_name == RoleName.STUDENT.value:
            if program_id is None:
                raise UniversitySetupUsersServiceError(
                    status_code=400,
                    code='PROGRAM_REQUIRED',
                    message='Program is required for students.',
                )
        elif program_id is not None:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='PROGRAM_NOT_ALLOWED',
                message='Program can only be assigned to students on this page.',
            )

        if program_id is None:
            return None

        result = await self._session.execute(
            select(Program).where(
                Program.id == program_id,
                Program.university_id == university_id,
                Program.department_id == department_id,
            )
        )
        program = result.scalar_one_or_none()
        if program is None:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='PROGRAM_INVALID',
                message='Select a valid program from the chosen department.',
            )
        return program

    async def _derive_username(self, *, university_id: int, school_id: str) -> str:
        result = await self._session.execute(
            select(University.acronym).where(University.id == university_id).limit(1)
        )
        acronym = result.scalar_one_or_none()
        if not acronym:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='UNIVERSITY_NOT_FOUND',
                message='University not found.',
            )
        try:
            return derive_username_from_acronym_school_id(str(acronym), school_id)
        except ValueError as exc:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='USERNAME_INVALID',
                message=str(exc),
            ) from exc

    def _replace_managed_roles(self, *, user: User, new_role_id: int) -> None:
        kept_roles = [
            user_role
            for user_role in user.user_roles
            if user_role.role.name not in MANAGED_ROLE_NAMES
        ]
        managed_role_present = any(user_role.role_id == new_role_id for user_role in user.user_roles)
        user.user_roles[:] = kept_roles
        if not managed_role_present:
            user.user_roles.append(UserRole(user_id=user.id, role_id=new_role_id))

    def _serialize_user(self, user: User) -> UniversitySetupUserRead:
        role_name = self._resolve_managed_role_name(user)
        if role_name is None:
            raise UniversitySetupUsersServiceError(
                status_code=404,
                code='USER_NOT_FOUND',
                message='User not found.',
            )
        return UniversitySetupUserRead(
            id=user.id,
            school_id=user.school_id,
            username=user.username,
            first_name=user.first_name,
            last_name=user.last_name,
            role=role_name,
            department_id=user.department_id,
            department_name=user.department.name if user.department is not None else None,
            program_id=user.program_id,
            program_name=user.program.name if user.program is not None else None,
            status=user.status.value if isinstance(user.status, UserStatus) else str(user.status),
        )

    def _resolve_managed_role_name(self, user: User) -> str | None:
        managed_role_names = {
            user_role.role.name
            for user_role in user.user_roles
            if user_role.role.name in MANAGED_ROLE_NAMES
        }
        for role_name in (
            RoleName.DEPARTMENT_HEAD.value,
            RoleName.FACULTY.value,
            RoleName.STUDENT.value,
        ):
            if role_name in managed_role_names:
                return role_name
        return None

    def _normalize_school_id(self, school_id: str) -> str:
        try:
            return normalize_school_id(school_id)
        except ValueError as exc:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='SCHOOL_ID_INVALID',
                message=str(exc),
            ) from exc

    def _normalize_name(self, raw: str, *, label: str) -> str:
        try:
            return normalize_person_name(raw, field_label=label, max_length=100)
        except ValueError as exc:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='NAME_INVALID',
                message=str(exc),
            ) from exc

    async def _commit_with_conflict_handling(self) -> None:
        try:
            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            message = str(exc.orig or exc)
            if 'uq_users_university_school_id' in message:
                raise UniversitySetupUsersServiceError(
                    status_code=409,
                    code='USER_CONFLICT',
                    message=USER_CONFLICT_MESSAGE,
                ) from exc
            if 'uq_users_university_username' in message:
                raise UniversitySetupUsersServiceError(
                    status_code=409,
                    code='USERNAME_CONFLICT',
                    message=USERNAME_CONFLICT_MESSAGE,
                ) from exc
            raise
