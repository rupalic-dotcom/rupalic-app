import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
const TYPE_NAMES = { text: 'Short text', textarea: 'Long text', number: 'Number', date: 'Date', select: 'Drop-down list', yesno: 'Yes / No' };

export default function FormSettings() {
  const [data, setData] = useState(null), [cfg, setCfg] = useState(null), [tab, setTab] = useState('fields');
  const [msg, setMsg] = useState(''), [err, setErr] = useState(''), [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false);
  const [nd, setNd] = useState({ school: '', name: '', track: 'general', specializations: '' });
  useEffect(() => { api('/admin/form-config').then((d) => { setData(d); setCfg(clone(d.config)); }).catch((e) => setErr(e.message)); }, []);
  if (!cfg) return <div className="card">{err || 'Loading…'}</div>;
  const edit = (fn) => { const c = clone(cfg); fn(c); setCfg(c); setDirty(true); setMsg(''); };
  const fld = (path) => cfg.fields[path] || {};
  const setField = (path, patch) => edit((c) => { c.fields[path] = { ...(c.fields[path] || {}), ...patch }; });
  const save = async () => {
    setBusy(true); setErr(''); setMsg('');
    try {
      const send = clone(cfg);
      send.custom = send.custom.map((f) => ({ ...f, options: f.type === 'select' ? String(f._opts ?? (f.options || []).join(', ')).split(',').map((x) => x.trim()).filter(Boolean) : [] }));
      send.depts.add = send.depts.add.map((d) => ({ ...d, specializations: Array.isArray(d.specializations) ? d.specializations : String(d.specializations || '').split(',').map((x) => x.trim()).filter(Boolean) }));
      const r = await api('/admin/form-config', { method: 'PUT', body: { config: send } });
      setData(r); setCfg(clone(r.config)); setDirty(false); setMsg('Saved. The candidate form now uses these settings. Applications already submitted are not changed.');
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const sections = [...new Set(data.registry.map((r) => r.section))];

  return (<>
    <div className="card"><h2 style={{ marginTop: 0 }}>Application form settings</h2>
      <p style={{ margin: 0, color: '#6b5a55' }}>Rename, hide or make fields optional, add your own fields and documents, and open or close departments. Changes apply to candidates who open or submit the form after you save; applications already submitted keep their answers.
        Fields marked 🔒 can be renamed only, because the eligibility check or identification depends on them.</p></div>
    {err && <div className="err">{err}</div>}{msg && <div className="okbox">{msg}</div>}
    <div className="tabs">{[['fields', 'Standard fields'], ['custom', 'Additional fields'], ['docs', 'Documents'], ['depts', 'Departments'], ['hist', 'History']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>

    {tab === 'fields' && <>
      {sections.map((sec) => (<div className="card" key={sec}><h2>{sec}</h2>
        <table className="t cfg-table"><thead><tr><th>Label shown to candidates</th><th>Show</th><th>Required</th></tr></thead><tbody>
          {data.registry.filter((r) => r.section === sec).map((r) => {
            const o = fld(r.path), hidden = !!o.hidden, req = o.required !== undefined ? o.required : r.req;
            return (<tr key={r.path}><td><input type="text" value={o.label ?? r.label} onChange={(e) => setField(r.path, { label: e.target.value })} />{r.protected && <span className="lock"> 🔒</span>}</td>
              <td><input type="checkbox" checked={!hidden} disabled={r.protected} onChange={(e) => setField(r.path, { hidden: !e.target.checked })} /></td>
              <td><input type="checkbox" checked={!hidden && req} disabled={r.protected || hidden} onChange={(e) => setField(r.path, { required: e.target.checked })} /></td></tr>);
          })}</tbody></table></div>))}
      <div className="card"><h2>Sections on the "Projects & patents" page</h2>
        {data.sections.map(([k, l]) => <label className="row" key={k} style={{ marginBottom: 6 }}><input type="checkbox" checked={!cfg.sections[k]?.hidden} onChange={(e) => edit((c) => { c.sections[k] = { hidden: !e.target.checked }; })} /> Show "{l}"</label>)}</div>
    </>}

    {tab === 'custom' && <div className="card"><h2>Additional fields</h2>
      <p style={{ marginTop: 0, color: '#6b5a55' }}>Fields you add appear in an "Additional information" box on the chosen page, are checked when the candidate fills them, and are included in the application PDF and the Master Excel (as extra columns).</p>
      {cfg.custom.length === 0 && <p>No additional fields yet.</p>}
      {cfg.custom.map((f, i) => (<div className="list-item" key={f.id || 'n' + i} style={f.removed ? { opacity: 0.55 } : null}>
        <div className="grid">
          <label className="f">Label<input type="text" value={f.label} onChange={(e) => edit((c) => { c.custom[i].label = e.target.value; })} /></label>
          <label className="f">Type<select value={f.type} onChange={(e) => edit((c) => { c.custom[i].type = e.target.value; })}>{data.customTypes.map((t) => <option key={t} value={t}>{TYPE_NAMES[t]}</option>)}</select></label>
          <label className="f">Appears on<select value={f.step} onChange={(e) => edit((c) => { c.custom[i].step = Number(e.target.value); })}>{Object.entries(data.customSteps).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          {f.type === 'select' && <label className="f span2">Options (separate with commas)<input type="text" value={f._opts ?? (f.options || []).join(', ')} onChange={(e) => edit((c) => { c.custom[i]._opts = e.target.value; })} /></label>}
          <label className="f span2">Help text (optional)<input type="text" value={f.help || ''} onChange={(e) => edit((c) => { c.custom[i].help = e.target.value; })} /></label>
          <label className="row"><input type="checkbox" checked={!!f.required} onChange={(e) => edit((c) => { c.custom[i].required = e.target.checked; })} /> Required</label>
        </div>
        <div className="row" style={{ marginTop: 8 }}>{f.removed && <b style={{ color: '#b3261e' }}>Removed from the form (old answers are kept)</b>}<span className="spacer" />
          {f.id ? <button className="btn sec sm" onClick={() => edit((c) => { c.custom[i].removed = !c.custom[i].removed; })}>{f.removed ? 'Restore' : 'Remove from form'}</button>
            : <button className="btn danger sm" onClick={() => edit((c) => { c.custom.splice(i, 1); })}>Discard</button>}</div></div>))}
      <button className="btn sec" onClick={() => edit((c) => { c.custom.push({ id: '', label: '', type: 'text', options: [], step: 1, required: false, help: '' }); })}>+ Add a field</button></div>}

    {tab === 'docs' && <><div className="card"><h2>Standard documents</h2>
      <table className="t cfg-table"><thead><tr><th>Name shown to candidates</th><th>Show</th></tr></thead><tbody>
        {data.docMeta.map((d) => <tr key={d.key}><td><input type="text" value={cfg.docs[d.key]?.label ?? d.label} onChange={(e) => edit((c) => { c.docs[d.key] = { ...(c.docs[d.key] || {}), label: e.target.value }; })} />{d.protected && <span className="lock"> 🔒</span>}</td>
          <td><input type="checkbox" checked={!cfg.docs[d.key]?.hidden} disabled={d.protected} onChange={(e) => edit((c) => { c.docs[d.key] = { ...(c.docs[d.key] || {}), hidden: !e.target.checked }; })} /></td></tr>)}</tbody></table>
      <p className="hint" style={{ marginBottom: 0 }}>Some documents are asked only when they apply (for example the Ph.D. certificate when Ph.D. details are entered, or caste documents for reserved categories). Hiding one removes it for everybody.</p></div>
      <div className="card"><h2>Additional documents</h2>
        {cfg.customDocs.length === 0 && <p>No additional documents yet.</p>}
        {cfg.customDocs.map((d, i) => (<div className="list-item" key={d.key || 'n' + i} style={d.removed ? { opacity: 0.55 } : null}><div className="grid">
          <label className="f span2">Document name<input type="text" value={d.label} onChange={(e) => edit((c) => { c.customDocs[i].label = e.target.value; })} /></label>
          <label className="row"><input type="checkbox" checked={!!d.required} onChange={(e) => edit((c) => { c.customDocs[i].required = e.target.checked; })} /> Mandatory for all candidates</label>
          <label className="row"><input type="checkbox" checked={!!d.multi} onChange={(e) => edit((c) => { c.customDocs[i].multi = e.target.checked; })} /> Allow several files</label></div>
          <div className="row" style={{ marginTop: 8 }}><span className="spacer" />{d.key ? <button className="btn sec sm" onClick={() => edit((c) => { c.customDocs[i].removed = !c.customDocs[i].removed; })}>{d.removed ? 'Restore' : 'Remove from form'}</button>
            : <button className="btn danger sm" onClick={() => edit((c) => { c.customDocs.splice(i, 1); })}>Discard</button>}</div></div>))}
        <button className="btn sec" onClick={() => edit((c) => { c.customDocs.push({ key: '', label: '', required: false, multi: false }); })}>+ Add a document</button></div></>}

    {tab === 'depts' && <><div className="card"><h2>Departments</h2>
      <p style={{ marginTop: 0, color: '#6b5a55' }}>Untick a department to close it for new applications (existing applications are kept).</p>
      {data.schools.map((s) => (<div key={s.id} style={{ marginBottom: 12 }}><b>{s.name}</b>
        {s.departments.map((d) => { const key = `${s.id}|${d.name}`, hidden = cfg.depts.hide.includes(key); return (
          <label className="row" key={d.name} style={{ margin: '4px 0 0 12px' }}><input type="checkbox" checked={!hidden} onChange={(e) => edit((c) => { c.depts.hide = e.target.checked ? c.depts.hide.filter((x) => x !== key) : [...c.depts.hide, key]; })} /> {d.name}{d.added && <span className="badge Pending">added</span>}
            {d.added && <button className="btn danger sm" onClick={(ev) => { ev.preventDefault(); edit((c) => { c.depts.add = c.depts.add.filter((x) => !(x.school === s.id && x.name === d.name)); c.depts.hide = c.depts.hide.filter((x) => x !== key); }); }}>Remove</button>}</label>); })}
        {cfg.depts.add.filter((d) => d.school === s.id && !s.departments.some((x) => x.name === d.name)).map((d) => <div key={d.name} style={{ margin: '4px 0 0 12px', color: '#6b5a55' }}>New (unsaved): {d.name}</div>)}</div>))}</div>
      <div className="card"><h2>Add a department</h2><div className="grid">
        <label className="f">School<select value={nd.school} onChange={(e) => setNd({ ...nd, school: e.target.value })}><option value="">— select —</option>{data.schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="f">Department name<input type="text" value={nd.name} onChange={(e) => setNd({ ...nd, name: e.target.value })} /></label>
        <label className="f">Eligibility rules to apply<select value={nd.track} onChange={(e) => setNd({ ...nd, track: e.target.value })}><option value="general">General (Master's ≥55% + NET/SET or Ph.D.)</option><option value="engineering">Engineering (M.E./M.Tech. mandatory)</option></select></label>
        <label className="f">Specializations (optional, comma separated)<input type="text" value={nd.specializations} onChange={(e) => setNd({ ...nd, specializations: e.target.value })} /></label></div>
        <button className="btn sec" style={{ marginTop: 10 }} disabled={!nd.school || nd.name.trim().length < 2} onClick={() => { edit((c) => { c.depts.add.push({ school: nd.school, name: nd.name.trim(), track: nd.track, specializations: nd.specializations }); }); setNd({ school: '', name: '', track: 'general', specializations: '' }); }}>Add department</button></div></>}

    {tab === 'hist' && <div className="card"><h2>Saved versions</h2>
      <p style={{ marginTop: 0, color: '#6b5a55' }}>Every save is kept. "Load" puts that version into the editor; it is applied only when you press Save.</p>
      <table className="t"><tbody>{data.history.map((h) => <tr key={h.id}><td>{h.at} UTC</td><td>{h.by_user}</td><td><button className="btn sec sm" onClick={async () => { const c = await api('/admin/form-config/history/' + h.id); setCfg(clone({ fields: {}, sections: {}, custom: [], docs: {}, customDocs: [], depts: { add: [], hide: [] }, ...c })); setDirty(true); setTab('fields'); setMsg('Version loaded into the editor. Press Save to apply it.'); }}>Load</button></td></tr>)}
        {!data.history.length && <tr><td>No changes saved yet.</td></tr>}</tbody></table></div>}

    <div className="savebar"><button className="btn ok" disabled={busy || !dirty} onClick={save}>{busy ? 'Saving…' : 'Save changes'}</button>
      {dirty && <span style={{ color: '#b7791f' }}>You have unsaved changes.</span>}
      {dirty && <button className="btn sec" onClick={() => { setCfg(clone(data.config)); setDirty(false); }}>Discard changes</button>}</div>
  </>);
}
