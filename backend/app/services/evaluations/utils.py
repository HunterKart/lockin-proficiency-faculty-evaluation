from __future__ import annotations

from app.models.academic import Modality, SchoolTerm


def build_period_labels(
    *,
    term: SchoolTerm | None,
    modality: Modality | None,
    fallback_term_id: int,
) -> tuple[str, str]:
    """Return (term_label, modality_label) for summary displays."""

    if term and term.school_year:
        year_label = f'AY {term.school_year.year_start} - {term.school_year.year_end}'
        term_label = f'{year_label} · {term.semester}'
    elif term:
        term_label = f'Term {term.id} · {term.semester}'
    else:
        term_label = f'Term {fallback_term_id}'

    if modality and hasattr(modality, 'name'):
        value = modality.name
        modality_label = value if isinstance(value, str) else str(value)
    else:
        modality_label = 'Face-to-Face'
    return term_label, modality_label
