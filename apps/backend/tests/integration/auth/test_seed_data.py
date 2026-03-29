from __future__ import annotations

from collections import Counter

import pytest
from app.db.seeds import SEED_USERS, seed_uclm
from app.models.role import Role
from app.models.university import University, UniversityRegistrationRequest
from app.models.user import User
from app.models.user_role import UserRole
from fastapi_users.password import PasswordHelper
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

password_helper = PasswordHelper()


@pytest.mark.asyncio
async def test_seed_uclm_data_populates_expected_records(db_session: AsyncSession) -> None:
    """The seeding helper should provision tenant, roles, and users."""

    await seed_uclm(db_session)

    university_result = await db_session.execute(
        select(University).where(University.acronym == 'UCLM')
    )
    university = university_result.scalar_one()
    assert university.name == 'University of Cebu: Lapu-Lapu and Mandaue'
    assert university.city == 'Mandaue City'
    assert university.status == 'active'

    registration_result = await db_session.execute(
        select(UniversityRegistrationRequest).where(UniversityRegistrationRequest.acronym == 'UCLM')
    )
    registration = registration_result.scalar_one()
    assert registration.university_name == 'University of Cebu: Lapu-Lapu and Mandaue'
    assert registration.status == 'approved'
    assert registration.city == 'Mandaue City'
    assert registration.country == 'Philippines'

    user_count_result = await db_session.execute(
        select(func.count(User.id)).where(User.university_id == university.id)
    )
    assert user_count_result.scalar_one() == len(SEED_USERS)

    role_counts_result = await db_session.execute(
        select(Role.name, func.count(UserRole.user_id))
        .join(UserRole, Role.id == UserRole.role_id)
        .join(User, User.id == UserRole.user_id)
        .where(User.university_id == university.id)
        .group_by(Role.name)
    )
    role_counts = {row[0]: row[1] for row in role_counts_result.all()}
    expected_role_counts = Counter(user.role for user in SEED_USERS)
    for role_name, expected_count in expected_role_counts.items():
        assert role_counts.get(role_name) == expected_count

    admin_result = await db_session.execute(
        select(User).where(User.username == 'uclm.helen.bautista')
    )
    admin_user = admin_result.scalar_one()
    assert admin_user.pin_hash is not None
    verified, _ = password_helper.verify_and_update('482915', admin_user.pin_hash)
    assert verified

    super_admin_result = await db_session.execute(
        select(User).where(User.username == 'uclm.victor.delgado')
    )
    super_admin = super_admin_result.scalar_one()
    assert super_admin.pin_hash is not None
    verified, _ = password_helper.verify_and_update('907531', super_admin.pin_hash)
    assert verified
    assert super_admin.is_superuser is True

    # Ensure standard roles never carry PINs.
    standard_users_result = await db_session.execute(
        select(User)
        .join(UserRole, User.id == UserRole.user_id)
        .join(Role, UserRole.role_id == Role.id)
        .where(Role.name.in_(('student', 'faculty', 'department_head')))
    )
    for user in standard_users_result.scalars():
        assert user.pin_hash is None
