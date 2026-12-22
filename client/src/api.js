// Two separate sign-ins: recruiters (admin token) and candidates (email-code token)
const A = 'despu_admin_token', S = 'despu_staff', C = 'despu_cand_token', CE = 'despu_cand_email';
export const getToken = () => localStorage.getItem(A);
export const setToken = (t) => (t ? localStorage.setItem(A, t) : (localStorage.removeItem(A), localStorage.removeItem(S)));
export const getStaff = () => { try { return JSON.parse(localStorage.getItem(S)); } catch { return null; } };
export const setStaff = (s) => localStorage.setItem(S, JSON.stringify(s));
export const getCand = () => ({ token: localStorage.getItem(C), email: localStorage.getItem(CE) });
export const setCand = (token, email) => (token ? (localStorage.setItem(C, token), localStorage.setItem(CE, email)) : (localStorage.removeItem(C), localStorage.removeItem(CE)));

export async function api(path, { method = 'GET', body, form } = {}) {
  const admin = path.startsWith('/admin');
  const headers = {};
  const t = admin ? getToken() : getCand().token;
  if (t) headers.authorization = 'Bearer ' + t;
  if (body) headers['content-type'] = 'application/json';
  const r = await fetch('/api' + path, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('json') ? await r.json() : null;
  if (r.status === 401) {
    if (admin && !path.includes('login')) { const role = getStaff()?.role; setToken(null); location.href = role === 'admin' ? '/admin/login' : '/recruiter/login'; }
    else if (!admin && (path.startsWith('/me') || path === '/applications')) { setCand(null); location.href = '/'; }
  }
  if (!r.ok) { const e = new Error(data?.error || data?.errors?.[0] || r.statusText); e.errors = data?.errors; throw e; }
  return data;
}
// URLs for downloads (token in the query because <a> cannot send headers)
export const dl = (path, params = {}) => '/api' + path + '?' + new URLSearchParams({ ...params, token: getToken() || '' }).toString();
export const cdl = (path) => '/api' + path + '?token=' + encodeURIComponent(getCand().token || '');
