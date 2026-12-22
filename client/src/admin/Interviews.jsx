import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, dl } from '../api.js';
import { Badge, ScopeFilters, useCatalog } from './shared.jsx';

export default function Interviews() {
  const cat = useCatalog();
  const [f, setF] = useState({ school: '', department: '', post: '', response: '', decision: '' });
  const [rows, setRows] = useState([]), [sel, setSel] = useState(new Set()), [edit, setEdit] = useState({}), [msg, setMsg] = useState('');
  const qs = new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([, v]) => v))).toString();
  const load = useCallback(() => api('/admin/interviews?' + qs).then((r) => { setRows(r); setSel(new Set()); }), [qs]);
  useEffect(() => { load(); }, [load]);
  const ids = [...sel];
  const w = cat?.scoring || { wDemo: 0.4, wInterview: 0.6 };
  const val = (r, k) => edit[r.id]?.[k] ?? r[k] ?? '';
  const setE = (r, k, v) => setEdit({ ...edit, [r.id]: { demo_marks: r.demo_marks ?? '', interview_marks: r.interview_marks ?? '', remarks: r.remarks ?? '', ...edit[r.id], [k]: v } });
  const live = (r) => { const d = val(r, 'demo_marks'), i = val(r, 'interview_marks'); return d !== '' && i !== '' ? (+d * w.wDemo + +i * w.wInterview).toFixed(2) : (r.total ?? '—'); };
  const save = async (r) => {
    const e = edit[r.id]; if (!e) return;
    try { await api(`/admin/interviews/${r.id}/marks`, { method: 'PUT', body: { demo: e.demo_marks, interview: e.interview_marks, remarks: e.remarks } }); setMsg(`Marks saved for ${r.name}`); const n = { ...edit }; delete n[r.id]; setEdit(n); load(); }
    catch (x) { setMsg('⚠ ' + x.message); }
  };
  const decide = async (decision) => { const r = await api('/admin/interviews/decision', { method: 'POST', body: { ids, decision } }); setMsg(`${r.updated} marked ${decision}` + (r.skippedWithoutMarks ? ` (${r.skippedWithoutMarks} skipped: marks not entered)` : '')); load(); };
  const offers = async () => { const r = await api('/admin/interviews/send-offers', { method: 'POST', body: { ids } }); setMsg(`Selection intimation sent to ${r.sent} candidate(s) (only those marked Selected)`); load(); };
  const upload = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    const fd = new FormData(); fd.append('file', file);
    try { const r = await api('/admin/interviews/marks-upload', { method: 'POST', form: fd }); setMsg(`${r.updated} row(s) updated.` + (r.errors.length ? ' Problems: ' + r.errors.join('; ') : '')); load(); } catch (x) { setMsg('⚠ ' + x.message); }
    e.target.value = '';
  };
  // rank within department + post
  const rank = {}; const groups = {};
  rows.forEach((r) => { if (r.total != null) (groups[r.department + r.post] ||= []).push(r); });
  Object.values(groups).forEach((g) => g.sort((a, b) => b.total - a.total).forEach((r, i) => (rank[r.id] = i + 1)));
  const counts = ['Accepted', 'Pending', 'Declined', 'Reschedule Requested'].map((k) => [k, rows.filter((r) => r.response === k).length]);

  return (<>
    <div className="card"><h2>Interview schedule, responses, marks &amp; final selection</h2>
      <div className="filters">
        <ScopeFilters f={f} setF={setF} cat={cat} />
        <label className="f">Response<select value={f.response} onChange={(e) => setF({ ...f, response: e.target.value })}><option value="">Any</option>{['Pending', 'Accepted', 'Declined', 'Reschedule Requested'].map((x) => <option key={x}>{x}</option>)}</select></label>
        <label className="f">Decision<select value={f.decision} onChange={(e) => setF({ ...f, decision: e.target.value })}><option value="">Any</option>{['Selected', 'Waitlisted', 'Not Selected'].map((x) => <option key={x}>{x}</option>)}</select></label>
      </div>
      <p style={{ color: '#667', marginBottom: 0 }}>Total = Demo lecture × {w.wDemo * 100}% + Interview × {w.wInterview * 100}% (each out of 100). {counts.map(([k, n]) => <span key={k} style={{ marginRight: 12 }}><Badge v={k} /> {n}</span>)}</p></div>
    {msg && <div className="okbox">{msg}</div>}
    <div className="row" style={{ marginBottom: 10 }}>
      <b>{rows.length} shortlisted</b><span className="spacer" />
      <a className="btn sec sm" href={dl('/admin/interviews/marks-template.xlsx')}>⬇ Marks template (Excel)</a>
      <label className="btn sec sm" style={{ cursor: 'pointer' }}>⬆ Upload marks (Excel)<input type="file" accept=".xlsx" hidden onChange={upload} /></label>
      <button className="btn ok sm" disabled={!sel.size} onClick={() => decide('Selected')}>Select</button>
      <button className="btn sec sm" disabled={!sel.size} onClick={() => decide('Waitlisted')}>Waitlist</button>
      <button className="btn danger sm" disabled={!sel.size} onClick={() => decide('Not Selected')}>Not selected</button>
      <button className="btn sm" disabled={!sel.size} onClick={offers}>Send selection letter (email + SMS)</button>
    </div>
    <div className="scroll"><table className="t"><thead><tr>
      <th><input type="checkbox" checked={rows.length > 0 && sel.size === rows.length} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} /></th>
      <th>Candidate</th><th>Post / Department</th><th>Schedule</th><th>Response</th><th>Demo /100</th><th>Interview /100</th><th>Total</th><th>Rank</th><th>Remarks</th><th>Decision</th><th></th></tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.id}><td><input type="checkbox" checked={sel.has(r.id)} onChange={() => setSel((s) => { const n = new Set(s); n.has(r.id) ? n.delete(r.id) : n.add(r.id); return n; })} /></td>
          <td><Link to={`/admin/applications/${r.application_id}`}><b>{r.name}</b></Link><br /><small>{r.app_no}</small></td>
          <td>{r.post}<br /><small>{r.department}{r.specialization ? ` – ${r.specialization}` : ''}</small></td>
          <td>{new Date(r.scheduled_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</td>
          <td><Badge v={r.response} />{r.response_note && <><br /><small>{r.response_note}</small></>}</td>
          <td><input className="inp" style={{ width: 70 }} type="number" min="0" max="100" value={val(r, 'demo_marks')} onChange={(e) => setE(r, 'demo_marks', e.target.value)} /></td>
          <td><input className="inp" style={{ width: 70 }} type="number" min="0" max="100" value={val(r, 'interview_marks')} onChange={(e) => setE(r, 'interview_marks', e.target.value)} /></td>
          <td><b>{live(r)}</b></td><td>{rank[r.id] ?? '—'}</td>
          <td><input className="inp" style={{ width: 150 }} value={val(r, 'remarks')} onChange={(e) => setE(r, 'remarks', e.target.value)} /></td>
          <td><Badge v={r.decision} />{r.offer_sent_at && <><br /><small>letter sent</small></>}</td>
          <td>{edit[r.id] && <button className="btn sm" onClick={() => save(r)}>Save</button>}</td></tr>))}
        {!rows.length && <tr><td colSpan={12} style={{ textAlign: 'center', padding: 30, color: '#889' }}>No shortlisted candidates yet. Send call letters from the Applications page.</td></tr>}</tbody></table></div>
  </>);
}
