from __future__ import annotations

import logging

import pytest
from app.services.registration import email


def test_render_template_preserves_css_braces(monkeypatch: pytest.MonkeyPatch) -> None:
    template = 'body { margin: 0; }\n<p>{registrant_name}</p>'
    monkeypatch.setattr(email, '_load_template', lambda name: template)

    rendered = email._render_template('confirmation_email.html', {'registrant_name': 'Alex'})

    assert 'body { margin: 0; }' in rendered
    assert '<p>Alex</p>' in rendered


def test_render_template_missing_key_logs(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    template = '<p>{present}</p><p>{missing}</p>'
    monkeypatch.setattr(email, '_load_template', lambda name: template)

    with caplog.at_level(logging.ERROR):
        with pytest.raises(KeyError) as exc:
            email._render_template('confirmation_email.html', {'present': 'value'})

    assert exc.value.args[0] == 'missing'
    assert any(
        record.message == 'registration_email.template_key_missing'
        and getattr(record, 'missing', None) == 'missing'
        for record in caplog.records
    )
