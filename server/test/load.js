// Load test: node test/load.js <total> <concurrency>   (server must be running; use a throw-away STORAGE_DIR)
import crypto from 'node:crypto';
const B = process.env.API || 'http://localhost:4000';
const [N, C] = [Number(process.argv[2] || 100), Number(process.argv[3] || 50)];
const FILE = crypto.randomBytes(300 * 1024); // 300 KB per document
const pdf = () => new Blob([Buffer.concat([Buffer.from('%PDF-1.4\n'), FILE])], { type: 'application/pdf' });
const png = () => new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')], { type: 'image/png' });
const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const pan = (i) => L[i % 26] + L[Math.floor(i / 26) % 26] + L[Math.floor(i / 676) % 26] + 'AA' + String(1000 + (i % 9000)) + L[(i * 7) % 26];
const edu = (p) => ({ degree: 'M.Tech.', discipline: 'CSE', institute: 'COEP', university: 'SPPU', board: 'B', year: '2005', marks: p, outOf: 100, percentage: p, class: 'First Class' });
const mk = (i) => ({ school: 'SET', department: 'Computer Science', post: 'Associate Professor',
  personal: { firstName: 'Load', middleName: '', surname: 'User' + i, fullName: 'Load User' + i, dob: '1980-05-10', mobile1: '9876543210', mobile2: '', email: `load${i}@example.com`, religion: 'Hindu', category: 'Open', caste: '', pan: pan(i), aadhaar: '123412341234', addressCorr: 'Pune', addressPerm: 'Pune' },
  education: { ssc: edu(85), hsc: edu(80), ug: edu(70), pg: edu(72), phd: { status: 'Awarded', subject: 'CS', institute: 'IIT', university: 'IIT', awardDate: '2015-06-01' }, netSet: { status: 'None' } },
  experience: [{ type: 'Teaching', designation: 'Associate Professor', organization: 'COEP', orgType: 'College', from: '2008-07-01', current: true }],
  publications: { journal: { scopus: 12, wos: 6, ugc: 2, nonIndexed: 1 }, conference: { intl: { count: 5, scopus: true, scopusCount: 4 }, national: { count: 3, scopus: false, scopusCount: '' } }, quartile: { q1: 2, q2: 4, q3: 3, q4: 1 }, uniqueQualifyingJournals: 14, citations: 420, hIndex: 11, i10Index: 13, scholarLink: '', wosLink: '', scopusLink: '' },
  projects: [{ title: 'P', organization: 'DST', level: 'National', amount: 100, durationMonths: 12, role: 'PI' }], patents: [], responsibilities: [] });
async function login(email) {
  await fetch(B + '/api/auth/request-code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) });
  const r = await fetch(B + '/api/auth/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, code: '123456' }) });
  return (await r.json()).token;
}
async function one(i) {
  const f = new FormData(); f.append('data', JSON.stringify(mk(i)));
  for (const k of ['resume', 'ssc', 'hsc', 'ug', 'pg', 'aadhaar', 'pan', 'phd', 'experience', 'publications', 'projects']) f.append(k, pdf(), k + '.pdf');
  f.append('photo', png(), 'p.png');
  const tok = await login(`load${i}@example.com`);
  const t = Date.now();
  try { const r = await fetch(B + '/api/applications', { method: 'POST', body: f, headers: { authorization: 'Bearer ' + tok } }); await r.text(); return [r.status, Date.now() - t]; } catch (e) { return ['ERR ' + e.cause?.code, Date.now() - t]; }
}
const res = []; let next = 0; const t0 = Date.now();
await Promise.all(Array.from({ length: C }, async () => { while (next < N) res.push(await one(next++)); }));
const ok = res.filter((r) => r[0] === 200).length, lat = res.map((r) => r[1]).sort((a, b) => a - b);
const bad = {}; res.filter((r) => r[0] !== 200).forEach((r) => (bad[r[0]] = (bad[r[0]] || 0) + 1));
console.log(`total ${N}, concurrency ${C}: ok ${ok}, failed ${N - ok} ${JSON.stringify(bad)}; wall ${((Date.now() - t0) / 1000).toFixed(1)}s; latency p50 ${lat[Math.floor(lat.length / 2)]}ms p95 ${lat[Math.floor(lat.length * 0.95)]}ms max ${lat.at(-1)}ms`);
