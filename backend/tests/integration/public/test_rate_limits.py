from __future__ import annotations

import pytest
from fastapi import status
from httpx import AsyncClient


async def _post_registration(
    api_client: AsyncClient,
    suffix: str,
    geo_reference_records: dict[str, dict[str, int | str]],
) -> int:
    country = geo_reference_records['countries']['ph']
    state = geo_reference_records['states']['metro_manila']
    city = geo_reference_records['cities']['quezon']

    data = {
        'universityName': f'Rate Limit University {suffix}',
        'acronym': f'RL{suffix}',
        'website': f'https://ratelimit{suffix}.edu',
        'street': '1 Test Street',
        'postalCode': '1100',
        'registrantSchoolId': f'RL-{suffix}',
        'registrantFirstName': 'Pat',
        'registrantMiddleName': 'Lee',
        'registrantLastName': 'Rivera',
        'registrantJobTitle': 'Coordinator',
        'registrantEmail': f'pat.rivera{suffix}@ratelimit.edu',
        'registrantPhone': '+639123456789',
        'registrantUsername': f'rl-{suffix}-admin',
        'hasAuthority': 'true',
        'acceptedTerms': 'true',
        'countryIso2': country['iso'],
        'stateIso2': state['iso'] or '',
        'stateId': str(state['id']),
        'cityId': str(city['id']),
    }

    response = await api_client.post(
        '/api/v1/public/university-registration',
        data=data,
    )
    api_client.cookies.clear()
    return response.status_code


@pytest.mark.asyncio
async def test_public_registration_submission_rate_limited(
    api_client: AsyncClient,
    geo_reference_records,
) -> None:
    # Allowed window permits five submissions per hour.
    for idx in range(5):
        status_code = await _post_registration(
            api_client,
            suffix=f'{idx:02d}',
            geo_reference_records=geo_reference_records,
        )
        assert status_code == status.HTTP_201_CREATED

    # Sixth request should be throttled.
    throttled = await _post_registration(
        api_client,
        suffix='overflow',
        geo_reference_records=geo_reference_records,
    )
    assert throttled == status.HTTP_429_TOO_MANY_REQUESTS
