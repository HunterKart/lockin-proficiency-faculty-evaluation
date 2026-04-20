"""Seed Jim Louise Branzuela student account.

Revision ID: 0013_seed_student_25218181
Revises: 0012_make_users_email_nullable
Create Date: 2025-11-02 00:00:00.000000

"""

from __future__ import annotations

from typing import Final

import sqlalchemy as sa
from alembic import op
from sqlalchemy.orm import Session

revision: str = "0013_seed_student_25218181"
down_revision: str = "0012_make_users_email_nullable"
branch_labels = None
depends_on = None

UNIVERSITY_ID: Final[int] = 1
UNIVERSITY_ACRONYM: Final[str] = "UCLM"
UNIVERSITY_NAME: Final[str] = "University of Cebu: Lapu-Lapu and Mandaue"

ROLE_NAME: Final[str] = "student"

USER_USERNAME: Final[str] = "uclm-25218181"
USER_SCHOOL_ID: Final[str] = "25218181"
USER_FIRST_NAME: Final[str] = "Jim Louise"
USER_MIDDLE_NAME: Final[str] = "Parro"
USER_LAST_NAME: Final[str] = "Branzuela"
USER_STATUS: Final[str] = "unverified"
USER_PASSWORD_HASH: Final[str] = (
    "$argon2id$v=19$m=65536,t=3,p=4$UxJdCAeGfkPPPff6D6wgfQ$PylVUj9MbJkuYftYY++8m9KJSNhIcmarwBX78ppPj9k"
)


def upgrade() -> None:
    bind = op.get_bind()
    session = Session(bind=bind)
    try:
        metadata = sa.MetaData()
        users = sa.Table("users", metadata, autoload_with=bind)
        user_roles = sa.Table("user_roles", metadata, autoload_with=bind)
        roles = sa.Table("roles", metadata, autoload_with=bind)
        universities = sa.Table("universities", metadata, autoload_with=bind)

        university_id = _locate_university_id(session, universities)
        role_id = _ensure_role(session, roles, ROLE_NAME)
        user_id = _upsert_user(session, users, university_id)
        _ensure_user_role(session, user_roles, user_id, role_id)

        session.commit()
    finally:
        session.close()


def downgrade() -> None:
    bind = op.get_bind()
    session = Session(bind=bind)
    try:
        metadata = sa.MetaData()
        users = sa.Table("users", metadata, autoload_with=bind)
        user_roles = sa.Table("user_roles", metadata, autoload_with=bind)
        roles = sa.Table("roles", metadata, autoload_with=bind)

        user_id = _find_user_id(session, users)
        if user_id is None:
            session.commit()
            return

        role_id = _get_role_id(session, roles, ROLE_NAME)
        if role_id is not None:
            session.execute(
                sa.delete(user_roles).where(
                    user_roles.c.user_id == user_id, user_roles.c.role_id == role_id
                )
            )

        session.execute(sa.delete(users).where(users.c.id == user_id))

        session.commit()
    finally:
        session.close()


def _locate_university_id(session: Session, universities: sa.Table) -> int:
    result = session.execute(
        sa.select(universities.c.id).where(universities.c.id == UNIVERSITY_ID).limit(1)
    ).scalar_one_or_none()
    if result is not None:
        return int(result)

    # Fallback to lookup by acronym or full name when the ID differs.
    fallback = session.execute(
        sa.select(universities.c.id).where(
            sa.or_(
                universities.c.acronym == UNIVERSITY_ACRONYM,
                universities.c.name == UNIVERSITY_NAME,
            )
        )
    ).scalar_one_or_none()
    if fallback is None:
        raise RuntimeError(
            "Unable to locate target university for seeded user. "
            "Ensure the tenant exists before applying this migration."
        )
    return int(fallback)


