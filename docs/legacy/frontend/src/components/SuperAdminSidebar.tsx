import React, { useState, useEffect } from 'react';
import { getSuperAdminProfile, SuperAdminProfileData } from '../services/superadmin';

interface SuperAdminSidebarProps {
  onLogout: () => void;
  activePage: string;
  onNavigate: (page: string) => void;
  username: string;
}

const SuperAdminSidebar: React.FC<SuperAdminSidebarProps> = ({ onLogout, activePage, onNavigate, username }) => {
  const [profile, setProfile] = useState<SuperAdminProfileData | null>(null);

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const profileData = await getSuperAdminProfile();
        setProfile(profileData);
      } catch (error) {
        console.error('Error fetching superadmin profile:', error);
      }
    };

    fetchProfile();
  }, []);

  // Define sidebar navigation items
  const navItems = [
    {
      id: 'dashboard',
      name: 'Dashboard',
      icon: '📊'
    },
    {
      id: 'user-management',
      name: 'User Management',
      icon: '👥'
    },
    {
      id: 'universities',
      name: 'Universities',
      icon: '🏛️'
    }
  ];

  return (
    <div className="sidebar superadmin-sidebar">
      <div className="sidebar-header">
        <div className="logo-container">
          <div className="logo-image" />
          <div className="logo-text">PROFICIENCY</div>
        </div>
      </div>
      
      <div className="sidebar-content">
        <div className="superadmin-user-info">
          <p className="sidebar-section-title">SUPER ADMIN</p>
          <div className="superadmin-username">{username}</div>
          {profile?.super_admin_id && (
            <div className="superadmin-id">ID: {profile.super_admin_id}</div>
          )}
        </div>
        
        <nav className="sidebar-nav">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className={`nav-item ${activePage === item.id ? 'active' : ''}`}
            >
              <span className="nav-icon">{item.icon}</span>
              <span className="nav-text">{item.name}</span>
            </button>
          ))}
          
          <button
            onClick={onLogout}
            className="nav-item logout-button"
          >
            <span className="nav-icon">🚪</span>
            <span className="nav-text">Logout</span>
          </button>
        </nav>
      </div>
    </div>
  );
};

export default SuperAdminSidebar;