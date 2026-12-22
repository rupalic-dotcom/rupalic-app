import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, dl } from '../api.js';
import { Badge, ScopeFilters, useCatalog } from './shared.jsx';

const EMPTY = { school: '', department: '', post: '', elig: '', q: '', minPubs: '', minExp: '', minHIndex: '', phd: '', patents: '', netSet: '' };
const clean = (f) => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ''));

export default function Applications({ base }) {
  const cat = useCatalog();
  const [f, setF] = useState(EMPTY), [rows, setRows] = useState([]), [stats, setStats] = useState(null);
  const qs = new URLSearchParams(clean(f)).toString();
  const load = useCallback(() => { api('/admin/applications?' + qs).then(setRows); api('/admin/stats').then(setStats); }, [qs]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  const count = (post, el) => stats?.byPostElig.filter((x) => (!post || x.post === post) && (!el || x.elig_status === el)).reduce((a, b) => a + b.n, 0) || 0;
  const In = (k, label, type = 'number', extra = {}) => <label className="f">{label}<input type={type} value={f[k]} min="0" onChange={(e) => setF({ ...f, [k]: e.target.value })} {...extra} /></label>;
  const Sel = (k, label, opts) => <label className="f">{label}<select value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })}><option value="">Any</option>{opts.map((o) => <option key={o}>{o}</option>)}</select></label>;

  return (<>
    <div className="stats">
      <div className="stat"><b>{count()}</b><span>Total applications</span></div>
      <div className="stat"><b>{count(null, 'Eligible')}</b><span>Eligible</span></div>
      <div className="stat"><b>{count(null, 'Review')}</b><span>Needs review</span></div>
      <div className="stat"><b>{count(null, 'Not Eligible')}</b><span>Not eligible</span></div>
      {['Assistant Professor', 'Associate Professor', 'Professor'].map((p) => <div className="stat" key={p}><b>{count(p)}</b><span>{p}s ({count(p, 'Eligible')} eligible)</span></div>)}
    </div>
    <div className="card"><h2>Filters</h2>
      <div className="filters">
        <label className="f">Search<input placeholder="Name, app no., email" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></label>
        <ScopeFilters f={f} setF={setF} cat={cat} />
        {Sel('elig', 'Eligibility', ['Eligible', 'Review', 'Not Eligible'])}
        {In('minExp', 'Min. academic exp. (yrs)', 'number', { step: 0.5 })}{In('minPubs', 'Min. qualifying journal papers')}{In('minHIndex', 'Min. h-index')}
        {Sel('phd', 'PhD awarded', ['yes'])}{Sel('netSet', 'NET/SET', ['yes'])}{Sel('patents', 'Has patents', ['yes'])}
        <button className="btn sec" onClick={() => setF(EMPTY)}>Reset</button>
      </div></div>

    <div className="row" style={{ marginBottom: 10 }}><b>{rows.length} candidate(s)</b></div>
    <div className="scroll"><table className="t"><thead><tr>
      <th>App No.</th><th>Name</th><th>Post</th><th>Department</th><th>Eligibility</th><th>Acad. exp</th><th>Post-PhD</th><th>Q. papers</th><th>h-idx</th><th>Patents</th><th></th></tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.id}>
          <td>{r.appNo}</td><td><Link to={`${base}/applications/${r.id}`}><b>{r.name}</b></Link></td><td>{r.post}</td><td>{r.department}{r.specialization ? ` – ${r.specialization}` : ''}</td>
          <td><Badge v={r.elig} /></td><td>{r.academicYears} y</td><td>{r.postPhdYears} y</td><td>{r.pubs}</td><td>{r.hIndex}</td><td>{r.patents}</td>
          <td><a className="btn sec sm" href={dl(`/admin/applications/${r.id}/summary.pdf`)} target="_blank" rel="noreferrer">1-page PDF</a></td></tr>))}
        {!rows.length && <tr><td colSpan={11} style={{ textAlign: 'center', padding: 30, color: '#889' }}>No applications match the filters.</td></tr>}</tbody></table></div>
  </>);
}

