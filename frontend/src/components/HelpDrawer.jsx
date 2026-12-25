import React, { useEffect, useRef, useState } from 'react';
import { IconChevronDown, IconClose, IconMail } from './Icons.jsx';

function buildFaqs(contactEmail) {
  return [
    {
      id: 'start',
      q: 'How do I start a new application?',
      a: 'Enter your email address on the Applicant sign-in page and click "Send OTP". Enter the 6-digit code sent to your inbox, click "Verify & sign in" to open your dashboard, and then choose "Start a new application".',
    },
    {
      id: 'otp',
      q: 'I did not receive my verification code.',
      a: `Check your Spam, Junk, or Promotions folder for an email${
        contactEmail ? ` from ${contactEmail}` : ''
      }. Each code is valid for 10 minutes. You may request a new code after the 45-second resend timer finishes (up to 6 requests per email per hour).`,
    },
    {
      id: 'resume',
      q: 'How do I resume a saved application?',
      a: 'Sign in again using the exact same email address. Your encrypted in-progress draft is restored automatically when you open your dashboard and click "Continue saved draft". Note that uploaded documents are not stored in drafts and must be re-attached before submitting.',
    },
    {
      id: 'docs',
      q: 'What documents are required?',
      a: 'Every application requires a resume/CV, passport photo (JPG or PNG), SSC, HSC, UG and PG mark-sheets/degrees, Aadhaar card, and PAN card. Additional documents become mandatory depending on your entries (for example: Ph.D. certificate, NET/SET/SLET certificate, experience certificates, publication list, project sanction letters, patent certificates, and caste certificate & validity for reserved categories). Each file must be PDF, JPG, or PNG and at most 5 MB.',
    },
    {
      id: 'save',
      q: 'How do I save my progress?',
      a: 'Changes in the 8-step form are saved automatically to the server shortly after you edit any field (documents excluded). You can also click "Save draft" at the top of any step. Look for the "Draft saved" status before leaving the page.',
    },
    {
      id: 'edit',
      q: 'Can I edit a submitted application?',
      a: 'No. Once you confirm and submit your application on step 8 (Review & submit), it cannot be edited or withdrawn. Please review every section carefully before confirming.',
    },
    {
      id: 'download',
      q: 'How do I download my submitted application?',
      a: 'Sign in with the verified email address you used to apply. Under "My applications" on your dashboard, click "Download my application (PDF)". A copy is also emailed as an attachment upon submission.',
    },
    {
      id: 'contact',
      q: 'How do I contact recruitment support?',
      a: contactEmail
        ? `For technical assistance or recruitment queries, email the DES Pune University recruitment cell at ${contactEmail}.`
        : 'Please reach out to the DES Pune University recruitment cell using the official contact address listed in your recruitment notification.',
    },
  ];
}

export default function HelpDrawer({
  open,
  onClose,
  returnFocusRef,
  fallbackFocusRef = null,
  contactEmail = '',
}) {
  const [expanded, setExpanded] = useState('start');
  const closeBtnRef = useRef(null);
  const panelRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab' && panelRef.current) {
        const focusables = panelRef.current.querySelectorAll(
          'button, a[href], [tabindex]:not([tabindex="-1"])'
        );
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
      if (primary && primary.offsetParent !== null) primary.focus();
      else if (fallback && fallback.offsetParent !== null) fallback.focus();
      else primary?.focus?.();
    };
  }, [open, onClose, returnFocusRef, fallbackFocusRef]);

  if (!open) return null;
  const faqs = buildFaqs(contactEmail);

  return (
    <div
      className="drawer-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-drawer-title"
      >
        <div className="drawer-panel__head">
          <div>
            <h2 id="help-drawer-title" className="drawer-panel__title">
              Help &amp; FAQ
            </h2>
            <p className="surface-card__desc" style={{ marginTop: 2 }}>
              Guidance for applying on this portal
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label="Close help panel"
          >
            <IconClose size={20} />
          </button>
        </div>

        <div className="drawer-panel__body">
          <div className="accordion">
            {faqs.map((item) => {
              const isOpen = expanded === item.id;
              return (
                <div className="accordion-item" key={item.id}>
                  <button
                    type="button"
                    id={`faq-btn-${item.id}`}
                    className="accordion-trigger"
                    aria-expanded={isOpen}
                    aria-controls={`faq-panel-${item.id}`}
                    onClick={() => setExpanded(isOpen ? '' : item.id)}
                  >
                    <span>{item.q}</span>
                    <IconChevronDown
                      size={17}
                      style={{
                        flexShrink: 0,
                        transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                        transition: 'transform 160ms ease',
                      }}
                    />
                  </button>
                  {isOpen && (
                    <div
                      id={`faq-panel-${item.id}`}
                      role="region"
                      aria-labelledby={`faq-btn-${item.id}`}
                      className="accordion-panel"
                    >
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {contactEmail && (
            <div className="support-box">
              <div className="flex-row" style={{ gap: 8, marginBottom: 4 }}>
                <IconMail size={16} />
                <strong>Recruitment support</strong>
              </div>
              <a href={`mailto:${contactEmail}`} style={{ fontWeight: 600 }}>
                {contactEmail}
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
