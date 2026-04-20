#!/usr/bin/env python3
from __future__ import annotations

import csv
import hashlib
import importlib
import math
import re
import sys
from collections import Counter, defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from io import StringIO
from itertools import chain
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Any
from zipfile import ZipFile

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_ROOT = REPO_ROOT / 'apps' / 'backend'
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.core.identifiers import normalize_person_name, normalize_school_id  # noqa: E402

_UNIVERSITY_SETUP = importlib.import_module('app.services.university_setup')
HISTORICAL_IMPORT_REQUIRED_HEADERS = _UNIVERSITY_SETUP.HISTORICAL_IMPORT_REQUIRED_HEADERS
HISTORICAL_IMPORT_BASE_TEMPLATE_HEADERS = _UNIVERSITY_SETUP.HISTORICAL_IMPORT_BASE_TEMPLATE_HEADERS
_normalize_historical_import_header = _UNIVERSITY_SETUP._normalize_historical_import_header
_normalize_historical_optional = _UNIVERSITY_SETUP._normalize_historical_optional
_parse_historical_rating_values = _UNIVERSITY_SETUP._parse_historical_rating_values
_parse_historical_registered_on = _UNIVERSITY_SETUP._parse_historical_registered_on
_parse_historical_evaluation_tabular_rows = (
    _UNIVERSITY_SETUP._parse_historical_evaluation_tabular_rows
)
_parse_departments_programs_import_staged_file = (
    _UNIVERSITY_SETUP._parse_departments_programs_import_staged_file
)
_parse_subjects_import_staged_file = _UNIVERSITY_SETUP._parse_subjects_import_staged_file
_parse_subject_offerings_import_staged_file = (
    _UNIVERSITY_SETUP._parse_subject_offerings_import_staged_file
)
_parse_enrollment_import_staged_file = _UNIVERSITY_SETUP._parse_enrollment_import_staged_file
_UNIVERSITY_SETUP_USERS = importlib.import_module('app.services.university_setup_users')
_parse_users_import_text = _UNIVERSITY_SETUP_USERS._parse_users_import_text

SOURCE_ROOT = REPO_ROOT / 'docs' / 'temp'
SOURCE_DATA_ROOT = SOURCE_ROOT / 'Evaluation Data'
GENERATED_ROOT = SOURCE_ROOT / 'university-setup-generated'
HISTORICAL_GENERATED_ROOT = GENERATED_ROOT / 'historical-evaluations-canonical'
AUDIT_WORKBOOK_PATH = GENERATED_ROOT / 'historical-evaluations-audit.xlsx'

EXPECTED_SECTION_NUMBERS = (1, 2, 3, 4, 5)
EXPECTED_SECTION_VALUE_COUNTS = {1: 8, 2: 16, 3: 7, 4: 11, 5: 11}
EXPECTED_OPEN_RESPONSE_ORDERS = (1,)

DIRECT_XLSX_SAFE_MAX_ROWS = 5_000
CSV_SPLIT_REQUIRED_MIN_ROWS = 50_000
HISTORICAL_IMPORT_CHUNK_ROWS = 100_000

TERM_CODE_MAP = {
    '1st Semester': '1S',
    '2nd Semester': '2S',
    'Summer': 'SU',
}

HEADER_FILL = PatternFill('solid', fgColor='1F4E78')
WARN_FILL = PatternFill('solid', fgColor='FCE4D6')
GOOD_FILL = PatternFill('solid', fgColor='E2F0D9')
BAD_FILL = PatternFill('solid', fgColor='F4CCCC')
THIN_BORDER = Border(
    left=Side(style='thin', color='D0D7DE'),
    right=Side(style='thin', color='D0D7DE'),
    top=Side(style='thin', color='D0D7DE'),
    bottom=Side(style='thin', color='D0D7DE'),
)

HISTORICAL_TEMPLATE_HEADERS = [
    *HISTORICAL_IMPORT_BASE_TEMPLATE_HEADERS,
    *[
        header
        for section_number in EXPECTED_SECTION_NUMBERS
        for header in (
            f'section_{section_number}_values',
            f'section_{section_number}_score',
        )
    ],
    *[f'open_response_{order}' for order in EXPECTED_OPEN_RESPONSE_ORDERS],
]

HISTORICAL_TEMPLATE_EXPORT_MAP = {
    'major_department': 'major_department_label',
    'department': 'department_label',
    'program': 'program_label',
    'class_section': 'class_section_label',
    'active_term': 'active_term_label',
}


@dataclass(slots=True)
class SourceMeta:
    source_index: int
    path: Path
    education_level: str
    education_level_label: str
    academic_year_label: str
    semester_label: str
    source_label: str


@dataclass(slots=True)
class SourceAudit:
    source_meta: SourceMeta
    file_size_bytes: int
    sheet_name: str
    raw_header_count: int
    sheet_row_tags: int
    normalized_headers: list[str]
    missing_headers: list[str]
    duplicate_normalized_headers: list[str]
    section_numbers: list[int]
    open_response_orders: list[int]
    row_count: int = 0
    compatible_row_count: int = 0
    invalid_required_rows: int = 0
    invalid_registered_on_rows: int = 0
    invalid_section_count_rows: int = 0
    invalid_rating_count_rows: int = 0
    invalid_rating_value_rows: int = 0
    exact_duplicate_rows: int = 0
    same_key_variant_rows: int = 0
    action: str = ''
    recommended_chunk_count: int = 0


@dataclass(slots=True)
class DerivedFiles:
    departments_programs_rows: list[dict[str, str]]
    users_rows: list[dict[str, Any]]
    subjects_rows: list[dict[str, str]]
    subject_offerings_rows: list[dict[str, str]]
    enrollments_rows: list[dict[str, str]]
    subject_label_to_code: dict[str, str]
    offering_key_to_import_edp_code: dict[tuple[str, str, str], str]
    collisions: dict[str, list[dict[str, Any]]]
    skips: list[dict[str, Any]]
    stats: dict[str, int]


@dataclass(slots=True)
class HistoricalCanonicalSource:
    source_meta: SourceMeta
    rows: list[dict[str, str]]


@dataclass(slots=True)
class HistoricalCanonicalChunk:
    source_meta: SourceMeta
    chunk_number: int
    total_chunks: int
    row_count: int
    import_source_label: str
    chunk_path: Path


def _iter_source_paths() -> list[Path]:
    return sorted(SOURCE_DATA_ROOT.rglob('*.xlsx'))


def _parse_source_meta(path: Path) -> SourceMeta:
    folder = path.parent.name
    source_index_match = re.match(r'(\d+)\.', folder)
    source_index = int(source_index_match.group(1)) if source_index_match else 0
    education_stem = path.stem.casefold()
    if re.search(r'\b(?:basiced|be)\w*', education_stem):
        education_level = 'basic_ed'
        education_level_label = 'Basic Ed'
    elif re.search(r'\b(?:seniorhigh|sh)\w*', education_stem):
        education_level = 'senior_high'
        education_level_label = 'Senior High'
    elif re.search(r'\b(?:college|cl)\w*', education_stem):
        education_level = 'college'
        education_level_label = 'College'
    else:
        raise ValueError(f'Unable to derive education level from {path.name}')

    if 'summer' in folder.casefold():
        year_match = re.search(r'(\d{4})', folder)
        if year_match is None:
            raise ValueError(f'Unable to derive summer year from {folder}')
        summer_year = int(year_match.group(1))
        academic_year_label = f'{summer_year - 1}-{summer_year}'
        semester_label = 'Summer'
    else:
        year_match = re.search(r'(\d{4}-\d{4})', folder)
        if year_match is None:
            raise ValueError(f'Unable to derive academic year from {folder}')
        academic_year_label = year_match.group(1)
        if '1st sem' in folder.casefold():
            semester_label = '1st Semester'
        elif '2nd sem' in folder.casefold():
            semester_label = '2nd Semester'
        else:
            raise ValueError(f'Unable to derive semester from {folder}')

    return SourceMeta(
        source_index=source_index,
        path=path,
        education_level=education_level,
        education_level_label=education_level_label,
        academic_year_label=academic_year_label,
        semester_label=semester_label,
        source_label=path.name,
    )


