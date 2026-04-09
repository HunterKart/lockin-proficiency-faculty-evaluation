from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from enum import Enum
from html import escape
from io import BytesIO
from pathlib import Path
import re

from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.styles import Alignment, Font, PatternFill
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from weasyprint import HTML

from app.core.config import Settings
from app.core.timezone import ensure_timezone, now
from app.models.academic import SchoolTerm, SubjectOffering
from app.models.department import Department
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationSubmission,
    IntendedEvaluator,
)
from app.models.role import RoleName
from app.models.user import User
from app.schemas.evaluations.analysis_results import (
    AnalysisResultEvaluatorSource,
    AnalysisSubjectOption,
    DepartmentScopeMetadata,
    FacultyScopeMetadata,
    UniversityScopeMetadata,
)
from app.schemas.evaluations.reports import (
    ReportAssessmentPeriod,
    ReportAvailableDepartmentsResponse,
    ReportAvailableSourcesResponse,
    ReportAvailableSubjectsResponse,
    ReportDepartmentOption,
    ReportEvaluationSource,
    ReportGenerateRequest,
    ReportOption,
    ReportScope,
    ReportSemester,
    ReportSubjectOption,
    ReportTimeframeMap,
    ReportType,
)
from app.services.evaluations.faculty_directory import FacultyDirectoryService


@dataclass(slots=True)
class ReportExportResult:
    filename: str
    content_type: str
    payload: bytes


@dataclass(slots=True)
class _SummaryPeriodBundle:
    period_id: int
    title: str
    academic_year_label: str
    semester_label: str
    assessment_period_label: str
    respondents_count: int
    overall_score: float | None
    numerical_score: float | None
    qualitative_score: float | None
    dominant_sentiment: str | None
    template_detail: object


@dataclass(slots=True)
class _QuestionColumn:
    key: str
    header: str


class ReportsAccessError(Exception):
    def __init__(self, *, code: str, message: str, status_code: int) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


