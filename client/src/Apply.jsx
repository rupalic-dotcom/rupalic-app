import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getCand } from './api.js';

const Ctx = createContext(null);
const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const setIn = (o, p, v) => { const [k, ...r] = p.split('.'); const base = Array.isArray(o) ? [...o] : { ...o }; base[k] = r.length ? setIn(o?.[k] ?? {}, r.join('.'), v) : v; return base; };

const eduBlank = { degree: '', discipline: '', institute: '', university: '', board: '', year: '', marks: '', outOf: '', percentage: '', class: '' };
const initial = {
  school: '', department: '', specialization: '', post: '',
  personal: { firstName: '', middleName: '', surname: '', fullName: '', dob: '', mobile1: '', mobile2: '', email: '', religion: '', category: '', caste: '', pan: '', aadhaar: '', addressCorr: '', addressPerm: '' },
  education: { ssc: { ...eduBlank }, hsc: { ...eduBlank }, ug: { ...eduBlank }, pg: { ...eduBlank }, phd: { status: 'None', subject: '', institute: '', university: '', awardDate: '', thesisTitle: '' }, netSet: { status: 'None', year: '' } },
  experience: [],
  publications: { journal: { scopus: '', wos: '', ugc: '', nonIndexed: '' }, conference: { intl: { count: '', scopus: false, scopusCount: '' }, national: { count: '', scopus: false, scopusCount: '' } }, quartile: { q1: '', q2: '', q3: '', q4: '' }, uniqueQualifyingJournals: '', citations: '', hIndex: '', i10Index: '', scholarLink: '', wosLink: '', scopusLink: '' },
  projects: [], patents: [], responsibilities: [], custom: {},
};
const CLASSES = ['Distinction', 'First Class', 'Higher Second', 'Second Class', 'Pass'];

const today = new Date().toISOString().slice(0, 10), thisYear = new Date().getFullYear();
const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const nice = (d) => { const x = new Date(d); return isNaN(x) ? d : x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };
// the message shown under a field; '' when the value is fine
function errorFor(v, { label, type, required, pattern, min, max, check, msg, isSelect }) {
  if (v === '' || v == null) return required ? (isSelect ? `Please select: ${label}` : `${label} is required`) : '';
  if (pattern && !new RegExp('^(?:' + pattern + ')$').test(v)) return msg || `${label} is not in the correct format`;
  if (type === 'email' && !emailRe.test(v)) return 'Enter a valid email address';
  if (type === 'url') { try { if (!/^https?:$/.test(new URL(v).protocol)) throw 0; } catch { return 'Enter the full web address, starting with https://'; } }
  if (type === 'number') {
    const n = Number(v);
    if (isNaN(n)) return `${label} must be a number`;
    if (min !== undefined && min !== '' && n < Number(min)) return `${label} must be at least ${min}`;
    if (max !== undefined && max !== '' && n > Number(max)) return `${label} must not be more than ${max}`;
  }
  if (type === 'date') {
    if (isNaN(new Date(v))) return `${label} is not a valid date`;
    if (max && v > max) return max === today ? `${label} cannot be a future date` : `${label} cannot be after ${nice(max)}`;
    if (min && v < min) return `${label} cannot be before ${nice(min)}`;
  }
  return (check && check(v)) || '';
}

// One form field: label, input, hint and the live error message. Honours the administrator's form settings (rename / hide / required).
function F({ label, path, type = 'text', options, req, hint, span, check, msg, after, digits, upper, ...rest }) {
  const { form, set, cfg, show } = useContext(Ctx);
  const ov = cfg.fields?.[path] || {};
  const [touched, setTouched] = useState(false);
  const ref = useRef(null);
  const v = get(form, path) ?? '';
  const lab = ov.label || label;
  const required = ov.required !== undefined ? ov.required : !!req;
  const off = rest.disabled || rest.readOnly;
  const err = ov.hidden || off ? '' : errorFor(String(v), { label: lab, type, required, pattern: rest.pattern, min: rest.min, max: rest.max, check, msg, isSelect: !!options });
  useEffect(() => { ref.current?.setCustomValidity?.(err); }, [err, ov.hidden]);
  if (ov.hidden) return null;
  const shown = (touched || show) && err;
  const onChange = (e) => { let nv = e.target.value; if (digits) nv = nv.replace(/\D/g, ''); if (upper) nv = nv.toUpperCase(); set(path, nv); setTouched(true); after && after(nv); };
  const common = { ref, value: v, onChange, onBlur: () => setTouched(true), required: required && !off, 'aria-invalid': !!shown, ...rest };
  return (
    <label className={'f ' + (span ? 'span' + span : '') + (shown ? ' invalid' : '')}>
      <span className={required ? 'req' : ''}>{lab}</span>
      {options ? (
        <select {...common}><option value="">— select —</option>{options.map((o) => <option key={o.value ?? o} value={o.value ?? o}>{o.label ?? o}</option>)}</select>
      ) : type === 'textarea' ? (
        <textarea rows={3} {...common} />
      ) : (
        <input type={type} {...common} />
      )}
      {shown ? <span className="errmsg">{err}</span> : hint && <span className="hint">{hint}</span>}
    </label>
  );
}

