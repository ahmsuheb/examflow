import { useState } from 'react';
import { CheckSquare, LogIn, UserPlus } from 'lucide-react';
import { api, setStoredToken } from '../api';
import type { User, UserRole } from '../types';

interface Props {
  onAuthenticated: (user: User) => void;
}

export function AuthView({ onAuthenticated }: Props) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('student');
  const [rollNumber, setRollNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res =
        mode === 'login'
          ? await api.login(email, password)
          : await api.register({ name, email, password, role, rollNumber });
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  const quickLogin = async (demoEmail: string, demoPassword: string) => {
    setError(null);
    setBusy(true);
    try {
      const res = await api.login(demoEmail, demoPassword);
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container" style={{ maxWidth: 460, paddingTop: 48 }}>
      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
          <div className="brand-badge">
            <CheckSquare size={20} />
          </div>
          <div>
            <h2 style={{ margin: 0 }}>ExamFlow</h2>
            <div className="muted">In-App MCQ Exams & OMR Paper Evaluation</div>
          </div>
        </div>

        <div className="nav-tabs" style={{ marginBottom: 16 }}>
          <button
            type="button"
            className={`nav-tab ${mode === 'login' ? 'active' : ''}`}
            onClick={() => setMode('login')}
          >
            <LogIn size={15} /> Sign In
          </button>
          <button
            type="button"
            className={`nav-tab ${mode === 'register' ? 'active' : ''}`}
            onClick={() => setMode('register')}
          >
            <UserPlus size={15} /> Create Account
          </button>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          {mode === 'register' && (
            <>
              <div className="field">
                <label>Full Name</label>
                <input
                  className="input"
                  required
                  placeholder="Enter your name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="form-row">
                <div className="field">
                  <label>Account Role</label>
                  <select
                    className="select"
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                  >
                    <option value="student">Student (Take Exams & View Own Scores)</option>
                    <option value="teacher">Teacher (Create, OMR, Scan, Analytics)</option>
                  </select>
                </div>
                {role === 'student' && (
                  <div className="field">
                    <label>Roll Number</label>
                    <input
                      className="input"
                      placeholder="e.g., 0105"
                      value={rollNumber}
                      onChange={(e) => setRollNumber(e.target.value)}
                    />
                  </div>
                )}
              </div>
            </>
          )}

          <div className="field">
            <label>Email</label>
            <input
              type="email"
              className="input"
              required
              placeholder="name@school.edu"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="field">
            <label>Password</label>
            <input
              type="password"
              className="input"
              required
              minLength={4}
              placeholder="••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy}>
            {busy ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Register & Continue'}
          </button>
        </form>

        <hr style={{ margin: '18px 0', border: 0, borderTop: '1px solid var(--border)' }} />

        <div className="muted" style={{ marginBottom: 8 }}>
          Quick Demo Accounts:
        </div>
        <div className="actions-row" style={{ marginTop: 0 }}>
          <button
            type="button"
            className="btn btn-sm"
            disabled={busy}
            onClick={() => void quickLogin('teacher@examflow.local', 'teacher123')}
          >
            Demo Teacher
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={busy}
            onClick={() => void quickLogin('student@examflow.local', 'student123')}
          >
            Demo Student
          </button>
        </div>
      </div>
    </div>
  );
}
