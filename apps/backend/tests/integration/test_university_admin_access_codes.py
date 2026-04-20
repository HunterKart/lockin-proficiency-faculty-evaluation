from __future__ import annotations

from datetime import timedelta

import pytest
from app.core.timezone import now
from app.models.registration_code import RegistrationCode, RegistrationCodeStatus
from app.models.role import RoleName
from app.models.university import University
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from fastapi import status
from fastapi_users.password import PasswordHelper
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

pytestmark = pytest.mark.asyncio

password_helper = PasswordHelper()
ADMIN_PIN = '123456'


async def _login_university_admin(
    client: AsyncClient,
    *,
    identifier: str,
    password: str,
    pin: str,
) -> None:
    login = await client.post(
        '/api/v1/auth/login', json={'identifier': identifier, 'password': password}
    )
    assert login.status_code in {status.HTTP_200_OK, status.HTTP_202_ACCEPTED}
    if login.status_code == status.HTTP_202_ACCEPTED:
        challenge_id = login.json()['pin_challenge_id']
        verify = await client.post(
            '/api/v1/auth/pin/verify',
            json={'pin_challenge_id': challenge_id, 'pin': pin},
        )
        assert verify.status_code == status.HTTP_200_OK


@pytest.fixture
async def university_admin_user(
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, object],
) -> tuple[User, str, str]:
    password = 'AdminPass!1'
    pin = ADMIN_PIN
    user = User(
        university_id=university.id,
        school_id='UA-0001',
        first_name='Ava',
        last_name='Admin',
        username='ua.admin',
        email='ua.admin@example.edu',
        hashed_password=password_helper.hash(password),
        pin_hash=password_helper.hash(pin),
        status=UserStatus.ACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    db_session.add(user)
    await db_session.flush()
    db_session.add(UserRole(user_id=user.id, role_id=roles[RoleName.UNIVERSITY_ADMIN].id))
    await db_session.commit()
    await db_session.refresh(user)
    return user, password, pin


@pytest.fixture
async def other_university_admin_user(
    db_session: AsyncSession,
    roles: dict[RoleName, object],
) -> tuple[User, str, str]:
    university = University(
        name='Other University',
        acronym='OU',
        street='123 Other Road',
        city='Other City',
        province='Other Province',
        country='Philippines',
        postal_code='6000',
        official_website='https://other.example.edu',
    )
    db_session.add(university)
    await db_session.flush()

    password = 'OtherPass!1'
    pin = ADMIN_PIN
    user = User(
        university_id=university.id,
        school_id='OUA-0001',
        first_name='Olive',
        last_name='Other',
        username='ou.admin',
        email='ou.admin@example.edu',
        hashed_password=password_helper.hash(password),
        pin_hash=password_helper.hash(pin),
        status=UserStatus.ACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    db_session.add(user)
    await db_session.flush()
    db_session.add(UserRole(user_id=user.id, role_id=roles[RoleName.UNIVERSITY_ADMIN].id))
    await db_session.commit()
    await db_session.refresh(user)
    return user, password, pin


async def _create_code(
    session: AsyncSession,
    *,
    university_id: int,
    role_id: int,
    code_value: str,
    status_value: str = RegistrationCodeStatus.ACTIVE.value,
    uses_limit: int = 1,
    uses_current: int = 0,
    archived: bool = False,
) -> RegistrationCode:
    timestamp = now()
    record = RegistrationCode(
        university_id=university_id,
        role_id=role_id,
        code_value=code_value,
        max_uses=uses_limit,
        current_uses=uses_current,
        status=status_value,
        expires_at=timestamp + timedelta(days=5),
        created_by_user_id=None,
        updated_by_user_id=None,
        updated_at=timestamp,
        version=1,
        archived_at=timestamp if archived else None,
        archived_by_user_id=None,
        soft_delete_expires_at=(timestamp + timedelta(days=7)) if archived else None,
        deleted_at=None,
    )
    session.add(record)
    await session.flush()
    return record


@pytest.mark.asyncio
async def test_list_access_codes_is_tenant_scoped(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, object],
    university_admin_user: tuple[User, str, str],
    other_university_admin_user: tuple[User, str, str],
) -> None:
    student_role = roles[RoleName.STUDENT]
    faculty_role = roles[RoleName.FACULTY]

    await _create_code(
        db_session,
        university_id=university.id,
        role_id=student_role.id,
        code_value='TU-STU-LIST01',
    )
    await _create_code(
        db_session,
        university_id=university.id,
        role_id=faculty_role.id,
        code_value='TU-FAC-LIST02',
        status_value=RegistrationCodeStatus.INACTIVE.value,
    )
    other_user, _, _ = other_university_admin_user
    await _create_code(
        db_session,
        university_id=other_user.university_id,
        role_id=student_role.id,
        code_value='OU-STU-HIDDEN',
    )
    await db_session.commit()

    user, password, pin = university_admin_user
    await _login_university_admin(
        api_client, identifier=user.email or user.username, password=password, pin=pin
    )

    response = await api_client.get('/api/v1/university-admin/registration/access-codes')
    assert response.status_code == status.HTTP_200_OK
    body = response.json()
    codes = {entry['code'] for entry in body['data']}
    assert 'TU-STU-LIST01' in codes
    assert 'TU-FAC-LIST02' in codes
    assert 'OU-STU-HIDDEN' not in codes

    closed_response = await api_client.get(
        '/api/v1/university-admin/registration/access-codes',
        params={'tab': 'closed'},
    )
    assert closed_response.status_code == status.HTTP_200_OK
    closed_codes = {entry['code'] for entry in closed_response.json()['data']}
    assert 'TU-FAC-LIST02' in closed_codes
    assert 'TU-STU-LIST01' not in closed_codes

    assert body['summary']['totalGenerated'] == 2
    assert body['summary']['revoked'] == 1


@pytest.mark.asyncio
async def test_list_access_codes_accepts_page_size_five_and_rejects_four(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, object],
    university_admin_user: tuple[User, str, str],
) -> None:
    await _create_code(
        db_session,
        university_id=university.id,
        role_id=roles[RoleName.STUDENT].id,
        code_value='TU-STU-PAGESZ',
    )
    await db_session.commit()

    user, password, pin = university_admin_user
    await _login_university_admin(
        api_client, identifier=user.email or user.username, password=password, pin=pin
    )

    valid_response = await api_client.get(
        '/api/v1/university-admin/registration/access-codes',
        params={'page': 1, 'pageSize': 5},
    )
    assert valid_response.status_code == status.HTTP_200_OK
    assert valid_response.json()['pagination']['pageSize'] == 5

    invalid_response = await api_client.get(
        '/api/v1/university-admin/registration/access-codes',
        params={'page': 1, 'pageSize': 4},
    )
    assert invalid_response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT


