// Two separate sign-ins: staff (admin/recruiter token) and candidates (email-code token)
const A = 'despu_admin_token';
const S = 'despu_staff';
const C = 'despu_cand_token';
const CE = 'despu_cand_email';

export const getToken = () => localStorage.getItem(A);
export const setToken = (t) =>
  t ? localStorage.setItem(A, t) : (localStorage.removeItem(A), localStorage.removeItem(S));
export const getStaff = () => {
  try {
    return JSON.parse(localStorage.getItem(S));
  } catch {
    return null;
  }
};
export const setStaff = (s) => localStorage.setItem(S, JSON.stringify(s));
export const getCand = () => ({ token: localStorage.getItem(C), email: localStorage.getItem(CE) });
export const setCand = (token, email) =>
  token
    ? (localStorage.setItem(C, token), localStorage.setItem(CE, email))
    : (localStorage.removeItem(C), localStorage.removeItem(CE));

function handleUnauthorized(path, admin) {
  if (admin && !path.includes('login')) {
    const role = getStaff()?.role;
    setToken(null);
    location.href = role === 'admin' ? '/admin/login' : '/recruiter/login';
  } else if (!admin && (path.startsWith('/me') || path === '/applications')) {
    setCand(null);
    location.href = '/';
  }
}

export async function api(path, { method = 'GET', body, form } = {}) {
  const admin = path.startsWith('/admin');
  const headers = {};
  const t = admin ? getToken() : getCand().token;
  if (t) headers.authorization = 'Bearer ' + t;
  if (body) headers['content-type'] = 'application/json';
  const r = await fetch('/api' + path, {
    method,
    headers,
    body: form || (body ? JSON.stringify(body) : undefined),
  });
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('json') ? await r.json() : null;
  if (r.status === 401) handleUnauthorized(path, admin);
  if (!r.ok) {
    const e = new Error(data?.error || data?.errors?.[0] || r.statusText);
    e.status = r.status;
    e.errors = data?.errors;
    e.errorSteps = data?.errorSteps;
    e.data = data;
    throw e;
  }
  return data;
}

// Authenticated file downloads via Authorization header + Blob URL (never puts JWT in URL query strings)
async function fetchProtectedFile(path, { admin, filename, openInTab = false, throwOnError = false }) {
  const headers = {};
  const t = admin ? getToken() : getCand().token;
  if (t) headers.authorization = 'Bearer ' + t;

  const r = await fetch('/api' + path, { headers });
  if (r.status === 401) {
    handleUnauthorized(path, admin);
    if (throwOnError) throw new Error('Your session has expired. Please sign in again.');
    return;
  }
  if (!r.ok) {
    let msg = `Download failed (${r.status})`;
    try {
      const data = await r.json();
      msg = data?.error || msg;
    } catch {
      /* non-JSON error body */
    }
    throw new Error(msg);
  }

  const blob = await r.blob();
  const url = URL.createObjectURL(blob);
  if (openInTab) {
    const win = window.open(url, '_blank', 'noopener,noreferrer');
    if (!win) {
      const a = document.createElement('a');
      a.href = url;
      a.download = filename || 'document';
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } else {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'download';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}

/**
 * Resolve a short-lived signed URL for Cloudinary-hosted assets and open/download directly.
 * Falls back cleanly to authenticated backend streaming for legacy local files.
 */
async function openOrDownloadViaSignedUrl(
  basePath,
  { admin, filename, openInTab = false, throwOnError = false }
) {
  const disposition = openInTab ? 'inline' : 'attachment';
  const [pathname, existingQuery] = basePath.split('?');
  const urlEndpoint = `${pathname}/url?disposition=${disposition}`;
  const fallbackPath = existingQuery
    ? `${pathname}?${existingQuery}`
    : `${pathname}${disposition === 'inline' ? '?disposition=inline' : ''}`;

  try {
    const meta = await api(urlEndpoint);
    if (meta?.url) {
      if (openInTab) {
        const win = window.open(meta.url, '_blank', 'noopener,noreferrer');
        if (!win) {
          const a = document.createElement('a');
          a.href = meta.url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          document.body.appendChild(a);
          a.click();
          a.remove();
        }
      } else {
        const a = document.createElement('a');
        a.href = meta.url;
        a.download = filename || meta.filename || 'download';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      return;
    }
    await fetchProtectedFile(meta?.proxyPath || fallbackPath, {
      admin,
      filename,
      openInTab,
      throwOnError,
    });
  } catch (err) {
    if (err?.status === 404 || err?.status === 401 || err?.status === 403) {
      throw err;
    }
    await fetchProtectedFile(fallbackPath, {
      admin,
      filename,
      openInTab,
      throwOnError,
    });
  }
}

export async function fetchProtectedBlob(path, { admin = true } = {}) {
  const headers = {};
  const t = admin ? getToken() : getCand().token;
  if (t) headers.authorization = 'Bearer ' + t;
  const r = await fetch('/api' + path, { headers });
  if (r.status === 401) {
    handleUnauthorized(path, admin);
    throw new Error('Your session has expired. Please sign in again.');
  }
  if (!r.ok) {
    let msg = `Preview failed (${r.status})`;
    try {
      const data = await r.json();
      msg = data?.error || msg;
    } catch {
      /* non-JSON error body */
    }
    throw new Error(msg);
  }
  return r.blob();
}

export const openAdminFile = (path, filename) =>
  fetchProtectedFile(path, { admin: true, filename, openInTab: true }).catch((e) => alert(e.message));

export const openAdminDocument = (path, filename) =>
  openOrDownloadViaSignedUrl(path, { admin: true, filename, openInTab: true }).catch((e) =>
    alert(e.message)
  );

export const downloadAdminFile = (path, filename, opts = {}) => {
  const promise = fetchProtectedFile(path, {
    admin: true,
    filename,
    openInTab: false,
    throwOnError: !!opts.throwOnError,
  });
  return opts.throwOnError ? promise : promise.catch((e) => alert(e.message));
};

export const downloadAdminDocument = (path, filename, opts = {}) => {
  const promise = openOrDownloadViaSignedUrl(path, {
    admin: true,
    filename,
    openInTab: false,
    throwOnError: !!opts.throwOnError,
  });
  return opts.throwOnError ? promise : promise.catch((e) => alert(e.message));
};

export const replaceAdminDocument = (docId, file) => {
  const form = new FormData();
  form.append('file', file);
  return api(`/admin/documents/${docId}`, { method: 'PUT', form });
};

export const deleteAdminDocument = (docId) =>
  api(`/admin/documents/${docId}`, { method: 'DELETE' });

export const openCandidateFile = (path, filename) =>
  openOrDownloadViaSignedUrl(path, { admin: false, filename, openInTab: true }).catch((e) =>
    alert(e.message)
  );

export const downloadCandidateFile = (path, filename) =>
  openOrDownloadViaSignedUrl(path, { admin: false, filename, openInTab: false }).catch((e) =>
    alert(e.message)
  );