function EduBlock({ k, title, degrees, board }) {
  const { form, set } = useContext(Ctx);
  const x = form.education[k];
  const pct = (m, o) => { if (+m > 0 && +o > 0) set(`education.${k}.percentage`, ((+m / +o) * 100).toFixed(2)); };
  return (
    <div className="card"><h2>{title}</h2>
      <div className="grid">
        {degrees && <F label="Degree" path={`education.${k}.degree`} options={degrees} req />}
        {degrees && <F label="Discipline / specialization" path={`education.${k}.discipline`} req />}
        <F label={board ? 'School / college' : 'Institute'} path={`education.${k}.institute`} req />
        <F label={board ? 'Board' : 'University'} path={`education.${k}.${board ? 'board' : 'university'}`} req />
        <F label="Year of passing" path={`education.${k}.year`} type="number" min="1960" max={thisYear} req digits />
        <F label="Marks obtained" path={`education.${k}.marks`} type="number" step="0.01" min="0" req after={(v) => pct(v, x.outOf)} check={(v) => (+x.outOf > 0 && +v > +x.outOf ? 'Marks obtained cannot be more than "Out of"' : '')} />
        <F label="Out of" path={`education.${k}.outOf`} type="number" step="0.01" min="1" req after={(v) => pct(x.marks, v)} />
        <F label="Percentage" path={`education.${k}.percentage`} type="number" step="0.01" min="1" max="100" req hint="Auto-calculated; edit if your university gives a CGPA→% conversion" />
        <F label="Class / grade" path={`education.${k}.class`} options={CLASSES} req />
      </div>
    </div>
  );
}

function ConfRow({ k, label }) {
  const { form, set } = useContext(Ctx);
  const x = form.publications.conference[k];
  const base = `publications.conference.${k}`;
  return (<>
    <F label={`${label} conference papers`} path={`${base}.count`} type="number" min="0" digits />
    <label className="row" style={{ alignSelf: 'end', paddingBottom: 9 }}><input type="checkbox" checked={!!x.scopus} onChange={(e) => set(`${base}.scopus`, e.target.checked)} /> Scopus indexed</label>
    {x.scopus ? <F label="How many of these are Scopus indexed" path={`${base}.scopusCount`} type="number" min="1" max={x.count || undefined} req digits /> : <div />}
  </>);
}

function Repeater({ path, blank, title, children, addLabel }) {
  const { form, set } = useContext(Ctx);
  const list = get(form, path);
  return (
    <>
      {list.map((_, i) => (
        <div className="list-item" key={i}>
          <div className="row"><b>{title} #{i + 1}</b><span className="spacer" /><button type="button" className="btn danger sm" onClick={() => set(path, list.filter((_, j) => j !== i))}>Remove</button></div>
          <div className="grid" style={{ marginTop: 8 }}>{children(`${path}.${i}`, i)}</div>
        </div>
      ))}
      <button type="button" className="btn sec" onClick={() => set(path, [...list, { ...blank }])}>+ {addLabel}</button>
    </>
  );
}

// Additional fields defined by the administrator for a step
function Custom({ step }) {
  const { cfg } = useContext(Ctx);
  const defs = (cfg.custom || []).filter((f) => f.step === step);
  if (!defs.length) return null;
  return (<div className="card"><h2>Additional information</h2><div className="grid">
    {defs.map((f) => <F key={f.id} label={f.label} path={`custom.${f.id}`} req={f.required} hint={f.help}
      type={f.type === 'textarea' ? 'textarea' : f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}
      options={f.type === 'select' ? f.options : f.type === 'yesno' ? ['Yes', 'No'] : undefined} span={f.type === 'textarea' ? 2 : undefined} />)}
  </div></div>);
}

const catOf = (f, cat) => cat?.categories.find((c) => c.name === f.personal.category);
const jc = ((f) => ['scopus', 'wos', 'ugc', 'nonIndexed'].reduce((t, k) => t + (+f.publications.journal[k] || 0), 0) + (+f.publications.conference.intl.count || 0) + (+f.publications.conference.national.count || 0));
// when each built-in document becomes mandatory (labels come from the server so the administrator can rename them)
const ALWAYS = () => true;
const DOC_RULES = {
  resume: [ALWAYS], photo: [ALWAYS], ssc: [ALWAYS], hsc: [ALWAYS], ug: [ALWAYS], pg: [ALWAYS], aadhaar: [ALWAYS], pan: [ALWAYS],
  phd: [(f) => f.education.phd.status !== 'None', 'you entered Ph.D. details'],
  caste_certificate: [(f, c) => !!catOf(f, c)?.caste, 'you selected a reserved category'],
  caste_validity: [(f, c) => !!catOf(f, c)?.caste, 'you selected a reserved category'],
  non_creamy_layer: [() => false],
  experience: [(f) => f.experience.length > 0, 'you entered work experience'],
  net_set: [(f) => f.education.netSet.status !== 'None', 'you selected NET/SET/SLET'],
  publications: [(f) => jc(f) > 0, 'you entered research publications'],
  projects: [(f, c) => f.projects.length > 0 && !c.form.sections?.projects?.hidden, 'you entered funded projects'],
  patents: [(f, c) => f.patents.length > 0 && !c.form.sections?.patents?.hidden, 'you entered patents'],
};
const docList = (cat) => cat.form.docs.map((d) => ({ ...d, rule: d.custom ? [() => !!d.required, 'the university requires it'] : DOC_RULES[d.key] || [() => false] }));

