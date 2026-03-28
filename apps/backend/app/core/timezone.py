from __future__ import annotations

from datetime import UTC, datetime, timezone
from zoneinfo import ZoneInfo

TIMEZONE_NAME = 'Asia/Manila'
MYSQL_TIMEZONE_OFFSET = '+08:00'

PH_TIMEZONE = ZoneInfo(TIMEZONE_NAME)
PREFERRED_TIMEZONE = PH_TIMEZONE


def now() -> datetime:
    """Return the current time in the preferred application timezone."""

    return datetime.now(tz=PREFERRED_TIMEZONE)


def now_utc() -> datetime:
    """Return the current time in UTC."""

    return datetime.now(tz=UTC)


def ensure_timezone(dt: datetime, target: timezone | ZoneInfo | None = None) -> datetime:
    """Normalize a datetime to the preferred or specified timezone.

    Naive datetimes are treated as UTC before conversion.
    """

    resolved = dt
    if resolved.tzinfo is None:
        resolved = resolved.replace(tzinfo=UTC)
    tz = target or PREFERRED_TIMEZONE
    return resolved.astimezone(tz)
