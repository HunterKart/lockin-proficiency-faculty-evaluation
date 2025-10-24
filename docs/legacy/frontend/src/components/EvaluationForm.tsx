import React, { useState, useEffect } from 'react';
import type { FacultyToEvaluate, EvaluationForm as EvaluationFormType, EvaluationAnswer as EvaluationAnswerType } from '../services/student';
import { getEvaluationForm, submitEvaluation } from '../services/student';
import '../styles/EvaluationForm.css';

interface Question {
    id: number;
    text: string;
    criterion: string;
    criterion_weight: number;
    is_required?: boolean;
}

interface OpenEndedQuestion {
    id: number;
    text: string;
    is_required: boolean;
}

interface CriterionGroup {
    name: string;
    weight: number;
    questions: Question[];
}

interface EvaluationFormProps {
    faculty: FacultyToEvaluate;
    onClose: () => void;
    onSubmit: () => void;
}

const EvaluationForm: React.FC<EvaluationFormProps> = ({ faculty, onClose, onSubmit }) => {
    const [questions, setQuestions] = useState<Question[]>([]);
    const [criteriaGroups, setCriteriaGroups] = useState<CriterionGroup[]>([]);
    const [openEndedQuestions, setOpenEndedQuestions] = useState<OpenEndedQuestion[]>([]);
    const [answers, setAnswers] = useState<{ [key: number]: number }>({});
    const [openEndedAnswers, setOpenEndedAnswers] = useState<{ [key: number]: string }>({});
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [startTime] = useState<number>(Date.now());
    const [wordCounts, setWordCounts] = useState<{ [key: number]: number }>({});
    const [formTemplate, setFormTemplate] = useState<EvaluationFormType | null>(null);
    const [timeLeft, setTimeLeft] = useState<number>(10);

    useEffect(() => {
        loadForm();
    }, []);

    useEffect(() => {
        const timer = setInterval(() => {
            const elapsed = Math.floor((Date.now() - startTime) / 1000);
            const remaining = Math.max(0, 10 - elapsed);
            setTimeLeft(remaining);
        }, 1000);

        return () => clearInterval(timer);
    }, [startTime]);

    // Group questions by criteria
    useEffect(() => {
        if (questions.length > 0) {
            const groupedByCriteria: { [key: string]: Question[] } = {};
            const weights: { [key: string]: number } = {};
            
            questions.forEach(question => {
                if (!groupedByCriteria[question.criterion]) {
                    groupedByCriteria[question.criterion] = [];
                    weights[question.criterion] = question.criterion_weight;
                }
                groupedByCriteria[question.criterion].push(question);
            });
            
            const groups: CriterionGroup[] = Object.keys(groupedByCriteria).map(criterionName => ({
                name: criterionName,
                weight: weights[criterionName],
                questions: groupedByCriteria[criterionName]
            }));
            
            setCriteriaGroups(groups);
        }
    }, [questions]);

    const loadForm = async () => {
        try {
            setLoading(true);
            const form = await getEvaluationForm(faculty.subject_offering_id);
            setFormTemplate(form);
            setQuestions(form.questions);
            // Ensure open-ended questions have is_required property
            const openEndedQuestionsWithRequired = form.open_ended_questions.map(q => ({
                id: q.id,
                text: q.text,
                is_required: Boolean(q.is_required)
            }));
            setOpenEndedQuestions(openEndedQuestionsWithRequired);
            setError('');
        } catch (err: any) {
            // Check if this is a 404 error (no active form)
            if (err.response && err.response.status === 404) {
                setError('No active evaluation form is currently assigned. Please try again later or contact an administrator.');
            } else {
                setError('Failed to load form. Please try again later.');
            }
            console.error('Error loading form:', err);
        } finally {
            setLoading(false);
        }
    };

    const handleRatingChange = (questionId: number, value: number) => {
        setAnswers(prev => ({ ...prev, [questionId]: value }));
    };

    const handleOpenEndedChange = (questionId: number, value: string) => {
        setOpenEndedAnswers(prev => ({ ...prev, [questionId]: value }));
        const words = value.trim().split(/\s+/).filter(word => word.length > 0);
        setWordCounts(prev => ({ ...prev, [questionId]: words.length }));
    };

    const validateForm = () => {
        // Check if all required rating questions are answered
        const requiredQuestions = questions.filter(q => q.is_required);
        const missingRequiredQuestions = requiredQuestions.filter(q => answers[q.id] === undefined);
        
        if (missingRequiredQuestions.length > 0) {
            return `Please answer the required rating question: "${missingRequiredQuestions[0].text}"`;
        }

        // Check required open-ended questions are answered
        for (const question of openEndedQuestions) {
            if (question.is_required) {
                const answer = openEndedAnswers[question.id];
                if (!answer || !answer.trim()) {
                    return `Please answer the required question: "${question.text}"`;
                }
            }
        }

        // Check word count for all open-ended questions that have content
        for (const question of openEndedQuestions) {
            const answer = openEndedAnswers[question.id];
            if (answer && answer.trim()) {
                const wordCount = wordCounts[question.id] || 0;
                if (wordCount < 5) {
                    return `Please provide at least 5 words for the question: "${question.text}"`;
                }
                if (wordCount > 300) {
                    return `Please keep your answer under 300 words for the question: "${question.text}"`;
                }
            }
        }
        
        return null;
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        
        if (timeLeft > 0) {
            setError(`Please take at least 10 seconds to complete the evaluation. ${timeLeft} seconds remaining.`);
            return;
        }

        const validationError = validateForm();
        if (validationError) {
            setError(validationError);
            return;
        }

        try {
            setSubmitting(true);
            // Create a timezone-naive datetime by removing the timezone offset
            const startDateTime = new Date(startTime);
            const naiveStartTime = new Date(
                startDateTime.getFullYear(),
                startDateTime.getMonth(),
                startDateTime.getDate(),
                startDateTime.getHours(),
                startDateTime.getMinutes(),
                startDateTime.getSeconds()
            );

            await submitEvaluation({
                subject_offering_id: faculty.subject_offering_id,
                form_assignment_id: formTemplate!.form_assignment_id,
                evaluation_start_time: naiveStartTime,
                answers: Object.entries(answers).map(([questionId, value]) => {
                    const qId = parseInt(questionId);
                    const question = questions.find(q => q.id === qId);
                    return {
                        question_id: qId,
                        question_text: question?.text || "",
                        answer_value: value,
                        criterion: question?.criterion || "",
                        criterion_weight: question?.criterion_weight || 0
                    } as EvaluationAnswerType;
                }),
                open_ended_answers: Object.entries(openEndedAnswers)
                    .filter(([_, text]) => text.trim())
                    .map(([questionId, text]) => {
                        const qId = parseInt(questionId);
                        const question = openEndedQuestions.find(q => q.id === qId);
                        return {
                            question_id: qId,
                            question_text: question?.text || "",
                            open_ended_answer: text
                        };
                    })
            });
            onSubmit();
            onClose();
        } catch (err: any) {
            // Improved error handling for API responses
            if (err.response && err.response.data && err.response.data.detail) {
                setError(err.response.data.detail);
            } else {
                setError('Failed to submit evaluation. Please try again.');
            }
            console.error('Error submitting evaluation:', err);
        } finally {
            setSubmitting(false);
        }
    };

    if (loading) {
        return (
            <div className="evaluation-loading">
                <div className="spinner"></div>
            </div>
        );
    }

    return (
        <div className="evaluation-modal-overlay">
            <div className="evaluation-form-container">
                {/* Header */}
                <div className="evaluation-form-header">
                    <div>
                        <h2 className="evaluation-form-title">Evaluate {faculty.name}</h2>
                        <p className="evaluation-form-subtitle">{faculty.subject}</p>
                    </div>
                    <button
                        onClick={onClose}
                        className="close-button"
                        aria-label="Close"
                    >
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>

                {/* Timer Banner */}
                {timeLeft > 0 && (
                    <div className="timer-banner">
                        Please take time to provide thoughtful responses. Time remaining: {timeLeft} seconds
                    </div>
                )}

                {error && (
                    <div className="error-banner" role="alert">
                        {error}
                    </div>
                )}

                {/* Form Content */}
                <form onSubmit={handleSubmit} className="evaluation-form">
                    <div className="required-info-banner">
                        <span className="required-info-text">Fields marked with <span className="required-marker">*</span> are required.</span>
                    </div>
                    <div className="evaluation-form-content">
                        {/* Rating Questions Section */}
                        <div className="evaluation-section">
                            <h3 className="section-title">Rating Questions</h3>
                            
                            {criteriaGroups.map(criterionGroup => (
                                <div key={criterionGroup.name} className="criterion-group">
                                    <h4 className="criterion-title">
                                        {criterionGroup.name}
                                        <span className="criterion-weight">Weight: {criterionGroup.weight}%</span>
                                    </h4>
                                    <div className="rating-questions">
                                        {criterionGroup.questions.map(question => (
                                            <div key={question.id} className="rating-question">
                                                <p className={`question-text ${question.is_required ? 'required-question' : ''}`}>
                                                    {question.text}
                                                    {question.is_required && <span className="required-marker">*</span>}
                                                </p>
                                                <div className="rating-scale">
                                                    <span className="scale-label">Poor</span>
                                                    <div className="rating-options">
                                                        {formTemplate && Array.from(
                                                            { length: formTemplate.likert_scale_max - formTemplate.likert_scale_min + 1 },
                                                            (_, i) => i + formTemplate.likert_scale_min
                                                        ).map(value => (
                                                            <label key={value} className="rating-option">
                                                                <input
                                                                    type="radio"
                                                                    name={`question_${question.id}`}
                                                                    value={value}
                                                                    checked={answers[question.id] === value}
                                                                    onChange={() => handleRatingChange(question.id, value)}
                                                                />
                                                                <span className="rating-value">{value}</span>
                                                            </label>
                                                        ))}
                                                    </div>
                                                    <span className="scale-label">Excellent</span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ))}
                        </div>

                        {/* Open-ended Questions Section */}
                        {openEndedQuestions.length > 0 && (
                            <div className="evaluation-section">
                                <h3 className="section-title">Additional Feedback</h3>
                                <div className="open-ended-questions">
                                    {openEndedQuestions.map(question => (
                                        <div key={question.id} className="open-ended-question">
                                            <label className="question-text">
                                                {question.text}
                                                {question.is_required && <span className="required-marker">*</span>}
                                            </label>
                                            <textarea
                                                value={openEndedAnswers[question.id] || ''}
                                                onChange={(e) => handleOpenEndedChange(question.id, e.target.value)}
                                                className={`open-ended-textarea ${question.is_required ? 'required' : ''}`}
                                                placeholder={question.is_required ? "This field is required (5-300 words)" : "Your response (5-300 words if provided)"}
                                            />
                                            {openEndedAnswers[question.id]?.trim() && (
                                                <div className="word-count">
                                                    Words: {wordCounts[question.id] || 0} / 300
                                                    {(wordCounts[question.id] || 0) < 5 && (
                                                        <span className="word-count-error">
                                                            (Minimum 5 words required)
                                                        </span>
                                                    )}
                                                    {(wordCounts[question.id] || 0) > 300 && (
                                                        <span className="word-count-error">
                                                            (Maximum 300 words allowed)
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Submit Buttons */}
                    <div className="evaluation-form-actions">
                        <button
                            type="button"
                            onClick={onClose}
                            className="cancel-button"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={submitting || timeLeft > 0}
                            className={`submit-button ${(submitting || timeLeft > 0) ? 'disabled' : ''}`}
                        >
                            {submitting ? 'Submitting...' : 'Submit Evaluation'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default EvaluationForm;