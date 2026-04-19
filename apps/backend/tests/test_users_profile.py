from __future__ import annotations

from io import BytesIO
from pathlib import Path

import pytest
from app.api.v1.endpoints import users as users_endpoints
from app.main import app
from app.models.role import Role, RoleName
from app.models.university import University
from app.models.user import User, UserStatus
from app.models.user_role import UserRole
from app.models.verification_token import VerificationIntent, VerificationToken
from app.services.auth.email_change_policy import (
    EmailChangePolicyService,
    get_email_change_policy_service,
)
from app.services.auth.password_change_policy import (
    PasswordChangePolicyService,
    get_password_change_policy_service,
)
from fastapi import status
from fastapi_users.password import PasswordHelper
from httpx import AsyncClient
from PIL import Image
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from tests.conftest import FakeRedis

password_helper = PasswordHelper()


@pytest.fixture
async def university(db_session: AsyncSession) -> University:
    record = University(
        name='Test University',
        acronym='TU',
        street='456 Faculty Ave',
        city='Test City',
        province='Test Province',
        country='Philippines',
        postal_code='9100',
        official_website='https://tu.example.edu',
    )
    db_session.add(record)
    await db_session.commit()
    await db_session.refresh(record)
    return record


@pytest.fixture
async def roles(db_session: AsyncSession) -> dict[RoleName, Role]:
    role_map: dict[RoleName, Role] = {}
    for role_name in RoleName:
        role = Role(name=role_name.value)
        db_session.add(role)
        await db_session.flush()
        role_map[role_name] = role
    await db_session.commit()
    return role_map


async def _create_user(
    db_session: AsyncSession,
    *,
    university: University,
    role: Role,
    username: str,
    email: str | None,
    password: str,
) -> User:
    user = User(
        university_id=university.id,
        school_id=f'SCH-{username}',
        first_name='Test',
        last_name='User',
        username=username,
        email=email,
        hashed_password=password_helper.hash(password),
        status=UserStatus.ACTIVE,
        is_active=True,
        is_verified=True,
        token_version=1,
    )
    db_session.add(user)
    await db_session.flush()
    db_session.add(UserRole(user_id=user.id, role_id=role.id))
    await db_session.commit()
    await db_session.refresh(user)
    return user


@pytest.mark.asyncio
async def test_patch_users_me_rejects_username_change_and_allows_name_updates(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, Role],
) -> None:
    user = await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.STUDENT],
        username='original.user',
        email='subject@example.edu',
        password='ValidPass!1',
    )

    # Login
    login = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': 'ValidPass!1'},
    )
    assert login.status_code == status.HTTP_200_OK

    immutable = await api_client.patch(
        '/api/v1/users/me',
        json={'username': 'different.username'},
    )
    assert immutable.status_code == status.HTTP_400_BAD_REQUEST
    payload = immutable.json()
    assert payload['error']['code'] == 'USER_USERNAME_IMMUTABLE'
    assert payload['error']['meta']['field'] == 'username'
    assert payload['requestId']

    # Name-only update should succeed and keep username unchanged.
    ok = await api_client.patch(
        '/api/v1/users/me',
        json={'first_name': 'New', 'last_name': 'Name'},
    )
    assert ok.status_code == status.HTTP_200_OK
    body = ok.json()
    assert body['first_name'] == 'New'
    assert body['last_name'] == 'Name'
    assert body['username'] == 'original.user'


@pytest.mark.asyncio
async def test_patch_users_me_accepts_and_normalizes_spaced_names(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, Role],
) -> None:
    user = await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.STUDENT],
        username='spaced.user',
        email='spaced@example.edu',
        password='ValidPass!1',
    )

    login = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': 'ValidPass!1'},
    )
    assert login.status_code == status.HTTP_200_OK

    response = await api_client.patch(
        '/api/v1/users/me',
        json={
            'first_name': '  Chad   Michael ',
            'middle_name': ' Maria   Luisa ',
            'last_name': '  De   Jesus ',
        },
    )

    assert response.status_code == status.HTTP_200_OK
    payload = response.json()
    assert payload['first_name'] == 'Chad Michael'
    assert payload['middle_name'] == 'Maria Luisa'
    assert payload['last_name'] == 'De Jesus'


