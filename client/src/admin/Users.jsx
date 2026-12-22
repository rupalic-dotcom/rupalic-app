import React, { useEffect, useState } from 'react';
import { api, getStaff } from '../api.js';
import { Badge } from './shared.jsx';

export default function Users() {
  const me = getStaff();
  const [rows, setRows] = useState([]), [v, setV] = useState({ username: '', name: '', password: '', role: 'recruiter' }), [msg, setMsg] = useState(''), [err, setErr] = useState('');
  const load = () => api('/admin/users').then(setRows).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  if (me?.role !== 'admin') return <div className="card">Only administrators can manage users.</div>;
  const add = async (e) => { e.preventDefault(); setErr(''); setMsg(''); try { await api('/admin/users', { method: 'POST', body: v }); setMsg(`Account "${v.username}" created.`); setV({ username: '', name: '', password: '', role: 'recruiter' }); load(); } catch (x) { setErr(x.message); } };
  const patch = async (id, body, ok) => { setErr(''); try { await api('/admin/users/' + id, { method: 'PATCH', body }); setMsg(ok); load(); } catch (x) { setErr(x.message); } };
  return (<>
    <div className="card"><h2>Add a recruiter or administrator</h2>
      {err && <div className="err">{err}</div>}{msg && <div className="okbox">{msg}</div>}
      <form onSubmit={add} className="grid">
        <label className="f">Full name<input required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
        <label className="f">Username<input required value={v.username} onChange={(e) => setV({ ...v, username: e.target.value })} /></label>
        <label className="f">Temporary password (min 8)<input required type="password" minLength={8} value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} /></label>
        <label className="f">Role<select value={v.role} onChange={(e) => setV({ ...v, role: e.target.value })}><option value="recruiter">Recruiter (Recruiter login: applications and summaries only)</option><option value="admin">Administrator (Admin login: form settings, users, downloads)</option></select></label>
        <div style={{ alignSelf: 'end' }}><button className="btn">Create account</button></div>
      </form></div>
    <div className="card"><h2>Accounts</h2>
      <table className="t"><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>
        {rows.map((u) => (<tr key={u.id}><td>{u.name}</td><td>{u.username}</td><td>{u.role}</td><td><Badge v={u.active ? 'Eligible' : 'Rejected'} /> {u.active ? 'Active' : 'Disabled'}</td>
          <td className="row">
            <button className="btn sec sm" onClick={() => { const p = prompt(`New password for ${u.username} (min 8 characters)`); if (p) patch(u.id, { password: p }, 'Password changed.'); }}>Reset password</button>
            <button className="btn sec sm" onClick={() => patch(u.id, { active: !u.active }, u.active ? 'Account disabled.' : 'Account enabled.')}>{u.active ? 'Disable' : 'Enable'}</button>
            <button className="btn sec sm" onClick={() => patch(u.id, { role: u.role === 'admin' ? 'recruiter' : 'admin' }, 'Role changed.')}>Make {u.role === 'admin' ? 'recruiter' : 'admin'}</button>
          </td></tr>))}</tbody></table></div></>);
}
