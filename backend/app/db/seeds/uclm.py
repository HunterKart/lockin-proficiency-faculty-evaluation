"""Seed data for the UCLM tenant and sample users."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final

from fastapi_users.password import PasswordHelper
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.models.role import Role
from app.models.university import University, UniversityRegistrationRequest
from app.models.user import User, UserStatus
from app.models.user_role import UserRole


@dataclass(frozen=True)
class SeedUser:
    """Declarative definition of a seeded account."""

    role: str
    school_id: str
    first_name: str
    last_name: str
    username: str
    email: str
    password: str
    pin: str | None = None
    is_superuser: bool = False
    middle_name: str | None = None


SEED_ROLE_NAMES: Final[tuple[str, ...]] = (
    'student',
    'faculty',
    'department_head',
    'university_admin',
    'super_admin',
)

REGISTRATION_REQUEST_DATA: Final[dict[str, str]] = {
    'university_name': 'University of Cebu: Lapu-Lapu and Mandaue',
    'acronym': 'UCLM',
    'contact_person_name': 'Arlene Mendoza',
    'contact_person_email': 'arlene.mendoza@uclm.edu.ph',
    'street': 'A. C. Cortes Avenue',
    'city': 'Mandaue City',
    'country': 'Philippines',
    'postal_code': '6014',
    'status': 'approved',
}

UNIVERSITY_DATA: Final[dict[str, str]] = {
    'name': 'University of Cebu: Lapu-Lapu and Mandaue',
    'acronym': 'UCLM',
    'street': 'A. C. Cortes Avenue',
    'city': 'Mandaue City',
    'country': 'Philippines',
    'postal_code': '6014',
    'status': 'active',
}

password_helper = PasswordHelper()

SEED_USERS: Final[tuple[SeedUser, ...]] = (
    SeedUser(
        role='student',
        school_id='UCLM-STU-001',
        first_name='Maria',
        last_name='Santos',
        username='uclm.maria.santos',
        email='maria.santos@uclm.edu.ph',
        password='Passw0rd!',
    ),
    SeedUser(
        role='student',
        school_id='UCLM-STU-002',
        first_name='Jose',
        last_name='Dela Cruz',
        username='uclm.jose.cruz',
        email='jose.cruz@uclm.edu.ph',
        password='StudyHard9!',
    ),
    SeedUser(
        role='student',
        school_id='UCLM-STU-003',
        first_name='Angela',
        last_name='Reyes',
        username='uclm.angela.reyes',
        email='angela.reyes@uclm.edu.ph',
        password='LearnMore8#',
    ),
    SeedUser(
        role='student',
        school_id='23210792',
        first_name='Jimarnie',
        last_name='Branzuela',
        middle_name='Parro',
        username='uclm-23210792',
        email='jimarnie.branzuela@gmail.com',
        password='062119@proficiency',
    ),
    SeedUser(
        role='faculty',
        school_id='UCLM-FAC-001',
        first_name='Luis',
        last_name='Ramirez',
        username='uclm.luis.ramirez',
        email='luis.ramirez@uclm.edu.ph',
        password='Teach3rs!',
    ),
    SeedUser(
        role='faculty',
        school_id='UCLM-FAC-002',
        first_name='Patricia',
        last_name='Gomez',
        username='uclm.patricia.gomez',
        email='patricia.gomez@uclm.edu.ph',
        password='Faculty#7',
    ),
    SeedUser(
        role='faculty',
        school_id='UCLM-FAC-003',
        first_name='Ramon',
        last_name='Villanueva',
        username='uclm.ramon.villanueva',
        email='ramon.villanueva@uclm.edu.ph',
        password='Guid3ance!',
    ),
    SeedUser(
        role='department_head',
        school_id='UCLM-DEP-001',
        first_name='Carmen',
        last_name='Flores',
        username='uclm.carmen.flores',
        email='carmen.flores@uclm.edu.ph',
        password='LeadTeam6!',
    ),
    SeedUser(
        role='department_head',
        school_id='UCLM-DEP-002',
        first_name='Eduardo',
        last_name='Perez',
        username='uclm.eduardo.perez',
        email='eduardo.perez@uclm.edu.ph',
        password='Headship8@',
    ),
    SeedUser(
        role='department_head',
        school_id='UCLM-DEP-003',
        first_name='Noemi',
        last_name='Castillo',
        username='uclm.noemi.castillo',
        email='noemi.castillo@uclm.edu.ph',
        password='DeptLead9!',
    ),
    SeedUser(
        role='university_admin',
        school_id='UCLM-ADM-001',
        first_name='Helen',
        last_name='Bautista',
        username='uclm.helen.bautista',
        email='helen.bautista@uclm.edu.ph',
        password='AdminWork7!',
        pin='482915',
    ),
    SeedUser(
        role='super_admin',
        school_id='UCLM-SUP-001',
        first_name='Victor',
        last_name='Delgado',
        username='uclm.victor.delgado',
        email='victor.delgado@uclm.edu.ph',
        password='Sup3rAdmin!',
        pin='907531',
        is_superuser=True,
    ),
)


async def seed_uclm(session: AsyncSession) -> None:
    """Seed the database with the UCLM tenant and sample accounts."""

    await session.run_sync(_seed_core)
    await session.commit()


def seed_uclm_sync(session: Session) -> None:
    """Synchronous entrypoint for Alembic migrations."""

    _seed_core(session)
    session.commit()


def _seed_core(session: Session) -> None:
    role_map = _ensure_roles(session)
    registration = _ensure_registration_request(session)
    university = _ensure_university(session, registration.id)
    _ensure_users(session, university.id, role_map)


def _ensure_roles(session: Session) -> dict[str, Role]:
    existing_roles = {
        role.name: role
        for role in session.execute(select(Role).where(Role.name.in_(SEED_ROLE_NAMES))).scalars()
    }
    for role_name in SEED_ROLE_NAMES:
        if role_name not in existing_roles:
            role = Role(name=role_name)
            session.add(role)
            session.flush()
            existing_roles[role_name] = role
    return existing_roles


def _ensure_registration_request(session: Session) -> UniversityRegistrationRequest:
    record = (
        session.execute(
            select(UniversityRegistrationRequest).where(
                UniversityRegistrationRequest.acronym == REGISTRATION_REQUEST_DATA['acronym']
            )
        )
        .scalars()
        .first()
    )
    if record is None:
        record = UniversityRegistrationRequest(**REGISTRATION_REQUEST_DATA)
        session.add(record)
        session.flush()
    else:
        for field, value in REGISTRATION_REQUEST_DATA.items():
            setattr(record, field, value)
        session.flush()
    return record


def _ensure_university(
    session: Session,
    registration_request_id: int,
) -> University:
    record = (
        session.execute(select(University).where(University.acronym == UNIVERSITY_DATA['acronym']))
        .scalars()
        .first()
    )
    if record is None:
        record = University(
            **UNIVERSITY_DATA,
            university_registration_requests_id=registration_request_id,
        )
        session.add(record)
        session.flush()
    else:
        for field, value in UNIVERSITY_DATA.items():
            setattr(record, field, value)
        record.university_registration_requests_id = registration_request_id
        session.flush()
    return record


def _ensure_users(session: Session, university_id: int, role_map: dict[str, Role]) -> None:
    for user_def in SEED_USERS:
        user = session.execute(select(User).where(User.email == user_def.email)).scalars().first()
        if user is None:
            user = User(
                university_id=university_id,
                school_id=user_def.school_id,
                first_name=user_def.first_name,
                middle_name=user_def.middle_name,
                last_name=user_def.last_name,
                username=user_def.username,
                email=user_def.email,
                hashed_password=password_helper.hash(user_def.password),
                status=UserStatus.ACTIVE,
                is_active=True,
                is_verified=True,
                is_superuser=user_def.is_superuser,
                token_version=1,
                pin_hash=password_helper.hash(user_def.pin) if user_def.pin is not None else None,
            )
            session.add(user)
            session.flush()
        else:
            user.university_id = university_id
            user.school_id = user_def.school_id
            user.first_name = user_def.first_name
            user.middle_name = user_def.middle_name
            user.last_name = user_def.last_name
            user.username = user_def.username
            user.email = user_def.email
            user.status = UserStatus.ACTIVE
            user.is_active = True
            user.is_verified = True
            user.is_superuser = user_def.is_superuser
            user.hashed_password = password_helper.hash(user_def.password)
            user.pin_hash = password_helper.hash(user_def.pin) if user_def.pin is not None else None
            session.flush()

        role = role_map[user_def.role]
        link = (
            session.execute(
                select(UserRole).where(
                    UserRole.user_id == user.id,
                    UserRole.role_id == role.id,
                )
            )
            .scalars()
            .first()
        )
        if link is None:
            session.add(UserRole(user_id=user.id, role_id=role.id))
