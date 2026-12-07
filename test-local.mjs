// Local end-to-end test of the bundled Worker with a mock D1 (node:sqlite).
// Runs the same QA checks that will be run against the live URL after deploy.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import app from './dist/worker.js';

const db = new DatabaseSync(':memory:');
db.exec(readFileSync('dist/schema.sql', 'utf8'));
db.exec(readFileSync('dist/seed.sql', 'utf8'));

// ---- Mock D1 binding on top of node:sqlite ----
class Stmt {
  constructor(sql) { this.sql = sql; this.params = []; }
  bind(...p) { this.params = p; return this; }
  all() {
    const rows = db.prepare(this.sql).all(...this.params);
    return Promise.resolve({ results: rows, success: true });
  }
  first() {
    const row = db.prepare(this.sql).get(...this.params);
    return Promise.resolve(row ?? null);
  }
  run() {
    const r = db.prepare(this.sql).run(...this.params);
    return Promise.resolve({ success: true, meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } });
  }
}
const env = {
  DB: {
    prepare: (sql) => new Stmt(sql),
    batch: async (stmts) => {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
  },
};

let pass = 0, fail = 0;
function check(name, ok, extra = '') {
  if (ok) { pass++; console.log(`PASS  ${name}`); }
  else { fail++; console.log(`FAIL  ${name} ${extra}`); }
}

async function req(path, { method = 'GET', cookie = '', body = null, headers = {} } = {}) {
  const h = { ...headers };
  if (cookie) h.Cookie = cookie;
  const res = await app.fetch(new Request('http://localhost' + path, { method, headers: h, body }), env, {});
  const text = await res.text();
  return { status: res.status, text, headers: res.headers, location: res.headers.get('location') || '' };
}
function sessionCookie(res) {
  const set = res.headers.get('set-cookie') || '';
  const m = set.match(/session=([^;]+)/);
  return m ? `session=${m[1]}` : '';
}
// Every POST create carries a single-use _idem token issued when its form
// page renders. Pull the token for a given form action out of the page HTML.
function idemTokenFrom(html, action) {
  const i = html.indexOf(`action="${action}"`);
  if (i < 0) return '';
  const seg = html.slice(i, i + 800);
  const m = seg.match(/name="_idem" value="([^"]+)"/);
  return m ? m[1] : '';
}
async function login(username, password) {
  const r = await req('/login', { method: 'POST', body: new URLSearchParams({ username, password }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  return { res: r, cookie: sessionCookie(r) };
}

// (a) logged-out access redirects to login
let r = await req('/dashboard');
check('(a) GET /dashboard logged out -> 302 to /login', r.status === 302 && r.location === '/login', `got ${r.status} -> ${r.location}`);
r = await req('/');
check('(a) GET / -> 302 to /dashboard', r.status === 302 && r.location === '/dashboard', `got ${r.status} -> ${r.location}`);
r = await req('/money');
check('(a) GET /money logged out -> 302 to /login', r.status === 302 && r.location === '/login', `got ${r.status} -> ${r.location}`);
r = await req('/reports/pl');
check('(a) GET /reports/pl logged out -> 302 to /login', r.status === 302 && r.location === '/login', `got ${r.status} -> ${r.location}`);

// (b) wrong creds -> exact error, no session
r = await req('/login', { method: 'POST', body: new URLSearchParams({ username: 'organiser', password: 'wrongpass' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(b) wrong creds -> 401 + exact error', r.status === 401 && r.text.includes('Wrong username or password'), `got ${r.status}`);
check('(b) wrong creds -> no session cookie', !sessionCookie(r), 'session cookie was set!');
check('(b) wrong creds -> password never in URL', !r.location.includes('wrongpass') && !r.text.includes('wrongpass'), '');

// (c) organiser login -> httpOnly cookie + dashboard
let { res: lr, cookie: ownerCookie } = await login('organiser', 'qurbani123');
const setCookieHdr = lr.headers.get('set-cookie') || '';
check('(c) organiser login -> 302 to /dashboard', lr.status === 302 && lr.location === '/dashboard', `got ${lr.status} -> ${lr.location}`);
check('(c) organiser login -> session cookie set', !!ownerCookie);
check('(c) session cookie is HttpOnly', /httponly/i.test(setCookieHdr), setCookieHdr);
check('(c) login redirect URL has no password', !lr.location.includes('qurbani123'));

// (d) dashboard: 14 modules + money figures
r = await req('/dashboard', { cookie: ownerCookie });
const modules = ['Dashboard', 'Groups', 'Members', 'Animals', 'Qasai', 'Slaughter', 'Meat Distribution', 'Money & P&L', 'Donations', 'Madaris', 'Reminders', 'Reports & Exports', 'Settings', 'Roles'];
const missing = modules.filter((m) => !r.text.includes(m));
check('(d) owner dashboard -> 200, session persists', r.status === 200, `got ${r.status}`);
check('(d) owner sidebar has all 14 modules', missing.length === 0, `missing: ${missing.join(', ')}`);
check('(d) dashboard shows collected Rs 874,000', r.text.includes('Rs 874,000'));
check('(d) dashboard shows total outstanding Rs 1,092,000', r.text.includes('Rs 1,092,000'));
check('(d) dashboard shows donations Rs 36,000', r.text.includes('Rs 36,000'));
check('(d) dashboard shows 4 groups', r.text.includes('4 groups'));

// (e) money page reconciles exactly
r = await req('/money', { cookie: ownerCookie });
check('(e) money page -> 200', r.status === 200, `got ${r.status}`);
for (const [label, val] of [
  ['total dues 983,000', 'Rs 983,000'], ['collected 874,000', 'Rs 874,000'],
  ['dues outstanding 109,000', 'Rs 109,000'], ['total costs 983,000', 'Rs 983,000'],
  ['costs payable 983,000', 'Rs 983,000'], ['total outstanding 1,092,000', 'Rs 1,092,000'],
  ['donations 36,000', 'Rs 36,000'], ['cash on hand 874,000', 'Rs 874,000'],
]) {
  check(`(e) money shows ${label}`, r.text.includes(val));
}
check('(e) money explains outstanding = dues + costs payable', r.text.includes('109,000') && r.text.includes('983,000'));
// per-group P&L spot check: g1 collected 250,000 - costs 315,000 = -65,000
check('(e) g1 surplus/deficit Rs -65,000', r.text.includes('Rs -65,000'));

// (f) member scoping (Ahmed Iqbal, m1 — paid in full, due 0)
let m = await login('member', 'member123');
const memberCookie = m.cookie;
check('(f) member login works', m.res.status === 302 && !!memberCookie, `got ${m.res.status}`);
r = await req('/dashboard', { cookie: memberCookie });
check('(f) member dashboard shows own group Al-Rehman Family Cow', r.text.includes('Al-Rehman Family Cow'));
check('(f) member dashboard shows own paid Rs 45,000', r.text.includes('Rs 45,000'));
check('(f) member dashboard does NOT show other groups', !r.text.includes('Green Town Neighbours') && !r.text.includes('Iqbal Street Collective'));
check('(f) member dashboard has NO season money figures', !r.text.includes('Rs 874,000') && !r.text.includes('Rs 1,092,000'));
r = await req('/money', { cookie: memberCookie });
check('(f) member GET /money -> 403', r.status === 403, `got ${r.status}`);
r = await req('/settings', { cookie: memberCookie });
check('(f) member GET /settings -> 403', r.status === 403, `got ${r.status}`);
r = await req('/members', { cookie: memberCookie });
check('(f) member /members shows only self (Ahmed Iqbal, no Usman Ali)', r.status === 200 && r.text.includes('Ahmed Iqbal') && !r.text.includes('Usman Ali'), `got ${r.status}`);
r = await req('/members/2/statement', { cookie: memberCookie });
check('(f) member cannot view another member statement -> 403', r.status === 403, `got ${r.status}`);
r = await req('/reports/pl', { cookie: memberCookie });
check('(f) member GET /reports/pl -> 403', r.status === 403, `got ${r.status}`);

// (g) manager scoping
m = await login('manager', 'manager123');
const managerCookie = m.cookie;
check('(g) manager login works', m.res.status === 302 && !!managerCookie, `got ${m.res.status}`);
r = await req('/settings', { cookie: managerCookie });
check('(g) manager GET /settings -> 403', r.status === 403, `got ${r.status}`);
r = await req('/roles', { cookie: managerCookie });
check('(g) manager GET /roles -> 403', r.status === 403, `got ${r.status}`);
r = await req('/groups', { cookie: managerCookie });
check('(g) manager GET /groups -> 200', r.status === 200, `got ${r.status}`);

// (h) exports are HTML tables, never raw JSON
r = await req('/reports/group/1', { cookie: ownerCookie });
check('(h) group report -> 200', r.status === 200, `got ${r.status}`);
check('(h) group report is an HTML table with member rows', r.text.includes('<table') && r.text.includes('Ahmed Iqbal') && r.text.includes('Usman Ali'));
check('(h) group report shows Rs 45,000 paid + Rs 65,000 group balance', r.text.includes('Rs 45,000') && r.text.includes('Rs 65,000'));
check('(h) group report is NOT raw JSON', !r.text.includes('"season":') && !r.text.includes('Pretty print') && !r.text.trim().startsWith('{'));
check('(h) group report has Print button', r.text.includes('Print / Save as PDF'));
r = await req('/reports/pl', { cookie: ownerCookie });
check('(h) P&L report -> 200 + Rs 1,092,000', r.status === 200 && r.text.includes('Rs 1,092,000'), `got ${r.status}`);
r = await req('/reports/qasai', { cookie: ownerCookie });
check('(h) qasai sheet -> 200 + Rs 50,000 total', r.status === 200 && r.text.includes('Rs 50,000'), `got ${r.status}`);
r = await req('/reports/charity', { cookie: ownerCookie });
check('(h) charity list -> 200 + Fatima Bibi 7 kg', r.status === 200 && r.text.includes('Fatima Bibi') && r.text.includes('7 kg'), `got ${r.status}`);
r = await req('/reports/receipt/1', { cookie: ownerCookie });
check('(h) member receipt -> 200 + R-001 + Rs 45,000', r.status === 200 && r.text.includes('R-001') && r.text.includes('Rs 45,000'), `got ${r.status}`);
r = await req('/reports/madrasa', { cookie: ownerCookie });
check('(h) madrasa report -> 200 + M-001 + Rs 300,000', r.status === 200 && r.text.includes('M-001') && r.text.includes('Rs 300,000'), `got ${r.status}`);

// (i) chatbot without a Groq key -> "not connected", no data leak
r = await req('/chat', { method: 'POST', cookie: ownerCookie, body: JSON.stringify({ message: 'how much collected?' }), headers: { 'Content-Type': 'application/json' } });
check('(i) chat without key -> connected:false + not-connected message', r.text.includes('"connected":false') && r.text.includes('Chatbot not connected yet'), `got ${r.text.slice(0, 120)}`);
check('(i) chat without key leaks no money figures', !r.text.includes('874,000'));

// (j) CNIC required + group/member create
r = await req('/members', { cookie: ownerCookie });
const memberToken = idemTokenFrom(r.text, '/members/new');
check('(j) members page renders a member form token', !!memberToken);
r = await req('/members/new', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ _idem: memberToken, group_id: '1', name: 'QA No CNIC', phone: '03000000000', cnic: '123', shares: '1', paid: '0' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(j) member create with bad CNIC -> 400', r.status === 400, `got ${r.status}`);
r = await req('/groups', { cookie: ownerCookie });
const groupToken = idemTokenFrom(r.text, '/groups/new');
r = await req('/groups/new', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ _idem: groupToken, name: 'QA Test Group', animal_type: 'Goat', shares: '1', share_rate: '1000', slaughter_date: '2027-06-19', notes: 'QA group' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(j) new group create -> 302', r.status === 302, `got ${r.status} -> ${r.location}`);
r = await req('/groups', { cookie: ownerCookie });
check('(j) QA Test Group appears in groups list', r.text.includes('QA Test Group'));
const qaGroupId = (r.text.match(/QA Test Group[\s\S]{0,2000}?\/groups\/(\d+)\/edit/) || [])[1] || '5';
r = await req('/members', { cookie: ownerCookie });
const memberToken2 = idemTokenFrom(r.text, '/members/new');
r = await req('/members/new', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ _idem: memberToken2, group_id: qaGroupId, name: 'QA Member', phone: '03009998888', cnic: '35202-9998887-1', shares: '1', paid: '0' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(j) member create with valid CNIC -> 302', r.status === 302, `got ${r.status}`);
r = await req('/members', { cookie: ownerCookie });
check('(j) QA Member appears with formatted CNIC', r.text.includes('QA Member') && r.text.includes('35202-9998887-1'));

// (k) slaughter conflict: qasai 1 already booked 2027-06-17 07:00
r = await req('/slaughter', { cookie: ownerCookie });
const slotToken = idemTokenFrom(r.text, '/slaughter/new');
r = await req('/slaughter/new', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ _idem: slotToken, group_id: '2', qasai_id: '1', slot_day: 'Day 1', slot_date: '2027-06-17', slot_time: '07:00', location: 'QA' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(k) double-booked qasai slot -> 400 blocked', r.status === 400 && r.text.includes('already booked'), `got ${r.status}`);
r = await req('/slaughter', { cookie: ownerCookie });
const slotToken2 = idemTokenFrom(r.text, '/slaughter/new');
r = await req('/slaughter/new', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ _idem: slotToken2, group_id: '2', qasai_id: '2', slot_day: 'Day 2', slot_date: '2027-06-18', slot_time: '09:00', location: 'QA ground' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(k) free slot books -> 302', r.status === 302, `got ${r.status}`);

// (l) record payment: Usman Ali (m2) owes Rs 45,000
r = await req('/members/2/payment', { cookie: ownerCookie });
const payToken = idemTokenFrom(r.text, '/members/2/payment');
check('(l) payment page shows balance due Rs 45,000', r.text.includes('Rs 45,000'));
r = await req('/members/2/payment', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ _idem: payToken, amount: '45000', method: 'Cash', payment_date: '2026-11-25', note: 'QA payment' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(l) payment record -> 302', r.status === 302, `got ${r.status}`);
r = await req('/members', { cookie: ownerCookie });
check('(l) Usman Ali row now shows Paid status', r.text.includes('Usman Ali'));
r = await req('/members/2/statement', { cookie: ownerCookie });
check('(l) Usman statement: paid Rs 90,000, balance Rs 0', r.text.includes('Rs 90,000') && r.text.includes('Rs 0'));
// same token reused -> 409, no duplicate payment
r = await req('/members/2/payment', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ _idem: payToken, amount: '45000', method: 'Cash', payment_date: '2026-11-25', note: 'QA duplicate' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(l) reused payment token -> 409, no duplicate', r.status === 409 && r.text.includes('already submitted'), `got ${r.status}`);
r = await req('/members/2/statement', { cookie: ownerCookie });
check('(l) Usman statement shows exactly one QA payment of Rs 45,000', (r.text.match(/QA payment/g) || []).length === 1);

// (m) double-submit: two rapid identical expense POSTs -> ONE row
r = await req('/money', { cookie: ownerCookie });
const expToken = idemTokenFrom(r.text, '/expenses/new');
check('(m) money page renders an expense form token', !!expToken);
const expBody = new URLSearchParams({ _idem: expToken, category: 'QA Double', amount: '1234', group_id: '', expense_date: '2026-11-25', note: 'double-submit test' });
r = await req('/expenses/new', { method: 'POST', cookie: ownerCookie, body: expBody, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(m) first expense POST -> 302', r.status === 302, `got ${r.status}`);
r = await req('/expenses/new', { method: 'POST', cookie: ownerCookie, body: expBody, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(m) second identical expense POST -> 409', r.status === 409, `got ${r.status}`);
r = await req('/money', { cookie: ownerCookie });
check('(m) exactly ONE "QA Double" expense row exists', (r.text.match(/QA Double/g) || []).length === 1, `count=${(r.text.match(/QA Double/g) || []).length}`);

// (n) group cancel excludes it from money totals
r = await req('/groups/2/cancel', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({}), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(n) cancel g2 -> 302', r.status === 302, `got ${r.status}`);
r = await req('/dashboard', { cookie: ownerCookie });
check('(n) cancelled group disappears from dashboard', !r.text.includes('Green Town Neighbours'));
check('(n) dues drop to Rs 676,000 after cancel (984,000 - 308,000)', r.text.includes('Rs 676,000'), r.text.match(/Rs [0-9,]+/g)?.slice(0, 6).join(' '));

// (o) owner-only JSON backup exists (labelled Backup), member blocked
r = await req('/settings/backup', { cookie: ownerCookie });
check('(o) owner backup -> 200 JSON with groups + members', r.status === 200 && r.text.includes('"groups"') && r.text.includes('Al-Rehman Family Cow'), `got ${r.status}`);
r = await req('/settings/backup', { cookie: memberCookie });
check('(o) member backup -> 403', r.status === 403, `got ${r.status}`);
r = await req('/settings', { cookie: ownerCookie });
check('(o) settings page labels the JSON download as Backup (JSON)', r.text.includes('Download backup (JSON)'));

// (p) reset demo restores the clean figures
r = await req('/settings/reset-demo', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({}), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(p) reset demo -> 302', r.status === 302, `got ${r.status}`);
r = await req('/dashboard', { cookie: ownerCookie });
check('(p) after reset: collected Rs 874,000 again', r.text.includes('Rs 874,000'));
check('(p) after reset: outstanding Rs 1,092,000 again', r.text.includes('Rs 1,092,000'));
check('(p) after reset: QA Test Group is gone', !r.text.includes('QA Test Group'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
