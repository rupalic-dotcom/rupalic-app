import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { EMPTY_SCRUTINY_FILTERS, useScrutinyBatch } from './AdminWorkspace.jsx';
import { FwBadge, fwStatusLabel } from './ScrutinyDetail.jsx';
import { EmptyState, LoadingState } from '../components/ui.jsx';
import {
  IconAlert,
  IconArrowLeft,
  IconArrowRight,
  IconChevronDown,
  IconDownload,
  IconFile,
  IconRefresh,
  IconUpload,
} from '../components/Icons.jsx';

const PAGE_SIZE = 25;

const CATEGORIES = [
  { key: '', label: 'All' },
  { key: 'NO_FAILURE', label: 'No failure' },
  { key: 'UGC_ONLY', label: 'UGC only' },
  { key: 'AICTE_ONLY', label: 'AICTE only' },
  { key: 'PENDING_REVIEW', label: 'Pending review' },
  { key: 'BOTH', label: 'Both' },
];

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
            c.missingProof
              ? `${c.explanation || ''} [Verify / Ask for: ${c.missingProof}]`.trim()
              : c.explanation || '',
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

function rowReasonsPath(r, cutoffDate) {
  if (r.match === 'matched' && r.appDetailId) {
    return `/admin/scrutiny/applications/${r.appDetailId}?cutoffDate=${encodeURIComponent(cutoffDate)}`;
  }
  return `/admin/scrutiny/row/${r.rowNumber}`;
}