@pytest.mark.asyncio
async def test_list_access_codes_accepts_operational_active_closed_and_legacy_tab_aliases(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, object],
    university_admin_user: tuple[User, str, str],
) -> None:
    student_role = roles[RoleName.STUDENT]

    await _create_code(
        db_session,
        university_id=university.id,
        role_id=student_role.id,
        code_value='TU-STU-ACTIVE01',
    )
    await _create_code(
        db_session,
        university_id=university.id,
        role_id=student_role.id,
        code_value='TU-STU-CLOSED01',
        status_value=RegistrationCodeStatus.INACTIVE.value,
    )
    await _create_code(
        db_session,
        university_id=university.id,
        role_id=student_role.id,
        code_value='TU-STU-ARCH01',
        status_value=RegistrationCodeStatus.INACTIVE.value,
        archived=True,
    )
    await db_session.commit()

    user, password, pin = university_admin_user
    await _login_university_admin(
        api_client, identifier=user.email or user.username, password=password, pin=pin
    )

    active_response = await api_client.get(
        '/api/v1/university-admin/registration/access-codes',
        params={'tab': 'active', 'page': 1, 'pageSize': 5},
    )
    assert active_response.status_code == status.HTTP_200_OK
    active_codes = {item['code'] for item in active_response.json()['data']}
    assert 'TU-STU-ACTIVE01' in active_codes
    assert 'TU-STU-CLOSED01' not in active_codes
    assert 'TU-STU-ARCH01' not in active_codes

    closed_response = await api_client.get(
        '/api/v1/university-admin/registration/access-codes',
        params={'tab': 'closed', 'page': 1, 'pageSize': 5},
    )
    assert closed_response.status_code == status.HTTP_200_OK
    closed_codes = {item['code'] for item in closed_response.json()['data']}
    assert 'TU-STU-ACTIVE01' not in closed_codes
    assert 'TU-STU-CLOSED01' in closed_codes
    assert 'TU-STU-ARCH01' not in closed_codes

    archived_response = await api_client.get(
        '/api/v1/university-admin/registration/access-codes',
        params={'tab': 'archived', 'page': 1, 'pageSize': 5},
    )
    assert archived_response.status_code == status.HTTP_200_OK
    archived_codes = {item['code'] for item in archived_response.json()['data']}
    assert 'TU-STU-ARCH01' in archived_codes
    assert 'TU-STU-ACTIVE01' not in archived_codes
    assert 'TU-STU-CLOSED01' not in archived_codes

    operational_response = await api_client.get(
        '/api/v1/university-admin/registration/access-codes',
        params={'tab': 'operational', 'page': 1, 'pageSize': 5},
    )
    assert operational_response.status_code == status.HTTP_200_OK
    operational_data = operational_response.json()['data']
    operational_codes = {item['code'] for item in operational_data}
    assert operational_codes == {'TU-STU-ACTIVE01', 'TU-STU-CLOSED01'}
    assert operational_data[0]['status'] == 'active'

    operational_include_archived_response = await api_client.get(
        '/api/v1/university-admin/registration/access-codes',
        params={
            'tab': 'operational',
            'status': 'all',
            'includeArchived': 'true',
            'page': 1,
            'pageSize': 5,
        },
    )
    assert operational_include_archived_response.status_code == status.HTTP_200_OK
    operational_include_archived_codes = {
        item['code'] for item in operational_include_archived_response.json()['data']
    }
    assert operational_include_archived_codes == {
        'TU-STU-ACTIVE01',
        'TU-STU-CLOSED01',
        'TU-STU-ARCH01',
    }

    all_tab_response = await api_client.get(
        '/api/v1/university-admin/registration/access-codes',
        params={'tab': 'all', 'page': 1, 'pageSize': 5},
    )
    assert all_tab_response.status_code == status.HTTP_200_OK
    all_tab_codes = {item['code'] for item in all_tab_response.json()['data']}
    assert all_tab_codes == operational_codes

    terminal_response = await api_client.get(
        '/api/v1/university-admin/registration/access-codes',
        params={'tab': 'terminal', 'page': 1, 'pageSize': 5},
    )
    assert terminal_response.status_code == status.HTTP_200_OK
    terminal_codes = {item['code'] for item in terminal_response.json()['data']}
    assert terminal_codes == closed_codes


