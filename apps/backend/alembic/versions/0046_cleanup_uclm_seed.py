"""cleanup UCLM deployment seed data

Revision ID: 0046_cleanup_uclm_seed
Revises: 0045_platform_admin_role
Create Date: 2026-04-12 22:15:00.000000

"""

from __future__ import annotations

import hashlib
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from fastapi_users.password import PasswordHelper

revision = "0046_cleanup_uclm_seed"
down_revision = "0045_platform_admin_role"
branch_labels = None
depends_on = None

PASSWORD_HELPER = PasswordHelper()

REGISTRATION_REQUEST_BASE: dict[str, str] = {
    "university_name": "University of Cebu: Lapu-Lapu and Mandaue",
    "acronym": "UCLM",
    "street": "A. C. Cortes Avenue",
    "city": "Mandaue City",
    "province": "Cebu",
    "country": "Philippines",
    "postal_code": "6014",
    "official_website": "https://www.uclm.edu.ph",
    "status": "approved",
}

UNIVERSITY_DATA: dict[str, str] = {
    "name": "University of Cebu: Lapu-Lapu and Mandaue",
    "acronym": "UCLM",
    "street": "A. C. Cortes Avenue",
    "city": "Mandaue City",
    "province": "Cebu",
    "country": "Philippines",
    "postal_code": "6014",
    "official_website": "https://www.uclm.edu.ph",
    "status": "active",
}

SEED_MAJOR_DEPARTMENTS: Sequence[dict[str, str]] = (
    {"code": "BE", "name": "Basic Education"},
    {"code": "JH", "name": "Junior High School"},
    {"code": "SH", "name": "Senior High School"},
    {"code": "CL", "name": "College"},
)

SEED_DEPARTMENTS: Sequence[dict[str, str | None]] = (
    {
        "code": "CCS",
        "name": "CCS",
        "major_department_code": "CL",
        "head_username": "uclm-0201242",
    },
    {
        "code": "CTE",
        "name": "CTE",
        "major_department_code": "CL",
        "head_username": None,
    },
)

SEED_PROGRAMS: Sequence[dict[str, str]] = (
    {"code": "BSIT", "name": "BSIT", "department_code": "CCS"},
    {"code": "BSED-E", "name": "BSED-E", "department_code": "CTE"},
)

