from __future__ import annotations

from types import SimpleNamespace

import pytest
from app.schemas.evaluations.ai_suggestions import (
    AISuggestionResult,
    DepartmentHeadAISuggestionsReadinessRequest,
    FacultyAISuggestionsReadinessRequest,
)
from app.services.evaluations.ai_suggestions import (
    AISuggestionsContractError,
    GeminiAISuggestionsService,
)
from app.services.evaluations.gemini_pool import GEMINI_POOL_AI_SUGGESTIONS


class _ResponseStub:
    def __init__(self, text: str, *, parsed=None) -> None:
        self.text = text
        self.parsed = parsed
        self.response_id = 'resp-1'
        self.model_version = 'gemini-test'


class _ClientStub:
    def __init__(self, response) -> None:
        self._response = response
        self.calls: list[dict[str, object]] = []
        self.models = self

    def generate_content(self, **kwargs):
        self.calls.append(kwargs)
        if isinstance(self._response, Exception):
            raise self._response
        return self._response


def test_ai_suggestions_service_from_settings_uses_dedicated_pool() -> None:
    settings = SimpleNamespace(
        gemini_api_keys_ai_suggestions=['ai-key-1', 'ai-key-2'],
        gemini_default_model='gemini-2.5-flash-lite',
    )

    service = GeminiAISuggestionsService.from_settings(settings=settings)

    assert service.pool_name == GEMINI_POOL_AI_SUGGESTIONS
    assert service.model_name == 'gemini-2.5-flash-lite'
    assert service._api_keys == ('ai-key-1', 'ai-key-2')


def test_ai_suggestions_service_accepts_markdown_fenced_json_payload() -> None:
    response = _ResponseStub(
        '```json\n'
        '{"summary":"Summary","key_takeaway":"Takeaway","confidence_percentage":81,'
        '"strengths":[{"title":"A","description":"A1"},{"title":"B","description":"B1"},{"title":"C","description":"C1"}],'
        '"growth_areas":[{"title":"D","description":"D1"},{"title":"E","description":"E1"},{"title":"F","description":"F1"}],'
        '"suggestions":[{"title":"G","description":"G1"},{"title":"H","description":"H1"},{"title":"I","description":"I1"}]}'
        '\n```'
    )
    client = _ClientStub(response)
    service = GeminiAISuggestionsService(
        api_keys=['ai-key-1'],
        model_name='gemini-test',
        client_factory=lambda *, api_key: client,
    )

    result = service.generate(prompt_payload={'hello': 'world'})

    assert isinstance(result, AISuggestionResult)
    assert result.confidence_percentage == 81
    assert client.calls[0]['model'] == 'gemini-test'


def test_ai_suggestions_service_rejects_invalid_payload_shape() -> None:
    response = _ResponseStub('{"summary":"Only summary"}')
    service = GeminiAISuggestionsService(
        api_keys=['ai-key-1'],
        model_name='gemini-test',
        client_factory=lambda *, api_key: _ClientStub(response),
    )

    with pytest.raises(AISuggestionsContractError, match='required response schema'):
        service.generate(prompt_payload={'hello': 'world'})


def test_faculty_ai_suggestions_request_accepts_historical_timeframe() -> None:
    payload = FacultyAISuggestionsReadinessRequest(timeframe_id=9)

    assert payload.timeframe_id == 9
    assert payload.period_id is None


def test_department_head_ai_suggestions_request_requires_exactly_one_period_selector() -> None:
    with pytest.raises(ValueError, match='Exactly one of period_id or timeframe_id is required'):
        DepartmentHeadAISuggestionsReadinessRequest(scope='self')
