import React, { useEffect, useRef, useState } from 'react';
import {
  IconAlert,
  IconCheck,
  IconClock,
  IconEye,
  IconEyeOff,
  IconFile,
} from './Icons.jsx';

export function PrimaryButton({ children, className = '', full = false, type = 'button', ...rest }) {
  return (
    <button type={type} className={`btn${full ? ' btn--full' : ''} ${className}`.trim()} {...rest}>
      {children}
    </button>
  );
}

export function SecondaryButton({
  children,
  className = '',
  small = false,
  type = 'button',
  ...rest
}) {
  return (
    <button
      type={type}
      className={`btn btn--secondary${small ? ' btn--sm' : ''} ${className}`.trim()}
      {...rest}
    >
      {children}
    </button>
  );
}

export function FormField({
  id,
  label,
  required = false,
  showRequiredMark = required,
  hint,
  error,
  leftIcon = null,
  rightSlot = null,
  inputClassName = '',
  className = '',
  children,
  ...inputProps
}) {
  const inputId = id || inputProps.name;
  const descIds = [];
  if (error && inputId) descIds.push(`${inputId}-err`);
  else if (hint && inputId) descIds.push(`${inputId}-hint`);

  return (
    <div className={`field${error ? ' field--invalid' : ''} ${className}`.trim()}>
      {label && (
        <label className="field__label" htmlFor={inputId}>
          {label}
          {showRequiredMark && (
            <span className="field__req" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      {children || (
        <div className="field__control">
          {leftIcon && <span className="field__icon-left">{leftIcon}</span>}
          <input
            id={inputId}
            className={`input${leftIcon ? ' input--with-left' : ''}${
              rightSlot ? ' input--with-right' : ''
            } ${inputClassName}`.trim()}
            required={required}
            aria-invalid={error ? 'true' : undefined}
            aria-describedby={descIds.join(' ') || undefined}
            {...inputProps}
          />
          {rightSlot}
        </div>
      )}
      {error ? (
        <span id={inputId ? `${inputId}-err` : undefined} className="field__error" role="alert">
          <IconAlert size={14} />
          <span>{error}</span>
        </span>
      ) : (
        hint && (
          <span id={inputId ? `${inputId}-hint` : undefined} className="field__hint">
            {hint}
          </span>
        )
      )}
    </div>
  );
}

export function SelectField({ id, label, required = false, options = [], hint, error, ...rest }) {
  return (
    <FormField id={id} label={label} required={required} hint={hint} error={error}>
      <select
        id={id}
        className="select"
        required={required}
        aria-invalid={error ? 'true' : undefined}
        {...rest}
      >
        {options.map((o) => {
          const val = typeof o === 'object' ? o.value : o;
          const lbl = typeof o === 'object' ? o.label : o;
          return (
            <option key={String(val)} value={val}>
              {lbl}
            </option>
          );
        })}
      </select>
    </FormField>
  );
}

export function PasswordField({ id = 'password', label = 'Password', leftIcon, ...rest }) {
  const [visible, setVisible] = useState(false);
  return (
    <FormField
      id={id}
      label={label}
      type={visible ? 'text' : 'password'}
      leftIcon={leftIcon}
      rightSlot={
        <button
          type="button"
          className="field__icon-right"
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? <IconEyeOff size={18} /> : <IconEye size={18} />}
        </button>
      }
      {...rest}
    />
  );
}

export function StatusBadge({ value }) {
  if (!value) return <span className="muted">—</span>;
  const text = String(value);
  const key = text.toLowerCase();

  let tone = 'neutral';
  let icon = null;
  if (['eligible', 'pass', 'submitted', 'active'].includes(key)) {
    tone = 'success';
    icon = <IconCheck size={12} />;
  } else if (['review', 'manual review', 'draft', 'pending', 'added'].includes(key)) {
    tone = 'warning';
    icon = <IconClock size={12} />;
  } else if (['not eligible', 'fail', 'disabled', 'rejected', 'no'].includes(key)) {
    tone = 'error';
    icon = <IconAlert size={12} />;
  } else if (['under review'].includes(key)) {
    tone = 'info';
  }

  return (
    <span className={`status-badge status-badge--${tone}`}>
      {icon}
      <span>{text}</span>
    </span>
  );
}

export function DraftSaveIndicator({ status, savedAt }) {
  if (status === 'saving') {
    return (
      <span className="draft-status draft-status--saving" role="status" aria-live="polite">
        <IconClock size={15} />
        <span>Saving draft…</span>
      </span>
    );
  }
  if (status === 'error') {
    return (
      <span className="draft-status draft-status--error" role="status" aria-live="polite">
        <IconAlert size={15} />
        <span>Save failed — retry shortly</span>
      </span>
    );
  }
  if (status === 'unsaved') {
    return (
      <span className="draft-status draft-status--unsaved" role="status" aria-live="polite">
        <IconClock size={15} />
        <span>Unsaved changes</span>
      </span>
    );
  }
  if (savedAt) {
    const timeStr = savedAt.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
    return (
      <span className="draft-status draft-status--saved" role="status" aria-live="polite">
        <IconCheck size={15} />
        <span>Draft saved at {timeStr}</span>
      </span>
    );
  }
  return (
    <span className="draft-status" role="status" aria-live="polite">
      <span>Auto-save enabled</span>
    </span>
  );
}

export function ConfirmationDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  busy = false,
  onConfirm,
  onCancel,
}) {
  const cancelRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    cancelRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div className="modal-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <h2 id="confirm-title" className="modal-dialog__title">
          {title}
        </h2>
        <div className="muted" style={{ fontSize: 15, lineHeight: 1.55 }}>
          {message}
        </div>
        <div className="modal-dialog__actions">
          <button
            ref={cancelRef}
            type="button"
            className="btn btn--secondary"
            disabled={busy}
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button type="button" className="btn btn--success" disabled={busy} onClick={onConfirm}>
            {busy ? 'Submitting…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function LoadingState({ message = 'Loading…' }) {
  return (
    <div className="loading-state" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export function EmptyState({ icon, title, description, action = null }) {
  return (
    <div className="empty-state">
      <div className="empty-state__icon">{icon || <IconFile size={22} />}</div>
      <h3 className="empty-state__title">{title}</h3>
      {description && <p className="empty-state__desc">{description}</p>}
      {action}
    </div>
  );
}

export function ApplicationCard({ title, meta = [], status, actions = null }) {
  return (
    <article className="application-card">
      <div style={{ minWidth: 0, flex: '1 1 320px' }}>
        <div className="flex-row" style={{ gap: 10 }}>
          <h3 className="application-card__title">{title}</h3>
          <StatusBadge value={status} />
        </div>
        {meta.length > 0 && (
          <div className="application-card__meta">
            {meta.filter(Boolean).map((m, i) => (
              <span key={i}>{m}</span>
            ))}
          </div>
        )}
      </div>
      {actions && <div className="application-card__actions">{actions}</div>}
    </article>
  );
}
