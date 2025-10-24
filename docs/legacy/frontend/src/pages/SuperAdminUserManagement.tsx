import React, { useState, useEffect } from 'react';
import SuperAdminLayout from '../components/SuperAdminLayout';
import { getUsers, updateUserStatus, updateUser, deleteUser, createUser, getUniversities, universalImportCSV, getUniversityTerms, getUniversityDepartments } from '../services/superadmin';
import '../styles/Modal.css';
import '../styles/SuperAdmin.css';

interface SuperAdminUserManagementProps {
  onNavigate: (page: string) => void;
  activePage: string;
  onLogout: () => void;
  username: string;
}

interface University {
  id: number;
  name: string;
}

// Available user roles
const USER_ROLES = ['student', 'faculty', 'admin', 'department_head'];

// User status options
const USER_STATUSES = ['active', 'inactive', 'archived', 'locked', 'suspended'];

const SuperAdminUserManagement: React.FC<SuperAdminUserManagementProps> = ({ onNavigate, activePage, onLogout, username }) => {
  const [selectedUniversity, setSelectedUniversity] = useState<number | null>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [universities, setUniversities] = useState<University[]>([]);
  const [loadingUniversities, setLoadingUniversities] = useState(false);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState({ role: '', status: '' });
  const [pagination, setPagination] = useState({ page: 1, pageSize: 10, total: 0 });
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [newUser, setNewUser] = useState({
    university_id: 0,
    school_id: '',
    username: '',
    email: '',
    password: '',
    last_name: '',
    first_name: '',
    middle_name: '',
    status: 'active',
    roles: ['student'] // Default to student role
  });
  const [editUser, setEditUser] = useState({
    user_id: 0,
    school_id: '',
    username: '',
    last_name: '',
    first_name: '',
    middle_name: '',
    status: '',
    roles: ['student'] as string[] // Default to student role
  });
  // Import state - Universal Import Process
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importLoading, setImportLoading] = useState<boolean>(false);
  const [importError, setImportError] = useState<string>('');
  const [importSuccess, setImportSuccess] = useState<string>('');
  
  // CSV mapping state
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvPreview, setCsvPreview] = useState<any[]>([]);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [mappingStep, setMappingStep] = useState<'upload' | 'mapping' | 'preview'>('upload');
  
  // Import selections
  const [selectedTermForImport, setSelectedTermForImport] = useState<number | ''>('');
  const [selectedDepartmentForImport, setSelectedDepartmentForImport] = useState<number | ''>('');
  const [schoolTerms, setSchoolTerms] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false);
  const [userToDelete, setUserToDelete] = useState<any>(null);
  const [deleteButtonEnabled, setDeleteButtonEnabled] = useState(false);
  const [showSecondDeleteConfirmation, setShowSecondDeleteConfirmation] = useState(false);

  // Universal Import fields
  const getRequiredFields = () => {
    return [
      { key: 'student_id', label: 'Student ID', description: 'Student identifier (any column)' },
      { key: 'student_first_name', label: 'Student First Name', description: 'Student first name (any column)' },
      { key: 'student_last_name', label: 'Student Last Name', description: 'Student last name (any column)' },
      { key: 'subject_code', label: 'Subject Code', description: 'Subject code (any column)' },
      { key: 'subject_name', label: 'Subject Name', description: 'Subject name (any column)' },
      { key: 'faculty_id', label: 'Faculty ID', description: 'Faculty identifier (any column)' },
      { key: 'faculty_first_name', label: 'Faculty First Name', description: 'Faculty first name (any column)' },
      { key: 'faculty_last_name', label: 'Faculty Last Name', description: 'Faculty last name (any column)' },
      { key: 'schedule', label: 'Schedule', description: 'Class schedule (any column)' },
      { key: 'room', label: 'Room', description: 'Room/location (any column)' },
      { key: 'start_time', label: 'Start Time', description: 'Class start time (any column)' },
      { key: 'end_time', label: 'End Time', description: 'Class end time (any column)' }
    ];
  };

  // Load universities when the component mounts
  useEffect(() => {
    loadUniversities();
  }, []);

  // Debounced search effect
  useEffect(() => {
    if (!selectedUniversity) return;

    const timeoutId = setTimeout(() => {
      loadUsers();
    }, 300); // 300ms delay

    return () => clearTimeout(timeoutId);
  }, [search]);

  // Load users when university or filters change (excluding search to avoid conflicts)
  useEffect(() => {
    if (selectedUniversity) {
      loadUsers();
      loadSchoolTermsAndDepartments();
    }
  }, [selectedUniversity, filter, pagination.page, pagination.pageSize]);

  // Function to load universities
  const loadUniversities = async () => {
    setLoadingUniversities(true);
    try {
      const data = await getUniversities();

      // Handle different response structures
      if (Array.isArray(data)) {
        // If the API returns an array directly
        setUniversities(data);
      } else if (data && data.items && Array.isArray(data.items)) {
        // If the API returns a paginated object with items array
        setUniversities(data.items);
      } else if (data && typeof data === 'object') {
        // If the API returns universities in another format
        const items = Object.values(data).filter(item =>
          typeof item === 'object' && item !== null && 'id' in item && 'name' in item
        );
        setUniversities(items as University[]);
      } else {
        console.error('Unexpected university data format:', data);
        setUniversities([]);
      }
    } catch (error) {
      console.error('Error loading universities:', error);
      setUniversities([]);
    } finally {
      setLoadingUniversities(false);
    }
  };

  // Function to load school terms and departments for import
  const loadSchoolTermsAndDepartments = async () => {
    if (!selectedUniversity) return;
    
    try {
      // Load school terms and departments for the selected university
      const [termsData, departmentsData] = await Promise.all([
        getUniversityTerms(selectedUniversity),
        getUniversityDepartments(selectedUniversity)
      ]);
      
      setSchoolTerms(termsData);
      setDepartments(departmentsData);
    } catch (error) {
      console.error('Error loading school terms and departments:', error);
    }
  };

  // Function to load users
  const loadUsers = async () => {
    if (!selectedUniversity) return;

    setLoading(true);
    try {
      const params = {
        role: filter.role || undefined,
        status: filter.status || undefined,
        search: search || undefined,
        page: pagination.page,
        page_size: pagination.pageSize
      };

      const data = await getUsers(selectedUniversity, params);
      setUsers(data.items || []);
      setPagination(prev => ({ ...prev, total: data.total || 0 }));
    } catch (error) {
      console.error('Error loading users:', error);
    } finally {
      setLoading(false);
    }
  };

  // Function to handle user creation
  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedUniversity) return;

    // Check for duplicate school_id and username
    const duplicateSchoolId = users.find(user =>
      user.university_id === selectedUniversity &&
      user.school_id === newUser.school_id
    );

    const duplicateUsername = users.find(user =>
      user.username === newUser.username
    );

    if (duplicateSchoolId) {
      alert('Error: School ID already exists for this university.');
      return;
    }

    if (duplicateUsername) {
      alert('Error: Username already exists.');
      return;
    }

    try {
      const userData = {
        ...newUser,
        university_id: selectedUniversity
      };

      await createUser(selectedUniversity, userData);

      // Reset form and close modal
      setNewUser({
        university_id: 0,
        school_id: '',
        username: '',
        email: '',
        password: '',
        last_name: '',
        first_name: '',
        middle_name: '',
        status: 'active',
        roles: ['student'] // Always have a default role
      });
      setShowCreateModal(false);

      // Reload users
      loadUsers();
    } catch (error) {
      console.error('Error creating user:', error);
      alert('Failed to create user. Please try again.');
    }
  };

  // Function to handle role selection (single role only)
  const handleRoleChange = (role: string) => {
    setNewUser(prev => {
      return { ...prev, roles: [role] }; // Replace with only the selected role
    });
  };

  // Function to handle user edit
  const handleEditUser = (user: any) => {
    // Get active roles from user data
    const activeRoles = user.roles ?
      user.roles.filter((r: any) => r.is_active).map((r: any) => r.role) :
      [];

    // If user has active roles, use the first one; otherwise default to "student"
    const roleToUse = activeRoles.length > 0 ? [activeRoles[0]] : ['student'];

    setEditUser({
      user_id: user.user_id,
      school_id: user.school_id,
      username: user.username,
      last_name: user.last_name,
      first_name: user.first_name,
      middle_name: user.middle_name || '',
      status: user.status,
      roles: roleToUse
    });
    setShowEditModal(true);
  };

  // Function to submit user updates
  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();

    // Check for duplicate school_id and username (excluding current user)
    const duplicateSchoolId = users.find(user =>
      user.user_id !== editUser.user_id &&
      user.university_id === selectedUniversity &&
      user.school_id === editUser.school_id
    );

    const duplicateUsername = users.find(user =>
      user.user_id !== editUser.user_id &&
      user.username === editUser.username
    );

    if (duplicateSchoolId) {
      alert('Error: School ID already exists for this university.');
      return;
    }

    if (duplicateUsername) {
      alert('Error: Username already exists.');
      return;
    }

    try {
      await updateUser(editUser.user_id, editUser);

      // Close modal and reload users
      setShowEditModal(false);
      loadUsers();
    } catch (error) {
      console.error('Error updating user:', error);
      alert('Failed to update user. Please try again.');
    }
  };

  // Function to handle user status update
  const handleStatusUpdate = async (userId: number, status: string) => {
    try {
      await updateUserStatus(userId, status);
      loadUsers();
    } catch (error) {
      console.error('Error updating user status:', error);
      alert('Failed to update user status. Please try again.');
    }
  };

  // Function to initiate user deletion/deactivation process
  const handleDeleteUser = (user: any) => {
    setUserToDelete(user);
    setDeleteButtonEnabled(false);
    setShowDeleteConfirmation(true);

    // Enable delete button after 5 seconds
    setTimeout(() => {
      setDeleteButtonEnabled(true);
    }, 5000);
  };

  // Function to confirm deletion and show second confirmation
  const handleFirstDeleteConfirm = () => {
    setShowDeleteConfirmation(false);
    setShowSecondDeleteConfirmation(true);
  };

  // Function to finalize deletion (permanently deletes the user)
  const handleFinalDeleteConfirm = async () => {
    try {
      await deleteUser(userToDelete.user_id);

      // Reset confirmation modals
      setShowSecondDeleteConfirmation(false);
      setUserToDelete(null);

      // Reload users
      loadUsers();
    } catch (error) {
      console.error('Error deleting user:', error);
      alert('Failed to delete user. Please try again.');
    }
  };

  // Proper CSV parser that handles quoted fields
  const parseCSV = (csvText: string): { headers: string[], rows: string[][] } => {
    const lines = csvText.split('\n').filter(line => line.trim());
    if (lines.length === 0) return { headers: [], rows: [] };
    
    const parseCSVLine = (line: string): string[] => {
      const result: string[] = [];
      let current = '';
      let inQuotes = false;
      
      for (let i = 0; i < line.length; i++) {
        const char = line[i];
        
        if (char === '"') {
          inQuotes = !inQuotes;
        } else if (char === ',' && !inQuotes) {
          result.push(current.trim());
          current = '';
        } else {
          current += char;
        }
      }
      
      result.push(current.trim());
      return result.map(field => field.replace(/^"|"$/g, '').trim());
    };
    
    const headers = parseCSVLine(lines[0]);
    const rows = lines.slice(1).map(parseCSVLine);
    
    return { headers, rows };
  };

  // Handle file upload for import
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.type === 'text/csv' || file.name.endsWith('.csv')) {
        setImportFile(file);
        setImportError('');
        
        // Parse CSV to detect headers and preview data
        try {
          const text = await file.text();
          const { headers, rows } = parseCSV(text);
          
          if (headers.length === 0 || rows.length === 0) {
            setImportError('CSV file must have at least a header row and one data row');
            return;
          }
          
          setCsvHeaders(headers);
          
          // Parse preview data (first 5 rows)
          const previewData = rows.slice(0, 5).map(row => {
            const rowData: Record<string, string> = {};
            headers.forEach((header, index) => {
              rowData[header] = row[index] || '';
            });
            return rowData;
          });
          setCsvPreview(previewData);
          
          // Reset column mapping - user will manually map columns
          setColumnMapping({});
          setMappingStep('mapping');
          
    } catch (error) {
          setImportError('Error reading CSV file. Please check the format.');
          console.error('CSV parsing error:', error);
        }
      } else {
        setImportError('Please select a CSV file');
        setImportFile(null);
      }
    }
  };

  // Handle CSV import
  const handleImportSubmit = async () => {
    if (!importFile) {
      setImportError('Please select a CSV file');
      return;
    }

    if (!selectedUniversity) {
      setImportError('Please select a university first');
      return;
    }

    // Validate required field mappings
    const requiredFields = ['student_id', 'subject_code', 'subject_name', 'faculty_id'];
    const missingFields = requiredFields.filter(field => !columnMapping[field]);
    
    if (missingFields.length > 0) {
      setImportError(`Please map the following required fields: ${missingFields.join(', ')}`);
      return;
    }

    if (!selectedTermForImport) {
      setImportError('Please select a school term for the import');
      return;
    }

    if (!selectedDepartmentForImport) {
      setImportError('Please select a department for the import');
      return;
    }

    try {
      setImportLoading(true);
      setImportError('');
      setImportSuccess('');

      // Parse CSV using proper parser
      const text = await importFile.text();
      const { headers, rows } = parseCSV(text);
      
      // Create mapped CSV
      const mappedLines = [
        // Header row - use system field names
        Object.keys(columnMapping).join(','),
        // Data rows - map values according to column mapping
        ...rows.map(row => {
          const mappedValues = Object.keys(columnMapping).map(systemField => {
            const csvField = columnMapping[systemField];
            const csvIndex = headers.indexOf(csvField);
            const value = csvIndex >= 0 ? (row[csvIndex] || '') : '';
            // Escape commas and quotes in values
            return `"${value.replace(/"/g, '""')}"`;
          });
          return mappedValues.join(',');
        })
      ];

      // Create new file with mapped data
      const mappedCsv = mappedLines.join('\n');
      const mappedFile = new File([mappedCsv], importFile.name, { type: 'text/csv' });

      const result = await universalImportCSV(
        mappedFile,
        selectedUniversity,
        selectedTermForImport || undefined,
        selectedDepartmentForImport || undefined
      );
      
      if (result.errors_count > 0) {
        console.log('Import errors:', result.errors);
        setImportError(`❌ Import failed: ${result.errors_count} errors occurred. Check console for details.`);
        setImportSuccess('');
      } else {
        setImportSuccess(`✅ Successfully imported ${result.imported_count} records.`);
        setImportError('');
        // Reload users
        loadUsers();
      }
      
       // Reset form
       setImportFile(null);
       setMappingStep('upload');
       setCsvHeaders([]);
       setCsvPreview([]);
       setColumnMapping({});
       setSelectedTermForImport('');
       setSelectedDepartmentForImport('');
        
        // Close modal after success
      setTimeout(() => {
        setShowImportModal(false);
        setImportSuccess('');
      }, 3000);

    } catch (err: any) {
      console.error('Import error:', err);
      setImportError(`❌ Import failed: ${err.message}`);
    } finally {
      setImportLoading(false);
    }
  };

  // Download CSV template
  const downloadTemplate = () => {
    const templateData = 'student_id,student_first_name,student_last_name,subject_code,subject_name,faculty_id,faculty_first_name,faculty_last_name,schedule,room,start_time,end_time\n365129,DANA,LEE,10647,AID 100,0201896,SARAH,JEAN,MW,BE 802,4:30,6:00\n343693,LYNDON,GRONDIANO,00126,ENGL 100,0980026,DARYL,LEGARDE,MW,CBE 606,6:01,7:31\n343688,LYNDON,GRONDIANO,06762,CM 121,0201861,ANGELICA,PACLIPAN,TTH,CBE 607,12:00,1:30';
    
    const blob = new Blob([templateData], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'universal_import_template.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  };

  return (
    <SuperAdminLayout
      pageTitle="User Management"
      activePage={activePage}
      onNavigate={onNavigate}
      onLogout={onLogout}
      username={username}
    >
      <div className="sa-page">

        {/* University selection */}
        <div className="sa-card">
          <h2 className="sa-card-title">Select University</h2>
          <select
            className="sa-input"
            value={selectedUniversity || ''}
            onChange={e => setSelectedUniversity(Number(e.target.value) || null)}
            disabled={loadingUniversities}
          >
            <option value="">-- Select a University --</option>
            {loadingUniversities ? (
              <option value="" disabled>Loading universities...</option>
            ) : universities.length > 0 ? (
              universities.map(university => (
                <option key={university.id} value={university.id}>
                  {university.name}
                </option>
              ))
            ) : (
              <option value="" disabled>No universities found</option>
            )}
          </select>
        </div>

        {selectedUniversity ? (
          <>
            {/* Action buttons */}
            <div className="sa-toolbar">
              <div className="sa-toolbar-left">
                <button
                  onClick={() => setShowCreateModal(true)}
                  className="sa-btn sa-btn-primary"
                >
                  Create User
                </button>
                <button
                  onClick={() => setShowImportModal(true)}
                  className="sa-btn sa-btn-success"
                >
                  Import Data
                </button>
              </div>

              <div className="sa-toolbar-right">
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Search users..."
                    className="sa-input"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                  />
                </div>

                <select
                  className="sa-input"
                  value={filter.role}
                  onChange={e => setFilter(prev => ({ ...prev, role: e.target.value }))}
                >
                  <option value="">All Roles</option>
                  {USER_ROLES.map(role => (
                    <option key={role} value={role}>
                      {role.charAt(0).toUpperCase() + role.slice(1)}
                    </option>
                  ))}
                </select>

                <select
                  className="sa-input"
                  value={filter.status}
                  onChange={e => setFilter(prev => ({ ...prev, status: e.target.value }))}
                >
                  <option value="">All Statuses</option>
                  {USER_STATUSES.map(status => (
                    <option key={status} value={status}>
                      {status.charAt(0).toUpperCase() + status.slice(1)}
                    </option>
                  ))}
                </select>

                <button
                  onClick={loadUsers}
                  className="sa-btn sa-btn-ghost"
                  title="Refresh"
                >
                  Refresh
                </button>
              </div>
            </div>

            {/* Users table */}
            <div className="sa-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="sa-table">
                  <thead className="bg-gray-50">
                    <tr>
                      <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                        Name
                      </th>
                      <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                        Username/Email
                      </th>
                      <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                        School ID
                      </th>
                      <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                        Roles
                      </th>
                      <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                        Status
                      </th>
                      <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <tr>
                        <td colSpan={6} className="px-6 py-4 text-center">
                          Loading...
                        </td>
                      </tr>
                    ) : users.length > 0 ? (
                      users.map(user => (
                        <tr key={user.user_id}>
                          <td className="whitespace-nowrap">
                            <div className="text-sm font-medium text-gray-900">
                              {user.last_name}, {user.first_name} {user.middle_name || ''}
                            </div>
                          </td>
                          <td className="whitespace-nowrap">
                            <div className="text-sm text-gray-900">{user.username}</div>
                            <div className="text-sm text-gray-500">{user.email}</div>
                          </td>
                          <td className="whitespace-nowrap text-sm text-gray-500">
                            {user.school_id}
                          </td>
                          <td className="whitespace-nowrap">
                            <div className="flex flex-wrap gap-1">
                              {user.roles?.filter((role: any) => role.is_active).map((role: any) => (
                                <span
                                  key={role.role}
                                  className="badge badge-blue"
                                >
                                  {role.role}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="whitespace-nowrap">
                            <span className={`badge ${
                              user.status === 'active' ? 'badge-green' :
                              user.status === 'inactive' ? 'badge-gray' :
                              user.status === 'locked' ? 'badge-red' :
                              user.status === 'suspended' ? 'badge-yellow' :
                              'badge-gray'
                            }`}>
                              {user.status}
                            </span>
                          </td>
                          <td className="whitespace-nowrap text-right text-sm font-medium">
                            <div className="flex space-x-2">
                              <button
                                onClick={() => handleEditUser(user)}
                                className="sa-btn sa-btn-ghost"
                                title="Edit"
                              >
                                Edit
                              </button>

                              {user.status !== 'active' ? (
                                <button
                                  onClick={() => handleStatusUpdate(user.user_id, 'active')}
                                  className="sa-btn sa-btn-success"
                                  title="Activate"
                                >
                                  Activate
                                </button>
                              ) : (
                                <button
                                  onClick={() => handleStatusUpdate(user.user_id, 'inactive')}
                                  className="sa-btn sa-btn-outline"
                                  title="Deactivate"
                                >
                                  Deactivate
                                </button>
                              )}

                              <button
                                onClick={() => handleDeleteUser(user)}
                                className="sa-btn sa-btn-danger"
                                title="Delete"
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={6} className="px-6 py-4 text-center">
                          No users found
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              <div className="bg-white px-4 py-3 flex items-center justify-between border-t border-gray-200 sm:px-6">
                <div className="flex-1 flex justify-between sm:hidden">
                  <button
                    onClick={() => setPagination(prev => ({ ...prev, page: Math.max(1, prev.page - 1) }))}
                    disabled={pagination.page === 1}
                    className="relative inline-flex items-center px-4 py-2 border border-gray-300 text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50"
                  >
                    Previous
                  </button>
                  <button
                    onClick={() => setPagination(prev => ({ ...prev, page: prev.page + 1 }))}
                    disabled={pagination.page * pagination.pageSize >= pagination.total}
                    className="ml-3 relative inline-flex items-center px-4 py-2 border border-gray-300 text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50"
                  >
                    Next
                  </button>
                </div>
                <div className="hidden sm:flex-1 sm:flex sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm text-gray-700">
                      Showing <span className="font-medium">{Math.min((pagination.page - 1) * pagination.pageSize + 1, pagination.total)}</span> to <span className="font-medium">{Math.min(pagination.page * pagination.pageSize, pagination.total)}</span> of{' '}
                      <span className="font-medium">{pagination.total}</span> results
                    </p>
                  </div>
                  <div>
                    <nav className="relative z-0 inline-flex rounded-md shadow-sm -space-x-px" aria-label="Pagination">
                      <button
                        onClick={() => setPagination(prev => ({ ...prev, page: Math.max(1, prev.page - 1) }))}
                        disabled={pagination.page === 1}
                        className="relative inline-flex items-center px-2 py-2 rounded-l-md border border-gray-300 bg-white text-sm font-medium text-gray-500 hover:bg-gray-50"
                      >
                        Previous
                      </button>
                      {/* Page numbers */}
                      {[...Array(Math.min(5, Math.ceil(pagination.total / pagination.pageSize)))].map((_, i) => {
                        const pageNum = i + 1;
                        return (
                          <button
                            key={i}
                            onClick={() => setPagination(prev => ({ ...prev, page: pageNum }))}
                            className={`relative inline-flex items-center px-4 py-2 border text-sm font-medium ${
                              pageNum === pagination.page
                                ? 'z-10 bg-blue-50 border-blue-500 text-blue-600'
                                : 'bg-white border-gray-300 text-gray-500 hover:bg-gray-50'
                            }`}
                          >
                            {pageNum}
                          </button>
                        );
                      })}
                      <button
                        onClick={() => setPagination(prev => ({ ...prev, page: prev.page + 1 }))}
                        disabled={pagination.page * pagination.pageSize >= pagination.total}
                        className="relative inline-flex items-center px-2 py-2 rounded-r-md border border-gray-300 bg-white text-sm font-medium text-gray-500 hover:bg-gray-50"
                      >
                        Next
                      </button>
                    </nav>
                  </div>
                </div>
              </div>
            </div>

            {/* Create User Modal */}
            {showCreateModal && (
              <div className="modal-overlay">
                <div className="modal-container">
                  <h2 className="modal-header">Create New User</h2>

                  <form onSubmit={handleCreateUser}>
                    <div className="modal-form-grid">
                      <div className="modal-form-field">
                        <label className="modal-form-label">School ID</label>
                        <input
                          type="text"
                          className="sa-input"
                          required
                          value={newUser.school_id}
                          onChange={e => setNewUser(prev => ({ ...prev, school_id: e.target.value }))}
                        />
                      </div>

                      <div className="modal-form-field">
                        <label className="modal-form-label">Username</label>
                        <input
                          type="text"
                          className="sa-input"
                          required
                          value={newUser.username}
                          onChange={e => setNewUser(prev => ({ ...prev, username: e.target.value }))}
                        />
                      </div>

                      <div className="modal-form-field">
                        <label className="modal-form-label">Email</label>
                        <input
                          type="email"
                          className="sa-input"
                          required
                          value={newUser.email}
                          onChange={e => setNewUser(prev => ({ ...prev, email: e.target.value }))}
                        />
                      </div>

                      <div className="modal-form-field">
                        <label className="modal-form-label">Password</label>
                        <input
                          type="password"
                          className="sa-input"
                          required
                          value={newUser.password}
                          onChange={e => setNewUser(prev => ({ ...prev, password: e.target.value }))}
                        />
                      </div>

                      <div className="modal-form-field">
                        <label className="modal-form-label">Last Name</label>
                        <input
                          type="text"
                          className="sa-input"
                          required
                          value={newUser.last_name}
                          onChange={e => setNewUser(prev => ({ ...prev, last_name: e.target.value }))}
                        />
                      </div>

                      <div className="modal-form-field">
                        <label className="modal-form-label">First Name</label>
                        <input
                          type="text"
                          className="sa-input"
                          required
                          value={newUser.first_name}
                          onChange={e => setNewUser(prev => ({ ...prev, first_name: e.target.value }))}
                        />
                      </div>

                      <div className="modal-form-field">
                        <label className="modal-form-label">Middle Name</label>
                        <input
                          type="text"
                          className="sa-input"
                          value={newUser.middle_name}
                          onChange={e => setNewUser(prev => ({ ...prev, middle_name: e.target.value }))}
                        />
                      </div>

                      <div className="modal-form-field">
                        <label className="modal-form-label">Status</label>
                        <select
                          className="sa-input"
                          value={newUser.status}
                          onChange={e => setNewUser(prev => ({ ...prev, status: e.target.value }))}
                        >
                          {USER_STATUSES.map(status => (
                            <option key={status} value={status}>
                              {status.charAt(0).toUpperCase() + status.slice(1)}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="modal-form-field">
                      <label className="modal-form-label">Role</label>
                      <div className="mt-2 flex flex-wrap gap-4">
                        {USER_ROLES.map(role => (
                          <div key={role} className="flex items-center">
                            <input
                              type="radio"
                              id={`role-${role}`}
                              name="userRole"
                              checked={newUser.roles.includes(role)}
                              onChange={() => handleRoleChange(role)}
                              className="h-4 w-4 text-blue-600 border-gray-300 rounded"
                            />
                            <label htmlFor={`role-${role}`} className="ml-2 text-sm text-gray-700">
                              {role.charAt(0).toUpperCase() + role.slice(1)}
                            </label>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="modal-footer">
                      <button
                        type="button"
                        onClick={() => setShowCreateModal(false)}
                        className="sa-btn sa-btn-cancel"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="sa-btn sa-btn-primary"
                      >
                        Create User
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {/* Edit User Modal */}
            {showEditModal && (
              <div className="modal-overlay">
                <div className="modal-container">
                  <h2 className="modal-header">Edit User</h2>

                  <form onSubmit={handleUpdateUser}>
                    <div className="modal-form-grid">
                      <div className="modal-form-field">
                        <label className="modal-form-label">School ID</label>
                        <input
                          type="text"
                          className="sa-input"
                          required
                          value={editUser.school_id}
                          onChange={e => setEditUser(prev => ({ ...prev, school_id: e.target.value }))}
                        />
                      </div>

                      <div className="modal-form-field">
                        <label className="modal-form-label">Username</label>
                        <input
                          type="text"
                          className="sa-input"
                          required
                          value={editUser.username}
                          onChange={e => setEditUser(prev => ({ ...prev, username: e.target.value }))}
                        />
                      </div>

                      <div className="modal-form-field">
                        <label className="modal-form-label">Last Name</label>
                        <input
                          type="text"
                          className="sa-input"
                          required
                          value={editUser.last_name}
                          onChange={e => setEditUser(prev => ({ ...prev, last_name: e.target.value }))}
                        />
                      </div>

                      <div className="modal-form-field">
                        <label className="modal-form-label">First Name</label>
                        <input
                          type="text"
                          className="sa-input"
                          required
                          value={editUser.first_name}
                          onChange={e => setEditUser(prev => ({ ...prev, first_name: e.target.value }))}
                        />
                      </div>

                      <div className="modal-form-field">
                        <label className="modal-form-label">Middle Name</label>
                        <input
                          type="text"
                          className="sa-input"
                          value={editUser.middle_name}
                          onChange={e => setEditUser(prev => ({ ...prev, middle_name: e.target.value }))}
                        />
                      </div>

                      <div className="modal-form-field">
                        <label className="modal-form-label">Status</label>
                        <select
                          className="sa-input"
                          value={editUser.status}
                          onChange={e => setEditUser(prev => ({ ...prev, status: e.target.value }))}
                        >
                          {USER_STATUSES.map(status => (
                            <option key={status} value={status}>
                              {status.charAt(0).toUpperCase() + status.slice(1)}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="modal-footer">
                      <button
                        type="button"
                        onClick={() => setShowEditModal(false)}
                        className="sa-btn sa-btn-cancel"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="sa-btn sa-btn-primary"
                      >
                        Update User
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}

      {/* Import Modal */}
      {showImportModal && (
        <div className="modal-overlay" onClick={(e) => {
          if (e.target === e.currentTarget) {
            setShowImportModal(false);
          }
        }}>
          <div className="modal-container">
            {/* Modal Header */}
            <div className="card-header">
              <div className="flex justify-between items-center">
                <h3 className="card-title">Import Data</h3>
                <button
                  onClick={() => {
                    setShowImportModal(false);
                    setImportFile(null);
                    setImportError('');
                    setImportSuccess('');
                    setMappingStep('upload');
                    setCsvHeaders([]);
                    setCsvPreview([]);
                    setColumnMapping({});
                    setSelectedTermForImport('');
                    setSelectedDepartmentForImport('');
                  }}
                  className="text-gray-400 hover:text-gray-600 text-xl font-bold"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Modal Content */}
            <div className="card-body">
              {/* University Selection Validation */}
              {!selectedUniversity && (
                <div className="period-error-message mb-4">
                  ❌ Please select a university first before importing data.
                </div>
              )}

              {/* Step Indicator */}
              {selectedUniversity && (
                <div className="step-indicator">
                {/* Step 1 */}
                <div className="step-item">
                  <div className={`step-circle ${
                    mappingStep === 'upload' ? 'active' : 
                    mappingStep === 'mapping' || mappingStep === 'preview' ? 'completed' : 'pending'
                  }`}>
                    1
                  </div>
                  <span className={`step-label ${
                    mappingStep === 'upload' ? 'active' : 
                    mappingStep === 'mapping' || mappingStep === 'preview' ? 'completed' : 'pending'
                  }`}>
                    Upload
                  </span>
                </div>
                
                {/* Connector 1 */}
                <div className={`step-connector ${
                  mappingStep === 'mapping' || mappingStep === 'preview' ? 'completed' : 'pending'
                }`}></div>
                
                {/* Step 2 */}
                <div className="step-item">
                  <div className={`step-circle ${
                    mappingStep === 'mapping' ? 'active' : 
                    mappingStep === 'preview' ? 'completed' : 'pending'
                  }`}>
                    2
                  </div>
                  <span className={`step-label ${
                    mappingStep === 'mapping' ? 'active' : 
                    mappingStep === 'preview' ? 'completed' : 'pending'
                  }`}>
                    Map Columns
                  </span>
                </div>
                
                {/* Connector 2 */}
                <div className={`step-connector ${
                  mappingStep === 'preview' ? 'completed' : 'pending'
                }`}></div>
                
                {/* Step 3 */}
                <div className="step-item">
                  <div className={`step-circle ${
                    mappingStep === 'preview' ? 'active' : 'pending'
                  }`}>
                    3
                  </div>
                  <span className={`step-label ${
                    mappingStep === 'preview' ? 'active' : 'pending'
                  }`}>
                    Import
                  </span>
                </div>
              </div>
              )}

              {selectedUniversity && (
                <>
               {/* Universal Import - No type selection needed */}
               <div className="form-group">
                 <div className="card">
                   <div className="card-header">
                     <h4 className="card-title flex items-center gap-2">
                       <span className="text-2xl">📊</span>
                       Universal CSV Import
                     </h4>
                   </div>
                   <div className="card-body">
                     <div className="mb-3 p-3 bg-blue-50 border border-blue-200 rounded-lg">
                       <p className="text-blue-800 text-sm font-medium">
                         📍 Importing to: <span className="font-semibold">{universities.find(u => u.id === selectedUniversity)?.name || 'Unknown University'}</span>
                       </p>
                     </div>
                     <p className="text-gray-600 text-sm leading-relaxed">
                       Import any CSV format with manual column mapping. Supports student enrollments, 
                       faculty assignments, and subject data in one unified import process.
                     </p>
                     <div className="mt-3 flex flex-wrap gap-2">
                       <span className="px-2 py-1 bg-green-100 text-green-800 text-xs rounded-full">Student Enrollments</span>
                       <span className="px-2 py-1 bg-blue-100 text-blue-800 text-xs rounded-full">Faculty Assignments</span>
                       <span className="px-2 py-1 bg-purple-100 text-purple-800 text-xs rounded-full">Subject Data</span>
                     </div>
                   </div>
                 </div>
               </div>

              {/* Step 1: File Upload */}
              {mappingStep === 'upload' && (
                <>
                  <div className="form-group">
                    <label className="form-label">CSV File</label>
                    <input
                      type="file"
                      accept=".csv"
                      onChange={handleFileUpload}
                      className="form-input"
                    />
                    <p className="text-xs text-gray-500 mt-1">
                      Upload any CSV format - you'll manually map the columns in the next step
                    </p>
                  </div>

                  <div className="form-group">
                    <button
                      type="button"
                      onClick={downloadTemplate}
                      className="secondary-button w-full"
                    >
                      📄 Download Sample Template
                    </button>
                  </div>
                </>
              )}

              {/* Step 2: Column Mapping */}
              {mappingStep === 'mapping' && csvHeaders.length > 0 && (
                <div>
                  <h4 className="section-title">Map Your CSV Columns</h4>
                  

                   {/* School Term Selection */}
                   <div className="form-group">
                     <label className="form-label">
                       Select School Term <span className="required-marker">*</span>
                     </label>
                     <select
                       value={selectedTermForImport}
                       onChange={(e) => setSelectedTermForImport(Number(e.target.value))}
                       className="form-select"
                     >
                       <option value="">Choose a school term...</option>
                       {schoolTerms.map((term) => (
                         <option key={term.school_term_id} value={term.school_term_id}>
                           {term.school_year} - {term.semester} ({term.teaching_modality})
                         </option>
                       ))}
                     </select>
                     <small className="text-gray-500">
                       Select the school term where you want to import the data
                     </small>
                   </div>

                   {/* Department Selection */}
                   <div className="form-group">
                     <label className="form-label">
                       Select Department <span className="required-marker">*</span>
                     </label>
                     <select
                       value={selectedDepartmentForImport}
                       onChange={(e) => setSelectedDepartmentForImport(Number(e.target.value))}
                       className="form-select"
                     >
                       <option value="">Choose a department...</option>
                       {departments.map((dept) => (
                         <option key={dept.major_department_id} value={dept.major_department_id}>
                           {dept.name} {dept.acronym && `(${dept.acronym})`}
                         </option>
                       ))}
                     </select>
                     <small className="text-gray-500">
                       Select the department where you want to import the data
                     </small>
                   </div>
                  
                  <div className="space-y-3">
                    {getRequiredFields().map((field, index) => (
                      <div key={`field-${field.key}-${index}`} className="form-group">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <label className="form-label">
                              {field.label} <span className="required-marker">*</span>
                            </label>
                            <p className="text-xs text-gray-500">{field.description}</p>
                          </div>
                          <div>
                            <select
                              value={columnMapping[field.key] || ''}
                              onChange={(e) => setColumnMapping(prev => ({
                                ...prev,
                                [field.key]: e.target.value
                              }))}
                              className="form-select"
                            >
                              <option value="">Select column...</option>
                              {csvHeaders.map((header) => (
                                <option key={header} value={header}>
                                  {header}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  
                  <div className="form-group">
                    <button
                      type="button"
                      onClick={() => setMappingStep('preview')}
                       disabled={
                         !Object.values(columnMapping).every(v => v) || 
                         !selectedTermForImport || 
                         !selectedDepartmentForImport
                       }
                      className="primary-button w-full disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Preview Data
                    </button>
                  </div>
                </div>
              )}

              {/* Step 3: Preview */}
              {mappingStep === 'preview' && csvPreview.length > 0 && (
                <div>
                  <h4 className="section-title">Preview Mapped Data</h4>
                  <div className="overflow-x-auto">
                    <table className="evaluation-table">
                      <thead>
                        <tr>
                        {Object.entries(columnMapping).map(([systemField], idx) => (
                          <th key={`header-${systemField}-${idx}`}>
                            {systemField}
                          </th>
                        ))}
                        </tr>
                      </thead>
                      <tbody>
                        {csvPreview.map((row, index) => (
                          <tr key={`row-${index}`}>
                            {Object.entries(columnMapping).map(([systemField, csvField], idx) => (
                              <td key={`cell-${index}-${systemField}-${idx}`}>
                                {row[csvField] || '-'}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  
                  <div className="flex gap-2 mt-4">
                    <button
                      type="button"
                      onClick={() => setMappingStep('mapping')}
                      className="secondary-button"
                    >
                      Back to Mapping
                    </button>
                    <button
                      type="button"
                      onClick={handleImportSubmit}
                      disabled={importLoading}
                      className="primary-button disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {importLoading ? 'Importing...' : 'Import Data'}
                    </button>
                  </div>
                </div>
              )}

              {/* Error/Success Messages */}
              {importError && (
                <div className="period-error-message">
                  {importError}
                </div>
              )}

              {importSuccess && (
                <div className="period-success-message">
                  {importSuccess}
                </div>
              )}
              </>
              )}
            </div>

            {/* Modal Footer */}
            <div className="card-header">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setShowImportModal(false);
                    setImportFile(null);
                    setImportError('');
                    setImportSuccess('');
                    setMappingStep('upload');
                    setCsvHeaders([]);
                    setCsvPreview([]);
                    setColumnMapping({});
                    setSelectedTermForImport('');
                    setSelectedDepartmentForImport('');
                  }}
                  className="secondary-button"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

            {/* Delete Confirmation Modal (First Warning) */}
            {showDeleteConfirmation && userToDelete && (
              <div className="modal-overlay">
                <div className="modal-container">
                  <h2 className="modal-header text-red-600">Delete User - First Warning</h2>

                  <div className="p-4">
                    <div className="mb-4">
                      <p className="mb-4 text-lg">
                        Are you sure you want to delete this user?
                      </p>
                      <p className="mb-2">
                        <span className="font-semibold">Name:</span> {userToDelete.last_name}, {userToDelete.first_name}
                      </p>
                      <p className="mb-2">
                        <span className="font-semibold">Username:</span> {userToDelete.username}
                      </p>
                    </div>

                    <p className="bg-yellow-100 border border-yellow-300 p-3 rounded mb-4">
                      <strong>Warning:</strong> This action will permanently delete the user from the database. This cannot be undone.
                    </p>

                    <div className="flex justify-end space-x-4">
                      <button
                        type="button"
                        onClick={() => {
                          setShowDeleteConfirmation(false);
                          setUserToDelete(null);
                        }}
                        className="sa-btn sa-btn-cancel"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleFirstDeleteConfirm}
                        disabled={!deleteButtonEnabled}
                        className={`sa-btn sa-btn-danger ${!deleteButtonEnabled ? 'opacity-50 cursor-not-allowed' : ''}`}
                      >
                        {deleteButtonEnabled ? 'Confirm Delete' : 'Please wait...'}
                      </button>
                    </div>

                    {!deleteButtonEnabled && (
                      <p className="mt-3 text-sm text-gray-600 text-center">
                        Please wait 5 seconds before confirming...
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Delete Confirmation Modal (Second Warning) */}
            {showSecondDeleteConfirmation && userToDelete && (
              <div className="modal-overlay">
                <div className="modal-container">
                  <h2 className="modal-header text-red-600">Delete User - Final Confirmation</h2>

                  <div className="p-4">
                    <div className="mb-4">
                      <p className="mb-4 text-lg">
                        <strong>THIS IS YOUR FINAL WARNING</strong>
                      </p>
                      <p className="mb-4">
                        You are about to delete the following user:
                      </p>
                      <p className="mb-2">
                        <span className="font-semibold">Name:</span> {userToDelete.last_name}, {userToDelete.first_name}
                      </p>
                      <p className="mb-2">
                        <span className="font-semibold">Username:</span> {userToDelete.username}
                      </p>
                    </div>

                    <p className="bg-red-100 border border-red-300 p-3 rounded mb-4">
                      <strong>Final Warning:</strong> You are about to permanently delete this user. ALL user data will be deleted from the database and CANNOT be recovered. Are you absolutely sure you want to proceed?
                    </p>

                    <div className="flex justify-end space-x-4">
                      <button
                        type="button"
                        onClick={() => {
                          setShowSecondDeleteConfirmation(false);
                          setUserToDelete(null);
                        }}
                        className="sa-btn sa-btn-cancel"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleFinalDeleteConfirm}
                        className="sa-btn sa-btn-danger"
                      >
                        Yes, Delete This User
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="sa-card text-center">
            <p className="text-gray-600">Please select a university to manage users.</p>
          </div>
        )}
        </div>
    </SuperAdminLayout>
  );
};

export default SuperAdminUserManagement;