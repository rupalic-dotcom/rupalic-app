import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, setToken, setStaff } from '../api.js';
import AuthLayout from '../components/AuthLayout.jsx';
import { FormField, PasswordField, PrimaryButton } from '../components/ui.jsx';
import {
  IconAlert,
  IconArrowRight,
  IconExternalLink,
  IconLock,
  IconUser,
} from '../components/Icons.jsx';

export default function Login({ portal }) {
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();
  const isAdmin = portal === 'admin';

  const onSubmit = async (e) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const r = await api('/admin/login', { method: 'POST', body: { user, pass, portal } });
      setToken(r.token);
      setStaff({ role: r.role, name: r.name });
      nav('/' + portal);
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      <h1 className="auth-card__title">{isAdmin ? 'Admin sign-in' : 'Recruiter sign-in'}</h1>
      <p className="auth-card__subtitle">
        {isAdmin
          ? 'Manage application settings, user accounts and exports.'
          : 'Review applications, eligibility and candidate summaries.'}
      </p>

      {err && (
        <div className="alert alert--error" role="alert">
          <IconAlert size={18} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{err}</span>
        </div>
      )}

      <form onSubmit={onSubmit}>
        <FormField
          id={`${portal}-username`}
          label="Username"
          placeholder="Enter your username"
          autoComplete="username"
          value={user}
          onChange={(e) => setUser(e.target.value)}
          required
          showRequiredMark={false}
          autoFocus
          leftIcon={<IconUser size={18} />}
        />

        <div style={{ marginTop: 18 }}>
          <PasswordField
            id={`${portal}-password`}
            label="Password"
            placeholder="Enter your password"
            autoComplete="current-password"
            value={pass}
            onChange={(e) => setPass(e.target.value)}
            required
            showRequiredMark={false}
            leftIcon={<IconLock size={18} />}
          />
        </div>

        <PrimaryButton type="submit" full disabled={busy} style={{ marginTop: 24 }}>
          <span>{busy ? 'Signing in…' : 'Sign in'}</span>
          {!busy && <IconArrowRight size={18} />}
        </PrimaryButton>
      </form>

      <hr className="auth-divider" />

      <p className="auth-switch">
        Applying for a position?
        <Link to="/">
          <span>Applicant sign-in</span>
          <IconExternalLink size={14} />
        </Link>
      </p>
    </AuthLayout>
  );
}
