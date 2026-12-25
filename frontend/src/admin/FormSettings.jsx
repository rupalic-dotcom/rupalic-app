import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAdminDirtyGuard } from './AdminWorkspace.jsx';
import { LoadingState, StatusBadge } from '../components/ui.jsx';
import { IconAlert, IconCheck, IconLock, IconPlus, IconTrash } from '../components/Icons.jsx';

const clone = (x) => JSON.parse(JSON.stringify(x));
const TYPE_NAMES = {
  text: 'Short text',
  textarea: 'Long text',
  number: 'Number',
  date: 'Date',
  select: 'Drop-down list',
  yesno: 'Yes / No',
};

export default function FormSettings() {
  const [data, setData] = useState(null);
  const [cfg, setCfg] = useState(null);
  const [tab, setTab] = useState('fields');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [openGroups, setOpenGroups] = useState(() => new Set());
  const [nd, setNd] = useState({ school: '', name: '', track: 'general', specializations: '' });

  useAdminDirtyGuard(dirty || busy);

  useEffect(() => {
    api('/admin/form-config')
      .then((d) => {
        setData(d);
        setCfg(clone(d.config));
        const secs = [...new Set((d.registry || []).map((r) => r.section))];
        if (secs.length) setOpenGroups(new Set([secs[0]]));
      })
      .catch((e) => setErr(e.message));
  }, []);

  // Warn before tab close / reload when unsaved edits exist
  useEffect(() => {
    if (!dirty && !busy) return undefined;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty, busy]);

  if (!cfg) {
    return err ? (
      <div className="alert alert--error" role="alert">
        <IconAlert size={18} />
        <span>{err}</span>
      </div>
    ) : (
      <LoadingState message="Loading form settings…" />
    );
  }

  const sections = [...new Set(data.registry.map((r) => r.section))];

  const edit = (fn) => {
    const c = clone(cfg);
    fn(c);
    setCfg(c);
    setDirty(true);
    setMsg('');
  };
  const fld = (path) => cfg.fields[path] || {};
  const setField = (path, patch) =>
    edit((c) => {
      c.fields[path] = { ...(c.fields[path] || {}), ...patch };
    });

  const toggleGroup = (sec) => {
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(sec)) next.delete(sec);
      else next.add(sec);
      return next;
    });
  };

  const revealGroupForError = (errorText) => {
    const low = String(errorText || '').toLowerCase();
    if (low.includes('additional field') || low.includes('drop-down') || low.startsWith('field ')) {
      setTab('custom');
    } else if (low.includes('document')) {
      setTab('docs');
    } else if (low.includes('department') || low.includes('school')) {
      setTab('depts');
    } else {
      const match = data.registry.find((r) => low.includes(r.label.toLowerCase()));
      if (match) {
        setTab('fields');
        setOpenGroups((prev) => new Set([...prev, match.section]));
      }
    }
  };

  const save = async () => {
    if (busy) return;
    setErr('');
    setMsg('');

    // Client-side checks open the failing tab/group cleanly before sending
    const badCustom = cfg.custom.find((f) => !String(f.label || '').trim());
    if (badCustom) {
      setTab('custom');
      setErr('Every additional field needs a label.');
      return;
    }
    const badSelect = cfg.custom.find((f) => {
      if (f.type !== 'select') return false;
      const opts = String(f._opts ?? (f.options || []).join(', '))
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
      return opts.length < 2;
    });
    if (badSelect) {
      setTab('custom');
      setErr(`Field "${badSelect.label}": a drop-down needs at least two options.`);
      return;
    }
    const badDoc = cfg.customDocs.find((d) => !String(d.label || '').trim());
    if (badDoc) {
      setTab('docs');
      setErr('Every additional document needs a name.');
      return;
    }
    const blankStd = data.registry.find(
      (r) => cfg.fields[r.path]?.label !== undefined && !String(cfg.fields[r.path].label).trim()
    );
    if (blankStd) {
      setTab('fields');
      setOpenGroups((prev) => new Set([...prev, blankStd.section]));
      setErr(`Standard field "${blankStd.label}" label cannot be blank.`);
      return;
    }

    setBusy(true);
    try {
      const send = clone(cfg);
      send.custom = send.custom.map((f) => ({
        ...f,
        options:
          f.type === 'select'
            ? String(f._opts ?? (f.options || []).join(', '))
                .split(',')
                .map((x) => x.trim())
                .filter(Boolean)
            : [],
      }));
      send.depts.add = send.depts.add.map((d) => ({
        ...d,
        specializations: Array.isArray(d.specializations)
          ? d.specializations
          : String(d.specializations || '')
              .split(',')
              .map((x) => x.trim())
              .filter(Boolean),
      }));
      const r = await api('/admin/form-config', { method: 'PUT', body: { config: send } });
      setData(r);
      setCfg(clone(r.config));
      setDirty(false);
      setMsg(
        'Saved. The candidate form now uses these settings. Applications already submitted are not changed.'
      );
    } catch (x) {
      setErr(x.message);
      revealGroupForError(x.message);
    } finally {
      setBusy(false);
    }
  };

  const showSaveBar = dirty || busy;

  return (
    <div className={showSaveBar ? 'admin-ws__cfg-dirty-pad' : undefined}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Application form settings</h1>
          <p className="page-subtitle">
            Rename, hide, or make fields optional, add custom fields and documents, and open or
            close departments. Fields with a lock icon can only be renamed.
          </p>
        </div>
      </div>

      {err && (
        <div className="alert alert--error" role="alert">
          <IconAlert size={18} />
          <span>{err}</span>
        </div>
      )}
      {msg && (
        <div className="alert alert--success" role="status">
          <IconCheck size={18} />
          <span>{msg}</span>
        </div>
      )}

      <div className="tabs" role="tablist" aria-label="Form configuration sections">
        {[
          ['fields', 'Standard fields'],
          ['custom', 'Additional fields'],
          ['docs', 'Documents'],
          ['depts', 'Departments'],
          ['hist', 'History'],
        ].map(([k, l]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            className={`tab-btn${tab === k ? ' tab-btn--active' : ''}`}
            onClick={() => setTab(k)}
          >
            {l}
          </button>
        ))}
      </div>

      {tab === 'fields' && (
        <>
          {sections.map((sec) => {
            const items = data.registry.filter((r) => r.section === sec);
            const isOpen = openGroups.has(sec);
            const panelId = `cfg-sec-${sec.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
            return (
              <section className="admin-ws__cfg-group" key={sec}>
                <button
                  type="button"
                  className="admin-ws__cfg-summary"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => toggleGroup(sec)}
                >
                  <span
                    className={`admin-disclosure-caret${isOpen ? ' open' : ''}`}
                    aria-hidden="true"
                  >
                    &#9654;
                  </span>
                  <span>{sec}</span>
                  <span className="admin-ws__cfg-count">({items.length})</span>
                </button>

                {isOpen && (
                  <div className="admin-ws__cfg-body" id={panelId}>
                    <div className="admin-ws__cfg-table-head" aria-hidden="true">
                      <span>Label shown to candidates</span>
                      <span>Show</span>
                      <span>Required</span>
                    </div>
                    {items.map((r) => {
                      const o = fld(r.path);
                      const hidden = !!o.hidden;
                      const req = o.required !== undefined ? o.required : r.req;
                      const labelVal = o.label ?? r.label;
                      const lockMsg = `${r.label} is protected and can only be renamed`;
                      return (
                        <div className="admin-ws__cfg-row" key={r.path}>
                          <div className="admin-ws__cfg-label-cell">
                            <input
                              type="text"
                              className="cfg-input"
                              aria-label={`Label for ${r.label}`}
                              value={labelVal}
                              onChange={(e) => setField(r.path, { label: e.target.value })}
                            />
                            {r.protected ? (
                              <span
                                className="admin-ws__cfg-lock"
                                title={lockMsg}
                                aria-label={lockMsg}
                                role="img"
                              >
                                <IconLock size={15} />
                              </span>
                            ) : (
                              <span className="admin-ws__cfg-lock" aria-hidden="true" />
                            )}
                          </div>
                          <div className="admin-ws__cfg-check-cell">
                            <input
                              id={`show-${r.path}`}
                              type="checkbox"
                              aria-label={`Show ${labelVal || r.label}${r.protected ? ' (locked)' : ''}`}
                              checked={!hidden}
                              disabled={r.protected}
                              onChange={(e) => setField(r.path, { hidden: !e.target.checked })}
                            />
                            <label className="admin-ws__cfg-check-label" htmlFor={`show-${r.path}`}>
                              Show
                            </label>
                          </div>
                          <div className="admin-ws__cfg-check-cell">
                            <input
                              id={`req-${r.path}`}
                              type="checkbox"
                              aria-label={`Required ${labelVal || r.label}${r.protected ? ' (locked)' : ''}`}
                              checked={!hidden && req}
                              disabled={r.protected || hidden}
                              onChange={(e) => setField(r.path, { required: e.target.checked })}
                            />
                            <label className="admin-ws__cfg-check-label" htmlFor={`req-${r.path}`}>
                              Required
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}

          <section className="surface-card" style={{ marginTop: 16 }}>
            <h2 className="surface-card__title" style={{ marginBottom: 12 }}>
              Sections on the &quot;Projects &amp; patents&quot; step
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {data.sections.map(([k, l]) => (
                <label className="checkbox-row" key={k}>
                  <input
                    type="checkbox"
                    checked={!cfg.sections[k]?.hidden}
                    onChange={(e) =>
                      edit((c) => {
                        c.sections[k] = { hidden: !e.target.checked };
                      })
                    }
                  />
                  <span>Show &quot;{l}&quot;</span>
                </label>
              ))}
            </div>
          </section>
        </>
      )}

      {tab === 'custom' && (
        <section className="surface-card">
          <h2 className="surface-card__title">Additional fields</h2>
          <p className="surface-card__desc" style={{ marginBottom: 16 }}>
            Custom fields appear in an &quot;Additional information&quot; box on the selected step
            and are included in generated PDFs and Master Excel exports.
          </p>
          {cfg.custom.length === 0 && (
            <p className="muted" style={{ fontSize: 14 }}>
              No additional fields yet.
            </p>
          )}
          {cfg.custom.map((f, i) => (
            <div
              className="repeater-item"
              key={f.id || 'n' + i}
              style={f.removed ? { opacity: 0.6 } : undefined}
            >
              <div className="form-grid">
                <div className="field">
                  <label className="field__label">Label</label>
                  <input
                    type="text"
                    className="input"
                    value={f.label}
                    onChange={(e) =>
                      edit((c) => {
                        c.custom[i].label = e.target.value;
                      })
                    }
                  />
                </div>
                <div className="field">
                  <label className="field__label">Type</label>
                  <select
                    className="select"
                    value={f.type}
                    onChange={(e) =>
                      edit((c) => {
                        c.custom[i].type = e.target.value;
                      })
                    }
                  >
                    {data.customTypes.map((t) => (
                      <option key={t} value={t}>
                        {TYPE_NAMES[t]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label className="field__label">Appears on</label>
                  <select
                    className="select"
                    value={f.step}
                    onChange={(e) =>
                      edit((c) => {
                        c.custom[i].step = Number(e.target.value);
                      })
                    }
                  >
                    {Object.entries(data.customSteps).map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
                {f.type === 'select' && (
                  <div className="field col-span-2">
                    <label className="field__label">Options (comma separated)</label>
                    <input
                      type="text"
                      className="input"
                      value={f._opts ?? (f.options || []).join(', ')}
                      onChange={(e) =>
                        edit((c) => {
                          c.custom[i]._opts = e.target.value;
                        })
                      }
                    />
                  </div>
                )}
                <div className="field col-span-2">
                  <label className="field__label">Help text (optional)</label>
                  <input
                    type="text"
                    className="input"
                    value={f.help || ''}
                    onChange={(e) =>
                      edit((c) => {
                        c.custom[i].help = e.target.value;
                      })
                    }
                  />
                </div>
                <label className="checkbox-row" style={{ alignSelf: 'end', minHeight: 46 }}>
                  <input
                    type="checkbox"
                    checked={!!f.required}
                    onChange={(e) =>
                      edit((c) => {
                        c.custom[i].required = e.target.checked;
                      })
                    }
                  />
                  <span>Required</span>
                </label>
              </div>
              <div className="flex-row" style={{ marginTop: 12 }}>
                {f.removed && (
                  <span style={{ color: 'var(--error)', fontSize: 13, fontWeight: 600 }}>
                    Removed from form (existing answers kept)
                  </span>
                )}
                <span className="spacer" />
                {f.id ? (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() =>
                      edit((c) => {
                        c.custom[i].removed = !c.custom[i].removed;
                      })
                    }
                  >
                    {f.removed ? 'Restore' : 'Remove from form'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn--danger btn--sm"
                    onClick={() =>
                      edit((c) => {
                        c.custom.splice(i, 1);
                      })
                    }
                  >
                    <IconTrash size={14} />
                    <span>Discard</span>
                  </button>
                )}
              </div>
            </div>
          ))}
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() =>
              edit((c) => {
                c.custom.push({
                  id: '',
                  label: '',
                  type: 'text',
                  options: [],
                  step: 1,
                  required: false,
                  help: '',
                });
              })
            }
          >
            <IconPlus size={16} />
            <span>Add a field</span>
          </button>
        </section>
      )}

      {tab === 'docs' && (
        <>
          <section className="surface-card">
            <h2 className="surface-card__title" style={{ marginBottom: 12 }}>
              Standard documents
            </h2>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Name shown to candidates</th>
                    <th style={{ width: 90 }}>Show</th>
                  </tr>
                </thead>
                <tbody>
                  {data.docMeta.map((d) => {
                    const labelVal = cfg.docs[d.key]?.label ?? d.label;
                    return (
                      <tr key={d.key}>
                        <td>
                          <div className="flex-row" style={{ flexWrap: 'nowrap', gap: 8 }}>
                            <input
                              type="text"
                              className="cfg-input"
                              aria-label={`Document name for ${d.label}`}
                              value={labelVal}
                              onChange={(e) =>
                                edit((c) => {
                                  c.docs[d.key] = { ...(c.docs[d.key] || {}), label: e.target.value };
                                })
                              }
                            />
                            {d.protected && (
                              <span
                                title="Protected document (rename only)"
                                aria-label="Protected document (rename only)"
                                role="img"
                                style={{ color: 'var(--text-muted)', display: 'inline-flex' }}
                              >
                                <IconLock size={15} />
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Show document ${labelVal || d.label}${d.protected ? ' (locked)' : ''}`}
                            checked={!cfg.docs[d.key]?.hidden}
                            disabled={d.protected}
                            onChange={(e) =>
                              edit((c) => {
                                c.docs[d.key] = {
                                  ...(c.docs[d.key] || {}),
                                  hidden: !e.target.checked,
                                };
                              })
                            }
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="field__hint" style={{ marginTop: 10, marginBottom: 0 }}>
              Conditional documents appear automatically when relevant entries are filled. Hiding a
              document removes it for all applicants.
            </p>
          </section>

          <section className="surface-card">
            <h2 className="surface-card__title" style={{ marginBottom: 12 }}>
              Additional documents
            </h2>
            {cfg.customDocs.length === 0 && (
              <p className="muted" style={{ fontSize: 14 }}>
                No additional documents yet.
              </p>
            )}
            {cfg.customDocs.map((d, i) => (
              <div
                className="repeater-item"
                key={d.key || 'n' + i}
                style={d.removed ? { opacity: 0.6 } : undefined}
              >
                <div className="form-grid form-grid--2">
                  <div className="field col-span-full">
                    <label className="field__label">Document name</label>
                    <input
                      type="text"
                      className="input"
                      value={d.label}
                      onChange={(e) =>
                        edit((c) => {
                          c.customDocs[i].label = e.target.value;
                        })
                      }
                    />
                  </div>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={!!d.required}
                      onChange={(e) =>
                        edit((c) => {
                          c.customDocs[i].required = e.target.checked;
                        })
                      }
                    />
                    <span>Mandatory for all candidates</span>
                  </label>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={!!d.multi}
                      onChange={(e) =>
                        edit((c) => {
                          c.customDocs[i].multi = e.target.checked;
                        })
                      }
                    />
                    <span>Allow several files</span>
                  </label>
                </div>
                <div className="flex-row" style={{ marginTop: 12 }}>
                  <span className="spacer" />
                  {d.key ? (
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() =>
                        edit((c) => {
                          c.customDocs[i].removed = !c.customDocs[i].removed;
                        })
                      }
                    >
                      {d.removed ? 'Restore' : 'Remove from form'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn--danger btn--sm"
                      onClick={() =>
                        edit((c) => {
                          c.customDocs.splice(i, 1);
                        })
                      }
                    >
                      <IconTrash size={14} />
                      <span>Discard</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() =>
                edit((c) => {
                  c.customDocs.push({ key: '', label: '', required: false, multi: false });
                })
              }
            >
              <IconPlus size={16} />
              <span>Add a document</span>
            </button>
          </section>
        </>
      )}

      {tab === 'depts' && (
        <>
          <section className="surface-card">
            <h2 className="surface-card__title">Departments</h2>
            <p className="surface-card__desc" style={{ marginBottom: 16 }}>
              Uncheck a department to close it for new applications (existing applications are kept).
            </p>
            {data.schools.map((s) => (
              <div key={s.id} style={{ marginBottom: 16 }}>
                <strong style={{ display: 'block', marginBottom: 6 }}>{s.name}</strong>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingLeft: 12 }}>
                  {s.departments.map((d) => {
                    const key = `${s.id}|${d.name}`;
                    const hidden = cfg.depts.hide.includes(key);
                    return (
                      <div className="flex-row" key={d.name}>
                        <label className="checkbox-row">
                          <input
                            type="checkbox"
                            checked={!hidden}
                            onChange={(e) =>
                              edit((c) => {
                                c.depts.hide = e.target.checked
                                  ? c.depts.hide.filter((x) => x !== key)
                                  : [...c.depts.hide, key];
                              })
                            }
                          />
                          <span>{d.name}</span>
                        </label>
                        {d.added && <StatusBadge value="Added" />}
                        {d.added && (
                          <button
                            type="button"
                            className="btn btn--danger btn--sm"
                            onClick={() =>
                              edit((c) => {
                                c.depts.add = c.depts.add.filter(
                                  (x) => !(x.school === s.id && x.name === d.name)
                                );
                                c.depts.hide = c.depts.hide.filter((x) => x !== key);
                              })
                            }
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {cfg.depts.add
                    .filter((d) => d.school === s.id && !s.departments.some((x) => x.name === d.name))
                    .map((d) => (
                      <span key={d.name} className="muted text-sm">
                        New (unsaved): {d.name}
                      </span>
                    ))}
                </div>
              </div>
            ))}
          </section>

          <section className="surface-card">
            <h2 className="surface-card__title" style={{ marginBottom: 14 }}>
              Add a department
            </h2>
            <div className="form-grid form-grid--2">
              <div className="field">
                <label className="field__label">School</label>
                <select
                  className="select"
                  value={nd.school}
                  onChange={(e) => {
                    const nextSchool = e.target.value;
                    const ugcOnly = ['SSM', 'SHSS', 'SDA'].includes(nextSchool);
                    setNd({
                      ...nd,
                      school: nextSchool,
                      track: ugcOnly ? 'general' : nd.track,
                    });
                  }}
                >
                  <option value="">— select —</option>
                  {data.schools.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field__label">Department name</label>
                <input
                  type="text"
                  className="input"
                  value={nd.name}
                  onChange={(e) => setNd({ ...nd, name: e.target.value })}
                />
              </div>
              <div className="field">
                <label className="field__label">Eligibility rules to apply</label>
                <select
                  className="select"
                  value={['SSM', 'SHSS', 'SDA'].includes(nd.school) ? 'general' : nd.track}
                  disabled={['SSM', 'SHSS', 'SDA'].includes(nd.school)}
                  onChange={(e) => setNd({ ...nd, track: e.target.value })}
                >
                  <option value="general">UGC Rules only (Science / Humanities / Design &amp; Art)</option>
                  <option value="engineering">Engineering (AICTE Norms 2019)</option>
                </select>
                {['SSM', 'SHSS', 'SDA'].includes(nd.school) && (
                  <span className="field__hint">
                    This school uses UGC Regulations 2018 only.
                  </span>
                )}
              </div>
              <div className="field">
                <label className="field__label">Specializations (optional, comma separated)</label>
                <input
                  type="text"
                  className="input"
                  value={nd.specializations}
                  onChange={(e) => setNd({ ...nd, specializations: e.target.value })}
                />
              </div>
            </div>
            <button
              type="button"
              className="btn btn--secondary"
              style={{ marginTop: 16 }}
              disabled={!nd.school || nd.name.trim().length < 2}
              onClick={() => {
                edit((c) => {
                  c.depts.add.push({
                    school: nd.school,
                    name: nd.name.trim(),
                    track: nd.track,
                    specializations: nd.specializations,
                  });
                });
                setNd({ school: '', name: '', track: 'general', specializations: '' });
              }}
            >
              <IconPlus size={16} />
              <span>Add department</span>
            </button>
          </section>
        </>
      )}

      {tab === 'hist' && (
        <section className="surface-card">
          <h2 className="surface-card__title">Saved versions</h2>
          <p className="surface-card__desc" style={{ marginBottom: 14 }}>
            Loading a saved version places it in the editor; press &quot;Save changes&quot; to apply.
          </p>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Saved at</th>
                  <th>Saved by</th>
                  <th style={{ width: 100 }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.history.map((h) => (
                  <tr key={h.id}>
                    <td>{new Date(h.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                    <td>{h.by_user}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={async () => {
                          try {
                            const c = await api('/admin/form-config/history/' + h.id);
                            setCfg(
                              clone({
                                fields: {},
                                sections: {},
                                custom: [],
                                docs: {},
                                customDocs: [],
                                depts: { add: [], hide: [] },
                                ...c,
                              })
                            );
                            setDirty(true);
                            setTab('fields');
                            setMsg('Version loaded into the editor. Press Save changes to apply it.');
                          } catch (e) {
                            setErr(e.message || 'Could not load saved version.');
                          }
                        }}
                      >
                        Load
                      </button>
                    </td>
                  </tr>
                ))}
                {!data.history.length && (
                  <tr>
                    <td colSpan={3} className="muted" style={{ textAlign: 'center', padding: 24 }}>
                      No changes saved yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {showSaveBar && (
        <div className="sticky-savebar" role="region" aria-label="Unsaved form settings">
          <button
            type="button"
            className="btn btn--success"
            disabled={busy || !dirty}
            onClick={save}
          >
            <IconCheck size={16} />
            <span>{busy ? 'Saving…' : 'Save changes'}</span>
          </button>
          <span style={{ color: 'var(--warning)', fontSize: 14, fontWeight: 500 }}>
            {busy ? 'Saving changes…' : 'You have unsaved changes.'}
          </span>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            disabled={busy}
            onClick={() => {
              setCfg(clone(data.config));
              setDirty(false);
              setErr('');
            }}
          >
            Discard
          </button>
        </div>
      )}
    </div>
  );
}
