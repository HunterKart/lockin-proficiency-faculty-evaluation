from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from typing import List
from datetime import datetime
from app.api.v1.deps import get_current_user, get_db
from app.db.repositories.student_enrollments import StudentEnrollmentRepository
from app.db.repositories.evaluation_submissions import EvaluationSubmissionRepository
from app.db.repositories.evaluation_forms import EvaluationFormRepository
from app.db.repositories.users import UserRepository
from app.core.security import verify_password, get_password_hash
from app.db.models.evaluation_form import EvaluationOpenEndedQuestion
from app.schemas.student import (
    FacultyToEvaluate,
    EvaluationSubmissionCreate,
    EvaluationSubmissionResponse,
    EvaluationFormResponse,
    EvaluationHistoryItem,
    SchoolTerm
)
from app.schemas.auth import ProfileUpdate, PasswordUpdate
from app.db.models.user import User
from sqlalchemy import select, and_

router = APIRouter()

@router.get("/faculty-to-evaluate", response_model=List[FacultyToEvaluate])
async def get_faculty_to_evaluate(
    school_term_id: int | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Get list of faculty members to evaluate"""
    # Get student's active subjects
    subjects = await StudentEnrollmentRepository.get_active_subjects(db, current_user.user_id)
    # If a specific term is selected, filter subjects by that term
    if school_term_id:
        subjects = [s for s in subjects if getattr(s, "school_term_id", None) == school_term_id]
    
    # Get evaluation status for each subject
    faculty_list = []
    for subject in subjects:
        submission = await EvaluationSubmissionRepository.get_by_student_and_offering(
            db, current_user.user_id, subject.subject_offering_id
        )
        
        # Format time fields correctly
        start_time_str = None
        end_time_str = None
        if subject.start_time:
            start_time_str = subject.start_time.strftime("%I:%M %p")
        if subject.end_time:
            end_time_str = subject.end_time.strftime("%I:%M %p")
            
        faculty_list.append({
            "faculty_user_id": subject.faculty_user_id,
            "name": f"{subject.faculty.last_name}, {subject.faculty.first_name}",
            "subject": subject.subject.name,
            "status": "completed" if submission and submission.status == "submitted" else "pending",
            "subject_offering_id": subject.subject_offering_id,
            "days": subject.days,
            "start_time": start_time_str,
            "end_time": end_time_str,
            "room": subject.room,
            "subject_code": subject.subject.subject_code
        })
    
    return faculty_list

@router.get("/evaluation-form/{subject_offering_id}", response_model=EvaluationFormResponse)
async def get_evaluation_form(
    subject_offering_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Get evaluation form for a subject offering"""
    # Verify subject offering exists and student is enrolled
    subject = await StudentEnrollmentRepository.get_subject_offering(
        db, current_user.user_id, subject_offering_id
    )
    if not subject:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Subject offering not found or you are not enrolled in this subject"
        )

    # Get active form template
    form = await EvaluationFormRepository.get_active_form_for_subject(
        db, subject_offering_id, current_user.university_id
    )
    if not form:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No active evaluation form found for this subject"
        )

    return form

