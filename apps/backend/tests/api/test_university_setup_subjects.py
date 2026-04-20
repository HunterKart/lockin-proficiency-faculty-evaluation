from __future__ import annotations

import pytest
from app.models.academic import (
    Modality,
    ModalityName,
    SchoolTerm,
    Subject,
    SubjectOffering,
    SubjectType,
)
from app.services.university_setup import UniversitySetupService
from fastapi import status
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .conftest import AdminContext, login_admin


async def _run_subjects_import_analysis(
    db_session: AsyncSession,
    *,
    session_id: int,
) -> None:
    await UniversitySetupService(db_session).run_subjects_import_analysis_session(
        session_id=session_id
    )
    db_session.expire_all()


async def _run_subjects_import_apply(
    db_session: AsyncSession,
    *,
    session_id: int,
) -> None:
    await UniversitySetupService(db_session).run_subjects_import_apply_session(
        session_id=session_id
    )
    db_session.expire_all()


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
    assert [item['courseCode'] for item in response.json()['subjects']] == [
        'ENGL 100',
        'MATH 100',
    ]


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
        f'/api/v1/university-admin/university-setup/subjects/{created["id"]}',
        json={
            'courseCode': 'ENGL 101',
            'descriptiveTitle': 'Advanced Communication Arts',
        },
    )
    assert update_response.status_code == status.HTTP_200_OK, update_response.text
    assert update_response.json()['courseCode'] == 'ENGL 101'

    delete_response = await api_client.delete(
        f'/api/v1/university-admin/university-setup/subjects/{created["id"]}'
    )
    assert delete_response.status_code == status.HTTP_204_NO_CONTENT, delete_response.text
    db_session.expire_all()
    archived = await db_session.get(Subject, created['id'])
    assert archived is not None
    assert archived.archived_at is not None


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


@pytest.mark.asyncio
async def test_analyze_subjects_import_returns_preview_and_duplicates(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    db_session.add(
        Subject(
            university_id=admin_context.university.id,
            subject_name_abbreviated='ENGL 100',
            subject_full_name='Communication Arts',
        )
    )
    await db_session.commit()

    csv_payload = (
        'subject_code,subject_title\nCHEM101,General Chemistry\nENGL 100,Communication Arts\n'
    )
    response = await api_client.post(
        '/api/v1/university-admin/university-setup/subjects/import/analyze',
        files={'file': ('subjects.csv', csv_payload, 'text/csv')},
    )

    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    session_id = response.json()['sessionId']
    await _run_subjects_import_analysis(db_session, session_id=session_id)

    session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/subjects/import/sessions/{session_id}'
    )
    assert session_response.status_code == status.HTTP_200_OK, session_response.text
    body = session_response.json()
    assert body['rowsDetected'] == 2
    assert body['validRows'] == 2
    assert body['warningCount'] == 1
    assert body['errorCount'] == 0
    assert body['duplicateMatches'][0]['subjectCode'] == 'ENGL 100'
    rows_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/subjects/import/sessions/{session_id}/rows'
    )
    assert rows_response.status_code == status.HTTP_200_OK, rows_response.text
    assert rows_response.json()['rows'][0]['subjectCode'] == 'CHEM101'


@pytest.mark.asyncio
async def test_analyze_subjects_import_flags_invalid_headers_and_duplicate_codes(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)

    invalid_header_response = await api_client.post(
        '/api/v1/university-admin/university-setup/subjects/import/analyze',
        files={
            'file': (
                'subjects.csv',
                'code,title\nCHEM101,General Chemistry\n',
                'text/csv',
            )
        },
    )
    assert invalid_header_response.status_code == status.HTTP_202_ACCEPTED, (
        invalid_header_response.text
    )
    invalid_session_id = invalid_header_response.json()['sessionId']
    await _run_subjects_import_analysis(db_session, session_id=invalid_session_id)
    invalid_session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/subjects/import/sessions/{invalid_session_id}'
    )
    assert invalid_session_response.status_code == status.HTTP_200_OK, invalid_session_response.text
    assert invalid_session_response.json()['globalErrors']

    duplicate_response = await api_client.post(
        '/api/v1/university-admin/university-setup/subjects/import/analyze',
        files={
            'file': (
                'subjects.csv',
                'subject_code,subject_title\n'
                'CHEM101,General Chemistry\n'
                'CHEM101,Advanced Chemistry\n',
                'text/csv',
            )
        },
    )
    assert duplicate_response.status_code == status.HTTP_202_ACCEPTED, duplicate_response.text
    duplicate_session_id = duplicate_response.json()['sessionId']
    await _run_subjects_import_analysis(db_session, session_id=duplicate_session_id)
    duplicate_session_response = await api_client.get(
        f'/api/v1/university-admin/university-setup/subjects/import/sessions/{duplicate_session_id}'
    )
    assert duplicate_session_response.status_code == status.HTTP_200_OK, (
        duplicate_session_response.text
    )
    assert duplicate_session_response.json()['errorCount'] == 1


