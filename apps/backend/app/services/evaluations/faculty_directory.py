from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from math import ceil

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.models.academic import SchoolTerm, SchoolYear
from app.models.department import Department
from app.models.evaluations import EvaluationPeriod
from app.models.evaluations_analysis import (
    EvaluationAnalysisRun,
    EvaluationFacultyResult,
)
from app.models.role import RoleName
from app.models.university import University
from app.models.user import User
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
    period_id: int
    academic_year_id: int
    academic_year_label: str
    semester_id: int
    semester_label: str
    assessment_period: str
    latest_score: float | None
    run_triggered_at: datetime
    run_id: int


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
        rows = await self._faculty_period_rows(user=user, role_name=role_name)
        latest_rows_by_faculty: dict[int, _FacultyPeriodRow] = {}
        for row in rows:
            current = latest_rows_by_faculty.get(row.faculty_user_id)
            if current is None or self._faculty_period_sort_key(
                row
            ) > self._faculty_period_sort_key(current):
                latest_rows_by_faculty[row.faculty_user_id] = row

        latest_rows = list(latest_rows_by_faculty.values())
        available_departments = self._available_departments(rows=latest_rows)
        filtered_rows = [
            row
            for row in latest_rows
            if department_id is None or row.department_id == department_id
        ]
        items = [
            FacultyDirectoryListItem(
                faculty_user_id=row.faculty_user_id,
                faculty_id=row.faculty_school_id,
                full_name=row.full_name,
                department=row.department_name,
                latest_evaluation_score=row.latest_score,
                latest_evaluation_period=FacultyDirectoryListPeriod(
                    period_id=row.period_id,
                    academic_year_id=row.academic_year_id,
                    semester_id=row.semester_id,
                    academic_year_label=row.academic_year_label,
                    semester_label=row.semester_label,
                    assessment_period=row.assessment_period,
                    assessment_period_label=row.assessment_period.title(),
                ),
            )
            for row in filtered_rows
        ]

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
        academic_year_id: int | None,
        semester_id: int | None,
        period_id: int | None,
        evaluation_source: AnalysisResultEvaluatorSource,
        subject_id: int | None,
    ) -> FacultyDirectoryDetailResponse:
        rows = await self._faculty_period_rows(user=user, role_name=role_name)
        faculty_rows = [row for row in rows if row.faculty_user_id == faculty_user_id]
        if not faculty_rows:
            raise FacultyDirectoryAccessError(
                code='FACULTY_DIRECTORY_NOT_FOUND',
                message='The selected faculty member is not available in your faculty directory.',
                status_code=404,
            )

        selected_row = self._select_faculty_period_row(
            rows=faculty_rows,
            academic_year_id=academic_year_id,
            semester_id=semester_id,
            period_id=period_id,
        )
        if selected_row is None:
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
            faculty_name=selected_row.full_name,
            department_id=selected_row.department_id,
            department_name=selected_row.department_name,
        )
        subject_options = await self._subject_options_for_faculty_period(
            resolved=await self._resolve_run_for_university(
                university_id=user.university_id,
                timeframe_id=selected_row.timeframe_id,
            ),
            faculty_id=faculty_user_id,
        )
        valid_subject_ids = {option.subject_id for option in subject_options}
        resolved_subject_id = subject_id if subject_id in valid_subject_ids else None
        if evaluation_source is AnalysisResultEvaluatorSource.DEPARTMENT_HEAD:
            resolved_subject_id = None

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
        filter_options = self._build_filter_options(rows=faculty_rows, subjects=subject_options)

        return FacultyDirectoryDetailResponse(
            faculty_info=FacultyDirectoryFacultyInfo(
                faculty_user_id=faculty_user_id,
                faculty_id=selected_row.faculty_school_id,
                full_name=selected_row.full_name,
                department_name=selected_row.department_name,
                university_name=university_name,
            ),
            filter_options=filter_options,
            default_values=FacultyDirectoryDefaultValues(
                academic_year_id=selected_row.academic_year_id,
                semester_id=selected_row.semester_id,
                period_id=selected_row.period_id,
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
        detail = await self.get_faculty_directory_detail(
            user=user,
            role_name=role_name,
            faculty_user_id=faculty_user_id,
            academic_year_id=payload.academic_year_id,
            semester_id=payload.semester_id,
            period_id=payload.period_id,
            evaluation_source=payload.evaluation_source,
            subject_id=payload.subject_id,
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
            evaluation_source=self._to_report_center_evaluation_source(payload.evaluation_source),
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
        stmt = (
            select(
                EvaluationFacultyResult.faculty_id,
                User.school_id,
                User.first_name,
                User.last_name,
                User.department_id,
                Department.name,
                EvaluationPeriod.id,
                SchoolYear.id,
                SchoolYear.year_start,
                SchoolYear.year_end,
                SchoolTerm.id,
                SchoolTerm.semester,
                EvaluationPeriod.assessment_period,
                EvaluationFacultyResult.overall_score,
                EvaluationAnalysisRun.triggered_at,
                EvaluationAnalysisRun.id,
                EvaluationAnalysisRun.timeframe_id,
            )
            .join(
                EvaluationAnalysisRun,
                EvaluationAnalysisRun.id == EvaluationFacultyResult.run_id,
            )
            .join(
                EvaluationPeriod,
                EvaluationPeriod.id == EvaluationFacultyResult.period_id,
            )
            .join(SchoolTerm, SchoolTerm.id == EvaluationPeriod.term_id)
            .join(SchoolYear, SchoolYear.id == SchoolTerm.school_year_id)
            .join(User, User.id == EvaluationFacultyResult.faculty_id)
            .outerjoin(Department, Department.id == User.department_id)
            .where(
                User.university_id == user.university_id,
                EvaluationPeriod.university_id == user.university_id,
                EvaluationAnalysisRun.status.in_(_VISIBLE_RUN_STATUSES),
                EvaluationFacultyResult.overall_score.is_not(None),
            )
        )
        if role_name is RoleName.DEPARTMENT_HEAD:
            if user.department_id is None:
                raise FacultyDirectoryAccessError(
                    code='FACULTY_DIRECTORY_SCOPE_UNAVAILABLE',
                    message='Your account is not assigned to a department faculty-directory scope.',
                    status_code=409,
                )
            stmt = stmt.where(User.department_id == user.department_id)

        rows = (await self.session.execute(stmt)).all()
        materialized_rows = [
            _FacultyPeriodRow(
                faculty_user_id=int(faculty_user_id),
                faculty_school_id=school_id,
                full_name=f'{first_name} {last_name}'.strip(),
                department_id=int(department_id) if department_id is not None else None,
                department_name=department_name,
                timeframe_id=int(timeframe_id),
                period_id=int(period_id),
                academic_year_id=int(academic_year_id),
                academic_year_label=f'{int(year_start)} - {int(year_end)}',
                semester_id=int(semester_id),
                semester_label=semester_label,
                assessment_period=assessment_period,
                latest_score=float(latest_score) if latest_score is not None else None,
                run_triggered_at=triggered_at,
                run_id=int(run_id),
            )
            for (
                faculty_user_id,
                school_id,
                first_name,
                last_name,
                department_id,
                department_name,
                period_id,
                academic_year_id,
                year_start,
                year_end,
                semester_id,
                semester_label,
                assessment_period,
                latest_score,
                triggered_at,
                run_id,
                timeframe_id,
            ) in rows
        ]
        materialized_rows.sort(key=self._faculty_period_sort_key, reverse=True)
        return materialized_rows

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
        rows: list[_FacultyPeriodRow],
    ) -> list[AnalysisDepartmentOption]:
        departments: dict[int, str] = {}
        for row in rows:
            if row.department_id is None or not row.department_name:
                continue
            departments[row.department_id] = row.department_name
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
        academic_year_id: int | None,
        semester_id: int | None,
        period_id: int | None,
    ) -> _FacultyPeriodRow | None:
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
    ) -> FacultyDirectoryFilterOptions:
        academic_years: list[FacultyDirectoryAcademicYearOption] = []
        seen_years: set[int] = set()
        semesters: list[FacultyDirectorySemesterOption] = []
        seen_semesters: set[int] = set()
        periods: list[FacultyDirectoryPeriodOption] = []
        seen_periods: set[int] = set()
        for row in rows:
            if row.academic_year_id not in seen_years:
                academic_years.append(
                    FacultyDirectoryAcademicYearOption(
                        id=row.academic_year_id,
                        label=row.academic_year_label,
                    )
                )
                seen_years.add(row.academic_year_id)
            if row.semester_id not in seen_semesters:
                semesters.append(
                    FacultyDirectorySemesterOption(
                        id=row.semester_id,
                        academic_year_id=row.academic_year_id,
                        label=row.semester_label,
                    )
                )
                seen_semesters.add(row.semester_id)
            if row.period_id not in seen_periods:
                periods.append(
                    FacultyDirectoryPeriodOption(
                        period_id=row.period_id,
                        academic_year_id=row.academic_year_id,
                        semester_id=row.semester_id,
                        academic_year_label=row.academic_year_label,
                        semester_label=row.semester_label,
                        assessment_period=row.assessment_period,
                        assessment_period_label=row.assessment_period.title(),
                    )
                )
                seen_periods.add(row.period_id)
        return FacultyDirectoryFilterOptions(
            academic_years=academic_years,
            semesters=semesters,
            periods=periods,
            evaluation_sources=[
                AnalysisResultEvaluatorSource.COMBINED,
                AnalysisResultEvaluatorSource.STUDENT,
                AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
            ],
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
