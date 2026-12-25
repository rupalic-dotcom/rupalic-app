import React, { useEffect, useRef, useState } from 'react';
import { api, downloadAdminFile } from '../api.js';
import { IconAlert, IconDownload, IconFile } from '../components/Icons.jsx';

const POST_OPTIONS = ['Assistant Professor', 'Associate Professor', 'Professor'];

export default function ConsolidatedReportDialog({
  open,
  onClose,
  returnFocusRef,
  fallbackFocusRef,
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [cutoffDate, setCutoffDate] = useState(today);
  const [school, setSchool] = useState('');
  const [post, setPost] = useState('');
  const [schools, setSchools] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const closeBtnRef = useRef(null);
  const dialogRef = useRef(null);
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (!open) {
      setErr('');
      setBusy(false);
      inFlightRef.current = false;
      return undefined;
    }

    api('/catalog')
      .then((c) => setSchools(Array.isArray(c?.schools) ? c.schools : []))
      .catch(() => setSchools([]));

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (!inFlightRef.current) {
          e.preventDefault();
          onClose();
        }
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = [
          ...dialogRef.current.querySelectorAll(
            'button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'
          ),
        ];
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      const primary = returnFocusRef?.current;
      const fallback = fallbackFocusRef?.current;
      if (primary && primary.offsetParent !== null) {
        primary.focus();
      } else if (fallback && fallback.offsetParent !== null) {
        fallback.focus();
      }
    };
  }, [open, onClose, returnFocusRef, fallbackFocusRef]);

  if (!open) return null;

  const isValidDate = /^\d{4}-\d{2}-\d{2}$/.test(cutoffDate);

  const handleDownload = async (e) => {
    e.preventDefault();
    if (inFlightRef.current || !isValidDate) return;
    inFlightRef.current = true;
    setBusy(true);
    setErr('');

    const params = new URLSearchParams({ cutoffDate });
    if (school) params.set('school', school);
    if (post) params.set('post', post);

    const filename = `consolidated-eligibility-report-${cutoffDate}.xlsx`;
    try {
      await downloadAdminFile(`/admin/reports/consolidated.xlsx?${params.toString()}`, filename, {
        throwOnError: true,
      });
      inFlightRef.current = false;
      setBusy(false);
      onClose();
    } catch (ex) {
      inFlightRef.current = false;
      setBusy(false);
      setErr(ex?.message || 'Could not generate consolidated report. Please try again.');
    }
  };

  return (
    <div
      className="backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="modal-dialog admin-excel-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="consolidated-report-title"
        aria-describedby="consolidated-report-desc"
      >
        <h2 id="consolidated-report-title" className="modal-dialog__title admin-excel-dialog__title">
          Download Consolidated Report
        </h2>
        <p id="consolidated-report-desc" className="admin-excel-dialog__desc">
          Generates an Excel workbook with <strong>Summary</strong> (school &amp; post counts),{' '}
          <strong>All Candidates</strong> (one row per candidate with dedicated Eligibility Status
          and Reason columns), and separate tabs per school. Research scores are excluded.
        </p>

        <form onSubmit={handleDownload}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label className="field__label" htmlFor="cr-cutoff">
              Cutoff date <span className="field__req">*</span>
            </label>
            <input
              id="cr-cutoff"
              type="date"
              className="input"
              required
              value={cutoffDate}
              onChange={(e) => setCutoffDate(e.target.value)}
            />
            <span className="field__hint">Used to calculate experience years uniformly.</span>
          </div>

          <div className="form-grid form-grid--2" style={{ marginBottom: 12 }}>
            <div className="field">
              <label className="field__label" htmlFor="cr-school">
                School
              </label>
              <select
                id="cr-school"
                className="select"
                value={school}
                onChange={(e) => setSchool(e.target.value)}
              >
                <option value="">All schools</option>
                {schools.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name.replace(/^School of\s+/i, '')}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="field__label" htmlFor="cr-post">
                Post
              </label>
              <select
                id="cr-post"
                className="select"
                value={post}
                onChange={(e) => setPost(e.target.value)}
              >
                <option value="">All posts</option>
                {POST_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="admin-excel-dialog__file">
            <IconFile size={17} />
            <span>consolidated-eligibility-report-{cutoffDate || 'YYYY-MM-DD'}.xlsx</span>
          </div>

          {err && (
            <div className="alert alert--error" role="alert" style={{ marginTop: 14, marginBottom: 0 }}>
              <IconAlert size={17} />
              <span>{err}</span>
            </div>
          )}

          <div className="modal-dialog__actions admin-excel-dialog__actions">
            <button
              ref={closeBtnRef}
              type="button"
              className="btn btn--ghost"
              disabled={busy}
              onClick={onClose}
            >
              Close
            </button>
            <button type="submit" className="btn" disabled={busy || !isValidDate}>
              <IconDownload size={16} />
              <span>{busy ? 'Generating…' : err ? 'Retry download' : 'Download report'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