def _canonical_headers(raw_headers: Iterable[Any]) -> tuple[dict[int, str], list[str], list[str]]:
    canonical_headers: dict[int, str] = {}
    seen_headers: set[str] = set()
    duplicates: list[str] = []
    normalized_headers: list[str] = []
    for index, raw_header in enumerate(raw_headers):
        normalized = _normalize_historical_import_header(
            str(raw_header) if raw_header is not None else ''
        )
        if normalized is None:
            continue
        normalized_headers.append(normalized)
        if normalized in seen_headers:
            duplicates.append(normalized)
            continue
        canonical_headers[index] = normalized
        seen_headers.add(normalized)
    return canonical_headers, normalized_headers, duplicates


def _normalize_source_header_name(value: Any) -> str | None:
    normalized = re.sub(r'[^a-z0-9]+', '_', str(value or '').strip().lower()).strip('_')
    return normalized or None


def _locate_header_row(
    raw_rows: Iterable[tuple[Any, ...]],
    *,
    preview_limit: int = 5,
) -> tuple[int, list[Any], Iterable[tuple[Any, ...]]]:
    preview_rows: list[tuple[int, list[Any]]] = []
    row_iterator = iter(raw_rows)
    required_headers = set(HISTORICAL_IMPORT_REQUIRED_HEADERS)
    best_match: tuple[int, int, list[Any]] | None = None

    for row_number in range(1, preview_limit + 1):
        try:
            raw_row = next(row_iterator)
        except StopIteration as exc:
            raise ValueError('Workbook ended before header row was found') from exc

        row_values = list(raw_row)
        _canonical, normalized_headers, _duplicates = _canonical_headers(row_values)
        recognized_headers = set(normalized_headers)
        score = len(recognized_headers & required_headers)
        preview_rows.append((row_number, row_values))

        if best_match is None or score > best_match[1]:
            best_match = (row_number, score, row_values)

        if score >= 6 and 'registered_on' in recognized_headers:
            buffered_rows = [
                values for candidate_row, values in preview_rows if candidate_row > row_number
            ]
            return row_number, row_values, chain(buffered_rows, row_iterator)

    if best_match is None or best_match[1] == 0:
        raise ValueError('Unable to locate historical import header row')

    header_row_number, _score, header_row = best_match
    buffered_rows = [
        values for candidate_row, values in preview_rows if candidate_row > header_row_number
    ]
    return header_row_number, header_row, chain(buffered_rows, row_iterator)


def _coerce_cell(value: Any) -> str:
    if value is None:
        return ''
    if isinstance(value, datetime):
        return value.strftime('%Y-%m-%d %H:%M:%S')
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def _normalize_name_for_import(raw: str | None, *, field_label: str) -> str | None:
    candidate = (raw or '').strip()
    if not candidate:
        return None
    candidate = candidate.replace('.', ' ')
    candidate = candidate.replace('-', ' ')
    candidate = candidate.replace("'", ' ')
    candidate = candidate.replace('/', ' ')
    candidate = ' '.join(candidate.split())
    candidate = ''.join(char for char in candidate if char.isalpha() or char == ' ')
    candidate = ' '.join(candidate.split())
    if not candidate:
        return None
    try:
        return normalize_person_name(candidate, field_label=field_label, max_length=100)
    except ValueError:
        return None


def _row_tag_count(path: Path) -> int:
    pattern = re.compile(rb'<row r="(\d+)"')
    with ZipFile(path) as archive:
        sheet_name = [
            name for name in archive.namelist() if name.startswith('xl/worksheets/sheet')
        ][0]
        total = 0
        buffer = b''
        with archive.open(sheet_name) as handle:
            while True:
                chunk = handle.read(1024 * 1024)
                if not chunk:
                    break
                data = buffer + chunk
                total += len(pattern.findall(data))
                buffer = data[-100:]
        return total


def _source_action(row_count: int, file_size_bytes: int) -> tuple[str, int]:
    if row_count <= DIRECT_XLSX_SAFE_MAX_ROWS and file_size_bytes <= 50 * 1024 * 1024:
        return 'direct_xlsx_safe', 1
    if row_count < CSV_SPLIT_REQUIRED_MIN_ROWS:
        return 'convert_to_csv', 1
    return 'split_required', max(1, math.ceil(row_count / HISTORICAL_IMPORT_CHUNK_ROWS))


def _subject_code_from_label(
    label: str,
    *,
    used_codes: set[str],
    existing_mapping: dict[str, str],
) -> str:
    normalized_label = _normalized_subject_key(label)
    label_key = normalized_label.casefold()
    if label_key in existing_mapping:
        return existing_mapping[label_key]

    candidate = normalized_label[:50].rstrip()
    if not candidate:
        candidate = 'SUBJECT'
    if candidate not in used_codes:
        used_codes.add(candidate)
        existing_mapping[label_key] = candidate
        return candidate

    digest = hashlib.sha1(normalized_label.encode('utf-8')).hexdigest()[:8].upper()
    prefix = normalized_label[: max(1, 50 - len(digest) - 1)].rstrip()
    candidate = f'{prefix}-{digest}'.rstrip('-')[:50]
    suffix = 2
    unique_candidate = candidate
    while unique_candidate in used_codes:
        suffix_token = f'-{suffix}'
        prefix = normalized_label[: max(1, 50 - len(digest) - len(suffix_token) - 1)].rstrip()
        unique_candidate = f'{prefix}-{digest}{suffix_token}'[:50]
        suffix += 1
    used_codes.add(unique_candidate)
    existing_mapping[label_key] = unique_candidate
    return unique_candidate


def _normalized_subject_key(label: str) -> str:
    return ' '.join(label.upper().split())


def _clean_subject_label(label: str | None) -> str | None:
    candidate = ' '.join(str(label or '').split())
    return candidate or None


def _historical_row_signature(row: dict[str, str]) -> tuple[tuple[str, str], ...]:
    return tuple((header, row.get(header, '')) for header in HISTORICAL_TEMPLATE_HEADERS)


def _historical_duplicate_key(row: dict[str, str]) -> tuple[str, str, str] | None:
    student_school_id = _normalize_historical_optional(row.get('student_school_id'))
    subject_offering_edp_code = _normalize_historical_optional(row.get('subject_offering_edp_code'))
    registered_on = _normalize_historical_optional(row.get('registered_on'))
    if student_school_id is None or subject_offering_edp_code is None or registered_on is None:
        return None
    return (student_school_id, subject_offering_edp_code, registered_on)


def _synthetic_edp_code(raw_edp_code: str, academic_year_label: str, semester_label: str) -> str:
    term_code = TERM_CODE_MAP[semester_label]
    academic_token = academic_year_label.replace('-', '')
    suffix = f'-{academic_token}-{term_code}'
    prefix = raw_edp_code[: max(1, 50 - len(suffix))]
    return f'{prefix}{suffix}'[:50]


