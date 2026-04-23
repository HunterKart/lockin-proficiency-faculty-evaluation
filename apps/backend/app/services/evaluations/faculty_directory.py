from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from math import ceil

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.models.department import Department
from app.models.evaluations_analysis import (
    EvaluationAnalysisRun,
    EvaluationFacultyResult,
)
from app.models.role import Role, RoleName
from app.models.university import University
from app.models.user import User
from app.models.user_role import UserRole
from app.schemas.evaluations.analysis_results import (
    AnalysisDepartmentOption,
    AnalysisResultEvaluatorSource,
    AnalysisSubjectOption,
    FacultyScopeMetadata,
)
from app.schemas.evaluations.faculty_directory import (
    FacultyDirectoryAcademicYearOption,
    FacultyDirectoryDefaultValues,
    FacultyDirectoryDetailResponse,
    FacultyDirectoryFacultyInfo,
    FacultyDirectoryFilterOptions,
    FacultyDirectoryGenerateReportContextRequest,
    FacultyDirectoryGenerateReportContextResponse,
    FacultyDirectoryListItem,
    FacultyDirectoryListPagination,
    FacultyDirectoryListPeriod,
    FacultyDirectoryListResponse,
    FacultyDirectoryPeriodOption,
    FacultyDirectoryRatingLegendItem,
    FacultyDirectoryResolvedReportContext,
    FacultyDirectorySemesterOption,
)
from app.services.evaluations.analysis_results import (
    _VISIBLE_RUN_STATUSES,
    EvaluationAnalysisResultsService,
)
from app.services.evaluations.faculty_directory_tokens import (
    InvalidFacultyDirectoryReportContextToken,
    create_faculty_directory_report_context_token,
    decode_faculty_directory_report_context_token,
)

RESULTS_RATING_SCALE_LEGEND = [
    FacultyDirectoryRatingLegendItem(label='Excellent', range='4.20 - 5.00'),
    FacultyDirectoryRatingLegendItem(label='Very Satisfactory', range='3.40 - 4.19'),
    FacultyDirectoryRatingLegendItem(label='Satisfactory', range='2.60 - 3.39'),
    FacultyDirectoryRatingLegendItem(label='Not Bad', range='1.80 - 2.59'),
    FacultyDirectoryRatingLegendItem(label='Need Improvement', range='1.00 - 1.79'),
]


@dataclass(slots=True)
class _FacultyPeriodRow:
    faculty_user_id: int
    faculty_school_id: str
    full_name: str
    department_id: int | None
    department_name: str | None
    timeframe_id: int
    period_id: int | None
    academic_year_id: int | None
    academic_year_label: str
    semester_id: int | None
    semester_label: str
    assessment_period: str
    latest_score: float | None
    run_triggered_at: datetime
    run_id: int


@dataclass(slots=True)
class _ScopedFacultyUser:
    faculty_user_id: int
    faculty_school_id: str
    full_name: str
    department_id: int | None
    department_name: str | None


class FacultyDirectoryAccessError(Exception):
    def __init__(self, *, code: str, message: str, status_code: int) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


