from __future__ import annotations

from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.role import Role, RoleName
from app.models.user import User
from app.models.user_role import UserRole

ROLE_PRIORITY: tuple[RoleName, ...] = (
    RoleName.PLATFORM_ADMIN,
    RoleName.UNIVERSITY_ADMIN,
    RoleName.DEPARTMENT_HEAD,
    RoleName.FACULTY,
    RoleName.STUDENT,
)

STANDARD_ROLES: set[RoleName] = {
    RoleName.STUDENT,
    RoleName.FACULTY,
    RoleName.DEPARTMENT_HEAD,
}

ELEVATED_ROLES: set[RoleName] = {
    RoleName.UNIVERSITY_ADMIN,
    RoleName.PLATFORM_ADMIN,
}

ROLE_REDIRECT_PATHS: dict[RoleName, str] = {
    RoleName.STUDENT: '/dashboard/student',
    RoleName.FACULTY: '/dashboard/faculty',
    RoleName.DEPARTMENT_HEAD: '/dashboard/department-head',
    RoleName.UNIVERSITY_ADMIN: '/dashboard/university-admin',
    RoleName.PLATFORM_ADMIN: '/dashboard/super-admin',
}


def get_role_names(user: User) -> set[str]:
    """Return the set of role names assigned to the user."""

    return {user_role.role.name for user_role in user.user_roles if user_role.role is not None}


def has_any_role(user: User, roles: Iterable[RoleName | str]) -> bool:
    """Check if a user possesses any of the provided roles."""

    desired = {role.value if isinstance(role, RoleName) else str(role) for role in roles}
    return not desired.isdisjoint(get_role_names(user))


def is_elevated_role(user: User) -> bool:
    """Return True if the user holds an elevated administrative role."""

    return has_any_role(user, {RoleName.UNIVERSITY_ADMIN, RoleName.PLATFORM_ADMIN})


def is_same_tenant(user: User, tenant_id: int) -> bool:
    """Check if the user belongs to the provided tenant identifier."""

    return user.university_id == tenant_id


async def fetch_role_names(
    session: AsyncSession,
    user_id: int,
) -> set[RoleName]:
    """Pull role names for the provided user id using an explicit query."""

    result = await session.execute(
        select(Role.name)
        .join(UserRole, UserRole.role_id == Role.id)
        .where(UserRole.user_id == user_id),
    )
    return {RoleName(row[0]) for row in result.all()}


def choose_primary_role(role_names: Iterable[RoleName]) -> RoleName | None:
    """Select the highest-priority role from the provided collection."""

    role_set = set(role_names)
    for role in ROLE_PRIORITY:
        if role in role_set:
            return role
    return None


def redirect_path_for_role(role: RoleName) -> str:
    """Return the dashboard path associated with the provided role."""

    return ROLE_REDIRECT_PATHS[role]
