import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { StatusBadge } from '../components/ui.jsx';
import { IconClose } from '../components/Icons.jsx';

export const Badge = ({ v }) => <StatusBadge value={v} />;

export function useCatalog() {
  const [c, setC] = useState(null);
  useEffect(() => {
    api('/catalog')
      .then(setC)
      .catch(() => {});
  }, []);
  return c;
}

export function ScopeFilters({ f, setF, cat }) {
  const school = cat?.schools.find((s) => s.id === f.school);
  return (
    <>
      <div className="field">
        <label className="field__label" htmlFor="filter-school">
          School
        </label>
        <select
          id="filter-school"
          className="select"
          value={f.school || ''}
          onChange={(e) => setF({ ...f, school: e.target.value, department: '' })}
        >
          <option value="">All schools</option>
          {cat?.schools.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name.replace('School of ', '')}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label className="field__label" htmlFor="filter-dept">
          Department
        </label>
        <select
          id="filter-dept"
          className="select"
          value={f.department || ''}
          onChange={(e) => setF({ ...f, department: e.target.value })}
        >
          <option value="">All departments</option>
          {(school ? school.departments : []).map((d) => (
            <option key={d.name} value={d.name}>
              {d.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label className="field__label" htmlFor="filter-post">
          Post
        </label>
        <select
          id="filter-post"
          className="select"
          value={f.post || ''}
          onChange={(e) => setF({ ...f, post: e.target.value })}
        >
          <option value="">All posts</option>
          {cat?.posts.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}

export function Modal({ title, children, onClose }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-dialog" role="dialog" aria-modal="true">
        {title && (
          <div className="flex-row" style={{ justifyContent: 'space-between', marginBottom: 14 }}>
            <h2 className="modal-dialog__title" style={{ margin: 0 }}>
              {title}
            </h2>
            <button
              type="button"
              className="icon-close-btn"
              onClick={onClose}
              aria-label="Close dialog"
            >
              <IconClose size={20} />
            </button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