SEED_USERS: Sequence[dict[str, object]] = (
    {
        "role": "student",
        "school_id": "23210792",
        "first_name": "Jimarnie",
        "middle_name": "Parro",
        "last_name": "Branzuela",
        "username": "uclm-23210792",
        "email": "jimarnie.branzuela@gmail.com",
        "password": "uclm-23210792",
        "department_code": "CCS",
        "program_code": "BSIT",
        "is_superuser": False,
        "pin": None,
    },
    {
        "role": "student",
        "school_id": "23232457",
        "first_name": "Judy Lou",
        "middle_name": None,
        "last_name": "Cortes",
        "username": "uclm-23232457",
        "email": "judyloucortes@gmail.com",
        "password": "uclm-23232457",
        "department_code": "CCS",
        "program_code": "BSIT",
        "is_superuser": False,
        "pin": None,
    },
    {
        "role": "student",
        "school_id": "23236896",
        "first_name": "Chad Michael",
        "middle_name": None,
        "last_name": "Sira",
        "username": "uclm-23236896",
        "email": "chadsira321@gmail.com",
        "password": "uclm-23236896",
        "department_code": "CCS",
        "program_code": "BSIT",
        "is_superuser": False,
        "pin": None,
    },
    {
        "role": "student",
        "school_id": "23213119",
        "first_name": "Francis Merc",
        "middle_name": None,
        "last_name": "Barluado",
        "username": "uclm-23213119",
        "email": "fmbarluado25@gmail.com",
        "password": "uclm-23213119",
        "department_code": "CCS",
        "program_code": "BSIT",
        "is_superuser": False,
        "pin": None,
    },
    {
        "role": "student",
        "school_id": "23226673",
        "first_name": "Ethanael Kelsen",
        "middle_name": None,
        "last_name": "Tan",
        "username": "uclm-23226673",
        "email": "ethk3250@gmail.com",
        "password": "uclm-23226673",
        "department_code": "CCS",
        "program_code": "BSIT",
        "is_superuser": False,
        "pin": None,
    },
    {
        "role": "student",
        "school_id": "24240681",
        "first_name": "Jean Louise",
        "middle_name": None,
        "last_name": "Castillote",
        "username": "uclm-24240681",
        "email": "castillote.jeanlouise@yahoo.com",
        "password": "uclm-24240681",
        "department_code": "CTE",
        "program_code": "BSED-E",
        "is_superuser": False,
        "pin": None,
    },
    {
        "role": "student",
        "school_id": "25218181",
        "first_name": "Jim Louise",
        "middle_name": None,
        "last_name": "Branzuela",
        "username": "uclm-25218181",
        "email": "jimlouisebranzuela@gmail.com",
        "password": "uclm-25218181",
        "department_code": "CCS",
        "program_code": "BSIT",
        "is_superuser": False,
        "pin": None,
    },
    {
        "role": "student",
        "school_id": "23246267",
        "first_name": "Harven Raye",
        "middle_name": None,
        "last_name": "Tampus",
        "username": "uclm-23246267",
        "email": "harvenraye.tampus2003@gmail.com",
        "password": "uclm-23246267",
        "department_code": "CCS",
        "program_code": "BSIT",
        "is_superuser": False,
        "pin": None,
    },
    {
        "role": "faculty",
        "school_id": "0202118",
        "first_name": "Glende",
        "middle_name": None,
        "last_name": "Brazil",
        "username": "uclm-0202118",
        "email": None,
        "password": "uclm-0202118",
        "department_code": "CCS",
        "program_code": None,
        "is_superuser": False,
        "pin": None,
    },
    {
        "role": "faculty",
        "school_id": "02018105",
        "first_name": "Christine",
        "middle_name": None,
        "last_name": "Gepiga",
        "username": "uclm-02018105",
        "email": None,
        "password": "uclm-02018105",
        "department_code": "CCS",
        "program_code": None,
        "is_superuser": False,
        "pin": None,
    },
    {
        "role": "faculty",
        "school_id": "0200004",
        "first_name": "Alexander",
        "middle_name": None,
        "last_name": "Bucol",
        "username": "uclm-0200004",
        "email": None,
        "password": "uclm-0200004",
        "department_code": "CCS",
        "program_code": None,
        "is_superuser": False,
        "pin": None,
    },
    {
        "role": "faculty",
        "school_id": "0200908",
        "first_name": "Analou",
        "middle_name": None,
        "last_name": "Cag Ong",
        "username": "uclm-0200908",
        "email": None,
        "password": "uclm-0200908",
        "department_code": "CCS",
        "program_code": None,
        "is_superuser": False,
        "pin": None,
    },
    {
        "role": "department_head",
        "school_id": "0201242",
        "first_name": "Janette",
        "middle_name": None,
        "last_name": "Tanquis",
        "username": "uclm-0201242",
        "email": None,
        "password": "uclm-0201242",
        "department_code": "CCS",
        "program_code": None,
        "is_superuser": False,
        "pin": None,
    },
    {
        "role": "university_admin",
        "school_id": "UCLM-ADM-001",
        "first_name": "Helen",
        "middle_name": None,
        "last_name": "Bautista",
        "username": "uclm.helen.bautista",
        "email": "helen.bautista@uclm.edu.ph",
        "password": "AdminWork7!",
        "department_code": None,
        "program_code": None,
        "is_superuser": False,
        "pin": "482915",
    },
    {
        "role": "university_admin",
        "school_id": "UCLM-DEP-002",
        "first_name": "Eduardo",
        "middle_name": None,
        "last_name": "Perez",
        "username": "uclm.eduardo.perez",
        "email": "eduardo.perez@uclm.edu.ph",
        "password": "Headship8@",
        "department_code": None,
        "program_code": None,
        "is_superuser": False,
        "pin": "418273",
    },
    {
        "role": "platform_admin",
        "school_id": "UCLM-SUP-001",
        "first_name": "Victor",
        "middle_name": None,
        "last_name": "Delgado",
        "username": "uclm.victor.delgado",
        "email": "victor.delgado@uclm.edu.ph",
        "password": "Sup3rAdmin!",
        "department_code": None,
        "program_code": None,
        "is_superuser": True,
        "pin": "907531",
    },
    {
        "role": "platform_admin",
        "school_id": "UCLM-DEP-003",
        "first_name": "Noemi",
        "middle_name": None,
        "last_name": "Castillo",
        "username": "uclm.noemi.castillo",
        "email": "noemi.castillo@uclm.edu.ph",
        "password": "DeptLead9!",
        "department_code": None,
        "program_code": None,
        "is_superuser": True,
        "pin": "564829",
    },
)