class FacultyDirectoryService(EvaluationAnalysisResultsService):
    def __init__(self, *, session: AsyncSession, settings: Settings) -> None:
        super().__init__(session=session, settings=settings)

    async def list_faculty_directory(
        self,
        *,
        user: User,
        role_name: RoleName,
        search: str | None,
        department_id: int | None,
        page: int,
        page_size: int,
    ) -> FacultyDirectoryListResponse:
        scoped_users = await self._scoped_faculty_directory_users(user=user, role_name=role_name)
        rows = await self._faculty_period_rows(user=user, role_name=role_name)
        latest_rows_by_faculty: dict[int, _FacultyPeriodRow] = {}
        for row in rows:
            current = latest_rows_by_faculty.get(row.faculty_user_id)
            if current is None or self._faculty_period_sort_key(
                row
            ) > self._faculty_period_sort_key(current):
                latest_rows_by_faculty[row.faculty_user_id] = row

        items = [
            FacultyDirectoryListItem(
                faculty_user_id=scoped_user.faculty_user_id,
                faculty_id=scoped_user.faculty_school_id,
                full_name=scoped_user.full_name,
                department=scoped_user.department_name,
                latest_evaluation_score=(
                    latest_rows_by_faculty.get(scoped_user.faculty_user_id).latest_score
                    if latest_rows_by_faculty.get(scoped_user.faculty_user_id) is not None
                    else None
                ),
                latest_evaluation_period=(
                    FacultyDirectoryListPeriod(
                        timeframe_id=latest_row.timeframe_id,
                        period_id=latest_row.period_id,
                        academic_year_id=latest_row.academic_year_id,
                        semester_id=latest_row.semester_id,
                        academic_year_label=latest_row.academic_year_label,
                        semester_label=latest_row.semester_label,
                        assessment_period=latest_row.assessment_period,
                        assessment_period_label=latest_row.assessment_period.title(),
                    )
                    if (latest_row := latest_rows_by_faculty.get(scoped_user.faculty_user_id))
                    is not None
                    else None
                ),
            )
            for scoped_user in scoped_users
            if department_id is None or scoped_user.department_id == department_id
        ]
        available_departments = self._available_departments(users=scoped_users)

        filtered_items = self._apply_search(items=items, search=search)
        filtered_items.sort(
            key=lambda item: (
                item.latest_evaluation_period is None,
                -self._sort_value_from_period(item.latest_evaluation_period),
                item.full_name.lower(),
            )
        )

        total_items = len(filtered_items)
        total_pages = 0 if total_items == 0 else ceil(total_items / page_size)
        current_page = 1 if total_pages == 0 else min(max(page, 1), total_pages)
        start_index = (current_page - 1) * page_size
        paginated_items = filtered_items[start_index : start_index + page_size]

        return FacultyDirectoryListResponse(
            items=paginated_items,
            available_departments=available_departments,
            pagination=FacultyDirectoryListPagination(
                page=current_page,
                page_size=page_size,
                total_items=total_items,
                total_pages=total_pages,
            ),
        )

    async def get_faculty_directory_detail(
        self,
        *,
        user: User,
        role_name: RoleName,
        faculty_user_id: int,
        timeframe_id: int | None,
        academic_year_id: int | None,
        semester_id: int | None,
        period_id: int | None,
        evaluation_source: AnalysisResultEvaluatorSource,
        subject_id: int | None,
    ) -> FacultyDirectoryDetailResponse:
        scoped_users = await self._scoped_faculty_directory_users(user=user, role_name=role_name)
        scoped_user = next(
            (item for item in scoped_users if item.faculty_user_id == faculty_user_id),
            None,
        )
        if scoped_user is None:
            raise FacultyDirectoryAccessError(
                code='FACULTY_DIRECTORY_NOT_FOUND',
                message='The selected faculty member is not available in your faculty directory.',
                status_code=404,
            )
        rows = await self._faculty_period_rows(user=user, role_name=role_name)
        faculty_rows = [row for row in rows if row.faculty_user_id == faculty_user_id]
        selected_row = self._select_faculty_period_row(
            rows=faculty_rows,
            timeframe_id=timeframe_id,
            academic_year_id=academic_year_id,
            semester_id=semester_id,
            period_id=period_id,
        )
        if selected_row is None and faculty_rows:
            selected_row = faculty_rows[0]

        faculty_user = await self.session.get(User, faculty_user_id)
        if faculty_user is None:
            raise FacultyDirectoryAccessError(
                code='FACULTY_DIRECTORY_NOT_FOUND',
                message='The selected faculty member is not available in your faculty directory.',
                status_code=404,
            )

        faculty_scope = FacultyScopeMetadata(
            faculty_id=faculty_user.id,
            faculty_name=scoped_user.full_name,
            department_id=scoped_user.department_id,
            department_name=scoped_user.department_name,
        )
        if selected_row is None:
            subject_options: list[AnalysisSubjectOption] = []
            report = await self._build_template_detail_for_faculty_scope(
                scope=faculty_scope,
                university_id=user.university_id,
                timeframe_id=None,
                faculty_id=faculty_user_id,
                evaluator_source=evaluation_source,
                subject_id=None,
            )
            selected_evaluator_sources: list[AnalysisResultEvaluatorSource] = []
        else:
            resolved = await self._resolve_run_for_university(
                university_id=user.university_id,
                timeframe_id=selected_row.timeframe_id,
            )
            subject_options = await self._subject_options_for_faculty_period(
                resolved=resolved,
                faculty_id=faculty_user_id,
            )
            valid_subject_ids = {option.subject_id for option in subject_options}
            resolved_subject_id = subject_id if subject_id in valid_subject_ids else None
            if evaluation_source is AnalysisResultEvaluatorSource.DEPARTMENT_HEAD:
                resolved_subject_id = None
            selected_evaluator_sources = await self._available_evaluator_sources_for_selection(
                selection=await self._resolve_selection_for_university(
                    university_id=user.university_id,
                    timeframe_id=selected_row.timeframe_id,
                ),
                faculty_ids=[faculty_user_id],
                subject_id=resolved_subject_id,
            )
            report = await self._build_template_detail_for_faculty_scope(
                scope=faculty_scope,
                university_id=user.university_id,
                timeframe_id=selected_row.timeframe_id,
                faculty_id=faculty_user_id,
                evaluator_source=evaluation_source,
                subject_id=resolved_subject_id,
            )

        university_name = await self.session.scalar(
            select(University.name).where(University.id == user.university_id)
        )
        filter_options = self._build_filter_options(
            rows=faculty_rows,
            subjects=subject_options,
            evaluation_sources=selected_evaluator_sources,
        )

        return FacultyDirectoryDetailResponse(
            faculty_info=FacultyDirectoryFacultyInfo(
                faculty_user_id=faculty_user_id,
                faculty_id=scoped_user.faculty_school_id,
                full_name=scoped_user.full_name,
                department_name=scoped_user.department_name,
                university_name=university_name,
            ),
            filter_options=filter_options,
            default_values=FacultyDirectoryDefaultValues(
                timeframe_id=selected_row.timeframe_id if selected_row is not None else None,
                academic_year_id=selected_row.academic_year_id
                if selected_row is not None
                else None,
                semester_id=selected_row.semester_id if selected_row is not None else None,
                period_id=selected_row.period_id if selected_row is not None else None,
                evaluation_source=evaluation_source,
                subject_id=report.selected_subject_id,
            ),
            respondent_count=report.summary.respondents_count,
            rating_legend=RESULTS_RATING_SCALE_LEGEND,
            report=report,
        )

    async def create_generate_report_context(
        self,
        *,
        user: User,
        role_name: RoleName,
        faculty_user_id: int,
        payload: FacultyDirectoryGenerateReportContextRequest,
    ) -> FacultyDirectoryGenerateReportContextResponse:
        evaluation_source = AnalysisResultEvaluatorSource(payload.evaluation_source)
        detail = await self.get_faculty_directory_detail(
            user=user,
            role_name=role_name,
            faculty_user_id=faculty_user_id,
            timeframe_id=payload.timeframe_id,
            academic_year_id=payload.academic_year_id,
            semester_id=payload.semester_id,
            period_id=payload.period_id,
            evaluation_source=evaluation_source,
            subject_id=payload.subject_id,
        )
        if detail.report.empty_state.is_empty:
            raise FacultyDirectoryAccessError(
                code='FACULTY_DIRECTORY_REPORT_UNAVAILABLE',
                message=(
                    'No template-based report is available for the selected faculty filters yet.'
                ),
                status_code=409,
            )
        token, _ = create_faculty_directory_report_context_token(
            requesting_user_id=user.id,
            university_id=user.university_id,
            faculty_user_id=detail.faculty_info.faculty_user_id,
            faculty_school_id=detail.faculty_info.faculty_id,
            faculty_name=detail.faculty_info.full_name,
            department_name=detail.faculty_info.department_name,
            academic_year=self._to_report_center_academic_year(
                detail.report.period.school_year_label
            ),
            semester=self._to_report_center_semester(detail.report.period.semester),
            period=self._to_report_center_period(detail.report.period.assessment_period),
            evaluation_source=self._to_report_center_evaluation_source(evaluation_source),
            subject=self._to_report_center_subject(
                detail.report.selected_subject_id, detail.filter_options.subjects
            ),
        )
        return FacultyDirectoryGenerateReportContextResponse(
            report_context_token=token,
            redirect_url_to_reports_center_step_3=f'?view=reports_center&report_context_token={token}',
        )

    async def resolve_report_context(
        self,
        *,
        user: User,
        token: str,
    ) -> FacultyDirectoryResolvedReportContext:
        try:
            payload = decode_faculty_directory_report_context_token(token)
        except InvalidFacultyDirectoryReportContextToken as exc:
            raise FacultyDirectoryAccessError(
                code='INVALID_REPORT_CONTEXT_TOKEN',
                message='The faculty-directory report context is invalid or expired.',
                status_code=404,
            ) from exc

        if payload.requesting_user_id != user.id or payload.university_id != user.university_id:
            raise FacultyDirectoryAccessError(
                code='FORBIDDEN',
                message='You are not allowed to use this faculty-directory report context.',
                status_code=403,
            )

        return FacultyDirectoryResolvedReportContext(
            academic_year=payload.academic_year,
            semester=payload.semester,
            period=payload.period,
            evaluation_source=payload.evaluation_source,
            subject=payload.subject,
            department_name=payload.department_name,
            faculty_user_id=payload.faculty_user_id,
            faculty_id=payload.faculty_school_id,
            faculty_name=payload.faculty_name,
        )

    async def _faculty_period_rows(
        self,
        *,
        user: User,
        role_name: RoleName,
    ) -> list[_FacultyPeriodRow]:
        scoped_users = await self._scoped_faculty_directory_users(user=user, role_name=role_name)
        if not scoped_users:
            return []

        scoped_user_map = {item.faculty_user_id: item for item in scoped_users}
        visible_runs = await self._list_visible_runs_for_university(
            university_id=user.university_id
        )
        resolved_by_run_id = {
            int(resolved.run.id): resolved for resolved in visible_runs if resolved.run is not None
        }
        stmt = (
            select(
                EvaluationFacultyResult.faculty_id,
                EvaluationFacultyResult.overall_score,
                EvaluationAnalysisRun.triggered_at,
                EvaluationAnalysisRun.id,
                EvaluationAnalysisRun.timeframe_id,
                EvaluationFacultyResult.period_id,
            )
            .join(
                EvaluationAnalysisRun,
                EvaluationAnalysisRun.id == EvaluationFacultyResult.run_id,
            )
            .where(
                EvaluationFacultyResult.faculty_id.in_(sorted(scoped_user_map.keys())),
                EvaluationAnalysisRun.status.in_(_VISIBLE_RUN_STATUSES),
                EvaluationFacultyResult.overall_score.is_not(None),
            )
        )
        rows = (await self.session.execute(stmt)).all()
        synthetic_year_ids: dict[str, int] = {}
        synthetic_semester_ids: dict[tuple[str, str], int] = {}
        next_synthetic_year_id = -1
        next_synthetic_semester_id = -1
        materialized_rows: list[_FacultyPeriodRow] = []
        for faculty_user_id, latest_score, triggered_at, run_id, timeframe_id, period_id in rows:
            resolved = resolved_by_run_id.get(int(run_id))
            scoped_user = scoped_user_map.get(int(faculty_user_id))
            if resolved is None or scoped_user is None:
                continue
            if resolved.period is not None:
                academic_year_id = int(resolved.period.term.school_year_id)
                semester_id = int(resolved.period.term_id)
                academic_year_label = (
                    f'{int(resolved.period.term.school_year.year_start)}'
                    f' - {int(resolved.period.term.school_year.year_end)}'
                )
                semester_label = resolved.period.term.semester.value
                assessment_period = resolved.period.assessment_period
            else:
                _period_label, school_year_label, semester_label = self._resolved_timeframe_labels(
                    resolved
                )
                assessment_period = self._resolved_assessment_period(resolved) or ''
                year_key = school_year_label or f'timeframe:{timeframe_id}'
                if year_key not in synthetic_year_ids:
                    synthetic_year_ids[year_key] = next_synthetic_year_id
                    next_synthetic_year_id -= 1
                academic_year_id = synthetic_year_ids[year_key]

                semester_key = (year_key, semester_label or '')
                if semester_key not in synthetic_semester_ids:
                    synthetic_semester_ids[semester_key] = next_synthetic_semester_id
                    next_synthetic_semester_id -= 1
                semester_id = synthetic_semester_ids[semester_key]
                academic_year_label = school_year_label or 'Historical Evaluation'
                semester_label = semester_label or 'Historical Evaluation'
            materialized_rows.append(
                _FacultyPeriodRow(
                    faculty_user_id=int(scoped_user.faculty_user_id),
                    faculty_school_id=scoped_user.faculty_school_id,
                    full_name=scoped_user.full_name,
                    department_id=scoped_user.department_id,
                    department_name=scoped_user.department_name,
                    timeframe_id=int(timeframe_id),
                    period_id=int(period_id) if period_id is not None else None,
                    academic_year_id=academic_year_id,
                    academic_year_label=academic_year_label,
                    semester_id=semester_id,
                    semester_label=semester_label,
                    assessment_period=assessment_period,
                    latest_score=float(latest_score) if latest_score is not None else None,
                    run_triggered_at=triggered_at,
                    run_id=int(run_id),
                )
            )
        materialized_rows.sort(key=self._faculty_period_sort_key, reverse=True)
        return materialized_rows

    async def _scoped_faculty_directory_users(
        self,
        *,
        user: User,
        role_name: RoleName,
    ) -> list[_ScopedFacultyUser]:
        if role_name is RoleName.DEPARTMENT_HEAD and user.department_id is None:
            raise FacultyDirectoryAccessError(
                code='FACULTY_DIRECTORY_SCOPE_UNAVAILABLE',
                message='Your account is not assigned to a department faculty-directory scope.',
                status_code=409,
            )

        stmt = (
            select(
                User.id,
                User.school_id,
                User.first_name,
                User.last_name,
                User.department_id,
                Department.name,
            )
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .outerjoin(Department, Department.id == User.department_id)
            .where(
                User.university_id == user.university_id,
                Role.name == RoleName.FACULTY.value,
            )
            .order_by(User.last_name.asc(), User.first_name.asc(), User.id.asc())
        )
        if role_name is RoleName.DEPARTMENT_HEAD:
            stmt = stmt.where(User.department_id == user.department_id)

        rows = (await self.session.execute(stmt)).all()
        users: list[_ScopedFacultyUser] = []
        seen_user_ids: set[int] = set()
        for (
            faculty_user_id,
            school_id,
            first_name,
            last_name,
            department_id,
            department_name,
        ) in rows:
            if int(faculty_user_id) in seen_user_ids:
                continue
            seen_user_ids.add(int(faculty_user_id))
            users.append(
                _ScopedFacultyUser(
                    faculty_user_id=int(faculty_user_id),
                    faculty_school_id=school_id,
                    full_name=f'{first_name} {last_name}'.strip(),
                    department_id=int(department_id) if department_id is not None else None,
                    department_name=department_name,
                )
            )
        return users

    def _faculty_period_sort_key(
        self, row: _FacultyPeriodRow
    ) -> tuple[int, int, int, int, datetime, int]:
        year_start, year_end = self._school_year_sort_value(row.academic_year_label)
        return (
            year_start,
            year_end,
            self._semester_sort_value(row.semester_label),
            self._assessment_period_sort_value(row.assessment_period),
            row.run_triggered_at,
            row.run_id,
        )

    def _sort_value_from_period(self, period: FacultyDirectoryListPeriod | None) -> int:
        if period is None:
            return 0
        year_start, year_end = self._school_year_sort_value(period.academic_year_label)
        return (
            year_start * 1000000
            + year_end * 1000
            + self._semester_sort_value(period.semester_label) * 10
            + self._assessment_period_sort_value(period.assessment_period)
        )

    def _apply_search(
        self,
        *,
        items: list[FacultyDirectoryListItem],
        search: str | None,
    ) -> list[FacultyDirectoryListItem]:
        tokens = [token for token in (search or '').strip().lower().split() if token]
        if not tokens:
            return items
        filtered: list[FacultyDirectoryListItem] = []
        for item in items:
            haystack = ' '.join(
                fragment
                for fragment in [item.faculty_id, item.full_name, item.department or '']
                if fragment
            ).lower()
            if all(token in haystack for token in tokens):
                filtered.append(item)
        return filtered

    def _available_departments(
        self,
        *,
        users: list[_ScopedFacultyUser],
    ) -> list[AnalysisDepartmentOption]:
        departments: dict[int, str] = {}
        for user in users:
            if user.department_id is None or not user.department_name:
                continue
            departments[user.department_id] = user.department_name
        return [
            AnalysisDepartmentOption(
                department_id=department_id,
                department_name=department_name,
            )
            for department_id, department_name in sorted(
                departments.items(),
                key=lambda item: item[1].lower(),
            )
        ]

    def _select_faculty_period_row(
        self,
        *,
        rows: list[_FacultyPeriodRow],
        timeframe_id: int | None,
        academic_year_id: int | None,
        semester_id: int | None,
        period_id: int | None,
    ) -> _FacultyPeriodRow | None:
        if timeframe_id is not None:
            for row in rows:
                if row.timeframe_id == timeframe_id:
                    return row
        if period_id is not None:
            for row in rows:
                if row.period_id == period_id:
                    return row
        candidates = [
            row
            for row in rows
            if (academic_year_id is None or row.academic_year_id == academic_year_id)
            and (semester_id is None or row.semester_id == semester_id)
        ]
        if candidates:
            return candidates[0]
        return rows[0] if rows else None

    def _build_filter_options(
        self,
        *,
        rows: list[_FacultyPeriodRow],
        subjects: list[AnalysisSubjectOption],
        evaluation_sources: list[AnalysisResultEvaluatorSource],
    ) -> FacultyDirectoryFilterOptions:
        academic_years: list[FacultyDirectoryAcademicYearOption] = []
        seen_years: set[int] = set()
        semesters: list[FacultyDirectorySemesterOption] = []
        seen_semesters: set[int] = set()
        periods: list[FacultyDirectoryPeriodOption] = []
        seen_periods: set[tuple[int, int | None]] = set()
        for row in rows:
            if row.academic_year_id is not None and row.academic_year_id not in seen_years:
                academic_years.append(
                    FacultyDirectoryAcademicYearOption(
                        id=row.academic_year_id,
                        label=row.academic_year_label,
                    )
                )
                seen_years.add(row.academic_year_id)
            if row.semester_id is not None and row.semester_id not in seen_semesters:
                semesters.append(
                    FacultyDirectorySemesterOption(
                        id=row.semester_id,
                        academic_year_id=row.academic_year_id or row.semester_id,
                        label=row.semester_label,
                    )
                )
                seen_semesters.add(row.semester_id)
            period_key = (row.timeframe_id, row.period_id)
            if period_key not in seen_periods:
                periods.append(
                    FacultyDirectoryPeriodOption(
                        timeframe_id=row.timeframe_id,
                        period_id=row.period_id,
                        academic_year_id=row.academic_year_id,
                        semester_id=row.semester_id,
                        academic_year_label=row.academic_year_label,
                        semester_label=row.semester_label,
                        assessment_period=row.assessment_period,
                        assessment_period_label=row.assessment_period.title(),
                    )
                )
                seen_periods.add(period_key)
        return FacultyDirectoryFilterOptions(
            academic_years=academic_years,
            semesters=semesters,
            periods=periods,
            evaluation_sources=evaluation_sources,
            subjects=subjects,
        )

    def _to_report_center_academic_year(self, value: str | None) -> str:
        return str(value or '').replace('AY', '').replace(' ', '').strip()

    def _to_report_center_semester(self, value: str | None) -> str:
        normalized = str(value or '').strip().lower()
        if normalized in {'1st semester', 'first semester'}:
            return 'first-semester'
        if normalized in {'2nd semester', 'second semester'}:
            return 'second-semester'
        if normalized == 'summer':
            return 'summer'
        return ''

    def _to_report_center_period(self, value: str | None) -> str:
        normalized = str(value or '').strip().lower()
        if normalized == 'midterm':
            return 'midterm'
        if normalized == 'final':
            return 'final'
        return 'all-period'

    def _to_report_center_evaluation_source(
        self,
        value: AnalysisResultEvaluatorSource,
    ) -> str:
        if value is AnalysisResultEvaluatorSource.STUDENT:
            return 'students'
        if value is AnalysisResultEvaluatorSource.DEPARTMENT_HEAD:
            return 'department_head'
        return 'combined'

    def _to_report_center_subject(
        self,
        selected_subject_id: int | None,
        subjects: list[AnalysisSubjectOption],
    ) -> str | None:
        if selected_subject_id is None:
            return None
        subject = next((item for item in subjects if item.subject_id == selected_subject_id), None)
        if subject is None:
            return None
        return subject.subject_code or subject.subject_name
