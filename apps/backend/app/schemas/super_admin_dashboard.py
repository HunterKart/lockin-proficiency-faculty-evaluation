from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import field_serializer

from app.schemas.common import CamelCaseModel


class DashboardTotals(CamelCaseModel):
    total_universities: int
    pending_registrations: int
    total_users: int
    platform_admins: int


class RecentActivityItem(CamelCaseModel):
    id: int
    action: str
    title: str
    occurred_at: datetime
    actor_name: str
    target_entity: str | None = None
    target_id: int | None = None
    university_name: str | None = None
    university_acronym: str | None = None
    request_id: int | None = None
    details: dict[str, Any] | None = None

    @field_serializer('occurred_at')
    def _serialize_occurred_at(self, value: datetime) -> str:
        return value.isoformat()


class SuperAdminDashboardSummary(CamelCaseModel):
    totals: DashboardTotals
    recent_activity: list[RecentActivityItem]


class UniversityGrowthPoint(CamelCaseModel):
    month_key: str
    label: str
    registrations: int


class UniversityGrowthResponse(CamelCaseModel):
    window_months: int
    points: list[UniversityGrowthPoint]