@pytest.mark.asyncio
async def test_preview_confirm_creates_same_code_only_on_confirm(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university_admin_user: tuple[User, str, str],
) -> None:
    user, password, pin = university_admin_user
    await _login_university_admin(
        api_client, identifier=user.email or user.username, password=password, pin=pin
    )

    before_rows = (await db_session.execute(select(RegistrationCode.id))).all()

    preview_response = await api_client.post(
        '/api/v1/university-admin/registration/access-codes/preview',
        json={
            'role': 'student',
            'usesLimit': 3,
            'expiresAt': (now() + timedelta(days=7)).isoformat(),
        },
    )
    assert preview_response.status_code == status.HTTP_200_OK
    preview_payload = preview_response.json()
    assert preview_payload['reservationId']
    assert preview_payload['code']

    after_preview_rows = (await db_session.execute(select(RegistrationCode.id))).all()
    assert len(after_preview_rows) == len(before_rows)

    confirm_response = await api_client.post(
        '/api/v1/university-admin/registration/access-codes/confirm',
        json={'reservationId': preview_payload['reservationId']},
    )
    assert confirm_response.status_code == status.HTTP_201_CREATED
    confirmed_payload = confirm_response.json()
    assert confirmed_payload['code'] == preview_payload['code']

    after_confirm_rows = (await db_session.execute(select(RegistrationCode.id))).all()
    assert len(after_confirm_rows) == len(before_rows) + 1

    replay_confirm = await api_client.post(
        '/api/v1/university-admin/registration/access-codes/confirm',
        json={'reservationId': preview_payload['reservationId']},
    )
    assert replay_confirm.status_code == status.HTTP_409_CONFLICT
    assert replay_confirm.json()['error']['code'] == 'ACCESS_CODE_PREVIEW_EXPIRED'