def _write_csv(path: Path, headers: list[str], rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('w', encoding='utf-8', newline='') as handle:
        writer = csv.DictWriter(handle, fieldnames=headers)
        writer.writeheader()
        writer.writerows(rows)


def _csv_text(headers: list[str], rows: list[dict[str, Any]]) -> str:
    buffer = StringIO()
    writer = csv.DictWriter(buffer, fieldnames=headers)
    writer.writeheader()
    writer.writerows(rows)
    return buffer.getvalue()


def _export_departments_programs_rows(rows: list[dict[str, str]]) -> list[dict[str, str]]:
    return [
        {
            'row_type': row['row_type'],
            'code': row['entity_code'],
            'name': row['entity_name'],
            'major_department_code': row['major_department_alias'],
            'department_code': row['department_alias'],
        }
        for row in rows
    ]


def _export_users_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [
        {
            'role': row['role'],
            'school_id': row['school_id'],
            'last_name': row['last_name'],
            'first_name': row['first_name'],
            'middle_name': row['middle_name'],
            'department_code': row['department_alias'],
            'program_code': row['program_code'],
            'mark_as_department_head': row['assign_as_department_head'],
        }
        for row in rows
    ]


def _export_subject_offerings_rows(rows: list[dict[str, str]]) -> list[dict[str, str]]:
    return [
        {
            'academic_year': row['academic_year_label'],
            'term': row['semester'],
            'delivery_mode': row['modality'],
            'offering_code': row['edp_code'],
            'previous_offering_code': row['historical_edp_code'],
            'subject_code': row['subject_code'],
            'faculty_school_id': row['faculty_school_id'],
            'subject_type': row['subject_type'],
            'days': row['days'],
            'start_time': row['start_time'],
            'end_time': row['end_time'],
            'room': row['room'],
        }
        for row in rows
    ]


def _export_enrollments_rows(rows: list[dict[str, str]]) -> list[dict[str, str]]:
    return [
        {
            'student_school_id': row['student_school_id'],
            'offering_code': row['edp_code'],
        }
        for row in rows
    ]


def _validate_generated_import_contracts(derived: DerivedFiles) -> None:
    departments_headers = ['row_type', 'code', 'name', 'major_department_code', 'department_code']
    departments_text = _csv_text(
        departments_headers,
        _export_departments_programs_rows(derived.departments_programs_rows),
    )
    with NamedTemporaryFile('w', encoding='utf-8', suffix='.csv', delete=False) as handle:
        handle.write(departments_text)
        temp_path = Path(handle.name)
    try:
        rows, errors = _parse_departments_programs_import_staged_file(
            file_path=temp_path,
            filename='departments_programs_generated.csv',
        )
        assert not errors
        assert len(rows) == len(derived.departments_programs_rows)
    finally:
        temp_path.unlink(missing_ok=True)

    users_headers = [
        'role',
        'school_id',
        'last_name',
        'first_name',
        'middle_name',
        'department_code',
        'program_code',
        'mark_as_department_head',
    ]
    users_rows, users_errors = _parse_users_import_text(
        _csv_text(users_headers, _export_users_rows(derived.users_rows))
    )
    assert not users_errors
    assert len(users_rows) == len(derived.users_rows)

    subjects_headers = ['subject_code', 'subject_title']
    subjects_text = _csv_text(subjects_headers, derived.subjects_rows)
    with NamedTemporaryFile('w', encoding='utf-8', suffix='.csv', delete=False) as handle:
        handle.write(subjects_text)
        temp_path = Path(handle.name)
    try:
        rows, errors = _parse_subjects_import_staged_file(
            file_path=temp_path,
            filename='subjects_generated.csv',
        )
        assert not errors
        assert len(rows) == len(derived.subjects_rows)
    finally:
        temp_path.unlink(missing_ok=True)

    subject_offerings_headers = [
        'academic_year',
        'term',
        'delivery_mode',
        'offering_code',
        'previous_offering_code',
        'subject_code',
        'faculty_school_id',
        'subject_type',
        'days',
        'start_time',
        'end_time',
        'room',
    ]
    subject_offerings_text = _csv_text(
        subject_offerings_headers,
        _export_subject_offerings_rows(derived.subject_offerings_rows),
    )
    with NamedTemporaryFile('w', encoding='utf-8', suffix='.csv', delete=False) as handle:
        handle.write(subject_offerings_text)
        temp_path = Path(handle.name)
    try:
        rows, errors = _parse_subject_offerings_import_staged_file(
            file_path=temp_path,
            filename='subject_offerings_generated.csv',
        )
        assert not errors
        assert len(rows) == len(derived.subject_offerings_rows)
    finally:
        temp_path.unlink(missing_ok=True)

    enrollments_headers = ['student_school_id', 'offering_code']
    enrollments_text = _csv_text(
        enrollments_headers,
        _export_enrollments_rows(derived.enrollments_rows),
    )
    with NamedTemporaryFile('w', encoding='utf-8', suffix='.csv', delete=False) as handle:
        handle.write(enrollments_text)
        temp_path = Path(handle.name)
    try:
        rows, errors = _parse_enrollment_import_staged_file(
            file_path=temp_path,
            filename='enrollments_generated.csv',
        )
        assert not errors
        assert len(rows) == len(derived.enrollments_rows)
    finally:
        temp_path.unlink(missing_ok=True)


def _slugify(value: str) -> str:
    slug = re.sub(r'[^a-z0-9]+', '-', value.casefold()).strip('-')
    return slug or 'file'


def _historical_canonical_row(canonical_row: dict[str, str]) -> dict[str, str]:
    exported_row: dict[str, str] = {}
    for header in HISTORICAL_TEMPLATE_HEADERS:
        source_header = HISTORICAL_TEMPLATE_EXPORT_MAP.get(header, header)
        exported_row[header] = canonical_row.get(source_header, '')
    return exported_row


def _chunked_rows(rows: list[dict[str, str]], chunk_size: int) -> list[list[dict[str, str]]]:
    if not rows:
        return []
    return [rows[index : index + chunk_size] for index in range(0, len(rows), chunk_size)]


def _format_bytes(value: int) -> str:
    units = ['B', 'KB', 'MB', 'GB']
    size = float(value)
    for unit in units:
        if size < 1024 or unit == units[-1]:
            return f'{size:.1f} {unit}'
        size /= 1024
    return f'{value} B'


def _apply_header_style(row: Iterable[Any]) -> None:
    for cell in row:
        cell.font = Font(color='FFFFFF', bold=True)
        cell.fill = HEADER_FILL
        cell.border = THIN_BORDER
        cell.alignment = Alignment(horizontal='center', vertical='center')


def _apply_table_style(sheet) -> None:
    for row in sheet.iter_rows():
        for cell in row:
            if cell.row == 1:
                continue
            cell.border = THIN_BORDER
            cell.alignment = Alignment(vertical='top')
    for column_cells in sheet.columns:
        max_length = max(len(str(cell.value or '')) for cell in column_cells)
        sheet.column_dimensions[get_column_letter(column_cells[0].column)].width = min(
            max(max_length + 2, 12), 48
        )


def _build_audit_workbook(
    source_audits: list[SourceAudit],
    derived: DerivedFiles,
    generated_file_paths: dict[str, Path],
    collected: dict[str, Any],
) -> None:
    AUDIT_WORKBOOK_PATH.parent.mkdir(parents=True, exist_ok=True)
    workbook = Workbook()
    workbook.calculation.fullCalcOnLoad = True
    overview = workbook.active
    overview.title = 'Overview'

    overview.append(['Historical Evaluations Audit'])
    overview.append(['Generated at', datetime.now().isoformat(timespec='seconds')])
    overview.append(['Source root', str(SOURCE_DATA_ROOT)])
    overview.append(['Generated CSV root', str(GENERATED_ROOT)])
    overview.append([])
    overview.append(['Metric', 'Value'])
    overview.append(['Source workbooks', len(source_audits)])
    overview.append(
        [
            'Direct XLSX safe',
            sum(1 for audit in source_audits if audit.action == 'direct_xlsx_safe'),
        ]
    )
    overview.append(
        ['Convert to CSV', sum(1 for audit in source_audits if audit.action == 'convert_to_csv')]
    )
    overview.append(
        ['Split required', sum(1 for audit in source_audits if audit.action == 'split_required')]
    )
    overview.append(
        ['Historical canonical rows', sum(audit.compatible_row_count for audit in source_audits)]
    )
    overview.append(['Departments rows', len(derived.departments_programs_rows)])
    overview.append(['Users rows', len(derived.users_rows)])
    overview.append(['Subjects rows', len(derived.subjects_rows)])
    overview.append(['Subject offerings rows', len(derived.subject_offerings_rows)])
    overview.append(['Enrollments rows', len(derived.enrollments_rows)])
    overview.append(['Skipped derivation rows', len(derived.skips)])
    overview.append(
        ['Exact historical duplicates dropped', len(collected['exact_historical_duplicates'])]
    )
    overview.append(
        ['Same-key historical variants', len(collected['same_key_historical_variants'])]
    )
    overview.append(['Subject title variants', len(collected['subject_title_variants'])])
    overview.append(['Raw EDP reused across terms', len(collected['raw_edp_term_reuse'])])
    overview.append(
        [
            'Exact generated user duplicates dropped',
            len(collected['exact_generated_user_duplicates']),
        ]
    )
    overview.append(['Program collisions', len(derived.collisions['program_mappings'])])
    overview.append(['Student profile collisions', len(derived.collisions['student_profiles'])])
    overview.append(['Faculty profile collisions', len(derived.collisions['faculty_profiles'])])
    overview.append(['EDP term collisions', len(derived.collisions['edp_term_collisions'])])
    overview.append([])
    overview.append(['Rule', 'Applied default'])
    overview.append(['Historical template contract', '5 scored sections + 1 open response'])
    overview.append(['Lab subtype mapping', 'L/LAB -> Lab, otherwise Standard'])
    overview.append(['Default modality', 'Face-to-Face'])
    overview.append(['Default non-lab schedule', 'MWF / 08:00 / 09:00 / RM-{edp_code}'])
    overview.append(['Default lab schedule', 'TTh / 13:00 / 15:00 / LAB-{edp_code}'])
    overview.append(['Summer mapping', 'Folder "Summer YYYY" -> previous academic year + Summer'])
    _apply_header_style(overview[6])
    _apply_header_style(overview[23])
    _apply_table_style(overview)
    overview.column_dimensions['A'].width = 32
    overview.column_dimensions['B'].width = 64

    source_sheet = workbook.create_sheet('Source Files')
    source_sheet.append(
        [
            'source_path',
            'source_label',
            'education_level',
            'academic_year',
            'semester',
            'file_size_bytes',
            'file_size_label',
            'sheet_name',
            'sheet_row_tags',
            'data_rows',
            'action',
            'compatible_rows',
            'recommended_chunk_count',
            'missing_headers',
            'duplicate_headers',
            'section_numbers',
            'open_response_orders',
            'invalid_required_rows',
            'invalid_registered_on_rows',
            'invalid_section_count_rows',
            'invalid_rating_count_rows',
            'invalid_rating_value_rows',
            'exact_duplicate_rows',
            'same_key_variant_rows',
        ]
    )
    for audit in source_audits:
        source_sheet.append(
            [
                str(audit.source_meta.path.relative_to(REPO_ROOT)),
                audit.source_meta.source_label,
                audit.source_meta.education_level_label,
                audit.source_meta.academic_year_label,
                audit.source_meta.semester_label,
                audit.file_size_bytes,
                _format_bytes(audit.file_size_bytes),
                audit.sheet_name,
                audit.sheet_row_tags,
                audit.row_count,
                audit.action,
                audit.compatible_row_count,
                audit.recommended_chunk_count,
                ', '.join(audit.missing_headers),
                ', '.join(audit.duplicate_normalized_headers),
                ', '.join(str(number) for number in audit.section_numbers),
                ', '.join(str(number) for number in audit.open_response_orders),
                audit.invalid_required_rows,
                audit.invalid_registered_on_rows,
                audit.invalid_section_count_rows,
                audit.invalid_rating_count_rows,
                audit.invalid_rating_value_rows,
                audit.exact_duplicate_rows,
                audit.same_key_variant_rows,
            ]
        )
    _apply_header_style(source_sheet[1])
    _apply_table_style(source_sheet)
    for row in source_sheet.iter_rows(min_row=2):
        action_cell = row[10]
        if action_cell.value == 'direct_xlsx_safe':
            action_cell.fill = GOOD_FILL
        elif action_cell.value == 'convert_to_csv':
            action_cell.fill = WARN_FILL
        elif action_cell.value == 'split_required':
            action_cell.fill = BAD_FILL

    files_sheet = workbook.create_sheet('Generated Files')
    files_sheet.append(['artifact', 'path', 'row_count'])
    for artifact, path in generated_file_paths.items():
        row_count = 0
        if path.suffix.lower() == '.csv':
            with path.open('r', encoding='utf-8', newline='') as handle:
                row_count = max(sum(1 for _ in handle) - 1, 0)
        files_sheet.append([artifact, str(path.relative_to(REPO_ROOT)), row_count])
    _apply_header_style(files_sheet[1])
    _apply_table_style(files_sheet)

    summary_sheet = workbook.create_sheet('Entity Summary')
    summary_sheet.append(['entity', 'count'])
    summary_sheet.append(['departments_programs_rows', len(derived.departments_programs_rows)])
    summary_sheet.append(['users_rows', len(derived.users_rows)])
    summary_sheet.append(['subjects_rows', len(derived.subjects_rows)])
    summary_sheet.append(['subject_offerings_rows', len(derived.subject_offerings_rows)])
    summary_sheet.append(['enrollments_rows', len(derived.enrollments_rows)])
    summary_sheet.append(['skipped_rows', len(derived.skips)])
    _apply_header_style(summary_sheet[1])
    _apply_table_style(summary_sheet)

    exact_dups_sheet = workbook.create_sheet('Historical Exact Dups')
    exact_dups_sheet.append(
        [
            'source_path',
            'row_number',
            'first_row_number',
            'student_school_id',
            'subject_offering_edp_code',
            'registered_on',
        ]
    )
    for item in collected['exact_historical_duplicates']:
        exact_dups_sheet.append(
            [
                item['source_path'],
                item['row_number'],
                item['first_row_number'],
                item['student_school_id'],
                item['subject_offering_edp_code'],
                item['registered_on'],
            ]
        )
    _apply_header_style(exact_dups_sheet[1])
    _apply_table_style(exact_dups_sheet)

    variant_dups_sheet = workbook.create_sheet('Historical Key Variants')
    variant_dups_sheet.append(
        [
            'source_path',
            'row_number',
            'first_row_number',
            'student_school_id',
            'subject_offering_edp_code',
            'registered_on',
        ]
    )
    for item in collected['same_key_historical_variants']:
        variant_dups_sheet.append(
            [
                item['source_path'],
                item['row_number'],
                item['first_row_number'],
                item['student_school_id'],
                item['subject_offering_edp_code'],
                item['registered_on'],
            ]
        )
    _apply_header_style(variant_dups_sheet[1])
    _apply_table_style(variant_dups_sheet)

    title_variants_sheet = workbook.create_sheet('Subject Title Variants')
    title_variants_sheet.append(['normalized_key', 'variants'])
    for item in collected['subject_title_variants']:
        title_variants_sheet.append([item['normalized_key'], item['variants']])
    _apply_header_style(title_variants_sheet[1])
    _apply_table_style(title_variants_sheet)

    raw_edp_sheet = workbook.create_sheet('Raw EDP Reuse')
    raw_edp_sheet.append(['raw_edp_code', 'term_count', 'terms'])
    for item in collected['raw_edp_term_reuse']:
        raw_edp_sheet.append([item['raw_edp_code'], item['term_count'], item['terms']])
    _apply_header_style(raw_edp_sheet[1])
    _apply_table_style(raw_edp_sheet)

    generated_user_dups_sheet = workbook.create_sheet('Generated User Dups')
    generated_user_dups_sheet.append(
        [
            'role',
            'school_id',
            'last_name',
            'first_name',
            'department_alias',
            'program_code',
        ]
    )
    for item in collected['exact_generated_user_duplicates']:
        generated_user_dups_sheet.append(
            [
                item['role'],
                item['school_id'],
                item['last_name'],
                item['first_name'],
                item['department_alias'],
                item['program_code'],
            ]
        )
    _apply_header_style(generated_user_dups_sheet[1])
    _apply_table_style(generated_user_dups_sheet)

    collisions_sheet = workbook.create_sheet('Collisions')
    collisions_sheet.append(['type', 'key', 'details'])
    for collision_type, items in derived.collisions.items():
        for item in items:
            collisions_sheet.append([collision_type, item.get('key', ''), item.get('details', '')])
    _apply_header_style(collisions_sheet[1])
    _apply_table_style(collisions_sheet)

    skipped_sheet = workbook.create_sheet('Skipped Rows')
    skipped_sheet.append(['kind', 'source_path', 'row_number', 'reason'])
    for item in derived.skips:
        skipped_sheet.append(
            [item['kind'], item['source_path'], item['row_number'], item['reason']]
        )
    _apply_header_style(skipped_sheet[1])
    _apply_table_style(skipped_sheet)

    workbook.save(AUDIT_WORKBOOK_PATH)


def _choice_is_blank(choice: Any) -> bool:
    if isinstance(choice, tuple):
        return all(not str(part).strip() for part in choice)
    return not str(choice).strip()


def _most_common_choice(counter: Counter[Any], *, prefer_non_empty: bool = False) -> Any:
    ranked = sorted(
        counter.items(),
        key=lambda item: (-item[1], tuple(str(part) for part in item[0])),
    )
    if prefer_non_empty:
        for choice, _count in ranked:
            if not _choice_is_blank(choice):
                return choice
    return ranked[0][0]


def _collect_data() -> tuple[
    list[SourceAudit],
    list[dict[str, Any]],
    list[HistoricalCanonicalSource],
    dict[str, Any],
]:
    source_audits: list[SourceAudit] = []
    historical_manifest_rows: list[dict[str, Any]] = []
    historical_sources: list[HistoricalCanonicalSource] = []

    department_major_counts: dict[str, Counter[str]] = defaultdict(Counter)
    program_department_counts: dict[str, Counter[str]] = defaultdict(Counter)
    student_profile_counts: dict[str, Counter[tuple[str, str, str, str, str, str]]] = defaultdict(
        Counter
    )
    faculty_profile_counts: dict[str, Counter[tuple[str, str, str, str]]] = defaultdict(Counter)
    subject_label_display: dict[str, Counter[str]] = defaultdict(Counter)
    offering_group_counts: dict[tuple[str, str, str], Counter[tuple[str, str, str | None]]] = (
        defaultdict(Counter)
    )
    enrollment_pairs: Counter[tuple[str, str, str, str]] = Counter()
    exact_historical_duplicates: list[dict[str, Any]] = []
    same_key_historical_variants: list[dict[str, Any]] = []
    for path in _iter_source_paths():
        source_meta = _parse_source_meta(path)
        canonical_import_rows: list[dict[str, str]] = []
        seen_canonical_signatures: dict[tuple[tuple[str, str], ...], int] = {}
        seen_duplicate_keys: dict[
            tuple[str, str, str], tuple[int, tuple[tuple[str, str], ...]]
        ] = {}
        workbook = load_workbook(path, read_only=True, data_only=True)
        sheet = workbook[workbook.sheetnames[0]]
        header_row_number, raw_headers, raw_rows = _locate_header_row(
            sheet.iter_rows(values_only=True)
        )
        canonical_headers, normalized_headers, duplicate_headers = _canonical_headers(raw_headers)
        source_headers = {
            index: normalized
            for index, raw_header in enumerate(raw_headers)
            if (normalized := _normalize_source_header_name(raw_header)) is not None
        }
        seen_headers = set(normalized_headers)
        missing_headers = [
            header for header in HISTORICAL_IMPORT_REQUIRED_HEADERS if header not in seen_headers
        ]
        section_numbers = sorted(
            int(match.group(1))
            for header in seen_headers
            if (match := re.fullmatch(r'section_(\d+)_(values|score)', header))
        )
        section_numbers = sorted(set(section_numbers))
        open_response_orders = sorted(
            int(match.group(1))
            for header in seen_headers
            if (match := re.fullmatch(r'open_response_(\d+)', header))
        )
        open_response_orders = sorted(set(open_response_orders))
        sheet_row_tags = _row_tag_count(path)
        audit = SourceAudit(
            source_meta=source_meta,
            file_size_bytes=path.stat().st_size,
            sheet_name=sheet.title,
            raw_header_count=len(raw_headers),
            sheet_row_tags=sheet_row_tags,
            normalized_headers=normalized_headers,
            missing_headers=missing_headers,
            duplicate_normalized_headers=duplicate_headers,
            section_numbers=section_numbers,
            open_response_orders=open_response_orders,
        )

        for row_number, raw_values in enumerate(raw_rows, start=header_row_number + 1):
            values = list(raw_values)
            canonical_row = {
                canonical: _coerce_cell(values[index] if index < len(values) else None)
                for index, canonical in canonical_headers.items()
            }
            source_row = {
                header_name: _coerce_cell(values[index] if index < len(values) else None)
                for index, header_name in source_headers.items()
            }
            if not any(_normalize_historical_optional(value) for value in canonical_row.values()):
                continue

            audit.row_count += 1

            student_school_id = _normalize_historical_optional(
                canonical_row.get('student_school_id')
            )
            student_last_name = _normalize_name_for_import(
                canonical_row.get('student_last_name'),
                field_label='Last name',
            )
            student_first_name = _normalize_name_for_import(
                canonical_row.get('student_first_name'),
                field_label='First name',
            )
            major_department = _normalize_historical_optional(
                canonical_row.get('major_department_label')
            )
            if major_department is None:
                major_department = _normalize_historical_optional(source_row.get('department'))
            department = _normalize_historical_optional(canonical_row.get('department_label'))
            if department is None:
                department = _normalize_historical_optional(
                    source_row.get('course_department_abbr')
                )
            program = _normalize_historical_optional(canonical_row.get('program_label'))
            class_section = _normalize_historical_optional(canonical_row.get('class_section_label'))
            subject_edp_code = _normalize_historical_optional(
                canonical_row.get('subject_offering_edp_code')
            )
            subject_label = _clean_subject_label(
                _normalize_historical_optional(canonical_row.get('subject_title'))
            )
            subject_sub_type = _normalize_historical_optional(canonical_row.get('subject_sub_type'))
            faculty_school_id = _normalize_historical_optional(
                canonical_row.get('faculty_school_id')
            )
            faculty_last_name = _normalize_name_for_import(
                canonical_row.get('faculty_last_name'),
                field_label='Faculty last name',
            )
            faculty_first_name = _normalize_name_for_import(
                canonical_row.get('faculty_first_name'),
                field_label='Faculty first name',
            )
            registered_on_raw = canonical_row.get('registered_on')
            registered_on = _parse_historical_registered_on(registered_on_raw)

            if not all(
                [
                    student_school_id,
                    student_last_name,
                    student_first_name,
                    major_department,
                    subject_edp_code,
                    subject_label,
                    faculty_last_name,
                    faculty_first_name,
                    registered_on_raw,
                ]
            ):
                audit.invalid_required_rows += 1
            if registered_on is None:
                audit.invalid_registered_on_rows += 1

            provided_sections = []
            invalid_rating_count = False
            invalid_rating_value = False
            for section_number in section_numbers:
                rating_values_csv = canonical_row.get(f'section_{section_number}_values', '')
                section_score = canonical_row.get(f'section_{section_number}_score', '')
                normalized_rating_values = _normalize_historical_optional(rating_values_csv)
                normalized_section_score = _normalize_historical_optional(section_score)
                if not normalized_rating_values and (
                    normalized_section_score is None or normalized_section_score in {'0', '0.0'}
                ):
                    continue
                provided_sections.append(section_number)
                rating_values = _parse_historical_rating_values(rating_values_csv)
                if rating_values is None:
                    invalid_rating_value = True
                    continue
                if len(rating_values) != EXPECTED_SECTION_VALUE_COUNTS.get(section_number, -1):
                    invalid_rating_count = True
                if any(value < 1 or value > 5 for value in rating_values):
                    invalid_rating_value = True
            if provided_sections != list(EXPECTED_SECTION_NUMBERS):
                audit.invalid_section_count_rows += 1
            if invalid_rating_count:
                audit.invalid_rating_count_rows += 1
            if invalid_rating_value:
                audit.invalid_rating_value_rows += 1

            is_parser_compatible = (
                student_school_id is not None
                and student_last_name is not None
                and student_first_name is not None
                and major_department is not None
                and subject_edp_code is not None
                and subject_label is not None
                and faculty_last_name is not None
                and faculty_first_name is not None
                and registered_on is not None
                and provided_sections == list(EXPECTED_SECTION_NUMBERS)
                and not invalid_rating_count
                and not invalid_rating_value
            )
            if is_parser_compatible:
                exported_row = _historical_canonical_row(canonical_row)
                signature = _historical_row_signature(exported_row)
                first_seen_row_number = seen_canonical_signatures.get(signature)
                if first_seen_row_number is not None:
                    audit.exact_duplicate_rows += 1
                    exact_historical_duplicates.append(
                        {
                            'source_path': str(path.relative_to(REPO_ROOT)),
                            'row_number': row_number,
                            'first_row_number': first_seen_row_number,
                            'student_school_id': exported_row.get('student_school_id', ''),
                            'subject_offering_edp_code': exported_row.get(
                                'subject_offering_edp_code', ''
                            ),
                            'registered_on': exported_row.get('registered_on', ''),
                        }
                    )
                else:
                    duplicate_key = _historical_duplicate_key(exported_row)
                    if duplicate_key is not None and duplicate_key in seen_duplicate_keys:
                        first_key_row_number, first_signature = seen_duplicate_keys[duplicate_key]
                        if first_signature != signature:
                            audit.same_key_variant_rows += 1
                            same_key_historical_variants.append(
                                {
                                    'source_path': str(path.relative_to(REPO_ROOT)),
                                    'row_number': row_number,
                                    'first_row_number': first_key_row_number,
                                    'student_school_id': exported_row.get('student_school_id', ''),
                                    'subject_offering_edp_code': exported_row.get(
                                        'subject_offering_edp_code', ''
                                    ),
                                    'registered_on': exported_row.get('registered_on', ''),
                                }
                            )
                    else:
                        if duplicate_key is not None:
                            seen_duplicate_keys[duplicate_key] = (row_number, signature)
                    seen_canonical_signatures[signature] = row_number
                    audit.compatible_row_count += 1
                    canonical_import_rows.append(exported_row)

            if student_school_id is not None:
                try:
                    normalized_student_id = normalize_school_id(student_school_id)
                except ValueError:
                    normalized_student_id = None
                if (
                    normalized_student_id
                    and student_last_name
                    and student_first_name
                    and department
                    and program
                ):
                    department_major_counts[department][major_department or ''] += 1
                    program_department_counts[program][department] += 1
                    student_profile_counts[normalized_student_id][
                        (
                            student_last_name,
                            student_first_name,
                            department,
                            program,
                            major_department or '',
                            class_section or '',
                        )
                    ] += 1

            if faculty_school_id is not None:
                try:
                    normalized_faculty_id = normalize_school_id(faculty_school_id)
                except ValueError:
                    normalized_faculty_id = None
                if (
                    normalized_faculty_id
                    and faculty_last_name
                    and faculty_first_name
                    and department
                ):
                    department_major_counts[department][major_department or ''] += 1
                    faculty_profile_counts[normalized_faculty_id][
                        (
                            faculty_last_name,
                            faculty_first_name,
                            department,
                            major_department or '',
                        )
                    ] += 1

            if subject_label:
                subject_key = _normalized_subject_key(subject_label).casefold()
                subject_label_display[subject_key][subject_label] += 1

            if subject_edp_code and subject_label and faculty_school_id:
                offering_group_counts[
                    (subject_edp_code, source_meta.academic_year_label, source_meta.semester_label)
                ][(subject_label, faculty_school_id, subject_sub_type)] += 1

            if student_school_id and subject_edp_code:
                enrollment_pairs[
                    (
                        student_school_id,
                        source_meta.academic_year_label,
                        source_meta.semester_label,
                        subject_edp_code,
                    )
                ] += 1

        audit.action, audit.recommended_chunk_count = _source_action(
            row_count=sheet_row_tags,
            file_size_bytes=audit.file_size_bytes,
        )
        source_audits.append(audit)
        historical_sources.append(
            HistoricalCanonicalSource(source_meta=source_meta, rows=canonical_import_rows)
        )
        historical_manifest_rows.append(
            {
                'source_path': str(path.relative_to(REPO_ROOT)),
                'source_label': source_meta.source_label,
                'education_level': source_meta.education_level_label,
                'academic_year_label': source_meta.academic_year_label,
                'semester_label': source_meta.semester_label,
                'sheet_row_tags': audit.sheet_row_tags,
                'data_rows': audit.row_count,
                'compatible_rows': audit.compatible_row_count,
                'action': audit.action,
                'recommended_chunk_count': audit.recommended_chunk_count,
                'missing_headers': ', '.join(audit.missing_headers),
                'section_numbers': ', '.join(str(number) for number in audit.section_numbers),
                'open_response_orders': ', '.join(
                    str(number) for number in audit.open_response_orders
                ),
            }
        )

    subject_title_variants = [
        {
            'normalized_key': subject_key,
            'variants': ', '.join(
                f'{label} ({count})'
                for label, count in sorted(counter.items(), key=lambda item: (-item[1], item[0]))
            ),
        }
        for subject_key, counter in sorted(subject_label_display.items())
        if len(counter) > 1
    ]
    raw_edp_term_reuse = []
    raw_edp_groups: dict[str, list[tuple[str, str, str]]] = defaultdict(list)
    for offering_key in sorted(offering_group_counts):
        raw_edp_groups[offering_key[0]].append(offering_key)
    for raw_edp_code, offering_keys in sorted(raw_edp_groups.items()):
        if len(offering_keys) <= 1:
            continue
        raw_edp_term_reuse.append(
            {
                'raw_edp_code': raw_edp_code,
                'term_count': len(offering_keys),
                'terms': ', '.join(
                    f'{academic_year_label} · {semester_label}'
                    for _, academic_year_label, semester_label in offering_keys
                ),
            }
        )

    return (
        source_audits,
        historical_manifest_rows,
        historical_sources,
        {
            'department_major_counts': department_major_counts,
            'program_department_counts': program_department_counts,
            'student_profile_counts': student_profile_counts,
            'faculty_profile_counts': faculty_profile_counts,
            'subject_label_display': subject_label_display,
            'offering_group_counts': offering_group_counts,
            'enrollment_pairs': enrollment_pairs,
            'exact_historical_duplicates': exact_historical_duplicates,
            'same_key_historical_variants': same_key_historical_variants,
            'subject_title_variants': subject_title_variants,
            'raw_edp_term_reuse': raw_edp_term_reuse,
        },
    )


def _build_derived_files(collected: dict[str, Any]) -> DerivedFiles:
    department_major_counts: dict[str, Counter[str]] = collected['department_major_counts']
    program_department_counts: dict[str, Counter[str]] = collected['program_department_counts']
    student_profile_counts = collected['student_profile_counts']
    faculty_profile_counts = collected['faculty_profile_counts']
    subject_label_display = collected['subject_label_display']
    offering_group_counts = collected['offering_group_counts']
    enrollment_pairs: Counter[tuple[str, str, str, str]] = collected['enrollment_pairs']
    collected['exact_generated_user_duplicates'] = []

    skips: list[dict[str, Any]] = []
    collisions: dict[str, list[dict[str, Any]]] = defaultdict(list)

    canonical_department_major: dict[str, str] = {}
    for department_alias, counter in sorted(department_major_counts.items()):
        canonical_department_major[department_alias] = _most_common_choice(
            counter,
            prefer_non_empty=True,
        )
        if len(counter) > 1:
            collisions['program_mappings'].append(
                {
                    'key': department_alias,
                    'details': f'Major department choices: {counter.most_common()}',
                }
            )

    canonical_program_department: dict[str, str] = {}
    for program_code, counter in sorted(program_department_counts.items()):
        canonical_program_department[program_code] = _most_common_choice(
            counter,
            prefer_non_empty=True,
        )
        if len(counter) > 1:
            collisions['program_mappings'].append(
                {
                    'key': program_code,
                    'details': f'Department choices: {counter.most_common()}',
                }
            )

    departments_programs_rows: list[dict[str, str]] = []
    for major_department_code in sorted(
        {code for code in canonical_department_major.values() if code}
    ):
        departments_programs_rows.append(
            {
                'row_type': 'major_department',
                'entity_code': major_department_code,
                'entity_name': major_department_code,
                'major_department_alias': '',
                'department_alias': '',
            }
        )
    for department_alias in sorted(canonical_department_major):
        major_department_alias = canonical_department_major[department_alias]
        if not major_department_alias:
            skips.append(
                {
                    'kind': 'department',
                    'source_path': '',
                    'row_number': '',
                    'reason': f'Department {department_alias} has no major department alias.',
                }
            )
            continue
        departments_programs_rows.append(
            {
                'row_type': 'department',
                'entity_code': department_alias,
                'entity_name': department_alias,
                'major_department_alias': major_department_alias,
                'department_alias': '',
            }
        )
    for program_code in sorted(canonical_program_department):
        department_alias = canonical_program_department[program_code]
        departments_programs_rows.append(
            {
                'row_type': 'program',
                'entity_code': program_code,
                'entity_name': program_code,
                'major_department_alias': '',
                'department_alias': department_alias,
            }
        )

    users_rows: list[dict[str, Any]] = []
    all_user_ids_seen: set[str] = set()
    student_ids_seen: set[str] = set()
    for school_id in sorted(student_profile_counts):
        profile_counter = student_profile_counts[school_id]
        if not profile_counter:
            continue
        last_name, first_name, department_alias, program_code, _, _ = _most_common_choice(
            profile_counter
        )
        if len(profile_counter) > 1:
            collisions['student_profiles'].append(
                {'key': school_id, 'details': str(profile_counter.most_common(5))}
            )
        canonical_department = canonical_program_department.get(program_code, department_alias)
        if canonical_department not in canonical_department_major:
            skips.append(
                {
                    'kind': 'student',
                    'source_path': '',
                    'row_number': '',
                    'reason': (
                        f'Student {school_id} resolved to unknown department '
                        f'{canonical_department}.'
                    ),
                }
            )
            continue
        if school_id in student_ids_seen:
            continue
        if school_id in all_user_ids_seen:
            collisions['user_school_id_collisions'].append(
                {
                    'key': school_id,
                    'details': 'School ID already assigned to another generated role.',
                }
            )
            continue
        student_ids_seen.add(school_id)
        all_user_ids_seen.add(school_id)
        users_rows.append(
            {
                'role': 'student',
                'school_id': school_id,
                'last_name': last_name,
                'first_name': first_name,
                'middle_name': '',
                'department_alias': canonical_department,
                'program_code': program_code,
                'assign_as_department_head': 'false',
            }
        )

    faculty_ids_seen: set[str] = set()
    for school_id in sorted(faculty_profile_counts):
        profile_counter = faculty_profile_counts[school_id]
        if not profile_counter:
            continue
        last_name, first_name, department_alias, _ = _most_common_choice(profile_counter)
        if len(profile_counter) > 1:
            collisions['faculty_profiles'].append(
                {'key': school_id, 'details': str(profile_counter.most_common(5))}
            )
        if department_alias not in canonical_department_major:
            skips.append(
                {
                    'kind': 'faculty',
                    'source_path': '',
                    'row_number': '',
                    'reason': (
                        f'Faculty {school_id} resolved to unknown department {department_alias}.'
                    ),
                }
            )
            continue
        if school_id in faculty_ids_seen:
            continue
        if school_id in all_user_ids_seen:
            collisions['user_school_id_collisions'].append(
                {
                    'key': school_id,
                    'details': 'School ID already assigned to another generated role.',
                }
            )
            continue
        faculty_ids_seen.add(school_id)
        all_user_ids_seen.add(school_id)
        users_rows.append(
            {
                'role': 'faculty',
                'school_id': school_id,
                'last_name': last_name,
                'first_name': first_name,
                'middle_name': '',
                'department_alias': department_alias,
                'program_code': '',
                'assign_as_department_head': 'false',
            }
        )

    subject_code_mapping: dict[str, str] = {}
    used_subject_codes: set[str] = set()
    subjects_rows: list[dict[str, str]] = []
    sorted_subject_keys = sorted(subject_label_display)
    for subject_key in sorted_subject_keys:
        display_label = subject_label_display[subject_key].most_common(1)[0][0]
        subject_code = _subject_code_from_label(
            display_label,
            used_codes=used_subject_codes,
            existing_mapping=subject_code_mapping,
        )
        subjects_rows.append({'subject_code': subject_code, 'subject_title': display_label})

    offering_key_to_import_edp_code: dict[tuple[str, str, str], str] = {}
    raw_edp_groups: dict[str, list[tuple[str, str, str]]] = defaultdict(list)
    for offering_key in sorted(offering_group_counts):
        raw_edp_groups[offering_key[0]].append(offering_key)

    used_import_edp_codes: set[str] = set()
    for raw_edp_code, offering_keys in sorted(raw_edp_groups.items()):
        if len(offering_keys) > 1:
            collisions['edp_term_collisions'].append(
                {'key': raw_edp_code, 'details': str(offering_keys)}
            )
        for offering_key in sorted(offering_keys):
            if len(offering_keys) == 1:
                candidate = raw_edp_code
            else:
                candidate = _synthetic_edp_code(
                    raw_edp_code=raw_edp_code,
                    academic_year_label=offering_key[1],
                    semester_label=offering_key[2],
                )
            suffix = 2
            unique_candidate = candidate
            while unique_candidate in used_import_edp_codes:
                suffix_token = f'-{suffix}'
                unique_candidate = f'{candidate[: max(1, 50 - len(suffix_token))]}{suffix_token}'
                suffix += 1
            used_import_edp_codes.add(unique_candidate)
            offering_key_to_import_edp_code[offering_key] = unique_candidate

    subject_offerings_rows: list[dict[str, str]] = []
    for offering_key in sorted(offering_group_counts):
        raw_edp_code, academic_year_label, semester_label = offering_key
        profile_counter = offering_group_counts[offering_key]
        subject_label, faculty_school_id, subject_sub_type = _most_common_choice(profile_counter)
        if len(profile_counter) > 1:
            collisions['offering_profiles'].append(
                {'key': str(offering_key), 'details': str(profile_counter.most_common(5))}
            )
        subject_key = _normalized_subject_key(subject_label).casefold()
        subject_code = subject_code_mapping[subject_key]
        if faculty_school_id not in faculty_ids_seen:
            skips.append(
                {
                    'kind': 'subject_offering',
                    'source_path': '',
                    'row_number': '',
                    'reason': (
                        f'Offering {offering_key} references missing faculty {faculty_school_id}.'
                    ),
                }
            )
            continue
        subject_type = (
            'Lab' if (subject_sub_type or '').strip().casefold() in {'l', 'lab'} else 'Standard'
        )
        if subject_type == 'Lab':
            days = 'TTh'
            start_time = '13:00'
            end_time = '15:00'
            room = f'LAB-{raw_edp_code}'
        else:
            days = 'MWF'
            start_time = '08:00'
            end_time = '09:00'
            room = f'RM-{raw_edp_code}'
        subject_offerings_rows.append(
            {
                'academic_year_label': academic_year_label,
                'semester': semester_label,
                'modality': 'Face-to-Face',
                'edp_code': offering_key_to_import_edp_code[offering_key],
                'historical_edp_code': raw_edp_code,
                'subject_code': subject_code,
                'faculty_school_id': faculty_school_id,
                'subject_type': subject_type,
                'days': days,
                'start_time': start_time,
                'end_time': end_time,
                'room': room[:120],
            }
        )

    valid_offering_keys = set(offering_key_to_import_edp_code)
    enrollments_rows: list[dict[str, str]] = []
    seen_enrollment_pairs: set[tuple[str, str]] = set()
    for student_school_id, academic_year_label, semester_label, raw_edp_code in sorted(
        enrollment_pairs
    ):
        raw_offering_key = (raw_edp_code, academic_year_label, semester_label)
        if raw_offering_key not in valid_offering_keys:
            skips.append(
                {
                    'kind': 'enrollment',
                    'source_path': '',
                    'row_number': '',
                    'reason': f'Enrollment {student_school_id}/{raw_offering_key} has no offering.',
                }
            )
            continue
        if student_school_id not in student_ids_seen:
            skips.append(
                {
                    'kind': 'enrollment',
                    'source_path': '',
                    'row_number': '',
                    'reason': f'Enrollment {student_school_id}/{raw_offering_key} has no student.',
                }
            )
            continue
        import_edp_code = offering_key_to_import_edp_code[raw_offering_key]
        pair = (student_school_id, import_edp_code)
        if pair in seen_enrollment_pairs:
            continue
        seen_enrollment_pairs.add(pair)
        enrollments_rows.append(
            {'student_school_id': student_school_id, 'edp_code': import_edp_code}
        )

    deduped_users_rows: list[dict[str, Any]] = []
    seen_user_rows: set[tuple[tuple[str, Any], ...]] = set()
    for row in users_rows:
        signature = tuple(sorted(row.items()))
        if signature in seen_user_rows:
            collected['exact_generated_user_duplicates'].append(dict(row))
            continue
        seen_user_rows.add(signature)
        deduped_users_rows.append(row)
    users_rows = deduped_users_rows

    return DerivedFiles(
        departments_programs_rows=departments_programs_rows,
        users_rows=users_rows,
        subjects_rows=subjects_rows,
        subject_offerings_rows=subject_offerings_rows,
        enrollments_rows=enrollments_rows,
        subject_label_to_code=subject_code_mapping,
        offering_key_to_import_edp_code=offering_key_to_import_edp_code,
        collisions=collisions,
        skips=skips,
        stats={
            'departments_programs_rows': len(departments_programs_rows),
            'users_rows': len(users_rows),
            'subjects_rows': len(subjects_rows),
            'subject_offerings_rows': len(subject_offerings_rows),
            'enrollments_rows': len(enrollments_rows),
        },
    )


def _validate_generated_files(derived: DerivedFiles) -> None:
    department_aliases = {
        row['entity_code']
        for row in derived.departments_programs_rows
        if row['row_type'] == 'department'
    }
    program_codes = {
        row['entity_code']
        for row in derived.departments_programs_rows
        if row['row_type'] == 'program'
    }
    subject_codes = {row['subject_code'] for row in derived.subjects_rows}
    faculty_ids = {row['school_id'] for row in derived.users_rows if row['role'] == 'faculty'}
    student_ids = {row['school_id'] for row in derived.users_rows if row['role'] == 'student'}
    offering_edp_codes = {row['edp_code'] for row in derived.subject_offerings_rows}

    assert len(department_aliases) == len(
        [row for row in derived.departments_programs_rows if row['row_type'] == 'department']
    )
    assert len(program_codes) == len(
        [row for row in derived.departments_programs_rows if row['row_type'] == 'program']
    )
    assert len(subject_codes) == len(derived.subjects_rows)
    assert len(offering_edp_codes) == len(derived.subject_offerings_rows)

    for row in derived.users_rows:
        normalize_school_id(row['school_id'])
        assert row['department_alias'] in department_aliases
        if row['role'] == 'student':
            assert row['program_code'] in program_codes
        else:
            assert row['program_code'] == ''

    for row in derived.subject_offerings_rows:
        assert row['subject_code'] in subject_codes
        assert row['faculty_school_id'] in faculty_ids
        assert row['semester'] in {'1st Semester', '2nd Semester', 'Summer'}
        assert row['modality'] in {'Face-to-Face', 'Hybrid', 'Online'}
        assert row['subject_type'] in {'Standard', 'Elective', 'Lab', 'Other'}
        start = datetime.strptime(row['start_time'], '%H:%M')
        end = datetime.strptime(row['end_time'], '%H:%M')
        assert start < end

    seen_enrollment_pairs: set[tuple[str, str]] = set()
    for row in derived.enrollments_rows:
        assert row['student_school_id'] in student_ids
        assert row['edp_code'] in offering_edp_codes
        pair = (row['student_school_id'], row['edp_code'])
        assert pair not in seen_enrollment_pairs
        seen_enrollment_pairs.add(pair)

    _validate_generated_import_contracts(derived)


def _write_historical_canonical_chunks(
    historical_sources: list[HistoricalCanonicalSource],
) -> tuple[list[HistoricalCanonicalChunk], list[dict[str, Any]], Path]:
    HISTORICAL_GENERATED_ROOT.mkdir(parents=True, exist_ok=True)
    chunk_details: list[HistoricalCanonicalChunk] = []
    manifest_rows: list[dict[str, Any]] = []
    for source in historical_sources:
        chunks = _chunked_rows(source.rows, HISTORICAL_IMPORT_CHUNK_ROWS)
        if not chunks:
            continue
        source_slug = '-'.join(
            [
                f'{source.source_meta.source_index:02d}',
                source.source_meta.academic_year_label,
                _slugify(source.source_meta.semester_label),
                _slugify(source.source_meta.education_level_label),
                _slugify(source.source_meta.path.stem),
            ]
        )
        total_chunks = len(chunks)
        for chunk_index, rows in enumerate(chunks, start=1):
            if total_chunks == 1:
                import_source_label = f'{source.source_meta.path.stem}.csv'
                chunk_name = f'{source_slug}.csv'
            else:
                import_source_label = f'{source.source_meta.path.stem}-part{chunk_index:02d}.csv'
                chunk_name = f'{source_slug}-part{chunk_index:02d}.csv'
            chunk_path = HISTORICAL_GENERATED_ROOT / chunk_name
            _write_csv(chunk_path, HISTORICAL_TEMPLATE_HEADERS, rows)
            chunk_details.append(
                HistoricalCanonicalChunk(
                    source_meta=source.source_meta,
                    chunk_number=chunk_index,
                    total_chunks=total_chunks,
                    row_count=len(rows),
                    import_source_label=import_source_label,
                    chunk_path=chunk_path,
                )
            )
            manifest_rows.append(
                {
                    'source_path': str(source.source_meta.path.relative_to(REPO_ROOT)),
                    'source_label': source.source_meta.source_label,
                    'import_source_label': import_source_label,
                    'education_level': source.source_meta.education_level,
                    'academic_year_label': source.source_meta.academic_year_label,
                    'semester_label': source.source_meta.semester_label,
                    'chunk_number': chunk_index,
                    'total_chunks': total_chunks,
                    'chunk_rows': len(rows),
                    'chunk_file_path': str(chunk_path.relative_to(REPO_ROOT)),
                }
            )
    manifest_path = GENERATED_ROOT / 'historical_evaluations_staging_manifest.csv'
    _write_csv(
        manifest_path,
        [
            'source_path',
            'source_label',
            'import_source_label',
            'education_level',
            'academic_year_label',
            'semester_label',
            'chunk_number',
            'total_chunks',
            'chunk_rows',
            'chunk_file_path',
        ],
        manifest_rows,
    )
    return chunk_details, manifest_rows, manifest_path


def _validate_historical_canonical_chunks(chunks: list[HistoricalCanonicalChunk]) -> None:
    for chunk in chunks:
        with chunk.chunk_path.open('r', encoding='utf-8', newline='') as handle:
            reader = csv.reader(handle)
            rows = list(reader)
        assert rows
        parsed_rows, errors = _parse_historical_evaluation_tabular_rows(
            headers=rows[0],
            raw_rows=rows[1:],
        )
        assert not errors
        assert len(parsed_rows) == chunk.row_count


def main() -> None:
    GENERATED_ROOT.mkdir(parents=True, exist_ok=True)
    source_audits, historical_manifest_rows, historical_sources, collected = _collect_data()
    derived = _build_derived_files(collected)
    _validate_generated_files(derived)
    historical_chunks, historical_chunk_manifest_rows, historical_chunk_manifest_path = (
        _write_historical_canonical_chunks(historical_sources)
    )
    _validate_historical_canonical_chunks(historical_chunks)

    generated_paths = {
        'historical_manifest_csv': GENERATED_ROOT / 'historical_evaluations_manifest.csv',
        'historical_staging_manifest_csv': historical_chunk_manifest_path,
        'departments_programs_csv': GENERATED_ROOT / 'departments_programs_generated.csv',
        'users_csv': GENERATED_ROOT / 'university_users_generated.csv',
        'subjects_csv': GENERATED_ROOT / 'subjects_generated.csv',
        'subject_offerings_csv': GENERATED_ROOT / 'subject_offerings_generated.csv',
        'enrollments_csv': GENERATED_ROOT / 'enrollments_generated.csv',
    }

    _write_csv(
        generated_paths['historical_manifest_csv'],
        [
            'source_path',
            'source_label',
            'education_level',
            'academic_year_label',
            'semester_label',
            'sheet_row_tags',
            'data_rows',
            'compatible_rows',
            'action',
            'recommended_chunk_count',
            'missing_headers',
            'section_numbers',
            'open_response_orders',
        ],
        historical_manifest_rows,
    )
    _write_csv(
        generated_paths['historical_staging_manifest_csv'],
        [
            'source_path',
            'source_label',
            'import_source_label',
            'education_level',
            'academic_year_label',
            'semester_label',
            'chunk_number',
            'total_chunks',
            'chunk_rows',
            'chunk_file_path',
        ],
        historical_chunk_manifest_rows,
    )
    _write_csv(
        generated_paths['departments_programs_csv'],
        ['row_type', 'code', 'name', 'major_department_code', 'department_code'],
        _export_departments_programs_rows(derived.departments_programs_rows),
    )
    _write_csv(
        generated_paths['users_csv'],
        [
            'role',
            'school_id',
            'last_name',
            'first_name',
            'middle_name',
            'department_code',
            'program_code',
            'mark_as_department_head',
        ],
        _export_users_rows(derived.users_rows),
    )
    _write_csv(
        generated_paths['subjects_csv'],
        ['subject_code', 'subject_title'],
        derived.subjects_rows,
    )
    _write_csv(
        generated_paths['subject_offerings_csv'],
        [
            'academic_year',
            'term',
            'delivery_mode',
            'offering_code',
            'previous_offering_code',
            'subject_code',
            'faculty_school_id',
            'subject_type',
            'days',
            'start_time',
            'end_time',
            'room',
        ],
        _export_subject_offerings_rows(derived.subject_offerings_rows),
    )
    _write_csv(
        generated_paths['enrollments_csv'],
        ['student_school_id', 'offering_code'],
        _export_enrollments_rows(derived.enrollments_rows),
    )

    _build_audit_workbook(source_audits, derived, generated_paths, collected)

    print(f'Wrote audit workbook: {AUDIT_WORKBOOK_PATH}')
    for artifact, path in generated_paths.items():
        print(f'Wrote {artifact}: {path}')
    print(
        'Wrote historical canonical chunks: '
        f'{len(historical_chunks)} files in {HISTORICAL_GENERATED_ROOT}'
    )
    print('Derived row counts:')
    for key, value in derived.stats.items():
        print(f'  {key}: {value}')
    print(f'Skipped rows/issues logged: {len(derived.skips)}')


if __name__ == '__main__':
    main()