class EvaluationReportsService(FacultyDirectoryService):
    def __init__(self, *, session, settings: Settings) -> None:
        super().__init__(session=session, settings=settings)

    def _enum_value(self, value: Enum | str | None) -> str | None:
        if value is None:
            return None
        if isinstance(value, Enum):
            return str(value.value)
        return str(value)

    def _enum_matches(self, value: Enum | str | None, expected: Enum) -> bool:
        return self._enum_value(value) == str(expected.value)

    def _effective_subject_filters(self, payload: ReportGenerateRequest) -> list[str]:
        if not self._enum_matches(payload.scope, ReportScope.SELF):
            return []
        if self._enum_matches(payload.source, ReportEvaluationSource.DEPARTMENT_HEAD):
            return []
        return [subject for subject in payload.subjects if subject.strip()]

    async def get_available_timeframes(
        self,
        *,
        user: User,
        role_name: RoleName,
        scope: ReportScope,
        faculty_user_id: int | None = None,
        department_id: int | None = None,
        all_departments: bool = False,
    ) -> ReportTimeframeMap:
        matching_runs = await self._scope_runs_with_data(
            user=user,
            role_name=role_name,
            scope=scope,
            faculty_user_id=faculty_user_id,
            department_id=department_id,
            all_departments=all_departments,
            source=None,
        )
        return self._build_timeframe_map(matching_runs)

    async def get_available_sources(
        self,
        *,
        user: User,
        role_name: RoleName,
        scope: ReportScope,
        academic_year: str,
        semester: ReportSemester | None = None,
        period: ReportAssessmentPeriod | None = None,
        faculty_user_id: int | None = None,
        department_id: int | None = None,
        all_departments: bool = False,
    ) -> ReportAvailableSourcesResponse:
        matching_runs = await self._timeframe_runs(
            university_id=user.university_id,
            academic_year=academic_year,
            semester=self._enum_value(semester),
            period=self._enum_value(period),
        )
        return ReportAvailableSourcesResponse(
            combined=await self._runs_have_scope_data(
                runs=matching_runs,
                user=user,
                role_name=role_name,
                scope=scope,
                faculty_user_id=faculty_user_id,
                department_id=department_id,
                all_departments=all_departments,
                source=None,
            ),
            students=await self._runs_have_scope_data(
                runs=matching_runs,
                user=user,
                role_name=role_name,
                scope=scope,
                faculty_user_id=faculty_user_id,
                department_id=department_id,
                all_departments=all_departments,
                source=ReportEvaluationSource.STUDENTS,
            ),
            department_head=await self._runs_have_scope_data(
                runs=matching_runs,
                user=user,
                role_name=role_name,
                scope=scope,
                faculty_user_id=faculty_user_id,
                department_id=department_id,
                all_departments=all_departments,
                source=ReportEvaluationSource.DEPARTMENT_HEAD,
            ),
        )

    async def get_available_subjects(
        self,
        *,
        user: User,
        role_name: RoleName,
        academic_year: str,
        semester: ReportSemester | None = None,
        period: ReportAssessmentPeriod | None = None,
        source: ReportEvaluationSource,
        faculty_user_id: int | None = None,
    ) -> ReportAvailableSubjectsResponse:
        if self._enum_matches(source, ReportEvaluationSource.DEPARTMENT_HEAD):
            return ReportAvailableSubjectsResponse()

        target_faculty = await self._resolve_target_faculty_user(
            user=user,
            role_name=role_name,
            faculty_user_id=faculty_user_id,
        )
        matching_runs = await self._timeframe_runs(
            university_id=user.university_id,
            academic_year=academic_year,
            semester=self._enum_value(semester),
            period=self._enum_value(period),
        )
        subject_map: dict[str, ReportSubjectOption] = {}
        for resolved in matching_runs:
            if resolved.period is None:
                continue
            if not await self._run_has_scope_data(
                resolved=resolved,
                user=user,
                role_name=role_name,
                scope=ReportScope.SELF,
                faculty_user_id=target_faculty.id,
                department_id=None,
                all_departments=False,
                source=source,
            ):
                continue
            subject_options = await self._subject_options_for_faculty_period(
                faculty_id=target_faculty.id,
                period_id=int(resolved.period.id),
            )
            for subject in subject_options:
                option = self._report_subject_option(subject)
                subject_map.setdefault(option.value, option)

        subjects = sorted(subject_map.values(), key=lambda item: item.label.lower())
        return ReportAvailableSubjectsResponse(subjects=subjects)

    async def get_available_departments(
        self,
        *,
        user: User,
        role_name: RoleName,
        academic_year: str | None = None,
        semester: ReportSemester | None = None,
        period: ReportAssessmentPeriod | None = None,
    ) -> ReportAvailableDepartmentsResponse:
        if role_name != RoleName.UNIVERSITY_ADMIN:
            raise ReportsAccessError(
                code='FORBIDDEN',
                message='Only university admins can request department availability.',
                status_code=403,
            )

        department_options = await self._department_options(user.university_id)
        if academic_year:
            matching_runs = await self._timeframe_runs(
                university_id=user.university_id,
                academic_year=academic_year,
                semester=self._enum_value(semester),
                period=self._enum_value(period),
            )
        else:
            matching_runs = await self._list_visible_runs_for_university(
                university_id=user.university_id
            )

        response_options: list[ReportDepartmentOption] = []
        for department in department_options:
            available = await self._runs_have_scope_data(
                runs=matching_runs,
                user=user,
                role_name=role_name,
                scope=ReportScope.DEPARTMENT,
                faculty_user_id=None,
                department_id=int(department.department_id),
                all_departments=False,
                source=None,
            )
            response_options.append(
                ReportDepartmentOption(
                    value=str(department.department_id),
                    label=department.department_name,
                    available=available,
                    disabled_reason=(
                        None
                        if available
                        else 'No completed evaluation data is available for this department.'
                    ),
                )
            )

        return ReportAvailableDepartmentsResponse(departments=response_options)

    async def generate_report(
        self,
        *,
        user: User,
        role_name: RoleName,
        payload: ReportGenerateRequest,
    ) -> ReportExportResult:
        selected_subjects = self._effective_subject_filters(payload)
        matching_runs = await self._timeframe_runs(
            university_id=user.university_id,
            academic_year=payload.academic_year,
            semester=self._enum_value(payload.semester),
            period=self._enum_value(payload.period),
        )
        matching_runs = [
            resolved
            for resolved in matching_runs
            if await self._run_has_scope_data(
                resolved=resolved,
                user=user,
                role_name=role_name,
                scope=payload.scope,
                faculty_user_id=payload.faculty_user_id,
                department_id=payload.department_id,
                all_departments=payload.all_departments,
                source=payload.source,
            )
        ]
        if not matching_runs:
            raise ReportsAccessError(
                code='REPORT_DATA_UNAVAILABLE',
                message='No report data is available for the selected configuration.',
                status_code=404,
            )

        if self._enum_matches(payload.report_type, ReportType.SUMMARY):
            pdf_bytes = await self._build_summary_pdf(
                user=user,
                role_name=role_name,
                payload=payload,
                runs=matching_runs,
            )
            return ReportExportResult(
                filename=self._build_report_filename(
                    report_type=payload.report_type,
                    payload=payload,
                    extension='pdf',
                    user=user,
                    role_name=role_name,
                ),
                content_type='application/pdf',
                payload=pdf_bytes,
            )

        workbook_bytes = await self._build_data_export_xlsx(
            user=user,
            role_name=role_name,
            payload=payload,
            runs=matching_runs,
            selected_subjects=selected_subjects,
        )
        return ReportExportResult(
            filename=self._build_report_filename(
                report_type=payload.report_type,
                payload=payload,
                extension='xlsx',
                user=user,
                role_name=role_name,
            ),
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            payload=workbook_bytes,
        )

    async def _scope_runs_with_data(
        self,
        *,
        user: User,
        role_name: RoleName,
        scope: ReportScope,
        faculty_user_id: int | None,
        department_id: int | None,
        all_departments: bool,
        source: ReportEvaluationSource | None,
    ) -> list[object]:
        visible_runs = await self._list_visible_runs_for_university(university_id=user.university_id)
        return [
            resolved
            for resolved in visible_runs
            if await self._run_has_scope_data(
                resolved=resolved,
                user=user,
                role_name=role_name,
                scope=scope,
                faculty_user_id=faculty_user_id,
                department_id=department_id,
                all_departments=all_departments,
                source=source,
            )
        ]

    async def _runs_have_scope_data(
        self,
        *,
        runs: list[object],
        user: User,
        role_name: RoleName,
        scope: ReportScope,
        faculty_user_id: int | None,
        department_id: int | None,
        all_departments: bool,
        source: ReportEvaluationSource | None,
    ) -> bool:
        for resolved in runs:
            if await self._run_has_scope_data(
                resolved=resolved,
                user=user,
                role_name=role_name,
                scope=scope,
                faculty_user_id=faculty_user_id,
                department_id=department_id,
                all_departments=all_departments,
                source=source,
            ):
                return True
        return False

    async def _run_has_scope_data(
        self,
        *,
        resolved,
        user: User,
        role_name: RoleName,
        scope: ReportScope,
        faculty_user_id: int | None,
        department_id: int | None,
        all_departments: bool,
        source: ReportEvaluationSource | None,
    ) -> bool:
        if resolved.period is None:
            return False
        scope_faculty_id = None
        scope_department_id = None

        if self._enum_matches(scope, ReportScope.SELF):
            scope_faculty_id = (
                await self._resolve_target_faculty_user(
                    user=user,
                    role_name=role_name,
                    faculty_user_id=faculty_user_id,
                )
            ).id
        elif self._enum_matches(scope, ReportScope.DEPARTMENT) and not all_departments:
            scope_department_id = await self._resolve_department_scope_id(
                user=user,
                role_name=role_name,
                department_id=department_id,
            )

        submission_count = await self._count_scope_submissions(
            period_id=int(resolved.period.id),
            scope=scope,
            user=user,
            role_name=role_name,
            faculty_user_id=scope_faculty_id,
            department_id=scope_department_id,
            all_departments=all_departments,
            source=source,
            subjects=None,
        )
        return submission_count > 0

    async def _count_scope_submissions(
        self,
        *,
        period_id: int,
        scope: ReportScope,
        user: User,
        role_name: RoleName,
        faculty_user_id: int | None,
        department_id: int | None,
        all_departments: bool,
        source: ReportEvaluationSource | None,
        subjects: list[str] | None,
    ) -> int:
        submissions = await self._load_matching_submissions(
            period_ids=[period_id],
            scope=scope,
            user=user,
            role_name=role_name,
            faculty_user_id=faculty_user_id,
            department_id=department_id,
            all_departments=all_departments,
            source=source,
            subjects=subjects or [],
        )
        return len(submissions)

    async def _load_matching_submissions(
        self,
        *,
        period_ids: list[int],
        scope: ReportScope,
        user: User,
        role_name: RoleName,
        faculty_user_id: int | None,
        department_id: int | None,
        all_departments: bool,
        source: ReportEvaluationSource | None,
        subjects: list[str],
    ) -> list[EvaluationSubmission]:
        if not period_ids:
            return []

        stmt = (
            select(EvaluationSubmission)
            .options(
                selectinload(EvaluationSubmission.items),
                selectinload(EvaluationSubmission.template_version),
                selectinload(EvaluationSubmission.period)
                .selectinload(EvaluationPeriod.term)
                .selectinload(SchoolTerm.school_year),
                selectinload(EvaluationSubmission.subject_offering).selectinload(
                    SubjectOffering.subject
                ),
            )
            .where(EvaluationSubmission.period_id.in_(period_ids))
            .order_by(EvaluationSubmission.submitted_at.asc(), EvaluationSubmission.id.asc())
        )

        evaluator_role = self._submission_role(source)
        if evaluator_role is not None:
            stmt = stmt.where(EvaluationSubmission.evaluator_role == evaluator_role)

        if self._enum_matches(scope, ReportScope.SELF):
            target_faculty_id = faculty_user_id or user.id
            stmt = stmt.where(EvaluationSubmission.faculty_id == target_faculty_id)
        elif self._enum_matches(scope, ReportScope.DEPARTMENT) and not all_departments:
            resolved_department_id = await self._resolve_department_scope_id(
                user=user,
                role_name=role_name,
                department_id=department_id,
            )
            faculty_ids = await self._faculty_ids_for_department(department_id=resolved_department_id)
            if not faculty_ids:
                return []
            stmt = stmt.where(EvaluationSubmission.faculty_id.in_(faculty_ids))

        submissions = list((await self.session.execute(stmt)).scalars().all())
        if not subjects:
            return submissions

        normalized_subjects = {self._normalize_subject_value(subject) for subject in subjects}
        filtered: list[EvaluationSubmission] = []
        for submission in submissions:
            if self._submission_matches_subjects(
                submission=submission,
                source=source,
                subjects=normalized_subjects,
            ):
                filtered.append(submission)
        return filtered

    def _submission_role(
        self,
        source: ReportEvaluationSource | None,
    ) -> IntendedEvaluator | None:
        if self._enum_matches(source, ReportEvaluationSource.STUDENTS):
            return IntendedEvaluator.STUDENT
        if self._enum_matches(source, ReportEvaluationSource.DEPARTMENT_HEAD):
            return IntendedEvaluator.DEPARTMENT_HEAD
        return None

    def _submission_matches_subjects(
        self,
        *,
        submission: EvaluationSubmission,
        source: ReportEvaluationSource | None,
        subjects: set[str],
    ) -> bool:
        if not subjects:
            return True
        if submission.evaluator_role == IntendedEvaluator.DEPARTMENT_HEAD:
            return self._enum_matches(source, ReportEvaluationSource.COMBINED)

        subject = getattr(submission.subject_offering, 'subject', None)
        subject_values = {
            self._normalize_subject_value(getattr(subject, 'subject_name_abbreviated', None)),
            self._normalize_subject_value(getattr(subject, 'subject_full_name', None)),
        }
        subject_values.discard('')
        return any(value in subjects for value in subject_values)

    async def _timeframe_runs(
        self,
        *,
        university_id: int,
        academic_year: str,
        semester: str | None,
        period: str | None,
    ) -> list[object]:
        visible_runs = await self._list_visible_runs_for_university(university_id=university_id)
        return [
            resolved
            for resolved in visible_runs
            if self._resolved_run_matches_timeframe(
                resolved=resolved,
                academic_year=academic_year,
                semester=semester,
                period=period,
            )
        ]

    def _resolved_run_matches_timeframe(
        self,
        *,
        resolved,
        academic_year: str,
        semester: str | None,
        period: str | None,
    ) -> bool:
        if resolved.period is None:
            return False
        period_academic_year = self._to_report_center_academic_year(
            getattr(resolved.period.term.school_year, 'year_start', None)
            and f'AY {resolved.period.term.school_year.year_start} - {resolved.period.term.school_year.year_end}'
            or None
        )
        if period_academic_year != academic_year:
            return False
        if semester and self._to_report_center_semester(resolved.period.term.semester.value) != semester:
            return False
        if period and self._to_report_center_period(resolved.period.assessment_period) != period:
            return False
        return True

    def _build_timeframe_map(self, runs: list[object]) -> ReportTimeframeMap:
        academic_years: list[ReportOption] = []
        year_seen: set[str] = set()
        semesters: dict[str, list[ReportOption]] = {}
        periods: dict[str, dict[str, list[ReportOption]]] = {}

        grouped: dict[str, dict[str, set[str]]] = {}
        for resolved in runs:
            if resolved.period is None:
                continue
            year_label = self._report_academic_year_label(resolved.period)
            year_value = self._to_report_center_academic_year(year_label)
            semester_value = self._to_report_center_semester(resolved.period.term.semester.value)
            period_value = self._to_report_center_period(resolved.period.assessment_period)
            if year_value not in year_seen:
                academic_years.append(ReportOption(value=year_value, label=year_label))
                year_seen.add(year_value)
            grouped.setdefault(year_value, {}).setdefault(semester_value, set()).add(period_value)

        for year_option in academic_years:
            year_value = year_option.value
            year_semesters = grouped.get(year_value, {})
            semester_options: list[ReportOption] = []
            periods[year_value] = {}
            for value, label in (
                ('first-semester', '1st Semester'),
                ('second-semester', '2nd Semester'),
                ('summer', 'Summer'),
            ):
                available = value in year_semesters
                semester_options.append(
                    ReportOption(
                        value=value,
                        label=label,
                        available=available,
                        disabled_reason=(
                            None if available else 'No completed evaluation data is available.'
                        ),
                    )
                )
                periods[year_value][value] = [
                    ReportOption(
                        value='midterm',
                        label='Midterm',
                        available='midterm' in year_semesters.get(value, set()),
                        disabled_reason=(
                            None
                            if 'midterm' in year_semesters.get(value, set())
                            else 'No completed midterm evaluation data is available.'
                        ),
                    ),
                    ReportOption(
                        value='final',
                        label='Final',
                        available='final' in year_semesters.get(value, set()),
                        disabled_reason=(
                            None
                            if 'final' in year_semesters.get(value, set())
                            else 'No completed final evaluation data is available.'
                        ),
                    ),
                ]
            semesters[year_value] = semester_options

        academic_years.sort(key=lambda item: item.value, reverse=True)
        return ReportTimeframeMap(
            academic_years=academic_years,
            semesters=semesters,
            periods=periods,
        )

    async def _resolve_target_faculty_user(
        self,
        *,
        user: User,
        role_name: RoleName,
        faculty_user_id: int | None,
    ) -> User:
        target_user_id = faculty_user_id or user.id
        if target_user_id == user.id:
            return user

        if role_name not in {RoleName.DEPARTMENT_HEAD, RoleName.UNIVERSITY_ADMIN}:
            raise ReportsAccessError(
                code='FORBIDDEN',
                message='You are not allowed to generate reports for another faculty member.',
                status_code=403,
            )

        rows = await self._faculty_period_rows(user=user, role_name=role_name)
        if not any(int(row.faculty_user_id) == int(target_user_id) for row in rows):
            raise ReportsAccessError(
                code='REPORT_TARGET_UNAVAILABLE',
                message='The selected faculty member is not available in your report scope.',
                status_code=404,
            )

        target_user = await self.session.get(User, target_user_id)
        if target_user is None:
            raise ReportsAccessError(
                code='REPORT_TARGET_UNAVAILABLE',
                message='The selected faculty member is not available in your report scope.',
                status_code=404,
            )
        return target_user

    async def _resolve_department_scope_id(
        self,
        *,
        user: User,
        role_name: RoleName,
        department_id: int | None,
    ) -> int:
        if role_name == RoleName.DEPARTMENT_HEAD:
            if user.department_id is None:
                raise ReportsAccessError(
                    code='REPORT_SCOPE_UNAVAILABLE',
                    message='Your account is not assigned to a department reporting scope.',
                    status_code=409,
                )
            return int(user.department_id)

        if role_name != RoleName.UNIVERSITY_ADMIN:
            raise ReportsAccessError(
                code='FORBIDDEN',
                message='You are not allowed to generate department reports.',
                status_code=403,
            )
        if department_id is None:
            raise ReportsAccessError(
                code='REPORT_DEPARTMENT_REQUIRED',
                message='A department must be selected for this report scope.',
                status_code=422,
            )
        if not await self._department_exists_in_university(
            university_id=user.university_id,
            department_id=department_id,
        ):
            raise ReportsAccessError(
                code='REPORT_DEPARTMENT_UNAVAILABLE',
                message='The selected department is not available in your report scope.',
                status_code=404,
            )
        return int(department_id)

    async def _build_summary_pdf(
        self,
        *,
        user: User,
        role_name: RoleName,
        payload: ReportGenerateRequest,
        runs: list[object],
    ) -> bytes:
        bundles = await self._build_summary_period_bundles(
            user=user,
            role_name=role_name,
            payload=payload,
            runs=runs,
        )
        if not bundles:
            raise ReportsAccessError(
                code='REPORT_DATA_UNAVAILABLE',
                message='No summary report data is available for the selected configuration.',
                status_code=404,
            )

        html = await self._build_summary_pdf_html(
            user=user,
            role_name=role_name,
            payload=payload,
            bundles=bundles,
        )
        base_url = str(Path(__file__).resolve().parents[4])
        return HTML(string=html, base_url=base_url).write_pdf()

    async def _build_summary_period_bundles(
        self,
        *,
        user: User,
        role_name: RoleName,
        payload: ReportGenerateRequest,
        runs: list[object],
    ) -> list[_SummaryPeriodBundle]:
        bundles: list[_SummaryPeriodBundle] = []
        selected_subjects = self._effective_subject_filters(payload)
        target_faculty = (
            await self._resolve_target_faculty_user(
                user=user,
                role_name=role_name,
                faculty_user_id=payload.faculty_user_id,
            )
            if self._enum_matches(payload.scope, ReportScope.SELF)
            else None
        )
        department_scope_id = (
            None
            if not self._enum_matches(payload.scope, ReportScope.DEPARTMENT) or payload.all_departments
            else await self._resolve_department_scope_id(
                user=user,
                role_name=role_name,
                department_id=payload.department_id,
            )
        )

        for resolved in runs:
            if resolved.period is None:
                continue
            period_id = int(resolved.period.id)
            template_detail = await self._build_period_template_detail(
                user=user,
                role_name=role_name,
                payload=payload,
                period_id=period_id,
                target_faculty=target_faculty,
                department_scope_id=department_scope_id,
                selected_subjects=selected_subjects,
            )
            summary = template_detail.summary
            bundles.append(
                _SummaryPeriodBundle(
                    period_id=period_id,
                    title=self._period_title(resolved.period),
                    academic_year_label=self._report_academic_year_label(resolved.period),
                    semester_label=resolved.period.term.semester.value,
                    assessment_period_label=self._assessment_period_label(
                        resolved.period.assessment_period
                    ),
                    respondents_count=int(summary.respondents_count),
                    overall_score=self._as_float(summary.overall_evaluation_score),
                    numerical_score=self._as_float(summary.overall_numerical_score),
                    qualitative_score=self._as_float(summary.qualitative_score),
                    dominant_sentiment=(
                        None
                        if summary.dominant_sentiment is None
                        else str(summary.dominant_sentiment).title()
                    ),
                    template_detail=template_detail,
                )
            )
        return bundles

    async def _build_period_template_detail(
        self,
        *,
        user: User,
        role_name: RoleName,
        payload: ReportGenerateRequest,
        period_id: int,
        target_faculty: User | None,
        department_scope_id: int | None,
        selected_subjects: list[str],
    ):
        analysis_source = self._analysis_source(payload.source)
        if self._enum_matches(payload.scope, ReportScope.SELF):
            assert target_faculty is not None
            subject_id = await self._period_subject_id_for_values(
                faculty_id=target_faculty.id,
                period_id=period_id,
                subject_values=selected_subjects,
            )
            return await self._build_template_detail_for_faculty_scope(
                scope=await self._build_target_faculty_scope(target_faculty),
                university_id=user.university_id,
                period_id=period_id,
                faculty_id=target_faculty.id,
                evaluator_source=analysis_source,
                subject_id=subject_id,
            )
        if self._enum_matches(payload.scope, ReportScope.DEPARTMENT) and not payload.all_departments:
            assert department_scope_id is not None
            if role_name == RoleName.DEPARTMENT_HEAD:
                return await self._build_template_detail_for_department_scope(
                    scope=await self._build_department_scope(user=user),
                    university_id=user.university_id,
                    period_id=period_id,
                    department_id=department_scope_id,
                    evaluator_source=analysis_source,
                    self_available=await self._self_available(
                        university_id=user.university_id,
                        period_id=period_id,
                        faculty_id=user.id,
                    ),
                )
            department_name = await self.session.scalar(
                select(Department.name).where(Department.id == department_scope_id)
            )
            return await self._build_template_detail_for_department_scope(
                scope=DepartmentScopeMetadata(
                    department_id=department_scope_id,
                    department_name=department_name or f'Department {department_scope_id}',
                ),
                university_id=user.university_id,
                period_id=period_id,
                department_id=department_scope_id,
                evaluator_source=analysis_source,
                available_departments=await self._department_options(user.university_id),
            )
        return await self._build_template_detail_for_university_scope(
            scope=UniversityScopeMetadata(university_id=user.university_id),
            university_id=user.university_id,
            period_id=period_id,
            evaluator_source=analysis_source,
            available_departments=await self._department_options(user.university_id),
        )

    async def _build_target_faculty_scope(self, target_user: User) -> FacultyScopeMetadata:
        department_name = None
        if target_user.department_id is not None:
            department_name = await self.session.scalar(
                select(Department.name).where(Department.id == target_user.department_id)
            )
        return FacultyScopeMetadata(
            faculty_id=int(target_user.id),
            faculty_name=self._display_name(target_user),
            department_id=target_user.department_id,
            department_name=department_name,
        )

    async def _period_subject_id_for_values(
        self,
        *,
        faculty_id: int,
        period_id: int,
        subject_values: list[str],
    ) -> int | None:
        if not subject_values:
            return None
        normalized = {self._normalize_subject_value(value) for value in subject_values}
        subject_options = await self._subject_options_for_faculty_period(
            faculty_id=faculty_id,
            period_id=period_id,
        )
        for subject in subject_options:
            values = {
                self._normalize_subject_value(subject.subject_code),
                self._normalize_subject_value(subject.subject_name),
            }
            values.discard('')
            if any(value in normalized for value in values):
                return int(subject.subject_id)
        return None

    async def _build_summary_pdf_html(
        self,
        *,
        user: User,
        role_name: RoleName,
        payload: ReportGenerateRequest,
        bundles: list[_SummaryPeriodBundle],
    ) -> str:
        generated_at = ensure_timezone(now()).strftime('%B %d, %Y %I:%M %p')
        generated_by = f'{self._role_label(role_name)} · {self._display_name(user)}'
        report_target_label, report_target_value, report_target_subtext = await self._report_target_identity(
            user=user,
            role_name=role_name,
            payload=payload,
        )
        selected_subjects = self._effective_subject_filters(payload)
        selected_subject_label = ', '.join(selected_subjects) if selected_subjects else 'All subjects'
        include_open_ended = payload.include_open_ended and (
            self._enum_matches(payload.source, ReportEvaluationSource.COMBINED)
            or self._enum_matches(payload.source, ReportEvaluationSource.STUDENTS)
        )
        period_sections_markup = ''.join(
            self._summary_period_markup(bundle=bundle) for bundle in bundles
        )
        open_ended_markup = (
            self._summary_open_ended_markup(bundles=bundles) if include_open_ended else ''
        )
        selection_line = self._selection_timeframe_line(payload)
        return f"""
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>{escape(self._build_report_title(payload))}</title>
    <style>
      @page {{
        size: A4;
        margin: 20mm 16mm;
      }}

      :root {{
        color-scheme: light;
        --border: #d7dee7;
        --muted: #5b6472;
        --surface: #f6f8fb;
        --surface-strong: #edf2f8;
        --text: #1d2735;
        --primary: #2f4f7c;
      }}

      body {{
        margin: 0;
        color: var(--text);
        font-family: Arial, sans-serif;
        font-size: 12px;
        line-height: 1.55;
      }}

      .cover,
      .period,
      .appendix {{
        break-after: page;
      }}

      .appendix:last-child,
      .period:last-of-type {{
        break-after: auto;
      }}

      h1,
      h2,
      h3,
      h4,
      p {{
        margin: 0;
      }}

      .cover {{
        min-height: 250mm;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
      }}

      .cover-header {{
        display: grid;
        gap: 10mm;
      }}

      .cover-kicker {{
        color: var(--primary);
        font-size: 13px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.08em;
      }}

      .cover-title {{
        font-size: 28px;
        line-height: 1.1;
      }}

      .cover-meta,
      .metric-grid {{
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
      }}

      .meta-card,
      .metric-card,
      .identity-card,
      .table-card,
      .appendix-card {{
        border: 1px solid var(--border);
        background: var(--surface);
        border-radius: 10px;
      }}

      .meta-card,
      .metric-card,
      .identity-card {{
        padding: 12px 14px;
      }}

      .meta-label,
      .metric-label,
      .identity-label {{
        color: var(--muted);
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.06em;
      }}

      .meta-value,
      .metric-value,
      .identity-value {{
        margin-top: 4px;
        font-size: 18px;
        font-weight: 700;
      }}

      .identity-subtext {{
        margin-top: 4px;
        color: var(--muted);
      }}

      .period {{
        display: grid;
        gap: 12px;
      }}

      .period-header {{
        display: grid;
        gap: 6px;
      }}

      .period-title {{
        font-size: 22px;
      }}

      .period-subtitle {{
        color: var(--muted);
        font-size: 13px;
      }}

      .table-card,
      .appendix-card {{
        overflow: hidden;
      }}

      .table-title {{
        padding: 10px 14px;
        border-bottom: 1px solid var(--border);
        background: var(--surface-strong);
        font-size: 14px;
        font-weight: 700;
      }}

      table {{
        width: 100%;
        border-collapse: collapse;
      }}

      th,
      td {{
        padding: 8px 10px;
        border-bottom: 1px solid var(--border);
        vertical-align: top;
        text-align: left;
      }}

      th {{
        background: white;
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }}

      td:last-child,
      th:last-child {{
        text-align: right;
      }}

      .question-cell {{
        text-align: left !important;
      }}

      .section-block {{
        display: grid;
        gap: 10px;
      }}

      .section-heading {{
        font-size: 15px;
        font-weight: 700;
      }}

      .section-meta {{
        color: var(--muted);
      }}

      .empty-copy {{
        padding: 12px 14px;
        color: var(--muted);
      }}
    </style>
  </head>
  <body>
    <main class="cover">
      <section class="cover-header">
        <div>
          <p class="cover-kicker">Reports Center</p>
          <h1 class="cover-title">Faculty Evaluation Summary Report</h1>
        </div>
        <div class="identity-card">
          <p class="identity-label">{escape(report_target_label)}</p>
          <p class="identity-value">{escape(report_target_value)}</p>
          {f'<p class="identity-subtext">{escape(report_target_subtext)}</p>' if report_target_subtext else ''}
        </div>
        <div class="cover-meta">
          <div class="meta-card">
            <p class="meta-label">Timeframe</p>
            <p class="meta-value">{escape(selection_line)}</p>
          </div>
          <div class="meta-card">
            <p class="meta-label">Evaluation Source</p>
            <p class="meta-value">{escape(self._source_label(payload.source))}</p>
          </div>
          <div class="meta-card">
            <p class="meta-label">Subject Filter</p>
            <p class="meta-value">{escape(selected_subject_label)}</p>
          </div>
          <div class="meta-card">
            <p class="meta-label">Generated On</p>
            <p class="meta-value">{escape(generated_at)}</p>
          </div>
        </div>
      </section>
      <section class="meta-card">
        <p class="meta-label">Generated By</p>
        <p class="meta-value">{escape(generated_by)}</p>
      </section>
    </main>
    {period_sections_markup}
    {open_ended_markup}
  </body>
</html>
        """

    def _summary_period_markup(self, *, bundle: _SummaryPeriodBundle) -> str:
        sections_markup: list[str] = []
        for section in bundle.template_detail.collections.sections:
            criteria_rows = []
            for criterion in section.criteria:
                for question in criterion.questions:
                    criteria_rows.append(
                        f"""
<tr>
  <td class="question-cell">{escape(question.prompt)}</td>
  <td>{escape(self._format_score(question.average_score))}</td>
  <td>{question.response_count}</td>
</tr>
                        """
                    )
                criteria_rows.append(
                    f"""
<tr>
  <td class="question-cell"><strong>{escape(criterion.title)}</strong></td>
  <td><strong>{escape(self._format_score(criterion.average_score))}</strong></td>
  <td></td>
</tr>
                    """
                )
            table_markup = (
                f"""
<div class="table-card">
  <div class="table-title">{escape(section.label)}</div>
  <table>
    <thead>
      <tr>
        <th>Question</th>
        <th>Average</th>
        <th>Responses</th>
      </tr>
    </thead>
    <tbody>
      {''.join(criteria_rows)}
    </tbody>
  </table>
</div>
                """
                if criteria_rows
                else """
<div class="table-card">
  <div class="table-title">Detailed Breakdown</div>
  <div class="empty-copy">No criterion-level results are available for this period.</div>
</div>
                """
            )
            sections_markup.append(
                f"""
<section class="section-block">
  <div>
    <h3 class="section-heading">{escape(section.label)}</h3>
    <p class="section-meta">{escape(section.template_name or 'Template detail')}</p>
  </div>
  {table_markup}
</section>
                """
            )

        return f"""
<section class="period">
  <header class="period-header">
    <h2 class="period-title">{escape(bundle.title)}</h2>
    <p class="period-subtitle">{escape(bundle.semester_label)} · {escape(bundle.assessment_period_label)}</p>
  </header>
  <section class="metric-grid">
    <div class="metric-card">
      <p class="metric-label">Respondents</p>
      <p class="metric-value">{bundle.respondents_count}</p>
    </div>
    <div class="metric-card">
      <p class="metric-label">Overall Evaluation</p>
      <p class="metric-value">{escape(self._format_score(bundle.overall_score))}</p>
    </div>
    <div class="metric-card">
      <p class="metric-label">Numerical Score</p>
      <p class="metric-value">{escape(self._format_score(bundle.numerical_score))}</p>
    </div>
    <div class="metric-card">
      <p class="metric-label">Qualitative Score</p>
      <p class="metric-value">{escape(self._format_score(bundle.qualitative_score))}</p>
    </div>
    <div class="metric-card">
      <p class="metric-label">Dominant Sentiment</p>
      <p class="metric-value">{escape(bundle.dominant_sentiment or 'Not available')}</p>
    </div>
  </section>
  {''.join(sections_markup)}
</section>
        """

    def _summary_open_ended_markup(self, *, bundles: list[_SummaryPeriodBundle]) -> str:
        appendix_sections: list[str] = []
        for bundle in bundles:
            question_blocks: list[str] = []
            for section in bundle.template_detail.collections.sections:
                for question in section.open_ended_questions:
                    responses = [
                        f'<li>{escape(response.text)}</li>'
                        for response in question.responses
                        if response.text
                    ]
                    if not responses:
                        continue
                    question_blocks.append(
                        f"""
<div class="appendix-card">
  <div class="table-title">{escape(question.prompt)}</div>
  <div class="empty-copy">
    <ul>
      {''.join(responses)}
    </ul>
  </div>
</div>
                        """
                    )
            if question_blocks:
                appendix_sections.append(
                    f"""
<section class="appendix">
  <header class="period-header">
    <h2 class="period-title">Open-Ended Responses</h2>
    <p class="period-subtitle">{escape(bundle.title)}</p>
  </header>
  {''.join(question_blocks)}
</section>
                    """
                )
        return ''.join(appendix_sections)

    async def _build_data_export_xlsx(
        self,
        *,
        user: User,
        role_name: RoleName,
        payload: ReportGenerateRequest,
        runs: list[object],
        selected_subjects: list[str],
    ) -> bytes:
        period_ids = [int(resolved.period.id) for resolved in runs if resolved.period is not None]
        submissions = await self._load_matching_submissions(
            period_ids=period_ids,
            scope=payload.scope,
            user=user,
            role_name=role_name,
            faculty_user_id=payload.faculty_user_id,
            department_id=payload.department_id,
            all_departments=payload.all_departments,
            source=payload.source,
            subjects=selected_subjects,
        )
        workbook = Workbook()
        raw_sheet = workbook.active
        raw_sheet.title = 'Raw Evaluation Results'
        faculty_map = await self._faculty_and_department_maps(submissions)
        self._populate_raw_sheet(raw_sheet, submissions=submissions, faculty_map=faculty_map)
        summary_sheet = workbook.create_sheet('Summary and Analysis')
        bundles = await self._build_summary_period_bundles(
            user=user,
            role_name=role_name,
            payload=payload,
            runs=runs,
        )
        self._populate_summary_sheet(summary_sheet, bundles=bundles, payload=payload)
        buffer = BytesIO()
        workbook.save(buffer)
        return buffer.getvalue()

    def _populate_raw_sheet(
        self,
        sheet,
        *,
        submissions: list[EvaluationSubmission],
        faculty_map: dict[int, dict[str, str | None]],
    ) -> None:
        question_columns = self._question_columns(submissions)
        headers = [
            'Period',
            'Academic Year',
            'Semester',
            'Assessment Period',
            'Evaluator Type',
            'Faculty Name',
            'Department',
            'Subject Code',
            'Subject Name',
            'Submitted At',
            *[column.header for column in question_columns],
        ]
        sheet.append(headers)
        self._style_header_row(sheet, row_index=1)

        for submission in submissions:
            period = submission.period
            term = getattr(period, 'term', None)
            school_year = getattr(term, 'school_year', None)
            subject = getattr(getattr(submission, 'subject_offering', None), 'subject', None)
            faculty_meta = faculty_map.get(int(submission.faculty_id), {})
            item_map = self._submission_item_map(submission, question_columns)
            row = [
                self._period_title(period),
                (
                    f'{school_year.year_start} - {school_year.year_end}'
                    if school_year is not None
                    else '—'
                ),
                term.semester.value if term is not None else '—',
                self._assessment_period_label(period.assessment_period if period else None),
                self._evaluator_role_label(submission.evaluator_role),
                faculty_meta.get('faculty_name') or f'Faculty {submission.faculty_id}',
                faculty_meta.get('department_name') or '—',
                getattr(subject, 'subject_name_abbreviated', None) or '—',
                getattr(subject, 'subject_full_name', None) or '—',
                self._format_timestamp(submission.submitted_at),
                *[item_map.get(column.key, '') for column in question_columns],
            ]
            sheet.append(row)

        self._autosize_columns(sheet)

    def _populate_summary_sheet(
        self,
        sheet,
        *,
        bundles: list[_SummaryPeriodBundle],
        payload: ReportGenerateRequest,
    ) -> None:
        sheet['A1'] = 'Report Type'
        sheet['B1'] = (
            'Summary Report'
            if self._enum_matches(payload.report_type, ReportType.SUMMARY)
            else 'Data Export'
        )
        sheet['A2'] = 'Scope'
        sheet['B2'] = (self._enum_value(payload.scope) or ReportScope.SELF.value).replace(
            '_', ' '
        ).title()
        sheet['A3'] = 'Source'
        sheet['B3'] = self._source_label(payload.source)
        sheet['A4'] = 'Timeframe'
        sheet['B4'] = self._selection_timeframe_line(payload)
        if payload.subjects:
            sheet['A5'] = 'Subject Filter'
            sheet['B5'] = ', '.join(payload.subjects)

        header_row = 7
        summary_headers = [
            'Period',
            'Respondents',
            'Overall Evaluation',
            'Numerical Score',
            'Qualitative Score',
            'Dominant Sentiment',
        ]
        sheet.append([])
        sheet.append(summary_headers)
        self._style_header_row(sheet, row_index=header_row)

        summary_start_row = header_row + 1
        for bundle in bundles:
            sheet.append(
                [
                    bundle.title,
                    bundle.respondents_count,
                    bundle.overall_score,
                    bundle.numerical_score,
                    bundle.qualitative_score,
                    bundle.dominant_sentiment or 'Not available',
                ]
            )

        criteria_header_row = summary_start_row + len(bundles) + 2
        criterion_headers = ['Period', 'Section', 'Criterion', 'Average Score']
        sheet.append([])
        sheet.append(criterion_headers)
        self._style_header_row(sheet, row_index=criteria_header_row)
        for bundle in bundles:
            for section in bundle.template_detail.collections.sections:
                for criterion in section.criteria:
                    sheet.append(
                        [
                            bundle.title,
                            section.label,
                            criterion.title,
                            criterion.average_score,
                        ]
                    )

        if bundles:
            chart = BarChart()
            chart.title = 'Overall Evaluation Score by Period'
            chart.y_axis.title = 'Score'
            chart.x_axis.title = 'Period'
            values = Reference(
                sheet,
                min_col=3,
                min_row=header_row,
                max_row=header_row + len(bundles),
            )
            categories = Reference(
                sheet,
                min_col=1,
                min_row=summary_start_row,
                max_row=summary_start_row + len(bundles) - 1,
            )
            chart.add_data(values, titles_from_data=True)
            chart.set_categories(categories)
            chart.height = 7
            chart.width = 12
            sheet.add_chart(chart, 'H7')

        self._autosize_columns(sheet)

    def _style_header_row(self, sheet, *, row_index: int) -> None:
        fill = PatternFill(fill_type='solid', fgColor='DCE8F7')
        for cell in sheet[row_index]:
            cell.font = Font(bold=True)
            cell.fill = fill
            cell.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)

    def _question_columns(self, submissions: list[EvaluationSubmission]) -> list[_QuestionColumn]:
        columns: list[_QuestionColumn] = []
        seen: set[str] = set()
        for submission in submissions:
            payload = (
                submission.template_version.payload
                if submission.template_version is not None
                and isinstance(submission.template_version.payload, dict)
                else {}
            )
            questions = payload.get('questions', [])
            if isinstance(questions, list):
                for question in sorted(questions, key=lambda item: int(item.get('order_index', 0))):
                    question_id = question.get('id')
                    prompt = str(question.get('prompt') or '').strip()
                    if not prompt:
                        continue
                    key = (
                        f'id:{question_id}'
                        if question_id is not None
                        else f'prompt:{self._normalize_subject_value(prompt)}'
                    )
                    if key in seen:
                        continue
                    seen.add(key)
                    columns.append(
                        _QuestionColumn(
                            key=key,
                            header=self._unique_header(columns=columns, prompt=prompt),
                        )
                    )
            for item in submission.items:
                prompt = str(item.question_prompt or '').strip()
                if not prompt:
                    continue
                key = (
                    f'id:{item.template_question_id}'
                    if item.template_question_id is not None
                    else f'prompt:{self._normalize_subject_value(prompt)}'
                )
                if key in seen:
                    continue
                seen.add(key)
                columns.append(
                    _QuestionColumn(
                        key=key,
                        header=self._unique_header(columns=columns, prompt=prompt),
                    )
                )
        return columns

    def _unique_header(self, *, columns: list[_QuestionColumn], prompt: str) -> str:
        existing = {column.header for column in columns}
        if prompt not in existing:
            return prompt
        index = 2
        while f'{prompt} ({index})' in existing:
            index += 1
        return f'{prompt} ({index})'

    def _submission_item_map(
        self,
        submission: EvaluationSubmission,
        question_columns: list[_QuestionColumn],
    ) -> dict[str, object]:
        prompt_counts: dict[str, int] = {}
        values: dict[str, object] = {}
        header_keys = {column.key for column in question_columns}
        for item in submission.items:
            prompt = str(item.question_prompt or '').strip()
            if item.template_question_id is not None:
                key = f'id:{item.template_question_id}'
            else:
                normalized_prompt = self._normalize_subject_value(prompt)
                key = f'prompt:{normalized_prompt}'
            if key not in header_keys:
                continue
            value = item.text_value if item.text_value is not None else item.likert_value
            if key in values and prompt:
                prompt_counts[prompt] = prompt_counts.get(prompt, 1) + 1
                key = f'{key}:{prompt_counts[prompt]}'
            values[key] = value if value is not None else ''
        resolved_values: dict[str, object] = {}
        for column in question_columns:
            resolved_values[column.key] = values.get(column.key, '')
        return resolved_values

    async def _faculty_and_department_maps(
        self,
        submissions: list[EvaluationSubmission],
    ) -> dict[int, dict[str, str | None]]:
        faculty_ids = sorted({int(submission.faculty_id) for submission in submissions})
        faculty_map = await self._faculty_user_map(faculty_ids)
        department_ids = sorted(
            {
                int(meta['department_id'])
                for meta in faculty_map.values()
                if meta.get('department_id') is not None
            }
        )
        department_map = await self._department_name_map(department_ids)
        return {
            faculty_id: {
                'faculty_name': str(meta['faculty_name']),
                'department_name': (
                    None
                    if meta.get('department_id') is None
                    else department_map.get(int(meta['department_id']))
                ),
            }
            for faculty_id, meta in faculty_map.items()
        }

    async def _report_target_identity(
        self,
        *,
        user: User,
        role_name: RoleName,
        payload: ReportGenerateRequest,
    ) -> tuple[str, str, str | None]:
        if self._enum_matches(payload.scope, ReportScope.SELF):
            target_user = await self._resolve_target_faculty_user(
                user=user,
                role_name=role_name,
                faculty_user_id=payload.faculty_user_id,
            )
            scope = await self._build_target_faculty_scope(target_user)
            return ('Faculty Name', scope.faculty_name, scope.department_name)
        if self._enum_matches(payload.scope, ReportScope.DEPARTMENT):
            if payload.all_departments:
                return ('Department Scope', 'All Departments', 'University-wide department breakdown')
            department_scope_id = await self._resolve_department_scope_id(
                user=user,
                role_name=role_name,
                department_id=payload.department_id,
            )
            department_name = await self.session.scalar(
                select(Department.name).where(Department.id == department_scope_id)
            )
            return ('Department Name', department_name or 'Department report', None)
        return ('Scope', 'University-Wide', None)

    def _selection_timeframe_line(self, payload: ReportGenerateRequest) -> str:
        segments = [f'AY {payload.academic_year.replace("-", " - ", 1)}']
        if payload.semester:
            segments.append(self._semester_label(payload.semester))
        else:
            segments.append('All semesters')
        if payload.period:
            segments.append(self._assessment_period_label(payload.period))
        else:
            segments.append('All periods')
        return ' · '.join(segments)

    def _semester_label(self, value: Enum | str | None) -> str:
        normalized = self._enum_value(value)
        if normalized == 'first-semester':
            return '1st Semester'
        if normalized == 'second-semester':
            return '2nd Semester'
        if normalized == 'summer':
            return 'Summer'
        return 'All semesters'

    def _source_label(self, source: ReportEvaluationSource) -> str:
        if self._enum_matches(source, ReportEvaluationSource.STUDENTS):
            return 'Students'
        if self._enum_matches(source, ReportEvaluationSource.DEPARTMENT_HEAD):
            return 'Department Head'
        return 'Combined'

    def _analysis_source(self, source: ReportEvaluationSource) -> AnalysisResultEvaluatorSource:
        if self._enum_matches(source, ReportEvaluationSource.STUDENTS):
            return AnalysisResultEvaluatorSource.STUDENT
        if self._enum_matches(source, ReportEvaluationSource.DEPARTMENT_HEAD):
            return AnalysisResultEvaluatorSource.DEPARTMENT_HEAD
        return AnalysisResultEvaluatorSource.COMBINED

    def _period_title(self, period: EvaluationPeriod | None) -> str:
        if period is None:
            return 'Unknown Period'
        return ' · '.join(
            [
                self._report_academic_year_label(period),
                period.term.semester.value,
                self._assessment_period_label(period.assessment_period),
            ]
        )

    def _report_academic_year_label(self, period: EvaluationPeriod) -> str:
        school_year = period.term.school_year
        return f'{school_year.year_start} - {school_year.year_end}'

    def _assessment_period_label(self, value: Enum | str | None) -> str:
        normalized = self._enum_value(value)
        if normalized == 'midterm':
            return 'Midterm'
        if normalized == 'final':
            return 'Final'
        return 'All periods'

    def _evaluator_role_label(self, value: IntendedEvaluator) -> str:
        if value == IntendedEvaluator.STUDENT:
            return 'Student'
        if value == IntendedEvaluator.DEPARTMENT_HEAD:
            return 'Department Head'
        return 'Shared'

    def _format_score(self, value: float | None) -> str:
        if value is None:
            return '—'
        return f'{value:.2f}'

    def _format_timestamp(self, value: datetime | None) -> str:
        if value is None:
            return '—'
        return ensure_timezone(value).strftime('%Y-%m-%d %H:%M')

    def _normalize_subject_value(self, value: str | None) -> str:
        return re.sub(r'\s+', ' ', str(value or '').strip().lower())

    def _report_subject_option(self, subject: AnalysisSubjectOption) -> ReportSubjectOption:
        value = subject.subject_code or subject.subject_name or f'subject-{subject.subject_id}'
        label = (
            f'{subject.subject_code} · {subject.subject_name}'
            if subject.subject_code and subject.subject_name
            else subject.subject_name or subject.subject_code or f'Subject {subject.subject_id}'
        )
        return ReportSubjectOption(
            value=value,
            label=label,
            code=subject.subject_code,
            name=subject.subject_name,
        )

    def _role_label(self, role_name: RoleName) -> str:
        if role_name == RoleName.UNIVERSITY_ADMIN:
            return 'University Admin'
        if role_name == RoleName.DEPARTMENT_HEAD:
            return 'Department Head'
        return 'Faculty'

    def _build_report_title(self, payload: ReportGenerateRequest) -> str:
        return (
            'Faculty Evaluation Summary Report'
            if self._enum_matches(payload.report_type, ReportType.SUMMARY)
            else 'Faculty Evaluation Data Export'
        )

    def _build_report_filename(
        self,
        *,
        report_type: ReportType,
        payload: ReportGenerateRequest,
        extension: str,
        user: User,
        role_name: RoleName,
    ) -> str:
        del user, role_name
        report_type_value = self._enum_value(report_type)
        scope_value = self._enum_value(payload.scope) or ReportScope.SELF.value
        parts = [
            'faculty-evaluation',
            'summary' if report_type_value == ReportType.SUMMARY.value else 'data-export',
            scope_value,
            payload.academic_year,
        ]
        if scope_value == ReportScope.DEPARTMENT.value and payload.all_departments:
            parts.append('all-departments')
        elif scope_value == ReportScope.DEPARTMENT.value and payload.department_id is not None:
            parts.append(f'department-{payload.department_id}')
        elif scope_value == ReportScope.SELF.value and payload.faculty_user_id is not None:
            parts.append(f'faculty-{payload.faculty_user_id}')
        if payload.semester:
            parts.append(self._enum_value(payload.semester) or '')
        if payload.period:
            parts.append(self._enum_value(payload.period) or '')
        base = '-'.join(self._slugify(part) for part in parts if part)
        return f'{base}.{extension}'

    def _slugify(self, value: str) -> str:
        cleaned = re.sub(r'[^A-Za-z0-9]+', '-', value.strip())
        cleaned = re.sub(r'-+', '-', cleaned).strip('-')
        return cleaned.lower() or 'report'

    def _autosize_columns(self, sheet) -> None:
        for column_cells in sheet.columns:
            max_length = 0
            column_letter = column_cells[0].column_letter
            for cell in column_cells:
                cell.alignment = Alignment(vertical='top', wrap_text=True)
                max_length = max(max_length, len(str(cell.value or '')))
            sheet.column_dimensions[column_letter].width = min(max(max_length + 2, 14), 42)
