import axios from 'axios';

// Get API base URL from environment or use default
const API_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1';

// Create axios instance with common configuration
const api = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Add request interceptor to include auth token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('superadmin_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Authentication Services
export const loginSuperAdmin = async (username: string, password: string) => {
  const formData = new FormData();
  formData.append('username', username);
  formData.append('password', password);
  
  const response = await axios.post(`${API_URL}/superadmin/login`, formData, {
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
  });
  
  const token = response.data.access_token;
  localStorage.setItem('superadmin_token', token);
  return token;
};

export const verifySuperAdminPin = async (username: string, pinCode: string) => {
  const response = await api.post('/superadmin/verify-pin', {
    username,
    pin_code: pinCode,
  });
  return response.data.valid;
};

export const logoutSuperAdmin = () => {
  localStorage.removeItem('superadmin_token');
};

// User Management Services
export const getUsers = async (universityId: number, params?: { 
  role?: string, 
  status?: string, 
  search?: string, 
  page?: number, 
  page_size?: number 
}) => {
  const response = await api.get(`/superadmin/universities/${universityId}/users`, { params });
  return response.data;
};

export const createUser = async (universityId: number, userData: any) => {
  const response = await api.post(`/superadmin/universities/${universityId}/users`, userData);
  return response.data;
};

export const updateUser = async (userId: number, userData: any) => {
  const response = await api.put(`/superadmin/users/${userId}`, userData);
  return response.data;
};

export const updateUserStatus = async (userId: number, status: string) => {
  const response = await api.patch(`/superadmin/users/${userId}/status`, { status });
  return response.data;
};

export const deleteUser = async (userId: number) => {
  await api.delete(`/superadmin/users/${userId}`);
  return true; // API returns 204 No Content on success
};

export const bulkImportUsers = async (universityId: number, file: File) => {
  const formData = new FormData();
  formData.append('file', file);
  
  const response = await api.post(`/superadmin/universities/${universityId}/users/bulk-import`, formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });
  
  return response.data;
};

export const universalImportCSV = async (file: File, universityId: number, schoolTermId?: number, departmentId?: number) => {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('import_type', 'universal_import');
  formData.append('university_id', universityId.toString());
  if (schoolTermId) {
    formData.append('school_term_id', schoolTermId.toString());
  }
  if (departmentId) {
    formData.append('department_id', departmentId.toString());
  }
  
  const response = await api.post('/superadmin/import-csv', formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });
  
  return response.data;
};

export const getUniversityTerms = async (universityId: number) => {
  const response = await api.get(`/superadmin/universities/${universityId}/terms`);
  return response.data;
};

export const getUniversityDepartments = async (universityId: number) => {
  const response = await api.get(`/superadmin/universities/${universityId}/departments`);
  return response.data;
};

// University Services
export const getUniversities = async (params?: { 
  status?: string, 
  page?: number, 
  page_size?: number 
}) => {
  const response = await api.get('/superadmin/universities', { params });
  return response.data;
};

// University Registration Services
export const getRegistrationRequests = async (params?: { 
  status?: string, 
  page?: number, 
  page_size?: number 
}) => {
  const response = await api.get('/superadmin/registration-requests', { params });
  return response.data;
};

export const getRegistrationRequest = async (requestId: number) => {
  const response = await api.get(`/superadmin/registration-requests/${requestId}`);
  return response.data;
};

export const createRegistrationRequest = async (requestData: any) => {
  const response = await api.post('/superadmin/registration-requests', requestData);
  return response.data;
};

export const updateRegistrationStatus = async (requestId: number, status: string, note?: string) => {
  const response = await api.patch(`/superadmin/registration-requests/${requestId}/status`, { status, note });
  return response.data;
};

export const uploadSupportingDocuments = async (requestId: number, file: File) => {
  const formData = new FormData();
  formData.append('file', file);
  
  const response = await api.post(`/superadmin/registration-requests/${requestId}/upload-documents`, formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });
  
  return response.data;
};

export const uploadImportFile = async (requestId: number, file: File) => {
  const formData = new FormData();
  formData.append('file', file);
  
  const response = await api.post(`/superadmin/registration-requests/${requestId}/upload-import-file`, formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });
  
  return response.data;
};

// Dashboard Services
export const getDashboardStats = async () => {
  const response = await api.get('/superadmin/dashboard/stats');
  return response.data;
};

// Get current superadmin username (stored during login)
export const getCurrentSuperAdminUsername = (): string => {
  return localStorage.getItem('superadmin_username') || 'Super Admin';
};

// Profile Services
export interface SuperAdminProfileData {
  super_admin_id: number;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  middle_name?: string;
}

export const getSuperAdminProfile = async (): Promise<SuperAdminProfileData> => {
  const response = await api.get('/superadmin/profile');
  return response.data;
};




