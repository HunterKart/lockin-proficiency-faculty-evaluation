"""Human-verification provider integrations."""

from __future__ import annotations

import logging

import httpx
from app.core.config import settings
from app.services.security.models import VerificationOutcome

logger = logging.getLogger(__name__)

TURNSTILE_ENDPOINT = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'


class TurnstileVerificationService:
    """Validate Cloudflare Turnstile tokens when enabled."""

    def __init__(self) -> None:
        self._enabled = settings.turnstile_enabled and bool(settings.turnstile_secret_key)
        self._secret = settings.turnstile_secret_key
        self._environment = settings.environment.lower()

    async def verify(self, token: str | None, ip_address: str | None) -> VerificationOutcome:
        if not self._enabled:
            return VerificationOutcome(passed=True)

        if not token:
            return VerificationOutcome(passed=False, error='missing-token')

        payload = {
            'secret': self._secret,
            'response': token,
        }
        if ip_address:
            payload['remoteip'] = ip_address

        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                response = await client.post(TURNSTILE_ENDPOINT, data=payload)
            response.raise_for_status()
        except httpx.HTTPStatusError as exc:
            logger.warning(
                'turnstile.verify_http_error',
                extra={'status_code': exc.response.status_code},
            )
            return self._handle_provider_failure('http-error')
        except httpx.RequestError as exc:
            logger.warning('turnstile.verify_request_error', extra={'reason': str(exc)})
            return self._handle_provider_failure('request-error')

        body = response.json()
        passed = bool(body.get('success'))
        error_codes = body.get('error-codes') or []
        error = error_codes[0] if error_codes else None

        if passed:
            return VerificationOutcome(passed=True)

        logger.info('turnstile.verify_failed', extra={'error': error})
        return VerificationOutcome(passed=False, error=error or 'verification-failed')

    def _handle_provider_failure(self, reason: str) -> VerificationOutcome:
        if self._environment == 'production':
            return VerificationOutcome(passed=False, error=reason)
        return VerificationOutcome(passed=True, error=reason)


def get_turnstile_verification_service() -> TurnstileVerificationService:
    """FastAPI dependency hook for Turnstile verification."""

    return TurnstileVerificationService()
