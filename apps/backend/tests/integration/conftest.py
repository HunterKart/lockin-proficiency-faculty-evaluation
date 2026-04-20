from __future__ import annotations

from datetime import timedelta

import pytest
from app.core.timezone import now
from app.models.department import Department
from app.models.major_department import MajorDepartment
from app.models.program import Program
from app.models.registration_code import RegistrationCode, RegistrationCodeStatus
from app.models.role import Role, RoleName
from app.models.university import University
from sqlalchemy.ext.asyncio import AsyncSession

from tests.evaluation_assignment_workflow_support import (
    build_evaluation_assignment_workflow,
)


@pytest.fixture
async def manual_signup_seed(
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, Role],
) -> dict[str, object]:
    major_department = MajorDepartment(
        university_id=university.id,
        name='College',
        code='COL',
    )
    db_session.add(major_department)
    await db_session.flush()

    department = Department(
        university_id=university.id,
        major_department_id=major_department.id,
        name='College of Computer Studies',
        short_name='CCS',
    )
    db_session.add(department)
    await db_session.flush()

    program = Program(
        university_id=university.id,
        department_id=department.id,
        name='Bachelor of Science in Information Technology',
        program_code='BSIT',
    )
    db_session.add(program)
    await db_session.flush()

    expires_at = now() + timedelta(days=1)
    codes: dict[RoleName, RegistrationCode] = {}
    for role_name in (
        RoleName.STUDENT,
        RoleName.FACULTY,
        RoleName.DEPARTMENT_HEAD,
    ):
        code = RegistrationCode(
            university_id=university.id,
            role_id=roles[role_name].id,
            code_value=f'TU-{role_name.value.upper()}-001',
            max_uses=1,
            current_uses=0,
            status=RegistrationCodeStatus.ACTIVE.value,
            expires_at=expires_at,
        )
        db_session.add(code)
        await db_session.flush()
        codes[role_name] = code

    await db_session.commit()
    return {
        'major_department': major_department,
        'university': university,
        'department': department,
        'program': program,
        'codes': codes,
    }


@pytest.fixture(name='evaluation_assignment_workflow')
async def evaluation_assignment_workflow_fixture(
    db_session: AsyncSession,
    roles: dict[RoleName, Role],
    university_factory,
    evaluation_template_factory,
):
    return await build_evaluation_assignment_workflow(
        db_session,
        roles,
        university_factory,
        evaluation_template_factory,
    )
