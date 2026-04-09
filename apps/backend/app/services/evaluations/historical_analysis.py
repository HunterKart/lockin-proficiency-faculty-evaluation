from __future__ import annotations

from collections import defaultdict

from sqlalchemy import delete, select
from sqlalchemy.orm import selectinload

from app.core.timezone import now
from app.models.academic import SubjectOffering
from app.models.evaluations_analysis import (
    AnalysisKeyphraseSentimentSource,
    AnalysisSentimentLabel,
    AnalysisSource,
)
from app.models.historical_evaluations import (
    HistoricalEvaluationAnalysisKeyphrase,
    HistoricalEvaluationAnalysisResponse,
    HistoricalEvaluationAnalysisStatus,
    HistoricalEvaluationArchive,
    HistoricalEvaluationLinkageStatus,
    HistoricalEvaluationRecord,
)
from app.models.role import Role, RoleName
from app.models.user import User
from app.models.user_role import UserRole
from app.services.evaluations.analysis_ingestion import EvaluationAnalysisIngestionService
from app.services.evaluations.base import BaseEvaluationService


class HistoricalEvaluationAnalysisService(BaseEvaluationService):
    async def analyze_archive(
        self,
        *,
        archive_id: int,
        relink_before_analysis: bool = True,
    ) -> HistoricalEvaluationArchive | None:
        archive = await self._load_archive(archive_id=archive_id)
        if archive is None:
            return None

        archive.analysis_status = HistoricalEvaluationAnalysisStatus.ANALYZING
        archive.analysis_error_summary = None
        self.session.add(archive)
        await self.session.flush()

        try:
            links_changed = False
            if relink_before_analysis:
                links_changed = await self.relink_archive(archive=archive)

            await self._reset_archive_analysis(archive_id=int(archive.id))
            await self._persist_archive_qualitative_analysis(archive=archive)
            archive.analysis_status = HistoricalEvaluationAnalysisStatus.ANALYZED
            archive.analysis_error_summary = None
            archive.analyzed_at = now()
            self.session.add(archive)
            await self.session.commit()
            if links_changed:
                archive = await self._load_archive(archive_id=int(archive.id))
            return archive
        except Exception as exc:
            await self.session.rollback()
            archive = await self._load_archive(archive_id=archive_id)
            if archive is None:
                raise
            archive.analysis_status = HistoricalEvaluationAnalysisStatus.FAILED
            archive.analysis_error_summary = [
                {
                    'stage': 'historical_analysis',
                    'code': 'historical_analysis_failed',
                    'message': str(exc),
                    'exception_type': type(exc).__name__,
                }
            ]
            self.session.add(archive)
            await self.session.commit()
            raise

    async def reconcile_university_archives(self, *, university_id: int) -> list[int]:
        archive_ids = (
            (
                await self.session.execute(
                    select(HistoricalEvaluationArchive.id).where(
                        HistoricalEvaluationArchive.university_id == university_id
                    )
                )
            )
            .scalars()
            .all()
        )
        updated_ids: list[int] = []
        for archive_id in archive_ids:
            archive = await self.analyze_archive(archive_id=int(archive_id))
            if archive is not None:
                updated_ids.append(int(archive.id))
        return updated_ids

    async def relink_archive(
        self,
        *,
        archive: HistoricalEvaluationArchive | None = None,
        archive_id: int | None = None,
    ) -> bool:
        working_archive = archive
        if working_archive is None:
            if archive_id is None:
                raise ValueError('archive or archive_id is required')
            working_archive = await self._load_archive(archive_id=archive_id)
        if working_archive is None:
            return False

        students_by_school_id = await self._load_students_by_school_id(
            university_id=int(working_archive.university_id)
        )
        faculty_by_school_id = await self._load_faculty_by_school_id(
            university_id=int(working_archive.university_id)
        )
        faculty_by_full_name = await self._load_faculty_by_full_name(
            university_id=int(working_archive.university_id)
        )
        offerings_by_edp_code = await self._load_subject_offerings_by_edp_code(
            university_id=int(working_archive.university_id)
        )

        changed = False
        for record in working_archive.records:
            student_key = self._normalized_key(record.student_school_id)
            if record.student_user_id is None and student_key is not None:
                student = students_by_school_id.get(student_key)
                if student is not None:
                    record.student_user_id = int(student.id)
                    changed = True

            if record.faculty_user_id is None:
                faculty = None
                faculty_key = self._normalized_key(record.faculty_school_id)
                if faculty_key is not None:
                    faculty = faculty_by_school_id.get(faculty_key)
                if faculty is None:
                    faculty_name_key = self._normalized_key(
                        self._full_name(record.faculty_first_name, record.faculty_last_name)
                    )
                    if faculty_name_key is not None:
                        faculty = faculty_by_full_name.get(faculty_name_key)
                if faculty is not None:
                    record.faculty_user_id = int(faculty.id)
                    changed = True

            if record.subject_offering_id is None:
                offering_key = self._normalized_key(record.subject_offering_edp_code)
                offering = (
                    offerings_by_edp_code.get(offering_key) if offering_key is not None else None
                )
                if offering is not None:
                    record.subject_offering_id = int(offering.id)
                    record.subject_id = int(offering.subject_id)
                    changed = True
            elif record.subject_id is None:
                offering = await self.session.get(SubjectOffering, record.subject_offering_id)
                if offering is not None:
                    record.subject_id = int(offering.subject_id)
                    changed = True

        self._refresh_linkage_status(archive=working_archive)
        self.session.add(working_archive)
        await self.session.flush()
        return changed

    async def _persist_archive_qualitative_analysis(
        self,
        *,
        archive: HistoricalEvaluationArchive,
    ) -> None:
        ingestion_service = EvaluationAnalysisIngestionService(
            session=self.session,
            settings=self.settings,
        )
        sentiment_service = None
        keyphrase_service = None

        open_response_rows = [
            response
            for record in archive.records
            for response in sorted(record.open_responses, key=lambda item: int(item.response_order))
        ]
        for open_response in open_response_rows:
            record = open_response.record
            row = HistoricalEvaluationAnalysisResponse(
                archive_id=int(archive.id),
                record_id=int(record.id),
                open_response_id=int(open_response.id),
                template_question_id=open_response.template_question_id,
                faculty_user_id=record.faculty_user_id,
                subject_id=record.subject_id,
                subject_offering_id=record.subject_offering_id,
                raw_text='',
                skipped=False,
                truncated=False,
            )
            prepared_text = ingestion_service._preprocess_open_ended_text(
                open_response.response_text
            )
            row.raw_text = str(prepared_text['raw_text'])
            row.skipped = bool(prepared_text['skipped'])
            row.skip_reason = prepared_text['skip_reason']

            if row.skipped:
                self.session.add(row)
                continue

            if sentiment_service is None:
                from app.services.evaluations.analysis_sentiment import (
                    AuthoritativeSentimentService,
                )

                sentiment_service = AuthoritativeSentimentService.from_settings(
                    settings=self.settings
                )

            prepared_for_model = sentiment_service.prepare_text(row.raw_text)
            row.raw_text = prepared_for_model.text
            row.truncated = prepared_for_model.truncated
            sentiment_result = sentiment_service.analyze(
                row.raw_text,
                metadata={
                    'archive_id': int(archive.id),
                    'open_response_id': int(open_response.id),
                },
            )
            ingestion_service._apply_authoritative_sentiment(row=row, result=sentiment_result)

            if keyphrase_service is None:
                from app.services.evaluations.analysis_keyphrases import (
                    AnalysisKeyphraseService,
                )

                keyphrase_service = AnalysisKeyphraseService.from_settings(
                    settings=self.settings,
                    sentiment_service=sentiment_service,
                )
            for index, keyphrase_result in enumerate(
                keyphrase_service.analyze_answer(
                    row.raw_text,
                    parent_sentiment_label=row.sentiment_label.value,
                    metadata={
                        'archive_id': int(archive.id),
                        'open_response_id': int(open_response.id),
                    },
                )
            ):
                row.keyphrases.append(
                    HistoricalEvaluationAnalysisKeyphrase(
                        keyphrase_index=index,
                        keyphrase_text=keyphrase_result.keyphrase_text,
                        normalized_keyphrase=keyphrase_result.normalized_keyphrase,
                        sentiment_source=AnalysisKeyphraseSentimentSource(
                            keyphrase_result.sentiment_source
                        ),
                        sentiment_label=AnalysisSentimentLabel(keyphrase_result.sentiment_label),
                        analysis_source=(
                            AnalysisSource(keyphrase_result.analysis_source)
                            if keyphrase_result.analysis_source is not None
                            else None
                        ),
                        confidence_score=(
                            ingestion_service._quantize_probability(
                                keyphrase_result.confidence_score
                            )
                            if keyphrase_result.confidence_score is not None
                            else None
                        ),
                        low_confidence=keyphrase_result.low_confidence,
                    )
                )
            self.session.add(row)

        await self.session.flush()

    async def _reset_archive_analysis(self, *, archive_id: int) -> None:
        await self.session.execute(
            delete(HistoricalEvaluationAnalysisKeyphrase).where(
                HistoricalEvaluationAnalysisKeyphrase.qualitative_response_id.in_(
                    select(HistoricalEvaluationAnalysisResponse.id).where(
                        HistoricalEvaluationAnalysisResponse.archive_id == archive_id
                    )
                )
            )
        )
        await self.session.execute(
            delete(HistoricalEvaluationAnalysisResponse).where(
                HistoricalEvaluationAnalysisResponse.archive_id == archive_id
            )
        )

    async def _load_archive(self, *, archive_id: int) -> HistoricalEvaluationArchive | None:
        return await self.session.scalar(
            select(HistoricalEvaluationArchive)
            .options(
                selectinload(HistoricalEvaluationArchive.records).selectinload(
                    HistoricalEvaluationRecord.open_responses
                )
            )
            .where(HistoricalEvaluationArchive.id == archive_id)
        )

    def _refresh_linkage_status(self, *, archive: HistoricalEvaluationArchive) -> None:
        total_rows = len(archive.records)
        unmatched_student_count = sum(
            1 for record in archive.records if record.student_user_id is None
        )
        unmatched_faculty_count = sum(
            1 for record in archive.records if record.faculty_user_id is None
        )
        unmatched_subject_offering_count = sum(
            1 for record in archive.records if record.subject_offering_id is None
        )
        fully_linked_rows = sum(
            1
            for record in archive.records
            if record.student_user_id is not None
            and record.faculty_user_id is not None
            and record.subject_offering_id is not None
        )
        archive.unmatched_student_count = unmatched_student_count
        archive.unmatched_faculty_count = unmatched_faculty_count
        archive.unmatched_subject_offering_count = unmatched_subject_offering_count
        if total_rows and fully_linked_rows == total_rows:
            archive.linkage_status = HistoricalEvaluationLinkageStatus.FULLY_LINKED
        elif fully_linked_rows:
            archive.linkage_status = HistoricalEvaluationLinkageStatus.PARTIALLY_LINKED
        else:
            archive.linkage_status = HistoricalEvaluationLinkageStatus.UNLINKED

    async def _load_students_by_school_id(self, *, university_id: int) -> dict[str, User]:
        result = await self.session.execute(
            select(User)
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(
                User.university_id == university_id,
                User.is_active.is_(True),
                Role.name == RoleName.STUDENT.value,
            )
        )
        rows = result.scalars().all()
        return {
            key: user for user in rows if (key := self._normalized_key(user.school_id)) is not None
        }

    async def _load_faculty_by_school_id(self, *, university_id: int) -> dict[str, User]:
        result = await self.session.execute(
            select(User)
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(
                User.university_id == university_id,
                User.is_active.is_(True),
                Role.name == RoleName.FACULTY.value,
            )
        )
        rows = result.scalars().all()
        return {
            key: user for user in rows if (key := self._normalized_key(user.school_id)) is not None
        }

    async def _load_faculty_by_full_name(self, *, university_id: int) -> dict[str, User | None]:
        result = await self.session.execute(
            select(User)
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(
                User.university_id == university_id,
                User.is_active.is_(True),
                Role.name == RoleName.FACULTY.value,
            )
        )
        grouped: dict[str, list[User]] = defaultdict(list)
        for user in result.scalars().all():
            key = self._normalized_key(self._full_name(user.first_name, user.last_name))
            if key is not None:
                grouped[key].append(user)
        resolved: dict[str, User | None] = {}
        for key, users in grouped.items():
            resolved[key] = users[0] if len(users) == 1 else None
        return resolved

    async def _load_subject_offerings_by_edp_code(
        self,
        *,
        university_id: int,
    ) -> dict[str, SubjectOffering]:
        result = await self.session.execute(
            select(SubjectOffering).where(SubjectOffering.university_id == university_id)
        )
        rows = result.scalars().all()
        return {
            key: offering
            for offering in rows
            if (key := self._normalized_key(offering.edp_code)) is not None
        }

    @staticmethod
    def _normalized_key(value: str | None) -> str | None:
        normalized = str(value or '').strip().lower()
        return normalized or None

    @staticmethod
    def _full_name(first_name: str | None, last_name: str | None) -> str:
        return ' '.join(
            part for part in ((first_name or '').strip(), (last_name or '').strip()) if part
        )


__all__ = ['HistoricalEvaluationAnalysisService']
