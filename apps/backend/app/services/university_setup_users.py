from __future__ import annotations

import csv
from collections.abc import Iterable
from dataclasses import dataclass
from io import StringIO
from pathlib import Path
from typing import Literal

from fastapi import UploadFile
from fastapi_users.password import PasswordHelper
from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher
from sqlalchemy import Select, distinct, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.identifiers import (
    derive_username_from_acronym_school_id,
    normalize_person_name,
    normalize_school_id,
)
from app.core.timezone import ensure_timezone, now
from app.models.department import Department
from app.models.program import Program
from app.models.role import Role, RoleName
from app.models.university import University
from app.models.university_setup_import import (
    UniversitySetupImportRow,
    UniversitySetupImportRowStatus,
    UniversitySetupImportSession,
    UniversitySetupImportStatus,
    UniversitySetupImportType,
)
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.schemas.university_setup_users import (
    UniversitySetupDepartmentOption,
    UniversitySetupImportPagination,
    UniversitySetupProgramOption,
    UniversitySetupRoleOption,
    UniversitySetupUserCreateRequest,
    UniversitySetupUserMetaResponse,
    UniversitySetupUserRead,
    UniversitySetupUsersImportApplyRequest,
    UniversitySetupUsersImportApplyResponse,
    UniversitySetupUsersImportDuplicateMatch,
    UniversitySetupUsersImportLeadingZeroConflict,
    UniversitySetupUsersImportRowPreview,
    UniversitySetupUsersImportSessionLookupResponse,
    UniversitySetupUsersImportSessionResponse,
    UniversitySetupUsersImportSessionRowsResponse,
    UniversitySetupUsersResponse,
    UniversitySetupUserUpdateRequest,
)
from app.services.enrollment_listing import EnrollmentListingSyncService
from app.services.university_setup_import_limits import (
    get_university_setup_import_limit,
)
from app.services.university_setup_import_notifications import (
    create_import_outcome_notification,
)
from app.services.university_setup_imports import (
    DISCARDABLE_IMPORT_STATUSES,
    RETRYABLE_APPLY_STATUSES,
    ImportReviewFilter,
    UniversitySetupImportFileError,
    UniversitySetupImportRowRecord,
    UniversitySetupImportSessionService,
    stage_import_upload,
)

