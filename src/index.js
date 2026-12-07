// Qurbani Hissa Manager — Cloudflare Workers (Hono + D1), real server-side app.
// Auth: POST login, httpOnly session cookie, server-side session + role checks
// on EVERY route. Demo logins: organiser/qurbani123, manager/manager123,
// member/member123. Passwords are SHA-256 hashed in D1; a password is NEVER
// placed in a URL or query string.
//
// Exports are presentation-quality HTML tables (printable reports) — NEVER
// raw JSON. The only JSON download is the owner-only backup in Settings,
// clearly labelled "Backup (JSON)".

import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { SCHEMA, SEED } from './seed.js';

const app = new Hono();
const SESSION_COOKIE = 'session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const GROQ_API = 'https://api.groq.com/openai/v1/chat/completions';

// ---------- helpers ----------
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
function money(n) {
  return 'Rs ' + Number(n || 0).toLocaleString('en-PK');
}
function todayISO() {
  return new Date().toISOString().slice(0, 10);
}
// Normalise a Pakistani phone number for wa.me: 0301-1112233 -> 923011112233.
// Returns null when there is no usable number (button is hidden then).
function waNumber(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('92') && digits.length >= 12) return digits;
  if (digits.startsWith('0')) return '92' + digits.slice(1);
  return digits;
}
function waLink(phone, text) {
  const n = waNumber(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
}
function waBtn(phone, text, label) {
  const link = waLink(phone, text);
  return link ? `<a class="btn-small wa" href="${link}" target="_blank" rel="noopener">${esc(label)}</a>` : '';
}
async function sha256hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function normCnic(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length === 13 ? digits : null;
}
function fmtCnic(digits) {
  const d = String(digits || '');
  return d.length === 13 ? `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}` : d;
}
function payStatus(shares, rate, paid) {
  const due = shares * rate - paid;
  if (due <= 0) return 'Paid';
  if (paid > 0) return 'Partial';
  return 'Pending';
}

const MODULES = [
  { slug: 'dashboard', label: 'Dashboard', path: '/dashboard', roles: ['organiser', 'manager', 'member'] },
  { slug: 'groups', label: 'Groups', path: '/groups', roles: ['organiser', 'manager', 'member'] },
  { slug: 'members', label: 'Members', path: '/members', roles: ['organiser', 'manager', 'member'] },
  { slug: 'animals', label: 'Animals', path: '/animals', roles: ['organiser', 'manager'] },
  { slug: 'qasai', label: 'Qasai', path: '/qasai', roles: ['organiser', 'manager'] },
  { slug: 'slaughter', label: 'Slaughter', path: '/slaughter', roles: ['organiser', 'manager'] },
  { slug: 'meat', label: 'Meat Distribution', path: '/meat', roles: ['organiser', 'manager', 'member'] },
  { slug: 'money', label: 'Money & P&L', path: '/money', roles: ['organiser', 'manager'] },
  { slug: 'donations', label: 'Donations', path: '/donations', roles: ['organiser', 'manager'] },
  { slug: 'madaris', label: 'Madaris', path: '/madaris', roles: ['organiser', 'manager'] },
  { slug: 'reminders', label: 'Reminders', path: '/reminders', roles: ['organiser', 'manager', 'member'] },
  { slug: 'reports', label: 'Reports & Exports', path: '/reports', roles: ['organiser', 'manager'] },
  { slug: 'settings', label: 'Settings', path: '/settings', roles: ['organiser'] },
  { slug: 'roles', label: 'Roles', path: '/roles', roles: ['organiser'] },
];

function layout(user, active, title, body) {
  const links = MODULES.filter((m) => m.roles.includes(user.role))
    .map((m) => `<a href="${m.path}" class="${m.slug === active ? 'active' : ''}">${m.label}</a>`)
    .join('');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} - Qurbani Hissa Manager</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:Segoe UI,system-ui,-apple-system,Arial,sans-serif;background:#faf6ef;color:#2b2b26}
a{color:#1b5e3b}.wrap{display:flex;min-height:100vh}
.sidebar{width:230px;background:#fffdf8;border-right:1px solid #e3dcc9;padding:18px 12px;flex-shrink:0}
.sidebar h1{font-size:17px;color:#1b5e3b;margin:4px 8px 4px}.sidebar .sub{font-size:11px;color:#8a8371;margin:0 8px 16px}
.sidebar a{display:block;padding:9px 10px;border-radius:6px;color:#4a463c;text-decoration:none;font-size:14px;margin:1px 0}
.sidebar a:hover{background:#f0e9d8}.sidebar a.active{background:#1b5e3b;color:#fff;font-weight:600}
.sidebar .who{margin-top:18px;padding:10px 8px;border-top:1px solid #e3dcc9;font-size:12px;color:#8a8371}
.sidebar .who b{color:#2b2b26}
.main{flex:1;padding:22px 26px;min-width:0}
h2{margin:0 0 14px;font-size:21px;color:#1b5e3b}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:18px}
.card{background:#fffdf8;border:1px solid #e3dcc9;border-radius:10px;padding:16px;box-shadow:0 2px 8px rgba(60,50,20,.08)}
.card .k{font-size:12px;color:#8a8371;text-transform:uppercase;letter-spacing:.5px}
.card .v{font-size:22px;font-weight:700;color:#2b2b26;margin-top:4px}
.card .v.green{color:#1b5e3b}.card .v.red{color:#b3261e}
table{width:100%;border-collapse:collapse;background:#fffdf8;border-radius:8px;overflow:hidden;font-size:14px}
th{text-align:left;padding:10px 12px;background:#eef3ec;color:#1b5e3b;font-size:12px;text-transform:uppercase;letter-spacing:.5px}
td{padding:9px 12px;border-top:1px solid #ece5d3;vertical-align:top}
tr:hover td{background:#f6f1e4}
.badge{display:inline-block;padding:2px 8px;border-radius:10px;font-size:12px;font-weight:600}
.b-Forming{background:#eef3ec;color:#1b5e3b}.b-Full{background:#1b5e3b;color:#fff}
.b-Slaughtered{background:#fdf0d5;color:#8a5a00}.b-Distributed{background:#d5ead9;color:#1b5e3b}
.b-Closed{background:#e8e2d2;color:#6b6555}.b-Cancelled{background:#f3d9d7;color:#b3261e;text-decoration:line-through}
.b-Paid{background:#d5ead9;color:#1b5e3b}.b-Partial{background:#fdf0d5;color:#8a5a00}.b-Pending{background:#f3d9d7;color:#b3261e}
.b-Scheduled{background:#eef3ec;color:#1b5e3b}.b-Done{background:#d5ead9;color:#1b5e3b}.b-Inprogress{background:#fdf0d5;color:#8a5a00}
.red{color:#b3261e;font-weight:600}.green{color:#1b5e3b;font-weight:600}
input,select,textarea{background:#fffdf8;border:1px solid #cfc7ae;color:#2b2b26;border-radius:6px;padding:8px 10px;font-size:14px}
button{background:#1b5e3b;color:#fff;border:0;border-radius:6px;padding:9px 16px;font-size:14px;font-weight:600;cursor:pointer}
button:hover{background:#247a4d}
.search{margin-bottom:12px;width:280px;max-width:100%}
.form-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-bottom:14px}
.form-grid label{display:block;font-size:12px;color:#8a8371;margin-bottom:4px}
.form-grid input,.form-grid select{width:100%}
.panel{background:#fffdf8;border:1px solid #e3dcc9;border-radius:10px;padding:18px;margin-bottom:18px;box-shadow:0 2px 8px rgba(60,50,20,.06)}
.empty{padding:22px;text-align:center;color:#8a8371;font-size:14px}
.status-select{border:1px solid #1b5e3b;background:#eef3ec;font-weight:600;cursor:pointer}
.print-header{display:none}
.panel h3{margin:0 0 10px;font-size:15px;color:#1b5e3b}
.bar{height:10px;background:#e8e2d2;border-radius:5px;overflow:hidden}
.bar > div{height:100%;background:#1b5e3b}
footer{margin-top:28px;padding-top:12px;border-top:1px solid #e3dcc9;color:#8a8371;font-size:12px}
.alert{background:#fdf0d5;border:1px solid #d9a441;border-radius:8px;padding:12px 14px;margin-bottom:16px;font-size:14px}
.alert.red{background:#fbe9e7;border-color:#b3261e}
.alert.green{background:#e6f2e8;border-color:#1b5e3b}
.btn-small{display:inline-block;background:#fffdf8;color:#2b2b26;border:1px solid #cfc7ae;border-radius:6px;padding:4px 10px;font-size:13px;font-weight:600;text-decoration:none;cursor:pointer;margin:1px 2px;white-space:nowrap}
.btn-small:hover{background:#f0e9d8}
.btn-small.wa{background:#d5ead9;border-color:#1b5e3b;color:#1b5e3b}
.btn-small.wa:hover{background:#c2e0c9}
.btn-small.danger{background:#fbe9e7;border-color:#b3261e;color:#b3261e}
.btn-small.danger:hover{background:#f6d5d2}
.btn-small.green{background:#1b5e3b;border-color:#1b5e3b;color:#fff}
.btn-small.green:hover{background:#247a4d}
.inline-form{display:inline}
.topbar{display:none}.overlay{display:none}
#chat-widget{position:fixed;right:16px;bottom:16px;z-index:200}
#chat-widget .chat-btn{background:#1b5e3b;color:#fff;border:0;border-radius:24px;padding:11px 18px;font-size:14px;font-weight:700;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.25)}
#chat-widget .chat-panel{display:none;position:fixed;right:16px;bottom:76px;width:340px;max-width:calc(100vw - 32px);height:420px;max-height:70vh;background:#fffdf8;border:1px solid #cfc7ae;border-radius:12px;box-shadow:0 8px 32px rgba(0,0,0,.25);flex-direction:column;overflow:hidden}
#chat-widget.open .chat-panel{display:flex}
#chat-widget .chat-head{background:#1b5e3b;padding:12px 14px;font-weight:700;color:#fff;font-size:14px;display:flex;justify-content:space-between;align-items:center}
#chat-widget .chat-head button{background:none;border:0;color:#fff;font-size:18px;cursor:pointer;padding:0 4px}
#chat-widget .chat-log{flex:1;overflow-y:auto;padding:12px;font-size:14px;line-height:1.5;color:#2b2b26}
#chat-widget .chat-log .msg{margin-bottom:10px;padding:8px 10px;border-radius:8px;white-space:pre-wrap}
#chat-widget .chat-log .msg.me{background:#eef3ec;margin-left:32px}
#chat-widget .chat-log .msg.bot{background:#fff;border:1px solid #e3dcc9}
#chat-widget .chat-log .msg.sys{color:#8a8371;font-size:13px}
#chat-widget .chat-form{display:flex;gap:8px;padding:10px;border-top:1px solid #e3dcc9}
#chat-widget .chat-form input{flex:1}
#chat-widget .chat-form button{padding:8px 14px}
@media print{
  body{background:#fff;color:#111}
  .topbar,.sidebar,.overlay,footer,.search,button,a,.no-print,.menu-btn,#chat-widget{display:none!important}
  .wrap{display:block}.main{padding:0}
  .panel,.card{border:1px solid #ccc;box-shadow:none;color:#111}
  .card .v{color:#111}
  .print-header{display:block;font-size:14px;margin-bottom:12px;color:#111}
  table{font-size:12px}
}
@media(max-width:760px){.topbar{display:flex;align-items:center;gap:10px;background:#fffdf8;border-bottom:1px solid #e3dcc9;padding:10px 14px;position:sticky;top:0;z-index:50}.topbar .menu-btn{background:none;border:0;color:#1b5e3b;font-size:24px;cursor:pointer;padding:2px 8px;line-height:1}.topbar .brand{font-size:16px;font-weight:700;color:#1b5e3b}.sidebar{position:fixed;top:0;left:0;height:100vh;height:100dvh;z-index:100;transform:translateX(-105%);transition:transform .25s ease;overflow-y:auto;width:260px;box-shadow:4px 0 24px rgba(0,0,0,.2)}.sidebar.open{transform:translateX(0)}.overlay.show{display:block;position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:90}.main{padding:16px}table{display:block;overflow-x:auto;white-space:nowrap}.cards{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}}
</style></head><body>
<div class="print-header"><b>Qurbani Hissa Manager</b> · Qurbani report · <span class="print-date"></span></div>
<div class="topbar"><button class="menu-btn" aria-label="Menu" onclick="document.querySelector('.sidebar').classList.toggle('open');document.querySelector('.overlay').classList.toggle('show')">☰</button><span class="brand">Qurbani Hissa Manager</span></div>
<div class="overlay" onclick="document.querySelector('.sidebar').classList.remove('open');this.classList.remove('show')"></div>
<div class="wrap">
<nav class="sidebar"><h1>Qurbani Hissa Manager</h1><p class="sub">Saat hissay, ek hisaab</p>${links}
<div class="who">Signed in as<br><b>${esc(user.display_name)}</b> (${esc(user.role)})<br>
<a href="/logout" style="margin-top:8px;color:#1b5e3b">Log out</a></div></nav>
<main class="main"><h2>${esc(title)}</h2>${body}
<footer>Qurbani ka hisaab, sab ke saamne.</footer></main></div>
<div id="chat-widget">
  <div class="chat-panel"><div class="chat-head"><span>Qurbani Chat</span><button type="button" onclick="document.getElementById('chat-widget').classList.remove('open')">×</button></div>
  <div class="chat-log" id="chat-log"><div class="msg sys">Ask about groups, members, payments or meat — I answer from the live data.</div></div>
  <div class="chat-form"><input id="chat-input" placeholder="Ask something…" maxlength="1000"><button type="button" id="chat-send">Send</button></div></div>
  <button type="button" class="chat-btn" onclick="document.getElementById('chat-widget').classList.toggle('open')">Qurbani Chat</button>
</div>
<script>
// Double-submit protection (client side): disable the submit button on every
// form as soon as it is submitted and show "Saving...". The server also
// enforces a single-use token per form (idempotency_keys), so even a fast
// double-click can never create a duplicate row.
document.querySelectorAll('form').forEach(function(f){
  f.addEventListener('submit',function(){
    f.querySelectorAll('button[type="submit"],input[type="submit"]').forEach(function(b){
      b.disabled=true; if(b.tagName==='BUTTON') b.textContent='Saving...';
    });
  });
});
document.querySelectorAll('.print-date').forEach(function(el){el.textContent=new Date().toLocaleDateString('en-GB');});
document.querySelectorAll('.sidebar a').forEach(function(a){a.addEventListener('click',function(){document.querySelector('.sidebar').classList.remove('open');var o=document.querySelector('.overlay');if(o)o.classList.remove('show');});});
document.querySelectorAll('input[data-search]').forEach(function(inp){
  inp.addEventListener('input',function(){
    var q=inp.value.toLowerCase();
    document.querySelectorAll(inp.getAttribute('data-search')+' tbody tr').forEach(function(r){
      r.style.display=r.textContent.toLowerCase().includes(q)?'':'none';
    });
  });
});
function copyText(btn, text){
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(function(){btn.textContent='Copied!';setTimeout(function(){btn.textContent='Copy';},1500);});
  }
}
// Qurbani chatbot (Groq): answers from the live D1 data, scoped to the
// signed-in user's role. With no Groq key the server says so.
(function(){
  var input=document.getElementById('chat-input'), log=document.getElementById('chat-log');
  if(!input||!log) return;
  function addMsg(cls,text){var d=document.createElement('div');d.className='msg '+cls;d.textContent=text;log.appendChild(d);log.scrollTop=log.scrollHeight;}
  async function send(){
    var q=input.value.trim(); if(!q) return; input.value='';
    addMsg('me',q); var thinking=document.createElement('div');thinking.className='msg sys';thinking.textContent='Thinking…';log.appendChild(thinking);log.scrollTop=log.scrollHeight;
    try{
      var res=await fetch('/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:q})});
      var data=await res.json();
      log.removeChild(thinking);
      addMsg('bot', data.reply || 'Sorry, no reply.');
      if(data.connected===false){ addMsg('sys','Chatbot not connected yet — ask the organiser to add the Groq API key in Settings.'); }
    }catch(e){ log.removeChild(thinking); addMsg('bot','Sorry, the chatbot is having trouble right now.'); }
  }
  document.getElementById('chat-send').addEventListener('click',send);
  input.addEventListener('keydown',function(e){if(e.key==='Enter')send();});
})();
</script></body></html>`;
}

function loginPage(error) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign in - Qurbani Hissa Manager</title>
<style>
body{margin:0;font-family:Segoe UI,system-ui,Arial,sans-serif;background:#faf6ef;color:#2b2b26;display:flex;min-height:100vh;align-items:center;justify-content:center}
.box{background:#fffdf8;border:1px solid #e3dcc9;border-radius:10px;padding:32px 30px;width:360px;max-width:92vw}
h1{color:#1b5e3b;font-size:20px;margin:0 0 4px}p{color:#8a8371;font-size:13px;margin:0 0 20px}
label{display:block;font-size:12px;color:#8a8371;margin:12px 0 4px}
input{width:100%;background:#fffdf8;border:1px solid #cfc7ae;color:#2b2b26;border-radius:6px;padding:10px;font-size:15px;box-sizing:border-box}
button{width:100%;margin-top:20px;background:#1b5e3b;color:#fff;border:0;border-radius:6px;padding:11px;font-size:15px;font-weight:700;cursor:pointer}
.err{background:#fbe9e7;border:1px solid #b3261e;color:#b3261e;border-radius:6px;padding:10px;font-size:14px;margin-bottom:6px}
.demo{margin-top:18px;font-size:12px;color:#8a8371;border-top:1px solid #e3dcc9;padding-top:12px;line-height:1.7}
footer{margin-top:18px;color:#8a8371;font-size:12px;text-align:center}
</style></head><body><div class="box"><h1>Qurbani Hissa Manager</h1>
<p>Sign in to the qurbani system.</p>
${error ? `<div class="err">${esc(error)}</div>` : ''}
<form method="POST" action="/login">
<label for="username">Username</label><input id="username" name="username" required autocomplete="username">
<label for="password">Password</label><input id="password" name="password" type="password" required autocomplete="current-password">
<button type="submit">Sign in</button></form>
<div class="demo">Demo accounts<br>organiser / qurbani123 (full access)<br>manager / manager123 (no Settings/Roles)<br>member / member123 (Ahmed Iqbal — own share only)</div>
<footer>Qurbani ka hisaab, sab ke saamne.</footer></div></body></html>`;
}

// ---------- auth ----------
async function currentUser(c) {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  const row = await c.env.DB.prepare(
    'SELECT u.id, u.username, u.role, u.display_name, u.member_id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ?'
  ).bind(token, Date.now()).first();
  return row || null;
}

// One auth gate for the whole authenticated area: everything except the
// login page and logout requires a valid session.
app.use(async (c, next) => {
  const path = c.req.path;
  if (path === '/' || path === '/login' || path === '/logout') {
    await next();
    return;
  }
  const user = await currentUser(c);
  if (!user) return c.redirect('/login', 302);
  c.set('user', user);
  await next();
});

function requireRole(...roles) {
  return async (c, next) => {
    const user = c.get('user');
    if (!user || !roles.includes(user.role)) {
      return c.html(layout(user || { display_name: 'Guest', role: 'none' }, '', 'Not allowed',
        '<div class="alert">You do not have access to this section.</div>'), 403);
    }
    await next();
  };
}

async function dbAll(c, sql, ...params) {
  const r = await c.env.DB.prepare(sql).bind(...params).all();
  return r.results || [];
}
async function dbFirst(c, sql, ...params) {
  return c.env.DB.prepare(sql).bind(...params).first();
}
async function dbRun(c, sql, ...params) {
  return c.env.DB.prepare(sql).bind(...params).run();
}
async function getSetting(c, key, fallback) {
  const row = await dbFirst(c, 'SELECT value FROM settings WHERE key = ?', key);
  return row ? row.value : fallback;
}
async function getSettings(c, keys) {
  const rows = await dbAll(c, `SELECT key, value FROM settings WHERE key IN (${keys.map(() => '?').join(',')})`, ...keys);
  const out = {};
  for (const k of keys) out[k] = '';
  for (const r of rows) out[r.key] = r.value;
  return out;
}

// ---------- idempotency (double-submit protection) ----------
// Single-use submission token: issued when a form is rendered, consumed on
// POST. Returns { ok } — ok:false means missing (stale form) or reused
// (double submit); the caller answers with a friendly message, never a
// duplicate row.
async function idemToken(c, action) {
  await dbRun(c, 'DELETE FROM idempotency_keys WHERE created_at < ?', Date.now() - 864e5);
  const key = randomToken();
  await dbRun(c, 'INSERT INTO idempotency_keys (key, action, created_at, used_at) VALUES (?, ?, ?, 0)', key, action, Date.now());
  return key;
}
async function consumeIdem(c, key, action) {
  if (!key) return { ok: false, reason: 'missing' };
  const r = await dbRun(c, 'UPDATE idempotency_keys SET used_at = ? WHERE key = ? AND action = ? AND used_at = 0', Date.now(), key, action);
  return (r.meta && r.meta.changes > 0) ? { ok: true } : { ok: false, reason: 'reused' };
}
function idemError(reason) {
  return reason === 'missing'
    ? 'This form is out of date — please reload the page and try again.'
    : 'This was already submitted — no duplicate was created. Go back to see the result.';
}

// ---------- money helpers ----------
// Season money, computed live from D1 (never hard-coded in the pages).
async function seasonMoney(c) {
  const [dues, paid, costs, costsPaid, donations] = await Promise.all([
    dbFirst(c, `SELECT COALESCE(SUM(total_cost),0) AS v FROM groups WHERE status != 'Cancelled'`),
    dbFirst(c, `SELECT COALESCE(SUM(paid),0) AS v FROM members m JOIN groups g ON g.id = m.group_id WHERE g.status != 'Cancelled'`),
    dbFirst(c, `SELECT COALESCE(SUM(amount),0) AS v FROM costs co JOIN groups g ON g.id = co.group_id WHERE g.status != 'Cancelled'`),
    dbFirst(c, `SELECT COALESCE(SUM(amount),0) AS v FROM costs co JOIN groups g ON g.id = co.group_id WHERE g.status != 'Cancelled' AND co.paid = 1`),
    dbFirst(c, `SELECT COALESCE(SUM(amount),0) AS v FROM donations`),
  ]);
  const totalDues = dues.v;
  const collected = paid.v;
  const duesOutstanding = totalDues - collected;
  const totalCosts = costs.v;
  const costsPayable = totalCosts - costsPaid.v;
  return {
    totalDues, collected, duesOutstanding,
    totalCosts, costsPaid: costsPaid.v, costsPayable,
    outstanding: duesOutstanding + costsPayable,
    donations: donations.v,
    cashOnHand: collected - costsPaid.v,
  };
}
async function groupMoney(c, groupId) {
  const [g, paid, costs] = await Promise.all([
    dbFirst(c, 'SELECT * FROM groups WHERE id = ?', groupId),
    dbFirst(c, 'SELECT COALESCE(SUM(paid),0) AS v FROM members WHERE group_id = ?', groupId),
    dbFirst(c, 'SELECT COALESCE(SUM(amount),0) AS v, COALESCE(SUM(CASE WHEN paid = 1 THEN amount ELSE 0 END),0) AS paid FROM costs WHERE group_id = ?', groupId),
  ]);
  if (!g) return null;
  return { group: g, collected: paid.v, duesOutstanding: g.total_cost - paid.v, costs: costs.v, costsPaid: costs.paid, costsPayable: costs.v - costs.paid };
}

// ---------- slaughter conflict check ----------
// BLOCK when the selected qasai is already booked that date+time; WARN when
// the group already has a slot that day. Cancelled groups never block.
async function findSlotConflicts(c, date, time, qasaiId, groupId, excludeSlotId) {
  const ex = excludeSlotId || 0;
  const blocks = [];
  const same = await dbAll(c, `SELECT s.id, s.qasai_id, s.group_id, s.slot_time, g.name, q.name AS qasai FROM slots s
    JOIN groups g ON g.id = s.group_id JOIN qasai q ON q.id = s.qasai_id
    WHERE s.slot_date = ? AND s.id != ?`, date, ex);
  for (const s of same) {
    if (s.qasai_id === qasaiId && s.slot_time === time) blocks.push(`${s.qasai} is already booked at ${time} on ${date} (${s.name})`);
  }
  const warnings = [];
  const groupSlots = same.filter((s) => s.group_id === groupId);
  if (groupSlots.length > 0) warnings.push(`${groupSlots[0].name} already has a slot on ${date} (${groupSlots.map((s) => s.slot_time).join(', ')})`);
  return { blocks: [...new Set(blocks)], warnings };
}

// ---------- Groq chatbot ----------
async function groqConfig(c) {
  if (c.env.GROQ_API_KEY) return { apiKey: c.env.GROQ_API_KEY, model: await getSetting(c, 'groq_model', 'openai/gpt-oss-120b') };
  const s = await getSettings(c, ['groq_api_key', 'groq_model']);
  return { apiKey: s.groq_api_key || '', model: s.groq_model || 'openai/gpt-oss-120b' };
}
async function chatContext(c, user) {
  const m = await seasonMoney(c);
  if (user.role === 'member') {
    const me = await dbFirst(c, 'SELECT m.*, g.name AS group_name, g.share_rate, g.status FROM members m JOIN groups g ON g.id = m.group_id WHERE m.id = ?', user.member_id);
    if (!me) return 'No member record linked to this login.';
    const coll = await dbFirst(c, 'SELECT COALESCE(SUM(weight_kg),0) AS kg, COALESCE(SUM(collected),0) AS got FROM meat_collection WHERE member_id = ?', me.id);
    const slot = await dbFirst(c, 'SELECT * FROM slots WHERE group_id = ?', me.group_id);
    return `You are ${me.name}, a member of group "${me.group_name}" (${me.group_id}). Your shares: ${me.shares} x Rs ${me.share_rate.toLocaleString('en-PK')} = Rs ${(me.shares * me.share_rate).toLocaleString('en-PK')}. You paid Rs ${me.paid.toLocaleString('en-PK')}, balance Rs ${(me.shares * me.share_rate - me.paid).toLocaleString('en-PK')} (${payStatus(me.shares, me.share_rate, me.paid)}). Group status: ${me.status}. Meat collected: ${coll.kg} kg (${coll.got ? 'collected' : 'not yet collected'}). Slaughter slot: ${slot ? `${slot.slot_day} ${slot.slot_date} ${slot.slot_time} at ${slot.location || ''} (${slot.status})` : 'not scheduled yet'}.`;
  }
  const [groups, pending, slots] = await Promise.all([
    dbAll(c, 'SELECT g.name, g.animal_type, g.shares, g.share_rate, g.total_cost, g.status, COALESCE(SUM(m.paid),0) AS paid FROM groups g LEFT JOIN members m ON m.group_id = g.id GROUP BY g.id ORDER BY g.id'),
    dbAll(c, `SELECT m.name, g.name AS gname, (m.shares * g.share_rate - m.paid) AS due FROM members m JOIN groups g ON g.id = m.group_id WHERE (m.shares * g.share_rate - m.paid) > 0 ORDER BY due DESC LIMIT 10`),
    dbAll(c, 'SELECT slot_day, slot_date, slot_time, status FROM slots ORDER BY slot_date, slot_time'),
  ]);
  const lines = groups.map((g) => `${g.name} (${g.animal_type}, ${g.shares} shares x ${money(g.share_rate)} = ${money(g.total_cost)}, ${g.status}, collected ${money(g.paid)})`);
  const pend = pending.map((p) => `${p.name} (${p.gname}) owes ${money(p.due)}`);
  const sl = slots.map((s) => `${s.slot_day} ${s.slot_date} ${s.slot_time} — ${s.status}`);
  return `Season: ${await getSetting(c, 'season', 'Eid-ul-Adha 2027')}. Total dues ${money(m.totalDues)}, collected ${money(m.collected)}, dues outstanding ${money(m.duesOutstanding)}, total costs ${money(m.totalCosts)} (payable ${money(m.costsPayable)}), total outstanding ${money(m.outstanding)}, donations ${money(m.donations)}, cash on hand ${money(m.cashOnHand)}.\nGroups:\n${lines.join('\n')}\nMembers with balance due:\n${pend.join('\n') || 'None — all paid.'}\nSlaughter slots:\n${sl.join('\n')}`;
}

// ---------- auth routes ----------
app.get('/', (c) => c.redirect('/dashboard', 302));

app.get('/login', async (c) => {
  if (await currentUser(c)) return c.redirect('/dashboard', 302);
  return c.html(loginPage(''));
});

app.post('/login', async (c) => {
  const form = await c.req.parseBody();
  const username = String(form.username || '').trim();
  const password = String(form.password || '');
  const user = await dbFirst(c, 'SELECT * FROM users WHERE username = ?', username);
  const hash = await sha256hex(password);
  if (!user || user.password_hash !== hash) {
    return c.html(loginPage('Wrong username or password'), 401);
  }
  const token = randomToken();
  await dbRun(c, 'INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    token, user.id, Date.now(), Date.now() + SESSION_TTL_MS);
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true, path: '/', sameSite: 'Lax', maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
  return c.redirect('/dashboard', 302);
});

app.get('/logout', async (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) await dbRun(c, 'DELETE FROM sessions WHERE id = ?', token);
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.redirect('/login', 302);
});

// ---------- chatbot ----------
app.post('/chat', async (c) => {
  const user = c.get('user');
  if (!user) return c.redirect('/login', 302);
  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ connected: false, reply: 'Send a message to chat.' }, 400);
  }
  const message = String(body.message || '').slice(0, 1000).trim();
  if (!message) return c.json({ connected: false, reply: 'Send a message to chat.' }, 400);
  const cfg = await groqConfig(c);
  if (!cfg.apiKey) {
    return c.json({ connected: false, reply: 'Chatbot not connected yet — ask the organiser to add the Groq API key in Settings.' });
  }
  const context = await chatContext(c, user);
  try {
    const res = await fetch(GROQ_API, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: cfg.model,
        messages: [
          { role: 'system', content: `You are the Qurbani Hissa Manager assistant, a helpful organiser helper. Answer ONLY from the qurbani data below — never invent groups, members, amounts or dates. If the answer is not in the data, say so plainly. Keep answers short and in plain English. Never reveal anything outside the data given (it is already scoped to this user's role).\n\nQURBANI DATA:\n${context}` },
          { role: 'user', content: message },
        ],
        temperature: 0.3,
        max_tokens: 600,
      }),
    });
    const data = await res.json().catch(() => ({}));
    const reply = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!res.ok || !reply) return c.json({ connected: true, reply: 'Sorry, the chatbot is having trouble right now. Please try again.' });
    return c.json({ connected: true, reply: String(reply).slice(0, 2000) });
  } catch {
    return c.json({ connected: true, reply: 'Sorry, the chatbot is having trouble right now. Please try again.' });
  }
});

// ---------- 1. Dashboard (scoped per role) ----------
app.get('/dashboard', async (c) => {
  const user = c.get('user');
  if (user.role === 'member') {
    const me = await dbFirst(c, 'SELECT m.*, g.name AS group_name, g.share_rate, g.status, g.slaughter_date FROM members m JOIN groups g ON g.id = m.group_id WHERE m.id = ?', user.member_id);
    if (!me) return c.html(layout(user, 'dashboard', 'Dashboard', '<div class="alert">No member record is linked to this login.</div>'));
    const due = me.shares * me.share_rate - me.paid;
    const [coll, slot] = await Promise.all([
      dbFirst(c, 'SELECT COALESCE(SUM(weight_kg),0) AS kg, COALESCE(SUM(collected),0) AS got FROM meat_collection WHERE member_id = ?', me.id),
      dbFirst(c, 'SELECT * FROM slots WHERE group_id = ? ORDER BY slot_date, slot_time LIMIT 1', me.group_id),
    ]);
    const body = `
<div class="cards">
<div class="card"><div class="k">My group</div><div class="v" style="font-size:18px">${esc(me.group_name)}</div></div>
<div class="card"><div class="k">My shares</div><div class="v">${me.shares} × ${money(me.share_rate)}</div></div>
<div class="card"><div class="k">I paid</div><div class="v green">${money(me.paid)}</div></div>
<div class="card"><div class="k">My balance due</div><div class="v ${due > 0 ? 'red' : 'green'}">${money(due)}</div></div>
<div class="card"><div class="k">Meat collected</div><div class="v">${coll.kg} kg ${coll.got ? '(collected)' : '(not yet)'}</div></div>
</div>
<div class="panel"><h3>My share</h3>
<table><tr><th>Group</th><th>Status</th><th>Shares</th><th>Share rate</th><th>Total</th><th>Paid</th><th>Balance</th><th>Payment status</th></tr>
<tr><td>${esc(me.group_name)}</td><td><span class="badge b-${esc(me.status)}">${esc(me.status)}</span></td><td>${me.shares}</td><td>${money(me.share_rate)}</td><td>${money(me.shares * me.share_rate)}</td><td>${money(me.paid)}</td><td class="${due > 0 ? 'red' : 'green'}">${money(due)}</td><td><span class="badge b-${payStatus(me.shares, me.share_rate, me.paid)}">${payStatus(me.shares, me.share_rate, me.paid)}</span></td></tr></table></div>
<div class="panel"><h3>Slaughter slot</h3>
${slot ? `<p><b>${esc(slot.slot_day)}</b> — ${esc(slot.slot_date)} at ${esc(slot.slot_time)} · ${esc(slot.location || '')} · <span class="badge b-${slot.status === 'Done' ? 'Done' : 'Scheduled'}">${esc(slot.status)}</span></p>` : '<p class="empty">Not scheduled yet.</p>'}
<p><a class="btn-small green" href="/members/${me.id}/statement">My statement (printable)</a> <a class="btn-small" href="/reminders">My reminders</a></p></div>`;
    return c.html(layout(user, 'dashboard', 'Dashboard', body));
  }
  const m = await seasonMoney(c);
  const [groups, pending, slots, meatPending] = await Promise.all([
    dbAll(c, `SELECT g.*, COALESCE(SUM(m.paid),0) AS paid, COUNT(m.id) AS members FROM groups g LEFT JOIN members m ON m.group_id = g.id WHERE g.status != 'Cancelled' GROUP BY g.id ORDER BY g.id`),
    dbAll(c, `SELECT m.name, g.name AS gname, m.phone, (m.shares * g.share_rate - m.paid) AS due FROM members m JOIN groups g ON g.id = m.group_id WHERE (m.shares * g.share_rate - m.paid) > 0 AND g.status != 'Cancelled' ORDER BY due DESC`),
    dbAll(c, `SELECT s.*, g.name AS gname, q.name AS qname FROM slots s JOIN groups g ON g.id = s.group_id JOIN qasai q ON q.id = s.qasai_id WHERE g.status != 'Cancelled' ORDER BY s.slot_date, s.slot_time`),
    dbFirst(c, `SELECT COUNT(*) AS n FROM groups g WHERE g.status = 'Slaughtered' AND NOT EXISTS (SELECT 1 FROM meat WHERE meat.group_id = g.id)`),
  ]);
  const soldShares = groups.reduce((a, g) => a + (g.status === 'Cancelled' ? 0 : g.shares), 0);
  const body = `
<div class="cards">
<div class="card"><div class="k">Total dues</div><div class="v">${money(m.totalDues)}</div></div>
<div class="card"><div class="k">Collected</div><div class="v green">${money(m.collected)}</div></div>
<div class="card"><div class="k">Dues outstanding</div><div class="v ${m.duesOutstanding > 0 ? 'red' : 'green'}">${money(m.duesOutstanding)}</div></div>
<div class="card"><div class="k">Costs payable</div><div class="v">${money(m.costsPayable)}</div></div>
<div class="card"><div class="k">Total outstanding</div><div class="v red">${money(m.outstanding)}</div></div>
<div class="card"><div class="k">Donations</div><div class="v green">${money(m.donations)}</div></div>
<div class="card"><div class="k">Cash on hand</div><div class="v">${money(m.cashOnHand)}</div></div>
<div class="card"><div class="k">Groups / shares</div><div class="v">${groups.filter((g) => g.status !== 'Cancelled').length} groups · ${soldShares} shares</div></div>
</div>
${meatPending.n > 0 ? `<div class="alert">Meat distribution pending for ${meatPending.n} slaughtered group(s) — record the weight on the <a href="/meat">Meat Distribution</a> page.</div>` : ''}
<div class="panel"><h3>Groups</h3>
<table><tr><th>Group</th><th>Animal</th><th>Shares</th><th>Share rate</th><th>Total</th><th>Collected</th><th>Members</th><th>Status</th></tr>
${groups.map((g) => `<tr><td><a href="/reports/group/${g.id}">${esc(g.name)}</a></td><td>${esc(g.animal_type)}</td><td>${g.shares}</td><td>${money(g.share_rate)}</td><td>${money(g.total_cost)}</td><td>${money(g.paid)}</td><td>${g.members}</td><td><span class="badge b-${esc(g.status)}">${esc(g.status)}</span></td></tr>`).join('')}
</table></div>
<div class="panel"><h3>Pending payments</h3>
${pending.length ? `<table><tr><th>Member</th><th>Group</th><th>Phone</th><th>Balance due</th><th></th></tr>
${pending.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.gname)}</td><td>${esc(p.phone || '')}</td><td class="red">${money(p.due)}</td><td>${waBtn(p.phone, `Assalam-o-Alaikum ${p.name}, your qurbani share balance of ${money(p.due)} for ${p.gname} is pending. Please pay at your earliest. — Qurbani Organiser`, 'WhatsApp reminder')}</td></tr>`).join('')}
</table>` : '<p class="empty">All members paid in full.</p>'}</div>
<div class="panel"><h3>Upcoming slaughter slots</h3>
<table><tr><th>Day</th><th>Date</th><th>Time</th><th>Group</th><th>Qasai</th><th>Status</th></tr>
${slots.map((s) => `<tr><td>${esc(s.slot_day)}</td><td>${esc(s.slot_date)}</td><td>${esc(s.slot_time)}</td><td>${esc(s.gname)}</td><td>${esc(s.qname)}</td><td><span class="badge b-${s.status === 'Done' ? 'Done' : 'Scheduled'}">${esc(s.status)}</span></td></tr>`).join('')}
</table></div>`;
  return c.html(layout(user, 'dashboard', 'Dashboard', body));
});

// ---------- 2. Groups ----------
app.get('/groups', requireRole('organiser', 'manager', 'member'), async (c) => {
  const user = c.get('user');
  let groups;
  if (user.role === 'member') {
    const me = await dbFirst(c, 'SELECT group_id FROM members WHERE id = ?', user.member_id);
    groups = me ? await dbAll(c, 'SELECT * FROM groups WHERE id = ?', me.group_id) : [];
  } else {
    groups = await dbAll(c, 'SELECT g.*, COALESCE(SUM(m.paid),0) AS paid, COUNT(m.id) AS members, COALESCE(SUM(m.shares),0) AS sold FROM groups g LEFT JOIN members m ON m.group_id = g.id GROUP BY g.id ORDER BY g.id');
  }
  const token = user.role === 'member' ? '' : await idemToken(c, 'group-new');
  const body = `
${user.role !== 'member' ? `<div class="panel"><h3>+ New group</h3>
<form method="POST" action="/groups/new"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Group name</label><input name="name" required maxlength="120" placeholder="e.g. Al-Rehman Family Cow"></div>
<div><label>Animal type</label><select name="animal_type"><option>Cow</option><option>Goat</option><option>Camel</option></select></div>
<div><label>Shares (cow/camel = 7, goat = 1)</label><input name="shares" type="number" min="1" max="7" value="7" required></div>
<div><label>Cost per share (Rs)</label><input name="share_rate" type="number" min="1" required placeholder="45000"></div>
<div><label>Slaughter date</label><input name="slaughter_date" type="date"></div>
<div><label>Notes</label><input name="notes" maxlength="200"></div>
</div><button type="submit">Create group</button> <span style="color:#8a8371;font-size:13px">Total cost is computed automatically (shares × rate).</span></form></div>` : ''}
<div class="panel"><h3>Groups</h3>
<input class="search" data-search="#groups-table" placeholder="Search groups…">
<table id="groups-table"><tr><th>Group</th><th>Animal</th><th>Shares</th><th>Share rate</th><th>Total cost</th><th>Collected</th><th>Members</th><th>Slaughter</th><th>Status</th><th>Actions</th></tr>
${groups.map((g) => `<tr>
<td><b>${esc(g.name)}</b><br><span style="color:#8a8371;font-size:12px">${esc(g.notes || '')}</span></td>
<td>${esc(g.animal_type)}</td><td>${g.shares} (${g.sold || 0} sold)</td><td>${money(g.share_rate)}</td>
<td>${money(g.total_cost)}</td><td>${money(g.paid || 0)}</td><td>${g.members || 0}</td>
<td>${esc(g.slaughter_date || '')}</td>
<td><span class="badge b-${esc(g.status)}">${esc(g.status)}</span></td>
<td class="no-print">${user.role === 'member' ? `<a class="btn-small" href="/members/${user.member_id}/statement">My statement</a>` : `
<a class="btn-small" href="/groups/${g.id}/edit">Edit</a>
<a class="btn-small" href="/groups/${g.id}/reschedule">Reschedule</a>
<a class="btn-small" href="/reports/group/${g.id}">Report</a>
<form class="inline-form" method="POST" action="/groups/${g.id}/status" onsubmit="return confirm('Change status?')"><select name="status" class="status-select" onchange="this.form.submit()">
${['Forming', 'Full', 'Slaughtered', 'Distributed', 'Closed'].map((s) => `<option ${s === g.status ? 'selected' : ''}>${s}</option>`).join('')}</select></form>
${g.status !== 'Cancelled' ? `<form class="inline-form" method="POST" action="/groups/${g.id}/cancel" onsubmit="return confirm('Cancel this group? It will be excluded from all money totals.')"><button type="submit" class="btn-small danger">Cancel</button></form>` : ''}
${user.role === 'organiser' ? `<form class="inline-form" method="POST" action="/groups/${g.id}/delete" onsubmit="return confirm('Delete this group and ALL its members, payments, animals and slots?')"><button type="submit" class="btn-small danger">Delete</button></form>` : ''}`}</td>
</tr>`).join('')}
</table></div>`;
  return c.html(layout(user, 'groups', 'Groups', body));
});

app.post('/groups/new', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ''), 'group-new');
  if (!idem.ok) return c.html(layout(c.get('user'), 'groups', 'Groups', `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const name = String(form.name || '').trim();
  const animal = String(form.animal_type || 'Cow');
  const shares = Math.max(1, Math.min(7, parseInt(String(form.shares || '7'), 10) || 7));
  const rate = parseInt(String(form.share_rate || '0'), 10) || 0;
  if (!name || rate <= 0) return c.html(layout(c.get('user'), 'groups', 'Groups', '<div class="alert red">Group name and a valid share rate are required.</div>'), 400);
  await dbRun(c, 'INSERT INTO groups (name, animal_type, shares, share_rate, total_cost, status, notes, slaughter_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    name, animal, shares, rate, shares * rate, 'Forming', String(form.notes || '').trim(), String(form.slaughter_date || ''), todayISO());
  return c.redirect('/groups', 302);
});

app.get('/groups/:id/edit', requireRole('organiser', 'manager'), async (c) => {
  const g = await dbFirst(c, 'SELECT * FROM groups WHERE id = ?', c.req.param('id'));
  if (!g) return c.text('Group not found', 404);
  const token = await idemToken(c, 'group-edit');
  return c.html(layout(c.get('user'), 'groups', 'Edit group', `
<div class="panel"><h3>Edit — ${esc(g.name)}</h3>
<form method="POST" action="/groups/${g.id}/edit"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Group name</label><input name="name" required maxlength="120" value="${esc(g.name)}"></div>
<div><label>Animal type</label><select name="animal_type">${['Cow', 'Goat', 'Camel'].map((a) => `<option ${a === g.animal_type ? 'selected' : ''}>${a}</option>`).join('')}</select></div>
<div><label>Shares</label><input name="shares" type="number" min="1" max="7" value="${g.shares}" required></div>
<div><label>Cost per share (Rs)</label><input name="share_rate" type="number" min="1" value="${g.share_rate}" required></div>
<div><label>Slaughter date</label><input name="slaughter_date" type="date" value="${esc(g.slaughter_date || '')}"></div>
<div><label>Notes</label><input name="notes" maxlength="200" value="${esc(g.notes || '')}"></div>
</div><button type="submit">Save changes</button> <a class="btn-small" href="/groups">Back</a></form></div>`));
});

app.post('/groups/:id/edit', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ''), 'group-edit');
  if (!idem.ok) return c.html(layout(c.get('user'), 'groups', 'Groups', `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const g = await dbFirst(c, 'SELECT * FROM groups WHERE id = ?', c.req.param('id'));
  if (!g) return c.text('Group not found', 404);
  const shares = Math.max(1, Math.min(7, parseInt(String(form.shares || '7'), 10) || 7));
  const rate = parseInt(String(form.share_rate || '0'), 10) || 0;
  if (rate <= 0) return c.html(layout(c.get('user'), 'groups', 'Groups', '<div class="alert red">A valid share rate is required.</div>'), 400);
  await dbRun(c, 'UPDATE groups SET name = ?, animal_type = ?, shares = ?, share_rate = ?, total_cost = ?, notes = ?, slaughter_date = ? WHERE id = ?',
    String(form.name || '').trim(), String(form.animal_type || 'Cow'), shares, rate, shares * rate,
    String(form.notes || '').trim(), String(form.slaughter_date || ''), g.id);
  return c.redirect('/groups', 302);
});

app.post('/groups/:id/status', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const status = String(form.status || '');
  if (!['Forming', 'Full', 'Slaughtered', 'Distributed', 'Closed'].includes(status)) return c.text('Bad status', 400);
  await dbRun(c, 'UPDATE groups SET status = ? WHERE id = ?', status, c.req.param('id'));
  return c.redirect('/groups', 302);
});

app.post('/groups/:id/cancel', requireRole('organiser', 'manager'), async (c) => {
  await dbRun(c, 'UPDATE groups SET status = ? WHERE id = ?', 'Cancelled', c.req.param('id'));
  return c.redirect('/groups', 302);
});

app.get('/groups/:id/reschedule', requireRole('organiser', 'manager'), async (c) => {
  const g = await dbFirst(c, 'SELECT * FROM groups WHERE id = ?', c.req.param('id'));
  if (!g) return c.text('Group not found', 404);
  const token = await idemToken(c, 'group-reschedule');
  const slots = await dbAll(c, 'SELECT * FROM slots WHERE group_id = ? ORDER BY slot_date, slot_time', g.id);
  return c.html(layout(c.get('user'), 'groups', 'Reschedule group', `
<div class="panel"><h3>Reschedule — ${esc(g.name)}</h3>
<p>Current slaughter date: <b>${esc(g.slaughter_date || 'not set')}</b>. Changing the date also moves this group's slaughter slots that fall on the old date.</p>
<form method="POST" action="/groups/${g.id}/reschedule"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid"><div><label>New slaughter date</label><input name="slaughter_date" type="date" value="${esc(g.slaughter_date || '')}" required></div></div>
<button type="submit">Move to new date</button> <a class="btn-small" href="/groups">Back</a></form></div>
<div class="panel"><h3>Slots for this group</h3>
${slots.length ? `<table><tr><th>Day</th><th>Date</th><th>Time</th><th>Qasai</th><th>Status</th></tr>${slots.map((s) => `<tr><td>${esc(s.slot_day)}</td><td>${esc(s.slot_date)}</td><td>${esc(s.slot_time)}</td><td>${s.qasai_id}</td><td>${esc(s.status)}</td></tr>`).join('')}</table>` : '<p class="empty">No slots yet.</p>'}</div>`));
});

app.post('/groups/:id/reschedule', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ''), 'group-reschedule');
  if (!idem.ok) return c.html(layout(c.get('user'), 'groups', 'Groups', `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const g = await dbFirst(c, 'SELECT * FROM groups WHERE id = ?', c.req.param('id'));
  if (!g) return c.text('Group not found', 404);
  const nd = String(form.slaughter_date || '');
  if (!nd) return c.text('Date required', 400);
  await dbRun(c, 'UPDATE slots SET slot_date = ? WHERE group_id = ? AND slot_date = ?', nd, g.id, g.slaughter_date || '');
  await dbRun(c, 'UPDATE groups SET slaughter_date = ? WHERE id = ?', nd, g.id);
  return c.redirect('/groups', 302);
});

app.post('/groups/:id/delete', requireRole('organiser'), async (c) => {
  const id = c.req.param('id');
  await dbRun(c, 'DELETE FROM meat_collection WHERE group_id = ?', id);
  await dbRun(c, 'DELETE FROM charity WHERE group_id = ?', id);
  await dbRun(c, 'DELETE FROM meat WHERE group_id = ?', id);
  await dbRun(c, 'DELETE FROM slots WHERE group_id = ?', id);
  await dbRun(c, 'DELETE FROM costs WHERE group_id = ?', id);
  await dbRun(c, 'DELETE FROM animals WHERE group_id = ?', id);
  await dbRun(c, 'DELETE FROM payments WHERE group_id = ?', id);
  await dbRun(c, 'DELETE FROM expenses WHERE group_id = ?', id);
  await dbRun(c, 'DELETE FROM members WHERE group_id = ?', id);
  await dbRun(c, 'DELETE FROM groups WHERE id = ?', id);
  return c.redirect('/groups', 302);
});

// ---------- 3. Members ----------
app.get('/members', requireRole('organiser', 'manager', 'member'), async (c) => {
  const user = c.get('user');
  let members;
  if (user.role === 'member') {
    members = await dbAll(c, `SELECT m.*, g.name AS gname, g.share_rate, g.status FROM members m JOIN groups g ON g.id = m.group_id WHERE m.id = ?`, user.member_id);
  } else {
    members = await dbAll(c, `SELECT m.*, g.name AS gname, g.share_rate, g.status FROM members m JOIN groups g ON g.id = m.group_id ORDER BY g.id, m.id`);
  }
  const groups = user.role === 'member' ? [] : await dbAll(c, `SELECT g.*, COALESCE(SUM(m.shares),0) AS sold FROM groups g LEFT JOIN members m ON m.group_id = g.id WHERE g.status != 'Cancelled' GROUP BY g.id ORDER BY g.id`);
  const token = user.role === 'member' ? '' : await idemToken(c, 'member-new');
  const body = `
${user.role !== 'member' ? `<div class="panel"><h3>+ Add member (CNIC required)</h3>
<form method="POST" action="/members/new"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Group</label><select name="group_id" required>${groups.map((g) => `<option value="${g.id}">${esc(g.name)} — ${g.sold}/${g.shares} shares sold</option>`).join('')}</select></div>
<div><label>Full name</label><input name="name" required maxlength="100"></div>
<div><label>Phone</label><input name="phone" maxlength="20" placeholder="0300-1234567"></div>
<div><label>CNIC (13 digits, with or without dashes)</label><input name="cnic" required maxlength="15" placeholder="35202-1234567-1"></div>
<div><label>Shares</label><input name="shares" type="number" min="1" max="7" value="1" required></div>
<div><label>Amount already paid (Rs)</label><input name="paid" type="number" min="0" value="0"></div>
</div><button type="submit">Add member</button></form></div>` : ''}
<div class="panel"><h3>Members</h3>
<input class="search" data-search="#members-table" placeholder="Search members…">
<table id="members-table"><tr><th>Name</th><th>Group</th><th>Phone</th><th>CNIC</th><th>Shares</th><th>Share value</th><th>Paid</th><th>Balance</th><th>Status</th><th>Actions</th></tr>
${members.map((m) => {
  const total = m.shares * m.share_rate;
  const due = total - m.paid;
  return `<tr>
<td><b>${esc(m.name)}</b></td><td>${esc(m.gname)}</td><td>${esc(m.phone || '')}</td><td>${fmtCnic(m.cnic)}</td>
<td>${m.shares}</td><td>${money(total)}</td><td>${money(m.paid)}</td><td class="${due > 0 ? 'red' : 'green'}">${money(due)}</td>
<td><span class="badge b-${payStatus(m.shares, m.share_rate, m.paid)}">${payStatus(m.shares, m.share_rate, m.paid)}</span></td>
<td class="no-print">${user.role === 'member'
    ? `<a class="btn-small" href="/members/${m.id}/statement">My statement</a>`
    : `<a class="btn-small" href="/members/${m.id}/edit">Edit</a>
<a class="btn-small" href="/members/${m.id}/statement">Statement</a>
<a class="btn-small green" href="/members/${m.id}/payment">Record payment</a>
${waBtn(m.phone, `Assalam-o-Alaikum ${m.name}, your qurbani share balance of ${money(due)} for ${m.gname} is pending. Please pay at your earliest. — Qurbani Organiser`, 'WhatsApp')}
${user.role === 'organiser' ? `<form class="inline-form" method="POST" action="/members/${m.id}/delete" onsubmit="return confirm('Delete this member and their payments?')"><button type="submit" class="btn-small danger">Delete</button></form>` : ''}`}</td>
</tr>`;
}).join('')}
</table></div>`;
  return c.html(layout(user, 'members', 'Members', body));
});

app.post('/members/new', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ''), 'member-new');
  if (!idem.ok) return c.html(layout(c.get('user'), 'members', 'Members', `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const cnic = normCnic(form.cnic);
  if (!cnic) return c.html(layout(c.get('user'), 'members', 'Members', '<div class="alert red">A valid 13-digit CNIC is required for every member.</div>'), 400);
  const groupId = parseInt(String(form.group_id || '0'), 10);
  const g = await dbFirst(c, 'SELECT * FROM groups WHERE id = ?', groupId);
  if (!g) return c.text('Group not found', 404);
  const shares = Math.max(1, parseInt(String(form.shares || '1'), 10) || 1);
  const paid = Math.max(0, parseInt(String(form.paid || '0'), 10) || 0);
  const sold = await dbFirst(c, 'SELECT COALESCE(SUM(shares),0) AS v FROM members WHERE group_id = ?', groupId);
  if (sold.v + shares > g.shares) {
    return c.html(layout(c.get('user'), 'members', 'Members', `<div class="alert red">Only ${g.shares - sold.v} share(s) left in ${esc(g.name)} — cannot add ${shares}.</div>`), 400);
  }
  if (paid > shares * g.share_rate) {
    return c.html(layout(c.get('user'), 'members', 'Members', '<div class="alert red">Paid amount cannot exceed the share value.</div>'), 400);
  }
  const r = await dbRun(c, 'INSERT INTO members (group_id, name, phone, cnic, shares, paid, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    groupId, String(form.name || '').trim(), String(form.phone || '').trim(), cnic, shares, paid, todayISO());
  if (paid > 0) {
    const maxR = await dbFirst(c, 'SELECT COALESCE(MAX(id),0) AS v FROM payments');
    const receipt = 'R-' + String((maxR.v || 0) + 1).padStart(3, '0');
    await dbRun(c, 'INSERT INTO payments (member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (?, ?, ?, ?, ?, ?, ?)',
      r.meta?.last_row_id, groupId, paid, 'Cash', todayISO(), 'Initial payment on registration', receipt);
  }
  return c.redirect('/members', 302);
});

app.get('/members/:id/edit', requireRole('organiser', 'manager'), async (c) => {
  const m = await dbFirst(c, 'SELECT * FROM members WHERE id = ?', c.req.param('id'));
  if (!m) return c.text('Member not found', 404);
  const token = await idemToken(c, 'member-edit');
  return c.html(layout(c.get('user'), 'members', 'Edit member', `
<div class="panel"><h3>Edit — ${esc(m.name)}</h3>
<form method="POST" action="/members/${m.id}/edit"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Full name</label><input name="name" required maxlength="100" value="${esc(m.name)}"></div>
<div><label>Phone</label><input name="phone" maxlength="20" value="${esc(m.phone || '')}"></div>
<div><label>CNIC (13 digits)</label><input name="cnic" required maxlength="15" value="${fmtCnic(m.cnic)}"></div>
<div><label>Shares</label><input name="shares" type="number" min="1" max="7" value="${m.shares}" required></div>
</div><button type="submit">Save changes</button> <a class="btn-small" href="/members">Back</a></form>
<p style="color:#8a8371;font-size:13px">Paid amounts are changed only through "Record payment" — never by editing the member.</p></div>`));
});

app.post('/members/:id/edit', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ''), 'member-edit');
  if (!idem.ok) return c.html(layout(c.get('user'), 'members', 'Members', `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const m = await dbFirst(c, 'SELECT * FROM members WHERE id = ?', c.req.param('id'));
  if (!m) return c.text('Member not found', 404);
  const cnic = normCnic(form.cnic);
  if (!cnic) return c.html(layout(c.get('user'), 'members', 'Members', '<div class="alert red">A valid 13-digit CNIC is required.</div>'), 400);
  await dbRun(c, 'UPDATE members SET name = ?, phone = ?, cnic = ?, shares = ? WHERE id = ?',
    String(form.name || '').trim(), String(form.phone || '').trim(), cnic,
    Math.max(1, parseInt(String(form.shares || '1'), 10) || 1), m.id);
  return c.redirect('/members', 302);
});

app.post('/members/:id/delete', requireRole('organiser'), async (c) => {
  const id = c.req.param('id');
  await dbRun(c, 'DELETE FROM meat_collection WHERE member_id = ?', id);
  await dbRun(c, 'DELETE FROM payments WHERE member_id = ?', id);
  await dbRun(c, 'DELETE FROM members WHERE id = ?', id);
  return c.redirect('/members', 302);
});

app.get('/members/:id/payment', requireRole('organiser', 'manager'), async (c) => {
  const m = await dbFirst(c, 'SELECT m.*, g.name AS gname, g.share_rate FROM members m JOIN groups g ON g.id = m.group_id WHERE m.id = ?', c.req.param('id'));
  if (!m) return c.text('Member not found', 404);
  const due = m.shares * m.share_rate - m.paid;
  const token = await idemToken(c, 'member-payment');
  return c.html(layout(c.get('user'), 'members', 'Record payment', `
<div class="panel"><h3>Record payment — ${esc(m.name)} (${esc(m.gname)})</h3>
<p>Share value ${money(m.shares * m.share_rate)} · paid ${money(m.paid)} · <b>balance due ${money(due)}</b></p>
<form method="POST" action="/members/${m.id}/payment"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Amount (Rs)</label><input name="amount" type="number" min="1" max="${due}" value="${due}" required></div>
<div><label>Method</label><select name="method"><option>Cash</option><option>Bank transfer</option><option>JazzCash</option></select></div>
<div><label>Date</label><input name="payment_date" type="date" value="${todayISO()}" required></div>
<div><label>Note</label><input name="note" maxlength="150"></div>
</div><button type="submit">Record payment</button> <a class="btn-small" href="/members">Back</a></form></div>`));
});

app.post('/members/:id/payment', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ''), 'member-payment');
  if (!idem.ok) return c.html(layout(c.get('user'), 'members', 'Members', `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const m = await dbFirst(c, 'SELECT m.*, g.share_rate FROM members m JOIN groups g ON g.id = m.group_id WHERE m.id = ?', c.req.param('id'));
  if (!m) return c.text('Member not found', 404);
  const amount = parseInt(String(form.amount || '0'), 10) || 0;
  const due = m.shares * m.share_rate - m.paid;
  if (amount <= 0 || amount > due) {
    return c.html(layout(c.get('user'), 'members', 'Members', `<div class="alert red">Amount must be between Rs 1 and the balance due (${money(due)}).</div>`), 400);
  }
  const maxR = await dbFirst(c, 'SELECT COALESCE(MAX(id),0) AS v FROM payments');
  const receipt = 'R-' + String((maxR.v || 0) + 1).padStart(3, '0');
  await dbRun(c, 'INSERT INTO payments (member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (?, ?, ?, ?, ?, ?, ?)',
    m.id, m.group_id, amount, String(form.method || 'Cash'), String(form.payment_date || todayISO()), String(form.note || '').trim(), receipt);
  await dbRun(c, 'UPDATE members SET paid = paid + ? WHERE id = ?', amount, m.id);
  return c.redirect('/members', 302);
});

app.get('/members/:id/statement', requireRole('organiser', 'manager', 'member'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  if (user.role === 'member' && Number(user.member_id) !== Number(id)) return c.html(layout(user, 'members', 'Not allowed', '<div class="alert">You can only view your own statement.</div>'), 403);
  const m = await dbFirst(c, 'SELECT m.*, g.name AS gname, g.share_rate, g.status, g.animal_type FROM members m JOIN groups g ON g.id = m.group_id WHERE m.id = ?', id);
  if (!m) return c.text('Member not found', 404);
  const [payments, coll] = await Promise.all([
    dbAll(c, 'SELECT * FROM payments WHERE member_id = ? ORDER BY payment_date', id),
    dbFirst(c, 'SELECT * FROM meat_collection WHERE member_id = ?', id),
  ]);
  const total = m.shares * m.share_rate;
  const due = total - m.paid;
  const org = await getSettings(c, ['organiser_name', 'organiser_phone', 'season']);
  const body = `
<div class="panel">
<div class="print-header" style="display:block"><b>${esc(org.organiser_name)}</b> · ${esc(org.season)} · Member statement · ${todayISO()}</div>
<h3>Member statement — ${esc(m.name)}</h3>
<table><tr><th>Group</th><th>Animal</th><th>Shares</th><th>Share rate</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th></tr>
<tr><td>${esc(m.gname)}</td><td>${esc(m.animal_type)}</td><td>${m.shares}</td><td>${money(m.share_rate)}</td><td>${money(total)}</td><td>${money(m.paid)}</td><td class="${due > 0 ? 'red' : 'green'}">${money(due)}</td><td><span class="badge b-${payStatus(m.shares, m.share_rate, m.paid)}">${payStatus(m.shares, m.share_rate, m.paid)}</span></td></tr></table>
<p>Phone: ${esc(m.phone || '—')} · CNIC: ${fmtCnic(m.cnic)}</p>
<h3>Payments</h3>
${payments.length ? `<table><tr><th>Receipt</th><th>Date</th><th>Method</th><th>Note</th><th>Amount</th></tr>
${payments.map((p) => `<tr><td>${esc(p.receipt_no || '')}</td><td>${esc(p.payment_date)}</td><td>${esc(p.method)}</td><td>${esc(p.note || '')}</td><td>${money(p.amount)}</td></tr>`).join('')}
<tr><td colspan="4"><b>Total paid</b></td><td><b>${money(m.paid)}</b></td></tr></table>` : '<p class="empty">No payments recorded yet.</p>'}
<h3>Meat</h3>
${coll ? `<p>${coll.weight_kg} kg — ${coll.collected ? `collected by ${esc(coll.receiver_name || '')} on ${esc(coll.collected_date || '')} ${coll.signed_off ? '(signed off)' : ''}` : 'not collected yet'}</p>` : '<p>Meat not distributed for this group yet.</p>'}
<p style="margin-top:24px">Organiser: ${esc(org.organiser_name)} · ${esc(org.organiser_phone)}</p>
<p class="no-print"><button onclick="window.print()">Print statement</button> <a class="btn-small" href="/members">Back to members</a></p>
</div>`;
  return c.html(layout(user, 'members', 'Member statement', body));
});

// ---------- 4. Animals ----------
async function syncAnimalCosts(c, groupId, animal) {
  // One animal per group: the costs ledger mirrors the purchase record.
  await dbRun(c, `DELETE FROM costs WHERE group_id = ? AND category IN ('Animal purchase','Transport','Feed')`, groupId);
  await dbRun(c, 'INSERT INTO costs (group_id, category, amount, paid, note) VALUES (?, ?, ?, 0, ?)',
    groupId, 'Animal purchase', animal.price, `${animal.breed || animal.animal_type || 'Animal'} — ${animal.seller || ''}`);
  if (animal.transport_cost > 0) await dbRun(c, 'INSERT INTO costs (group_id, category, amount, paid, note) VALUES (?, ?, ?, 0, ?)', groupId, 'Transport', animal.transport_cost, 'Mandi to home');
  if (animal.feed_cost > 0) await dbRun(c, 'INSERT INTO costs (group_id, category, amount, paid, note) VALUES (?, ?, ?, 0, ?)', groupId, 'Feed', animal.feed_cost, 'Feed until Eid');
}

app.get('/animals', requireRole('organiser', 'manager'), async (c) => {
  const user = c.get('user');
  const [animals, groups] = await Promise.all([
    dbAll(c, 'SELECT a.*, g.name AS gname FROM animals a JOIN groups g ON g.id = a.group_id ORDER BY a.id'),
    dbAll(c, `SELECT g.* FROM groups g WHERE g.status != 'Cancelled' AND NOT EXISTS (SELECT 1 FROM animals WHERE group_id = g.id) ORDER BY g.id`),
  ]);
  const token = await idemToken(c, 'animal-new');
  const body = `
${groups.length ? `<div class="panel"><h3>+ Add animal purchase</h3>
<form method="POST" action="/animals/new"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Group</label><select name="group_id" required>${groups.map((g) => `<option value="${g.id}">${esc(g.name)} (${esc(g.animal_type)})</option>`).join('')}</select></div>
<div><label>Mandi</label><input name="mandi" maxlength="80" placeholder="Multan Mandi"></div>
<div><label>Seller</label><input name="seller" maxlength="100" required></div>
<div><label>Purchase price (Rs)</label><input name="price" type="number" min="1" required></div>
<div><label>Weight (kg)</label><input name="weight_kg" type="number" min="0"></div>
<div><label>Breed</label><input name="breed" maxlength="60" placeholder="Sahiwal"></div>
<div><label>Age note</label><input name="age_note" maxlength="60" placeholder="2.5 years"></div>
<div><label>Vet / health check</label><select name="vet_check"><option value="1">Passed</option><option value="0">Not done</option></select></div>
<div><label>Transport cost (Rs)</label><input name="transport_cost" type="number" min="0" value="0"></div>
<div><label>Feed cost until Eid (Rs)</label><input name="feed_cost" type="number" min="0" value="0"></div>
<div><label>Note</label><input name="note" maxlength="200"></div>
</div><button type="submit">Save animal</button> <span style="color:#8a8371;font-size:13px">Purchase, transport and feed are added to the group's costs automatically.</span></form></div>` : '<div class="alert green">Every group already has its animal recorded.</div>'}
<div class="panel"><h3>Animals</h3>
<table><tr><th>Group</th><th>Mandi / seller</th><th>Price</th><th>Weight</th><th>Breed</th><th>Vet check</th><th>Transport</th><th>Feed</th><th>Total cost</th><th>Actions</th></tr>
${animals.map((a) => `<tr>
<td><b>${esc(a.gname)}</b></td><td>${esc(a.mandi || '')}<br>${esc(a.seller || '')}</td>
<td>${money(a.price)}</td><td>${a.weight_kg ? a.weight_kg + ' kg' : '—'}</td><td>${esc(a.breed || '')}<br><span style="color:#8a8371;font-size:12px">${esc(a.age_note || '')}</span></td>
<td>${a.vet_check ? '<span class="badge b-Paid">Passed</span>' : '<span class="badge b-Pending">Not done</span>'}</td>
<td>${money(a.transport_cost)}</td><td>${money(a.feed_cost)}</td>
<td><b>${money(a.price + a.transport_cost + a.feed_cost)}</b></td>
<td class="no-print"><a class="btn-small" href="/animals/${a.id}/edit">Edit</a>
<form class="inline-form" method="POST" action="/animals/${a.id}/delete" onsubmit="return confirm('Delete this animal record and its cost rows?')"><button type="submit" class="btn-small danger">Delete</button></form></td>
</tr>`).join('')}
</table></div>`;
  return c.html(layout(user, 'animals', 'Animals', body));
});

app.post('/animals/new', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ''), 'animal-new');
  if (!idem.ok) return c.html(layout(c.get('user'), 'animals', 'Animals', `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const groupId = parseInt(String(form.group_id || '0'), 10);
  const exists = await dbFirst(c, 'SELECT id FROM animals WHERE group_id = ?', groupId);
  if (exists) return c.html(layout(c.get('user'), 'animals', 'Animals', '<div class="alert red">This group already has an animal — edit it instead.</div>'), 400);
  const price = parseInt(String(form.price || '0'), 10) || 0;
  if (price <= 0) return c.html(layout(c.get('user'), 'animals', 'Animals', '<div class="alert red">A valid purchase price is required.</div>'), 400);
  const animal = {
    price,
    transport_cost: Math.max(0, parseInt(String(form.transport_cost || '0'), 10) || 0),
    feed_cost: Math.max(0, parseInt(String(form.feed_cost || '0'), 10) || 0),
    breed: String(form.breed || '').trim(),
    seller: String(form.seller || '').trim(),
  };
  await dbRun(c, 'INSERT INTO animals (group_id, mandi, seller, price, weight_kg, breed, age_note, vet_check, transport_cost, feed_cost, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    groupId, String(form.mandi || '').trim(), animal.seller, price,
    parseInt(String(form.weight_kg || '0'), 10) || 0, animal.breed, String(form.age_note || '').trim(),
    String(form.vet_check || '0') === '1' ? 1 : 0, animal.transport_cost, animal.feed_cost, String(form.note || '').trim());
  await syncAnimalCosts(c, groupId, animal);
  return c.redirect('/animals', 302);
});

app.get('/animals/:id/edit', requireRole('organiser', 'manager'), async (c) => {
  const a = await dbFirst(c, 'SELECT a.*, g.name AS gname FROM animals a JOIN groups g ON g.id = a.group_id WHERE a.id = ?', c.req.param('id'));
  if (!a) return c.text('Animal not found', 404);
  const token = await idemToken(c, 'animal-edit');
  return c.html(layout(c.get('user'), 'animals', 'Edit animal', `
<div class="panel"><h3>Edit animal — ${esc(a.gname)}</h3>
<form method="POST" action="/animals/${a.id}/edit"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Mandi</label><input name="mandi" maxlength="80" value="${esc(a.mandi || '')}"></div>
<div><label>Seller</label><input name="seller" maxlength="100" required value="${esc(a.seller || '')}"></div>
<div><label>Purchase price (Rs)</label><input name="price" type="number" min="1" value="${a.price}" required></div>
<div><label>Weight (kg)</label><input name="weight_kg" type="number" min="0" value="${a.weight_kg || 0}"></div>
<div><label>Breed</label><input name="breed" maxlength="60" value="${esc(a.breed || '')}"></div>
<div><label>Age note</label><input name="age_note" maxlength="60" value="${esc(a.age_note || '')}"></div>
<div><label>Vet / health check</label><select name="vet_check"><option value="1" ${a.vet_check ? 'selected' : ''}>Passed</option><option value="0" ${!a.vet_check ? 'selected' : ''}>Not done</option></select></div>
<div><label>Transport cost (Rs)</label><input name="transport_cost" type="number" min="0" value="${a.transport_cost}"></div>
<div><label>Feed cost until Eid (Rs)</label><input name="feed_cost" type="number" min="0" value="${a.feed_cost}"></div>
<div><label>Note</label><input name="note" maxlength="200" value="${esc(a.note || '')}"></div>
</div><button type="submit">Save changes</button> <a class="btn-small" href="/animals">Back</a></form></div>`));
});

app.post('/animals/:id/edit', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ''), 'animal-edit');
  if (!idem.ok) return c.html(layout(c.get('user'), 'animals', 'Animals', `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const a = await dbFirst(c, 'SELECT * FROM animals WHERE id = ?', c.req.param('id'));
  if (!a) return c.text('Animal not found', 404);
  const price = parseInt(String(form.price || '0'), 10) || 0;
  if (price <= 0) return c.html(layout(c.get('user'), 'animals', 'Animals', '<div class="alert red">A valid purchase price is required.</div>'), 400);
  const animal = {
    price,
    transport_cost: Math.max(0, parseInt(String(form.transport_cost || '0'), 10) || 0),
    feed_cost: Math.max(0, parseInt(String(form.feed_cost || '0'), 10) || 0),
    breed: String(form.breed || '').trim(),
    seller: String(form.seller || '').trim(),
  };
  await dbRun(c, 'UPDATE animals SET mandi = ?, seller = ?, price = ?, weight_kg = ?, breed = ?, age_note = ?, vet_check = ?, transport_cost = ?, feed_cost = ?, note = ? WHERE id = ?',
    String(form.mandi || '').trim(), animal.seller, price, parseInt(String(form.weight_kg || '0'), 10) || 0,
    animal.breed, String(form.age_note || '').trim(), String(form.vet_check || '0') === '1' ? 1 : 0,
    animal.transport_cost, animal.feed_cost, String(form.note || '').trim(), a.id);
  await syncAnimalCosts(c, a.group_id, animal);
  return c.redirect('/animals', 302);
});

app.post('/animals/:id/delete', requireRole('organiser', 'manager'), async (c) => {
  const a = await dbFirst(c, 'SELECT * FROM animals WHERE id = ?', c.req.param('id'));
  if (!a) return c.text('Animal not found', 404);
  await dbRun(c, `DELETE FROM costs WHERE group_id = ? AND category IN ('Animal purchase','Transport','Feed')`, a.group_id);
  await dbRun(c, 'DELETE FROM animals WHERE id = ?', a.id);
  return c.redirect('/animals', 302);
});

// ---------- 5. Qasai ----------
app.get('/qasai', requireRole('organiser', 'manager'), async (c) => {
  const user = c.get('user');
  const [roster, fees] = await Promise.all([
    dbAll(c, 'SELECT * FROM qasai ORDER BY id'),
    dbAll(c, `SELECT co.*, g.name AS gname, q.name AS qname FROM costs co JOIN groups g ON g.id = co.group_id LEFT JOIN slots s ON s.group_id = co.group_id LEFT JOIN qasai q ON q.id = s.qasai_id WHERE co.category = 'Qasai fee' GROUP BY co.id ORDER BY co.id`),
  ]);
  const token = await idemToken(c, 'qasai-new');
  const body = `
<div class="panel"><h3>+ Add qasai</h3>
<form method="POST" action="/qasai/new"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Name</label><input name="name" required maxlength="100"></div>
<div><label>Phone</label><input name="phone" maxlength="20" placeholder="0300-1234567"></div>
<div><label>Rate per cow (Rs)</label><input name="rate_cow" type="number" min="0" value="15000" required></div>
<div><label>Rate per goat (Rs)</label><input name="rate_goat" type="number" min="0" value="8000" required></div>
<div><label>Skill note</label><input name="skill_note" maxlength="150" placeholder="e.g. 25 years — cows, clean cuts"></div>
<div><label>Past jobs</label><input name="past_jobs" type="number" min="0" value="0"></div>
</div><button type="submit">Add qasai</button></form></div>
<div class="panel"><h3>Qasai roster</h3>
<table><tr><th>Name</th><th>Phone</th><th>Rate / cow</th><th>Rate / goat</th><th>Skill</th><th>Past jobs</th><th>Actions</th></tr>
${roster.map((q) => `<tr>
<td><b>${esc(q.name)}</b></td><td>${esc(q.phone || '')}</td><td>${money(q.rate_cow)}</td><td>${money(q.rate_goat)}</td>
<td>${esc(q.skill_note || '')}</td><td>${q.past_jobs}</td>
<td class="no-print"><a class="btn-small" href="/qasai/${q.id}/edit">Edit</a>
${waBtn(q.phone, `Assalam-o-Alaikum ${q.name}, Eid-ul-Adha 2027 slaughter booking — please confirm your availability. — Qurbani Organiser`, 'WhatsApp')}
${user.role === 'organiser' ? `<form class="inline-form" method="POST" action="/qasai/${q.id}/delete" onsubmit="return confirm('Delete this qasai?')"><button type="submit" class="btn-small danger">Delete</button></form>` : ''}</td>
</tr>`).join('')}
</table></div>
<div class="panel"><h3>Qasai fees (per group)</h3>
<table><tr><th>Group</th><th>Qasai</th><th>Fee</th><th>Status</th><th>Action</th></tr>
${fees.map((f) => `<tr><td>${esc(f.gname)}</td><td>${esc(f.qname || '—')}</td><td>${money(f.amount)}</td>
<td>${f.paid ? '<span class="badge b-Paid">Paid</span>' : '<span class="badge b-Pending">Unpaid</span>'}</td>
<td class="no-print">${f.paid ? '' : `<form class="inline-form" method="POST" action="/qasai/fee/${f.id}/pay"><button type="submit" class="btn-small green">Mark paid</button></form>`}</td></tr>`).join('')}
</table></div>`;
  return c.html(layout(user, 'qasai', 'Qasai', body));
});

app.post('/qasai/new', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ''), 'qasai-new');
  if (!idem.ok) return c.html(layout(c.get('user'), 'qasai', 'Qasai', `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  await dbRun(c, 'INSERT INTO qasai (name, phone, rate_cow, rate_goat, skill_note, past_jobs) VALUES (?, ?, ?, ?, ?, ?)',
    String(form.name || '').trim(), String(form.phone || '').trim(),
    Math.max(0, parseInt(String(form.rate_cow || '0'), 10) || 0),
    Math.max(0, parseInt(String(form.rate_goat || '0'), 10) || 0),
    String(form.skill_note || '').trim(), Math.max(0, parseInt(String(form.past_jobs || '0'), 10) || 0));
  return c.redirect('/qasai', 302);
});

app.get('/qasai/:id/edit', requireRole('organiser', 'manager'), async (c) => {
  const q = await dbFirst(c, 'SELECT * FROM qasai WHERE id = ?', c.req.param('id'));
  if (!q) return c.text('Qasai not found', 404);
  const token = await idemToken(c, 'qasai-edit');
  return c.html(layout(c.get('user'), 'qasai', 'Edit qasai', `
<div class="panel"><h3>Edit — ${esc(q.name)}</h3>
<form method="POST" action="/qasai/${q.id}/edit"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Name</label><input name="name" required maxlength="100" value="${esc(q.name)}"></div>
<div><label>Phone</label><input name="phone" maxlength="20" value="${esc(q.phone || '')}"></div>
<div><label>Rate per cow (Rs)</label><input name="rate_cow" type="number" min="0" value="${q.rate_cow}" required></div>
<div><label>Rate per goat (Rs)</label><input name="rate_goat" type="number" min="0" value="${q.rate_goat}" required></div>
<div><label>Skill note</label><input name="skill_note" maxlength="150" value="${esc(q.skill_note || '')}"></div>
<div><label>Past jobs</label><input name="past_jobs" type="number" min="0" value="${q.past_jobs}"></div>
</div><button type="submit">Save changes</button> <a class="btn-small" href="/qasai">Back</a></form></div>`));
});

app.post('/qasai/:id/edit', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ''), 'qasai-edit');
  if (!idem.ok) return c.html(layout(c.get('user'), 'qasai', 'Qasai', `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  await dbRun(c, 'UPDATE qasai SET name = ?, phone = ?, rate_cow = ?, rate_goat = ?, skill_note = ?, past_jobs = ? WHERE id = ?',
    String(form.name || '').trim(), String(form.phone || '').trim(),
    Math.max(0, parseInt(String(form.rate_cow || '0'), 10) || 0),
    Math.max(0, parseInt(String(form.rate_goat || '0'), 10) || 0),
    String(form.skill_note || '').trim(), Math.max(0, parseInt(String(form.past_jobs || '0'), 10) || 0),
    c.req.param('id'));
  return c.redirect('/qasai', 302);
});

app.post('/qasai/:id/delete', requireRole('organiser'), async (c) => {
  const used = await dbFirst(c, 'SELECT id FROM slots WHERE qasai_id = ? LIMIT 1', c.req.param('id'));
  if (used) return c.html(layout(c.get('user'), 'qasai', 'Qasai', '<div class="alert red">This qasai has slaughter slots — remove the slots first.</div>'), 400);
  await dbRun(c, 'DELETE FROM qasai WHERE id = ?', c.req.param('id'));
  return c.redirect('/qasai', 302);
});

app.post('/qasai/fee/:id/pay', requireRole('organiser', 'manager'), async (c) => {
  await dbRun(c, 'UPDATE costs SET paid = 1 WHERE id = ? AND category = ?', c.req.param('id'), 'Qasai fee');
  return c.redirect('/qasai', 302);
});

// ---------- 6. Slaughter schedule ----------
app.get('/slaughter', requireRole('organiser', 'manager'), async (c) => {
  const user = c.get('user');
  const warn = c.req.query('warn') || '';
  const [slots, groups, roster] = await Promise.all([
    dbAll(c, 'SELECT s.*, g.name AS gname, q.name AS qname, q.phone AS qphone FROM slots s JOIN groups g ON g.id = s.group_id JOIN qasai q ON q.id = s.qasai_id ORDER BY s.slot_date, s.slot_time'),
    dbAll(c, `SELECT * FROM groups WHERE status NOT IN ('Cancelled','Distributed','Closed') ORDER BY id`),
    dbAll(c, 'SELECT * FROM qasai ORDER BY id'),
  ]);
  const token = await idemToken(c, 'slot-new');
  const body = `
${warn ? `<div class="alert">Warning: ${esc(warn)}</div>` : ''}
<div class="panel"><h3>+ Book a slaughter slot</h3>
<form method="POST" action="/slaughter/new"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Group</label><select name="group_id" required>${groups.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join('')}</select></div>
<div><label>Qasai</label><select name="qasai_id" required>${roster.map((q) => `<option value="${q.id}">${esc(q.name)} — ${money(q.rate_cow)}/cow</option>`).join('')}</select></div>
<div><label>Day</label><select name="slot_day"><option>Day 1</option><option>Day 2</option><option>Day 3</option></select></div>
<div><label>Date</label><input name="slot_date" type="date" value="2027-06-17" required></div>
<div><label>Time</label><input name="slot_time" type="time" value="07:00" required></div>
<div><label>Location</label><input name="location" maxlength="150" placeholder="e.g. Al-Rehman house, Multan"></div>
</div><button type="submit">Book slot</button> <span style="color:#8a8371;font-size:13px">A qasai double-booked at the same date and time is blocked.</span></form></div>
<div class="panel"><h3>Slots</h3>
<table><tr><th>Day</th><th>Date</th><th>Time</th><th>Group</th><th>Qasai</th><th>Location</th><th>Status</th><th>Actions</th></tr>
${slots.map((s) => `<tr>
<td>${esc(s.slot_day)}</td><td>${esc(s.slot_date)}</td><td>${esc(s.slot_time)}</td><td>${esc(s.gname)}</td>
<td>${esc(s.qname)}<br>${waBtn(s.qphone, `Assalam-o-Alaikum ${s.qname}, your slaughter slot for ${s.gname} is ${s.slot_day} ${s.slot_date} at ${s.slot_time}, ${s.location || ''}. Please confirm. — Qurbani Organiser`, 'WhatsApp')}</td>
<td>${esc(s.location || '')}</td>
<td><form class="inline-form" method="POST" action="/slaughter/${s.id}/status"><select name="status" class="status-select" onchange="this.form.submit()">
${['Scheduled', 'In progress', 'Done'].map((st) => `<option ${st === s.status ? 'selected' : ''}>${st}</option>`).join('')}</select></form></td>
<td class="no-print"><a class="btn-small" href="/slaughter/${s.id}/edit">Edit</a>
<form class="inline-form" method="POST" action="/slaughter/${s.id}/delete" onsubmit="return confirm('Delete this slot?')"><button type="submit" class="btn-small danger">Delete</button></form></td>
</tr>`).join('')}
</table></div>`;
  return c.html(layout(user, 'slaughter', 'Slaughter schedule', body));
});

app.post('/slaughter/new', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ''), 'slot-new');
  if (!idem.ok) return c.html(layout(c.get('user'), 'slaughter', 'Slaughter', `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const groupId = parseInt(String(form.group_id || '0'), 10);
  const qasaiId = parseInt(String(form.qasai_id || '0'), 10);
  const date = String(form.slot_date || '');
  const time = String(form.slot_time || '');
  const conf = await findSlotConflicts(c, date, time, qasaiId, groupId, 0);
  if (conf.blocks.length > 0) {
    return c.html(layout(c.get('user'), 'slaughter', 'Slaughter', `<div class="alert red">Cannot book — ${esc(conf.blocks.join('; '))}</div><p><a class="btn-small" href="/slaughter">Back to slots</a></p>`), 400);
  }
  await dbRun(c, 'INSERT INTO slots (group_id, qasai_id, slot_date, slot_day, slot_time, location, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
    groupId, qasaiId, date, String(form.slot_day || 'Day 1'), time, String(form.location || '').trim(), 'Scheduled');
  const q = conf.warnings.length ? `?warn=${encodeURIComponent(conf.warnings.join('; '))}` : '';
  return c.redirect('/slaughter' + q, 302);
});

app.post('/slaughter/:id/status', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const status = String(form.status || '');
  if (!['Scheduled', 'In progress', 'Done'].includes(status)) return c.text('Bad status', 400);
  await dbRun(c, 'UPDATE slots SET status = ? WHERE id = ?', status, c.req.param('id'));
  return c.redirect('/slaughter', 302);
});

app.get('/slaughter/:id/edit', requireRole('organiser', 'manager'), async (c) => {
  const s = await dbFirst(c, 'SELECT * FROM slots WHERE id = ?', c.req.param('id'));
  if (!s) return c.text('Slot not found', 404);
  const [groups, roster] = await Promise.all([
    dbAll(c, 'SELECT * FROM groups ORDER BY id'),
    dbAll(c, 'SELECT * FROM qasai ORDER BY id'),
  ]);
  const token = await idemToken(c, 'slot-edit');
  return c.html(layout(c.get('user'), 'slaughter', 'Edit slot', `
<div class="panel"><h3>Edit slot</h3>
<form method="POST" action="/slaughter/${s.id}/edit"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Group</label><select name="group_id">${groups.map((g) => `<option value="${g.id}" ${g.id === s.group_id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></div>
<div><label>Qasai</label><select name="qasai_id">${roster.map((q) => `<option value="${q.id}" ${q.id === s.qasai_id ? 'selected' : ''}>${esc(q.name)}</option>`).join('')}</select></div>
<div><label>Day</label><select name="slot_day">${['Day 1', 'Day 2', 'Day 3'].map((d) => `<option ${d === s.slot_day ? 'selected' : ''}>${d}</option>`).join('')}</select></div>
<div><label>Date</label><input name="slot_date" type="date" value="${esc(s.slot_date)}" required></div>
<div><label>Time</label><input name="slot_time" type="time" value="${esc(s.slot_time)}" required></div>
<div><label>Location</label><input name="location" maxlength="150" value="${esc(s.location || '')}"></div>
</div><button type="submit">Save changes</button> <a class="btn-small" href="/slaughter">Back</a></form></div>`));
});

app.post('/slaughter/:id/edit', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ''), 'slot-edit');
  if (!idem.ok) return c.html(layout(c.get('user'), 'slaughter', 'Slaughter', `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const s = await dbFirst(c, 'SELECT * FROM slots WHERE id = ?', c.req.param('id'));
  if (!s) return c.text('Slot not found', 404);
  const groupId = parseInt(String(form.group_id || '0'), 10);
  const qasaiId = parseInt(String(form.qasai_id || '0'), 10);
  const date = String(form.slot_date || '');
  const time = String(form.slot_time || '');
  const conf = await findSlotConflicts(c, date, time, qasaiId, groupId, s.id);
  if (conf.blocks.length > 0) {
    return c.html(layout(c.get('user'), 'slaughter', 'Slaughter', `<div class="alert red">Cannot move — ${esc(conf.blocks.join('; '))}</div><p><a class="btn-small" href="/slaughter">Back to slots</a></p>`), 400);
  }
  await dbRun(c, 'UPDATE slots SET group_id = ?, qasai_id = ?, slot_date = ?, slot_day = ?, slot_time = ?, location = ? WHERE id = ?',
    groupId, qasaiId, date, String(form.slot_day || 'Day 1'), time, String(form.location || '').trim(), s.id);
  return c.redirect('/slaughter', 302);
});

app.post('/slaughter/:id/delete', requireRole('organiser', 'manager'), async (c) => {
  await dbRun(c, 'DELETE FROM slots WHERE id = ?', c.req.param('id'));
  return c.redirect('/slaughter', 302);
});

// ---------- 7. Meat distribution ----------
app.get('/meat', requireRole('organiser', 'manager', 'member'), async (c) => {
  const user = c.get('user');
  let rows;
  if (user.role === 'member') {
    rows = await dbAll(c, `SELECT mc.*, m.name AS mname, g.name AS gname FROM meat_collection mc JOIN members m ON m.id = mc.member_id JOIN groups g ON g.id = mc.group_id WHERE mc.member_id = ?`, user.member_id);
  } else {
    rows = await dbAll(c, `SELECT mc.*, m.name AS mname, g.name AS gname FROM meat_collection mc JOIN members m ON m.id = mc.member_id JOIN groups g ON g.id = mc.group_id ORDER BY g.id, m.id`);
  }
  let records;
  if (user.role === 'member') {
    const me = await dbFirst(c, 'SELECT group_id FROM members WHERE id = ?', user.member_id);
    records = me ? await dbAll(c, 'SELECT mt.*, g.name AS gname FROM meat mt JOIN groups g ON g.id = mt.group_id WHERE mt.group_id = ?', me.group_id) : [];
  } else {
    records = await dbAll(c, 'SELECT mt.*, g.name AS gname FROM meat mt JOIN groups g ON g.id = mt.group_id ORDER BY mt.id');
  }
  const [groups, charityRows] = await Promise.all([
    user.role === 'member' ? [] : dbAll(c, `SELECT * FROM groups WHERE status = 'Slaughtered' AND NOT EXISTS (SELECT 1 FROM meat WHERE group_id = groups.id) ORDER BY id`),
    user.role === 'member' ? [] : dbAll(c, 'SELECT ch.*, g.name AS gname FROM charity ch JOIN groups g ON g.id = ch.group_id ORDER BY ch.id'),
  ]);
  const token = user.role === 'member' ? '' : await idemToken(c, 'meat-new');
  const ctoken = user.role === 'member' ? '' : await idemToken(c, 'charity-new');
  const body = `
${user.role !== 'member' && groups.length ? `<div class="panel"><h3>+ Record meat weight (slaughtered group)</h3>
<form method="POST" action="/meat/new"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Group</label><select name="group_id" required>${groups.map((g) => `<option value="${g.id}">${esc(g.name)} — ${g.shares} shares</option>`).join('')}</select></div>
<div><label>Total meat weight (kg)</label><input name="total_weight_kg" type="number" min="1" required placeholder="168"></div>
<div><label>Members' share (kg)</label><input name="member_kg" type="number" min="0" required placeholder="147"></div>
<div><label>Charity third-share (kg)</label><input name="charity_kg" type="number" min="0" required placeholder="21"></div>
<div><label>Note</label><input name="note" maxlength="200" placeholder="e.g. Weighed after slaughter"></div>
</div><button type="submit">Record meat</button> <span style="color:#8a8371;font-size:13px">Members' + charity must equal the total. Per-member kg is split by shares automatically.</span></form></div>` : ''}
<div class="panel"><h3>Meat records</h3>
${records.length ? `<table><tr><th>Group</th><th>Total</th><th>Members</th><th>Charity</th><th>Note</th><th>Actions</th></tr>
${records.map((r) => `<tr><td><b>${esc(r.gname)}</b></td><td>${r.total_weight_kg} kg</td><td>${r.member_kg} kg</td><td>${r.charity_kg} kg</td><td>${esc(r.note || '')}</td>
<td class="no-print">${user.role === 'organiser' ? `<form class="inline-form" method="POST" action="/meat/${r.id}/delete" onsubmit="return confirm('Delete this meat record, collections and charity rows?')"><button type="submit" class="btn-small danger">Delete</button></form>` : ''}</td></tr>`).join('')}</table>` : '<p class="empty">No meat recorded yet — record it once a group is slaughtered.</p>'}</div>
<div class="panel"><h3>Per-member collection</h3>
<table><tr><th>Member</th><th>Group</th><th>Weight</th><th>Collected</th><th>Receiver</th><th>Signed off</th><th>Action</th></tr>
${rows.map((r) => `<tr>
<td>${esc(r.mname)}</td><td>${esc(r.gname)}</td><td>${r.weight_kg} kg</td>
<td>${r.collected ? '<span class="badge b-Paid">Collected</span>' : '<span class="badge b-Pending">Pending</span>'}</td>
<td>${esc(r.receiver_name || '')}</td><td>${r.signed_off ? 'Yes' : 'No'}</td>
<td class="no-print">${r.collected ? (r.collected_date || '') : (user.role === 'member' ? `<form class="inline-form" method="POST" action="/meat/collection/${r.id}/collect"><input type="hidden" name="receiver_name" value="${esc(r.mname)}"><button type="submit" class="btn-small green">I collected my meat</button></form>` : `<form class="inline-form" method="POST" action="/meat/collection/${r.id}/collect"><input name="receiver_name" placeholder="Receiver name" required style="width:130px"><button type="submit" class="btn-small green">Mark collected</button></form>`)}</td>
</tr>`).join('')}
</table></div>
${user.role !== 'member' ? `<div class="panel"><h3>Charity third-share</h3>
${charityRows.length ? `<table><tr><th>Group</th><th>Recipient</th><th>Weight</th><th>Kind</th><th>Date</th><th>Note</th></tr>
${charityRows.map((r) => `<tr><td>${esc(r.gname)}</td><td>${esc(r.recipient)}</td><td>${r.weight_kg} kg</td><td>${esc(r.kind)}</td><td>${esc(r.dist_date || '')}</td><td>${esc(r.note || '')}</td></tr>`).join('')}</table>` : '<p class="empty">No charity distribution recorded yet.</p>'}
<form method="POST" action="/meat/charity/new" style="margin-top:12px"><input type="hidden" name="_idem" value="${ctoken}">
<div class="form-grid">
<div><label>Group</label><select name="group_id" required>${await dbAll(c, 'SELECT id, name FROM groups WHERE id IN (SELECT group_id FROM meat) ORDER BY id').then((gs) => gs.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join(''))}</select></div>
<div><label>Recipient</label><input name="recipient" required maxlength="120" placeholder="e.g. Fatima Bibi (widow)"></div>
<div><label>Weight (kg)</label><input name="weight_kg" type="number" min="1" required></div>
<div><label>Kind</label><select name="kind"><option>Family</option><option>Madrasa</option><option>Masjid</option></select></div>
<div><label>Date</label><input name="dist_date" type="date" value="${todayISO()}"></div>
<div><label>Note</label><input name="note" maxlength="150"></div>
</div><button type="submit">Add charity distribution</button></form></div>` : ''}`;
  return c.html(layout(user, 'meat', 'Meat distribution', body));
});

app.post('/meat/new', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ''), 'meat-new');
  if (!idem.ok) return c.html(layout(c.get('user'), 'meat', 'Meat', `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const groupId = parseInt(String(form.group_id || '0'), 10);
  const total = parseInt(String(form.total_weight_kg || '0'), 10) || 0;
  const memberKg = parseInt(String(form.member_kg || '0'), 10) || 0;
  const charityKg = parseInt(String(form.charity_kg || '0'), 10) || 0;
  if (total <= 0 || memberKg + charityKg !== total) {
    return c.html(layout(c.get('user'), 'meat', 'Meat', '<div class="alert red">Members\u2019 kg + charity kg must equal the total weight.</div>'), 400);
  }
  const g = await dbFirst(c, 'SELECT * FROM groups WHERE id = ?', groupId);
  if (!g) return c.text('Group not found', 404);
  const r = await dbRun(c, 'INSERT INTO meat (group_id, total_weight_kg, member_kg, charity_kg, note) VALUES (?, ?, ?, ?, ?)',
    groupId, total, memberKg, charityKg, String(form.note || '').trim());
  const members = await dbAll(c, 'SELECT * FROM members WHERE group_id = ?', groupId);
  for (const m of members) {
    const kg = Math.round((memberKg * m.shares) / g.shares);
    await dbRun(c, 'INSERT INTO meat_collection (group_id, member_id, weight_kg, collected, receiver_name, signed_off, collected_date) VALUES (?, ?, ?, 0, ?, 0, ?)',
      groupId, m.id, kg, '', '');
  }
  return c.redirect('/meat', 302);
});

app.post('/meat/collection/:id/collect', requireRole('organiser', 'manager', 'member'), async (c) => {
  const form = await c.req.parseBody();
  const user = c.get('user');
  const row = await dbFirst(c, 'SELECT * FROM meat_collection WHERE id = ?', c.req.param('id'));
  if (!row) return c.text('Collection not found', 404);
  if (user.role === 'member' && Number(user.member_id) !== Number(row.member_id)) {
    return c.html(layout(user, 'meat', 'Not allowed', '<div class="alert">You can only mark your own meat collected.</div>'), 403);
  }
  await dbRun(c, 'UPDATE meat_collection SET collected = 1, receiver_name = ?, signed_off = 1, collected_date = ? WHERE id = ?',
    String(form.receiver_name || '').trim() || (await dbFirst(c, 'SELECT name FROM members WHERE id = ?', row.member_id))?.name || '', todayISO(), row.id);
  return c.redirect('/meat', 302);
});

app.post('/meat/charity/new', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ''), 'charity-new');
  if (!idem.ok) return c.html(layout(c.get('user'), 'meat', 'Meat', `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  await dbRun(c, 'INSERT INTO charity (group_id, recipient, weight_kg, kind, dist_date, note) VALUES (?, ?, ?, ?, ?, ?)',
    parseInt(String(form.group_id || '0'), 10), String(form.recipient || '').trim(),
    Math.max(1, parseInt(String(form.weight_kg || '0'), 10) || 1), String(form.kind || 'Family'),
    String(form.dist_date || todayISO()), String(form.note || '').trim());
  return c.redirect('/meat', 302);
});

app.post('/meat/:id/delete', requireRole('organiser'), async (c) => {
  const r = await dbFirst(c, 'SELECT * FROM meat WHERE id = ?', c.req.param('id'));
  if (!r) return c.text('Meat record not found', 404);
  await dbRun(c, 'DELETE FROM meat_collection WHERE group_id = ?', r.group_id);
  await dbRun(c, 'DELETE FROM charity WHERE group_id = ?', r.group_id);
  await dbRun(c, 'DELETE FROM meat WHERE id = ?', r.id);
  return c.redirect('/meat', 302);
});

// ---------- 8. Money & P&L ----------
app.get('/money', requireRole('organiser', 'manager'), async (c) => {
  const user = c.get('user');
  const m = await seasonMoney(c);
  const [perGroup, costsByCat, expenses] = await Promise.all([
    dbAll(c, `SELECT g.id, g.name, g.total_cost, g.status, COALESCE(SUM(m.paid),0) AS paid,
      (SELECT COALESCE(SUM(amount),0) FROM costs WHERE group_id = g.id) AS costs
      FROM groups g LEFT JOIN members m ON m.group_id = g.id GROUP BY g.id ORDER BY g.id`),
    dbAll(c, `SELECT category, COALESCE(SUM(amount),0) AS total, COALESCE(SUM(CASE WHEN paid = 1 THEN amount ELSE 0 END),0) AS paid FROM costs GROUP BY category ORDER BY total DESC`),
    dbAll(c, 'SELECT * FROM expenses ORDER BY expense_date DESC'),
  ]);
  const expToken = await idemToken(c, 'expense-new');
  const groupsForExpense = await dbAll(c, 'SELECT id, name FROM groups ORDER BY id');
  const body = `
<div class="cards">
<div class="card"><div class="k">Total dues</div><div class="v">${money(m.totalDues)}</div></div>
<div class="card"><div class="k">Collected</div><div class="v green">${money(m.collected)}</div></div>
<div class="card"><div class="k">Dues outstanding</div><div class="v ${m.duesOutstanding > 0 ? 'red' : 'green'}">${money(m.duesOutstanding)}</div></div>
<div class="card"><div class="k">Total costs</div><div class="v">${money(m.totalCosts)}</div></div>
<div class="card"><div class="k">Costs paid</div><div class="v">${money(m.costsPaid)}</div></div>
<div class="card"><div class="k">Costs payable</div><div class="v">${money(m.costsPayable)}</div></div>
<div class="card"><div class="k">Total outstanding</div><div class="v red">${money(m.outstanding)}</div></div>
<div class="card"><div class="k">Donations</div><div class="v green">${money(m.donations)}</div></div>
<div class="card"><div class="k">Cash on hand</div><div class="v">${money(m.cashOnHand)}</div></div>
</div>
<div class="panel"><h3>How the outstanding is made up</h3>
<p>Member dues still to collect: <b>${money(m.duesOutstanding)}</b> + costs still to pay: <b>${money(m.costsPayable)}</b> = <b>${money(m.outstanding)}</b>.</p>
<p style="color:#8a8371;font-size:13px">The season balances exactly when all dues are collected: total dues ${money(m.totalDues)} = total costs ${money(m.totalCosts)}. Donations (${money(m.donations)}) are a separate charity ledger — see Donations.</p></div>
<div class="panel"><h3>Per-group P&L</h3>
<table><tr><th>Group</th><th>Status</th><th>Dues</th><th>Collected</th><th>Outstanding</th><th>Costs</th><th>Costs paid</th><th>Surplus / deficit</th></tr>
${perGroup.map((g) => {
  const out = g.total_cost - g.paid;
  const surplus = g.paid - g.costs;
  return `<tr><td>${esc(g.name)}</td><td><span class="badge b-${esc(g.status)}">${esc(g.status)}</span></td>
<td>${money(g.total_cost)}</td><td>${money(g.paid)}</td><td class="${out > 0 ? 'red' : 'green'}">${money(out)}</td>
<td>${money(g.costs)}</td><td>${money(g.costs_paid ?? 0)}</td><td class="${surplus >= 0 ? 'green' : 'red'}">${money(surplus)}</td></tr>`;
}).join('')}
</table></div>
<div class="panel"><h3>Costs by category</h3>
<table><tr><th>Category</th><th>Total</th><th>Paid</th><th>Payable</th></tr>
${costsByCat.map((r) => `<tr><td>${esc(r.category)}</td><td>${money(r.total)}</td><td>${money(r.paid)}</td><td>${money(r.total - r.paid)}</td></tr>`).join('')}
</table></div>
<div class="panel"><h3>Extra expenses</h3>
<form method="POST" action="/expenses/new" style="margin-bottom:12px"><input type="hidden" name="_idem" value="${expToken}">
<div class="form-grid">
<div><label>Category</label><input name="category" required maxlength="80" placeholder="e.g. Mandi entry fee"></div>
<div><label>Amount (Rs)</label><input name="amount" type="number" min="1" required></div>
<div><label>Group (optional)</label><select name="group_id"><option value="">— Season —</option>${groupsForExpense.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join('')}</select></div>
<div><label>Date</label><input name="expense_date" type="date" value="${todayISO()}" required></div>
<div><label>Note</label><input name="note" maxlength="150"></div>
</div><button type="submit">Add expense</button></form>
${expenses.length ? `<table><tr><th>Date</th><th>Category</th><th>Group</th><th>Amount</th><th>Note</th><th>Actions</th></tr>
${expenses.map((e) => `<tr><td>${esc(e.expense_date)}</td><td>${esc(e.category)}</td><td>${e.group_id || '—'}</td><td>${money(e.amount)}</td><td>${esc(e.note || '')}</td><td class="no-print"><form class="inline-form" method="POST" action="/expenses/${e.id}/delete" onsubmit="return confirm('Delete this expense?')"><button type="submit" class="btn-small danger">Delete</button></form></td></tr>`).join('')}</table>` : '<p class="empty">No extra expenses recorded yet.</p>'}
<p class="no-print"><a class="btn-small green" href="/reports/pl">Season P&L report (printable)</a></p></div>`;
  return c.html(layout(user, 'money', 'Money & P&L', body));
});

app.post('/expenses/new', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ''), 'expense-new');
  if (!idem.ok) return c.html(layout(c.get('user'), 'money', 'Money & P&L', `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const amount = parseInt(String(form.amount || '0'), 10) || 0;
  if (amount <= 0) return c.html(layout(c.get('user'), 'money', 'Money & P&L', '<div class="alert red">A valid amount is required.</div>'), 400);
  const gid = parseInt(String(form.group_id || '0'), 10) || null;
  await dbRun(c, 'INSERT INTO expenses (category, amount, group_id, expense_date, note) VALUES (?, ?, ?, ?, ?)',
    String(form.category || '').trim(), amount, gid, String(form.expense_date || todayISO()), String(form.note || '').trim());
  return c.redirect('/money', 302);
});

app.post('/expenses/:id/delete', requireRole('organiser', 'manager'), async (c) => {
  await dbRun(c, 'DELETE FROM expenses WHERE id = ?', c.req.param('id'));
  return c.redirect('/money', 302);
});

// ---------- 9. Donations ----------
app.get('/donations', requireRole('organiser', 'manager'), async (c) => {
  const user = c.get('user');
  const [rows, total] = await Promise.all([
    dbAll(c, 'SELECT * FROM donations ORDER BY donation_date DESC, id DESC'),
    dbFirst(c, 'SELECT COALESCE(SUM(amount),0) AS v FROM donations'),
  ]);
  const token = await idemToken(c, 'donation-new');
  const body = `
<div class="cards"><div class="card"><div class="k">Total donations</div><div class="v green">${money(total.v)}</div></div>
<div class="card"><div class="k">Donors</div><div class="v">${rows.length}</div></div></div>
<div class="panel"><h3>+ Record a donation</h3>
<form method="POST" action="/donations/new"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Donor name</label><input name="donor_name" required maxlength="100"></div>
<div><label>Phone</label><input name="phone" maxlength="20"></div>
<div><label>Amount (Rs)</label><input name="amount" type="number" min="1" required></div>
<div><label>Method</label><select name="method"><option>Cash</option><option>Bank transfer</option><option>JazzCash</option></select></div>
<div><label>Date</label><input name="donation_date" type="date" value="${todayISO()}" required></div>
<div><label>Purpose</label><input name="purpose" maxlength="120" placeholder="e.g. Charity meat for the poor"></div>
</div><button type="submit">Record donation</button></form></div>
<div class="panel"><h3>Donations</h3>
<table><tr><th>Donor</th><th>Phone</th><th>Amount</th><th>Method</th><th>Date</th><th>Purpose</th><th>Actions</th></tr>
${rows.map((d) => `<tr><td>${esc(d.donor_name)}</td><td>${esc(d.phone || '')}</td><td>${money(d.amount)}</td><td>${esc(d.method)}</td><td>${esc(d.donation_date)}</td><td>${esc(d.purpose || '')}</td>
<td class="no-print"><a class="btn-small" href="/donations/${d.id}/edit">Edit</a>
${user.role === 'organiser' ? `<form class="inline-form" method="POST" action="/donations/${d.id}/delete" onsubmit="return confirm('Delete this donation?')"><button type="submit" class="btn-small danger">Delete</button></form>` : ''}</td></tr>`).join('')}
</table></div>`;
  return c.html(layout(user, 'donations', 'Donations', body));
});

app.post('/donations/new', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ''), 'donation-new');
  if (!idem.ok) return c.html(layout(c.get('user'), 'donations', 'Donations', `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  await dbRun(c, 'INSERT INTO donations (donor_name, phone, amount, method, donation_date, purpose, note) VALUES (?, ?, ?, ?, ?, ?, ?)',
    String(form.donor_name || '').trim(), String(form.phone || '').trim(),
    Math.max(1, parseInt(String(form.amount || '0'), 10) || 1), String(form.method || 'Cash'),
    String(form.donation_date || todayISO()), String(form.purpose || '').trim(), '');
  return c.redirect('/donations', 302);
});

app.get('/donations/:id/edit', requireRole('organiser', 'manager'), async (c) => {
  const d = await dbFirst(c, 'SELECT * FROM donations WHERE id = ?', c.req.param('id'));
  if (!d) return c.text('Donation not found', 404);
  const token = await idemToken(c, 'donation-edit');
  return c.html(layout(c.get('user'), 'donations', 'Edit donation', `
<div class="panel"><h3>Edit donation — ${esc(d.donor_name)}</h3>
<form method="POST" action="/donations/${d.id}/edit"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Donor name</label><input name="donor_name" required maxlength="100" value="${esc(d.donor_name)}"></div>
<div><label>Phone</label><input name="phone" maxlength="20" value="${esc(d.phone || '')}"></div>
<div><label>Amount (Rs)</label><input name="amount" type="number" min="1" value="${d.amount}" required></div>
<div><label>Method</label><select name="method">${['Cash', 'Bank transfer', 'JazzCash'].map((m) => `<option ${m === d.method ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
<div><label>Date</label><input name="donation_date" type="date" value="${esc(d.donation_date)}" required></div>
<div><label>Purpose</label><input name="purpose" maxlength="120" value="${esc(d.purpose || '')}"></div>
</div><button type="submit">Save changes</button> <a class="btn-small" href="/donations">Back</a></form></div>`));
});

app.post('/donations/:id/edit', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ''), 'donation-edit');
  if (!idem.ok) return c.html(layout(c.get('user'), 'donations', 'Donations', `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  await dbRun(c, 'UPDATE donations SET donor_name = ?, phone = ?, amount = ?, method = ?, donation_date = ?, purpose = ? WHERE id = ?',
    String(form.donor_name || '').trim(), String(form.phone || '').trim(),
    Math.max(1, parseInt(String(form.amount || '0'), 10) || 1), String(form.method || 'Cash'),
    String(form.donation_date || todayISO()), String(form.purpose || '').trim(), c.req.param('id'));
  return c.redirect('/donations', 302);
});

app.post('/donations/:id/delete', requireRole('organiser'), async (c) => {
  await dbRun(c, 'DELETE FROM donations WHERE id = ?', c.req.param('id'));
  return c.redirect('/donations', 302);
});

// ---------- 10. Madaris / masjid mode ----------
app.get('/madaris', requireRole('organiser', 'manager'), async (c) => {
  const user = c.get('user');
  const [list, donors] = await Promise.all([
    dbAll(c, 'SELECT * FROM madrasa ORDER BY id'),
    dbAll(c, 'SELECT d.*, m.name AS mname FROM madrasa_donors d JOIN madrasa m ON m.id = d.madrasa_id ORDER BY d.id'),
  ]);
  const token = await idemToken(c, 'madrasa-donor-new');
  const body = `
${list.map((md) => {
  const ds = donors.filter((d) => d.madrasa_id === md.id);
  const total = ds.reduce((a, d) => a + d.amount, 0);
  return `<div class="panel"><h3>${esc(md.name)}</h3>
<p>Contact: ${esc(md.contact || '')} · Animals pooled: <b>${md.animals_pooled}</b> · Meat to kitchen: <b>${md.meat_kitchen_kg} kg</b> · Meat to the poor: <b>${md.meat_poor_kg} kg</b></p>
<p>${esc(md.note || '')}</p>
<div class="cards"><div class="card"><div class="k">Donors</div><div class="v">${ds.length}</div></div>
<div class="card"><div class="k">Total pledged</div><div class="v green">${money(total)}</div></div></div>
<table><tr><th>Receipt</th><th>Donor</th><th>Phone</th><th>Amount</th><th>Date</th><th>Actions</th></tr>
${ds.map((d) => `<tr><td>${esc(d.receipt_no)}</td><td>${esc(d.donor_name)}</td><td>${esc(d.phone || '')}</td><td>${money(d.amount)}</td><td>${esc(d.donation_date)}</td>
<td class="no-print"><a class="btn-small" href="/madaris/receipt/${d.id}">Receipt</a>
${user.role === 'organiser' ? `<form class="inline-form" method="POST" action="/madaris/donor/${d.id}/delete" onsubmit="return confirm('Delete this donor?')"><button type="submit" class="btn-small danger">Delete</button></form>` : ''}</td></tr>`).join('')}
</table>
<form method="POST" action="/madaris/donor/new" style="margin-top:12px"><input type="hidden" name="_idem" value="${token}">
<input type="hidden" name="madrasa_id" value="${md.id}">
<div class="form-grid">
<div><label>Donor name</label><input name="donor_name" required maxlength="100"></div>
<div><label>Phone</label><input name="phone" maxlength="20"></div>
<div><label>Amount (Rs)</label><input name="amount" type="number" min="1" required></div>
<div><label>Date</label><input name="donation_date" type="date" value="${todayISO()}" required></div>
</div><button type="submit">Add donor</button></form>
<p style="color:#8a8371;font-size:13px">The madrasa collective runs its own account — its pledges are NOT mixed into the season money on the Money page.</p></div>`;
}).join('')}`;
  return c.html(layout(user, 'madaris', 'Madaris', body));
});

app.post('/madaris/donor/new', requireRole('organiser', 'manager'), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ''), 'madrasa-donor-new');
  if (!idem.ok) return c.html(layout(c.get('user'), 'madaris', 'Madaris', `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const maxR = await dbFirst(c, 'SELECT COALESCE(MAX(id),0) AS v FROM madrasa_donors');
  const receipt = 'M-' + String((maxR.v || 0) + 1).padStart(3, '0');
  await dbRun(c, 'INSERT INTO madrasa_donors (madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (?, ?, ?, ?, ?, ?)',
    parseInt(String(form.madrasa_id || '0'), 10), String(form.donor_name || '').trim(), String(form.phone || '').trim(),
    Math.max(1, parseInt(String(form.amount || '0'), 10) || 1), receipt, String(form.donation_date || todayISO()));
  return c.redirect('/madaris', 302);
});

app.post('/madaris/donor/:id/delete', requireRole('organiser'), async (c) => {
  await dbRun(c, 'DELETE FROM madrasa_donors WHERE id = ?', c.req.param('id'));
  return c.redirect('/madaris', 302);
});

app.get('/madaris/receipt/:id', requireRole('organiser', 'manager'), async (c) => {
  const d = await dbFirst(c, 'SELECT d.*, m.name AS mname FROM madrasa_donors d JOIN madrasa m ON m.id = d.madrasa_id WHERE d.id = ?', c.req.param('id'));
  if (!d) return c.text('Donor not found', 404);
  const org = await getSettings(c, ['organiser_name', 'organiser_phone', 'season']);
  return c.html(reportPage(`${esc(d.mname)} — Donor receipt ${esc(d.receipt_no)}`, org, `
<table><tr><th>Receipt no.</th><td>${esc(d.receipt_no)}</td></tr>
<tr><th>Madrasa</th><td>${esc(d.mname)}</td></tr>
<tr><th>Donor</th><td>${esc(d.donor_name)}</td></tr>
<tr><th>Phone</th><td>${esc(d.phone || '—')}</td></tr>
<tr><th>Date</th><td>${esc(d.donation_date)}</td></tr>
<tr><th>Amount received</th><td><b>${money(d.amount)}</b></td></tr></table>
<p style="margin-top:28px">Received by: ______________________ &nbsp;&nbsp; Organiser: ${esc(org.organiser_name)} · ${esc(org.organiser_phone)}</p>`));
});

// ---------- 11. Reminders ----------
app.get('/reminders', requireRole('organiser', 'manager', 'member'), async (c) => {
  const user = c.get('user');
  const org = await getSettings(c, ['organiser_name', 'organiser_phone', 'season']);
  let pending, slots, meatReady;
  if (user.role === 'member') {
    const me = await dbFirst(c, 'SELECT m.*, g.name AS gname, g.share_rate FROM members m JOIN groups g ON g.id = m.group_id WHERE m.id = ?', user.member_id);
    pending = me && (me.shares * me.share_rate - me.paid) > 0 ? [{ ...me, due: me.shares * me.share_rate - me.paid }] : [];
    slots = await dbAll(c, 'SELECT s.*, g.name AS gname, q.name AS qname FROM slots s JOIN groups g ON g.id = s.group_id JOIN qasai q ON q.id = s.qasai_id WHERE s.group_id = ? ORDER BY s.slot_date, s.slot_time', me ? me.group_id : 0);
    meatReady = await dbAll(c, 'SELECT mc.*, g.name AS gname FROM meat_collection mc JOIN groups g ON g.id = mc.group_id WHERE mc.member_id = ? AND mc.collected = 0', user.member_id);
  } else {
    [pending, slots, meatReady] = await Promise.all([
      dbAll(c, `SELECT m.*, g.name AS gname, g.share_rate, (m.shares * g.share_rate - m.paid) AS due FROM members m JOIN groups g ON g.id = m.group_id WHERE (m.shares * g.share_rate - m.paid) > 0 AND g.status != 'Cancelled' ORDER BY due DESC`),
      dbAll(c, `SELECT s.*, g.name AS gname, q.name AS qname FROM slots s JOIN groups g ON g.id = s.group_id JOIN qasai q ON q.id = s.qasai_id WHERE s.status = 'Scheduled' ORDER BY s.slot_date, s.slot_time`),
      dbAll(c, `SELECT mc.*, m.name AS mname, g.name AS gname FROM meat_collection mc JOIN members m ON m.id = mc.member_id JOIN groups g ON g.id = mc.group_id WHERE mc.collected = 0`),
    ]);
  }
  const body = `
<div class="panel"><h3>Payment due (${pending.length})</h3>
${pending.length ? `<table><tr><th>Member</th><th>Group</th><th>Balance due</th><th>Message</th><th>Send</th></tr>
${pending.map((p) => {
  const msg = `Assalam-o-Alaikum ${p.name}, your qurbani share balance of ${money(p.due)} for ${p.gname} (${org.season}) is pending. Please pay at your earliest. — ${org.organiser_name}`;
  return `<tr><td>${esc(p.name)}</td><td>${esc(p.gname)}</td><td class="red">${money(p.due)}</td>
<td style="max-width:340px">${esc(msg)}</td>
<td class="no-print">${waBtn(p.phone, msg, 'WhatsApp')} <button type="button" class="btn-small" onclick="copyText(this, ${JSON.stringify(msg)})">Copy</button></td></tr>`;
}).join('')}</table>` : '<p class="empty">No pending payments.</p>'}</div>
<div class="panel"><h3>Slaughter slot confirmations (${slots.length})</h3>
${slots.length ? `<table><tr><th>Group</th><th>Day / date / time</th><th>Qasai</th><th>Message</th><th>Send</th></tr>
${slots.map((s) => {
  const msg = `Assalam-o-Alaikum, your qurbani slaughter for ${s.gname} is confirmed: ${s.slot_day}, ${s.slot_date} at ${s.slot_time}, ${s.location || ''}. Qasai: ${s.qname}. — ${org.organiser_name}`;
  return `<tr><td>${esc(s.gname)}</td><td>${esc(s.slot_day)} · ${esc(s.slot_date)} · ${esc(s.slot_time)}</td><td>${esc(s.qname)}</td>
<td style="max-width:340px">${esc(msg)}</td>
<td class="no-print"><button type="button" class="btn-small" onclick="copyText(this, ${JSON.stringify(msg)})">Copy</button></td></tr>`;
}).join('')}</table>` : '<p class="empty">No upcoming slots.</p>'}</div>
<div class="panel"><h3>Meat collection ready (${meatReady.length})</h3>
${meatReady.length ? `<table><tr><th>Member</th><th>Group</th><th>Weight</th><th>Message</th><th>Send</th></tr>
${meatReady.map((r) => {
  const msg = `Assalam-o-Alaikum ${r.mname || r.name}, your qurbani meat (${r.weight_kg} kg) for ${r.gname} is ready for collection. Please collect it today. — ${org.organiser_name}`;
  return `<tr><td>${esc(r.mname || r.name)}</td><td>${esc(r.gname)}</td><td>${r.weight_kg} kg</td>
<td style="max-width:340px">${esc(msg)}</td>
<td class="no-print">${waBtn(r.phone, msg, 'WhatsApp')} <button type="button" class="btn-small" onclick="copyText(this, ${JSON.stringify(msg)})">Copy</button></td></tr>`;
}).join('')}</table>` : '<p class="empty">No meat waiting for collection.</p>'}</div>`;
  return c.html(layout(user, 'reminders', 'Reminders', body));
});

// ---------- 12. Reports & exports (HTML tables — NEVER raw JSON) ----------
// Standalone print-friendly report page: professional header, clean tables,
// PKR formatting, signature lines. The Print button hides itself on print.
function reportPage(title, org, bodyHtml) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} - Qurbani Hissa Manager</title>
<style>
body{margin:0;font-family:Segoe UI,system-ui,Arial,sans-serif;background:#faf6ef;color:#2b2b26;padding:28px}
.sheet{max-width:880px;margin:0 auto;background:#fffdf8;border:1px solid #e3dcc9;border-radius:10px;padding:32px 36px;box-shadow:0 2px 12px rgba(60,50,20,.08)}
h1{color:#1b5e3b;font-size:22px;margin:0 0 2px}h2{color:#1b5e3b;font-size:16px;margin:22px 0 8px}
.meta{color:#8a8371;font-size:13px;margin:0 0 18px}
table{width:100%;border-collapse:collapse;font-size:14px;margin:8px 0}
th{text-align:left;padding:9px 10px;background:#eef3ec;color:#1b5e3b;font-size:12px;text-transform:uppercase;letter-spacing:.5px;border-bottom:2px solid #1b5e3b}
td{padding:8px 10px;border-bottom:1px solid #ece5d3;vertical-align:top}
tr.total td{font-weight:700;border-top:2px solid #1b5e3b;border-bottom:2px solid #1b5e3b;background:#eef3ec}
.red{color:#b3261e;font-weight:600}.green{color:#1b5e3b;font-weight:600}
.sig{margin-top:36px;display:flex;justify-content:space-between;font-size:14px}
.sig div{border-top:1px solid #2b2b26;padding-top:6px;min-width:200px}
.actions{max-width:880px;margin:14px auto 0;display:flex;gap:8px}
button{background:#1b5e3b;color:#fff;border:0;border-radius:6px;padding:9px 16px;font-size:14px;font-weight:600;cursor:pointer}
a.btn{display:inline-block;background:#fffdf8;color:#2b2b26;border:1px solid #cfc7ae;border-radius:6px;padding:8px 14px;font-size:14px;font-weight:600;text-decoration:none}
.footer{margin-top:24px;color:#8a8371;font-size:12px;text-align:center}
@media screen and (max-width:760px){
  *,*::before,*::after{box-sizing:border-box}
  body{padding:12px}
  .sheet{padding:20px 16px}
  table:not(.kv){display:block;overflow-x:auto}
  table:not(.kv) th,table:not(.kv) td{padding:8px 6px;overflow-wrap:break-word}
  table.kv,table.kv tbody,table.kv tr{display:block}
  table.kv th,table.kv td{display:block;width:100%;padding-left:10px;padding-right:10px;overflow-wrap:break-word}
  table.kv th{padding-top:8px;padding-bottom:0;border-bottom:0;background:none;font-size:11px}
  table.kv td{padding-top:2px;padding-bottom:10px}
  .sig{flex-direction:column;gap:24px}
  .sig div{min-width:0;width:100%}
  .actions{flex-wrap:wrap}
}
@media print{body{background:#fff;padding:0}.sheet{border:0;box-shadow:none;border-radius:0;padding:0}.actions,.footer{display:none}}
</style></head><body>
<div class="sheet">
<h1>${esc(org.organiser_name)}</h1>
<p class="meta">${esc(org.season)} · ${esc(org.organiser_phone)} · ${todayISO()}</p>
<h1 style="font-size:18px">${esc(title)}</h1>
${bodyHtml}
<div class="footer">Qurbani ka hisaab, sab ke saamne.</div>
</div>
<div class="actions"><button onclick="window.print()">Print / Save as PDF</button><a class="btn" href="/reports">Back to reports</a></div>
</body></html>`;
}

app.get('/reports', requireRole('organiser', 'manager'), async (c) => {
  const user = c.get('user');
  const [groups, members] = await Promise.all([
    dbAll(c, 'SELECT id, name FROM groups ORDER BY id'),
    dbAll(c, 'SELECT id, name FROM members ORDER BY id'),
  ]);
  const body = `
<div class="panel"><h3>Reports — printable HTML tables</h3>
<p style="color:#8a8371;font-size:13px">Every report opens as a clean, print-ready page with proper tables and PKR formatting. Print it or save it as PDF to give to a customer. No raw JSON is ever offered as an export.</p></div>
<div class="panel"><h3>Per-group sheet</h3>
${groups.map((g) => `<p><a class="btn-small green" href="/reports/group/${g.id}">${esc(g.name)} — member + payment + meat sheet</a></p>`).join('')}</div>
<div class="panel"><h3>Season reports</h3>
<p><a class="btn-small green" href="/reports/pl">Season P&L</a>
<a class="btn-small green" href="/reports/qasai">Qasai payment sheet</a>
<a class="btn-small green" href="/reports/charity">Charity distribution list</a>
<a class="btn-small green" href="/reports/madrasa">Madrasa collective report</a></p></div>
<div class="panel"><h3>Member receipts</h3>
${members.map((m) => `<p><a class="btn-small" href="/reports/receipt/${m.id}">${esc(m.name)} — receipt</a></p>`).join('')}</div>`;
  return c.html(layout(user, 'reports', 'Reports & Exports', body));
});

app.get('/reports/group/:id', requireRole('organiser', 'manager'), async (c) => {
  const gm = await groupMoney(c, c.req.param('id'));
  if (!gm) return c.text('Group not found', 404);
  const g = gm.group;
  const [members, payments, meatRec, coll, charityRows, slots] = await Promise.all([
    dbAll(c, 'SELECT * FROM members WHERE group_id = ? ORDER BY id', g.id),
    dbAll(c, 'SELECT p.*, m.name AS mname FROM payments p JOIN members m ON m.id = p.member_id WHERE p.group_id = ? ORDER BY p.payment_date', g.id),
    dbFirst(c, 'SELECT * FROM meat WHERE group_id = ?', g.id),
    dbAll(c, 'SELECT mc.*, m.name AS mname FROM meat_collection mc JOIN members m ON m.id = mc.member_id WHERE mc.group_id = ?', g.id),
    dbAll(c, 'SELECT * FROM charity WHERE group_id = ?', g.id),
    dbAll(c, 'SELECT s.*, q.name AS qname FROM slots s JOIN qasai q ON q.id = s.qasai_id WHERE s.group_id = ?', g.id),
  ]);
  const org = await getSettings(c, ['organiser_name', 'organiser_phone', 'season']);
  const bodyHtml = `
<table class="kv"><tr><th>Group</th><td>${esc(g.name)}</td><th>Animal</th><td>${esc(g.animal_type)}</td></tr>
<tr><th>Status</th><td>${esc(g.status)}</td><th>Slaughter date</th><td>${esc(g.slaughter_date || '—')}</td></tr>
<tr><th>Shares</th><td>${g.shares} × ${money(g.share_rate)}</td><th>Total cost</th><td><b>${money(g.total_cost)}</b></td></tr></table>
<h2>Members &amp; payments</h2>
<table><tr><th>Member</th><th>Phone</th><th>CNIC</th><th>Shares</th><th>Share value</th><th>Paid</th><th>Balance</th><th>Status</th></tr>
${members.map((m) => { const t = m.shares * g.share_rate; const due = t - m.paid; return `<tr><td>${esc(m.name)}</td><td>${esc(m.phone || '')}</td><td>${fmtCnic(m.cnic)}</td><td>${m.shares}</td><td>${money(t)}</td><td>${money(m.paid)}</td><td class="${due > 0 ? 'red' : 'green'}">${money(due)}</td><td>${payStatus(m.shares, g.share_rate, m.paid)}</td></tr>`; }).join('')}
<tr class="total"><td colspan="5">Group total</td><td>${money(gm.collected)}</td><td>${money(gm.duesOutstanding)}</td><td></td></tr></table>
<h2>Payments received</h2>
<table><tr><th>Receipt</th><th>Date</th><th>Member</th><th>Method</th><th>Amount</th></tr>
${payments.map((p) => `<tr><td>${esc(p.receipt_no || '')}</td><td>${esc(p.payment_date)}</td><td>${esc(p.mname)}</td><td>${esc(p.method)}</td><td>${money(p.amount)}</td></tr>`).join('')}
<tr class="total"><td colspan="4">Total received</td><td>${money(gm.collected)}</td></tr></table>
<h2>Costs</h2>
<table><tr><th>Category</th><th>Note</th><th>Amount</th><th>Paid</th></tr>
${(await dbAll(c, 'SELECT * FROM costs WHERE group_id = ?', g.id)).map((co) => `<tr><td>${esc(co.category)}</td><td>${esc(co.note || '')}</td><td>${money(co.amount)}</td><td>${co.paid ? 'Yes' : 'No'}</td></tr>`).join('')}
<tr class="total"><td colspan="2">Total costs</td><td>${money(gm.costs)}</td><td></td></tr></table>
<h2>Slaughter slots</h2>
${slots.length ? `<table><tr><th>Day</th><th>Date</th><th>Time</th><th>Qasai</th><th>Status</th></tr>${slots.map((s) => `<tr><td>${esc(s.slot_day)}</td><td>${esc(s.slot_date)}</td><td>${esc(s.slot_time)}</td><td>${esc(s.qname)}</td><td>${esc(s.status)}</td></tr>`).join('')}</table>` : '<p>Not scheduled yet.</p>'}
<h2>Meat distribution</h2>
${meatRec ? `<p>Total meat: <b>${meatRec.total_weight_kg} kg</b> · members: ${meatRec.member_kg} kg · charity: ${meatRec.charity_kg} kg</p>
<table><tr><th>Member</th><th>Weight</th><th>Collected</th><th>Receiver</th><th>Signed off</th></tr>
${coll.map((r) => `<tr><td>${esc(r.mname)}</td><td>${r.weight_kg} kg</td><td>${r.collected ? 'Yes' : 'No'}</td><td>${esc(r.receiver_name || '')}</td><td>${r.signed_off ? 'Yes' : 'No'}</td></tr>`).join('')}</table>` : '<p>Meat not distributed yet.</p>'}
${charityRows.length ? `<h2>Charity third-share</h2><table><tr><th>Recipient</th><th>Weight</th><th>Kind</th><th>Date</th></tr>${charityRows.map((r) => `<tr><td>${esc(r.recipient)}</td><td>${r.weight_kg} kg</td><td>${esc(r.kind)}</td><td>${esc(r.dist_date || '')}</td></tr>`).join('')}</table>` : ''}
<div class="sig"><div>Organiser<br>${esc(org.organiser_name)}</div><div>Checked by<br>______________________</div></div>`;
  return c.html(reportPage(`${esc(g.name)} — Group sheet`, org, bodyHtml));
});

app.get('/reports/pl', requireRole('organiser', 'manager'), async (c) => {
  const m = await seasonMoney(c);
  const [perGroup, costsByCat] = await Promise.all([
    dbAll(c, `SELECT g.name, g.total_cost, g.status, COALESCE(SUM(mm.paid),0) AS paid, (SELECT COALESCE(SUM(amount),0) FROM costs WHERE group_id = g.id) AS costs FROM groups g LEFT JOIN members mm ON mm.group_id = g.id GROUP BY g.id ORDER BY g.id`),
    dbAll(c, 'SELECT category, COALESCE(SUM(amount),0) AS total, COALESCE(SUM(CASE WHEN paid = 1 THEN amount ELSE 0 END),0) AS paid FROM costs GROUP BY category ORDER BY total DESC'),
  ]);
  const org = await getSettings(c, ['organiser_name', 'organiser_phone', 'season']);
  const bodyHtml = `
<h2>Income</h2>
<table><tr><th>Item</th><th>Expected</th><th>Received</th><th>Outstanding</th></tr>
<tr><td>Share dues (all groups)</td><td>${money(m.totalDues)}</td><td>${money(m.collected)}</td><td>${money(m.duesOutstanding)}</td></tr>
<tr><td>Donations (charity ledger)</td><td>—</td><td>${money(m.donations)}</td><td>—</td></tr>
<tr class="total"><td>Total</td><td>${money(m.totalDues)}</td><td>${money(m.collected + m.donations)}</td><td>${money(m.duesOutstanding)}</td></tr></table>
<h2>Costs</h2>
<table><tr><th>Category</th><th>Total</th><th>Paid</th><th>Payable</th></tr>
${costsByCat.map((r) => `<tr><td>${esc(r.category)}</td><td>${money(r.total)}</td><td>${money(r.paid)}</td><td>${money(r.total - r.paid)}</td></tr>`).join('')}
<tr class="total"><td>Total costs</td><td>${money(m.totalCosts)}</td><td>${money(m.costsPaid)}</td><td>${money(m.costsPayable)}</td></tr></table>
<h2>Per-group summary</h2>
<table><tr><th>Group</th><th>Status</th><th>Dues</th><th>Collected</th><th>Costs</th><th>Surplus / deficit</th></tr>
${perGroup.map((g) => `<tr><td>${esc(g.name)}</td><td>${esc(g.status)}</td><td>${money(g.total_cost)}</td><td>${money(g.paid)}</td><td>${money(g.costs)}</td><td class="${g.paid - g.costs >= 0 ? 'green' : 'red'}">${money(g.paid - g.costs)}</td></tr>`).join('')}
<tr class="total"><td colspan="2">Season total</td><td>${money(m.totalDues)}</td><td>${money(m.collected)}</td><td>${money(m.totalCosts)}</td><td>${money(m.collected - m.totalCosts)}</td></tr></table>
<h2>Bottom line</h2>
<table><tr><th>Item</th><th>Amount</th></tr>
<tr><td>Cash on hand (collected − costs paid)</td><td>${money(m.cashOnHand)}</td></tr>
<tr><td>Total outstanding (dues ${money(m.duesOutstanding)} + costs payable ${money(m.costsPayable)})</td><td><b>${money(m.outstanding)}</b></td></tr>
<tr><td>Season result when all dues are collected (dues ${money(m.totalDues)} − costs ${money(m.totalCosts)})</td><td><b>${money(m.totalDues - m.totalCosts)}</b></td></tr></table>
<p style="color:#8a8371;font-size:13px">Donations are a separate charity ledger and are not counted in the season P&amp;L above.</p>
<div class="sig"><div>Organiser<br>${esc(org.organiser_name)}</div><div>Checked by<br>______________________</div></div>`;
  return c.html(reportPage('Season P&L', org, bodyHtml));
});

app.get('/reports/qasai', requireRole('organiser', 'manager'), async (c) => {
  const fees = await dbAll(c, `SELECT co.*, g.name AS gname, q.name AS qname, q.phone AS qphone FROM costs co JOIN groups g ON g.id = co.group_id LEFT JOIN slots s ON s.group_id = co.group_id LEFT JOIN qasai q ON q.id = s.qasai_id WHERE co.category = 'Qasai fee' GROUP BY co.id ORDER BY co.id`);
  const total = fees.reduce((a, f) => a + f.amount, 0);
  const paidTotal = fees.filter((f) => f.paid).reduce((a, f) => a + f.amount, 0);
  const org = await getSettings(c, ['organiser_name', 'organiser_phone', 'season']);
  const bodyHtml = `
<table><tr><th>Group</th><th>Qasai</th><th>Phone</th><th>Fee</th><th>Status</th></tr>
${fees.map((f) => `<tr><td>${esc(f.gname)}</td><td>${esc(f.qname || '—')}</td><td>${esc(f.qphone || '')}</td><td>${money(f.amount)}</td><td>${f.paid ? 'Paid' : 'Unpaid'}</td></tr>`).join('')}
<tr class="total"><td colspan="3">Total qasai fees</td><td>${money(total)}</td><td>Paid ${money(paidTotal)} · Unpaid ${money(total - paidTotal)}</td></tr></table>
<div class="sig"><div>Organiser<br>${esc(org.organiser_name)}</div><div>Qasai signature<br>______________________</div></div>`;
  return c.html(reportPage('Qasai payment sheet', org, bodyHtml));
});

app.get('/reports/charity', requireRole('organiser', 'manager'), async (c) => {
  const rows = await dbAll(c, 'SELECT ch.*, g.name AS gname FROM charity ch JOIN groups g ON g.id = ch.group_id ORDER BY ch.dist_date, ch.id');
  const totalKg = rows.reduce((a, r) => a + r.weight_kg, 0);
  const donations = await dbFirst(c, 'SELECT COALESCE(SUM(amount),0) AS v FROM donations');
  const org = await getSettings(c, ['organiser_name', 'organiser_phone', 'season']);
  const bodyHtml = `
<p>Donations received for charity meat: <b>${money(donations.v)}</b></p>
<table><tr><th>Group</th><th>Recipient</th><th>Weight</th><th>Kind</th><th>Date</th><th>Note</th></tr>
${rows.map((r) => `<tr><td>${esc(r.gname)}</td><td>${esc(r.recipient)}</td><td>${r.weight_kg} kg</td><td>${esc(r.kind)}</td><td>${esc(r.dist_date || '')}</td><td>${esc(r.note || '')}</td></tr>`).join('')}
<tr class="total"><td colspan="2">Total charity meat given</td><td>${totalKg} kg</td><td colspan="3"></td></tr></table>
<div class="sig"><div>Organiser<br>${esc(org.organiser_name)}</div><div>Received by<br>______________________</div></div>`;
  return c.html(reportPage('Charity distribution list', org, bodyHtml));
});

app.get('/reports/receipt/:memberId', requireRole('organiser', 'manager'), async (c) => {
  const m = await dbFirst(c, 'SELECT m.*, g.name AS gname, g.share_rate, g.animal_type FROM members m JOIN groups g ON g.id = m.group_id WHERE m.id = ?', c.req.param('memberId'));
  if (!m) return c.text('Member not found', 404);
  const payments = await dbAll(c, 'SELECT * FROM payments WHERE member_id = ? ORDER BY payment_date', m.id);
  const total = m.shares * m.share_rate;
  const due = total - m.paid;
  const org = await getSettings(c, ['organiser_name', 'organiser_phone', 'season']);
  const bodyHtml = `
<table class="kv"><tr><th>Member</th><td>${esc(m.name)}</td><th>Group</th><td>${esc(m.gname)} (${esc(m.animal_type)})</td></tr>
<tr><th>Phone</th><td>${esc(m.phone || '—')}</td><th>CNIC</th><td>${fmtCnic(m.cnic)}</td></tr>
<tr><th>Shares</th><td>${m.shares} × ${money(m.share_rate)}</td><th>Share value</th><td><b>${money(total)}</b></td></tr></table>
<h2>Payments</h2>
<table><tr><th>Receipt</th><th>Date</th><th>Method</th><th>Amount</th></tr>
${payments.map((p) => `<tr><td>${esc(p.receipt_no || '')}</td><td>${esc(p.payment_date)}</td><td>${esc(p.method)}</td><td>${money(p.amount)}</td></tr>`).join('')}
<tr class="total"><td colspan="3">Total paid</td><td>${money(m.paid)}</td></tr>
<tr><td colspan="3">Balance due</td><td class="${due > 0 ? 'red' : 'green'}"><b>${money(due)}</b></td></tr></table>
<div class="sig"><div>Received by<br>${esc(org.organiser_name)} · ${esc(org.organiser_phone)}</div><div>Member signature<br>______________________</div></div>`;
  return c.html(reportPage(`Receipt — ${esc(m.name)}`, org, bodyHtml));
});

app.get('/reports/madrasa', requireRole('organiser', 'manager'), async (c) => {
  const [list, donors] = await Promise.all([
    dbAll(c, 'SELECT * FROM madrasa ORDER BY id'),
    dbAll(c, 'SELECT d.*, m.name AS mname FROM madrasa_donors d JOIN madrasa m ON m.id = d.madrasa_id ORDER BY d.id'),
  ]);
  const org = await getSettings(c, ['organiser_name', 'organiser_phone', 'season']);
  const bodyHtml = list.map((md) => {
    const ds = donors.filter((d) => d.madrasa_id === md.id);
    const total = ds.reduce((a, d) => a + d.amount, 0);
    return `<h2>${esc(md.name)}</h2>
<p>Contact: ${esc(md.contact || '')} · Animals pooled: <b>${md.animals_pooled}</b> · Meat to kitchen: <b>${md.meat_kitchen_kg} kg</b> · Meat to the poor: <b>${md.meat_poor_kg} kg</b></p>
<table><tr><th>Receipt</th><th>Donor</th><th>Phone</th><th>Amount</th><th>Date</th></tr>
${ds.map((d) => `<tr><td>${esc(d.receipt_no)}</td><td>${esc(d.donor_name)}</td><td>${esc(d.phone || '')}</td><td>${money(d.amount)}</td><td>${esc(d.donation_date)}</td></tr>`).join('')}
<tr class="total"><td colspan="3">Total pledged</td><td>${money(total)}</td><td></td></tr></table>`;
  }).join('') + `<div class="sig"><div>Organiser<br>${esc(org.organiser_name)}</div><div>Madrasa representative<br>______________________</div></div>`;
  return c.html(reportPage('Madrasa collective report', org, bodyHtml));
});

// ---------- 13. Settings ----------
app.get('/settings', requireRole('organiser'), async (c) => {
  const user = c.get('user');
  const s = await getSettings(c, ['organiser_name', 'organiser_phone', 'season', 'cow_shares', 'goat_shares', 'camel_shares', 'member_share_ratio', 'charity_share_ratio', 'default_qasai_rate_cow', 'default_qasai_rate_goat', 'payment_methods', 'groq_api_key', 'groq_model']);
  const groqSet = !!s.groq_api_key;
  const body = `
<div class="panel"><h3>Season &amp; organiser</h3>
<form method="POST" action="/settings">
<div class="form-grid">
<div><label>Organiser name</label><input name="organiser_name" value="${esc(s.organiser_name)}" required></div>
<div><label>Organiser phone</label><input name="organiser_phone" value="${esc(s.organiser_phone)}"></div>
<div><label>Season</label><input name="season" value="${esc(s.season)}" required></div>
<div><label>Cow shares</label><input name="cow_shares" type="number" min="1" max="7" value="${esc(s.cow_shares)}"></div>
<div><label>Goat shares</label><input name="goat_shares" type="number" min="1" max="7" value="${esc(s.goat_shares)}"></div>
<div><label>Camel shares</label><input name="camel_shares" type="number" min="1" max="7" value="${esc(s.camel_shares)}"></div>
<div><label>Members' meat share</label><input name="member_share_ratio" value="${esc(s.member_share_ratio)}"></div>
<div><label>Charity meat share</label><input name="charity_share_ratio" value="${esc(s.charity_share_ratio)}"></div>
<div><label>Default qasai rate / cow (Rs)</label><input name="default_qasai_rate_cow" type="number" min="0" value="${esc(s.default_qasai_rate_cow)}"></div>
<div><label>Default qasai rate / goat (Rs)</label><input name="default_qasai_rate_goat" type="number" min="0" value="${esc(s.default_qasai_rate_goat)}"></div>
<div><label>Payment methods (comma separated)</label><input name="payment_methods" value="${esc(s.payment_methods)}"></div>
</div><button type="submit">Save settings</button></form></div>
<div class="panel"><h3>Qurbani chatbot (Groq)</h3>
<p>${groqSet ? '<span class="badge b-Paid">Connected</span> A Groq API key is saved.' : '<span class="badge b-Pending">Not connected</span> The chat widget replies "Chatbot not connected yet" until a key is added.'}</p>
<form method="POST" action="/settings/groq">
<div class="form-grid">
<div><label>Groq API key (leave blank to keep the current one)</label><input name="groq_api_key" type="password" placeholder="${groqSet ? '•••••••• (saved)' : 'gsk_...'}"></div>
<div><label>Model</label><input name="groq_model" value="${esc(s.groq_model)}"></div>
</div><button type="submit">Save chatbot key</button></form>
<p style="color:#8a8371;font-size:13px">Get a free key at console.groq.com/keys. The key is never shown on this page once saved.</p></div>
<div class="panel"><h3>Data</h3>
<p><a class="btn-small" href="/settings/backup">Download backup (JSON)</a> <span style="color:#8a8371;font-size:13px">Owner-only backup of all data. This is NOT a customer export — customer exports are the printable HTML reports.</span></p>
<form method="POST" action="/settings/reset-demo" onsubmit="return confirm('Reset ALL data back to the demo dataset?')"><button type="submit" class="btn-small danger">Reset demo data</button></form></div>`;
  return c.html(layout(user, 'settings', 'Settings', body));
});

app.post('/settings', requireRole('organiser'), async (c) => {
  const form = await c.req.parseBody();
  const keys = ['organiser_name', 'organiser_phone', 'season', 'cow_shares', 'goat_shares', 'camel_shares', 'member_share_ratio', 'charity_share_ratio', 'default_qasai_rate_cow', 'default_qasai_rate_goat', 'payment_methods'];
  for (const k of keys) {
    await dbRun(c, 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, String(form[k] ?? ''));
  }
  return c.redirect('/settings', 302);
});

app.post('/settings/groq', requireRole('organiser'), async (c) => {
  const form = await c.req.parseBody();
  const key = String(form.groq_api_key || '').trim();
  if (key) await dbRun(c, 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', 'groq_api_key', key);
  await dbRun(c, 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', 'groq_model', String(form.groq_model || 'openai/gpt-oss-120b'));
  return c.redirect('/settings', 302);
});

// Owner-only JSON backup. This is the ONLY JSON download in the app — it is
// a backup, never a customer-facing export.
app.get('/settings/backup', requireRole('organiser'), async (c) => {
  const tables = ['groups', 'members', 'animals', 'qasai', 'slots', 'meat', 'meat_collection', 'charity', 'payments', 'costs', 'expenses', 'donations', 'madrasa', 'madrasa_donors', 'settings'];
  const out = { app: 'qurbani-hissa-manager', exported_at: new Date().toISOString() };
  for (const t of tables) out[t] = await dbAll(c, `SELECT * FROM ${t}`);
  return c.json(out, 200, { 'Content-Disposition': 'attachment; filename="qurbani-backup.json"' });
});

app.post('/settings/reset-demo', requireRole('organiser'), async (c) => {
  // The seed wipes the sessions table, so preserve this login across it.
  const user = c.get('user');
  const token = getCookie(c, SESSION_COOKIE);
  for (const stmt of SEED) {
    await c.env.DB.prepare(stmt).run();
  }
  if (token && user) {
    await dbRun(c, 'INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
      token, user.id, Date.now(), Date.now() + SESSION_TTL_MS);
  }
  return c.redirect('/dashboard', 302);
});

// ---------- 14. Roles ----------
app.get('/roles', requireRole('organiser'), async (c) => {
  const body = `
<div class="panel"><h3>Role permissions (enforced server-side on every route)</h3>
<table><tr><th>Capability</th><th>Organiser</th><th>Manager</th><th>Member</th></tr>
${[
  ['Dashboard', 'Everything', 'Everything', 'Own share only'],
  ['Groups', 'Create / edit / cancel / delete', 'Create / edit / cancel', 'Own group, read-only'],
  ['Members', 'Full CRUD + payments', 'Add / edit + payments', 'Own record only'],
  ['Animals', 'Full CRUD', 'Full CRUD', 'No access'],
  ['Qasai', 'Full CRUD + mark fee paid', 'Full CRUD + mark fee paid', 'No access'],
  ['Slaughter', 'Book / edit / delete', 'Book / edit / delete', 'No access'],
  ['Meat distribution', 'Record + mark collected', 'Record + mark collected', 'Mark own meat collected'],
  ['Money & P&L', 'Full access', 'Full access', 'No access'],
  ['Donations', 'Full CRUD', 'Full CRUD', 'No access'],
  ['Madaris', 'Full access', 'Full access', 'No access'],
  ['Reminders', 'All reminders', 'All reminders', 'Own reminders only'],
  ['Reports & Exports', 'All reports', 'All reports', 'No access'],
  ['Settings / Roles / demo reset', 'Yes', 'No', 'No'],
  ['Chatbot', 'All data', 'All data', 'Own data only'],
].map(([cap, o, m, mb]) => `<tr><td>${cap}</td><td>${o}</td><td>${m}</td><td>${mb}</td></tr>`).join('')}
</table></div>
<div class="panel"><h3>Demo accounts</h3>
<table><tr><th>Username</th><th>Password</th><th>Role</th><th>Scope</th></tr>
<tr><td>organiser</td><td>qurbani123</td><td>Organiser</td><td>Everything</td></tr>
<tr><td>manager</td><td>manager123</td><td>Manager</td><td>Everything except Settings / Roles / demo reset / group &amp; member delete</td></tr>
<tr><td>member</td><td>member123</td><td>Member</td><td>Ahmed Iqbal (m1) — own group, own share, own payment &amp; meat status only</td></tr>
</table></div>`;
  return c.html(layout(c.get('user'), 'roles', 'Roles', body));
});

app.notFound((c) => c.html(layout(c.get('user') || { display_name: 'Guest', role: 'none' }, '', 'Not found', '<div class="alert">That page does not exist.</div>'), 404));

export default app;
