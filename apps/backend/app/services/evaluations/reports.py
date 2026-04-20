from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime
from enum import Enum
from html import escape
from io import BytesIO
from pathlib import Path

from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.styles import Alignment, Font, PatternFill
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from weasyprint import HTML

from app.core.config import Settings
from app.core.timezone import ensure_timezone
from app.models.academic import SchoolTerm, SubjectOffering
from app.models.department import Department
from app.models.evaluations import (
    EvaluationPeriod,
    EvaluationSubmission,
    IntendedEvaluator,
)
from app.models.historical_evaluations import (
    HistoricalEvaluationArchive,
    HistoricalEvaluationRecord,
)
from app.models.role import RoleName
from app.models.university import University
from app.models.user import User
from app.schemas.evaluations.analysis_results import (
    AnalysisResultEvaluatorSource,
    AnalysisSubjectOption,
    AnalysisTemplateDetailBaseResponse,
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
    ReportRatingLegendItem,
    ReportScope,
    ReportSemester,
    ReportSubjectOption,
    ReportSummaryPreviewIdentity,
    ReportSummaryPreviewPeriod,
    ReportSummaryPreviewRequest,
    ReportSummaryPreviewResponse,
    ReportSummaryPreviewTemplateDetail,
    ReportTimeframeMap,
    ReportType,
)
from app.services.evaluations.faculty_directory import FacultyDirectoryService
from app.services.evaluations.historical_analysis_support import (
    load_historical_template_structure,
    section_question_map,
)


@dataclass(slots=True)
class ReportExportResult:
    filename: str
    content_type: str
    payload: bytes


@dataclass(slots=True)
class _SummaryPeriodBundle:
    timeframe_id: int
    period_id: int | None
    title: str
    academic_year_label: str
    semester_label: str
    assessment_period_label: str
    respondents_count: int
    overall_score: float | None
    numerical_score: float | None
    qualitative_score: float | None
    dominant_sentiment: str | None
    template_detail: AnalysisTemplateDetailBaseResponse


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


