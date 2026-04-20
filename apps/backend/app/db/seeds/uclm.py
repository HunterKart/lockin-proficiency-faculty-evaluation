"""Seed data for the UCLM tenant and deployment-ready accounts."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from typing import Final, NamedTuple

import sqlalchemy as sa
from fastapi_users.password import PasswordHelper
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core import timezone


@dataclass(frozen=True)
class SeedUser:
    """Declarative definition of a seeded account."""

    role: str
    school_id: str
    first_name: str
    last_name: str
    username: str
    email: str | None
    password: str
    pin: str | None = None
    is_superuser: bool = False
    middle_name: str | None = None
    department_code: str | None = None
    program_code: str | None = None


@dataclass(frozen=True)
class SeedMajorDepartment:
    code: str
    name: str


@dataclass(frozen=True)
class SeedDepartment:
    code: str
    name: str
    major_department_code: str
    head_username: str | None = None


@dataclass(frozen=True)
class SeedProgram:
    code: str
    name: str
    department_code: str


SEED_ROLE_NAMES: Final[tuple[str, ...]] = (
    'student',
    'faculty',
    'department_head',
    'university_admin',
    'platform_admin',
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

SEED_MAJOR_DEPARTMENTS: Final[tuple[SeedMajorDepartment, ...]] = (
    SeedMajorDepartment(code='BE', name='Basic Education'),
    SeedMajorDepartment(code='SH', name='Senior High School'),
    SeedMajorDepartment(code='CL', name='College'),
)

SEED_DEPARTMENTS: Final[tuple[SeedDepartment, ...]] = (
    SeedDepartment(
        code='CCS',
        name='CCS',
        major_department_code='CL',
        head_username='uclm-0201242',
    ),
    SeedDepartment(
        code='CTE',
        name='CTE',
        major_department_code='CL',
    ),
)

SEED_PROGRAMS: Final[tuple[SeedProgram, ...]] = (
    SeedProgram(code='BSIT', name='BSIT', department_code='CCS'),
    SeedProgram(code='BSED-E', name='BSED-E', department_code='CTE'),
)

SEED_USERS: Final[tuple[SeedUser, ...]] = (
    SeedUser(
        role='student',
        school_id='23210792',
        first_name='Jimarnie',
        middle_name='Parro',
        last_name='Branzuela',
        username='uclm-23210792',
        email='jimarnie.branzuela@gmail.com',
        password='uclm-23210792',
        department_code='CCS',
        program_code='BSIT',
    ),
    SeedUser(
        role='student',
        school_id='23232457',
        first_name='Judy Lou',
        last_name='Cortes',
        username='uclm-23232457',
        email='judyloucortes@gmail.com',
        password='uclm-23232457',
        department_code='CCS',
        program_code='BSIT',
    ),
    SeedUser(
        role='student',
        school_id='23236896',
        first_name='Chad Michael',
        last_name='Sira',
        username='uclm-23236896',
        email='chadsira321@gmail.com',
        password='uclm-23236896',
        department_code='CCS',
        program_code='BSIT',
    ),
    SeedUser(
        role='student',
        school_id='23213119',
        first_name='Francis Merc',
        last_name='Barluado',
        username='uclm-23213119',
        email='fmbarluado25@gmail.com',
        password='uclm-23213119',
        department_code='CCS',
        program_code='BSIT',
    ),
    SeedUser(
        role='student',
        school_id='23226673',
        first_name='Ethanael Kelsen',
        last_name='Tan',
        username='uclm-23226673',
        email='ethk3250@gmail.com',
        password='uclm-23226673',
        department_code='CCS',
        program_code='BSIT',
    ),
    SeedUser(
        role='student',
        school_id='24240681',
        first_name='Jean Louise',
        last_name='Castillote',
        username='uclm-24240681',
        email='castillote.jeanlouise@yahoo.com',
        password='uclm-24240681',
        department_code='CTE',
        program_code='BSED-E',
    ),
    SeedUser(
        role='student',
        school_id='25218181',
        first_name='Jim Louise',
        last_name='Branzuela',
        username='uclm-25218181',
        email='jimlouisebranzuela@gmail.com',
        password='uclm-25218181',
        department_code='CCS',
        program_code='BSIT',
    ),
    SeedUser(
        role='student',
        school_id='23246267',
        first_name='Harven Raye',
        last_name='Tampus',
        username='uclm-23246267',
        email='harvenraye.tampus2003@gmail.com',
        password='uclm-23246267',
        department_code='CCS',
        program_code='BSIT',
    ),
    SeedUser(
        role='faculty',
        school_id='0202118',
        first_name='Glende',
        last_name='Brazil',
        username='uclm-0202118',
        email=None,
        password='uclm-0202118',
        department_code='CCS',
    ),
    SeedUser(
        role='faculty',
        school_id='02018105',
        first_name='Christine',
        last_name='Gepiga',
        username='uclm-02018105',
        email=None,
        password='uclm-02018105',
        department_code='CCS',
    ),
    SeedUser(
        role='faculty',
        school_id='0200004',
        first_name='Alexander',
        last_name='Bucol',
        username='uclm-0200004',
        email=None,
        password='uclm-0200004',
        department_code='CCS',
    ),
    SeedUser(
        role='faculty',
        school_id='0200908',
        first_name='Analou',
        last_name='Cag Ong',
        username='uclm-0200908',
        email=None,
        password='uclm-0200908',
        department_code='CCS',
    ),
    SeedUser(
        role='department_head',
        school_id='0201242',
        first_name='Janette',
        last_name='Tanquis',
        username='uclm-0201242',
        email=None,
        password='uclm-0201242',
        department_code='CCS',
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
        role='university_admin',
        school_id='UCLM-DEP-002',
        first_name='Eduardo',
        last_name='Perez',
        username='uclm.eduardo.perez',
        email='eduardo.perez@uclm.edu.ph',
        password='Headship8@',
        pin='418273',
    ),
    SeedUser(
        role='platform_admin',
        school_id='UCLM-SUP-001',
        first_name='Victor',
        last_name='Delgado',
        username='uclm.victor.delgado',
        email='victor.delgado@uclm.edu.ph',
        password='Sup3rAdmin!',
        pin='907531',
        is_superuser=True,
    ),
    SeedUser(
        role='platform_admin',
        school_id='UCLM-DEP-003',
        first_name='Noemi',
        last_name='Castillo',
        username='uclm.noemi.castillo',
        email='noemi.castillo@uclm.edu.ph',
        password='DeptLead9!',
        pin='564829',
        is_superuser=True,
    ),
)

password_helper = PasswordHelper()


class SeedTables(NamedTuple):
    roles: sa.Table
    user_roles: sa.Table
    universities: sa.Table
    registration_requests: sa.Table
    users: sa.Table
    major_departments: sa.Table
    departments: sa.Table
    programs: sa.Table
    school_years: sa.Table
    school_terms: sa.Table


SEED_SCHOOL_YEARS: Final[tuple[tuple[int, int], ...]] = tuple(
    (year_start, year_start + 1) for year_start in range(2020, 2027)
)


async def seed_uclm(session: AsyncSession) -> None:
    """Seed the database with the UCLM tenant and deployment-ready accounts."""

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
    _ensure_school_years(session, university['id'], tables)
    catalog = _ensure_catalog(session, university['id'], tables)
    users = _ensure_users(session, university['id'], role_map, catalog, tables)
    _sync_department_heads(session, catalog, users, tables)
    _sync_registration_request_actors(session, registration['id'], users, tables)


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
        major_departments=sa.Table('major_departments', metadata, autoload_with=bind),
        departments=sa.Table('departments', metadata, autoload_with=bind),
        programs=sa.Table('programs', metadata, autoload_with=bind),
        school_years=sa.Table('school_years', metadata, autoload_with=bind),
        school_terms=sa.Table('school_terms', metadata, autoload_with=bind),
    )


def _ensure_school_years(
    session: Session,
    university_id: int,
    tables: SeedTables,
) -> None:
    school_years = tables.school_years
    school_terms = tables.school_terms

    existing_years = {
        (int(row.year_start), int(row.year_end)): int(row.id)
        for row in session.execute(
            sa.select(
                school_years.c.id,
                school_years.c.year_start,
                school_years.c.year_end,
            ).where(school_years.c.university_id == university_id)
        )
    }
    existing_terms = {
        (int(row.school_year_id), str(row.semester))
        for row in session.execute(
            sa.select(
                school_terms.c.school_year_id,
                school_terms.c.semester,
            ).where(school_terms.c.university_id == university_id)
        )
    }

    current_year = timezone.now().year
    for year_start, year_end in SEED_SCHOOL_YEARS:
        school_year_id = existing_years.get((year_start, year_end))
        values = {
            'university_id': university_id,
            'year_start': year_start,
            'year_end': year_end,
            'is_active': year_end >= current_year,
            'version': 1,
        }
        if school_year_id is None:
            result = session.execute(school_years.insert().values(**values))
            school_year_id = int(result.inserted_primary_key[0])
            existing_years[(year_start, year_end)] = school_year_id
        else:
            session.execute(
                school_years.update().where(school_years.c.id == school_year_id).values(**values)
            )

        for semester in ('1st Semester', '2nd Semester', 'Summer'):
            term_key = (school_year_id, semester)
            if term_key in existing_terms:
                continue
            session.execute(
                school_terms.insert().values(
                    school_year_id=school_year_id,
                    university_id=university_id,
                    semester=semester,
                )
            )
            existing_terms.add(term_key)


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
        'registrant_first_name': 'Helen',
        'registrant_last_name': 'Bautista',
        'registrant_job_title': 'University Administrator',
        'registrant_email': 'helen.bautista@uclm.edu.ph',
        'has_authority': True,
        'accepted_terms': True,
        'resubmission_sequence': 1,
        'claim_status': 'unclaimed',
        'claimed_by_user_id': None,
        'claim_started_at': None,
        'claim_last_active_at': None,
        'public_lookup_hash': hashlib.sha256(b'UCLM-SEED-PUBLIC-LOOKUP').hexdigest(),
    }
    if existing is None:
        result = session.execute(reg_table.insert().values(**values))
        record_id = int(result.inserted_primary_key[0])
    else:
        record_id = int(existing['id'])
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


def _ensure_catalog(
    session: Session,
    university_id: int,
    tables: SeedTables,
) -> dict[str, dict[str, int]]:
    major_department_ids = _ensure_major_departments(session, university_id, tables)
    department_ids = _ensure_departments(session, university_id, major_department_ids, tables)
    program_ids = _ensure_programs(session, university_id, department_ids, tables)
    return {
        'major_departments': major_department_ids,
        'departments': department_ids,
        'programs': program_ids,
    }


def _ensure_major_departments(
    session: Session,
    university_id: int,
    tables: SeedTables,
) -> dict[str, int]:
    majors = tables.major_departments
    ids: dict[str, int] = {}
    for seed in SEED_MAJOR_DEPARTMENTS:
        existing = (
            session.execute(
                sa.select(majors.c.id).where(
                    majors.c.university_id == university_id,
                    sa.or_(majors.c.code == seed.code, majors.c.name == seed.name),
                )
            )
            .mappings()
            .first()
        )
        values = {
            'university_id': university_id,
            'name': seed.name,
            'code': seed.code,
        }
        if existing is None:
            result = session.execute(majors.insert().values(**values))
            ids[seed.code] = int(result.inserted_primary_key[0])
        else:
            record_id = int(existing['id'])
            session.execute(majors.update().where(majors.c.id == record_id).values(**values))
            ids[seed.code] = record_id
    return ids


def _ensure_departments(
    session: Session,
    university_id: int,
    major_department_ids: dict[str, int],
    tables: SeedTables,
) -> dict[str, int]:
    departments = tables.departments
    ids: dict[str, int] = {}
    for seed in SEED_DEPARTMENTS:
        existing = (
            session.execute(
                sa.select(departments.c.id).where(
                    departments.c.university_id == university_id,
                    sa.or_(
                        departments.c.short_name == seed.code,
                        departments.c.name == seed.name,
                    ),
                )
            )
            .mappings()
            .first()
        )
        values = {
            'university_id': university_id,
            'major_department_id': major_department_ids[seed.major_department_code],
            'name': seed.name,
            'short_name': seed.code,
        }
        if existing is None:
            result = session.execute(departments.insert().values(**values))
            ids[seed.code] = int(result.inserted_primary_key[0])
        else:
            record_id = int(existing['id'])
            session.execute(
                departments.update().where(departments.c.id == record_id).values(**values)
            )
            ids[seed.code] = record_id
    return ids


def _ensure_programs(
    session: Session,
    university_id: int,
    department_ids: dict[str, int],
    tables: SeedTables,
) -> dict[str, int]:
    programs = tables.programs
    ids: dict[str, int] = {}
    for seed in SEED_PROGRAMS:
        existing = (
            session.execute(
                sa.select(programs.c.id).where(
                    programs.c.university_id == university_id,
                    programs.c.program_code == seed.code,
                )
            )
            .mappings()
            .first()
        )
        values = {
            'university_id': university_id,
            'department_id': department_ids[seed.department_code],
            'name': seed.name,
            'program_code': seed.code,
        }
        if existing is None:
            result = session.execute(programs.insert().values(**values))
            ids[seed.code] = int(result.inserted_primary_key[0])
        else:
            record_id = int(existing['id'])
            session.execute(programs.update().where(programs.c.id == record_id).values(**values))
            ids[seed.code] = record_id
    return ids


def _ensure_users(
    session: Session,
    university_id: int,
    role_map: dict[str, int],
    catalog: dict[str, dict[str, int]],
    tables: SeedTables,
) -> dict[str, int]:
    users_table = tables.users
    user_roles = tables.user_roles
    user_columns = set(users_table.c.keys())
    seed_role_ids = set(role_map.values())
    user_ids: dict[str, int] = {}

    for user_def in SEED_USERS:
        existing = _find_existing_user(session, users_table, university_id, user_def)
        password_hash = password_helper.hash(user_def.password)
        pin_hash = password_helper.hash(user_def.pin) if user_def.pin is not None else None
        user_values: dict[str, object] = {}

        def maybe_set(
            column: str,
            value: object,
            *,
            target: dict[str, object] = user_values,
        ) -> None:
            if column in user_columns:
                target[column] = value

        maybe_set('university_id', university_id)
        maybe_set('school_id', user_def.school_id)
        maybe_set('first_name', user_def.first_name)
        maybe_set('middle_name', user_def.middle_name)
        maybe_set('last_name', user_def.last_name)
        maybe_set('username', user_def.username)
        maybe_set('email', user_def.email)
        maybe_set('department_id', catalog['departments'].get(user_def.department_code or ''))
        maybe_set('program_id', catalog['programs'].get(user_def.program_code or ''))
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
        session.execute(
            user_roles.delete().where(
                user_roles.c.user_id == user_id,
                user_roles.c.role_id.in_(seed_role_ids - {role_id}),
            )
        )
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

        user_ids[user_def.username] = user_id

    return user_ids


def _find_existing_user(
    session: Session,
    users_table: sa.Table,
    university_id: int,
    user_def: SeedUser,
) -> sa.RowMapping | None:
    selectors = [
        users_table.c.username == user_def.username,
        users_table.c.school_id == user_def.school_id,
    ]
    if user_def.email is not None:
        selectors.append(users_table.c.email == user_def.email)

    return (
        session.execute(
            sa.select(users_table.c.id).where(
                users_table.c.university_id == university_id,
                sa.or_(*selectors),
            )
        )
        .mappings()
        .first()
    )


def _sync_department_heads(
    session: Session,
    catalog: dict[str, dict[str, int]],
    users: dict[str, int],
    tables: SeedTables,
) -> None:
    departments = tables.departments
    for seed in SEED_DEPARTMENTS:
        if seed.head_username is None:
            continue
        department_id = catalog['departments'][seed.code]
        head_user_id = users[seed.head_username]
        session.execute(
            departments.update()
            .where(departments.c.id == department_id)
            .values(head_user_id=head_user_id)
        )


def _sync_registration_request_actors(
    session: Session,
    registration_request_id: int,
    users: dict[str, int],
    tables: SeedTables,
) -> None:
    reg_table = tables.registration_requests
    session.execute(
        reg_table.update()
        .where(reg_table.c.id == registration_request_id)
        .values(
            decision_outcome='approved',
            decision_by_user_id=users['uclm.victor.delgado'],
            claimed_by_user_id=None,
            claim_status='unclaimed',
            claim_started_at=None,
            claim_last_active_at=None,
        )
    )
