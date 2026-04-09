from __future__ import annotations

from types import SimpleNamespace

from app.services.auth import email
from starlette.datastructures import UploadFile


def test_resolve_logo_rendering_uses_inline_cid_when_logo_url_missing(
    monkeypatch,
) -> None:
    monkeypatch.setattr(email, 'settings', SimpleNamespace(auth_email_logo_url=None))

    markup, attachments = email._resolve_logo_rendering()

    assert 'src="cid:proficiency-logo"' in markup
    assert len(attachments) == 1
    attachment = attachments[0]
    assert attachment['mime_type'] == 'image'
    assert attachment['mime_subtype'] == 'png'
    assert attachment['headers']['Content-ID'] == '<proficiency-logo>'
    assert isinstance(attachment['file'], UploadFile)


def test_resolve_logo_rendering_uses_configured_public_url(monkeypatch) -> None:
    logo_url = 'https://cdn.example.com/assets/proficiency-logo.png'
    monkeypatch.setattr(email, 'settings', SimpleNamespace(auth_email_logo_url=logo_url))

    markup, attachments = email._resolve_logo_rendering()

    assert f'src="{logo_url}"' in markup
    assert attachments == []


def test_resolve_logo_rendering_rejects_localhost_url(monkeypatch) -> None:
    monkeypatch.setattr(
        email,
        'settings',
        SimpleNamespace(auth_email_logo_url='http://localhost:5173/logo.png'),
    )

    markup, attachments = email._resolve_logo_rendering()

    assert 'src="cid:proficiency-logo"' in markup
    assert len(attachments) == 1
