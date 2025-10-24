from typing import List, Optional
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_, join
from app.db.models.evaluation_submission import EvaluationFormAssignment
from app.db.models.evaluation_form import EvaluationFormTemplate
from app.schemas.admin import AssignmentCreate

class FormAssignmentRepository:
    @staticmethod
    async def create(db: AsyncSession, assignment: AssignmentCreate, university_id: int) -> EvaluationFormAssignment:
        """Create a new form assignment for an evaluation period"""
        db_assignment = EvaluationFormAssignment(
            university_id=university_id,
            school_term_id=assignment.school_term_id,
            assessment_period=assignment.assessment_period,
            form_template_id=assignment.form_template_id,
            start_date_time=assignment.start_date_time,
            end_date_time=assignment.end_date_time,
            status="active"
        )
        db.add(db_assignment)
        await db.commit()
        await db.refresh(db_assignment)
        return db_assignment
    
    @staticmethod
    async def get_active_assignments(db: AsyncSession, university_id: int) -> List[EvaluationFormAssignment]:
        """Get all active form assignments for a university"""
        query = select(EvaluationFormAssignment).where(
            and_(
                EvaluationFormAssignment.university_id == university_id,
                EvaluationFormAssignment.status == "active"
            )
        )
        result = await db.execute(query)
        return result.scalars().all()
    
    @staticmethod
    async def get_by_id(db: AsyncSession, form_assignment_id: int) -> Optional[EvaluationFormAssignment]:
        """Get a specific form assignment by ID"""
        query = select(EvaluationFormAssignment).where(
            EvaluationFormAssignment.form_assignment_id == form_assignment_id
        )
        result = await db.execute(query)
        return result.scalars().first()
    
    @staticmethod
    async def get_by_term_and_period(
        db: AsyncSession, 
        school_term_id: int, 
        assessment_period: str
    ) -> Optional[EvaluationFormAssignment]:
        """Get form assignment by term and period"""
        # This query finds active assignments for the given term and period
        # where the assigned form template is also active (not archived)
        assignment_query = select(EvaluationFormAssignment).join(
            EvaluationFormTemplate,
            EvaluationFormAssignment.form_template_id == EvaluationFormTemplate.form_template_id
        ).where(
            and_(
                EvaluationFormAssignment.school_term_id == school_term_id,
                EvaluationFormAssignment.assessment_period == assessment_period,
                EvaluationFormAssignment.status == "active",
                EvaluationFormTemplate.status != "archived"
            )
        )
        
        result = await db.execute(assignment_query)
        return result.scalars().first()
    
    @staticmethod
    async def get_active_assignment_for_term_and_period(
        db: AsyncSession,
        school_term_id: int,
        assessment_period: str,
        university_id: int
    ) -> Optional[EvaluationFormAssignment]:
        """Get active form assignment for a specific term and period with time constraints"""
        from datetime import datetime
        
        assignment_query = select(EvaluationFormAssignment).join(
            EvaluationFormTemplate,
            EvaluationFormAssignment.form_template_id == EvaluationFormTemplate.form_template_id
        ).where(
            and_(
                EvaluationFormAssignment.university_id == university_id,
                EvaluationFormAssignment.school_term_id == school_term_id,
                EvaluationFormAssignment.assessment_period == assessment_period,
                EvaluationFormAssignment.status == "active",
                EvaluationFormTemplate.status != "archived",
                # Check if current time is within the assignment period
                EvaluationFormAssignment.start_date_time <= datetime.now(),
                EvaluationFormAssignment.end_date_time >= datetime.now()
            )
        ).order_by(EvaluationFormAssignment.assigned_at.desc())
        
        result = await db.execute(assignment_query)
        return result.scalars().first() 