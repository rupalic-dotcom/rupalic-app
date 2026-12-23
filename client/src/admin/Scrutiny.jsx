import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import ScrutinyDetail, { FwBadge, fwStatusLabel } from './ScrutinyDetail.jsx';
import { EmptyState, LoadingState } from '../components/ui.jsx';
import {
  IconAlert,
  IconArrowLeft,
  IconArrowRight,
  IconDownload,
  IconFile,
  IconRefresh,
} from '../components/Icons.jsx';

const PAGE_SIZE = 25;

const CATEGORIES = [
  { key: 'UGC_ONLY', label: 'UGC only' },
  { key: 'AICTE_ONLY', label: 'AICTE only' },
  { key: 'BOTH', label: 'Both' },
  { key: 'NO_FAILURE', label: 'No failure' },
  { key: 'PENDING_REVIEW', label: 'Pending review' },
];

const EMPTY_FILTERS = {
  q: '',
  school: '',
  department: '',
  post: '',
  category: '',
  ugcStatus: '',
  aicteStatus: '',
  previewStatus: '',
  diffOnly: false,
  reviewOnly: false,
};

// RFC 4180 CSV escaping + formula-injection neutralization (including whitespace-prefixed variants)
export function escapeCsvCell(value) {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[\s\uFEFF]*[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\r\n]/.test(s)) {
    return `"${s.replaceAll('"', '""')}"`;
  }
  return s;
}

