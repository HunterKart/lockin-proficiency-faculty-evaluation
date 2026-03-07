from __future__ import annotations

import base64

import pytest
from app.api.v1.endpoints import users as users_module
from app.models.user import User
from fastapi import status
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

PNG_RED = base64.b64decode(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'
)
PNG_BLUE = base64.b64decode(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC'
)


async def _login(api_client: AsyncClient, user: User, password: str) -> None:
    api_client.cookies.clear()
    response = await api_client.post(
        '/api/v1/auth/login',
        json={'identifier': user.email, 'password': password},
    )
    assert response.status_code == status.HTTP_200_OK


def _cleanup_user_images(user: User) -> None:
    images_dir = users_module._profile_images_dir()
    for path in images_dir.glob(f'{user.id}-*'):
        path.unlink(missing_ok=True)


@pytest.mark.asyncio
async def test_profile_image_upload_uses_hashed_filename_and_replaces_previous(
    api_client: AsyncClient,
    student_user: tuple[User, str],
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    user, password = student_user
    _cleanup_user_images(user)
    await _login(api_client, user, password)

    images_dir = users_module._profile_images_dir()

    upload_response = await api_client.post(
        '/api/v1/users/me/profile-image',
        files={'file': ('avatar.png', PNG_RED, 'image/png')},
    )
    assert upload_response.status_code == status.HTTP_201_CREATED
    first_url = upload_response.json()['url']
    first_filename = first_url.rsplit('/', 1)[-1]
    assert first_filename.startswith(f'{user.id}-')
    assert (images_dir / first_filename).exists()

    async with session_factory() as verify_session:
        refreshed = await verify_session.get(User, user.id)
        assert refreshed is not None
        assert refreshed.profile_image_path == f'uploads/profile_images/{first_filename}'

    second_response = await api_client.post(
        '/api/v1/users/me/profile-image',
        files={'file': ('avatar.png', PNG_BLUE, 'image/png')},
    )
    assert second_response.status_code == status.HTTP_201_CREATED
    second_filename = second_response.json()['url'].rsplit('/', 1)[-1]
    assert second_filename.startswith(f'{user.id}-')
    assert second_filename != first_filename
    assert (images_dir / second_filename).exists()
    assert not (images_dir / first_filename).exists()

    async with session_factory() as verify_session:
        refreshed = await verify_session.get(User, user.id)
        assert refreshed is not None
        assert refreshed.profile_image_path == f'uploads/profile_images/{second_filename}'

    delete_response = await api_client.delete('/api/v1/users/me/profile-image')
    assert delete_response.status_code == status.HTTP_204_NO_CONTENT

    async with session_factory() as verify_session:
        refreshed = await verify_session.get(User, user.id)
        assert refreshed is not None
        assert refreshed.profile_image_path is None
    assert not (images_dir / second_filename).exists()

    _cleanup_user_images(user)