@pytest.mark.asyncio
async def test_patch_users_me_rejects_middle_name_with_symbols(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, Role],
) -> None:
    user = await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.STUDENT],
        username='middle.user',
        email='middle@example.edu',
        password='ValidPass!1',
    )

    login = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': 'ValidPass!1'},
    )
    assert login.status_code == status.HTTP_200_OK

    response = await api_client.patch('/api/v1/users/me', json={'middle_name': 'Maria3'})

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    payload = response.json()
    assert payload['error']['code'] == 'USER_MIDDLE_NAME_INVALID'
    assert payload['error']['meta']['field'] == 'middle_name'


@pytest.mark.asyncio
async def test_patch_users_me_rejects_any_username_change(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, Role],
) -> None:
    user = await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.STUDENT],
        username='profile.user',
        email='profile@example.edu',
        password='ValidPass!1',
    )

    login = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': 'ValidPass!1'},
    )
    assert login.status_code == status.HTTP_200_OK

    response = await api_client.patch('/api/v1/users/me', json={'username': 'short1'})

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    payload = response.json()
    assert payload['error']['code'] == 'USER_USERNAME_IMMUTABLE'
    assert payload['error']['meta']['field'] == 'username'


@pytest.mark.asyncio
async def test_patch_users_me_allows_grandfathered_username_when_unchanged(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, Role],
) -> None:
    user = await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.STUDENT],
        username='legacy7',
        email='legacy@example.edu',
        password='ValidPass!1',
    )

    login = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': 'ValidPass!1'},
    )
    assert login.status_code == status.HTTP_200_OK

    response = await api_client.patch(
        '/api/v1/users/me',
        json={'first_name': 'Legacy', 'username': user.username},
    )

    assert response.status_code == status.HTTP_200_OK
    payload = response.json()
    assert payload['first_name'] == 'Legacy'
    assert payload['username'] == 'legacy7'


@pytest.fixture()
def password_policy_override() -> None:
    service = PasswordChangePolicyService(client=FakeRedis())
    app.dependency_overrides[get_password_change_policy_service] = lambda: service
    yield
    app.dependency_overrides.pop(get_password_change_policy_service, None)


@pytest.fixture()
def email_policy_override() -> None:
    service = EmailChangePolicyService(client=FakeRedis())
    app.dependency_overrides[get_email_change_policy_service] = lambda: service
    yield
    app.dependency_overrides.pop(get_email_change_policy_service, None)


@pytest.mark.asyncio
async def test_password_change_neutral_errors_and_success(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, Role],
    password_policy_override: None,  # noqa: ARG001
) -> None:
    user = await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.STUDENT],
        username='pwd-user1',
        email='pwd_user@example.edu',
        password='ValidPass!1',
    )

    # Login
    login = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': 'ValidPass!1'},
    )
    assert login.status_code == status.HTTP_200_OK

    # Wrong current password should be neutral 400
    wrong = await api_client.post(
        '/api/v1/auth/password/change',
        json={'current_password': 'WrongPass!1', 'new_password': 'NewPass!1'},
    )
    assert wrong.status_code == status.HTTP_400_BAD_REQUEST
    wrong_payload = wrong.json()
    assert wrong_payload['error']['code'] == 'AUTH_NEUTRAL'
    assert wrong_payload['requestId']

    # Success path
    ok = await api_client.post(
        '/api/v1/auth/password/change',
        json={
            'current_password': 'ValidPass!1',
            'new_password': 'Abcdefghij1234567890!@#$%',
        },
    )
    assert ok.status_code == status.HTTP_200_OK
    ok_payload = ok.json()
    assert ok_payload['changed'] is True
    assert ok_payload['policy']['accepted'] is True
    assert ok_payload['requestId']


@pytest.mark.asyncio
async def test_auth_me_handles_users_without_email(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, Role],
) -> None:
    user = await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.STUDENT],
        username='no-email.user',
        email=None,
        password='ValidPass!1',
    )

    login = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.username, 'password': 'ValidPass!1'},
    )
    assert login.status_code == status.HTTP_200_OK

    me = await api_client.get('/api/v1/auth/me')
    assert me.status_code == status.HTTP_200_OK
    payload = me.json()
    assert payload['username'] == user.username
    assert payload['email'] is None
    assert payload['school_id'] == user.school_id
    assert payload['university_name'] == university.name


