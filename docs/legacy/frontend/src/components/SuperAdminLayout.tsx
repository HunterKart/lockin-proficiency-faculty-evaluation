import React, { ReactNode } from 'react';
import SuperAdminSidebar from './SuperAdminSidebar';
import { logoutSuperAdmin } from '../services/superadmin';
import '../styles/SuperAdmin.css';

interface SuperAdminLayoutProps {
  children: ReactNode;
  pageTitle: string;
  activePage: string;
  onNavigate: (page: string) => void;
  onLogout: () => void;
  username: string;
}

const SuperAdminLayout: React.FC<SuperAdminLayoutProps> = ({ 
  children, 
  pageTitle, 
  activePage, 
  onNavigate,
  onLogout,
  username
}) => {
  const handleLogout = () => {
    logoutSuperAdmin();
    onLogout();
  };

  return (
    <div className="app-container">
      <SuperAdminSidebar 
        onLogout={handleLogout} 
        activePage={activePage} 
        onNavigate={onNavigate}
        username={username}
      />
      
      <div className="main-content">
        <div className="dashboard-container">
          <div className="dashboard-header">
            <h2 className="dashboard-title">{pageTitle}</h2>
          </div>
          
          <main className="superadmin-dashboard">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
};

export default SuperAdminLayout;