PASSWORD_HELPER = PasswordHelper()
# Import-created users start with password == generated username. Using the full
# interactive-login Argon2 cost here makes large onboarding imports take many minutes.
# This lower-cost Argon2 hash remains salted and verifiable, and the main auth
# PasswordHelper upgrades it on the user's next successful password login.
IMPORT_PASSWORD_HELPER = PasswordHelper(
    PasswordHash((Argon2Hasher(time_cost=1, memory_cost=8192, parallelism=1),))
)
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
    'department_code',
    'program_code',
    'mark_as_department_head',
]
USER_IMPORT_HEADER_ALIASES = {
    'role': 'role',
    'school_id': 'school_id',
    'last_name': 'last_name',
    'first_name': 'first_name',
    'middle_name': 'middle_name',
    'department_code': 'department_code',
    'department_alias': 'department_code',
    'program_code': 'program_code',
    'mark_as_department_head': 'mark_as_department_head',
    'assign_as_department_head': 'mark_as_department_head',
}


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
    leading_zero_conflicts: list[UniversitySetupUsersImportLeadingZeroConflict]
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

    async def list_users(
        self,
        *,
        university_id: int | None,
        search_query: str = '',
        role_filter: str = 'all',
        department_filter: int | None = None,
        page: int = 1,
        page_size: int = 25,
    ) -> UniversitySetupUsersResponse:
        if university_id is None:
            return UniversitySetupUsersResponse(
                users=[],
                meta=UniversitySetupUserMetaResponse(roles=[], departments=[], programs=[]),
                pagination=_build_pagination(page=1, page_size=page_size, total_items=0),
            )

        base_filters = [
            User.university_id == university_id,
            User.status != UserStatus.INACTIVE,
            Role.name.in_(MANAGED_ROLE_NAMES),
        ]
        normalized_query = search_query.strip()
        if normalized_query:
            pattern = f'%{normalized_query}%'
            base_filters.append(
                or_(
                    User.school_id.ilike(pattern),
                    User.username.ilike(pattern),
                    User.first_name.ilike(pattern),
                    User.last_name.ilike(pattern),
                    func.concat(User.first_name, ' ', User.last_name).ilike(pattern),
                    func.concat(User.last_name, ', ', User.first_name).ilike(pattern),
                )
            )
        if role_filter != 'all':
            normalized_role = role_filter.strip().lower()
            if normalized_role not in MANAGED_ROLE_NAMES:
                raise UniversitySetupUsersServiceError(
                    status_code=400,
                    code='ROLE_INVALID',
                    message='Select a valid role filter.',
                )
            base_filters.append(Role.name == normalized_role)
        if department_filter is not None:
            base_filters.append(User.department_id == department_filter)

        total_items = int(
            await self._session.scalar(
                select(func.count(distinct(User.id)))
                .select_from(User)
                .join(UserRole, UserRole.user_id == User.id)
                .join(Role, Role.id == UserRole.role_id)
                .where(*base_filters)
            )
            or 0
        )
        pagination = _build_pagination(page=page, page_size=page_size, total_items=total_items)
        last_name_sort = func.min(User.last_name).label('last_name_sort')
        first_name_sort = func.min(User.first_name).label('first_name_sort')
        page_ids_result = await self._session.execute(
            select(
                User.id.label('user_id'),
                last_name_sort,
                first_name_sort,
            )
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(*base_filters)
            .group_by(User.id)
            .order_by(last_name_sort.asc(), first_name_sort.asc(), User.id.asc())
            .offset((pagination.page - 1) * pagination.page_size)
            .limit(pagination.page_size)
        )
        page_ids = [row.user_id for row in page_ids_result.all()]
        if not page_ids:
            meta = await self._build_meta(university_id=university_id)
            return UniversitySetupUsersResponse(users=[], meta=meta, pagination=pagination)

        users_result = await self._session.execute(
            self._user_entities_query(university_id=university_id).where(User.id.in_(page_ids))
        )
        users_by_id = {
            user.id: self._serialize_user(user)
            for user in users_result.scalars().unique().all()
            if self._resolve_managed_role_name(user) is not None
        }
        users = [users_by_id[user_id] for user_id in page_ids if user_id in users_by_id]
        meta = await self._build_meta(university_id=university_id)
        return UniversitySetupUsersResponse(users=users, meta=meta, pagination=pagination)

    async def analyze_users_import(
        self,
        *,
        university_id: int | None,
        created_by_user_id: int | None,
        file: UploadFile,
        request_id: str | None = None,
    ) -> UniversitySetupUsersImportSessionResponse:
        if university_id is None:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )

        try:
            staged_upload = await stage_import_upload(file=file, import_kind='users')
        except UniversitySetupImportFileError as exc:
            raise UniversitySetupUsersServiceError(
                status_code=exc.status_code,
                code=exc.code,
                message=exc.message,
            ) from exc

        session_service = UniversitySetupImportSessionService(self._session)
        await session_service.cleanup_expired_sessions()
        import_session = await session_service.create_session(
            university_id=university_id,
            created_by_user_id=created_by_user_id,
            import_type=UniversitySetupImportType.USERS,
            staged_upload=staged_upload,
        )

        from app.jobs.university_setup_imports import (
            queue_import_analysis_job,
            queue_import_cleanup_job,
        )

        import_session.cleanup_job_id = queue_import_cleanup_job(
            session_id=import_session.id,
            when=import_session.expires_at,
            request_id=request_id,
        )
        import_session.analyze_job_id = queue_import_analysis_job(
            session_id=import_session.id,
            request_id=request_id,
        )
        await self._session.commit()
        await self._session.refresh(import_session)
        return await self._serialize_import_session(import_session)

    async def apply_users_import(
        self,
        *,
        university_id: int | None,
        payload: UniversitySetupUsersImportApplyRequest,
        request_id: str | None = None,
    ) -> UniversitySetupUsersImportSessionResponse:
        if university_id is None:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )

        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.USERS,
            session_id=payload.session_id,
        )
        if import_session is None:
            raise UniversitySetupUsersServiceError(
                status_code=404,
                code='IMPORT_SESSION_NOT_FOUND',
                message='Import session not found.',
            )
        if import_session.status == UniversitySetupImportStatus.EXPIRED:
            raise UniversitySetupUsersServiceError(
                status_code=410,
                code='IMPORT_SESSION_EXPIRED',
                message='Import session has expired. Upload the file again.',
            )
        if import_session.status not in RETRYABLE_APPLY_STATUSES:
            raise UniversitySetupUsersServiceError(
                status_code=409,
                code='IMPORT_SESSION_NOT_READY',
                message='This import session is not ready to apply.',
            )

        from app.jobs.university_setup_imports import queue_import_apply_job

        metadata = dict(import_session.metadata_json or {})
        metadata['duplicate_mode'] = payload.duplicate_mode
        metadata['leading_zero_conflict_mode'] = payload.leading_zero_conflict_mode
        import_session.metadata_json = metadata
        import_session.status = UniversitySetupImportStatus.APPLY_QUEUED
        import_session.last_error_code = None
        import_session.last_error_message = None
        import_session.apply_job_id = queue_import_apply_job(
            session_id=import_session.id,
            request_id=request_id,
        )
        await self._session.commit()
        await self._session.refresh(import_session)
        return await self._serialize_import_session(import_session)

    async def get_active_import_session(
        self,
        *,
        university_id: int | None,
    ) -> UniversitySetupUsersImportSessionLookupResponse:
        if university_id is None:
            return UniversitySetupUsersImportSessionLookupResponse(session=None)
        session_service = UniversitySetupImportSessionService(self._session)
        await session_service.cleanup_expired_sessions()
        import_session = await session_service.get_active_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.USERS,
        )
        return UniversitySetupUsersImportSessionLookupResponse(
            session=(
                await self._serialize_import_session(import_session)
                if import_session is not None
                else None
            )
        )

    async def get_import_session(
        self,
        *,
        university_id: int | None,
        session_id: int,
    ) -> UniversitySetupUsersImportSessionResponse:
        if university_id is None:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        session_service = UniversitySetupImportSessionService(self._session)
        await session_service.cleanup_expired_sessions()
        import_session = await session_service.get_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.USERS,
            session_id=session_id,
        )
        if import_session is None:
            raise UniversitySetupUsersServiceError(
                status_code=404,
                code='IMPORT_SESSION_NOT_FOUND',
                message='Import session not found.',
            )
        return await self._serialize_import_session(import_session)

    async def discard_import_session(
        self,
        *,
        university_id: int | None,
        session_id: int,
    ) -> int:
        if university_id is None:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        session_service = UniversitySetupImportSessionService(self._session)
        await session_service.cleanup_expired_sessions()
        import_session = await session_service.get_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.USERS,
            session_id=session_id,
        )
        if import_session is None:
            raise UniversitySetupUsersServiceError(
                status_code=404,
                code='IMPORT_SESSION_NOT_FOUND',
                message='Import session not found.',
            )
        if import_session.status not in DISCARDABLE_IMPORT_STATUSES:
            raise UniversitySetupUsersServiceError(
                status_code=409,
                code='IMPORT_SESSION_NOT_DISCARDABLE',
                message='Only ready-to-review or failed import sessions can be discarded.',
            )
        discarded_session_id = import_session.id
        await session_service.discard_session(session=import_session)
        await self._session.commit()
        return discarded_session_id

    async def list_import_session_rows(
        self,
        *,
        university_id: int | None,
        session_id: int,
        page: int,
        page_size: int,
        status_filter: ImportReviewFilter,
    ) -> UniversitySetupUsersImportSessionRowsResponse:
        if university_id is None:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='UNIVERSITY_REQUIRED',
                message='Your account is not linked to a university.',
            )
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session(
            university_id=university_id,
            import_type=UniversitySetupImportType.USERS,
            session_id=session_id,
        )
        if import_session is None:
            raise UniversitySetupUsersServiceError(
                status_code=404,
                code='IMPORT_SESSION_NOT_FOUND',
                message='Import session not found.',
            )
        rows, pagination = await session_service.list_rows_page(
            session_id=session_id,
            page=page,
            page_size=page_size,
            status_filter=status_filter,
        )
        return UniversitySetupUsersImportSessionRowsResponse(
            rows=[
                UniversitySetupUsersImportRowPreview.model_validate(row.payload_json)
                for row in rows
            ],
            pagination=pagination,
        )

    async def run_users_import_analysis_session(
        self,
        *,
        session_id: int,
        request_id: str | None = None,
    ) -> dict[str, object]:
        del request_id
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session_for_update(session_id=session_id)
        if import_session is None:
            return {'session_id': session_id, 'action': 'missing'}
        if import_session.import_type != UniversitySetupImportType.USERS:
            return {'session_id': session_id, 'action': 'skipped_wrong_type'}
        if import_session.status == UniversitySetupImportStatus.EXPIRED:
            return {'session_id': session_id, 'action': 'expired'}

        try:
            import_session.status = UniversitySetupImportStatus.ANALYZING
            await self._session.commit()

            rows, global_errors = _parse_users_import_staged_file(
                file_path=Path(import_session.source_file_path or ''),
                filename=import_session.source_filename,
            )
            validation = await self._validate_users_import_rows(
                university_id=import_session.university_id,
                rows=rows,
                global_errors=global_errors,
            )
            await session_service.replace_rows(
                session_id=import_session.id,
                rows=[_users_preview_to_import_row_record(row) for row in validation.rows],
            )
            import_session.rows_detected = validation.rows_detected
            import_session.valid_rows = validation.valid_rows
            import_session.warning_count = validation.warning_count
            import_session.error_count = validation.error_count
            import_session.global_errors_json = list(validation.global_errors)
            import_session.duplicate_summary_json = [
                match.model_dump(mode='json') for match in validation.duplicate_matches
            ]
            metadata = dict(import_session.metadata_json or {})
            metadata['leading_zero_conflicts'] = [
                conflict.model_dump(mode='json') for conflict in validation.leading_zero_conflicts
            ]
            import_session.metadata_json = metadata
            if validation.error_count > 0 or validation.global_errors:
                import_session.status = UniversitySetupImportStatus.ANALYSIS_FAILED
                import_session.last_error_code = 'IMPORT_VALIDATION_FAILED'
                import_session.last_error_message = 'Resolve all import errors before applying.'
                import_session.completed_at = ensure_timezone(now())
                await create_import_outcome_notification(
                    self._session,
                    import_session=import_session,
                )
            else:
                import_session.status = UniversitySetupImportStatus.READY_FOR_APPLY
                import_session.last_error_code = None
                import_session.last_error_message = None
            await session_service.delete_staged_file(session=import_session)
            await self._session.commit()
            return {
                'session_id': session_id,
                'action': 'analyzed',
                'status': import_session.status.value,
            }
        except UniversitySetupUsersServiceError as exc:
            await self._session.rollback()
            await self._fail_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.ANALYSIS_FAILED,
                code=exc.code,
                message=exc.message,
                clear_rows=True,
            )
            return {
                'session_id': session_id,
                'action': 'failed',
                'status': UniversitySetupImportStatus.ANALYSIS_FAILED.value,
            }
        except Exception as exc:
            await self._session.rollback()
            await self._fail_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.ANALYSIS_FAILED,
                code='IMPORT_ANALYSIS_FAILED',
                message='Unable to analyze the import file.',
                clear_rows=True,
            )
            raise exc

    async def run_users_import_apply_session(
        self,
        *,
        session_id: int,
        request_id: str | None = None,
    ) -> dict[str, object]:
        del request_id
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session_for_update(session_id=session_id)
        if import_session is None:
            return {'session_id': session_id, 'action': 'missing'}
        if import_session.import_type != UniversitySetupImportType.USERS:
            return {'session_id': session_id, 'action': 'skipped_wrong_type'}
        if import_session.status == UniversitySetupImportStatus.EXPIRED:
            return {'session_id': session_id, 'action': 'expired'}

        metadata = dict(import_session.metadata_json or {})
        duplicate_mode = str(metadata.get('duplicate_mode') or 'replace').strip().lower()
        if duplicate_mode not in {'replace', 'skip'}:
            duplicate_mode = 'replace'
        leading_zero_conflict_mode = (
            str(metadata.get('leading_zero_conflict_mode') or 'replace').strip().lower()
        )
        if leading_zero_conflict_mode not in {'replace', 'use_existing', 'skip'}:
            leading_zero_conflict_mode = 'replace'

        try:
            import_session.status = UniversitySetupImportStatus.APPLYING
            await self._session.commit()

            rows = await self._load_import_rows(session_id=import_session.id)
            validation = await self._validate_users_import_rows(
                university_id=import_session.university_id,
                rows=rows,
                global_errors=[],
            )
            await session_service.replace_rows(
                session_id=import_session.id,
                rows=[_users_preview_to_import_row_record(row) for row in validation.rows],
            )
            import_session.rows_detected = validation.rows_detected
            import_session.valid_rows = validation.valid_rows
            import_session.warning_count = validation.warning_count
            import_session.error_count = validation.error_count
            import_session.global_errors_json = list(validation.global_errors)
            import_session.duplicate_summary_json = [
                match.model_dump(mode='json') for match in validation.duplicate_matches
            ]
            metadata = dict(import_session.metadata_json or {})
            metadata['leading_zero_conflicts'] = [
                conflict.model_dump(mode='json') for conflict in validation.leading_zero_conflicts
            ]
            import_session.metadata_json = metadata
            if validation.error_count > 0 or validation.global_errors:
                import_session.status = UniversitySetupImportStatus.APPLY_FAILED
                import_session.last_error_code = 'IMPORT_VALIDATION_FAILED'
                import_session.last_error_message = (
                    'Resolve all import errors before applying the file.'
                )
                import_session.completed_at = ensure_timezone(now())
                await create_import_outcome_notification(
                    self._session,
                    import_session=import_session,
                )
                await self._session.commit()
                return {
                    'session_id': session_id,
                    'action': 'validation_failed',
                    'status': import_session.status.value,
                }

            summary = await self._apply_users_import_rows(
                university_id=import_session.university_id,
                rows=rows,
                duplicate_mode=duplicate_mode,
                leading_zero_conflict_mode=leading_zero_conflict_mode,
                validation=validation,
            )
            import_session.result_summary_json = summary.model_dump(mode='json')
            import_session.status = UniversitySetupImportStatus.COMPLETED
            import_session.completed_at = ensure_timezone(now())
            import_session.last_error_code = None
            import_session.last_error_message = None
            import_session.global_errors_json = []
            await session_service.clear_rows(session_id=import_session.id)
            await create_import_outcome_notification(self._session, import_session=import_session)
            await self._session.commit()
            return {
                'session_id': session_id,
                'action': 'applied',
                'status': import_session.status.value,
            }
        except UniversitySetupUsersServiceError as exc:
            await self._session.rollback()
            await self._fail_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.APPLY_FAILED,
                code=exc.code,
                message=exc.message,
                clear_rows=False,
            )
            return {
                'session_id': session_id,
                'action': 'failed',
                'status': UniversitySetupImportStatus.APPLY_FAILED.value,
            }
        except Exception as exc:
            await self._session.rollback()
            await self._fail_import_session(
                session_id=session_id,
                status=UniversitySetupImportStatus.APPLY_FAILED,
                code='IMPORT_APPLY_FAILED',
                message='Unable to apply the import.',
                clear_rows=False,
            )
            raise exc

    async def _fail_import_session(
        self,
        *,
        session_id: int,
        status: UniversitySetupImportStatus,
        code: str,
        message: str,
        clear_rows: bool,
    ) -> None:
        session_service = UniversitySetupImportSessionService(self._session)
        import_session = await session_service.get_session_for_update(session_id=session_id)
        if import_session is None:
            return
        import_session.status = status
        import_session.last_error_code = code
        import_session.last_error_message = message
        import_session.global_errors_json = [message]
        import_session.error_count = max(1, import_session.error_count)
        import_session.completed_at = ensure_timezone(now())
        await session_service.delete_staged_file(session=import_session)
        if clear_rows:
            await session_service.clear_rows(session_id=session_id)
        await create_import_outcome_notification(self._session, import_session=import_session)
        await self._session.commit()

    async def _load_import_rows(self, *, session_id: int) -> list[_UsersImportRow]:
        result = await self._session.execute(
            select(UniversitySetupImportRow)
            .where(UniversitySetupImportRow.session_id == session_id)
            .order_by(UniversitySetupImportRow.row_number.asc())
        )
        return [_user_import_row_from_payload(row.payload_json) for row in result.scalars().all()]

    async def _apply_users_import_rows(
        self,
        *,
        university_id: int,
        rows: list[_UsersImportRow],
        duplicate_mode: str,
        leading_zero_conflict_mode: str,
        validation: _UsersImportValidationResult,
    ) -> UniversitySetupUsersImportApplyResponse:
        (
            departments_by_alias,
            ambiguous_department_aliases,
        ) = await self._load_departments_by_alias(university_id=university_id)
        if ambiguous_department_aliases:
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='IMPORT_VALIDATION_FAILED',
                message='Resolve duplicate existing department codes before importing users.',
            )
        programs_by_code = await self._load_programs_by_code(university_id=university_id)
        users_by_school_id = await self._load_users_by_school_id(university_id=university_id)
        users_by_id = {user.id: user for user in users_by_school_id.values()}
        roles_by_name = await self._load_managed_roles_map()
        acronym = await self._load_university_acronym(university_id=university_id)
        leading_zero_conflicts_by_row_number = {
            conflict.row_number: conflict for conflict in validation.leading_zero_conflicts
        }

        users_created = 0
        users_updated = 0
        users_skipped = 0
        department_head_assignments_applied = 0
        leading_zero_conflicts_replaced = 0
        leading_zero_conflicts_used_existing = 0
        leading_zero_conflicts_skipped = 0
        new_user_role_links: list[tuple[User, int]] = []
        operations: list[tuple[_UsersImportRow, User, int, Department, bool]] = []
        updated_user_ids: set[int] = set()
        departments = list(departments_by_alias.values())
        departments_by_head_user_id = {
            department.head_user_id: department
            for department in departments
            if department.head_user_id is not None
        }

        for row in rows:
            normalized_school_key = _normalized_key(row.school_id)
            existing_user = users_by_school_id.get(normalized_school_key)
            leading_zero_conflict = leading_zero_conflicts_by_row_number.get(row.row_number)
            if existing_user is None and leading_zero_conflict is not None:
                existing_user = users_by_id.get(leading_zero_conflict.existing_id)
            if existing_user is not None and duplicate_mode == 'skip':
                users_skipped += 1
                continue
            if existing_user is not None and leading_zero_conflict is not None:
                if leading_zero_conflict_mode == 'skip':
                    users_skipped += 1
                    leading_zero_conflicts_skipped += 1
                    continue
                if leading_zero_conflict_mode == 'use_existing':
                    leading_zero_conflicts_used_existing += 1
                    continue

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
            username = self._derive_username_from_acronym(
                acronym=acronym,
                school_id=normalized_school_id,
            )
            role_id = roles_by_name[row.role].id

            is_new = existing_user is None
            if is_new:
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
                    hashed_password=IMPORT_PASSWORD_HELPER.hash(username),
                    is_active=True,
                    is_superuser=False,
                    is_verified=True,
                    status=UserStatus.ACTIVE,
                    token_version=1,
                )
                self._session.add(user)
                users_created += 1
                new_user_role_links.append((user, role_id))
            else:
                user = existing_user
                previous_school_key = _normalized_key(user.school_id)
                user.school_id = normalized_school_id
                user.username = username
                user.first_name = first_name
                user.last_name = last_name
                user.middle_name = middle_name
                user.department_id = department.id
                user.program_id = program.id if program is not None else None
                user.status = UserStatus.ACTIVE
                user.is_active = True
                new_school_key = _normalized_key(normalized_school_id)
                if (
                    previous_school_key is not None
                    and previous_school_key != new_school_key
                    and users_by_school_id.get(previous_school_key) is user
                ):
                    users_by_school_id.pop(previous_school_key, None)
                users_updated += 1
                if leading_zero_conflict is not None:
                    leading_zero_conflicts_replaced += 1
                updated_user_ids.add(int(user.id))

            operations.append((row, user, role_id, department, is_new))
            users_by_school_id[_normalized_key(normalized_school_id)] = user
            if user.id is not None:
                users_by_id[user.id] = user

        await self._flush_with_conflict_handling()

        for user, role_id in new_user_role_links:
            self._session.add(UserRole(user_id=user.id, role_id=role_id))
            users_by_id[user.id] = user

        for row, user, role_id, department, is_new in operations:
            if not is_new:
                self._replace_managed_roles(user=user, new_role_id=role_id)

            if row.role == RoleName.DEPARTMENT_HEAD.value:
                current_head = departments_by_head_user_id.get(user.id)
                if current_head is not None and current_head.id != department.id:
                    current_head.head_user_id = None
                    departments_by_head_user_id.pop(user.id, None)

                previous_head_id = department.head_user_id
                previous_head_user = (
                    users_by_id.get(previous_head_id) if previous_head_id is not None else None
                )
                if previous_head_user is not None and previous_head_user.id != user.id:
                    if previous_head_user.department_id == department.id:
                        previous_head_user.department_id = None
                        previous_head_user.program_id = None

                department.head_user_id = user.id
                user.department_id = department.id
                user.program_id = None
                departments_by_head_user_id[user.id] = department
                department_head_assignments_applied += 1
            else:
                current_head = departments_by_head_user_id.get(user.id)
                if current_head is not None:
                    current_head.head_user_id = None
                    departments_by_head_user_id.pop(user.id, None)

        await EnrollmentListingSyncService(self._session).refresh_for_user_ids(
            university_id=university_id,
            user_ids=updated_user_ids,
        )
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
            leading_zero_conflicts_replaced=leading_zero_conflicts_replaced,
            leading_zero_conflicts_used_existing=leading_zero_conflicts_used_existing,
            leading_zero_conflicts_skipped=leading_zero_conflicts_skipped,
        )

    async def _serialize_import_session(
        self,
        import_session: UniversitySetupImportSession,
    ) -> UniversitySetupUsersImportSessionResponse:
        session_service = UniversitySetupImportSessionService(self._session)
        duplicate_matches: list[UniversitySetupUsersImportDuplicateMatch] = []
        leading_zero_conflicts: list[UniversitySetupUsersImportLeadingZeroConflict] = [
            UniversitySetupUsersImportLeadingZeroConflict.model_validate(item)
            for item in ((import_session.metadata_json or {}).get('leading_zero_conflicts') or [])
        ]
        for item in import_session.duplicate_summary_json or []:
            if item.get('match_type') == 'leading_zero_variant':
                leading_zero_conflicts.append(
                    UniversitySetupUsersImportLeadingZeroConflict.model_validate(item)
                )
                continue
            duplicate_matches.append(
                UniversitySetupUsersImportDuplicateMatch.model_validate(
                    {
                        'match_type': 'exact_school_id',
                        'existing_school_id': item.get('school_id', ''),
                        **item,
                    }
                )
            )
        result = (
            UniversitySetupUsersImportApplyResponse.model_validate(
                import_session.result_summary_json
            )
            if import_session.result_summary_json
            else None
        )
        return UniversitySetupUsersImportSessionResponse(
            session_id=import_session.id,
            status=import_session.status.value,
            source_filename=import_session.source_filename,
            rows_detected=import_session.rows_detected,
            valid_rows=import_session.valid_rows,
            warning_count=import_session.warning_count,
            error_count=import_session.error_count,
            global_errors=list(import_session.global_errors_json or []),
            last_error_code=import_session.last_error_code,
            last_error_message=import_session.last_error_message,
            has_staged_rows=await session_service.session_has_rows(session_id=import_session.id),
            created_at=import_session.created_at.isoformat(),
            updated_at=import_session.updated_at.isoformat(),
            completed_at=(
                import_session.completed_at.isoformat()
                if import_session.completed_at is not None
                else None
            ),
            expires_at=import_session.expires_at.isoformat(),
            duplicate_matches=duplicate_matches,
            leading_zero_conflicts=leading_zero_conflicts,
            result=result,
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
        await EnrollmentListingSyncService(self._session).refresh_for_user_ids(
            university_id=university_id,
            user_ids=[int(user.id)],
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

    async def _load_managed_roles_map(self) -> dict[str, Role]:
        result = await self._session.execute(select(Role).where(Role.name.in_(MANAGED_ROLE_NAMES)))
        roles = {role.name: role for role in result.scalars().all()}
        if set(roles) != set(MANAGED_ROLE_NAMES):
            raise UniversitySetupUsersServiceError(
                status_code=400,
                code='ROLE_INVALID',
                message='Select a valid user role.',
            )
        return roles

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
        acronym = await self._load_university_acronym(university_id=university_id)
        return self._derive_username_from_acronym(acronym=acronym, school_id=school_id)

    async def _load_university_acronym(self, *, university_id: int) -> str:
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
        return str(acronym)

    def _derive_username_from_acronym(self, *, acronym: str, school_id: str) -> str:
        try:
            return derive_username_from_acronym_school_id(acronym, school_id)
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
        (
            departments_by_alias,
            ambiguous_department_aliases,
        ) = await self._load_departments_by_alias(university_id=university_id)
        programs_by_code = await self._load_programs_by_code(university_id=university_id)
        users_by_school_id = await self._load_users_by_school_id(university_id=university_id)
        users_by_loose_school_id = _group_users_by_leading_zero_school_id(
            users_by_school_id.values()
        )

        preview_rows: list[UniversitySetupUsersImportRowPreview] = []
        duplicate_matches: list[UniversitySetupUsersImportDuplicateMatch] = []
        leading_zero_conflicts: list[UniversitySetupUsersImportLeadingZeroConflict] = []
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
                messages.append('Department code is required.')
            elif department_alias_key in ambiguous_department_aliases:
                messages.append(
                    f'Multiple existing departments already use the code "{row.department_alias}".'
                )
            else:
                department = departments_by_alias.get(department_alias_key)
                if department is None:
                    messages.append(f'Unknown department code "{row.department_alias}".')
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
                    'Only department head rows can set mark_as_department_head to true.'
                )

            if messages:
                status = 'error'
            elif normalized_school_key is not None:
                existing_user = users_by_school_id.get(normalized_school_key)
                if existing_user is not None:
                    status = 'warning'
                    messages.append(
                        f'School ID "{row.school_id}" already exists in your university.'
                    )
                    duplicate_matches.append(
                        UniversitySetupUsersImportDuplicateMatch(
                            row_number=row.row_number,
                            school_id=row.school_id,
                            match_type='exact_school_id',
                            existing_id=existing_user.id,
                            existing_school_id=existing_user.school_id,
                            existing_username=existing_user.username,
                            existing_full_name=_full_name(
                                existing_user.first_name,
                                existing_user.middle_name,
                                existing_user.last_name,
                            )
                            or existing_user.username,
                        )
                    )
                else:
                    leading_zero_match = _match_existing_user_by_leading_zero_variant(
                        school_id=normalized_school_id,
                        first_name=row.first_name,
                        middle_name=row.middle_name,
                        last_name=row.last_name,
                        users_by_loose_school_id=users_by_loose_school_id,
                    )
                    if leading_zero_match is not None:
                        status = 'warning'
                        messages.append(
                            f'School ID "{row.school_id}" only differs by leading zeros from '
                            f'existing user "{leading_zero_match.school_id}".'
                        )
                        leading_zero_conflicts.append(
                            UniversitySetupUsersImportLeadingZeroConflict(
                                row_number=row.row_number,
                                school_id=row.school_id,
                                existing_id=leading_zero_match.id,
                                existing_school_id=leading_zero_match.school_id,
                                existing_username=leading_zero_match.username,
                                existing_full_name=_full_name(
                                    leading_zero_match.first_name,
                                    leading_zero_match.middle_name,
                                    leading_zero_match.last_name,
                                )
                                or leading_zero_match.username,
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
            leading_zero_conflicts=leading_zero_conflicts,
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


def _leading_zero_school_id_key(value: str | None) -> str | None:
    normalized = _normalize_optional(value)
    if normalized is None or not normalized.isdigit():
        return None
    return normalized.lstrip('0') or '0'


def _group_users_by_leading_zero_school_id(
    users: Iterable[User],
) -> dict[str, list[User]]:
    grouped: dict[str, list[User]] = {}
    for user in users:
        key = _leading_zero_school_id_key(user.school_id)
        if key is None:
            continue
        grouped.setdefault(key, []).append(user)
    return grouped


def _names_match_for_leading_zero_variant(
    *,
    first_name: str,
    middle_name: str | None,
    last_name: str,
    existing_user: User,
) -> bool:
    if _normalized_key(first_name) != _normalized_key(existing_user.first_name):
        return False
    if _normalized_key(last_name) != _normalized_key(existing_user.last_name):
        return False
    import_middle_key = _normalized_key(middle_name)
    existing_middle_key = _normalized_key(existing_user.middle_name)
    return (
        import_middle_key is None
        or existing_middle_key is None
        or import_middle_key == existing_middle_key
    )


def _match_existing_user_by_leading_zero_variant(
    *,
    school_id: str,
    first_name: str,
    middle_name: str | None,
    last_name: str,
    users_by_loose_school_id: dict[str, list[User]],
) -> User | None:
    loose_key = _leading_zero_school_id_key(school_id)
    if loose_key is None:
        return None
    candidates = [
        user
        for user in users_by_loose_school_id.get(loose_key, [])
        if _normalized_key(user.school_id) != _normalized_key(school_id)
        and _names_match_for_leading_zero_variant(
            first_name=first_name,
            middle_name=middle_name,
            last_name=last_name,
            existing_user=user,
        )
    ]
    if len(candidates) != 1:
        return None
    return candidates[0]


def _user_import_row_from_payload(payload: dict[str, object]) -> _UsersImportRow:
    return _UsersImportRow(
        row_number=int(payload.get('row_number', 0)),
        role=str(payload.get('role', '')).lower(),  # type: ignore[arg-type]
        school_id=str(payload.get('school_id', '') or ''),
        last_name=str(payload.get('last_name', '') or ''),
        first_name=str(payload.get('first_name', '') or ''),
        middle_name=_normalize_optional(_string_value(payload.get('middle_name'))),
        department_alias=str(payload.get('department_alias', '') or ''),
        program_code=_normalize_optional(_string_value(payload.get('program_code'))),
        assign_as_department_head=bool(payload.get('assign_as_department_head', False)),
    )


def _users_preview_to_import_row_record(
    preview: UniversitySetupUsersImportRowPreview,
) -> UniversitySetupImportRowRecord:
    return UniversitySetupImportRowRecord(
        row_number=preview.row_number,
        row_status=UniversitySetupImportRowStatus(preview.status),
        messages=list(preview.messages),
        payload=preview.model_dump(mode='json'),
    )


def _parse_users_import_staged_file(
    *,
    file_path: Path,
    filename: str,
) -> tuple[list[_UsersImportRow], list[str]]:
    if not filename.lower().endswith('.csv'):
        return [], ['Upload a CSV file that matches the users import template.']
    if not file_path.is_file():
        return [], ['The staged users import file is no longer available.']

    try:
        text = file_path.read_text(encoding='utf-8-sig')
    except UnicodeDecodeError:
        return [], ['The CSV file must be UTF-8 encoded.']

    if not text.strip():
        return [], ['The selected CSV file is empty.']

    return _parse_users_import_text(text)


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

    return _parse_users_import_text(text)


def _resolve_users_import_headers(
    fieldnames: list[str],
) -> tuple[dict[str, str], list[str]]:
    raw_to_canonical: dict[str, str] = {}
    seen_canonical: set[str] = set()
    unknown_headers: list[str] = []
    duplicate_headers: list[str] = []

    for raw_header in fieldnames:
        normalized_header = _normalized_key(raw_header)
        canonical_header = (
            USER_IMPORT_HEADER_ALIASES.get(normalized_header)
            if normalized_header is not None
            else None
        )
        if canonical_header is None:
            unknown_headers.append(raw_header)
            continue
        if canonical_header in seen_canonical:
            duplicate_headers.append(raw_header)
            continue
        seen_canonical.add(canonical_header)
        raw_to_canonical[raw_header] = canonical_header

    errors: list[str] = []
    missing_headers = [header for header in USER_IMPORT_HEADERS if header not in seen_canonical]
    if missing_headers:
        errors.append('The CSV must include required columns: ' + ', '.join(missing_headers) + '.')
    if unknown_headers:
        errors.append('Unknown user import columns: ' + ', '.join(sorted(unknown_headers)) + '.')
    if duplicate_headers:
        errors.append(
            'Duplicate columns resolve to the same field: '
            + ', '.join(sorted(duplicate_headers))
            + '.'
        )
    return raw_to_canonical, errors


def _parse_users_import_text(text: str) -> tuple[list[_UsersImportRow], list[str]]:
    reader = csv.DictReader(StringIO(text))
    fieldnames = [field.strip() for field in reader.fieldnames or []]
    raw_to_canonical, header_errors = _resolve_users_import_headers(fieldnames)
    if header_errors:
        return [], header_errors

    rows: list[_UsersImportRow] = []
    global_errors: list[str] = []
    for row_number, raw_row in enumerate(reader, start=2):
        normalized_row = {
            canonical_key: (value.strip() if isinstance(value, str) else '')
            for key, value in raw_row.items()
            if key is not None
            if (canonical_key := raw_to_canonical.get(key.strip())) is not None
        }
        if not any(normalized_row.values()):
            continue

        role = normalized_row.get('role', '').strip().lower()
        if role not in MANAGED_ROLE_NAMES:
            global_errors.append(
                f'Row {row_number}: role must be student, faculty, or department_head.'
            )
            continue

        assign_flag = _parse_bool_value(normalized_row.get('mark_as_department_head', ''))
        if assign_flag is None:
            global_errors.append(
                f'Row {row_number}: mark_as_department_head must be true or false.'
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
                department_alias=normalized_row.get('department_code', ''),
                program_code=_normalize_optional(normalized_row.get('program_code', '')),
                assign_as_department_head=assign_flag,
            )
        )
    return rows, global_errors


def _string_value(value: object) -> str | None:
    if value is None:
        return None
    return str(value)


def _build_pagination(
    *,
    page: int,
    page_size: int,
    total_items: int,
) -> UniversitySetupImportPagination:
    total_pages = max(1, (total_items + page_size - 1) // page_size) if total_items else 1
    safe_page = min(max(page, 1), total_pages)
    return UniversitySetupImportPagination(
        page=safe_page,
        pageSize=page_size,
        totalItems=total_items,
        totalPages=total_pages,
    )
