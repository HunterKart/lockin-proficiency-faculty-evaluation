from __future__ import annotations

from collections import Counter

import pytest
from app.db.seeds import SEED_USERS, seed_uclm
from app.models.academic import SchoolTerm, SchoolYear, TermSemester
from app.models.role import Role
from app.models.university import University, UniversityRegistrationRequest
from app.models.user import User
from app.models.user_role import UserRole
from fastapi_users.password import PasswordHelper
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

password_helper = PasswordHelper()


@pytest.mark.asyncio
async def test_seed_uclm_data_populates_expected_records(
    db_session: AsyncSession,
) -> None:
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
    assert registration.registrant_first_name == 'Helen'
    assert registration.registrant_last_name == 'Bautista'
    assert registration.registrant_email == 'helen.bautista@uclm.edu.ph'
    assert registration.claimed_by_user_id is None
    assert registration.claim_started_at is None
    assert registration.claim_last_active_at is None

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

    platform_admin_result = await db_session.execute(
        select(User).where(User.username == 'uclm.victor.delgado')
    )
    platform_admin = platform_admin_result.scalar_one()
    assert platform_admin.pin_hash is not None
    verified, _ = password_helper.verify_and_update('907531', platform_admin.pin_hash)
    assert verified
    assert platform_admin.is_superuser is True

    jim_result = await db_session.execute(select(User).where(User.username == 'uclm-25218181'))
    jim = jim_result.scalar_one()
    assert jim.email == 'jimlouisebranzuela@gmail.com'
    assert jim.is_verified is True

    harven_result = await db_session.execute(select(User).where(User.username == 'uclm-23246267'))
    harven = harven_result.scalar_one()
    assert harven.first_name == 'Harven Raye'
    assert harven.last_name == 'Tampus'
    assert harven.email == 'harvenraye.tampus2003@gmail.com'

    school_year_rows = (
        await db_session.execute(
            select(SchoolYear.year_start, SchoolYear.year_end)
            .where(SchoolYear.university_id == university.id)
            .order_by(SchoolYear.year_start)
        )
    ).all()
    assert school_year_rows == [(year_start, year_start + 1) for year_start in range(2020, 2027)]

    school_year_ids = [
        school_year_id
        for school_year_id in (
            await db_session.execute(
                select(SchoolYear.id).where(SchoolYear.university_id == university.id)
            )
        ).scalars()
    ]
    term_rows = (
        await db_session.execute(
            select(SchoolTerm.school_year_id, SchoolTerm.semester)
            .where(SchoolTerm.school_year_id.in_(school_year_ids))
            .order_by(SchoolTerm.school_year_id, SchoolTerm.semester)
        )
    ).all()
    semesters_by_year: dict[int, set[str]] = {}
    for school_year_id, semester in term_rows:
        semesters_by_year.setdefault(int(school_year_id), set()).add(
            semester.value if hasattr(semester, 'value') else str(semester)
        )
    assert semesters_by_year
    assert all(
        semesters == {semester.value for semester in TermSemester}
        for semesters in semesters_by_year.values()
    )

    # Ensure standard roles never carry PINs.
    standard_users_result = await db_session.execute(
        select(User)
        .join(UserRole, User.id == UserRole.user_id)
        .join(Role, UserRole.role_id == Role.id)
        .where(Role.name.in_(('student', 'faculty', 'department_head')))
    )
    for user in standard_users_result.scalars():
        assert user.pin_hash is None