_REPORT_RESULTS_RATING_SCALE_LEGEND: list[ReportRatingLegendItem] = [
    ReportRatingLegendItem(label='Excellence', range='4.20 - 5.00', tone='primary'),
    ReportRatingLegendItem(label='Very Satisfactory', range='3.40 - 4.19', tone='emerald'),
    ReportRatingLegendItem(label='Satisfactory', range='2.60 - 3.39', tone='sky'),
    ReportRatingLegendItem(label='Not Bad', range='1.80 - 2.59', tone='amber'),
    ReportRatingLegendItem(label='Need Improvement', range='1.00 - 1.79', tone='rose'),
]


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

    def _effective_subject_filters(
        self,
        payload: ReportGenerateRequest | ReportSummaryPreviewRequest,
    ) -> list[str]:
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
        combined_available = await self._runs_have_scope_data(
            runs=matching_runs,
            user=user,
            role_name=role_name,
            scope=scope,
            faculty_user_id=faculty_user_id,
            department_id=department_id,
            all_departments=all_departments,
            source=ReportEvaluationSource.COMBINED,
        )
        students_available = await self._runs_have_scope_data(
            runs=matching_runs,
            user=user,
            role_name=role_name,
            scope=scope,
            faculty_user_id=faculty_user_id,
            department_id=department_id,
            all_departments=all_departments,
            source=ReportEvaluationSource.STUDENTS,
        )
        department_head_available = await self._runs_have_scope_data(
            runs=matching_runs,
            user=user,
            role_name=role_name,
            scope=scope,
            faculty_user_id=faculty_user_id,
            department_id=department_id,
            all_departments=all_departments,
            source=ReportEvaluationSource.DEPARTMENT_HEAD,
        )
        return ReportAvailableSourcesResponse(
            combined=combined_available,
            students=students_available,
            department_head=department_head_available,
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
                resolved=resolved,
                faculty_id=target_faculty.id,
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
            if not available:
                continue
            response_options.append(
                ReportDepartmentOption(
                    value=str(department.department_id),
                    label=department.department_name,
                    available=True,
                    disabled_reason=None,
                )
            )

        return ReportAvailableDepartmentsResponse(departments=response_options)

    async def get_summary_preview(
        self,
        *,
        user: User,
        role_name: RoleName,
        payload: ReportSummaryPreviewRequest,
    ) -> ReportSummaryPreviewResponse:
        request_payload = self._preview_request_to_generate_request(payload)
        matching_runs = await self._matching_runs_for_payload(
            user=user,
            role_name=role_name,
            payload=request_payload,
        )
        return await self._build_summary_preview_response(
            user=user,
            role_name=role_name,
            payload=request_payload,
            runs=matching_runs,
        )

    async def generate_report(
        self,
        *,
        user: User,
        role_name: RoleName,
        payload: ReportGenerateRequest,
    ) -> ReportExportResult:
        selected_subjects = self._effective_subject_filters(payload)
        matching_runs = await self._matching_runs_for_payload(
            user=user,
            role_name=role_name,
            payload=payload,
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

    def _preview_request_to_generate_request(
        self,
        payload: ReportSummaryPreviewRequest,
    ) -> ReportGenerateRequest:
        return ReportGenerateRequest(
            report_type=ReportType.SUMMARY,
            scope=payload.scope,
            academic_year=payload.academic_year,
            semester=payload.semester,
            period=payload.period,
            source=payload.source,
            department_id=payload.department_id,
            all_departments=payload.all_departments,
            faculty_user_id=payload.faculty_user_id,
            subjects=list(payload.subjects),
            include_open_ended=False,
        )

    async def _matching_runs_for_payload(
        self,
        *,
        user: User,
        role_name: RoleName,
        payload: ReportGenerateRequest,
    ) -> list[object]:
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
        return matching_runs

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
        visible_runs = await self._list_visible_runs_for_university(
            university_id=user.university_id
        )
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
        if resolved.run is None:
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
        scoped_faculty_ids = [int(scope_faculty_id)] if scope_faculty_id is not None else None
        if self._enum_matches(source, ReportEvaluationSource.COMBINED):
            return (
                await self._count_scope_responses(
                    run=resolved.run,
                    faculty_ids=scoped_faculty_ids,
                    department_id=scope_department_id,
                    evaluator_source=AnalysisResultEvaluatorSource.STUDENT,
                    subject_id=None,
                )
            ) > 0 and (
                await self._count_scope_responses(
                    run=resolved.run,
                    faculty_ids=scoped_faculty_ids,
                    department_id=scope_department_id,
                    evaluator_source=AnalysisResultEvaluatorSource.DEPARTMENT_HEAD,
                    subject_id=None,
                )
            ) > 0

        response_count = await self._count_scope_responses(
            run=resolved.run,
            faculty_ids=scoped_faculty_ids,
            department_id=scope_department_id,
            evaluator_source=self._analysis_source(source) if source is not None else None,
            subject_id=None,
        )
        return response_count > 0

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
            faculty_ids = await self._faculty_ids_for_department(
                department_id=resolved_department_id
            )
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

    async def _load_matching_historical_records(
        self,
        *,
        archive_ids: list[int],
        scope: ReportScope,
        user: User,
        role_name: RoleName,
        faculty_user_id: int | None,
        department_id: int | None,
        all_departments: bool,
        source: ReportEvaluationSource | None,
        subjects: list[str],
    ) -> list[HistoricalEvaluationRecord]:
        if not archive_ids or self._enum_matches(source, ReportEvaluationSource.DEPARTMENT_HEAD):
            return []

        stmt = (
            select(HistoricalEvaluationRecord)
            .options(
                selectinload(HistoricalEvaluationRecord.archive).selectinload(
                    HistoricalEvaluationArchive.template
                ),
                selectinload(HistoricalEvaluationRecord.archive).selectinload(
                    HistoricalEvaluationArchive.template_version
                ),
                selectinload(HistoricalEvaluationRecord.sections),
                selectinload(HistoricalEvaluationRecord.open_responses),
                selectinload(HistoricalEvaluationRecord.faculty_user),
            )
            .where(
                HistoricalEvaluationRecord.archive_id.in_(archive_ids),
                HistoricalEvaluationRecord.faculty_user_id.is_not(None),
            )
            .order_by(
                HistoricalEvaluationRecord.registered_on.asc(),
                HistoricalEvaluationRecord.id.asc(),
            )
        )

        if self._enum_matches(scope, ReportScope.SELF):
            target_faculty_id = (
                await self._resolve_target_faculty_user(
                    user=user,
                    role_name=role_name,
                    faculty_user_id=faculty_user_id,
                )
            ).id
            stmt = stmt.where(HistoricalEvaluationRecord.faculty_user_id == target_faculty_id)
        elif self._enum_matches(scope, ReportScope.DEPARTMENT) and not all_departments:
            resolved_department_id = await self._resolve_department_scope_id(
                user=user,
                role_name=role_name,
                department_id=department_id,
            )
            faculty_ids = await self._faculty_ids_for_department(
                department_id=resolved_department_id
            )
            if not faculty_ids:
                return []
            stmt = stmt.where(HistoricalEvaluationRecord.faculty_user_id.in_(faculty_ids))

        records = list((await self.session.execute(stmt)).scalars().all())
        if not subjects:
            return records

        normalized_subjects = {self._normalize_subject_value(subject) for subject in subjects}
        subject_map = await self._subject_map(
            [int(record.subject_id) for record in records if record.subject_id is not None]
        )
        return [
            record
            for record in records
            if self._historical_record_matches_subjects(
                record=record,
                subject_map=subject_map,
                subjects=normalized_subjects,
            )
        ]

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

    def _historical_record_matches_subjects(
        self,
        *,
        record: HistoricalEvaluationRecord,
        subject_map: dict[int, dict[str, str | None]],
        subjects: set[str],
    ) -> bool:
        if not subjects:
            return True
        subject_meta = (
            subject_map.get(int(record.subject_id), {}) if record.subject_id is not None else {}
        )
        subject_values = {
            self._normalize_subject_value(subject_meta.get('code')),
            self._normalize_subject_value(subject_meta.get('name')),
            self._normalize_subject_value(record.subject_title),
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
        if resolved.run is None:
            return False
        period_label, school_year_label, semester_label = self._resolved_timeframe_labels(resolved)
        del period_label
        timeframe_academic_year = self._to_report_center_academic_year(school_year_label)
        if timeframe_academic_year != academic_year:
            return False
        timeframe_semester = self._to_report_center_semester(semester_label)
        if semester and timeframe_semester != semester:
            return False
        timeframe_period = self._to_report_center_period(self._resolved_assessment_period(resolved))
        if period and timeframe_period != period:
            return False
        return True

    def _build_timeframe_map(self, runs: list[object]) -> ReportTimeframeMap:
        academic_years: list[ReportOption] = []
        year_seen: set[str] = set()
        semesters: dict[str, list[ReportOption]] = {}
        periods: dict[str, dict[str, list[ReportOption]]] = {}

        grouped: dict[str, dict[str, set[str]]] = {}
        for resolved in runs:
            if resolved.run is None:
                continue
            _period_label, school_year_label, semester_label = self._resolved_timeframe_labels(
                resolved
            )
            year_label = school_year_label
            year_value = self._to_report_center_academic_year(year_label)
            semester_value = self._to_report_center_semester(semester_label)
            period_value = self._to_report_center_period(self._resolved_assessment_period(resolved))
            if not year_value:
                continue
            if year_value not in year_seen:
                academic_years.append(ReportOption(value=year_value, label=year_label))
                year_seen.add(year_value)
            if semester_value:
                grouped.setdefault(year_value, {}).setdefault(semester_value, set()).add(
                    period_value
                )
            else:
                grouped.setdefault(year_value, {})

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

        target_user = await self.session.scalar(
            select(User).where(
                User.id == target_user_id,
                User.university_id == user.university_id,
            )
        )
        if target_user is None:
            raise ReportsAccessError(
                code='REPORT_TARGET_UNAVAILABLE',
                message='The selected faculty member is not available in your report scope.',
                status_code=404,
            )
        if role_name == RoleName.DEPARTMENT_HEAD and (
            user.department_id is None or target_user.department_id != user.department_id
        ):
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
        preview = await self._build_summary_preview_response(
            user=user,
            role_name=role_name,
            payload=payload,
            runs=runs,
        )
        html = await self._build_summary_pdf_html(
            user=user,
            role_name=role_name,
            payload=payload,
            preview=preview,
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
            if not self._enum_matches(payload.scope, ReportScope.DEPARTMENT)
            or payload.all_departments
            else await self._resolve_department_scope_id(
                user=user,
                role_name=role_name,
                department_id=payload.department_id,
            )
        )

        for resolved in runs:
            template_detail = await self._build_period_template_detail(
                user=user,
                role_name=role_name,
                payload=payload,
                resolved=resolved,
                target_faculty=target_faculty,
                department_scope_id=department_scope_id,
                selected_subjects=selected_subjects,
            )
            summary = template_detail.summary
            _period_label, school_year_label, semester_label = self._resolved_timeframe_labels(
                resolved
            )
            assessment_period = self._resolved_assessment_period(resolved)
            bundles.append(
                _SummaryPeriodBundle(
                    timeframe_id=int(resolved.run.timeframe_id),
                    period_id=int(resolved.period.id) if resolved.period is not None else None,
                    title=self._resolved_period_title(resolved),
                    academic_year_label=school_year_label,
                    semester_label=semester_label,
                    assessment_period_label=(
                        self._assessment_period_label(assessment_period)
                        if assessment_period
                        else '—'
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

    async def _build_summary_preview_response(
        self,
        *,
        user: User,
        role_name: RoleName,
        payload: ReportGenerateRequest,
        runs: list[object],
    ) -> ReportSummaryPreviewResponse:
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

        (
            report_target_label,
            report_target_value,
            report_target_subtext,
        ) = await self._report_target_identity(
            user=user,
            role_name=role_name,
            payload=payload,
        )
        university_name = await self.session.scalar(
            select(University.name).where(University.id == user.university_id)
        )
        return ReportSummaryPreviewResponse(
            university_name=university_name or 'University',
            report_title=self._build_report_title(payload),
            identity=ReportSummaryPreviewIdentity(
                label=report_target_label,
                value=report_target_value,
                subtext=report_target_subtext,
            ),
            legend=self._report_rating_legend(),
            periods=[self._summary_preview_period(bundle) for bundle in bundles],
        )

    def _summary_preview_period(
        self,
        bundle: _SummaryPeriodBundle,
    ) -> ReportSummaryPreviewPeriod:
        return ReportSummaryPreviewPeriod(
            timeframe_id=bundle.timeframe_id,
            period_id=bundle.period_id,
            title=bundle.title,
            template_detail=ReportSummaryPreviewTemplateDetail(
                period=bundle.template_detail.period,
                evaluator_source=bundle.template_detail.evaluator_source,
                incomplete_result_warning=bundle.template_detail.incomplete_result_warning,
                empty_state=bundle.template_detail.empty_state,
                summary=bundle.template_detail.summary,
                collections=bundle.template_detail.collections,
                selected_subject_id=bundle.template_detail.selected_subject_id,
            ),
        )

    async def _build_period_template_detail(
        self,
        *,
        user: User,
        role_name: RoleName,
        payload: ReportGenerateRequest,
        resolved,
        target_faculty: User | None,
        department_scope_id: int | None,
        selected_subjects: list[str],
    ):
        if resolved.run is None:
            raise ReportsAccessError(
                code='REPORT_DATA_UNAVAILABLE',
                message='No report data is available for the selected configuration.',
                status_code=404,
            )
        analysis_source = self._analysis_source(payload.source)
        if self._enum_matches(payload.scope, ReportScope.SELF):
            assert target_faculty is not None
            subject_id = await self._period_subject_id_for_values(
                resolved=resolved,
                faculty_id=target_faculty.id,
                subject_values=selected_subjects,
            )
            return await self._build_template_detail_for_faculty_scope(
                scope=await self._build_target_faculty_scope(target_faculty),
                university_id=user.university_id,
                timeframe_id=int(resolved.run.timeframe_id),
                faculty_id=target_faculty.id,
                evaluator_source=analysis_source,
                subject_id=subject_id,
            )
        if (
            self._enum_matches(payload.scope, ReportScope.DEPARTMENT)
            and not payload.all_departments
        ):
            assert department_scope_id is not None
            if role_name == RoleName.DEPARTMENT_HEAD:
                return await self._build_template_detail_for_department_scope(
                    scope=await self._build_department_scope(user=user),
                    university_id=user.university_id,
                    timeframe_id=int(resolved.run.timeframe_id),
                    department_id=department_scope_id,
                    evaluator_source=analysis_source,
                    self_available=await self._self_available(
                        university_id=user.university_id,
                        timeframe_id=int(resolved.run.timeframe_id),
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
                timeframe_id=int(resolved.run.timeframe_id),
                department_id=department_scope_id,
                evaluator_source=analysis_source,
                available_departments=await self._department_options(user.university_id),
            )
        return await self._build_template_detail_for_university_scope(
            scope=UniversityScopeMetadata(university_id=user.university_id),
            university_id=user.university_id,
            timeframe_id=int(resolved.run.timeframe_id),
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
        resolved,
        faculty_id: int,
        subject_values: list[str],
    ) -> int | None:
        if not subject_values:
            return None
        normalized = {self._normalize_subject_value(value) for value in subject_values}
        subject_options = await self._subject_options_for_faculty_period(
            resolved=resolved,
            faculty_id=faculty_id,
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
        preview: ReportSummaryPreviewResponse,
    ) -> str:
        del user, role_name
        page_markup = ''.join(
            self._summary_pdf_page_markup(
                preview=preview,
                payload=payload,
                period=period,
                period_index=period_index,
            )
            for period_index, period in enumerate(preview.periods)
        )
        return f"""
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>{escape(preview.report_title)}</title>
    <style>
      @page {{
        size: A4;
        margin: 10mm;
      }}

      :root {{
        color-scheme: light;
        --border: #cfd9e7;
        --muted: #67758a;
        --surface: #f8fbff;
        --surface-strong: #eef4fb;
        --text: #1b2735;
        --primary: #1f5ca9;
        --primary-soft: #edf4ff;
        --primary-strong: #1c4d92;
        --legend-primary-bg: #eaf4ff;
        --legend-primary-text: #1f5ca9;
        --legend-emerald-bg: #eefbf4;
        --legend-emerald-text: #15803d;
        --legend-sky-bg: #eef7ff;
        --legend-sky-text: #0369a1;
        --legend-amber-bg: #fff7ea;
        --legend-amber-text: #b45309;
        --legend-rose-bg: #fff1f4;
        --legend-rose-text: #be123c;
      }}

      body {{
        margin: 0;
        color: var(--text);
        font-family: Helvetica, Arial, sans-serif;
        font-size: 11px;
        line-height: 1.45;
        background: white;
      }}

      h1, h2, h3, h4, p {{
        margin: 0;
      }}

      .report-page {{
        break-after: page;
      }}

      .report-page:last-child {{
        break-after: auto;
      }}

      .report-shell {{
        border: 1px solid var(--border);
        border-radius: 16px;
        padding: 14px 14px 16px;
      }}

      .report-header {{
        text-align: center;
      }}

      .university-name {{
        color: var(--primary);
        font-size: 18px;
        font-weight: 700;
        line-height: 1.15;
        text-transform: uppercase;
      }}

      .term-line {{
        margin-top: 4px;
        font-size: 11px;
        font-weight: 700;
      }}

      .report-title {{
        margin-top: 8px;
        font-size: 18px;
        font-weight: 700;
      }}

      .divider {{
        margin: 12px 0;
        height: 1px;
        background: var(--border);
      }}

      .identity-row {{
        display: table;
        width: 100%;
      }}

      .identity-main, .identity-meta {{
        display: table-cell;
        vertical-align: top;
      }}

      .identity-meta {{
        width: 110px;
        text-align: right;
      }}

      .identity-label, .respondents-label, .control-label, .pager-title {{
        color: var(--muted);
        font-size: 9px;
      }}

      .identity-value {{
        margin-top: 4px;
        font-size: 22px;
        font-weight: 700;
      }}

      .identity-subtext {{
        margin-top: 2px;
        color: var(--muted);
        font-size: 10px;
      }}

      .respondents-value {{
        margin-top: 2px;
        font-size: 13px;
        font-weight: 700;
      }}

      .controls-card, .legend-card, .section-card, .footer-card {{
        border: 1px solid var(--border);
        border-radius: 12px;
        background: white;
      }}

      .controls-card {{
        padding: 10px;
      }}

      .controls-grid {{
        display: table;
        width: 100%;
        table-layout: fixed;
      }}

      .control-field {{
        display: table-cell;
        vertical-align: top;
        padding-right: 8px;
      }}

      .control-field:last-child {{
        padding-right: 0;
      }}

      .control-value {{
        margin-top: 4px;
        border: 1px solid var(--border);
        border-radius: 8px;
        background: var(--surface);
        padding: 7px 10px;
        font-size: 10px;
      }}

      .pager-row {{
        display: table;
        width: 100%;
        margin-top: 10px;
      }}

      .pager-meta {{
        display: table-cell;
        text-align: right;
        color: var(--muted);
        font-size: 10px;
      }}

      .legend-header, .section-header, .footer-header {{
        border-bottom: 1px solid var(--border);
        background: var(--primary-soft);
        padding: 10px 12px;
        font-size: 12px;
        font-weight: 700;
      }}

      .legend-grid {{
        display: table;
        width: 100%;
        table-layout: fixed;
        border-spacing: 8px 0;
        padding: 10px 4px;
      }}

      .legend-item {{
        display: table-cell;
        border-radius: 10px;
        border: 1px solid var(--border);
        padding: 8px 6px;
        text-align: center;
      }}

      .legend-item.primary {{
        background: var(--legend-primary-bg);
        color: var(--legend-primary-text);
      }}

      .legend-item.emerald {{
        background: var(--legend-emerald-bg);
        color: var(--legend-emerald-text);
      }}

      .legend-item.sky {{
        background: var(--legend-sky-bg);
        color: var(--legend-sky-text);
      }}

      .legend-item.amber {{
        background: var(--legend-amber-bg);
        color: var(--legend-amber-text);
      }}

      .legend-item.rose {{
        background: var(--legend-rose-bg);
        color: var(--legend-rose-text);
      }}

      .legend-label {{
        font-size: 9px;
        font-weight: 700;
      }}

      .legend-range {{
        margin-top: 3px;
        font-size: 12px;
        font-weight: 700;
      }}

      .section-card {{
        margin-top: 10px;
        overflow: hidden;
      }}

      .criterion-block {{
        margin: 10px 10px 12px;
        border: 1px solid var(--border);
        border-radius: 10px;
        overflow: hidden;
      }}

      .criterion-title {{
        border-bottom: 1px solid var(--border);
        background: var(--surface-strong);
        padding: 10px 12px;
        font-size: 12px;
        font-weight: 700;
      }}

      table {{
        width: 100%;
        border-collapse: collapse;
      }}

      th, td {{
        border-bottom: 1px solid var(--border);
        padding: 7px 10px;
        vertical-align: top;
      }}

      th {{
        color: var(--primary);
        background: white;
        font-size: 9px;
        font-weight: 700;
        text-align: left;
      }}

      td {{
        font-size: 10px;
      }}

      .numeric, .rating {{
        text-align: right;
        white-space: nowrap;
      }}

      .summary-row {{
        background: var(--primary-soft);
        font-weight: 700;
      }}

      .summary-row .numeric {{
        color: var(--primary);
      }}

      .verdict-primary {{ color: var(--legend-primary-text); }}
      .verdict-emerald {{ color: var(--legend-emerald-text); }}
      .verdict-sky {{ color: var(--legend-sky-text); }}
      .verdict-amber {{ color: var(--legend-amber-text); }}
      .verdict-rose {{ color: var(--legend-rose-text); }}

      .empty-copy {{
        padding: 12px;
        color: var(--muted);
      }}

      .footer-card {{
        margin-top: 10px;
        overflow: hidden;
      }}

      .footer-table th {{
        background: var(--primary-soft);
      }}

      .footer-table td {{
        padding: 9px 12px;
      }}

      .footer-highlight {{
        background: var(--primary-strong);
        color: white;
      }}

      .footer-highlight .muted-inline,
      .footer-highlight .rating {{
        color: white;
      }}

      .muted-inline {{
        display: block;
        margin-top: 4px;
        color: var(--muted);
        font-size: 10px;
      }}
    </style>
  </head>
  <body>
    {page_markup}
  </body>
</html>
        """

    def _summary_pdf_page_markup(
        self,
        *,
        preview: ReportSummaryPreviewResponse,
        payload: ReportGenerateRequest,
        period: ReportSummaryPreviewPeriod,
        period_index: int,
    ) -> str:
        period_detail = period.template_detail
        period_metadata = period_detail.period
        term_segments = [
            period_metadata.school_year_label,
            period_metadata.semester,
            self._assessment_period_label(period_metadata.assessment_period),
        ]
        term_line = ' - '.join(segment for segment in term_segments if segment)
        pager_markup = (
            f"""
<div class="pager-row">
  <div class="pager-title">{escape(period.title)}</div>
  <div class="pager-meta">Template {period_index + 1} of {len(preview.periods)}</div>
</div>
            """
            if len(preview.periods) > 1
            else ''
        )
        identity_subtext_markup = (
            f'<p class="identity-subtext">{escape(preview.identity.subtext)}</p>'
            if preview.identity.subtext
            else ''
        )
        return f"""
<section class="report-page">
  <div class="report-shell">
    <header class="report-header">
      <h1 class="university-name">{escape(preview.university_name.upper())}</h1>
      <p class="term-line">{escape(term_line)}</p>
      <p class="report-title">Evaluation Report</p>
    </header>
    <div class="divider"></div>
    <section class="identity-row">
      <div class="identity-main">
        <p class="identity-label">{escape(preview.identity.label)}</p>
        <p class="identity-value">{escape(preview.identity.value)}</p>
        {identity_subtext_markup}
      </div>
      <div class="identity-meta">
        <p class="respondents-label">Respondents</p>
        <p class="respondents-value">{period_detail.summary.respondents_count}</p>
      </div>
    </section>
    <div class="divider"></div>
    <section class="controls-card">
      {self._summary_pdf_controls_markup(payload)}
      {pager_markup}
    </section>
    <section class="legend-card" style="margin-top: 10px;">
      <div class="legend-header">Rating Scale Legend</div>
      {self._summary_pdf_legend_markup(preview.legend)}
    </section>
    {self._summary_pdf_sections_markup(period)}
    {self._summary_pdf_open_ended_markup(period)}
    {self._summary_pdf_footer_markup(period)}
  </div>
</section>
        """

    def _summary_pdf_controls_markup(self, payload: ReportGenerateRequest) -> str:
        subject_label = self._report_subject_label(payload)
        return f"""
<div class="controls-grid">
  <div class="control-field">
    <div class="control-label">Evaluation Source</div>
    <div class="control-value">{escape(self._source_label(payload.source))}</div>
  </div>
  <div class="control-field">
    <div class="control-label">Subject</div>
    <div class="control-value">{escape(subject_label)}</div>
  </div>
</div>
        """

    def _summary_pdf_legend_markup(self, legend: list[ReportRatingLegendItem]) -> str:
        return (
            '<div class="legend-grid">'
            + ''.join(
                f"""
<div class="legend-item {escape(item.tone)}">
  <div class="legend-label">{escape(item.label)}</div>
  <div class="legend-range">{escape(item.range)}</div>
</div>
            """
                for item in legend
            )
            + '</div>'
        )

    def _summary_pdf_sections_markup(self, period: ReportSummaryPreviewPeriod) -> str:
        sections = period.template_detail.collections.sections
        if not sections:
            return """
<section class="section-card">
  <div class="section-header">Student Evaluation</div>
  <div class="empty-copy">No template-based section data is available for this report.</div>
</section>
            """

        markup: list[str] = []
        for section in sections:
            criteria_markup: list[str] = []
            for criterion_index, criterion in enumerate(section.criteria):
                question_rows: list[str] = []
                for question_index, question in enumerate(criterion.questions):
                    verdict = self._report_verdict_label_for_native_score(
                        question.average_score,
                        section.scale_max,
                    )
                    question_score = escape(
                        self._format_native_score_with_scale(
                            question.average_score,
                            section.scale_max,
                        )
                    )
                    question_verdict_class = escape(self._report_verdict_text_class(verdict))
                    question_verdict_label = escape(verdict or 'Not available')
                    question_rows.append(
                        f"""
<tr>
  <td>{question_index + 1}. {escape(question.prompt)}</td>
  <td class="numeric">{question_score}</td>
  <td class="rating {question_verdict_class}">{question_verdict_label}</td>
</tr>
                        """
                    )

                criterion_verdict = self._report_verdict_label_for_native_score(
                    criterion.average_score,
                    section.scale_max,
                )
                weight_suffix = (
                    ''
                    if criterion.weight_pct is None
                    else f' ({self._format_criterion_weight(criterion.weight_pct)}%)'
                )
                criterion_title = (
                    f'{self._to_roman_numeral(criterion_index + 1)}. '
                    f'{escape(criterion.title)}{escape(weight_suffix)}'
                )
                criterion_score = escape(
                    self._format_native_score_with_scale(
                        criterion.average_score,
                        section.scale_max,
                    )
                )
                criterion_verdict_class = escape(self._report_verdict_text_class(criterion_verdict))
                criterion_verdict_label = escape(criterion_verdict or 'Not available')
                criteria_markup.append(
                    f"""
<div class="criterion-block">
  <div class="criterion-title">{criterion_title}</div>
  <table>
    <thead>
      <tr>
        <th>Question</th>
        <th class="numeric">Score</th>
        <th class="rating">Rating</th>
      </tr>
    </thead>
    <tbody>
      {''.join(question_rows)}
      <tr class="summary-row">
        <td>Section Rating Average</td>
        <td class="numeric">{criterion_score}</td>
        <td class="rating {criterion_verdict_class}">{criterion_verdict_label}</td>
      </tr>
    </tbody>
  </table>
</div>
                    """
                )
            section_content = (
                ''.join(criteria_markup)
                if criteria_markup
                else (
                    '<div class="empty-copy">'
                    'No criterion-level results are available for this section.'
                    '</div>'
                )
            )
            markup.append(
                f"""
<section class="section-card">
  <div class="section-header">{escape(section.label)}</div>
  {section_content}
</section>
                """
            )
        return ''.join(markup)

    def _summary_pdf_open_ended_markup(self, period: ReportSummaryPreviewPeriod) -> str:
        open_ended_questions = [
            question
            for section in period.template_detail.collections.sections
            for question in section.open_ended_questions
        ]
        if not open_ended_questions:
            return """
<section class="section-card">
  <div class="section-header">Open-Ended Questions</div>
  <div class="empty-copy">No open-ended questions are available for the current report view.</div>
</section>
            """

        total_positive = 0
        total_neutral = 0
        total_negative = 0
        rows_markup: list[str] = []
        for question in open_ended_questions:
            positive_count, neutral_count, negative_count = self._open_ended_sentiment_counts(
                question
            )
            total_positive += positive_count
            total_neutral += neutral_count
            total_negative += negative_count
            verdict = self._report_verdict_label_for_normalized_score(
                question.average_qualitative_score
            )
            qualitative_score = escape(
                self._format_qualitative_score(question.average_qualitative_score)
            )
            question_verdict_class = escape(self._report_verdict_text_class(verdict))
            question_verdict_label = escape(verdict or 'Not available')
            rows_markup.append(
                f"""
<tr>
  <td>{escape(question.prompt)}</td>
  <td class="numeric">{positive_count}</td>
  <td class="numeric">{neutral_count}</td>
  <td class="numeric">{negative_count}</td>
  <td class="numeric">{qualitative_score}</td>
  <td class="rating {question_verdict_class}">{question_verdict_label}</td>
</tr>
                """
            )

        overall_qualitative_score = period.template_detail.summary.qualitative_score
        overall_verdict = self._report_verdict_label_for_normalized_score(overall_qualitative_score)
        overall_score = escape(self._format_qualitative_score(overall_qualitative_score))
        overall_verdict_class = escape(self._report_verdict_text_class(overall_verdict))
        overall_verdict_label = escape(overall_verdict or 'Not available')
        return f"""
<section class="section-card">
  <div class="section-header">Open-Ended Questions</div>
  <table>
    <thead>
      <tr>
        <th>Comments</th>
        <th class="numeric">Positive</th>
        <th class="numeric">Neutral</th>
        <th class="numeric">Negative</th>
        <th class="numeric">Score</th>
        <th class="rating">Result</th>
      </tr>
    </thead>
    <tbody>
      {''.join(rows_markup)}
      <tr class="summary-row">
        <td>Comment Rating Average</td>
        <td class="numeric">{total_positive}</td>
        <td class="numeric">{total_neutral}</td>
        <td class="numeric">{total_negative}</td>
        <td class="numeric">{overall_score}</td>
        <td class="rating {overall_verdict_class}">{overall_verdict_label}</td>
      </tr>
    </tbody>
  </table>
</section>
        """

    def _summary_pdf_footer_markup(self, period: ReportSummaryPreviewPeriod) -> str:
        summary = period.template_detail.summary
        rows = [
            (
                f'Overall Quantitative Score ({round(summary.numerical_weight * 100)}%)',
                self._format_normalized_score(summary.overall_numerical_score),
                self._report_verdict_label_for_normalized_score(summary.overall_numerical_score),
                '',
                False,
            ),
            (
                f'Overall Qualitative Score ({round(summary.qualitative_weight * 100)}%)',
                self._format_qualitative_score(summary.qualitative_score),
                self._report_verdict_label_for_normalized_score(summary.qualitative_score),
                (
                    'Dominant sentiment: '
                    f'{self._format_dominant_sentiment(summary.dominant_sentiment)}'
                ),
                False,
            ),
            (
                'Overall Evaluation Score',
                self._format_normalized_score(summary.overall_evaluation_score),
                self._report_verdict_label_for_normalized_score(summary.overall_evaluation_score),
                '',
                True,
            ),
        ]
        rows_markup_parts: list[str] = []
        for title, score, verdict, context, highlighted in rows:
            verdict_class = escape(self._report_verdict_text_class(verdict))
            verdict_label = escape(verdict or 'Not available')
            context_markup = (
                f'<span class="muted-inline">{escape(context)}</span>' if context else ''
            )
            rows_markup_parts.append(
                f"""
<tr class="{'footer-highlight' if highlighted else ''}">
  <td>
    {escape(title)}
    {context_markup}
  </td>
  <td class="numeric">{escape(score)}</td>
  <td class="rating {verdict_class}">{verdict_label}</td>
</tr>
            """
            )
        rows_markup = ''.join(rows_markup_parts)
        return f"""
<section class="footer-card">
  <div class="footer-header">Evaluation Result</div>
  <table class="footer-table">
    <thead>
      <tr>
        <th>Evaluation Result</th>
        <th class="numeric">Score</th>
        <th class="rating">Rating</th>
      </tr>
    </thead>
    <tbody>
      {rows_markup}
    </tbody>
  </table>
</section>
        """

    async def _build_data_export_xlsx(
        self,
        *,
        user: User,
        role_name: RoleName,
        payload: ReportGenerateRequest,
        runs: list[object],
        selected_subjects: list[str],
    ) -> bytes:
        live_runs = [resolved for resolved in runs if resolved.period is not None]
        historical_runs = [
            resolved
            for resolved in runs
            if resolved.run is not None and resolved.run.timeframe.source_archive_id is not None
        ]
        submissions = await self._load_matching_submissions(
            period_ids=[
                int(resolved.period.id) for resolved in live_runs if resolved.period is not None
            ],
            scope=payload.scope,
            user=user,
            role_name=role_name,
            faculty_user_id=payload.faculty_user_id,
            department_id=payload.department_id,
            all_departments=payload.all_departments,
            source=payload.source,
            subjects=selected_subjects,
        )
        historical_records = await self._load_matching_historical_records(
            archive_ids=[
                int(resolved.run.timeframe.source_archive_id)
                for resolved in historical_runs
                if resolved.run is not None and resolved.run.timeframe.source_archive_id is not None
            ],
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
        first_sheet = workbook.active
        if submissions:
            first_sheet.title = 'Raw Evaluation Results'
            faculty_map = await self._faculty_and_department_maps(submissions)
            self._populate_raw_sheet(first_sheet, submissions=submissions, faculty_map=faculty_map)
        elif historical_records:
            first_sheet.title = 'Raw Evaluation Results'
            await self._populate_historical_raw_sheet(first_sheet, records=historical_records)
        summary_sheet = workbook.create_sheet('Summary and Analysis')
        if submissions and historical_records:
            historical_sheet = workbook.create_sheet('Historical Evaluation Results')
            await self._populate_historical_raw_sheet(historical_sheet, records=historical_records)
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
        self._apply_compact_raw_sheet_layout(sheet)

    async def _populate_historical_raw_sheet(
        self,
        sheet,
        *,
        records: list[HistoricalEvaluationRecord],
    ) -> None:
        structures_by_archive = {
            int(record.archive_id): load_historical_template_structure(record.archive)
            for record in records
        }
        question_columns = self._historical_question_columns(
            records=records,
            structures_by_archive=structures_by_archive,
        )
        headers = [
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

        faculty_map = await self._historical_faculty_and_department_map(records)
        subject_map = await self._subject_map(
            [int(record.subject_id) for record in records if record.subject_id is not None]
        )

        for record in records:
            faculty_meta = faculty_map.get(int(record.faculty_user_id), {})
            subject_meta = (
                subject_map.get(int(record.subject_id), {}) if record.subject_id is not None else {}
            )
            item_map = self._historical_record_item_map(
                record=record,
                question_columns=question_columns,
                structures_by_archive=structures_by_archive,
            )
            row = [
                getattr(record.archive, 'academic_year_label', None) or '—',
                getattr(record.archive, 'semester_label', None) or '—',
                '—',
                'Student',
                faculty_meta.get('faculty_name')
                or self._historical_faculty_name(record)
                or f'Faculty {record.faculty_user_id}',
                record.resolved_department_label
                or record.department_label
                or faculty_meta.get('department_name')
                or '—',
                subject_meta.get('code') or '—',
                subject_meta.get('name') or record.subject_title or '—',
                self._format_timestamp(record.registered_on),
                *[item_map.get(column.key, '') for column in question_columns],
            ]
            sheet.append(row)

        self._autosize_columns(sheet)
        self._apply_compact_raw_sheet_layout(sheet)

    def _historical_question_columns(
        self,
        *,
        records: list[HistoricalEvaluationRecord],
        structures_by_archive: dict[int, object],
    ) -> list[_QuestionColumn]:
        columns: list[_QuestionColumn] = []
        seen: set[str] = set()
        for record in records:
            structure = structures_by_archive.get(int(record.archive_id))
            if structure is None:
                continue
            for question in structure.questions:
                prompt = str(question.prompt or '').strip()
                if not prompt:
                    continue
                key = (
                    f'id:{question.template_question_id}'
                    if question.template_question_id is not None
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

    def _historical_record_item_map(
        self,
        *,
        record: HistoricalEvaluationRecord,
        question_columns: list[_QuestionColumn],
        structures_by_archive: dict[int, object],
    ) -> dict[str, object]:
        header_keys = {column.key for column in question_columns}
        values: dict[str, object] = {}
        structure = structures_by_archive.get(int(record.archive_id))
        if structure is not None:
            questions_by_section = section_question_map(structure)
            for section in record.sections:
                questions = questions_by_section.get(int(section.section_number), ())
                rating_values = self._parse_historical_rating_values(section.rating_values_csv)
                for question, rating_value in zip(questions, rating_values, strict=False):
                    key = f'id:{question.template_question_id}'
                    if key in header_keys:
                        values[key] = rating_value
        for response in record.open_responses:
            prompt = str(response.question_prompt_snapshot or '').strip()
            key = (
                f'id:{response.template_question_id}'
                if response.template_question_id is not None
                else f'prompt:{self._normalize_subject_value(prompt)}'
            )
            if key in header_keys:
                values[key] = response.response_text
        return {column.key: values.get(column.key, '') for column in question_columns}

    async def _historical_faculty_and_department_map(
        self,
        records: list[HistoricalEvaluationRecord],
    ) -> dict[int, dict[str, str | None]]:
        faculty_ids = sorted(
            {
                int(record.faculty_user_id)
                for record in records
                if record.faculty_user_id is not None
            }
        )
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

    def _historical_faculty_name(self, record: HistoricalEvaluationRecord) -> str | None:
        full_name = ' '.join(
            part
            for part in (
                str(record.faculty_first_name or '').strip(),
                str(record.faculty_last_name or '').strip(),
            )
            if part
        ).strip()
        return full_name or None

    def _parse_historical_rating_values(self, value: str) -> list[int]:
        parts = [part.strip() for part in value.split(',')]
        return [int(part) for part in parts if part]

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
        sheet['B2'] = (
            (self._enum_value(payload.scope) or ReportScope.SELF.value).replace('_', ' ').title()
        )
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

    def _apply_compact_raw_sheet_layout(self, sheet) -> None:
        sheet.row_dimensions[1].height = 18
        for cell in sheet[1]:
            cell.alignment = Alignment(horizontal='left', vertical='center', wrap_text=False)

        for row_index in range(2, sheet.max_row + 1):
            sheet.row_dimensions[row_index].height = 16
            for cell in sheet[row_index]:
                cell.alignment = Alignment(vertical='center', wrap_text=False)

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
            identity_label = (
                'Department Head'
                if role_name == RoleName.DEPARTMENT_HEAD and int(target_user.id) == int(user.id)
                else 'Faculty Name'
            )
            return (identity_label, scope.faculty_name, scope.department_name)
        if self._enum_matches(payload.scope, ReportScope.DEPARTMENT):
            if payload.all_departments:
                return (
                    'Department',
                    'All Departments',
                    'University-wide department breakdown',
                )
            department_scope_id = await self._resolve_department_scope_id(
                user=user,
                role_name=role_name,
                department_id=payload.department_id,
            )
            department_name = await self.session.scalar(
                select(Department.name).where(Department.id == department_scope_id)
            )
            return ('Department', department_name or 'Department report', None)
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

    def _report_subject_label(self, payload: ReportGenerateRequest) -> str:
        selected_subjects = self._effective_subject_filters(payload)
        if self._enum_matches(payload.scope, ReportScope.SELF) and selected_subjects:
            return ', '.join(selected_subjects)
        return 'Overall'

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

    def _resolved_period_title(self, resolved) -> str:
        if resolved.run is None:
            return 'Unknown Period'
        if resolved.period is not None:
            return self._period_title(resolved.period)
        _period_label, school_year_label, semester_label = self._resolved_timeframe_labels(resolved)
        assessment_period = self._resolved_assessment_period(resolved)
        fragments = [school_year_label]
        if semester_label:
            fragments.append(semester_label)
        if assessment_period:
            fragments.append(self._assessment_period_label(assessment_period))
        return ' · '.join(fragment for fragment in fragments if fragment) or 'Historical Evaluation'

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

    def _report_rating_legend(self) -> list[ReportRatingLegendItem]:
        return [item.model_copy() for item in _REPORT_RESULTS_RATING_SCALE_LEGEND]

    def _format_native_score(self, value: float | None) -> str:
        if value is None:
            return '—'
        formatted = f'{value:.2f}'
        if formatted.endswith('.00'):
            return f'{value:.1f}'
        if formatted.endswith('0'):
            return formatted[:-1]
        return formatted

    def _format_native_score_with_scale(self, value: float | None, scale_max: float | None) -> str:
        if value is None:
            return '—'
        if scale_max is None:
            return self._format_native_score(value)
        return f'{self._format_native_score(value)} / {self._format_native_score(scale_max)}'

    def _format_displayed_dashboard_score(self, value: float | None) -> str:
        if value is None:
            return '--'
        return f'{value:.1f}'.replace('.0', '')

    def _format_normalized_score(self, value: float | None) -> str:
        if value is None:
            return '--'
        return self._format_displayed_dashboard_score(value * 100)

    def _format_qualitative_score(self, value: float | None) -> str:
        if value is None:
            return '—'
        return f'{self._format_native_score(value)} / 1.0'

    def _normalize_native_score_to_five_point_scale(
        self,
        value: float | None,
        scale_max: float | None,
    ) -> float | None:
        if value is None or scale_max is None or scale_max <= 1:
            return None
        if scale_max == 5:
            return value
        return 1 + ((value - 1) / (scale_max - 1)) * 4

    def _report_verdict_label(self, score_on_five_point_scale: float | None) -> str | None:
        if score_on_five_point_scale is None:
            return None
        for item in _REPORT_RESULTS_RATING_SCALE_LEGEND:
            minimum = float(item.range.split(' - ', 1)[0])
            if score_on_five_point_scale >= minimum:
                return item.label
        return _REPORT_RESULTS_RATING_SCALE_LEGEND[-1].label

    def _report_verdict_label_for_native_score(
        self,
        value: float | None,
        scale_max: float | None,
    ) -> str | None:
        return self._report_verdict_label(
            self._normalize_native_score_to_five_point_scale(value, scale_max)
        )

    def _report_verdict_label_for_normalized_score(self, value: float | None) -> str | None:
        if value is None:
            return None
        return self._report_verdict_label(1 + value * 4)

    def _report_verdict_text_class(self, label: str | None) -> str:
        tone = next(
            (item.tone for item in _REPORT_RESULTS_RATING_SCALE_LEGEND if item.label == label),
            'primary',
        )
        return f'verdict-{tone}'

    def _open_ended_sentiment_counts(self, question) -> tuple[int, int, int]:
        counts = getattr(question, 'sentiment_counts', None)
        if counts is not None:
            return int(counts.positive), int(counts.neutral), int(counts.negative)

        positive = 0
        neutral = 0
        negative = 0
        for response in getattr(question, 'responses', []):
            sentiment = str(response.sentiment_label or '').strip().lower()
            if sentiment == 'positive':
                positive += 1
            elif sentiment == 'neutral':
                neutral += 1
            elif sentiment == 'negative':
                negative += 1
        return positive, neutral, negative

    def _format_criterion_weight(self, value: float) -> str:
        return f'{value:.2f}'.rstrip('0').rstrip('.')

    def _format_dominant_sentiment(self, value: str | None) -> str:
        if not value:
            return 'Not available'
        return str(value).replace('_', ' ').title()

    def _to_roman_numeral(self, value: int) -> str:
        numerals: list[tuple[int, str]] = [
            (1000, 'M'),
            (900, 'CM'),
            (500, 'D'),
            (400, 'CD'),
            (100, 'C'),
            (90, 'XC'),
            (50, 'L'),
            (40, 'XL'),
            (10, 'X'),
            (9, 'IX'),
            (5, 'V'),
            (4, 'IV'),
            (1, 'I'),
        ]
        remaining = value
        parts: list[str] = []
        for numeric_value, numeral in numerals:
            while remaining >= numeric_value:
                parts.append(numeral)
                remaining -= numeric_value
        return ''.join(parts) or str(value)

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
