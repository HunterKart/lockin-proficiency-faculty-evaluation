from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import timedelta
from pathlib import Path
from typing import Literal
from uuid import uuid4

from fastapi import UploadFile
from sqlalchemy import String, and_, cast, delete, func, insert, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.timezone import ensure_timezone, now
from app.models.university_setup_import import (
    UniversitySetupImportRow,
    UniversitySetupImportRowStatus,
    UniversitySetupImportSession,
    UniversitySetupImportStatus,
    UniversitySetupImportType,
)
from app.models.user import User
from app.schemas.university_setup_imports import (
    UniversitySetupImportOverviewItem,
    UniversitySetupImportOverviewSummary,
    UniversitySetupImportPagination,
)
from app.services.university_setup_import_limits import (
    get_university_setup_import_limit,
)


def _search_query_tokens(value: str | None) -> list[str]:
    return [token for token in (value or '').strip().split() if token]


def _build_tokenized_ilike_filter(
    query: str | None,
    *columns,
):
    tokens = _search_query_tokens(query)
    if not tokens:
        return None
    return and_(
        *[
            or_(*[column.ilike(f'%{token}%') for column in columns])  # type: ignore[union-attr]
            for token in tokens
        ]
    )


def _chunk_rows[T](rows: list[T], *, chunk_size: int) -> list[list[T]]:
    return [rows[start : start + chunk_size] for start in range(0, len(rows), chunk_size)]


ImportReviewFilter = Literal['all', 'valid', 'warning', 'error', 'issue']
ImportOverviewTypeFilter = Literal[
    'all',
    'departments_programs',
    'subjects',
    'subject_offerings',
    'enrollments',
    'users',
    'historical_evaluations',
]
ImportOverviewStatusFilter = Literal[
    'all', 'in_progress', 'ready_for_review', 'failed', 'completed'
]

TERMINAL_IMPORT_STATUSES = {
    UniversitySetupImportStatus.READY_FOR_APPLY,
    UniversitySetupImportStatus.ANALYSIS_FAILED,
    UniversitySetupImportStatus.APPLY_FAILED,
    UniversitySetupImportStatus.COMPLETED,
    UniversitySetupImportStatus.EXPIRED,
}
RETRYABLE_APPLY_STATUSES = {
    UniversitySetupImportStatus.READY_FOR_APPLY,
    UniversitySetupImportStatus.APPLY_FAILED,
}
ACTIVE_IMPORT_STATUSES = {
    UniversitySetupImportStatus.ANALYSIS_QUEUED,
    UniversitySetupImportStatus.ANALYZING,
    UniversitySetupImportStatus.APPLY_QUEUED,
    UniversitySetupImportStatus.APPLYING,
}
FAILED_IMPORT_STATUSES = {
    UniversitySetupImportStatus.ANALYSIS_FAILED,
    UniversitySetupImportStatus.APPLY_FAILED,
}
HISTORY_RETAINED_IMPORT_STATUSES = {
    UniversitySetupImportStatus.ANALYSIS_FAILED,
    UniversitySetupImportStatus.APPLY_FAILED,
    UniversitySetupImportStatus.COMPLETED,
}
DISCARDABLE_IMPORT_STATUSES = {
    UniversitySetupImportStatus.READY_FOR_APPLY,
    UniversitySetupImportStatus.ANALYSIS_FAILED,
    UniversitySetupImportStatus.APPLY_FAILED,
    UniversitySetupImportStatus.EXPIRED,
}


@dataclass(frozen=True, slots=True)
class StagedImportUpload:
    source_filename: str
    source_content_type: str | None
    source_file_hash: str
    source_file_size_bytes: int
    source_file_path: str


@dataclass(frozen=True, slots=True)
class UniversitySetupImportRowRecord:
    row_number: int
    row_status: UniversitySetupImportRowStatus
    messages: list[str]
    payload: dict[str, object]


