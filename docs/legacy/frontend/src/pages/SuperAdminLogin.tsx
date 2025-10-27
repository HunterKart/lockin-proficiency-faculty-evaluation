import React, { useState } from 'react';
import { loginSuperAdmin, verifySuperAdminPin } from '../services/superadmin';
import '../styles/Login.css';

interface SuperAdminLoginProps {
  onLoginSuccess: () => void;
}

const SuperAdminLogin: React.FC<SuperAdminLoginProps> = ({ onLoginSuccess }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(1); // Step 1: Credentials, Step 2: PIN

  const handleCredentialSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      // First step: Authenticate with username/password
      await loginSuperAdmin(username, password);
      
      // Store username for later use
      localStorage.setItem('superadmin_username', username);
      
      // If successful, move to PIN verification step
      setStep(2);
    } catch (err) {
      setError('Invalid username or password');
      console.error('Login error:', err);
    } finally {
      setLoading(false);
    }
  };

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      // Verify PIN code
      const isValid = await verifySuperAdminPin(username, pinCode);
      
      if (isValid) {
        // PIN verified, notify parent component of successful login
        onLoginSuccess();
      } else {
        setError('Invalid PIN code');
      }
    } catch (err) {
      setError('PIN verification failed');
      console.error('PIN verification error:', err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="login-background"></div>
      <div className="login-container">
        <div className="login-left-panel">
          <div className="logo-container">
            <div className="logo-image" />
            <div className="logo-text">PROFICIENCY.</div>
          </div>
          <h1>Hello Super Admin!</h1>
          <p>An advanced faculty evaluation system that integrates both numerical rating and sentiment analysis to provide comprehensive and insightful assessments of teaching performance.</p>
        </div>
        
        <div className="login-right-panel">
          <h1>Super Admin Access</h1>
          <p>{step === 1 ? 'Please enter your credentials' : 'Please enter your PIN code'}</p>

          {error && (
            <div className="error-message">
              <p>{error}</p>
            </div>
          )}

          {step === 1 ? (
            <form className="login-form" onSubmit={handleCredentialSubmit}>
              <div className="form-group">
                <label htmlFor="username" className="form-label">Username</label>
                <input
                  type="text"
                  id="username"
                  className="form-input"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Username"
                  required
                />
              </div>
              <div className="form-group" style={{ marginBottom: '30px' }}>
                <label htmlFor="password" className="form-label">Password</label>
                <input
                  type="password"
                  id="password"
                  className="form-input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  required
                />
              </div>
              <button 
                type="submit" 
                className="login-button" 
                disabled={loading}
              >
                {loading ? 'Loading...' : 'Continue to PIN'}
              </button>
            </form>
          ) : (
            <form className="login-form" onSubmit={handlePinSubmit}>
              <div className="form-group">
                <label htmlFor="pin-code" className="form-label">6-Digit PIN</label>
                <input
                  type="password"
                  id="pin-code"
                  className="form-input"
                  value={pinCode}
                  onChange={(e) => setPinCode(e.target.value)}
                  placeholder="Enter your 6-digit PIN"
                  maxLength={6}
                  required
                />
              </div>
              <div className="forgot-password">
                <button 
                  type="button"
                  onClick={() => {
                    setStep(1);
                    setError('');
                    setPinCode('');
                  }}
                  className="back-button"
                >
                  Back to Login
                </button>
              </div>
              <button 
                type="submit" 
                className="login-button" 
                disabled={loading}
              >
                {loading ? 'Verifying...' : 'Verify PIN'}
              </button>
            </form>
          )}
        </div>
      </div>
    </>
  );
};

export default SuperAdminLogin;