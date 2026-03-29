from __future__ import annotations

from types import SimpleNamespace

from app.api.v1.endpoints.geo import (
    _serialize_cities,
    _serialize_countries,
    _serialize_states,
)


def test_serialize_countries_deduplicates_normalized_codes() -> None:
    records = [
        SimpleNamespace(name='Philippines', iso2='ph'),
        SimpleNamespace(name='Philippines Copy', iso2=' PH '),
        SimpleNamespace(name='Singapore', iso2='SG'),
    ]

    result = _serialize_countries(records)

    assert result == [
        {'code': 'PH', 'name': 'Philippines'},
        {'code': 'SG', 'name': 'Singapore'},
    ]


def test_serialize_states_deduplicates_ids() -> None:
    records = [
        SimpleNamespace(id=1, name='Metro Manila', iso2='mm'),
        SimpleNamespace(id=1, name='Metro Manila Copy', iso2='MM'),
        SimpleNamespace(id=2, name='Cebu', iso2='CEB'),
    ]

    result = _serialize_states(records)

    assert result == [
        {'id': 1, 'code': 'MM', 'name': 'Metro Manila'},
        {'id': 2, 'code': 'CEB', 'name': 'Cebu'},
    ]


def test_serialize_cities_deduplicates_ids() -> None:
    records = [
        SimpleNamespace(id=10, name='Makati City'),
        SimpleNamespace(id=10, name='Duplicate Makati'),
        SimpleNamespace(id=11, name='Quezon City'),
    ]

    result = _serialize_cities(records)

    assert result == [
        {'id': 10, 'name': 'Makati City'},
        {'id': 11, 'name': 'Quezon City'},
    ]
