from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from uuid import uuid4

from fastapi_users.jwt import decode_jwt, generate_jwt
from jwt import PyJWTError

from app.core.config import settings
from app.core.timezone import now

FACULTY_DIRECTORY_REPORT_CONTEXT_AUDIENCE = 'faculty-directory:report-context'
FACULTY_DIRECTORY_REPORT_CONTEXT_TTL_SECONDS = 15 * 60


class InvalidFacultyDirectoryReportContextToken(Exception):
    """Raised when a faculty-directory report-context token is invalid or expired."""


@dataclass(slots=True)
class FacultyDirectoryReportContextPayload:
    requesting_user_id: int
    university_id: int
    faculty_user_id: int
    faculty_school_id: str
    faculty_name: str
    department_name: str | None
    scope_id: int | None
    scope_level: str | None
    scope_label: str | None
    academic_year: str
    semester: str
    period: str
    evaluation_source: str
    subject: str | None
    token_id: str


def create_faculty_directory_report_context_token(
    *,
    requesting_user_id: int,
    university_id: int,
    faculty_user_id: int,
    faculty_school_id: str,
    faculty_name: str,
    department_name: str | None,
    scope_id: int | None,
    scope_level: str | None,
    scope_label: str | None,
    academic_year: str,
    semester: str,
    period: str,
    evaluation_source: str,
    subject: str | None,
) -> tuple[str, datetime]:
    payload = {
        'sub': str(requesting_user_id),
        'aud': FACULTY_DIRECTORY_REPORT_CONTEXT_AUDIENCE,
        'uid': university_id,
        'fid': faculty_user_id,
        'fsid': faculty_school_id,
        'fname': faculty_name,
        'dept': department_name,
        'sid': scope_id,
        'slv': scope_level,
        'slb': scope_label,
        'ay': academic_year,
        'sem': semester,
        'prd': period,
        'src': evaluation_source,
        'subj': subject,
        'jti': str(uuid4()),
    }
    token = generate_jwt(
        payload,
        settings.secret_key,
        lifetime_seconds=FACULTY_DIRECTORY_REPORT_CONTEXT_TTL_SECONDS,
    )
    return token, now() + timedelta(seconds=FACULTY_DIRECTORY_REPORT_CONTEXT_TTL_SECONDS)


def decode_faculty_directory_report_context_token(
    token: str,
) -> FacultyDirectoryReportContextPayload:
    try:
        data = decode_jwt(token, settings.secret_key, [FACULTY_DIRECTORY_REPORT_CONTEXT_AUDIENCE])
    except PyJWTError as exc:  # pragma: no cover - library mapping
        raise InvalidFacultyDirectoryReportContextToken from exc

    try:
        requesting_user_id = int(data['sub'])
        university_id = int(data['uid'])
        faculty_user_id = int(data['fid'])
        faculty_school_id = str(data['fsid'])
        faculty_name = str(data['fname'])
        department_name = str(data['dept']) if data.get('dept') else None
        scope_id = int(data['sid']) if data.get('sid') is not None else None
        scope_level = str(data['slv']) if data.get('slv') else None
        scope_label = str(data['slb']) if data.get('slb') else None
        academic_year = str(data['ay'])
        semester = str(data['sem'])
        period = str(data['prd'])
        evaluation_source = str(data['src'])
        subject = str(data['subj']) if data.get('subj') else None
        token_id = str(data['jti'])
    except (KeyError, TypeError, ValueError) as exc:
        raise InvalidFacultyDirectoryReportContextToken from exc

    return FacultyDirectoryReportContextPayload(
        requesting_user_id=requesting_user_id,
        university_id=university_id,
        faculty_user_id=faculty_user_id,
        faculty_school_id=faculty_school_id,
        faculty_name=faculty_name,
        department_name=department_name,
        scope_id=scope_id,
        scope_level=scope_level,
        scope_label=scope_label,
        academic_year=academic_year,
        semester=semester,
        period=period,
        evaluation_source=evaluation_source,
        subject=subject,
        token_id=token_id,
    )


__all__ = [
    'FACULTY_DIRECTORY_REPORT_CONTEXT_AUDIENCE',
    'FACULTY_DIRECTORY_REPORT_CONTEXT_TTL_SECONDS',
    'FacultyDirectoryReportContextPayload',
    'InvalidFacultyDirectoryReportContextToken',
    'create_faculty_directory_report_context_token',
    'decode_faculty_directory_report_context_token',
]