// which wizard step a server error message belongs to
const stepOf = (m, cfg) => {
  const c = (cfg?.custom || []).find((f) => m.startsWith('Additional information – ' + f.label));
  if (c) return c.step;
  return /document|upload|file/i.test(m) ? 6
  : /patent|project/i.test(m) ? 5
  : /conference|journal|publication/i.test(m) ? 4
  : /experience/i.test(m) ? 3
  : /^(SSC|HSC|UG|PG|PhD)|NET\/|percentage/i.test(m) ? 2
  : /PAN|Aadhaar|mobile|email|address|date of birth|first name|surname|full name|religion|caste|category/i.test(m) ? 1
  : /school|department|specialization|post is required|invalid post|not open/i.test(m) ? 0
  : 1;
};

const STEPS = ['Post', 'Basic details', 'Education', 'Experience', 'Research', 'Projects & patents', 'Documents', 'Review & submit'];
const ageCheck = (v) => { const age = (Date.now() - new Date(v)) / 31557600000; return age >= 21 && age <= 75 ? '' : 'Age must be between 21 and 75 years. Please check the date of birth (day, month and year).'; };

function DocRow({ d, req, why, files, setFiles }) {
  const { show } = useContext(Ctx);
  const [touched, setTouched] = useState(false), [bad, setBad] = useState('');
  const ref = useRef(null);
  const has = files[d.key]?.length > 0;
  const short = d.label.split(' (')[0];
  const err = bad || (req && !has ? `${short}: please upload the file` : '');
  useEffect(() => { ref.current?.setCustomValidity(err); }, [err]);
  const shown = (touched || show) && err;
  const onPick = (e) => {
    setTouched(true); const list = Array.from(e.target.files);
    const okTypes = d.key === 'photo' ? ['image/jpeg', 'image/png'] : ['application/pdf', 'image/jpeg', 'image/png'];
    if (list.some((f) => f.size > 5 * 1024 * 1024)) { setBad('Each file must be 5 MB or smaller. Please choose a smaller file.'); e.target.value = ''; setFiles((x) => ({ ...x, [d.key]: [] })); return; }
    if (list.some((f) => !okTypes.includes(f.type))) { setBad(d.key === 'photo' ? 'Photo must be a JPG or PNG image.' : 'Only PDF, JPG or PNG files are allowed.'); e.target.value = ''; setFiles((x) => ({ ...x, [d.key]: [] })); return; }
    setBad(''); setFiles((x) => ({ ...x, [d.key]: list }));
  };
  return (<label className={'f' + (shown ? ' invalid' : '')}><span className={req ? 'req' : ''}>{d.label}</span>
    <input ref={ref} type="file" multiple={!!d.multi} accept={d.key === 'photo' ? 'image/jpeg,image/png' : 'application/pdf,image/jpeg,image/png'} onChange={onPick} onBlur={() => setTouched(true)} aria-invalid={!!shown} />
    {shown ? <span className="errmsg">{err}</span> : <>
      {req && why && <span className="hint">Mandatory because {why}</span>}{!req && <span className="hint">Optional</span>}
      {has && <span className="hint">✔ {files[d.key].map((f) => f.name).join(', ')}</span>}</>}</label>);
}

const KVs = ({ items }) => <dl className="kv">{items.map(([k, v]) => [<dt key={k}>{k}</dt>, <dd key={k + 'v'}>{v === '' || v == null ? '—' : String(v)}</dd>])}</dl>;
const eduLine = (l, x) => <tr key={l}><td>{l}</td><td>{[x.degree, x.discipline].filter(Boolean).join(' – ') || '—'}</td><td>{x.institute}</td><td>{x.university || x.board}</td><td>{x.year}</td><td>{x.marks}/{x.outOf}</td><td>{x.percentage}%</td><td>{x.class}</td></tr>;