export default function Scrutiny() {
  const {
    batch,
    setBatch,
    fileName,
    setFileName,
    cutoffDate,
    setCutoffDate,
    filters,
    setFilters,
    page,
    setPage,
    resetBatch,
  } = useScrutinyBatch();

  const [file, setFile] = useState(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [showUploadForm, setShowUploadForm] = useState(!batch);
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState('');

  const canStart = Boolean(file) && isValidCutoff(cutoffDate) && !running;

  const handleFileChange = (e) => {
    const picked = e.target.files?.[0] || null;
    setFile(picked);
    setErr('');
  };

  const handleReset = () => {
    setFile(null);
    setFileInputKey((k) => k + 1);
    setErr('');
    resetBatch();
    setShowUploadForm(true);
    setShowMoreFilters(false);
  };

  const handleStart = async (e) => {
    e.preventDefault();
    if (!canStart) return;
    setRunning(true);
    setErr('');
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('cutoffDate', cutoffDate);
      const res = await api('/admin/scrutiny/preview', { method: 'POST', form });
      setBatch(res);
      setFileName(file.name);
      setFilters(EMPTY_SCRUTINY_FILTERS);
      setPage(1);
      setShowUploadForm(false);
      setShowMoreFilters(false);
    } catch (x) {
      setErr(x?.message || 'Scrutiny failed. Check the workbook and try again.');
    } finally {
      setRunning(false);
    }
  };

  const rows = batch?.rows || [];
  const s = batch?.summary;

  const filterOptions = useMemo(() => {
    const schools = [...new Set(rows.map((r) => r.school).filter(Boolean))].sort();
    const departments = [...new Set(rows.map((r) => r.department).filter(Boolean))].sort();
    const posts = [...new Set(rows.map((r) => r.post).filter(Boolean))].sort();
    return { schools, departments, posts };
  }, [rows]);

  const activeAdvancedCount = useMemo(() => {
    let n = 0;
    if (filters.school) n += 1;
    if (filters.department) n += 1;
    if (filters.ugcStatus) n += 1;
    if (filters.aicteStatus) n += 1;
    if (filters.previewStatus) n += 1;
    if (filters.diffOnly) n += 1;
    if (filters.reviewOnly) n += 1;
    return n;
  }, [filters]);

  const hasAnyFilter = Boolean(filters.q || filters.post || filters.category || activeAdvancedCount > 0);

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
        const st = r.preview?.status || 'UNAVAILABLE';
        if (st !== filters.previewStatus) return false;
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
  const tabs = s
    ? [
        ...CATEGORIES,
        ...(s.unavailable > 0 ? [{ key: 'UNAVAILABLE', label: 'Unavailable' }] : []),
      ]
    : [];

  return (
    <div>
      <header className="page-header" style={{ alignItems: 'center', marginBottom: 16 }}>
        <div>
          <h1 className="page-title">Application scrutiny</h1>
          <p className="page-subtitle">
            Advisory UGC &amp; AICTE preview · Research scores excluded · Read-only
          </p>
        </div>
        {batch && (
          <div className="flex-row" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => setShowUploadForm((v) => !v)}
            >
              <IconUpload size={14} />
              <span>{showUploadForm ? 'Hide upload' : 'Change file'}</span>
            </button>
            <button
              type="button"
              className="btn btn--sm"
              disabled={!filteredRows.length}
              onClick={handleExportCsv}
            >
              <IconDownload size={14} />
              <span>Export CSV</span>
            </button>
          </div>
        )}
      </header>

      {/* Compact loaded-file strip when results are shown */}
      {batch && !showUploadForm && (
        <div className="scrutiny-batch-bar">
          <div className="scrutiny-batch-bar__info">
            <strong>{fileName || 'Uploaded workbook'}</strong>
            <span className="muted">·</span>
            <span>Cutoff <strong>{batch.cutoffDate}</strong></span>
            <span className="muted">·</span>
            <span>{s.rows} {s.rows === 1 ? 'row' : 'rows'}</span>
          </div>
          <span className="muted text-sm">
            Workbook: {s.recorded.Eligible} Eligible · {s.recorded['Not Eligible']} Not Eligible · {s.recorded.Review} Review
            {s.discrepancies > 0 ? ` · ${s.discrepancies} differences` : ''}
          </span>
        </div>
      )}

      {/* Upload Form (shown initially or when clicking "Change file") */}
      {showUploadForm && (
        <section className="surface-card" aria-label="Upload workbook for scrutiny" style={{ marginBottom: 18 }}>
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
                <span className="field__hint">Values only, no macros or formulas (max 10 MiB / 5,000 rows).</span>
              </div>

              <div className="field">
                <label className="field__label" htmlFor="scrutiny-cutoff">
                  Cutoff date <span className="field__req">*</span>
                </label>
                <input
                  id="scrutiny-cutoff"
                  type="date"
                  className="input"
                  required
                  value={cutoffDate}
                  onChange={(e) => setCutoffDate(e.target.value)}
                />
                <span className="field__hint">Applied uniformly to all rows.</span>
              </div>

              <div className="flex-row" style={{ gap: 8, paddingBottom: 22 }}>
                <button type="submit" className="btn" disabled={!canStart}>
                  {running ? 'Running…' : 'Start scrutiny'}
                </button>
                {batch && (
                  <button type="button" className="btn btn--ghost" disabled={running} onClick={handleReset}>
                    Clear
                  </button>
                )}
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
      )}

      {running && (
        <div className="surface-card">
          <LoadingState message="Validating workbook and evaluating UGC & AICTE requirements…" />
        </div>
      )}

      {/* Clean Results Area */}
      {batch && !running && (
        <>
          {(batch.warnings?.length > 0 || warningRows.length > 0) && (
            <div className="alert alert--warning" style={{ marginBottom: 14 }}>
              <IconAlert size={17} />
              <div style={{ fontSize: 13.5 }}>
                {batch.warnings?.map((w, i) => (
                  <div key={i}>{w.message}</div>
                ))}
                {warningRows.length > 0 && (
                  <div>
                    <strong>{warningRows.length} rows with import warnings:</strong>{' '}
                    {warningRows.slice(0, 6).map((r, i) => (
                      <React.Fragment key={r.rowNumber}>
                        {i > 0 && ', '}
                        <Link
                          className="scrutiny-inline-link"
                          to={rowReasonsPath(r, batch.cutoffDate)}
                        >
                          Row {r.rowNumber}
                        </Link>
                      </React.Fragment>
                    ))}
                    {warningRows.length > 6 && ` and ${warningRows.length - 6} more`}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Clean single-row category tabs */}
          <div className="scrutiny-tabs" role="tablist" aria-label="Filter by outcome category">
            {tabs.map((tab) => {
              const active = filters.category === tab.key;
              const count =
                tab.key === ''
                  ? s.rows
                  : tab.key === 'UNAVAILABLE'
                    ? s.unavailable
                    : (s.failureCategories?.[tab.key] ?? 0);
              return (
                <button
                  key={tab.key || 'ALL'}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`scrutiny-tab${active ? ' is-active' : ''}`}
                  onClick={() => updateFilter({ category: tab.key })}
                >
                  <span>{tab.label}</span>
                  <span className="scrutiny-tab__count">{count}</span>
                </button>
              );
            })}
          </div>

          <section className="surface-card surface-card--flush">
            {/* Single compact toolbar */}
            <div className="scrutiny-toolbar">
              <input
                aria-label="Search applications"
                className="input scrutiny-toolbar__search"
                placeholder="Search app no., name, or department…"
                value={filters.q}
                onChange={(e) => updateFilter({ q: e.target.value })}
              />

              <select
                aria-label="Filter by post"
                className="select scrutiny-toolbar__post"
                value={filters.post}
                onChange={(e) => updateFilter({ post: e.target.value })}
              >
                <option value="">All posts</option>
                {filterOptions.posts.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>

              <button
                type="button"
                className={`btn btn--secondary btn--sm scrutiny-toolbar__filter-btn${showMoreFilters || activeAdvancedCount > 0 ? ' is-active' : ''}`}
                aria-expanded={showMoreFilters}
                onClick={() => setShowMoreFilters((v) => !v)}
              >
                <span>Filters{activeAdvancedCount > 0 ? ` (${activeAdvancedCount})` : ''}</span>
                <IconChevronDown
                  size={15}
                  className={showMoreFilters ? 'scrutiny-chevron-open' : undefined}
                />
              </button>

              <span className="spacer" />

              <span className="muted text-sm" style={{ whiteSpace: 'nowrap' }}>
                {filteredRows.length} of {s.rows}
              </span>

              {hasAnyFilter && (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => {
                    setFilters(EMPTY_SCRUTINY_FILTERS);
                    setPage(1);
                  }}
                >
                  Clear
                </button>
              )}
            </div>

            {/* Collapsible advanced filters drawer */}
            {showMoreFilters && (
              <div className="scrutiny-advanced-filters">
                <div className="field">
                  <label className="field__label" htmlFor="sc-school">School</label>
                  <select
                    id="sc-school"
                    className="select"
                    value={filters.school}
                    onChange={(e) => updateFilter({ school: e.target.value })}
                  >
                    <option value="">All schools</option>
                    {filterOptions.schools.map((sc) => (
                      <option key={sc} value={sc}>{sc}</option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label className="field__label" htmlFor="sc-dept">Programme / Dept.</label>
                  <select
                    id="sc-dept"
                    className="select"
                    value={filters.department}
                    onChange={(e) => updateFilter({ department: e.target.value })}
                  >
                    <option value="">All programmes</option>
                    {filterOptions.departments.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label className="field__label" htmlFor="sc-ugc">UGC status</label>
                  <select
                    id="sc-ugc"
                    className="select"
                    value={filters.ugcStatus}
                    onChange={(e) => updateFilter({ ugcStatus: e.target.value })}
                  >
                    <option value="">Any</option>
                    <option value="ELIGIBLE">Eligible</option>
                    <option value="NOT_ELIGIBLE">Not eligible</option>
                    <option value="REVIEW">Manual review</option>
                    <option value="NOT_APPLICABLE">Not applicable</option>
                    <option value="UNVERIFIED">Unverified</option>
                  </select>
                </div>

                <div className="field">
                  <label className="field__label" htmlFor="sc-aicte">AICTE status</label>
                  <select
                    id="sc-aicte"
                    className="select"
                    value={filters.aicteStatus}
                    onChange={(e) => updateFilter({ aicteStatus: e.target.value })}
                  >
                    <option value="">Any</option>
                    <option value="ELIGIBLE">Eligible</option>
                    <option value="NOT_ELIGIBLE">Not eligible</option>
                    <option value="REVIEW">Manual review</option>
                    <option value="NOT_APPLICABLE">Not applicable</option>
                    <option value="UNVERIFIED">Unverified</option>
                  </select>
                </div>

                <div className="field">
                  <label className="field__label" htmlFor="sc-overall">Advisory overall</label>
                  <select
                    id="sc-overall"
                    className="select"
                    value={filters.previewStatus}
                    onChange={(e) => updateFilter({ previewStatus: e.target.value })}
                  >
                    <option value="">Any</option>
                    <option value="Eligible">Eligible</option>
                    <option value="Not Eligible">Not Eligible</option>
                    <option value="Manual Review">Manual Review</option>
                    <option value="UNAVAILABLE">Unavailable</option>
                  </select>
                </div>

                <div className="scrutiny-advanced-checks">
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
                    <span>Needs review ({s.needsReview})</span>
                  </label>
                </div>
              </div>
            )}

            {pageRows.length === 0 ? (
              <EmptyState
                icon={<IconFile size={22} />}
                title="No applications match these filters"
                description="Clear or adjust the category, search, or filters to see matching records."
              />
            ) : (
              <>
                {/* Desktop table — spacious 4 columns */}
                <div className="scrutiny-table-wrap">
                  <table className="data-table scrutiny-table-clean">
                    <thead>
                      <tr>
                        <th>Candidate</th>
                        <th>Frameworks</th>
                        <th>Outcome</th>
                        <th><span className="sr-only">Action</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {pageRows.map((r) => {
                        const p = r.preview;
                        const detailTo = rowReasonsPath(r, batch.cutoffDate);
                        const statusChanged = r.comparison?.statusVsStored === 'changed';
                        return (
                          <tr key={`${r.rowNumber}-${r.appNo}`}>
                            <td>
                              <Link className="scrutiny-cand-link" to={detailTo}>
                                {r.name || r.appNo || `Row ${r.rowNumber}`}
                              </Link>
                              <div className="muted text-sm">
                                {r.appNo || `Row ${r.rowNumber}`} · {r.department || '—'} · {r.post || '—'}
                              </div>
                            </td>
                            <td>
                              <div className="scrutiny-fw-pills">
                                <span className="scrutiny-fw-pair">
                                  <span className="scrutiny-fw-pair__k">UGC</span>
                                  <FwBadge status={p?.frameworks?.UGC?.status || 'UNVERIFIED'} />
                                </span>
                                <span className="scrutiny-fw-pair">
                                  <span className="scrutiny-fw-pair__k">AICTE</span>
                                  <FwBadge status={p?.frameworks?.AICTE?.status || 'UNVERIFIED'} />
                                </span>
                              </div>
                            </td>
                            <td>
                              <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                                {p ? p.categoryLabel : 'Unavailable'}
                              </div>
                              <div className="muted text-sm">
                                {p
                                  ? statusChanged
                                    ? `${p.status} · was ${r.stored?.status}`
                                    : p.status
                                  : r.match === 'unmatched'
                                    ? 'No DB match'
                                    : r.match}
                              </div>
                            </td>
                            <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                              <Link className="btn btn--ghost btn--sm scrutiny-view-btn" to={detailTo}>
                                <span>View reasons</span>
                                <IconArrowRight size={14} />
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile cards */}
                <div className="scrutiny-cards">
                  {pageRows.map((r) => {
                    const p = r.preview;
                    const detailTo = rowReasonsPath(r, batch.cutoffDate);
                    return (
                      <article key={`${r.rowNumber}-${r.appNo}`} className="scrutiny-card">
                        <div className="flex-row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                          <strong style={{ color: 'var(--primary)', fontSize: 13 }}>
                            {r.appNo || `Row ${r.rowNumber}`}
                          </strong>
                          <span className="text-sm" style={{ fontWeight: 600 }}>
                            {p ? p.categoryLabel : 'Unavailable'}
                          </span>
                        </div>
                        {r.name && <div style={{ fontWeight: 600, marginBottom: 2 }}>{r.name}</div>}
                        <div className="muted text-sm" style={{ marginBottom: 10 }}>
                          {r.department || '—'} · {r.post || '—'}
                        </div>
                        <div className="scrutiny-fw-pills" style={{ marginBottom: 10 }}>
                          <span className="scrutiny-fw-pair">
                            <span className="scrutiny-fw-pair__k">UGC</span>
                            <FwBadge status={p?.frameworks?.UGC?.status || 'UNVERIFIED'} />
                          </span>
                          <span className="scrutiny-fw-pair">
                            <span className="scrutiny-fw-pair__k">AICTE</span>
                            <FwBadge status={p?.frameworks?.AICTE?.status || 'UNVERIFIED'} />
                          </span>
                        </div>
                        <Link className="btn btn--secondary btn--sm" to={detailTo}>
                          <span>View reasons</span>
                          <IconArrowRight size={14} />
                        </Link>
                      </article>
                    );
                  })}
                </div>
              </>
            )}

            <div className="scrutiny-summary-note flex-row" style={{ justifyContent: 'space-between' }}>
              <span>N/A = outside scope. Rule set: {batch.ruleIdentifier}</span>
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
          </section>
        </>
      )}
    </div>
  );
}