@pytest.mark.asyncio
async def test_discard_preview_invalidates_confirmation(
    api_client: AsyncClient,
    university_admin_user: tuple[User, str, str],
) -> None:
    user, password, pin = university_admin_user
    await _login_university_admin(
        api_client, identifier=user.email or user.username, password=password, pin=pin
    )

    preview_response = await api_client.post(
        '/api/v1/university-admin/registration/access-codes/preview',
        json={
            'role': 'faculty',
            'usesLimit': 4,
            'expiresAt': (now() + timedelta(days=7)).isoformat(),
        },
    )
    assert preview_response.status_code == status.HTTP_200_OK
    reservation_id = preview_response.json()['reservationId']

    discard_response = await api_client.delete(
        f'/api/v1/university-admin/registration/access-codes/preview/{reservation_id}'
    )
    assert discard_response.status_code == status.HTTP_204_NO_CONTENT

    confirm_response = await api_client.post(
        '/api/v1/university-admin/registration/access-codes/confirm',
        json={'reservationId': reservation_id},
    )
    assert confirm_response.status_code == status.HTTP_409_CONFLICT
    assert confirm_response.json()['error']['code'] == 'ACCESS_CODE_PREVIEW_EXPIRED'


@pytest.mark.asyncio
async def test_generate_update_revoke_flow(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university_admin_user: tuple[User, str, str],
) -> None:
    user, password, pin = university_admin_user
    await _login_university_admin(
        api_client, identifier=user.email or user.username, password=password, pin=pin
    )

    create_response = await api_client.post(
        '/api/v1/university-admin/registration/access-codes',
        json={
            'role': 'student',
            'usesLimit': 5,
            'expiresAt': (now() + timedelta(days=10)).isoformat(),
        },
    )
    assert create_response.status_code == status.HTTP_201_CREATED
    created = create_response.json()
    access_code_id = created['id']
    assert created['status'] == 'active'
    assert created['createdBy']['id'] == user.id

    update_response = await api_client.patch(
        f'/api/v1/university-admin/registration/access-codes/{access_code_id}',
        json={'version': created['version'], 'usesLimit': 10},
    )
    assert update_response.status_code == status.HTTP_200_OK
    updated = update_response.json()
    assert updated['usesLimit'] == 10
    assert updated['version'] == created['version'] + 1

    revoke_invalid = await api_client.post(
        f'/api/v1/university-admin/registration/access-codes/{access_code_id}/revoke',
        json={'version': updated['version'], 'confirmationPhrase': 'wrong phrase'},
    )
    assert revoke_invalid.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT

    revoke_response = await api_client.post(
        f'/api/v1/university-admin/registration/access-codes/{access_code_id}/revoke',
        json={
            'version': updated['version'],
            'confirmationPhrase': 'Revoke Access Code',
        },
    )
    assert revoke_response.status_code == status.HTTP_200_OK
    revoked = revoke_response.json()
    assert revoked['status'] == 'revoked'

    second_update = await api_client.patch(
        f'/api/v1/university-admin/registration/access-codes/{access_code_id}',
        json={'version': revoked['version'], 'usesLimit': 12},
    )
    assert second_update.status_code == status.HTTP_409_CONFLICT
    conflict_body = second_update.json()
    assert conflict_body['error']['code'] == 'ACCESS_CODE_TERMINAL'
    assert 'requestId' in conflict_body