@dataclass(frozen=True, slots=True)
class UniversitySetupImportFileError(Exception):
    status_code: int
    code: str
    message: str


def import_staging_dir() -> Path:
    return Path(settings.university_setup_import_staging_dir).resolve()


async def stage_import_upload(
    *,
    file: UploadFile,
    import_kind: str,
) -> StagedImportUpload:
    limit = get_university_setup_import_limit(import_kind)
    if getattr(file, 'size', None) is not None and int(file.size or 0) > limit.max_bytes:
        raise UniversitySetupImportFileError(
            status_code=413,
            code='IMPORT_FILE_TOO_LARGE',
            message=limit.message,
        )

    source_filename = (file.filename or 'import').strip() or 'import'
    suffix = Path(source_filename).suffix.lower()
    staging_root = import_staging_dir()
    staging_root.mkdir(parents=True, exist_ok=True)
    staged_path = staging_root / f'{uuid4().hex}{suffix}'

    total_bytes = 0
    hasher = hashlib.sha256()
    try:
        with staged_path.open('wb') as handle:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > limit.max_bytes:
                    raise UniversitySetupImportFileError(
                        status_code=413,
                        code='IMPORT_FILE_TOO_LARGE',
                        message=limit.message,
                    )
                hasher.update(chunk)
                handle.write(chunk)
    except Exception:
        staged_path.unlink(missing_ok=True)
        raise
    finally:
        await file.close()

    return StagedImportUpload(
        source_filename=source_filename,
        source_content_type=file.content_type,
        source_file_hash=hasher.hexdigest(),
        source_file_size_bytes=total_bytes,
        source_file_path=str(staged_path),
    )


