"""seed manual signup access codes and academic structure

Revision ID: 0027_manual_signup_seed
Revises: 0026_manual_signup_tables
Create Date: 2026-01-17 00:00:00.000000

"""

from __future__ import annotations

from typing import Final

import sqlalchemy as sa
from alembic import op
from sqlalchemy.orm import Session

revision = "0027_manual_signup_seed"
down_revision = "0026_manual_signup_tables"
branch_labels = None
depends_on = None

UNIVERSITY_ID: Final[int] = 1
UNIVERSITY_ACRONYM: Final[str] = "UCLM"

DEPARTMENT_NAME: Final[str] = "College of Computer Studies"
DEPARTMENT_SHORT_NAME: Final[str] = "CCS"

PROGRAM_NAME: Final[str] = "Bachelor of Science in Information Technology"
PROGRAM_CODE: Final[str] = "BSIT"

ROLE_CODES: Final[dict[str, str]] = {
    "student": "UCLM-STU-0001",
    "faculty": "UCLM-FAC-0001",
    "department_head": "UCLM-DH-0001",
}


def upgrade() -> None:
    bind = op.get_bind()
    session = Session(bind=bind)
    try:
        metadata = sa.MetaData()
        universities = sa.Table("universities", metadata, autoload_with=bind)
        roles = sa.Table("roles", metadata, autoload_with=bind)
        departments = sa.Table("departments", metadata, autoload_with=bind)
        programs = sa.Table("programs", metadata, autoload_with=bind)
        registration_codes = sa.Table(
            "registration_codes", metadata, autoload_with=bind
        )

        university_id = _locate_university_id(session, universities)
        department_id = _ensure_department(session, departments, university_id)
        _ensure_program(session, programs, university_id, department_id)

        for role_name, code_value in ROLE_CODES.items():
            role_id = _get_role_id(session, roles, role_name)
            if role_id is None:
                raise RuntimeError(
                    f'Role "{role_name}" not found; ensure roles are seeded.'
                )
            _ensure_registration_code(
                session, registration_codes, university_id, role_id, code_value
            )

        session.commit()
    finally:
        session.close()


def downgrade() -> None:
    bind = op.get_bind()
    session = Session(bind=bind)
    try:
        metadata = sa.MetaData()
        universities = sa.Table("universities", metadata, autoload_with=bind)
        departments = sa.Table("departments", metadata, autoload_with=bind)
        programs = sa.Table("programs", metadata, autoload_with=bind)
        registration_codes = sa.Table(
            "registration_codes", metadata, autoload_with=bind
        )

        university_id = _locate_university_id(session, universities)

        session.execute(
            sa.delete(registration_codes).where(
                registration_codes.c.code_value.in_(list(ROLE_CODES.values()))
            )
        )
        program_ids = session.execute(
            sa.select(programs.c.id).where(
                programs.c.university_id == university_id,
                programs.c.program_code == PROGRAM_CODE,
            )
        ).scalars()
        for program_id in program_ids:
            session.execute(sa.delete(programs).where(programs.c.id == program_id))

        department_ids = session.execute(
            sa.select(departments.c.id).where(
                departments.c.university_id == university_id,
                departments.c.name == DEPARTMENT_NAME,
            )
        ).scalars()
        for department_id in department_ids:
            session.execute(
                sa.delete(departments).where(departments.c.id == department_id)
            )

        session.commit()
    finally:
        session.close()


def _locate_university_id(session: Session, universities: sa.Table) -> int:
    result = session.execute(
        sa.select(universities.c.id).where(universities.c.id == UNIVERSITY_ID).limit(1)
    ).scalar_one_or_none()
    if result is not None:
        return int(result)

    fallback = session.execute(
        sa.select(universities.c.id).where(universities.c.acronym == UNIVERSITY_ACRONYM)
    ).scalar_one_or_none()
    if fallback is None:
        raise RuntimeError(
            "Unable to locate target university for manual signup seed data. "
            "Ensure the tenant exists before applying this migration."
        )
    return int(fallback)


def _get_role_id(session: Session, roles: sa.Table, role_name: str) -> int | None:
    return session.execute(
        sa.select(roles.c.id).where(roles.c.name == role_name).limit(1)
    ).scalar_one_or_none()


def _ensure_department(
    session: Session, departments: sa.Table, university_id: int
) -> int:
    existing = session.execute(
        sa.select(departments.c.id).where(
            departments.c.university_id == university_id,
            departments.c.name == DEPARTMENT_NAME,
        )
    ).scalar_one_or_none()
    if existing is not None:
        return int(existing)
    result = session.execute(
        departments.insert().values(
            university_id=university_id,
            name=DEPARTMENT_NAME,
            short_name=DEPARTMENT_SHORT_NAME,
        )
    )
    return int(result.inserted_primary_key[0])


def _ensure_program(
    session: Session, programs: sa.Table, university_id: int, department_id: int
) -> int:
    existing = session.execute(
        sa.select(programs.c.id).where(
            programs.c.university_id == university_id,
            programs.c.program_code == PROGRAM_CODE,
        )
    ).scalar_one_or_none()
    if existing is not None:
        return int(existing)
    result = session.execute(
        programs.insert().values(
            university_id=university_id,
            department_id=department_id,
            name=PROGRAM_NAME,
            program_code=PROGRAM_CODE,
        )
    )
    return int(result.inserted_primary_key[0])


def _ensure_registration_code(
    session: Session,
    registration_codes: sa.Table,
    university_id: int,
    role_id: int,
    code_value: str,
) -> int:
    normalized = code_value.strip().upper()
    existing = session.execute(
        sa.select(registration_codes.c.id).where(
            registration_codes.c.code_value == normalized
        )
    ).scalar_one_or_none()
    if existing is not None:
        return int(existing)
    result = session.execute(
        registration_codes.insert().values(
            university_id=university_id,
            role_id=role_id,
            code_value=normalized,
            max_uses=1,
            current_uses=0,
            status="active",
        )
    )
    return int(result.inserted_primary_key[0])