function buildScrutinyCsv(rows, batch) {
  const headers = [
    'Worksheet Row',
    'App No',
    'School',
    'Programme/Department',
    'Post',
    'Match',
    'Workbook Status',
    'Stored Status',
    'Advisory Overall Status',
    'Combination Policy',
    'UGC Status',
    'AICTE Status',
    'Failure Category',
    'Failed Frameworks',
    'Framework',
    'Framework Scope',
    'Scope Explanation',
    'Criterion Key',
    'Route',
    'Source Clause',
    'Required',
    'Result',
    'Actual',
    'Needed',
    'Shortfall',
    'Reason / Explanation',
    'Evidence Origin',
    'Comparison Status',
    'Comparison Reasons',
    'Review Flags',
    'Cutoff Date',
    'Rule Identifier',
    'Policy ID',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const r of rows) {
    const p = r.preview;
    const baseCols = [
      r.rowNumber,
      r.appNo,
      r.school,
      r.department + (r.specialization ? ` (${r.specialization})` : ''),
      r.post,
      r.match,
      r.workbook?.status || '',
      r.stored?.status || '',
      p ? p.status : 'Unavailable',
      p ? p.combinationPolicy : '',
      p ? fwStatusLabel(p.frameworks.UGC.status) : 'Unverified',
      p ? fwStatusLabel(p.frameworks.AICTE.status) : 'Unverified',
      p ? p.categoryLabel : 'Unavailable',
      p ? p.failedFrameworks.join('; ') : '',
    ];
    const tailCols = [
      r.comparison?.status || 'unavailable',
      r.comparison?.reasons || 'unavailable',
      (r.reviewFlags || []).join('; '),
      batch.cutoffDate,
      batch.ruleIdentifier,
      batch.policyId,
    ];

    if (!p) {
      const wbReason = (r.workbook?.reasons || []).join('; ');
      lines.push(
        [
          ...baseCols,
          '',
          'UNAVAILABLE',
          'No verified database match or invalid workbook row',
          '',
          '',
          '',
          '',
          'Unverified',
          '',
          '',
          '',
          wbReason || 'No verified database match',
          'workbook',
          ...tailCols,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
      continue;
    }

    for (const fwKey of ['UGC', 'AICTE']) {
      const fw = p.frameworks[fwKey];
      if (!fw.criteria?.length) {
        lines.push(
          [
            ...baseCols,
            fwKey,
            fw.scope,
            fw.explanation || '',
            '',
            fw.selectedRoute || '',
            fw.source || '',
            '',
            fwStatusLabel(fw.status),
            '',
            '',
            '',
            fw.explanation || '',
            'programme-map',
            ...tailCols,
          ]
            .map(escapeCsvCell)
            .join(',')
        );
        continue;
      }

      for (const c of fw.criteria) {
        lines.push(
          [
            ...baseCols,
            fwKey,
            fw.scope,
            fw.explanation || '',
            c.key,
            c.route || '',
            c.source || '',
            c.required ? 'Yes' : 'Preferred',
            c.pass === true ? 'Pass' : c.pass === false ? 'Fail' : 'Review',
            c.actual ?? '',
            c.needed ?? '',
            c.shortfall ?? '',
            c.explanation || '',
            c.evidenceOrigin || '',
            ...tailCols,
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      }
    }
  }

  return lines.join('\r\n');
}

function isValidCutoff(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export default function Scrutiny() {
  const [file, setFile] = useState(null);
  const [cutoffDate, setCutoffDate] = useState('');
  const [fileInputKey, setFileInputKey] = useState(0);
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState('');
  const [batch, setBatch] = useState(null);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [selectedRowNo, setSelectedRowNo] = useState(null);

  const detailHeadingRef = useRef(null);
  const lastTriggerElRef = useRef(null);

  // Clear in-memory batch cleanly if unmounted
  useEffect(() => {
    return () => {
      setBatch(null);
    };
  }, []);

  const canStart = Boolean(file) && isValidCutoff(cutoffDate) && !running;

  const handleFileChange = (e) => {
    const picked = e.target.files?.[0] || null;
    setFile(picked);
    setErr('');
    // Clear stale results immediately when file changes (file selection alone never uploads)
    setBatch(null);
    setSelectedRowNo(null);
    setFilters(EMPTY_FILTERS);
    setPage(1);
  };

  const handleReset = () => {
    setFile(null);
    setCutoffDate('');
    setFileInputKey((k) => k + 1);
    setErr('');
    setBatch(null);
    setFilters(EMPTY_FILTERS);
    setPage(1);
    setSelectedRowNo(null);
  };

  const handleStart = async (e) => {
    e.preventDefault();
    if (!canStart) return;
    setRunning(true);
    setErr('');
    setSelectedRowNo(null);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('cutoffDate', cutoffDate);
      const res = await api('/admin/scrutiny/preview', { method: 'POST', form });
      setBatch(res);
      setFilters(EMPTY_FILTERS);
      setPage(1);
    } catch (x) {
      setErr(x?.message || 'Scrutiny failed. Check the workbook and try again.');
      setBatch(null);
    } finally {
      setRunning(false);
    }
  };

  const rows = batch?.rows || [];

  const filterOptions = useMemo(() => {
    const schools = [...new Set(rows.map((r) => r.school).filter(Boolean))].sort();
    const departments = [...new Set(rows.map((r) => r.department).filter(Boolean))].sort();
    const posts = [...new Set(rows.map((r) => r.post).filter(Boolean))].sort();
    return { schools, departments, posts };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    return rows.filter((r) => {
      if (q) {
        const hay = `${r.appNo || ''} ${r.name || ''} ${r.department || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filters.school && r.school !== filters.school) return false;
      if (filters.department && r.department !== filters.department) return false;
      if (filters.post && r.post !== filters.post) return false;
      if (filters.category) {
        if (filters.category === 'UNAVAILABLE') {
          if (r.preview !== null) return false;
        } else if (r.preview?.failureCategory !== filters.category) {
          return false;
        }
      }
      if (filters.ugcStatus) {
        const u = r.preview?.frameworks?.UGC?.status || 'UNVERIFIED';
        if (u !== filters.ugcStatus) return false;
      }
      if (filters.aicteStatus) {
        const a = r.preview?.frameworks?.AICTE?.status || 'UNVERIFIED';
        if (a !== filters.aicteStatus) return false;
      }
      if (filters.previewStatus) {
        const s = r.preview?.status || 'UNAVAILABLE';
        if (s !== filters.previewStatus) return false;
      }
      if (filters.diffOnly && !r.comparison?.hasDiscrepancy) return false;
      if (filters.reviewOnly && !(r.reviewFlags?.length > 0 || r.preview?.status === 'Manual Review')) {
        return false;
      }
      return true;
    });
  }, [rows, filters]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filteredRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const selectedRow = useMemo(
    () => (selectedRowNo === null ? null : rows.find((r) => r.rowNumber === selectedRowNo) || null),
    [rows, selectedRowNo]
  );

  const openRowDetail = (rowNumber, triggerEl = null) => {
    lastTriggerElRef.current = triggerEl;
    setSelectedRowNo(rowNumber);
    setTimeout(() => {
      detailHeadingRef.current?.focus();
    }, 30);
  };

  const closeRowDetail = () => {
    const el = lastTriggerElRef.current;
    setSelectedRowNo(null);
    if (el && el.isConnected && el.offsetParent !== null) {
      setTimeout(() => {
        el.focus();
      }, 30);
    }
  };

  const updateFilter = (patch) => {
    setFilters((prev) => ({ ...prev, ...patch }));
    setPage(1);
  };

  const handleExportCsv = () => {
    if (!batch || !filteredRows.length) return;
    const csv = buildScrutinyCsv(filteredRows, batch);
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `scrutiny-preview-${batch.cutoffDate}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const warningRows = rows.filter((r) => r.importWarnings?.length > 0);
  const s = batch?.summary;

  return (
    <div>
      <div className="page-header scrutiny-no-print" style={{ alignItems: 'center' }}>
        <div>
          <h1 className="page-title">Application scrutiny</h1>
          <p className="page-subtitle">
            {batch
              ? `Preview by framework · ${s.rows} ${s.rows === 1 ? 'application' : 'applications'} · Cutoff ${batch.cutoffDate}`
              : 'Upload a Master Excel export to preview UGC and AICTE requirements separately.'}
          </p>
        </div>
        {batch && (
          <button
            type="button"
            className="btn"
            disabled={!filteredRows.length}
            onClick={handleExportCsv}
          >
            <IconDownload size={16} />
            <span>Export filtered CSV</span>
          </button>
        )}
      </div>

      {/* Mandatory batch-level instruction note */}
      <div className="alert alert--info scrutiny-no-print" style={{ marginBottom: 16 }}>
        <span>
          <strong>Advisory preview only.</strong> Research scores are excluded from scrutiny by
          faculty instruction (23 December 2026). Publication counts, experience, and doctoral
          supervision checks remain mandatory where specified. No application records are modified.
        </span>
      </div>

      {/* Upload & Cutoff Form */}
      <section className="surface-card scrutiny-no-print" aria-label="Upload workbook for scrutiny">
        <form onSubmit={handleStart}>
          <div className="scrutiny-upload-grid">
            <div className="field">
              <label className="field__label" htmlFor="scrutiny-file">
                Master Excel workbook (.xlsx) <span className="field__req">*</span>
              </label>
              <input
                key={fileInputKey}
                id="scrutiny-file"
                type="file"
                accept=".xlsx"
                className="scrutiny-file-input"
                onChange={handleFileChange}
              />
              <span className="field__hint">
                Limits: 10 MiB compressed · 80 MiB expanded · 5,000 rows · 200 columns · Values only
                (no macros/formulas).
              </span>
            </div>

            <div className="field">
              <label className="field__label" htmlFor="scrutiny-cutoff">
                Preview cutoff date <span className="field__req">*</span>
              </label>
              <input
                id="scrutiny-cutoff"
                type="date"
                className="input"
                required
                value={cutoffDate}
                onChange={(e) => setCutoffDate(e.target.value)}
              />
              <span className="field__hint">Applied consistently across the entire batch.</span>
            </div>

            <div className="flex-row" style={{ gap: 8, paddingBottom: 22 }}>
              <button type="submit" className="btn" disabled={!canStart}>
                {running ? 'Running scrutiny…' : 'Start scrutiny'}
              </button>
              <button type="button" className="btn btn--ghost" disabled={running} onClick={handleReset}>
                Reset
              </button>
            </div>
          </div>
        </form>

        {err && (
          <div className="alert alert--error" role="alert" style={{ marginTop: 14, marginBottom: 0 }}>
            <IconAlert size={18} />
            <div style={{ flex: 1 }}>{err}</div>
            {file && isValidCutoff(cutoffDate) && (
              <button type="button" className="btn btn--ghost btn--sm" onClick={handleStart}>
                <IconRefresh size={14} />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}
      </section>

      {running && (
        <div className="surface-card scrutiny-no-print">
          <LoadingState message="Validating workbook and evaluating UGC & AICTE requirements…" />
        </div>
      )}

      {/* Results */}
      {batch && !running && (
        <>
          <div className="scrutiny-no-print">
            {/* Separate recorded totals from framework failures */}
            <div className="scrutiny-recorded-strip" aria-label="Recorded workbook totals">
              <strong>Recorded totals:</strong>
              <span>Rows: {s.rows}</span>
              <span>Eligible: {s.recorded.Eligible}</span>
              <span>Not Eligible: {s.recorded['Not Eligible']}</span>
              <span>Review: {s.recorded.Review}</span>
              {s.recorded.Unknown > 0 && <span>Unknown: {s.recorded.Unknown}</span>}
              <span>·</span>
              <span>Matched: {s.matched}</span>
              <span>Evaluated: {s.evaluated}</span>
              <span>Differences: {s.discrepancies}</span>
              <span>Needs review: {s.needsReview}</span>
              {s.unavailable > 0 && (
                <button
                  type="button"
                  className={`status-badge status-badge--${filters.category === 'UNAVAILABLE' ? 'error' : 'neutral'}`}
                  style={{ cursor: 'pointer' }}
                  onClick={() =>
                    updateFilter({
                      category: filters.category === 'UNAVAILABLE' ? '' : 'UNAVAILABLE',
                    })
                  }
                >
                  Unavailable: {s.unavailable}
                </button>
              )}
            </div>

            {/* Batch & row warnings */}
            {(batch.warnings?.length > 0 || warningRows.length > 0) && (
              <div className="alert alert--warning" style={{ marginBottom: 14 }}>
                <IconAlert size={18} />
                <div>
                  {batch.warnings?.map((w, i) => (
                    <div key={i}>{w.message}</div>
                  ))}
                  {warningRows.length > 0 && (
                    <div style={{ marginTop: batch.warnings?.length ? 6 : 0 }}>
                      <strong>Rows with import warnings ({warningRows.length}):</strong>{' '}
                      {warningRows.slice(0, 10).map((r, i) => (
                        <React.Fragment key={r.rowNumber}>
                          {i > 0 && ', '}
                          <button
                            type="button"
                            className="admin-disclosure-btn"
                            style={{ padding: 0, fontSize: 13 }}
                            onClick={() => openRowDetail(r.rowNumber)}
                          >
                            Row {r.rowNumber}
                            {r.appNo ? ` (${r.appNo})` : ''}
                          </button>
                        </React.Fragment>
                      ))}
                      {warningRows.length > 10 && ` and ${warningRows.length - 10} more`}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Failures by framework (5 clickable cards) */}
            <h2 className="sub-label" style={{ marginTop: 4, marginBottom: 8 }}>
              Failures by framework
            </h2>
            <div className="scrutiny-cat-grid" aria-label="Filter by failure category">
              {CATEGORIES.map((cat) => {
                const active = filters.category === cat.key;
                const countVal = s.failureCategories?.[cat.key] ?? 0;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    className={`scrutiny-cat-btn${active ? ' scrutiny-cat-btn--active' : ''}`}
                    aria-pressed={active}
                    onClick={() => updateFilter({ category: active ? '' : cat.key })}
                  >
                    <div className="scrutiny-cat-btn__val">{countVal}</div>
                    <span className="scrutiny-cat-btn__label">{cat.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Integrated filter & results card */}
            <div className="surface-card surface-card--flush" style={{ marginBottom: 16 }}>
              <div className="scrutiny-filter-bar">
                <div className="field">
                  <label className="field__label" htmlFor="sc-q">
                    Search
                  </label>
                  <input
                    id="sc-q"
                    className="input"
                    style={{ minHeight: 38 }}
                    placeholder="App no. or name"
                    value={filters.q}
                    onChange={(e) => updateFilter({ q: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="sc-dept">
                    Programme / Dept.
                  </label>
                  <select
                    id="sc-dept"
                    className="select"
                    style={{ minHeight: 38 }}
                    value={filters.department}
                    onChange={(e) => updateFilter({ department: e.target.value })}
                  >
                    <option value="">All programmes</option>
                    {filterOptions.departments.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="sc-post">
                    Post
                  </label>
                  <select
                    id="sc-post"
                    className="select"
                    style={{ minHeight: 38 }}
                    value={filters.post}
                    onChange={(e) => updateFilter({ post: e.target.value })}
                  >
                    <option value="">All posts</option>
                    {filterOptions.posts.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="sc-cat">
                    Failure category
                  </label>
                  <select
                    id="sc-cat"
                    className="select"
                    style={{ minHeight: 38 }}
                    value={filters.category}
                    onChange={(e) => updateFilter({ category: e.target.value })}
                  >
                    <option value="">All categories</option>
                    {CATEGORIES.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                    {s.unavailable > 0 && <option value="UNAVAILABLE">Unavailable</option>}
                  </select>
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="sc-ugc">
                    UGC status
                  </label>
                  <select
                    id="sc-ugc"
                    className="select"
                    style={{ minHeight: 38 }}
                    value={filters.ugcStatus}
                    onChange={(e) => updateFilter({ ugcStatus: e.target.value })}
                  >
                    <option value="">Any UGC status</option>
                    <option value="ELIGIBLE">Eligible</option>
                    <option value="NOT_ELIGIBLE">Not eligible</option>
                    <option value="REVIEW">Manual review</option>
                    <option value="NOT_APPLICABLE">Not applicable</option>
                    <option value="UNVERIFIED">Unverified</option>
                  </select>
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="sc-aicte">
                    AICTE status
                  </label>
                  <select
                    id="sc-aicte"
                    className="select"
                    style={{ minHeight: 38 }}
                    value={filters.aicteStatus}
                    onChange={(e) => updateFilter({ aicteStatus: e.target.value })}
                  >
                    <option value="">Any AICTE status</option>
                    <option value="ELIGIBLE">Eligible</option>
                    <option value="NOT_ELIGIBLE">Not eligible</option>
                    <option value="REVIEW">Manual review</option>
                    <option value="NOT_APPLICABLE">Not applicable</option>
                    <option value="UNVERIFIED">Unverified</option>
                  </select>
                </div>
              </div>

              <div className="scrutiny-filter-bar-2">
                <label className="flex-row" style={{ gap: 6 }}>
                  <span className="muted">School:</span>
                  <select
                    aria-label="Filter by school"
                    className="select"
                    style={{ minHeight: 34, width: 'auto', minWidth: 110, fontSize: 13 }}
                    value={filters.school}
                    onChange={(e) => updateFilter({ school: e.target.value })}
                  >
                    <option value="">All</option>
                    {filterOptions.schools.map((sc) => (
                      <option key={sc} value={sc}>
                        {sc}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex-row" style={{ gap: 6 }}>
                  <span className="muted">Overall:</span>
                  <select
                    aria-label="Filter by advisory overall status"
                    className="select"
                    style={{ minHeight: 34, width: 'auto', minWidth: 130, fontSize: 13 }}
                    value={filters.previewStatus}
                    onChange={(e) => updateFilter({ previewStatus: e.target.value })}
                  >
                    <option value="">Any</option>
                    <option value="Eligible">Eligible</option>
                    <option value="Not Eligible">Not Eligible</option>
                    <option value="Manual Review">Manual Review</option>
                    <option value="UNAVAILABLE">Unavailable</option>
                  </select>
                </label>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={filters.diffOnly}
                    onChange={(e) => updateFilter({ diffOnly: e.target.checked })}
                  />
                  <span>Differences only ({s.discrepancies})</span>
                </label>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={filters.reviewOnly}
                    onChange={(e) => updateFilter({ reviewOnly: e.target.checked })}
                  />
                  <span>Needs review only ({s.needsReview})</span>
                </label>

                <span className="spacer" />

                <strong style={{ fontSize: 13 }}>
                  Showing {filteredRows.length} of {s.rows}
                </strong>

                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => {
                    setFilters(EMPTY_FILTERS);
                    setPage(1);
                  }}
                >
                  Clear all
                </button>
              </div>

              {pageRows.length === 0 ? (
                <EmptyState
                  icon={<IconFile size={22} />}
                  title="No applications match these filters"
                  description="Clear or adjust the category, status, or search filters to view results."
                />
              ) : (
                <>
                  {/* Desktop table */}
                  <div className="scrutiny-table-wrap">
                    <table className="data-table scrutiny-table">
                      <thead>
                        <tr>
                          <th>Application</th>
                          <th>UGC</th>
                          <th>AICTE</th>
                          <th>Failure category</th>
                          <th><span className="sr-only">Actions</span></th>
                        </tr>
                      </thead>
                      <tbody>
                        {pageRows.map((r) => {
                          const p = r.preview;
                          const isSelected = selectedRowNo === r.rowNumber;
                          return (
                            <tr
                              key={`${r.rowNumber}-${r.appNo}`}
                              className={isSelected ? 'scrutiny-row--selected' : undefined}
                            >
                              <td>
                                <strong style={{ color: 'var(--primary)' }}>
                                  {r.appNo || `Row ${r.rowNumber}`}
                                </strong>
                                {r.name && (
                                  <div style={{ fontSize: 13, fontWeight: 500 }}>{r.name}</div>
                                )}
                                <div className="muted" style={{ fontSize: 12 }}>
                                  {r.department || '—'} · {r.post || '—'}
                                </div>
                              </td>
                              <td>
                                <FwBadge status={p?.frameworks?.UGC?.status || 'UNVERIFIED'} />
                              </td>
                              <td>
                                <FwBadge status={p?.frameworks?.AICTE?.status || 'UNVERIFIED'} />
                              </td>
                              <td>
                                <div style={{ fontWeight: 500 }}>
                                  {p ? p.categoryLabel : 'Unavailable'}
                                </div>
                                {p && (
                                  <div className="muted" style={{ fontSize: 12 }}>
                                    Advisory: {p.status}
                                    {r.comparison?.hasDiscrepancy ? ' · Difference' : ''}
                                  </div>
                                )}
                                {!p && (
                                  <div className="muted" style={{ fontSize: 12 }}>
                                    {r.match === 'unmatched' ? 'No DB match' : r.match}
                                  </div>
                                )}
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <button
                                  type="button"
                                  className="admin-disclosure-btn"
                                  onClick={(e) => openRowDetail(r.rowNumber, e.currentTarget)}
                                >
                                  <span>View reasons</span>
                                  <span aria-hidden="true">&#8250;</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile / narrow screen cards */}
                  <div className="scrutiny-cards">
                    {pageRows.map((r) => {
                      const p = r.preview;
                      const isSelected = selectedRowNo === r.rowNumber;
                      return (
                        <article
                          key={`${r.rowNumber}-${r.appNo}`}
                          className={`scrutiny-card${isSelected ? ' scrutiny-card--selected' : ''}`}
                        >
                          <div className="flex-row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                            <strong style={{ color: 'var(--primary)' }}>
                              {r.appNo || `Row ${r.rowNumber}`}
                            </strong>
                            <span className="muted text-sm">{p ? p.categoryLabel : 'Unavailable'}</span>
                          </div>
                          {r.name && <div style={{ fontWeight: 600, marginBottom: 2 }}>{r.name}</div>}
                          <div className="muted text-sm" style={{ marginBottom: 10 }}>
                            {r.department || '—'} · {r.post || '—'}
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
                            <div className="flex-row" style={{ justifyContent: 'space-between' }}>
                              <span className="text-sm"><strong>UGC:</strong></span>
                              <FwBadge status={p?.frameworks?.UGC?.status || 'UNVERIFIED'} />
                            </div>
                            <div className="flex-row" style={{ justifyContent: 'space-between' }}>
                              <span className="text-sm"><strong>AICTE:</strong></span>
                              <FwBadge status={p?.frameworks?.AICTE?.status || 'UNVERIFIED'} />
                            </div>
                          </div>
                          <button
                            type="button"
                            className="admin-disclosure-btn"
                            onClick={(e) => openRowDetail(r.rowNumber, e.currentTarget)}
                          >
                            <span>View reasons</span>
                            <span aria-hidden="true">&#8250;</span>
                          </button>
                        </article>
                      );
                    })}
                  </div>
                </>
              )}

              <div className="scrutiny-summary-note flex-row" style={{ justifyContent: 'space-between' }}>
                <span>
                  Outside scope = Not applicable. &ldquo;Both&rdquo; means failure under both
                  frameworks. Pending reviews are excluded from the three confirmed failure
                  categories.
                </span>
                {totalPages > 1 && (
                  <div className="flex-row" style={{ gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <IconArrowLeft size={14} />
                      <span>Prev</span>
                    </button>
                    <span className="muted text-sm">
                      Page {safePage} of {totalPages}
                    </span>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      disabled={safePage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    >
                      <span>Next</span>
                      <IconArrowRight size={14} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {selectedRow && (
            <ScrutinyDetail
              row={selectedRow}
              batchMeta={{
                cutoffDate: batch.cutoffDate,
                ruleIdentifier: batch.ruleIdentifier,
                policyId: batch.policyId,
              }}
              onClose={closeRowDetail}
              headingRef={detailHeadingRef}
            />
          )}

          <p className="muted text-sm scrutiny-no-print" style={{ marginTop: 12 }}>
            Advisory preview only. Research scores are excluded. Rule set: {batch.ruleIdentifier}.
          </p>
        </>
      )}
    </div>
  );
}
