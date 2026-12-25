import React, { useEffect, useRef, useState } from 'react';
import { IconAlert, IconCheck, IconFile, IconTrash, IconUpload } from './Icons.jsx';

function formatBytes(bytes) {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function ImageThumb({ file }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!file || !file.type?.startsWith('image/')) {
      setUrl('');
      return undefined;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  if (!url) return null;
  return (
    <img
      src={url}
      alt={`Preview of ${file.name}`}
      style={{
        width: 48,
        height: 58,
        objectFit: 'cover',
        borderRadius: 6,
        border: '1px solid var(--border)',
        flexShrink: 0,
      }}
    />
  );
}

export default function FileUpload({ d, req, why, files, setFiles, showErrors }) {
  const [touched, setTouched] = useState(false);
  const [bad, setBad] = useState('');
  const ref = useRef(null);

  const selected = files[d.key] || [];
  const has = selected.length > 0;
  const isPhoto = d.key === 'photo';
  const accept = isPhoto ? 'image/jpeg,image/png' : 'application/pdf,image/jpeg,image/png';
  const okTypes = isPhoto
    ? ['image/jpeg', 'image/png']
    : ['application/pdf', 'image/jpeg', 'image/png'];
  const okExts = isPhoto ? ['.jpg', '.jpeg', '.png'] : ['.pdf', '.jpg', '.jpeg', '.png'];
  const short = d.label.split(' (')[0];
  const err = bad || (req && !has ? `${short}: please upload the file` : '');

  useEffect(() => {
    ref.current?.setCustomValidity?.(err);
  }, [err]);

  const shown = (touched || showErrors) && err;
  const inputId = `doc-upload-${d.key}`;

  const onPick = (e) => {
    setTouched(true);
    const list = Array.from(e.target.files || []);
    if (!list.length) return;

    if (list.some((f) => f.size > 5 * 1024 * 1024)) {
      setBad('Each file must be 5 MB or smaller. Please choose a smaller file.');
      e.target.value = '';
      setFiles((x) => ({ ...x, [d.key]: [] }));
      return;
    }
    if (
      list.some((f) => {
        const dot = f.name.lastIndexOf('.');
        const ext = dot >= 0 ? f.name.slice(dot).toLowerCase() : '';
        return !okTypes.includes(f.type) || !okExts.includes(ext);
      })
    ) {
      setBad(isPhoto ? 'Photo must be a JPG or PNG image.' : 'Only PDF, JPG or PNG files are allowed.');
      e.target.value = '';
      setFiles((x) => ({ ...x, [d.key]: [] }));
      return;
    }
    setBad('');
    setFiles((x) => ({ ...x, [d.key]: list }));
  };

  const removeAt = (idx) => {
    setTouched(true);
    const next = selected.filter((_, i) => i !== idx);
    setFiles((x) => ({ ...x, [d.key]: next }));
    if (ref.current) ref.current.value = '';
    setBad('');
  };

  return (
    <div
      className={`upload-card${shown ? ' upload-card--invalid' : has ? ' upload-card--has-file' : ''}`}
    >
      <div className="upload-card__head">
        <label className="upload-card__label" htmlFor={inputId}>
          {d.label}
          {req && (
            <span className="field__req" aria-hidden="true">
              *
            </span>
          )}
        </label>
        {has ? (
          <span className="status-badge status-badge--success">
            <IconCheck size={12} />
            <span>Ready</span>
          </span>
        ) : req ? (
          <span className="status-badge status-badge--warning">Required</span>
        ) : (
          <span className="status-badge status-badge--neutral">Optional</span>
        )}
      </div>

      <div className="upload-dropzone">
        <input
          ref={ref}
          id={inputId}
          type="file"
          className="upload-dropzone__input"
          multiple={!!d.multi}
          accept={accept}
          onChange={onPick}
          onBlur={() => setTouched(true)}
          aria-invalid={shown ? 'true' : undefined}
        />
        <span className="upload-dropzone__icon">
          <IconUpload size={20} />
        </span>
        <span className="upload-dropzone__text">
          <strong>{has ? 'Replace file' : 'Choose file'}</strong>
          {d.multi ? ' (multiple allowed)' : ''}
          <br />
          {isPhoto ? 'JPG or PNG, max 5 MB' : 'PDF, JPG or PNG, max 5 MB'}
        </span>
      </div>

      {shown ? (
        <span className="field__error" role="alert">
          <IconAlert size={14} />
          <span>{err}</span>
        </span>
      ) : (
        req &&
        why &&
        !has && <span className="field__hint">Mandatory because {why}</span>
      )}

      {has && (
        <ul className="upload-file-list">
          {selected.map((f, i) => (
            <li className="upload-file-row" key={`${f.name}-${f.size}-${i}`}>
              <span className="upload-file-name">
                {isPhoto ? <ImageThumb file={f} /> : <IconFile size={15} />}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {f.name}{' '}
                  <span className="muted" style={{ fontSize: 12 }}>
                    ({formatBytes(f.size)})
                  </span>
                </span>
              </span>
              <button
                type="button"
                className="icon-close-btn"
                style={{ width: 28, height: 28, color: 'var(--error)' }}
                aria-label={`Remove ${f.name}`}
                onClick={() => removeAt(i)}
              >
                <IconTrash size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