@router.get("/evaluation-history", response_model=List[EvaluationHistoryItem])
async def get_evaluation_history(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Get evaluation history for a student"""
    history = await EvaluationSubmissionRepository.get_student_history(
        db, current_user.user_id
    )
    return history

@router.post("/submit-evaluation", response_model=EvaluationSubmissionResponse)
async def submit_evaluation(
    submission: EvaluationSubmissionCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Submit an evaluation"""
    # Validate timing - ensure both datetimes are naive
    current_time = datetime.now().replace(tzinfo=None)
    start_time = submission.evaluation_start_time.replace(tzinfo=None)
    
    if (current_time - start_time).total_seconds() < 10:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Evaluation must take at least 10 seconds"
        )
    
    # Get active form for this submission to check required fields
    form = await EvaluationFormRepository.get_active_form_for_subject(
        db, submission.subject_offering_id, current_user.university_id
    )
    if not form:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No active evaluation form found for this subject"
        )
    
    # Get all required open-ended question IDs
    query = select(EvaluationOpenEndedQuestion).where(
        EvaluationOpenEndedQuestion.form_template_id == form.form_template_id,
        EvaluationOpenEndedQuestion.is_active == True,
        EvaluationOpenEndedQuestion.is_required == True
    )
    result = await db.execute(query)
    required_questions = result.scalars().all()
    required_question_ids = {q.open_ended_question_id for q in required_questions}
    
    # Check if all required open-ended questions are answered
    submitted_question_ids = {a.question_id for a in submission.open_ended_answers if a.open_ended_answer.strip()}
    missing_required_questions = required_question_ids - submitted_question_ids
    
    if missing_required_questions:
        # Get the question text for the first missing question to display in the error
        query = select(EvaluationOpenEndedQuestion).where(
            EvaluationOpenEndedQuestion.open_ended_question_id.in_(missing_required_questions)
        )
        result = await db.execute(query)
        missing_question = result.scalars().first()
        
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Required question not answered: '{missing_question.question_text}'"
        )
    
    # Validate word count for open-ended answers
    for answer in submission.open_ended_answers:
        if answer.open_ended_answer.strip():  # Changed from answer_text to open_ended_answer
            word_count = len(answer.open_ended_answer.split())  # Changed from answer_text to open_ended_answer
            if word_count < 5 or word_count > 300:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Open-ended answers must be between 5 and 300 words"
                )
    
    # Create submission
    eval_submission = await EvaluationSubmissionRepository.create_submission(
        db,
        current_user.user_id,
        submission.subject_offering_id,
        submission.form_assignment_id,
        current_user.university_id
    )
    
    # Save answers
    await EvaluationSubmissionRepository.save_answers(
        db,
        eval_submission.submission_id,
        [{"question_id": a.question_id, "answer_value": a.answer_value} for a in submission.answers]
    )
    
    # Save open-ended answers and trigger sentiment analysis
    await EvaluationSubmissionRepository.save_open_ended_answers(
        db,
        eval_submission.submission_id,
        [{"question_id": a.question_id, "open_ended_answer": a.open_ended_answer} for a in submission.open_ended_answers]  # Changed from answer_text to open_ended_answer
    )
    
    # Update submission with end time and status - use naive datetime
    await EvaluationSubmissionRepository.update_submission(
        db,
        eval_submission.submission_id,
        evaluation_end_time=current_time,
        status="submitted"
    )
    
    # Increment response counts for faculty dashboards
    try:
        await EvaluationSubmissionRepository.increment_response_counts(db, eval_submission.submission_id)
    except Exception as e:
        # Log and continue; we don't want to fail student submission due to aggregation update
        pass
    
    # Process open-ended answers through AI models (real-time processing)
    try:
        from app.services.ai_processing import process_evaluation_ai_analysis
        ai_result = await process_evaluation_ai_analysis(db, eval_submission.submission_id)
    except Exception as e:
        # Log but don't fail the submission if AI processing fails
        pass
    
    return {"message": "Evaluation submitted successfully"}

@router.get("/terms", response_model=List[SchoolTerm])
async def get_active_terms(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Get active evaluation periods"""
    from app.db.models.school_term import SchoolTerm
    from app.db.models.evaluation_submission import EvaluationFormAssignment
    from sqlalchemy import select, and_, outerjoin
    from datetime import datetime

    # Join school_terms with evaluation_form_assignments to get assessment periods
    query = (
        select(SchoolTerm, EvaluationFormAssignment)
        .join(
            EvaluationFormAssignment,
            and_(
                SchoolTerm.school_term_id == EvaluationFormAssignment.school_term_id,
                EvaluationFormAssignment.status == "active"
            )
        )
        .where(
            and_(
                SchoolTerm.university_id == current_user.university_id,
                SchoolTerm.is_active == True
            )
        )
        .order_by(EvaluationFormAssignment.end_date_time.desc())  # Get the most recent assignments first
    )
    
    result = await db.execute(query)
    rows = result.all()
    
    # Format the response with assessment_period from form assignments
    terms = []
    for term, form_assignment in rows:
        terms.append({
            "school_term_id": term.school_term_id,
            "start_date": form_assignment.start_date_time,
            "end_date": form_assignment.end_date_time,
            "school_year": term.school_year,
            "semester": term.semester,
            "assessment_period": form_assignment.assessment_period
        })
    
    return terms

@router.get("/profile")
async def get_profile(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Get current user profile information"""
    return {
        "user_id": current_user.user_id,
        "username": current_user.username,
        "school_id": current_user.school_id,
        "email": current_user.email,
        "first_name": current_user.first_name,
        "last_name": current_user.last_name,
        "middle_name": current_user.middle_name,
        "email_verified": current_user.email_verified
    }

@router.put("/profile")
async def update_profile(
    profile_data: ProfileUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Update user profile information"""
    # Check if username already exists (if being updated)
    if profile_data.username and profile_data.username != current_user.username:
        existing_user = await UserRepository.get_by_username(db, profile_data.username)
        if existing_user:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Username already taken"
            )
        current_user.username = profile_data.username
    
    # Check if email already exists (if being updated)
    if profile_data.email and profile_data.email != current_user.email:
        existing_user = await UserRepository.get_by_email(db, profile_data.email)
        if existing_user:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Email already taken"
            )
        current_user.email = profile_data.email
        current_user.email_verified = False  # Reset verification status
    
    # Save changes
    await db.commit()
    await db.refresh(current_user)
    
    return {
        "message": "Profile updated successfully",
        "username": current_user.username,
        "email": current_user.email,
        "email_verified": current_user.email_verified
    }

@router.put("/password")
async def update_password(
    password_data: PasswordUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Update user password"""
    # Verify current password
    if not verify_password(password_data.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect"
        )
    
    # Update password
    current_user.password_hash = get_password_hash(password_data.new_password)
    
    # Save changes
    await db.commit()
    
    return {"message": "Password updated successfully"} 