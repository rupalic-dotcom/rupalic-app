import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, dl } from '../api.js';
import { Badge } from './shared.jsx';

const KV = ({ items }) => <dl className="kv">{items.map(([k, v]) => [<dt key={k}>{k}</dt>, <dd key={k + 'v'}>{v === '' || v == null ? '—' : String(v)}</dd>])}</dl>;
const eduRow = (l, x) => <tr key={l}><td>{l}</td><td>{[x.degree, x.discipline].filter(Boolean).join(' – ')}</td><td>{x.institute}</td><td>{x.university || x.board}</td><td>{x.year}</td><td>{x.marks}/{x.outOf}</td><td>{x.percentage}%</td><td>{x.class}</td></tr>;

export default function ApplicationDetail({ base }) {
  const { id } = useParams();
  const [a, setA] = useState(null);
  const load = () => api('/admin/applications/' + id).then(setA);
  useEffect(() => { load(); }, [id]);
  if (!a) return <p>Loading…</p>;
  const d = a.data, p = d.personal, e = d.education, m = a.metrics, pb = d.publications;
  return (<>
    <div className="row" style={{ marginBottom: 12 }}>
      <Link to={base}>← All applications</Link><span className="spacer" />
      <a className="btn sm" href={dl(`/admin/applications/${a.id}/summary.pdf`)} target="_blank" rel="noreferrer">One-page summary (PDF)</a>
      <a className="btn sec sm" href={dl(`/admin/applications/${a.id}/form.pdf`)} target="_blank" rel="noreferrer">Submitted application (PDF)</a>
    </div>
    <div className="card"><div className="row"><h2 style={{ margin: 0 }}>{p.fullName}</h2><Badge v={a.elig_status} /><span className="spacer" /><b>{a.app_no}</b></div>
      <p style={{ color: '#556' }}>{a.post} · {a.department}{a.specialization ? ` (${a.specialization})` : ''} · {a.school}</p></div>

    <div className="card"><h2>Eligibility check</h2>
      <table className="t"><thead><tr><th>Criterion</th><th>Required</th><th>Candidate</th><th>Result</th></tr></thead><tbody>
        {a.elig.criteria.map((c) => <tr key={c.key}><td>{c.label}{!c.required && ' (preferred)'}</td><td>{String(c.needed)}</td><td>{String(c.actual)}</td><td><Badge v={c.pass === true ? 'PASS' : c.pass === false ? (c.required ? 'FAIL' : 'No') : 'Review'} /></td></tr>)}</tbody></table>
      <p style={{ color: '#667', marginBottom: 0 }}>Computed from candidate-declared data; verify against certificates. Rule set: {a.elig.track === 'engineering' ? 'Engineering (AICTE/UGC)' : 'UGC general'}.</p></div>

    <div className="grid c2">
      <div className="card"><h2>Personal</h2><KV items={[['DoB', p.dob], ['Mobile', [p.mobile1, p.mobile2].filter(Boolean).join(' / ')], ['Email', p.email], ['Religion', p.religion], ['Category', p.category + (p.caste ? ` (${p.caste})` : '')], ['PAN', p.pan], ['Aadhaar', p.aadhaar], ['Correspondence', p.addressCorr], ['Permanent', p.addressPerm]]} /></div>
      <div className="card"><h2>Experience summary</h2><KV items={[['Teaching', m.teachingYears + ' yrs'], ['Research', m.researchYears + ' yrs'], ['Industry', m.industryYears + ' yrs'], ['Total', m.totalYears + ' yrs'], ['Academic (counted)', m.academicYears + ' yrs'], ['Post-PhD', m.postPhdYears + ' yrs'], ['As Assoc. Prof.', m.assocProfYears + ' yrs']]} /></div>
    </div>
    <div className="card"><h2>Education</h2><table className="t"><thead><tr><th>Level</th><th>Degree</th><th>Institute</th><th>University/Board</th><th>Year</th><th>Marks</th><th>%</th><th>Class</th></tr></thead><tbody>
      {eduRow('SSC', e.ssc)}{eduRow('HSC', e.hsc)}{eduRow('UG', e.ug)}{eduRow('PG', e.pg)}
      <tr><td>PhD</td><td>{e.phd.status}{e.phd.subject ? ` – ${e.phd.subject}` : ''}</td><td>{e.phd.institute}</td><td>{e.phd.university}</td><td colSpan={4}>{e.phd.awardDate && `Awarded ${e.phd.awardDate}`} {e.netSet?.status !== 'None' && ` · ${e.netSet.status} ${e.netSet.year || ''}`}</td></tr></tbody></table></div>
    <div className="card"><h2>Experience</h2><table className="t"><thead><tr><th>Type</th><th>Designation</th><th>Organization</th><th>Org type</th><th>From</th><th>To</th></tr></thead><tbody>
      {d.experience.map((x, i) => <tr key={i}><td>{x.type}</td><td>{x.designation}</td><td>{x.organization}</td><td>{x.orgType}</td><td>{x.from}</td><td>{x.current ? 'Present' : x.to}</td></tr>)}</tbody></table></div>
    <div className="card"><h2>Research</h2>
      <table className="t"><thead><tr><th></th><th>Scopus</th><th>WoS</th><th>UGC CARE</th><th>Non-indexed / other</th></tr></thead><tbody>
        <tr><td>Journal</td><td>{pb.journal.scopus}</td><td>{pb.journal.wos}</td><td>{pb.journal.ugc}</td><td>{pb.journal.nonIndexed}</td></tr>
</tbody></table>
      <KV items={[['Conference papers', ['intl', 'national'].map((k) => `${k === 'intl' ? 'International' : 'National'}: ${pb.conference[k]?.count || 0}${pb.conference[k]?.scopus ? ` (${pb.conference[k].scopusCount} Scopus indexed)` : ''}`).join(' · ')], ['Q1 / Q2 / Q3 / Q4', `${pb.quartile.q1 || 0} / ${pb.quartile.q2 || 0} / ${pb.quartile.q3 || 0} / ${pb.quartile.q4 || 0}`], ['Unique qualifying journals', m.qualifyingJournals], ['Citations', pb.citations], ['h-index / i10', `${pb.hIndex || 0} / ${pb.i10Index || 0}`]]} />
      <p className="docs">{['scholarLink', 'wosLink', 'scopusLink'].map((k) => pb[k] && <a key={k} href={pb[k]} target="_blank" rel="noreferrer">{k.replace('Link', '')} profile ↗</a>)}</p></div>
    <div className="grid c2">
      <div className="card"><h2>Funded projects</h2>{d.projects.length ? d.projects.map((x, i) => <p key={i}><b>{x.title}</b><br />{x.organization} · {x.level} · ₹{x.amount} · {x.durationMonths} months · {x.role}</p>) : '—'}</div>
      <div className="card"><h2>Patents &amp; portfolios</h2>{(d.patents || []).length ? d.patents.map((x, i) => <p key={i} style={{ margin: '4px 0' }}><b>{x.title}</b><br />{x.type === 'Other' ? `Other: ${x.typeOther}` : x.type} · {x.origin} · {x.status}{x.number && ` · ${x.number}`}{x.commercialized === 'Yes' && ` · commercialised: ${x.commercializationDetails}`}</p>) : <p>No patents</p>}
        {d.responsibilities.map((x, i) => <p key={i} style={{ margin: '4px 0' }}>• {x.portfolio} — {x.organization} {x.from && `(${x.from}–${x.to})`}</p>)}</div></div>
    <div className="card docs"><h2>Documents</h2>{a.documents.map((x) => <a key={x.id} href={dl(`/admin/documents/${x.id}`)} target="_blank" rel="noreferrer">📄 {a.docLabels?.[x.doc_type] || x.doc_type} ({Math.round(x.size / 1024)} KB)</a>)}</div>
    {(a.custom || []).some((f) => d.custom?.[f.id]) && <div className="card"><h2>Additional information</h2><KV items={a.custom.filter((f) => d.custom?.[f.id]).map((f) => [f.label, d.custom[f.id]])} /></div>}
  </>);
}
