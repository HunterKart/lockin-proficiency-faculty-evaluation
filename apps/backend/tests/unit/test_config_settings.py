from __future__ import annotations

import pytest
from app.core.config import Settings


def test_settings_reads_gemini_api_key_from_current_name(monkeypatch) -> None:
    monkeypatch.setenv('GEMINI_API_KEY', 'current-key')
    monkeypatch.delenv('GOOGLE_GENAI_API_KEY', raising=False)

    settings = Settings(_env_file=None)

    assert settings.gemini_api_key == 'current-key'


def test_settings_reads_gemini_api_key_from_legacy_name(monkeypatch) -> None:
    monkeypatch.delenv('GEMINI_API_KEY', raising=False)
    monkeypatch.setenv('GOOGLE_GENAI_API_KEY', 'legacy-key')

    settings = Settings(_env_file=None)

    assert settings.gemini_api_key == 'legacy-key'


def test_settings_reads_mail_transport_flags(monkeypatch) -> None:
    monkeypatch.setenv('USE_CREDENTIALS', 'false')
    monkeypatch.setenv('VALIDATE_CERTS', 'false')

    settings = Settings(_env_file=None)

    assert settings.use_credentials is False
    assert settings.validate_certs is False


def test_settings_rejects_placeholder_secret_in_production_like_environment(monkeypatch) -> None:
    monkeypatch.setenv('ENVIRONMENT', 'production')
    monkeypatch.setenv('SECRET_KEY', 'change-me-locally')

    with pytest.raises(ValueError, match='SECRET_KEY must be changed'):
        Settings(_env_file=None)


def test_settings_rejects_placeholder_secret_in_staging(monkeypatch) -> None:
    monkeypatch.setenv('ENVIRONMENT', 'staging')
    monkeypatch.setenv('SECRET_KEY', 'change-me')

    with pytest.raises(ValueError, match='SECRET_KEY must be changed'):
        Settings(_env_file=None)


def test_settings_allows_placeholder_secret_in_local_development(monkeypatch) -> None:
    monkeypatch.setenv('ENVIRONMENT', 'development')
    monkeypatch.setenv('SECRET_KEY', 'change-me-locally')

    settings = Settings(_env_file=None)

    assert settings.secret_key == 'change-me-locally'


def test_settings_exposes_evaluation_assignment_phase_one_defaults() -> None:
    settings = Settings(_env_file=None)

    assert settings.evaluation_min_window_days == 3
    assert settings.evaluation_max_window_days == 365
    assert settings.evaluation_allowed_assessment_periods == ('midterm', 'final')
    assert settings.evaluation_min_start_lead_hours == 2
    assert settings.evaluation_default_start_time == '06:00'
    assert settings.evaluation_default_end_time == '23:59'
    assert settings.evaluation_min_end_offset_days == 3
    assert settings.evaluation_default_notification_enabled is True
    assert settings.evaluation_assignment_confirmation_phrase == 'SCHEDULE'
    assert settings.evaluation_assignment_reminder_lead_days == 3


def test_settings_exposes_analysis_pipeline_foundation_defaults() -> None:
    settings = Settings(_env_file=None)

    assert settings.analysis_pipeline_enabled is False
    assert settings.analysis_pipeline_queue_name == 'analysis'
    assert settings.analysis_pipeline_batch_size == 100
    assert settings.analysis_pipeline_retry_limit == 3
    assert settings.analysis_pipeline_primary_confidence_threshold == pytest.approx(0.55)
    assert (
        settings.analysis_pipeline_model_release_name
        == 'hunterkart-proficiency-xlm-roberta-sentiment-analysis'
    )
    assert settings.analysis_pipeline_model_root == 'models/sentiment/releases'
    assert settings.analysis_pipeline_gemini_enabled is False
    assert settings.analysis_pipeline_gemini_model == 'gemini-2.5-flash-lite'
    assert (
        settings.analysis_pipeline_keybert_model_name
        == 'sentence-transformers/paraphrase-xlm-r-multilingual-v1'
    )
    assert settings.analysis_pipeline_keyphrase_top_k == 5
    assert settings.analysis_pipeline_spacy_model_name == 'en_core_web_sm'
    assert settings.analysis_pipeline_reconciliation_enabled is False
    assert settings.analysis_pipeline_reconciliation_cutover_at is None


def test_settings_keep_analysis_and_evaluation_low_confidence_thresholds_independent(
    monkeypatch,
) -> None:
    monkeypatch.setenv('EVALUATION_LOW_CONFIDENCE_THRESHOLD', '0.2')
    monkeypatch.setenv('ANALYSIS_PIPELINE_PRIMARY_CONFIDENCE_THRESHOLD', '0.55')

    settings = Settings(_env_file=None)

    assert settings.evaluation_low_confidence_threshold == pytest.approx(0.2)
    assert settings.analysis_pipeline_primary_confidence_threshold == pytest.approx(0.55)


@pytest.mark.parametrize(
    ('env_name', 'env_value', 'message'),
    [
        ('ANALYSIS_PIPELINE_BATCH_SIZE', '9', 'greater than or equal to 10'),
        ('ANALYSIS_PIPELINE_BATCH_SIZE', '501', 'less than or equal to 500'),
        ('ANALYSIS_PIPELINE_RETRY_LIMIT', '-1', 'greater than or equal to 0'),
        (
            'ANALYSIS_PIPELINE_PRIMARY_CONFIDENCE_THRESHOLD',
            '1.1',
            'less than or equal to 1',
        ),
        ('ANALYSIS_PIPELINE_KEYPHRASE_TOP_K', '0', 'greater than or equal to 1'),
        (
            'ANALYSIS_PIPELINE_RECONCILIATION_CUTOVER_AT',
            '2026-04-03T00:00:00',
            'must include a timezone offset',
        ),
        (
            'ANALYSIS_PIPELINE_QUEUE_NAME',
            '   ',
            'analysis pipeline string settings must not be blank',
        ),
    ],
)
def test_settings_reject_invalid_analysis_pipeline_values(
    monkeypatch, env_name: str, env_value: str, message: str
) -> None:
    monkeypatch.setenv(env_name, env_value)

    with pytest.raises(ValueError, match=message):
        Settings(_env_file=None)
