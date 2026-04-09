from __future__ import annotations

import re

from fastapi import status
from fastapi_users.password import PasswordHelper


class AccountActivationError(Exception):
    def __init__(self, *, code: str, message: str, status_code: int) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


PASSWORD_HELPER = PasswordHelper()
PASSWORD_SYMBOL_PATTERN = re.compile(r'[^A-Za-z0-9]')
PIN_PATTERN = re.compile(r'^\d{6}$')


def validate_password(password: str) -> None:
    if not 8 <= len(password) <= 25:
        raise AccountActivationError(
            code='PASSWORD_INVALID',
            message='Password must be between 8 and 25 characters long.',
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if not re.search(r'[A-Za-z]', password):
        raise AccountActivationError(
            code='PASSWORD_INVALID',
            message='Password must contain at least one letter.',
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if not re.search(r'[0-9]', password):
        raise AccountActivationError(
            code='PASSWORD_INVALID',
            message='Password must contain at least one number.',
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if not PASSWORD_SYMBOL_PATTERN.search(password):
        raise AccountActivationError(
            code='PASSWORD_INVALID',
            message='Password must contain at least one symbol.',
            status_code=status.HTTP_400_BAD_REQUEST,
        )


def validate_pin(pin: str) -> None:
    if not PIN_PATTERN.fullmatch(pin or ''):
        raise AccountActivationError(
            code='PIN_INVALID',
            message='PIN must be exactly 6 digits.',
            status_code=status.HTTP_400_BAD_REQUEST,
        )
