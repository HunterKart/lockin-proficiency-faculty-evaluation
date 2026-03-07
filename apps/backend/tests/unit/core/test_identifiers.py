from app.core.identifiers import derive_username_from_acronym_school_id


def test_derive_username_from_acronym_school_id_with_full_school_id() -> None:
    assert derive_username_from_acronym_school_id('UCLM', '23210792') == 'uclm-23210792'


def test_derive_username_from_acronym_school_id_with_short_numeric_school_id() -> None:
    # Numeric-only school IDs should pad with zeros, not duplicated input digits.
    assert derive_username_from_acronym_school_id('UCLM', '2') == 'uclm-200'