def _load_tables(bind: sa.Connection) -> dict[str, sa.Table]:
    metadata = sa.MetaData()
    return {
        "roles": sa.Table("roles", metadata, autoload_with=bind),
        "user_roles": sa.Table("user_roles", metadata, autoload_with=bind),
        "universities": sa.Table("universities", metadata, autoload_with=bind),
        "registration_requests": sa.Table(
            "university_registration_requests",
            metadata,
            autoload_with=bind,
        ),
        "users": sa.Table("users", metadata, autoload_with=bind),
        "major_departments": sa.Table(
            "major_departments", metadata, autoload_with=bind
        ),
        "departments": sa.Table("departments", metadata, autoload_with=bind),
        "programs": sa.Table("programs", metadata, autoload_with=bind),
    }


def _find_existing_user(
    bind: sa.Connection,
    users: sa.Table,
    *,
    university_id: int,
    username: str,
    school_id: str,
    email: str | None,
) -> sa.RowMapping | None:
    selectors: list[sa.ColumnElement[bool]] = [
        users.c.username == username,
        users.c.school_id == school_id,
    ]
    if email is not None:
        selectors.append(users.c.email == email)
    return (
        bind.execute(
            sa.select(users.c.id).where(
                users.c.university_id == university_id,
                sa.or_(*selectors),
            )
        )
        .mappings()
        .first()
    )


