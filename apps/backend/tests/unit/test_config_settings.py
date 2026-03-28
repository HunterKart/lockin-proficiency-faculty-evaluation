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
