import React, { useState, useEffect } from 'react';
import SuperAdminLayout from '../components/SuperAdminLayout';
import { getDashboardStats } from '../services/superadmin';
import '../styles/SuperAdmin.css';

interface SuperAdminDashboardProps {
  onNavigate: (page: string) => void;
  activePage: string;
  onLogout: () => void;
  username: string;
}

const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({ onNavigate, activePage, onLogout, username }) => {
  const [activeUniversities, setActiveUniversities] = useState(0);
  const [totalUsers, setTotalUsers] = useState(0);
  const [pendingRequests, setPendingRequests] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchDashboardData = async () => {
      try {
        // Get dashboard statistics from the new endpoint
        const statsData = await getDashboardStats();
        setActiveUniversities(statsData.active_universities || 0);
        setTotalUsers(statsData.total_users || 0);
        setPendingRequests(statsData.pending_requests || 0);
      } catch (error) {
        console.error('Error fetching dashboard data:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchDashboardData();
  }, []);

  // Dashboard statistics from database
  const stats = [
    {
      name: 'Active Universities',
      value: activeUniversities,
      icon: '🏛️',
      color: '#4299e1' // blue
    },
    {
      name: 'Total Users',
      value: totalUsers,
      icon: '👥',
      color: '#48bb78' // green
    },
    {
      name: 'Pending Requests',
      value: pendingRequests,
      icon: '⏳',
      color: '#ed8936' // orange
    }
  ];

  return (
    <SuperAdminLayout 
      pageTitle="Dashboard"
      activePage={activePage}
      onNavigate={onNavigate}
      onLogout={onLogout}
      username={username}
    >
      {loading ? (
        <div className="loading-state">
          <div className="spinner"></div>
          <p>Loading dashboard data...</p>
        </div>
      ) : (
        <div className="dashboard-content">
          {/* Welcome Header */}
          <div className="welcome-header">
            <h1>Welcome back, Super Admin</h1>
            <p>Here's what's happening with your system today</p>
          </div>
          
          {/* Stats cards */}
          <div className="stats-grid">
            {stats.map((stat, index) => (
              <div 
                key={index} 
                className="stat-card"
                style={{ borderLeft: `4px solid ${stat.color}` }}
              >
                <div className="stat-icon" style={{ color: stat.color }}>
                  {stat.icon}
                </div>
                <h3>{stat.name}</h3>
                <p>{stat.value.toLocaleString()}</p>
              </div>
            ))}
          </div>
          
          {/* Pending Requests Section */}
          <div className="pending-requests">
            <h2>Pending University Registration Requests</h2>
            {pendingRequests > 0 ? (
              <div className="request-content">
                <p>You have <strong>{pendingRequests} pending request{pendingRequests !== 1 ? 's' : ''}</strong> that need your attention.</p>
                <div className="request-actions">
                  <button
                    onClick={() => onNavigate('universities')}
                    className="review-button"
                  >
                    Review Requests
                  </button>
                </div>
              </div>
            ) : (
              <div className="no-requests">
                <p>No pending university registration requests at this time.</p>
              </div>
            )}
          </div>
          
          {/* Quick Actions */}
          <div className="quick-actions">
            <h2>Quick Actions</h2>
            <div className="action-buttons">
              <button 
                className="action-button"
                onClick={() => onNavigate('user-management')}
              >
                <span className="action-icon">👥</span>
                <span>Manage Users</span>
              </button>
              <button 
                className="action-button"
                onClick={() => onNavigate('universities')}
              >
                <span className="action-icon">🏛️</span>
                <span>Manage Universities</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </SuperAdminLayout>
  );
};

export default SuperAdminDashboard;