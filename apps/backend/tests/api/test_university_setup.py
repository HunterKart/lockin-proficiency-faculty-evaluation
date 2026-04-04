from __future__ import annotations

import pytest
from app.models.department import Department
from app.models.program import Program
from app.models.role import RoleName
from app.models.university import University
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from fastapi import status
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .conftest import AdminContext, login_admin, login_context


async def _seed_department_head(
    db_session: AsyncSession,
    *,
    university: University,
    roles,
    email: str = 'head@example.edu',
) -> User:
    user = User(
        university_id=university.id,
        school_id=f'H-{email}',
        first_name='Dahlia',
        last_name='Head',
        username=email.split('@', 1)[0],
        email=email,
        hashed_password='hashed',
        status=UserStatus.ACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    db_session.add(user)
    await db_session.flush()
    db_session.add_all(
        [
            UserRole(user_id=user.id, role_id=roles[RoleName.FACULTY].id),
            UserRole(user_id=user.id, role_id=roles[RoleName.DEPARTMENT_HEAD].id),
        ]
    )
    await db_session.commit()
    await db_session.refresh(user)
    return user


@pytest.mark.asyncio
async def test_list_departments_programs_returns_child_departments_with_parent_labels(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    head_user = await _seed_department_head(
        db_session,
        university=admin_context.university,
        roles=roles,
    )
    major = Department(
        university_id=admin_context.university.id,
        name='College',
        short_name='COL',
    )
    other_major = Department(
        university_id=admin_context.university.id,
        name='Basic Education',
        short_name='BED',
    )
    db_session.add_all([major, other_major])
    await db_session.flush()
    child = Department(
        university_id=admin_context.university.id,
        name='College of Computer Science',
        short_name='CCS',
        parent_department_id=major.id,
        head_user_id=head_user.id,
    )
    db_session.add(child)
    await db_session.flush()
    db_session.add_all(
        [
            Program(
                university_id=admin_context.university.id,
                department_id=child.id,
                name='BS Information Technology',
                program_code='BSIT',
            ),
            Program(
                university_id=admin_context.university.id,
                department_id=child.id,
                name='BS Computer Science',
                program_code='BSCS',
            ),
        ]
    )
    await db_session.commit()

    response = await api_client.get('/api/v1/university-admin/university-setup/departments-programs')

    assert response.status_code == status.HTTP_200_OK, response.text
    body = response.json()
    assert [item['name'] for item in body['majorDepartments']] == ['Basic Education', 'College']
    assert len(body['departments']) == 1
    department = body['departments'][0]
    assert department['majorDepartmentName'] == 'College'
    assert department['headDisplayName'] == 'Dahlia Head'
    assert [program['programCode'] for program in department['programs']] == ['BSCS', 'BSIT']
    assert any(option['id'] == head_user.id for option in body['headUsers'])


@pytest.mark.asyncio
async def test_create_update_and_delete_department_and_program(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
) -> None:
    await login_admin(api_client, admin_context)
    head_user = await _seed_department_head(
        db_session,
        university=admin_context.university,
        roles=roles,
        email='assigned-head@example.edu',
    )
    major = Department(
        university_id=admin_context.university.id,
        name='College',
        short_name='COL',
    )
    db_session.add(major)
    await db_session.commit()

    create_department = await api_client.post(
        '/api/v1/university-admin/university-setup/departments',
        json={
            'name': 'College of Engineering',
            'shortName': 'COE',
            'majorDepartmentId': major.id,
            'headUserId': head_user.id,
        },
    )
    assert create_department.status_code == status.HTTP_201_CREATED, create_department.text
    created_department = create_department.json()
    assert created_department['majorDepartmentName'] == 'College'

    create_program = await api_client.post(
        f"/api/v1/university-admin/university-setup/departments/{created_department['id']}/programs",
        json={'name': 'BS Civil Engineering', 'programCode': 'BSCE'},
    )
    assert create_program.status_code == status.HTTP_201_CREATED, create_program.text
    created_program = create_program.json()

    update_department = await api_client.patch(
        f"/api/v1/university-admin/university-setup/departments/{created_department['id']}",
        json={
            'name': 'College of Engineering and Architecture',
            'shortName': 'CEA',
            'majorDepartmentId': major.id,
            'headUserId': head_user.id,
        },
    )
    assert update_department.status_code == status.HTTP_200_OK, update_department.text
    assert update_department.json()['name'] == 'College of Engineering and Architecture'

    update_program = await api_client.patch(
        f"/api/v1/university-admin/university-setup/programs/{created_program['id']}",
        json={'name': 'BS Civil Engineering Honors', 'programCode': 'BSCEH'},
    )
    assert update_program.status_code == status.HTTP_200_OK, update_program.text
    assert update_program.json()['programCode'] == 'BSCEH'

    delete_program = await api_client.delete(
        f"/api/v1/university-admin/university-setup/programs/{created_program['id']}"
    )
    assert delete_program.status_code == status.HTTP_204_NO_CONTENT, delete_program.text

    delete_department = await api_client.delete(
        f"/api/v1/university-admin/university-setup/departments/{created_department['id']}"
    )
    assert delete_department.status_code == status.HTTP_204_NO_CONTENT, delete_department.text

    remaining_department = await db_session.scalar(
        select(Department.id).where(Department.id == created_department['id'])
    )
    remaining_program = await db_session.scalar(select(Program.id).where(Program.id == created_program['id']))
    assert remaining_department is None
    assert remaining_program is None


@pytest.mark.asyncio
async def test_department_crud_rejects_cross_tenant_parent_or_head_user(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    roles,
    university_factory,
) -> None:
    await login_admin(api_client, admin_context)
    other_university = await university_factory(name='Other Tenant')
    other_major = Department(
        university_id=other_university.id,
        name='Other College',
        short_name='OC',
    )
    db_session.add(other_major)
    await db_session.flush()
    other_head = await _seed_department_head(
        db_session,
        university=other_university,
        roles=roles,
        email='other-head@example.edu',
    )

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/departments',
        json={
            'name': 'College of Business',
            'shortName': 'COB',
            'majorDepartmentId': other_major.id,
            'headUserId': other_head.id,
        },
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST, response.text
    body = response.json()
    assert body['error']['code'] == 'MAJOR_DEPARTMENT_INVALID'
    assert body['requestId']


@pytest.mark.asyncio
async def test_department_and_program_conflicts_return_user_safe_errors(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    major = Department(
        university_id=admin_context.university.id,
        name='College',
        short_name='COL',
    )
    db_session.add(major)
    await db_session.flush()
    department = Department(
        university_id=admin_context.university.id,
        name='College of Computer Science',
        short_name='CCS',
        parent_department_id=major.id,
    )
    db_session.add(department)
    await db_session.flush()
    db_session.add(
        Program(
            university_id=admin_context.university.id,
            department_id=department.id,
            name='BS Information Technology',
            program_code='BSIT',
        )
    )
    await db_session.commit()

    duplicate_department = await api_client.post(
        '/api/v1/university-admin/university-setup/departments',
        json={
            'name': 'College of Computer Science',
            'shortName': 'CCS2',
            'majorDepartmentId': major.id,
        },
    )
    assert duplicate_department.status_code == status.HTTP_409_CONFLICT, duplicate_department.text
    assert duplicate_department.json()['error']['code'] == 'DEPARTMENT_CONFLICT'

    duplicate_program = await api_client.post(
        f'/api/v1/university-admin/university-setup/departments/{department.id}/programs',
        json={'name': 'BSIT Evening', 'programCode': 'BSIT'},
    )
    assert duplicate_program.status_code == status.HTTP_409_CONFLICT, duplicate_program.text
    assert duplicate_program.json()['error']['code'] == 'PROGRAM_CONFLICT'


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ('context_name', 'expected_status'),
    [('faculty_context', status.HTTP_403_FORBIDDEN), ('super_admin_context', status.HTTP_403_FORBIDDEN)],
)
async def test_university_setup_requires_university_admin_role(
    api_client: AsyncClient,
    request,
    context_name: str,
    expected_status: int,
) -> None:
    context = request.getfixturevalue(context_name)
    await login_context(api_client, context)

    response = await api_client.get('/api/v1/university-admin/university-setup/departments-programs')

    assert response.status_code == expected_status, response.text
    assert response.json()['error']['code'] == 'FORBIDDEN'
