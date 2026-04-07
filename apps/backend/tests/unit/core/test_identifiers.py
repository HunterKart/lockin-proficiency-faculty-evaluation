import pytest
from app.core.identifiers import (
    derive_username_from_acronym_school_id,
    normalize_school_id,
)


def test_derive_username_from_acronym_school_id_with_full_school_id() -> None:
    assert derive_username_from_acronym_school_id('UCLM', '23210792') == 'uclm-23210792'


def test_derive_username_from_acronym_school_id_with_short_numeric_school_id() -> None:
    # Numeric-only school IDs should pad with zeros, not duplicated input digits.
    assert derive_username_from_acronym_school_id('UCLM', '2') == 'uclm-200'


def test_normalize_school_id_allows_underscores_and_hyphens() -> None:
    assert normalize_school_id('2024_AB-12') == '2024_AB-12'


def test_derive_username_from_school_id_with_underscores_and_hyphens() -> None:
    assert derive_username_from_acronym_school_id('UCLM', '2024_AB-12') == 'uclm-2024ab12'


def test_normalize_school_id_rejects_other_special_characters() -> None:
    with pytest.raises(
        ValueError,
        match='University/School ID may contain letters, numbers, underscores, and hyphens only.',
    ):
        normalize_school_id('2024/AB')