@pytest.mark.asyncio
async def test_email_change_initiate_validation(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, Role],
    email_policy_override: None,  # noqa: ARG001
) -> None:
    # two users to exercise uniqueness
    other = await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.FACULTY],
        username='faculty.two',
        email='faculty.two@example.edu',
        password='ValidPass!1',
    )
    user = await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.STUDENT],
        username='email.change',
        email='email.change@example.edu',
        password='ValidPass!1',
    )

    # login
    login = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': 'ValidPass!1'},
    )
    assert login.status_code == status.HTTP_200_OK

    # same as current
    same = await api_client.post(
        '/api/v1/users/me/email/change-initiate',
        json={
            'old_email': user.email,
            'new_email': user.email,
            'current_password': 'ValidPass!1',
        },
    )
    assert same.status_code == status.HTTP_400_BAD_REQUEST
    assert same.json()['error']['code'] == 'EMAIL_SAME_AS_CURRENT'

    # taken by another user
    taken = await api_client.post(
        '/api/v1/users/me/email/change-initiate',
        json={
            'old_email': user.email,
            'new_email': other.email,
            'current_password': 'ValidPass!1',
        },
    )
    assert taken.status_code == status.HTTP_400_BAD_REQUEST
    assert taken.json()['error']['code'] == 'EMAIL_TAKEN'


@pytest.mark.asyncio
async def test_email_change_flow_initiate_status_confirm(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, Role],
    monkeypatch: pytest.MonkeyPatch,
    email_policy_override: None,  # noqa: ARG001
) -> None:
    user = await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.STUDENT],
        username='change.me',
        email='change.me@example.edu',
        password='ValidPass!1',
    )

    def _enqueue_email_change(
        *,
        recipient: str,
        token: str,
        new_email: str,
        request_id: str | None = None,
    ) -> str:
        return f'job-{token}'

    monkeypatch.setattr(
        users_endpoints,
        'enqueue_email_change_verification_email',
        _enqueue_email_change,
    )

    # login
    login = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': 'ValidPass!1'},
    )
    assert login.status_code == status.HTTP_200_OK

    new_email = 'new.address@example.edu'
    init = await api_client.post(
        '/api/v1/users/me/email/change-initiate',
        json={
            'old_email': user.email,
            'new_email': new_email,
            'current_password': 'ValidPass!1',
        },
    )
    assert init.status_code == status.HTTP_202_ACCEPTED
    init_payload = init.json()
    assert init_payload['policy']['accepted'] is True
    assert init_payload['policy']['attemptIndex'] == 1

    # status should show pending with new_email
    status_resp = await api_client.get('/api/v1/users/me/email/change-status')
    assert status_resp.status_code == status.HTTP_200_OK
    assert status_resp.json() == {'pending': True, 'new_email': new_email}

    # load token id from DB
    stmt = (
        select(VerificationToken)
        .where(
            VerificationToken.user_id == user.id,
            VerificationToken.intent == VerificationIntent.VERIFY_EMAIL,
            VerificationToken.used_at.is_(None),
        )
        .limit(1)
    )
    token = (await db_session.execute(stmt)).scalar_one()

    # confirm
    confirm = await api_client.post(
        '/api/v1/users/me/email/change-confirm',
        json={'token': token.id},
    )
    assert confirm.status_code == status.HTTP_200_OK
    assert confirm.json() == {'email': new_email}

    # status should now be pending false
    status_done = await api_client.get('/api/v1/users/me/email/change-status')
    assert status_done.status_code == status.HTTP_200_OK
    assert status_done.json() == {'pending': False}

    # me reflects the new email
    me = await api_client.get('/api/v1/auth/me')
    assert me.status_code == status.HTTP_200_OK
    assert me.json()['email'] == new_email