@pytest.mark.asyncio
async def test_analyze_subjects_import_rejects_files_above_25_mb(
    api_client: AsyncClient,
    admin_context: AdminContext,
) -> None:
    await login_admin(api_client, admin_context)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/subjects/import/analyze',
        files={
            'file': (
                'subjects.csv',
                b'a' * (25 * 1024 * 1024 + 1),
                'text/csv',
            )
        },
    )

    assert response.status_code == status.HTTP_413_CONTENT_TOO_LARGE, response.text
    body = response.json()
    assert body['error']['code'] == 'IMPORT_FILE_TOO_LARGE'
    assert body['error']['message'] == 'Subjects import files must be 25 MB or smaller.'


@pytest.mark.asyncio
async def test_apply_subjects_import_replaces_duplicates(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    existing = Subject(
        university_id=admin_context.university.id,
        subject_name_abbreviated='ENGL 100',
        subject_full_name='Communication Arts',
    )
    db_session.add(existing)
    await db_session.commit()
    university_id = admin_context.university.id

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/subjects/import/analyze',
        files={
            'file': (
                'subjects.csv',
                'subject_code,subject_title\n'
                'CHEM101,General Chemistry\n'
                'ENGL 100,Advanced Communication Arts\n',
                'text/csv',
            )
        },
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_subjects_import_analysis(db_session, session_id=session_id)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/subjects/import/apply',
        json={'sessionId': session_id, 'duplicateMode': 'replace'},
    )
    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    await _run_subjects_import_apply(db_session, session_id=session_id)
    db_session.expire_all()
    updated = await db_session.scalar(
        select(Subject).where(
            Subject.university_id == university_id,
            Subject.subject_name_abbreviated == 'ENGL 100',
        )
    )
    created = await db_session.scalar(
        select(Subject).where(
            Subject.university_id == university_id,
            Subject.subject_name_abbreviated == 'CHEM101',
        )
    )
    assert updated is not None
    assert created is not None
    assert updated.subject_full_name == 'Advanced Communication Arts'


@pytest.mark.asyncio
async def test_apply_subjects_import_skips_duplicates(
    api_client: AsyncClient,
    admin_context: AdminContext,
    db_session: AsyncSession,
) -> None:
    await login_admin(api_client, admin_context)
    existing = Subject(
        university_id=admin_context.university.id,
        subject_name_abbreviated='ENGL 100',
        subject_full_name='Communication Arts',
    )
    db_session.add(existing)
    await db_session.commit()
    university_id = admin_context.university.id

    analyze_response = await api_client.post(
        '/api/v1/university-admin/university-setup/subjects/import/analyze',
        files={
            'file': (
                'subjects.csv',
                'subject_code,subject_title\n'
                'ENGL 100,Advanced Communication Arts\n'
                'CHEM101,General Chemistry\n',
                'text/csv',
            )
        },
    )
    assert analyze_response.status_code == status.HTTP_202_ACCEPTED, analyze_response.text
    session_id = analyze_response.json()['sessionId']
    await _run_subjects_import_analysis(db_session, session_id=session_id)

    response = await api_client.post(
        '/api/v1/university-admin/university-setup/subjects/import/apply',
        json={'sessionId': session_id, 'duplicateMode': 'skip'},
    )
    assert response.status_code == status.HTTP_202_ACCEPTED, response.text
    await _run_subjects_import_apply(db_session, session_id=session_id)
    kept = await db_session.scalar(
        select(Subject).where(
            Subject.university_id == university_id,
            Subject.subject_name_abbreviated == 'ENGL 100',
        )
    )
    created = await db_session.scalar(
        select(Subject).where(
            Subject.university_id == university_id,
            Subject.subject_name_abbreviated == 'CHEM101',
        )
    )
    assert kept is not None
    assert created is not None
    assert kept.subject_full_name == 'Communication Arts'
