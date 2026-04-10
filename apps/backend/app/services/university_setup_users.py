from __future__ import annotations

import csv
from dataclasses import dataclass
from io import StringIO
from typing import Literal

from fastapi import UploadFile
from fastapi_users.password import PasswordHelper
from sqlalchemy import Select, select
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
    UniversitySetupUsersImportAnalyzeResponse,
    UniversitySetupUsersImportApplyRequest,
    UniversitySetupUsersImportApplyResponse,
    UniversitySetupUsersImportDuplicateMatch,
    UniversitySetupUsersImportRowPreview,
    UniversitySetupUsersResponse,
    UniversitySetupUserUpdateRequest,
)
from app.services.university_setup_import_limits import get_university_setup_import_limit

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
USERNAME_CONFLICT_MESSAGE = (
    'A user with the same derived username already exists for your university.'
)
USER_IMPORT_HEADERS = [
    'role',
    'school_id',
    'last_name',
    'first_name',
    'middle_name',
    'department_alias',
    'program_code',
    'assign_as_department_head',
]


@dataclass(slots=True)
class _UsersImportRow:
    row_number: int
    role: Literal['student', 'faculty', 'department_head']
    school_id: str
    last_name: str
    first_name: str
    middle_name: str | None
    department_alias: str
    program_code: str | None
    assign_as_department_head: bool


@dataclass(slots=True)
class _UsersImportValidationResult:
    rows: list[UniversitySetupUsersImportRowPreview]
    duplicate_matches: list[UniversitySetupUsersImportDuplicateMatch]
    global_errors: list[str]
    rows_detected: int
    valid_rows: int
    warning_count: int
    error_count: int


@dataclass(slots=True)
class UniversitySetupUsersServiceError(Exception):
    status_code: int
    code: str
    message: str


async def _read_import_file_bytes(file: UploadFile) -> bytes:
    limit = get_university_setup_import_limit('users')
    if getattr(file, 'size', None) is not None and int(file.size or 0) > limit.max_bytes:
        raise UniversitySetupUsersServiceError(
            status_code=413,
            code='IMPORT_FILE_TOO_LARGE',
            message=limit.message,
        )

    raw = await file.read()
    if len(raw) > limit.max_bytes:
        raise UniversitySetupUsersServiceError(
            status_code=413,
            code='IMPORT_FILE_TOO_LARGE',
            message=limit.message,
        )
    return raw


