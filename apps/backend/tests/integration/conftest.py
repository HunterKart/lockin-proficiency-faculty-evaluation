from __future__ import annotations

from datetime import timedelta

import pytest
from app.core.timezone import now
from app.models.department import Department
from app.models.geo import City, Country, State
from app.models.major_department import MajorDepartment
from app.models.program import Program
from app.models.registration_code import RegistrationCode, RegistrationCodeStatus
from app.models.role import Role, RoleName
from app.models.university import University
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from fastapi_users.password import PasswordHelper
from sqlalchemy.ext.asyncio import AsyncSession
from tests.evaluation_assignment_workflow_support import build_evaluation_assignment_workflow

password_helper = PasswordHelper()


@pytest.fixture
async def geo_reference_records(db_session: AsyncSession) -> dict[str, dict[str, int | str]]:
    philippines = Country(id=608, name='Philippines', iso2='PH')
    singapore = Country(id=702, name='Singapore', iso2='SG')
    db_session.add_all([philippines, singapore])
    await db_session.flush()

    cebu = State(id=1607, name='Cebu', country_id=philippines.id, country_code='PH', iso2='CEB')
    metro_manila = State(
        id=1608,
        name='Metro Manila',
        country_id=philippines.id,
        country_code='PH',
        iso2='MM',
    )
    empty_state = State(
        id=1609,
        name='No City State',
        country_id=philippines.id,
        country_code='PH',
        iso2='NCS',
    )
    db_session.add_all([cebu, metro_manila, empty_state])
    await db_session.flush()

    db_session.add_all(
        [
            City(
                id=1001,
                name='Mandaue City',
                state_id=cebu.id,
                state_code=cebu.iso2,
                country_id=philippines.id,
                country_code='PH',
            ),
            City(
                id=1002,
                name='Cebu City',
                state_id=cebu.id,
                state_code=cebu.iso2,
                country_id=philippines.id,
                country_code='PH',
            ),
            City(
                id=1003,
                name='Quezon City',
                state_id=metro_manila.id,
                state_code=metro_manila.iso2,
                country_id=philippines.id,
                country_code='PH',
            ),
            City(
                id=1004,
                name='Makati',
                state_id=metro_manila.id,
                state_code=metro_manila.iso2,
                country_id=philippines.id,
                country_code='PH',
            ),
            City(
                id=2001,
                name='Singapore',
                state_id=None,
                state_code=None,
                country_id=singapore.id,
                country_code='SG',
            ),
        ]
    )
    await db_session.commit()

    return {
        'countries': {
            'ph': {'id': philippines.id, 'iso': philippines.iso2},
            'sg': {'id': singapore.id, 'iso': singapore.iso2},
        },
        'states': {
            'cebu': {'id': cebu.id, 'iso': cebu.iso2},
            'metro_manila': {'id': metro_manila.id, 'iso': metro_manila.iso2},
            'empty': {'id': empty_state.id, 'iso': empty_state.iso2},
        },
        'cities': {
            'mandaue': {'id': 1001, 'state': 'cebu'},
            'cebu_city': {'id': 1002, 'state': 'cebu'},
            'quezon': {'id': 1003, 'state': 'metro_manila'},
            'makati': {'id': 1004, 'state': 'metro_manila'},
            'singapore': {'id': 2001, 'state': None},
        },
    }


@pytest.fixture
async def university(db_session: AsyncSession) -> University:
    record = University(
        name='Test University',
        acronym='TU',
        street='123 Campus Road',
        city='Test City',
        province='Test Province',
        country='Philippines',
        postal_code='9000',
        official_website='https://tu.example.edu',
    )
    db_session.add(record)
    await db_session.commit()
    await db_session.refresh(record)
    return record


@pytest.fixture
async def roles(db_session: AsyncSession) -> dict[RoleName, Role]:
    role_map: dict[RoleName, Role] = {}
    for role_name in RoleName:
        role = Role(name=role_name.value)
        db_session.add(role)
        await db_session.flush()
        role_map[role_name] = role
    await db_session.commit()
    return role_map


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


async def _create_user(
    db_session: AsyncSession,
    *,
    university: University,
    role: Role,
    username: str,
    email: str | None,
    password: str,
    pin: str | None = None,
    status: UserStatus = UserStatus.ACTIVE,
    is_verified: bool = True,
) -> User:
    user = User(
        university_id=university.id,
        school_id=f'SCH-{username}',
        first_name='Test',
        last_name='User',
        username=username,
        email=email,
        hashed_password=password_helper.hash(password),
        status=status,
        is_active=True,
        is_verified=is_verified,
        token_version=1,
        pin_hash=password_helper.hash(pin) if pin else None,
    )
    db_session.add(user)
    await db_session.flush()
    db_session.add(UserRole(user_id=user.id, role_id=role.id))
    await db_session.commit()
    await db_session.refresh(user)
    return user


@pytest.fixture
async def student_user(
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, Role],
) -> tuple[User, str]:
    password = 'ValidPass!1'
    user = await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.STUDENT],
        username='student.one',
        email='student.one@example.edu',
        password=password,
    )
    return user, password


@pytest.fixture
async def faculty_user(
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, Role],
) -> tuple[User, str]:
    password = 'FacultyPass!1'
    user = await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.FACULTY],
        username='faculty.one',
        email='faculty.one@example.edu',
        password=password,
    )
    return user, password


@pytest.fixture
async def super_admin_user(
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, Role],
) -> tuple[User, str, str]:
    password = 'StrongPass!2'
    pin = '123456'
    user = await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.SUPER_ADMIN],
        username='super.admin',
        email='super.admin@example.edu',
        password=password,
        pin=pin,
    )
    return user, password, pin
