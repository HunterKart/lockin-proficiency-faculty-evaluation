import React, { useState, useEffect } from 'react';
import { getEvaluationHistory, getActiveTerms, type EvaluationHistoryItem, type Term } from '../services/student';
import { getCurrentUser } from '../services/auth';
import EvaluationDetailsModal from '../components/EvaluationDetailsModal';
import '../styles/EvaluationHistory.css';

const EvaluationHistory: React.FC = () => {
    const [evaluations, setEvaluations] = useState<EvaluationHistoryItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [selectedEvaluation, setSelectedEvaluation] = useState<EvaluationHistoryItem | null>(null);
    const [filters, setFilters] = useState({
        teacher: '',
        subject: ''
    });
    const [terms, setTerms] = useState<Term[]>([]);
    const [selectedTerm, setSelectedTerm] = useState<Term | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const user = getCurrentUser();

    useEffect(() => {
        loadTerms();
    }, []);

    useEffect(() => {
        if (selectedTerm) {
            loadEvaluationHistory();
        }
    }, [selectedTerm]);

    const loadTerms = async () => {
        try {
            const list = await getActiveTerms();
            setTerms(list || []);
            if (list && list.length > 0) {
                // Set the first (latest) term as default
                setSelectedTerm(list[0]);
            }
        } catch (err) {
            console.error('Error loading terms:', err);
            setError('Failed to load terms. Please try again later.');
        }
    };

    const loadEvaluationHistory = async () => {
        try {
            setLoading(true);
            const data = await getEvaluationHistory();
            setEvaluations(data);
            setError('');
        } catch (err) {
            setError('Failed to load evaluation history. Please try again later.');
            console.error('Error loading evaluation history:', err);
        } finally {
            setLoading(false);
        }
    };

    const filteredEvaluations = evaluations.filter(evaluation => {
        // Filter by selected term (if a term is selected)
        const matchesTerm = !selectedTerm || (
            evaluation.school_year === selectedTerm.school_year &&
            evaluation.semester === selectedTerm.semester &&
            evaluation.assessment_period === selectedTerm.assessment_period
        );

        // Filter by search query
        const matchesSearch = searchQuery === '' || 
            evaluation.teacher_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
            evaluation.subject.toLowerCase().includes(searchQuery.toLowerCase()) ||
            evaluation.school_year.toLowerCase().includes(searchQuery.toLowerCase()) ||
            evaluation.semester.toLowerCase().includes(searchQuery.toLowerCase()) ||
            evaluation.assessment_period.toLowerCase().includes(searchQuery.toLowerCase());

        const matchesFilters = (
            (filters.teacher === '' || evaluation.teacher_name === filters.teacher) &&
            (filters.subject === '' || evaluation.subject === filters.subject)
        );

        return matchesTerm && matchesSearch && matchesFilters;
    });

    // Filter evaluations by term first, then get unique values
    const termFilteredEvaluations = selectedTerm ? 
        evaluations.filter(evaluation => (
            evaluation.school_year === selectedTerm.school_year &&
            evaluation.semester === selectedTerm.semester &&
            evaluation.assessment_period === selectedTerm.assessment_period
        )) : 
        evaluations;

    const uniqueValues = {
        teachers: [...new Set(termFilteredEvaluations.map(evaluation => evaluation.teacher_name))],
        subjects: [...new Set(termFilteredEvaluations.map(evaluation => evaluation.subject))]
    };

    if (loading) {
        return (
            <div className="loading-spinner">
                <div className="spinner"></div>
            </div>
        );
    }

    if (error) {
        return (
            <div className="error-message" role="alert">
                <p>{error}</p>
            </div>
        );
    }

    return (
        <div className="history-container">
            <div className="history-header">
                <h1 className="history-title">Evaluation History</h1>
            </div>

            {/* Filters */}
            <div className="filters-container">
                <select
                    value={selectedTerm ? `${selectedTerm.school_year}-${selectedTerm.semester}-${selectedTerm.assessment_period}` : ''}
                    onChange={(e) => {
                        const selectedValue = e.target.value;
                        const term = terms.find(t => 
                            `${t.school_year}-${t.semester}-${t.assessment_period}` === selectedValue
                        );
                        setSelectedTerm(term || null);
                    }}
                    className="filter-select term-filter"
                >
                    <option value="">All Terms</option>
                    {terms.map((term) => (
                        <option 
                            key={`${term.school_year}-${term.semester}-${term.assessment_period}`} 
                            value={`${term.school_year}-${term.semester}-${term.assessment_period}`}
                        >
                            {term.school_year} • {term.semester} • {term.assessment_period}
                        </option>
                    ))}
                </select>

                <select
                    value={filters.teacher}
                    onChange={(e) => setFilters(prev => ({ ...prev, teacher: e.target.value }))}
                    className="filter-select"
                >
                    <option value="">All Teachers</option>
                    {uniqueValues.teachers.map(teacher => (
                        <option key={teacher} value={teacher}>{teacher}</option>
                    ))}
                </select>

                <div className="subject-search-group">
                    <select
                        value={filters.subject}
                        onChange={(e) => setFilters(prev => ({ ...prev, subject: e.target.value }))}
                        className="filter-select"
                    >
                        <option value="">All Subjects</option>
                        {uniqueValues.subjects.map(subject => (
                            <option key={subject} value={subject}>{subject}</option>
                        ))}
                    </select>
                    
                    <input
                        type="text"
                        placeholder="Search evaluations..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="search-input-inline"
                    />
                </div>
            </div>

            {/* Evaluation List */}
            <div className="evaluation-table-container">
                        <table className="evaluation-table">
                            <thead>
                                <tr>
                                    <th>School Year</th>
                                    <th>Semester</th>
                                    <th>Assessment Period</th>
                                    <th>Subject</th>
                                    <th>Teacher</th>
                                    <th>Date Submitted</th>
                                    <th>Details</th>
                                </tr>
                            </thead>
                    <tbody>
                        {filteredEvaluations.map((evaluation) => (
                            <tr key={evaluation.id}>
                                <td>{evaluation.school_year}</td>
                                <td>{evaluation.semester}</td>
                                <td>{evaluation.assessment_period}</td>
                                <td>{evaluation.subject}</td>
                                <td>{evaluation.teacher_name}</td>
                                <td>{new Date(evaluation.submitted_at).toLocaleDateString()}</td>
                                <td>
                                    <button
                                        onClick={() => setSelectedEvaluation(evaluation)}
                                        className="view-details-button"
                                    >
                                        View
                                    </button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {filteredEvaluations.length === 0 && (
                <div className="no-evaluations">
                    No evaluations found matching your criteria.
                </div>
            )}

            {/* Evaluation Details Modal */}
            {selectedEvaluation && (
                <EvaluationDetailsModal
                    evaluation={selectedEvaluation}
                    onClose={() => setSelectedEvaluation(null)}
                />
            )}
        </div>
    );
};

export default EvaluationHistory; 