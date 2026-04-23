from __future__ import annotations

from types import SimpleNamespace

import pytest
from app.models.evaluations_ai_suggestions import AISuggestionActorRole
from app.schemas.evaluations.ai_suggestions import (
    AISuggestionResult,
    AISuggestionSavedRunDetail,
    DepartmentHeadAISuggestionsGenerateRequest,
    DepartmentHeadAISuggestionsReadinessRequest,
    DepartmentHeadAISuggestionsScopeMetadata,
    FacultyAISuggestionsGenerateRequest,
    FacultyAISuggestionsReadinessRequest,
    FacultyAISuggestionsScopeMetadata,
)
from app.schemas.evaluations.analysis_results import (
    AnalysisResultEmptyState,
    AnalysisResultEvaluatorSource,
    AnalysisResultEvaluatorSourceState,
    AnalysisResultPeriodMetadata,
    AnalysisResultSelectionKind,
)
from app.services.evaluations.ai_suggestions import (
    AISuggestionsContractError,
    FacultyAISuggestionsService,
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


@pytest.mark.parametrize(
    ('payload_cls', 'kwargs'),
    [
        (FacultyAISuggestionsReadinessRequest, {'school_year_label': 'AY 2025-2026'}),
        (
            FacultyAISuggestionsGenerateRequest,
            {'school_year_label': 'AY 2025-2026', 'semester': '1st Semester'},
        ),
        (
            DepartmentHeadAISuggestionsReadinessRequest,
            {'scope': 'self', 'school_year_label': 'AY 2025-2026', 'semester': '1st Semester'},
        ),
        (
            DepartmentHeadAISuggestionsGenerateRequest,
            {
                'scope': 'faculty',
                'faculty_id': 44,
                'school_year_label': 'AY 2025-2026',
                'semester': '1st Semester',
                'assessment_period': 'midterm',
            },
        ),
    ],
)
def test_ai_suggestions_requests_accept_rollup_selectors(payload_cls, kwargs) -> None:
    payload = payload_cls(**kwargs)

    assert payload.school_year_label == 'AY 2025-2026'


@pytest.mark.parametrize(
    ('payload_cls', 'kwargs', 'message'),
    [
        (
            FacultyAISuggestionsReadinessRequest,
            {'period_id': 9, 'school_year_label': 'AY 2025-2026'},
            'Do not combine period_id/timeframe_id',
        ),
        (
            FacultyAISuggestionsReadinessRequest,
            {'semester': '1st Semester'},
            'Provide either one exact selector',
        ),
        (
            FacultyAISuggestionsReadinessRequest,
            {'school_year_label': 'AY 2025-2026', 'assessment_period': 'midterm'},
            'assessment_period requires both school_year_label and semester',
        ),
        (
            DepartmentHeadAISuggestionsReadinessRequest,
            {'scope': 'self', 'semester': '1st Semester'},
            'Provide either one exact selector',
        ),
    ],
)
def test_ai_suggestions_requests_reject_invalid_selector_combinations(
    payload_cls, kwargs, message
) -> None:
    with pytest.raises(ValueError, match=message):
        payload_cls(**kwargs)


def _build_test_service() -> FacultyAISuggestionsService:
    generator = SimpleNamespace(model_name='gemini-test', generate=lambda **_: None)
    return FacultyAISuggestionsService(
        session=SimpleNamespace(),
        settings=SimpleNamespace(),
        generator=generator,
    )


def _qualitative_row(*, text: str, subject_id: int | None = None):
    return SimpleNamespace(
        skipped=False,
        raw_text=text,
        submission=SimpleNamespace(subject_id=subject_id),
        submission_item=SimpleNamespace(question_prompt='How was the class?'),
        sentiment_label=SimpleNamespace(value='positive'),
        qualitative_score=0.81,
        keyphrases=[SimpleNamespace(normalized_keyphrase='clarity', keyphrase_text='clarity')],
    )


@pytest.mark.asyncio
async def test_faculty_subject_selection_uses_unioned_selection_subjects(monkeypatch) -> None:
    service = _build_test_service()
    selection = SimpleNamespace(
        resolved_runs=(
            SimpleNamespace(run=SimpleNamespace(id=11)),
            SimpleNamespace(run=SimpleNamespace(id=12)),
        )
    )

    async def fake_resolve_selection_for_university(**kwargs):
        return selection

    async def fake_subject_options_for_faculty_period(*, resolved, faculty_id):
        if int(resolved.run.id) == 11:
            return [
                SimpleNamespace(
                    subject_id=7,
                    subject_code='CS101',
                    subject_name='Programming 1',
                )
            ]
        return [
            SimpleNamespace(
                subject_id=8,
                subject_code='CS102',
                subject_name='Programming 2',
            )
        ]

    monkeypatch.setattr(
        service,
        '_resolve_selection_for_university',
        fake_resolve_selection_for_university,
    )
    monkeypatch.setattr(
        service,
        '_subject_options_for_faculty_period',
        fake_subject_options_for_faculty_period,
    )

    selected = await service._resolve_selected_subject(
        university_id=1,
        faculty_id=2,
        period_id=None,
        timeframe_id=None,
        school_year_label='AY 2025-2026',
        semester='1st Semester',
        assessment_period=None,
        subject_id=8,
    )

    assert selected is not None
    assert int(selected.subject_id) == 8


def test_ai_suggestions_duplicate_fingerprint_changes_with_matched_run_set() -> None:
    service = _build_test_service()
    base_components = {
        'actor_role': 'faculty',
        'generated_by_user_id': 2,
        'generated_for_user_id': 2,
        'scope_mode': 'self',
        'selector_type': 'rollup',
        'school_year_label': 'AY 2025-2026',
        'semester': '1st Semester',
        'assessment_period': None,
        'subject_id': None,
        'evaluator_source': 'combined',
    }

    first = service._build_filter_fingerprint(
        components={**base_components, 'matched_run_ids': [201, 202]}
    )
    second = service._build_filter_fingerprint(
        components={**base_components, 'matched_run_ids': [201, 203]}
    )

    assert first != second


@pytest.mark.asyncio
async def test_faculty_readiness_returns_rollup_period_metadata(monkeypatch) -> None:
    service = _build_test_service()
    period = AnalysisResultPeriodMetadata(
        period_label='AY 2025-2026 · 1st Semester',
        school_year_label='AY 2025-2026',
        semester='1st Semester',
        assessment_period=None,
        selection_kind=AnalysisResultSelectionKind.ROLLUP,
        matched_run_count=2,
        detail_available=True,
    )
    selection = SimpleNamespace(
        resolved_runs=(
            SimpleNamespace(run=SimpleNamespace(id=21)),
            SimpleNamespace(run=SimpleNamespace(id=22)),
        )
    )

    async def fake_available_sources(**kwargs):
        return [AnalysisResultEvaluatorSource.COMBINED, AnalysisResultEvaluatorSource.STUDENT]

    async def fake_load_rows(**kwargs):
        return [_qualitative_row(text='Strong explanations.')]

    async def fake_count(**kwargs):
        return 15

    monkeypatch.setattr(
        service,
        '_available_evaluator_sources_for_selection',
        fake_available_sources,
    )
    monkeypatch.setattr(service, '_load_selection_scope_qualitative_rows', fake_load_rows)
    monkeypatch.setattr(service, '_selection_response_count', fake_count)

    response = await service._build_faculty_readiness_response(
        user=SimpleNamespace(id=2, university_id=1),
        scope=FacultyAISuggestionsScopeMetadata(faculty_id=2, faculty_name='Faye Faculty'),
        period_meta=period,
        selected_subject=None,
        selection=selection,
        filter_context_label='AY 2025-2026 · 1st Semester · Overall',
        evaluator_source=AnalysisResultEvaluatorSource.COMBINED,
    )

    assert response.period.selection_kind == AnalysisResultSelectionKind.ROLLUP
    assert response.period.matched_run_count == 2
    assert response.respondent_count == 15
    assert response.empty_state.is_empty is False


@pytest.mark.asyncio
async def test_faculty_generation_aggregates_rollup_evidence_and_preserves_notice(
    monkeypatch,
) -> None:
    captured_prompt: dict[str, object] = {}
    captured_save_kwargs: dict[str, object] = {}
    generator = SimpleNamespace(
        model_name='gemini-test',
        generate=lambda *, prompt_payload, metadata=None: captured_prompt.update(prompt_payload)
        or AISuggestionResult(
            summary='Summary',
            key_takeaway='Takeaway',
            confidence_percentage=81,
            strengths=[
                {'title': 'S1', 'description': 'D1'},
                {'title': 'S2', 'description': 'D2'},
                {'title': 'S3', 'description': 'D3'},
            ],
            growth_areas=[
                {'title': 'G1', 'description': 'D1'},
                {'title': 'G2', 'description': 'D2'},
                {'title': 'G3', 'description': 'D3'},
            ],
            suggestions=[
                {'title': 'A1', 'description': 'D1'},
                {'title': 'A2', 'description': 'D2'},
                {'title': 'A3', 'description': 'D3'},
            ],
        ),
    )
    service = FacultyAISuggestionsService(
        session=SimpleNamespace(),
        settings=SimpleNamespace(),
        generator=generator,
    )
    selection = SimpleNamespace(
        anchor=SimpleNamespace(run=SimpleNamespace(id=31)),
        resolved_runs=(
            SimpleNamespace(run=SimpleNamespace(id=31)),
            SimpleNamespace(run=SimpleNamespace(id=32)),
        ),
    )
    period = AnalysisResultPeriodMetadata(
        period_label='AY 2025-2026 · 1st Semester',
        school_year_label='AY 2025-2026',
        semester='1st Semester',
        assessment_period=None,
        selection_kind=AnalysisResultSelectionKind.ROLLUP,
        matched_run_count=2,
        detail_available=False,
        rollup_notice_code='detail_unavailable',
        rollup_notice_message=(
            'Detailed breakdown is unavailable because multiple form versions were used.'
        ),
    )
    readiness = SimpleNamespace(
        scope=FacultyAISuggestionsScopeMetadata(faculty_id=2, faculty_name='Faye Faculty'),
        period=period,
        selected_subject=None,
        respondent_count=18,
        filter_context_label='AY 2025-2026 · 1st Semester · Overall',
        evaluator_source=AnalysisResultEvaluatorSourceState(
            selected=AnalysisResultEvaluatorSource.COMBINED,
            available=[AnalysisResultEvaluatorSource.COMBINED],
        ),
        empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
    )

    async def fake_prepare_faculty_context(**kwargs):
        return (
            readiness.scope,
            period,
            None,
            selection,
            readiness.filter_context_label,
        )

    async def fake_build_readiness_response(**kwargs):
        return readiness

    async def fake_load_rows(**kwargs):
        return [
            _qualitative_row(text='Students mention clear explanations.'),
            _qualitative_row(text='Students want more discussion time.'),
        ]

    async def fake_build_faculty_scope(**kwargs):
        return SimpleNamespace()

    async def fake_template_detail(**kwargs):
        return SimpleNamespace(
            scope=SimpleNamespace(department_name='College of Computer Studies'),
            summary=SimpleNamespace(
                overall_numerical_score=0.84,
                qualitative_score=0.8,
                overall_evaluation_score=0.83,
                dominant_sentiment='positive',
                sentiment_distribution=[],
            ),
            collections=SimpleNamespace(sections=[]),
        )

    async def fake_raise_duplicate(**kwargs):
        return None

    async def fake_save_generated_run(**kwargs):
        captured_save_kwargs.update(kwargs)
        return SimpleNamespace(id=9101, generated_at='2026-03-24T08:10:00+08:00')

    monkeypatch.setattr(
        service,
        '_prepare_faculty_context',
        fake_prepare_faculty_context,
    )
    monkeypatch.setattr(
        service,
        '_build_faculty_readiness_response',
        fake_build_readiness_response,
    )
    monkeypatch.setattr(service, '_load_selection_scope_qualitative_rows', fake_load_rows)
    monkeypatch.setattr(service, '_build_faculty_scope', fake_build_faculty_scope)
    monkeypatch.setattr(service, '_build_template_detail_for_faculty_scope', fake_template_detail)
    monkeypatch.setattr(service, '_raise_if_duplicate_run_exists', fake_raise_duplicate)
    monkeypatch.setattr(service, '_save_generated_run', fake_save_generated_run)

    response = await service.generate_faculty_suggestions(
        user=SimpleNamespace(id=2, university_id=1, first_name='Faye', last_name='Faculty'),
        payload=FacultyAISuggestionsGenerateRequest(
            school_year_label='AY 2025-2026',
            semester='1st Semester',
            evaluator_source='combined',
        ),
    )

    assert len(captured_prompt['comment_evidence']) == 2
    assert response.period.detail_available is False
    assert (
        response.period.rollup_notice_message
        == 'Detailed breakdown is unavailable because multiple form versions were used.'
    )
    assert (
        captured_save_kwargs['period'].rollup_notice_message
        == response.period.rollup_notice_message
    )


def test_saved_run_pdf_includes_rollup_notice() -> None:
    service = _build_test_service()
    detail = AISuggestionSavedRunDetail(
        id=9101,
        status='active',
        generated_at='2026-03-24T08:10:00+08:00',
        archived_at=None,
        model_name='gemini-test',
        scope=DepartmentHeadAISuggestionsScopeMetadata(
            mode='self',
            faculty_id=2,
            faculty_name='Faye Faculty',
        ),
        period=AnalysisResultPeriodMetadata(
            period_label='AY 2025-2026',
            school_year_label='AY 2025-2026',
            semester=None,
            assessment_period=None,
            selection_kind='rollup',
            matched_run_count=2,
            detail_available=False,
            rollup_notice_code='detail_unavailable',
            rollup_notice_message=(
                'Detailed breakdown is unavailable because multiple form versions were used.'
            ),
        ),
        selected_subject=None,
        respondent_count=18,
        filter_context_label='AY 2025-2026 · Overall',
        evaluator_source=AnalysisResultEvaluatorSourceState(
            selected='combined',
            available=['combined'],
        ),
        empty_state=AnalysisResultEmptyState(is_empty=False, reason=None),
        suggestion_result=AISuggestionResult(
            summary='Summary',
            key_takeaway='Takeaway',
            confidence_percentage=81,
            strengths=[
                {'title': 'S1', 'description': 'D1'},
                {'title': 'S2', 'description': 'D2'},
                {'title': 'S3', 'description': 'D3'},
            ],
            growth_areas=[
                {'title': 'G1', 'description': 'D1'},
                {'title': 'G2', 'description': 'D2'},
                {'title': 'G3', 'description': 'D3'},
            ],
            suggestions=[
                {'title': 'A1', 'description': 'D1'},
                {'title': 'A2', 'description': 'D2'},
                {'title': 'A3', 'description': 'D3'},
            ],
        ),
        can_archive=True,
        can_delete=False,
    )

    html = service._build_saved_run_pdf_html(
        actor_role=AISuggestionActorRole.FACULTY,
        detail=detail,
    )

    assert 'Selection notice' in html
    assert 'multiple form versions were used' in html
