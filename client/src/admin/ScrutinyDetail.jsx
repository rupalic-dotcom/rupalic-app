import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { IconAlert, IconArrowLeft, IconExternalLink, IconPrinter } from '../components/Icons.jsx';

export function fwStatusLabel(status, { short = false } = {}) {
  if (status === 'ELIGIBLE') return 'Eligible';
  if (status === 'NOT_ELIGIBLE') return 'Not eligible';
  if (status === 'REVIEW') return short ? 'Review' : 'Manual review';
  if (status === 'NOT_APPLICABLE') return short ? 'Outside scope' : 'Not applicable';
  return 'Unverified';
}

export function FwBadge({ status }) {
  let tone = 'neutral';
  if (status === 'ELIGIBLE') tone = 'success';
  else if (status === 'NOT_ELIGIBLE') tone = 'error';
  else if (status === 'REVIEW') tone = 'warning';
  const short = fwStatusLabel(status, { short: true });
  const full = fwStatusLabel(status, { short: false });
  return (
    <span className={`status-badge status-badge--${tone}`} title={full}>
      <span>{short}</span>
      {short !== full && <span className="sr-only"> ({full})</span>}
    </span>
  );
}

function fmtActual(c) {
  if (c.actual === null || c.actual === undefined || c.actual === '') return 'Missing';
  if (typeof c.actual === 'number' && c.units === '%') return `${c.actual}%`;
  if (typeof c.actual === 'number' && c.units === 'years') return `${c.actual} yrs`;
  if (typeof c.actual === 'number' && c.units === 'papers') return `${c.actual} papers`;
  return String(c.actual);
}

function fmtNeeded(c) {
  if (c.needed === null || c.needed === undefined || c.needed === '') return '—';
  if (typeof c.needed === 'number' && c.units === '%') return `≥ ${c.needed}%`;
  if (typeof c.needed === 'number' && c.units === 'years') return `≥ ${c.needed} yrs`;
  if (typeof c.needed === 'number' && c.units === 'papers') return `≥ ${c.needed} papers`;
  return String(c.needed);
}

function CriterionRow({ c, isNew }) {
  const tone = c.pass === true ? 'success' : c.pass === false ? 'error' : 'warning';
  const label = c.pass === true ? 'Pass' : c.pass === false ? 'Fail' : 'Review';
  return (
    <tr>
      <td>
        <div style={{ fontWeight: 600 }}>
          {c.label}
          {!c.required && <span className="muted" style={{ fontWeight: 400 }}> (preferred)</span>}
          {isNew && (
            <span
              className="status-badge status-badge--warning"
              style={{ marginLeft: 6, fontSize: 10, padding: '2px 6px' }}
            >
              Newly identified
            </span>
          )}
        </div>
        <div className="muted text-sm" style={{ marginTop: 2 }}>
          {c.route ? `${c.route} · ` : ''}
          {c.source}
          {c.evidenceOrigin ? ` · Source: ${c.evidenceOrigin}` : ''}
        </div>
        {c.explanation && (
          <div style={{ fontSize: 13, marginTop: 4, color: 'var(--text-primary)' }}>
            {c.explanation}
          </div>
        )}
        {c.missingProof && (
          <div style={{ fontSize: 12.5, marginTop: 3, color: 'var(--warning)' }}>
            Missing proof: {c.missingProof}
          </div>
        )}
      </td>
      <td style={{ whiteSpace: 'nowrap' }}>{fmtActual(c)}</td>
      <td style={{ whiteSpace: 'nowrap' }}>{fmtNeeded(c)}</td>
      <td style={{ whiteSpace: 'nowrap' }}>
        {c.shortfall !== null && c.shortfall !== undefined && c.shortfall > 0
          ? `${c.shortfall}${c.units ? ` ${c.units}` : ''}`
          : '—'}
      </td>
      <td>
        <span className={`status-badge status-badge--${tone}`}>{label}</span>
      </td>
    </tr>
  );
}

