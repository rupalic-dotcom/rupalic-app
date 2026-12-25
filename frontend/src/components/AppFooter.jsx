import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { IconClose, IconExternalLink } from './Icons.jsx';

export default function AppFooter({ contactEmail = '', hideAdminLogin = false, className = '' }) {
  const year = new Date().getFullYear();
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const closeRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (!privacyOpen) return undefined;
    closeRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') setPrivacyOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      triggerRef.current?.focus?.();
    };
  }, [privacyOpen]);

  return (
    <>
      <footer className={`site-footer ${className}`.trim()}>
        <div className="site-footer__inner">
          <span>&copy; {year} DES Pune University</span>
          <div className="site-footer__links">
            <a
              className="site-footer__link"
              href="https://despu.edu.in/"
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>University website</span>
              <IconExternalLink size={14} />
            </a>
            <button
              ref={triggerRef}
              type="button"
              className="site-footer__link"
              onClick={() => setPrivacyOpen(true)}
            >
              Privacy policy
            </button>
            {!hideAdminLogin && (
              <Link className="site-footer__link" to="/admin/login">
                Admin login
              </Link>
            )}
          </div>
        </div>
      </footer>

      {privacyOpen && (
        <div
          className="backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPrivacyOpen(false);
          }}
        >
          <div
            className="modal-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="privacy-modal-title"
          >
            <div className="flex-row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
              <h2 id="privacy-modal-title" className="modal-dialog__title" style={{ margin: 0 }}>
                Privacy &amp; data protection notice
              </h2>
              <button
                ref={closeRef}
                type="button"
                className="icon-close-btn"
                aria-label="Close privacy notice"
                onClick={() => setPrivacyOpen(false)}
              >
                <IconClose size={20} />
              </button>
            </div>
            <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>
              Information submitted on this portal is used exclusively for faculty recruitment at
              DES Pune University.
            </p>
            <ul style={{ paddingLeft: 20, margin: '12px 0', fontSize: 14, lineHeight: 1.65 }}>
              <li>
                <strong>Sensitive identity numbers:</strong> PAN, Aadhaar, and saved application
                drafts are encrypted at rest using AES-256-GCM. Aadhaar is displayed masked and
                neither PAN nor Aadhaar is printed in generated PDFs.
              </li>
              <li>
                <strong>Access control:</strong> Uploaded documents and generated PDFs are served
                only to the owning authenticated applicant or authorized recruitment staff.
              </li>
              <li>
                <strong>Auditability:</strong> Sensitive staff actions such as viewing full
                application details, downloading documents, and exporting data are logged.
              </li>
              <li>
                <strong>No third-party trackers:</strong> Sign-in uses a one-time email verification
                code sent to your verified address.
              </li>
            </ul>
            {contactEmail && (
              <p style={{ fontSize: 14, marginBottom: 0 }}>
                For privacy or recruitment queries, write to{' '}
                <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.
              </p>
            )}
            <div className="modal-dialog__actions">
              <button type="button" className="btn" onClick={() => setPrivacyOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
