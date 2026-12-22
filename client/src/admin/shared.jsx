import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

export const Badge = ({ v }) => (v ? <span className={'badge ' + String(v).replace(/\s/g, '')}>{v}</span> : <span style={{ color: '#999' }}>—</span>);

export function useCatalog() { const [c, s] = useState(null); useEffect(() => { api('/catalog').then(s); }, []); return c; }

// school → department → post filter selects
export function ScopeFilters({ f, setF, cat }) {
  const school = cat?.schools.find((s) => s.id === f.school);
  return (<>
    <label className="f">School<select value={f.school || ''} onChange={(e) => setF({ ...f, school: e.target.value, department: '' })}><option value="">All</option>{cat?.schools.map((s) => <option key={s.id} value={s.id}>{s.name.replace('School of ', '')}</option>)}</select></label>
    <label className="f">Department<select value={f.department || ''} onChange={(e) => setF({ ...f, department: e.target.value })}><option value="">All</option>{(school ? school.departments : []).map((d) => <option key={d.name}>{d.name}</option>)}</select></label>
    <label className="f">Post<select value={f.post || ''} onChange={(e) => setF({ ...f, post: e.target.value })}><option value="">All</option>{cat?.posts.map((p) => <option key={p}>{p}</option>)}</select></label>
  </>);
}
export const Modal = ({ children, onClose }) => (<div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><div className="modal">{children}</div></div>);
