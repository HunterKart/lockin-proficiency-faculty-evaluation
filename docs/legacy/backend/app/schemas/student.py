from pydantic import BaseModel, Field
from typing import List, Optional
from datetime import datetime

class FacultyToEvaluate(BaseModel):
    faculty_user_id: int
    name: str
    subject: str
    status: str = Field(..., description="pending or completed")
    subject_offering_id: int
    days: Optional[str] = None
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    room: Optional[str] = None
    subject_code: Optional[str] = None

    class Config:
        from_attributes = True

class EvaluationAnswer(BaseModel):
    question_id: int
    question_text: str
    answer_value: int
    criterion: str = ""
    criterion_weight: float = 0.0

class OpenEndedAnswer(BaseModel):
    question_id: int
    question_text: str
    open_ended_answer: str

class EvaluationSubmissionCreate(BaseModel):
    subject_offering_id: int
    form_assignment_id: int
    evaluation_start_time: datetime
    answers: List[EvaluationAnswer]
    open_ended_answers: List[OpenEndedAnswer]

class EvaluationSubmissionResponse(BaseModel):
    message: str

class Question(BaseModel):
    id: int
    text: str
    criterion: str
    criterion_weight: float
    is_required: bool = False

class OpenEndedQuestion(BaseModel):
    id: int
    text: str
    is_required: bool = False

class EvaluationFormResponse(BaseModel):
    form_assignment_id: int
    form_template_id: int
    name: str
    likert_scale_min: int
    likert_scale_max: int
    questions: List[Question]
    open_ended_questions: List[OpenEndedQuestion]

    class Config:
        from_attributes = True

class EvaluationHistoryItem(BaseModel):
    id: int
    teacher_name: str
    subject: str
    school_year: str
    semester: str
    assessment_period: str
    submitted_at: Optional[datetime] = None
    answers: List[EvaluationAnswer]
    open_ended_answers: List[OpenEndedAnswer]

    class Config:
        from_attributes = True

class SchoolTerm(BaseModel):
    school_term_id: int
    start_date: datetime
    end_date: datetime
    school_year: str
    semester: str
    assessment_period: str

    class Config:
        from_attributes = True 