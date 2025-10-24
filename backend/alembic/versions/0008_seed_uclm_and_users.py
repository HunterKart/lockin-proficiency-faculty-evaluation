"""seed uclm tenant and users

Revision ID: 0008_seed_uclm_and_users
Revises: 0007_add_verification_tokens
Create Date: 2025-10-24 00:00:00.000000

"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.orm import Session

from app.db.seeds import SEED_ROLE_NAMES, SEED_USERS, seed_uclm_sync

revision = '0008_seed_uclm_and_users'
down_revision = '0007_add_verification_tokens'
branch_labels = None
depends_on = None

UNIVERSITY_ACRONYM = 'UCLM'
ROLE_NAMES = SEED_ROLE_NAMES
USER_EMAILS = tuple(user.email for user in SEED_USERS)


def upgrade() -> None:
    bind = op.get_bind()
    session = Session(bind=bind)
    try:
        seed_uclm_sync(session)
    finally:
        session.close()


def downgrade() -> None:
    bind = op.get_bind()
    session = Session(bind=bind)
    users_table = sa.table(
        'users',
        sa.column('id', sa.Integer),
        sa.column('email', sa.String),
    )
    user_roles_table = sa.table(
        'user_roles',
        sa.column('user_id', sa.Integer),
    )
    universities_table = sa.table(
        'universities',
        sa.column('id', sa.Integer),
        sa.column('acronym', sa.String),
    )
    registration_table = sa.table(
        'university_registration_requests',
        sa.column('id', sa.Integer),
        sa.column('acronym', sa.String),
    )
    roles_table = sa.table(
        'roles',
        sa.column('id', sa.Integer),
        sa.column('name', sa.String),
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
                sa.delete(user_roles_table).where(user_roles_table.c.user_id.in_(user_ids))
            )
            session.execute(sa.delete(users_table).where(users_table.c.id.in_(user_ids)))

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