function Review({ form, cat, cfg, files, goto, sameAddr }) {
  const p = form.personal, e = form.education, pb = form.publications, c = pb.conference;
  const hid = (path) => cfg.fields?.[path]?.hidden;
  const Sect = ({ title, step, children }) => (<div className="sect"><div className="row"><h3 style={{ margin: 0 }}>{title}</h3><span className="spacer" /><button type="button" className="btn sec sm" onClick={() => goto(step)}>✎ Edit</button></div>{children}</div>);
  const school = cat.schools.find((s) => s.id === form.school);
  const fullName = [p.firstName, p.middleName, p.surname].map((x) => x.trim()).filter(Boolean).join(' ');
  const photo = files.photo?.[0];
  return (<div className="review">
    <Sect title="Post applied for" step={0}><KVs items={[['School', school?.name], ['Department', form.department], ['Specialization', form.specialization], ['Post', form.post]]} /></Sect>
    <Sect title="Basic details" step={1}>
      <div className="row" style={{ alignItems: 'flex-start', gap: 16 }}>
        <div style={{ flex: 1 }}><KVs items={[['Name', fullName], ['Date of birth', nice(p.dob)], ['Mobile', [p.mobile1, p.mobile2].filter(Boolean).join(' / ')], ['Email', p.email], !hid('personal.religion') && ['Religion', p.religion], ['Category', p.category + (p.caste ? ` (${p.caste})` : '')], ['PAN', p.pan], ['Aadhaar', p.aadhaar],
          !hid('personal.addressCorr') && ['Correspondence address', p.addressCorr], !hid('personal.addressPerm') && ['Permanent address', sameAddr ? p.addressCorr : p.addressPerm]].filter(Boolean)} /></div>
        {photo && photo.type.startsWith('image/') && <img alt="Your photo" src={URL.createObjectURL(photo)} style={{ width: 96, height: 120, objectFit: 'cover', border: '1px solid #ccc', borderRadius: 6 }} />}
      </div></Sect>
    <Sect title="Education" step={2}><table className="t"><thead><tr><th>Level</th><th>Degree</th><th>Institute</th><th>University / Board</th><th>Year</th><th>Marks</th><th>%</th><th>Class</th></tr></thead><tbody>
      {eduLine('SSC', e.ssc)}{eduLine('HSC', e.hsc)}{eduLine('UG', e.ug)}{eduLine('PG', e.pg)}</tbody></table>
      <KVs items={[['Ph.D.', e.phd.status + (e.phd.subject ? ` – ${e.phd.subject}` : '') + (e.phd.institute ? `, ${e.phd.institute}` : '')], e.phd.awardDate && ['Ph.D. award date', nice(e.phd.awardDate)], ['NET / SET / SLET', e.netSet.status + (e.netSet.year ? ` (${e.netSet.year})` : '')]].filter(Boolean)} /></Sect>
    <Sect title="Experience" step={3}>{form.experience.length ? <table className="t"><thead><tr><th>Type</th><th>Designation</th><th>Organization</th><th>From</th><th>To</th></tr></thead><tbody>
      {form.experience.map((x, i) => <tr key={i}><td>{x.type}</td><td>{x.designation}</td><td>{x.organization} ({x.orgType})</td><td>{nice(x.from)}</td><td>{x.current ? 'Present' : nice(x.to)}</td></tr>)}</tbody></table> : <p style={{ margin: '6px 0 0' }}>No experience entered.</p>}</Sect>
    <Sect title="Research" step={4}><KVs items={[['Journal papers', `Scopus ${pb.journal.scopus || 0} · Web of Science ${pb.journal.wos || 0} · UGC CARE ${pb.journal.ugc || 0} · Non-indexed ${pb.journal.nonIndexed || 0}`],
      ['Conference papers', `International ${c.intl.count || 0}${c.intl.scopus ? ` (${c.intl.scopusCount} Scopus)` : ''} · National ${c.national.count || 0}${c.national.scopus ? ` (${c.national.scopusCount} Scopus)` : ''}`],
      ['Unique qualifying journals', pb.uniqueQualifyingJournals], ['Citations / h-index / i10', `${pb.citations || 0} / ${pb.hIndex || 0} / ${pb.i10Index || 0}`]]} /></Sect>
    <Sect title="Projects, patents and responsibilities" step={5}>
      {!cfg.sections?.projects?.hidden && <p style={{ margin: '6px 0' }}><b>Funded projects:</b> {form.projects.length ? form.projects.map((x) => `${x.title} (${x.organization}, ₹${x.amount})`).join('; ') : 'none'}</p>}
      {!cfg.sections?.patents?.hidden && <p style={{ margin: '6px 0' }}><b>Patents:</b> {form.patents.length ? form.patents.map((x) => `${x.title} (${x.type === 'Other' ? x.typeOther : x.type}, ${x.origin}, ${x.status})`).join('; ') : 'none'}</p>}
      {!cfg.sections?.responsibilities?.hidden && <p style={{ margin: '6px 0' }}><b>Responsibilities:</b> {form.responsibilities.length ? form.responsibilities.map((x) => `${x.portfolio} – ${x.organization}`).join('; ') : 'none'}</p>}</Sect>
    {(cfg.custom || []).some((f) => String(form.custom?.[f.id] ?? '') !== '') && <Sect title="Additional information" step={(cfg.custom.find((f) => String(form.custom?.[f.id] ?? '') !== '') || {}).step || 1}><KVs items={cfg.custom.map((f) => [f.label, form.custom?.[f.id]])} /></Sect>}
    <Sect title="Documents attached" step={6}><ul style={{ margin: '6px 0 0 18px', padding: 0 }}>{docList(cat).filter((d) => files[d.key]?.length).map((d) => <li key={d.key}>{d.label.split(' (')[0]}: {files[d.key].map((f) => f.name).join(', ')}</li>)}</ul></Sect>
  </div>);
}