function FrameworkSection({ fwKey, fwData, newlyIdentifiedSet, defaultOpen }) {
  const [open, setOpen] = useState(defaultOpen);
  const [showPassed, setShowPassed] = useState(false);

  useEffect(() => {
    setOpen(defaultOpen);
    setShowPassed(false);
  }, [fwKey, defaultOpen]);

  const criteria = fwData.criteria || [];
  const mandatoryFailed = criteria.filter((c) => c.required && c.pass === false);
  const mandatoryReview = criteria.filter((c) => c.required && c.pass === null);
  const mandatoryPassed = criteria.filter((c) => c.required && c.pass === true);
  const preferred = criteria.filter((c) => !c.required);
  const activeChecks = [...mandatoryFailed, ...mandatoryReview];

  const boxClass =
    fwData.status === 'NOT_ELIGIBLE'
      ? 'scrutiny-fw-box scrutiny-fw-box--fail'
      : fwData.status === 'REVIEW'
        ? 'scrutiny-fw-box scrutiny-fw-box--review'
        : 'scrutiny-fw-box';

  return (
    <section className={boxClass} aria-label={`${fwKey} framework assessment`}>
      <div className="scrutiny-fw-head">
        <div className="flex-row" style={{ gap: 10 }}>
          <button
            type="button"
            className="admin-disclosure-btn"
            style={{ fontSize: 15, color: 'var(--text-heading)' }}
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            <span className={`admin-disclosure-caret${open ? ' open' : ''}`} aria-hidden="true">
              &#9654;
            </span>
            <span>{fwKey}</span>
          </button>
          <FwBadge status={fwData.status} />
          <span className="muted text-sm">
            {fwData.scope === 'APPLICABLE'
              ? `Applicable${fwData.selectedRoute ? ` · Route ${fwData.selectedRoute}` : ''}`
              : fwData.scope === 'NOT_APPLICABLE'
                ? 'Not applicable (outside scope)'
                : 'Unresolved mapping'}
          </span>
        </div>
        <span className="muted text-sm">{fwData.source}</span>
      </div>

      {open && (
        <div style={{ marginTop: 12 }}>
          <p className="muted text-sm" style={{ marginTop: 0, marginBottom: 12 }}>
            {fwData.explanation}
          </p>

          {fwData.scope !== 'APPLICABLE' ? (
            <div className="alert alert--info" style={{ marginBottom: 0 }}>
              <span>
                {fwData.scope === 'NOT_APPLICABLE'
                  ? `Outside scope: ${fwData.explanation}`
                  : `Unresolved: ${fwData.explanation}`}
              </span>
            </div>
          ) : (
            <>
              {activeChecks.length > 0 && (
                <div className="table-wrap" style={{ marginBottom: 12 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Criterion &amp; evidence</th>
                        <th>Actual</th>
                        <th>Required</th>
                        <th>Shortfall</th>
                        <th>Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeChecks.map((c) => (
                        <CriterionRow key={c.key} c={c} isNew={newlyIdentifiedSet.has(c.key)} />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {activeChecks.length === 0 && (
                <p style={{ fontSize: 13.5, color: 'var(--success)', margin: '0 0 10px' }}>
                  No failed or unresolved mandatory criteria under {fwKey}.
                </p>
              )}

              {mandatoryPassed.length > 0 && (
                <div style={{ marginBottom: preferred.length ? 12 : 0 }}>
                  <button
                    type="button"
                    className="admin-disclosure-btn scrutiny-no-print"
                    aria-expanded={showPassed}
                    onClick={() => setShowPassed((p) => !p)}
                  >
                    <span className={`admin-disclosure-caret${showPassed ? ' open' : ''}`} aria-hidden="true">
                      &#9654;
                    </span>
                    <span>
                      {showPassed ? 'Hide' : 'Show'} passed checks ({mandatoryPassed.length})
                    </span>
                  </button>
                  {showPassed && (
                    <div className="table-wrap" style={{ marginTop: 8 }}>
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Criterion &amp; evidence</th>
                            <th>Actual</th>
                            <th>Required</th>
                            <th>Shortfall</th>
                            <th>Result</th>
                          </tr>
                        </thead>
                        <tbody>
                          {mandatoryPassed.map((c) => (
                            <CriterionRow key={c.key} c={c} isNew={false} />
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {preferred.length > 0 && (
                <div>
                  <div className="sub-label" style={{ marginTop: 8, marginBottom: 6 }}>
                    Preferred qualifications (non-mandatory)
                  </div>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Criterion &amp; evidence</th>
                          <th>Actual</th>
                          <th>Required</th>
                          <th>Shortfall</th>
                          <th>Result</th>
                        </tr>
                      </thead>
                      <tbody>
                        {preferred.map((c) => (
                          <CriterionRow key={c.key} c={c} isNew={false} />
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}

export default function ScrutinyDetail({ row, batchMeta, onClose, headingRef }) {
  if (!row) return null;
  const p = row.preview;
  const comp = row.comparison || {};
  const newlySet = new Set(comp.newlyIdentifiedKeys || []);

  const ugcStatus = p?.frameworks?.UGC?.status;
  const aicteStatus = p?.frameworks?.AICTE?.status;

  // Open policy rules:
  // Both failed -> expand both. Single failure -> expand failing section first.
  const ugcDefaultOpen =
    ugcStatus === 'NOT_ELIGIBLE' || ugcStatus === 'REVIEW' || p?.failureCategory === 'PENDING_REVIEW';
  const aicteDefaultOpen =
    aicteStatus === 'NOT_ELIGIBLE' || aicteStatus === 'REVIEW' || p?.failureCategory === 'PENDING_REVIEW';

  const orderedFws =
    p?.failureCategory === 'AICTE_ONLY' || (aicteStatus === 'NOT_ELIGIBLE' && ugcStatus !== 'NOT_ELIGIBLE')
      ? ['AICTE', 'UGC']
      : ['UGC', 'AICTE'];

  return (
    <section
      className="surface-card scrutiny-detail-panel"
      aria-labelledby="scrutiny-detail-heading"
    >
      <div className="flex-row scrutiny-no-print" style={{ marginBottom: 14 }}>
        <button type="button" className="btn btn--ghost btn--sm" onClick={onClose}>
          <IconArrowLeft size={14} />
          <span>Back to results</span>
        </button>
        <span className="spacer" />
        {row.match === 'matched' && row.appDetailId && (
          <Link
            className="btn btn--secondary btn--sm"
            to={`/admin/applications/${row.appDetailId}`}
          >
            <span>Open application</span>
            <IconExternalLink size={13} />
          </Link>
        )}
        <button
          type="button"
          className="btn btn--sm"
          onClick={() => window.print()}
        >
          <IconPrinter size={14} />
          <span>Print report</span>
        </button>
      </div>

      <div className="flex-row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
        <div>
          <h2
            id="scrutiny-detail-heading"
            ref={headingRef}
            tabIndex={-1}
            className="surface-card__title"
            style={{ fontSize: 20, marginBottom: 4, outlineOffset: 4, borderRadius: 4 }}
          >
            {row.appNo || `Worksheet row ${row.rowNumber}`}
            {row.name ? ` · ${row.name}` : ''}
          </h2>
          <p className="muted text-sm" style={{ margin: 0 }}>
            {row.post || '—'} · {row.department || '—'}
            {row.specialization ? ` (${row.specialization})` : ''} · {row.school || '—'} · Worksheet row {row.rowNumber}
          </p>
        </div>
        {p && (
          <span className="status-badge status-badge--info">
            Advisory overall: {p.status}
          </span>
        )}
      </div>

      <div className="scrutiny-recorded-strip" style={{ marginBottom: 16 }}>
        <span><strong>Cutoff:</strong> {batchMeta.cutoffDate}</span>
        <span><strong>Rule:</strong> {batchMeta.ruleIdentifier}</span>
        {p && (
          <>
            <span><strong>Category:</strong> {p.categoryLabel}</span>
            <span><strong>Combination policy:</strong> {p.combinationPolicy}</span>
          </>
        )}
        <span><strong>Advisory only · Research scores excluded</strong></span>
      </div>

      {row.importWarnings?.length > 0 && (
        <div className="alert alert--warning" role="alert">
          <IconAlert size={17} />
          <div>
            <strong>Row warnings</strong>
            <ul>
              {row.importWarnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Current Framework Previews */}
      {p ? (
        <div style={{ marginBottom: 20 }}>
          <h3 className="sub-label" style={{ marginTop: 0 }}>
            Current scrutiny preview (by framework)
          </h3>
          {p.combinationReview && (
            <div className="alert alert--warning" style={{ marginBottom: 12 }}>
              <IconAlert size={17} />
              <span>
                Both frameworks apply and the programme combination policy is unspecified. Overall
                advisory status remains Manual Review until confirmed.
              </span>
            </div>
          )}
          {orderedFws.map((fwKey) => (
            <FrameworkSection
              key={`${row.rowNumber}-${fwKey}`}
              fwKey={fwKey}
              fwData={p.frameworks[fwKey]}
              newlyIdentifiedSet={newlySet}
              defaultOpen={fwKey === 'UGC' ? ugcDefaultOpen : aicteDefaultOpen}
            />
          ))}
        </div>
      ) : (
        <div className="alert alert--warning" style={{ marginBottom: 18 }}>
          <IconAlert size={18} />
          <div>
            <strong>No verified database match ({row.match})</strong>
            <div style={{ marginTop: 4 }}>
              A fresh UGC/AICTE preview could not be calculated. Only the recorded workbook data is
              shown below. Flags: {row.reviewFlags?.join(', ') || 'None'}.
            </div>
          </div>
        </div>
      )}

      {/* Historical Sources — clearly separated from current preview */}
      <div className="form-grid form-grid--2">
        <div className="scrutiny-fw-box" style={{ marginBottom: 0 }}>
          <h3 className="sub-label" style={{ marginTop: 0 }}>
            Workbook record (historical)
          </h3>
          <p className="text-sm" style={{ marginTop: 0 }}>
            <strong>Recorded status:</strong> {row.workbook?.status || '—'}
          </p>
          {row.workbook?.reasonExplanations?.length > 0 ? (
            <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13.5 }}>
              {row.workbook.reasonExplanations.map((x, idx) => (
                <li key={idx} style={{ marginBottom: 6 }}>
                  <strong>{x.label}</strong>
                  <div className="muted text-sm">{x.explanation}</div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted text-sm" style={{ margin: 0 }}>
              {row.workbook?.reasons === null
                ? 'Failed criteria column was absent in the uploaded workbook.'
                : 'No failed criteria listed in the workbook.'}
            </p>
          )}
        </div>

        <div className="scrutiny-fw-box" style={{ marginBottom: 0 }}>
          <h3 className="sub-label" style={{ marginTop: 0 }}>
            Stored assessment (historical)
          </h3>
          {row.stored ? (
            <>
              <p className="text-sm" style={{ marginTop: 0 }}>
                <strong>Stored status:</strong> {row.stored.status}
                {row.stored.track ? ` · Track: ${row.stored.track}` : ''}
              </p>
              {row.stored.criteria?.length > 0 ? (
                <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13.5 }}>
                  {row.stored.criteria.map((c) => (
                    <li key={c.key} style={{ marginBottom: 4 }}>
                      <span>{c.label}</span>{' '}
                      <span className="muted">
                        ({c.resultLabel}
                        {!c.required ? ', preferred' : ''})
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted text-sm" style={{ margin: 0 }}>
                  No non-score stored criteria recorded.
                </p>
              )}
            </>
          ) : (
            <p className="muted text-sm" style={{ margin: 0 }}>
              Unavailable (record not verified against the database).
            </p>
          )}
        </div>
      </div>

      {/* Reconciliation notes */}
      {p && (comp.inapplicableHistorical?.length > 0 || comp.unverifiedWorkbookLabels?.length > 0 || comp.suppressedScoreReasons?.length > 0 || comp.resolvedKeys?.length > 0) && (
        <div className="scrutiny-fw-box" style={{ marginTop: 14, marginBottom: 0 }}>
          <h3 className="sub-label" style={{ marginTop: 0 }}>
            Reconciliation &amp; historical differences
          </h3>
          {comp.inapplicableHistorical?.length > 0 && (
            <div style={{ fontSize: 13.5, marginBottom: 8 }}>
              <strong>Inapplicable legacy criteria:</strong>
              <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                {comp.inapplicableHistorical.map((x, i) => (
                  <li key={i}>
                    {x.label} — <span className="muted">{x.reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {comp.resolvedKeys?.length > 0 && (
            <div style={{ fontSize: 13.5, marginBottom: 8 }}>
              <strong>Historical reasons not failing in current preview:</strong>
              <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                {comp.resolvedKeys.map((x, i) => (
                  <li key={i}>{x.label}</li>
                ))}
              </ul>
            </div>
          )}
          {comp.unverifiedWorkbookLabels?.length > 0 && (
            <div style={{ fontSize: 13.5, marginBottom: 8 }}>
              <strong>Unverified workbook labels:</strong> {comp.unverifiedWorkbookLabels.join('; ')}
            </div>
          )}
          {comp.suppressedScoreReasons?.length > 0 && (
            <div style={{ fontSize: 13.5 }}>
              <strong>Suppressed research-score labels (excluded by instruction):</strong>{' '}
              {comp.suppressedScoreReasons.join('; ')}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
