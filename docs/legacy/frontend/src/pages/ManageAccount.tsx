import React, { useState, useEffect } from 'react';
import { getProfile, updateProfile, updatePassword } from '../services/student';
import { ProfileData, ProfileUpdateData, PasswordUpdateData } from '../services/student';
import '../styles/ManageAccount.css';

const ManageAccount: React.FC = () => {
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  
  // Form state
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  
  // Form errors
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        setIsLoading(true);
        const data = await getProfile();
        setProfile(data);
        setUsername(data.username);
        setEmail(data.email || '');
        setError(null);
      } catch (err: any) {
        setError(err.message || 'Failed to load profile');
      } finally {
        setIsLoading(false);
      }
    };

    fetchProfile();
  }, []);

  const handleProfileUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Reset errors and success
    setUsernameError(null);
    setEmailError(null);
    setError(null);
    setSuccess(null);
    
    // Validate
    let isValid = true;
    
    if (!username.trim()) {
      setUsernameError('Username is required');
      isValid = false;
    }
    
    if (email && !/\S+@\S+\.\S+/.test(email)) {
      setEmailError('Please enter a valid email address');
      isValid = false;
    }
    
    if (!isValid) return;
    
    // Only update if values changed
    if (username === profile?.username && email === profile?.email) {
      setSuccess('No changes to update');
      return;
    }
    
    const updateData: ProfileUpdateData = {};
    if (username !== profile?.username) updateData.username = username;
    if (email !== profile?.email) updateData.email = email;
    
    try {
      setIsLoading(true);
      const result = await updateProfile(updateData);
      // Update profile data
      if (profile) {
        setProfile({
          ...profile,
          username: result.username,
          email: result.email,
          email_verified: result.email_verified
        });
      }
      setSuccess('Profile updated successfully');
    } catch (err: any) {
      setError(err.response?.data?.detail || err.message || 'Failed to update profile');
    } finally {
      setIsLoading(false);
    }
  };

  const handlePasswordUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Reset errors and success
    setPasswordError(null);
    setError(null);
    setSuccess(null);
    
    // Validate
    if (!currentPassword) {
      setPasswordError('Current password is required');
      return;
    }
    
    if (!newPassword) {
      setPasswordError('New password is required');
      return;
    }
    
    if (newPassword.length < 8) {
      setPasswordError('Password must be at least 8 characters');
      return;
    }
    
    if (newPassword !== confirmPassword) {
      setPasswordError('Passwords do not match');
      return;
    }
    
    const passwordData: PasswordUpdateData = {
      current_password: currentPassword,
      new_password: newPassword
    };
    
    try {
      setIsLoading(true);
      await updatePassword(passwordData);
      setSuccess('Password updated successfully');
      // Clear password fields
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      setError(err.response?.data?.detail || err.message || 'Failed to update password');
    } finally {
      setIsLoading(false);
    }
  };

  if (isLoading && !profile) {
    return <div className="account-loading">Loading profile...</div>;
  }

  return (
    <div className="account-container">
      <h1 className="account-title">Manage Your Account</h1>
      
      {error && <div className="account-error">{error}</div>}
      {success && <div className="account-success">{success}</div>}
      
      <div className="account-info">
        <div className="account-info-item">
          <span className="account-label">Name:</span>
          <span className="account-value">{profile?.first_name} {profile?.middle_name ? profile.middle_name + ' ' : ''}{profile?.last_name}</span>
        </div>
        <div className="account-info-item">
          <span className="account-label">User ID:</span>
          <span className="account-value">{profile?.user_id}</span>
        </div>
      </div>
      
      <div className="account-forms-container">
        <div className="account-form-section">
          <h2 className="account-subtitle">Update Profile</h2>
          <form onSubmit={handleProfileUpdate} className="account-form">
            <div className="form-group">
              <label htmlFor="username">Username</label>
              <input
                type="text"
                id="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className={usernameError ? 'input-error' : ''}
              />
              {usernameError && <div className="error-message">{usernameError}</div>}
            </div>
            
            <div className="form-group">
              <label htmlFor="email">Email</label>
              <input
                type="email"
                id="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={emailError ? 'input-error' : ''}
              />
              {emailError && <div className="error-message">{emailError}</div>}
              {profile?.email_verified === false && (
                <div className="email-verification-notice">
                  Your email is not verified.
                </div>
              )}
            </div>
            
            <button type="submit" className="account-button" disabled={isLoading}>
              {isLoading ? 'Updating...' : 'Update Profile'}
            </button>
          </form>
        </div>
        
        <div className="account-form-section">
          <h2 className="account-subtitle">Change Password</h2>
          <form onSubmit={handlePasswordUpdate} className="account-form">
            <div className="form-group">
              <label htmlFor="currentPassword">Current Password</label>
              <input
                type="password"
                id="currentPassword"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className={passwordError ? 'input-error' : ''}
              />
            </div>
            
            <div className="form-group">
              <label htmlFor="newPassword">New Password</label>
              <input
                type="password"
                id="newPassword"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className={passwordError ? 'input-error' : ''}
              />
            </div>
            
            <div className="form-group">
              <label htmlFor="confirmPassword">Confirm New Password</label>
              <input
                type="password"
                id="confirmPassword"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className={passwordError ? 'input-error' : ''}
              />
              {passwordError && <div className="error-message">{passwordError}</div>}
            </div>
            
            <button type="submit" className="account-button" disabled={isLoading}>
              {isLoading ? 'Updating...' : 'Change Password'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default ManageAccount; 