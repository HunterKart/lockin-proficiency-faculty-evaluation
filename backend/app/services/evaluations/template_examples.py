from __future__ import annotations

from dataclasses import dataclass

from app.models.evaluations import IntendedEvaluator, LikertScale, QuestionType
from app.schemas.evaluations.templates import (
    TemplateCriterionInput,
    TemplateImportPreviewData,
    TemplateQuestionInput,
)


@dataclass(slots=True)
class ExampleCriterion:
    id: int
    title: str
    description: str | None
    weight_pct: float
    order_index: int


@dataclass(slots=True)
class ExampleQuestion:
    id: int
    criterion_id: int | None
    type: QuestionType
    prompt: str
    placeholder: str | None
    is_required: bool
    order_index: int


@dataclass(slots=True)
class ExampleTemplate:
    name: str
    intended_evaluator: IntendedEvaluator
    likert_scale: LikertScale
    criteria: list[ExampleCriterion]
    questions: list[ExampleQuestion]


class TemplateExampleFactory:
    """Builds canonical example templates for downloads and previews."""

    def build_student_example(self) -> ExampleTemplate:
        criteria = [
            ExampleCriterion(
                id=1,
                title='Instruction Clarity',
                description='Clarity of objectives, expectations, and pacing.',
                weight_pct=40.0,
                order_index=0,
            ),
            ExampleCriterion(
                id=2,
                title='Engagement',
                description='How well the instructor keeps students engaged.',
                weight_pct=35.0,
                order_index=1,
            ),
            ExampleCriterion(
                id=3,
                title='Student Support',
                description='Availability for consultation and feedback.',
                weight_pct=25.0,
                order_index=2,
            ),
        ]
        questions = [
            ExampleQuestion(
                id=1,
                criterion_id=1,
                type=QuestionType.LIKERT,
                prompt='Explains the course objectives clearly.',
                placeholder=None,
                is_required=True,
                order_index=0,
            ),
            ExampleQuestion(
                id=2,
                criterion_id=1,
                type=QuestionType.LIKERT,
                prompt='Provides organized lesson plans or slides.',
                placeholder=None,
                is_required=True,
                order_index=1,
            ),
            ExampleQuestion(
                id=3,
                criterion_id=1,
                type=QuestionType.LIKERT,
                prompt='Connects lessons to real-world examples.',
                placeholder=None,
                is_required=True,
                order_index=2,
            ),
            ExampleQuestion(
                id=4,
                criterion_id=2,
                type=QuestionType.LIKERT,
                prompt='Encourages participation and discussion.',
                placeholder=None,
                is_required=True,
                order_index=3,
            ),
            ExampleQuestion(
                id=5,
                criterion_id=2,
                type=QuestionType.LIKERT,
                prompt='Uses activities that keep me focused during class.',
                placeholder=None,
                is_required=True,
                order_index=4,
            ),
            ExampleQuestion(
                id=6,
                criterion_id=2,
                type=QuestionType.LIKERT,
                prompt='Provides timely updates on class announcements.',
                placeholder=None,
                is_required=True,
                order_index=5,
            ),
            ExampleQuestion(
                id=7,
                criterion_id=3,
                type=QuestionType.LIKERT,
                prompt='Offers consultation or help outside class hours.',
                placeholder=None,
                is_required=True,
                order_index=6,
            ),
            ExampleQuestion(
                id=8,
                criterion_id=3,
                type=QuestionType.LIKERT,
                prompt='Gives constructive feedback on my progress.',
                placeholder=None,
                is_required=True,
                order_index=7,
            ),
            ExampleQuestion(
                id=9,
                criterion_id=3,
                type=QuestionType.LIKERT,
                prompt='Responds promptly to questions or concerns.',
                placeholder=None,
                is_required=True,
                order_index=8,
            ),
            ExampleQuestion(
                id=10,
                criterion_id=None,
                type=QuestionType.OPEN_ENDED,
                prompt='What teaching practices worked best for you?',
                placeholder='Share specific examples of strengths.',
                is_required=False,
                order_index=9,
            ),
            ExampleQuestion(
                id=11,
                criterion_id=None,
                type=QuestionType.OPEN_ENDED,
                prompt='How can this instructor improve future classes?',
                placeholder='Provide actionable suggestions.',
                is_required=False,
                order_index=10,
            ),
        ]
        return ExampleTemplate(
            name='Evaluation Template Example',
            intended_evaluator=IntendedEvaluator.STUDENT,
            likert_scale=LikertScale.FIVE_POINT,
            criteria=criteria,
            questions=questions,
        )

    def build_preview_data(self) -> TemplateImportPreviewData:
        example = self.build_student_example()
        return TemplateImportPreviewData(
            criteria=[
                TemplateCriterionInput(
                    id=criterion.id,
                    title=criterion.title,
                    description=criterion.description,
                    weight_pct=criterion.weight_pct,
                    order_index=criterion.order_index,
                )
                for criterion in example.criteria
            ],
            questions=[
                TemplateQuestionInput(
                    id=question.id,
                    criterion_id=question.criterion_id,
                    type=question.type.value,
                    prompt=question.prompt,
                    placeholder=question.placeholder,
                    is_required=question.is_required,
                    order_index=question.order_index,
                )
                for question in example.questions
            ],
            warnings=[],
            suggested_name=example.name,
        )