@pytest.mark.asyncio
async def test_generate_and_update_reject_zero_limit_and_past_expiry(
    api_client: AsyncClient,
    university_admin_user: tuple[User, str, str],
) -> None:
    user, password, pin = university_admin_user
    await _login_university_admin(
        api_client, identifier=user.email or user.username, password=password, pin=pin
    )

    zero_limit_create = await api_client.post(
        '/api/v1/university-admin/registration/access-codes',
        json={
            'role': 'student',
            'usesLimit': 0,
            'expiresAt': (now() + timedelta(days=10)).isoformat(),
        },
    )
    assert zero_limit_create.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT

    past_expiry_create = await api_client.post(
        '/api/v1/university-admin/registration/access-codes',
        json={
            'role': 'student',
            'usesLimit': 2,
            'expiresAt': (now() - timedelta(days=1)).isoformat(),
        },
    )
    assert past_expiry_create.status_code == status.HTTP_400_BAD_REQUEST
    assert past_expiry_create.json()['error']['code'] == 'ACCESS_CODE_EXPIRY_INVALID'

    valid_create = await api_client.post(
        '/api/v1/university-admin/registration/access-codes',
        json={
            'role': 'faculty',
            'usesLimit': 3,
            'expiresAt': (now() + timedelta(days=15)).isoformat(),
        },
    )
    assert valid_create.status_code == status.HTTP_201_CREATED
    created = valid_create.json()

    zero_limit_update = await api_client.patch(
        f'/api/v1/university-admin/registration/access-codes/{created["id"]}',
        json={'version': created['version'], 'usesLimit': 0},
    )
    assert zero_limit_update.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT

    past_expiry_update = await api_client.patch(
        f'/api/v1/university-admin/registration/access-codes/{created["id"]}',
        json={
            'version': created['version'],
            'expiresAt': (now() - timedelta(hours=2)).isoformat(),
        },
    )
    assert past_expiry_update.status_code == status.HTTP_400_BAD_REQUEST
    assert past_expiry_update.json()['error']['code'] == 'ACCESS_CODE_EXPIRY_INVALID'


@pytest.mark.asyncio
async def test_archive_restore_endpoint_disabled_and_audit_log(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, object],
    university_admin_user: tuple[User, str, str],
) -> None:
    faculty_role = roles[RoleName.FACULTY]
    terminal_code = await _create_code(
        db_session,
        university_id=university.id,
        role_id=faculty_role.id,
        code_value='TU-FAC-TERM01',
        status_value=RegistrationCodeStatus.INACTIVE.value,
    )
    await db_session.commit()

    user, password, pin = university_admin_user
    await _login_university_admin(
        api_client, identifier=user.email or user.username, password=password, pin=pin
    )

    archive_invalid = await api_client.post(
        f'/api/v1/university-admin/registration/access-codes/{terminal_code.id}/archive',
        json={'version': terminal_code.version, 'confirmationPhrase': 'wrong phrase'},
    )
    assert archive_invalid.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
    assert archive_invalid.json()['error']['code'] == 'ACCESS_CODE_ARCHIVE_CONFIRMATION_INVALID'

    archive_response = await api_client.post(
        f'/api/v1/university-admin/registration/access-codes/{terminal_code.id}/archive',
        json={
            'version': terminal_code.version,
            'confirmationPhrase': 'Archive Access Code',
        },
    )
    assert archive_response.status_code == status.HTTP_204_NO_CONTENT

    archived_list = await api_client.get(
        '/api/v1/university-admin/registration/access-codes',
        params={'tab': 'archived'},
    )
    assert archived_list.status_code == status.HTTP_200_OK
    archived_codes = {entry['code'] for entry in archived_list.json()['data']}
    assert 'TU-FAC-TERM01' in archived_codes

    stale_restore = await api_client.post(
        f'/api/v1/university-admin/registration/access-codes/{terminal_code.id}/restore',
        json={'version': terminal_code.version},
    )
    assert stale_restore.status_code == status.HTTP_409_CONFLICT

    detail_response = await api_client.get(
        f'/api/v1/university-admin/registration/access-codes/{terminal_code.id}',
    )
    assert detail_response.status_code == status.HTTP_200_OK
    archived_detail = detail_response.json()
    assert archived_detail['archivedAt'] is not None

    restore_response = await api_client.post(
        f'/api/v1/university-admin/registration/access-codes/{terminal_code.id}/restore',
        json={'version': archived_detail['version']},
    )
    assert restore_response.status_code == status.HTTP_409_CONFLICT
    assert restore_response.json()['error']['code'] == 'ACCESS_CODE_RESTORE_DISABLED'

    audit_response = await api_client.get(
        f'/api/v1/university-admin/registration/access-codes/{terminal_code.id}/audit-log',
    )
    assert audit_response.status_code == status.HTTP_200_OK
    actions = {entry['action'] for entry in audit_response.json()['data']}
    assert 'ACCESS_CODE_ARCHIVED' in actions
    assert 'ACCESS_CODE_RESTORED' not in actions


