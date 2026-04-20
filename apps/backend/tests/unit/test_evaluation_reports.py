from __future__ import annotations

from types import SimpleNamespace

import pytest
from app.core.config import settings
from app.models.role import RoleName
from app.schemas.evaluations.reports import ReportEvaluationSource, ReportScope
from app.services.evaluations.reports import EvaluationReportsService


class _ReportsServiceStub(EvaluationReportsService):
    def __init__(self) -> None:
        super().__init__(session=None, settings=settings)
        self.counts: dict[str, int] = {}

    async def _count_scope_responses(
        self,
        *,
        run,
        faculty_ids=None,
        department_id=None,
        evaluator_source=None,
        subject_id=None,
    ) -> int:
        del run, faculty_ids, department_id, subject_id
        if evaluator_source is None:
            return self.counts.get('combined_any', 0)
        return self.counts.get(evaluator_source.value, 0)


@pytest.mark.asyncio
async def test_combined_source_requires_multiple_evaluator_sources() -> None:
    service = _ReportsServiceStub()
    user = SimpleNamespace(university_id=1)
    resolved = SimpleNamespace(run=SimpleNamespace(id=1))
    service.counts = {
        'student': 8,
        'department_head': 0,
    }

    combined = await service._run_has_scope_data(
        resolved=resolved,
        user=user,
        role_name=RoleName.FACULTY,
        scope=ReportScope.UNIVERSITY,
        faculty_user_id=None,
        department_id=None,
        all_departments=False,
        source=ReportEvaluationSource.COMBINED,
    )
    students = await service._run_has_scope_data(
        resolved=resolved,
        user=user,
        role_name=RoleName.FACULTY,
        scope=ReportScope.UNIVERSITY,
        faculty_user_id=None,
        department_id=None,
        all_departments=False,
        source=ReportEvaluationSource.STUDENTS,
    )

    assert combined is False
    assert students is True


@pytest.mark.asyncio
async def test_combined_source_available_when_students_and_department_head_exist() -> None:
    service = _ReportsServiceStub()
    user = SimpleNamespace(university_id=1)
    resolved = SimpleNamespace(run=SimpleNamespace(id=1))
    service.counts = {
        'student': 8,
        'department_head': 2,
    }

    combined = await service._run_has_scope_data(
        resolved=resolved,
        user=user,
        role_name=RoleName.FACULTY,
        scope=ReportScope.UNIVERSITY,
        faculty_user_id=None,
        department_id=None,
        all_departments=False,
        source=ReportEvaluationSource.COMBINED,
    )

    assert combined is True
