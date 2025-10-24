from typing import Optional, List
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_, update, delete, exists
from sqlalchemy.orm import joinedload
from app.db.models.evaluation_form import EvaluationFormTemplate, EvaluationQuestion, EvaluationCriterion, EvaluationOpenEndedQuestion, EvaluationFormStatusHistory
from app.db.models.evaluation_submission import EvaluationFormAssignment, EvaluationAnswer, EvaluationOpenEndedAnswer
from app.db.models.enrollment import SubjectOffering
from app.db.models.school_term import SchoolTerm
from app.schemas.student import EvaluationFormResponse
from app.schemas.admin import FormCreate, FormUpdate
from .evaluation_form_assignments import FormAssignmentRepository

class EvaluationFormRepository:
    @staticmethod
    async def get_active_form_for_subject(
        db: AsyncSession,
        subject_offering_id: int,
        university_id: int
    ) -> Optional[EvaluationFormResponse]:
        """Get active evaluation form for a subject offering"""
        from datetime import datetime
        
        # First get the subject offering's school_term_id
        subject_query = select(SubjectOffering).where(
            SubjectOffering.subject_offering_id == subject_offering_id
        )
        subject_result = await db.execute(subject_query)
        subject_offering = subject_result.scalars().first()
        
        if not subject_offering:
            return None
        
        # Bind to the subject offering's own school term instead of the university's current active term
        target_school_term_id = subject_offering.school_term_id

        # Try to get form assignment for this subject's school term within the current time window
        # Try midterm first, then finals
        assessment_periods = ['midterm', 'finals']
        form_assignment = None

        for period in assessment_periods:
            form_assignment = await FormAssignmentRepository.get_active_assignment_for_term_and_period(
                db,
                target_school_term_id,
                period,
                university_id
            )
            if form_assignment:
                break

        # If no assignment found with time constraints, get the most recent active assignment for this term
        if not form_assignment:
            query = (
                select(EvaluationFormAssignment)
                .where(
                    and_(
                        EvaluationFormAssignment.university_id == university_id,
                        EvaluationFormAssignment.school_term_id == target_school_term_id,
                        EvaluationFormAssignment.status == 'active'
                    )
                )
                .order_by(EvaluationFormAssignment.assigned_at.desc())
            )
            result = await db.execute(query)
            form_assignment = result.scalars().first()

        if not form_assignment:
            return None

        # Get form template
        query = select(EvaluationFormTemplate).where(
            and_(
                EvaluationFormTemplate.form_template_id == form_assignment.form_template_id,
                EvaluationFormTemplate.status == 'active'
            )
        )
        result = await db.execute(query)
        form_template = result.scalars().first()

        if not form_template:
            return None

        # Get criteria first
        criteria_query = select(EvaluationCriterion).where(
            EvaluationCriterion.form_template_id == form_template.form_template_id
        ).order_by(EvaluationCriterion.order)
        
        criteria_result = await db.execute(criteria_query)
        criteria = criteria_result.scalars().all()

        # Get questions for each criterion
        all_questions = []
        for criterion in criteria:
            # Get all questions for this criterion
            query = select(EvaluationQuestion).where(
                EvaluationQuestion.criterion_id == criterion.criterion_id
            ).order_by(EvaluationQuestion.order)
            
            result = await db.execute(query)
            questions = result.scalars().all()
            
            # Add questions with criterion info
            for question in questions:
                all_questions.append({
                    'id': question.question_id,
                    'text': question.question_text,
                    'criterion': criterion.name,
                    'criterion_weight': float(criterion.weight),
                    'is_required': question.is_required
                })

        # Get all open-ended questions
        query = select(EvaluationOpenEndedQuestion).where(
            EvaluationOpenEndedQuestion.form_template_id == form_template.form_template_id
        ).order_by(EvaluationOpenEndedQuestion.order)
        
        result = await db.execute(query)
        open_ended_questions = result.scalars().all()

        # Format response
        return EvaluationFormResponse(
            form_assignment_id=form_assignment.form_assignment_id,
            form_template_id=form_template.form_template_id,
            name=form_template.name,
            likert_scale_min=form_template.likert_scale_min,
            likert_scale_max=form_template.likert_scale_max,
            questions=all_questions,
            open_ended_questions=[{
                'id': q.open_ended_question_id,
                'text': q.question_text,
                'is_required': q.is_required
            } for q in open_ended_questions]
        )
        
    @staticmethod
    async def get_all(db: AsyncSession, university_id: int, status_filter: str = None) -> List[EvaluationFormTemplate]:
        """List all evaluation form templates for a university"""
        conditions = [EvaluationFormTemplate.university_id == university_id]
        
        # Apply status filter if provided
        if status_filter and status_filter in ['draft', 'active', 'archived']:
            conditions.append(EvaluationFormTemplate.status == status_filter)
        elif status_filter == 'all':
            # Show all forms including archived
            pass
        else:
            # Default: exclude archived forms
            conditions.append(EvaluationFormTemplate.status != 'archived')
        
        query = select(EvaluationFormTemplate).where(*conditions).order_by(EvaluationFormTemplate.created_at.desc())
        
        result = await db.execute(query)
        return result.scalars().all()
    
    @staticmethod
    async def get_by_id(db: AsyncSession, form_template_id: int) -> Optional[EvaluationFormTemplate]:
        """Get a specific form template by ID"""
        query = select(EvaluationFormTemplate).where(
            EvaluationFormTemplate.form_template_id == form_template_id
        )
        result = await db.execute(query)
        return result.scalars().first()
    
    @staticmethod
    async def create(db: AsyncSession, form: FormCreate, university_id: int, created_by_user_id: int) -> EvaluationFormTemplate:
        """Create a new evaluation form template with criteria, questions, and open-ended questions"""
        # Create form template
        form_template = EvaluationFormTemplate(
            university_id=university_id,
            name=form.name,
            likert_scale_min=form.likert_scale_min,
            likert_scale_max=form.likert_scale_max,
            description=form.description,
            instructions=form.instructions,
            status=form.status,
            created_by_user_id=created_by_user_id
        )
        db.add(form_template)
        await db.flush()
        
        # Create criteria
        for i, criterion in enumerate(form.criteria):
            criterion_db = EvaluationCriterion(
                form_template_id=form_template.form_template_id,
                name=criterion.name,
                description=criterion.description,
                weight=criterion.weight,
                order=i+1
            )
            db.add(criterion_db)
            await db.flush()
            
            # Create questions for this criterion
            for j, question in enumerate(criterion.questions):
                question_db = EvaluationQuestion(
                    form_template_id=form_template.form_template_id,
                    criterion_id=criterion_db.criterion_id,
                    question_text=question.text,
                    order=j+1,
                    is_required=question.is_required,
                    is_active=True
                )
                db.add(question_db)
        
        # Create open-ended questions
        for i, open_ended in enumerate(form.open_ended_questions):
            open_ended_db = EvaluationOpenEndedQuestion(
                form_template_id=form_template.form_template_id,
                question_text=open_ended.text,
                order=i+1,
                is_required=open_ended.is_required,
                is_active=True
            )
            db.add(open_ended_db)
        
        await db.commit()
        await db.refresh(form_template)
        return form_template
    
    @staticmethod
    async def update(db: AsyncSession, form_id: int, form: FormUpdate) -> Optional[EvaluationFormTemplate]:
        """Update an existing form template"""
        # Get the form template
        form_template = await EvaluationFormRepository.get_by_id(db, form_id)
        if not form_template:
            return None
            
        # Update basic form info
        form_template.name = form.name
        form_template.description = form.description
        form_template.instructions = form.instructions
        form_template.likert_scale_min = form.likert_scale_min
        form_template.likert_scale_max = form.likert_scale_max
        
        # Check if there are criteria with questions
        has_questions_in_form = any(
            criterion.questions and len(criterion.questions) > 0 
            for criterion in form.criteria
        )
        
        # Get existing criteria
        existing_criteria_query = select(EvaluationCriterion).where(
            EvaluationCriterion.form_template_id == form_id
        )
        existing_criteria_result = await db.execute(existing_criteria_query)
        existing_criteria = existing_criteria_result.scalars().all()
        
        # Track existing criteria IDs
        existing_criterion_ids = {criterion.criterion_id for criterion in existing_criteria}
        updated_criterion_ids = set()
        
        # Create a mapping of existing criteria by name
        existing_criteria_map = {}
        for criterion in existing_criteria:
            if criterion.name not in existing_criteria_map:
                # Get questions for this criterion
                questions_query = select(EvaluationQuestion).where(
                    EvaluationQuestion.criterion_id == criterion.criterion_id
                )
                questions_result = await db.execute(questions_query)
                questions = questions_result.scalars().all()
                
                existing_criteria_map[criterion.name] = {
                    'criterion': criterion,
                    'questions': questions
                }
        
        # Placeholder for deleted criteria processing
        # Will be handled after processing form.criteria
        
        # Note: We already initialized these variables at the beginning of the function
        
        # Process criteria and questions
        for i, criterion_data in enumerate(form.criteria):
            criterion_id = None  # Initialize criterion_id for use in question creation
            
            # Check if this criterion has an ID and exists
            if hasattr(criterion_data, 'id') and criterion_data.id:
                updated_criterion_ids.add(criterion_data.id)
                # Find criterion by ID
                criterion_by_id = next((c['criterion'] for c in existing_criteria_map.values() 
                                     if c['criterion'].criterion_id == criterion_data.id), None)
                if criterion_by_id:
                    # Update existing criterion by ID
                    criterion_by_id.name = criterion_data.name
                    criterion_by_id.description = criterion_data.description
                    criterion_by_id.weight = criterion_data.weight
                    criterion_by_id.order = i+1
                    criterion_id = criterion_by_id.criterion_id
                    
                    # Process questions for this criterion (moved outside of continue)
                    if has_questions_in_form and criterion_data.questions:
                        # Get existing questions for this criterion directly from database using criterion_id
                        questions_query = select(EvaluationQuestion).where(
                            EvaluationQuestion.criterion_id == criterion_id
                        )
                        questions_result = await db.execute(questions_query)
                        existing_questions = questions_result.scalars().all()
                        
                        # Track questions in the current update to handle new, updated, or deleted questions
                        updated_question_ids = set()
                        updated_question_texts = set()
                        if criterion_data.questions:
                            for question_data in criterion_data.questions:
                                if hasattr(question_data, 'id') and question_data.id:
                                    updated_question_ids.add(question_data.id)
                                updated_question_texts.add(question_data.text)
                        
                        # Instead of deleting questions that might be referenced by answers,
                        # mark them as inactive if they're not in the current update
                        for q in existing_questions:
                            if q.question_id not in updated_question_ids and q.question_text not in updated_question_texts:
                                # Update to set is_active = False instead of deleting
                                await db.execute(
                                    update(EvaluationQuestion)
                                    .where(EvaluationQuestion.question_id == q.question_id)
                                    .values(is_active=False)
                                )
                        
                        # Update or create questions
                        if has_questions_in_form and criterion_data.questions:
                            # Identify all existing question IDs for this criterion
                            existing_question_ids = {q.question_id for q in existing_questions if q.question_id}
                            
                            # Collect question IDs that are present in the update
                            updated_question_ids = set()
                            for question_data in criterion_data.questions:
                                if hasattr(question_data, 'id') and question_data.id:
                                    updated_question_ids.add(question_data.id)
                            
                            # Find question IDs that need to be deleted (in existing but not in update)
                            deleted_question_ids = existing_question_ids - updated_question_ids
                            
                            # Delete questions that are no longer present in the form
                            for question_id in deleted_question_ids:
                                # Check if this question has answers
                                answers_check_query = select(EvaluationAnswer).where(
                                    EvaluationAnswer.question_id == question_id
                                ).limit(1)
                                answers_check_result = await db.execute(answers_check_query)
                                has_answers = answers_check_result.scalar() is not None
                                
                                if has_answers:
                                    # If it has answers, mark as inactive
                                    await db.execute(
                                        update(EvaluationQuestion)
                                        .where(EvaluationQuestion.question_id == question_id)
                                        .values(is_active=False)
                                    )
                                else:
                                    # If no answers, delete it
                                    await db.execute(
                                        delete(EvaluationQuestion).where(
                                            EvaluationQuestion.question_id == question_id
                                        )
                                    )
                            
                            # Then update or create new questions
                            for j, question_data in enumerate(criterion_data.questions):
                                # First try to find matching question by ID if provided
                                matching_question = None
                                if hasattr(question_data, 'id') and question_data.id:
                                    matching_question = next((q for q in existing_questions 
                                                           if q.question_id == question_data.id), None)
                                
                                # If no ID or no match by ID, try to find by text (for backward compatibility)
                                if not matching_question:
                                    matching_question = next((q for q in existing_questions 
                                                           if q.question_text == question_data.text), None)
                                
                                if matching_question:
                                    # Update existing question
                                    matching_question.question_text = question_data.text  # Update text in case it changed
                                    matching_question.is_required = question_data.is_required
                                    matching_question.order = j+1
                                    matching_question.is_active = True  # Ensure it's active
                                else:
                                    # Create new question
                                    new_question = EvaluationQuestion(
                                        form_template_id=form_template.form_template_id,
                                        criterion_id=criterion_id,
                                        question_text=question_data.text,
                                        order=j+1,
                                        is_required=question_data.is_required,
                                        is_active=True
                                    )
                                    db.add(new_question)
                    
                    continue  # Skip the name-based matching below
            
            # Check if this criterion name already exists (fallback for backward compatibility)
            if criterion_data.name in existing_criteria_map:
                # Update existing criterion
                existing_criterion = existing_criteria_map[criterion_data.name]['criterion']
                existing_criterion.description = criterion_data.description
                existing_criterion.weight = criterion_data.weight
                existing_criterion.order = i+1
                criterion_id = existing_criterion.criterion_id
                
                # Keep track of updated criteria
                if hasattr(criterion_data, 'id') and criterion_data.id:
                    updated_criterion_ids.add(criterion_data.id)
                else:
                    updated_criterion_ids.add(existing_criterion.criterion_id)
                
                # Get existing questions for this criterion directly from database using criterion_id
                questions_query = select(EvaluationQuestion).where(
                    EvaluationQuestion.criterion_id == criterion_id
                )
                questions_result = await db.execute(questions_query)
                existing_questions = questions_result.scalars().all()
                
                # Track questions in the current update to handle new, updated, or deleted questions
                updated_question_ids = set()
                updated_question_texts = set()
                if criterion_data.questions:
                    for question_data in criterion_data.questions:
                        if hasattr(question_data, 'id') and question_data.id:
                            updated_question_ids.add(question_data.id)
                        updated_question_texts.add(question_data.text)
                
                # Instead of deleting questions that might be referenced by answers,
                # mark them as inactive if they're not in the current update
                for q in existing_questions:
                    if q.question_id not in updated_question_ids and q.question_text not in updated_question_texts:
                        # Update to set is_active = False instead of deleting
                        await db.execute(
                            update(EvaluationQuestion)
                            .where(EvaluationQuestion.question_id == q.question_id)
                            .values(is_active=False)
                        )
                
                # Update or create questions
                if has_questions_in_form and criterion_data.questions:
                    # Identify all existing question IDs for this criterion
                    existing_question_ids = {q.question_id for q in existing_questions if q.question_id}
                    
                    # Collect question IDs that are present in the update
                    updated_question_ids = set()
                    for question_data in criterion_data.questions:
                        if hasattr(question_data, 'id') and question_data.id:
                            updated_question_ids.add(question_data.id)
                    
                    # Find question IDs that need to be deleted (in existing but not in update)
                    deleted_question_ids = existing_question_ids - updated_question_ids
                    
                    # Delete questions that are no longer present in the form
                    for question_id in deleted_question_ids:
                        # Check if this question has answers
                        answers_check_query = select(EvaluationAnswer).where(
                            EvaluationAnswer.question_id == question_id
                        ).limit(1)
                        answers_check_result = await db.execute(answers_check_query)
                        has_answers = answers_check_result.scalar() is not None
                        
                        if has_answers:
                            # If it has answers, mark as inactive
                            await db.execute(
                                update(EvaluationQuestion)
                                .where(EvaluationQuestion.question_id == question_id)
                                .values(is_active=False)
                            )
                        else:
                            # If no answers, delete it
                            await db.execute(
                                delete(EvaluationQuestion).where(
                                    EvaluationQuestion.question_id == question_id
                                )
                            )
                    
                    # Then update or create new questions
                    for j, question_data in enumerate(criterion_data.questions):
                        # First try to find matching question by ID if provided
                        matching_question = None
                        if hasattr(question_data, 'id') and question_data.id:
                            matching_question = next((q for q in existing_questions 
                                                   if q.question_id == question_data.id), None)
                        
                        # If no ID or no match by ID, try to find by text (for backward compatibility)
                        if not matching_question:
                            matching_question = next((q for q in existing_questions 
                                                   if q.question_text == question_data.text), None)
                        
                        if matching_question:
                            # Update existing question
                            matching_question.question_text = question_data.text  # Update text in case it changed
                            matching_question.is_required = question_data.is_required
                            matching_question.order = j+1
                            matching_question.is_active = True  # Ensure it's active
                        else:
                            # Create new question
                            new_question = EvaluationQuestion(
                                form_template_id=form_template.form_template_id,
                                criterion_id=criterion_id,
                                question_text=question_data.text,
                                order=j+1,
                                is_required=question_data.is_required,
                                is_active=True
                            )
                            db.add(new_question)
                    
                    # Update question status
            else:
                # Create new criterion
                new_criterion = EvaluationCriterion(
                    form_template_id=form_template.form_template_id,
                    name=criterion_data.name,
                    description=criterion_data.description,
                    weight=criterion_data.weight,
                    order=i+1
                )
                db.add(new_criterion)
                await db.flush()
                criterion_id = new_criterion.criterion_id
                
                # Create questions for new criterion
                if has_questions_in_form and criterion_data.questions:
                    for j, question_data in enumerate(criterion_data.questions):
                        new_question = EvaluationQuestion(
                            form_template_id=form_template.form_template_id,
                            criterion_id=criterion_id,
                            question_text=question_data.text,
                            order=j+1,
                            is_required=question_data.is_required,
                            is_active=True
                        )
                        db.add(new_question)
        
        # Calculate deleted criteria IDs after processing all criteria
        deleted_criterion_ids = existing_criterion_ids - updated_criterion_ids
        
        # Process any deleted criteria
        for criterion_id in deleted_criterion_ids:
            # Find criterion in existing criteria
            criterion = next((c for c in existing_criteria if c.criterion_id == criterion_id), None)
            if criterion:
                # Get questions for this criterion
                questions_query = select(EvaluationQuestion).where(
                    EvaluationQuestion.criterion_id == criterion_id
                )
                questions_result = await db.execute(questions_query)
                questions = questions_result.scalars().all()
                
                # Mark questions inactive or delete them
                # First check if any questions have answers referencing them
                for q in questions:
                    # Check if this question is referenced by any answers
                    answers_check_query = select(EvaluationAnswer).where(
                        EvaluationAnswer.question_id == q.question_id
                    ).limit(1)
                    answers_check_result = await db.execute(answers_check_query)
                    has_answers = answers_check_result.scalar() is not None
                    
                    if has_answers:
                        # Mark as inactive instead of deleting
                        await db.execute(
                            update(EvaluationQuestion)
                            .where(EvaluationQuestion.question_id == q.question_id)
                            .values(is_active=False)
                        )
                    else:
                        # Safe to delete if no answers reference it
                        await db.execute(
                            delete(EvaluationQuestion).where(
                                EvaluationQuestion.question_id == q.question_id
                            )
                        )
                
                # Don't delete the criterion if any questions reference it
                # First check if there are questions with answers
                has_questions_with_answers = False
                for q in questions:
                    answers_check_query = select(EvaluationAnswer).where(
                        EvaluationAnswer.question_id == q.question_id
                    ).limit(1)
                    answers_check_result = await db.execute(answers_check_query)
                    if answers_check_result.scalar() is not None:
                        has_questions_with_answers = True
                        break
                
                if not has_questions_with_answers:
                    # Safe to delete the criterion if no questions have answers
                    await db.execute(
                        delete(EvaluationCriterion).where(
                            EvaluationCriterion.criterion_id == criterion_id
                        )
                    )
        
        # Check if open-ended questions are being submitted
        has_open_ended_in_form = form.open_ended_questions and len(form.open_ended_questions) > 0
        
        # Get existing open-ended questions - always get all questions regardless of submission status
        open_ended_query = select(EvaluationOpenEndedQuestion).where(
            EvaluationOpenEndedQuestion.form_template_id == form_id
        )
        open_ended_result = await db.execute(open_ended_query)
        existing_open_ended = open_ended_result.scalars().all()
        
        
        # Track open-ended questions in the current update
        updated_open_ended_ids = set()
        updated_open_ended_texts = set()
        if has_open_ended_in_form:
            for question_data in form.open_ended_questions:
                if hasattr(question_data, 'id') and question_data.id:
                    updated_open_ended_ids.add(question_data.id)
                updated_open_ended_texts.add(question_data.text)
        
        # Find open-ended questions to delete or mark inactive
        for q in existing_open_ended:
            if (q.open_ended_question_id not in updated_open_ended_ids and 
                q.question_text not in updated_open_ended_texts):
                
                # Check if this question has any answers
                answers_check_query = select(EvaluationOpenEndedAnswer).where(
                    EvaluationOpenEndedAnswer.open_ended_question_id == q.open_ended_question_id
                ).limit(1)
                answers_check_result = await db.execute(answers_check_query)
                has_answers = answers_check_result.scalar() is not None
                
                if has_answers:
                    # If it has answers, mark as inactive
                    await db.execute(
                        update(EvaluationOpenEndedQuestion)
                        .where(EvaluationOpenEndedQuestion.open_ended_question_id == q.open_ended_question_id)
                        .values(is_active=False)
                    )
                else:
                    # If no answers, delete it
                    await db.execute(
                        delete(EvaluationOpenEndedQuestion).where(
                            EvaluationOpenEndedQuestion.open_ended_question_id == q.open_ended_question_id
                        )
                    )
        
        if has_open_ended_in_form:
            # Update or create open-ended questions
            for i, open_ended_data in enumerate(form.open_ended_questions):
                # First try to find matching question by ID if provided
                matching_question = None
                if hasattr(open_ended_data, 'id') and open_ended_data.id:
                    matching_question = next((q for q in existing_open_ended 
                                           if q.open_ended_question_id == open_ended_data.id), None)
                
                # If no ID or no match by ID, try to find by text (for backward compatibility)
                if not matching_question:
                    matching_question = next((q for q in existing_open_ended 
                                           if q.question_text == open_ended_data.text), None)
                
                if matching_question:
                    # Update existing question
                    matching_question.question_text = open_ended_data.text  # Update text in case it changed
                    matching_question.is_required = open_ended_data.is_required
                    matching_question.order = i+1
                    matching_question.is_active = True  # Ensure it's active
                else:
                    # Create new question
                    new_open_ended = EvaluationOpenEndedQuestion(
                        form_template_id=form_template.form_template_id,
                        question_text=open_ended_data.text,
                        order=i+1,
                        is_required=open_ended_data.is_required,
                        is_active=True
                    )
                    db.add(new_open_ended)
        
        await db.commit()
        await db.refresh(form_template)
        return form_template
    
    @staticmethod
    async def archive(db: AsyncSession, form_id: int) -> bool:
        """Archive a form template (soft delete)"""
        # First archive the form template itself
        query = (
            update(EvaluationFormTemplate)
            .where(EvaluationFormTemplate.form_template_id == form_id)
            .values(status="archived")
        )
        result = await db.execute(query)
        
        # Then archive any form assignments using this template
        assignment_query = (
            update(EvaluationFormAssignment)
            .where(
                and_(
                    EvaluationFormAssignment.form_template_id == form_id,
                    EvaluationFormAssignment.status == "active"
                )
            )
            .values(status="archived")
        )
        await db.execute(assignment_query)
        
        await db.commit()
        return result.rowcount > 0
    
    @staticmethod
    async def activate(db: AsyncSession, form_id: int) -> bool:
        """Activate a form template by changing its status from 'draft' to 'active'"""
        query = (
            update(EvaluationFormTemplate)
            .where(
                and_(
                    EvaluationFormTemplate.form_template_id == form_id,
                    EvaluationFormTemplate.status == "draft"
                )
            )
            .values(status="active")
        )
        result = await db.execute(query)
        await db.commit()
        return result.rowcount > 0
    
    @staticmethod
    async def reactivate(db: AsyncSession, form_id: int) -> bool:
        """Reactivate a form template by changing its status from 'archived' to 'draft'"""
        query = (
            update(EvaluationFormTemplate)
            .where(
                and_(
                    EvaluationFormTemplate.form_template_id == form_id,
                    EvaluationFormTemplate.status == "archived"
                )
            )
            .values(status="draft")
        )
        result = await db.execute(query)
        await db.commit()
        return result.rowcount > 0
    
    @staticmethod
    async def delete_permanently(db: AsyncSession, form_id: int) -> bool:
        """Permanently delete a form template and all related data"""
        try:
            # Check if there are any evaluation answers using questions from this form
            question_ids_query = select(EvaluationQuestion.question_id).where(
                EvaluationQuestion.form_template_id == form_id
            )
            question_ids_result = await db.execute(question_ids_query)
            question_ids = question_ids_result.scalars().all()
            
            if question_ids:
                answers_check_query = select(EvaluationAnswer).where(
                    EvaluationAnswer.question_id.in_(question_ids)
                ).limit(1)
                answers_check_result = await db.execute(answers_check_query)
                has_answers = answers_check_result.first() is not None
                
                if has_answers:
                    # If there are answers referencing questions in this form,
                    # mark questions as inactive instead of deleting
                    await db.execute(
                        update(EvaluationQuestion)
                        .where(EvaluationQuestion.form_template_id == form_id)
                        .values(is_active=False)
                    )
                else:
                    # If no answers reference these questions, safe to delete
                    await db.execute(
                        delete(EvaluationQuestion).where(
                            EvaluationQuestion.form_template_id == form_id
                        )
                    )
            
            # Check if there are any open-ended answers using questions from this form
            open_ended_ids_query = select(EvaluationOpenEndedQuestion.open_ended_question_id).where(
                EvaluationOpenEndedQuestion.form_template_id == form_id
            )
            open_ended_ids_result = await db.execute(open_ended_ids_query)
            open_ended_ids = open_ended_ids_result.scalars().all()
            
            if open_ended_ids:
                open_ended_answers_check_query = select(EvaluationOpenEndedAnswer).where(
                    EvaluationOpenEndedAnswer.open_ended_question_id.in_(open_ended_ids)
                ).limit(1)
                open_ended_answers_check_result = await db.execute(open_ended_answers_check_query)
                has_open_ended_answers = open_ended_answers_check_result.first() is not None
                
                if has_open_ended_answers:
                    # If there are answers referencing open-ended questions in this form,
                    # mark open-ended questions as inactive instead of deleting
                    await db.execute(
                        update(EvaluationOpenEndedQuestion)
                        .where(EvaluationOpenEndedQuestion.form_template_id == form_id)
                        .values(is_active=False)
                    )
                else:
                    # If no answers reference these open-ended questions, safe to delete
                    await db.execute(
                        delete(EvaluationOpenEndedQuestion).where(
                            EvaluationOpenEndedQuestion.form_template_id == form_id
                        )
                    )
            
            # Delete all criteria (if no questions reference them)
            await db.execute(
                delete(EvaluationCriterion).where(
                    EvaluationCriterion.form_template_id == form_id
                )
            )
            
            # Delete form status history
            await db.execute(
                delete(EvaluationFormStatusHistory).where(
                    EvaluationFormStatusHistory.form_template_id == form_id
                )
            )
            
            # Delete form assignments
            await db.execute(
                delete(EvaluationFormAssignment).where(
                    EvaluationFormAssignment.form_template_id == form_id
                )
            )
            
            # Finally delete the form template itself
            result = await db.execute(
                delete(EvaluationFormTemplate).where(
                    EvaluationFormTemplate.form_template_id == form_id
                )
            )
            
            await db.commit()
            return result.rowcount > 0
        except Exception as e:
            await db.rollback()
            return False
    
    @staticmethod
    async def get_form_details(db: AsyncSession, form_template_id: int) -> Optional[dict]:
        """Get complete form details including criteria, questions, and open-ended questions"""
        # Get the form template
        form_template = await EvaluationFormRepository.get_by_id(db, form_template_id)
        if not form_template:
            return None
            
        # Get criteria with questions
        criteria_query = select(EvaluationCriterion).where(
            EvaluationCriterion.form_template_id == form_template_id
        ).order_by(EvaluationCriterion.criterion_id.desc())  # Get most recent first
        
        criteria_result = await db.execute(criteria_query)
        all_criteria = criteria_result.scalars().all()
        
        # Deduplicate criteria by name - keep only the most recent one
        unique_criteria_names = set()
        deduplicated_criteria = []
        
        for criterion in all_criteria:
            if criterion.name not in unique_criteria_names:
                unique_criteria_names.add(criterion.name)
                deduplicated_criteria.append(criterion)
        
        # Sort by order again after deduplication
        deduplicated_criteria.sort(key=lambda c: c.order)
        
        criteria_with_questions = []
        for criterion in deduplicated_criteria:
            # Get questions for this criterion
            questions_query = select(EvaluationQuestion).where(
                EvaluationQuestion.criterion_id == criterion.criterion_id
            ).order_by(EvaluationQuestion.order)
            
            questions_result = await db.execute(questions_query)
            questions = questions_result.scalars().all()
            
            # Format criterion with questions
            criterion_dict = {
                "id": criterion.criterion_id,
                "name": criterion.name,
                "description": criterion.description,
                "weight": float(criterion.weight),
                "order": criterion.order,
                "questions": [
                    {
                        "id": q.question_id,
                        "text": q.question_text,
                        "is_required": q.is_required
                    } for q in questions
                ]
            }
            criteria_with_questions.append(criterion_dict)
            
        # Get open-ended questions
        open_ended_query = select(EvaluationOpenEndedQuestion).where(
            EvaluationOpenEndedQuestion.form_template_id == form_template_id
        ).order_by(EvaluationOpenEndedQuestion.order)
        
        open_ended_result = await db.execute(open_ended_query)
        open_ended_questions = open_ended_result.scalars().all()
        
        # Format response
        response_data = {
            "form_template_id": form_template.form_template_id,
            "university_id": form_template.university_id,
            "name": form_template.name,
            "description": form_template.description,
            "instructions": form_template.instructions,
            "likert_scale_min": form_template.likert_scale_min,
            "likert_scale_max": form_template.likert_scale_max,
            "status": form_template.status,
            "criteria": criteria_with_questions,
            "open_ended_questions": [
                {
                    "id": q.open_ended_question_id,
                    "text": q.question_text,
                    "is_required": q.is_required,
                    "order": q.order
                } for q in open_ended_questions
            ]
        } 
        
            
        return response_data 