@pytest.mark.asyncio
async def test_reactivate_revoked_and_archived_codes(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, object],
    university_admin_user: tuple[User, str, str],
) -> None:
    student_role = roles[RoleName.STUDENT]
    code = await _create_code(
        db_session,
        university_id=university.id,
        role_id=student_role.id,
        code_value='TU-STU-REACT01',
        status_value=RegistrationCodeStatus.ACTIVE.value,
        uses_limit=4,
        uses_current=1,
    )
    await db_session.commit()

    user, password, pin = university_admin_user
    await _login_university_admin(
        api_client, identifier=user.email or user.username, password=password, pin=pin
    )

    revoke_response = await api_client.post(
        f'/api/v1/university-admin/registration/access-codes/{code.id}/revoke',
        json={'version': code.version, 'confirmationPhrase': 'Revoke Access Code'},
    )
    assert revoke_response.status_code == status.HTTP_200_OK
    revoked = revoke_response.json()
    assert revoked['status'] == 'revoked'
    assert revoked['archivedAt'] is None

    reactivate_revoked = await api_client.post(
        f'/api/v1/university-admin/registration/access-codes/{code.id}/reactivate',
        json={'version': revoked['version']},
    )
    assert reactivate_revoked.status_code == status.HTTP_200_OK
    reactivated_from_revoked = reactivate_revoked.json()
    assert reactivated_from_revoked['status'] == 'active'
    assert reactivated_from_revoked['archivedAt'] is None

    revoke_again = await api_client.post(
        f'/api/v1/university-admin/registration/access-codes/{code.id}/revoke',
        json={
            'version': reactivated_from_revoked['version'],
            'confirmationPhrase': 'Revoke Access Code',
        },
    )
    assert revoke_again.status_code == status.HTTP_200_OK
    revoked_again = revoke_again.json()

    archive_response = await api_client.post(
        f'/api/v1/university-admin/registration/access-codes/{code.id}/archive',
        json={
            'version': revoked_again['version'],
            'confirmationPhrase': 'Archive Access Code',
        },
    )
    assert archive_response.status_code == status.HTTP_204_NO_CONTENT

    archived_detail = await api_client.get(
        f'/api/v1/university-admin/registration/access-codes/{code.id}',
    )
    assert archived_detail.status_code == status.HTTP_200_OK
    archived_payload = archived_detail.json()
    assert archived_payload['status'] == 'revoked'
    assert archived_payload['archivedAt'] is not None

    reactivate_archived = await api_client.post(
        f'/api/v1/university-admin/registration/access-codes/{code.id}/reactivate',
        json={'version': archived_payload['version']},
    )
    assert reactivate_archived.status_code == status.HTTP_200_OK
    reactivated_from_archived = reactivate_archived.json()
    assert reactivated_from_archived['status'] == 'active'
    assert reactivated_from_archived['archivedAt'] is None

    audit_response = await api_client.get(
        f'/api/v1/university-admin/registration/access-codes/{code.id}/audit-log',
    )
    assert audit_response.status_code == status.HTTP_200_OK
    actions = {entry['action'] for entry in audit_response.json()['data']}
    assert 'ACCESS_CODE_REACTIVATED' in actions


