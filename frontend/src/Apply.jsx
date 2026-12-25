import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getCand } from './api.js';
import ApplicationStepper from './components/ApplicationStepper.jsx';
import FileUpload from './components/FileUpload.jsx';
import {
  ConfirmationDialog,
  DraftSaveIndicator,
  LoadingState,
  PrimaryButton,
  SecondaryButton,
} from './components/ui.jsx';
import {
  IconAlert,
  IconArrowLeft,
  IconArrowRight,
  IconCheck,
  IconEdit,
  IconPlus,
  IconTrash,
} from './components/Icons.jsx';

const Ctx = createContext(null);
const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const setIn = (o, p, v) => {
  const [k, ...r] = p.split('.');
  const base = Array.isArray(o) ? [...o] : { ...o };
  base[k] = r.length ? setIn(o?.[k] ?? {}, r.join('.'), v) : v;
  return base;
};

const eduBlank = {
  degree: '',
  discipline: '',
  institute: '',
  university: '',
  board: '',
  year: '',
  marks: '',
  outOf: '',
  percentage: '',
  class: '',
};

const initial = {
  school: '',
  department: '',
  specialization: '',
  post: '',
  personal: {
    firstName: '',
    middleName: '',
    surname: '',
    fullName: '',
    dob: '',
    mobile1: '',
    mobile2: '',
    email: '',
    religion: '',
    category: '',
    caste: '',
    pan: '',
    aadhaar: '',
    addressCorr: '',
    addressPerm: '',
  },
  education: {
    ssc: { ...eduBlank },
    hsc: { ...eduBlank },
    ug: { ...eduBlank },
    pg: { ...eduBlank },
    phd: { status: 'None', subject: '', institute: '', university: '', awardDate: '', thesisTitle: '' },
    netSet: { status: 'None', year: '' },
  },
  experience: [],
  publications: {
    journal: { scopus: '', wos: '', ugc: '', nonIndexed: '' },
    conference: {
      intl: { count: '', scopus: false, scopusCount: '' },
      national: { count: '', scopus: false, scopusCount: '' },
    },
    quartile: { q1: '', q2: '', q3: '', q4: '' },
    uniqueQualifyingJournals: '',
    citations: '',
    hIndex: '',
    i10Index: '',
    scholarLink: '',
    wosLink: '',
    scopusLink: '',
  },
  projects: [],
  patents: [],
  responsibilities: [],
  custom: {},
};

const CLASSES = ['Distinction', 'First Class', 'Higher Second', 'Second Class', 'Pass'];
const UG_DEGREES = ['B.E.', 'B.Tech.', 'B.Sc.', 'B.A.', 'B.Com.', 'BBA', 'B.Des.', 'B.F.A.', 'Other'];
const PG_DEGREES = ['M.E.', 'M.Tech.', 'M.Sc.', 'M.A.', 'MBA', 'M.Des.', 'M.Phil', 'Other'];

const today = new Date().toISOString().slice(0, 10);
const thisYear = new Date().getFullYear();
const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const panRe = /^[A-Za-z]{5}[0-9]{4}[A-Za-z]$/;
const aadhaarRe = /^[0-9]{12}$/;
const mobileRe = /^[6-9][0-9]{9}$/;

