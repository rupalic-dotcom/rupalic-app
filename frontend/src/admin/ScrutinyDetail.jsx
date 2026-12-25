import React, { useEffect, useState } from 'react';
import { IconAlert, IconCheck } from '../components/Icons.jsx';

export function fwStatusLabel(status, { short = false } = {}) {
  if (status === 'ELIGIBLE') return 'Eligible';
  if (status === 'NOT_ELIGIBLE') return 'Not eligible';
  if (status === 'REVIEW') return short ? 'Review' : 'Manual review';
  if (status === 'NOT_APPLICABLE') return short ? 'N/A' : 'Not applicable';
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

function buildVerdictSummary(preview) {
  if (!preview) return 'No verified database record was found to run scrutiny.';
  const applicable = ['UGC', 'AICTE']
    .map((fw) => ({ fw, data: preview.frameworks?.[fw] }))
    .filter((x) => x.data && x.data.scope !== 'NOT_APPLICABLE');

  if (!applicable.length) {
    return 'No applicable regulatory framework is mapped for this programme.';
  }
  if (preview.coverageStatus === 'unresolved') {
    return 'Programme mapping is unresolved. Confirm the applicable UGC or AICTE norm before assigning an outcome.';
  }

  const failed = applicable.flatMap(({ fw, data }) =>
    (data.criteria || []).filter((c) => c.required && c.pass === false).map((c) => ({ fw, c }))
  );
  const reviews = applicable.flatMap(({ fw, data }) =>
    (data.criteria || []).filter((c) => c.required && c.pass === null).map((c) => ({ fw, c }))
  );

  if (failed.length > 0) {
    const names = failed.slice(0, 2).map((x) => x.c.label).join('; ');
    const more = failed.length > 2 ? ` (+${failed.length - 2} more)` : '';
    const revNote = reviews.length ? ` · ${reviews.length} additional ${reviews.length === 1 ? 'check needs' : 'checks need'} review.` : '.';
    return `Failed ${failed.length} mandatory ${failed.length === 1 ? 'check' : 'checks'}: ${names}${more}${revNote}`;
  }

  if (reviews.length > 0) {
    const names = reviews.slice(0, 2).map((x) => x.c.label).join('; ');
    const more = reviews.length > 2 ? ` (+${reviews.length - 2} more)` : '';
    return `No mandatory failures found, but ${reviews.length} ${reviews.length === 1 ? 'check needs' : 'checks need'} manual verification: ${names}${more}.`;
  }

  if (preview.coverageStatus === 'evidence_dependent') {
    return `All automated checks passed, but this programme requires supplemental equivalence verification.`;
  }

  const fwNames = applicable.map((x) => x.fw).join(' & ');
  return `All mandatory checks passed under ${fwNames} criteria for this cutoff date.`;
}

function ReasonCard({ c, isNew }) {
  const state = c.pass === true ? 'pass' : c.pass === false ? 'fail' : 'review';
  const badgeTone = state === 'pass' ? 'success' : state === 'fail' ? 'error' : 'warning';
  const badgeLabel = state === 'pass' ? 'Pass' : state === 'fail' ? 'Fail' : 'Needs review';

  return (
    <article className={`scrutiny-reason-card scrutiny-reason-card--${state}`}>
      <div className="scrutiny-reason-card__top">
        <div className="scrutiny-reason-card__title-wrap">
          <h4 className="scrutiny-reason-card__title">
            {c.label}
            {!c.required && <span className="muted" style={{ fontWeight: 400 }}> (preferred)</span>}
          </h4>
          {isNew && (
            <span className="status-badge status-badge--warning" style={{ fontSize: 10, padding: '2px 7px' }}>
              Newly identified
            </span>
          )}
        </div>
        <span className={`status-badge status-badge--${badgeTone}`}>{badgeLabel}</span>
      </div>

      {c.explanation && <p className="scrutiny-reason-card__desc">{c.explanation}</p>}

      {c.missingProof && (
        <div className="scrutiny-reason-card__proof">
          <strong>Missing proof:</strong> {c.missingProof}
        </div>
      )}

      <div className="scrutiny-reason-card__metrics">
        <span className="scrutiny-metric-chip">
          <span className="scrutiny-metric-chip__k">Actual</span>
          <span className="scrutiny-metric-chip__v">{fmtActual(c)}</span>
        </span>
        <span className="scrutiny-metric-chip">
          <span className="scrutiny-metric-chip__k">Required</span>
          <span className="scrutiny-metric-chip__v">{fmtNeeded(c)}</span>
        </span>
        {c.shortfall !== null && c.shortfall !== undefined && c.shortfall > 0 && (
          <span className="scrutiny-metric-chip scrutiny-metric-chip--shortfall">
            <span className="scrutiny-metric-chip__k">Shortfall</span>
            <span className="scrutiny-metric-chip__v">
              {c.shortfall}
              {c.units ? ` ${c.units}` : ''}
            </span>
          </span>
        )}
      </div>

      <div className="scrutiny-reason-card__meta">
        {[c.route, c.source, c.evidenceOrigin ? `Field: ${c.evidenceOrigin}` : '']
          .filter(Boolean)
          .join(' · ')}
      </div>
    </article>
  );
}

function FrameworkReasonsSection({ fwKey, fwData, newlyIdentifiedSet }) {
  const [showPassed, setShowPassed] = useState(false);

  useEffect(() => {
    setShowPassed(false);
  }, [fwKey, fwData?.selectedRoute, fwData?.status]);

  if (fwData.scope === 'NOT_APPLICABLE') {
    return (
      <div className="scrutiny-na-banner">
        <strong>{fwKey}</strong>
        <FwBadge status={fwData.status} />
        <span className="muted">{fwData.explanation}</span>
      </div>
    );
  }

  const criteria = fwData.criteria || [];
  const failed = criteria.filter((c) => c.required && c.pass === false);
  const reviews = criteria.filter((c) => c.required && c.pass === null);
  const passed = criteria.filter((c) => c.required && c.pass === true);
  const preferred = criteria.filter((c) => !c.required);
  const actionItems = [...failed, ...reviews];

  return (
    <section
      className="scrutiny-fw-panel"
      aria-label={`${fwKey} framework reasons`}
    >
      <div className="scrutiny-fw-panel__head">
        <div className="flex-row" style={{ gap: 10 }}>
          <h3 className="scrutiny-fw-panel__title">{fwKey} requirements</h3>
          <FwBadge status={fwData.status} />
          {fwData.selectedRoute && (
            <span className="muted text-sm">Route {fwData.selectedRoute}</span>
          )}
        </div>
        <span className="muted text-sm">{fwData.source}</span>
      </div>

      {fwData.scope === 'UNRESOLVED' ? (
        <div className="alert alert--warning" style={{ marginBottom: 0 }}>
          <IconAlert size={17} />
          <span>{fwData.explanation}</span>
        </div>
      ) : (
        <>
          <p className="muted text-sm" style={{ margin: '0 0 14px' }}>
            {fwData.explanation}
          </p>

          {actionItems.length > 0 ? (
            <div className="scrutiny-reason-list">
              {actionItems.map((c) => (
                <ReasonCard key={c.key} c={c} isNew={newlyIdentifiedSet.has(c.key)} />
              ))}
            </div>
          ) : (
            <div className="scrutiny-all-pass">
              <IconCheck size={16} />
              <span>No failed or unresolved mandatory checks under {fwKey}.</span>
            </div>
          )}

          {passed.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <button
                type="button"
                className="admin-disclosure-btn scrutiny-no-print"
                aria-expanded={showPassed}
                onClick={() => setShowPassed((v) => !v)}
              >
                <span className={`admin-disclosure-caret${showPassed ? ' open' : ''}`} aria-hidden="true">
                  &#9654;
                </span>
                <span>
                  {showPassed ? 'Hide' : 'Show'} passed checks ({passed.length})
                </span>
              </button>
              {showPassed && (
                <div className="scrutiny-reason-list" style={{ marginTop: 10 }}>
                  {passed.map((c) => (
                    <ReasonCard key={c.key} c={c} isNew={false} />
                  ))}
                </div>
              )}
            </div>
          )}

          {preferred.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <div className="sub-label" style={{ marginBottom: 8 }}>Preferred (non-mandatory)</div>
              <div className="scrutiny-reason-list">
                {preferred.map((c) => (
                  <ReasonCard key={c.key} c={c} isNew={false} />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default function ScrutinyDetail({ row, batchMeta }) {
  if (!row) return null;
  const p = row.preview;
  const comp = row.comparison || {};
  const newlySet = new Set(comp.newlyIdentifiedKeys || []);
  const summaryText = buildVerdictSummary(p);

  const orderedFws =
    p?.frameworks?.AICTE?.scope === 'APPLICABLE' && p?.frameworks?.UGC?.scope !== 'APPLICABLE'
      ? ['AICTE', 'UGC']
      : ['UGC', 'AICTE'];

  const hasNotes =
    (comp.inapplicableHistorical?.length > 0) ||
    (comp.unverifiedWorkbookLabels?.length > 0) ||
    (comp.suppressedScoreReasons?.length > 0) ||
    (comp.resolvedKeys?.length > 0);

  const showWorkbookCard = Boolean(row.workbook);
  const showStoredCard = Boolean(row.stored);

  const overallTone =
    p?.status === 'Eligible'
      ? 'success'
      : p?.status === 'Not Eligible'
        ? 'error'
        : p?.status === 'Manual Review'
          ? 'warning'
          : 'neutral';

  return (
    <div className="scrutiny-detail-page">
      {/* Crisp Verdict Summary Hero */}
      <section className={`surface-card scrutiny-verdict-hero scrutiny-verdict-hero--${overallTone}`}>
        <div className="scrutiny-verdict-hero__grid">
          <div className="scrutiny-verdict-stat">
            <span className="scrutiny-verdict-stat__label">Advisory overall</span>
            <span className={`status-badge status-badge--${overallTone}`}>
              {p ? p.status : 'Unavailable'}
            </span>
          </div>
          <div className="scrutiny-verdict-stat">
            <span className="scrutiny-verdict-stat__label">UGC</span>
            <FwBadge status={p?.frameworks?.UGC?.status || 'UNVERIFIED'} />
          </div>
          <div className="scrutiny-verdict-stat">
            <span className="scrutiny-verdict-stat__label">AICTE</span>
            <FwBadge status={p?.frameworks?.AICTE?.status || 'UNVERIFIED'} />
          </div>
          <div className="scrutiny-verdict-stat">
            <span className="scrutiny-verdict-stat__label">Failure category</span>
            <strong>{p ? p.categoryLabel : 'Unavailable'}</strong>
          </div>
          {row.stored?.status && (
            <div className="scrutiny-verdict-stat">
              <span className="scrutiny-verdict-stat__label">Stored at submission</span>
              <span className="muted" style={{ fontWeight: 600 }}>
                {row.stored.status}
                {comp.statusVsStored === 'changed' ? ' (changed)' : ''}
              </span>
            </div>
          )}
        </div>

        <p className="scrutiny-verdict-summary">{summaryText}</p>

        <div className="scrutiny-verdict-meta">
          <span>Cutoff: <strong>{batchMeta.cutoffDate}</strong></span>
          {p?.combinationPolicy && <span>Policy: <strong>{p.combinationPolicy}</strong></span>}
          <span>Rule: <strong>{batchMeta.ruleIdentifier}</strong></span>
          <span>Research scores excluded</span>
        </div>
      </section>

      {row.importWarnings?.length > 0 && (
        <div className="alert alert--warning" role="alert" style={{ marginBottom: 16 }}>
          <IconAlert size={17} />
          <div>
            <strong>Import warnings</strong>
            <ul>
              {row.importWarnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {row.reviewFlags?.includes('EVIDENCE_DEPENDENT_PROGRAMME') && (
        <div className="alert alert--warning" style={{ marginBottom: 16 }}>
          <IconAlert size={17} />
          <span>
            This programme is marked <strong>evidence-dependent</strong>. Verify discipline-specific
            statutory or equivalence proof before making a final decision.
          </span>
        </div>
      )}

      {p ? (
        <>
          {p.combinationReview && (
            <div className="alert alert--warning" style={{ marginBottom: 16 }}>
              <IconAlert size={17} />
              <span>
                Both frameworks apply and the combination policy is unspecified. Overall advisory
                status stays Manual Review until confirmed.
              </span>
            </div>
          )}

          {orderedFws.map((fwKey) => (
            <FrameworkReasonsSection
              key={`${row.appNo || row.rowNumber}-${fwKey}`}
              fwKey={fwKey}
              fwData={p.frameworks[fwKey]}
              newlyIdentifiedSet={newlySet}
            />
          ))}
        </>
      ) : (
        <section className="surface-card" style={{ marginBottom: 16 }}>
          <div className="alert alert--warning" style={{ marginBottom: 0 }}>
            <IconAlert size={18} />
            <div>
              <strong>No verified database match ({row.match})</strong>
              <p style={{ margin: '4px 0 0' }}>
                A fresh UGC/AICTE evaluation could not be run for this row. Review flags:{' '}
                {row.reviewFlags?.join(', ') || 'None'}.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Historical comparison & reconciliation (cleanly separated at bottom) */}
      {(showWorkbookCard || showStoredCard) && (
        <div className={`scrutiny-history-grid${showWorkbookCard && showStoredCard ? ' is-two' : ''}`}>
          {showStoredCard && (
            <section className="surface-card scrutiny-history-card">
              <h3 className="sub-label" style={{ marginTop: 0 }}>Stored assessment (at submission)</h3>
              <p className="text-sm" style={{ margin: '0 0 8px' }}>
                <strong>Status:</strong> {row.stored.status}
                {row.stored.track ? ` · Track: ${row.stored.track}` : ''}
              </p>
              {row.stored.criteria?.length > 0 ? (
                <ul className="scrutiny-compact-list">
                  {row.stored.criteria.map((c) => (
                    <li key={c.key}>
                      <span>{c.label}</span>
                      <span className="muted">
                        {' '}— {c.resultLabel}
                        {!c.required ? ' (preferred)' : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted text-sm" style={{ margin: 0 }}>
                  No non-score stored criteria recorded.
                </p>
              )}
            </section>
          )}

          {showWorkbookCard && (
            <section className="surface-card scrutiny-history-card">
              <h3 className="sub-label" style={{ marginTop: 0 }}>Uploaded workbook row (historical)</h3>
              <p className="text-sm" style={{ margin: '0 0 8px' }}>
                <strong>Status:</strong> {row.workbook.status || '—'}
                {row.rowNumber ? ` · Row ${row.rowNumber}` : ''}
              </p>
              {row.workbook.reasonExplanations?.length > 0 ? (
                <ul className="scrutiny-compact-list">
                  {row.workbook.reasonExplanations.map((x, idx) => (
                    <li key={idx}>
                      <strong>{x.label}</strong>
                      <div className="muted text-sm">{x.explanation}</div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted text-sm" style={{ margin: 0 }}>
                  {row.workbook.reasons === null
                    ? 'Failed criteria column was not included in the uploaded file.'
                    : 'No failed criteria listed in the workbook.'}
                </p>
              )}
            </section>
          )}
        </div>
      )}

      {p && hasNotes && (
        <section className="surface-card scrutiny-history-card" style={{ marginTop: 14 }}>
          <h3 className="sub-label" style={{ marginTop: 0 }}>Reconciliation notes</h3>
          {comp.inapplicableHistorical?.length > 0 && (
            <div className="scrutiny-note-block">
              <strong>Legacy criteria not applicable here:</strong>
              <ul className="scrutiny-compact-list">
                {comp.inapplicableHistorical.map((x, i) => (
                  <li key={i}>
                    {x.label} — <span className="muted">{x.reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {comp.resolvedKeys?.length > 0 && (
            <div className="scrutiny-note-block">
              <strong>Historical reasons not failing in current preview:</strong>
              <ul className="scrutiny-compact-list">
                {comp.resolvedKeys.map((x, i) => (
                  <li key={i}>{x.label}</li>
                ))}
              </ul>
            </div>
          )}
          {comp.unverifiedWorkbookLabels?.length > 0 && (
            <div className="scrutiny-note-block">
              <strong>Unverified workbook labels:</strong> {comp.unverifiedWorkbookLabels.join('; ')}
            </div>
          )}
          {comp.suppressedScoreReasons?.length > 0 && (
            <div className="scrutiny-note-block">
              <strong>Suppressed research-score labels (excluded by instruction):</strong>{' '}
              {comp.suppressedScoreReasons.join('; ')}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
