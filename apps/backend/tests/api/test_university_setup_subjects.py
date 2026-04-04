from __future__ import annotations

import pytest
from fastapi import status
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.academic import Modality, ModalityName, SchoolTerm, Subject, SubjectOffering, SubjectType

from .conftest import AdminContext, login_admin


async def _first_school_term_id(db_session: AsyncSession, *, university_id: int) -> int:
    term_id = await db_session.scalar(
        select(SchoolTerm.id)
        .where(SchoolTerm.university_id == university_id)
        .order_by(SchoolTerm.id.asc())
        .limit(1)
    )
    assert term_id is not None
    return int(term_id)


@pytest.mark.asyncio
async def test_list_subjects_returns_only_current_university_subjects(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    university_factory,
) -> None:
    await login_admin(api_client, admin_context)
    db_session.add_all(
        [
            Subject(
                university_id=admin_context.university.id,
                subject_name_abbreviated='ENGL 100',
                subject_full_name='Communication Arts',
            ),
            Subject(
                university_id=admin_context.university.id,
                subject_name_abbreviated='MATH 100',
                subject_full_name='College Mathematics',
            ),
        ]
    )
    other_university = await university_factory(name='Other Subject University')
    db_session.add(
        Subject(
            university_id=other_university.id,
            subject_name_abbreviated='HIST 100',
            subject_full_name='World History',
        )
    )
    await db_session.commit()

    response = await api_client.get('/api/v1/university-admin/university-setup/subjects')

    assert response.status_code == status.HTTP_200_OK, response.text
    assert [item['courseCode'] for item in response.json()['subjects']] == ['ENGL 100', 'MATH 100']


@pytest.mark.asyncio
async def test_create_update_and_delete_subject(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)

    create_response = await api_client.post(
        '/api/v1/university-admin/university-setup/subjects',
        json={'courseCode': 'ENGL 100', 'descriptiveTitle': 'Communication Arts'},
    )
    assert create_response.status_code == status.HTTP_201_CREATED, create_response.text
    created = create_response.json()
    assert created['courseCode'] == 'ENGL 100'
    assert created['descriptiveTitle'] == 'Communication Arts'

    update_response = await api_client.patch(
        f"/api/v1/university-admin/university-setup/subjects/{created['id']}",
        json={'courseCode': 'ENGL 101', 'descriptiveTitle': 'Advanced Communication Arts'},
    )
    assert update_response.status_code == status.HTTP_200_OK, update_response.text
    assert update_response.json()['courseCode'] == 'ENGL 101'

    delete_response = await api_client.delete(
        f"/api/v1/university-admin/university-setup/subjects/{created['id']}"
    )
    assert delete_response.status_code == status.HTTP_204_NO_CONTENT, delete_response.text
    assert await db_session.get(Subject, created['id']) is None


@pytest.mark.asyncio
async def test_subject_conflicts_and_cross_tenant_access_are_rejected(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
    university_factory,
) -> None:
    await login_admin(api_client, admin_context)
    existing = Subject(
        university_id=admin_context.university.id,
        subject_name_abbreviated='ENGL 100',
        subject_full_name='Communication Arts',
    )
    db_session.add(existing)
    await db_session.commit()

    duplicate_response = await api_client.post(
        '/api/v1/university-admin/university-setup/subjects',
        json={'courseCode': 'ENGL 100', 'descriptiveTitle': 'Another Title'},
    )
    assert duplicate_response.status_code == status.HTTP_409_CONFLICT, duplicate_response.text
    assert duplicate_response.json()['error']['code'] == 'SUBJECT_CONFLICT'

    other_university = await university_factory(name='Cross Tenant Subjects')
    other_subject = Subject(
        university_id=other_university.id,
        subject_name_abbreviated='HIST 100',
        subject_full_name='World History',
    )
    db_session.add(other_subject)
    await db_session.commit()

    update_response = await api_client.patch(
        f'/api/v1/university-admin/university-setup/subjects/{other_subject.id}',
        json={'courseCode': 'HIST 101', 'descriptiveTitle': 'Modern History'},
    )
    assert update_response.status_code == status.HTTP_404_NOT_FOUND, update_response.text


@pytest.mark.asyncio
async def test_delete_subject_fails_cleanly_when_subject_offerings_exist(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    subject = Subject(
        university_id=admin_context.university.id,
        subject_name_abbreviated='CC-COMPROG11',
        subject_full_name='Computer Programming 1',
    )
    db_session.add(subject)
    await db_session.flush()
    term_id = await _first_school_term_id(db_session, university_id=admin_context.university.id)
    modality_id = await db_session.scalar(
        select(Modality.id).where(Modality.name == ModalityName.FACE_TO_FACE).limit(1)
    )
    offering = SubjectOffering(
        university_id=admin_context.university.id,
        subject_id=subject.id,
        faculty_id=admin_context.user.id,
        school_term_id=term_id,
        modality_id=modality_id,
        edp_code='EDP-001',
        subject_type=SubjectType.STANDARD,
    )
    db_session.add(offering)
    await db_session.commit()

    response = await api_client.delete(
        f'/api/v1/university-admin/university-setup/subjects/{subject.id}'
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST, response.text
    assert response.json()['error']['code'] == 'SUBJECT_IN_USE'
