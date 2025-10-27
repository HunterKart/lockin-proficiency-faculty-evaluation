import axios from 'axios';

const API_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1';

export interface FacultyToEvaluate {
    faculty_user_id: number;
    name: string;
    subject: string;
    status: 'pending' | 'completed';
    subject_offering_id: number;
    days?: string;
    start_time?: string;
    end_time?: string;
    room?: string;
    subject_code?: string;
}

export interface SchoolTerm {
    start_date: string;
    end_date: string;
    school_year: string;
    semester: string;
    assessment_period: string;
}

export interface Question {
    id: number;
    text: string;
    criterion: string;
    is_required?: boolean;
}

export interface OpenEndedQuestion {
  id: number;
  text: string;
  is_required: boolean;
}

export interface FormTemplate {
    form_template_id: number;
    name: string;
    likert_scale_min: number;
    likert_scale_max: number;
    criteria: string[];
    questions: Question[];
    open_ended_questions: OpenEndedQuestion[];
}

export interface EvaluationAnswer {
    question_id: number;
    question_text?: string;
    answer_value: number;
    criterion: string;
    criterion_weight: number;
}

export interface OpenEndedAnswer {
    question_id: number;
    question_text?: string;
    open_ended_answer: string;
}

export interface EvaluationForm {
    form_template_id: number;
    form_assignment_id: number;
    name: string;
    likert_scale_min: number;
    likert_scale_max: number;
    questions: Array<{
        id: number;
        text: string;
        criterion: string;
        criterion_weight: number;
        is_required?: boolean;
    }>;
    open_ended_questions: Array<{
        id: number;
        text: string;
        is_required?: boolean;
    }>;
}

export interface EvaluationSubmission {
    subject_offering_id: number;
    form_assignment_id: number;
    evaluation_start_time: Date;
    answers: EvaluationAnswer[];
    open_ended_answers: OpenEndedAnswer[];
}

export interface EvaluationHistoryItem {
    id: number;
    teacher_name: string;
    subject: string;
    school_year: string;
    semester: string;
    assessment_period: string;
    submitted_at: string;
    answers: EvaluationAnswer[];
    open_ended_answers: OpenEndedAnswer[];
}

export interface Term {
    school_term_id: number;
    start_date: string;
    end_date: string;
    school_year: string;
    semester: string;
    assessment_period: string;
}

export interface ProfileData {
    user_id: number;
    username: string;
    school_id: string;
    email: string;
    first_name: string;
    last_name: string;
    middle_name?: string;
    email_verified: boolean;
}

export interface ProfileUpdateData {
    username?: string;
    email?: string;
}

export interface PasswordUpdateData {
    current_password: string;
    new_password: string;
}

export const getFacultyToEvaluate = async (schoolTermId?: number): Promise<FacultyToEvaluate[]> => {
    try {
        const response = await axios.get(`${API_URL}/student/faculty-to-evaluate`, {
            params: schoolTermId ? { school_term_id: schoolTermId } : undefined,
        });
        return response.data;
    } catch (error) {
        console.error('Error fetching faculty to evaluate:', error);
        throw error;
    }
};

export const getActiveTerms = async (): Promise<Term[]> => {
    try {
        const response = await axios.get(`${API_URL}/student/terms`);
        return response.data;
    } catch (error) {
        console.error('Error fetching active terms:', error);
        throw error;
    }
};

export const getEvaluationForm = async (subjectOfferingId: number): Promise<EvaluationForm> => {
    try {
        const response = await axios.get(`${API_URL}/student/evaluation-form/${subjectOfferingId}`);
        return response.data;
    } catch (error) {
        console.error('Error fetching evaluation form:', error);
        throw error;
    }
};

export const submitEvaluation = async (submission: EvaluationSubmission): Promise<void> => {
    try {
        await axios.post(`${API_URL}/student/submit-evaluation`, submission);
    } catch (error) {
        console.error('Error submitting evaluation:', error);
        throw error;
    }
};

export const getEvaluationHistory = async (): Promise<EvaluationHistoryItem[]> => {
    try {
        const response = await axios.get(`${API_URL}/student/evaluation-history`);
        return response.data;
    } catch (error) {
        console.error('Error fetching evaluation history:', error);
        throw error;
    }
};

export const getProfile = async (): Promise<ProfileData> => {
    try {
        const response = await axios.get(`${API_URL}/student/profile`);
        return response.data;
    } catch (error) {
        console.error('Error fetching profile:', error);
        throw error;
    }
};

export const updateProfile = async (profileData: ProfileUpdateData): Promise<any> => {
    try {
        const response = await axios.put(`${API_URL}/student/profile`, profileData);
        return response.data;
    } catch (error) {
        console.error('Error updating profile:', error);
        throw error;
    }
};

export const updatePassword = async (passwordData: PasswordUpdateData): Promise<any> => {
    try {
        const response = await axios.put(`${API_URL}/student/password`, passwordData);
        return response.data;
    } catch (error) {
        console.error('Error updating password:', error);
        throw error;
    }
}; 