export default function Apply() {
  const [cat, setCat] = useState(null);
  const nav = useNavigate();
  const cand = getCand();
  const [form, setForm] = useState({ ...initial, personal: { ...initial.personal, email: cand.email || '' } });
  const [loaded, setLoaded] = useState(false), [savedAt, setSavedAt] = useState(null), [resumed, setResumed] = useState(false);
  const sentRef = useRef(false), timer = useRef();
  const [step, setStep] = useState(0);
  const [files, setFiles] = useState({});
  const [sameAddr, setSame] = useState(false);
  const [errs, setErrs] = useState([]);
  const [busy, setBusy] = useState(false);
  const [agree, setAgree] = useState(false), [confirm, setConfirm] = useState(false), [show, setShow] = useState(false);

  const restore = (d) => ({ ...initial, ...d, personal: { ...initial.personal, ...d.personal, email: cand.email }, education: { ...initial.education, ...d.education }, patents: Array.isArray(d.patents) ? d.patents : [], custom: d.custom || {},
    publications: d.publications?.conference?.intl ? { ...initial.publications, ...d.publications } : initial.publications });
  useEffect(() => {
    if (!cand.token) { nav('/'); return; }
    api('/catalog').then(setCat);
    api('/me/draft').then((d) => { if (d) { setForm(restore(d.data)); setStep(Math.min(d.step || 0, 6)); setResumed(true); } }).catch(() => {}).finally(() => setLoaded(true));
  }, []);
  const saveDraft = async (f = form, s = step) => { if (sentRef.current) return; try { await api('/me/draft', { method: 'PUT', body: { data: f, step: Math.min(s, 6) } }); setSavedAt(new Date()); } catch { /* offline: next change retries */ } };
  useEffect(() => { // auto-save 1.5 s after the last change
    if (!loaded) return; clearTimeout(timer.current); timer.current = setTimeout(() => saveDraft(), 1500); return () => clearTimeout(timer.current);
  }, [form, step, loaded]);
  useEffect(() => { setShow(false); }, [step]);
  const set = (p, v) => setForm((f) => setIn(f, p, v));

  if (!cat || !loaded) return <p>Loading…</p>;
  const cfg = cat.form;
  const school = cat.schools.find((s) => s.id === form.school);
  const dept = school?.departments.find((d) => d.name === form.department);
  const phdAwarded = form.education.phd.status === 'Awarded';
  const needPhd = ['Associate Professor', 'Professor'].includes(form.post);
  const goto = (i) => { setStep(i); setErrs([]); window.scrollTo(0, 0); };

  // "Save & continue": every field is checked; the first wrong one is highlighted and focused
  const next = (e) => {
    e.preventDefault(); setErrs([]);
    const fm = e.currentTarget;
    if (!fm.checkValidity()) {
      setShow(true);
      const bad = fm.querySelector(':invalid');
      bad?.scrollIntoView({ block: 'center', behavior: 'smooth' }); bad?.focus({ preventScroll: true });
      setErrs(['Some fields need your attention. They are marked in red below.']); return;
    }
    goto(step + 1);
  };
  const submit = async () => {
    setErrs([]); setConfirm(false);
    const missing = docList(cat).filter((d) => d.rule[0](form, cat) && !files[d.key]?.length).map((d) => `Please upload: ${d.label}`);
    if (missing.length) { setErrs(missing); setStep(6); return; }
    setBusy(true);
    try {
      const fd = new FormData();
      const data = { ...form, personal: { ...form.personal, fullName: [form.personal.firstName, form.personal.middleName, form.personal.surname].map((x) => x.trim()).filter(Boolean).join(' '), pan: form.personal.pan.toUpperCase(), addressPerm: sameAddr ? form.personal.addressCorr : form.personal.addressPerm } };
      fd.append('data', JSON.stringify(data));
      Object.entries(files).forEach(([k, list]) => Array.from(list).forEach((f) => fd.append(k, f)));
      const r = await api('/applications', { method: 'POST', form: fd });
      sentRef.current = true; nav('/', { state: { submitted: r.appNo } });
    } catch (err) { const list = err.errors || [err.message]; setErrs(list); setStep(Math.min(...list.map((m) => stepOf(m, cfg)))); window.scrollTo(0, 0); } finally { setBusy(false); }
  };

  const Nav = () => (
    <div className="row" style={{ marginTop: 8 }}>
      {step > 0 && <button type="button" className="btn sec" onClick={() => goto(step - 1)}>← Back</button>}
      <span className="spacer" />
      <button className="btn">{step === 6 ? 'Review application →' : 'Save & continue →'}</button>
    </div>
  );
  const docs = docList(cat);

  return (
    <Ctx.Provider value={{ form, set, cfg, show }}>
      <div className="row" style={{ marginBottom: 8, color: '#6b5a55' }}>{resumed && <span>Your saved draft was restored. </span>}<span className="spacer" />{savedAt && <span>✔ Draft saved {savedAt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>}<button type="button" className="btn sec sm" onClick={() => saveDraft()}>Save draft</button></div>
      <div className="stepper">{STEPS.map((s, i) => <div key={s} className={i === step ? 'on' : i < step ? 'done' : ''}>{i + 1}. {s}</div>)}</div>
      {errs.length > 0 && <div className="err"><b>{errs.length === 1 && errs[0].startsWith('Some fields') ? errs[0] : 'Please fix the following:'}</b>{!(errs.length === 1 && errs[0].startsWith('Some fields')) && <ul>{errs.map((e, i) => <li key={i}>{e}</li>)}</ul>}</div>}

      {step === 0 && (
        <form onSubmit={next} noValidate><div className="card"><h2>Select the post</h2>
          <div className="grid c2">
            <F label="School" path="school" options={cat.schools.map((s) => ({ value: s.id, label: s.name }))} req after={() => setForm((f) => ({ ...f, department: '', specialization: '' }))} />
            <F label="Department / discipline" path="department" options={school?.departments.map((d) => d.name) || []} req disabled={!school} after={() => setForm((f) => ({ ...f, specialization: '' }))} />
            {dept?.specializations && <F label="Specialization" path="specialization" options={dept.specializations} req />}
            <F label="Post applied for" path="post" options={cat.posts} req />
          </div>
          {form.post && <p className="hint" style={{ color: '#556' }}>
            {form.post === 'Assistant Professor' && 'Engineering departments: M.E./M.Tech. is mandatory (Ph.D. preferred). Other departments: Master\'s with ≥55% and NET/SET/SLET, or Ph.D.'}
            {form.post === 'Associate Professor' && 'Ph.D. mandatory; ≥2 years post-Ph.D.; ≥7 Scopus/Web of Science/UGC CARE papers; ≥8 years teaching/research in a university, college or accredited research institution.'}
            {form.post === 'Professor' && 'Ph.D. mandatory; ≥10 years teaching/research including ≥3 years as Associate Professor; ≥10 publications in peer-reviewed / UGC-listed / Scopus / Web of Science journals.'}</p>}
        </div><Nav /></form>)}

      {step === 1 && (
        <form onSubmit={next} noValidate><div className="card"><h2>Basic details</h2>
          <div className="grid">
            <F label="First name" path="personal.firstName" req /><F label="Middle name" path="personal.middleName" /><F label="Surname" path="personal.surname" req />
            <p className="hint full" style={{ margin: 0, color: '#667' }}>Enter your name exactly as on your degree certificates and PAN card.</p>
            <F label="Date of birth" path="personal.dob" type="date" req max={today} check={ageCheck} />
            <F label="Mobile number (primary)" path="personal.mobile1" req pattern="[6-9][0-9]{9}" msg="Enter a 10-digit mobile number starting with 6, 7, 8 or 9" maxLength={10} inputMode="numeric" digits hint="The recruitment cell may call this number" />
            <F label="Mobile number (alternate)" path="personal.mobile2" pattern="[6-9][0-9]{9}" msg="Enter a 10-digit mobile number starting with 6, 7, 8 or 9" maxLength={10} inputMode="numeric" digits />
            <F label="Email (verified)" path="personal.email" type="email" req readOnly hint="This is the email you signed in with" />
            <F label="Religion" path="personal.religion" options={cat.religions} req />
            <F label="Category" path="personal.category" options={cat.categories.map((c) => c.name)} req />
            {cat.categories.find((c) => c.name === form.personal.category)?.caste && <F label="Caste" path="personal.caste" req hint="As written on your caste certificate" />}
            <F label="PAN number" path="personal.pan" req pattern="[A-Za-z]{5}[0-9]{4}[A-Za-z]" msg="PAN must be 5 letters, 4 digits and 1 letter (example: ABCDE1234F)" maxLength={10} upper />
            <F label="Aadhaar number" path="personal.aadhaar" req pattern="[0-9]{12}" msg="Aadhaar must be exactly 12 digits" maxLength={12} inputMode="numeric" digits hint="12 digits; stored encrypted" />
            <F label="Address for correspondence" path="personal.addressCorr" type="textarea" req span={2} />
            <div className="span2">
              <label className="row" style={{ marginBottom: 6 }}><input type="checkbox" checked={sameAddr} onChange={(e) => { setSame(e.target.checked); if (e.target.checked) set('personal.addressPerm', form.personal.addressCorr); }} /> Permanent address is same as correspondence address</label>
              <F label="Permanent address" path="personal.addressPerm" type="textarea" req disabled={sameAddr} />
            </div>
          </div></div><Custom step={1} /><Nav /></form>)}

      {step === 2 && (
        <form onSubmit={next} noValidate>
          <EduBlock k="ssc" title="SSC (Class X)" board />
          <EduBlock k="hsc" title="HSC (Class XII) / Diploma" board />
          <EduBlock k="ug" title="Under-graduation (UG)" degrees={['B.E.', 'B.Tech.', 'B.Sc.', 'B.A.', 'B.Com.', 'BBA', 'B.Des.', 'B.F.A.', 'Other']} />
          <EduBlock k="pg" title="Post-graduation (PG)" degrees={['M.E.', 'M.Tech.', 'M.Sc.', 'M.A.', 'MBA', 'M.Des.', 'M.Phil', 'Other']} />
          <div className="card"><h2>Ph.D. {needPhd && <span className="badge" style={{ background: '#c0392b' }}>mandatory for this post</span>}</h2>
            <div className="grid">
              <F label="Ph.D. status" path="education.phd.status" options={['Awarded', 'Pursuing', 'None']} req />
              {form.education.phd.status !== 'None' && <>
                <F label="Subject / area" path="education.phd.subject" req />
                <F label="Institute" path="education.phd.institute" req />
                <F label="University" path="education.phd.university" req />
                {phdAwarded && <F label="Date of award (notification date)" path="education.phd.awardDate" type="date" req max={today} hint="Used to compute post-Ph.D. experience" />}
                <F label="Thesis title" path="education.phd.thesisTitle" span={2} />
              </>}
              <F label="NET / SET / SLET" path="education.netSet.status" options={['None', 'NET', 'SET', 'SLET']} />
              {form.education.netSet.status !== 'None' && <F label="Year of qualifying" path="education.netSet.year" type="number" min="1980" max={thisYear} req digits />}
            </div></div>
          <Custom step={2} /><Nav /></form>)}

      {step === 3 && (
        <form onSubmit={next} noValidate><div className="card"><h2>Experience (Teaching / Industry / Research)</h2>
          <p style={{ color: '#556', marginTop: 0 }}>List every position, latest first. Overlapping periods are not double-counted. Enter experience after Ph.D. correctly: it is used for eligibility.</p>
          <Repeater path="experience" title="Position" addLabel="Add experience"
            blank={{ type: 'Teaching', designation: 'Assistant Professor', organization: '', orgType: 'University', from: '', to: '', current: false }}>
            {(p, i) => <>
              <F label="Type" path={`${p}.type`} options={['Teaching', 'Industry', 'Research']} req />
              <F label="Designation" path={`${p}.designation`} options={['Professor', 'Associate Professor', 'Assistant Professor', 'Lecturer', 'Research Associate / Scientist', 'Post-doctoral Fellow', 'Industry role', 'Other']} req />
              <F label="Organization" path={`${p}.organization`} req />
              <F label="Organization type" path={`${p}.orgType`} options={['University', 'College', 'Accredited Research Institution', 'Industry', 'Other']} req />
              <F label="From" path={`${p}.from`} type="date" req max={today} />
              <F label="To" path={`${p}.to`} type="date" req={!form.experience[i].current} disabled={form.experience[i].current} max={today} check={(v) => (form.experience[i].from && v < form.experience[i].from ? '"To" date cannot be before the "From" date' : '')} />
              <label className="row"><input type="checkbox" checked={!!form.experience[i].current} onChange={(e) => set(`${p}.current`, e.target.checked)} /> Currently working here</label>
            </>}
          </Repeater></div><Custom step={3} /><Nav /></form>)}

      {step === 4 && (
        <form onSubmit={next} noValidate><div className="card"><h2>Research publications</h2>
          <div className="sub">Journal papers (count by indexing)</div>
          <div className="grid c4"><F label="Scopus" path="publications.journal.scopus" type="number" min="0" digits /><F label="Web of Science" path="publications.journal.wos" type="number" min="0" digits /><F label="UGC CARE" path="publications.journal.ugc" type="number" min="0" digits /><F label="Non-indexed" path="publications.journal.nonIndexed" type="number" min="0" digits /></div>
          <div className="sub">Conference papers</div>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}><ConfRow k="intl" label="International" /><ConfRow k="national" label="National" /></div>
          <div className="sub">Journal quartile (Scopus / WoS journals)</div>
          <div className="grid c4"><F label="Q1" path="publications.quartile.q1" type="number" min="0" digits /><F label="Q2" path="publications.quartile.q2" type="number" min="0" digits /><F label="Q3" path="publications.quartile.q3" type="number" min="0" digits /><F label="Q4" path="publications.quartile.q4" type="number" min="0" digits /></div>
          <div className="sub">Metrics &amp; profiles</div>
          <div className="grid">
            <F label="Unique qualifying journal papers" path="publications.uniqueQualifyingJournals" type="number" min="0" digits hint="Scopus ∪ WoS ∪ UGC CARE, counting a paper indexed in more than one only once. Leave blank to use the sum." />
            <F label="Total citations" path="publications.citations" type="number" min="0" digits /><F label="h-index" path="publications.hIndex" type="number" min="0" digits /><F label="i10-index" path="publications.i10Index" type="number" min="0" digits />
            <F label="Google Scholar link" path="publications.scholarLink" type="url" placeholder="https://scholar.google.com/…" span={2} />
            <F label="Web of Science link" path="publications.wosLink" type="url" span={2} /><F label="Scopus link" path="publications.scopusLink" type="url" span={2} />
          </div></div><Custom step={4} /><Nav /></form>)}

      {step === 5 && (
        <form onSubmit={next} noValidate>
          {!cfg.sections?.projects?.hidden && <div className="card"><h2>Funded projects</h2>
            <Repeater path="projects" title="Project" addLabel="Add project" blank={{ title: '', organization: '', level: 'National', amount: '', durationMonths: '', role: 'PI' }}>
              {(p) => <><F label="Project title" path={`${p}.title`} req span={2} /><F label="Funding organization" path={`${p}.organization`} req />
                <F label="Level" path={`${p}.level`} options={['Local', 'State', 'National', 'International']} req /><F label="Amount (₹)" path={`${p}.amount`} type="number" min="0" req />
                <F label="Duration (months)" path={`${p}.durationMonths`} type="number" min="1" req digits /><F label="Role" path={`${p}.role`} options={['PI', 'Co-PI', 'Investigator']} /></>}
            </Repeater></div>}
          {!cfg.sections?.patents?.hidden && <div className="card"><h2>Patents</h2>
            <Repeater path="patents" title="Patent" addLabel="Add patent" blank={{ title: '', type: 'Design', typeOther: '', origin: 'Indian', status: 'Filed', number: '', commercialized: 'No', commercializationDetails: '' }}>
              {(p, i) => <><F label="Patent title" path={`${p}.title`} req span={2} />
                <F label="Type" path={`${p}.type`} options={['Design', 'Product', 'Other']} req />
                {form.patents[i].type === 'Other' && <F label="Specify other type" path={`${p}.typeOther`} req />}
                <F label="Indian / International" path={`${p}.origin`} options={['Indian', 'International']} req />
                <F label="Status" path={`${p}.status`} options={['Filed', 'Published', 'Granted']} req />
                <F label="Application / grant number" path={`${p}.number`} />
                <F label="Commercialised?" path={`${p}.commercialized`} options={['No', 'Yes']} req />
                {form.patents[i].commercialized === 'Yes' && <F label="Commercialisation details (licensee, product, revenue)" path={`${p}.commercializationDetails`} type="textarea" span={2} req />}</>}
            </Repeater></div>}
          {!cfg.sections?.responsibilities?.hidden && <div className="card"><h2>Responsibilities / portfolios handled</h2>
            <Repeater path="responsibilities" title="Responsibility" addLabel="Add responsibility" blank={{ portfolio: '', organization: '', from: '', to: '' }}>
              {(p) => <><F label="Portfolio (e.g. HoD, Dean, NAAC coordinator)" path={`${p}.portfolio`} req span={2} /><F label="Organization" path={`${p}.organization`} req /><F label="From (year)" path={`${p}.from`} /><F label="To (year)" path={`${p}.to`} /></>}
            </Repeater></div>}
          <Custom step={5} /><Nav /></form>)}

      {step === 6 && (
        <form onSubmit={next} noValidate><div className="card"><h2>Upload documents</h2>
          <p style={{ color: '#556', marginTop: 0 }}>PDF, JPG or PNG; maximum 5 MB per file. Documents are not stored in drafts, so attach them again if you return later. <span style={{ color: '#c0392b' }}>*</span> required.</p>
          <div className="grid">{docs.map((d) => <DocRow key={d.key} d={d} req={!!d.rule[0](form, cat)} why={d.rule[1]} files={files} setFiles={setFiles} />)}</div></div>
          <Nav /></form>)}

      {step === 7 && (<div>
        <div className="card"><h2>Review your application</h2>
          <div className="confirm-note"><b>Please check everything carefully.</b> Use the <b>✎ Edit</b> buttons to change anything. <b>Once you submit, the application cannot be edited or withdrawn.</b></div>
          <Review form={form} cat={cat} cfg={cfg} files={files} goto={goto} sameAddr={sameAddr} /></div>
        <div className="card"><label className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}><input type="checkbox" style={{ marginTop: 3 }} checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          I declare that all information furnished is true and complete. I consent to the university processing my personal data (including PAN and Aadhaar) for recruitment, and to receiving updates by email.</label></div>
        <div className="row"><button type="button" className="btn sec" onClick={() => goto(1)}>✎ Edit application</button><button type="button" className="btn sec" onClick={() => goto(6)}>← Back to documents</button><span className="spacer" />
          <button type="button" className="btn ok" disabled={busy || !agree} onClick={() => setConfirm(true)}>{busy ? 'Submitting…' : 'Confirm & submit'}</button></div>
        {!agree && <p className="hint" style={{ textAlign: 'right' }}>Tick the declaration to enable submission.</p>}
        {confirm && <div className="modal-bg"><div className="modal"><h2 style={{ marginTop: 0 }}>Submit your application?</h2>
          <p>Please confirm. <b>After submission you cannot edit or change this application.</b> If you are not sure about anything, go back and edit it first.</p>
          <div className="row"><button type="button" className="btn sec" onClick={() => setConfirm(false)}>No, let me edit</button><span className="spacer" /><button type="button" className="btn ok" disabled={busy} onClick={submit}>Yes, submit now</button></div></div></div>}
      </div>)}
    </Ctx.Provider>
  );
}
