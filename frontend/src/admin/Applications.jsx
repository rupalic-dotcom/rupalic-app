import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, openAdminFile } from '../api.js';
import { Badge, ScopeFilters, useCatalog } from './shared.jsx';
import { EmptyState, LoadingState } from '../components/ui.jsx';
import {
  IconAlert,
  IconArrowLeft,
  IconArrowRight,
  IconDownload,
  IconFile,
  IconRefresh,
} from '../components/Icons.jsx';

const EMPTY = {
  school: '',
  department: '',
  post: '',
  elig: '',
  q: '',
  minPubs: '',
  minExp: '',
  minHIndex: '',
  phd: '',
  patents: '',
  netSet: '',
};
const ADVANCED_KEYS = ['minExp', 'minPubs', 'minHIndex', 'phd', 'netSet', 'patents'];
const POST_LIST = ['Assistant Professor', 'Associate Professor', 'Professor'];

const clean = (f) => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ''));

function fmtMetric(val, suffix = '') {
  if (val === undefined || val === null || val === '') return 'Unavailable';
  const n = Number(val);
  if (!Number.isFinite(n)) return 'Unavailable';
  return suffix ? `${n} ${suffix}` : String(n);
}

function AdminApplications({ base }) {
  const cat = useCatalog();
  const [f, setF] = useState(EMPTY);
  const [page, setPage] = useState(1);
  const [res, setRes] = useState({ items: [], total: 0, page: 1, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [listErr, setListErr] = useState('');
  const [stats, setStats] = useState(null);
  const [statsErr, setStatsErr] = useState('');
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [expandedRows, setExpandedRows] = useState(() => new Set());
  const reqIdRef = useRef(0);

  const qs = new URLSearchParams({ ...clean(f), page: String(page), limit: '50' }).toString();

  const loadList = useCallback(() => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setListErr('');
    api('/admin/applications?' + qs)
      .then((data) => {
        if (id !== reqIdRef.current) return;
        setRes(data);
        setLoading(false);
      })
      .catch((e) => {
        if (id !== reqIdRef.current) return;
        setListErr(e?.message || 'Could not load applications.');
        setLoading(false);
      });
  }, [qs]);

  const loadStats = useCallback(() => {
    setStatsErr('');
    api('/admin/stats')
      .then((data) => setStats(data))
      .catch((e) => setStatsErr(e?.message || 'Could not load overall counts.'));
  }, []);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  useEffect(() => {
    const t = setTimeout(loadList, 180);
    return () => clearTimeout(t);
  }, [loadList]);

  const updateFilter = (patch) => {
    setF((prev) => ({ ...prev, ...patch }));
    setPage(1);
  };

  const handleScopeChange = (next) => {
    setF((prev) => {
      const merged = { ...prev, ...next };
      if (next.school !== prev.school) {
        const schoolObj = cat?.schools?.find((s) => s.id === next.school);
        const stillValid = schoolObj?.departments?.some((d) => d.name === next.department);
        if (!stillValid) merged.department = '';
      }
      return merged;
    });
    setPage(1);
  };

  const resetAll = () => {
    setF(EMPTY);
    setPage(1);
  };

  const toggleRow = (id) => {
    setExpandedRows((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const rows = res.items || [];
  const hasFilters = Object.values(f).some((v) => v !== '');
  const activeAdvancedCount = ADVANCED_KEYS.filter((k) => f[k] !== '').length;

  const count = (post, el) =>
    stats?.byPostElig
      ?.filter((x) => (!post || x.post === post) && (!el || x.elig_status === el))
      .reduce((a, b) => a + b.n, 0) ?? 0;
  const dbTotal = stats ? count() : null;

  const summaryPdf = (r) =>
    openAdminFile(
      `/admin/applications/${r.id}/summary.pdf`,
      `${r.appNo.replaceAll('/', '-')}-summary.pdf`
    );

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Applications</h1>
          <p className="page-subtitle">
            Filter submitted faculty applications, review eligibility, and export summaries.
          </p>
        </div>
      </div>

      {statsErr && (
        <div className="alert alert--error" role="alert" style={{ alignItems: 'center' }}>
          <IconAlert size={17} />
          <span style={{ flex: 1 }}>Overall counts unavailable: {statsErr}</span>
          <button type="button" className="btn btn--ghost btn--sm" onClick={loadStats}>
            <IconRefresh size={14} />
            <span>Retry</span>
          </button>
        </div>
      )}

      <div className="admin-stats-primary" aria-label="Overall application status totals">
        <div className="stat-card">
          <div className="stat-card__value">{stats ? count() : '—'}</div>
          <span className="stat-card__label">Total applications</span>
        </div>
        <div className="stat-card">
          <div className="stat-card__value" style={{ color: 'var(--success)' }}>
            {stats ? count(null, 'Eligible') : '—'}
          </div>
          <span className="stat-card__label">Eligible</span>
        </div>
        <div className="stat-card">
          <div className="stat-card__value" style={{ color: 'var(--warning)' }}>
            {stats ? count(null, 'Review') + count(null, 'Manual Review') : '—'}
          </div>
          <span className="stat-card__label">Manual review</span>
        </div>
        <div className="stat-card">
          <div className="stat-card__value" style={{ color: 'var(--error)' }}>
            {stats ? count(null, 'Not Eligible') : '—'}
          </div>
          <span className="stat-card__label">Not eligible</span>
        </div>
      </div>

      <div style={{ marginBottom: 16 }}>
        <button
          type="button"
          className="admin-disclosure-btn"
          aria-expanded={breakdownOpen}
          aria-controls="admin-post-breakdown"
          onClick={() => setBreakdownOpen((o) => !o)}
        >
          <span className={`admin-disclosure-caret${breakdownOpen ? ' open' : ''}`} aria-hidden="true">
            &#9654;
          </span>
          <span>Breakdown by post</span>
        </button>

        {breakdownOpen && (
          <div id="admin-post-breakdown" className="admin-stats-breakdown">
            {POST_LIST.map((p) => (
              <div className="stat-card" key={p}>
                <div className="stat-card__value">{stats ? count(p) : '—'}</div>
                <span className="stat-card__label">
                  {p} ({stats ? count(p, 'Eligible') : '—'} eligible)
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <section className="surface-card admin-filter-card" aria-label="Application filters">
        <div className="surface-card__header" style={{ marginBottom: 14, alignItems: 'center' }}>
          <h2 className="surface-card__title" style={{ margin: 0, fontSize: 17 }}>
            Filters
          </h2>
          <button type="button" className="btn btn--ghost btn--sm" onClick={resetAll}>
            Reset filters
          </button>
        </div>

        <div className="admin-filter-primary">
          <div className="field">
            <label className="field__label" htmlFor="filter-q">
              Search
            </label>
            <input
              id="filter-q"
              className="input"
              placeholder="Name, app no., email"
              value={f.q}
              onChange={(e) => updateFilter({ q: e.target.value })}
            />
          </div>

          <ScopeFilters f={f} setF={handleScopeChange} cat={cat} />

          <div className="field">
            <label className="field__label" htmlFor="filter-elig">
              Eligibility
            </label>
            <select
              id="filter-elig"
              className="select"
              value={f.elig}
              onChange={(e) => updateFilter({ elig: e.target.value })}
            >
              <option value="">Any</option>
              {['Eligible', 'Manual Review', 'Not Eligible'].map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ marginTop: 12 }}>
          <button
            type="button"
            className="admin-disclosure-btn"
            aria-expanded={moreFiltersOpen}
            aria-controls="admin-more-filters"
            onClick={() => setMoreFiltersOpen((o) => !o)}
          >
            <span className={`admin-disclosure-caret${moreFiltersOpen ? ' open' : ''}`} aria-hidden="true">
              &#9654;
            </span>
            <span>
              More filters
              {!moreFiltersOpen && activeAdvancedCount > 0 ? ` (${activeAdvancedCount} active)` : ''}
            </span>
          </button>
        </div>

        {moreFiltersOpen && (
          <div id="admin-more-filters" className="admin-filter-advanced">
            <div className="field">
              <label className="field__label" htmlFor="filter-exp">
                Min. academic exp. (yrs)
              </label>
              <input
                id="filter-exp"
                className="input"
                type="number"
                min="0"
                step="0.5"
                value={f.minExp}
                onChange={(e) => updateFilter({ minExp: e.target.value })}
              />
            </div>

            <div className="field">
              <label className="field__label" htmlFor="filter-pubs">
                Min. qualifying papers
              </label>
              <input
                id="filter-pubs"
                className="input"
                type="number"
                min="0"
                value={f.minPubs}
                onChange={(e) => updateFilter({ minPubs: e.target.value })}
              />
            </div>

            <div className="field">
              <label className="field__label" htmlFor="filter-hindex">
                Min. h-index
              </label>
              <input
                id="filter-hindex"
                className="input"
                type="number"
                min="0"
                value={f.minHIndex}
                onChange={(e) => updateFilter({ minHIndex: e.target.value })}
              />
            </div>

            <div className="field">
              <label className="field__label" htmlFor="filter-phd">
                Ph.D. awarded
              </label>
              <select
                id="filter-phd"
                className="select"
                value={f.phd}
                onChange={(e) => updateFilter({ phd: e.target.value })}
              >
                <option value="">Any</option>
                <option value="yes">Yes</option>
              </select>
            </div>

            <div className="field">
              <label className="field__label" htmlFor="filter-netset">
                NET / SET
              </label>
              <select
                id="filter-netset"
                className="select"
                value={f.netSet}
                onChange={(e) => updateFilter({ netSet: e.target.value })}
              >
                <option value="">Any</option>
                <option value="yes">Yes</option>
              </select>
            </div>

            <div className="field">
              <label className="field__label" htmlFor="filter-patents">
                Has patents
              </label>
              <select
                id="filter-patents"
                className="select"
                value={f.patents}
                onChange={(e) => updateFilter({ patents: e.target.value })}
              >
                <option value="">Any</option>
                <option value="yes">Yes</option>
              </select>
            </div>
          </div>
        )}
      </section>

      <div className="flex-row" style={{ marginBottom: 12 }}>
        <strong style={{ fontSize: 15 }} aria-live="polite">
          {loading
            ? 'Loading candidates…'
            : `${res.total} ${res.total === 1 ? 'candidate' : 'candidates'}${
                hasFilters ? ' matching filters' : ''
              }`}
        </strong>
        {!loading && hasFilters && dbTotal !== null && (
          <span className="muted text-sm">({dbTotal} total recorded)</span>
        )}
        <span className="spacer" />
        {res.totalPages > 1 && (
          <div className="flex-row" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <IconArrowLeft size={14} />
              <span>Prev</span>
            </button>
            <span className="muted text-sm">
              Page {res.page} of {res.totalPages}
            </span>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={page >= res.totalPages || loading}
              onClick={() => setPage((p) => Math.min(res.totalPages, p + 1))}
            >
              <span>Next</span>
              <IconArrowRight size={14} />
            </button>
          </div>
        )}
      </div>

      {listErr ? (
        <div className="surface-card">
          <div className="alert alert--error" role="alert" style={{ marginBottom: 12 }}>
            <IconAlert size={18} />
            <span>{listErr}</span>
          </div>
          <button type="button" className="btn btn--secondary btn--sm" onClick={loadList}>
            <IconRefresh size={14} />
            <span>Retry</span>
          </button>
        </div>
      ) : loading ? (
        <div className="surface-card">
          <LoadingState message="Loading applications…" />
        </div>
      ) : rows.length === 0 ? (
        <div className="surface-card">
          {dbTotal === 0 && !hasFilters ? (
            <EmptyState
              icon={<IconFile size={22} />}
              title="No applications submitted yet"
              description="Submitted faculty applications will appear here once candidates complete the form."
            />
          ) : (
            <EmptyState
              icon={<IconFile size={22} />}
              title="No applications match the filters"
              description="Try adjusting your search query or resetting the active filters."
              action={
                hasFilters ? (
                  <button type="button" className="btn btn--secondary btn--sm" onClick={resetAll}>
                    Reset filters
                  </button>
                ) : null
              }
            />
          )}
        </div>
      ) : (
        <>
          {/* Desktop 6-column table */}
          <div className="table-wrap admin-app-table-wrap">
            <table className="data-table admin-app-table">
              <thead>
                <tr>
                  <th>Candidate</th>
                  <th>Post</th>
                  <th>Department</th>
                  <th>Eligibility</th>
                  <th>Metrics</th>
                  <th>Summary</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const isOpen = expandedRows.has(r.id);
                  const panelId = `app-metrics-${r.id}`;
                  return (
                    <React.Fragment key={r.id}>
                      <tr>
                        <td>
                          <Link className="admin-cand-name" to={`${base}/applications/${r.id}`}>
                            {r.name}
                          </Link>
                          <span className="admin-cand-no">{r.appNo}</span>
                        </td>
                        <td>{r.post}</td>
                        <td>
                          {r.department}
                          {r.specialization ? ` – ${r.specialization}` : ''}
                        </td>
                        <td>
                          <Badge v={r.elig} />
                        </td>
                        <td>
                          <button
                            type="button"
                            className="admin-disclosure-btn"
                            aria-expanded={isOpen}
                            aria-controls={panelId}
                            aria-label={`${isOpen ? 'Hide' : 'Show'} metrics for ${r.name}`}
                            onClick={() => toggleRow(r.id)}
                          >
                            <span
                              className={`admin-disclosure-caret${isOpen ? ' open' : ''}`}
                              aria-hidden="true"
                            >
                              &#9654;
                            </span>
                            <span>{isOpen ? 'Hide' : 'Details'}</span>
                          </button>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn--secondary btn--sm"
                            aria-label={`Download 1-page PDF summary for ${r.name}`}
                            onClick={() => summaryPdf(r)}
                          >
                            <IconDownload size={14} />
                            <span>1-page PDF</span>
                          </button>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="admin-metrics-row" id={panelId}>
                          <td colSpan={6}>
                            <dl className="admin-metrics-grid">
                              <div className="admin-metrics-item">
                                <dt>Academic exp.</dt>
                                <dd>{fmtMetric(r.academicYears, 'yrs')}</dd>
                              </div>
                              <div className="admin-metrics-item">
                                <dt>Post-Ph.D. exp.</dt>
                                <dd>{fmtMetric(r.postPhdYears, 'yrs')}</dd>
                              </div>
                              <div className="admin-metrics-item">
                                <dt>Qualifying papers</dt>
                                <dd>{fmtMetric(r.pubs)}</dd>
                              </div>
                              <div className="admin-metrics-item">
                                <dt>h-index</dt>
                                <dd>{fmtMetric(r.hIndex)}</dd>
                              </div>
                              <div className="admin-metrics-item">
                                <dt>Patents</dt>
                                <dd>{fmtMetric(r.patents)}</dd>
                              </div>
                            </dl>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Narrow screen cards (<= 1040px) */}
          <div className="admin-app-cards">
            {rows.map((r) => {
              const isOpen = expandedRows.has(r.id);
              const cardPanelId = `app-card-metrics-${r.id}`;
              return (
                <article className="admin-app-card" key={r.id}>
                  <div className="admin-app-card__top">
                    <div style={{ minWidth: 0 }}>
                      <Link className="admin-cand-name" to={`${base}/applications/${r.id}`}>
                        {r.name}
                      </Link>
                      <span className="admin-cand-no">{r.appNo}</span>
                    </div>
                    <Badge v={r.elig} />
                  </div>

                  <dl className="admin-app-card__fields">
                    <div>
                      <dt>Post</dt>
                      <dd>{r.post}</dd>
                    </div>
                    <div>
                      <dt>Department</dt>
                      <dd>
                        {r.department}
                        {r.specialization ? ` – ${r.specialization}` : ''}
                      </dd>
                    </div>
                  </dl>

                  {isOpen && (
                    <div className="admin-app-card__metrics" id={cardPanelId}>
                      <dl className="admin-metrics-grid">
                        <div className="admin-metrics-item">
                          <dt>Academic exp.</dt>
                          <dd>{fmtMetric(r.academicYears, 'yrs')}</dd>
                        </div>
                        <div className="admin-metrics-item">
                          <dt>Post-Ph.D. exp.</dt>
                          <dd>{fmtMetric(r.postPhdYears, 'yrs')}</dd>
                        </div>
                        <div className="admin-metrics-item">
                          <dt>Qualifying papers</dt>
                          <dd>{fmtMetric(r.pubs)}</dd>
                        </div>
                        <div className="admin-metrics-item">
                          <dt>h-index</dt>
                          <dd>{fmtMetric(r.hIndex)}</dd>
                        </div>
                        <div className="admin-metrics-item">
                          <dt>Patents</dt>
                          <dd>{fmtMetric(r.patents)}</dd>
                        </div>
                      </dl>
                    </div>
                  )}

                  <div className="admin-app-card__actions">
                    <button
                      type="button"
                      className="admin-disclosure-btn"
                      aria-expanded={isOpen}
                      aria-controls={cardPanelId}
                      aria-label={`${isOpen ? 'Hide' : 'Show'} metrics for ${r.name}`}
                      onClick={() => toggleRow(r.id)}
                    >
                      <span
                        className={`admin-disclosure-caret${isOpen ? ' open' : ''}`}
                        aria-hidden="true"
                      >
                        &#9654;
                      </span>
                      <span>{isOpen ? 'Hide details' : 'Details'}</span>
                    </button>

                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      aria-label={`Download 1-page PDF summary for ${r.name}`}
                      onClick={() => summaryPdf(r)}
                    >
                      <IconDownload size={14} />
                      <span>1-page PDF</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

// Preserved recruiter layout unchanged
function RecruiterApplications({ base }) {
  const cat = useCatalog();
  const [f, setF] = useState(EMPTY);
  const [page, setPage] = useState(1);
  const [res, setRes] = useState({ items: [], total: 0, page: 1, totalPages: 1 });
  const [stats, setStats] = useState(null);

  const qs = new URLSearchParams({ ...clean(f), page: String(page), limit: '50' }).toString();
  const load = useCallback(() => {
    api('/admin/applications?' + qs)
      .then(setRes)
      .catch(() => {});
  }, [qs]);

  useEffect(() => {
    api('/admin/stats')
      .then(setStats)
      .catch(() => {});
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  const updateFilter = (patch) => {
    setF((prev) => ({ ...prev, ...patch }));
    setPage(1);
  };

  const rows = res.items || [];
  const count = (post, el) =>
    stats?.byPostElig
      .filter((x) => (!post || x.post === post) && (!el || x.elig_status === el))
      .reduce((a, b) => a + b.n, 0) || 0;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Applications</h1>
          <p className="page-subtitle">
            Filter submitted faculty applications, review eligibility, and export summaries.
          </p>
        </div>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-card__value">{count()}</div>
          <span className="stat-card__label">Total applications</span>
        </div>
        <div className="stat-card">
          <div className="stat-card__value" style={{ color: 'var(--success)' }}>
            {count(null, 'Eligible')}
          </div>
          <span className="stat-card__label">Eligible</span>
        </div>
        <div className="stat-card">
          <div className="stat-card__value" style={{ color: 'var(--warning)' }}>
            {count(null, 'Review') + count(null, 'Manual Review')}
          </div>
          <span className="stat-card__label">Manual review</span>
        </div>
        <div className="stat-card">
          <div className="stat-card__value" style={{ color: 'var(--error)' }}>
            {count(null, 'Not Eligible')}
          </div>
          <span className="stat-card__label">Not eligible</span>
        </div>
        {POST_LIST.map((p) => (
          <div className="stat-card" key={p}>
            <div className="stat-card__value">{count(p)}</div>
            <span className="stat-card__label">
              {p} ({count(p, 'Eligible')} eligible)
            </span>
          </div>
        ))}
      </div>

      <section className="surface-card">
        <div className="surface-card__header" style={{ marginBottom: 14 }}>
          <h2 className="surface-card__title" style={{ margin: 0 }}>
            Filters
          </h2>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => {
              setF(EMPTY);
              setPage(1);
            }}
          >
            Reset filters
          </button>
        </div>

        <div className="filter-grid">
          <div className="field">
            <label className="field__label" htmlFor="filter-q">
              Search
            </label>
            <input
              id="filter-q"
              className="input"
              placeholder="Name, app no., email"
              value={f.q}
              onChange={(e) => updateFilter({ q: e.target.value })}
            />
          </div>

          <ScopeFilters
            f={f}
            setF={(next) => {
              setF(next);
              setPage(1);
            }}
            cat={cat}
          />

          <div className="field">
            <label className="field__label" htmlFor="filter-elig">
              Eligibility
            </label>
            <select
              id="filter-elig"
              className="select"
              value={f.elig}
              onChange={(e) => updateFilter({ elig: e.target.value })}
            >
              <option value="">Any</option>
              {['Eligible', 'Manual Review', 'Not Eligible'].map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="field__label" htmlFor="filter-exp">
              Min. academic exp. (yrs)
            </label>
            <input
              id="filter-exp"
              className="input"
              type="number"
              min="0"
              step="0.5"
              value={f.minExp}
              onChange={(e) => updateFilter({ minExp: e.target.value })}
            />
          </div>

          <div className="field">
            <label className="field__label" htmlFor="filter-pubs">
              Min. qualifying papers
            </label>
            <input
              id="filter-pubs"
              className="input"
              type="number"
              min="0"
              value={f.minPubs}
              onChange={(e) => updateFilter({ minPubs: e.target.value })}
            />
          </div>

          <div className="field">
            <label className="field__label" htmlFor="filter-hindex">
              Min. h-index
            </label>
            <input
              id="filter-hindex"
              className="input"
              type="number"
              min="0"
              value={f.minHIndex}
              onChange={(e) => updateFilter({ minHIndex: e.target.value })}
            />
          </div>

          <div className="field">
            <label className="field__label" htmlFor="filter-phd">
              PhD awarded
            </label>
            <select
              id="filter-phd"
              className="select"
              value={f.phd}
              onChange={(e) => updateFilter({ phd: e.target.value })}
            >
              <option value="">Any</option>
              <option value="yes">Yes</option>
            </select>
          </div>

          <div className="field">
            <label className="field__label" htmlFor="filter-netset">
              NET / SET
            </label>
            <select
              id="filter-netset"
              className="select"
              value={f.netSet}
              onChange={(e) => updateFilter({ netSet: e.target.value })}
            >
              <option value="">Any</option>
              <option value="yes">Yes</option>
            </select>
          </div>

          <div className="field">
            <label className="field__label" htmlFor="filter-patents">
              Has patents
            </label>
            <select
              id="filter-patents"
              className="select"
              value={f.patents}
              onChange={(e) => updateFilter({ patents: e.target.value })}
            >
              <option value="">Any</option>
              <option value="yes">Yes</option>
            </select>
          </div>
        </div>
      </section>

      <div className="flex-row" style={{ marginBottom: 12 }}>
        <strong style={{ fontSize: 15 }}>
          {res.total} {res.total === 1 ? 'candidate' : 'candidates'}
        </strong>
        <span className="spacer" />
        {res.totalPages > 1 && (
          <div className="flex-row" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <IconArrowLeft size={14} />
              <span>Prev</span>
            </button>
            <span className="muted text-sm">
              Page {res.page} of {res.totalPages}
            </span>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={page >= res.totalPages}
              onClick={() => setPage((p) => Math.min(res.totalPages, p + 1))}
            >
              <span>Next</span>
              <IconArrowRight size={14} />
            </button>
          </div>
        )}
      </div>

      <div className="table-wrap">
        {rows.length > 0 ? (
          <table className="data-table">
            <thead>
              <tr>
                <th>App No.</th>
                <th>Candidate</th>
                <th>Post</th>
                <th>Department</th>
                <th>Eligibility</th>
                <th>Acad. exp</th>
                <th>Post-PhD</th>
                <th>Q. papers</th>
                <th>h-index</th>
                <th>Patents</th>
                <th>Summary</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td style={{ whiteSpace: 'nowrap', fontSize: 13 }}>{r.appNo}</td>
                  <td>
                    <Link to={`${base}/applications/${r.id}`} style={{ fontWeight: 600 }}>
                      {r.name}
                    </Link>
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>{r.post}</td>
                  <td>
                    {r.department}
                    {r.specialization ? ` – ${r.specialization}` : ''}
                  </td>
                  <td>
                    <Badge v={r.elig} />
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>{r.academicYears} y</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{r.postPhdYears} y</td>
                  <td>{r.pubs}</td>
                  <td>{r.hIndex}</td>
                  <td>{r.patents}</td>
                  <td>
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() =>
                        openAdminFile(
                          `/admin/applications/${r.id}/summary.pdf`,
                          `${r.appNo.replaceAll('/', '-')}-summary.pdf`
                        )
                      }
                    >
                      <IconDownload size={14} />
                      <span>1-page PDF</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <EmptyState
            icon={<IconFile size={22} />}
            title="No applications match the filters"
            description="Try adjusting your search query or resetting the active filters."
          />
        )}
      </div>
    </div>
  );
}

export default function Applications({ base, adminLayout = false }) {
  return adminLayout ? <AdminApplications base={base} /> : <RecruiterApplications base={base} />;
}
