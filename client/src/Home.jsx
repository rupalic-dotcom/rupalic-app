import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, cdl, getCand, setCand } from './api.js';

function CandidateLogin({ onDone }) {
  const [email, setEmail] = useState(''), [code, setCode] = useState(''), [sent, setSent] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [wait, setWait] = useState(0);
  useEffect(() => { if (wait > 0) { const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); } }, [wait]);
  const request = async (e) => {
    e?.preventDefault(); setErr(''); setBusy(true);
    try { await api('/auth/request-code', { method: 'POST', body: { email: email.trim() } }); setSent(true); setWait(45); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const verify = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { const r = await api('/auth/verify', { method: 'POST', body: { email: email.trim(), code: code.trim() } }); setCand(r.token, r.email); onDone(); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (<>
    <div className="hero"><h2>Faculty Recruitment</h2><p>Apply for Assistant Professor, Associate Professor and Professor posts at DES Pune University, Pune.</p></div>
    <div className="card" style={{ maxWidth: 460, margin: '0 auto' }}>
      <h2>Sign in to apply</h2>
      <p style={{ color: '#6b5a55', marginTop: 0 }}>Enter your email address. We will send a 6-digit code to it from recruitment2027-28@despu.edu.in — no password needed. Your application is saved as you go, so you can return with the same email and continue anytime. Once submitted, an application cannot be edited.</p>
      {err && <div className="err">{err}</div>}
      {!sent ? (
        <form onSubmit={request}>
          <label className="f">Email address<input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></label>
          <button className="btn" style={{ marginTop: 14 }} disabled={busy}>{busy ? 'Sending…' : 'Send verification code'}</button>
        </form>) : (
        <form onSubmit={verify}>
          <div className="okbox">A code was sent to <b>{email}</b>. It is valid for 10 minutes. Check your spam folder if you do not see it.</div>
          <label className="f">6-digit code<input className="code-in" inputMode="numeric" maxLength={6} pattern="[0-9]{6}" required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></label>
          <div className="row" style={{ marginTop: 14 }}>
            <button className="btn" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Verify and continue'}</button>
            <button type="button" className="btn sec" disabled={wait > 0 || busy} onClick={request}>{wait > 0 ? `Resend in ${wait}s` : 'Resend code'}</button>
            <button type="button" className="btn sec" onClick={() => { setSent(false); setCode(''); setErr(''); }}>Change email</button>
          </div>
        </form>)}
    </div></>);
}

function Dashboard({ email, onSignOut }) {
  const [apps, setApps] = useState(null), [draft, setDraft] = useState(null), { state } = useLocation(), nav = useNavigate();
  const load = () => { api('/me/applications').then(setApps); api('/me/draft').then(setDraft); };
  useEffect(load, []);
  const discard = async () => { if (confirm('Discard your saved draft? This cannot be undone.')) { await api('/me/draft', { method: 'DELETE' }); setDraft(null); } };
  return (<>
    <div className="hero"><h2>Welcome</h2><p>Signed in as {email}</p></div>
    {state?.submitted && <div className="okbox"><b>Your application is successfully submitted.</b> Application No: <b>{state.submitted}</b>. A confirmation email with your application PDF has been sent to {email}.</div>}
    <div className="row" style={{ marginBottom: 12 }}>
      <button className="btn accent" onClick={() => nav('/apply')}>{draft ? 'Continue saved draft' : '+ Start a new application'}</button>
      {draft && <><button className="btn sec" onClick={discard}>Discard draft</button><span style={{ color: '#6b5a55' }}>Draft saved {new Date(draft.updatedAt + 'Z').toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}{draft.data?.post ? ` · ${draft.data.post}, ${draft.data.department || ''}` : ''}</span></>}
      <span className="spacer" /><button className="btn sec" onClick={onSignOut}>Sign out</button>
    </div>
    <div className="card"><h2>My applications</h2>
      {apps === null ? 'Loading…' : apps.length === 0 ? <p style={{ margin: 0, color: '#6b5a55' }}>You have not submitted any application yet.</p> : apps.map((a) => (
        <div className="list-item" key={a.id}>
          <div className="row"><b>{a.post}</b><span>· {a.department}{a.specialization ? ` – ${a.specialization}` : ''}</span><span className="spacer" /><span className="badge Pending">Submitted</span></div>
          <div style={{ color: '#6b5a55', margin: '4px 0 8px' }}>Application No: <b>{a.appNo}</b> · Submitted {new Date(a.submittedAt + 'Z').toLocaleDateString('en-IN', { dateStyle: 'medium' })}</div>
          <a className="btn sec sm" href={cdl(`/me/applications/${a.id}/form.pdf`)} target="_blank" rel="noreferrer">Download my application (PDF)</a>
        </div>))}
    </div></>);
}

export default function Home() {
  const [c, setC] = useState(getCand());
  if (!c.token) return <CandidateLogin onDone={() => setC(getCand())} />;
  return <Dashboard email={c.email} onSignOut={() => { setCand(null); setC(getCand()); }} />;
}
