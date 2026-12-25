import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  api,
  downloadAdminDocument,
  fetchProtectedBlob,
  getStaff,
  openAdminDocument,
  openAdminFile,
  replaceAdminDocument,
} from '../api.js';
import { Badge } from './shared.jsx';
import { LoadingState } from '../components/ui.jsx';
import {
  IconAlert,
  IconArrowLeft,
  IconClipboardCheck,
  IconDownload,
  IconExternalLink,
  IconFile,
  IconUpload,
  IconClose,
} from '../components/Icons.jsx';

const KV = ({ items }) => (
  <dl className="kv-grid">
    {items.map(([k, v]) => (
      <div className="kv-item" key={k}>
        <dt>{k}</dt>
        <dd>{v === '' || v == null ? '—' : String(v)}</dd>
      </div>
    ))}
  </dl>
);

const eduRow = (l, x = {}) => (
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

export default function ApplicationDetail({ base }) {
  const { id } = useParams();
  const [a, setA] = useState(null);
  const [err, setErr] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [docBusyId, setDocBusyId] = useState(null);
  const [docMsg, setDocMsg] = useState('');
  const [docErr, setDocErr] = useState('');
  const replaceInputRef = useRef(null);
  const replaceTargetRef = useRef(null);
  const isAdmin = getStaff()?.role === 'admin';

  useEffect(() => {
    setA(null);
    setErr('');
    setDocMsg('');
    setDocErr('');
    api('/admin/applications/' + id)
      .then(setA)
      .catch((e) => setErr(e.message || 'Could not load application details.'));
  }, [id]);

  useEffect(() => {
    return () => {
      if (preview?.url) URL.revokeObjectURL(preview.url);
    };
  }, [preview]);

  const closePreview = () => {
    setPreview((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return null;
    });
  };

  const openPreview = async (doc) => {
    setDocErr('');
    setPreviewLoading(true);
    try {
      const blob = await fetchProtectedBlob(`/admin/documents/${doc.id}?disposition=inline`, {
        admin: true,
      });
      const url = URL.createObjectURL(blob);
      setPreview((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return {
          id: doc.id,
          label: a?.docLabels?.[doc.doc_type] || doc.doc_type,
          filename: doc.filename,
          mime: doc.mime || blob.type,
          url,
        };
      });
    } catch (e) {
      setDocErr(e.message || 'Could not preview document.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const triggerReplace = (doc) => {
    setDocMsg('');
    setDocErr('');
    replaceTargetRef.current = doc;
    if (replaceInputRef.current) {
      replaceInputRef.current.accept =
        doc.doc_type === 'photo'
          ? 'image/jpeg,image/png'
          : 'application/pdf,image/jpeg,image/png';
      replaceInputRef.current.value = '';
      replaceInputRef.current.click();
    }
  };

  const onReplaceSelected = async (ev) => {
    const file = ev.target.files?.[0];
    const target = replaceTargetRef.current;
    ev.target.value = '';
    if (!file || !target) return;

    setDocMsg('');
    setDocErr('');
    setDocBusyId(target.id);
    try {
      const res = await replaceAdminDocument(target.id, file);
      if (res?.document) {
        setA((prev) =>
          prev
            ? {
                ...prev,
                documents: prev.documents.map((d) =>
                  d.id === target.id ? res.document : d
                ),
              }
            : prev
        );
        if (preview?.id === target.id) closePreview();
        setDocMsg(`Replaced "${a?.docLabels?.[target.doc_type] || target.doc_type}" successfully.`);
      }
    } catch (e) {
      setDocErr(e.message || 'Could not replace document.');
    } finally {
      setDocBusyId(null);
      replaceTargetRef.current = null;
    }
  };

  if (err) {
    return (
      <div className="surface-card">
        <div className="alert alert--error" role="alert">
          <IconAlert size={18} />
          <span>{err}</span>
        </div>
        <Link className="btn btn--secondary btn--sm" to={base}>
          <IconArrowLeft size={15} />
          <span>Back to applications</span>
        </Link>
      </div>
    );
  }
  if (!a) return <LoadingState message="Loading application details…" />;

  const d = a.data;
  const p = d.personal;
  const e = d.education;
  const m = a.metrics;
  const pb = d.publications;

  return (
    <div>
      <div className="flex-row" style={{ marginBottom: 18 }}>
        <Link className="btn btn--ghost btn--sm" to={base}>
          <IconArrowLeft size={15} />
          <span>All applications</span>
        </Link>
        <span className="spacer" />
        <Link className="btn btn--secondary btn--sm" to={`/admin/scrutiny/applications/${a.id}`}>
          <IconClipboardCheck size={14} />
          <span>Scrutiny reasons</span>
        </Link>
        <button
          type="button"
          className="btn btn--sm"
          onClick={() =>
            openAdminFile(
              `/admin/applications/${a.id}/summary.pdf`,
              `${a.app_no.replaceAll('/', '-')}-summary.pdf`
            )
          }
        >
          <IconDownload size={14} />
          <span>One-page summary (PDF)</span>
        </button>
        <button
          type="button"
          className="btn btn--secondary btn--sm"
          onClick={() =>
            openAdminDocument(
              `/admin/applications/${a.id}/form.pdf`,
              `${a.app_no.replaceAll('/', '-')}.pdf`
            )
          }
        >
          <IconFile size={14} />
          <span>Submitted application (PDF)</span>
        </button>
      </div>

      <section className="surface-card">
        <div className="flex-row" style={{ justifyContent: 'space-between' }}>
          <div>
            <div className="flex-row" style={{ gap: 10 }}>
              <h1 className="page-title" style={{ fontSize: 26 }}>
                {p.fullName}
              </h1>
              <Badge v={a.elig_status} />
            </div>
            <p className="page-subtitle" style={{ fontSize: 15 }}>
              {a.post} · {a.department}
              {a.specialization ? ` (${a.specialization})` : ''} · {a.school}
            </p>
          </div>
          <div style={{ textAlign: 'right' }}>
            <span className="muted text-sm">Application No.</span>
            <div style={{ fontWeight: 700, fontSize: 16 }}>{a.app_no}</div>
          </div>
        </div>
      </section>

      <section className="surface-card">
        <h2 className="surface-card__title" style={{ marginBottom: 12 }}>
          Eligibility check
        </h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Criterion</th>
                <th>Required</th>
                <th>Candidate</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {a.elig.criteria.map((c) => (
                <tr key={c.key}>
                  <td>
                    <div>
                      {c.label}
                      {!c.required && <span className="muted"> (preferred)</span>}
                    </div>
                    {c.pass !== true && c.explanation && (
                      <div className="muted text-sm" style={{ marginTop: 4 }}>
                        {c.explanation}
                      </div>
                    )}
                    {c.pass === null && c.missingProof && (
                      <div
                        className="text-sm"
                        style={{ marginTop: 4, color: 'var(--warning)', fontWeight: 500 }}
                      >
                        What to verify / ask candidate: {c.missingProof}
                      </div>
                    )}
                  </td>
                  <td>{c.needed == null ? '—' : String(c.needed)}</td>
                  <td>{c.actual == null ? 'Missing' : String(c.actual)}</td>
                  <td>
                    <Badge
                      v={
                        c.pass === true
                          ? 'PASS'
                          : c.pass === false
                            ? c.required
                              ? 'FAIL'
                              : 'No'
                            : 'Manual Review'
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="field__hint" style={{ marginTop: 10, marginBottom: 0 }}>
          Computed from candidate-declared data; verify against original certificates. Rule set:{' '}
          {a.elig.track === 'engineering'
            ? 'Engineering (AICTE Norms 2019)'
            : a.elig.track === 'management'
              ? 'Management (AICTE Norms 2019)'
              : a.elig.track === 'ugc'
                ? 'UGC Regulations 2018 only'
                : a.elig.track === 'unmapped'
                  ? 'Programme mapping unresolved (Manual Review)'
                  : 'UGC Regulations 2018'}
          . Research scores are excluded.
        </p>
      </section>

      <div className="form-grid form-grid--2" style={{ marginBottom: 20 }}>
        <section className="surface-card" style={{ marginBottom: 0 }}>
          <h2 className="surface-card__title" style={{ marginBottom: 14 }}>
            Personal details
          </h2>
          <KV
            items={[
              ['Date of birth', p.dob],
              ['Mobile', [p.mobile1, p.mobile2].filter(Boolean).join(' / ')],
              ['Email', p.email],
              ['Religion', p.religion],
              ['Category', p.category + (p.caste ? ` (${p.caste})` : '')],
              ['PAN', p.pan],
              ['Aadhaar', p.aadhaar],
              ['Correspondence', p.addressCorr],
              ['Permanent', p.addressPerm],
            ]}
          />
        </section>

        <section className="surface-card" style={{ marginBottom: 0 }}>
          <h2 className="surface-card__title" style={{ marginBottom: 14 }}>
            Experience summary
          </h2>
          <KV
            items={[
              ['Teaching', `${m.teachingYears} yrs`],
              ['Research', `${m.researchYears} yrs`],
              ['Industry', `${m.industryYears} yrs`],
              ['Total', `${m.totalYears} yrs`],
              ['Academic (counted)', `${m.academicYears} yrs`],
              ['Post-PhD (counted)', `${m.postPhdYears} yrs`],
              ['As Associate Prof.', `${m.assocProfYears} yrs`],
            ]}
          />
        </section>
      </div>

      <section className="surface-card">
        <h2 className="surface-card__title" style={{ marginBottom: 12 }}>
          Education
        </h2>
        <div className="table-wrap">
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
              {eduRow('SSC', e.ssc)}
              {eduRow('HSC', e.hsc)}
              {eduRow('UG', e.ug)}
              {eduRow('PG', e.pg)}
              <tr>
                <td><strong>Ph.D.</strong></td>
                <td>
                  {e.phd.status}
                  {e.phd.subject ? ` – ${e.phd.subject}` : ''}
                </td>
                <td>{e.phd.institute || '—'}</td>
                <td>{e.phd.university || '—'}</td>
                <td colSpan={4}>
                  {e.phd.awardDate ? `Awarded ${e.phd.awardDate}` : ''}
                  {e.netSet?.status !== 'None' ? ` · ${e.netSet.status} ${e.netSet.year || ''}` : ''}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="surface-card">
        <h2 className="surface-card__title" style={{ marginBottom: 12 }}>
          Experience
        </h2>
        {d.experience.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Designation</th>
                  <th>Organization</th>
                  <th>Org type</th>
                  <th>From</th>
                  <th>To</th>
                </tr>
              </thead>
              <tbody>
                {d.experience.map((x, i) => (
                  <tr key={i}>
                    <td>{x.type}</td>
                    <td>{x.designation}</td>
                    <td>{x.organization}</td>
                    <td>{x.orgType}</td>
                    <td>{x.from}</td>
                    <td>{x.current ? 'Present' : x.to}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            No experience entries.
          </p>
        )}
      </section>

      <section className="surface-card">
        <h2 className="surface-card__title" style={{ marginBottom: 12 }}>
          Research &amp; publications
        </h2>
        <div className="table-wrap" style={{ marginBottom: 16 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th></th>
                <th>Scopus</th>
                <th>WoS</th>
                <th>UGC CARE</th>
                <th>Non-indexed / other</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>Journal</strong></td>
                <td>{pb.journal.scopus || 0}</td>
                <td>{pb.journal.wos || 0}</td>
                <td>{pb.journal.ugc || 0}</td>
                <td>{pb.journal.nonIndexed || 0}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <KV
          items={[
            [
              'Conference papers',
              ['intl', 'national']
                .map(
                  (k) =>
                    `${k === 'intl' ? 'International' : 'National'}: ${
                      pb.conference[k]?.count || 0
                    }${
                      pb.conference[k]?.scopus
                        ? ` (${pb.conference[k].scopusCount} Scopus indexed)`
                        : ''
                    }`
                )
                .join(' · '),
            ],
            [
              'Q1 / Q2 / Q3 / Q4',
              `${pb.quartile.q1 || 0} / ${pb.quartile.q2 || 0} / ${pb.quartile.q3 || 0} / ${
                pb.quartile.q4 || 0
              }`,
            ],
            ['Unique qualifying journals', m.qualifyingJournals],
            ['Citations', pb.citations || 0],
            ['h-index / i10-index', `${pb.hIndex || 0} / ${pb.i10Index || 0}`],
          ]}
        />
        <div className="flex-row" style={{ marginTop: 14 }}>
          {['scholarLink', 'wosLink', 'scopusLink'].map(
            (k) =>
              pb[k] && (
                <a
                  key={k}
                  className="btn btn--ghost btn--sm"
                  href={pb[k]}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span>{k.replace('Link', '')} profile</span>
                  <IconExternalLink size={13} />
                </a>
              )
          )}
        </div>
      </section>

      <div className="form-grid form-grid--2" style={{ marginBottom: 20 }}>
        <section className="surface-card" style={{ marginBottom: 0 }}>
          <h2 className="surface-card__title" style={{ marginBottom: 12 }}>
            Funded projects
          </h2>
          {d.projects.length ? (
            d.projects.map((x, i) => (
              <p key={i} style={{ margin: '0 0 10px', fontSize: 14 }}>
                <strong>{x.title}</strong>
                <br />
                <span className="muted">
                  {x.organization} · {x.level} · ₹{x.amount} · {x.durationMonths} months · {x.role}
                </span>
              </p>
            ))
          ) : (
            <p className="muted" style={{ margin: 0, fontSize: 14 }}>
              No funded projects.
            </p>
          )}
        </section>

        <section className="surface-card" style={{ marginBottom: 0 }}>
          <h2 className="surface-card__title" style={{ marginBottom: 12 }}>
            Patents &amp; portfolios
          </h2>
          {(d.patents || []).length ? (
            d.patents.map((x, i) => (
              <p key={i} style={{ margin: '0 0 10px', fontSize: 14 }}>
                <strong>{x.title}</strong>
                <br />
                <span className="muted">
                  {x.type === 'Other' ? `Other: ${x.typeOther}` : x.type} · {x.origin} · {x.status}
                  {x.number ? ` · ${x.number}` : ''}
                  {x.commercialized === 'Yes' ? ` · commercialised: ${x.commercializationDetails}` : ''}
                </span>
              </p>
            ))
          ) : (
            <p className="muted" style={{ margin: '0 0 10px', fontSize: 14 }}>
              No patents.
            </p>
          )}
          {d.responsibilities.map((x, i) => (
            <p key={i} style={{ margin: '6px 0 0', fontSize: 14 }}>
              <strong>{x.portfolio}</strong> — {x.organization}{' '}
              {x.from ? `(${x.from}–${x.to || 'present'})` : ''}
            </p>
          ))}
        </section>
      </div>

      <section className="surface-card">
        <h2 className="surface-card__title" style={{ marginBottom: 12 }}>
          Uploaded documents
        </h2>
        <input
          ref={replaceInputRef}
          type="file"
          style={{ display: 'none' }}
          onChange={onReplaceSelected}
        />
        {docErr && (
          <div className="alert alert--error" role="alert" style={{ marginBottom: 12 }}>
            <IconAlert size={16} />
            <span>{docErr}</span>
          </div>
        )}
        {docMsg && (
          <div className="alert alert--success" role="status" style={{ marginBottom: 12 }}>
            <span>{docMsg}</span>
          </div>
        )}
        <div className="flex-row" style={{ flexWrap: 'wrap', gap: 8 }}>
          {a.documents.map((x) => (
            <div
              key={x.id}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                flexWrap: 'wrap',
              }}
            >
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                disabled={previewLoading || docBusyId === x.id}
                onClick={() => openPreview(x)}
                title="Preview document"
              >
                <IconFile size={14} />
                <span>
                  {a.docLabels?.[x.doc_type] || x.doc_type} ({Math.max(1, Math.round(x.size / 1024))} KB)
                </span>
              </button>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                disabled={docBusyId === x.id}
                onClick={() => downloadAdminDocument(`/admin/documents/${x.id}`, x.filename)}
                title={`Download ${x.filename}`}
              >
                <IconDownload size={13} />
              </button>
              {isAdmin && (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  disabled={docBusyId === x.id}
                  onClick={() => triggerReplace(x)}
                  title="Replace document"
                >
                  <IconUpload size={13} />
                  <span>{docBusyId === x.id ? 'Uploading…' : 'Replace'}</span>
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      {preview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${preview.label}`}
          onClick={closePreview}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.65)',
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          <div
            className="surface-card"
            onClick={(ev) => ev.stopPropagation()}
            style={{
              width: 'min(960px, 95vw)',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
              margin: 0,
              overflow: 'hidden',
            }}
          >
            <div className="flex-row" style={{ marginBottom: 12, justifyContent: 'space-between' }}>
              <div>
                <strong>{preview.label}</strong>
                <div className="muted text-sm">{preview.filename}</div>
              </div>
              <div className="flex-row" style={{ gap: 8 }}>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() =>
                    downloadAdminDocument(`/admin/documents/${preview.id}`, preview.filename)
                  }
                >
                  <IconDownload size={14} />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  className="icon-close-btn"
                  aria-label="Close preview"
                  onClick={closePreview}
                >
                  <IconClose size={18} />
                </button>
              </div>
            </div>
            <div style={{ flex: 1, overflow: 'auto', textAlign: 'center', minHeight: 280 }}>
              {String(preview.mime || '').startsWith('image/') ? (
                <img
                  src={preview.url}
                  alt={preview.filename}
                  style={{ maxWidth: '100%', maxHeight: '72vh', objectFit: 'contain', borderRadius: 6 }}
                />
              ) : (
                <iframe
                  src={preview.url}
                  title={preview.filename}
                  style={{ width: '100%', height: '72vh', border: '1px solid var(--border)', borderRadius: 6 }}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {(a.custom || []).some((f) => d.custom?.[f.id]) && (
        <section className="surface-card">
          <h2 className="surface-card__title" style={{ marginBottom: 12 }}>
            Additional information
          </h2>
          <KV items={a.custom.filter((f) => d.custom?.[f.id]).map((f) => [f.label, d.custom[f.id]])} />
        </section>
      )}
    </div>
  );
}
