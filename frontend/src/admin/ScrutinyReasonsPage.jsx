import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useScrutinyBatch } from './AdminWorkspace.jsx';
import ScrutinyDetail from './ScrutinyDetail.jsx';
import { EmptyState, LoadingState } from '../components/ui.jsx';
import { IconAlert, IconArrowLeft, IconExternalLink, IconPrinter } from '../components/Icons.jsx';

function isValidIsoDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export default function ScrutinyReasonsPage({ mode = 'application' }) {
  const { id, rowNumber } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const nav = useNavigate();
  const { batch } = useScrutinyBatch();

  const initialCutoff = isValidIsoDate(searchParams.get('cutoffDate'))
    ? searchParams.get('cutoffDate')
    : isValidIsoDate(batch?.cutoffDate)
      ? batch.cutoffDate
      : new Date().toISOString().slice(0, 10);

  const [cutoffInput, setCutoffInput] = useState(initialCutoff);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(mode === 'application');
  const [err, setErr] = useState('');

  const activeCutoff = isValidIsoDate(searchParams.get('cutoffDate'))
    ? searchParams.get('cutoffDate')
    : initialCutoff;

  useEffect(() => {
    setCutoffInput(activeCutoff);
  }, [activeCutoff]);

  // Fetch directly from the new dedicated GET /api/admin/scrutiny/applications/:id endpoint
  useEffect(() => {
    if (mode !== 'application') return undefined;
    let cancelled = false;
    setLoading(true);
    setErr('');

    const qs = isValidIsoDate(activeCutoff) ? `?cutoffDate=${encodeURIComponent(activeCutoff)}` : '';
    api(`/admin/scrutiny/applications/${id}${qs}`)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((e) => {
        if (!cancelled) {
          setErr(e?.message || 'Could not load scrutiny reasons for this application.');
          setData(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mode, id, activeCutoff]);

  const handleApplyCutoff = (e) => {
    e.preventDefault();
    if (!isValidIsoDate(cutoffInput)) return;
    setSearchParams({ cutoffDate: cutoffInput }, { replace: true });
  };

  // Workbook row mode (for unmatched, conflict, or invalid Excel rows)
  if (mode === 'row') {
    const rn = Number(rowNumber);
    const batchRow =
      batch?.rows?.find((r) => r.rowNumber === rn) ||
      location.state?.row ||
      null;

    if (!batchRow) {
      return (
        <div className="surface-card">
          <EmptyState
            icon={<IconAlert size={22} />}
            title="Workbook row not available"
            description="Upload the workbook again from Application scrutiny to inspect unmatched or invalid rows."
          />
          <div style={{ marginTop: 16 }}>
            <Link className="btn btn--secondary btn--sm" to="/admin/scrutiny">
              <IconArrowLeft size={14} />
              <span>Back to scrutiny</span>
            </Link>
          </div>
        </div>
      );
    }

    return (
      <div>
        <div className="scrutiny-reasons-topbar scrutiny-no-print">
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => nav('/admin/scrutiny')}>
            <IconArrowLeft size={14} />
            <span>Back to scrutiny results</span>
          </button>
          <span className="spacer" />
          <button type="button" className="btn btn--sm" onClick={() => window.print()}>
            <IconPrinter size={14} />
            <span>Print report</span>
          </button>
        </div>

        <header className="page-header" style={{ marginBottom: 16 }}>
          <div>
            <h1 className="page-title" style={{ fontSize: 26 }}>
              {batchRow.appNo || `Worksheet row ${batchRow.rowNumber}`}
              {batchRow.name ? ` · ${batchRow.name}` : ''}
            </h1>
            <p className="page-subtitle">
              {batchRow.post || '—'} · {batchRow.department || '—'} · {batchRow.school || '—'} · Row{' '}
              {batchRow.rowNumber}
            </p>
          </div>
        </header>

        <ScrutinyDetail
          row={batchRow}
          batchMeta={{
            cutoffDate: batch?.cutoffDate || activeCutoff,
            ruleIdentifier: batch?.ruleIdentifier || '—',
          }}
        />
      </div>
    );
  }

  // Dedicated application reasons mode (backed by GET /api/admin/scrutiny/applications/:id)
  if (loading) {
    return <LoadingState message="Evaluating scrutiny rules and loading reasons…" />;
  }

  if (err || !data) {
    return (
      <div className="surface-card">
        <div className="alert alert--error" role="alert">
          <IconAlert size={18} />
          <span>{err || 'Application scrutiny details unavailable.'}</span>
        </div>
        <div className="flex-row" style={{ gap: 8 }}>
          <Link className="btn btn--secondary btn--sm" to="/admin/scrutiny">
            <IconArrowLeft size={14} />
            <span>Back to scrutiny</span>
          </Link>
          <Link className="btn btn--ghost btn--sm" to="/admin">
            <span>All applications</span>
          </Link>
        </div>
      </div>
    );
  }

  const app = data.application;
  // If user came from an uploaded workbook batch with the same cutoff date, merge workbook reconciliation context
  const matchingBatchRow =
    batch && batch.cutoffDate === data.cutoffDate
      ? batch.rows?.find((r) => r.match === 'matched' && r.appDetailId === app.id) || null
      : null;

  const mergedRow = {
    rowNumber: matchingBatchRow?.rowNumber || null,
    appNo: app.appNo,
    name: app.name,
    school: app.school,
    department: app.department,
    specialization: app.specialization,
    post: app.post,
    match: 'matched',
    appDetailId: app.id,
    workbook: matchingBatchRow?.workbook || null,
    stored: data.stored,
    preview: data.preview,
    comparison: matchingBatchRow?.comparison || data.comparison,
    reviewFlags: matchingBatchRow?.reviewFlags || data.reviewFlags,
    importWarnings: matchingBatchRow?.importWarnings || [],
  };

  return (
    <div>
      <div className="scrutiny-reasons-topbar scrutiny-no-print">
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={() => nav(batch ? '/admin/scrutiny' : `/admin/applications/${app.id}`)}
        >
          <IconArrowLeft size={14} />
          <span>{batch ? 'Back to scrutiny results' : 'Back to application'}</span>
        </button>

        <span className="spacer" />

        <form onSubmit={handleApplyCutoff} className="scrutiny-cutoff-inline">
          <label htmlFor="reasons-cutoff" className="muted text-sm">
            Cutoff:
          </label>
          <input
            id="reasons-cutoff"
            type="date"
            className="input"
            style={{ minHeight: 34, padding: '4px 10px', width: 'auto', fontSize: 13 }}
            value={cutoffInput}
            onChange={(e) => setCutoffInput(e.target.value)}
          />
          <button
            type="submit"
            className="btn btn--ghost btn--sm"
            disabled={!isValidIsoDate(cutoffInput) || cutoffInput === data.cutoffDate}
          >
            Re-check
          </button>
        </form>

        <Link className="btn btn--secondary btn--sm" to={`/admin/applications/${app.id}`}>
          <span>Open application</span>
          <IconExternalLink size={13} />
        </Link>
        <button type="button" className="btn btn--sm" onClick={() => window.print()}>
          <IconPrinter size={14} />
          <span>Print report</span>
        </button>
      </div>

      <header className="page-header" style={{ marginBottom: 16 }}>
        <div>
          <h1 className="page-title" style={{ fontSize: 26 }}>
            {app.name || app.appNo}
          </h1>
          <p className="page-subtitle">
            <strong>{app.appNo}</strong> · {app.post} · {app.department}
            {app.specialization ? ` (${app.specialization})` : ''} · {app.schoolName || app.school}
          </p>
        </div>
      </header>

      <ScrutinyDetail
        row={mergedRow}
        batchMeta={{
          cutoffDate: data.cutoffDate,
          ruleIdentifier: data.ruleIdentifier,
        }}
      />
    </div>
  );
}
