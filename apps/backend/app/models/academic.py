from __future__ import annotations

from enum import StrEnum
from typing import TYPE_CHECKING

from sqlalchemy import BigInteger, Boolean, ForeignKey, Integer, SmallInteger, UniqueConstraint
from sqlalchemy import (
    Enum as SAEnum,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

SQLBigInt = BigInteger().with_variant(Integer, 'sqlite')


class TermSemester(StrEnum):
    FIRST = '1st Semester'
    SECOND = '2nd Semester'
    SUMMER = 'Summer'


class ModalityName(StrEnum):
    ONLINE = 'Online'
    FACE_TO_FACE = 'Face-to-Face'
    HYBRID = 'Hybrid'


class SchoolYear(Base):
    __tablename__ = 'school_years'
    __table_args__ = (
        UniqueConstraint(
            'university_id',
            'year_start',
            'year_end',
            name='uq_school_year_university',
        ),
    )

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    university_id: Mapped[int | None] = mapped_column(
        ForeignKey('universities.id', ondelete='CASCADE'),
        nullable=True,
        index=True,
    )
    year_start: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    year_end: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default='1'
    )

    terms: Mapped[list[SchoolTerm]] = relationship(
        back_populates='school_year',
        cascade='all, delete-orphan',
    )


class SchoolTerm(Base):
    __tablename__ = 'school_terms'

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    school_year_id: Mapped[int] = mapped_column(
        SQLBigInt,
        ForeignKey('school_years.id', ondelete='CASCADE'),
        nullable=False,
        index=True,
    )
    university_id: Mapped[int | None] = mapped_column(
        ForeignKey('universities.id', ondelete='CASCADE'),
        nullable=True,
        index=True,
    )
    semester: Mapped[TermSemester] = mapped_column(
        SAEnum(
            TermSemester,
            name='school_term_semester',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )

    school_year: Mapped[SchoolYear] = relationship(back_populates='terms')
    periods: Mapped[list[EvaluationPeriod]] = relationship(
        'EvaluationPeriod',
        back_populates='term',
    )


class Modality(Base):
    __tablename__ = 'modalities'

    id: Mapped[int] = mapped_column(SQLBigInt, primary_key=True, autoincrement=True)
    name: Mapped[ModalityName] = mapped_column(
        SAEnum(
            ModalityName,
            name='modality_name',
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
        unique=True,
    )

    periods: Mapped[list[EvaluationPeriod]] = relationship(
        'EvaluationPeriod',
        back_populates='modality',
    )


if TYPE_CHECKING:  # pragma: no cover
    from app.models.evaluations import EvaluationPeriod
