import React, { useState, useEffect } from 'react';
import SuperAdminLayout from '../components/SuperAdminLayout';
import { 
  getRegistrationRequests, 
  getRegistrationRequest, 
  updateRegistrationStatus,
  createRegistrationRequest,
  uploadSupportingDocuments,
  uploadImportFile
} from '../services/superadmin';
import '../styles/Modal.css';
import '../styles/SuperAdmin.css';
// Icons have been replaced with text/HTML elements

interface SuperAdminUniversitiesProps {
  onNavigate: (page: string) => void;
  activePage: string;
  onLogout: () => void;
  username: string;
}

const SuperAdminUniversities: React.FC<SuperAdminUniversitiesProps> = ({ onNavigate, activePage, onLogout, username }) => {
  const [requests, setRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedRequest, setSelectedRequest] = useState<any>(null);
  const [filter, setFilter] = useState<string>('');
  const [pagination, setPagination] = useState({ page: 1, pageSize: 10, total: 0 });
  const [showViewModal, setShowViewModal] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [statusNote, setStatusNote] = useState('');
  
  // We now receive these from props
  const [newRequest, setNewRequest] = useState({
    university_name: '',
    acronym: '',
    street: '',
    barangay: '',
    city: '',
    province: '',
    postal_code: '',
    region: '',
    contact_email: '',
    contact_person_name: '',
    contact_person_position: '',
    contact_person_email: '',
  });
  const [supportingDocsFile, setSupportingDocsFile] = useState<File | null>(null);
  const [importDataFile, setImportDataFile] = useState<File | null>(null);
  
  // Load registration requests
  useEffect(() => {
    loadRequests();
  }, [filter, pagination.page, pagination.pageSize]);

  // Function to load requests
  const loadRequests = async () => {
    setLoading(true);
    try {
      const params = {
        status: filter || undefined,
        page: pagination.page,
        page_size: pagination.pageSize
      };
      
      const data = await getRegistrationRequests(params);
      setRequests(data.items || []);
      setPagination(prev => ({ ...prev, total: data.total || 0 }));
    } catch (error) {
      console.error('Error loading registration requests:', error);
    } finally {
      setLoading(false);
    }
  };

  // Function to load a specific request
  const loadRequestDetails = async (requestId: number) => {
    try {
      const data = await getRegistrationRequest(requestId);
      setSelectedRequest(data);
      setShowViewModal(true);
    } catch (error) {
      console.error('Error loading request details:', error);
      alert('Failed to load request details. Please try again.');
    }
  };

  // Function to update request status
  const handleStatusUpdate = async (requestId: number, status: string) => {
    try {
      await updateRegistrationStatus(requestId, status, statusNote);
      setStatusNote('');
      setShowViewModal(false);
      loadRequests();
    } catch (error) {
      console.error('Error updating request status:', error);
      alert('Failed to update request status. Please try again.');
    }
  };

  // Function to handle create request form submission
  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    
    try {
      const response = await createRegistrationRequest(newRequest);
      const requestId = response.registration_request_id;
      
      // Upload supporting documents if available
      if (supportingDocsFile) {
        await uploadSupportingDocuments(requestId, supportingDocsFile);
      }
      
      // Upload import file if available
      if (importDataFile) {
        await uploadImportFile(requestId, importDataFile);
      }
      
      // Reset form and close modal
      setNewRequest({
        university_name: '',
        acronym: '',
        street: '',
        barangay: '',
        city: '',
        province: '',
        postal_code: '',
        region: '',
        contact_email: '',
        contact_person_name: '',
        contact_person_position: '',
        contact_person_email: '',
      });
      setSupportingDocsFile(null);
      setImportDataFile(null);
      setShowCreateModal(false);
      
      // Reload requests
      loadRequests();
    } catch (error) {
      console.error('Error creating registration request:', error);
      alert('Failed to create registration request. Please try again.');
    }
  };

  // Format date for display
  const formatDate = (dateString: string) => {
    if (!dateString) return 'N/A';
    const date = new Date(dateString);
    return date.toLocaleDateString() + ' ' + date.toLocaleTimeString();
  };


  return (
    <SuperAdminLayout 
      pageTitle="University Registrations"
      activePage={activePage}
      onNavigate={onNavigate}
      onLogout={onLogout}
      username={username}
    >
      <div className="sa-page">
          {/* Action buttons */}
          <div className="sa-toolbar">
            <div className="sa-toolbar-left">
              <button
                onClick={() => setShowCreateModal(true)}
                className="sa-btn sa-btn-primary"
              >
                Create Registration
              </button>
            </div>
            
            <div className="sa-toolbar-right">
              <select
                className="sa-input"
                value={filter}
                onChange={e => setFilter(e.target.value)}
              >
                <option value="">All Statuses</option>
                <option value="submitted">Submitted</option>
                <option value="in review">In Review</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
                <option value="cancelled">Cancelled</option>
              </select>
              
              <button
                onClick={loadRequests}
                className="sa-btn sa-btn-ghost"
                title="Refresh"
              >
                Refresh
              </button>
            </div>
          </div>
        
          {/* Requests table */}
          <div className="sa-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="sa-table">
                <thead className="bg-gray-50">
                  <tr>
                    <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      University
                    </th>
                    <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Contact
                    </th>
                    <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Status
                    </th>
                    <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Submitted Date
                    </th>
                    <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={5} className="px-6 py-4 text-center">
                        Loading...
                      </td>
                    </tr>
                  ) : requests.length > 0 ? (
                    requests.map(request => (
                      <tr key={request.registration_request_id}>
                        <td className="whitespace-nowrap">
                          <div className="flex items-center">
                            <div className="flex-shrink-0 h-10 w-10 bg-gray-200 rounded-full flex items-center justify-center">
                              🏢
                            </div>
                            <div className="ml-4">
                              <div className="text-sm font-medium text-gray-900">{request.university_name}</div>
                              <div className="text-sm text-gray-500">{request.acronym}</div>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap">
                          <div className="text-sm text-gray-900">{request.contact_person_name}</div>
                          <div className="text-sm text-gray-500">{request.contact_email}</div>
                        </td>
                        <td className="whitespace-nowrap">
                          <span className={`badge ${
                            request.status === 'submitted' ? 'badge-yellow' :
                            request.status === 'in review' ? 'badge-blue' :
                            request.status === 'approved' ? 'badge-green' :
                            request.status === 'rejected' ? 'badge-red' :
                            'badge-gray'
                          }`}>
                            {request.status}
                          </span>
                        </td>
                        <td className="whitespace-nowrap text-sm text-gray-500">
                          {formatDate(request.submitted_at)}
                        </td>
                        <td className="whitespace-nowrap text-right text-sm font-medium">
                          <button
                            onClick={() => loadRequestDetails(request.registration_request_id)}
                            className="sa-btn sa-btn-ghost"
                            title="View Details"
                          >
                            View
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="px-6 py-4 text-center">
                        No registration requests found
                      </td>
                    </tr>
                  )}
              </tbody>
            </table>
          </div>
          
            {/* Pagination */}
            {requests.length > 0 && (
              <div className="bg-white px-4 py-3 flex items-center justify-between border-t border-gray-200 sm:px-6">
                <div className="flex-1 flex justify-between sm:hidden">
                  <button
                    onClick={() => setPagination(prev => ({ ...prev, page: Math.max(1, prev.page - 1) }))}
                    disabled={pagination.page === 1}
                    className="sa-btn sa-btn-outline"
                  >
                    Previous
                  </button>
                  <button
                    onClick={() => setPagination(prev => ({ ...prev, page: prev.page + 1 }))}
                    disabled={pagination.page * pagination.pageSize >= pagination.total}
                    className="sa-btn sa-btn-outline"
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
                        className="sa-btn sa-btn-outline"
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
                            className={`sa-btn ${
                              pageNum === pagination.page
                                ? 'sa-btn-primary'
                                : 'sa-btn-outline'
                            }`}
                          >
                            {pageNum}
                          </button>
                        );
                      })}
                      <button
                        onClick={() => setPagination(prev => ({ ...prev, page: prev.page + 1 }))}
                        disabled={pagination.page * pagination.pageSize >= pagination.total}
                        className="sa-btn sa-btn-outline"
                      >
                        Next
                      </button>
                  </nav>
                </div>
              </div>
            </div>
          )}
        </div>
        
        {/* View Request Modal */}
        {showViewModal && selectedRequest && (
          <div className="modal-overlay">
            <div className="modal-container">
              <h2 className="modal-header">University Registration Request</h2>
              
              <div className="space-y-6">
                {/* Basic Info */}
                <div>
                  <h3 className="text-lg font-medium text-gray-800">University Information</h3>
                  <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <p className="text-sm font-medium text-gray-500">University Name</p>
                      <p className="text-base">{selectedRequest.university_name}</p>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-gray-500">Acronym</p>
                      <p className="text-base">{selectedRequest.acronym}</p>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-gray-500">Address</p>
                      <p className="text-base">
                        {selectedRequest.street && `${selectedRequest.street}, `}
                        {selectedRequest.barangay && `${selectedRequest.barangay}, `}
                        {selectedRequest.city && `${selectedRequest.city}, `}
                        {selectedRequest.province && `${selectedRequest.province}`}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-gray-500">Region/Postal Code</p>
                      <p className="text-base">
                        {selectedRequest.region}
                        {selectedRequest.postal_code && `, ${selectedRequest.postal_code}`}
                      </p>
                    </div>
                  </div>
                </div>
                
                {/* Contact Info */}
                <div>
                  <h3 className="text-lg font-medium text-gray-800">Contact Information</h3>
                  <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <p className="text-sm font-medium text-gray-500">Contact Person</p>
                      <p className="text-base">{selectedRequest.contact_person_name}</p>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-gray-500">Position</p>
                      <p className="text-base">{selectedRequest.contact_person_position}</p>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-gray-500">University Email</p>
                      <p className="text-base">{selectedRequest.contact_email}</p>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-gray-500">Contact Person Email</p>
                      <p className="text-base">{selectedRequest.contact_person_email}</p>
                    </div>
                  </div>
                </div>
                
                {/* Documents */}
                <div>
                  <h3 className="text-lg font-medium text-gray-800">Documents</h3>
                  <div className="mt-2 grid grid-cols-1 gap-4">
                    <div>
                      <p className="text-sm font-medium text-gray-500">Supporting Documents</p>
                      <p className="text-base">
                        {selectedRequest.supporting_documents_path ? (
                          <span className="text-blue-600">
                            {selectedRequest.supporting_documents_path}
                          </span>
                        ) : (
                          <span className="text-gray-500 italic">No documents uploaded</span>
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-gray-500">Import Data File</p>
                      <p className="text-base">
                        {selectedRequest.initial_import_file_path ? (
                          <span className="text-blue-600">
                            {selectedRequest.initial_import_file_path}
                          </span>
                        ) : (
                          <span className="text-gray-500 italic">No import file uploaded</span>
                        )}
                      </p>
                    </div>
                  </div>
                </div>
                
                {/* Status Info */}
                <div>
                  <h3 className="text-lg font-medium text-gray-800">Status</h3>
                  <div className="mt-2 grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <p className="text-sm font-medium text-gray-500">Current Status</p>
                      <p className="text-base">
                        <span className={`badge ${
                          selectedRequest.status === 'submitted' ? 'badge-yellow' :
                          selectedRequest.status === 'in review' ? 'badge-blue' :
                          selectedRequest.status === 'approved' ? 'badge-green' :
                          selectedRequest.status === 'rejected' ? 'badge-red' :
                          'badge-gray'
                        }`}>
                          {selectedRequest.status}
                        </span>
                      </p>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-gray-500">Submitted Date</p>
                      <p className="text-base">{formatDate(selectedRequest.submitted_at)}</p>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-gray-500">Reviewed Date</p>
                      <p className="text-base">{formatDate(selectedRequest.reviewed_at)}</p>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-gray-500">Approved Date</p>
                      <p className="text-base">{formatDate(selectedRequest.approved_at)}</p>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-gray-500">Rejected Date</p>
                      <p className="text-base">{formatDate(selectedRequest.rejected_at)}</p>
                    </div>
                  </div>
                </div>
                
                {/* Action Buttons */}
                <div className="border-t pt-4">
                  <h3 className="text-lg font-medium text-gray-800">Actions</h3>
                  
                  {selectedRequest.status === 'submitted' && (
                    <div className="mt-3 space-y-4">
                      <div>
                        <label className="block text-sm font-medium text-gray-700">Status Note</label>
                        <textarea
                          className="sa-input"
                          rows={3}
                          value={statusNote}
                          onChange={e => setStatusNote(e.target.value)}
                          placeholder="Add a note about this status change..."
                        />
                      </div>
                      
                      <div className="flex space-x-3">
                        <button
                          onClick={() => handleStatusUpdate(selectedRequest.registration_request_id, 'in review')}
                          className="sa-btn sa-btn-primary"
                        >
                          Mark as In Review
                        </button>
                        <button
                          onClick={() => handleStatusUpdate(selectedRequest.registration_request_id, 'approved')}
                          className="sa-btn sa-btn-success"
                        >
                          Approve
                        </button>
                        <button
                          onClick={() => handleStatusUpdate(selectedRequest.registration_request_id, 'rejected')}
                          className="sa-btn sa-btn-danger"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  )}
                  
                  {selectedRequest.status === 'in review' && (
                    <div className="mt-3 space-y-4">
                      <div>
                        <label className="block text-sm font-medium text-gray-700">Status Note</label>
                        <textarea
                          className="sa-input"
                          rows={3}
                          value={statusNote}
                          onChange={e => setStatusNote(e.target.value)}
                          placeholder="Add a note about this status change..."
                        />
                      </div>
                      
                      <div className="flex space-x-3">
                        <button
                          onClick={() => handleStatusUpdate(selectedRequest.registration_request_id, 'approved')}
                          className="sa-btn sa-btn-success"
                        >
                          Approve
                        </button>
                        <button
                          onClick={() => handleStatusUpdate(selectedRequest.registration_request_id, 'rejected')}
                          className="sa-btn sa-btn-danger"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  )}
                  
                  <div className="modal-footer">
                    <button
                      onClick={() => setShowViewModal(false)}
                      className="sa-btn sa-btn-cancel"
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
        
        {/* Create Request Modal */}
        {showCreateModal && (
          <div className="modal-overlay">
            <div className="modal-container">
              <h2 className="modal-header">Create University Registration</h2>
              
              <form onSubmit={handleCreateRequest}>
                {/* University Information */}
                <div className="modal-form-field">
                  <h3 className="font-medium text-gray-800 mb-3">University Information</h3>
                  <div className="modal-form-grid">
                    <div className="modal-form-field">
                      <label className="modal-form-label">University Name</label>
                      <input
                        type="text"
                        className="sa-input"
                        required
                        value={newRequest.university_name}
                        onChange={e => setNewRequest(prev => ({ ...prev, university_name: e.target.value }))}
                      />
                    </div>
                    <div className="modal-form-field">
                      <label className="modal-form-label">Acronym</label>
                      <input
                        type="text"
                        className="sa-input"
                        required
                        value={newRequest.acronym}
                        onChange={e => setNewRequest(prev => ({ ...prev, acronym: e.target.value }))}
                      />
                    </div>
                    <div className="modal-form-field">
                      <label className="modal-form-label">Street</label>
                      <input
                        type="text"
                        className="sa-input"
                        value={newRequest.street}
                        onChange={e => setNewRequest(prev => ({ ...prev, street: e.target.value }))}
                      />
                    </div>
                    <div className="modal-form-field">
                      <label className="modal-form-label">Barangay</label>
                      <input
                        type="text"
                        className="sa-input"
                        required
                        value={newRequest.barangay}
                        onChange={e => setNewRequest(prev => ({ ...prev, barangay: e.target.value }))}
                      />
                    </div>
                    <div className="modal-form-field">
                      <label className="modal-form-label">City</label>
                      <input
                        type="text"
                        className="sa-input"
                        required
                        value={newRequest.city}
                        onChange={e => setNewRequest(prev => ({ ...prev, city: e.target.value }))}
                      />
                    </div>
                    <div className="modal-form-field">
                      <label className="modal-form-label">Province</label>
                      <input
                        type="text"
                        className="sa-input"
                        value={newRequest.province}
                        onChange={e => setNewRequest(prev => ({ ...prev, province: e.target.value }))}
                      />
                    </div>
                    <div className="modal-form-field">
                      <label className="modal-form-label">Postal Code</label>
                      <input
                        type="text"
                        className="sa-input"
                        value={newRequest.postal_code}
                        onChange={e => setNewRequest(prev => ({ ...prev, postal_code: e.target.value }))}
                      />
                    </div>
                    <div className="modal-form-field">
                      <label className="modal-form-label">Region</label>
                      <input
                        type="text"
                        className="sa-input"
                        value={newRequest.region}
                        onChange={e => setNewRequest(prev => ({ ...prev, region: e.target.value }))}
                      />
                    </div>
                  </div>
                </div>
                
                {/* Contact Information */}
                <div className="modal-form-field">
                  <h3 className="font-medium text-gray-800 mb-3">Contact Information</h3>
                  <div className="modal-form-grid">
                    <div className="modal-form-field">
                      <label className="modal-form-label">University Email</label>
                      <input
                        type="email"
                        className="sa-input"
                        required
                        value={newRequest.contact_email}
                        onChange={e => setNewRequest(prev => ({ ...prev, contact_email: e.target.value }))}
                      />
                    </div>
                    <div className="modal-form-field">
                      <label className="modal-form-label">Contact Person Name</label>
                      <input
                        type="text"
                        className="sa-input"
                        required
                        value={newRequest.contact_person_name}
                        onChange={e => setNewRequest(prev => ({ ...prev, contact_person_name: e.target.value }))}
                      />
                    </div>
                    <div className="modal-form-field">
                      <label className="modal-form-label">Contact Person Position</label>
                      <input
                        type="text"
                        className="sa-input"
                        required
                        value={newRequest.contact_person_position}
                        onChange={e => setNewRequest(prev => ({ ...prev, contact_person_position: e.target.value }))}
                      />
                    </div>
                    <div className="modal-form-field">
                      <label className="modal-form-label">Contact Person Email</label>
                      <input
                        type="email"
                        className="sa-input"
                        required
                        value={newRequest.contact_person_email}
                        onChange={e => setNewRequest(prev => ({ ...prev, contact_person_email: e.target.value }))}
                      />
                    </div>
                  </div>
                </div>
                
                {/* Documents */}
                <div className="modal-form-field">
                  <h3 className="font-medium text-gray-800 mb-3">Documents</h3>
                  <div className="modal-form-grid">
                    <div className="modal-form-field">
                      <label className="modal-form-label">Supporting Documents</label>
                      <input
                        type="file"
                        className="sa-input"
                        onChange={e => e.target.files && setSupportingDocsFile(e.target.files[0])}
                      />
                      <p className="mt-1 text-xs text-gray-500">Upload documents like accreditation certificates, registration papers, etc.</p>
                    </div>
                    <div className="modal-form-field">
                      <label className="modal-form-label">Initial Import File</label>
                      <input
                        type="file"
                        className="sa-input"
                        onChange={e => e.target.files && setImportDataFile(e.target.files[0])}
                      />
                      <p className="mt-1 text-xs text-gray-500">Upload a CSV/Excel file with initial data (users, departments, subjects, etc.)</p>
                    </div>
                  </div>
                </div>
                
                {/* Buttons */}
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
                    Create Registration
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
        </div>
    </SuperAdminLayout>
  );
};

export default SuperAdminUniversities;
