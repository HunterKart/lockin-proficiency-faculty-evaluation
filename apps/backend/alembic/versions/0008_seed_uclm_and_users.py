"""Seed initial UCLM tenant and sample users.

Revision ID: 0008_seed_uclm_and_users
Revises: 0007_add_verification_tokens
Create Date: 2025-10-24 00:00:00.000000

"""

from __future__ import annotations

from typing import Final

import sqlalchemy as sa
from alembic import op
from sqlalchemy.orm import Session

revision = "0008_seed_uclm_and_users"
down_revision = "0007_add_verification_tokens"
branch_labels = None
depends_on = None

UNIVERSITY_ACRONYM: Final[str] = "UCLM"
ROLE_NAMES: Final[tuple[str, ...]] = (
    "student",
    "faculty",
    "department_head",
    "university_admin",
    "super_admin",
)

REGISTRATION_REQUEST_DATA: Final[dict[str, str]] = {
    "university_name": "University of Cebu: Lapu-Lapu and Mandaue",
    "acronym": UNIVERSITY_ACRONYM,
    "contact_person_name": "Arlene Mendoza",
    "contact_person_email": "arlene.mendoza@uclm.edu.ph",
    "street": "A. C. Cortes Avenue",
    "city": "Mandaue City",
    "country": "Philippines",
    "postal_code": "6014",
    "status": "approved",
}

UNIVERSITY_DATA: Final[dict[str, str]] = {
    "name": "University of Cebu: Lapu-Lapu and Mandaue",
    "acronym": UNIVERSITY_ACRONYM,
    "street": "A. C. Cortes Avenue",
    "city": "Mandaue City",
    "country": "Philippines",
    "postal_code": "6014",
    "status": "active",
}

