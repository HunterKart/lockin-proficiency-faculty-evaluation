from __future__ import annotations

from dataclasses import dataclass

from fastapi import UploadFile

MEBIBYTE = 1024 * 1024


@dataclass(frozen=True, slots=True)
class UniversitySetupImportLimit:
    max_bytes: int
    message: str


UNIVERSITY_SETUP_IMPORT_LIMITS = {
    'historical-evaluations': UniversitySetupImportLimit(
        max_bytes=50 * MEBIBYTE,
        message='Historical evaluation imports must be 50 MB or smaller.',
    ),
    'users': UniversitySetupImportLimit(
        max_bytes=25 * MEBIBYTE,
        message='Users import files must be 25 MB or smaller.',
    ),
    'departments-programs': UniversitySetupImportLimit(
        max_bytes=25 * MEBIBYTE,
        message='Departments and programs import files must be 25 MB or smaller.',
    ),
    'subjects': UniversitySetupImportLimit(
        max_bytes=25 * MEBIBYTE,
        message='Subjects import files must be 25 MB or smaller.',
    ),
    'subject-offerings': UniversitySetupImportLimit(
        max_bytes=25 * MEBIBYTE,
        message='Subject offerings import files must be 25 MB or smaller.',
    ),
    'enrollments': UniversitySetupImportLimit(
        max_bytes=25 * MEBIBYTE,
        message='Enrollment import files must be 25 MB or smaller.',
    ),
}


def get_university_setup_import_limit(kind: str) -> UniversitySetupImportLimit:
    return UNIVERSITY_SETUP_IMPORT_LIMITS[kind]


def upload_exceeds_limit(file: UploadFile, *, max_bytes: int) -> bool:
    size = getattr(file, 'size', None)
    return size is not None and size > max_bytes
