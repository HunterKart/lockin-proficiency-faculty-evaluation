import React, { useState, useEffect } from 'react';
import { getFacultyToEvaluate, getActiveTerms } from '../services/student';
import type { FacultyToEvaluate, Term } from '../services/student';
import EvaluationForm from '../components/EvaluationForm';
import '../styles/Dashboard.css';
import '../styles/EvaluationHistory.css';

interface StudentDashboardProps {
    username: string;
}

const StudentDashboard: React.FC<StudentDashboardProps> = ({ username }: StudentDashboardProps) => {
    const [facultyList, setFacultyList] = useState<FacultyToEvaluate[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [selectedFaculty, setSelectedFaculty] = useState<FacultyToEvaluate | null>(null);
    const [statusFilter, setStatusFilter] = useState('pending'); // Default to pending
    const [subjectFilter, setSubjectFilter] = useState('');
    const [facultyFilter, setFacultyFilter] = useState('');
    const [terms, setTerms] = useState<Term[]>([]);
    const [selectedTermIndex, setSelectedTermIndex] = useState<number>(0);
    const [currentTerm, setCurrentTerm] = useState<Term | null>(null);
    const [viewMode, setViewMode] = useState<'table' | 'card'>('table'); // Default to table view
    
    // Lists for dropdown filters
    const [uniqueSubjects, setUniqueSubjects] = useState<string[]>([]);
    const [uniqueFaculty, setUniqueFaculty] = useState<string[]>([]);

    useEffect(() => {
        loadActiveTerm();
    }, []);

    // Create unique lists for dropdown filters when faculty list changes
    useEffect(() => {
        if (facultyList.length > 0) {
            // Extract unique subjects for dropdown
            const subjects = [...new Set(facultyList.map(f => f.subject))].sort();
            setUniqueSubjects(subjects);
            
            // Extract unique faculty names for dropdown
            const facultyNames = [...new Set(facultyList.map(f => f.name))].sort();
            setUniqueFaculty(facultyNames);
        }
    }, [facultyList]);

    const loadFacultyList = async () => {
        // Only load if we have a valid current term
        if (!currentTerm?.school_term_id) {
            setFacultyList([]);
            setLoading(false);
            return;
        }

        try {
            setLoading(true);
            // Clear the faculty list before loading new data
            setFacultyList([]);
            const data = await getFacultyToEvaluate(currentTerm.school_term_id);
            console.log('Raw data from API:', data);
            
            // Deduplicate data based on faculty_user_id and subject_offering_id
            // This ensures each faculty-subject combination is unique
            const uniqueData = data.filter((faculty, index, self) => 
                index === self.findIndex(f => 
                    f.faculty_user_id === faculty.faculty_user_id && 
                    f.subject_offering_id === faculty.subject_offering_id
                )
            );
            
            console.log('Original data count:', data.length);
            console.log('Unique data count:', uniqueData.length);
            
            console.log('Deduplicated data:', uniqueData);
            setFacultyList(uniqueData);
            setError('');
        } catch (err) {
            setError('Failed to load faculty list. Please try again later.');
            console.error('Error loading faculty list:', err);
        } finally {
            setLoading(false);
        }
    };

    const loadActiveTerm = async () => {
        try {
            const list = await getActiveTerms();
            setTerms(list || []);
            if (list && list.length > 0) {
                // Default to the most recent (index 0)
                setSelectedTermIndex(0);
                setCurrentTerm(list[0]);
                // Load faculty list for the selected term
                loadFacultyList();
            } else {
                setSelectedTermIndex(0);
                setCurrentTerm(null);
                setFacultyList([]);
            }
        } catch (err) {
            console.error('Error loading active terms:', err);
            setError('Failed to load evaluation periods. Please try again later.');
        }
    };

    // When selectedTermIndex changes, update currentTerm
    useEffect(() => {
        if (terms.length === 0) {
            setCurrentTerm(null);
            return;
        }
        const idx = Math.max(0, Math.min(selectedTermIndex, terms.length - 1));
        setCurrentTerm(terms[idx] || null);
    }, [selectedTermIndex, terms]);

    // Reload faculty list when currentTerm changes
    useEffect(() => {
        if (currentTerm?.school_term_id) {
            loadFacultyList();
        } else {
            setFacultyList([]);
            setLoading(false);
        }
    }, [currentTerm?.school_term_id]);


    // Handle term change: if an evaluation is in progress, confirm reset and close it
    const handleTermSelectChange = (newIndex: number) => {
        if (selectedFaculty) {
            const proceed = window.confirm('Changing term will reset your in-progress evaluation. Continue?');
            if (!proceed) {
                return;
            }
            // Reset any in-progress evaluation
            setSelectedFaculty(null);
        }
        setSelectedTermIndex(newIndex);
        // Reset filters when changing terms
        handleResetFilters();
    };

    // Reset all filters
    const handleResetFilters = () => {
        setStatusFilter('pending');
        setSubjectFilter('');
        setFacultyFilter('');
    };

    const filteredFacultyList = facultyList.filter((faculty) => {
        // Filter by status (pending, completed)
        if (faculty.status !== statusFilter) {
            return false;
        }
        
        // Filter by subject
        if (subjectFilter && faculty.subject !== subjectFilter) {
            return false;
        }
        
        // Filter by faculty name
        if (facultyFilter && faculty.name !== facultyFilter) {
            return false;
        }
        
        return true;
    });


    if (loading) {
        return (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
                <div style={{ border: '4px solid #f3f3f3', borderTop: '4px solid #3498db', borderRadius: '50%', width: '40px', height: '40px', animation: 'spin 1s linear infinite' }}></div>
            </div>
        );
    }

    if (error) {
        return (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
                <div style={{ padding: '20px', backgroundColor: '#ffebee', color: '#c62828', borderRadius: '4px' }}>
                    <p>{error}</p>
                </div>
            </div>
        );
    }

    return (
        <div className="dashboard-container">
            <header className="dashboard-header">
                <h1 className="dashboard-title">Faculty Evaluation Dashboard</h1>
            </header>

            <div className="dashboard-content">
                {/* Current Evaluation Period Card with selector */}
                <div className="card">
                    <div className="card-header">
                        <h2 className="card-title">Current Evaluation Period</h2>
                    </div>
                    <div className="card-body">
                        {terms.length > 0 && (
                            <div className="form-group" style={{ marginBottom: '12px' }}>
                                <label className="form-label">Select Term</label>
                                <select
                                    className="form-select"
                                    value={selectedTermIndex}
                                    onChange={(e) => handleTermSelectChange(parseInt(e.target.value, 10))}
                                >
                                    {terms.map((t, i) => (
                                        <option key={`${t.school_year}-${t.semester}-${t.assessment_period}-${i}`} value={i}>
                                            {t.school_year} {t.semester} • {t.assessment_period}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}
                        {!currentTerm ? (
                            <p>No active evaluation period.</p>
                        ) : (
                            <div className="status-tabs">
                                <button
                                    className={`status-tab ${statusFilter === 'pending' ? 'active' : ''}`}
                                    onClick={() => setStatusFilter('pending')}
                                >
                                    Pending
                                </button>
                                <button
                                    className={`status-tab ${statusFilter === 'completed' ? 'active' : ''}`}
                                    onClick={() => setStatusFilter('completed')}
                                >
                                    Completed
                                </button>
                            </div>
                        )}
                    </div>
                </div>
                
                {/* Filters */}
                <div className="card">
                    <div className="card-header">
                        <div className="filter-header">
                            <h2 className="card-title">Filters</h2>
                            <button 
                                className="reset-filters-button" 
                                onClick={handleResetFilters}
                            >
                                Reset Filters
                            </button>
                        </div>
                    </div>
                    <div className="card-body">
                        <div className="form-grid">
                            <div className="form-group">
                                <label className="form-label">Subject</label>
                                <select 
                                    className="form-select"
                                    value={subjectFilter}
                                    onChange={(e) => setSubjectFilter(e.target.value)}
                                >
                                    <option value="">All Subjects</option>
                                    {uniqueSubjects.map(subject => (
                                        <option key={subject} value={subject}>
                                            {subject}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="form-group">
                                <label className="form-label">Faculty</label>
                                <select 
                                    className="form-select"
                                    value={facultyFilter}
                                    onChange={(e) => setFacultyFilter(e.target.value)}
                                >
                                    <option value="">All Faculty</option>
                                    {uniqueFaculty.map(name => (
                                        <option key={name} value={name}>
                                            {name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>
                    </div>
                </div>
                
                {/* Results Count and View Toggle */}
                <div className="results-count">
                    <div className="results-info">
                        Showing {filteredFacultyList.length} of {facultyList.length} faculty
                    </div>
                    <div className="view-toggle">
                        <button
                            className={`view-toggle-btn ${viewMode === 'table' ? 'active' : ''}`}
                            onClick={() => setViewMode('table')}
                            title="Table View"
                        >
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18"/>
                            </svg>
                            Table
                        </button>
                        <button
                            className={`view-toggle-btn ${viewMode === 'card' ? 'active' : ''}`}
                            onClick={() => setViewMode('card')}
                            title="Card View"
                        >
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <rect x="3" y="3" width="7" height="7"/>
                                <rect x="14" y="3" width="7" height="7"/>
                                <rect x="14" y="14" width="7" height="7"/>
                                <rect x="3" y="14" width="7" height="7"/>
                            </svg>
                            Cards
                        </button>
                    </div>
                </div>
                
                {/* Faculty Display */}
                {viewMode === 'table' ? (
                    <div className="faculty-table-container">
                        <table className="faculty-table">
                            <thead>
                                <tr>
                                    <th>Faculty Name</th>
                                    <th>Subject</th>
                                    <th>Subject Code</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredFacultyList.length > 0 ? (
                                    filteredFacultyList.map((faculty) => (
                                        <tr key={`${faculty.faculty_user_id}-${faculty.subject_offering_id}`}>
                                            <td className="faculty-name-cell">{faculty.name}</td>
                                            <td>{faculty.subject}</td>
                                            <td>{faculty.subject_code || 'N/A'}</td>
                                            <td>
                                                {faculty.status === 'pending' ? (
                                                    <button
                                                        className="evaluate-button-table"
                                                        onClick={() => setSelectedFaculty(faculty)}
                                                        disabled={!currentTerm}
                                                        title={!currentTerm ? "No active evaluation form is currently assigned" : ""}
                                                    >
                                                        {currentTerm ? "Start Evaluation" : "Not Available"}
                                                    </button>
                                                ) : (
                                                    <span className="completed-text">Completed</span>
                                                )}
                                            </td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan={4} className="no-results-message">
                                            No faculty found matching your filters. Try adjusting your search criteria.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    <div className="faculty-grid">
                    {filteredFacultyList.length > 0 ? (
                        filteredFacultyList.map((faculty) => (
                            <div key={`${faculty.faculty_user_id}-${faculty.subject_offering_id}`} className="faculty-card">
                                <h3 className="faculty-name">{faculty.name}</h3>
                                <div className="faculty-info">
                                    <p className="info-label">Subject:</p>
                                    <p className="info-value">{faculty.subject}</p>
                                    <p className="subject-code">{faculty.subject_code || 'N/A'}</p>
                                </div>
                                {faculty.status === 'pending' ? (
                                    <button
                                        className="evaluate-button"
                                        onClick={() => setSelectedFaculty(faculty)}
                                        disabled={!currentTerm}
                                        title={!currentTerm ? "No active evaluation form is currently assigned" : ""}
                                    >
                                        {currentTerm ? "Start Evaluation" : "Not Available"}
                                    </button>
                                ) : (
                                    <div className="completed-indicator">
                                        <span className="completed-text">Completed</span>
                                    </div>
                                )}
                            </div>
                        ))
                    ) : (
                        <div className="no-results-message">
                            No faculty found matching your filters. Try adjusting your search criteria.
                        </div>
                    )}
                    </div>
                )}
            </div>

            {/* Evaluation Form Modal */}
            {selectedFaculty && (
                <div className="modal-overlay">
                    <div className="modal-container">
                        <EvaluationForm 
                            key={`${currentTerm?.school_year}-${currentTerm?.semester}-${currentTerm?.assessment_period}-${selectedFaculty.faculty_user_id}`}
                            faculty={selectedFaculty} 
                            onClose={() => {
                                setSelectedFaculty(null);
                            }}
                            onSubmit={() => {
                                loadFacultyList(); // Refresh list after submission
                            }} 
                        />
                    </div>
                </div>
            )}
        </div>
    );
};

export default StudentDashboard; 