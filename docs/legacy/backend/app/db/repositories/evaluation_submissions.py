from typing import Optional, List, Dict, Any
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from sqlalchemy.orm import joinedload, selectinload
from app.db.models.evaluation_submission import EvaluationSubmission, EvaluationAnswer, EvaluationOpenEndedAnswer, EvaluationFormAssignment
from app.db.models.evaluation_form import EvaluationQuestion, EvaluationOpenEndedQuestion, EvaluationCriterion
from app.db.models.enrollment import SubjectOffering
from app.db.models.school_term import SchoolTerm
from app.db.models.evaluation_submission import EvaluationResponseCount
from app.schemas.student import EvaluationHistoryItem, EvaluationAnswer as EvaluationAnswerSchema, OpenEndedAnswer

class EvaluationSubmissionRepository:
    @staticmethod
    async def get_by_student_and_offering(
        db: AsyncSession, 
        student_id: int, 
        offering_id: int
    ) -> Optional[EvaluationSubmission]:
        """Get a student's evaluation submission for a specific subject offering"""
        query = select(EvaluationSubmission).where(
            EvaluationSubmission.student_user_id == student_id,
            EvaluationSubmission.subject_offering_id == offering_id
        )
        result = await db.execute(query)
        return result.scalars().first()

    @staticmethod
    async def create_submission(
        db: AsyncSession,
        student_id: int,
        offering_id: int,
        form_assignment_id: int,
        university_id: int
    ) -> EvaluationSubmission:
        """Create a new evaluation submission"""
        submission = EvaluationSubmission(
            student_user_id=student_id,
            subject_offering_id=offering_id,
            form_assignment_id=form_assignment_id,
            university_id=university_id,
            evaluation_start_time=func.now(),
            status='pending'
        )
        db.add(submission)
        await db.commit()
        await db.refresh(submission)
        return submission

    @staticmethod
    async def update_submission(
        db: AsyncSession,
        submission_id: int,
        evaluation_end_time: Optional[str] = None,
        status: Optional[str] = None
    ) -> None:
        """Update a submission's end time and/or status"""
        query = select(EvaluationSubmission).where(
            EvaluationSubmission.submission_id == submission_id
        )
        result = await db.execute(query)
        submission = result.scalars().first()
        
        if submission:
            if evaluation_end_time is not None:
                submission.evaluation_end_time = evaluation_end_time
            if status is not None:
                submission.status = status
            await db.commit()

    @staticmethod
    async def get_student_history(
        db: AsyncSession,
        student_id: int
    ) -> List[EvaluationHistoryItem]:
        """Get evaluation history for a student"""
        query = (
            select(EvaluationSubmission)
            .options(
                joinedload(EvaluationSubmission.subject_offering).joinedload(SubjectOffering.faculty),
                joinedload(EvaluationSubmission.subject_offering).joinedload(SubjectOffering.subject),
                joinedload(EvaluationSubmission.subject_offering).joinedload(SubjectOffering.school_term),
                joinedload(EvaluationSubmission.form_assignment).joinedload(EvaluationFormAssignment.school_term),
                selectinload(EvaluationSubmission.answers).joinedload(EvaluationAnswer.question).joinedload(EvaluationQuestion.criterion),
                selectinload(EvaluationSubmission.open_ended_answers).joinedload(EvaluationOpenEndedAnswer.question)
            )
            .where(EvaluationSubmission.student_user_id == student_id)
            .order_by(EvaluationSubmission.created_at.desc())
        )

        result = await db.execute(query)
        submissions = result.unique().scalars().all()

        history_items = []
        for submission in submissions:
            # Convert answers to Pydantic models
            answers = [
                EvaluationAnswerSchema(
                    question_id=answer.question_id,
                    question_text=answer.question.question_text,
                    answer_value=answer.answer_value,
                    criterion=answer.question.criterion.name,
                    criterion_weight=float(answer.question.criterion.weight)
                )
                for answer in submission.answers
            ]
            
            # Convert open ended answers to Pydantic models
            open_ended_answers = [
                OpenEndedAnswer(
                    question_id=answer.open_ended_question_id,
                    question_text=answer.question.question_text,
                    open_ended_answer=answer.open_ended_answer
                )
                for answer in submission.open_ended_answers
            ]

            history_item = EvaluationHistoryItem(
                id=submission.submission_id,
                teacher_name=f"{submission.subject_offering.faculty.last_name}, {submission.subject_offering.faculty.first_name}",
                subject=submission.subject_offering.subject.name,
                school_year=submission.form_assignment.school_term.school_year,
                semester=submission.form_assignment.school_term.semester,
                assessment_period=submission.form_assignment.assessment_period,
                submitted_at=submission.evaluation_end_time if submission.status == 'submitted' else None,
                answers=answers,
                open_ended_answers=open_ended_answers
            )
            history_items.append(history_item)

        return history_items

    @staticmethod
    async def increment_response_counts(db: AsyncSession, submission_id: int) -> None:
        """Increment evaluation_response_counts for the submitted evaluation.
        Joins submission to SubjectOffering and SchoolTerm and uses the form_assignment's assessment_period.
        """
        # Load submission with needed joins
        query = (
            select(EvaluationSubmission, SubjectOffering, SchoolTerm, EvaluationFormAssignment)
            .join(SubjectOffering, EvaluationSubmission.subject_offering_id == SubjectOffering.subject_offering_id)
            .join(SchoolTerm, SubjectOffering.school_term_id == SchoolTerm.school_term_id)
            .join(EvaluationFormAssignment, EvaluationSubmission.form_assignment_id == EvaluationFormAssignment.form_assignment_id)
            .where(EvaluationSubmission.submission_id == submission_id)
        )
        result = await db.execute(query)
        row = result.first()
        if not row:
            return
        submission, offering, term, form_assignment = row

        # Compose keys
        faculty_user_id = offering.faculty_user_id
        subject_id = offering.subject_id
        university_id = submission.university_id
        school_year = term.school_year
        semester = term.semester
        assessment_period = form_assignment.assessment_period

        # Check if a row exists
        check_q = select(EvaluationResponseCount).where(
            EvaluationResponseCount.faculty_user_id == faculty_user_id,
            EvaluationResponseCount.subject_id == subject_id,
            EvaluationResponseCount.university_id == university_id,
            EvaluationResponseCount.school_year == school_year,
            EvaluationResponseCount.semester == semester,
            EvaluationResponseCount.assessment_period == assessment_period,
        )
        check_res = await db.execute(check_q)
        existing = check_res.scalars().first()
        if existing:
            existing.total_responses = (existing.total_responses or 0) + 1
        else:
            new_row = EvaluationResponseCount(
                faculty_user_id=faculty_user_id,
                subject_id=subject_id,
                subject_offering_id=offering.subject_offering_id,
                university_id=university_id,
                school_year=school_year,
                semester=semester,
                assessment_period=assessment_period,
                total_responses=1,
            )
            db.add(new_row)
        await db.commit()

    @staticmethod
    async def add_answer(
        db: AsyncSession,
        submission_id: int,
        question_id: int,
        answer_value: int
    ) -> None:
        """Add a single evaluation answer"""
        db_answer = EvaluationAnswer(
            submission_id=submission_id,
            question_id=question_id,
            answer_value=answer_value
        )
        db.add(db_answer)
        await db.commit()

    @staticmethod
    async def add_open_ended_answer(
        db: AsyncSession,
        submission_id: int,
        question_id: int,
        open_ended_answer: str
    ) -> None:
        """Add a single open-ended answer"""
        if open_ended_answer.strip():  # Only save non-empty answers
            db_answer = EvaluationOpenEndedAnswer(
                submission_id=submission_id,
                open_ended_question_id=question_id,
                open_ended_answer=open_ended_answer
            )
            db.add(db_answer)
            await db.commit()

    @staticmethod
    async def save_answers(
        db: AsyncSession,
        submission_id: int,
        answers: List[dict]
    ) -> None:
        """Save evaluation answers"""
        for answer in answers:
            db_answer = EvaluationAnswer(
                submission_id=submission_id,
                question_id=answer['question_id'],
                answer_value=answer['answer_value']
            )
            db.add(db_answer)
        await db.commit()

    @staticmethod
    async def save_open_ended_answers(
        db: AsyncSession,
        submission_id: int,
        answers: List[Dict[str, Any]]
    ) -> None:
        """Save open-ended answers for an evaluation submission."""
        from app.services.sentiment import analyze_and_store_sentiment
        
        for answer in answers:
            if answer['open_ended_answer'].strip():  # Only save non-empty answers
                # First save the open ended answer
                db_answer = EvaluationOpenEndedAnswer(
                    submission_id=submission_id,
                    open_ended_question_id=answer['question_id'],
                    open_ended_answer=answer['open_ended_answer']
                )
                db.add(db_answer)
                await db.commit()
                await db.refresh(db_answer)
                
                # Now pass the open_ended_answer_id to sentiment analysis
                await analyze_and_store_sentiment(
                    db, 
                    db_answer.open_ended_answer_id,
                    answer['open_ended_answer']
                ) 