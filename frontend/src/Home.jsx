import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, downloadCandidateFile, openCandidateFile, getCand, setCand } from './api.js';
import AuthLayout from './components/AuthLayout.jsx';
import {
  ApplicationCard,
  ConfirmationDialog,
  EmptyState,
  FormField,
  LoadingState,
  PrimaryButton,
  SecondaryButton,
} from './components/ui.jsx';
import {
  IconAlert,
  IconArrowRight,
  IconCheck,
  IconDownload,
  IconFile,
  IconLock,
  IconLogOut,
  IconMail,
  IconPlus,
  IconTrash,
} from './components/Icons.jsx';

function CandidateLogin({ onDone }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [quickBusy, setQuickBusy] = useState(false);
  const [devQuickEnabled, setDevQuickEnabled] = useState(false);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    api('/catalog')
      .then((c) => setDevQuickEnabled(Boolean(c?.devQuickLogin)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const trimmedEmail = email.trim();
  const emailLooksValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail);

  const requestOtp = async () => {
    setErr('');
    setNotice('');
    if (!emailLooksValid) {
      setErr('Enter a valid email address before requesting an OTP.');
      return;
    }
    setSending(true);
    try {
      await api('/auth/request-code', { method: 'POST', body: { email: trimmedEmail } });
      setSent(true);
      setWait(45);
      setNotice(`A 6-digit verification code was sent to ${trimmedEmail}. It expires in 10 minutes.`);
    } catch (x) {
      setErr(x.message);
    } finally {
      setSending(false);
    }
  };

  const verify = async (e) => {
    e.preventDefault();
    setErr('');
    if (!emailLooksValid) {
      setErr('Enter a valid email address.');
      return;
    }
    if (code.trim().length !== 6) {
      setErr('Enter the 6-digit verification code sent to your email.');
      return;
    }
    setVerifying(true);
    try {
      const r = await api('/auth/verify', {
        method: 'POST',
        body: { email: trimmedEmail, code: code.trim() },
      });
      setCand(r.token, r.email);
      onDone();
    } catch (x) {
      setErr(x.message);
    } finally {
      setVerifying(false);
    }
  };

  const quickDevLogin = async () => {
    setErr('');
    setNotice('');
    if (trimmedEmail && !emailLooksValid) {
      setErr('Enter a valid email address (or leave blank to use demo.candidate@example.com).');
      return;
    }
    setQuickBusy(true);
    try {
      const r = await api('/auth/dev-quick-login', {
        method: 'POST',
        body: { email: trimmedEmail || 'demo.candidate@example.com' },
      });
      setEmail(r.email);
      setCode(r.code);
      setCand(r.token, r.email);
      onDone();
    } catch (x) {
      setErr(x.message);
    } finally {
      setQuickBusy(false);
    }
  };

  return (
    <AuthLayout>
      <h1 className="auth-card__title">Applicant sign-in</h1>
      <p className="auth-card__subtitle">
        Start a new application or continue a saved draft.
      </p>

      {err && (
        <div className="alert alert--error" role="alert">
          <IconAlert size={18} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{err}</span>
        </div>
      )}

      {notice && !err && (
        <div className="alert alert--success" role="status">
          <IconCheck size={18} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{notice} Check your spam folder if you do not see it.</span>
        </div>
      )}

      <form onSubmit={verify}>
        <FormField
          id="applicant-email"
          label="Email address"
          type="email"
          autoComplete="email"
          required
          showRequiredMark={false}
          autoFocus
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (sent) {
              setSent(false);
              setNotice('');
            }
          }}
          placeholder="you@example.com"
          leftIcon={<IconMail size={18} />}
        />

        <div className="field" style={{ marginTop: 18 }}>
          <label className="field__label" htmlFor="otp-code">
            Verification code (OTP)
          </label>
          <div className="otp-inline-row">
            <div className="field__control">
              <span className="field__icon-left">
                <IconLock size={18} />
              </span>
              <input
                id="otp-code"
                type="text"
                className="input input--with-left"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                pattern="[0-9]{6}"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                placeholder="6-digit code"
              />
            </div>
            <SecondaryButton
              type="button"
              className="otp-send-btn"
              disabled={sending || wait > 0}
              onClick={requestOtp}
            >
              {sending ? 'Sending…' : wait > 0 ? `Resend in ${wait}s` : sent ? 'Resend OTP' : 'Send OTP'}
            </SecondaryButton>
          </div>
        </div>

        <PrimaryButton
          type="submit"
          full
          disabled={verifying || sending || quickBusy}
          style={{ marginTop: 24 }}
        >
          <span>{verifying ? 'Verifying…' : 'Verify & sign in'}</span>
          {!verifying && <IconArrowRight size={18} />}
        </PrimaryButton>

        {devQuickEnabled && (
          <button
            type="button"
            className="btn btn--ghost btn--full"
            style={{ marginTop: 10, fontSize: 14, minHeight: 40 }}
            disabled={quickBusy || verifying || sending}
            onClick={quickDevLogin}
            title="Local dev only — automatically disabled when SMTP or production mode is active"
          >
            {quickBusy ? 'Generating OTP & signing in…' : 'Quick sign-in with auto-OTP (dev only)'}
          </button>
        )}
      </form>

      <hr className="auth-divider" />

      <p className="auth-switch">
        University staff?
        <Link to="/recruiter/login">
          <span>Recruiter sign-in</span>
          <IconArrowRight size={15} />
        </Link>
      </p>
    </AuthLayout>
  );
}

