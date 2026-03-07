from __future__ import annotations


class TemplateExportError(RuntimeError):
    """Raised when a template cannot be exported."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
