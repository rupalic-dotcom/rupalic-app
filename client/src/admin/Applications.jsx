import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, openAdminFile } from '../api.js';
import { Badge, ScopeFilters, useCatalog } from './shared.jsx';
import { EmptyState } from '../components/ui.jsx';
import { IconArrowLeft, IconArrowRight, IconDownload, IconFile } from '../components/Icons.jsx';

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
const clean = (f) => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ''));

export default function Applications({ base }) {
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
            {count(null, 'Review')}
          </div>
          <span className="stat-card__label">Needs review</span>
        </div>
        <div className="stat-card">
          <div className="stat-card__value" style={{ color: 'var(--error)' }}>
            {count(null, 'Not Eligible')}
          </div>
          <span className="stat-card__label">Not eligible</span>
        </div>
        {['Assistant Professor', 'Associate Professor', 'Professor'].map((p) => (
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
              {['Eligible', 'Review', 'Not Eligible'].map((o) => (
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