function CandidateDocumentsButton({ appId }) {
  const [open, setOpen] = useState(false);
  const [docs, setDocs] = useState(null);
  const [err, setErr] = useState('');

  const toggle = async () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (docs !== null) return;
    setErr('');
    try {
      const list = await api(`/me/applications/${appId}/documents`);
      setDocs(Array.isArray(list) ? list : []);
    } catch (e) {
      setErr(e.message || 'Could not load documents.');
    }
  };

  return (
    <div style={{ width: '100%' }}>
      <button type="button" className="btn btn--ghost btn--sm" onClick={toggle}>
        <IconFile size={14} />
        <span>{open ? 'Hide documents' : 'My documents'}</span>
      </button>
      {open && (
        <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {err && <span className="field__error">{err}</span>}
          {!err && docs === null && <span className="muted text-sm">Loading documents…</span>}
          {!err && docs !== null && docs.length === 0 && (
            <span className="muted text-sm">No documents attached.</span>
          )}
          {docs?.map((d) => (
            <button
              key={d.id}
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() =>
                downloadCandidateFile(`/me/applications/${appId}/documents/${d.id}`, d.filename)
              }
            >
              <IconDownload size={13} />
              <span>
                {d.doc_type} ({Math.max(1, Math.round(d.size / 1024))} KB)
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Dashboard({ email, onSignOut }) {
  const [apps, setApps] = useState(null);
  const [draft, setDraft] = useState(null);
  const [draftErr, setDraftErr] = useState('');
  const [discardOpen, setDiscardOpen] = useState(false);
  const { state } = useLocation();
  const nav = useNavigate();

  useEffect(() => {
    api('/me/applications')
      .then(setApps)
      .catch(() => setApps([]));
    api('/me/draft')
      .then(setDraft)
      .catch((e) => {
        if (e?.data?.corrupted) setDraftErr(e.message);
        setDraft(null);
      });
  }, []);

  const discardDraft = async () => {
    try {
      await api('/me/draft', { method: 'DELETE' });
      setDraft(null);
      setDraftErr('');
    } finally {
      setDiscardOpen(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Welcome</h1>
          <p className="page-subtitle">Signed in as {email}</p>
        </div>
        <div className="flex-row">
          {!draft && (
            <PrimaryButton onClick={() => nav('/apply')}>
              <IconPlus size={18} />
              <span>Start a new application</span>
            </PrimaryButton>
          )}
          <button type="button" className="btn btn--ghost" onClick={onSignOut}>
            <IconLogOut size={16} />
            <span>Sign out</span>
          </button>
        </div>
      </div>

      {state?.submitted && (
        <div className="alert alert--success" role="status">
          <IconCheck size={18} style={{ flexShrink: 0, marginTop: 1 }} />
          <div>
            <strong>Your application has been submitted successfully.</strong> Application No:{' '}
            <strong>{state.submitted}</strong>. A confirmation email with your application PDF has
            been sent to {email}.
          </div>
        </div>
      )}

      {draftErr && (
        <div className="alert alert--warning" role="alert">
          <IconAlert size={18} style={{ flexShrink: 0, marginTop: 1 }} />
          <div className="flex-row" style={{ flex: 1, justifyContent: 'space-between' }}>
            <span>{draftErr}</span>
            <button type="button" className="btn btn--danger btn--sm" onClick={discardDraft}>
              Discard draft
            </button>
          </div>
        </div>
      )}

      {draft && (
        <section style={{ marginBottom: 28 }}>
          <h2 className="section-heading">In-progress draft</h2>
          <ApplicationCard
            title={
              draft.data?.post
                ? `${draft.data.post}${draft.data.department ? ` – ${draft.data.department}` : ''}`
                : 'Untitled faculty application'
            }
            status="Draft"
            meta={[
              draft.data?.specialization ? `Specialization: ${draft.data.specialization}` : null,
              draft.updatedAt
                ? `Last saved ${new Date(draft.updatedAt).toLocaleString('en-IN', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}`
                : null,
              'Documents are not stored in drafts',
            ]}
            actions={
              <>
                <PrimaryButton className="btn--sm" onClick={() => nav('/apply')}>
                  Continue application
                  <IconArrowRight size={15} />
                </PrimaryButton>
                <button
                  type="button"
                  className="btn btn--danger btn--sm"
                  onClick={() => setDiscardOpen(true)}
                >
                  <IconTrash size={14} />
                  <span>Discard</span>
                </button>
              </>
            }
          />
        </section>
      )}

      <section className="surface-card">
        <h2 className="section-heading" style={{ marginBottom: 16 }}>
          My applications
        </h2>
        {apps === null ? (
          <LoadingState message="Loading your applications…" />
        ) : apps.length === 0 ? (
          <EmptyState
            icon={<IconFile size={22} />}
            title="No submitted applications yet"
            description="Start a new faculty application to select a department, enter your academic profile, and upload required documents."
            action={
              <PrimaryButton onClick={() => nav('/apply')}>
                <IconPlus size={18} />
                <span>Start a new application</span>
              </PrimaryButton>
            }
          />
        ) : (
          <div className="app-list">
            {apps.map((a) => (
              <ApplicationCard
                key={a.id}
                title={`${a.post}${a.department ? ` – ${a.department}` : ''}`}
                status={a.status || 'Submitted'}
                meta={[
                  a.specialization ? `Specialization: ${a.specialization}` : null,
                  <span key="no">
                    Application No: <strong>{a.appNo}</strong>
                  </span>,
                  `Submitted ${new Date(a.submittedAt).toLocaleDateString('en-IN', {
                    dateStyle: 'medium',
                  })}`,
                ]}
                actions={
                  <>
                    <SecondaryButton
                      small
                      onClick={() =>
                        openCandidateFile(
                          `/me/applications/${a.id}/form.pdf`,
                          `${a.appNo.replaceAll('/', '-')}.pdf`
                        )
                      }
                    >
                      <IconDownload size={15} />
                      <span>Download application (PDF)</span>
                    </SecondaryButton>
                    <CandidateDocumentsButton appId={a.id} />
                  </>
                }
              />
            ))}
          </div>
        )}
      </section>

      <ConfirmationDialog
        open={discardOpen}
        title="Discard saved draft?"
        message="This will permanently remove your in-progress draft. This action cannot be undone."
        confirmLabel="Discard draft"
        cancelLabel="Keep draft"
        onConfirm={discardDraft}
        onCancel={() => setDiscardOpen(false)}
      />
    </div>
  );
}

export default function Home() {
  const [cand, setC] = useState(getCand());
  if (!cand.token) return <CandidateLogin onDone={() => setC(getCand())} />;
  return (
    <Dashboard
      email={cand.email}
      onSignOut={() => {
        setCand(null);
        setC(getCand());
      }}
    />
  );
}
