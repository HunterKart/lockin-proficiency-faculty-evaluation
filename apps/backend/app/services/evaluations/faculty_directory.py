from __future__ import annotations

from dataclasses import dataclass
from math import ceil

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.models.department import Department
from app.models.evaluations_analysis import (
    AnalysisScopeLevel,
    AnalysisScopeSourceKind,
    EvaluationAnalysisScope,
    EvaluationAnalysisScopeSource,
)
from app.models.role import RoleName
from app.models.university import University
from app.models.user import User
from app.schemas.evaluations.analysis_results import (
    AnalysisDepartmentOption,
    AnalysisResultEvaluatorSource,
    AnalysisResultPeriodMetadata,
    AnalysisResultPeriodRecordMetadata,
    AnalysisSubjectOption,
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
    FacultyDirectoryScopeOption,
    FacultyDirectorySemesterOption,
)
from app.services.evaluations.analysis_results import (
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
class _FacultyScopeRow:
    faculty_user_id: int
    faculty_school_id: str
    full_name: str
    department_id: int | None
    department_name: str | None
    period: AnalysisResultPeriodRecordMetadata
    academic_year_id: int | None
    semester_id: int | None
    latest_score: float | None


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
        rows = await self._faculty_scope_rows(user=user, role_name=role_name)
        latest_rows_by_faculty: dict[int, _FacultyScopeRow] = {}
        for row in rows:
            current = latest_rows_by_faculty.get(row.faculty_user_id)
            if current is None or self._faculty_scope_sort_key(row) > self._faculty_scope_sort_key(
                current
            ):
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
                    scope_id=row.period.scope_id,
                    scope_level=row.period.scope_level,
                    scope_label=row.period.scope_label,
                    period_id=row.period.period_id,
                    academic_year_id=row.academic_year_id,
                    semester_id=row.semester_id,
                    academic_year_label=row.period.school_year_label or '',
                    semester_label=row.period.semester,
                    assessment_period=row.period.assessment_period,
                    assessment_period_label=row.period.assessment_period_label,
                    details_available=row.period.details_available,
                    details_unavailable_reason=row.period.details_unavailable_reason,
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
        scope_id: int | None,
        academic_year_id: int | None,
        semester_id: int | None,
        period_id: int | None,
        evaluation_source: AnalysisResultEvaluatorSource,
        subject_id: int | None,
    ) -> FacultyDirectoryDetailResponse:
        rows = await self._faculty_scope_rows(user=user, role_name=role_name)
        faculty_rows = [row for row in rows if row.faculty_user_id == faculty_user_id]
        if not faculty_rows:
            raise FacultyDirectoryAccessError(
                code='FACULTY_DIRECTORY_NOT_FOUND',
                message='The selected faculty member is not available in your faculty directory.',
                status_code=404,
            )

        selected_row = self._select_faculty_scope_row(
            rows=faculty_rows,
            scope_id=scope_id,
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

        if selected_row.period.scope_id is not None:
            report = await self.get_faculty_template_detail(
                user=faculty_user,
                period_id=None,
                scope_id=selected_row.period.scope_id,
                evaluator_source=evaluation_source,
                subject_id=subject_id,
            )
        else:
            report = await self.get_faculty_template_detail(
                user=faculty_user,
                period_id=selected_row.period.period_id,
                scope_id=None,
                evaluator_source=evaluation_source,
                subject_id=subject_id,
            )

        university_name = await self.session.scalar(
            select(University.name).where(University.id == user.university_id)
        )
        filter_options = self._build_filter_options(
            rows=faculty_rows,
            subjects=report.subject_options,
        )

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
                scope_id=selected_row.period.scope_id,
                scope_level=selected_row.period.scope_level,
                academic_year_id=selected_row.academic_year_id,
                semester_id=selected_row.semester_id,
                period_id=selected_row.period.period_id,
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
            scope_id=payload.scope_id,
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
            scope_id=detail.report.period.scope_id or detail.report.period.period_id,
            scope_level=detail.report.period.scope_level
            or ('period' if detail.report.period.period_id is not None else None),
            scope_label=detail.report.period.scope_label or detail.report.period.period_label,
            academic_year=self._to_report_center_academic_year(
                detail.report.period.school_year_label
            ),
            semester=self._to_report_center_semester_from_period(detail.report.period),
            period=self._to_report_center_period_from_period(detail.report.period),
            evaluation_source=self._to_report_center_evaluation_source(payload.evaluation_source),
            subject=self._to_report_center_subject(
                detail.report.selected_subject_id,
                detail.report.subject_options,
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
            scope_id=payload.scope_id,
            scope_level=payload.scope_level,
            scope_label=payload.scope_label,
            academic_year=payload.academic_year,
            semester=payload.semester,
            period=payload.period,
            evaluation_source=payload.evaluation_source,
            subject=payload.subject,
            department_name=payload.department_name,
            faculty_id=payload.faculty_school_id,
            faculty_name=payload.faculty_name,
        )

    async def _faculty_scope_rows(
        self,
        *,
        user: User,
        role_name: RoleName,
    ) -> list[_FacultyScopeRow]:
        if role_name is RoleName.DEPARTMENT_HEAD:
            if user.department_id is None:
                raise FacultyDirectoryAccessError(
                    code='FACULTY_DIRECTORY_SCOPE_UNAVAILABLE',
                    message='Your account is not assigned to a department faculty-directory scope.',
                    status_code=409,
                )
        visible_runs = await self._list_visible_runs_for_university(
            university_id=user.university_id
        )
        live_entries = []
        faculty_ids: set[int] = set()
        for resolved in visible_runs:
            if resolved.run is None:
                continue
            aggregation = await self._aggregate_for_source(
                run=resolved.run,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            live_entries.append((resolved, aggregation))
            faculty_ids.update(
                int(result.faculty_id)
                for result in aggregation.faculty_composite_results
                if result.overall_score is not None
            )

        rollup_entries = []
        for scope_ref in await self._readable_rollup_scope_refs(university_id=user.university_id):
            bundle = await self._build_rollup_scope_bundle(
                university_id=user.university_id,
                scope_ref=scope_ref,
                evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
            )
            rollup_entries.append(bundle)
            faculty_ids.update(
                int(metric.linked_faculty_id)
                for metric in bundle.faculty_metrics.values()
                if metric.linked_faculty_id is not None and metric.overall_score is not None
            )

        user_map = await self._faculty_directory_user_map(list(faculty_ids))
        rows: list[_FacultyScopeRow] = []

        for resolved, aggregation in live_entries:
            period_metadata = self._build_record_period_metadata(resolved=resolved)
            if period_metadata.scope_id is None and resolved.period is not None:
                period_scope_id = await self._period_scope_id(period_id=int(resolved.period.id))
                period_metadata = period_metadata.model_copy(
                    update={
                        'scope_id': period_scope_id,
                        'scope_level': 'period' if period_scope_id is not None else None,
                        'scope_label': (
                            period_metadata.period_label if period_scope_id is not None else None
                        ),
                    }
                )
            academic_year_id = (
                int(resolved.period.term.school_year_id)
                if resolved.period is not None and resolved.period.term is not None
                else None
            )
            semester_id = (
                int(resolved.period.term.id)
                if resolved.period is not None and resolved.period.term is not None
                else None
            )
            for result in aggregation.faculty_composite_results:
                if result.overall_score is None:
                    continue
                faculty_meta = user_map.get(int(result.faculty_id))
                if faculty_meta is None:
                    continue
                if role_name is RoleName.DEPARTMENT_HEAD and faculty_meta['department_id'] != int(
                    user.department_id
                ):
                    continue
                rows.append(
                    _FacultyScopeRow(
                        faculty_user_id=int(result.faculty_id),
                        faculty_school_id=str(faculty_meta['faculty_school_id']),
                        full_name=str(faculty_meta['full_name']),
                        department_id=faculty_meta['department_id'],
                        department_name=faculty_meta['department_name'],
                        period=period_metadata,
                        academic_year_id=academic_year_id,
                        semester_id=semester_id,
                        latest_score=self._as_float(result.overall_score),
                    )
                )

        for bundle in rollup_entries:
            period_metadata = AnalysisResultPeriodRecordMetadata(
                **bundle.records_period.model_dump(),
                assessment_period_label=bundle.records_period.assessment_period,
            )
            for metric in bundle.faculty_metrics.values():
                if metric.overall_score is None or metric.linked_faculty_id is None:
                    continue
                faculty_meta = user_map.get(int(metric.linked_faculty_id))
                if faculty_meta is None:
                    continue
                if role_name is RoleName.DEPARTMENT_HEAD and faculty_meta['department_id'] != int(
                    user.department_id
                ):
                    continue
                rows.append(
                    _FacultyScopeRow(
                        faculty_user_id=int(metric.linked_faculty_id),
                        faculty_school_id=str(faculty_meta['faculty_school_id']),
                        full_name=str(faculty_meta['full_name']),
                        department_id=faculty_meta['department_id'],
                        department_name=faculty_meta['department_name'],
                        period=period_metadata,
                        academic_year_id=None,
                        semester_id=None,
                        latest_score=metric.overall_score,
                    )
                )

        rows.sort(key=self._faculty_scope_sort_key, reverse=True)
        return rows

    async def _period_scope_id(self, *, period_id: int) -> int | None:
        scope_id = await self.session.scalar(
            select(EvaluationAnalysisScopeSource.scope_id)
            .join(
                EvaluationAnalysisScope,
                EvaluationAnalysisScope.id == EvaluationAnalysisScopeSource.scope_id,
            )
            .where(
                EvaluationAnalysisScopeSource.period_id == period_id,
                EvaluationAnalysisScopeSource.source_kind == AnalysisScopeSourceKind.LIVE_PERIOD,
                EvaluationAnalysisScope.scope_level == AnalysisScopeLevel.PERIOD,
            )
        )
        return int(scope_id) if scope_id is not None else None

    async def _faculty_directory_user_map(
        self,
        faculty_ids: list[int],
    ) -> dict[int, dict[str, object]]:
        if not faculty_ids:
            return {}
        rows = (
            await self.session.execute(
                select(
                    User.id,
                    User.school_id,
                    User.first_name,
                    User.last_name,
                    User.department_id,
                    Department.name,
                )
                .outerjoin(Department, Department.id == User.department_id)
                .where(User.id.in_(faculty_ids))
            )
        ).all()
        return {
            int(user_id): {
                'faculty_school_id': school_id,
                'full_name': f'{first_name} {last_name}'.strip(),
                'department_id': int(department_id) if department_id is not None else None,
                'department_name': department_name,
            }
            for user_id, school_id, first_name, last_name, department_id, department_name in rows
        }

    def _faculty_scope_sort_key(self, row: _FacultyScopeRow) -> tuple[int, int, int, int]:
        return self._record_sort_key(row.period)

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
        rows: list[_FacultyScopeRow],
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

    def _select_faculty_scope_row(
        self,
        *,
        rows: list[_FacultyScopeRow],
        scope_id: int | None,
        academic_year_id: int | None,
        semester_id: int | None,
        period_id: int | None,
    ) -> _FacultyScopeRow | None:
        if scope_id is not None:
            for row in rows:
                if row.period.scope_id == scope_id:
                    return row
        if period_id is not None:
            for row in rows:
                if row.period.period_id == period_id:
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
        rows: list[_FacultyScopeRow],
        subjects: list[AnalysisSubjectOption],
    ) -> FacultyDirectoryFilterOptions:
        scopes: list[FacultyDirectoryScopeOption] = []
        seen_scope_ids: set[int] = set()
        academic_years: list[FacultyDirectoryAcademicYearOption] = []
        seen_years: set[tuple[int | None, str]] = set()
        semesters: list[FacultyDirectorySemesterOption] = []
        seen_semesters: set[tuple[int | None, str, str]] = set()
        periods: list[FacultyDirectoryPeriodOption] = []
        seen_periods: set[int] = set()
        for row in rows:
            if row.period.scope_id is not None and row.period.scope_id not in seen_scope_ids:
                scopes.append(
                    FacultyDirectoryScopeOption(
                        scope_id=row.period.scope_id,
                        scope_level=row.period.scope_level,
                        scope_label=row.period.scope_label,
                        period_id=row.period.period_id,
                        run_id=row.period.run_id,
                        period_label=row.period.period_label,
                        school_year_label=row.period.school_year_label,
                        semester=row.period.semester,
                        assessment_period=row.period.assessment_period,
                        assessment_period_label=row.period.assessment_period_label,
                        run_status=row.period.run_status,
                        details_available=row.period.details_available,
                        details_unavailable_reason=row.period.details_unavailable_reason,
                        academic_year_id=row.academic_year_id,
                        semester_id=row.semester_id,
                    )
                )
                seen_scope_ids.add(int(row.period.scope_id))
            year_key = (row.academic_year_id, row.period.school_year_label or '')
            if year_key not in seen_years:
                academic_years.append(
                    FacultyDirectoryAcademicYearOption(
                        id=row.academic_year_id,
                        scope_id=(
                            row.period.scope_id
                            if row.period.scope_level == 'academic_year'
                            else None
                        ),
                        label=row.period.school_year_label or '',
                    )
                )
                seen_years.add(year_key)
            semester_key = (
                row.semester_id,
                row.period.school_year_label or '',
                row.period.semester or '',
            )
            if row.period.semester and semester_key not in seen_semesters:
                semesters.append(
                    FacultyDirectorySemesterOption(
                        id=row.semester_id,
                        scope_id=(
                            row.period.scope_id if row.period.scope_level == 'semester' else None
                        ),
                        academic_year_id=row.academic_year_id,
                        label=row.period.semester,
                    )
                )
                seen_semesters.add(semester_key)
            if row.period.period_id is not None and row.period.period_id not in seen_periods:
                periods.append(
                    FacultyDirectoryPeriodOption(
                        period_id=row.period.period_id,
                        scope_id=row.period.scope_id,
                        academic_year_id=row.academic_year_id,
                        semester_id=row.semester_id,
                        academic_year_label=row.period.school_year_label or '',
                        semester_label=row.period.semester,
                        assessment_period=row.period.assessment_period,
                        assessment_period_label=row.period.assessment_period_label,
                    )
                )
                seen_periods.add(int(row.period.period_id))
        return FacultyDirectoryFilterOptions(
            scopes=scopes,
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

    def _to_report_center_semester_from_period(
        self,
        period: AnalysisResultPeriodMetadata,
    ) -> str:
        if period.scope_level == 'academic_year':
            return 'all-semester'
        return self._to_report_center_semester(period.semester)

    def _to_report_center_period_from_period(
        self,
        period: AnalysisResultPeriodMetadata,
    ) -> str:
        if period.scope_level != 'period':
            return 'all-period'
        return self._to_report_center_period(period.assessment_period)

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
