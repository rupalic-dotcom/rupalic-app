import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from './api.js';

export default function Respond() {
  const { token } = useParams();
  const [iv, setIv] = useState(null), [err, setErr] = useState(''), [note, setNote] = useState(''), [saved, setSaved] = useState('');
  const load = () => api('/respond/' + token).then(setIv).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [token]);
  const send = async (response) => {
    try { await api('/respond/' + token, { method: 'POST', body: { response, note } }); setSaved(response); load(); } catch (e) { setErr(e.message); }
  };
  if (err) return <div className="card center"><div className="err">{err}</div></div>;
  if (!iv) return <p>Loading…</p>;
  return (
    <div className="card" style={{ maxWidth: 620, margin: '30px auto' }}>
      <h2>Interview invitation — {iv.post}, {iv.department}</h2>
      <dl className="kv">
        <dt>Candidate</dt><dd>{iv.name}</dd><dt>Application No.</dt><dd>{iv.app_no}</dd>
        <dt>Date &amp; time</dt><dd>{new Date(iv.scheduled_at).toLocaleString('en-IN', { dateStyle: 'full', timeStyle: 'short' })}</dd>
        <dt>Reporting time</dt><dd>{iv.reporting_time || '—'}</dd><dt>Venue / link</dt><dd>{iv.venue} ({iv.mode})</dd>
        {iv.demo_topic && <><dt>Demo lecture topic</dt><dd>{iv.demo_topic}</dd></>}
        <dt>Your current response</dt><dd><span className={'badge ' + iv.response.replace(/ .*/, '')}>{iv.response}</span></dd>
      </dl>
      {saved && <div className="okbox">Response recorded: <b>{saved}</b>. You may change it until the interview.</div>}
      {iv.locked ? <p>This interview has been concluded.</p> : (<>
        <label className="f" style={{ margin: '12px 0' }}>Note to the university (optional)<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></label>
        <div className="row"><button className="btn ok" onClick={() => send('Accepted')}>I will attend</button>
          <button className="btn sec" onClick={() => send('Reschedule Requested')}>Request reschedule</button>
          <button className="btn danger" onClick={() => send('Declined')}>I cannot attend</button></div></>)}
    </div>);
}
