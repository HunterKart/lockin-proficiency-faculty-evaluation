"""Seed data for the UCLM tenant and sample users."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from typing import Final, NamedTuple

import sqlalchemy as sa
from fastapi_users.password import PasswordHelper
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session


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

REGISTRATION_REQUEST_BASE: Final[dict[str, str]] = {
    'university_name': 'University of Cebu: Lapu-Lapu and Mandaue',
    'acronym': 'UCLM',
    'street': 'A. C. Cortes Avenue',
    'city': 'Mandaue City',
    'province': 'Cebu',
    'country': 'Philippines',
    'postal_code': '6014',
    'official_website': 'https://www.uclm.edu.ph',
    'status': 'approved',
}

UNIVERSITY_DATA: Final[dict[str, str]] = {
    'name': 'University of Cebu: Lapu-Lapu and Mandaue',
    'acronym': 'UCLM',
    'street': 'A. C. Cortes Avenue',
    'city': 'Mandaue City',
    'province': 'Cebu',
    'country': 'Philippines',
    'postal_code': '6014',
    'official_website': 'https://www.uclm.edu.ph',
    'status': 'active',
}

password_helper = PasswordHelper()


class SeedTables(NamedTuple):
    roles: sa.Table
    user_roles: sa.Table
    universities: sa.Table
    registration_requests: sa.Table
    users: sa.Table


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
        role='student',
        school_id='23232457',
        first_name='Judy Lou',
        last_name='Cortes',
        username='uclm-23232457',
        email='judyloucortes@gmail.com',
        password='@Bangtan143',
    ),
    SeedUser(
        role='student',
        school_id='23236896',
        first_name='Chad Michael',
        last_name='Sira',
        username='uclm-23236896',
        email='chadsira321@gmail.com',
        password='Nabi13$',
    ),
    SeedUser(
        role='student',
        school_id='23213119',
        first_name='Francis Merc',
        last_name='Barluado',
        username='uclm-23213119',
        email='fmbarluado25@gmail.com',
        password='Mercthegreat25!',
    ),
    SeedUser(
        role='student',
        school_id='24240681',
        first_name='Jean Louise',
        last_name='Castillote',
        username='uclm-24240681',
        email='castillote.jeanlouise@yahoo.com',
        password='jnlscstllt@0621',
    ),
    SeedUser(
        role='student',
        school_id='23226673',
        first_name='Ethanael Kelsen',
        last_name='Tan',
        username='uclm-23226673',
        email='ethk3250@gmail.com',
        password='ethan@1234',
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
    tables = _load_tables(session)
    role_map = _ensure_roles(session, tables)
    registration = _ensure_registration_request(session, tables)
    university = _ensure_university(session, registration['id'], tables)
    _ensure_users(session, university['id'], role_map, tables)


def _load_tables(session: Session) -> SeedTables:
    bind = session.get_bind()
    metadata = sa.MetaData()
    return SeedTables(
        roles=sa.Table('roles', metadata, autoload_with=bind),
        user_roles=sa.Table('user_roles', metadata, autoload_with=bind),
        universities=sa.Table('universities', metadata, autoload_with=bind),
        registration_requests=sa.Table(
            'university_registration_requests',
            metadata,
            autoload_with=bind,
        ),
        users=sa.Table('users', metadata, autoload_with=bind),
    )


def _ensure_roles(session: Session, tables: SeedTables) -> dict[str, int]:
    roles_table = tables.roles
    existing_roles = {
        row.name: row.id
        for row in session.execute(
            sa.select(roles_table.c.id, roles_table.c.name).where(
                roles_table.c.name.in_(SEED_ROLE_NAMES)
            )
        )
    }
    for role_name in SEED_ROLE_NAMES:
        if role_name not in existing_roles:
            result = session.execute(roles_table.insert().values(name=role_name))
            role_id = int(result.inserted_primary_key[0])
            existing_roles[role_name] = role_id
    return existing_roles


def _ensure_registration_request(session: Session, tables: SeedTables) -> dict[str, int]:
    reg_table = tables.registration_requests
    existing = (
        session.execute(
            sa.select(reg_table.c.id).where(
                reg_table.c.acronym == REGISTRATION_REQUEST_BASE['acronym']
            )
        )
        .mappings()
        .first()
    )
    values = {
        **REGISTRATION_REQUEST_BASE,
        'registrant_first_name': 'Arlene',
        'registrant_last_name': 'Mendoza',
        'registrant_job_title': 'Administrator',
        'registrant_email': 'arlene.mendoza@uclm.edu.ph',
        'has_authority': True,
        'accepted_terms': True,
        'resubmission_sequence': 1,
        'public_lookup_hash': hashlib.sha256(b'UCLM-SEED-PUBLIC-LOOKUP').hexdigest(),
    }
    if existing is None:
        result = session.execute(reg_table.insert().values(**values))
        record_id = int(result.inserted_primary_key[0])
    else:
        record_id = int(existing['id'])
        # Preserve existing public_lookup_hash on update to avoid churn.
        values_no_lookup = dict(values)
        values_no_lookup.pop('public_lookup_hash', None)
        session.execute(
            reg_table.update().where(reg_table.c.id == record_id).values(**values_no_lookup)
        )
    return {'id': record_id}


def _ensure_university(
    session: Session,
    registration_request_id: int,
    tables: SeedTables,
) -> dict[str, int]:
    universities = tables.universities
    existing = (
        session.execute(
            sa.select(universities.c.id).where(universities.c.acronym == UNIVERSITY_DATA['acronym'])
        )
        .mappings()
        .first()
    )
    values = {
        **UNIVERSITY_DATA,
        'university_registration_requests_id': registration_request_id,
    }
    if existing is None:
        result = session.execute(universities.insert().values(**values))
        record_id = int(result.inserted_primary_key[0])
    else:
        record_id = int(existing['id'])
        session.execute(
            universities.update().where(universities.c.id == record_id).values(**values)
        )
    return {'id': record_id}


def _ensure_users(
    session: Session,
    university_id: int,
    role_map: dict[str, int],
    tables: SeedTables,
) -> None:
    users_table = tables.users
    user_roles = tables.user_roles
    user_columns = set(users_table.c.keys())

    for user_def in SEED_USERS:
        existing = (
            session.execute(
                sa.select(users_table.c.id).where(users_table.c.email == user_def.email)
            )
            .mappings()
            .first()
        )
        password_hash = password_helper.hash(user_def.password)
        pin_hash = password_helper.hash(user_def.pin) if user_def.pin is not None else None
        user_values: dict[str, object] = {}

        def maybe_set(column: str, value: object, target: dict[str, object] = user_values) -> None:
            if column in user_columns:
                target[column] = value

        maybe_set('university_id', university_id)
        maybe_set('school_id', user_def.school_id)
        maybe_set('first_name', user_def.first_name)
        maybe_set('middle_name', user_def.middle_name)
        maybe_set('last_name', user_def.last_name)
        maybe_set('username', user_def.username)
        maybe_set('email', user_def.email)
        maybe_set('password_hash', password_hash)
        maybe_set('status', 'active')
        maybe_set('is_active', True)
        maybe_set('is_verified', True)
        maybe_set('is_superuser', user_def.is_superuser)
        maybe_set('token_version', 1)
        maybe_set('pin_hash', pin_hash)
        maybe_set('bruteforce_locked_until', None)

        if existing is None:
            result = session.execute(users_table.insert().values(**user_values))
            user_id = int(result.inserted_primary_key[0])
        else:
            user_id = int(existing['id'])
            session.execute(
                users_table.update().where(users_table.c.id == user_id).values(**user_values)
            )

        role_id = role_map[user_def.role]
        link_exists = session.execute(
            sa.select(user_roles.c.user_id)
            .where(
                user_roles.c.user_id == user_id,
                user_roles.c.role_id == role_id,
            )
            .limit(1)
        ).first()
        if link_exists is None:
            session.execute(user_roles.insert().values(user_id=user_id, role_id=role_id))
