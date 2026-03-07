from __future__ import annotations

"""Shared constants for evaluation template import/export formats."""

# Increment when making breaking changes to the canonical export/import schemas.
EXPORT_FORMAT_VERSION = 'v2'

# Canonical sheet and section names for the tabular formats.
XLSX_SHEET_CRITERIA = 'Criteria'
XLSX_SHEET_QUESTIONS = 'Questions'
XLSX_SHEET_METADATA = 'Metadata'

# Metadata slots for rich formats
DOCX_CORE_SUBJECT_KEY = 'export_format_version'
PDF_SUBJECT_KEY = 'export_format_version'