class UniversitySetupUsersService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_users(self, *, university_id: int | None) -> UniversitySetupUsersResponse:
        if university_id is None:
            return UniversitySetupUsersResponse(
                users=[],
                meta=UniversitySetupUserMetaResponse(roles=[], departments=[], programs=[]),
            )

        users_result = await self._session.execute(
            self._user_entities_query(university_id=university_id)
        )
        users = [
            self._serialize_user(user)
            for user in users_result.scalars().unique().all()
            if self._resolve_managed_role_name(user) is not None
        ]
        meta = await self._build_meta(university_id=university_id)
        return UniversitySetupUsersResponse(users=users, meta=meta)

    async def analyze_users_import(
        self,
        *,
        university_id: int | None,
        file: UploadFile,
    ) -> UniversitySetupUsersImportAnalyzeResponse:
        if university_id is None:
            return UniversitySetupUsersImportAnalyzeResponse(
                rows_detected=0,
                valid_rows=0,
                warning_count=0,
                error_count=1,
                global_errors=['Your account is not linked to a university.'],
            )

        rows, global_errors = await _parse_users_import_file(file)
        validation = await self._validate_users_import_rows(
            university_id=university_id,
            rows=rows,
            global_errors=global_errors,
        )
        return UniversitySetupUsersImportAnalyzeResponse(
            rows_detected=validation.rows_detected,
            valid_rows=validation.valid_rows,
            warning_count=validation.warning_count,
            error_count=validation.error_count,
            global_errors=validation.global_errors,
            rows=validation.rows,
            duplicate_matches=validation.duplicate_matches,
        )

    async def apply_users_import(
        self,
        *,
        university_id: int | None,
        payload: UniversitySetupUsersImportApplyRequest,
    ) -> UniversitySetupUsersImportApplyResponse:
        if university_id is None:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )

        rows = [
            _UsersImportRow(
                row_number=item.row_number,
                role=item.role,
                school_id=item.school_id,
                last_name=item.last_name,
                first_name=item.first_name,
                middle_name=_normalize_optional(item.middle_name),
                department_alias=item.department_alias,
                program_code=_normalize_optional(item.program_code),
                assign_as_department_head=item.assign_as_department_head,
            )
            for item in payload.rows
        ]
        validation = await self._validate_users_import_rows(
            university_id=university_id,
            rows=rows,
            global_errors=[],
        )
        if validation.error_count > 0 or validation.global_errors:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='IMPORT_VALIDATION_FAILED',
                message='Resolve all import errors before applying the file.',
            )

        departments_by_alias, ambiguous_department_aliases = await self._load_departments_by_alias(
            university_id=university_id
        )
        if ambiguous_department_aliases:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='IMPORT_VALIDATION_FAILED',
                message='Resolve duplicate existing department aliases before importing users.',
            )
        programs_by_code = await self._load_programs_by_code(university_id=university_id)
        users_by_school_id = await self._load_users_by_school_id(university_id=university_id)

        users_created = 0
        users_updated = 0
        users_skipped = 0
        department_head_assignments_applied = 0

        for row in rows:
            existing_user = users_by_school_id.get(_normalized_key(row.school_id))
            if existing_user is not None and payload.duplicate_mode == 'skip':
                users_skipped += 1
                continue

            role = await self._load_managed_role(row.role)
            department = departments_by_alias[_normalized_key(row.department_alias)]
            program = await self._ensure_program_code(
                university_id=university_id,
                department_id=department.id,
                programs_by_code=programs_by_code,
                program_code=row.program_code,
                role_name=row.role,
            )
            normalized_school_id = self._normalize_school_id(row.school_id)
            first_name = self._normalize_name(row.first_name, label='First name')
            last_name = self._normalize_name(row.last_name, label='Last name')
            middle_name = self._normalize_middle_name(row.middle_name)
            username = await self._derive_username(
                university_id=university_id,
                school_id=normalized_school_id,
            )

            if existing_user is None:
                user = User(
                    university_id=university_id,
                    department_id=department.id,
                    program_id=program.id if program is not None else None,
                    school_id=normalized_school_id,
                    first_name=first_name,
                    last_name=last_name,
                    middle_name=middle_name,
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
                await self._flush_with_conflict_handling()
                self._session.add(UserRole(user_id=user.id, role_id=role.id))
                users_created += 1
            else:
                user = existing_user
                user.school_id = normalized_school_id
                user.username = username
                user.first_name = first_name
                user.last_name = last_name
                user.middle_name = middle_name
                user.department_id = department.id
                user.program_id = program.id if program is not None else None
                user.status = UserStatus.ACTIVE
                user.is_active = True
                self._replace_managed_roles(user=user, new_role_id=role.id)
                users_updated += 1

            if row.role == RoleName.DEPARTMENT_HEAD.value:
                await self._assign_department_head_user(
                    university_id=university_id,
                    department=department,
                    user=user,
                )
                department_head_assignments_applied += 1
            else:
                await self._clear_department_head_assignment_for_user(
                    university_id=university_id,
                    user_id=user.id,
                )

            users_by_school_id[_normalized_key(normalized_school_id)] = user

        await self._commit_with_conflict_handling()
        return UniversitySetupUsersImportApplyResponse(
            rows_detected=validation.rows_detected,
            valid_rows=validation.valid_rows,
            warning_count=validation.warning_count,
            error_count=0,
            users_created=users_created,
            users_updated=users_updated,
            users_skipped=users_skipped,
            department_head_assignments_applied=department_head_assignments_applied,
        )

    async def create_user(
        self,
        *,
        university_id: int,
        payload: UniversitySetupUserCreateRequest,
    ) -> UniversitySetupUserRead:
        normalized_school_id = self._normalize_school_id(payload.school_id)
        first_name = self._normalize_name(payload.first_name, label='First name')
        last_name = self._normalize_name(payload.last_name, label='Last name')
        middle_name = self._normalize_middle_name(payload.middle_name)
        role = await self._load_managed_role(payload.role)
        department = await self._ensure_department(
            university_id=university_id,
            department_id=payload.department_id,
        )
        program = await self._ensure_program(
            university_id=university_id,
            department_id=department.id if department is not None else None,
            program_id=payload.program_id,
            role_name=role.name,
        )
        await self._ensure_school_id_available(
            university_id=university_id,
            school_id=normalized_school_id,
        )
        username = await self._derive_username(
            university_id=university_id,
            school_id=normalized_school_id,
        )

        user = User(
            university_id=university_id,
            department_id=department.id if department is not None else None,
            program_id=program.id if program is not None else None,
            school_id=normalized_school_id,
            first_name=first_name,
            last_name=last_name,
            middle_name=middle_name,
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
        await self._flush_with_conflict_handling()
        self._session.add(UserRole(user_id=user.id, role_id=role.id))
        if role.name == RoleName.DEPARTMENT_HEAD.value and department is not None:
            await self._assign_department_head_user(
                university_id=university_id,
                department=department,
                user=user,
            )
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
        middle_name = self._normalize_middle_name(payload.middle_name)
        role = await self._load_managed_role(payload.role)
        department = await self._ensure_department(
            university_id=university_id,
            department_id=payload.department_id,
        )
        program = await self._ensure_program(
            university_id=university_id,
            department_id=department.id if department is not None else None,
            program_id=payload.program_id,
            role_name=role.name,
        )
        await self._ensure_school_id_available(
            university_id=university_id,
            school_id=normalized_school_id,
            ignore_user_id=user_id,
        )
        username = await self._derive_username(
            university_id=university_id,
            school_id=normalized_school_id,
        )

        user.school_id = normalized_school_id
        user.username = username
        user.first_name = first_name
        user.last_name = last_name
        user.middle_name = middle_name
        user.department_id = department.id if department is not None else None
        user.program_id = program.id if program is not None else None
        self._replace_managed_roles(user=user, new_role_id=role.id)
        if role.name == RoleName.DEPARTMENT_HEAD.value and department is not None:
            await self._assign_department_head_user(
                university_id=university_id,
                department=department,
                user=user,
            )
        else:
            await self._clear_department_head_assignment_for_user(
                university_id=university_id,
                user_id=user.id,
            )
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
                Department.major_department_id.is_not(None),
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

    async def _load_departments_by_alias(
        self,
        *,
        university_id: int,
    ) -> tuple[dict[str, Department], set[str]]:
        result = await self._session.execute(
            select(Department)
            .where(
                Department.university_id == university_id,
                Department.major_department_id.is_not(None),
            )
            .order_by(Department.name.asc())
        )
        departments_by_alias: dict[str, Department] = {}
        duplicates: set[str] = set()
        for department in result.scalars().all():
            key = _normalized_key(department.short_name)
            if key is None:
                continue
            if key in departments_by_alias:
                duplicates.add(key)
                continue
            departments_by_alias[key] = department
        for key in duplicates:
            departments_by_alias.pop(key, None)
        return departments_by_alias, duplicates

    async def _load_programs_by_code(self, *, university_id: int) -> dict[str, Program]:
        result = await self._session.execute(
            select(Program)
            .where(Program.university_id == university_id)
            .order_by(Program.name.asc(), Program.program_code.asc())
        )
        return {
            key: program
            for program in result.scalars().all()
            if (key := _normalized_key(program.program_code)) is not None
        }

    async def _load_users_by_school_id(self, *, university_id: int) -> dict[str, User]:
        result = await self._session.execute(
            select(User)
            .options(selectinload(User.user_roles).selectinload(UserRole.role))
            .where(
                User.university_id == university_id,
                User.status != UserStatus.INACTIVE,
            )
        )
        users_by_school_id: dict[str, User] = {}
        for user in result.scalars().unique().all():
            key = _normalized_key(user.school_id)
            if key is not None:
                users_by_school_id[key] = user
        return users_by_school_id

    async def _ensure_school_id_available(
        self,
        *,
        university_id: int,
        school_id: str,
        ignore_user_id: int | None = None,
    ) -> None:
        query = select(User.id).where(
            User.university_id == university_id,
            User.school_id == school_id,
        )
        if ignore_user_id is not None:
            query = query.where(User.id != ignore_user_id)
        existing_user_id = await self._session.scalar(query.limit(1))
        if existing_user_id is not None:
            raise UniversitySetupUsersServiceError(
                status_code=409,
                code='USER_CONFLICT',
                message=USER_CONFLICT_MESSAGE,
            )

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

    async def _ensure_department(
        self, *, university_id: int, department_id: int | None
    ) -> Department | None:
        if department_id is None:
            return None

        result = await self._session.execute(
            select(Department).where(
                Department.id == department_id,
                Department.university_id == university_id,
                Department.major_department_id.is_not(None),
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
        department_id: int | None,
        program_id: int | None,
        role_name: str,
    ) -> Program | None:
        if role_name == RoleName.STUDENT.value:
            if department_id is None:
                raise UniversitySetupUsersServiceError(
                    status_code=400,
                    code='DEPARTMENT_REQUIRED',
                    message='Department is required for students.',
                )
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

    async def _ensure_program_code(
        self,
        *,
        university_id: int,
        department_id: int,
        programs_by_code: dict[str, Program],
        program_code: str | None,
        role_name: str,
    ) -> Program | None:
        if role_name == RoleName.STUDENT.value:
            if _normalized_key(program_code) is None:
                raise UniversitySetupUsersServiceError(
                    status_code=400,
                    code='PROGRAM_REQUIRED',
                    message='Program is required for students.',
                )
        elif _normalized_key(program_code) is not None:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='PROGRAM_NOT_ALLOWED',
                message='Program can only be assigned to students on this page.',
            )

        key = _normalized_key(program_code)
        if key is None:
            return None
        program = programs_by_code.get(key)
        if (
            program is None
            or program.university_id != university_id
            or program.department_id != department_id
        ):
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
        user.user_roles[:] = kept_roles
        user.user_roles.append(UserRole(user_id=user.id, role_id=new_role_id))

    async def _validate_users_import_rows(
        self,
        *,
        university_id: int,
        rows: list[_UsersImportRow],
        global_errors: list[str],
    ) -> _UsersImportValidationResult:
        departments_by_alias, ambiguous_department_aliases = await self._load_departments_by_alias(
            university_id=university_id
        )
        programs_by_code = await self._load_programs_by_code(university_id=university_id)
        users_by_school_id = await self._load_users_by_school_id(university_id=university_id)

        preview_rows: list[UniversitySetupUsersImportRowPreview] = []
        duplicate_matches: list[UniversitySetupUsersImportDuplicateMatch] = []
        seen_school_ids: set[str] = set()
        warning_count = 0
        error_count = len(global_errors)
        valid_rows = 0

        for row in rows:
            messages: list[str] = []
            status: Literal['valid', 'warning', 'error'] = 'valid'

            try:
                normalized_school_id = self._normalize_school_id(row.school_id)
            except UniversitySetupUsersServiceError as exc:
                normalized_school_id = row.school_id
                messages.append(exc.message)

            try:
                self._normalize_name(row.first_name, label='First name')
            except UniversitySetupUsersServiceError as exc:
                messages.append(exc.message)

            try:
                self._normalize_name(row.last_name, label='Last name')
            except UniversitySetupUsersServiceError as exc:
                messages.append(exc.message)

            try:
                self._normalize_middle_name(row.middle_name)
            except UniversitySetupUsersServiceError as exc:
                messages.append(exc.message)

            normalized_school_key = _normalized_key(normalized_school_id)
            if normalized_school_key is None:
                messages.append('School ID is required.')
            elif normalized_school_key in seen_school_ids:
                messages.append('Duplicate School ID found in this file.')
            else:
                seen_school_ids.add(normalized_school_key)

            department_name: str | None = None
            department_alias_key = _normalized_key(row.department_alias)
            department = None
            if department_alias_key is None:
                messages.append('Department alias is required.')
            elif department_alias_key in ambiguous_department_aliases:
                messages.append(
                    f'Multiple existing departments already use the alias "{row.department_alias}".'
                )
            else:
                department = departments_by_alias.get(department_alias_key)
                if department is None:
                    messages.append(f'Unknown department alias "{row.department_alias}".')
                else:
                    department_name = department.name

            program_name: str | None = None
            if row.role == RoleName.STUDENT.value:
                if _normalized_key(row.program_code) is None:
                    messages.append('Program code is required for students.')
                elif department is not None:
                    program = programs_by_code.get(_normalized_key(row.program_code))
                    if program is None or program.department_id != department.id:
                        messages.append('Program code must belong to the selected department.')
                    else:
                        program_name = program.name
            elif _normalized_key(row.program_code) is not None:
                messages.append('Program code must be blank for faculty and department heads.')

            if row.assign_as_department_head and row.role != RoleName.DEPARTMENT_HEAD.value:
                messages.append(
                    'Only department head rows can set assign_as_department_head to true.'
                )

            if messages:
                status = 'error'
            elif normalized_school_key is not None:
                existing_user = users_by_school_id.get(normalized_school_key)
                if existing_user is not None:
                    status = 'warning'
                    duplicate_matches.append(
                        UniversitySetupUsersImportDuplicateMatch(
                            row_number=row.row_number,
                            school_id=row.school_id,
                            existing_id=existing_user.id,
                            existing_username=existing_user.username,
                            existing_full_name=_full_name(
                                existing_user.first_name,
                                existing_user.middle_name,
                                existing_user.last_name,
                            )
                            or existing_user.username,
                        )
                    )

            if status == 'warning':
                warning_count += 1
                valid_rows += 1
            elif status == 'error':
                error_count += 1
            else:
                valid_rows += 1

            preview_rows.append(
                UniversitySetupUsersImportRowPreview(
                    row_number=row.row_number,
                    role=row.role,
                    school_id=row.school_id,
                    last_name=row.last_name,
                    first_name=row.first_name,
                    middle_name=row.middle_name,
                    department_alias=row.department_alias,
                    program_code=row.program_code,
                    assign_as_department_head=row.assign_as_department_head,
                    status=status,
                    messages=messages,
                    department_name=department_name,
                    program_name=program_name,
                )
            )

        return _UsersImportValidationResult(
            rows=preview_rows,
            duplicate_matches=duplicate_matches,
            global_errors=global_errors,
            rows_detected=len(rows),
            valid_rows=valid_rows,
            warning_count=warning_count,
            error_count=error_count,
        )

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
            middle_name=user.middle_name,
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

    def _normalize_middle_name(self, raw: str | None) -> str | None:
        if raw is None or not raw.strip():
            return None
        try:
            return normalize_person_name(raw, field_label='Middle name', max_length=100)
        except ValueError as exc:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='NAME_INVALID',
                message=str(exc),
            ) from exc

    async def _assign_department_head_user(
        self,
        *,
        university_id: int,
        department: Department,
        user: User,
    ) -> None:
        previous_head_user = (
            await self._session.get(User, department.head_user_id)
            if department.head_user_id is not None and department.head_user_id != user.id
            else None
        )
        await self._clear_department_head_assignment_for_user(
            university_id=university_id,
            user_id=user.id,
            preserve_department_id=department.id,
        )
        if previous_head_user is not None and previous_head_user.department_id == department.id:
            previous_head_user.department_id = None
            previous_head_user.program_id = None
        department.head_user_id = user.id
        user.department_id = department.id
        user.program_id = None

    async def _clear_department_head_assignment_for_user(
        self,
        *,
        university_id: int,
        user_id: int,
        preserve_department_id: int | None = None,
    ) -> None:
        query = select(Department).where(
            Department.university_id == university_id,
            Department.head_user_id == user_id,
        )
        if preserve_department_id is not None:
            query = query.where(Department.id != preserve_department_id)
        result = await self._session.execute(query)
        for department in result.scalars().all():
            department.head_user_id = None

    async def _commit_with_conflict_handling(self) -> None:
        try:
            await self._session.commit()
        except IntegrityError as exc:
            await self._rollback_and_raise_conflict_error(exc)

    async def _flush_with_conflict_handling(self) -> None:
        try:
            await self._session.flush()
        except IntegrityError as exc:
            await self._rollback_and_raise_conflict_error(exc)

    async def _rollback_and_raise_conflict_error(self, exc: IntegrityError) -> None:
        await self._session.rollback()
        message = str(exc.orig or exc)
        if (
            'uq_users_university_school_id' in message
            or 'users.university_id, users.school_id' in message
        ):
            raise UniversitySetupUsersServiceError(
                status_code=409,
                code='USER_CONFLICT',
                message=USER_CONFLICT_MESSAGE,
            ) from exc
        if (
            'uq_users_university_username' in message
            or 'users.university_id, users.username' in message
        ):
            raise UniversitySetupUsersServiceError(
                status_code=409,
                code='USERNAME_CONFLICT',
                message=USERNAME_CONFLICT_MESSAGE,
            ) from exc
        raise exc


def _normalize_optional(value: str | None) -> str | None:
    if value is None:
        return None
    stripped = value.strip()
    return stripped or None


def _normalized_key(value: str | None) -> str | None:
    normalized = _normalize_optional(value)
    return normalized.casefold() if normalized is not None else None


def _full_name(
    first_name: str | None, middle_name: str | None, last_name: str | None
) -> str | None:
    parts = [
        part.strip()
        for part in (first_name, middle_name, last_name)
        if isinstance(part, str) and part.strip()
    ]
    return ' '.join(parts) if parts else None


def _parse_bool_value(value: str) -> bool | None:
    normalized = value.strip().casefold()
    if normalized in {'true', '1', 'yes', 'y'}:
        return True
    if normalized in {'false', '0', 'no', 'n', ''}:
        return False
    return None


async def _parse_users_import_file(
    file: UploadFile,
) -> tuple[list[_UsersImportRow], list[str]]:
    filename = (file.filename or '').strip()
    if not filename.lower().endswith('.csv'):
        return [], ['Upload a CSV file that matches the users import template.']

    raw = await _read_import_file_bytes(file)
    if not raw:
        return [], ['The selected CSV file is empty.']

    try:
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        return [], ['The CSV file must be UTF-8 encoded.']

    reader = csv.DictReader(StringIO(text))
    fieldnames = [field.strip() for field in reader.fieldnames or []]
    if fieldnames != USER_IMPORT_HEADERS:
        return [], ['The CSV headers must exactly match: ' + ', '.join(USER_IMPORT_HEADERS) + '.']

    rows: list[_UsersImportRow] = []
    global_errors: list[str] = []
    for row_number, raw_row in enumerate(reader, start=2):
        normalized_row = {
            key.strip(): (value.strip() if isinstance(value, str) else '')
            for key, value in raw_row.items()
            if key is not None
        }
        if not any(normalized_row.values()):
            continue

        role = normalized_row.get('role', '').strip().lower()
        if role not in MANAGED_ROLE_NAMES:
            global_errors.append(
                f'Row {row_number}: role must be student, faculty, or department_head.'
            )
            continue

        assign_flag = _parse_bool_value(normalized_row.get('assign_as_department_head', ''))
        if assign_flag is None:
            global_errors.append(
                f'Row {row_number}: assign_as_department_head must be true or false.'
            )
            continue

        rows.append(
            _UsersImportRow(
                row_number=row_number,
                role=role,
                school_id=normalized_row.get('school_id', ''),
                last_name=normalized_row.get('last_name', ''),
                first_name=normalized_row.get('first_name', ''),
                middle_name=_normalize_optional(normalized_row.get('middle_name', '')),
                department_alias=normalized_row.get('department_alias', ''),
                program_code=_normalize_optional(normalized_row.get('program_code', '')),
                assign_as_department_head=assign_flag,
            )
        )
    return rows, global_errors
