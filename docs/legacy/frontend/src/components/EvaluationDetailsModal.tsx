import React, { useEffect, useState } from 'react';
import type { EvaluationHistoryItem, EvaluationAnswer } from '../services/student';
import '../styles/EvaluationHistory.css';

interface EvaluationDetailsModalProps {
    evaluation: EvaluationHistoryItem;
    onClose: () => void;
}

interface CriterionGroup {
    name: string;
    weight: number;
    questions: Array<{
        question_id: number;
        question_text: string;
        answer_value: number;
    }>;
}

const EvaluationDetailsModal: React.FC<EvaluationDetailsModalProps> = ({ evaluation, onClose }) => {
    const [criteriaGroups, setCriteriaGroups] = useState<CriterionGroup[]>([]);

    useEffect(() => {
        // Group answers by criteria
        const groupedByCriteria: Record<string, CriterionGroup> = {};
        
        evaluation.answers.forEach((answer: EvaluationAnswer) => {
            // Default to 'Uncategorized' if criterion is undefined
            const criterionName = answer.criterion || 'Uncategorized';
            
            if (!groupedByCriteria[criterionName]) {
                groupedByCriteria[criterionName] = {
                    name: criterionName,
                    weight: answer.criterion_weight || 0,
                    questions: []
                };
            }
            
            groupedByCriteria[criterionName].questions.push({
                question_id: answer.question_id,
                question_text: answer.question_text || `Question ${answer.question_id}`,
                answer_value: answer.answer_value
            });
        });
        
        setCriteriaGroups(Object.values(groupedByCriteria));
    }, [evaluation]);

    return (
        <div className="modal-overlay">
            <div className="modal-container">
                {/* Header */}
                <div className="modal-header">
                    <div>
                        <h2 className="modal-title">{evaluation.teacher_name}</h2>
                        <p className="modal-subtitle">{evaluation.subject}</p>
                    </div>
                    <button
                        onClick={onClose}
                        className="close-button"
                    >
                        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>

                {/* Content */}
                <div className="modal-content">
                    {/* Metadata */}
                    <div className="metadata-grid">
                        <div className="metadata-card">
                            <p className="metadata-label">School Year</p>
                            <p className="metadata-value">{evaluation.school_year}</p>
                        </div>
                        <div className="metadata-card">
                            <p className="metadata-label">Semester</p>
                            <p className="metadata-value">{evaluation.semester}</p>
                        </div>
                        <div className="metadata-card">
                            <p className="metadata-label">Assessment Period</p>
                            <p className="metadata-value">{evaluation.assessment_period}</p>
                        </div>
                    </div>

                    {/* Numerical Ratings */}
                    <h3 className="section-title">Numerical Ratings</h3>
                    
                    {criteriaGroups.map(criterionGroup => (
                        <div key={criterionGroup.name} className="criterion-group">
                            <div className="criterion-title">
                                {criterionGroup.name}
                                <span className="criterion-weight">Weight: {criterionGroup.weight}%</span>
                            </div>
                            
                            {criterionGroup.questions.map(question => (
                                <div key={question.question_id} className="answer-card">
                                    <div className="question-header">
                                        <p className="question-label">{question.question_text}</p>
                                        <span className="rating-value">{question.answer_value}</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    ))}

                    {/* Open-ended Answers */}
                    {evaluation.open_ended_answers.length > 0 && (
                        <div>
                            <h3 className="section-title">Open-ended Responses</h3>
                            <div>
                                {evaluation.open_ended_answers.map((answer) => (
                                    <div key={answer.question_id} className="answer-card">
                                        <p className="question-label">{answer.question_text || `Open-ended Question ${answer.question_id}`}</p>
                                        <p className="answer-text">{answer.open_ended_answer}</p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="modal-footer">
                    <button
                        onClick={onClose}
                        className="close-modal-button"
                    >
                        Close
                    </button>
                </div>
            </div>
        </div>
    );
};

export default EvaluationDetailsModal; 