const nice = (d) => {
  if (!d) return '—';
  const x = new Date(d);
  return Number.isNaN(x.getTime())
    ? d
    : x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

function errorFor(v, { label, type, required, pattern, min, max, check, msg, isSelect }) {
  if (v === '' || v == null) {
    return required ? (isSelect ? `Please select: ${label}` : `${label} is required`) : '';
  }
  if (pattern && !new RegExp('^(?:' + pattern + ')$').test(v)) {
    return msg || `${label} is not in the correct format`;
  }
  if (type === 'email' && !emailRe.test(v)) return 'Enter a valid email address';
  if (type === 'url') {
    try {
      if (!/^https?:$/.test(new URL(v).protocol)) throw new Error('protocol');
    } catch {
      return 'Enter the full web address, starting with https://';
    }
  }
  if (type === 'number') {
    const n = Number(v);
    if (Number.isNaN(n)) return `${label} must be a number`;
    if (min !== undefined && min !== '' && n < Number(min)) return `${label} must be at least ${min}`;
    if (max !== undefined && max !== '' && n > Number(max)) return `${label} must not be more than ${max}`;
  }
  if (type === 'date') {
    if (Number.isNaN(new Date(v).getTime())) return `${label} is not a valid date`;
    if (max && v > max) return max === today ? `${label} cannot be a future date` : `${label} cannot be after ${nice(max)}`;
    if (min && v < min) return `${label} cannot be before ${nice(min)}`;
  }
  return (check && check(v)) || '';
}

const ageCheck = (v) => {
  const age = (Date.now() - new Date(v).getTime()) / 31557600000;
  return age >= 21 && age <= 75
    ? ''
    : 'Age must be between 21 and 75 years. Please check the date of birth (day, month and year).';
};

// One form field honoring dynamic form settings (rename / hide / required)
function F({ label, path, type = 'text', options, req, hint, span, check, msg, after, digits, upper, hideLabel = false, ...rest }) {
  const { form, set, cfg, show } = useContext(Ctx);
  const ov = cfg.fields?.[path] || {};
  const [touched, setTouched] = useState(false);
  const ref = useRef(null);
  const v = get(form, path) ?? '';
  const lab = ov.label || label;
  const required = ov.required !== undefined ? ov.required : !!req;
  const off = rest.disabled || rest.readOnly;
  const err =
    ov.hidden || off
      ? ''
      : errorFor(String(v), {
          label: lab,
          type,
          required,
          pattern: rest.pattern,
          min: rest.min,
          max: rest.max,
          check,
          msg,
          isSelect: !!options,
        });

  useEffect(() => {
    ref.current?.setCustomValidity?.(err);
  }, [err, ov.hidden]);

  if (ov.hidden) return null;
  const shown = (touched || show) && err;
  const fieldId = `field-${path.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  const onChange = (e) => {
    let nv = e.target.value;
    if (digits) nv = nv.replace(/\D/g, '');
    if (upper) nv = nv.toUpperCase();
    set(path, nv);
    setTouched(true);
    if (after) after(nv);
  };
  const common = {
    ref,
    id: fieldId,
    value: v,
    onChange,
    onBlur: () => setTouched(true),
    required: required && !off,
    'aria-invalid': shown ? 'true' : undefined,
    'aria-describedby': shown ? `${fieldId}-err` : hint ? `${fieldId}-hint` : undefined,
    ...rest,
  };

  return (
    <div className={`field${span ? ` col-span-${span}` : ''}${shown ? ' field--invalid' : ''}`}>
      {!hideLabel && (
        <label className="field__label" htmlFor={fieldId}>
          {lab}
          {required && (
            <span className="field__req" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      {options ? (
        <select className="select" {...common}>
          <option value="">— select —</option>
          {options.map((o) => (
            <option key={o.value ?? o} value={o.value ?? o}>
              {o.label ?? o}
            </option>
          ))}
        </select>
      ) : type === 'textarea' ? (
        <textarea className="textarea" rows={3} {...common} />
      ) : (
        <input className="input" type={type} {...common} />
      )}
      {shown ? (
        <span id={`${fieldId}-err`} className="field__error" role="alert">
          <IconAlert size={14} />
          <span>{err}</span>
        </span>
      ) : (
        hint && (
          <span id={`${fieldId}-hint`} className="field__hint">
            {hint}
          </span>
        )
      )}
    </div>
  );
}

function EduBlock({ k, title, degrees, board }) {
  const { form, set } = useContext(Ctx);
  const x = form.education[k];
  const pct = (m, o) => {
    if (+m > 0 && +o > 0) set(`education.${k}.percentage`, ((+m / +o) * 100).toFixed(2));
  };
  return (
    <div className="subsection">
      <h3 className="subsection__title">{title}</h3>
      <div className="form-grid">
        {degrees && <F label="Degree" path={`education.${k}.degree`} options={degrees} req />}
        {degrees && <F label="Discipline / specialization" path={`education.${k}.discipline`} req />}
        <F label={board ? 'School / college' : 'Institute'} path={`education.${k}.institute`} req />
        <F
          label={board ? 'Board' : 'University'}
          path={`education.${k}.${board ? 'board' : 'university'}`}
          req
        />
        <F label="Year of passing" path={`education.${k}.year`} type="number" min="1960" max={thisYear} req digits />
        <F
          label="Marks obtained"
          path={`education.${k}.marks`}
          type="number"
          step="0.01"
          min="0"
          req
          after={(v) => pct(v, x.outOf)}
          check={(v) => (+x.outOf > 0 && +v > +x.outOf ? 'Marks obtained cannot be more than "Out of"' : '')}
        />
        <F
          label="Out of"
          path={`education.${k}.outOf`}
          type="number"
          step="0.01"
          min="1"
          req
          after={(v) => pct(x.marks, v)}
        />
        <F
          label="Percentage"
          path={`education.${k}.percentage`}
          type="number"
          step="0.01"
          min="1"
          max="100"
          req
          hint="Auto-calculated; edit if your university gives a CGPA→% conversion"
        />
        <F label="Class / grade" path={`education.${k}.class`} options={CLASSES} req />
      </div>
    </div>
  );
}

function ConfRow({ k, label }) {
  const { form, set } = useContext(Ctx);
  const x = form.publications.conference[k];
  const base = `publications.conference.${k}`;
  return (
    <>
      <F label={`${label} conference papers`} path={`${base}.count`} type="number" min="0" digits />
      <label className="checkbox-row" style={{ alignSelf: 'end', minHeight: 46 }}>
        <input
          type="checkbox"
          checked={!!x.scopus}
          onChange={(e) => set(`${base}.scopus`, e.target.checked)}
        />
        <span>Scopus indexed</span>
      </label>
      {x.scopus ? (
        <F
          label="Scopus-indexed count"
          path={`${base}.scopusCount`}
          type="number"
          min="1"
          max={x.count || undefined}
          req
          digits
        />
      ) : (
        <div aria-hidden="true" />
      )}
    </>
  );
}

const nextUid = () =>
  globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `u_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const withUids = (arr) =>
  Array.isArray(arr) ? arr.map((x) => (x && x._uid ? x : { ...x, _uid: nextUid() })) : [];
const stripUids = (arr) => (Array.isArray(arr) ? arr.map(({ _uid, ...rest }) => rest) : []);

function Repeater({ path, blank, title, children, addLabel }) {
  const { form, set } = useContext(Ctx);
  const list = get(form, path);
  return (
    <>
      {list.map((item, i) => (
        <div className="repeater-item" key={item._uid || i}>
          <div className="repeater-item__head">
            <span className="repeater-item__title">
              {title} #{i + 1}
            </span>
            <button
              type="button"
              className="btn btn--danger btn--sm"
              onClick={() => set(path, list.filter((_, j) => j !== i))}
            >
              <IconTrash size={14} />
              <span>Remove</span>
            </button>
          </div>
          <div className="form-grid">{children(`${path}.${i}`, i)}</div>
        </div>
      ))}
      <SecondaryButton onClick={() => set(path, [...list, { ...blank, _uid: nextUid() }])}>
        <IconPlus size={16} />
        <span>{addLabel}</span>
      </SecondaryButton>
    </>
  );
}

function Custom({ step }) {
  const { cfg } = useContext(Ctx);
  const defs = (cfg.custom || []).filter((f) => f.step === step);
  if (!defs.length) return null;
  return (
    <div className="subsection" style={{ marginTop: 20 }}>
      <h3 className="subsection__title">Additional information</h3>
      <div className="form-grid form-grid--2">
        {defs.map((f) => (
          <F
            key={f.id}
            label={f.label}
            path={`custom.${f.id}`}
            req={f.required}
            hint={f.help}
            type={
              f.type === 'textarea'
                ? 'textarea'
                : f.type === 'number'
                  ? 'number'
                  : f.type === 'date'
                    ? 'date'
                    : 'text'
            }
            options={f.type === 'select' ? f.options : f.type === 'yesno' ? ['Yes', 'No'] : undefined}
            span={f.type === 'textarea' ? 2 : undefined}
          />
        ))}
      </div>
    </div>
  );
}

const catOf = (f, cat) => cat?.categories.find((c) => c.name === f.personal.category);
const jc = (f) =>
  ['scopus', 'wos', 'ugc', 'nonIndexed'].reduce((t, k) => t + (+f.publications.journal[k] || 0), 0) +
  (+f.publications.conference.intl.count || 0) +
  (+f.publications.conference.national.count || 0);

const ALWAYS = () => true;
const DOC_RULES = {
  resume: [ALWAYS],
  photo: [ALWAYS],
  ssc: [ALWAYS],
  hsc: [ALWAYS],
  ug: [ALWAYS],
  pg: [ALWAYS],
  aadhaar: [ALWAYS],
  pan: [ALWAYS],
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
const docList = (cat) =>
  cat.form.docs.map((d) => ({
    ...d,
    rule: d.custom ? [() => !!d.required, 'the university requires it'] : DOC_RULES[d.key] || [() => false],
  }));

const stepOf = (m, cfg) => {
  const c = (cfg?.custom || []).find((f) => m.startsWith('Additional information – ' + f.label));
  if (c) return c.step;
  return /document|upload|file/i.test(m)
    ? 6
    : /patent|project|responsibility/i.test(m)
      ? 5
      : /conference|journal|publication/i.test(m)
        ? 4
        : /experience/i.test(m)
          ? 3
          : /^(SSC|HSC|UG|PG|PhD)|NET\/|percentage/i.test(m)
            ? 2
            : /PAN|Aadhaar|mobile|email|address|date of birth|first name|surname|full name|religion|caste|category/i.test(m)
              ? 1
              : /school|department|specialization|post is required|invalid post|not open/i.test(m)
                ? 0
                : 1;
};

const STEPS = [
  'Post',
  'Basic details',
  'Education',
  'Experience',
  'Research',
  'Projects & patents',
  'Documents',
  'Review & submit',
];

function PhotoPreview({ file }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!file || !file.type?.startsWith('image/')) {
      setUrl('');
      return undefined;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  if (!url) return null;
  return (
    <img
      alt="Applicant passport photo"
      src={url}
      style={{
        width: 96,
        height: 120,
        objectFit: 'cover',
        border: '1px solid var(--border)',
        borderRadius: 8,
        flexShrink: 0,
      }}
    />
  );
}

const KVs = ({ items }) => (
  <dl className="kv-grid">
    {items.map(([k, v]) => (
      <div className="kv-item" key={k}>
        <dt>{k}</dt>
        <dd>{v === '' || v == null ? '—' : String(v)}</dd>
      </div>
    ))}
  </dl>
);

const eduLine = (l, x) => (
  <tr key={l}>
    <td><strong>{l}</strong></td>
    <td>{[x.degree, x.discipline].filter(Boolean).join(' – ') || '—'}</td>
    <td>{x.institute || '—'}</td>
    <td>{x.university || x.board || '—'}</td>
    <td>{x.year || '—'}</td>
    <td>{x.marks ? `${x.marks}/${x.outOf}` : '—'}</td>
    <td>{x.percentage ? `${x.percentage}%` : '—'}</td>
    <td>{x.class || '—'}</td>
  </tr>
);

function Review({ form, cat, cfg, files, goto, sameAddr }) {
  const p = form.personal;
  const e = form.education;
  const pb = form.publications;
  const c = pb.conference;
  const hid = (path) => cfg.fields?.[path]?.hidden;
  const school = cat.schools.find((s) => s.id === form.school);
  const fullName = [p.firstName, p.middleName, p.surname].map((x) => x.trim()).filter(Boolean).join(' ');
  const photo = files.photo?.[0];

  const Sect = ({ title, step, children }) => (
    <div className="review-section">
      <div className="review-section__head">
        <h3 className="review-section__title">{title}</h3>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => goto(step)}>
          <IconEdit size={14} />
          <span>Edit</span>
        </button>
      </div>
      {children}
    </div>
  );

  return (
    <div>
      <Sect title="Post applied for" step={0}>
        <KVs
          items={[
            ['School', school?.name],
            ['Department', form.department],
            ['Specialization', form.specialization],
            ['Post', form.post],
          ]}
        />
      </Sect>

      <Sect title="Basic details" step={1}>
        <div className="flex-row" style={{ alignItems: 'flex-start', gap: 20 }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <KVs
              items={[
                ['Name', fullName],
                ['Date of birth', nice(p.dob)],
                ['Mobile', [p.mobile1, p.mobile2].filter(Boolean).join(' / ')],
                ['Email', p.email],
                !hid('personal.religion') && ['Religion', p.religion],
                ['Category', p.category + (p.caste ? ` (${p.caste})` : '')],
                ['PAN', p.pan],
                ['Aadhaar', p.aadhaar],
                !hid('personal.addressCorr') && ['Correspondence address', p.addressCorr],
                !hid('personal.addressPerm') && ['Permanent address', sameAddr ? p.addressCorr : p.addressPerm],
              ].filter(Boolean)}
            />
          </div>
          <PhotoPreview file={photo} />
        </div>
      </Sect>

      <Sect title="Education" step={2}>
        <div className="table-wrap" style={{ marginBottom: 14 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Level</th>
                <th>Degree</th>
                <th>Institute</th>
                <th>University / Board</th>
                <th>Year</th>
                <th>Marks</th>
                <th>%</th>
                <th>Class</th>
              </tr>
            </thead>
            <tbody>
              {eduLine('SSC', e.ssc)}
              {eduLine('HSC', e.hsc)}
              {eduLine('UG', e.ug)}
              {eduLine('PG', e.pg)}
            </tbody>
          </table>
        </div>
        <KVs
          items={[
            [
              'Ph.D.',
              e.phd.status +
                (e.phd.subject ? ` – ${e.phd.subject}` : '') +
                (e.phd.institute ? `, ${e.phd.institute}` : ''),
            ],
            e.phd.awardDate && ['Ph.D. award date', nice(e.phd.awardDate)],
            ['NET / SET / SLET', e.netSet.status + (e.netSet.year ? ` (${e.netSet.year})` : '')],
          ].filter(Boolean)}
        />
      </Sect>

      <Sect title="Experience" step={3}>
        {form.experience.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Designation</th>
                  <th>Organization</th>
                  <th>From</th>
                  <th>To</th>
                </tr>
              </thead>
              <tbody>
                {form.experience.map((x, i) => (
                  <tr key={x._uid || i}>
                    <td>{x.type}</td>
                    <td>{x.designation}</td>
                    <td>{x.organization} ({x.orgType})</td>
                    <td>{nice(x.from)}</td>
                    <td>{x.current ? 'Present' : nice(x.to)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            No experience entries added.
          </p>
        )}
      </Sect>

      <Sect title="Research" step={4}>
        <KVs
          items={[
            [
              'Journal papers',
              `Scopus ${pb.journal.scopus || 0} · Web of Science ${pb.journal.wos || 0} · UGC CARE ${
                pb.journal.ugc || 0
              } · Non-indexed ${pb.journal.nonIndexed || 0}`,
            ],
            [
              'Conference papers',
              `International ${c.intl.count || 0}${c.intl.scopus ? ` (${c.intl.scopusCount} Scopus)` : ''} · National ${
                c.national.count || 0
              }${c.national.scopus ? ` (${c.national.scopusCount} Scopus)` : ''}`,
            ],
            ['Unique qualifying journals', pb.uniqueQualifyingJournals || 'Sum of indexed'],
            ['Citations / h-index / i10', `${pb.citations || 0} / ${pb.hIndex || 0} / ${pb.i10Index || 0}`],
          ]}
        />
      </Sect>

      <Sect title="Projects, patents and responsibilities" step={5}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 14 }}>
          {!cfg.sections?.projects?.hidden && (
            <p style={{ margin: 0 }}>
              <strong>Funded projects:</strong>{' '}
              {form.projects.length
                ? form.projects.map((x) => `${x.title} (${x.organization}, ₹${x.amount})`).join('; ')
                : 'None'}
            </p>
          )}
          {!cfg.sections?.patents?.hidden && (
            <p style={{ margin: 0 }}>
              <strong>Patents:</strong>{' '}
              {form.patents.length
                ? form.patents.map((x) => `${x.title} (${x.type === 'Other' ? x.typeOther : x.type}, ${x.origin}, ${x.status})`).join('; ')
                : 'None'}
            </p>
          )}
          {!cfg.sections?.responsibilities?.hidden && (
            <p style={{ margin: 0 }}>
              <strong>Responsibilities:</strong>{' '}
              {form.responsibilities.length
                ? form.responsibilities.map((x) => `${x.portfolio} – ${x.organization}`).join('; ')
                : 'None'}
            </p>
          )}
        </div>
      </Sect>

      {(cfg.custom || []).some((f) => String(form.custom?.[f.id] ?? '') !== '') && (
        <Sect
          title="Additional information"
          step={(cfg.custom.find((f) => String(form.custom?.[f.id] ?? '') !== '') || {}).step || 1}
        >
          <KVs items={cfg.custom.map((f) => [f.label, form.custom?.[f.id]])} />
        </Sect>
      )}

      <Sect title="Documents attached" step={6}>
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, lineHeight: 1.7 }}>
          {docList(cat)
            .filter((d) => files[d.key]?.length)
            .map((d) => (
              <li key={d.key}>
                <strong>{d.label.split(' (')[0]}:</strong> {files[d.key].map((f) => f.name).join(', ')}
              </li>
            ))}
        </ul>
      </Sect>
    </div>
  );
}

// Compute actual step completion strictly from form data & validation rules (never just visited)
function computeCompletedSteps(form, cat, files, verifiedSteps) {
  if (!cat) return STEPS.map(() => false);
  const cfg = cat.form;
  const reqOf = (path, fallback) => {
    const ov = cfg.fields?.[path];
    if (ov?.hidden) return false;
    return ov?.required !== undefined ? ov.required : fallback;
  };
  const customStepValid = (stepIdx) =>
    (cfg.custom || [])
      .filter((f) => f.step === stepIdx && f.required)
      .every((f) => String(form.custom?.[f.id] ?? '').trim() !== '');

  // Step 0: Post
  const school = cat.schools.find((s) => s.id === form.school);
  const dept = school?.departments.find((d) => d.name === form.department);
  const s0 =
    !!form.school &&
    !!form.department &&
    !!form.post &&
    (!dept?.specializations?.length || !!form.specialization);

  // Step 1: Basic details
  const p = form.personal;
  const catEntry = catOf(form, cat);
  const s1 =
    !!String(p.firstName || '').trim() &&
    !!String(p.surname || '').trim() &&
    !!p.dob &&
    !ageCheck(p.dob) &&
    mobileRe.test(String(p.mobile1 || '')) &&
    (!p.mobile2 || mobileRe.test(String(p.mobile2))) &&
    emailRe.test(String(p.email || '')) &&
    (!reqOf('personal.religion', true) || !!p.religion) &&
    !!catEntry &&
    (!catEntry.caste || !!String(p.caste || '').trim()) &&
    panRe.test(String(p.pan || '')) &&
    aadhaarRe.test(String(p.aadhaar || '')) &&
    (!reqOf('personal.addressCorr', true) || !!String(p.addressCorr || '').trim()) &&
    (!reqOf('personal.addressPerm', true) || !!String(p.addressPerm || '').trim()) &&
    customStepValid(1);

  // Step 2: Education
  const eduOk = (k, isBoard) => {
    const x = form.education[k] || {};
    const orgField = isBoard ? 'board' : 'university';
    return (
      (!reqOf(`education.${k}.institute`, true) || !!String(x.institute || '').trim()) &&
      (!reqOf(`education.${k}.${orgField}`, true) || !!String(x[orgField] || '').trim()) &&
      (!reqOf(`education.${k}.year`, true) || (!!x.year && +x.year >= 1960 && +x.year <= thisYear)) &&
      (!reqOf(`education.${k}.class`, true) || !!x.class) &&
      (isBoard || (!!x.degree && (!reqOf(`education.${k}.discipline`, true) || !!String(x.discipline || '').trim()))) &&
      +x.marks >= 0 &&
      +x.outOf > 0 &&
      +x.marks <= +x.outOf &&
      +x.percentage > 0 &&
      +x.percentage <= 100
    );
  };
  const phd = form.education.phd || {};
  const phdOk =
    phd.status === 'None' ||
    ((!reqOf('education.phd.subject', true) || !!String(phd.subject || '').trim()) &&
      (!reqOf('education.phd.institute', true) || !!String(phd.institute || '').trim()) &&
      (!reqOf('education.phd.university', true) || !!String(phd.university || '').trim()) &&
      (phd.status !== 'Awarded' || !!phd.awardDate));
  const ns = form.education.netSet || {};
  const nsOk = ns.status === 'None' || (!!ns.year && +ns.year >= 1980 && +ns.year <= thisYear);
  const s2 =
    eduOk('ssc', true) &&
    eduOk('hsc', true) &&
    eduOk('ug', false) &&
    eduOk('pg', false) &&
    phdOk &&
    nsOk &&
    customStepValid(2);

  // Step 3: Experience (optional empty; if entries exist, all must be valid)
  const expValid = form.experience.every(
    (x) =>
      !!x.type &&
      !!x.designation &&
      !!String(x.organization || '').trim() &&
      !!x.orgType &&
      !!x.from &&
      (x.current || (!!x.to && x.to >= x.from))
  );
  const s3 = expValid && (form.experience.length > 0 || verifiedSteps.has(3)) && customStepValid(3);

  // Step 4: Research
  const conf = form.publications.conference || {};
  const confOk = ['intl', 'national'].every((k) => {
    const item = conf[k] || {};
    return !item.scopus || (+item.scopusCount > 0 && +item.scopusCount <= +(item.count || 0));
  });
  const s4 = confOk && (jc(form) > 0 || verifiedSteps.has(4)) && customStepValid(4);

  // Step 5: Projects & patents
  const projOk = form.projects.every(
    (x) => !!String(x.title || '').trim() && !!String(x.organization || '').trim() && +x.durationMonths >= 1
  );
  const patOk = form.patents.every(
    (x) =>
      !!String(x.title || '').trim() &&
      (x.type !== 'Other' || !!String(x.typeOther || '').trim()) &&
      (x.commercialized !== 'Yes' || !!String(x.commercializationDetails || '').trim())
  );
  const respOk = form.responsibilities.every(
    (x) => !!String(x.portfolio || '').trim() && !!String(x.organization || '').trim()
  );
  const hasAny5 = form.projects.length > 0 || form.patents.length > 0 || form.responsibilities.length > 0;
  const s5 = projOk && patOk && respOk && (hasAny5 || verifiedSteps.has(5)) && customStepValid(5);

  // Step 6: Documents
  const s6 = docList(cat).every((d) => !d.rule[0](form, cat) || files[d.key]?.length > 0);

  return [s0, s1, s2, s3, s4, s5, s6, false];
}

export default function Apply() {
  const [cat, setCat] = useState(null);
  const [loadErr, setLoadErr] = useState('');
  const nav = useNavigate();
  const cand = getCand();
  const [form, setForm] = useState({
    ...initial,
    personal: { ...initial.personal, email: cand.email || '' },
  });
  const [loaded, setLoaded] = useState(false);
  const [saveState, setSaveState] = useState('idle'); // 'idle' | 'unsaved' | 'saving' | 'saved' | 'error'
  const [savedAt, setSavedAt] = useState(null);
  const [resumed, setResumed] = useState(false);
  const sentRef = useRef(false);
  const dirtyRef = useRef(false);
  const timer = useRef();
  const [step, setStep] = useState(0);
  const [verifiedSteps, setVerifiedSteps] = useState(() => new Set());
  const [files, setFiles] = useState({});
  const [sameAddr, setSame] = useState(false);
  const [errs, setErrs] = useState([]);
  const [busy, setBusy] = useState(false);
  const [agree, setAgree] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [show, setShow] = useState(false);

  const restore = (d) => ({
    ...initial,
    ...d,
    personal: { ...initial.personal, ...d.personal, email: cand.email },
    education: { ...initial.education, ...d.education },
    experience: withUids(d.experience),
    projects: withUids(d.projects),
    patents: withUids(Array.isArray(d.patents) ? d.patents : []),
    responsibilities: withUids(d.responsibilities),
    custom: d.custom || {},
    publications: d.publications?.conference?.intl
      ? { ...initial.publications, ...d.publications }
      : initial.publications,
  });

  useEffect(() => {
    if (!cand.token) {
      nav('/');
      return;
    }
    api('/catalog')
      .then(setCat)
      .catch((e) =>
        setLoadErr(e.message || 'Could not load the application form. Please refresh the page.')
      );
    api('/me/draft')
      .then((d) => {
        if (d) {
          setForm(restore(d.data));
          setStep(Math.min(d.step || 0, 6));
          setSavedAt(d.updatedAt ? new Date(d.updatedAt) : new Date());
          setSaveState('saved');
          setResumed(true);
        }
      })
      .catch((e) => {
        if (e?.data?.corrupted) setErrs([e.message]);
      })
      .finally(() => setLoaded(true));
  }, []);

  const saveDraft = async (f = form, s = step) => {
    if (sentRef.current) return;
    setSaveState('saving');
    try {
      await api('/me/draft', { method: 'PUT', body: { data: f, step: Math.min(s, 6) } });
      dirtyRef.current = false;
      setSavedAt(new Date());
      setSaveState('saved');
    } catch {
      setSaveState('error');
    }
  };

  useEffect(() => {
    if (!loaded || !dirtyRef.current) return undefined;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => saveDraft(), 1500);
    return () => clearTimeout(timer.current);
  }, [form, step, loaded]);

  useEffect(() => {
    setShow(false);
  }, [step]);

  const set = (p, v) => {
    dirtyRef.current = true;
    setSaveState('unsaved');
    setForm((f) => setIn(f, p, v));
  };

  const completedSteps = useMemo(
    () => computeCompletedSteps(form, cat, files, verifiedSteps),
    [form, cat, files, verifiedSteps]
  );

  if (loadErr) {
    return (
      <div className="surface-card">
        <div className="alert alert--error" role="alert">
          <IconAlert size={18} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{loadErr}</span>
        </div>
        <SecondaryButton onClick={() => location.reload()}>Retry</SecondaryButton>
      </div>
    );
  }
  if (!cat || !loaded) return <LoadingState message="Loading application form…" />;

  const cfg = cat.form;
  const school = cat.schools.find((s) => s.id === form.school);
  const dept = school?.departments.find((d) => d.name === form.department);
  const phdAwarded = form.education.phd.status === 'Awarded';
  const needPhd = ['Associate Professor', 'Professor'].includes(form.post);
  const goto = (i) => {
    setStep(i);
    setErrs([]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const next = (e) => {
    e.preventDefault();
    setErrs([]);
    const fm = e.currentTarget;
    if (!fm.checkValidity()) {
      setShow(true);
      const bad = fm.querySelector(':invalid');
      bad?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      bad?.focus({ preventScroll: true });
      setErrs(['Some fields need your attention. They are highlighted in red below.']);
      return;
    }
    setVerifiedSteps((prev) => {
      const nextSet = new Set(prev);
      nextSet.add(step);
      return nextSet;
    });
    goto(step + 1);
  };

  const submit = async () => {
    setErrs([]);
    setConfirmOpen(false);
    const missing = docList(cat)
      .filter((d) => d.rule[0](form, cat) && !files[d.key]?.length)
      .map((d) => `Please upload: ${d.label}`);
    if (missing.length) {
      setErrs(missing);
      setStep(6);
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      const data = {
        ...form,
        personal: {
          ...form.personal,
          fullName: [form.personal.firstName, form.personal.middleName, form.personal.surname]
            .map((x) => x.trim())
            .filter(Boolean)
            .join(' '),
          pan: form.personal.pan.toUpperCase(),
          addressPerm: sameAddr ? form.personal.addressCorr : form.personal.addressPerm,
        },
        experience: stripUids(form.experience),
        projects: stripUids(form.projects),
        patents: stripUids(form.patents),
        responsibilities: stripUids(form.responsibilities),
      };
      fd.append('data', JSON.stringify(data));
      Object.entries(files).forEach(([k, list]) => Array.from(list).forEach((f) => fd.append(k, f)));
      const r = await api('/applications', { method: 'POST', form: fd });
      sentRef.current = true;
      nav('/', { state: { submitted: r.appNo } });
    } catch (err) {
      const list = err.errors || [err.message];
      setErrs(list);
      const steps =
        Array.isArray(err.errorSteps) && err.errorSteps.length
          ? err.errorSteps
          : list.map((m) => stepOf(m, cfg));
      setStep(Math.min(...steps));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setBusy(false);
    }
  };

  const WizardNav = () => (
    <div className="wizard-nav">
      {step > 0 ? (
        <SecondaryButton onClick={() => goto(step - 1)}>
          <IconArrowLeft size={17} />
          <span>Back</span>
        </SecondaryButton>
      ) : (
        <SecondaryButton onClick={() => nav('/')}>
          <IconArrowLeft size={17} />
          <span>Dashboard</span>
        </SecondaryButton>
      )}
      <PrimaryButton type="submit">
        <span>{step === 6 ? 'Review application' : 'Save & continue'}</span>
        <IconArrowRight size={17} />
      </PrimaryButton>
    </div>
  );

  const docs = docList(cat);

  return (
    <Ctx.Provider value={{ form, set, cfg, show }}>
      <div className="wizard-layout">
        <ApplicationStepper
          steps={STEPS}
          currentStep={step}
          completedSteps={completedSteps}
          onStepClick={goto}
        />

        <section className="wizard-panel">
          <div className="wizard-panel__head">
            <div>
              <p className="wizard-step-kicker">
                Step {step + 1} of {STEPS.length}
              </p>
              <h1 className="wizard-step-title">{STEPS[step]}</h1>
            </div>
            <div className="draft-actions">
              <DraftSaveIndicator status={saveState} savedAt={savedAt} />
              <SecondaryButton small onClick={() => saveDraft()}>
                Save draft
              </SecondaryButton>
            </div>
          </div>

          <hr className="divider" />

          {resumed && step === 0 && (
            <div className="alert alert--info" role="status">
              <IconCheck size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>Your saved draft has been restored. Documents must be re-attached on Step 7.</span>
            </div>
          )}

          {errs.length > 0 && (
            <div className="alert alert--error" role="alert">
              <IconAlert size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>
                  {errs.length === 1 && errs[0].startsWith('Some fields')
                    ? errs[0]
                    : 'Please fix the following:'}
                </strong>
                {!(errs.length === 1 && errs[0].startsWith('Some fields')) && (
                  <ul>
                    {errs.map((e, i) => (
                      <li key={i}>{e}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {step === 0 && (
            <form onSubmit={next} noValidate>
              <div className="form-grid form-grid--2">
                <F
                  label="School"
                  path="school"
                  options={cat.schools.map((s) => ({ value: s.id, label: s.name }))}
                  req
                  after={() => {
                    setForm((f) => ({ ...f, department: '', specialization: '' }));
                  }}
                />
                <F
                  label="Department / discipline"
                  path="department"
                  options={school?.departments.map((d) => d.name) || []}
                  req
                  disabled={!school}
                  after={() => {
                    setForm((f) => ({ ...f, specialization: '' }));
                  }}
                />
                {dept?.specializations && (
                  <F label="Specialization" path="specialization" options={dept.specializations} req />
                )}
                <F label="Post applied for" path="post" options={cat.posts} req />
              </div>

              {form.post && (
                <div className="alert alert--info" style={{ marginTop: 20, marginBottom: 0 }}>
                  <span>
                    {['SSM', 'SHSS', 'SDA'].includes(form.school) ||
                    (form.school === 'SET' && ['Mathematics', 'Physics'].includes(form.department)) ? (
                      <>
                        {form.post === 'Assistant Professor' &&
                          "UGC Regulations 2018: Master's degree with ≥55% marks (50% with verified relaxation) and NET / SET / SLET or verified Ph.D. exemption (or top-500 foreign Ph.D.)."}
                        {form.post === 'Associate Professor' &&
                          "UGC Regulations 2018: Good academic record, Ph.D. awarded, Master's ≥55% (or verified relaxation), ≥8 years teaching/research experience, and ≥7 distinct peer-reviewed / UGC-listed journal publications."}
                        {form.post === 'Professor' &&
                          'UGC Regulations 2018: Ph.D. awarded, scholarly standing, ≥10 years teaching/research experience, ≥10 distinct peer-reviewed / UGC-listed publications, and successful doctoral guidance (or outstanding professional route).'}
                      </>
                    ) : form.school === 'SBM' ? (
                      <>
                        {form.post === 'Assistant Professor' &&
                          "AICTE Norms 2019 (Management): Bachelor's degree + MBA / PGDM / CA / ICWA / M.Com. with First Class or equivalent, and ≥2 years post-qualification experience."}
                        {form.post === 'Associate Professor' &&
                          'AICTE Norms 2019: Ph.D. awarded, First Class at UG or PG, ≥8 years experience (incl. ≥2 years post-Ph.D.), and ≥6 distinct qualifying journal papers.'}
                        {form.post === 'Professor' &&
                          'AICTE Norms 2019: Ph.D. awarded, First Class at UG or PG, ≥10 years experience (incl. ≥3 years as Associate Professor), and 10 qualifying papers (or 6 papers + 2 guided Ph.D.s) at Associate Professor level.'}
                      </>
                    ) : (
                      <>
                        {form.post === 'Assistant Professor' &&
                          'Engineering (AICTE 2019): Relevant B.E./B.Tech./B.S. + M.E./M.Tech./M.S. (or integrated M.Tech.) with First Class, or INI post-bachelor Ph.D. with GATE/GPAT/CEED. Science, Humanities, and Design & Art follow UGC 2018 rules.'}
                        {form.post === 'Associate Professor' &&
                          'Engineering/Management follow AICTE 2019 (Ph.D., First Class, ≥8 yrs incl. 2 post-Ph.D., ≥6 papers). Science, Humanities, and Design & Art follow UGC 2018 (Ph.D., PG ≥55%, ≥8 yrs, ≥7 papers).'}
                        {form.post === 'Professor' &&
                          'Engineering/Management follow AICTE 2019 (Ph.D., First Class, ≥10 yrs incl. 3 as Assoc. Prof., 10 papers or 6+2 Ph.D.s). Science, Humanities, and Design & Art follow UGC 2018 (Ph.D., ≥10 yrs, ≥10 papers, doctoral guidance).'}
                      </>
                    )}
                  </span>
                </div>
              )}
              <WizardNav />
            </form>
          )}

          {step === 1 && (
            <form onSubmit={next} noValidate>
              <div className="form-grid">
                <F label="First name" path="personal.firstName" req autoComplete="given-name" />
                <F label="Middle name" path="personal.middleName" autoComplete="additional-name" />
                <F label="Surname" path="personal.surname" req autoComplete="family-name" />
                <p className="field__hint col-span-full" style={{ margin: '-6px 0 2px' }}>
                  Enter your name exactly as it appears on your degree certificates and PAN card.
                </p>
              </div>

              <div className="form-grid form-grid--basic-row2" style={{ marginTop: 16 }}>
                <F label="Date of birth" path="personal.dob" type="date" req max={today} check={ageCheck} />
                <F
                  label="Primary mobile"
                  path="personal.mobile1"
                  req
                  pattern="[6-9][0-9]{9}"
                  msg="Enter a 10-digit mobile number starting with 6, 7, 8 or 9"
                  maxLength={10}
                  inputMode="numeric"
                  digits
                  hint="The recruitment cell may call this number"
                />
                <F
                  label="Alternate mobile"
                  path="personal.mobile2"
                  pattern="[6-9][0-9]{9}"
                  msg="Enter a 10-digit mobile number starting with 6, 7, 8 or 9"
                  maxLength={10}
                  inputMode="numeric"
                  digits
                />
                <F
                  label="Verified email"
                  path="personal.email"
                  type="email"
                  req
                  readOnly
                  hint="Locked to your sign-in email"
                />
              </div>

              <div className="form-grid form-grid--4" style={{ marginTop: 16 }}>
                <F label="Religion" path="personal.religion" options={cat.religions} req />
                <F
                  label="Category"
                  path="personal.category"
                  options={cat.categories.map((c) => c.name)}
                  req
                />
                <F
                  label="PAN number"
                  path="personal.pan"
                  req
                  pattern="[A-Za-z]{5}[0-9]{4}[A-Za-z]"
                  msg="PAN must be 5 letters, 4 digits and 1 letter (example: ABCDE1234F)"
                  maxLength={10}
                  upper
                  placeholder="ABCDE1234F"
                />
                <F
                  label="Aadhaar number"
                  path="personal.aadhaar"
                  req
                  pattern="[0-9]{12}"
                  msg="Aadhaar must be exactly 12 digits"
                  maxLength={12}
                  inputMode="numeric"
                  digits
                  hint="12 digits; stored encrypted"
                />
                {cat.categories.find((c) => c.name === form.personal.category)?.caste && (
                  <F
                    label="Caste"
                    path="personal.caste"
                    req
                    span={2}
                    hint="As written on your caste certificate"
                  />
                )}
              </div>

              <div className="form-grid form-grid--2" style={{ marginTop: 20 }}>
                <div className="address-field">
                  <F
                    label="Address for correspondence"
                    path="personal.addressCorr"
                    type="textarea"
                    req
                  />
                </div>
                {!cfg.fields?.['personal.addressPerm']?.hidden && (
                  <div className="address-field">
                    <div className="address-label-row">
                      <label className="field__label" htmlFor="field-personal-addressPerm">
                        {cfg.fields?.['personal.addressPerm']?.label || 'Permanent address'}
                        {cfg.fields?.['personal.addressPerm']?.required !== false && (
                          <span className="field__req" aria-hidden="true">*</span>
                        )}
                      </label>
                      <label className="checkbox-row" style={{ fontSize: 13 }}>
                        <input
                          type="checkbox"
                          checked={sameAddr}
                          onChange={(e) => {
                            setSame(e.target.checked);
                            if (e.target.checked) set('personal.addressPerm', form.personal.addressCorr);
                          }}
                        />
                        <span>Same as correspondence</span>
                      </label>
                    </div>
                    <F
                      label="Permanent address"
                      path="personal.addressPerm"
                      type="textarea"
                      req
                      hideLabel
                      disabled={sameAddr}
                    />
                  </div>
                )}
              </div>

              <Custom step={1} />
              <WizardNav />
            </form>
          )}

          {step === 2 && (
            <form onSubmit={next} noValidate>
              <EduBlock k="ssc" title="SSC (Class X)" board />
              <EduBlock k="hsc" title="HSC (Class XII) / Diploma" board />
              <EduBlock k="ug" title="Under-graduation (UG)" degrees={UG_DEGREES} />
              <EduBlock k="pg" title="Post-graduation (PG)" degrees={PG_DEGREES} />

              <div className="subsection">
                <h3 className="subsection__title">
                  <span>Ph.D.</span>
                  {needPhd && (
                    <span className="status-badge status-badge--error">Mandatory for this post</span>
                  )}
                </h3>
                <div className="form-grid">
                  <F label="Ph.D. status" path="education.phd.status" options={['Awarded', 'Pursuing', 'None']} req />
                  {form.education.phd.status !== 'None' && (
                    <>
                      <F label="Subject / area" path="education.phd.subject" req />
                      <F label="Institute" path="education.phd.institute" req />
                      <F label="University" path="education.phd.university" req />
                      {phdAwarded && (
                        <F
                          label="Date of award (notification date)"
                          path="education.phd.awardDate"
                          type="date"
                          req
                          max={today}
                          hint="Used to compute post-Ph.D. experience"
                        />
                      )}
                      <F label="Thesis title" path="education.phd.thesisTitle" span={2} />
                    </>
                  )}
                </div>
              </div>

              <div className="subsection">
                <h3 className="subsection__title">NET / SET / SLET</h3>
                <div className="form-grid form-grid--2">
                  <F label="Qualification status" path="education.netSet.status" options={['None', 'NET', 'SET', 'SLET']} />
                  {form.education.netSet.status !== 'None' && (
                    <F
                      label="Year of qualifying"
                      path="education.netSet.year"
                      type="number"
                      min="1980"
                      max={thisYear}
                      req
                      digits
                    />
                  )}
                </div>
              </div>

              <Custom step={2} />
              <WizardNav />
            </form>
          )}

          {step === 3 && (
            <form onSubmit={next} noValidate>
              <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>
                List every position, latest first. Overlapping periods are not double-counted. Enter
                experience dates accurately as they are used for eligibility evaluation.
              </p>
              <Repeater
                path="experience"
                title="Position"
                addLabel="Add experience"
                blank={{
                  type: 'Teaching',
                  designation: 'Assistant Professor',
                  organization: '',
                  orgType: 'University',
                  from: '',
                  to: '',
                  current: false,
                }}
              >
                {(p, i) => (
                  <>
                    <F label="Type" path={`${p}.type`} options={['Teaching', 'Industry', 'Research']} req />
                    <F
                      label="Designation"
                      path={`${p}.designation`}
                      options={[
                        'Professor',
                        'Associate Professor',
                        'Assistant Professor',
                        'Lecturer',
                        'Research Associate / Scientist',
                        'Post-doctoral Fellow',
                        'Industry role',
                        'Other',
                      ]}
                      req
                    />
                    <F label="Organization" path={`${p}.organization`} req />
                    <F
                      label="Organization type"
                      path={`${p}.orgType`}
                      options={[
                        'University',
                        'College',
                        'Accredited Research Institution',
                        'Industry',
                        'Other',
                      ]}
                      req
                    />
                    <F label="From" path={`${p}.from`} type="date" req max={today} />
                    <F
                      label="To"
                      path={`${p}.to`}
                      type="date"
                      req={!form.experience[i].current}
                      disabled={form.experience[i].current}
                      max={today}
                      check={(v) =>
                        form.experience[i].from && v < form.experience[i].from
                          ? '"To" date cannot be before the "From" date'
                          : ''
                      }
                    />
                    <label className="checkbox-row col-span-full">
                      <input
                        type="checkbox"
                        checked={!!form.experience[i].current}
                        onChange={(e) => set(`${p}.current`, e.target.checked)}
                      />
                      <span>Currently working here</span>
                    </label>
                  </>
                )}
              </Repeater>
              <Custom step={3} />
              <WizardNav />
            </form>
          )}

          {step === 4 && (
            <form onSubmit={next} noValidate>
              <div className="subsection">
                <p className="sub-label">Journal papers (count by indexing)</p>
                <div className="form-grid form-grid--4">
                  <F label="Scopus" path="publications.journal.scopus" type="number" min="0" digits />
                  <F label="Web of Science" path="publications.journal.wos" type="number" min="0" digits />
                  <F label="UGC CARE" path="publications.journal.ugc" type="number" min="0" digits />
                  <F label="Non-indexed" path="publications.journal.nonIndexed" type="number" min="0" digits />
                </div>
              </div>

              <div className="subsection">
                <p className="sub-label">Conference papers</p>
                <div className="form-grid">
                  <ConfRow k="intl" label="International" />
                  <ConfRow k="national" label="National" />
                </div>
              </div>

              <div className="subsection">
                <p className="sub-label">Journal quartile (Scopus / WoS journals)</p>
                <div className="form-grid form-grid--4">
                  <F label="Q1" path="publications.quartile.q1" type="number" min="0" digits />
                  <F label="Q2" path="publications.quartile.q2" type="number" min="0" digits />
                  <F label="Q3" path="publications.quartile.q3" type="number" min="0" digits />
                  <F label="Q4" path="publications.quartile.q4" type="number" min="0" digits />
                </div>
              </div>

              <div className="subsection">
                <p className="sub-label">Metrics &amp; profile links</p>
                <div className="form-grid form-grid--4">
                  <F
                    label="Unique qualifying journals"
                    path="publications.uniqueQualifyingJournals"
                    type="number"
                    min="0"
                    digits
                    hint="Count a paper indexed in multiple lists once"
                  />
                  <F label="Total citations" path="publications.citations" type="number" min="0" digits />
                  <F label="h-index" path="publications.hIndex" type="number" min="0" digits />
                  <F label="i10-index" path="publications.i10Index" type="number" min="0" digits />
                </div>
                <div className="form-grid" style={{ marginTop: 16 }}>
                  <F
                    label="Google Scholar link"
                    path="publications.scholarLink"
                    type="url"
                    placeholder="https://scholar.google.com/…"
                  />
                  <F
                    label="Web of Science link"
                    path="publications.wosLink"
                    type="url"
                    placeholder="https://www.webofscience.com/…"
                  />
                  <F
                    label="Scopus link"
                    path="publications.scopusLink"
                    type="url"
                    placeholder="https://www.scopus.com/…"
                  />
                </div>
              </div>

              <Custom step={4} />
              <WizardNav />
            </form>
          )}

          {step === 5 && (
            <form onSubmit={next} noValidate>
              {!cfg.sections?.projects?.hidden && (
                <div className="subsection">
                  <h3 className="subsection__title">Funded projects</h3>
                  <Repeater
                    path="projects"
                    title="Project"
                    addLabel="Add project"
                    blank={{
                      title: '',
                      organization: '',
                      level: 'National',
                      amount: '',
                      durationMonths: '',
                      role: 'PI',
                    }}
                  >
                    {(p) => (
                      <>
                        <F label="Project title" path={`${p}.title`} req span={2} />
                        <F label="Funding organization" path={`${p}.organization`} req />
                        <F
                          label="Level"
                          path={`${p}.level`}
                          options={['Local', 'State', 'National', 'International']}
                          req
                        />
                        <F label="Amount (₹)" path={`${p}.amount`} type="number" min="0" req />
                        <F
                          label="Duration (months)"
                          path={`${p}.durationMonths`}
                          type="number"
                          min="1"
                          req
                          digits
                        />
                        <F label="Role" path={`${p}.role`} options={['PI', 'Co-PI', 'Investigator']} />
                      </>
                    )}
                  </Repeater>
                </div>
              )}

              {!cfg.sections?.patents?.hidden && (
                <div className="subsection">
                  <h3 className="subsection__title">Patents</h3>
                  <Repeater
                    path="patents"
                    title="Patent"
                    addLabel="Add patent"
                    blank={{
                      title: '',
                      type: 'Design',
                      typeOther: '',
                      origin: 'Indian',
                      status: 'Filed',
                      number: '',
                      commercialized: 'No',
                      commercializationDetails: '',
                    }}
                  >
                    {(p, i) => (
                      <>
                        <F label="Patent title" path={`${p}.title`} req span={2} />
                        <F label="Type" path={`${p}.type`} options={['Design', 'Product', 'Other']} req />
                        {form.patents[i].type === 'Other' && (
                          <F label="Specify other type" path={`${p}.typeOther`} req />
                        )}
                        <F
                          label="Indian / International"
                          path={`${p}.origin`}
                          options={['Indian', 'International']}
                          req
                        />
                        <F
                          label="Status"
                          path={`${p}.status`}
                          options={['Filed', 'Published', 'Granted']}
                          req
                        />
                        <F label="Application / grant number" path={`${p}.number`} />
                        <F label="Commercialised?" path={`${p}.commercialized`} options={['No', 'Yes']} req />
                        {form.patents[i].commercialized === 'Yes' && (
                          <F
                            label="Commercialisation details (licensee, product, revenue)"
                            path={`${p}.commercializationDetails`}
                            type="textarea"
                            span={2}
                            req
                          />
                        )}
                      </>
                    )}
                  </Repeater>
                </div>
              )}

              {!cfg.sections?.responsibilities?.hidden && (
                <div className="subsection">
                  <h3 className="subsection__title">Responsibilities / portfolios handled</h3>
                  <Repeater
                    path="responsibilities"
                    title="Responsibility"
                    addLabel="Add responsibility"
                    blank={{ portfolio: '', organization: '', from: '', to: '' }}
                  >
                    {(p) => (
                      <>
                        <F
                          label="Portfolio (e.g. HoD, Dean, NAAC coordinator)"
                          path={`${p}.portfolio`}
                          req
                          span={2}
                        />
                        <F label="Organization" path={`${p}.organization`} req />
                        <F label="From (year)" path={`${p}.from`} />
                        <F label="To (year)" path={`${p}.to`} />
                      </>
                    )}
                  </Repeater>
                </div>
              )}

              <Custom step={5} />
              <WizardNav />
            </form>
          )}

          {step === 6 && (
            <form onSubmit={next} noValidate>
              <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>
                Upload PDF, JPG, or PNG files (maximum 5 MB per file). Documents are not stored in
                drafts, so please attach them before submitting.
              </p>
              <div className="upload-grid">
                {docs.map((d) => (
                  <FileUpload
                    key={d.key}
                    d={d}
                    req={!!d.rule[0](form, cat)}
                    why={d.rule[1]}
                    files={files}
                    setFiles={setFiles}
                    showErrors={show}
                  />
                ))}
              </div>
              <WizardNav />
            </form>
          )}

          {step === 7 && (
            <div>
              <div className="alert alert--warning">
                <IconAlert size={18} style={{ flexShrink: 0, marginTop: 1 }} />
                <div>
                  <strong>Please review everything carefully.</strong> Use the Edit buttons to update
                  any section. <strong>Once submitted, an application cannot be edited or withdrawn.</strong>
                </div>
              </div>

              <Review form={form} cat={cat} cfg={cfg} files={files} goto={goto} sameAddr={sameAddr} />

              <div className="declaration-box">
                <label className="checkbox-row checkbox-row--top">
                  <input
                    type="checkbox"
                    checked={agree}
                    onChange={(e) => setAgree(e.target.checked)}
                  />
                  <span>
                    I declare that all information furnished is true and complete. I consent to the
                    university processing my personal data (including PAN and Aadhaar) for
                    recruitment, and to receiving updates by email.
                  </span>
                </label>
              </div>

              <div className="wizard-nav">
                <div className="flex-row">
                  <SecondaryButton onClick={() => goto(6)}>
                    <IconArrowLeft size={17} />
                    <span>Back to documents</span>
                  </SecondaryButton>
                </div>
                <button
                  type="button"
                  className="btn btn--success"
                  disabled={busy || !agree}
                  onClick={() => setConfirmOpen(true)}
                >
                  <IconCheck size={17} />
                  <span>{busy ? 'Submitting…' : 'Confirm & submit'}</span>
                </button>
              </div>
              {!agree && (
                <p className="field__hint" style={{ textAlign: 'right', marginTop: 8 }}>
                  Tick the declaration above to enable submission.
                </p>
              )}

              <ConfirmationDialog
                open={confirmOpen}
                title="Submit your application?"
                message={
                  <p style={{ margin: 0 }}>
                    Please confirm. <strong>After submission you cannot edit or change this application.</strong>{' '}
                    If anything needs correction, go back and edit it first.
                  </p>
                }
                confirmLabel="Yes, submit now"
                cancelLabel="No, let me edit"
                busy={busy}
                onConfirm={submit}
                onCancel={() => setConfirmOpen(false)}
              />
            </div>
          )}
        </section>
      </div>
    </Ctx.Provider>
  );
}