USERS: Final[tuple[dict[str, object], ...]] = (
    {
        "role": "student",
        "school_id": "UCLM-STU-001",
        "first_name": "Maria",
        "last_name": "Santos",
        "middle_name": None,
        "username": "uclm.maria.santos",
        "email": "maria.santos@uclm.edu.ph",
        "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$aNPhZvQlTxvlOQAFYJ2U1w$eFUjS23cSQJDn5dqghrLM+FV4Psri+y7RNuk3cI9DeU",
        "pin_hash": None,
        "is_superuser": False,
    },
    {
        "role": "student",
        "school_id": "UCLM-STU-002",
        "first_name": "Jose",
        "last_name": "Dela Cruz",
        "middle_name": None,
        "username": "uclm.jose.cruz",
        "email": "jose.cruz@uclm.edu.ph",
        "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$Yn7Ge4M9N6YEGvqKfyoV/g$2SZvak1sBT/VvF8OayTATOC0AFeQ7LUs7Aip8E2+k2o",
        "pin_hash": None,
        "is_superuser": False,
    },
    {
        "role": "student",
        "school_id": "UCLM-STU-003",
        "first_name": "Angela",
        "last_name": "Reyes",
        "middle_name": None,
        "username": "uclm.angela.reyes",
        "email": "angela.reyes@uclm.edu.ph",
        "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$PaWQLPsJZtOZ5buqNfcKsQ$gViii5tFzePszG/hnWDCBucMBs+q0rej9UGOhJa8yYE",
        "pin_hash": None,
        "is_superuser": False,
    },
    {
        "role": "student",
        "school_id": "23210792",
        "first_name": "Jimarnie",
        "last_name": "Branzuela",
        "middle_name": "Parro",
        "username": "uclm-23210792",
        "email": "jimarnie.branzuela@gmail.com",
        "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$m7XvbVQ6Xhzk26+jJmwVMg$/VcwnOLTScf6iOqTdgZ+N2MbtPsXCyrthJLvtqzTeKA",
        "pin_hash": None,
        "is_superuser": False,
    },
    {
        "role": "student",
        "school_id": "23232457",
        "first_name": "Judy Lou",
        "last_name": "Cortes",
        "middle_name": None,
        "username": "uclm-23232457",
        "email": "judyloucortes@gmail.com",
        "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$HFJqqRTL9AW8RT1ezHrKEw$+4vAytc51ir6ZkH8wrL92f1wSR6H/ks3EGKGeObSWPQ",
        "pin_hash": None,
        "is_superuser": False,
    },
    {
        "role": "student",
        "school_id": "23236896",
        "first_name": "Chad Michael",
        "last_name": "Sira",
        "middle_name": None,
        "username": "uclm-23236896",
        "email": "chadsira321@gmail.com",
        "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$4end3cT6tF4LPGe03N675Q$3Qffw1ow9X1IBkmwlKyy/i+FvkRCTHXMuccwMLftDns",
        "pin_hash": None,
        "is_superuser": False,
    },
    {
        "role": "student",
        "school_id": "23213119",
        "first_name": "Francis Merc",
        "last_name": "Barluado",
        "middle_name": None,
        "username": "uclm-23213119",
        "email": "fmbarluado25@gmail.com",
        "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$f9y8GgIl9vbMm1sgXHQ+ag$6al6VKL6E1SK0wDCOcLJsrRnGPufUkHXqZgXw62i+94",
        "pin_hash": None,
        "is_superuser": False,
    },
    {
        "role": "student",
        "school_id": "24240681",
        "first_name": "Jean Louise",
        "last_name": "Castillote",
        "middle_name": None,
        "username": "uclm-24240681",
        "email": "castillote.jeanlouise@yahoo.com",
        "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$rp9Srq+Agg4rLkE6D2Venw$uvyUnZ6MdYktI7LYk1c6BXefNdtHcEr+xDy9bC9OeMg",
        "pin_hash": None,
        "is_superuser": False,
    },
    {
        "role": "student",
        "school_id": "23226673",
        "first_name": "Ethanael Kelsen",
        "last_name": "Tan",
        "middle_name": None,
        "username": "uclm-23226673",
        "email": "ethk3250@gmail.com",
        "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$CvcY0uBo6VoFCvd/W0wO8g$GDqwumv2+DYQywRmB6xwRonpgyj30lB/IglhtWSaCYo",
        "pin_hash": None,
        "is_superuser": False,
    },
    {
        "role": "faculty",
        "school_id": "UCLM-FAC-001",
        "first_name": "Luis",
        "last_name": "Ramirez",
        "middle_name": None,
        "username": "uclm.luis.ramirez",
        "email": "luis.ramirez@uclm.edu.ph",
        "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$8IXOroj4ubyCCXBMtmCRHw$Tx/h7L/iRW9TGQPBcBuYY4Sd4JYAMqufFepWPMh2XYA",
        "pin_hash": None,
        "is_superuser": False,
    },
    {
        "role": "faculty",
        "school_id": "UCLM-FAC-002",
        "first_name": "Patricia",
        "last_name": "Gomez",
        "middle_name": None,
        "username": "uclm.patricia.gomez",
        "email": "patricia.gomez@uclm.edu.ph",
        "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$1vM5oPYHTK2Mmya6HSzxfg$Ih+HuWCZeSM5KJ3paJpx3Ynvd5dz9hHYwpxZUyp1y3Y",
        "pin_hash": None,
        "is_superuser": False,
    },
    {
        "role": "faculty",
        "school_id": "UCLM-FAC-003",
        "first_name": "Ramon",
        "last_name": "Villanueva",
        "middle_name": None,
        "username": "uclm.ramon.villanueva",
        "email": "ramon.villanueva@uclm.edu.ph",
        "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$uJQC4x5K8idXJsHmSpLivg$ZmoOwd3HPX9yK8ks+dz1SLNbTIjbLqoeY+fgMKBg1fI",
        "pin_hash": None,
        "is_superuser": False,
    },
    {
        "role": "department_head",
        "school_id": "UCLM-DEP-001",
        "first_name": "Carmen",
        "last_name": "Flores",
        "middle_name": None,
        "username": "uclm.carmen.flores",
        "email": "carmen.flores@uclm.edu.ph",
        "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$oiiJm+hrN4oGWS0hzHW7NQ$SIBHToX6qpr6kKDjWBc5ElXzCsWo7R6Hoff7iIMUA+Y",
        "pin_hash": None,
        "is_superuser": False,
    },
    {
        "role": "department_head",
        "school_id": "UCLM-DEP-002",
        "first_name": "Eduardo",
        "last_name": "Perez",
        "middle_name": None,
        "username": "uclm.eduardo.perez",
        "email": "eduardo.perez@uclm.edu.ph",
        "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$zOYXCq3daxG1/3dOm/egBQ$IVxkXqybVCdHJpoIPFiCu/sZHkYMCxxFeAJTl2S/pVc",
        "pin_hash": None,
        "is_superuser": False,
    },
    {
        "role": "department_head",
        "school_id": "UCLM-DEP-003",
        "first_name": "Noemi",
        "last_name": "Castillo",
        "middle_name": None,
        "username": "uclm.noemi.castillo",
        "email": "noemi.castillo@uclm.edu.ph",
        "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$rfKMbJBuo2WXn2U4tpGCvw$Qrqr8P4/KXBIRNbNhfMMFUdYZm3vrwIIl7rNBauiGcc",
        "pin_hash": None,
        "is_superuser": False,
    },
    {
        "role": "university_admin",
        "school_id": "UCLM-ADM-001",
        "first_name": "Helen",
        "last_name": "Bautista",
        "middle_name": None,
        "username": "uclm.helen.bautista",
        "email": "helen.bautista@uclm.edu.ph",
        "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$SAPjZwOYgF8IhRQp/H5pOA$MbxhVmlN3V2WHEql4rzGMrrL68JkOJwHktm5eX9flpY",
        "pin_hash": "$argon2id$v=19$m=65536,t=3,p=4$NPnkPGtcFFK/GJeMKJnTQQ$S6P7KvWXeyDMPeCJwYyZUSkdVg9WF56miK+oq4Jjrck",
        "is_superuser": False,
    },
    {
        "role": "super_admin",
        "school_id": "UCLM-SUP-001",
        "first_name": "Victor",
        "last_name": "Delgado",
        "middle_name": None,
        "username": "uclm.victor.delgado",
        "email": "victor.delgado@uclm.edu.ph",
        "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$idsqqevyOcjcQEe1o+hsPA$Qplj5HDzacprsis5H1DHTUyBSVdYQ7VMwJUUhssHElE",
        "pin_hash": "$argon2id$v=19$m=65536,t=3,p=4$hQrGjO6vmnVFozv0CEXTEg$v+/rZKKdExs1AlCpzRMsnrgf4cy+j/fdx09OlpRYBMM",
        "is_superuser": True,
    },
)