class UniversitySetupImportSessionService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def create_session(
        self,
        *,
        university_id: int,
        created_by_user_id: int | None,
        import_type: UniversitySetupImportType,
        staged_upload: StagedImportUpload,
        metadata: dict[str, object] | None = None,
    ) -> UniversitySetupImportSession:
        expires_at = ensure_timezone(now()) + timedelta(
            seconds=settings.university_setup_import_staging_ttl_seconds
        )
        session = UniversitySetupImportSession(
            university_id=university_id,
            created_by_user_id=created_by_user_id,
            import_type=import_type,
            status=UniversitySetupImportStatus.ANALYSIS_QUEUED,
            source_filename=staged_upload.source_filename,
            source_content_type=staged_upload.source_content_type,
            source_file_hash=staged_upload.source_file_hash,
            source_file_size_bytes=staged_upload.source_file_size_bytes,
            source_file_path=staged_upload.source_file_path,
            metadata_json=metadata,
            duplicate_summary_json=[],
            result_summary_json=None,
            global_errors_json=[],
            rows_detected=0,
            valid_rows=0,
            warning_count=0,
            error_count=0,
            staged_row_count=0,
            expires_at=expires_at,
        )
        self._session.add(session)
        await self._session.flush()
        return session

    async def get_session(
        self,
        *,
        university_id: int,
        import_type: UniversitySetupImportType,
        session_id: int,
    ) -> UniversitySetupImportSession | None:
        return await self._session.scalar(
            select(UniversitySetupImportSession).where(
                UniversitySetupImportSession.id == session_id,
                UniversitySetupImportSession.university_id == university_id,
                UniversitySetupImportSession.import_type == import_type,
            )
        )

    async def get_session_for_update(
        self,
        *,
        session_id: int,
    ) -> UniversitySetupImportSession | None:
        return await self._session.scalar(
            select(UniversitySetupImportSession)
            .where(UniversitySetupImportSession.id == session_id)
            .with_for_update()
        )

    async def get_active_session(
        self,
        *,
        university_id: int,
        import_type: UniversitySetupImportType,
    ) -> UniversitySetupImportSession | None:
        return await self._session.scalar(
            select(UniversitySetupImportSession)
            .where(
                UniversitySetupImportSession.university_id == university_id,
                UniversitySetupImportSession.import_type == import_type,
                UniversitySetupImportSession.status != UniversitySetupImportStatus.EXPIRED,
                UniversitySetupImportSession.status != UniversitySetupImportStatus.COMPLETED,
            )
            .order_by(
                UniversitySetupImportSession.updated_at.desc(),
                UniversitySetupImportSession.id.desc(),
            )
            .limit(1)
        )

    async def replace_rows(
        self,
        *,
        session_id: int,
        rows: list[UniversitySetupImportRowRecord],
    ) -> None:
        await self._session.execute(
            delete(UniversitySetupImportRow).where(
                UniversitySetupImportRow.session_id == session_id
            )
        )
        await self._session.execute(
            update(UniversitySetupImportSession)
            .where(UniversitySetupImportSession.id == session_id)
            .values(staged_row_count=len(rows))
        )
        if not rows:
            return
        chunk_size = settings.university_setup_import_batch_size
        for chunk in _chunk_rows(rows, chunk_size=chunk_size):
            await self._session.execute(
                insert(UniversitySetupImportRow),
                [
                    {
                        'session_id': session_id,
                        'row_number': row.row_number,
                        'row_status': row.row_status,
                        'messages_json': list(row.messages),
                        'payload_json': dict(row.payload),
                    }
                    for row in chunk
                ],
            )

    async def clear_rows(self, *, session_id: int) -> None:
        await self._session.execute(
            delete(UniversitySetupImportRow).where(
                UniversitySetupImportRow.session_id == session_id
            )
        )
        await self._session.execute(
            update(UniversitySetupImportSession)
            .where(UniversitySetupImportSession.id == session_id)
            .values(staged_row_count=0)
        )

    async def session_has_rows(self, *, session_id: int) -> bool:
        staged_row_count = await self._session.scalar(
            select(UniversitySetupImportSession.staged_row_count).where(
                UniversitySetupImportSession.id == session_id
            )
        )
        return int(staged_row_count or 0) > 0

    async def list_rows_page(
        self,
        *,
        session_id: int,
        page: int,
        page_size: int,
        status_filter: ImportReviewFilter,
    ) -> tuple[list[UniversitySetupImportRow], UniversitySetupImportPagination]:
        statuses = _status_filter_values(status_filter)
        filters = [UniversitySetupImportRow.session_id == session_id]
        if statuses is not None:
            filters.append(UniversitySetupImportRow.row_status.in_(statuses))

        total_items = int(
            await self._session.scalar(
                select(func.count(UniversitySetupImportRow.id)).where(*filters)
            )
            or 0
        )
        total_pages = max(1, (total_items + page_size - 1) // page_size) if total_items else 1
        safe_page = min(max(page, 1), total_pages)
        result = await self._session.execute(
            select(UniversitySetupImportRow)
            .where(*filters)
            .order_by(UniversitySetupImportRow.row_number.asc())
            .offset((safe_page - 1) * page_size)
            .limit(page_size)
        )
        return result.scalars().all(), UniversitySetupImportPagination(
            page=safe_page,
            pageSize=page_size,
            totalItems=total_items,
            totalPages=total_pages,
        )

    async def list_overview_page(
        self,
        *,
        university_id: int,
        page: int,
        page_size: int,
        import_type_filter: ImportOverviewTypeFilter,
        status_filter: ImportOverviewStatusFilter,
        search_query: str | None = None,
    ) -> tuple[
        list[UniversitySetupImportOverviewItem],
        UniversitySetupImportPagination,
        UniversitySetupImportOverviewSummary,
    ]:
        base_filters = [
            UniversitySetupImportSession.university_id == university_id,
            UniversitySetupImportSession.status != UniversitySetupImportStatus.EXPIRED,
        ]
        import_type = _overview_import_type_value(import_type_filter)
        if import_type is not None:
            base_filters.append(UniversitySetupImportSession.import_type == import_type)
        search_filter = _build_tokenized_ilike_filter(
            search_query,
            UniversitySetupImportSession.source_filename,
            cast(UniversitySetupImportSession.id, String),
            cast(UniversitySetupImportSession.import_type, String),
            User.first_name,
            User.last_name,
            User.username,
            User.school_id,
        )
        if search_filter is not None:
            base_filters.append(search_filter)
        filters = list(base_filters)
        statuses = _overview_status_filter_values(status_filter)
        if statuses is not None:
            filters.append(UniversitySetupImportSession.status.in_(statuses))

        total_items = int(
            await self._session.scalar(
                select(func.count(UniversitySetupImportSession.id))
                .select_from(UniversitySetupImportSession)
                .outerjoin(User, User.id == UniversitySetupImportSession.created_by_user_id)
                .where(*filters)
            )
            or 0
        )
        total_pages = max(1, (total_items + page_size - 1) // page_size) if total_items else 1
        safe_page = min(max(page, 1), total_pages)

        page_session_ids = (
            select(UniversitySetupImportSession.id)
            .select_from(UniversitySetupImportSession)
            .outerjoin(User, User.id == UniversitySetupImportSession.created_by_user_id)
            .where(*filters)
            .order_by(
                UniversitySetupImportSession.updated_at.desc(),
                UniversitySetupImportSession.id.desc(),
            )
            .offset((safe_page - 1) * page_size)
            .limit(page_size)
            .subquery()
        )

        result = await self._session.execute(
            select(UniversitySetupImportSession, User)
            .outerjoin(User, User.id == UniversitySetupImportSession.created_by_user_id)
            .join(
                page_session_ids,
                page_session_ids.c.id == UniversitySetupImportSession.id,
            )
            .order_by(
                UniversitySetupImportSession.updated_at.desc(),
                UniversitySetupImportSession.id.desc(),
            )
        )

        items = [
            UniversitySetupImportOverviewItem(
                session_id=import_session.id,
                import_type=import_session.import_type.value,
                status=import_session.status.value,
                source_filename=import_session.source_filename,
                rows_detected=import_session.rows_detected,
                valid_rows=import_session.valid_rows,
                warning_count=import_session.warning_count,
                error_count=import_session.error_count,
                global_errors=list(import_session.global_errors_json or []),
                last_error_code=import_session.last_error_code,
                last_error_message=import_session.last_error_message,
                has_staged_rows=import_session.staged_row_count > 0,
                created_at=import_session.created_at.isoformat(),
                updated_at=import_session.updated_at.isoformat(),
                completed_at=(
                    import_session.completed_at.isoformat()
                    if import_session.completed_at is not None
                    else None
                ),
                expires_at=import_session.expires_at.isoformat(),
                created_by_user_id=import_session.created_by_user_id,
                created_by_display_name=_user_display_name(user),
                result_summary=import_session.result_summary_json or None,
            )
            for import_session, user in result.all()
        ]

        grouped_counts = (
            await self._session.execute(
                select(
                    UniversitySetupImportSession.status,
                    func.count(UniversitySetupImportSession.id),
                )
                .select_from(UniversitySetupImportSession)
                .outerjoin(User, User.id == UniversitySetupImportSession.created_by_user_id)
                .where(*base_filters)
                .group_by(UniversitySetupImportSession.status)
            )
        ).all()
        counts_by_status = {status: int(count) for status, count in grouped_counts}
        summary = UniversitySetupImportOverviewSummary(
            total_count=sum(counts_by_status.values()),
            in_progress_count=sum(
                counts_by_status.get(status, 0) for status in ACTIVE_IMPORT_STATUSES
            ),
            ready_for_review_count=counts_by_status.get(
                UniversitySetupImportStatus.READY_FOR_APPLY,
                0,
            ),
            failed_count=sum(counts_by_status.get(status, 0) for status in FAILED_IMPORT_STATUSES),
            completed_count=counts_by_status.get(UniversitySetupImportStatus.COMPLETED, 0),
        )
        return (
            items,
            UniversitySetupImportPagination(
                page=safe_page,
                pageSize=page_size,
                totalItems=total_items,
                totalPages=total_pages,
            ),
            summary,
        )

    async def delete_staged_file(self, *, session: UniversitySetupImportSession) -> None:
        if not session.source_file_path:
            return
        Path(session.source_file_path).unlink(missing_ok=True)
        session.source_file_path = None

    async def clear_terminal_artifacts(self, *, session: UniversitySetupImportSession) -> None:
        await self.delete_staged_file(session=session)
        await self.clear_rows(session_id=session.id)

    async def discard_session(self, *, session: UniversitySetupImportSession) -> None:
        await self.clear_terminal_artifacts(session=session)
        await self._session.delete(session)

    async def mark_expired(self, *, session: UniversitySetupImportSession) -> None:
        await self.clear_terminal_artifacts(session=session)
        session.status = UniversitySetupImportStatus.EXPIRED
        session.completed_at = ensure_timezone(now())

    async def cleanup_expired_sessions(self) -> None:
        expired_result = await self._session.execute(
            select(UniversitySetupImportSession).where(
                UniversitySetupImportSession.status != UniversitySetupImportStatus.EXPIRED,
                UniversitySetupImportSession.expires_at <= ensure_timezone(now()),
            )
        )
        for session in expired_result.scalars().all():
            if session.status in HISTORY_RETAINED_IMPORT_STATUSES:
                await self.clear_terminal_artifacts(session=session)
                continue
            await self.mark_expired(session=session)


def _status_filter_values(
    status_filter: ImportReviewFilter,
) -> tuple[UniversitySetupImportRowStatus, ...] | None:
    if status_filter == 'all':
        return None
    if status_filter == 'issue':
        return (
            UniversitySetupImportRowStatus.ERROR,
            UniversitySetupImportRowStatus.WARNING,
        )
    return (UniversitySetupImportRowStatus(status_filter),)


def _overview_import_type_value(
    import_type_filter: ImportOverviewTypeFilter,
) -> UniversitySetupImportType | None:
    if import_type_filter == 'all':
        return None
    return UniversitySetupImportType(import_type_filter)


def _overview_status_filter_values(
    status_filter: ImportOverviewStatusFilter,
) -> tuple[UniversitySetupImportStatus, ...] | None:
    if status_filter == 'all':
        return None
    if status_filter == 'in_progress':
        return tuple(ACTIVE_IMPORT_STATUSES)
    if status_filter == 'ready_for_review':
        return (UniversitySetupImportStatus.READY_FOR_APPLY,)
    if status_filter == 'failed':
        return tuple(FAILED_IMPORT_STATUSES)
    return (UniversitySetupImportStatus.COMPLETED,)


def _user_display_name(user: User | None) -> str | None:
    if user is None:
        return None
    first_name = (user.first_name or '').strip()
    last_name = (user.last_name or '').strip()
    full_name = ' '.join(part for part in (first_name, last_name) if part)
    if full_name:
        return full_name
    username = (user.username or '').strip()
    if username:
        return username
    school_id = (user.school_id or '').strip()
    return school_id or None


__all__ = [
    'ACTIVE_IMPORT_STATUSES',
    'FAILED_IMPORT_STATUSES',
    'HISTORY_RETAINED_IMPORT_STATUSES',
    'ImportReviewFilter',
    'ImportOverviewStatusFilter',
    'ImportOverviewTypeFilter',
    'RETRYABLE_APPLY_STATUSES',
    'StagedImportUpload',
    'TERMINAL_IMPORT_STATUSES',
    'UniversitySetupImportFileError',
    'UniversitySetupImportRowRecord',
    'UniversitySetupImportSessionService',
    'import_staging_dir',
    'stage_import_upload',
]
