import React, { useEffect, useState } from 'react';
import { api, getStaff } from '../api.js';
import { Badge, Modal } from './shared.jsx';
import { PasswordField, PrimaryButton } from '../components/ui.jsx';
import { IconAlert, IconCheck, IconLock, IconPlus } from '../components/Icons.jsx';

export default function Users() {
  const me = getStaff();
  const [rows, setRows] = useState([]);
  const [v, setV] = useState({ username: '', name: '', password: '', role: 'recruiter' });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [resetTarget, setResetTarget] = useState(null);
  const [newPassword, setNewPassword] = useState('');

  const load = () =>
    api('/admin/users')
      .then(setRows)
      .catch((e) => setErr(e.message));
  useEffect(() => {
    load();
  }, []);

  if (me?.role !== 'admin') {
    return (
      <div className="surface-card">
        <p style={{ margin: 0 }}>Only administrators can manage user accounts.</p>
      </div>
    );
  }

  const add = async (e) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      await api('/admin/users', { method: 'POST', body: v });
      setMsg(`Account "${v.username}" created.`);
      setV({ username: '', name: '', password: '', role: 'recruiter' });
      load();
    } catch (x) {
      setErr(x.message);
    }
  };

  const patch = async (id, body, ok) => {
    setErr('');
    setMsg('');
    try {
      await api('/admin/users/' + id, { method: 'PATCH', body });
      setMsg(ok);
      load();
    } catch (x) {
      setErr(x.message);
    }
  };

  const submitReset = async (e) => {
    e.preventDefault();
    if (!resetTarget || newPassword.length < 8) return;
    await patch(resetTarget.id, { password: newPassword }, `Password reset for "${resetTarget.username}".`);
    setResetTarget(null);
    setNewPassword('');
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">User accounts</h1>
          <p className="page-subtitle">
            Manage recruiter and administrator access. Updating or disabling an account revokes
            active sessions immediately.
          </p>
        </div>
      </div>

      {err && (
        <div className="alert alert--error" role="alert">
          <IconAlert size={18} />
          <span>{err}</span>
        </div>
      )}
      {msg && (
        <div className="alert alert--success" role="status">
          <IconCheck size={18} />
          <span>{msg}</span>
        </div>
      )}

      <section className="surface-card">
        <h2 className="surface-card__title" style={{ marginBottom: 14 }}>
          Add a recruiter or administrator
        </h2>
        <form onSubmit={add} className="form-grid form-grid--2">
          <div className="field">
            <label className="field__label" htmlFor="new-user-name">
              Full name <span className="field__req">*</span>
            </label>
            <input
              id="new-user-name"
              className="input"
              required
              value={v.name}
              onChange={(e) => setV({ ...v, name: e.target.value })}
            />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="new-user-username">
              Username <span className="field__req">*</span>
            </label>
            <input
              id="new-user-username"
              className="input"
              required
              value={v.username}
              onChange={(e) => setV({ ...v, username: e.target.value })}
            />
          </div>
          <PasswordField
            id="new-user-password"
            label="Temporary password (min 8 chars)"
            required
            minLength={8}
            leftIcon={<IconLock size={17} />}
            value={v.password}
            onChange={(e) => setV({ ...v, password: e.target.value })}
          />
          <div className="field">
            <label className="field__label" htmlFor="new-user-role">
              Role
            </label>
            <select
              id="new-user-role"
              className="select"
              value={v.role}
              onChange={(e) => setV({ ...v, role: e.target.value })}
            >
              <option value="recruiter">Recruiter (applications and summaries)</option>
              <option value="admin">Administrator (form settings, users, downloads)</option>
            </select>
          </div>
          <div className="col-span-full">
            <PrimaryButton type="submit">
              <IconPlus size={16} />
              <span>Create account</span>
            </PrimaryButton>
          </div>
        </form>
      </section>

      <section className="surface-card surface-card--flush">
        <div style={{ padding: '18px 24px', borderBottom: '1px solid var(--border)' }}>
          <h2 className="surface-card__title" style={{ margin: 0 }}>
            Accounts ({rows.length})
          </h2>
        </div>
        <div className="table-wrap" style={{ border: 0, borderRadius: 0 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Username</th>
                <th>Role</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id}>
                  <td><strong>{u.name}</strong></td>
                  <td>{u.username}</td>
                  <td style={{ textTransform: 'capitalize' }}>{u.role}</td>
                  <td>
                    <Badge v={u.active ? 'Active' : 'Disabled'} />
                  </td>
                  <td>
                    <div className="flex-row" style={{ gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => {
                          setResetTarget(u);
                          setNewPassword('');
                        }}
                      >
                        Reset password
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() =>
                          patch(
                            u.id,
                            { active: !u.active },
                            u.active ? 'Account disabled.' : 'Account enabled.'
                          )
                        }
                      >
                        {u.active ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() =>
                          patch(
                            u.id,
                            { role: u.role === 'admin' ? 'recruiter' : 'admin' },
                            'Role changed.'
                          )
                        }
                      >
                        Make {u.role === 'admin' ? 'recruiter' : 'admin'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {resetTarget && (
        <Modal title={`Reset password for ${resetTarget.username}`} onClose={() => setResetTarget(null)}>
          <form onSubmit={submitReset}>
            <PasswordField
              id="reset-pw-input"
              label="New password (minimum 8 characters)"
              required
              minLength={8}
              autoFocus
              leftIcon={<IconLock size={17} />}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <div className="modal-dialog__actions">
              <button type="button" className="btn btn--ghost" onClick={() => setResetTarget(null)}>
                Cancel
              </button>
              <PrimaryButton type="submit" disabled={newPassword.length < 8}>
                Update password
              </PrimaryButton>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
