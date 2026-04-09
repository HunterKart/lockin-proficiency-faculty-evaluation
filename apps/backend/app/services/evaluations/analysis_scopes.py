from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.models.academic import SchoolTerm
from app.models.evaluations import EvaluationPeriod
from app.models.evaluations_analysis import (
    AnalysisScopeLevel,
    AnalysisScopeSourceKind,
    EvaluationAnalysisScope,
    EvaluationAnalysisScopeSource,
)
from app.models.historical_evaluations import HistoricalEvaluationArchive
from app.services.evaluations.analysis_runs import _period_labels
from app.services.evaluations.base import BaseEvaluationService


@dataclass(frozen=True, slots=True)
class AnalysisScopeRef:
    scope_id: int
    scope_level: AnalysisScopeLevel
    academic_year_label: str
    semester_label: str | None
    assessment_period_label: str | None
    scope_label: str


class EvaluationAnalysisScopeService(BaseEvaluationService):
    async def get_or_create_scope(
        self,
        *,
        university_id: int,
        scope_level: AnalysisScopeLevel,
        academic_year_label: str,
        semester_label: str | None = None,
        assessment_period_label: str | None = None,
    ) -> EvaluationAnalysisScope:
        normalized_semester = self.normalize_optional_label(semester_label)
        normalized_assessment = self.normalize_optional_label(assessment_period_label)
        row = await self.session.scalar(
            select(EvaluationAnalysisScope).where(
                EvaluationAnalysisScope.university_id == university_id,
                EvaluationAnalysisScope.scope_level == scope_level,
                EvaluationAnalysisScope.academic_year_label == academic_year_label.strip(),
                EvaluationAnalysisScope.semester_label == normalized_semester,
                EvaluationAnalysisScope.assessment_period == normalized_assessment,
            )
        )
        if row is not None:
            return row

        row = EvaluationAnalysisScope(
            university_id=university_id,
            scope_level=scope_level,
            academic_year_label=academic_year_label.strip(),
            semester_label=normalized_semester,
            assessment_period=normalized_assessment,
        )
        self.session.add(row)
        await self.session.flush()
        return row

    async def ensure_period_scope_sources(self, *, period_id: int) -> list[AnalysisScopeRef]:
        period = await self.session.scalar(
            select(EvaluationPeriod)
            .options(selectinload(EvaluationPeriod.term).selectinload(SchoolTerm.school_year))
            .where(EvaluationPeriod.id == period_id)
        )
        if period is None:
            return []

        _period_label, academic_year_label, semester_label = _period_labels(period)
        if not academic_year_label or not semester_label:
            return []

        period_scope = await self.get_or_create_scope(
            university_id=int(period.university_id),
            scope_level=AnalysisScopeLevel.PERIOD,
            academic_year_label=academic_year_label,
            semester_label=semester_label,
            assessment_period_label=period.assessment_period,
        )
        semester_scope = await self.get_or_create_scope(
            university_id=int(period.university_id),
            scope_level=AnalysisScopeLevel.SEMESTER,
            academic_year_label=academic_year_label,
            semester_label=semester_label,
        )
        academic_year_scope = await self.get_or_create_scope(
            university_id=int(period.university_id),
            scope_level=AnalysisScopeLevel.ACADEMIC_YEAR,
            academic_year_label=academic_year_label,
        )
        for scope in (period_scope, semester_scope, academic_year_scope):
            await self._ensure_scope_source(
                scope_id=int(scope.id),
                source_kind=AnalysisScopeSourceKind.LIVE_PERIOD,
                period_id=int(period.id),
            )
        return [
            self.serialize_scope(scope=period_scope),
            self.serialize_scope(scope=semester_scope),
            self.serialize_scope(scope=academic_year_scope),
        ]

    async def ensure_historical_archive_scope_sources(
        self,
        *,
        archive_id: int,
    ) -> list[AnalysisScopeRef]:
        archive = await self.session.get(HistoricalEvaluationArchive, archive_id)
        if archive is None:
            return []

        native_scope = await self.get_or_create_scope(
            university_id=int(archive.university_id),
            scope_level=archive.scope_level,
            academic_year_label=archive.academic_year_label,
            semester_label=self.optional_label_from_db(archive.semester_label),
            assessment_period_label=self.optional_label_from_db(archive.assessment_period_label),
        )
        scopes = [native_scope]
        if archive.scope_level is AnalysisScopeLevel.PERIOD:
            scopes.append(
                await self.get_or_create_scope(
                    university_id=int(archive.university_id),
                    scope_level=AnalysisScopeLevel.SEMESTER,
                    academic_year_label=archive.academic_year_label,
                    semester_label=self.optional_label_from_db(archive.semester_label),
                )
            )
            scopes.append(
                await self.get_or_create_scope(
                    university_id=int(archive.university_id),
                    scope_level=AnalysisScopeLevel.ACADEMIC_YEAR,
                    academic_year_label=archive.academic_year_label,
                )
            )
        elif archive.scope_level is AnalysisScopeLevel.SEMESTER:
            scopes.append(
                await self.get_or_create_scope(
                    university_id=int(archive.university_id),
                    scope_level=AnalysisScopeLevel.ACADEMIC_YEAR,
                    academic_year_label=archive.academic_year_label,
                )
            )

        for scope in scopes:
            await self._ensure_scope_source(
                scope_id=int(scope.id),
                source_kind=AnalysisScopeSourceKind.HISTORICAL_ARCHIVE,
                historical_archive_id=int(archive.id),
            )
        return [self.serialize_scope(scope=scope) for scope in scopes]

    async def resolve_scope(
        self,
        *,
        university_id: int,
        scope_id: int,
    ) -> EvaluationAnalysisScope | None:
        return await self.session.scalar(
            select(EvaluationAnalysisScope).where(
                EvaluationAnalysisScope.id == scope_id,
                EvaluationAnalysisScope.university_id == university_id,
            )
        )

    async def find_overlap_scope_source_ids(
        self,
        *,
        university_id: int,
        scope_level: AnalysisScopeLevel,
        academic_year_label: str,
        semester_label: str | None = None,
        assessment_period_label: str | None = None,
        exclude_historical_archive_id: int | None = None,
    ) -> list[int]:
        scope = await self.session.scalar(
            select(EvaluationAnalysisScope).where(
                EvaluationAnalysisScope.university_id == university_id,
                EvaluationAnalysisScope.scope_level == scope_level,
                EvaluationAnalysisScope.academic_year_label == academic_year_label.strip(),
                EvaluationAnalysisScope.semester_label
                == self.normalize_optional_label(semester_label),
                EvaluationAnalysisScope.assessment_period
                == self.normalize_optional_label(assessment_period_label),
            )
        )
        if scope is None:
            return []

        stmt = select(EvaluationAnalysisScopeSource.id).where(
            EvaluationAnalysisScopeSource.scope_id == scope.id
        )
        if exclude_historical_archive_id is not None:
            stmt = stmt.where(
                (EvaluationAnalysisScopeSource.historical_archive_id.is_(None))
                | (
                    EvaluationAnalysisScopeSource.historical_archive_id
                    != exclude_historical_archive_id
                )
            )
        rows = (await self.session.execute(stmt)).scalars().all()
        return [int(row_id) for row_id in rows]

    async def scope_sources_for_scope(
        self,
        *,
        scope_id: int,
    ) -> list[EvaluationAnalysisScopeSource]:
        rows = (
            await self.session.execute(
                select(EvaluationAnalysisScopeSource)
                .options(
                    selectinload(EvaluationAnalysisScopeSource.period)
                    .selectinload(EvaluationPeriod.term)
                    .selectinload(SchoolTerm.school_year)
                )
                .where(EvaluationAnalysisScopeSource.scope_id == scope_id)
                .order_by(EvaluationAnalysisScopeSource.id.asc())
            )
        ).scalars()
        return list(rows.all())

    async def scope_refs_for_historical_archive(
        self,
        *,
        archive_id: int,
    ) -> list[AnalysisScopeRef]:
        scopes = (
            await self.session.execute(
                select(EvaluationAnalysisScope)
                .join(
                    EvaluationAnalysisScopeSource,
                    EvaluationAnalysisScopeSource.scope_id == EvaluationAnalysisScope.id,
                )
                .where(EvaluationAnalysisScopeSource.historical_archive_id == archive_id)
                .order_by(
                    EvaluationAnalysisScope.scope_level.asc(),
                    EvaluationAnalysisScope.academic_year_label.asc(),
                    EvaluationAnalysisScope.semester_label.asc(),
                    EvaluationAnalysisScope.assessment_period.asc(),
                    EvaluationAnalysisScope.id.asc(),
                )
            )
        ).scalars()
        return [self.serialize_scope(scope=scope) for scope in scopes.all()]

    def serialize_scope(self, *, scope: EvaluationAnalysisScope) -> AnalysisScopeRef:
        return AnalysisScopeRef(
            scope_id=int(scope.id),
            scope_level=scope.scope_level,
            academic_year_label=scope.academic_year_label,
            semester_label=self.optional_label_from_db(scope.semester_label),
            assessment_period_label=self.optional_label_from_db(scope.assessment_period),
            scope_label=self.build_scope_label(
                scope_level=scope.scope_level,
                academic_year_label=scope.academic_year_label,
                semester_label=self.optional_label_from_db(scope.semester_label),
                assessment_period_label=self.optional_label_from_db(scope.assessment_period),
            ),
        )

    async def _ensure_scope_source(
        self,
        *,
        scope_id: int,
        source_kind: AnalysisScopeSourceKind,
        period_id: int | None = None,
        historical_archive_id: int | None = None,
    ) -> EvaluationAnalysisScopeSource:
        stmt = select(EvaluationAnalysisScopeSource).where(
            EvaluationAnalysisScopeSource.scope_id == scope_id,
            EvaluationAnalysisScopeSource.source_kind == source_kind,
        )
        if source_kind is AnalysisScopeSourceKind.LIVE_PERIOD:
            stmt = stmt.where(EvaluationAnalysisScopeSource.period_id == period_id)
        else:
            stmt = stmt.where(
                EvaluationAnalysisScopeSource.historical_archive_id == historical_archive_id
            )
        row = await self.session.scalar(stmt)
        if row is not None:
            return row

        row = EvaluationAnalysisScopeSource(
            scope_id=scope_id,
            source_kind=source_kind,
            period_id=period_id,
            historical_archive_id=historical_archive_id,
        )
        self.session.add(row)
        await self.session.flush()
        return row

    @staticmethod
    def normalize_optional_label(value: str | None) -> str:
        return str(value or '').strip()

    @staticmethod
    def optional_label_from_db(value: str | None) -> str | None:
        normalized = str(value or '').strip()
        return normalized or None

    @classmethod
    def build_scope_label(
        cls,
        *,
        scope_level: AnalysisScopeLevel,
        academic_year_label: str,
        semester_label: str | None = None,
        assessment_period_label: str | None = None,
    ) -> str:
        fragments = [academic_year_label.strip()]
        if (
            scope_level in {AnalysisScopeLevel.PERIOD, AnalysisScopeLevel.SEMESTER}
            and semester_label
        ):
            fragments.append(semester_label.strip())
        if scope_level is AnalysisScopeLevel.PERIOD and assessment_period_label:
            fragments.append(assessment_period_label.strip().replace('_', ' ').title())
        return ' · '.join(fragment for fragment in fragments if fragment)


__all__ = ['AnalysisScopeRef', 'EvaluationAnalysisScopeService']
