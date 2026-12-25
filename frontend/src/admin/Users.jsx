import React, { useEffect, useState } from 'react';
import { api, getStaff } from '../api.js';
import { Badge, Modal } from './shared.jsx';
import { LoadingState, PasswordField, PrimaryButton } from '../components/ui.jsx';
import { IconAlert, IconCheck, IconLock, IconPlus } from '../components/Icons.jsx';

const EMPTY_FORM = { username: '', name: '', password: '', role: 'recruiter' };

export default function Users() {
  const me = getStaff();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [v, setV] = useState(EMPTY_FORM);
  const [createErr, setCreateErr] = useState('');
  const [creating, setCreating] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [openManage, setOpenManage] = useState(() => new Set());
  const [resetTarget, setResetTarget] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetErr, setResetErr] = useState('');
  const [confirmAction, setConfirmAction] = useState(null);
  const [patching, setPatching] = useState(false);

  const load = () => {
    setLoading(true);
    return api('/admin/users')
      .then((data) => {
        setRows(data);
        setLoading(false);
      })
      .catch((e) => {
        setErr(e.message);
        setLoading(false);
      });
  };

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

  const cancelAdd = () => {
    setV(EMPTY_FORM);
    setCreateErr('');
    setShowAdd(false);
  };

  const add = async (e) => {
    e.preventDefault();
    if (creating) return;
    setCreateErr('');
    setErr('');
    setMsg('');
    setCreating(true);
    try {
      await api('/admin/users', { method: 'POST', body: v });
      const createdName = v.username;
      setV(EMPTY_FORM);
      setShowAdd(false);
      setMsg(`Account "${createdName}" created.`);
      await load();
    } catch (x) {
      setCreateErr(x.message || 'Could not create account.');
    } finally {
      setCreating(false);
    }
  };

  const patch = async (id, body, ok) => {
    if (patching) return { ok: false, error: 'Request already in progress.' };
    setErr('');
    setMsg('');
    setPatching(true);
    try {
      await api('/admin/users/' + id, { method: 'PATCH', body });
      setMsg(ok);
      await load();
      return { ok: true, error: '' };
    } catch (x) {
      const m = x.message || 'Update failed.';
      setErr(m);
      return { ok: false, error: m };
    } finally {
      setPatching(false);
    }
  };

  const toggleManage = (id) => {
    setOpenManage((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const closeResetModal = () => {
    setResetTarget(null);
    setNewPassword('');
    setResetErr('');
  };

  const submitReset = async (e) => {
    e.preventDefault();
    if (!resetTarget || newPassword.length < 8 || patching) return;
    setResetErr('');
    const result = await patch(
      resetTarget.id,
      { password: newPassword },
      `Password reset for "${resetTarget.username}". Active sessions were revoked.`
    );
    if (result.ok) {
      closeResetModal();
    } else {
      setResetErr(result.error || 'Could not update password. Please try again.');
    }
  };

  const openAccessConfirm = (u, type) => {
    if (type === 'toggleActive') {
      const nextActive = !u.active;
      setConfirmAction({
        user: u,
        title: nextActive ? `Enable account "${u.username}"?` : `Disable account "${u.username}"?`,
        changeLabel: nextActive ? 'Enable account access' : 'Disable account access',
        impact: nextActive
          ? 'The user will be allowed to sign in again. Any previous session tokens remain revoked.'
          : 'Any active sessions for this user will be revoked immediately and sign-in will be blocked.',
        confirmLabel: nextActive ? 'Enable account' : 'Disable account',
        body: { active: nextActive },
        successMsg: nextActive
          ? `Account "${u.username}" enabled.`
          : `Account "${u.username}" disabled and active sessions revoked.`,
        danger: !nextActive,
      });
    } else {
      const nextRole = u.role === 'admin' ? 'recruiter' : 'admin';
      setConfirmAction({
        user: u,
        title: `Change role for "${u.username}"?`,
        changeLabel: `Change role from ${u.role} to ${nextRole}`,
        impact:
          'Active sessions for this user will be revoked immediately so the new permissions take effect on next sign-in.',
        confirmLabel: `Make ${nextRole}`,
        body: { role: nextRole },
        successMsg: `Role changed to ${nextRole} for "${u.username}".`,
        danger: false,
      });
    }
  };

  const executeConfirmAction = async () => {
    if (!confirmAction || patching) return;
    const action = confirmAction;
    const result = await patch(action.user.id, action.body, action.successMsg);
    if (result.ok) setConfirmAction(null);
  };

  const renderActionButtons = (u) => {
    const isSelf = me?.uid === u.id || me?.user === u.username;
    return (
      <div className="admin-users-actions-stack">
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          disabled={patching}
          onClick={() => {
            setResetTarget(u);
            setNewPassword('');
            setResetErr('');
          }}
        >
          Reset password
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          disabled={patching || (isSelf && u.active)}
          title={isSelf && u.active ? 'You cannot disable your own account' : undefined}
          onClick={() => openAccessConfirm(u, 'toggleActive')}
        >
          {u.active ? 'Disable' : 'Enable'}
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          disabled={patching || (isSelf && u.role === 'admin')}
          title={isSelf && u.role === 'admin' ? 'You cannot demote your own account' : undefined}
          onClick={() => openAccessConfirm(u, 'toggleRole')}
        >
          Make {u.role === 'admin' ? 'recruiter' : 'admin'}
        </button>
      </div>
    );
  };

  return (
    <div>
      <div className="page-header" style={{ alignItems: 'center' }}>
        <div>
          <h1 className="page-title">User accounts</h1>
          <p className="page-subtitle">
            Manage recruiter and administrator access. Updating or disabling an account revokes
            active sessions immediately.
          </p>
        </div>
        {!showAdd && (
          <PrimaryButton
            onClick={() => {
              setCreateErr('');
              setV(EMPTY_FORM);
              setShowAdd(true);
            }}
          >
            <IconPlus size={16} />
            <span>Add user</span>
          </PrimaryButton>
        )}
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

      {showAdd && (
        <section className="surface-card" aria-label="Create staff account">
          <h2 className="surface-card__title" style={{ marginBottom: 14 }}>
            Add a recruiter or administrator
          </h2>
          {createErr && (
            <div className="alert alert--error" role="alert">
              <IconAlert size={17} />
              <span>{createErr}</span>
            </div>
          )}
          <form onSubmit={add} className="form-grid form-grid--2" autoComplete="off">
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
                autoComplete="off"
                value={v.username}
                onChange={(e) => setV({ ...v, username: e.target.value })}
              />
            </div>
            <PasswordField
              id="new-user-password"
              label="Temporary password (min 8 chars)"
              required
              minLength={8}
              autoComplete="new-password"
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
            <div className="col-span-full flex-row" style={{ gap: 10 }}>
              <PrimaryButton type="submit" disabled={creating}>
                <IconPlus size={16} />
                <span>{creating ? 'Creating…' : 'Create account'}</span>
              </PrimaryButton>
              <button type="button" className="btn btn--ghost" disabled={creating} onClick={cancelAdd}>
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="surface-card surface-card--flush">
        <div style={{ padding: '18px 24px', borderBottom: '1px solid var(--border)' }}>
          <h2 className="surface-card__title" style={{ margin: 0 }}>
            Accounts ({rows.length})
          </h2>
        </div>

        {loading ? (
          <LoadingState message="Loading accounts…" />
        ) : (
          <>
            <div className="table-wrap admin-users-table-wrap" style={{ border: 0, borderRadius: 0 }}>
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
                  {rows.map((u) => {
                    const isOpen = openManage.has(u.id);
                    const actionsId = `user-actions-${u.id}`;
                    return (
                      <tr key={u.id}>
                        <td><strong>{u.name}</strong></td>
                        <td>{u.username}</td>
                        <td style={{ textTransform: 'capitalize' }}>{u.role}</td>
                        <td>
                          <Badge v={u.active ? 'Active' : 'Disabled'} />
                        </td>
                        <td>
                          <button
                            type="button"
                            className="admin-disclosure-btn"
                            aria-expanded={isOpen}
                            aria-controls={actionsId}
                            aria-label={`Manage ${u.username}`}
                            onClick={() => toggleManage(u.id)}
                          >
                            <span
                              className={`admin-disclosure-caret${isOpen ? ' open' : ''}`}
                              aria-hidden="true"
                            >
                              &#9654;
                            </span>
                            <span>Manage</span>
                          </button>
                          {isOpen && <div id={actionsId}>{renderActionButtons(u)}</div>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="admin-users-cards">
              {rows.map((u) => {
                const isOpen = openManage.has(u.id);
                const actionsId = `user-card-actions-${u.id}`;
                return (
                  <article className="admin-user-card" key={u.id}>
                    <div className="admin-user-card__head">
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ display: 'block' }}>{u.name}</strong>
                        <span className="muted text-sm">{u.username}</span>
                      </div>
                      <Badge v={u.active ? 'Active' : 'Disabled'} />
                    </div>
                    <div className="admin-user-card__meta">
                      Role: <strong style={{ textTransform: 'capitalize' }}>{u.role}</strong>
                    </div>
                    <button
                      type="button"
                      className="admin-disclosure-btn"
                      aria-expanded={isOpen}
                      aria-controls={actionsId}
                      aria-label={`Manage ${u.username}`}
                      onClick={() => toggleManage(u.id)}
                    >
                      <span
                        className={`admin-disclosure-caret${isOpen ? ' open' : ''}`}
                        aria-hidden="true"
                      >
                        &#9654;
                      </span>
                      <span>Manage</span>
                    </button>
                    {isOpen && <div id={actionsId}>{renderActionButtons(u)}</div>}
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>

      {resetTarget && (
        <Modal title={`Reset password for ${resetTarget.username}`} onClose={closeResetModal}>
          <form onSubmit={submitReset} autoComplete="off">
            {resetErr && (
              <div className="alert alert--error" role="alert">
                <IconAlert size={16} />
                <span>{resetErr}</span>
              </div>
            )}
            <PasswordField
              id="reset-pw-input"
              label="New password (minimum 8 characters)"
              required
              minLength={8}
              autoFocus
              autoComplete="new-password"
              leftIcon={<IconLock size={17} />}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <p className="field__hint" style={{ marginTop: 10, marginBottom: 0 }}>
              Resetting this password immediately revokes any active session for{' '}
              <strong>{resetTarget.username}</strong>.
            </p>
            <div className="modal-dialog__actions">
              <button type="button" className="btn btn--ghost" disabled={patching} onClick={closeResetModal}>
                Cancel
              </button>
              <PrimaryButton type="submit" disabled={patching || newPassword.length < 8}>
                {patching ? 'Updating…' : 'Update password'}
              </PrimaryButton>
            </div>
          </form>
        </Modal>
      )}

      {confirmAction && (
        <Modal
          title={confirmAction.title}
          onClose={() => {
            if (!patching) setConfirmAction(null);
          }}
        >
          <dl className="kv-grid" style={{ marginBottom: 14 }}>
            <div className="kv-item">
              <dt>Account</dt>
              <dd>
                {confirmAction.user.name} ({confirmAction.user.username})
              </dd>
            </div>
            <div className="kv-item">
              <dt>Proposed change</dt>
              <dd>{confirmAction.changeLabel}</dd>
            </div>
          </dl>
          <p className="muted" style={{ fontSize: 14, margin: 0, lineHeight: 1.55 }}>
            <strong>Session impact:</strong> {confirmAction.impact}
          </p>
          <div className="modal-dialog__actions">
            <button
              type="button"
              className="btn btn--ghost"
              disabled={patching}
              onClick={() => setConfirmAction(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`btn${confirmAction.danger ? ' btn--danger' : ''}`}
              disabled={patching}
              onClick={executeConfirmAction}
            >
              {patching ? 'Applying…' : confirmAction.confirmLabel}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