def upgrade() -> None:
    bind = op.get_bind()
    tables = _load_tables(bind)
    roles = tables["roles"]
    user_roles = tables["user_roles"]
    universities = tables["universities"]
    registration_requests = tables["registration_requests"]
    users = tables["users"]
    major_departments = tables["major_departments"]
    departments = tables["departments"]
    programs = tables["programs"]

    role_map = {
        str(row.name): int(row.id)
        for row in bind.execute(
            sa.select(roles.c.id, roles.c.name).where(
                roles.c.name.in_(
                    (
                        "student",
                        "faculty",
                        "department_head",
                        "university_admin",
                        "platform_admin",
                    )
                )
            )
        )
    }

    request_values = {
        **REGISTRATION_REQUEST_BASE,
        "registrant_first_name": "Helen",
        "registrant_last_name": "Bautista",
        "registrant_job_title": "University Administrator",
        "registrant_email": "helen.bautista@uclm.edu.ph",
        "has_authority": True,
        "accepted_terms": True,
        "resubmission_sequence": 1,
        "claim_status": "unclaimed",
        "claimed_by_user_id": None,
        "claim_started_at": None,
        "claim_last_active_at": None,
        "public_lookup_hash": hashlib.sha256(b"UCLM-SEED-PUBLIC-LOOKUP").hexdigest(),
    }

    request_row = (
        bind.execute(
            sa.select(registration_requests.c.id).where(
                registration_requests.c.acronym == REGISTRATION_REQUEST_BASE["acronym"]
            )
        )
        .mappings()
        .first()
    )
    if request_row is None:
        result = bind.execute(registration_requests.insert().values(**request_values))
        registration_request_id = int(result.inserted_primary_key[0])
    else:
        registration_request_id = int(request_row["id"])
        update_values = dict(request_values)
        update_values.pop("public_lookup_hash", None)
        bind.execute(
            registration_requests.update()
            .where(registration_requests.c.id == registration_request_id)
            .values(**update_values)
        )

    university_row = (
        bind.execute(
            sa.select(universities.c.id).where(
                universities.c.acronym == UNIVERSITY_DATA["acronym"]
            )
        )
        .mappings()
        .first()
    )
    university_values = {
        **UNIVERSITY_DATA,
        "university_registration_requests_id": registration_request_id,
    }
    if university_row is None:
        result = bind.execute(universities.insert().values(**university_values))
        university_id = int(result.inserted_primary_key[0])
    else:
        university_id = int(university_row["id"])
        bind.execute(
            universities.update()
            .where(universities.c.id == university_id)
            .values(**university_values)
        )

    retained_usernames = tuple(str(user["username"]) for user in SEED_USERS)
    extra_user_ids = [
        int(row.id)
        for row in bind.execute(
            sa.select(users.c.id).where(
                users.c.university_id == university_id,
                sa.not_(users.c.username.in_(retained_usernames)),
            )
        )
    ]
    if extra_user_ids:
        bind.execute(
            user_roles.delete().where(user_roles.c.user_id.in_(extra_user_ids))
        )
        bind.execute(users.delete().where(users.c.id.in_(extra_user_ids)))

    bind.execute(programs.delete().where(programs.c.university_id == university_id))
    bind.execute(
        departments.delete().where(departments.c.university_id == university_id)
    )
    bind.execute(
        major_departments.delete().where(
            major_departments.c.university_id == university_id
        )
    )

    major_department_ids: dict[str, int] = {}
    for seed in SEED_MAJOR_DEPARTMENTS:
        result = bind.execute(
            major_departments.insert().values(
                university_id=university_id,
                name=seed["name"],
                code=seed["code"],
            )
        )
        major_department_ids[seed["code"]] = int(result.inserted_primary_key[0])

    department_ids: dict[str, int] = {}
    for seed in SEED_DEPARTMENTS:
        result = bind.execute(
            departments.insert().values(
                university_id=university_id,
                major_department_id=major_department_ids[
                    str(seed["major_department_code"])
                ],
                name=seed["name"],
                short_name=seed["code"],
            )
        )
        department_ids[seed["code"]] = int(result.inserted_primary_key[0])

    program_ids: dict[str, int] = {}
    for seed in SEED_PROGRAMS:
        result = bind.execute(
            programs.insert().values(
                university_id=university_id,
                department_id=department_ids[seed["department_code"]],
                name=seed["name"],
                program_code=seed["code"],
            )
        )
        program_ids[seed["code"]] = int(result.inserted_primary_key[0])

    seeded_role_ids = set(role_map.values())
    user_ids: dict[str, int] = {}
    for seed in SEED_USERS:
        existing = _find_existing_user(
            bind,
            users,
            university_id=university_id,
            username=str(seed["username"]),
            school_id=str(seed["school_id"]),
            email=seed["email"] if isinstance(seed["email"], str) else None,
        )
        password_hash = PASSWORD_HELPER.hash(str(seed["password"]))
        pin_value = seed["pin"]
        pin_hash = (
            PASSWORD_HELPER.hash(str(pin_value)) if isinstance(pin_value, str) else None
        )
        values = {
            "university_id": university_id,
            "department_id": (
                department_ids[str(seed["department_code"])]
                if isinstance(seed["department_code"], str)
                else None
            ),
            "program_id": (
                program_ids[str(seed["program_code"])]
                if isinstance(seed["program_code"], str)
                else None
            ),
            "school_id": seed["school_id"],
            "first_name": seed["first_name"],
            "middle_name": seed["middle_name"],
            "last_name": seed["last_name"],
            "username": seed["username"],
            "email": seed["email"],
            "password_hash": password_hash,
            "status": "active",
            "is_active": True,
            "is_verified": True,
            "is_superuser": bool(seed["is_superuser"]),
            "pin_hash": pin_hash,
            "token_version": 1,
            "bruteforce_locked_until": None,
        }
        if existing is None:
            result = bind.execute(users.insert().values(**values))
            user_id = int(result.inserted_primary_key[0])
        else:
            user_id = int(existing["id"])
            bind.execute(users.update().where(users.c.id == user_id).values(**values))

        role_id = role_map[str(seed["role"])]
        bind.execute(
            user_roles.delete().where(
                user_roles.c.user_id == user_id,
                user_roles.c.role_id.in_(seeded_role_ids - {role_id}),
            )
        )
        existing_link = bind.execute(
            sa.select(user_roles.c.user_id).where(
                user_roles.c.user_id == user_id,
                user_roles.c.role_id == role_id,
            )
        ).first()
        if existing_link is None:
            bind.execute(user_roles.insert().values(user_id=user_id, role_id=role_id))
        user_ids[str(seed["username"])] = user_id

    bind.execute(
        departments.update()
        .where(departments.c.id == department_ids["CCS"])
        .values(head_user_id=user_ids["uclm-0201242"])
    )

    bind.execute(
        registration_requests.update()
        .where(registration_requests.c.id == registration_request_id)
        .values(
            decision_outcome="approved",
            decision_by_user_id=user_ids["uclm.victor.delgado"],
            decision_at=sa.func.now(),
            claimed_by_user_id=None,
            claim_status="unclaimed",
            claim_started_at=None,
            claim_last_active_at=None,
        )
    )


def downgrade() -> None:
    # The cleanup removes development-only seed rows and is not meaningfully reversible.
    pass
