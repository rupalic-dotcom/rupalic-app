import React, { useEffect, useRef, useState } from 'react';
import { downloadAdminFile } from '../api.js';
import { IconAlert, IconDownload, IconFile } from '../components/Icons.jsx';

export default function MasterExcelDialog({ open, onClose, returnFocusRef, fallbackFocusRef }) {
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
        const focusables = [...dialogRef.current.querySelectorAll('button:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])')];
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

  const handleDownload = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(true);
    setErr('');
    try {
      await downloadAdminFile('/admin/master.xlsx', 'applications.xlsx', { throwOnError: true });
      inFlightRef.current = false;
      setBusy(false);
      onClose();
    } catch (e) {
      inFlightRef.current = false;
      setBusy(false);
      setErr(e?.message || 'Could not download Master Excel. Please try again.');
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
        aria-labelledby="master-excel-title"
        aria-describedby="master-excel-desc"
      >
        <h2 id="master-excel-title" className="modal-dialog__title admin-excel-dialog__title">
          Download Master Excel?
        </h2>
        <p id="master-excel-desc" className="admin-excel-dialog__desc">
          This workbook includes all applications, including those outside your current filters. It
          contains personal information.
        </p>

        <div className="admin-excel-dialog__file">
          <IconFile size={17} />
          <span>applications.xlsx</span>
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
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={handleDownload}
          >
            <IconDownload size={16} />
            <span>{busy ? 'Downloading…' : err ? 'Retry download' : 'Download'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