def _ensure_role(session: Session, roles: sa.Table, role_name: str) -> int:
    existing = session.execute(
        sa.select(roles.c.id).where(roles.c.name == role_name).limit(1)
    ).scalar_one_or_none()
    if existing is not None:
        return int(existing)

    result = session.execute(roles.insert().values(name=role_name))
    inserted_id = result.inserted_primary_key[0]
    if inserted_id is None:
        raise RuntimeError("Failed to insert role for seeded user.")
    return int(inserted_id)


def _upsert_user(session: Session, users: sa.Table, university_id: int) -> int:
    columns = set(users.c.keys())

    def maybe_set(values: dict[str, object], column: str, value: object) -> None:
        if column in columns:
            values[column] = value

    existing_id = _find_user_id(session, users, university_id=university_id)
    if existing_id is not None:
        user_id = existing_id
    else:
        # Guard against school ID collisions inside the tenant.
        school_collision = session.execute(
            sa.select(users.c.id).where(
                users.c.university_id == university_id,
                users.c.school_id == USER_SCHOOL_ID,
            )
        ).scalar_one_or_none()
        if school_collision is not None:
            raise RuntimeError(
                "A conflicting user with the same school_id already exists for this university."
            )
        user_id = None

    values: dict[str, object] = {}
    maybe_set(values, "university_id", university_id)
    maybe_set(values, "school_id", USER_SCHOOL_ID)
    maybe_set(values, "first_name", USER_FIRST_NAME)
    maybe_set(values, "middle_name", USER_MIDDLE_NAME)
    maybe_set(values, "last_name", USER_LAST_NAME)
    maybe_set(values, "username", USER_USERNAME)
    maybe_set(values, "email", None)
    maybe_set(values, "password_hash", USER_PASSWORD_HASH)
    maybe_set(values, "status", USER_STATUS)
    maybe_set(values, "is_active", True)
    maybe_set(values, "is_superuser", False)
    maybe_set(values, "is_verified", False)
    maybe_set(values, "pin_hash", None)
    maybe_set(values, "token_version", 1)
    maybe_set(values, "bruteforce_locked_until", None)
    maybe_set(values, "program_id", None)
    maybe_set(values, "registration_code_id", None)
    maybe_set(values, "profile_image_path", None)

    if user_id is None:
        result = session.execute(users.insert().values(**values))
        inserted_pk = result.inserted_primary_key[0]
        if inserted_pk is None:
            raise RuntimeError("Failed to insert seeded user.")
        return int(inserted_pk)

    session.execute(users.update().where(users.c.id == user_id).values(**values))
    return int(user_id)


def _ensure_user_role(
    session: Session, user_roles: sa.Table, user_id: int, role_id: int
) -> None:
    link_exists = session.execute(
        sa.select(user_roles.c.user_id)
        .where(
            user_roles.c.user_id == user_id,
            user_roles.c.role_id == role_id,
        )
        .limit(1)
    ).scalar_one_or_none()
    if link_exists is not None:
        return

    session.execute(user_roles.insert().values(user_id=user_id, role_id=role_id))


def _find_user_id(
    session: Session,
    users: sa.Table,
    *,
    university_id: int | None = None,
) -> int | None:
    conditions = [users.c.username == USER_USERNAME]
    if university_id is not None:
        conditions.append(users.c.university_id == university_id)

    query = sa.select(users.c.id).where(sa.and_(*conditions)).limit(1)
    found = session.execute(query).scalar_one_or_none()
    if found is not None:
        return int(found)

    if university_id is not None:
        secondary = session.execute(
            sa.select(users.c.id).where(
                users.c.university_id == university_id,
                users.c.school_id == USER_SCHOOL_ID,
            )
        ).scalar_one_or_none()
        if secondary is not None:
            return int(secondary)

    return None


def _get_role_id(session: Session, roles: sa.Table, role_name: str) -> int | None:
    result = session.execute(
        sa.select(roles.c.id).where(roles.c.name == role_name).limit(1)
    ).scalar_one_or_none()
    if result is None:
        return None
    return int(result)
