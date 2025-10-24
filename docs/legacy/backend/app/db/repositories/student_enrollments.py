from typing import List, Optional
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_
from sqlalchemy.orm import joinedload
from app.db.models.enrollment import StudentEnrollment, SubjectOffering

class StudentEnrollmentRepository:
    @staticmethod
    async def get_by_student_id(db: AsyncSession, student_id: int) -> List[StudentEnrollment]:
        """Get all active enrollments for a student"""
        query = select(StudentEnrollment).where(
            StudentEnrollment.student_user_id == student_id,
            StudentEnrollment.is_active == True
        )
        result = await db.execute(query)
        return result.unique().scalars().all()

    @staticmethod
    async def get_active_subjects(db: AsyncSession, student_id: int) -> List[SubjectOffering]:
        """Get all active subject offerings for a student"""
        query = (
            select(SubjectOffering)
            .join(StudentEnrollment)
            .options(
                joinedload(SubjectOffering.faculty),
                joinedload(SubjectOffering.subject)
            )
            .where(
                StudentEnrollment.student_user_id == student_id,
                StudentEnrollment.is_active == True
            )
        )
        result = await db.execute(query)
        return result.unique().scalars().all()

    @staticmethod
    async def get_subject_offering(
        db: AsyncSession,
        student_id: int,
        subject_offering_id: int
    ) -> Optional[SubjectOffering]:
        """Get a subject offering that a student is enrolled in"""
        query = (
            select(SubjectOffering)
            .join(StudentEnrollment)
            .options(
                joinedload(SubjectOffering.faculty),
                joinedload(SubjectOffering.subject),
                joinedload(SubjectOffering.school_term)
            )
            .where(
                StudentEnrollment.student_user_id == student_id,
                StudentEnrollment.subject_offering_id == subject_offering_id
            )
        )
        result = await db.execute(query)
        return result.unique().scalar_one_or_none() 

    @staticmethod
    async def bulk_enroll(
        db: AsyncSession,
        *,
        university_id: int,
        subject_offering_id: int,
        student_user_ids: List[int],
    ) -> int:
        """Enroll multiple students into an offering if not already enrolled. Returns count of new enrollments."""
        # Fetch existing enrollments for the offering
        existing_q = select(StudentEnrollment).where(
            StudentEnrollment.subject_offering_id == subject_offering_id,
            StudentEnrollment.student_user_id.in_(student_user_ids),
        )
        res = await db.execute(existing_q)
        existing = {(e.student_user_id) for e in res.scalars().all()}

        created = 0
        for sid in student_user_ids:
            if sid in existing:
                continue
            db.add(
                StudentEnrollment(
                    student_user_id=sid,
                    subject_offering_id=subject_offering_id,
                    is_active=True,
                )
            )
            created += 1
        if created:
            await db.commit()
        return created
    
    @staticmethod
    async def create(db: AsyncSession, student_user_id: int, subject_offering_id: int):
        """
        Create a new student enrollment.
        
        Args:
            db: The database session
            student_user_id: The student user ID
            subject_offering_id: The subject offering ID
            
        Returns:
            The created student enrollment
        """
        enrollment = StudentEnrollment(
            student_user_id=student_user_id,
            subject_offering_id=subject_offering_id,
            is_active=True
        )
        db.add(enrollment)
        await db.flush()
        await db.refresh(enrollment)
        return enrollment