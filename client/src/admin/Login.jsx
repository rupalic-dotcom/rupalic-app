import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { api, setToken, setStaff, getStaff, getToken } from '../api.js';

export default function Login({ portal }) {
  const [user, setUser] = useState(''), [pass, setPass] = useState(''), [err, setErr] = useState(''), nav = useNavigate();
  const admin = portal === 'admin';
  const go = async (e) => {
    e.preventDefault(); setErr('');
    try { const r = await api('/admin/login', { method: 'POST', body: { user, pass, portal } }); setToken(r.token); setStaff({ role: r.role, name: r.name }); nav('/' + portal); }
    catch (x) { setErr(x.message); }
  };
  return (
    <form className="card center" onSubmit={go}><h2>{admin ? 'Admin sign-in' : 'Recruiter sign-in'}</h2>
      <p style={{ color: '#6b5a55', marginTop: 0 }}>{admin ? 'For administrators: manage the application form, user accounts and downloads.' : 'For recruiters: view applications, eligibility and one-page summaries.'}</p>
      {err && <div className="err">{err}</div>}
      <label className="f">Username<input value={user} onChange={(e) => setUser(e.target.value)} required autoFocus /></label>
      <label className="f" style={{ margin: '10px 0 14px' }}>Password<input type="password" value={pass} onChange={(e) => setPass(e.target.value)} required /></label>
      <button className="btn">Sign in</button>
      <p style={{ marginBottom: 0 }}><Link to={admin ? '/recruiter/login' : '/admin/login'}>{admin ? 'Recruiter login →' : 'Admin login →'}</Link></p></form>);
}