@pytest.mark.asyncio
async def test_email_change_allows_accounts_without_current_email(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, Role],
    monkeypatch: pytest.MonkeyPatch,
    email_policy_override: None,  # noqa: ARG001
) -> None:
    user = await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.STUDENT],
        username='add.email',
        email=None,
        password='ValidPass!1',
    )

    def _enqueue_email_change(
        *,
        recipient: str,
        token: str,
        new_email: str,
        request_id: str | None = None,
    ) -> str:
        return f'job-{token}'

    monkeypatch.setattr(
        users_endpoints,
        'enqueue_email_change_verification_email',
        _enqueue_email_change,
    )

    login = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.username, 'password': 'ValidPass!1'},
    )
    assert login.status_code == status.HTTP_200_OK

    new_email = 'added.email@example.edu'
    init = await api_client.post(
        '/api/v1/users/me/email/change-initiate',
        json={'new_email': new_email, 'current_password': 'ValidPass!1'},
    )
    assert init.status_code == status.HTTP_202_ACCEPTED
    init_payload = init.json()
    assert init_payload['policy']['accepted'] is True
    assert init_payload['policy']['attemptIndex'] == 1

    status_resp = await api_client.get('/api/v1/users/me/email/change-status')
    assert status_resp.status_code == status.HTTP_200_OK
    assert status_resp.json() == {'pending': True, 'new_email': new_email}

    stmt = (
        select(VerificationToken)
        .where(
            VerificationToken.user_id == user.id,
            VerificationToken.intent == VerificationIntent.VERIFY_EMAIL,
            VerificationToken.used_at.is_(None),
        )
        .limit(1)
    )
    token = (await db_session.execute(stmt)).scalar_one()

    confirm = await api_client.post(
        '/api/v1/users/me/email/change-confirm',
        json={'token': token.id},
    )
    assert confirm.status_code == status.HTTP_200_OK
    assert confirm.json() == {'email': new_email}

    me = await api_client.get('/api/v1/auth/me')
    assert me.status_code == status.HTTP_200_OK
    assert me.json()['email'] == new_email


@pytest.mark.asyncio
async def test_profile_image_validation_and_success(
    api_client: AsyncClient,
    db_session: AsyncSession,
    university: University,
    roles: dict[RoleName, Role],
) -> None:
    user = await _create_user(
        db_session,
        university=university,
        role=roles[RoleName.STUDENT],
        username='avatar.user',
        email='avatar.user@example.edu',
        password='ValidPass!1',
    )

    login = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': 'ValidPass!1'},
    )
    assert login.status_code == status.HTTP_200_OK

    # Invalid type
    resp_type = await api_client.post(
        '/api/v1/users/me/profile-image',
        files={'file': ('test.txt', b'hello', 'text/plain')},
    )
    assert resp_type.status_code == status.HTTP_400_BAD_REQUEST
    assert resp_type.json()['error']['code'] == 'PROFILE_IMAGE_TYPE_INVALID'

    # Too large (>5MB), even if content-type claims image
    big_bytes = b'a' * (5 * 1024 * 1024 + 1)
    resp_large = await api_client.post(
        '/api/v1/users/me/profile-image',
        files={'file': ('big.png', big_bytes, 'image/png')},
    )
    assert resp_large.status_code == status.HTTP_400_BAD_REQUEST
    assert resp_large.json()['error']['code'] == 'PROFILE_IMAGE_TOO_LARGE'

    # Valid small PNG
    buf = BytesIO()
    Image.new('RGB', (512, 512), color=(200, 120, 30)).save(buf, format='PNG')
    png_bytes = buf.getvalue()
    up = await api_client.post(
        '/api/v1/users/me/profile-image',
        files={'file': ('avatar.png', png_bytes, 'image/png')},
    )
    assert up.status_code == status.HTTP_201_CREATED
    url = up.json()['url']
    assert url.startswith('/static/uploads/profile_images/')

    # File exists on disk
    images_dir = (
        Path(__file__).resolve().parents[1] / 'app' / 'static' / 'uploads' / 'profile_images'
    )
    saved_candidates = list(images_dir.glob(f'{user.id}-*.png'))
    assert saved_candidates

    # Delete
    del_resp = await api_client.delete('/api/v1/users/me/profile-image')
    assert del_resp.status_code == status.HTTP_204_NO_CONTENT
    assert not list(images_dir.glob(f'{user.id}-*.png'))