USER_EMAILS: Final[tuple[str, ...]] = tuple(user["email"] for user in USERS)


def upgrade() -> None:
    bind = op.get_bind()
    session = Session(bind=bind)
    try:
        _seed_roles(session)
        registration = _ensure_registration_request(session)
        university = _ensure_university(session, registration_id=registration)
        _ensure_users(session, university_id=university)
        session.commit()
    finally:
        session.close()


def downgrade() -> None:
    bind = op.get_bind()
    session = Session(bind=bind)

    users_table = sa.table(
        "users",
        sa.column("id", sa.Integer),
        sa.column("email", sa.String),
    )
    user_roles_table = sa.table(
        "user_roles",
        sa.column("user_id", sa.Integer),
    )
    universities_table = sa.table(
        "universities",
        sa.column("id", sa.Integer),
        sa.column("acronym", sa.String),
    )
    registration_table = sa.table(
        "university_registration_requests",
        sa.column("id", sa.Integer),
        sa.column("acronym", sa.String),
    )
    roles_table = sa.table(
        "roles",
        sa.column("id", sa.Integer),
        sa.column("name", sa.String),
    )

    try:
        user_ids = [
            row.id
            for row in session.execute(
                sa.select(users_table.c.id).where(users_table.c.email.in_(USER_EMAILS))
            )
        ]
        if user_ids:
            session.execute(
                sa.delete(user_roles_table).where(
                    user_roles_table.c.user_id.in_(user_ids)
                )
            )
            session.execute(
                sa.delete(users_table).where(users_table.c.id.in_(user_ids))
            )

        university_ids = [
            row.id
            for row in session.execute(
                sa.select(universities_table.c.id).where(
                    universities_table.c.acronym == UNIVERSITY_ACRONYM
                )
            )
        ]
        if university_ids:
            session.execute(
                sa.delete(universities_table).where(
                    universities_table.c.id.in_(university_ids)
                )
            )

        session.execute(
            sa.delete(registration_table).where(
                registration_table.c.acronym == UNIVERSITY_ACRONYM
            )
        )

        session.execute(
            sa.delete(roles_table).where(roles_table.c.name.in_(ROLE_NAMES))
        )
        session.commit()
    finally:
        session.close()


