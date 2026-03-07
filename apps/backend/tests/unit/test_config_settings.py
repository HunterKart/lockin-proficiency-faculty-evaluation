from __future__ import annotations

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
