from __future__ import annotations

import pytest
from app.models.department import Department
from app.models.major_department import MajorDepartment
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession


@pytest.mark.asyncio
async def test_department_names_can_repeat_within_same_university(
    db_session: AsyncSession,
    university_factory,
) -> None:
    university = await university_factory(name='Department Model University')
    major_department = MajorDepartment(
        university_id=university.id,
        name='College',
        code='COL',
    )
    db_session.add(major_department)
    await db_session.flush()

    first_department = Department(
        university_id=university.id,
        major_department_id=major_department.id,
        name='College of Computer Studies',
        short_name='CCS-A',
    )
    second_department = Department(
        university_id=university.id,
        major_department_id=major_department.id,
        name='College of Computer Studies',
        short_name='CCS-B',
    )
    db_session.add_all([first_department, second_department])
    await db_session.commit()

    same_name_departments = (
        (
            await db_session.execute(
                select(Department).where(
                    Department.university_id == university.id,
                    Department.name == 'College of Computer Studies',
                )
            )
        )
        .scalars()
        .all()
    )

    assert len(same_name_departments) == 2