@pytest.mark.asyncio
async def test_reactivate_rejects_archived_used_or_expired_codes(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, object],
    university_admin_user: tuple[User, str, str],
) -> None:
    student_role = roles[RoleName.STUDENT]
    used_code = await _create_code(
        db_session,
        university_id=university.id,
        role_id=student_role.id,
        code_value='TU-STU-USEDARC',
        status_value=RegistrationCodeStatus.ACTIVE.value,
        uses_limit=2,
        uses_current=2,
        archived=True,
    )
    expired_code = await _create_code(
        db_session,
        university_id=university.id,
        role_id=student_role.id,
        code_value='TU-STU-EXPARC',
        status_value=RegistrationCodeStatus.ACTIVE.value,
        uses_limit=3,
        uses_current=1,
        archived=True,
    )
    expired_code.expires_at = now() - timedelta(days=1)
    await db_session.commit()

    user, password, pin = university_admin_user
    await _login_university_admin(
        api_client, identifier=user.email or user.username, password=password, pin=pin
    )

    used_reactivate = await api_client.post(
        f'/api/v1/university-admin/registration/access-codes/{used_code.id}/reactivate',
        json={'version': used_code.version},
    )
    assert used_reactivate.status_code == status.HTTP_409_CONFLICT
    assert used_reactivate.json()['error']['code'] == 'ACCESS_CODE_NOT_REACTIVATABLE'

    expired_reactivate = await api_client.post(
        f'/api/v1/university-admin/registration/access-codes/{expired_code.id}/reactivate',
        json={'version': expired_code.version},
    )
    assert expired_reactivate.status_code == status.HTTP_409_CONFLICT
    assert expired_reactivate.json()['error']['code'] == 'ACCESS_CODE_NOT_REACTIVATABLE'


@pytest.mark.asyncio
async def test_access_code_audit_log_accepts_page_size_five_and_rejects_four(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, object],
    university_admin_user: tuple[User, str, str],
) -> None:
    code = await _create_code(
        db_session,
        university_id=university.id,
        role_id=roles[RoleName.FACULTY].id,
        code_value='TU-FAC-AUDIT05',
        status_value=RegistrationCodeStatus.INACTIVE.value,
    )
    await db_session.commit()

    user, password, pin = university_admin_user
    await _login_university_admin(
        api_client, identifier=user.email or user.username, password=password, pin=pin
    )

    valid_response = await api_client.get(
        f'/api/v1/university-admin/registration/access-codes/{code.id}/audit-log',
        params={'page': 1, 'pageSize': 5},
    )
    assert valid_response.status_code == status.HTTP_200_OK
    assert valid_response.json()['pagination']['pageSize'] == 5

    invalid_response = await api_client.get(
        f'/api/v1/university-admin/registration/access-codes/{code.id}/audit-log',
        params={'page': 1, 'pageSize': 4},
    )
    assert invalid_response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT


@pytest.mark.asyncio
async def test_update_returns_conflict_on_stale_version(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, object],
    university_admin_user: tuple[User, str, str],
) -> None:
    code = await _create_code(
        db_session,
        university_id=university.id,
        role_id=roles[RoleName.STUDENT].id,
        code_value='TU-STU-STALE01',
    )
    await db_session.commit()

    user, password, pin = university_admin_user
    await _login_university_admin(
        api_client, identifier=user.email or user.username, password=password, pin=pin
    )

    response = await api_client.patch(
        f'/api/v1/university-admin/registration/access-codes/{code.id}',
        json={'version': code.version + 1, 'usesLimit': 20},
    )
    assert response.status_code == status.HTTP_409_CONFLICT
    body = response.json()
    assert body['error']['code'] == 'ACCESS_CODE_VERSION_CONFLICT'
