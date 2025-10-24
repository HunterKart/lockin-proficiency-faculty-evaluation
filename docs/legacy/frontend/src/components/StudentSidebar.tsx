import React, { useState, useEffect } from 'react';
import { getProfile, ProfileData } from '../services/student';
import '../styles/Student.css';

interface StudentSidebarProps {
  currentPage: 'dashboard' | 'history' | 'account';
  onNavigate: (page: 'dashboard' | 'history' | 'account') => void;
  username: string;
}

const StudentSidebar: React.FC<StudentSidebarProps> = ({ currentPage, onNavigate, username }) => {
  const [profile, setProfile] = useState<ProfileData | null>(null);

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const profileData = await getProfile();
        setProfile(profileData);
      } catch (error) {
        console.error('Error fetching profile:', error);
      }
    };

    fetchProfile();
  }, []);

  const handleLogout = () => {
    localStorage.removeItem('user');
    window.location.href = '/login';
  };

  return (
    <div className="student-sidebar">
      <div className="student-sidebar-header">
        <div className="student-logo-container">
          <div className="student-logo-image"></div>
          <h1 className="student-logo-text">Proficiency</h1>
        </div>
      </div>
      
      <div className="student-sidebar-content">
        <div className="student-user-info">
          <p className="student-sidebar-section-title">STUDENT</p>
          <div className="student-username">{username}</div>
          {profile?.school_id && (
            <div className="student-school-id">ID: {profile.school_id}</div>
          )}
        </div>
        
        <nav className="student-sidebar-nav">
          <ul className="student-sidebar-menu">
            <li className={`student-sidebar-menu-item ${currentPage === 'dashboard' ? 'active' : ''}`}>
              <button 
                className="student-sidebar-link"
                onClick={() => onNavigate('dashboard')}
              >
                <span className="student-sidebar-icon">📊</span>
                <span className="student-sidebar-text">Dashboard</span>
              </button>
            </li>
            <li className={`student-sidebar-menu-item ${currentPage === 'history' ? 'active' : ''}`}>
              <button 
                className="student-sidebar-link"
                onClick={() => onNavigate('history')}
              >
                <span className="student-sidebar-icon">📋</span>
                <span className="student-sidebar-text">Evaluation History</span>
              </button>
            </li>
            <li className={`student-sidebar-menu-item ${currentPage === 'account' ? 'active' : ''}`}>
              <button 
                className="student-sidebar-link"
                onClick={() => onNavigate('account')}
              >
                <span className="student-sidebar-icon">👤</span>
                <span className="student-sidebar-text">Manage Account</span>
              </button>
            </li>
          </ul>
        </nav>
        
        <button className="student-logout-button" onClick={handleLogout}>
          <span className="student-sidebar-icon">🚪</span>
          <span className="student-sidebar-text">Logout</span>
        </button>
      </div>
    </div>
  );
};

export default StudentSidebar;
