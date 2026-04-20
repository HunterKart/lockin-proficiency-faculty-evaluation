from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    """Base class for all ORM models."""


metadata = Base.metadata


def import_all_models() -> None:
    """Import all model modules so metadata is populated for Alembic."""
    # Inline imports to avoid circular dependencies when the models import Base.
    import app.models.academic  # noqa: F401  # school years, terms, modalities, roster models
    import app.models.audit_log  # noqa: F401
    import app.models.contact_inquiry  # noqa: F401
    import app.models.department  # noqa: F401
    import app.models.document  # noqa: F401
    import app.models.enrollment_listing  # noqa: F401
    import app.models.evaluations  # noqa: F401
    import app.models.evaluations_ai_suggestions  # noqa: F401
    import app.models.evaluations_analysis  # noqa: F401
    import app.models.historical_evaluations  # noqa: F401
    import app.models.major_department  # noqa: F401
    import app.models.notification  # noqa: F401
    import app.models.program  # noqa: F401
    import app.models.registration_code  # noqa: F401
    import app.models.role  # noqa: F401
    import app.models.signup_email_otp  # noqa: F401
    import app.models.university  # noqa: F401
    import app.models.university_setup_import  # noqa: F401
    import app.models.user  # noqa: F401
    import app.models.user_preferences  # noqa: F401
    import app.models.user_role  # noqa: F401
    import app.models.verification_token  # noqa: F401


__all__ = ['Base', 'metadata', 'import_all_models']
