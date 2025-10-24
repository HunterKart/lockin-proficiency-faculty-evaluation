from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    """Base class for all ORM models."""


metadata = Base.metadata


# Import models so Alembic autogenerate can see them.
from app.models.audit_log import AuditLog  # noqa: F401  # isort: skip
from app.models.contact_inquiry import ContactInquiry  # noqa: F401  # isort: skip
from app.models.role import Role  # noqa: F401  # isort: skip
from app.models.university import University, UniversityRegistrationRequest  # noqa: F401  # isort: skip
from app.models.user import User  # noqa: F401  # isort: skip
from app.models.user_role import UserRole  # noqa: F401  # isort: skip
from app.models.verification_token import VerificationToken  # noqa: F401  # isort: skip