def _seed_roles(session: Session) -> dict[str, int]:
    metadata = sa.MetaData()
    roles_table = sa.Table("roles", metadata, autoload_with=session.get_bind())
    existing_roles = {
        row.name: row.id
        for row in session.execute(
            sa.select(roles_table.c.id, roles_table.c.name).where(
                roles_table.c.name.in_(ROLE_NAMES)
            )
        )
    }
    for role_name in ROLE_NAMES:
        if role_name not in existing_roles:
            result = session.execute(roles_table.insert().values(name=role_name))
            inserted_id = result.inserted_primary_key
            if inserted_id:
                existing_roles[role_name] = int(inserted_id[0])
            else:
                refreshed = session.execute(
                    sa.select(roles_table.c.id).where(roles_table.c.name == role_name)
                ).scalar_one()
                existing_roles[role_name] = int(refreshed)
    return existing_roles


def _ensure_registration_request(session: Session) -> int:
    metadata = sa.MetaData()
    table = sa.Table(
        "university_registration_requests",
        metadata,
        autoload_with=session.get_bind(),
    )
    existing = (
        session.execute(
            sa.select(table.c.id).where(
                table.c.acronym == REGISTRATION_REQUEST_DATA["acronym"]
            )
        )
        .mappings()
        .first()
    )
    if existing is None:
        result = session.execute(table.insert().values(**REGISTRATION_REQUEST_DATA))
        return int(result.inserted_primary_key[0])

    session.execute(
        table.update()
        .where(table.c.id == int(existing["id"]))
        .values(**REGISTRATION_REQUEST_DATA)
    )
    return int(existing["id"])


def _ensure_university(session: Session, registration_id: int) -> int:
    metadata = sa.MetaData()
    table = sa.Table("universities", metadata, autoload_with=session.get_bind())
    existing = (
        session.execute(
            sa.select(table.c.id).where(table.c.acronym == UNIVERSITY_DATA["acronym"])
        )
        .mappings()
        .first()
    )
    values = {
        **UNIVERSITY_DATA,
        "university_registration_requests_id": registration_id,
    }
    if existing is None:
        result = session.execute(table.insert().values(**values))
        return int(result.inserted_primary_key[0])

    session.execute(
        table.update().where(table.c.id == int(existing["id"])).values(**values)
    )
    return int(existing["id"])


def _ensure_users(session: Session, university_id: int) -> None:
    users_table = sa.table(
        "users",
        sa.column("id", sa.Integer),
        sa.column("email", sa.String),
    )
    user_roles_table = sa.table(
        "user_roles",
        sa.column("user_id", sa.Integer),
        sa.column("role_id", sa.Integer),
    )
    roles_table = sa.table(
        "roles",
        sa.column("id", sa.Integer),
        sa.column("name", sa.String),
    )

    role_map = {
        row.name: row.id
        for row in session.execute(
            sa.select(roles_table.c.id, roles_table.c.name).where(
                roles_table.c.name.in_(ROLE_NAMES)
            )
        )
    }

    users_metadata = sa.MetaData()
    users_details = sa.Table("users", users_metadata, autoload_with=session.get_bind())
    user_columns = set(users_details.c.keys())

    for user in USERS:
        existing = (
            session.execute(
                sa.select(users_table.c.id).where(users_table.c.email == user["email"])
            )
            .mappings()
            .first()
        )

        values: dict[str, object] = {}

        def maybe(column: str, value: object) -> None:
            if column in user_columns:
                values[column] = value

        maybe("university_id", university_id)
        maybe("school_id", user["school_id"])
        maybe("first_name", user["first_name"])
        maybe("middle_name", user["middle_name"])
        maybe("last_name", user["last_name"])
        maybe("username", user["username"])
        maybe("email", user["email"])
        maybe("password_hash", user["password_hash"])
        maybe("pin_hash", user["pin_hash"])
        maybe("status", "active")
        maybe("is_active", True)
        maybe("is_verified", True)
        maybe("is_superuser", user["is_superuser"])
        maybe("token_version", 1)
        maybe("bruteforce_locked_until", None)

        if existing is None:
            result = session.execute(users_details.insert().values(**values))
            user_id = int(result.inserted_primary_key[0])
        else:
            user_id = int(existing["id"])
            session.execute(
                users_details.update()
                .where(users_details.c.id == user_id)
                .values(**values)
            )

        role_id = role_map[user["role"]]
        link_exists = session.execute(
            sa.select(user_roles_table.c.user_id)
            .where(
                user_roles_table.c.user_id == user_id,
                user_roles_table.c.role_id == role_id,
            )
            .limit(1)
        ).first()
        if link_exists is None:
            session.execute(
                user_roles_table.insert().values(user_id=user_id, role_id=role_id)
            )
